import { z } from 'zod';
import type { FractalParams, Vec3 } from '../fractal/params';
import type { PresetKey } from '../scenes/presets';

/**
 * A Journey is the complete, serializable description of the film: an ordered list of acts, each
 * pointing at a scene preset with overrides, a camera program, a transition and music settings.
 * Studio export/import and the AI director both produce Journeys.
 */
export type TransitionStyle = 'melt' | 'unfold' | 'dive' | 'pullback';

export type CameraProgram =
  | {
      kind: 'approach';
      from: Vec3;
      to: Vec3;
      target: Vec3;
      fov: number;
      /** Radians of roll accumulated over the act. */
      roll: number;
    }
  | {
      kind: 'spline';
      /** Hand-placed, DE-validated keys. `at` is the 0..1 fraction of the act. */
      keys: { at: number; pos: Vec3; look: Vec3 }[];
      fov: number;
      roll: number;
    }
  | {
      kind: 'autopilot';
      /** Preferred heading; the pilot steers around geometry while biased this way. */
      guide: Vec3;
      /** Optional point the pilot is drawn toward (used to aim dives). */
      attract?: Vec3;
      /** Terrain-following orbit around an axis through the origin, at a clearance altitude. */
      orbit?: { axis: Vec3; altitude: number };
      /** Speed in clearances per second (1 = cautious, 2.5 = thrilling). */
      speed: number;
      fov: number;
      /** Banking amount when turning (0..1). */
      bank: number;
    }
  | {
      kind: 'pullback';
      focus: Vec3;
      /** Final viewing direction (from focus toward camera). */
      dir: Vec3;
      toDist: number;
      fov: number;
      spin: number;
    };

export type Instrument = 'bells' | 'pads' | 'percussion' | 'arp' | 'bass' | 'lead' | 'choir';
export const INSTRUMENTS: Instrument[] = ['bells', 'pads', 'percussion', 'arp', 'bass', 'lead', 'choir'];

export interface MusicConfig {
  /** 0 = whisper, 1 = full crescendo. */
  intensity: number;
  instruments: Instrument[];
}

export interface ActConfig {
  id: string;
  name: string;
  preset: PresetKey;
  overrides: Partial<FractalParams>;
  duration: number;
  /** Seconds at the start of this act spent morphing from the previous act's world. */
  transitionIn: number;
  transitionStyle: TransitionStyle;
  camera: CameraProgram;
  music: MusicConfig;
}

export interface TitleCue {
  text: string;
  at: number;
  duration: number;
  kind: 'title' | 'subtitle';
}

export interface Journey {
  version: 1;
  name: string;
  bpm: number;
  acts: ActConfig[];
  titles: TitleCue[];
}

export function journeyDuration(j: Journey): number {
  return j.acts.reduce((s, a) => s + a.duration, 0);
}

export function actStarts(j: Journey): number[] {
  const out: number[] = [];
  let t = 0;
  for (const a of j.acts) {
    out.push(t);
    t += a.duration;
  }
  return out;
}

// ── Validation for JSON import ────────────────────────────────────────────
const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const presetKey = z.enum(['snowflake', 'frozen-cathedral', 'golden-clockwork', 'living-universe', 'snowflake-universe']);
const cameraSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('approach'), from: vec3, to: vec3, target: vec3, fov: z.number().min(15).max(110), roll: z.number() }),
  z.object({
    kind: z.literal('spline'),
    keys: z.array(z.object({ at: z.number().min(0).max(1), pos: vec3, look: vec3 })).min(2).max(40),
    fov: z.number().min(15).max(110),
    roll: z.number(),
  }),
  z.object({
    kind: z.literal('autopilot'),
    guide: vec3,
    attract: vec3.optional(),
    orbit: z.object({ axis: vec3, altitude: z.number().min(0.005).max(1) }).optional(),
    speed: z.number().min(0.2).max(4),
    fov: z.number().min(15).max(110),
    bank: z.number().min(0).max(1),
  }),
  z.object({
    kind: z.literal('pullback'),
    focus: vec3,
    dir: vec3,
    toDist: z.number().min(1).max(2000),
    fov: z.number().min(15).max(110),
    spin: z.number(),
  }),
]);
const instrument = z.enum(['bells', 'pads', 'percussion', 'arp', 'bass', 'lead', 'choir']);

export const journeySchema = z.object({
  version: z.literal(1),
  name: z.string().max(120),
  bpm: z.number().min(60).max(160),
  acts: z
    .array(
      z.object({
        id: z.string().max(60),
        name: z.string().max(120),
        preset: presetKey,
        overrides: z.record(z.string(), z.union([z.number(), vec3])),
        duration: z.number().min(2).max(60),
        transitionIn: z.number().min(0).max(30),
        transitionStyle: z.enum(['melt', 'unfold', 'dive', 'pullback']),
        camera: cameraSchema,
        music: z.object({ intensity: z.number().min(0).max(1), instruments: z.array(instrument) }),
      }),
    )
    .min(1)
    .max(12),
  titles: z.array(
    z.object({
      text: z.string().max(80),
      at: z.number().min(0),
      duration: z.number().min(0.5).max(20),
      kind: z.enum(['title', 'subtitle']),
    }),
  ),
});
