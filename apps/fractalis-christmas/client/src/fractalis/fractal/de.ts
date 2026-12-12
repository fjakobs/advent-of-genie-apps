import { gearTwist, type FractalParams, type Vec3 } from './params';

/**
 * CPU port of the GLSL distance estimators (`de.glsl.ts`). Used to validate camera paths and, at
 * runtime, to keep the camera from ever entering the geometry while parameters morph.
 * Ignores the view-dependent warp, which only bends what the camera sees, not where it is.
 */
export interface DEContext {
  params: FractalParams;
  time: number;
  tick: number;
  beat: number;
}

function deBoxRaw(px: number, py: number, pz: number, c: DEContext): number {
  const p = c.params;
  let x = px;
  let y = py;
  let z = pz;
  let dr = 1;
  const s = p.boxScale;
  const mr2 = p.boxMinR * p.boxMinR;
  const fr2 = p.boxFixedR * p.boxFixedR;
  const fl = p.boxFold;
  const j = p.julia;
  const cx = px + (p.juliaC[0] - px) * j;
  const cy = py + (p.juliaC[1] - py) * j;
  const cz = pz + (p.juliaC[2] - pz) * j;
  const tw = gearTwist(p, c.tick);
  const cs = Math.cos(tw);
  const sn = Math.sin(tw);
  const n = Math.floor(p.boxIter);
  const fr = p.boxIter - n;
  let dPrev = Math.sqrt(x * x + y * y + z * z);
  let dOut = dPrev;
  for (let i = 0; i < 16; i++) {
    x = Math.min(Math.max(x, -fl), fl) * 2 - x;
    y = Math.min(Math.max(y, -fl), fl) * 2 - y;
    z = Math.min(Math.max(z, -fl), fl) * 2 - z;
    const r2 = x * x + y * y + z * z;
    const k = Math.min(Math.max(fr2 / Math.max(r2, 1e-9), 1), fr2 / mr2);
    x *= k;
    y *= k;
    z *= k;
    dr *= k;
    // GLSL: z.xz = mat2(cs, sn, -sn, cs) * z.xz  → x' = cs*x - sn*z, z' = sn*x + cs*z
    const nx = cs * x - sn * z;
    const nz = sn * x + cs * z;
    x = nx * s + cx;
    y = y * s + cy;
    z = nz * s + cz;
    dr = dr * Math.abs(s) + 1;
    if (i === n - 1) dPrev = Math.sqrt(x * x + y * y + z * z) / Math.abs(dr);
    if (i >= n) {
      dOut = Math.sqrt(x * x + y * y + z * z) / Math.abs(dr);
      break;
    }
  }
  return dPrev + (dOut - dPrev) * fr;
}

function snowFold(x: number, y: number, z: number, spin: number): Vec3 {
  let a = Math.atan2(y, x) + spin;
  const r = Math.sqrt(x * x + y * y);
  const SECTOR = Math.PI / 3;
  a = a + SECTOR * 0.5;
  a = a - SECTOR * Math.floor(a / SECTOR) - SECTOR * 0.5;
  a = Math.abs(a);
  return [r * Math.cos(a), r * Math.sin(a), z];
}

function sdSeg2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.min(Math.max((pax * bax + pay * bay) / (bax * bax + bay * bay), 0), 1);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function snowMask(x: number, y: number): number {
  const R = 2.4;
  const taper = Math.min(Math.max(x / R, 0), 1);
  let d = sdSeg2(x, y, 0, 0, R, 0) - (0.16 + (0.05 - 0.16) * taper);
  for (let i = 0; i < 4; i++) {
    const x0 = 0.55 + i * 0.45;
    const L = 0.85 - i * 0.17;
    d = Math.min(d, sdSeg2(x, y, x0, 0, x0 + 0.5 * L, 0.8660254 * L) - 0.045);
  }
  return Math.min(d, Math.hypot(x, y) - 0.5);
}

function deBoxScene(x: number, y: number, z: number, c: DEContext): number {
  const p = c.params;
  const sc = p.snowScale;
  let qx = x / sc;
  let qy = y / sc;
  let qz = z / sc;
  let f: Vec3 = [qx, qy, qz];
  if (p.snow > 0.001) {
    f = snowFold(qx, qy, qz, p.snowSpin * c.time);
    qx += (f[0] - qx) * p.snow;
    qy += (f[1] - qy) * p.snow;
    qz += (f[2] - qz) * p.snow;
  }
  let d = deBoxRaw(qx, qy, qz, c);
  if (p.snow > 0.001) {
    d = Math.max(d, Math.abs(qz) - p.snowThick);
    d = Math.max(d, snowMask(f[0], f[1]) - (1 - p.snow) * 12);
  }
  return d * sc;
}

function deBulb(px: number, py: number, pz: number, c: DEContext): number {
  const p = c.params;
  let x = px;
  let y = py;
  let z = pz;
  let dr = 1;
  let r = Math.sqrt(x * x + y * y + z * z);
  const power = p.bulbPower + p.bulbPulse * Math.sin(c.time * 0.7) + c.beat * p.bulbPulse * 0.35;
  const j = p.julia;
  const cx = px + (p.juliaC[0] - px) * j;
  const cy = py + (p.juliaC[1] - py) * j;
  const cz = pz + (p.juliaC[2] - pz) * j;
  const n = Math.round(p.bulbIter);
  for (let i = 0; i < 12; i++) {
    if (i >= n) break;
    r = Math.sqrt(x * x + y * y + z * z);
    if (r > 2) break;
    let theta = Math.acos(Math.min(Math.max(y / Math.max(r, 1e-6), -1), 1)) + p.bulbPhase;
    let phi = Math.atan2(z, x);
    dr = Math.pow(r, power - 1) * power * dr + 1;
    const zr = Math.pow(r, power);
    theta *= power;
    phi *= power;
    x = zr * Math.sin(theta) * Math.cos(phi) + cx;
    y = zr * Math.cos(theta) + cy;
    z = zr * Math.sin(theta) * Math.sin(phi) + cz;
    r = Math.sqrt(x * x + y * y + z * z);
  }
  return (0.5 * Math.log(Math.max(r, 1e-6)) * r) / dr;
}

export function sceneDE(pos: Vec3, c: DEContext): number {
  const [x, y, z] = pos;
  const p = c.params;
  let d: number;
  if (p.morph < 0.001) d = deBoxScene(x, y, z, c);
  else if (p.morph > 0.999) d = deBulb(x, y, z, c);
  else {
    const t = p.morph;
    const k = t * t * (3 - 2 * t);
    d = deBoxScene(x, y, z, c) * (1 - k) + deBulb(x, y, z, c) * k;
  }
  if (p.nest > 0.001) {
    const S = p.nestScale;
    const q = snowFold(x / S, y / S, z / S, p.snowSpin * c.time);
    let ds = Math.max(deBoxRaw(q[0], q[1], q[2], c), Math.abs(q[2]) - p.snowThick, snowMask(q[0], q[1])) * S;
    ds = Math.max(ds, p.nestHole - Math.sqrt(x * x + y * y + z * z));
    ds += (1 - p.nest) * S * 3;
    d = Math.min(d, ds);
  }
  return d;
}

export function gradient(pos: Vec3, c: DEContext, h: number): Vec3 {
  const [x, y, z] = pos;
  const dx = sceneDE([x + h, y, z], c) - sceneDE([x - h, y, z], c);
  const dy = sceneDE([x, y + h, z], c) - sceneDE([x, y - h, z], c);
  const dz = sceneDE([x, y, z + h], c) - sceneDE([x, y, z - h], c);
  const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  return [dx / l, dy / l, dz / l];
}
