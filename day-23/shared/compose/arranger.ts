/**
 * Built-in style arranger: turns a style button into a complete ArrangementPlan with no model call.
 *
 * Every style is a deterministic function of the score digest (and the kept melody, if any):
 *  1. refit the sung rhythm into the style's meter, period by period, with the style's rhythm cells
 *     (stressed syllables stay on bar starts, melismas stay attached, nothing is dropped);
 *  2. map the song's chords onto the new bars;
 *  3. write the band parts as one-bar patterns per section (verse / lift / chorus), with fills,
 *     breaks, dynamic shapes and a per-occurrence seed for live variation.
 * The result goes through the same compilePlan checks as a model-written plan.
 */
import { PLAN_SCHEMA, type ArrangementPlan, type Hit, type MelodyPlacement, type Pattern, type Role, type ScoreDigest, type Section, type Tech } from './plan';
import type { StyleId } from './styles';

export const ARRANGER_VERSION = 'style-arranger/1';

type Tone = Hit['tone'];
type Art = Hit['art'];
const EPS = 1e-6;

const h = (at: number, dur: number, tone: Tone, vel: number, art: Art = 'normal', tech: Tech | null = null, oct: number | null = null): Hit => ({ at, dur, tone, vel, art, tech, oct });

/* ───────────────────────── Melody refit ───────────────────────── */

/** How a period stretches its bars: plain (extra time on the held notes) or lift (syncopated cells). */
type Cells = 'plain' | 'lift';

export interface Refit {
  melody: MelodyPlacement[];
  pickupQ: number;
  bars: number;
  finalBarQ: number | null;
  totalQ: number;
  barQ: number;
  /** Source quarter → arranged quarter. */
  map: (q: number) => number;
  /** Musical periods (two sung lines each when the song allows), arranged quarters. */
  periods: { startQ: number; downQ: number; label: string }[];
}

const snapPair = (s: number[]) => {
  if (s.length >= 2 && Math.abs((s[0] ?? 0) - 0.5) < EPS && Math.abs((s[1] ?? 0) - 0.5) < EPS) {
    s[0] = 0.75;
    s[1] = 0.25;
  }
};
const firstLongest = (s: number[]) => s.reduce((best, x, i) => (x > (s[best] ?? 0) + EPS ? i : best), 0);

/** Distribute `extra` quarters over one bar's note slots with a named rhythm cell. */
function applyCell(cell: string, slots: number[], extra: number): number[] {
  const s = [...slots];
  const n = s.length;
  if (n === 0 || extra <= EPS) return s;
  const add = (i: number, x: number) => {
    s[i] = (s[i] ?? 0) + x;
  };
  switch (cell) {
    case 'pairs': {
      // Four even notes become two long-short pairs across the bar (K-pop pre-chorus lift).
      const total = s.reduce((a, b) => a + b, 0) + extra;
      if (n !== 4) return applyCell('lastTwo', slots, extra);
      const pair = total / 2;
      return [pair * 0.75, pair * 0.25, pair * 0.75, pair * 0.25];
    }
    case 'snapLongest':
      snapPair(s);
      add(firstLongest(s), extra);
      return s;
    case 'longest':
      add(firstLongest(s), extra);
      return s;
    case 'snapLast':
      snapPair(s);
      add(n - 1, extra);
      return s;
    case 'last':
      add(n - 1, extra);
      return s;
    default: {
      // lastTwo: the two closing notes of the bar share the extra time when both are held notes.
      const a = s[n - 2];
      const b = s[n - 1];
      if (n >= 2 && a !== undefined && b !== undefined && a >= 0.5 - EPS && b >= 0.5 - EPS) {
        add(n - 2, extra / 2);
        add(n - 1, extra / 2);
      } else add(n - 1, extra);
      return s;
    }
  }
}

/** Musical periods from the sung lines: pairs of lines when there are four or more and an even count. */
function periodsOf(digest: ScoreDigest): { id: string[]; label: string }[] {
  const ph = digest.phrases;
  if (ph.length === 0) return [{ id: [], label: 'A' }];
  const groups: string[][] = [];
  if (ph.length >= 4 && ph.length % 2 === 0) for (let i = 0; i < ph.length; i += 2) groups.push([ph[i]?.id ?? '', ph[i + 1]?.id ?? '']);
  else for (const p of ph) groups.push([p.id]);
  const firstText = ph[0]?.text;
  let letters = 0;
  return groups.map((g, i) => {
    const text = ph.find((p) => p.id === g[0])?.text;
    const again = i > 0 && text === firstText;
    const label = again ? 'A′' : String.fromCharCode(65 + letters++);
    return { id: g, label };
  });
}

/**
 * Refit the sung rhythm from the source meter into bars of `targetBarQ` quarters.
 * `cellsFor(periodIndex, periodCount)` picks the rhythm cells per period.
 */
export function refitMelody(digest: ScoreDigest, targetBarQ: number, cellsFor: (i: number, n: number) => Cells): Refit {
  const S = (digest.meter.beats * 4) / digest.meter.beatType;
  const P = digest.pickupQ < S - EPS ? digest.pickupQ : 0;
  let Us = S;
  let Ut = Math.ceil(S / targetBarQ - EPS) * targetBarQ;
  if (S < targetBarQ - EPS && Math.abs(targetBarQ / S - Math.round(targetBarQ / S)) < EPS) {
    Us = targetBarQ;
    Ut = targetBarQ;
  }
  const notes = digest.melody;
  const periods = periodsOf(digest);
  const periodOfNote = (phrase: string | null) => {
    const i = periods.findIndex((p) => phrase !== null && p.id.includes(phrase));
    return i < 0 ? 0 : i;
  };
  const noteStartsPeriod = notes.map((n, i) => i > 0 && periodOfNote(n.phrase) !== periodOfNote(notes[i - 1]?.phrase ?? null));

  // Units: pickup (kept), then source bars (or groups of bars) of Us quarters.
  const unitOf = (q: number) => (q < P - EPS ? -1 : Math.floor((q - P) / Us + EPS));
  const lastUnit = unitOf(Math.max(0, digest.totalQ - EPS));
  const tgtStart = new Map<number, number>();
  const out: MelodyPlacement[] = [];
  const posMap: [number, number][] = [];
  let tgt = 0;
  // Bar position of every unit inside its period (for the cells).
  const unitPeriodPos = new Map<number, number>();
  const periodUnits = new Map<number, number[]>();
  for (let u = 0; u <= lastUnit; u++) {
    const first = notes.find((n) => unitOf(n.q) === u);
    const pIdx = first ? periodOfNote(first.phrase) : 0;
    const list = periodUnits.get(pIdx) ?? [];
    list.push(u);
    periodUnits.set(pIdx, list);
  }
  for (const list of periodUnits.values()) list.forEach((u, i) => unitPeriodPos.set(u, i));

  for (let u = -1; u <= lastUnit; u++) {
    const uStart = u < 0 ? 0 : P + u * Us;
    const uEnd = u < 0 ? P : Math.min(P + (u + 1) * Us, digest.totalQ);
    if (uEnd <= uStart + EPS) continue;
    const isFinal = u === lastUnit;
    const srcLen = uEnd - uStart;
    const extra = u < 0 ? 0 : isFinal ? Math.max(0, Math.min(Ut - Us, Ut - srcLen)) : Ut - Us;
    tgtStart.set(u, tgt);
    const idx = notes.map((n, i) => (n.q >= uStart - EPS && n.q < uEnd - EPS ? i : -1)).filter((i) => i >= 0);
    const slots = idx.map((i, k) => {
      const nextQ = k + 1 < idx.length ? (notes[idx[k + 1] ?? 0]?.q ?? uEnd) : uEnd;
      return Math.max(0, nextQ - (notes[i]?.q ?? 0));
    });
    // A period starting inside this unit closes the previous one: only the notes before it stretch.
    const boundary = idx.findIndex((i, k) => k > 0 && noteStartsPeriod[i]);
    const cut = boundary > 0 ? boundary : idx.length;
    const closing = boundary > 0 || isFinal;
    const firstNote = notes[idx[0] ?? -1];
    const pIdx = firstNote ? periodOfNote(firstNote.phrase) : 0;
    const cells = cellsFor(pIdx, periods.length);
    const pos = unitPeriodPos.get(u) ?? 0;
    const units = periodUnits.get(pIdx) ?? [];
    const lastFullPos = units.length - 2;
    let cell = closing ? 'last' : 'lastTwo';
    if (cells === 'lift' && Ut > Us) cell = closing ? 'snapLast' : pos === 0 ? 'pairs' : pos === lastFullPos ? 'longest' : 'snapLongest';
    const head = slots.slice(0, cut);
    // Cells that move inner notes are only used when no stressed syllable sits inside the bar.
    const innerStress = idx.slice(1, cut).some((i) => notes[i]?.down);
    let stretched = applyCell(innerStress && cell !== 'last' && cell !== 'longest' ? 'last' : cell, head, extra);
    if (!stretched.every((x) => Math.abs(x * 4 - Math.round(x * 4)) < EPS || Math.abs(x * 3 - Math.round(x * 3)) < EPS)) stretched = applyCell('last', head, extra);
    const newSlots = [...stretched, ...slots.slice(cut)];
    const lead = firstNote ? firstNote.q - uStart : 0;
    let at = tgt + lead;
    idx.forEach((i, k) => {
      const n = notes[i];
      const s0 = slots[k] ?? 0;
      const s1 = newSlots[k] ?? s0;
      if (!n) return;
      const held = n.dur >= s0 - EPS;
      out.push({ id: n.id, q: round(at), dur: round(held ? n.dur + (s1 - s0) : n.dur) });
      posMap.push([n.q, at]);
      at += s1;
    });
    tgt += srcLen + extra;
  }
  const totalQ = round(tgt);
  const barCount = (totalQ - P) / targetBarQ;
  const full = Math.floor(barCount + EPS);
  const rest = round(totalQ - P - full * targetBarQ);
  const bars = rest > EPS ? full + 1 : full;
  const finalBarQ = rest > EPS ? rest : null;
  const map = (q: number) => {
    const hit = posMap.find(([s]) => Math.abs(s - q) < EPS);
    if (hit) return round(hit[1]);
    const u = unitOf(q);
    const base = tgtStart.get(u) ?? 0;
    const uStart = u < 0 ? 0 : P + u * Us;
    return round(base + ((q - uStart) * (u < 0 ? 1 : Ut)) / (u < 0 ? 1 : Us));
  };
  const downOf = (q: number) => (q <= P + EPS ? P : P + Math.ceil((q - P) / targetBarQ - EPS) * targetBarQ);
  const periodsOut = periods.map((p, i) => {
    const first = notes.find((n) => n.phrase !== null && p.id.includes(n.phrase));
    // A line with no linked notes keeps its written place (never bar 1, which would put sections out of order).
    const written = digest.phrases.find((ph) => p.id.includes(ph.id))?.q;
    const startQ = i === 0 ? 0 : first ? map(first.q) : written !== undefined ? map(written) : 0;
    return { startQ, downQ: i === 0 ? P : downOf(startQ), label: p.label };
  });
  return { melody: out, pickupQ: P, bars, finalBarQ, totalQ, barQ: targetBarQ, map, periods: periodsOut };
}

