/**
 * Performance layer: a small, bounded, reproducible description of *how* the written notes are
 * played (dynamics, articulation, releases, balance, room). It never changes the score, pitches,
 * meter, lyric mapping, count-in, tempo map, style or arrangement. Guide onsets are never moved;
 * accompaniment offsets are bounded to ±12 ms and never accumulate.
 *
 * The EXACT patch is the identity: rendering with it is bit-identical to the original playback.
 */
import { z } from 'zod';
import { isRecord } from './json';
import { jsonSchemaOf } from '../compose/plan';

export const PERFORMANCE_SCHEMA = 'caroloke.performance/1';
export const MAX_OFFSET_MS = 12;

const n = (min: number, max: number, what: string) => z.number().min(min).max(max).describe(what);

export const PerformancePatch = z.strictObject({
  schema: z.literal(PERFORMANCE_SCHEMA),
  seed: z.number().int().min(0).max(2_147_483_647).describe('Seed for the small deterministic variations.'),
  dynamics: z.strictObject({
    phraseArc: n(0, 0.35, 'Velocity swell towards the high point of each phrase and away at its end (fraction).'),
    downbeatAccent: n(0, 0.25, 'Extra weight on beat 1 (fraction).'),
    weakBeatSoftening: n(0, 0.35, 'Lighter unstressed beats and pickups (fraction).'),
    returnSoftening: n(0, 0.3, 'Softer return of the opening phrase at the end of the form (fraction).'),
    cadenceSoftening: n(0, 0.3, 'Taper over the last bar of each section (fraction).'),
    repeatedNoteVariation: n(0, 0.12, 'Seeded velocity variation so repeated notes are not identical (fraction).'),
  }),
  guide: z.strictObject({
    legato: n(0, 1, 'Fills the gap to the next guide note (0 = as written). A breath before each attack always remains.'),
    breathMs: n(20, 120, 'Silence-like dip before the next guide attack, so repeated notes stay audible.'),
    attackScale: n(0.6, 1.6, 'Guide attack time multiplier (1 = original 35 ms).'),
  }),
  piano: z.strictObject({
    sustain: n(0.7, 1.6, 'Piano note length multiplier (capped before the next chord).'),
    releaseTime: n(0.05, 0.45, 'Piano damper release time constant in seconds (original 0.07).'),
    decayScale: n(0.8, 1.8, 'Natural decay multiplier (1 = original).'),
    rollMs: n(0, 12, 'Spread of chord notes, low to high, in ms.'),
  }),
  bass: z.strictObject({
    length: n(0.6, 1.2, 'Bass note length multiplier.'),
    releaseTime: n(0.03, 0.3, 'Bass release time constant in seconds (original 0.045).'),
  }),
  balance: z.strictObject({
    guide: n(0.7, 1.3, 'Guide level multiplier.'),
    piano: n(0.5, 1.3, 'Piano level multiplier.'),
    bass: n(0.5, 1.3, 'Bass level multiplier.'),
    glock: n(0.3, 1.3, 'Glockenspiel level multiplier.'),
    drum: n(0.3, 1.3, 'Drum level multiplier.'),
  }),
  room: z.strictObject({ wet: n(0.08, 0.3, 'Room reverb send (original 0.16).') }),
});
export type PerformancePatch = z.infer<typeof PerformancePatch>;

export const EXACT: PerformancePatch = {
  schema: PERFORMANCE_SCHEMA,
  seed: 42,
  dynamics: { phraseArc: 0, downbeatAccent: 0, weakBeatSoftening: 0, returnSoftening: 0, cadenceSoftening: 0, repeatedNoteVariation: 0 },
  guide: { legato: 0, breathMs: 50, attackScale: 1 },
  piano: { sustain: 1, releaseTime: 0.07, decayScale: 1, rollMs: 0 },
  bass: { length: 1, releaseTime: 0.045 },
  balance: { guide: 1, piano: 1, bass: 1, glock: 1, drum: 1 },
  room: { wet: 0.16 },
};

/** Stable text for hashing and diffs (key order fixed by the schema). */
export function canonical(p: PerformancePatch): string {
  const parsed = PerformancePatch.parse(p);
  const round = (v: unknown): unknown =>
    typeof v === 'number' ? Math.round(v * 10000) / 10000 : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, round(x)])) : v;
  return JSON.stringify(round(parsed));
}

export function isExact(p: PerformancePatch): boolean {
  return canonical({ ...p, seed: EXACT.seed }) === canonical(EXACT);
}

export interface PatchChange {
  path: string;
  from: number | string;
  to: number | string;
}

export function diffPatch(a: PerformancePatch, b: PerformancePatch): PatchChange[] {
  const out: PatchChange[] = [];
  const walk = (x: unknown, y: unknown, path: string) => {
    if (isRecord(x) && isRecord(y)) {
      for (const k of Object.keys(y)) walk(x[k], y[k], path ? `${path}.${k}` : k);
      return;
    }
    if ((typeof x === 'number' || typeof x === 'string') && (typeof y === 'number' || typeof y === 'string') && x !== y) out.push({ path, from: x, to: y });
  };
  walk(a, b, '');
  return out;
}

export const PATCH_JSON_SCHEMA = jsonSchemaOf('performance_patch', PerformancePatch);
