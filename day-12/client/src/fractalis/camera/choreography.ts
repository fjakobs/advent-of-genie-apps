import { gradient, sceneDE, type DEContext } from '../fractal/de';
import type { Vec3 } from '../fractal/params';
import { ease, fxAt, locate, paramsAt } from '../timeline/evaluate';
import type { CameraProgram, Journey } from '../timeline/journey';
import { add, cross, dot, len, mix3, norm, scale, sub, type CameraState } from './camera';

/**
 * Camera choreography. Each act's camera program is simulated ahead of playback at a fixed rate
 * against the *same* distance estimator the shader renders, using the parameters the world will
 * have at that instant. The result is a baked, deterministic flight that is validated against the
 * fractal at every step — the lens can never enter the geometry, even while the world morphs.
 */
interface SimFrame {
  pos: Vec3;
  fwd: Vec3;
  fov: number;
  roll: number;
}

const DT = 1 / 30;
const SMOOTH_SIGMA = 0.32;
const MIN_CLEAR = 0.0025;

/** Cone of steering candidates around the current heading (built once). */
function coneDirs(fwd: Vec3): Vec3[] {
  let up: Vec3 = [0, 1, 0];
  if (Math.abs(dot(up, fwd)) > 0.95) up = [1, 0, 0];
  const r = norm(cross(up, fwd));
  const u = cross(fwd, r);
  const out: Vec3[] = [fwd];
  for (const a of [0.3, 0.65, 1.05]) {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (let k = 0; k < 8; k++) {
      const b = (k / 8) * Math.PI * 2 + a;
      out.push(norm(add(scale(fwd, ca), add(scale(r, Math.cos(b) * sa), scale(u, Math.sin(b) * sa)))));
    }
  }
  return out;
}

function freeDistance(o: Vec3, d: Vec3, ctx: DEContext, stopAt: number, maxT: number): number {
  let t = 0;
  for (let i = 0; i < 22; i++) {
    const h = sceneDE([o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], ctx);
    if (h < stopAt) return t;
    t += h * 0.9;
    if (t > maxT) return maxT;
  }
  return t;
}

function slerpDir(a: Vec3, b: Vec3, t: number): Vec3 {
  const d = Math.min(1, Math.max(-1, dot(a, b)));
  const th = Math.acos(d);
  if (th < 1e-4) return norm(mix3(a, b, t));
  const s = Math.sin(th);
  return norm(add(scale(a, Math.sin((1 - t) * th) / s), scale(b, Math.sin(t * th) / s)));
}

type SplineKey = { at: number; pos: Vec3; look: Vec3 };

/** C1 cubic Hermite through timed keys (Catmull-Rom tangents over non-uniform times). */
function splineAt(keys: SplineKey[], u: number): { pos: Vec3; look: Vec3 } {
  const n = keys.length;
  const first = keys[0];
  const last = keys[n - 1];
  if (!first || !last) return { pos: [0, 0, -3], look: [0, 0, 0] };
  if (u <= first.at) return first;
  if (u >= last.at) return last;
  let i = 0;
  while (i < n - 2 && (keys[i + 1]?.at ?? 1) < u) i++;
  const k0 = keys[Math.max(0, i - 1)] ?? first;
  const k1 = keys[i] ?? first;
  const k2 = keys[i + 1] ?? last;
  const k3 = keys[Math.min(n - 1, i + 2)] ?? last;
  const h = Math.max(k2.at - k1.at, 1e-6);
  const s = (u - k1.at) / h;
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  const herm = (a: Vec3, b: Vec3, c: Vec3, d: Vec3): Vec3 => {
    const out: Vec3 = [0, 0, 0];
    for (let j = 0; j < 3; j++) {
      const m1 = ((c[j] ?? 0) - (a[j] ?? 0)) / Math.max(k2.at - k0.at, 1e-6) * h;
      const m2 = ((d[j] ?? 0) - (b[j] ?? 0)) / Math.max(k3.at - k1.at, 1e-6) * h;
      out[j] = h00 * (b[j] ?? 0) + h10 * m1 + h01 * (c[j] ?? 0) + h11 * m2;
    }
    return out;
  };
  return { pos: herm(k0.pos, k1.pos, k2.pos, k3.pos), look: herm(k0.look, k1.look, k2.look, k3.look) };
}

