import * as THREE from 'three';
import { fbm2, mulberry32, smoothstep } from '../../engine/noise';
import { softDot } from '../../engine/textures';
import { boxUV, instance, merge, tint } from '../shared';
import { LANES, MILL, POND, RIVER, groundHeight, riverStripHalf, type RiverSample } from './layout';

/**
 * The half-frozen river, its banks, bridges, drifting floes, rocks and the
 * water mill, plus the skating pond with its skaters.
 */

export interface AlpineRiver {
  group: THREE.Group;
  /** Warm lights on the bridges, scaled by the world's local light gain. */
  lights: THREE.PointLight[];
  update(t: number, gain: number): void;
}

const SNOW = new THREE.Color(0xdfe7f4);
const SHADE = new THREE.Color(0xb9c8e2);
const ROCK = new THREE.Color(0x3e4757);
const BED = new THREE.Color(0x1c2633);
const LIFT = 0.12;

function grayTexture(size: number, fn: (u: number, v: number) => number, repeat: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.max(0, Math.min(255, Math.round(fn(x / size, y / size) * 255)));
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Long streaky ripples running along v, tileable. */
function rippleTexture(): THREE.CanvasTexture {
  return grayTexture(
    256,
    (u, v) => {
      const a = Math.sin((u * 7 + fbm2(u * 4, v * 2, 2, 5) * 2.5) * Math.PI * 2);
      const b = Math.sin((v * 5 + u * 3 + fbm2(u * 9, v * 3, 2, 6) * 2) * Math.PI * 2);
      return 0.5 + 0.22 * a * 0.6 + 0.2 * b;
    },
    true,
  );
}

/** Ice with skate tracks scratched into it. */
function pondTexture(): THREE.CanvasTexture {
  const size = 1024;
  const rnd = mulberry32(5150);
  const marks = new Float32Array(size * size);
  for (let k = 0; k < 160; k++) {
    const cx = 0.5 + (rnd() - 0.5) * 0.5;
    const cy = 0.5 + (rnd() - 0.5) * 0.5;
    const rx = 0.08 + rnd() * 0.32;
    const ry = rx * (0.5 + rnd() * 0.6);
    const rot = rnd() * Math.PI;
    const a0 = rnd() * Math.PI * 2;
    const span = 0.6 + rnd() * 3.5;
    const strength = 0.25 + rnd() * 0.5;
    for (let s = 0; s < 1600; s++) {
      const a = a0 + (span * s) / 1600;
      const x0 = Math.cos(a) * rx;
      const y0 = Math.sin(a) * ry;
      const x = cx + x0 * Math.cos(rot) - y0 * Math.sin(rot);
      const y = cy + x0 * Math.sin(rot) + y0 * Math.cos(rot);
      const px = Math.floor(x * size);
      const py = Math.floor(y * size);
      if (px < 0 || py < 0 || px >= size || py >= size) continue;
      marks[py * size + px] = Math.min(1, (marks[py * size + px] ?? 0) + strength);
    }
  }
  return grayTexture(
    size,
    (u, v) => {
      const m = marks[Math.floor(v * size) * size + Math.floor(u * size)] ?? 0;
      const cloud = fbm2(u * 6, v * 6, 4, 77);
      return 0.62 + cloud * 0.22 + m * 0.35;
    },
    false,
  );
}

/** One strip across the river at every sample: rows × cols vertices. */
function stripGeometry(
  rows: RiverSample[],
  offsets: (p: RiverSample, row: number) => number[],
  height: (p: RiverSample, s: number, x: number, z: number) => number,
  color: (p: RiverSample, s: number, y: number, x: number, z: number) => THREE.Color,
  uv: (p: RiverSample, s: number, col: number, cols: number) => [number, number],
): THREE.BufferGeometry {
  const first = rows[0];
  const cols = first ? offsets(first, 0).length : 0;
  const pos = new Float32Array(rows.length * cols * 3);
  const col = new Float32Array(rows.length * cols * 3);
  const uvs = new Float32Array(rows.length * cols * 2);
  rows.forEach((p, r) => {
    offsets(p, r).forEach((s, c) => {
      const x = p.x + p.nx * s;
      const z = p.z + p.nz * s;
      const y = height(p, s, x, z);
      const k = r * cols + c;
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;
      const cc = color(p, s, y, x, z);
      col[k * 3] = cc.r;
      col[k * 3 + 1] = cc.g;
      col[k * 3 + 2] = cc.b;
      const [u, v] = uv(p, s, c, cols);
      uvs[k * 2] = u;
      uvs[k * 2 + 1] = v;
    });
  });
  const index: number[] = [];
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      const b = a + cols;
      // Wind so the faces point up (normal is to the left of downstream).
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  // Make sure normals point up whatever the winding turned out to be.
  const n = g.getAttribute('normal');
  let up = 0;
  for (let i = 0; i < n.count; i++) up += n.getY(i);
  if (up < 0) {
    for (let i = 0; i < index.length; i += 3) {
      const t = index[i + 1] ?? 0;
      index[i + 1] = index[i + 2] ?? 0;
      index[i + 2] = t;
    }
    g.setIndex(index);
    g.computeVertexNormals();
  }
  return g;
}

/** Where along the river ice shelves reach in from each bank (fraction of half width). */
function iceReach(i: number, side: number): number {
  const n = fbm2(i * 0.045, side * 3.7, 3, 63);
  const nearMill = 1 - smoothstep(6, 22, Math.abs(i - MILL.at));
  const open = 0.12 + 0.36 * n;
  return open * (1 - nearMill);
}

interface Crossing {
  x: number;
  z: number;
  dx: number;
  dz: number;
  sample: RiverSample;
}

function laneCrossings(): Crossing[] {
  const out: Crossing[] = [];
  for (const lane of LANES) {
    for (let i = 0; i < lane.length - 1; i++) {
      const a = lane[i];
      const b = lane[i + 1];
      if (!a || !b) continue;
      for (let j = 0; j < RIVER.length - 1; j++) {
        const c = RIVER[j];
        const d = RIVER[j + 1];
        if (!c || !d) continue;
        const r = (b.x - a.x) * (d.z - c.z) - (b.y - a.y) * (d.x - c.x);
        if (Math.abs(r) < 1e-6) continue;
        const t = ((c.x - a.x) * (d.z - c.z) - (c.z - a.y) * (d.x - c.x)) / r;
        const u = ((c.x - a.x) * (b.y - a.y) - (c.z - a.y) * (b.x - a.x)) / r;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        out.push({ x: a.x + (b.x - a.x) * t, z: a.y + (b.y - a.y) * t, dx: (b.x - a.x) / len, dz: (b.y - a.y) / len, sample: c });
      }
    }
  }
  return out;
}

function bridge(cx: Crossing, mats: { wood: THREE.Material; snow: THREE.Material; stone: THREE.Material; glow: THREE.Material }): { group: THREE.Group } {
  const group = new THREE.Group();
  const p = cx.sample;
  // Span from bank top to bank top along the lane.
  const along = Math.abs(cx.dx * p.nx + cx.dz * p.nz) || 1;
  const half = (p.half + 4.5) / along;
  const width = 3.0;
  const ax = cx.x - cx.dx * half;
  const az = cx.z - cx.dz * half;
  const bx = cx.x + cx.dx * half;
  const bz = cx.z + cx.dz * half;
  const ya = groundHeight(ax, az) + 0.2;
  const yb = groundHeight(bx, bz) + 0.2;
  const arch = Math.max(1.2, Math.max(ya, yb) - p.level - 0.4) * 0.6 + 0.6;
  const at = (u: number): THREE.Vector3 =>
    new THREE.Vector3(ax + (bx - ax) * u, ya + (yb - ya) * u + Math.sin(u * Math.PI) * arch, az + (bz - az) * u);
  const sideX = -cx.dz;
  const sideZ = cx.dx;
  const yaw = Math.atan2(cx.dx, cx.dz);
  const woodParts: THREE.BufferGeometry[] = [];
  const snowParts: THREE.BufferGeometry[] = [];
  const stoneParts: THREE.BufferGeometry[] = [];
  const L = half * 2;
  const planks = Math.ceil(L / 0.3);
  for (let i = 0; i <= planks; i++) {
    const u = i / planks;
    const q = at(u);
    const q2 = at(Math.min(1, u + 0.01));
    const q1 = at(Math.max(0, u - 0.01));
    const pitch = Math.atan2(q2.y - q1.y, (L * 0.02));
    const g = new THREE.BoxGeometry(width, 0.09, 0.27);
    g.rotateX(-pitch);
    g.rotateY(yaw);
    g.translate(q.x, q.y, q.z);
    woodParts.push(tint(g, i % 3 === 0 ? 0x8a6a50 : 0xa07a58));
  }
  // Stringers, posts and handrails.
  const seg = 14;
  for (const side of [-1, 1]) {
    for (let i = 0; i < seg; i++) {
      const a = at(i / seg);
      const b = at((i + 1) / seg);
      const off = new THREE.Vector3(sideX * side * (width / 2 - 0.05), 0, sideZ * side * (width / 2 - 0.05));
      const mid = a.clone().add(b).multiplyScalar(0.5).add(off);
      const len = a.distanceTo(b);
      const pitch = Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z));
      const beam = new THREE.BoxGeometry(0.16, 0.32, len + 0.04);
      beam.rotateX(-pitch);
      beam.rotateY(yaw);
      beam.translate(mid.x, mid.y - 0.18, mid.z);
      woodParts.push(tint(beam, 0x6a4a32));
      const rail = new THREE.BoxGeometry(0.1, 0.1, len + 0.02);
      rail.rotateX(-pitch);
      rail.rotateY(yaw);
      rail.translate(mid.x, mid.y + 1.0, mid.z);
      woodParts.push(tint(rail, 0x7a5a3e));
      const cap = new THREE.BoxGeometry(0.16, 0.07, len + 0.02);
      cap.rotateX(-pitch);
      cap.rotateY(yaw);
      cap.translate(mid.x, mid.y + 1.08, mid.z);
      snowParts.push(cap);
      const post = new THREE.BoxGeometry(0.12, 1.1, 0.12);
      post.translate(a.x + off.x, a.y + 0.5, a.z + off.z);
      woodParts.push(tint(post, 0x6a4a32));
      // Diagonal brace below the rail.
      const brace = new THREE.BoxGeometry(0.06, 0.06, len * 1.1);
      brace.rotateX(-pitch + (i % 2 ? 0.5 : -0.5));
      brace.rotateY(yaw);
      brace.translate(mid.x, mid.y + 0.5, mid.z);
      woodParts.push(tint(brace, 0x7a5a3e));
    }
    const end = at(1).add(new THREE.Vector3(sideX * side * (width / 2 - 0.05), 0, sideZ * side * (width / 2 - 0.05)));
    const post = new THREE.BoxGeometry(0.12, 1.1, 0.12);
    post.translate(end.x, end.y + 0.5, end.z);
    woodParts.push(tint(post, 0x6a4a32));
  }
  // Snow lying on the deck, thicker at the edges.
  for (const side of [-1, 1]) {
    for (let i = 0; i < seg; i++) {
      const a = at(i / seg);
      const b = at((i + 1) / seg);
      const mid = a.clone().add(b).multiplyScalar(0.5).add(new THREE.Vector3(sideX * side * 1.15, 0, sideZ * side * 1.15));
      const len = a.distanceTo(b);
      const pitch = Math.atan2(b.y - a.y, Math.hypot(b.x - a.x, b.z - a.z));
      const g = new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2);
      g.scale(0.45, 0.14, len * 0.62);
      g.rotateX(-pitch);
      g.rotateY(yaw);
      g.translate(mid.x, mid.y + 0.03, mid.z);
      snowParts.push(g);
    }
  }
  // Stone abutments and lantern posts at both ends.
  const lanternPts: THREE.Vector3[] = [];
  for (const u of [0, 1]) {
    const q = at(u);
    const ab = new THREE.BoxGeometry(width + 0.8, 1.4, 1.6);
    ab.rotateY(yaw);
    ab.translate(q.x, q.y - 0.75, q.z);
    stoneParts.push(boxUV(ab, 0.4));
    const lp = q.clone().add(new THREE.Vector3(sideX * (width / 2 + 0.25), 0, sideZ * (width / 2 + 0.25)));
    const pole = new THREE.BoxGeometry(0.14, 2.2, 0.14);
    pole.translate(lp.x, lp.y + 1.1, lp.z);
    woodParts.push(tint(pole, 0x3a2414));
    lanternPts.push(lp.clone().add(new THREE.Vector3(0, 2.35, 0)));
  }
  const wood = new THREE.Mesh(boxUV(merge(woodParts), 1.1), mats.wood);
  wood.castShadow = wood.receiveShadow = true;
  const snow = new THREE.Mesh(merge(snowParts), mats.snow);
  snow.receiveShadow = true;
  const stone = new THREE.Mesh(merge(stoneParts), mats.stone);
  stone.castShadow = stone.receiveShadow = true;
  group.add(wood, snow, stone);
  for (const lp of lanternPts) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.26), mats.glow);
    box.position.copy(lp);
    group.add(box);
  }
  return { group };
}