const round = (x: number) => Math.round(x * 48) / 48;

/** The kept melody (Compose's "keep my singing rhythm"): source meter and positions, unchanged. */
function keepMelody(digest: ScoreDigest, melody: MelodyPlacement[]): Refit {
  const r = refitMelody(digest, (digest.meter.beats * 4) / digest.meter.beatType, () => 'plain');
  return { ...r, melody, map: (q) => q };
}

/* ───────────────────────── Style definitions ───────────────────────── */

type Part = Partial<Record<Role, Hit[] | null>>;
interface StyleSection {
  name: string;
  dynamic: Section['dynamic'];
  shape: Section['shape'];
  parts: Part;
}
interface StyleDef {
  name: string;
  summary: string;
  meter: { beats: number; beatType: 4 };
  qpm: number;
  instruments: ArrangementPlan['instruments'];
  voicing: ArrangementPlan['voicing'];
  /** Section templates by period role. */
  verse: StyleSection;
  lift: StyleSection;
  chorus: StyleSection;
  cells: (role: 'verse' | 'lift' | 'chorus') => Cells;
  /** Extra one-bar fills, relative to a section: 'lastOf:<role>' or 'end' or 'pickup'. */
  fills: { where: 'pickup' | 'end' | 'beforeChorus' | 'twoBeforeChorus'; role: Role; hits: Hit[] }[];
  /** Silence the band just before the last period's downbeat (quarters before, fade quarters). */
  breakBeforeChorus: { lead: number; fadeQ: number } | null;
  humanize: number;
  duck: boolean;
}

const eighths = (tone: Tone, vel: number, art: Art, tech: Tech | null, offs = [0.5, 1.5, 2.5, 3.5]) => offs.map((at) => h(at, 0.5, tone, vel, art, tech));

const KPOP: StyleDef = {
  name: 'K-Pop · First Snow',
  summary: 'Icy glass plucks and muted guitar in the verse, a rising pre-chorus that drops out on “O”, then a full four-on-the-floor chorus on “Tan”.',
  meter: { beats: 4, beatType: 4 },
  qpm: 120,
  instruments: { comp: 'sawPad', bass: 'danceBass', counter: 'glockenspiel', perc: 'kit', hook: 'glassPluck', rhythm: 'mutedGuitar', hand: null },
  voicing: { register: 'mid', spread: 'open' },
  verse: {
    name: 'Verse',
    dynamic: 'mp',
    shape: null,
    parts: {
      hook: [h(2, 0.5, 'fifth', 78, 'short'), h(3.5, 0.5, 'root', 84, 'short', 'echo', 1)],
      rhythm: [...eighths('chord', 62, 'short', 'mute'), h(2.75, 0.25, 'upper', 48, 'short', 'mute')],
      bass: [h(0, 0.75, 'root', 92, 'short'), h(0.75, 0.5, 'root', 70, 'short'), h(1.5, 0.5, 'fifth', 80, 'short'), h(2.5, 1, 'root', 88, 'normal'), h(3.5, 0.5, 'root', 72, 'short', null, 1)],
      perc: [h(0, 0.5, 'kick', 78), h(2.5, 0.5, 'kick', 64), h(1, 0.5, 'snap', 86), h(3, 0.5, 'snap', 90), ...[0.5, 1.5, 2.5, 3.5].map((at) => h(at, 0.25, 'hat', 40, 'short'))],
    },
  },
  lift: {
    name: 'Pre-chorus',
    dynamic: 'mf',
    shape: 'build',
    parts: {
      comp: [h(0, 4, 'chord', 70, 'long', 'open')],
      hook: [h(3.5, 0.5, 'third', 80, 'short', 'echo', 1)],
      rhythm: [...eighths('chord', 64, 'short', 'mute'), h(1.75, 0.25, 'upper', 50, 'short', 'mute'), h(3.75, 0.25, 'upper', 52, 'short', 'mute')],
      bass: [h(0, 1, 'root', 90, 'normal'), h(1, 1, 'third', 84, 'normal'), h(2, 1, 'fifth', 86, 'normal'), h(3, 0.5, 'octave', 78, 'short'), h(3.5, 0.5, 'approach', 76, 'short')],
      perc: [h(0, 0.5, 'kick', 88), h(2, 0.5, 'kick', 84), h(1, 0.5, 'clap', 84), h(3, 0.5, 'clap', 88), ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at) => h(at, 0.25, 'hat', at % 1 ? 52 : 38, 'short'))],
    },
  },
  chorus: {
    name: 'Chorus',
    dynamic: 'f',
    shape: null,
    parts: {
      comp: [h(0, 1.5, 'chord', 84, 'long'), h(1.5, 1, 'chord', 72, 'normal'), h(2.5, 1.5, 'chord', 80, 'long')],
      hook: [h(2, 0.5, 'fifth', 86, 'short'), h(2.5, 0.5, 'third', 82, 'short', null, 1), h(3.5, 0.5, 'root', 88, 'short', 'echo', 1)],
      rhythm: [h(0, 0.5, 'chord', 74, 'short', 'down'), ...eighths('chord', 66, 'short', 'mute')],
      bass: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at, i) => h(at, 0.5, 'root', i % 2 ? 80 : 96, 'short', null, i % 2 ? 1 : null)),
      perc: [
        ...[0, 1, 2, 3].map((at) => h(at, 0.5, 'kick', 104)),
        h(1, 0.5, 'clap', 100),
        h(3, 0.5, 'clap', 104),
        h(1, 0.5, 'snare', 74),
        h(3, 0.5, 'snare', 78),
        h(1, 0.5, 'snap', 70),
        h(3, 0.5, 'snap', 72),
        ...[0.5, 1.5, 2.5, 3.5].map((at) => h(at, 0.5, 'openHat', 66, 'short')),
      ],
    },
  },
  cells: (role) => (role === 'lift' ? 'lift' : 'plain'),
  fills: [
    { where: 'pickup', role: 'hook', hits: [h(3.5, 0.5, 'third', 76, 'short', 'echo', 1)] },
    {
      where: 'twoBeforeChorus',
      role: 'perc',
      hits: [h(0, 0.5, 'kick', 88), h(1, 0.5, 'clap', 86), h(2, 0.5, 'kick', 84), ...[2, 2.5, 3, 3.5].map((at, i) => h(at, 0.5, 'snare', 62 + i * 6, 'short'))],
    },
    {
      where: 'beforeChorus',
      role: 'perc',
      hits: [...[0, 0.25, 0.5, 0.75, 1, 1.25, 1.5].map((at, i) => h(at, 0.25, 'snare', 70 + i * 6, 'short')), h(0, 0.5, 'kick', 90), h(0, 1.5, 'rise', 80, 'long')],
    },
    { where: 'end', role: 'comp', hits: [h(0, 3, 'chord', 84, 'long')] },
    { where: 'end', role: 'bass', hits: [h(0, 3, 'root', 96, 'long')] },
    { where: 'end', role: 'perc', hits: [h(0, 0.5, 'kick', 108), h(0, 0.5, 'clap', 100), h(0, 1, 'openHat', 80, 'long')] },
    { where: 'end', role: 'rhythm', hits: [h(0, 0.5, 'chord', 66, 'short', 'mute')] },
    { where: 'end', role: 'hook', hits: [h(1.5, 1, 'root', 84, 'normal', 'echo', 1)] },
  ],
  breakBeforeChorus: { lead: 1.5, fadeQ: 2 },
  humanize: 6,
  duck: true,
};

