/**
 * Plays a melody-only song the way a pianist would: the interpretation layer shapes every melody
 * note (velocity and length) from a PerformancePlan, and the accompaniment layer writes a quiet
 * bass and gentle broken chords bar by bar. The melody's pitches and onsets are never changed:
 * only how loud and how long each note sounds.
 *
 * Pipeline: score → timeline → arrange (guide) → performSong(plan) → engine/renderer → synth.
 */
import { cmp, le, lt, rat, toNumber, type Rat } from '../core/rational';
import { deriveChords, type ArrangedEvent, type Arrangement, type InstrumentKind, type Seat, type Track } from '../arrangement/arrange';
import type { ChordOccurrence, PerformanceTimeline, SoundEvent } from '../performance/timeline';
import type { LoadedSong } from '../load';
import { buildDigest } from '../compose/realise';
import { fallbackPlan, repeatsOf, type PerformSong } from '../../../../shared/perform/director';
import { DYNAMIC_LEVEL, type BarPlan, type PerformancePlan, type PerformStyle, type PhrasePlan } from '../../../../shared/perform/plan';

const num = (r: Rat) => toNumber(r);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
const toMidiVel = (v: number) => clamp(Math.round(v * 127), 1, 127);

/** What the director needs from a loaded song (digest + bar starts). */
export function performSongOf(song: LoadedSong, title = ''): PerformSong {
  return { digest: buildDigest(song, title), barStarts: song.timeline.measures.map((m) => Math.round(num(m.start) * 1000) / 1000) };
}

export function defaultPlan(song: LoadedSong, style: PerformStyle): PerformancePlan {
  return fallbackPlan(performSongOf(song), style);
}

interface StyleSetup {
  guide: InstrumentKind;
  chords: InstrumentKind | null;
  bass: InstrumentKind | null;
  pad: InstrumentKind | null;
  room: 'studio' | 'hall';
}
const STYLE: Record<PerformStyle, StyleSetup> = {
  'solo-piano': { guide: 'grand', chords: 'grand', bass: 'grand', pad: null, room: 'studio' },
  'intimate-acoustic': { guide: 'grand', chords: 'guitar', bass: 'cello', pad: null, room: 'studio' },
  'warm-ensemble': { guide: 'grand', chords: 'grand', bass: 'cello', pad: 'strings', room: 'hall' },
  'as-written': { guide: 'grand', chords: null, bass: null, pad: null, room: 'studio' },
};

/** Song with its arrangement replaced by the performed one (melody-only songs only). */
export function performSong(song: LoadedSong, style: PerformStyle, plan: PerformancePlan | null): LoadedSong {
  const base = song.originalArrangement ?? song.arrangement;
  if (!base.melodyOnly) return song;
  const usePlan = plan && plan.style === style ? plan : defaultPlan({ ...song, arrangement: base }, style);
  return { ...song, originalArrangement: base, arrangement: performArrangement(song, base, style, usePlan) };
}

function performArrangement(song: LoadedSong, base: Arrangement, style: PerformStyle, plan: PerformancePlan): Arrangement {
  const tl = song.timeline;
  const setup = STYLE[style];
  const guideSrc = base.tracks.find((t) => t.seat === 'guide');
  const byId = new Map(tl.events.map((e) => [e.id, e]));
  const guide: Track = {
    seat: 'guide',
    name: 'Melody',
    kind: setup.guide,
    generated: false,
    level: 0.8,
    events: (guideSrc?.events ?? []).map((e) => ({ ...e })),
  };
  const tracks: Track[] = [];
  if (style !== 'as-written') {
    interpretMelody(tl, guide.events, byId, plan, song);
    const chords = tl.chords.length > 0 ? tl.chords : deriveChords(song.score, tl);
    const acc = accompany(tl, chords, guide.events, plan, setup);
    // Solo piano: the left hand (bass) and the chords are one pianist, one seat.
    const oneHand = setup.bass === setup.chords;
    const pianoSeat: Seat = 'piano';
    const chordEvents = oneHand ? [...acc.bass.map((e) => ({ ...e, seat: pianoSeat })), ...acc.chords] : acc.chords;
    if (setup.chords && chordEvents.length) tracks.push({ seat: 'piano', name: setup.chords === 'guitar' ? 'Guitar' : 'Piano', kind: setup.chords, generated: true, level: 0.9, events: chordEvents });
    if (!oneHand && setup.bass && acc.bass.length) tracks.push({ seat: 'bass', name: setup.bass === 'cello' ? 'Cello' : 'Bass', kind: setup.bass, generated: true, level: 0.9, events: acc.bass });
    if (setup.pad && acc.pad.length) tracks.push({ seat: 'glock', name: 'Strings', kind: setup.pad, generated: true, level: 0.8, events: acc.pad });
  }
  tracks.push(guide);
  for (const t of tracks) t.events.sort((a, b) => a.t - b.t || a.midi - b.midi);
  return {
    ...base,
    tracks,
    mode: 'generated',
    room: setup.room,
    perform: { style, plan },
  };
}