function millWheel(mat: THREE.Material, steel: THREE.Material): { group: THREE.Group; spin: THREE.Group } {
  const R = 2.8;
  const W = 1.2;
  const group = new THREE.Group();
  const spin = new THREE.Group();
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-W / 2, W / 2]) {
    const rim = new THREE.TorusGeometry(R, 0.1, 8, 64);
    rim.rotateY(Math.PI / 2);
    rim.translate(x, 0, 0);
    parts.push(tint(rim, 0x6a4a32));
    const inner = new THREE.TorusGeometry(R * 0.55, 0.07, 6, 40);
    inner.rotateY(Math.PI / 2);
    inner.translate(x, 0, 0);
    parts.push(tint(inner, 0x6a4a32));
    for (let i = 0; i < 8; i++) {
      const sp = new THREE.BoxGeometry(0.1, R * 2, 0.12);
      sp.rotateX((i * Math.PI) / 8);
      sp.translate(x, 0, 0);
      parts.push(tint(sp, 0x5a3a22));
    }
  }
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const pad = new THREE.BoxGeometry(W + 0.15, 0.06, 0.8);
    pad.translate(0, 0, R - 0.35);
    pad.rotateX(a);
    parts.push(tint(pad, 0x8a6a50));
  }
  const hub = new THREE.CylinderGeometry(0.32, 0.32, W + 0.4, 16);
  hub.rotateZ(Math.PI / 2);
  parts.push(tint(hub, 0x3a2414));
  spin.add(new THREE.Mesh(merge(parts), mat));
  group.add(spin);
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 5.2, 12), steel);
  axle.rotation.z = Math.PI / 2;
  axle.position.x = 2.4;
  group.add(axle);
  spin.traverse((o) => {
    o.castShadow = true;
  });
  return { group, spin };
}

