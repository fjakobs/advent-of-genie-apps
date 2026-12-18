import * as THREE from 'three';
import { fbm2, mulberry32, ridged2, smoothstep } from '../../engine/noise';

/**
 * Alpine Village layout: the ground, the winding lanes out of the market square
 * and an organic house plan along them. Pure data so the forest, houses and
 * props can all avoid each other.
 */

/** The ground before the river and the pond are cut into it. */
function baseHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const bowl = (fbm2(x * 0.004, z * 0.004, 3, 2) - 0.5) * 6 * smoothstep(60, 220, r);
  const hills = smoothstep(180, 900, r) * fbm2(x * 0.0016, z * 0.0016, 4, 5) * 260;
  const peaks = smoothstep(700, 2600, r) * ridged2(x * 0.00045 + 3, z * 0.00045 - 1, 6, 9) * 1500;
  return bowl + hills + peaks;
}

// --- River -------------------------------------------------------------------
// A half-frozen river comes down out of the north-west forest, bends around
// the west side of the village (two lanes cross it on bridges, a water mill
// stands on the near bank) and wanders off south into the hills.

export interface RiverSample {
  x: number;
  z: number;
  /** Unit tangent (downstream) and the normal to its left. */
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  /** Half width of open water + ice, metres. */
  half: number;
  /** Water surface height. */
  level: number;
  /** Arc length from the source, metres. */
  s: number;
  /** 0..1 fade at the far ends so the river melts into fog and forest. */
  fade: number;
}

/** Width beyond the banks over which the valley floor blends back into the hills. */
const RIVER_VALLEY = 38;
const RIVER_STEP = 5;

function buildRiver(): RiverSample[] {
  const ctrl: [number, number][] = [
    [-1750, 1150],
    [-950, 680],
    [-460, 360],
    [-205, 185],
    [-112, 78],
    [-86, -6],
    [-80, -82],
    [-44, -152],
    [36, -255],
    [170, -480],
    [380, -900],
    [700, -1700],
  ];
  const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
  const n = Math.round(curve.getLength() / RIVER_STEP);
  const pts = curve.getSpacedPoints(n);
  const raw = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)] ?? p;
    const b = pts[Math.min(pts.length - 1, i + 1)] ?? p;
    const t = b.clone().sub(a).normalize();
    const r = Math.hypot(p.x, p.z);
    // Meanders: gentle near the village, looser out in the valley.
    const amp = 3 + 22 * smoothstep(160, 700, r);
    const m = (fbm2(i * 0.012, 3.1, 3, 41) - 0.5) * 2 * amp;
    return { x: p.x - t.z * m, z: p.z + t.x * m, r };
  });
  const out: RiverSample[] = [];
  let s = 0;
  raw.forEach((p, i) => {
    const a = raw[Math.max(0, i - 1)] ?? p;
    const b = raw[Math.min(raw.length - 1, i + 1)] ?? p;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const tx = (b.x - a.x) / len;
    const tz = (b.z - a.z) / len;
    if (i > 0) s += Math.hypot(p.x - a.x, p.z - a.z);
    const half = 4.6 + 4.2 * smoothstep(150, 900, p.r) + (fbm2(i * 0.03, 8.2, 2, 42) - 0.5) * 2.2;
    const fade = smoothstep(1750, 1350, p.r);
    out.push({ x: p.x, z: p.z, tx, tz, nx: -tz, nz: tx, half, level: 0, s, fade });
  });
  // Water level: the ground along the course, smoothed over ~200 m.
  const base = out.map((p) => baseHeight(p.x, p.z));
  out.forEach((p, i) => {
    let sum = 0;
    let k = 0;
    for (let j = Math.max(0, i - 40); j <= Math.min(out.length - 1, i + 40); j++) {
      sum += base[j] ?? 0;
      k++;
    }
    p.level = sum / k - 1.1;
  });
  return out;
}

export const RIVER: RiverSample[] = buildRiver();

const CELL = 64;
const riverGrid = new Map<string, number[]>();
RIVER.forEach((p, i) => {
  const key = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
  const list = riverGrid.get(key);
  if (list) list.push(i);
  else riverGrid.set(key, [i]);
});