/* ───────────────────────── Interpretation ───────────────────────── */

interface MetricPos {
  bar: number;
  /** Beat index in the bar (0-based) and whether the note starts on it. */
  beat: number;
  onBeat: boolean;
}

function metricPos(tl: PerformanceTimeline, start: Rat): MetricPos {
  let bar = 0;
  for (let i = 0; i < tl.measures.length; i++) {
    const m = tl.measures[i];
    if (m && le(m.start, start)) bar = i;
    else break;
  }
  const m = tl.measures[bar];
  const beatQ = num(tl.beatQ);
  const pos = m ? num(start) - num(m.start) : 0;
  // A pickup bar is right-aligned: its first beat is the bar's last beats.
  const full = tl.beatsPerBar * beatQ;
  const offset = m && bar === 0 && tl.pickupBeats > 0 ? full - num(m.duration) : 0;
  const x = (pos + offset) / beatQ;
  const beat = Math.floor(x + 1e-6);
  return { bar, beat, onBeat: Math.abs(x - Math.round(x)) < 1e-3 };
}

/** Metric weight of a note start: downbeat > strong beats > weak beats > subdivisions. */
function metricWeight(p: MetricPos, beatsPerBar: number): number {
  if (!p.onBeat) return -0.27;
  if (p.beat === 0) return 0.03;
  if (beatsPerBar === 3) return p.beat === 2 ? -0.2 : 0;
  if (beatsPerBar === 4) return p.beat === 2 ? -0.04 : -0.2;
  if (beatsPerBar === 6) return p.beat === 3 ? -0.04 : -0.22;
  return -0.2;
}

/**
 * Melody velocity and length for every guide note. The weights are general (meter, phrase
 * contour, repetition, cadence) and were fitted against a pianist's recording; the plan sets the
 * phrase levels, peaks and breathing, so the same rules give every song its own shape.
 */
