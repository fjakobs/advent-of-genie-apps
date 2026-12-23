/**
 * The deterministic musical director: a complete PerformancePlan from the song alone, used until
 * (or instead of) the AI director's plan. Same song in → same plan out.
 */
import type { ScoreDigest } from '../compose/plan';
import { PERFORMANCE_SCHEMA, type BarPlan, type Dynamic, type Figure, type PerformancePlan, type PerformStyle, type PhrasePlan } from './plan';

/** What the director sees: the score digest plus the start (quarter notes) of every bar played. */
export interface PerformSong {
  digest: ScoreDigest;
  barStarts: number[];
}

/** Bar index (performance order) of a position in quarter notes. */
export function barOf(s: PerformSong, q: number): number {
  let b = 0;
  for (let i = 0; i < s.barStarts.length; i++) if ((s.barStarts[i] ?? 0) <= q + 1e-6) b = i;
  return b;
}

/** Phrase index of each digest phrase whose pitches+rhythm repeat an earlier phrase (else -1). */
export function repeatsOf(d: ScoreDigest): number[] {
  const sig = d.phrases.map((p) =>
    d.melody
      .filter((n) => n.q >= p.q - 1e-6 && n.q < p.endQ - 1e-6)
      .map((n) => `${n.midi}:${n.dur.toFixed(3)}`)
      .join(' ')
  );
  return sig.map((s, i) => (s ? sig.findIndex((t, j) => j < i && t === s) : -1));
}

const FIGURE_CYCLES: Record<'opening' | 'contrast' | 'return', Figure[]> = {
  opening: ['broken-rise', 'broken-wave', 'dyads', 'held'],
  contrast: ['broken-wave', 'broken-rise', 'broken-wave', 'held'],
  return: ['held', 'broken-rise', 'dyads', 'held'],
};

export function fallbackPlan(song: PerformSong, style: PerformStyle): PerformancePlan {
  const d = song.digest;
  const repeats = repeatsOf(d);
  const means = d.phrases.map((p) => {
    const ns = d.melody.filter((n) => n.q >= p.q - 1e-6 && n.q < p.endQ - 1e-6);
    return ns.length ? ns.reduce((s, n) => s + n.midi, 0) / ns.length : 60;
  });
  const highest = Math.max(...means, 0);
  const phrases: PhrasePlan[] = d.phrases.map((p, i) => {
    const ns = d.melody.filter((n) => n.q >= p.q - 1e-6 && n.q < p.endQ - 1e-6);
    const top = ns.reduce((b, n, k) => (n.midi > (ns[b]?.midi ?? -1) ? k : b), 0);
    const isReturn = (repeats[i] ?? -1) >= 0;
    const isContrast = !isReturn && i > 0 && (means[i] ?? 0) >= highest - 0.5 && highest > (means[0] ?? 0) + 1;
    const dynamic: Dynamic = isContrast ? 'mf' : 'mp';
    return {
      index: i,
      dynamic,
      peakAt: ns.length > 1 ? top / (ns.length - 1) : 0.5,
      swell: isContrast ? 0.1 : 0.08,
      breathAfter: i < d.phrases.length - 1,
      accompaniment: isContrast ? 1.12 : isReturn ? 0.88 : 1,
    };
  });

  const n = song.barStarts.length;
  const bars: BarPlan[] = [];
  const phraseOfBar = (b: number) => {
    const at = d.phrases.findIndex((p) => barOf(song, p.endQ - 1e-3) >= b);
    return at < 0 ? d.phrases.length - 1 : at;
  };
  let prevPhrase = -1;
  let k = 0;
  for (let b = 0; b < n; b++) {
    if (b === 0 && d.pickupQ > 0 && song.barStarts.length > 1) {
      // The pickup is the singer's (or the melody's) alone.
      bars.push({ bar: b, figure: 'rest', inversion: null, pedal: false });
      continue;
    }
    const pi = phraseOfBar(b);
    if (pi !== prevPhrase) {
      k = 0;
      prevPhrase = pi;
    }
    const isReturn = (repeats[pi] ?? -1) >= 0;
    const isContrast = phrases[pi]?.dynamic === 'mf';
    const cycle = FIGURE_CYCLES[isReturn ? 'return' : isContrast ? 'contrast' : 'opening'];
    const last = b === n - 1;
    const figure: Figure = last ? 'held' : (cycle[k % cycle.length] ?? 'broken-rise');
    bars.push({ bar: b, figure, inversion: null, pedal: figure !== 'dyads' });
    k++;
  }

  return {
    schema: PERFORMANCE_SCHEMA,
    style,
    character: 'Warm and unhurried, shaped like a singer would phrase it.',
    contrast: 0.7,
    legato: 0.97,
    breath: 0.7,
    accompaniment: style === 'warm-ensemble' ? 0.32 : 0.3,
    bass: 0.43,
    finalRing: 2.4,
    phrases,
    bars,
    emphasis: [],
  };
}