export interface RiverHit {
  /** Distance from the centre line (Infinity when far away). */
  d: number;
  half: number;
  level: number;
  fade: number;
  /** Fractional sample index of the nearest point. */
  at: number;
  /** +1 on the left bank (looking downstream), -1 on the right. */
  side: number;
}

const FAR: RiverHit = { d: Infinity, half: 0, level: 0, fade: 0, at: 0, side: 1 };

export function riverInfo(x: number, z: number): RiverHit {
  const cx = Math.floor(x / CELL);
  const cz = Math.floor(z / CELL);
  let best = Infinity;
  let hit = FAR;
  for (let gx = cx - 1; gx <= cx + 1; gx++) {
    for (let gz = cz - 1; gz <= cz + 1; gz++) {
      const list = riverGrid.get(`${gx},${gz}`);
      if (!list) continue;
      for (const i of list) {
        const a = RIVER[i];
        const b = RIVER[i + 1];
        if (!a || !b) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        const px = a.x + dx * t;
        const pz = a.z + dz * t;
        const d = Math.hypot(x - px, z - pz);
        if (d < best) {
          best = d;
          hit = {
            d,
            half: a.half + (b.half - a.half) * t,
            level: a.level + (b.level - a.level) * t,
            fade: a.fade + (b.fade - a.fade) * t,
            at: i + t,
            side: (x - px) * a.nx + (z - pz) * a.nz >= 0 ? 1 : -1,
          };
        }
      }
    }
  }
  return hit;
}

/** Ground height of the river channel at distance d from its centre. */
function channel(h: RiverHit, base: number): number {
  const { d, half, level } = h;
  const bed = level - 1.4 + 0.5 * smoothstep(0, half * 0.8, d);
  const bankTop = Math.max(level + 1.1, Math.min(base, level + 2.2));
  if (d < half + 3) return bed + (bankTop - bed) * smoothstep(half * 0.55, half + 3, d);
  return bankTop + (base - bankTop) * smoothstep(half + 3, half + 3 + RIVER_VALLEY, d);
}

// --- Skating pond -----------------------------------------------------------
export const POND = { x: 68, z: -38, r: 13, level: baseHeight(68, -38) - 0.45 };

export function groundHeight(x: number, z: number): number {
  let h = baseHeight(x, z);
  const rv = riverInfo(x, z);
  if (rv.d < rv.half + 3 + RIVER_VALLEY) h += (channel(rv, h) - h) * rv.fade;
  const pd = Math.hypot(x - POND.x, z - POND.z);
  if (pd < POND.r + 8) h = POND.level + (h - POND.level) * smoothstep(POND.r - 1, POND.r + 8, pd);
  return h;
}

/**
 * Half width of the river's own fine ground strip at sample i. Inside the
 * village the fine village ground already shows the valley, so the strip only
 * covers the channel there; outside it covers the whole valley.
 */
export function riverStripHalf(i: number): number {
  const p = RIVER[Math.max(0, Math.min(RIVER.length - 1, Math.round(i)))];
  if (!p) return 0;
  const cheb = Math.hypot(p.x, p.z);
  return p.half + 9 + (RIVER_VALLEY + 6) * smoothstep(150, 195, cheb);
}

/** How far the coarse terrain must be pushed down under the river strip. */
export function coarseRiverSink(x: number, z: number): number {
  const rv = riverInfo(x, z);
  if (rv.fade <= 0) return 0;
  const wide = rv.half + 9 + RIVER_VALLEY + 6;
  return 8 * (1 - smoothstep(wide - 16, wide - 3, rv.d)) * rv.fade;
}

/** True when (x, z) is in or right next to the river, the pond or the mill. */
export function nearWater(x: number, z: number, pad: number): boolean {
  const rv = riverInfo(x, z);
  if (rv.fade > 0.05 && rv.d < rv.half + 4 + pad) return true;
  if (Math.hypot(x - MILL.x, z - MILL.z) < 9 + pad) return true;
  return Math.hypot(x - POND.x, z - POND.z) < POND.r + 2.5 + pad;
}