function interpretMelody(tl: PerformanceTimeline, events: ArrangedEvent[], byId: Map<string, SoundEvent>, plan: PerformancePlan, song: LoadedSong) {
  events.sort((a, b) => a.t - b.t);
  const phrasePlan = new Map<number, PhrasePlan>(plan.phrases.map((p) => [p.index, p]));
  const emphasis = new Map(plan.emphasis.map((e) => [e.id, e.amount]));
  const digest = buildDigest({ ...song, arrangement: { ...song.arrangement, tracks: [{ seat: 'guide', name: '', kind: 'grand', generated: false, level: 1, events }] } }, '');
  const repeats = repeatsOf(digest);
  const vels = events.map((e) => byId.get(e.sourceEventId ?? '')?.velocity ?? e.velocity);
  const sorted = [...vels].sort((a, b) => a - b);
  const medianVel = sorted[Math.floor(sorted.length / 2)] ?? 80;
  const phraseOf = (t: number) => {
    let k = -1;
    tl.phrases.forEach((p, i) => {
      if (p.startSec <= t + 1e-6) k = i;
    });
    return Math.max(0, k);
  };
  // Notes of each phrase, for contour and position.
  const members = new Map<number, number[]>();
  events.forEach((e, i) => {
    const k = tl.phrases.length ? phraseOf(e.t) : Math.floor(i / 12);
    members.set(k, [...(members.get(k) ?? []), i]);
  });
  const gain = plan.contrast / 0.7;
  const lastIdx = events.length - 1;
  for (const [k, idx] of members) {
    const pp = phrasePlan.get(k);
    const level = DYNAMIC_LEVEL[pp?.dynamic ?? 'mp'];
    const midis = idx.map((i) => events[i]?.midi ?? 60);
    const lo = Math.min(...midis);
    const hi = Math.max(...midis);
    const isReturn = (repeats[k] ?? -1) >= 0;
    idx.forEach((i, j) => {
      const e = events[i];
      if (!e) return;
      const src = byId.get(e.sourceEventId ?? '');
      const pos = idx.length > 1 ? j / (idx.length - 1) : 0.5;
      const mp = src ? metricPos(tl, src.start) : { bar: 0, beat: 0, onBeat: true };
      let dev = metricWeight(mp, tl.beatsPerBar);
      dev += 0.108 * (hi > lo ? (e.midi - lo) / (hi - lo) : 0.5);
      dev += (pp?.swell ?? 0.08) * Math.exp(-(((pos - (pp?.peakAt ?? 0.6)) / 0.16) ** 2));
      dev += 0.076 * pos - 0.183 * pos * pos;
      if (j === idx.length - 1) dev -= 0.117;
      const prev = events[i - 1];
      if (prev && prev.midi === e.midi) dev -= 0.081;
      if (src && num(src.duration) <= num(tl.beatQ) / 4 + 1e-6) dev -= 0.028;
      dev += 0.073 * ((e.midi - 65) / 12);
      if (isReturn) dev -= 0.037;
      if (i === lastIdx) dev -= 0.05;
      const written = (vels[i] ?? medianVel) / medianVel;
      const v = (level + gain * dev + (emphasis.get(e.sourceEventId ?? '') ?? 0)) * written;
      e.velocity = toMidiVel(clamp(v, 0.2, 1));

      // Length: connected notes hold almost to the next onset; a breath before the next phrase.
      const next = events[i + 1];
      const writtenDur = e.dur;
      if (!next) {
        e.tech = 'ring';
        return;
      }
      const ioi = next.t - e.t;
      const breathe = j === idx.length - 1 && (pp?.breathAfter ?? true);
      if (breathe) e.dur = Math.max(0.05, Math.min(writtenDur, ioi) * plan.breath);
      else if (writtenDur < ioi - 1e-3) e.dur = writtenDur * plan.legato;
      else e.dur = ioi * plan.legato;
    });
  }
}

/* ───────────────────────── Accompaniment ───────────────────────── */

interface Accompaniment {
  chords: ArrangedEvent[];
  bass: ArrangedEvent[];
  pad: ArrangedEvent[];
}

/** Triad (plus 7th when written) voicings in [lo, hi], low to high. */
function voicings(pcs: number[], lo: number, hi: number): number[][] {
  const tones = pcs.slice(0, pcs.length >= 4 ? 4 : 3);
  const out: number[][] = [];
  for (let root = lo; root <= hi; root++) {
    const pc = ((root % 12) + 12) % 12;
    if (!tones.includes(pc)) continue;
    const start = tones.indexOf(pc);
    const v = [root];
    for (let k = 1; k < tones.length; k++) {
      const t = tones[(start + k) % tones.length] ?? 0;
      let m = (v[v.length - 1] ?? root) + 1;
      while (((m % 12) + 12) % 12 !== t) m++;
      v.push(m);
    }
    if ((v[v.length - 1] ?? 0) <= hi) out.push(tones.length === 4 ? v.filter((_, i) => i !== 2) : v);
  }
  return out;
}

const centre = (v: number[]) => v.reduce((s, x) => s + x, 0) / Math.max(1, v.length);