const REGGAE: StyleDef = {
  name: 'Reggae one-drop',
  summary: 'Guitar upstrokes on every “and”, an organ bubble, a roaming bass and the one-drop: kick and rim together on beat 3.',
  meter: { beats: 4, beatType: 4 },
  qpm: 82,
  instruments: { comp: 'organ', bass: 'bass', counter: 'glockenspiel', perc: 'kit', hook: 'steelpan', rhythm: 'cleanGuitar', hand: null },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'Verse',
    dynamic: 'mp',
    shape: null,
    parts: {
      rhythm: eighths('chord', 74, 'short', 'up'),
      comp: [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75].map((at, i) => h(at, 0.25, i % 2 ? 'chord' : 'upper', i % 2 ? 58 : 44, 'short')),
      bass: [h(0, 1.25, 'root', 88, 'long'), h(2, 0.75, 'fifth', 80), h(2.75, 0.5, 'third', 72, 'short'), h(3.5, 0.5, 'approach', 70)],
      perc: [h(2, 0.5, 'kick', 96), h(2, 0.5, 'rim', 88), ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at) => h(at, 0.25, 'hat', at % 1 ? 44 : 54, 'short'))],
    },
  },
  lift: {
    name: 'Second verse',
    dynamic: 'mf',
    shape: null,
    parts: {
      rhythm: eighths('chord', 78, 'short', 'up'),
      comp: [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75].map((at, i) => h(at, 0.25, i % 2 ? 'chord' : 'upper', i % 2 ? 62 : 46, 'short')),
      bass: [h(0, 1, 'root', 86, 'long'), h(1.5, 0.5, 'fifth', 74), h(2, 1, 'third', 80, 'long'), h(3, 0.5, 'fifth', 72, 'short'), h(3.5, 0.5, 'approach', 70)],
      perc: [h(2, 0.5, 'kick', 98), h(2, 0.5, 'rim', 90), h(3.75, 0.25, 'rim', 50, 'short', 'ghost'), ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at) => h(at, 0.25, 'hat', at % 1 ? 46 : 56, 'short'))],
    },
  },
  chorus: {
    name: 'Last verse · steelpan',
    dynamic: 'mf',
    shape: null,
    parts: {
      rhythm: eighths('chord', 78, 'short', 'up'),
      comp: [0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75].map((at, i) => h(at, 0.25, i % 2 ? 'chord' : 'upper', i % 2 ? 62 : 46, 'short')),
      hook: [h(2.5, 0.5, 'fifth', 70, 'short'), h(3, 0.5, 'third', 68, 'short'), h(3.5, 0.5, 'root', 72, 'short', null, 1)],
      bass: [h(0, 1.25, 'root', 88, 'long'), h(2, 0.75, 'fifth', 80), h(2.75, 0.5, 'seventh', 72, 'short'), h(3.5, 0.5, 'approach', 70)],
      perc: [h(2, 0.5, 'kick', 98), h(2, 0.5, 'rim', 90), ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at) => h(at, 0.25, 'hat', at % 1 ? 46 : 56, 'short'))],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'twoBeforeChorus', role: 'perc', hits: [h(2, 0.5, 'kick', 96), h(2, 0.5, 'rim', 88), ...[3, 3.25, 3.5, 3.75].map((at, i) => h(at, 0.25, 'snare', 56 + i * 8, 'short'))] },
    { where: 'end', role: 'rhythm', hits: [h(0.5, 0.5, 'chord', 74, 'short', 'up')] },
    { where: 'end', role: 'comp', hits: [h(0, 3, 'chord', 60, 'long')] },
    { where: 'end', role: 'bass', hits: [h(0, 3, 'root', 90, 'long')] },
    { where: 'end', role: 'perc', hits: [h(0, 0.5, 'kick', 96), h(0, 0.5, 'rim', 88)] },
    { where: 'end', role: 'hook', hits: [h(1, 2, 'root', 70, 'long', 'roll', 1)] },
  ],
  breakBeforeChorus: null,
  humanize: 5,
  duck: false,
};

const CALYPSO: StyleDef = {
  name: 'Calypso steelpan',
  summary: 'Steelpan answers between the sung lines over a light guitar strum, congas, cowbell and a bouncing bass.',
  meter: { beats: 4, beatType: 4 },
  qpm: 106,
  instruments: { comp: 'piano', bass: 'bass', counter: 'glockenspiel', perc: 'kit', hook: 'steelpan', rhythm: 'cleanGuitar', hand: 'handPerc' },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'Verse',
    dynamic: 'mp',
    shape: null,
    parts: {
      hook: [h(1.5, 0.5, 'fifth', 76, 'short'), h(2.5, 0.5, 'third', 74, 'short', null, 1), h(3, 1, 'root', 80, 'normal', null, 1)],
      rhythm: [h(0, 0.5, 'chord', 66, 'short', 'down'), h(0.75, 0.25, 'upper', 50, 'short', 'up'), h(1.5, 0.5, 'chord', 62, 'short', 'up'), h(2, 0.5, 'chord', 64, 'short', 'down'), h(2.75, 0.25, 'upper', 50, 'short', 'up'), h(3.5, 0.5, 'chord', 60, 'short', 'up')],
      bass: [h(0, 0.75, 'root', 88), h(1.5, 0.5, 'fifth', 78, 'short'), h(2, 0.75, 'root', 84), h(3, 0.5, 'third', 74, 'short'), h(3.5, 0.5, 'fifth', 76, 'short')],
      perc: [h(0, 0.5, 'kick', 72), h(1.5, 0.5, 'kick', 60), h(2, 0.5, 'kick', 70), ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at) => h(at, 0.25, 'shaker', at % 1 ? 50 : 38, 'short'))],
      hand: [h(0.5, 0.5, 'congaHigh', 62), h(1, 0.5, 'congaSlap', 70), h(1.5, 0.5, 'congaLow', 66), h(2.5, 0.5, 'congaHigh', 60), h(3, 0.5, 'congaSlap', 72), h(3.5, 0.5, 'congaLow', 68)],
    },
  },
  lift: {
    name: 'Middle',
    dynamic: 'mf',
    shape: null,
    parts: {
      hook: [h(1, 0.5, 'third', 76, 'short', null, 1), h(2, 0.5, 'fifth', 74, 'short'), h(3, 1, 'root', 80, 'normal', 'roll', 1)],
      rhythm: [h(0, 0.5, 'chord', 68, 'short', 'down'), h(0.75, 0.25, 'upper', 52, 'short', 'up'), h(1.5, 0.5, 'chord', 64, 'short', 'up'), h(2, 0.5, 'chord', 66, 'short', 'down'), h(2.75, 0.25, 'upper', 52, 'short', 'up'), h(3.5, 0.5, 'chord', 62, 'short', 'up')],
      bass: [h(0, 0.75, 'root', 88), h(1.5, 0.5, 'fifth', 78, 'short'), h(2, 0.75, 'third', 82), h(3, 0.5, 'fifth', 74, 'short'), h(3.5, 0.5, 'approach', 72, 'short')],
      perc: [h(0, 0.5, 'kick', 76), h(1.5, 0.5, 'kick', 62), h(2, 0.5, 'kick', 74), h(1, 0.5, 'rim', 58), h(3, 0.5, 'rim', 60), ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at) => h(at, 0.25, 'shaker', at % 1 ? 52 : 40, 'short'))],
      hand: [h(0, 0.5, 'cowbell', 58), h(0.5, 0.5, 'congaHigh', 62), h(1, 0.5, 'congaSlap', 72), h(1.5, 0.5, 'congaLow', 66), h(2, 0.5, 'cowbell', 54), h(2.5, 0.5, 'congaHigh', 60), h(3, 0.5, 'congaSlap', 74), h(3.5, 0.5, 'congaLow', 68)],
    },
  },
  chorus: {
    name: 'Last verse',
    dynamic: 'mf',
    shape: null,
    parts: {
      hook: [h(1.5, 0.5, 'fifth', 78, 'short'), h(2.5, 0.5, 'third', 76, 'short', null, 1), h(3, 1, 'root', 82, 'normal', 'roll', 1)],
      rhythm: [h(0, 0.5, 'chord', 70, 'short', 'down'), h(0.75, 0.25, 'upper', 52, 'short', 'up'), h(1.5, 0.5, 'chord', 66, 'short', 'up'), h(2, 0.5, 'chord', 68, 'short', 'down'), h(2.75, 0.25, 'upper', 52, 'short', 'up'), h(3.5, 0.5, 'chord', 64, 'short', 'up')],
      bass: [h(0, 0.75, 'root', 90), h(1.5, 0.5, 'fifth', 80, 'short'), h(2, 0.75, 'root', 86), h(3, 0.5, 'third', 76, 'short'), h(3.5, 0.5, 'fifth', 78, 'short')],
      perc: [h(0, 0.5, 'kick', 78), h(1.5, 0.5, 'kick', 64), h(2, 0.5, 'kick', 76), h(1, 0.5, 'rim', 60), h(3, 0.5, 'rim', 62), ...[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map((at) => h(at, 0.25, 'shaker', at % 1 ? 54 : 40, 'short'))],
      hand: [h(0, 0.5, 'cowbell', 60), h(0.5, 0.5, 'congaHigh', 64), h(1, 0.5, 'congaSlap', 74), h(1.5, 0.5, 'congaLow', 68), h(2, 0.5, 'cowbell', 56), h(2.5, 0.5, 'congaHigh', 62), h(3, 0.5, 'congaSlap', 76), h(3.5, 0.5, 'congaLow', 70)],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'rhythm', hits: [h(0, 0.5, 'chord', 70, 'short', 'down')] },
    { where: 'end', role: 'bass', hits: [h(0, 2, 'root', 88, 'long')] },
    { where: 'end', role: 'hook', hits: [h(1, 2, 'root', 80, 'long', 'roll', 1)] },
    { where: 'end', role: 'perc', hits: [h(0, 0.5, 'kick', 80)] },
    { where: 'end', role: 'hand', hits: [h(0, 0.5, 'congaLow', 70), h(0, 0.5, 'cowbell', 60)] },
  ],
  breakBeforeChorus: null,
  humanize: 5,
  duck: false,
};

