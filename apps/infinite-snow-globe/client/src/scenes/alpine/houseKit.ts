import * as THREE from 'three';
import { mulberry32 } from '../../engine/noise';
import { boxUV, instance, merge, tint } from '../shared';

/**
 * Close-up detail for the houses nearest the square: interlocking log walls
 * with protruding corner ends, framed windows with mullions, sills and
 * shutters, a framed plank door with a step, barge boards, rafter tails and
 * rounded snow cornices along the eaves and ridge.
 */

interface LogItem {
  p: THREE.Vector3;
  s: THREE.Vector3;
  yaw: number;
}

export interface HouseKit {
  logs: LogItem[];
  trim: THREE.BufferGeometry[];
  snow: THREE.BufferGeometry[];
  rnd: () => number;
}

const LOG_R = 0.17;
const COURSE = 0.3;
/** Window planes on log houses sit this far out from the wall box. */
export const LOG_FACE = 0.2;

export function createHouseKit(): HouseKit {
  return { logs: [], trim: [], snow: [], rnd: mulberry32(777) };
}

const SHUTTER_COLORS = [0x2f5a3a, 0x8a1f1f, 0x2a3f5f, 0x5a3a22];

function box(w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return tint(g, color);
}

function along(a: THREE.Vector3, b: THREE.Vector3, r: number, seg: number): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, false);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  g.translate(a.x, a.y, a.z);
  return g;
}

/** Stacked logs on all four walls; front/back and side courses interlock. */
export function addLogWalls(kit: HouseKit, m: THREE.Matrix4, yaw: number, w: number, d: number, h: number, base: number): void {
  const courses = Math.floor(h / COURSE);
  const over = 0.38;
  for (let c = 0; c < courses; c++) {
    const y = base + c * COURSE + LOG_R;
    const shift = c % 2 ? COURSE / 2 : 0;
    const jitter = (): number => (kit.rnd() - 0.5) * 0.06;
    for (const side of [-1, 1]) {
      // front / back (along x)
      kit.logs.push({
        p: new THREE.Vector3(jitter(), y, side * (d / 2 - 0.02)).applyMatrix4(m),
        s: new THREE.Vector3(w + over * 2 + jitter(), 1 + jitter(), 1 + jitter()),
        yaw,
      });
      // sides (along z), offset half a course so the corners interlock
      if (y + shift < base + h)
        kit.logs.push({
          p: new THREE.Vector3(side * (w / 2 - 0.02), y + shift, jitter()).applyMatrix4(m),
          s: new THREE.Vector3(d + over * 2 + jitter(), 1 + jitter(), 1 + jitter()),
          yaw: yaw + Math.PI / 2,
        });
    }
  }
}

/**
 * A framed window at local position (x, y, z) facing local direction `rotY`
 * (0 faces +z). Coordinates are in house space before `m`.
 */
export function addWindowTrim(kit: HouseKit, m: THREE.Matrix4, x: number, y: number, z: number, rotY: number, shutter: number | null): void {
  const parts: THREE.BufferGeometry[] = [];
  const frame = 0x3a2414;
  const fw = 1.0;
  const fh = 1.25;
  const t = 0.1;
  const dz = -0.02;
  parts.push(box(fw + t * 2, t, 0.14, 0, fh / 2 + t / 2, dz, frame));
  parts.push(box(fw + t * 2, t, 0.14, 0, -fh / 2 - t / 2, dz, frame));
  parts.push(box(t, fh, 0.14, -fw / 2 - t / 2, 0, dz, frame));
  parts.push(box(t, fh, 0.14, fw / 2 + t / 2, 0, dz, frame));
  parts.push(box(0.05, fh, 0.04, 0, 0, 0.02, frame));
  parts.push(box(fw, 0.05, 0.04, 0, 0.1, 0.02, frame));
  parts.push(box(fw + 0.4, 0.07, 0.3, 0, -fh / 2 - t - 0.02, 0.08, 0x4a2c18));
  // A sloped header board shedding snow.
  const head = box(fw + 0.45, 0.06, 0.28, 0, fh / 2 + t + 0.06, 0.08, 0x4a2c18);
  parts.push(head);
  if (shutter !== null) {
    for (const s of [-1, 1]) {
      const sx = s * (fw / 2 + t + 0.27);
      parts.push(box(0.5, fh + 0.1, 0.05, sx, 0, 0.01, shutter));
      for (const yy of [-0.35, 0.35]) parts.push(box(0.46, 0.06, 0.03, sx, yy, 0.045, shutter));
      parts.push(box(0.06, fh * 0.75, 0.03, sx, 0, 0.045, shutter));
    }
  }
  const local = new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z);
  const world = m.clone().multiply(local);
  for (const g of parts) kit.trim.push(g.applyMatrix4(world));
  const sill = new THREE.BoxGeometry(fw + 0.32, 0.07, 0.24);
  sill.translate(0, -fh / 2 - t + 0.05, 0.1);
  const cap = new THREE.BoxGeometry(fw + 0.38, 0.08, 0.26);
  cap.translate(0, fh / 2 + t + 0.13, 0.09);
  kit.snow.push(sill.applyMatrix4(world), cap.applyMatrix4(world));
}