/** Pushes a point out of the geometry along the DE gradient until it has MIN_CLEAR clearance. */
export function guard(pos: Vec3, ctx: DEContext, minClear = MIN_CLEAR): Vec3 {
  let p = pos;
  for (let i = 0; i < 6; i++) {
    const d = sceneDE(p, ctx);
    if (d >= minClear) return p;
    const g = gradient(p, ctx, Math.max(minClear * 0.5, 1e-4));
    p = add(p, scale(g, (minClear - d) * 1.5 + minClear * 0.2));
  }
  return p;
}

export class CameraTrack {
  private frames: SimFrame[] = [];
  private speed = 0;
  private roll = 0;
  private actStart: { index: number; pos: Vec3; fwd: Vec3 } | null = null;

  private journey: Journey;

  constructor(journey: Journey) {
    this.journey = journey;
  }

  get bakedSeconds(): number {
    return this.frames.length * DT;
  }

  private ctxAt(t: number): DEContext {
    const fx = fxAt(this.journey, t);
    return { params: paramsAt(this.journey, t), time: t, tick: fx.tick, beat: fx.beat };
  }

  private initialFrame(): SimFrame {
    const first = this.journey.acts[0];
    const cam = first?.camera;
    if (cam?.kind === 'approach') {
      return { pos: cam.from, fwd: norm(sub(cam.target, cam.from)), fov: cam.fov, roll: 0 };
    }
    const pos: Vec3 = [0, 0.4, -3.5];
    return { pos, fwd: norm(sub([0, 0, 0], pos)), fov: cam?.fov ?? 60, roll: 0 };
  }

  private step(prev: SimFrame, t: number): SimFrame {
    const loc = locate(this.journey, t);
    const ctx = this.ctxAt(t);
    const prog: CameraProgram = loc.act.camera;
    if (!this.actStart || this.actStart.index !== loc.index) {
      this.actStart = { index: loc.index, pos: prev.pos, fwd: prev.fwd };
    }
    const start = this.actStart;
    let pos = prev.pos;
    let fwd = prev.fwd;
    const fovTarget = prog.fov;
    let rollTarget = 0;

    if (prog.kind === 'approach') {
      const k = ease(loc.u);
      const p = mix3(prog.from, prog.to, k);
      // If an approach starts mid-journey, glide into it from wherever the camera is.
      const join = loc.index === 0 ? 1 : ease(loc.local / 2.5);
      pos = mix3(start.pos, p, join);
      // Hold the subject centred early, then let the gaze drift toward the dive point.
      const look = mix3([0, 0, 0], prog.target, k * k);
      fwd = slerpDir(start.fwd, norm(sub(look, pos)), join);
      rollTarget = prog.roll * k;
      this.speed = len(sub(pos, prev.pos)) / DT;
    } else if (prog.kind === 'spline') {
      const join = loc.index === 0 ? 1 : ease(loc.local / 1.5);
      const k = splineAt(prog.keys, loc.u);
      pos = mix3(start.pos, k.pos, join);
      fwd = slerpDir(start.fwd, norm(sub(k.look, k.pos)), join);
      rollTarget = prog.roll * Math.sin(loc.u * Math.PI);
      this.speed = len(sub(pos, prev.pos)) / DT;
    } else if (prog.kind === 'pullback') {
      const k = ease(loc.u);
      const startRel = sub(start.pos, prog.focus);
      const d0 = Math.max(len(startRel), 1e-3);
      const dist = d0 * Math.pow(prog.toDist / d0, Math.pow(loc.u, 1.6));
      const dir = slerpDir(norm(startRel), norm(prog.dir), k);
      pos = add(prog.focus, scale(dir, dist));
      const look = norm(sub(prog.focus, pos));
      fwd = slerpDir(start.fwd, look, ease(Math.min(1, loc.local / 2.2)));
      rollTarget = prog.spin * k;
      this.speed = len(sub(pos, prev.pos)) / DT;
    } else {
      const d = Math.max(sceneDE(pos, ctx), 1e-5);
      const lookMax = Math.min(Math.max(d * 40, 0.05), 4);
      let guide = norm(prog.guide);
      if (prog.orbit) {
        const axis = norm(prog.orbit.axis);
        const radial = norm(pos);
        const tangent = norm(cross(axis, radial));
        const e = Math.max(-1, Math.min(1, (d - prog.orbit.altitude) / prog.orbit.altitude));
        guide = norm(add(add(tangent, scale(guide, 0.35)), scale(radial, -e * 0.7)));
      }
      if (prog.attract) {
        const toA = sub(prog.attract, pos);
        const w = Math.min(1, 0.35 + loc.u * 0.9);
        guide = norm(mix3(guide, norm(toA), w));
      }
      let best = fwd;
      let bestScore = -1;
      for (const c of coneDirs(fwd)) {
        const free = freeDistance(pos, c, ctx, d * 0.3, lookMax);
        const s = (free / lookMax) * (0.5 + 0.5 * dot(c, guide)) * (0.7 + 0.3 * dot(c, fwd));
        if (s > bestScore) {
          bestScore = s;
          best = c;
        }
      }
      const turn = Math.min(1, 1.7 * DT);
      const nf = norm(mix3(fwd, best, turn));
      const ahead = freeDistance(pos, nf, ctx, d * 0.3, lookMax);
      const target = Math.max(Math.min(prog.speed * d, ahead * 0.6), d * 0.12);
      this.speed += (target - this.speed) * Math.min(1, 2.2 * DT);
      const yaw = dot(cross(fwd, nf), [0, 1, 0]) / DT;
      rollTarget = Math.max(-0.55, Math.min(0.55, -yaw * 0.6 * prog.bank));
      fwd = nf;
      pos = add(pos, scale(fwd, this.speed * DT));
    }
    pos = guard(pos, ctx);
    this.roll += (rollTarget - this.roll) * Math.min(1, 1.5 * DT);
    const fov = prev.fov + (fovTarget - prev.fov) * Math.min(1, 1.2 * DT);
    return { pos, fwd, fov, roll: this.roll };
  }