// --- Water mill on the near bank ---------------------------------------------
function placeMill(): { x: number; z: number; yaw: number; at: number; wx: number; wz: number } {
  let bi = 0;
  let bd = Infinity;
  RIVER.forEach((p, i) => {
    const d = Math.hypot(p.x, p.z);
    if (d < bd) {
      bd = d;
      bi = i;
    }
  });
  // A little upstream of the closest bend, on the village side.
  const p = RIVER[Math.max(0, bi - 3)] ?? RIVER[bi];
  if (!p) return { x: -80, z: 0, yaw: 0, at: 0, wx: -80, wz: 0 };
  const toward = p.nx * -p.x + p.nz * -p.z >= 0 ? 1 : -1;
  const nx = p.nx * toward;
  const nz = p.nz * toward;
  const off = p.half + 8.5;
  return {
    x: p.x + nx * off,
    z: p.z + nz * off,
    // Front door faces the village, back wall (and the wheel) the water.
    yaw: Math.atan2(nx, nz),
    at: Math.max(0, bi - 3),
    wx: p.x + nx * (p.half - 1.6),
    wz: p.z + nz * (p.half - 1.6),
  };
}

export const MILL = placeMill();

export const CHURCH = { x: Math.cos(1.2) * 70, z: Math.sin(1.2) * 70, yaw: -1.2 + Math.PI / 2 };

/** Each lane is a polyline (x, z) starting at the market square edge. */
function buildLanes(): THREE.Vector2[][] {
  const defs = [
    { a: 1.2, len: 60, wob: 0 },
    { a: 2.7, len: 175, wob: 1 },
    { a: 3.95, len: 150, wob: 1.2 },
    { a: 5.05, len: 185, wob: 0.9 },
    { a: 0.05, len: 165, wob: 1.1 },
  ];
  return defs.map((d, i) => {
    const pts: THREE.Vector2[] = [];
    for (let r = 18; r <= d.len; r += 4) {
      const wob = d.wob * (fbm2(r * 0.012, i * 7.3, 2, 60 + i) - 0.5) * 1.2 * smoothstep(18, 80, r);
      const a = d.a + wob;
      pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
    }
    return pts;
  });
}

export const LANES: THREE.Vector2[][] = buildLanes();

/** Distance in metres from (x, z) to the nearest lane centre line. */
export function laneDistance(x: number, z: number): number {
  if (Math.hypot(x, z) > 215) return Infinity;
  let best = Infinity;
  for (const pts of LANES) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (!a || !b) continue;
      const dx = b.x - a.x;
      const dz = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.y) * dz) / (dx * dx + dz * dz)));
      const d = Math.hypot(x - (a.x + dx * t), z - (a.y + dz * t));
      if (d < best) best = d;
    }
  }
  return best;
}

export type HouseKind = 'chalet' | 'barn' | 'cabin' | 'mill';

export interface HousePlan {
  x: number;
  z: number;
  /** Front door faces local +z, rotated by yaw. */
  yaw: number;
  w: number;
  d: number;
  h: number;
  floors: number;
  kind: HouseKind;
}

/** Ground-plan of the low part of the default camera flight; houses keep clear of it. */
const CAMERA_PATH: [number, number][] = [
  [42, 38],
  [20, 31],
  [-4, 24],
  [8, 3.6],
];

function cameraDistance(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < CAMERA_PATH.length - 1; i++) {
    const a = CAMERA_PATH[i];
    const b = CAMERA_PATH[i + 1];
    if (!a || !b) continue;
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
    best = Math.min(best, Math.hypot(x - (a[0] + dx * t), z - (a[1] + dz * t)));
  }
  return best;
}

