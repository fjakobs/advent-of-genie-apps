/**
 * Performance plan (caroloke.performance/1): how a melody-only song is *played* — dynamics per
 * phrase, articulation, breathing, the accompaniment pattern of every bar and how the returning
 * sections differ. The AI musical director (task music.direct) writes it; code validates it and
 * turns it into notes, so the model never emits audio events and can never change the melody's
 * pitches or rhythm. A deterministic plan (director.ts) is used when no AI plan is available.
 */
import { z } from 'zod';

export const PERFORMANCE_SCHEMA = 'caroloke.performance/1';
/** Bumped when the director prompt changes (cache key). */
export const DIRECTOR_PROMPT_VERSION = 'music.direct/1';
/** Bumped when the same plan would be played differently (cache key). */
export const PERFORM_ENGINE_VERSION = 'perform-engine/1';

/** The four defaults offered for melody-only songs. */
export const PERFORM_STYLES = ['solo-piano', 'intimate-acoustic', 'warm-ensemble', 'as-written'] as const;
export type PerformStyle = (typeof PERFORM_STYLES)[number];
export const DEFAULT_PERFORM_STYLE: PerformStyle = 'solo-piano';

export const PERFORM_STYLE_INFO: Record<PerformStyle, { label: string; blurb: string }> = {
  'solo-piano': { label: 'Solo piano', blurb: 'One pianist: shaped melody, soft bass, gentle broken chords.' },
  'intimate-acoustic': { label: 'Intimate acoustic', blurb: 'Piano melody over fingerpicked guitar and a quiet cello.' },
  'warm-ensemble': { label: 'Warm Christmas ensemble', blurb: 'Piano with warm strings and cello, a little fuller.' },
  'as-written': { label: 'As written', blurb: 'Exactly the printed notes on piano, no interpretation.' },
};

export const DYNAMICS = ['pp', 'p', 'mp', 'mf', 'f'] as const;
export type Dynamic = (typeof DYNAMICS)[number];
/** Dynamic marks → centre melody velocity (0–1). */
export const DYNAMIC_LEVEL: Record<Dynamic, number> = { pp: 0.55, p: 0.64, mp: 0.73, mf: 0.77, f: 0.86 };

/** Accompaniment figures, all meter-aware (see accompany.ts). */
export const FIGURES = [
  /** Chord tones rising beat by beat after the bass (3/4: bass · middle · top). */
  'broken-rise',
  /** Eighth-note wave up and back down. */
  'broken-wave',
  /** A soft dyad on each weak beat. */
  'dyads',
  /** One chord held through the bar, lightly rolled. */
  'held',
  /** Bass alone (space for the voice). */
  'bass-only',
  /** Rest: nothing but the ringing previous chord. */
  'rest',
] as const;
export type Figure = (typeof FIGURES)[number];

export const PhrasePlan = z.strictObject({
  /** Phrase index in the timeline (0-based). */
  index: z.number().int().min(0).max(400),
  dynamic: z.enum(DYNAMICS),
  /** Where the phrase peaks, 0 = first note, 1 = last note. */
  peakAt: z.number().min(0).max(1),
  /** Peak swell above the phrase level (0 = flat, 0.15 = strong). */
  swell: z.number().min(0).max(0.2),
  /** Breathe (detach) the last note before the next phrase. */
  breathAfter: z.boolean(),
  /** Accompaniment loudness relative to the plan's base (0.6–1.3). */
  accompaniment: z.number().min(0.6).max(1.3),
});
export type PhrasePlan = z.infer<typeof PhrasePlan>;

export const BarPlan = z.strictObject({
  /** Measure occurrence index in performance order (0-based, pickup bar included). */
  bar: z.number().int().min(0).max(2000),
  figure: z.enum(FIGURES),
  /** Chord inversion for the upper voices; null = smoothest voice leading. */
  inversion: z.number().int().min(0).max(2).nullable(),
  /** Pedal: let the bar's chord tones ring into each other. */
  pedal: z.boolean(),
});
export type BarPlan = z.infer<typeof BarPlan>;

export const Emphasis = z.strictObject({
  /** Melody sound occurrence id from the digest. */
  id: z.string().min(1).max(80),
  /** Added melody velocity, −0.2…0.2 (word stress, a high point, a gentle note). */
  amount: z.number().min(-0.2).max(0.2),
});

export const PerformancePlan = z.strictObject({
  schema: z.literal(PERFORMANCE_SCHEMA),
  style: z.enum(PERFORM_STYLES),
  /** One short line on the character of the performance, shown to the singer. */
  character: z.string().max(120),
  /** How much louder strong beats and climaxes are than weak ones (0 flat … 1 very shaped). */
  contrast: z.number().min(0).max(1),
  /** Fraction of the gap to the next note that a connected melody note holds (0.85–1). */
  legato: z.number().min(0.85).max(1),
  /** Fraction held on the note before a breath (0.5–0.9). */
  breath: z.number().min(0.5).max(0.9),
  /** Accompaniment base velocity (0.18–0.36; 0.27 sits under a singer). */
  accompaniment: z.number().min(0.18).max(0.36),
  /** Bass velocity (0.25–0.5). */
  bass: z.number().min(0.25).max(0.5),
  /** Seconds the final chord and note ring after the written end (0.5–4). */
  finalRing: z.number().min(0.5).max(4),
  phrases: z.array(PhrasePlan).max(400),
  bars: z.array(BarPlan).max(2000),
  emphasis: z.array(Emphasis).max(200),
});
export type PerformancePlan = z.infer<typeof PerformancePlan>;

/** Turns a model's plan into one that fits the song: drops out-of-range phrases/bars/ids. */
export function fitPlan(plan: PerformancePlan, phraseCount: number, barCount: number, ids: ReadonlySet<string>): PerformancePlan {
  const seenP = new Set<number>();
  const seenB = new Set<number>();
  return {
    ...plan,
    phrases: plan.phrases.filter((p) => p.index < phraseCount && !seenP.has(p.index) && seenP.add(p.index)),
    bars: plan.bars.filter((b) => b.bar < barCount && !seenB.has(b.bar) && seenB.add(b.bar)),
    emphasis: plan.emphasis.filter((e) => ids.has(e.id)),
  };
}
