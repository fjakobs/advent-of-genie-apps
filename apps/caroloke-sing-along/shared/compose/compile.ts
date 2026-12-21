/**
 * The Compose compiler: checks an ArrangementPlan against the song it arranges and turns it into
 * note events (quarters from the start). Every rule a musician would reject is a concrete error
 * string, so the server can send them back to the arranger for one repair call, and the browser
 * re-runs the same code before anything is previewed.
 */
import {
  PERC_KEY,
  PERC_TONES,
  PLAYABLE,
  ROLE_SEAT,
  ROLES,
  type ArrangementPlan,
  type DigestNote,
  type Hit,
  type MelodyPlacement,
  type Role,
  type ScoreDigest,
} from './plan';

export interface PlacedMelody extends DigestNote {
  /** Arranged position (quarters) and length. */
  aq: number;
  adur: number;
}

export interface BackingNote {
  role: Role;
  midi: number;
  q: number;
  dur: number;
  vel: number;
  perc: boolean;
}

export interface CompiledChord {
  q: number;
  endQ: number;
  symbol: string;
  rootPc: number;
  bassPc: number;
  pcs: number[];
  intervals: number[];
}

export interface CompiledPlan {
  ok: boolean;
  errors: string[];
  barQ: number;
  beatQ: number;
  totalQ: number;
  bars: { index: number; q: number; len: number }[];
  melody: PlacedMelody[];
  backing: BackingNote[];
  chords: CompiledChord[];
}

export interface CompileOptions {
  /** "Keep my singing rhythm": these placements (and tempo) replace the plan's. */
  lock?: { melody: MelodyPlacement[]; qpm: number } | null;
}

const EPS = 1e-6;
const GRID = 48; // quarters are divisible into 16ths and 12ths (triplet 8ths)
const onGrid = (x: number) => Math.abs(x * GRID - Math.round(x * GRID)) < 1e-4;
const fmt = (x: number) => String(Math.round(x * 1000) / 1000);
const pcMod = (n: number) => ((n % 12) + 12) % 12;

