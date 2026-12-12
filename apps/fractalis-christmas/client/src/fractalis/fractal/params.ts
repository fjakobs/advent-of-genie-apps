/**
 * FractalParams: the complete, flat, interpolatable description of one moment of the fractal
 * world (geometry + material + lighting + atmosphere). Every field is a number or a vec3 tuple so
 * the timeline can blend any two states continuously — this is what makes transitions feel like
 * reality itself transforming instead of crossfading between pictures.
 */
export type Vec3 = [number, number, number];

export interface FractalParams {
  // ── Geometry: family blend ────────────────────────────────────────────────
  /** 0 = Mandelbox, 1 = Mandelbulb. In-between values blend the two distance fields. */
  morph: number;
  // ── Mandelbox ──────────────────────────────────────────────────────────────
  boxScale: number;
  boxMinR: number;
  boxFixedR: number;
  boxFold: number;
  /** Rotation (radians) applied in the xz plane on every iteration: turns halls into gearwork. */
  boxTwist: number;
  /** Extra twist per musical beat (clockwork escapement ticks). */
  boxTick: number;
  /** Fractional iterations (smoothly blended). */
  boxIter: number;
  // ── Mandelbulb ─────────────────────────────────────────────────────────────
  bulbPower: number;
  bulbIter: number;
  /** Amplitude of the breathing power oscillation. */
  bulbPulse: number;
  bulbPhase: number;
  // ── Julia offset shared by both families ─────────────────────────────────
  julia: number;
  juliaC: Vec3;
  // ── Snowflake (hexagonal dihedral fold + slab) ────────────────────────────
  snow: number;
  snowThick: number;
  snowSpin: number;
  snowScale: number;
  // ── Finale: a giant snowflake that contains the bulb universe ───────────
  nest: number;
  nestScale: number;
  nestHole: number;
  // ── Material ──────────────────────────────────────────────────────────────
  palA: Vec3;
  palB: Vec3;
  palC: Vec3;
  palD: Vec3;
  trapScale: number;
  trapOffset: number;
  metal: number;
  rough: number;
  emissive: number;
  emissiveThresh: number;
  emissiveCol: Vec3;
  reflect: number;
  // ── Light ─────────────────────────────────────────────────────────────────
  lightAz: number;
  lightEl: number;
  lightCol: Vec3;
  ambCol: Vec3;
  rimCol: Vec3;
  lanternCol: Vec3;
  lanternFalloff: number;
  // ── Atmosphere / post ────────────────────────────────────────────────────
  fogCol: Vec3;
  fogDensity: number;
  glow: number;
  glowCol: Vec3;
  exposure: number;
  bloom: number;
  stars: number;
}

export type ScalarKey = {
  [K in keyof FractalParams]: FractalParams[K] extends number ? K : never;
}[keyof FractalParams];
export type Vec3Key = {
  [K in keyof FractalParams]: FractalParams[K] extends Vec3 ? K : never;
}[keyof FractalParams];

export interface Range {
  min: number;
  max: number;
  step?: number;
}

/**
 * Curated ranges. The studio sliders and the AI director are both clamped to these, so any
 * configuration stays inside the space of tested, visually coherent fractals.
 */