const SAMBA: StyleDef = {
  name: 'Samba batucada',
  summary: 'Alternating surdos, tamborim, pandeiro, ganzá and agogô under a syncopated cavaquinho.',
  meter: { beats: 2, beatType: 4 },
  qpm: 104,
  instruments: { comp: 'piano', bass: 'bass', counter: 'glockenspiel', perc: 'kit', hook: null, rhythm: 'cavaquinho', hand: 'handPerc' },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'Verse',
    dynamic: 'mp',
    shape: null,
    parts: {
      rhythm: [h(0, 0.25, 'chord', 66, 'short', 'down'), h(0.5, 0.25, 'chord', 56, 'short', 'up'), h(0.75, 0.25, 'chord', 62, 'short', 'down'), h(1.25, 0.25, 'upper', 54, 'short', 'up'), h(1.75, 0.25, 'chord', 64, 'short', 'down')],
      bass: [h(0, 0.5, 'fifth', 70, 'short'), h(1, 0.75, 'root', 90)],
      perc: [h(0, 0.5, 'surdoHigh', 76, 'normal', 'damp'), h(1, 0.75, 'surdoLow', 96), h(0.25, 0.25, 'tamborim', 54, 'short'), h(0.75, 0.25, 'tamborim', 64, 'short'), h(1.25, 0.25, 'tamborim', 56, 'short'), h(1.5, 0.25, 'tamborim', 62, 'short')],
      hand: [
        h(0, 0.25, 'pandeiroHeel', 66, 'short'),
        h(1, 0.25, 'pandeiroHeel', 70, 'short'),
        h(0.5, 0.25, 'pandeiroSlap', 60, 'short'),
        h(1.5, 0.25, 'pandeiroSlap', 64, 'short'),
        ...[0.25, 0.75, 1.25, 1.75].map((at) => h(at, 0.25, 'pandeiroJingle', 58, 'short')),
        ...[0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75].map((at) => h(at, 0.25, 'ganza', (at * 4) % 2 === 1 ? 52 : 36, 'short')),
      ],
    },
  },
  lift: {
    name: 'Middle · agogô',
    dynamic: 'mf',
    shape: null,
    parts: {
      rhythm: [h(0, 0.25, 'chord', 68, 'short', 'down'), h(0.5, 0.25, 'chord', 58, 'short', 'up'), h(0.75, 0.25, 'chord', 64, 'short', 'down'), h(1.25, 0.25, 'upper', 56, 'short', 'up'), h(1.75, 0.25, 'chord', 66, 'short', 'down')],
      bass: [h(0, 0.5, 'fifth', 72, 'short'), h(1, 0.5, 'root', 90), h(1.75, 0.25, 'approach', 66, 'short')],
      perc: [h(0, 0.5, 'surdoHigh', 78, 'normal', 'damp'), h(1, 0.75, 'surdoLow', 100), h(0.25, 0.25, 'tamborim', 56, 'short'), h(0.75, 0.25, 'tamborim', 66, 'short'), h(1.25, 0.25, 'tamborim', 58, 'short'), h(1.5, 0.25, 'tamborim', 64, 'short')],
      hand: [
        h(0, 0.25, 'agogoHigh', 62, 'short'),
        h(0.5, 0.25, 'agogoLow', 56, 'short'),
        h(0.75, 0.25, 'agogoHigh', 58, 'short'),
        h(1.25, 0.25, 'agogoLow', 56, 'short'),
        h(1.5, 0.25, 'agogoHigh', 60, 'short'),
        h(0, 0.25, 'pandeiroHeel', 66, 'short'),
        h(1, 0.25, 'pandeiroHeel', 70, 'short'),
        ...[0.25, 0.75, 1.25, 1.75].map((at) => h(at, 0.25, 'pandeiroJingle', 58, 'short')),
        ...[0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75].map((at) => h(at, 0.25, 'ganza', (at * 4) % 2 === 1 ? 54 : 38, 'short')),
      ],
    },
  },
  chorus: {
    name: 'Last verse',
    dynamic: 'f',
    shape: null,
    parts: {
      rhythm: [h(0, 0.25, 'chord', 70, 'short', 'down'), h(0.5, 0.25, 'chord', 60, 'short', 'up'), h(0.75, 0.25, 'chord', 66, 'short', 'down'), h(1.25, 0.25, 'upper', 58, 'short', 'up'), h(1.75, 0.25, 'chord', 68, 'short', 'down')],
      bass: [h(0, 0.5, 'fifth', 74, 'short'), h(1, 0.75, 'root', 92)],
      perc: [h(0, 0.5, 'surdoHigh', 80, 'normal', 'damp'), h(1, 0.75, 'surdoLow', 104), h(0.25, 0.25, 'tamborim', 58, 'short'), h(0.75, 0.25, 'tamborim', 68, 'short'), h(1.25, 0.25, 'tamborim', 60, 'short'), h(1.5, 0.25, 'tamborim', 66, 'short')],
      hand: [
        h(0, 0.25, 'agogoHigh', 64, 'short'),
        h(0.5, 0.25, 'agogoLow', 58, 'short'),
        h(0.75, 0.25, 'agogoHigh', 60, 'short'),
        h(1.25, 0.25, 'agogoLow', 58, 'short'),
        h(1.5, 0.25, 'agogoHigh', 62, 'short'),
        h(0, 0.25, 'pandeiroHeel', 68, 'short'),
        h(1, 0.25, 'pandeiroHeel', 72, 'short'),
        h(0.5, 0.25, 'pandeiroSlap', 62, 'short'),
        ...[0.25, 0.75, 1.25, 1.75].map((at) => h(at, 0.25, 'pandeiroJingle', 60, 'short')),
        ...[0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75].map((at) => h(at, 0.25, 'ganza', (at * 4) % 2 === 1 ? 56 : 40, 'short')),
      ],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'rhythm', hits: [h(0, 0.25, 'chord', 70, 'short', 'down')] },
    { where: 'end', role: 'bass', hits: [h(0, 1, 'root', 90, 'long')] },
    { where: 'end', role: 'perc', hits: [h(0, 1, 'surdoLow', 104)] },
    { where: 'end', role: 'hand', hits: [h(0, 0.25, 'agogoLow', 60, 'short'), h(0, 0.25, 'pandeiroSlap', 66, 'short')] },
  ],
  breakBeforeChorus: null,
  humanize: 7,
  duck: false,
};

const WALTZ: StyleDef = {
  name: 'Viennese waltz',
  summary: 'A string section: cello on the downbeat, detached violas on beats 2 and 3, violins answering between the sung lines, swelling with each period.',
  meter: { beats: 3, beatType: 4 },
  qpm: 144,
  instruments: { comp: 'piano', bass: 'cello', counter: 'glockenspiel', perc: 'frameDrum', hook: 'violins', rhythm: 'violas', hand: null },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'First period',
    dynamic: 'mp',
    shape: 'swell',
    parts: {
      bass: [h(0, 1, 'root', 84, 'normal', 'pizz')],
      rhythm: [h(1, 0.5, 'chord', 60, 'short', 'spicc'), h(2, 0.5, 'chord', 56, 'short', 'spicc')],
      hook: [h(1, 2, 'third', 64, 'long', 'arco', 1)],
    },
  },
  lift: {
    name: 'Second period',
    dynamic: 'mf',
    shape: 'swell',
    parts: {
      bass: [h(0, 1, 'root', 88, 'normal', 'pizz')],
      rhythm: [h(1, 0.5, 'chord', 64, 'short', 'spicc'), h(2, 0.5, 'chord', 60, 'short', 'spicc')],
      hook: [h(1, 1, 'fifth', 66, 'long', 'slur'), h(2, 1, 'third', 64, 'long', 'arco', 1)],
    },
  },
  chorus: {
    name: 'Last period',
    dynamic: 'mf',
    shape: 'swell',
    parts: {
      bass: [h(0, 3, 'root', 86, 'long', 'arco')],
      rhythm: [h(1, 0.5, 'chord', 66, 'short', 'spicc'), h(2, 0.5, 'chord', 62, 'short', 'spicc')],
      hook: [h(1, 2, 'third', 68, 'long', 'arco', 1)],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'bass', hits: [h(0, 3, 'root', 84, 'long', 'arco')] },
    { where: 'end', role: 'rhythm', hits: [h(0, 3, 'chord', 60, 'long', 'arco')] },
    { where: 'end', role: 'hook', hits: [h(1, 2, 'root', 62, 'long', 'arco', 1)] },
  ],
  breakBeforeChorus: null,
  humanize: 4,
  duck: false,
};

/** Swung eighths: the off-beat lands on the last third of the beat. */
const SW = 2 / 3;
const ride = (vel: number) => [0, 1, 1 + SW, 2, 3, 3 + SW].map((at) => h(at, 0.25, 'hat', Number.isInteger(at) ? vel : vel - 12, 'short'));