  /** Bakes until `t` seconds (plus the smoothing margin), within an optional time budget. */
  bakeUntil(t: number, budgetMs = Infinity): boolean {
    const target = Math.ceil((t + SMOOTH_SIGMA * 3) / DT);
    const t0 = performance.now();
    while (this.frames.length < target) {
      const prev = this.frames[this.frames.length - 1];
      const f = prev ? this.step(prev, this.frames.length * DT) : this.initialFrame();
      this.frames.push(f);
      if (performance.now() - t0 > budgetMs) return false;
    }
    return true;
  }

  sample(t: number): CameraState {
    this.bakeUntil(t);
    const center = t / DT;
    const r = Math.ceil((SMOOTH_SIGMA * 2.5) / DT);
    let w = 0;
    let px = 0, py = 0, pz = 0, fx = 0, fy = 0, fz = 0, fov = 0, roll = 0;
    const i0 = Math.floor(center);
    for (let i = i0 - r; i <= i0 + r + 1; i++) {
      const f = this.frames[Math.min(Math.max(i, 0), this.frames.length - 1)];
      if (!f) continue;
      const x = (i - center) * DT;
      const k = Math.exp(-(x * x) / (2 * SMOOTH_SIGMA * SMOOTH_SIGMA));
      w += k;
      px += f.pos[0] * k;
      py += f.pos[1] * k;
      pz += f.pos[2] * k;
      fx += f.fwd[0] * k;
      fy += f.fwd[1] * k;
      fz += f.fwd[2] * k;
      fov += f.fov * k;
      roll += f.roll * k;
    }
    const pos: Vec3 = [px / w, py / w, pz / w];
    const fwd = norm([fx, fy, fz]);
    return { pos, target: add(pos, fwd), fov: fov / w, roll: roll / w };
  }

  /** Final per-frame safety net: guards the smoothed position against the live parameters. */
  sampleGuarded(t: number, ctx: DEContext): CameraState {
    const cam = this.sample(t);
    const pos = guard(cam.pos, ctx);
    return { ...cam, pos, target: add(pos, sub(cam.target, cam.pos)) };
  }

  /** Raw baked frames, for path validation reports in the studio. */
  report(): { seconds: number; minClearance: number } {
    let mn = Infinity;
    for (let i = 0; i < this.frames.length; i += 6) {
      const f = this.frames[i];
      if (!f) continue;
      const t = i * DT;
      mn = Math.min(mn, sceneDE(f.pos, this.ctxAt(t)));
    }
    return { seconds: this.bakedSeconds, minClearance: mn };
  }
}
