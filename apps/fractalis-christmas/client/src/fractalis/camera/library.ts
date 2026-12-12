import type { Vec3 } from '../fractal/params';
import type { CameraProgram } from '../timeline/journey';

/**
 * Tested camera paths. Spline keys inside the Mandelbox follow a breadth-first route through the
 * free space of the distance field (clearance ≥ 0.045 at boxScale −2); every program is also
 * guarded at bake time against the live DE, so morphing geometry can never swallow the lens.
 */
export type Key = { at: number; pos: Vec3; look: Vec3 };

/**
 * The left corridor: nave → vaults → corridor → left portal → facade. Found by a breadth-first
 * search through free space (clearance ≥ 0.045); holds for both the cathedral and the twisted
 * clockwork geometry.
 */
const LEFT_CORRIDOR: Vec3[] = [
  [-0.08, 1.149, -1.324],
  [-0.177, 1.235, -1.396],
  [-0.18, 1.375, -1.479],
  [-0.19, 1.493, -1.59],
  [-0.247, 1.6375, -1.628],
  [-0.34, 1.679, -1.742],
  [-0.38, 1.68, -1.9],
  [-0.42, 1.62, -2.14],
];
/** Its mirror (x → −x). Clear in the cathedral (min 0.033); too tight once the folds twist. */
const RIGHT_CORRIDOR: Vec3[] = LEFT_CORRIDOR.map((p): Vec3 => [-p[0], p[1], p[2]]);
/** Outside, across the facade from the right portal to the left one. */
const FACADE_SKIM: Vec3[] = [
  [0.3, 1.6, -2.2],
  [0.1, 1.58, -2.22],
  [-0.1, 1.58, -2.22],
  [-0.3, 1.6, -2.2],
];

/**
 * The Mandelbox tour, walked at constant speed by consecutive box acts:
 *  1. cathedral leg — nave, out along the right corridor, across the facade to the left portal;
 *  2. clockwork leg — in through the left portal to the nave, turn beneath the vaults, and back
 *     out to the facade, where the dimensional plunge begins.
 */
const TOUR: Vec3[] = [
  [0.02, 1.12, -1.36],
  ...RIGHT_CORRIDOR,
  ...FACADE_SKIM,
  ...[...LEFT_CORRIDOR].reverse(),
  [0.0, 1.16, -1.29],
  ...LEFT_CORRIDOR,
];

function dist(a: Vec3, b: Vec3) {
  return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
}

const TOUR_S: number[] = (() => {
  const out = [0];
  for (let i = 1; i < TOUR.length; i++) out.push((out[i - 1] ?? 0) + dist(TOUR[i - 1] ?? [0, 0, 0], TOUR[i] ?? [0, 0, 0]));
  return out;
})();

/** Total tour length, and where the cathedral leg ends (the left portal). */
export const TOUR_LENGTH = TOUR_S[TOUR_S.length - 1] ?? 0;
export const CATHEDRAL_LEG = TOUR_S[1 + RIGHT_CORRIDOR.length + FACADE_SKIM.length] ?? 0;
/** Comfortable cruising speed through the halls, in units per second (≈ 2 clearances/s). */
export const TOUR_SPEED = 0.11;

/** Position at arc length s. Past either end the walk turns around (ping-pong), never stops. */
function tourAt(s: number): Vec3 {
  const L = TOUR_LENGTH;
  const m = (((s % (2 * L)) + 2 * L) % (2 * L));
  const x = m > L ? 2 * L - m : m;
  let i = 1;
  while (i < TOUR_S.length - 1 && (TOUR_S[i] ?? 0) < x) i++;
  const s0 = TOUR_S[i - 1] ?? 0;
  const s1 = TOUR_S[i] ?? 1;
  const a = TOUR[i - 1] ?? [0, 0, 0];
  const b = TOUR[i] ?? a;
  const f = s1 - s0 < 1e-9 ? 0 : (x - s0) / (s1 - s0);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
}

/**
 * Spline keys that walk the tour from arc length s0 to s1 at constant speed. The gaze follows
 * the averaged direction of travel, tilted up towards the vaults, so turns stay slow and calm.
 */
export function tourWalk(s0: number, s1: number): Key[] {
  const span = Math.max(1e-6, s1 - s0);
  const n = Math.max(2, Math.ceil(span / 0.08));
  const keys: Key[] = [];
  for (let k = 0; k <= n; k++) {
    const s = s0 + (span * k) / n;
    const pos = tourAt(s);
    const ahead = tourAt(s + 0.3);
    const behind = tourAt(s - 0.12);
    let dx = ahead[0] - behind[0];
    let dy = ahead[1] - behind[1];
    let dz = ahead[2] - behind[2];
    const l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy = dy / l + 0.35;
    dz /= l;
    keys.push({ at: k / n, pos, look: [pos[0] + dx * 0.6, pos[1] + dy * 0.6, pos[2] + dz * 0.6] });
  }
  return keys;
}

export const SNOW_APPROACH: CameraProgram = {
  kind: 'approach',
  from: [0.6, -0.4, -7.5],
  to: [0.02, 1.12, -1.36],
  target: [0.1, 1.4, -1.2],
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