const JAZZ: StyleDef = {
  name: 'Midnight jazz',
  summary: 'A swinging trio: walking bass on every beat, piano comping seventh chords, brushes and ride; a quiet guitar joins in the second verse.',
  meter: { beats: 4, beatType: 4 },
  qpm: 120,
  instruments: { comp: 'piano', bass: 'bass', counter: 'glockenspiel', perc: 'kit', hook: null, rhythm: 'cleanGuitar', hand: null },
  voicing: { register: 'mid', spread: 'open' },
  verse: {
    name: 'Verse · trio',
    dynamic: 'mp',
    shape: null,
    parts: {
      // Charleston: beat 1 and the swung "and" of 2.
      comp: [h(0, 1.25, 'chord', 56), h(0, 1.25, 'seventh', 50), h(1 + SW, 1 / 3, 'chord', 48, 'short'), h(1 + SW, 1 / 3, 'seventh', 44, 'short')],
      bass: [h(0, 1, 'root', 86), h(1, 1, 'third', 74), h(2, 1, 'fifth', 78), h(3, 1, 'approach', 72)],
      perc: [...ride(46), h(1, 0.5, 'snare', 30, 'short', 'ghost'), h(3, 0.5, 'snare', 34, 'short', 'ghost'), h(3 + SW, 0.25, 'snare', 22, 'short', 'ghost')],
    },
  },
  lift: {
    name: 'Second verse · guitar joins',
    dynamic: 'mf',
    shape: null,
    parts: {
      // Comping on 2 and 4 with a push into the next bar.
      comp: [h(1, 0.5, 'chord', 52, 'short'), h(1, 0.5, 'seventh', 48, 'short'), h(3, 0.5, 'chord', 54, 'short'), h(3 + SW, 1 / 3, 'seventh', 46, 'short')],
      rhythm: [0, 1, 2, 3].map((at) => h(at, 0.5, 'chord', at % 2 ? 40 : 34, 'short', 'down')),
      bass: [h(0, 1, 'root', 88), h(1, 1, 'fifth', 76), h(2, 1, 'sixth', 76), h(3, 1, 'approach', 74)],
      perc: [...ride(50), h(1, 0.5, 'snare', 34, 'short', 'ghost'), h(3, 0.5, 'snare', 38, 'short', 'ghost'), h(0, 0.5, 'kick', 34, 'short')],
    },
  },
  chorus: {
    name: 'Last verse · full trio',
    dynamic: 'mf',
    shape: 'build',
    parts: {
      comp: [h(0, 1.25, 'chord', 60), h(0, 1.25, 'seventh', 54), h(0, 1.25, 'ninth', 46), h(1 + SW, 1 / 3, 'chord', 52, 'short'), h(1 + SW, 1 / 3, 'ninth', 44, 'short'), h(3, 0.5, 'chord', 50, 'short')],
      rhythm: [0, 1, 2, 3].map((at) => h(at, 0.5, 'chord', at % 2 ? 42 : 36, 'short', 'down')),
      bass: [h(0, 1, 'root', 90), h(1, 1, 'third', 78), h(2, 1, 'fifth', 80), h(3, 1, 'approach', 76)],
      perc: [...ride(56), h(1, 0.5, 'snare', 40, 'short'), h(3, 0.5, 'snare', 44, 'short'), h(0, 0.5, 'kick', 40, 'short'), h(2, 0.5, 'kick', 36, 'short')],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'comp', hits: [h(0, 3, 'chord', 56, 'long'), h(0, 3, 'seventh', 50, 'long'), h(0, 3, 'ninth', 44, 'long')] },
    { where: 'end', role: 'bass', hits: [h(0, 3, 'root', 86, 'long')] },
    { where: 'end', role: 'perc', hits: [h(0, 2, 'openHat', 50), h(0, 0.5, 'kick', 44)] },
  ],
  breakBeforeChorus: null,
  humanize: 6,
  duck: false,
};

/* ───────────────────────── Winter Studio presets ───────────────────────── */

const at8 = [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5];
const hats = (vel: number) => at8.map((at) => h(at, 0.25, 'hat', at % 1 ? vel - 10 : vel, 'short'));

/** 8-bit Christmas: a game-console band of pulse lead, arpeggio, triangle bass and noise drums. */
const CHIP: StyleDef = {
  name: '8-bit Christmas',
  summary: 'A game-console band: triangle bass bouncing in octaves, a fast arpeggio for the chords, noise drums with jingle bells, and a pulse lead answering each line.',
  meter: { beats: 4, beatType: 4 },
  qpm: 132,
  instruments: { comp: 'chipSquare', bass: 'chipBass', counter: 'chipChime', perc: 'chipDrums', hook: 'chipLead', rhythm: 'chipArp', hand: null },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'Level 1',
    dynamic: 'mp',
    shape: null,
    parts: {
      bass: at8.map((at) => h(at, 0.5, at % 1 ? 'octave' : 'root', at % 1 ? 70 : 84, 'short')),
      rhythm: [h(0, 2, 'root', 62), h(2, 2, 'root', 58)],
      perc: [h(0, 0.5, 'kick', 96), h(2, 0.5, 'kick', 90), h(1, 0.5, 'snare', 70), h(3, 0.5, 'snare', 74), ...hats(52)],
    },
  },
  lift: {
    name: 'Level 2 · chime echoes',
    dynamic: 'mf',
    shape: null,
    parts: {
      bass: at8.map((at) => h(at, 0.5, at % 1 ? 'octave' : at === 2 ? 'fifth' : 'root', at % 1 ? 72 : 86, 'short')),
      rhythm: [h(0, 2, 'root', 64), h(2, 2, 'root', 60)],
      counter: [h(3, 0.5, 'fifth', 70, 'short', null, 1), h(3.5, 0.5, 'octave', 66, 'short', null, 1)],
      perc: [h(0, 0.5, 'kick', 98), h(2, 0.5, 'kick', 92), h(1, 0.5, 'snare', 76), h(3, 0.5, 'snare', 80), ...hats(56), h(1.5, 0.25, 'pandeiroJingle', 60), h(3.5, 0.25, 'pandeiroJingle', 60)],
    },
  },
  chorus: {
    name: 'Final level',
    dynamic: 'f',
    shape: null,
    parts: {
      bass: at8.map((at) => h(at, 0.5, at % 1 ? 'octave' : 'root', at % 1 ? 74 : 90, 'short')),
      rhythm: [h(0, 2, 'root', 66), h(2, 2, 'root', 62)],
      counter: [h(3, 0.5, 'fifth', 72, 'short', null, 1), h(3.5, 0.5, 'octave', 68, 'short', null, 1)],
      hook: [h(3, 0.5, 'third', 74, 'short', null, 1), h(3.5, 0.5, 'fifth', 76, 'short', null, 1)],
      perc: [h(0, 0.5, 'kick', 100), h(2, 0.5, 'kick', 94), h(1, 0.5, 'snare', 82), h(3, 0.5, 'snare', 86), ...hats(58), ...at8.filter((x) => x % 1).map((at) => h(at, 0.25, 'pandeiroJingle', 62))],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'beforeChorus', role: 'perc', hits: [h(0, 0.5, 'kick', 96), ...[1, 1.5, 2, 2.5, 3, 3.25, 3.5, 3.75].map((at) => h(at, 0.25, 'snare', Math.round(60 + at * 8), 'short'))] },
    { where: 'end', role: 'bass', hits: [h(0, 2, 'root', 90)] },
    { where: 'end', role: 'rhythm', hits: [h(0, 2, 'root', 64)] },
    { where: 'end', role: 'perc', hits: [h(0, 0.5, 'kick', 100), h(0, 2, 'rise', 90)] },
  ],
  breakBeforeChorus: { lead: 1, fadeQ: 0 },
  humanize: 0,
  duck: false,
};

/** Cathedral carols: full organ and a church choir, horns on the last verse. */
const CATHEDRAL: StyleDef = {
  name: 'Cathedral carols',
  summary: 'A cathedral organ holds the harmony under a bowed cello; the church choir joins in the second verse and French horn and drum crown the last.',
  meter: { beats: 4, beatType: 4 },
  qpm: 76,
  instruments: { comp: 'organCathedral', bass: 'cello', counter: 'choirChurch', perc: 'frameDrum', hook: 'frenchHorn', rhythm: null, hand: null },
  voicing: { register: 'mid', spread: 'open' },
  verse: {
    name: 'Organ verse',
    dynamic: 'mp',
    shape: null,
    parts: {
      comp: [h(0, 2, 'chord', 54, 'long'), h(2, 2, 'chord', 52, 'long')],
      bass: [h(0, 4, 'root', 70, 'long', 'arco')],
    },
  },
  lift: {
    name: 'Choir joins',
    dynamic: 'mf',
    shape: 'swell',
    parts: {
      comp: [h(0, 2, 'chord', 58, 'long'), h(2, 2, 'chord', 56, 'long')],
      bass: [h(0, 2, 'root', 74, 'long', 'arco'), h(2, 2, 'fifth', 70, 'long', 'slur')],
      counter: [h(0, 4, 'chord', 52, 'long')],
    },
  },
  chorus: {
    name: 'Full organ',
    dynamic: 'f',
    shape: 'build',
    parts: {
      comp: [h(0, 2, 'chord', 62, 'long'), h(2, 2, 'chord', 60, 'long')],
      bass: [h(0, 2, 'root', 80, 'long', 'arco'), h(2, 2, 'fifth', 76, 'long', 'slur')],
      counter: [h(0, 4, 'chord', 60, 'long')],
      hook: [h(2, 2, 'fifth', 60, 'long')],
      perc: [h(0, 1, 'kick', 62)],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'comp', hits: [h(0, 4, 'chord', 62, 'long')] },
    { where: 'end', role: 'bass', hits: [h(0, 4, 'root', 80, 'long', 'arco')] },
    { where: 'end', role: 'counter', hits: [h(0, 4, 'chord', 60, 'long')] },
    { where: 'end', role: 'perc', hits: [h(0, 1, 'kick', 70)] },
  ],
  breakBeforeChorus: null,
  humanize: 2,
  duck: false,
};

