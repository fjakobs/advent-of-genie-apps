import { z } from 'zod';

/**
 * The AI director's contract. The model never writes shaders or free-form parameters: it fills
 * this small, normalized plan, which the server validates (clamping every number) and the client
 * compiles into a Journey using curated parameter ranges and tested camera paths.
 */
const clamped = (min: number, max: number, fallback: number) =>
  z
    .number()
    .catch(fallback)
    .transform((v) => Math.min(max, Math.max(min, Number.isFinite(v) ? v : fallback)));

const optionalKnob = (min: number, max: number) =>
  z
    .number()
    .optional()
    .catch(undefined)
    .transform((v) => (v === undefined || !Number.isFinite(v) ? undefined : Math.min(max, Math.max(min, v))));

export const DIRECTOR_SCENES = ['frozen-cathedral', 'golden-clockwork', 'living-universe'] as const;
export const DIRECTOR_INSTRUMENTS = ['bells', 'pads', 'percussion', 'arp', 'bass', 'lead', 'choir'] as const;
export const CAMERA_STYLES = ['glide', 'soar', 'plunge'] as const;

export const directorActSchema = z.object({
  scene: z.enum(DIRECTOR_SCENES).catch('frozen-cathedral'),
  /** Short evocative name shown in the studio. */
  name: z.string().max(60).catch('Untitled'),
  seconds: clamped(8, 30, 16),
  /** How long the world takes to morph into this act. */
  transitionSeconds: clamped(2, 16, 8),
  geometry: z
    .object({
      complexity: optionalKnob(0, 1),
      twist: optionalKnob(0, 1),
      density: optionalKnob(0, 1),
      power: optionalKnob(0, 1),
      pulse: optionalKnob(0, 1),
      julia: optionalKnob(0, 1),
    })
    .catch({
      complexity: undefined,
      twist: undefined,
      density: undefined,
      power: undefined,
      pulse: undefined,
      julia: undefined,
    }),
  palette: z
    .object({
      hueShift: optionalKnob(-1, 1),
      warmth: optionalKnob(-1, 1),
      glow: optionalKnob(0, 1),
      brightness: optionalKnob(0, 1),
    })
    .catch({ hueShift: undefined, warmth: undefined, glow: undefined, brightness: undefined }),
  camera: z
    .object({
      style: z.enum(CAMERA_STYLES).catch('glide'),
      speed: clamped(0.5, 1.6, 1),
    })
    .catch({ style: 'glide', speed: 1 }),
  music: z
    .object({
      intensity: clamped(0, 1, 0.5),
      instruments: z
        .array(z.string())
        .catch([])
        .transform((xs) => xs.filter((x): x is (typeof DIRECTOR_INSTRUMENTS)[number] =>
          DIRECTOR_INSTRUMENTS.some((i) => i === x),
        )),
    })
    .catch({ intensity: 0.5, instruments: [] }),
});

export const directorPlanSchema = z.object({
  title: z.string().max(80).catch('A Christmas Beyond Infinity'),
  acts: z.array(directorActSchema).min(1).max(5),
});

export type DirectorPlan = z.infer<typeof directorPlanSchema>;
export type DirectorAct = z.infer<typeof directorActSchema>;

export const directorRequestSchema = z.object({
  prompt: z.string().trim().min(3).max(600),
});

export const DIRECTOR_SYSTEM_PROMPT = `You are the artistic director of Fractalbricks, a real-time ray-marched fractal film.
Translate the viewer's instruction into a JSON plan. Reply with JSON only, no prose, no code fences.

The film always opens on a crystalline snowflake and always ends by pulling back to reveal the
universe inside a snowflake; you choose the 1 to 5 acts in between, in order.

Scenes (real fractal geometry):
- "frozen-cathedral": Mandelbox, ice-blue crystalline vaults.
- "golden-clockwork": Mandelbox with rotating folds, golden metallic gearwork that ticks to the beat.
- "living-universe": Mandelbulb, organic violet-and-gold alien ranges that breathe.
Moving between a Mandelbox scene and the Mandelbulb becomes a dimensional dive automatically.

Schema:
{
  "title": string (short, poetic),
  "acts": [{
    "scene": "frozen-cathedral" | "golden-clockwork" | "living-universe",
    "name": string (2-4 words),
    "seconds": number 8-30,
    "transitionSeconds": number 2-16 (how slowly the previous world melts into this one),
    "geometry": {   // all optional, 0..1 — these reshape the actual mathematics
      "complexity": number, "twist": number, "density": number,
      "power": number (Mandelbulb only), "pulse": number (how alive / breathing), "julia": number (Mandelbulb only, alien distortion)
    },
    "palette": { "hueShift": -1..1, "warmth": -1..1, "glow": 0..1, "brightness": 0..1 },
    "camera": { "style": "glide" | "soar" | "plunge", "speed": 0.5-1.6 },
    "music": { "intensity": 0..1, "instruments": subset of ["bells","pads","percussion","arp","bass","lead","choir"] }
  }]
}
Keep the whole film between 60 and 110 seconds. Build intensity toward the last act unless asked otherwise.`;