interface Skater {
  root: THREE.Group;
  legs: THREE.Object3D[];
  arms: THREE.Object3D[];
  ax: number;
  az: number;
  w: number;
  ph: number;
  eight: boolean;
}

function skater(rnd: () => number, kid: boolean, mat: THREE.Material): Skater {
  const root = new THREE.Group();
  const coat = [0xb3121f, 0x1f6b3a, 0x2a4f8a, 0xd9a441, 0x6b3a8a, 0xc0703f][Math.floor(rnd() * 6)] ?? 0xb3121f;
  const hat = [0xf1f5fc, 0xb3121f, 0x1f6b3a, 0xd9a441][Math.floor(rnd() * 4)] ?? 0xf1f5fc;
  const body: THREE.BufferGeometry[] = [];
  const torso = new THREE.CapsuleGeometry(0.2, 0.42, 6, 14);
  torso.translate(0, 1.2, 0);
  body.push(tint(torso, coat));
  const skirt = new THREE.CylinderGeometry(0.21, 0.27, 0.3, 14);
  skirt.translate(0, 0.95, 0);
  body.push(tint(skirt, coat));
  const head = new THREE.SphereGeometry(0.135, 16, 12);
  head.translate(0, 1.62, 0);
  body.push(tint(head, 0xe8c4a8));
  const beanie = new THREE.SphereGeometry(0.145, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  beanie.translate(0, 1.65, 0);
  body.push(tint(beanie, hat));
  const pom = new THREE.SphereGeometry(0.05, 8, 6);
  pom.translate(0, 1.81, 0);
  body.push(tint(pom, 0xf1f5fc));
  const scarf = new THREE.TorusGeometry(0.12, 0.045, 6, 16);
  scarf.rotateX(Math.PI / 2);
  scarf.translate(0, 1.47, 0);
  body.push(tint(scarf, hat === 0xf1f5fc ? 0xb3121f : 0xf1f5fc));
  const tail = new THREE.BoxGeometry(0.08, 0.3, 0.03);
  tail.translate(0.07, 1.32, -0.15);
  body.push(tint(tail, hat === 0xf1f5fc ? 0xb3121f : 0xf1f5fc));
  const torsoMesh = new THREE.Mesh(merge(body), mat);
  torsoMesh.castShadow = true;
  root.add(torsoMesh);
  const legs: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * 0.1, 0.88, 0);
    const lp: THREE.BufferGeometry[] = [];
    const leg = new THREE.CylinderGeometry(0.075, 0.06, 0.78, 10);
    leg.translate(0, -0.39, 0);
    lp.push(tint(leg, 0x2a2a3a));
    const boot = new THREE.BoxGeometry(0.12, 0.12, 0.26);
    boot.translate(0, -0.8, 0.04);
    lp.push(tint(boot, 0xf1f5fc));
    const blade = new THREE.BoxGeometry(0.02, 0.05, 0.32);
    blade.translate(0, -0.88, 0.04);
    lp.push(tint(blade, 0xc8ccd4));
    const m = new THREE.Mesh(merge(lp), mat);
    m.castShadow = true;
    hip.add(m);
    root.add(hip);
    legs.push(hip);
  }
  const arms: THREE.Object3D[] = [];
  for (const s of [-1, 1]) {
    const sh = new THREE.Group();
    sh.position.set(s * 0.24, 1.38, 0);
    const arm = new THREE.CapsuleGeometry(0.06, 0.42, 4, 8);
    arm.translate(0, -0.26, 0);
    const mitten = new THREE.SphereGeometry(0.06, 8, 6);
    mitten.translate(0, -0.52, 0);
    const m = new THREE.Mesh(merge([tint(arm, coat), tint(mitten, hat)]), mat);
    sh.rotation.z = s * 0.25;
    sh.add(m);
    root.add(sh);
    arms.push(sh);
  }
  if (kid) root.scale.setScalar(0.68);
  return {
    root,
    legs,
    arms,
    ax: 4 + rnd() * (POND.r - 6.5),
    az: 3 + rnd() * (POND.r - 6.5),
    w: (0.25 + rnd() * 0.2) * (rnd() < 0.5 ? 1 : -1),
    ph: rnd() * Math.PI * 2,
    eight: rnd() < 0.3,
  };
}