/** Brass and bells: a festive march with horn section punches and tubular bells. */
const BRASS: StyleDef = {
  name: 'Brass & bells',
  summary: 'A festive march: a horn section punching the chords, tubular bells ringing the downbeats, snare and tambourine and a marching bass.',
  meter: { beats: 4, beatType: 4 },
  qpm: 104,
  instruments: { comp: 'piano', bass: 'bass', counter: 'tubularBells', perc: 'kit', hook: 'hornSection', rhythm: null, hand: null },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'March',
    dynamic: 'mp',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 84), h(1, 1, 'fifth', 74), h(2, 1, 'root', 82), h(3, 1, 'fifth', 74)],
      hook: [h(1, 0.5, 'chord', 58, 'short'), h(3, 0.5, 'chord', 58, 'short')],
      perc: [h(0, 0.5, 'kick', 70), h(2, 0.5, 'kick', 66), h(1, 0.5, 'snare', 58), h(3, 0.5, 'snare', 62), h(3.5, 0.25, 'snare', 40, 'short', 'ghost')],
    },
  },
  lift: {
    name: 'Bells ring',
    dynamic: 'mf',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 86), h(1, 1, 'third', 76), h(2, 1, 'fifth', 82), h(3, 1, 'approach', 74)],
      hook: [h(1, 0.5, 'chord', 62, 'short'), h(2.5, 0.5, 'chord', 56, 'short'), h(3, 0.5, 'chord', 62, 'short')],
      counter: [h(0, 2, 'root', 66, 'long', null, 1)],
      perc: [h(0, 0.5, 'kick', 74), h(2, 0.5, 'kick', 70), h(1, 0.5, 'snare', 62), h(3, 0.5, 'snare', 66), ...at8.map((at) => h(at, 0.25, 'pandeiroJingle', at % 1 ? 40 : 52, 'short'))],
    },
  },
  chorus: {
    name: 'Full brass',
    dynamic: 'f',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 90), h(1, 1, 'fifth', 80), h(2, 1, 'root', 88), h(3, 1, 'fifth', 80)],
      hook: [h(0, 1, 'chord', 68), h(1.5, 0.5, 'chord', 60, 'short'), h(2.5, 0.5, 'chord', 60, 'short'), h(3, 1, 'chord', 66)],
      counter: [h(0, 2, 'root', 70, 'long', null, 1), h(2, 2, 'fifth', 64, 'long')],
      perc: [h(0, 0.5, 'kick', 80), h(2, 0.5, 'kick', 76), h(1, 0.5, 'snare', 70), h(3, 0.5, 'snare', 74), h(3.5, 0.25, 'snare', 46, 'short', 'ghost'), ...at8.map((at) => h(at, 0.25, 'pandeiroJingle', at % 1 ? 44 : 56, 'short'))],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'beforeChorus', role: 'perc', hits: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.25, 3.5, 3.75].map((at) => h(at, 0.25, 'snare', Math.round(50 + at * 7), 'short')) },
    { where: 'end', role: 'hook', hits: [h(0, 3, 'chord', 72, 'long')] },
    { where: 'end', role: 'counter', hits: [h(0, 3, 'root', 74, 'long', null, 1)] },
    { where: 'end', role: 'bass', hits: [h(0, 3, 'root', 88, 'long')] },
    { where: 'end', role: 'perc', hits: [h(0, 0.5, 'kick', 84), h(0, 2, 'rise', 80)] },
  ],
  breakBeforeChorus: null,
  humanize: 4,
  duck: false,
};

/** Silent night harp: rippling harp arpeggios, cello and soft strings. */
const HARP: StyleDef = {
  name: 'Silent night harp',
  summary: 'A concert harp rippling gentle arpeggios over a bowed cello; soft strings rise under the last verse.',
  meter: { beats: 4, beatType: 4 },
  qpm: 72,
  instruments: { comp: 'harp', bass: 'cello', counter: 'strings', perc: 'frameDrum', hook: null, rhythm: null, hand: null },
  voicing: { register: 'mid', spread: 'open' },
  verse: {
    name: 'Harp alone',
    dynamic: 'p',
    shape: null,
    parts: {
      comp: [h(0, 2, 'root', 58), h(0.5, 1.5, 'fifth', 50), h(1, 1, 'octave', 52), h(1.5, 0.5, 'third', 48, 'normal', null, 1), h(2, 2, 'fifth', 52), h(2.5, 1.5, 'octave', 48), h(3, 1, 'third', 50, 'normal', null, 1)],
    },
  },
  lift: {
    name: 'Cello enters',
    dynamic: 'mp',
    shape: 'swell',
    parts: {
      comp: [h(0, 2, 'root', 60), h(0.5, 1.5, 'fifth', 52), h(1, 1, 'octave', 54), h(1.5, 0.5, 'third', 50, 'normal', null, 1), h(2, 2, 'fifth', 54), h(2.5, 1.5, 'octave', 50), h(3, 1, 'third', 52, 'normal', null, 1)],
      bass: [h(0, 4, 'root', 66, 'long', 'arco')],
    },
  },
  chorus: {
    name: 'Strings rise',
    dynamic: 'mp',
    shape: 'swell',
    parts: {
      comp: [h(0, 2, 'root', 62), h(0.5, 1.5, 'fifth', 54), h(1, 1, 'octave', 56), h(1.5, 0.5, 'third', 52, 'normal', null, 1), h(2, 2, 'fifth', 56), h(2.5, 1.5, 'octave', 52), h(3, 1, 'third', 54, 'normal', null, 1)],
      bass: [h(0, 4, 'root', 70, 'long', 'arco')],
      counter: [h(0, 4, 'chord', 48, 'long')],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'comp', hits: [h(0, 4, 'root', 60), h(0.25, 3.75, 'fifth', 54), h(0.5, 3.5, 'third', 54, 'normal', null, 1), h(0.75, 3.25, 'octave', 56)] },
    { where: 'end', role: 'bass', hits: [h(0, 4, 'root', 70, 'long', 'arco')] },
    { where: 'end', role: 'counter', hits: [h(0, 4, 'chord', 48, 'long')] },
  ],
  breakBeforeChorus: null,
  humanize: 4,
  duck: false,
};

/** Fireside folk: fingerpicked nylon guitar, upright bass, brushes, accordion answers. */
const FIRESIDE: StyleDef = {
  name: 'Fireside folk',
  summary: 'A fingerpicked nylon guitar with an upright bass and brushes; an accordion answers the sung lines in the last verse.',
  meter: { beats: 4, beatType: 4 },
  qpm: 96,
  instruments: { comp: 'piano', bass: 'pizzBass', counter: 'glockenspiel', perc: 'brushKit', hook: 'accordion', rhythm: 'nylonGuitar', hand: null },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'Guitar',
    dynamic: 'mp',
    shape: null,
    parts: {
      rhythm: [h(0, 1, 'root', 64), h(0.5, 0.5, 'upper', 48), h(1, 0.5, 'chord', 52, 'short'), h(1.5, 0.5, 'upper', 46), h(2, 1, 'fifth', 60), h(2.5, 0.5, 'upper', 48), h(3, 0.5, 'chord', 52, 'short'), h(3.5, 0.5, 'upper', 46)],
      bass: [h(0, 1.5, 'root', 78), h(2, 1.5, 'fifth', 72)],
    },
  },
  lift: {
    name: 'Brushes join',
    dynamic: 'mp',
    shape: null,
    parts: {
      rhythm: [h(0, 1, 'root', 66), h(0.5, 0.5, 'upper', 50), h(1, 0.5, 'chord', 54, 'short'), h(1.5, 0.5, 'upper', 48), h(2, 1, 'fifth', 62), h(2.5, 0.5, 'upper', 50), h(3, 0.5, 'chord', 54, 'short'), h(3.5, 0.5, 'upper', 48)],
      bass: [h(0, 1.5, 'root', 80), h(2, 1, 'fifth', 74), h(3, 1, 'approach', 70)],
      perc: [h(0, 2, 'brushSweep', 40, 'long'), h(2, 2, 'brushSweep', 38, 'long'), h(1, 0.5, 'brushAccent', 46, 'short'), h(3, 0.5, 'brushAccent', 50, 'short'), h(0, 0.5, 'kick', 34, 'short')],
    },
  },
  chorus: {
    name: 'Accordion answers',
    dynamic: 'mf',
    shape: null,
    parts: {
      rhythm: [h(0, 0.5, 'chord', 66, 'short', 'down'), h(1, 0.5, 'chord', 56, 'short', 'down'), h(1.5, 0.5, 'chord', 50, 'short', 'up'), h(2, 0.5, 'chord', 62, 'short', 'down'), h(3, 0.5, 'chord', 56, 'short', 'down'), h(3.5, 0.5, 'chord', 50, 'short', 'up')],
      bass: [h(0, 1.5, 'root', 84), h(2, 1, 'fifth', 78), h(3, 1, 'approach', 74)],
      hook: [h(2.5, 0.5, 'third', 56, 'short', null, 1), h(3, 1, 'fifth', 58)],
      perc: [h(0, 2, 'brushSweep', 44, 'long'), h(2, 2, 'brushSweep', 42, 'long'), h(1, 0.5, 'brushAccent', 52, 'short'), h(3, 0.5, 'brushAccent', 56, 'short'), h(0, 0.5, 'kick', 40, 'short'), h(2, 0.5, 'kick', 34, 'short')],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'rhythm', hits: [h(0, 3, 'chord', 62, 'long', 'down')] },
    { where: 'end', role: 'bass', hits: [h(0, 3, 'root', 82)] },
    { where: 'end', role: 'hook', hits: [h(0, 3, 'root', 54, 'long', null, 1)] },
  ],
  breakBeforeChorus: null,
  humanize: 6,
  duck: false,
};

