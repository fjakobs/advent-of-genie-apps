import type { Vec3 } from '../fractal/params';
import type { CameraProgram } from '../timeline/journey';

/**
 * Tested camera paths. Spline keys inside the Mandelbox follow a breadth-first route through the
 * free space of the distance field (clearance ≥ 0.045 at boxScale −2); every program is also
 * guarded at bake time against the live DE, so morphing geometry can never swallow the lens.
 */
export type Key = { at: number; pos: Vec3; look: Vec3 };

/** One continuous route through the Mandelbox: nave → vaults → corridor → portal → facade. */
export const INTERIOR_ROUTE: { pos: Vec3; look: Vec3 }[] = [
  { pos: [0.02, 1.12, -1.36], look: [0, 1.0, 0.4] },
  { pos: [-0.02, 1.14, -1.31], look: [0.25, 1.35, 0] },
  { pos: [-0.08, 1.149, -1.324], look: [-0.3, 1.7, -0.7] },
  { pos: [-0.177, 1.235, -1.396], look: [-0.3, 1.9, -1.8] },
  { pos: [-0.18, 1.375, -1.479], look: [-0.3, 1.85, -2.1] },
  { pos: [-0.19, 1.493, -1.59], look: [-0.35, 1.8, -2.4] },
  { pos: [-0.247, 1.6375, -1.628], look: [-0.5, 1.75, -2.6] },
  { pos: [-0.34, 1.679, -1.742], look: [-0.45, 1.5, -2.7] },
  { pos: [-0.38, 1.68, -1.9], look: [0.1, 1.2, -2.5] },
  { pos: [-0.42, 1.62, -2.14], look: [0.5, 0.9, -2.3] },
];

/** Builds spline keys for the slice [from, to] (0..1) of the interior route. */
export function routeSlice(from: number, to: number): Key[] {
  const n = INTERIOR_ROUTE.length - 1;
  const a = from * n;
  const b = to * n;
  const keys: Key[] = [];
  const at = (x: number) => (b - a < 1e-6 ? 0 : (x - a) / (b - a));
  const sample = (x: number) => {
    const i = Math.min(Math.floor(x), n - 1);
    const f = x - i;
    const p = INTERIOR_ROUTE[i];
    const q = INTERIOR_ROUTE[i + 1];
    if (!p || !q) return INTERIOR_ROUTE[0] ?? { pos: [0, 0, 0], look: [0, 0, 1] };
    const m = (u: Vec3, v: Vec3): Vec3 => [u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f, u[2] + (v[2] - u[2]) * f];
    return { pos: m(p.pos, q.pos), look: m(p.look, q.look) };
  };
  keys.push({ at: 0, ...sample(a) });
  for (let i = Math.ceil(a + 1e-6); i < b - 1e-6; i++) keys.push({ at: at(i), ...sample(i) });
  keys.push({ at: 1, ...sample(b) });
  return keys;
}

export const SNOW_APPROACH: CameraProgram = {
  kind: 'approach',
  from: [0.6, -0.4, -7.5],
  to: [0.02, 1.12, -1.36],
  target: [0, 1.0, 0.4],
  fov: 46,
  roll: 0.25,
};

/** A plunge from the facade into the heart of the world as it turns from box to bulb. */
export const DIMENSIONAL_PLUNGE: CameraProgram = {
  kind: 'spline',
  fov: 84,
  roll: 0.9,
  keys: [
    { at: 0, pos: [-0.42, 1.62, -2.14], look: [0.2, 1.2, -1.6] },
    { at: 0.35, pos: [-0.2, 1.45, -1.8], look: [0.3, 1.05, -0.9] },
    { at: 0.65, pos: [0.1, 1.25, -1.3], look: [0.35, 0.95, -0.5] },
    { at: 0.88, pos: [0.3, 1.08, -0.85], look: [0.1, 0.95, 0.0] },
    { at: 1, pos: [0.38, 1.0, -0.62], look: [-0.3, 1.0, -0.2] },
  ],
};

/** The reverse: out of the bulb and back into the nave. */
export const RETURN_PLUNGE: CameraProgram = {
  kind: 'spline',
  fov: 84,
  roll: -0.9,
  keys: [
    { at: 0, pos: [0.38, 1.0, -0.62], look: [0.3, 1.2, -1.4] },
    { at: 0.5, pos: [0.15, 1.15, -1.1], look: [0.0, 1.14, -1.6] },
    { at: 1, pos: [0.02, 1.12, -1.36], look: [0, 1.0, 0.4] },
  ],
};

export function bulbOrbit(style: 'glide' | 'soar' | 'plunge', speed: number): CameraProgram {
  const alt = style === 'soar' ? 0.14 : style === 'plunge' ? 0.035 : 0.07;
  const base = style === 'soar' ? 2.1 : style === 'plunge' ? 2.4 : 1.9;
  return {
    kind: 'autopilot',
    guide: [0, 0.2, 0],
    orbit: { axis: [0, 1, 0.2], altitude: alt },
    speed: base * speed,
    fov: style === 'plunge' ? 80 : 72,
    bank: 0.8,
  };
}

export const FINALE_PULLBACK: CameraProgram = {
  kind: 'pullback',
  focus: [0, 0, 0],
  dir: [0.05, 0.12, -1],
  toDist: 150,
  fov: 44,
  spin: 0.35,
};
