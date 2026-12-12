import type { Vec3 } from '../fractal/params';

export interface CameraState {
  pos: Vec3;
  target: Vec3;
  /** Vertical field of view in degrees. */
  fov: number;
  /** Roll around the view axis in radians. */
  roll: number;
}

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const len = (a: Vec3): number => Math.sqrt(dot(a, a));
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const norm = (a: Vec3): Vec3 => {
  const l = len(a);
  return l > 1e-12 ? scale(a, 1 / l) : [0, 0, 1];
};
export const mix3 = (a: Vec3, b: Vec3, t: number): Vec3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Column-major 3×3 basis (right, up, forward) as expected by the shader's `uCamRot`. */
export function cameraBasis(cam: CameraState): Float32Array {
  const f = norm(sub(cam.target, cam.pos));
  let worldUp: Vec3 = [0, 1, 0];
  if (Math.abs(dot(f, worldUp)) > 0.995) worldUp = [0, 0, 1];
  const r = norm(cross(worldUp, f));
  const u = cross(f, r);
  return new Float32Array([r[0], r[1], r[2], u[0], u[1], u[2], f[0], f[1], f[2]]);
}

/**
 * Blends two cameras. Positions are blended linearly, but the view direction is blended on the
 * sphere around the blended position, so the shot never swings through a degenerate look-at.
 */
export function mixCamera(a: CameraState, b: CameraState, t: number): CameraState {
  const pos = mix3(a.pos, b.pos, t);
  const fa = norm(sub(a.target, a.pos));
  const fb = norm(sub(b.target, b.pos));
  const da = len(sub(a.target, a.pos));
  const db = len(sub(b.target, b.pos));
  const f = norm(mix3(fa, fb, t));
  const dist = da + (db - da) * t;
  return {
    pos,
    target: add(pos, scale(f, dist)),
    fov: a.fov + (b.fov - a.fov) * t,
    roll: a.roll + (b.roll - a.roll) * t,
  };
}