/** Three ships shanty: squeezebox oom-pah, stamping drum and a deck choir. */
const SHANTY: StyleDef = {
  name: 'Three ships shanty',
  summary: 'A sea shanty: accordion oom-pah with its bass buttons, a stamping frame drum, and a chamber choir joining like a deck crew on the last verse.',
  meter: { beats: 4, beatType: 4 },
  qpm: 112,
  instruments: { comp: 'accordion', bass: 'accordionBass', counter: 'choirChamber', perc: 'frameDrum', hook: null, rhythm: null, hand: null },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'Squeezebox',
    dynamic: 'mp',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 80, 'short'), h(2, 1, 'fifth', 76, 'short')],
      comp: [h(1, 0.5, 'chord', 58, 'short'), h(3, 0.5, 'chord', 58, 'short')],
      perc: [h(0, 0.5, 'kick', 60), h(2, 0.5, 'kick', 56)],
    },
  },
  lift: {
    name: 'Stamping',
    dynamic: 'mf',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 84, 'short'), h(2, 1, 'fifth', 80, 'short')],
      comp: [h(1, 0.5, 'chord', 62, 'short'), h(1.5, 0.5, 'chord', 50, 'short'), h(3, 0.5, 'chord', 62, 'short'), h(3.5, 0.5, 'chord', 50, 'short')],
      perc: [h(0, 0.5, 'kick', 66), h(2, 0.5, 'kick', 62), h(1, 0.5, 'snare', 46), h(3, 0.5, 'snare', 50)],
    },
  },
  chorus: {
    name: 'All hands',
    dynamic: 'f',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 88, 'short'), h(2, 1, 'fifth', 84, 'short')],
      comp: [h(1, 0.5, 'chord', 66, 'short'), h(1.5, 0.5, 'chord', 54, 'short'), h(3, 0.5, 'chord', 66, 'short'), h(3.5, 0.5, 'chord', 54, 'short')],
      counter: [h(0, 2, 'chord', 54, 'long'), h(2, 2, 'chord', 52, 'long')],
      perc: [h(0, 0.5, 'kick', 72), h(2, 0.5, 'kick', 68), h(1, 0.5, 'snare', 54), h(3, 0.5, 'snare', 58)],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'comp', hits: [h(0, 3, 'chord', 66, 'long')] },
    { where: 'end', role: 'bass', hits: [h(0, 3, 'root', 86, 'long')] },
    { where: 'end', role: 'counter', hits: [h(0, 3, 'chord', 56, 'long')] },
    { where: 'end', role: 'perc', hits: [h(0, 0.5, 'kick', 76)] },
  ],
  breakBeforeChorus: null,
  humanize: 6,
  duck: false,
};

/** Sugar plum pizzicato: plucked strings, celesta and glockenspiel sparkle. */
const PIZZICATO: StyleDef = {
  name: 'Sugar plum pizzicato',
  summary: 'Tiptoeing plucked strings with a pizzicato bass, a celesta answering each line and glockenspiel sparkle in the last verse.',
  meter: { beats: 4, beatType: 4 },
  qpm: 108,
  instruments: { comp: 'piano', bass: 'pizzBass', counter: 'glockenspiel', perc: 'frameDrum', hook: 'celesta', rhythm: 'pizzSection', hand: null },
  voicing: { register: 'mid', spread: 'close' },
  verse: {
    name: 'Tiptoe',
    dynamic: 'p',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 74, 'short', 'pizz'), h(2, 1, 'fifth', 70, 'short', 'pizz')],
      rhythm: [h(1, 0.5, 'chord', 56, 'short', 'pizz'), h(1.5, 0.5, 'chord', 50, 'short', 'pizz'), h(3, 0.5, 'chord', 56, 'short', 'pizz'), h(3.5, 0.5, 'chord', 50, 'short', 'pizz')],
    },
  },
  lift: {
    name: 'Celesta answers',
    dynamic: 'mp',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 78, 'short', 'pizz'), h(2, 1, 'fifth', 74, 'short', 'pizz')],
      rhythm: [h(1, 0.5, 'chord', 60, 'short', 'pizz'), h(1.5, 0.5, 'chord', 52, 'short', 'pizz'), h(3, 0.5, 'chord', 60, 'short', 'pizz'), h(3.5, 0.5, 'chord', 52, 'short', 'pizz')],
      hook: [h(2.5, 0.5, 'fifth', 62, 'short', null, 1), h(3, 0.5, 'third', 60, 'short', null, 1), h(3.5, 0.5, 'root', 64, 'short', null, 1)],
    },
  },
  chorus: {
    name: 'Sparkle',
    dynamic: 'mf',
    shape: null,
    parts: {
      bass: [h(0, 1, 'root', 82, 'short', 'pizz'), h(1, 1, 'fifth', 72, 'short', 'pizz'), h(2, 1, 'root', 80, 'short', 'pizz'), h(3, 1, 'approach', 72, 'short', 'pizz')],
      rhythm: [h(0.5, 0.5, 'chord', 54, 'short', 'pizz'), h(1, 0.5, 'chord', 62, 'short', 'pizz'), h(1.5, 0.5, 'chord', 54, 'short', 'pizz'), h(2.5, 0.5, 'chord', 54, 'short', 'pizz'), h(3, 0.5, 'chord', 62, 'short', 'pizz'), h(3.5, 0.5, 'chord', 54, 'short', 'pizz')],
      hook: [h(2.5, 0.5, 'fifth', 64, 'short', null, 1), h(3, 0.5, 'third', 62, 'short', null, 1), h(3.5, 0.5, 'root', 66, 'short', null, 1)],
      counter: [h(0, 0.5, 'fifth', 60, 'short', null, 1), h(2, 0.5, 'third', 56, 'short', null, 1)],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'rhythm', hits: [h(0, 0.5, 'chord', 64, 'short', 'pizz')] },
    { where: 'end', role: 'bass', hits: [h(0, 0.5, 'root', 82, 'short', 'pizz')] },
    { where: 'end', role: 'counter', hits: [h(0, 2, 'root', 62, 'normal', null, 1)] },
  ],
  breakBeforeChorus: null,
  humanize: 3,
  duck: false,
};

/** Candlelight choir: a hushed chamber choir, harp and cello, the grand choir at the end. */
const CANDLELIGHT: StyleDef = {
  name: 'Candlelight choir',
  summary: 'A hushed chamber choir humming the harmony over a cello; a harp ripples in the second verse and the grand choir opens up on the last.',
  meter: { beats: 4, beatType: 4 },
  qpm: 68,
  instruments: { comp: 'choirChamber', bass: 'cello', counter: 'choirGrand', perc: 'frameDrum', hook: null, rhythm: 'harp', hand: null },
  voicing: { register: 'mid', spread: 'open' },
  verse: {
    name: 'Hushed',
    dynamic: 'p',
    shape: null,
    parts: {
      comp: [h(0, 2, 'chord', 48, 'long'), h(2, 2, 'chord', 46, 'long')],
      bass: [h(0, 4, 'root', 60, 'long', 'arco')],
    },
  },
  lift: {
    name: 'Harp ripples',
    dynamic: 'mp',
    shape: 'swell',
    parts: {
      comp: [h(0, 2, 'chord', 52, 'long'), h(2, 2, 'chord', 50, 'long')],
      bass: [h(0, 4, 'root', 66, 'long', 'arco')],
      rhythm: [h(0, 1, 'root', 50), h(0.5, 1, 'fifth', 44), h(1, 1, 'octave', 46), h(2, 1, 'third', 46, 'normal', null, 1), h(2.5, 1, 'fifth', 42), h(3, 1, 'octave', 44)],
    },
  },
  chorus: {
    name: 'Grand choir',
    dynamic: 'mf',
    shape: 'build',
    parts: {
      comp: [h(0, 2, 'chord', 54, 'long'), h(2, 2, 'chord', 52, 'long')],
      bass: [h(0, 2, 'root', 70, 'long', 'arco'), h(2, 2, 'fifth', 66, 'long', 'slur')],
      rhythm: [h(0, 1, 'root', 52), h(0.5, 1, 'fifth', 46), h(1, 1, 'octave', 48), h(2, 1, 'third', 48, 'normal', null, 1), h(2.5, 1, 'fifth', 44), h(3, 1, 'octave', 46)],
      counter: [h(0, 4, 'chord', 54, 'long')],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'comp', hits: [h(0, 4, 'chord', 54, 'long')] },
    { where: 'end', role: 'counter', hits: [h(0, 4, 'chord', 56, 'long')] },
    { where: 'end', role: 'bass', hits: [h(0, 4, 'root', 70, 'long', 'arco')] },
  ],
  breakBeforeChorus: null,
  humanize: 3,
  duck: false,
};