const STEP_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const QUALITY: Record<string, number[]> = {
  '': [0, 4, 7],
  m: [0, 3, 7],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  dim: [0, 3, 6],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  aug: [0, 4, 8],
  sus4: [0, 5, 7],
  sus2: [0, 2, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  '9': [0, 4, 7, 10, 14],
  add9: [0, 4, 7, 14],
  '7sus4': [0, 5, 7, 10],
};

/** "F", "Dm7", "C7/E", "Bbmaj7" → pitch classes; null when not a chord we can voice. */
export function parseChord(symbol: string): { rootPc: number; bassPc: number; pcs: number[]; intervals: number[] } | null {
  const m = /^([A-G])(b|#)?([a-z0-9]*)(?:\/([A-G])(b|#)?)?$/.exec(symbol.trim());
  if (!m) return null;
  const iv = QUALITY[m[3] ?? ''];
  if (!iv) return null;
  const acc = (a: string | undefined) => (a === 'b' ? -1 : a === '#' ? 1 : 0);
  const rootPc = pcMod((STEP_PC[m[1] ?? 'C'] ?? 0) + acc(m[2]));
  const bassPc = m[4] ? pcMod((STEP_PC[m[4]] ?? 0) + acc(m[5])) : rootPc;
  return { rootPc, bassPc, pcs: iv.map((i) => pcMod(rootPc + i)), intervals: iv };
}

export function beatUnitOf(meter: { beats: number; beatType: number }): number {
  return meter.beatType === 8 && meter.beats % 3 === 0 && meter.beats > 3 ? 1.5 : 4 / meter.beatType;
}

/** Lowest midi ≥ lo with pitch class pc. */
const atOrAbove = (pc: number, lo: number) => lo + pcMod(pc - lo);
/** Highest midi ≤ hi with pitch class pc. */
const atOrBelow = (pc: number, hi: number) => hi - pcMod(hi - pc);

const PERC_MAP = new Map<string, number>(Object.entries(PERC_KEY));
const DYN: Record<string, number> = { pp: 0.55, p: 0.7, mp: 0.82, mf: 0.92, f: 1 };

export function compilePlan(digest: ScoreDigest, plan: ArrangementPlan, opts: CompileOptions = {}): CompiledPlan {
  const errors: string[] = [];
  const err = (s: string) => {
    if (errors.length < 40) errors.push(s);
  };
  const lock = opts.lock ?? null;
  const qpm = lock ? lock.qpm : plan.qpm;
  const barQ = (plan.meter.beats * 4) / plan.meter.beatType;
  const beatQ = beatUnitOf(plan.meter);

  // 1. Bars.
  const bars: CompiledPlan['bars'] = [];
  if (plan.pickupQ > EPS) {
    if (plan.pickupQ >= barQ - EPS) err(`pickupQ ${fmt(plan.pickupQ)} must be shorter than one ${plan.meter.beats}/${plan.meter.beatType} bar (${fmt(barQ)} quarters).`);
    if (!onGrid(plan.pickupQ)) err(`pickupQ ${fmt(plan.pickupQ)} is not on the 16th/triplet grid.`);
    bars.push({ index: 0, q: 0, len: plan.pickupQ });
  }
  if (plan.finalBarQ !== null && plan.finalBarQ > barQ + EPS) err(`finalBarQ ${fmt(plan.finalBarQ)} is longer than a bar (${fmt(barQ)}).`);
  let pos = plan.pickupQ > EPS ? plan.pickupQ : 0;
  for (let b = 1; b <= plan.bars; b++) {
    const len = b === plan.bars && plan.finalBarQ !== null ? plan.finalBarQ : barQ;
    bars.push({ index: b, q: pos, len });
    pos += len;
  }
  const totalQ = pos;
  const barAt = (q: number) => {
    let found = bars[0];
    for (const b of bars) if (b.q <= q + EPS) found = b;
    return found;
  };

  // 2. Melody: every sung note exactly once, in lyric order, same pitch.
  const placements = lock ? lock.melody : plan.melody;
  const byId = new Map<string, MelodyPlacement>();
  for (const p of placements) {
    if (byId.has(p.id)) err(`melody id ${p.id} is placed twice.`);
    byId.set(p.id, p);
  }
  const known = new Set(digest.melody.map((n) => n.id));
  for (const p of placements) if (!known.has(p.id)) err(`melody id ${p.id} is not a note of this song.`);
  const melody: PlacedMelody[] = [];
  let missing = 0;
  for (const n of digest.melody) {
    const p = byId.get(n.id);
    if (!p) {
      missing++;
      if (missing <= 6) err(`missing melody note ${n.id}${n.syl ? ` (syllable "${n.syl}")` : ''}: every sung note must be placed.`);
      continue;
    }
    melody.push({ ...n, aq: p.q, adur: p.dur });
  }
  if (missing > 6) err(`${missing} melody notes are missing in total.`);
  for (let i = 0; i < melody.length; i++) {
    const m = melody[i];
    if (!m) continue;
    const prev = melody[i - 1];
    if (!onGrid(m.aq) || !onGrid(m.adur)) err(`melody ${m.id} q=${fmt(m.aq)} dur=${fmt(m.adur)} is off the 16th/triplet grid.`);
    if (m.aq + m.adur > totalQ + EPS) err(`melody ${m.id} ends at ${fmt(m.aq + m.adur)}, after the last bar (${fmt(totalQ)}).`);
    if ((m.adur * 60) / qpm < 0.09) err(`melody ${m.id} lasts ${fmt(m.adur)} quarters: too short to sing at ${Math.round(qpm)} QPM.`);
    if (prev) {
      if (m.aq < prev.aq + prev.adur - EPS)
        err(`melody ${m.id} (q=${fmt(m.aq)}) starts before ${prev.id} ends (${fmt(prev.aq + prev.adur)}): notes must keep lyric order without overlapping.`);
      if (m.cont && Math.abs(m.aq - (prev.aq + prev.adur)) > EPS)
        err(`melody ${m.id} continues the syllable of ${prev.id}; it must start exactly at ${fmt(prev.aq + prev.adur)} so the syllable stays sustained.`);
      if (!lock && m.phrase && prev.phrase && m.phrase !== prev.phrase) {
        const srcGap = m.q - (prev.q + prev.dur);
        const newGap = m.aq - (prev.aq + prev.adur);
        if (srcGap >= 0.5 - EPS && newGap < 0.25 - EPS) err(`no breath before ${m.phrase}: the original leaves ${fmt(srcGap)} quarters, keep at least 0.25.`);
      }
    }
    if (!lock && m.down && m.syl) {
      const bar = barAt(m.aq);
      const inBar = bar ? m.aq - bar.q + (bar.index === 0 ? barQ - bar.len : 0) : m.aq;
      if (!onBeat(inBar, beatQ)) err(`stressed syllable "${m.syl}" (${m.id}) lands off the beat at q=${fmt(m.aq)}; put it on a beat.`);
    }
  }

  // 3. Harmony.
  const chords: CompiledChord[] = [];
  plan.harmony.forEach((h, i) => {
    const c = parseChord(h.symbol);
    if (!c) return err(`chord "${h.symbol}" is not a supported symbol (use e.g. F, Dm, C7, Bbmaj7, Gm7, C/E).`);
    const prev = plan.harmony[i - 1];
    if (prev && h.q < prev.q - EPS) err(`harmony is not in time order at q=${fmt(h.q)}.`);
    if (h.q >= totalQ - EPS) err(`chord ${h.symbol} at q=${fmt(h.q)} is after the end (${fmt(totalQ)}).`);
    if (!onGrid(h.q)) err(`chord ${h.symbol} at q=${fmt(h.q)} is off the grid.`);
    chords.push({ q: h.q, endQ: totalQ, symbol: h.symbol, ...c });
  });
  chords.forEach((c, i) => {
    const next = chords[i + 1];
    if (next) c.endQ = next.q;
  });
  const firstFull = bars.find((b) => b.index === 1);
  if (chords[0] && firstFull && chords[0].q > firstFull.q + EPS) err(`the first chord must start by bar 1 (q=${fmt(firstFull.q)}).`);
  const chordAt = (q: number) => {
    let f: CompiledChord | undefined;
    for (const c of chords) if (c.q <= q + EPS) f = c;
    return f ?? chords[0];
  };

  // 4. Patterns, sections, fills, instruments.
  const patterns = new Map(plan.patterns.map((p) => [p.id, p]));
  if (patterns.size !== plan.patterns.length) err('pattern ids must be unique.');
  const percSet = new Set<string>(PERC_TONES);
  for (const p of plan.patterns) {
    p.hits.forEach((h, k) => {
      if (h.at >= barQ - EPS || h.at + h.dur > barQ + EPS)
        err(`pattern ${p.id} hit ${k} (at ${fmt(h.at)}, dur ${fmt(h.dur)}) does not fit a ${fmt(barQ)}-quarter bar.`);
      if (!onGrid(h.at) || !onGrid(h.dur)) err(`pattern ${p.id} hit ${k} is off the 16th/triplet grid.`);
      const isPerc = percSet.has(h.tone);
      if (p.role === 'perc' && !isPerc) err(`pattern ${p.id} is percussion but hit ${k} uses pitched tone "${h.tone}".`);
      if (p.role !== 'perc' && isPerc) err(`pattern ${p.id} (${p.role}) uses drum tone "${h.tone}".`);
      if (h.tone === 'approach' && p.role !== 'bass') err(`pattern ${p.id}: "approach" is only for the bass.`);
    });
    const sorted = [...p.hits].sort((a, b) => a.at - b.at);
    for (let k = 1; k < sorted.length; k++) {
      const a = sorted[k - 1];
      const b = sorted[k];
      if (a && b && a.tone === b.tone && Math.abs(a.at - b.at) < EPS) err(`pattern ${p.id} hits the same ${a.tone} twice at ${fmt(a.at)}.`);
    }
  }
  const sections = [...plan.sections].sort((a, b) => a.fromBar - b.fromBar);
  let expect = sections[0]?.fromBar === 0 ? 0 : 1;
  for (const s of sections) {
    if (s.toBar < s.fromBar) err(`section "${s.name}" ends before it starts.`);
    if (s.fromBar !== expect) err(`sections must cover bars 1–${plan.bars} without gaps or overlaps; "${s.name}" starts at ${s.fromBar}, expected ${expect}.`);
    expect = s.toBar + 1;
    for (const role of ROLES) {
      const id = s[role];
      if (id === null) continue;
      const p = patterns.get(id);
      if (!p) err(`section "${s.name}" uses unknown ${role} pattern "${id}".`);
      else if (p.role !== role) err(`section "${s.name}" puts ${p.role} pattern "${id}" in the ${role} slot.`);
    }
  }
  if (expect !== plan.bars + 1) err(`sections cover bars up to ${expect - 1}, but the arrangement has ${plan.bars} bars.`);
  for (const f of plan.fills) {
    if (f.bar > plan.bars) err(`fill at bar ${f.bar} is after the last bar.`);
    if (!patterns.has(f.pattern)) err(`fill at bar ${f.bar} uses unknown pattern "${f.pattern}".`);
  }
  for (const role of ROLES) {
    const kind = plan.instruments[role];
    const seat = ROLE_SEAT[role];
    if (!PLAYABLE[seat].includes(kind)) err(`instrument "${kind}" can't play the ${role} part; choose one of ${PLAYABLE[seat].join(', ')}.`);
  }
  const lastMelody = melody[melody.length - 1];
  if (lastMelody && totalQ - (lastMelody.aq + lastMelody.adur) > barQ * 2 + EPS) err('the arrangement runs more than two bars past the last sung note.');

  // 5. Events.
  const backing: BackingNote[] = [];
  const compTop = Math.max(50, Math.min({ low: 57, mid: 62, high: 67 }[plan.voicing.register], digest.range.low - 1));
  const counterLo = plan.instruments.counter === 'strings' ? Math.max(digest.range.low, 62) : 79;
  const sectionOf = (bar: number) => sections.find((s) => s.fromBar <= bar && bar <= s.toBar);
  let lastBass = 41;
  if (errors.length === 0) {
    for (const bar of bars) {
      const sec = sectionOf(bar.index);
      if (!sec) continue;
      const shift = bar.index === 0 ? barQ - bar.len : 0; // pickup: the end of a bar
      const fillHere = plan.fills.filter((f) => f.bar === bar.index).map((f) => patterns.get(f.pattern));
      for (const role of ROLES) {
        const fill = fillHere.find((p) => p?.role === role);
        const id = sec[role];
        const pat = fill ?? (id ? patterns.get(id) : undefined);
        if (!pat) continue;
        for (const h of pat.hits) {
          const at = h.at - shift;
          if (at < -EPS || at >= bar.len - EPS) continue;
          const q = bar.q + at;
          const dur = Math.min(h.dur, bar.len - at) * (h.art === 'short' ? 0.45 : h.art === 'long' ? 1 : 0.85);
          const vel = Math.max(1, Math.min(127, Math.round(h.vel * (DYN[sec.dynamic] ?? 0.9))));
          if (role === 'perc') {
            backing.push({ role, midi: PERC_MAP.get(h.tone) ?? 38, q, dur, vel, perc: true });
            continue;
          }
          const c = chordAt(q);
          if (!c) continue;
          for (const midi of pitchesFor(role, h, c, { compTop, counterLo, spread: plan.voicing.spread, lastBass, next: chordAt(q + h.dur + EPS) })) {
            backing.push({ role, midi, q, dur, vel, perc: false });
            if (role === 'bass') lastBass = midi;
          }
        }
      }
    }
    // Collisions: identical attacks merge; a sustained note re-struck on the same pitch is cut;
    // the counter-line may not double a sung note in unison while it sounds.
    backing.sort((a, b) => a.q - b.q || a.midi - b.midi);
    const seen = new Set<string>();
    const open = new Map<string, BackingNote>();
    for (let i = 0; i < backing.length; i++) {
      const e = backing[i];
      if (!e) continue;
      const key = `${e.role}|${e.midi}|${Math.round(e.q * GRID)}`;
      if (seen.has(key)) {
        backing.splice(i--, 1);
        continue;
      }
      seen.add(key);
      const k2 = `${e.role}|${e.midi}`;
      const o = open.get(k2);
      if (o && o.q + o.dur > e.q + EPS) o.dur = Math.max(0.05, e.q - o.q);
      open.set(k2, e);
    }
    let unison = 0;
    for (const e of backing) {
      if (e.role !== 'counter') continue;
      const clash = melody.find((m) => m.midi === e.midi && m.aq < e.q + e.dur - EPS && e.q < m.aq + m.adur - EPS);
      if (clash && ++unison <= 4) err(`the counter-line doubles the sung ${clash.syl ? `"${clash.syl}"` : 'note'} in unison at q=${fmt(e.q)}; answer between sung notes instead.`);
    }
  }

  return { ok: errors.length === 0, errors, barQ, beatQ, totalQ, bars, melody, backing, chords };
}

function onBeat(inBar: number, beatQ: number): boolean {
  const k = inBar / beatQ;
  return Math.abs(k - Math.round(k)) < 1e-4;
}

function pitchesFor(
  role: Role,
  h: Hit,
  c: CompiledChord,
  ctx: { compTop: number; counterLo: number; spread: 'close' | 'open'; lastBass: number; next: CompiledChord | undefined }
): number[] {
  const degree = (tone: string): number | null => {
    const iv = (n: number) => (c.intervals.includes(n) ? n : null);
    switch (tone) {
      case 'root':
      case 'octave':
        return 0;
      case 'third':
        return iv(3) ?? iv(4) ?? iv(5) ?? 4;
      case 'fifth':
        return iv(7) ?? iv(6) ?? iv(8) ?? 7;
      case 'seventh':
        return iv(10) ?? iv(11) ?? iv(9) ?? 10;
      case 'sixth':
        return 9;
      case 'ninth':
        return 2;
      default:
        return null;
    }
  };
  if (role === 'bass') {
    if (h.tone === 'approach') {
      const target = ctx.next?.bassPc ?? c.bassPc;
      const t = atOrAbove(target, 36);
      const from = t - 1 >= 36 ? t - 1 : t + 1;
      return [from];
    }
    const d = degree(h.tone);
    const base = h.tone === 'root' ? c.bassPc : pcMod(c.rootPc + (d ?? 0));
    // Nearest to the previous bass note, inside 36–55 ("melodic bass" stays smooth).
    const lo = atOrAbove(base, 36);
    const cands = [lo, lo + 12].filter((m) => m <= 55);
    let pick = cands.reduce((a, b) => (Math.abs(b - ctx.lastBass) < Math.abs(a - ctx.lastBass) ? b : a), lo);
    if (h.tone === 'octave' && pick + 12 <= 60) pick += 12;
    return [pick];
  }
  if (role === 'comp') {
    if (h.tone === 'chord' || h.tone === 'upper') {
      const tones = c.intervals.filter((i) => i < 12).slice(0, 4).map((i) => pcMod(c.rootPc + i));
      const voiced = tones.map((pc) => atOrBelow(pc, ctx.compTop)).sort((a, b) => a - b);
      if (ctx.spread === 'open' && voiced.length >= 3) {
        const second = voiced.length - 2;
        const v = voiced[second];
        if (v !== undefined) voiced[second] = v - 12;
        voiced.sort((a, b) => a - b);
      }
      return h.tone === 'upper' ? voiced.slice(-2) : voiced;
    }
    const d = degree(h.tone);
    return d === null ? [] : [atOrBelow(pcMod(c.rootPc + d), ctx.compTop)];
  }
  // counter
  const d = degree(h.tone === 'chord' || h.tone === 'upper' ? 'third' : h.tone);
  return d === null ? [] : [atOrAbove(pcMod(c.rootPc + d), ctx.counterLo)];
}

/** One-line musical description of a plan (for the chat model's context and the UI). */
export function describePlan(plan: ArrangementPlan): string {
  const roles = ROLES.map((r) => `${r}: ${plan.instruments[r]}`).join(', ');
  return `${plan.name} — ${plan.meter.beats}/${plan.meter.beatType} at ${Math.round(plan.qpm)} QPM; ${roles}. ${plan.summary}`;
}