export const SCALAR_RANGES: Record<ScalarKey, Range> = {
  morph: { min: 0, max: 1 },
  boxScale: { min: -2.6, max: 3.0 },
  boxMinR: { min: 0.1, max: 1.0 },
  boxFixedR: { min: 0.6, max: 1.6 },
  boxFold: { min: 0.6, max: 1.6 },
  boxTwist: { min: -0.7, max: 0.7 },
  boxTick: { min: 0, max: 0.2 },
  boxIter: { min: 5, max: 16 },
  bulbPower: { min: 2, max: 12 },
  bulbIter: { min: 3, max: 12, step: 1 },
  bulbPulse: { min: 0, max: 1.5 },
  bulbPhase: { min: -1.5, max: 1.5 },
  julia: { min: 0, max: 1 },
  snow: { min: 0, max: 1 },
  snowThick: { min: 0.02, max: 8 },
  snowSpin: { min: -1, max: 1 },
  snowScale: { min: 0.2, max: 4 },
  nest: { min: 0, max: 1 },
  nestScale: { min: 1, max: 400 },
  nestHole: { min: 0, max: 60 },
  trapScale: { min: 0, max: 3 },
  trapOffset: { min: -1, max: 1 },
  metal: { min: 0, max: 1 },
  rough: { min: 0.02, max: 1 },
  emissive: { min: 0, max: 8 },
  emissiveThresh: { min: 0.001, max: 0.4 },
  reflect: { min: 0, max: 1 },
  lightAz: { min: -3.2, max: 3.2 },
  lightEl: { min: -1.4, max: 1.5 },
  lanternFalloff: { min: 0, max: 20 },
  fogDensity: { min: 0, max: 1.5 },
  glow: { min: 0, max: 3 },
  exposure: { min: 0.2, max: 3 },
  bloom: { min: 0, max: 1.5 },
  stars: { min: 0, max: 1 },
};

export const VEC3_KEYS: Vec3Key[] = [
  'juliaC',
  'palA',
  'palB',
  'palC',
  'palD',
  'emissiveCol',
  'lightCol',
  'ambCol',
  'rimCol',
  'lanternCol',
  'fogCol',
  'glowCol',
];

export function isScalarKey(k: string): k is ScalarKey {
  return Object.prototype.hasOwnProperty.call(SCALAR_RANGES, k);
}

export function isVec3Key(k: string): k is Vec3Key {
  return VEC3_KEYS.some((v) => v === k);
}

export const SCALAR_KEYS: ScalarKey[] = Object.keys(SCALAR_RANGES).filter(isScalarKey);

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function lerpParams(a: FractalParams, b: FractalParams, t: number): FractalParams {
  const out = { ...a };
  for (const k of SCALAR_KEYS) out[k] = lerp(a[k], b[k], t);
  for (const k of VEC3_KEYS) {
    const va = a[k];
    const vb = b[k];
    out[k] = [lerp(va[0], vb[0], t), lerp(va[1], vb[1], t), lerp(va[2], vb[2], t)];
  }
  return out;
}

export function cloneParams(p: FractalParams): FractalParams {
  const out = { ...p };
  for (const k of VEC3_KEYS) out[k] = [p[k][0], p[k][1], p[k][2]];
  return out;
}

/** Clamps every scalar into its curated range. Used after AI overrides and JSON import. */
export function sanitizeParams(p: FractalParams): FractalParams {
  const out = cloneParams(p);
  for (const k of SCALAR_KEYS) {
    const r = SCALAR_RANGES[k];
    const v = Number.isFinite(out[k]) ? out[k] : r.min;
    out[k] = clamp(v, r.min, r.max);
  }
  const fix = (v: number) => (Number.isFinite(v) ? clamp(v, -4, 8) : 0);
  for (const k of VEC3_KEYS) {
    const v = out[k];
    out[k] = [fix(v[0]), fix(v[1]), fix(v[2])];
  }
  return out;
}

export function lightDirection(p: FractalParams): Vec3 {
  const ce = Math.cos(p.lightEl);
  return [Math.cos(p.lightAz) * ce, Math.sin(p.lightEl), Math.sin(p.lightAz) * ce];
}

/**
 * Escapement motion for the clockwork: each tick nudges the folds, rocking back and forth over
 * 16 ticks instead of winding without bound — the gears visibly tick, yet the halls the camera
 * flies through never sweep shut. Shared by the GPU uniforms and the CPU distance estimator.
 */
export function gearTwist(p: FractalParams, tick: number): number {
  const x = ((tick % 16) + 16) % 16;
  const tri = x < 8 ? x : 16 - x;
  return p.boxTwist + (tri - 4) * p.boxTick;
}