/** Velvet lounge: a bossa nova with electric piano, nylon guitar, upright bass and brushes. */
const LOUNGE: StyleDef = {
  name: 'Velvet lounge',
  summary: 'A late-night bossa nova: nylon guitar on the bossa pattern, electric piano sevenths, upright bass on roots and fifths, brushes; soft strings in the last verse.',
  meter: { beats: 4, beatType: 4 },
  qpm: 100,
  instruments: { comp: 'rhodes', bass: 'pizzBass', counter: 'strings', perc: 'brushKit', hook: null, rhythm: 'nylonGuitar', hand: null },
  voicing: { register: 'mid', spread: 'open' },
  verse: {
    name: 'Bossa',
    dynamic: 'mp',
    shape: null,
    parts: {
      rhythm: [h(0, 0.5, 'root', 58), h(0, 0.5, 'chord', 50, 'short'), h(1, 0.5, 'chord', 46, 'short'), h(1.5, 0.5, 'chord', 50, 'short'), h(2, 0.5, 'fifth', 54), h(2.5, 0.5, 'chord', 48, 'short'), h(3.5, 0.5, 'chord', 50, 'short')],
      bass: [h(0, 1.5, 'root', 80), h(1.5, 0.5, 'fifth', 70, 'short'), h(2, 1.5, 'fifth', 76), h(3.5, 0.5, 'root', 70, 'short')],
      perc: [...at8.map((at) => h(at, 0.25, 'brushAccent', at % 1 ? 26 : 34, 'short')), h(0, 0.5, 'kick', 36, 'short'), h(1.5, 0.5, 'rim', 40, 'short'), h(3, 0.5, 'rim', 42, 'short')],
    },
  },
  lift: {
    name: 'Electric piano',
    dynamic: 'mp',
    shape: null,
    parts: {
      rhythm: [h(0, 0.5, 'root', 58), h(0, 0.5, 'chord', 50, 'short'), h(1, 0.5, 'chord', 46, 'short'), h(1.5, 0.5, 'chord', 50, 'short'), h(2, 0.5, 'fifth', 54), h(2.5, 0.5, 'chord', 48, 'short'), h(3.5, 0.5, 'chord', 50, 'short')],
      comp: [h(0, 2, 'seventh', 46, 'long'), h(0, 2, 'ninth', 40, 'long')],
      bass: [h(0, 1.5, 'root', 82), h(1.5, 0.5, 'fifth', 72, 'short'), h(2, 1.5, 'fifth', 78), h(3.5, 0.5, 'root', 72, 'short')],
      perc: [...at8.map((at) => h(at, 0.25, 'brushAccent', at % 1 ? 28 : 36, 'short')), h(0, 0.5, 'kick', 38, 'short'), h(1.5, 0.5, 'rim', 42, 'short'), h(3, 0.5, 'rim', 44, 'short')],
    },
  },
  chorus: {
    name: 'Strings glow',
    dynamic: 'mf',
    shape: null,
    parts: {
      rhythm: [h(0, 0.5, 'root', 60), h(0, 0.5, 'chord', 52, 'short'), h(1, 0.5, 'chord', 48, 'short'), h(1.5, 0.5, 'chord', 52, 'short'), h(2, 0.5, 'fifth', 56), h(2.5, 0.5, 'chord', 50, 'short'), h(3.5, 0.5, 'chord', 52, 'short')],
      comp: [h(0, 2, 'seventh', 50, 'long'), h(0, 2, 'ninth', 44, 'long'), h(2.5, 1, 'chord', 44, 'short')],
      bass: [h(0, 1.5, 'root', 84), h(1.5, 0.5, 'fifth', 74, 'short'), h(2, 1.5, 'fifth', 80), h(3.5, 0.5, 'root', 74, 'short')],
      counter: [h(1.5, 2.5, 'root', 42, 'long')],
      perc: [...at8.map((at) => h(at, 0.25, 'brushAccent', at % 1 ? 30 : 38, 'short')), h(0, 0.5, 'kick', 40, 'short'), h(1.5, 0.5, 'rim', 44, 'short'), h(3, 0.5, 'rim', 46, 'short')],
    },
  },
  cells: () => 'plain',
  fills: [
    { where: 'end', role: 'comp', hits: [h(0, 4, 'seventh', 52, 'long'), h(0, 4, 'ninth', 46, 'long'), h(0, 4, 'chord', 48, 'long')] },
    { where: 'end', role: 'bass', hits: [h(0, 3, 'root', 82)] },
    { where: 'end', role: 'rhythm', hits: [h(0, 3, 'chord', 54, 'long')] },
  ],
  breakBeforeChorus: null,
  humanize: 5,
  duck: false,
};

export const STYLE_DEFS: Record<StyleId, StyleDef> = {
  kpop: KPOP,
  reggae: REGGAE,
  calypso: CALYPSO,
  samba: SAMBA,
  waltz: WALTZ,
  jazz: JAZZ,
  chip: CHIP,
  cathedral: CATHEDRAL,
  brass: BRASS,
  harp: HARP,
  fireside: FIRESIDE,
  shanty: SHANTY,
  pizzicato: PIZZICATO,
  candlelight: CANDLELIGHT,
  lounge: LOUNGE,
};

/* ───────────────────────── Assembly ───────────────────────── */

/** Tile/clip one-bar hits written for `patBarQ` quarters onto bars of `barQ` quarters. */
function fitHits(hits: Hit[], patBarQ: number, barQ: number): Hit[] {
  if (Math.abs(patBarQ - barQ) < EPS) return hits;
  const out: Hit[] = [];
  for (let off = 0; off < barQ - EPS; off += patBarQ) {
    for (const x of hits) {
      const at = x.at + off;
      if (at >= barQ - EPS) continue;
      const dur = Math.min(x.dur, barQ - at);
      if (dur < 0.05) continue;
      if (out.some((o) => o.tone === x.tone && Math.abs(o.at - at) < EPS)) continue;
      out.push({ ...x, at, dur });
    }
  }
  return out;
}

function seedOf(s: string): number {
  let x = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    x ^= s.charCodeAt(i);
    x = Math.imul(x, 0x01000193);
  }
  return (x >>> 0) % 2147483647;
}

/** Which template a period plays: the last period is the chorus, the one before it the lift. */
function roleOfPeriod(i: number, n: number): 'verse' | 'lift' | 'chorus' {
  if (n === 1) return 'chorus';
  if (i === n - 1) return 'chorus';
  if (i === n - 2 && n >= 3) return 'lift';
  return 'verse';
}

const ROLE_LIST: Role[] = ['comp', 'bass', 'counter', 'perc', 'hook', 'rhythm', 'hand'];

export function arrangeStyle(style: StyleId, digest: ScoreDigest, lock: { melody: MelodyPlacement[]; qpm: number } | null): ArrangementPlan {
  const def = STYLE_DEFS[style];
  const defBarQ = def.meter.beats;
  const fit = lock
    ? keepMelody(digest, lock.melody)
    : refitMelody(digest, defBarQ, (i, n) => def.cells(roleOfPeriod(i, n)));
  const barQ = fit.barQ;
  const beatType: 2 | 4 | 8 = digest.meter.beatType === 8 ? 8 : digest.meter.beatType === 2 ? 2 : 4;
  const meter: { beats: number; beatType: 2 | 4 | 8 } = lock ? { beats: digest.meter.beats, beatType } : def.meter;
  const barOf = (q: number) => (q < fit.pickupQ - EPS ? 0 : 1 + Math.floor((q - fit.pickupQ) / barQ + EPS));
  const lastBar = fit.bars;

  const patterns: Pattern[] = [];
  const add = (id: string, role: Role, hits: Hit[]) => {
    patterns.push({ id, role, hits: fitHits(hits, defBarQ, barQ) });
    return id;
  };
  const ids: Record<'verse' | 'lift' | 'chorus', Partial<Record<Role, string>>> = { verse: {}, lift: {}, chorus: {} };
  for (const key of ['verse', 'lift', 'chorus'] as const) {
    for (const role of ROLE_LIST) {
      const hits = def[key].parts[role];
      if (hits) ids[key][role] = add(`${key}-${role}`, role, hits);
    }
  }

  // Sections: one per period, covering bar 0 (pickup) or bar 1 to the last bar.
  const n = fit.periods.length;
  const sections: Section[] = [];
  fit.periods.forEach((p, i) => {
    const key = roleOfPeriod(i, n);
    const t = def[key];
    const from = i === 0 ? (fit.pickupQ > EPS ? 0 : 1) : barOf(p.downQ);
    const next = fit.periods[i + 1];
    const to = next ? barOf(next.downQ) - 1 : lastBar;
    if (to < from) return;
    const pick = (r: Role) => ids[key][r] ?? null;
    sections.push({
      name: t.name,
      fromBar: from,
      toBar: to,
      comp: pick('comp'),
      bass: pick('bass'),
      counter: pick('counter'),
      perc: pick('perc'),
      hook: pick('hook'),
      rhythm: pick('rhythm'),
      hand: pick('hand'),
      dynamic: t.dynamic,
      shape: t.shape,
    });
  });
  // Merge sections whose bars collapsed (very short songs).
  const firstSec = sections[0];
  if (firstSec && firstSec.fromBar > (fit.pickupQ > EPS ? 0 : 1)) firstSec.fromBar = fit.pickupQ > EPS ? 0 : 1;

  const chorusDown = n >= 2 ? fit.periods[n - 1]?.downQ : undefined;
  const fills: ArrangementPlan['fills'] = [];
  def.fills.forEach((f, k) => {
    let bar: number | null = null;
    if (f.where === 'pickup') bar = fit.pickupQ > EPS ? 0 : null;
    else if (f.where === 'end') bar = lastBar;
    else if (chorusDown !== undefined) bar = barOf(chorusDown) - (f.where === 'beforeChorus' ? 1 : 2);
    if (bar === null || bar < 0 || bar > lastBar) return;
    if (fills.some((x) => x.bar === bar && patterns.find((p) => p.id === x.pattern)?.role === f.role)) return;
    fills.push({ bar, pattern: add(`fill-${k}`, f.role, f.hits) });
  });

  const breaks: ArrangementPlan['breaks'] = [];
  if (def.breakBeforeChorus && chorusDown !== undefined) {
    const at = chorusDown - def.breakBeforeChorus.lead;
    if (at > fit.pickupQ + barQ) breaks.push({ at, until: chorusDown, fadeQ: def.breakBeforeChorus.fadeQ });
  }

  const harmony = digest.chords.map((c) => ({ q: fit.map(c.q), symbol: c.symbol })).filter((c, i, a) => i === 0 || c.q > (a[i - 1]?.q ?? -1) + EPS);
  const firstFull = fit.pickupQ;
  const h0 = harmony[0];
  if (h0 && h0.q > firstFull + EPS) harmony.unshift({ q: firstFull, symbol: h0.symbol });
  if (harmony.length === 0) harmony.push({ q: 0, symbol: 'C' });

  const used = new Set(patterns.map((p) => p.role));
  const instruments = { ...def.instruments };
  for (const r of ['hook', 'rhythm', 'hand'] as const) if (!used.has(r)) instruments[r] = null;

  return {
    schema: PLAN_SCHEMA,
    name: def.name,
    summary: def.summary,
    meter,
    qpm: lock ? lock.qpm : def.qpm,
    pickupQ: fit.pickupQ,
    bars: fit.bars,
    finalBarQ: fit.finalBarQ,
    harmony,
    patterns,
    sections,
    fills,
    instruments,
    voicing: def.voicing,
    melody: fit.melody,
    breaks,
    feel: { seed: seedOf(`${style}|${digest.title}`), humanize: def.humanize, duck: def.duck },
  };
}