export function addDoorTrim(kit: HouseKit, m: THREE.Matrix4, z: number, base: number): void {
  const parts: THREE.BufferGeometry[] = [];
  const frame = 0x3a2414;
  const dh = 2.1;
  const y0 = base + 0.7;
  parts.push(box(0.14, dh + 0.14, 0.16, -0.67, y0 + dh / 2, z, frame));
  parts.push(box(0.14, dh + 0.14, 0.16, 0.67, y0 + dh / 2, z, frame));
  parts.push(box(1.48, 0.14, 0.16, 0, y0 + dh + 0.07, z, frame));
  // vertical door planks with a Z-brace
  for (let i = 0; i < 5; i++) parts.push(box(0.23, dh - 0.04, 0.06, -0.48 + i * 0.24, y0 + dh / 2, z + 0.06, i % 2 ? 0x5a2c16 : 0x4e2612));
  for (const yy of [0.45, dh - 0.45]) parts.push(box(1.1, 0.1, 0.04, 0, y0 + yy, z + 0.1, 0x3a1c0c));
  parts.push(box(0.1, 1.45, 0.04, 0, y0 + dh / 2, z + 0.1, 0x3a1c0c));
  parts.push(box(0.06, 0.06, 0.06, 0.38, y0 + 1.05, z + 0.14, 0xd9a441));
  // Stone step and a little gable canopy over the door.
  parts.push(box(1.7, 0.25, 0.7, 0, y0 - 0.12, z + 0.35, 0x6a6560));
  const canopy = new THREE.BoxGeometry(1.9, 0.08, 0.9);
  canopy.rotateX(0.35);
  canopy.translate(0, y0 + dh + 0.45, z + 0.4);
  parts.push(tint(canopy, 0x4a2c18));
  for (const s of [-1, 1]) {
    parts.push(box(0.08, 0.08, 0.7, s * 0.8, y0 + dh + 0.2, z + 0.32, frame));
  }
  for (const g of parts) kit.trim.push(g.applyMatrix4(m));
  const snow = new THREE.BoxGeometry(1.95, 0.12, 0.95);
  snow.rotateX(0.35);
  snow.translate(0, y0 + dh + 0.54, z + 0.39);
  kit.snow.push(snow.applyMatrix4(m));
}

/**
 * Roof trim for a gabled roof whose snow prism spans width `W`, rise `H`,
 * depth `D`, sitting at local height `y`.
 */
export function addRoofTrim(kit: HouseKit, m: THREE.Matrix4, W: number, H: number, D: number, y: number): void {
  const parts: THREE.BufferGeometry[] = [];
  const frame = 0x3a2414;
  const eaveL = new THREE.Vector3(-W / 2, y, 0);
  const eaveR = new THREE.Vector3(W / 2, y, 0);
  const ridge = new THREE.Vector3(0, y + H, 0);
  // Barge boards just under the snow along both gable ends.
  for (const z of [-D / 2 + 0.06, D / 2 - 0.06]) {
    for (const e of [eaveL, eaveR]) {
      const a = e.clone().setZ(z).add(new THREE.Vector3(0, -0.22, 0));
      const b = ridge.clone().setZ(z).add(new THREE.Vector3(0, -0.22, 0));
      const len = a.distanceTo(b);
      const g = new THREE.BoxGeometry(len + 0.2, 0.32, 0.1);
      g.rotateZ(Math.atan2(b.y - a.y, b.x - a.x));
      g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, z);
      parts.push(tint(g, frame));
    }
  }
  // Rafter tails under the eaves.
  const n = Math.max(3, Math.round(D / 0.9));
  for (let i = 0; i <= n; i++) {
    const z = -D / 2 + 0.25 + ((D - 0.5) * i) / n;
    for (const s of [-1, 1]) {
      const g = new THREE.BoxGeometry(0.55, 0.14, 0.12);
      g.rotateZ(s * -Math.atan2(H, W / 2));
      g.translate(s * (W / 2 - 0.28), y - 0.12, z);
      parts.push(tint(g, frame));
    }
  }
  for (const g of parts) kit.trim.push(g.applyMatrix4(m));
  // Rounded snow cornices on the eaves, the ridge and the gable edges.
  const snow: THREE.BufferGeometry[] = [];
  for (const e of [eaveL, eaveR]) {
    const g = along(e.clone().setZ(-D / 2 - 0.05), e.clone().setZ(D / 2 + 0.05), 0.2, 12);
    g.translate(0, -0.02, 0);
    snow.push(g);
  }
  snow.push(along(ridge.clone().setZ(-D / 2 - 0.05), ridge.clone().setZ(D / 2 + 0.05), 0.2, 12));
  for (const z of [-D / 2, D / 2]) {
    for (const e of [eaveL, eaveR]) snow.push(along(e.clone().setZ(z), ridge.clone().setZ(z), 0.15, 10));
  }
  for (const g of snow) kit.snow.push(g.applyMatrix4(m));
}

export function shutterColor(kit: HouseKit): number | null {
  return kit.rnd() < 0.2 ? null : (SHUTTER_COLORS[Math.floor(kit.rnd() * SHUTTER_COLORS.length)] ?? 0x2f5a3a);
}

export function buildHouseKit(kit: HouseKit, mats: { log: THREE.Material; trim: THREE.Material; snow: THREE.Material }): THREE.Group {
  const group = new THREE.Group();
  if (kit.logs.length) {
    const logGeo = new THREE.CylinderGeometry(LOG_R, LOG_R, 1, 12, 1);
    logGeo.rotateZ(Math.PI / 2);
    group.add(instance(logGeo, mats.log, kit.logs, { castShadow: true, receiveShadow: true }));
  }
  if (kit.trim.length) {
    const trim = new THREE.Mesh(boxUV(merge(kit.trim), 1.2), mats.trim);
    trim.castShadow = trim.receiveShadow = true;
    group.add(trim);
  }
  if (kit.snow.length) {
    const snow = new THREE.Mesh(merge(kit.snow), mats.snow);
    snow.castShadow = snow.receiveShadow = true;
    group.add(snow);
  }
  return group;
}