function accompany(tl: PerformanceTimeline, chords: ChordOccurrence[], melody: ArrangedEvent[], plan: PerformancePlan, setup: StyleSetup): Accompaniment {
  const out: Accompaniment = { chords: [], bass: [], pad: [] };
  if (chords.length === 0) return out;
  const barPlan = new Map<number, BarPlan>(plan.bars.map((b) => [b.bar, b]));
  const phrasePlan = new Map<number, PhrasePlan>(plan.phrases.map((p) => [p.index, p]));
  const chordAt = (q: Rat) => {
    let found: ChordOccurrence | undefined;
    for (const c of chords) if (le(c.start, q) && lt(q, c.end)) found = c;
    return found;
  };
  const phraseAt = (sec: number) => {
    let k = 0;
    tl.phrases.forEach((p, i) => {
      if (p.startSec <= sec + 1e-6) k = i;
    });
    return k;
  };
  const beatQ = num(tl.beatQ);
  const per = tl.beatsPerBar;
  const sec = (q: number) => {
    let seg = tl.tempo[0];
    for (const s of tl.tempo) if (num(s.start) <= q + 1e-9) seg = s;
    return seg ? seg.startSec + ((q - num(seg.start)) * 60) / seg.qpm : 0;
  };
  const melodyLowAt = (t0: number, t1: number) => {
    const ns = melody.filter((m) => m.t < t1 - 1e-6 && m.t + m.dur > t0 + 1e-6);
    return ns.length ? Math.min(...ns.map((m) => m.midi)) : tl.range.min;
  };
  const accVel = plan.accompaniment;
  let prevVoicing: number[] | null = null;
  let prevBass: number | null = null;
  let n = 0;
  const push = (list: ArrangedEvent[], seat: Seat, midi: number, t: number, dur: number, vel: number, tech?: string) => {
    list.push({ id: `p:${seat}:${n++}`, seat, midi, percussion: false, t, dur: Math.max(0.05, dur), velocity: toMidiVel(vel), generated: true, ...(tech ? { tech } : {}) });
  };
  const lastBar = tl.measures.length - 1;

  tl.measures.forEach((m, b) => {
    const bp = barPlan.get(b) ?? { bar: b, figure: 'broken-rise', inversion: null, pedal: true };
    if (bp.figure === 'rest') return;
    const mStart = num(m.start);
    const mEnd = mStart + num(m.duration);
    const t0 = m.startSec;
    const t1 = m.endSec;
    const c = chordAt(m.start);
    if (!c) return;
    const pp = phrasePlan.get(phraseAt(t0 + 0.01));
    const lift = pp?.accompaniment ?? 1;
    const isFinal = b === lastBar;
    const ring = isFinal ? plan.finalRing : 0;

    // Bass: lowest chord tone nearest the last one, a hair after the downbeat.
    const cands = [36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50].filter((x) => x % 12 === c.bassPc);
    const bassMidi = cands.reduce((best, x) => (Math.abs(x - (prevBass ?? 41)) < Math.abs(best - (prevBass ?? 41)) ? x : best), cands[0] ?? 41);
    prevBass = bassMidi;
    // A chord change inside the bar gets its own bass note.
    const changes = chords.filter((x) => cmp(x.start, m.start) > 0 && num(x.start) < mEnd - 1e-6);
    const bassEnd = changes[0] ? changes[0].startSec : t1;
    if (setup.bass) {
      push(out.bass, 'bass', bassMidi, t0 + 0.012, (bassEnd - t0) * (bp.pedal ? 0.98 : 0.88) + ring, plan.bass * Math.sqrt(lift) * (isFinal ? 0.9 : 1), isFinal ? 'ring' : undefined);
      for (const ch of changes) {
        push(out.bass, 'bass', placeNear(ch.bassPc, bassMidi), ch.startSec + 0.012, (t1 - ch.startSec) * 0.95, plan.bass * 0.9 * Math.sqrt(lift));
      }
    }
    if (bp.figure === 'bass-only') return;

    const at = (beat: number) => mStart + beat * beatQ;
    const voiceFor = (q: number) => {
      const ch = chordAt(rat(Math.round(q * 960), 960)) ?? c;
      const top = Math.min(64, melodyLowAt(sec(q), sec(Math.min(mEnd, q + beatQ))) - 3);
      const lo = Math.max(48, bassMidi + 7);
      let vs = voicings(ch.pcs, lo, Math.max(lo + 7, top));
      if (vs.length === 0) vs = voicings(ch.pcs, 45, 64);
      if (bp.inversion !== null && vs.length) {
        const inv = vs.filter((v) => ((v[0] ?? 0) % 12) === (ch.pcs[bp.inversion ?? 0] ?? -1));
        if (inv.length) vs = inv;
      }
      const ref = prevVoicing ? centre(prevVoicing) : 55;
      const best = vs.reduce((a, v) => (Math.abs(centre(v) - ref) < Math.abs(centre(a) - ref) ? v : a), vs[0] ?? [53, 57, 60]);
      prevVoicing = best;
      return best;
    };
    const until = (t: number) => (bp.pedal ? t1 - t : 0) + ring;
    const step = beatQ / 2;
    const v = accVel * lift;
    const list = out.chords;
    switch (bp.figure) {
      case 'broken-rise': {
        const vc = voiceFor(mStart);
        const [a, bb, cc] = [vc[0] ?? 53, vc[1] ?? 57, vc[2] ?? 60];
        // Low note off the downbeat, then the upper voices fill in: arpeggio blooming to a chord.
        const hits: [number, number[]][] =
          per === 3
            ? [[at(0.5), [a]], [at(1), [bb, cc]], [at(2), [a, bb, cc]]]
            : per === 4
              ? [[at(0.5), [a]], [at(1), [bb, cc]], [at(2), [a, bb, cc]], [at(3), [bb, cc]]]
              : [[at(0.5), [a]], [at(1), [bb, cc]]];
        hits.forEach(([q, midis], k) => {
          if (q >= mEnd - 1e-6) return;
          const t = sec(q);
          const thin = midis.length > 1 ? 0.86 : 1;
          midis.forEach((midi, j) =>
            push(list, 'piano', midi, t + j * 0.007, Math.max(sec(q + step * 2) - t, until(t)), v * thin * (q % beatQ === 0 ? 1 : 0.9) * (1 - 0.05 * k))
          );
        });
        break;
      }
      case 'broken-wave': {
        const vc = voiceFor(mStart);
        const order = [vc[0], vc[1], vc[2], vc[1], vc[0], vc[1], vc[2]].filter((x): x is number => x !== undefined);
        for (let k = 0; k < per * 2 - 1; k++) {
          const q = mStart + step * (k + 1);
          if (q >= mEnd - 1e-6) break;
          const t = sec(q);
          const midi = order[k % order.length] ?? 57;
          push(list, 'piano', midi, t, Math.max(sec(q + step * 1.6) - t, until(t)), v * ((k + 1) % 2 === 0 ? 1 : 0.86) * (k === 2 ? 1.05 : 1));
        }
        break;
      }
      case 'dyads': {
        for (let beat = 1; beat < per; beat++) {
          const q = at(beat);
          if (q >= mEnd - 1e-6) break;
          const vc = voiceFor(q);
          const t = sec(q);
          const pair = vc.slice(-2);
          pair.forEach((midi, k) => push(list, 'piano', midi, t + k * 0.008, sec(q + beatQ * 0.9) - t, v * (beat === per - 1 ? 0.88 : 0.96) * (k ? 0.92 : 1)));
        }
        break;
      }
      case 'held': {
        const vc = voiceFor(mStart);
        vc.forEach((midi, k) => {
          const t = t0 + 0.03 + k * 0.022;
          push(list, 'piano', midi, t, t1 - t + ring, v * (0.95 - 0.04 * k), isFinal ? 'ring' : undefined);
        });
        break;
      }
      default:
        break;
    }
    if (setup.pad) {
      const vc = prevVoicing ?? voiceFor(mStart);
      vc.forEach((midi) => push(out.pad, 'glock', midi + 12 <= 72 ? midi : midi - 12, t0, t1 - t0 + ring, 0.22 * lift));
    }
  });
  return out;
}

function placeNear(pc: number, near: number): number {
  let best = near;
  let bestD = Infinity;
  for (let m = near - 6; m <= near + 6; m++) {
    if (((m % 12) + 12) % 12 === pc && Math.abs(m - near) < bestD) {
      best = m;
      bestD = Math.abs(m - near);
    }
  }
  return best;
}
