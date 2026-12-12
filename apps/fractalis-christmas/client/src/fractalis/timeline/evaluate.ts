import {
  SCALAR_RANGES,
  clamp,
  isScalarKey,
  isVec3Key,
  cloneParams,
  lerpParams,
  type FractalParams,
  type Vec3,
} from '../fractal/params';
import { PRESETS } from '../scenes/presets';
import { actStarts, journeyDuration, type ActConfig, type Journey } from './journey';

/** Smootherstep: zero first and second derivatives at both ends, so morphs start and land softly. */
export function ease(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * x * (x * (x * 6 - 15) + 10);
}

const actParamCache = new WeakMap<ActConfig, FractalParams>();

/** Preset merged with the act's overrides, clamped to the curated ranges. */
export function actParams(act: ActConfig): FractalParams {
  const cached = actParamCache.get(act);
  if (cached) return cached;
  const p = cloneParams(PRESETS[act.preset]);
  const fix = (x: number) => clamp(Number.isFinite(x) ? x : 0, -4, 8);
  for (const [k, v] of Object.entries(act.overrides)) {
    if (isScalarKey(k) && typeof v === 'number' && Number.isFinite(v)) {
      const r = SCALAR_RANGES[k];
      p[k] = clamp(v, r.min, r.max);
    } else if (isVec3Key(k) && Array.isArray(v)) {
      const vec: Vec3 = [fix(v[0]), fix(v[1]), fix(v[2])];
      p[k] = vec;
    }
  }
  actParamCache.set(act, p);
  return p;
}

/** Drops cached params for an act after the studio edits it in place. */
export function invalidateAct(act: ActConfig) {
  actParamCache.delete(act);
}

export interface ActLocation {
  index: number;
  act: ActConfig;
  start: number;
  /** Seconds since the act started. */
  local: number;
  /** 0..1 through the act. */
  u: number;
  /** 0..1 through the incoming transition (1 once it has completed). */
  trans: number;
}

export function locate(j: Journey, t: number): ActLocation {
  const starts = actStarts(j);
  let i = j.acts.length - 1;
  while (i > 0 && (starts[i] ?? 0) > t) i--;
  const act = j.acts[i] ?? j.acts[0];
  if (!act) throw new Error('Journey has no acts');
  const start = starts[i] ?? 0;
  const local = Math.max(0, t - start);
  const trans = act.transitionIn > 0 && i > 0 ? clamp(local / act.transitionIn, 0, 1) : 1;
  return { index: i, act, start, local, u: clamp(local / act.duration, 0, 1), trans };
}

export function paramsAt(j: Journey, t: number): FractalParams {
  const loc = locate(j, t);
  const cur = actParams(loc.act);
  const prevAct = j.acts[loc.index - 1];
  if (loc.trans >= 1 || !prevAct) return cur;
  const prev = actParams(prevAct);
  // Geometry morphs through a slightly delayed curve so materials lead and structure follows:
  // the world changes colour first, then reshapes — it reads as one continuous transformation.
  const k = ease(loc.trans);
  const out = lerpParams(prev, cur, k);
  const g = ease(clamp(loc.trans * 1.15 - 0.1, 0, 1));
  const geo = lerpParams(prev, cur, g);
  for (const key of [
    'morph', 'boxScale', 'boxMinR', 'boxFixedR', 'boxFold', 'boxTwist', 'boxIter', 'bulbPower',
    'snow', 'snowThick', 'snowScale', 'nest',
  ] as const) {
    out[key] = geo[key];
  }
  if (loc.act.transitionStyle === 'unfold') {
    // The snowflake's slab opens up much faster than its fold dissolves: we fall *into* it.
    out.snowThick = prev.snowThick + (cur.snowThick - prev.snowThick) * Math.pow(g, 3);
  }
  return out;
}

export interface FxState {
  warp: number;
  flash: number;
  chroma: number;
  fade: number;
  beat: number;
  tick: number;
  /** 0..1 musical intensity used for subtle exposure and glow breathing. */
  intensity: number;
}

export function fxAt(j: Journey, t: number): FxState {
  const loc = locate(j, t);
  const total = journeyDuration(j);
  let warp = 0;
  let flash = 0;
  let chroma = 0.0025;
  const style = loc.act.transitionStyle;
  if (loc.trans < 1 && loc.index > 0) {
    const s = loc.trans;
    if (style === 'dive') {
      warp = Math.pow(Math.sin(Math.PI * clamp((s - 0.15) / 0.8, 0, 1)), 2) * 0.85;
      chroma += warp * 0.02;
      flash = Math.exp(-Math.pow((s - 0.62) / 0.035, 2)) * 1.4;
    } else if (style === 'unfold') {
      flash = Math.exp(-Math.pow((s - 0.5) / 0.08, 2)) * 0.25;
    } else if (style === 'melt') {
      flash = Math.exp(-Math.pow((s - 0.5) / 0.2, 2)) * 0.05;
    }
  }
  const prevAct = j.acts[loc.index - 1];
  const intensity =
    prevAct && loc.trans < 1
      ? prevAct.music.intensity + (loc.act.music.intensity - prevAct.music.intensity) * ease(loc.trans)
      : loc.act.music.intensity;
  // Nothing on screen follows the beat: most people watch with the sound off, and a picture that
  // throbs to music you cannot hear just looks jittery. The "beat" channel is a slow breath
  // (≈ 9 s), stronger in intense passages; the gears wind at the original pace, but smoothly
  // instead of snapping on each beat.
  const beat = (0.5 - 0.5 * Math.cos((t * 2 * Math.PI) / 9)) * (0.15 + 0.35 * intensity);
  const tick = (t * j.bpm) / 60;
  // Fade in from black and out at the very end.
  const fade = clamp(t / 1.8, 0, 1) * clamp((total - t) / 1.6, 0, 1);
  return { warp, flash, chroma, fade, beat, tick, intensity };
}