function planHouses(): HousePlan[] {
  const rnd = mulberry32(404);
  const out: HousePlan[] = [];
  const fits = (x: number, z: number, rad: number): boolean =>
    out.every((h) => Math.hypot(h.x - x, h.z - z) > rad + Math.max(h.w, h.d) * 0.62 + 1.2) &&
    Math.hypot(x - CHURCH.x, z - CHURCH.z) > 19 &&
    laneDistance(x, z) > rad + 1.8 &&
    cameraDistance(x, z) > rad + 4 &&
    !nearWater(x, z, rad + 3);

  // The mill house on the river bank (its wheel is built with the river).
  out.push({ x: MILL.x, z: MILL.z, yaw: MILL.yaw, w: 6, d: 7, h: 4.6, floors: 2, kind: 'mill' });

  // Frontage around the market square, facing in, at uneven spacing.
  for (let i = 0; i < 80 && out.length < 11; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 27 + rnd() * 10;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const w = 5.5 + rnd() * 3.5;
    const d = 7 + rnd() * 3.5;
    const rad = Math.max(w, d) * 0.62;
    if (!fits(x, z, rad)) continue;
    out.push({ x, z, yaw: Math.atan2(-x, -z) + (rnd() - 0.5) * 0.4, w, d, h: 4.2 + rnd() * 2.6, floors: 2, kind: 'chalet' });
  }

  // Houses lining the lanes, thinning out and turning into barns further out.
  LANES.forEach((pts) => {
    let next = 6 + rnd() * 6;
    let run = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      if (!a || !b) continue;
      run += a.distanceTo(b);
      if (run < next) continue;
      run = 0;
      next = 9 + rnd() * 9;
      const dir = b.clone().sub(a).normalize();
      const nx = -dir.y;
      const nz = dir.x;
      const r = b.length();
      for (const side of [-1, 1]) {
        if (rnd() < 0.25 + smoothstep(90, 180, r) * 0.45) continue;
        const barn = r > 85 && rnd() < 0.35;
        const w = barn ? 8.5 + rnd() * 3 : 5 + rnd() * 3.5;
        const d = barn ? 11 + rnd() * 4 : 6.5 + rnd() * 4;
        const rad = Math.max(w, d) * 0.62;
        const off = rad + 2.2 + rnd() * 3.5;
        const x = b.x + nx * side * off + dir.x * (rnd() - 0.5) * 4;
        const z = b.y + nz * side * off + dir.y * (rnd() - 0.5) * 4;
        if (!fits(x, z, rad)) continue;
        out.push({
          x,
          z,
          yaw: Math.atan2(-nx * side, -nz * side) + (rnd() - 0.5) * 0.45,
          w,
          d,
          h: barn ? 4 + rnd() * 1.5 : 3.6 + rnd() * 2.8,
          floors: barn ? 1 : rnd() < 0.55 ? 2 : 1,
          kind: barn ? 'barn' : 'chalet',
        });
      }
    }
  });

  // A few cabins in the meadows and up the hills.
  for (let i = 0; i < 260 && out.length < 120; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 110 + Math.pow(rnd(), 1.6) * 600;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const slope = Math.abs(groundHeight(x + 6, z) - groundHeight(x - 6, z)) + Math.abs(groundHeight(x, z + 6) - groundHeight(x, z - 6));
    if (slope > 4.5) continue;
    const w = 4.5 + rnd() * 2.5;
    const d = 5.5 + rnd() * 3;
    if (!fits(x, z, Math.max(w, d) * 0.62)) continue;
    out.push({ x, z, yaw: rnd() * Math.PI * 2, w, d, h: 3.2 + rnd() * 1.4, floors: 1, kind: 'cabin' });
  }
  return out;
}

export const HOUSES: HousePlan[] = planHouses();

/** True if (x, z) is within `pad` metres of any house footprint. */
export function nearHouse(x: number, z: number, pad: number): boolean {
  for (const h of HOUSES) {
    if (Math.hypot(h.x - x, h.z - z) < Math.max(h.w, h.d) * 0.62 + pad) return true;
  }
  return Math.hypot(x - CHURCH.x, z - CHURCH.z) < 15 + pad || nearWater(x, z, pad);
}

/** Converts a house-local offset into world (x, y, z). */
export function houseLocal(h: HousePlan, lx: number, ly: number, lz: number): THREE.Vector3 {
  const c = Math.cos(h.yaw);
  const s = Math.sin(h.yaw);
  const x = h.x + lx * c + lz * s;
  const z = h.z - lx * s + lz * c;
  return new THREE.Vector3(x, groundHeight(h.x, h.z) + ly, z);
}