export function createAlpineRiver(mats: { wood: THREE.Material; snow: THREE.Material; stone: THREE.Material; steel: THREE.Material }): AlpineRiver {
  const group = new THREE.Group();
  const rows = RIVER.filter((p) => p.fade > 0.01);
  const index = (p: RiverSample): number => RIVER.indexOf(p);
  const c = new THREE.Color();

  // --- Banks: a fine strip following the carved ground ----------------------
  const COLS = 41;
  const bankGeo = stripGeometry(
    rows,
    (p) => {
      const E = riverStripHalf(index(p));
      return Array.from({ length: COLS }, (_, k) => {
        const u = (k / (COLS - 1)) * 2 - 1;
        return Math.sign(u) * Math.pow(Math.abs(u), 1.35) * E;
      });
    },
    (_p, _s, x, z) => groundHeight(x, z) + LIFT,
    (p, s, y, x, z) => {
      const d = Math.abs(s);
      const n = fbm2(x * 0.08, z * 0.08, 3, 17);
      c.copy(SNOW).lerp(SHADE, smoothstep(0.5, 0.25, n) * 0.45);
      const wet = smoothstep(p.level + 1.1, p.level + 0.3, y - LIFT) * smoothstep(p.half * 0.45, p.half * 0.8, d);
      c.lerp(ROCK, wet * smoothstep(0.3, 0.6, n + 0.15));
      c.lerp(BED, smoothstep(p.level - 0.2, p.level - 0.9, y - LIFT));
      return c;
    },
    (p, s) => [s * 0.25, p.s * 0.25],
  );
  const snowTex = mats.snow instanceof THREE.MeshStandardMaterial ? mats.snow.bumpMap : null;
  const bankMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, bumpMap: snowTex, bumpScale: 0.4 });
  const banks = new THREE.Mesh(bankGeo, bankMat);
  banks.receiveShadow = true;
  group.add(banks);

  // --- Open water ----------------------------------------------------------
  const wet = rows.filter((p) => p.fade > 0.97);
  const ripple = rippleTexture();
  ripple.repeat.set(1, 1);
  const waterGeo = stripGeometry(
    wet,
    (p) => Array.from({ length: 9 }, (_, k) => ((k / 8) * 2 - 1) * (p.half + 1.6)),
    (p) => p.level + LIFT,
    () => c.setRGB(1, 1, 1),
    (p, _s, col, cols) => [col / (cols - 1), p.s / 14],
  );
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x040b14,
    roughness: 0.12,
    metalness: 0.1,
    envMapIntensity: 0.55,
    bumpMap: ripple,
    bumpScale: 0.9,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.receiveShadow = true;
  group.add(water);

  // --- Ice shelves along both banks with ragged edges -------------------------
  const iceMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, envMapIntensity: 1.4 });
  for (const side of [-1, 1]) {
    const geo = stripGeometry(
      wet,
      (p) => {
        const i = index(p);
        const inner = p.half * (1 - iceReach(i, side));
        const outer = p.half + 2.8;
        return Array.from({ length: 6 }, (_, k) => side * (inner + ((outer - inner) * k) / 5));
      },
      (p, s) => p.level + LIFT + 0.05 + 0.06 * smoothstep(p.half * 0.3, p.half + 2.5, Math.abs(s)),
      (p, s, _y, x, z) => {
        const n = fbm2(x * 0.3, z * 0.3, 3, 23);
        const edge = smoothstep(p.half * 0.3, p.half * 0.9, Math.abs(s));
        return c.setRGB(0.62 + 0.3 * n, 0.76 + 0.2 * n, 0.92).lerp(SNOW, edge * 0.75);
      },
      (_p, s) => [s, 0],
    );
    const ice = new THREE.Mesh(geo, iceMat);
    ice.receiveShadow = true;
    group.add(ice);
  }

  // --- Drifting floes -------------------------------------------------------
  const rnd = mulberry32(8080);
  const floeGeo = new THREE.IcosahedronGeometry(1, 1);
  floeGeo.scale(1, 0.14, 1);
  const floeMat = new THREE.MeshStandardMaterial({ color: 0xdfeaf7, roughness: 0.35 });
  const firstWet = wet[0];
  const lastWet = wet[wet.length - 1];
  const s0 = firstWet?.s ?? 0;
  const s1 = lastWet?.s ?? 1;
  const floes = Array.from({ length: 160 }, () => ({
    s: s0 + rnd() * (s1 - s0),
    lat: (rnd() - 0.5) * 0.7,
    size: 0.4 + rnd() * 1.2,
    spin: (rnd() - 0.5) * 0.3,
    yaw: rnd() * 6,
    speed: 0.7 + rnd() * 0.5,
  }));
  const floeMesh = new THREE.InstancedMesh(floeGeo, floeMat, floes.length);
  floeMesh.receiveShadow = true;
  floeMesh.frustumCulled = false;
  group.add(floeMesh);
  const fm = new THREE.Matrix4();
  const fq = new THREE.Quaternion();
  const fs = new THREE.Vector3();
  const fp = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const sampleAt = (s: number): { p: RiverSample; q: RiverSample; t: number } | null => {
    // Samples are ~evenly spaced, so index ≈ s / step.
    const step = (s1 - s0) / Math.max(1, wet.length - 1);
    const k = Math.max(0, Math.min(wet.length - 2, Math.floor((s - s0) / step)));
    const p = wet[k];
    const q = wet[k + 1];
    if (!p || !q) return null;
    return { p, q, t: Math.max(0, Math.min(1, (s - p.s) / (q.s - p.s || 1))) };
  };

  // --- Rocks in the shallows -------------------------------------------------
  const rockGeo = new THREE.DodecahedronGeometry(1, 1);
  const rp = rockGeo.getAttribute('position');
  for (let i = 0; i < rp.count; i++) {
    const k = 0.8 + fbm2(rp.getX(i) * 2 + 3, rp.getZ(i) * 2 + rp.getY(i), 2, 31) * 0.45;
    rp.setXYZ(i, rp.getX(i) * k, rp.getY(i) * k * 0.7, rp.getZ(i) * k);
  }
  rockGeo.computeVertexNormals();
  const capGeo = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  const rockItems: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  const capItems: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  for (let k = 0; k < 140; k++) {
    const p = wet[Math.floor(rnd() * wet.length)];
    if (!p) continue;
    if (Math.abs(index(p) - MILL.at) < 8) continue;
    const side = rnd() < 0.5 ? -1 : 1;
    const off = side * p.half * (0.55 + rnd() * 0.6);
    const x = p.x + p.nx * off;
    const z = p.z + p.nz * off;
    const sc = 0.4 + Math.pow(rnd(), 2) * 1.4;
    const y = p.level + LIFT - sc * 0.25;
    rockItems.push({ p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(sc, sc, sc * (0.8 + rnd() * 0.4)), yaw: rnd() * 6 });
    capItems.push({ p: new THREE.Vector3(x, y + sc * 0.42, z), s: new THREE.Vector3(sc * 0.78, sc * 0.32, sc * 0.74), yaw: rnd() * 6 });
  }
  group.add(instance(rockGeo, new THREE.MeshStandardMaterial({ color: 0x4a5262, roughness: 0.9 }), rockItems, { castShadow: true, receiveShadow: true }));
  group.add(instance(capGeo, mats.snow, capItems, { receiveShadow: true }));

  // --- Bridges where lanes cross ---------------------------------------------
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.4, 1.4) });
  const lights: THREE.PointLight[] = [];
  for (const cx of laneCrossings()) {
    const b = bridge(cx, { wood: mats.wood, snow: mats.snow, stone: mats.stone, glow });
    group.add(b.group);
  }

  // --- Water mill wheel --------------------------------------------------------
  const mill = millWheel(mats.wood, mats.steel);
  const ms = RIVER[Math.round(MILL.at)];
  mill.group.position.set(MILL.wx, (ms?.level ?? 0) + LIFT + 2.8 - 0.9, MILL.wz);
  mill.group.rotation.y = MILL.yaw - Math.PI / 2;
  group.add(mill.group);
  // Spray where the paddles hit the water.
  const sprayGeo = new THREE.BufferGeometry();
  const SPRAY = 90;
  const sprayPos = new Float32Array(SPRAY * 3);
  sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPos, 3));
  const spray = new THREE.Points(
    sprayGeo,
    new THREE.PointsMaterial({ color: 0xdfeaf7, size: 0.16, map: softDot(), transparent: true, opacity: 0.7, depthWrite: false }),
  );
  spray.frustumCulled = false;
  group.add(spray);
  const spraySeed = Array.from({ length: SPRAY }, () => ({ a: rnd(), b: rnd(), c: rnd() }));

  // --- Skating pond ------------------------------------------------------------
  const pondIce = new THREE.Mesh(
    new THREE.CircleGeometry(POND.r + 0.6, 96),
    new THREE.MeshStandardMaterial({ color: 0xa9cbe8, map: pondTexture(), roughness: 0.12, envMapIntensity: 1.6 }),
  );
  pondIce.rotation.x = -Math.PI / 2;
  pondIce.position.set(POND.x, POND.level + 0.14, POND.z);
  pondIce.receiveShadow = true;
  group.add(pondIce);
  const rim: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  for (let i = 0; i < 54; i++) {
    const a = (i / 54) * Math.PI * 2 + rnd() * 0.05;
    const r = POND.r + 0.9 + rnd() * 0.8;
    const x = POND.x + Math.cos(a) * r;
    const z = POND.z + Math.sin(a) * r;
    rim.push({ p: new THREE.Vector3(x, groundHeight(x, z) - 0.05, z), s: new THREE.Vector3(1.2 + rnd() * 1.2, 0.3 + rnd() * 0.35, 0.7 + rnd() * 0.5), yaw: -a });
  }
  const driftGeo = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  group.add(instance(driftGeo, mats.snow, rim, { receiveShadow: true }));
  // Benches and a lamp at the pond edge.
  const benchParts: THREE.BufferGeometry[] = [];
  const lampPts: THREE.Vector3[] = [];
  for (const a of [0.6, 2.4, 4.3]) {
    const r = POND.r + 3.2;
    const x = POND.x + Math.cos(a) * r;
    const z = POND.z + Math.sin(a) * r;
    const y = groundHeight(x, z);
    const m = new THREE.Matrix4().makeRotationY(-a - Math.PI / 2).setPosition(x, y, z);
    const seat = new THREE.BoxGeometry(1.8, 0.08, 0.45);
    seat.translate(0, 0.45, 0);
    const back = new THREE.BoxGeometry(1.8, 0.4, 0.06);
    back.translate(0, 0.75, -0.2);
    const l1 = new THREE.BoxGeometry(0.08, 0.45, 0.4);
    l1.translate(-0.8, 0.22, 0);
    const l2 = new THREE.BoxGeometry(0.08, 0.45, 0.4);
    l2.translate(0.8, 0.22, 0);
    for (const g of [seat, back, l1, l2]) benchParts.push(tint(g, 0x6a4a32).applyMatrix4(m));
    const pole = new THREE.CylinderGeometry(0.05, 0.07, 2.6, 8);
    pole.translate(1.3, 1.3, 0);
    benchParts.push(tint(pole, 0x2a2a30).applyMatrix4(m));
    lampPts.push(new THREE.Vector3(1.3, 2.7, 0).applyMatrix4(m));
  }
  const benches = new THREE.Mesh(boxUV(merge(benchParts), 1.1), mats.wood);
  benches.castShadow = true;
  group.add(benches);
  for (const p of lampPts) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), glow);
    lamp.position.copy(p);
    group.add(lamp);
  }

  const skaterMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 });
  const skaters = Array.from({ length: 8 }, (_, i) => skater(rnd, i % 3 === 2, skaterMat));
  for (const s of skaters) group.add(s.root);

  const baseIntensity = lights.map((l) => l.intensity);

  return {
    group,
    lights,
    update(t: number, gain: number) {
      lights.forEach((l, i) => {
        l.intensity = (baseIntensity[i] ?? 0) * gain;
      });
      ripple.offset.y = -t * 0.08;
      mill.spin.rotation.x = -t * 0.7;
      // Floes drift downstream and wrap around.
      floes.forEach((f, i) => {
        const s = s0 + ((f.s - s0 + t * f.speed) % (s1 - s0));
        const at = sampleAt(s);
        if (!at) return;
        const { p, q, t: k } = at;
        const half = p.half + (q.half - p.half) * k;
        const lat = f.lat * half * 0.8;
        fp.set(
          p.x + (q.x - p.x) * k + p.nx * lat,
          p.level + (q.level - p.level) * k + LIFT + 0.03,
          p.z + (q.z - p.z) * k + p.nz * lat,
        );
        fq.setFromAxisAngle(up, f.yaw + t * f.spin);
        fs.set(f.size, f.size, f.size * 0.8);
        fm.compose(fp, fq, fs);
        floeMesh.setMatrixAt(i, fm);
      });
      floeMesh.instanceMatrix.needsUpdate = true;
      // Spray from the wheel.
      for (let i = 0; i < SPRAY; i++) {
        const sd = spraySeed[i];
        if (!sd) continue;
        const life = (t * 0.9 + sd.a) % 1;
        const along = (sd.b - 0.5) * 1.2;
        sprayPos[i * 3] = MILL.wx + Math.sin(MILL.yaw) * along + Math.cos(MILL.yaw) * (life * 1.6 - 0.4) * (sd.c - 0.3);
        sprayPos[i * 3 + 1] = mill.group.position.y - 2.8 + 0.9 + life * 1.4 - life * life * 1.6;
        sprayPos[i * 3 + 2] = MILL.wz + Math.cos(MILL.yaw) * along - Math.sin(MILL.yaw) * (life * 1.6 - 0.4) * (sd.c - 0.3);
      }
      sprayGeo.getAttribute('position').needsUpdate = true;
      // Skaters glide loops and figure-eights.
      for (const s of skaters) {
        const a = t * s.w + s.ph;
        const x = Math.cos(a) * s.ax;
        const z = s.eight ? Math.sin(2 * a) * s.az * 0.6 : Math.sin(a) * s.az;
        const vx = -Math.sin(a) * s.ax * s.w;
        const vz = (s.eight ? Math.cos(2 * a) * 2 * s.az * 0.6 : Math.cos(a) * s.az) * s.w;
        s.root.position.set(POND.x + x, POND.level + 0.17, POND.z + z);
        s.root.rotation.set(0, Math.atan2(vx, vz), Math.sin(a * (s.eight ? 2 : 1)) * 0.12 * Math.sign(s.w));
        const stride = Math.sin(t * 3.2 + s.ph);
        s.legs.forEach((l, k) => {
          l.rotation.x = (k ? 1 : -1) * stride * 0.3;
          l.rotation.z = (k ? -1 : 1) * Math.max(0, (k ? -1 : 1) * stride) * 0.25;
        });
        s.arms.forEach((arm, k) => {
          arm.rotation.x = (k ? -1 : 1) * stride * 0.45;
        });
      }
    },
  };
}
