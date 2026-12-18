import * as THREE from 'three';
import { fbm2, mulberry32, smoothstep } from '../../engine/noise';
import { snowBump } from '../../engine/textures';
import { uni } from '../../engine/uniforms';
import { garland, instance, merge, pineGeometry, scatter, tint, twinkleBulbs } from '../shared';
import { HOUSES, LANES, groundHeight, houseLocal, laneDistance, nearHouse, riverInfo, riverStripHalf, type HousePlan } from './layout';

/**
 * Lived-in clutter for the Alpine Village: trodden lanes, fences, drifts,
 * icicles, woodpiles, wreaths, boulders, birches, snowmen, sleds, lanterns
 * and garlands strung between the square's houses.
 */

export const STALLS = [
  { x: 6, z: -2.6, yaw: 0.35 },
  { x: -2, z: -9, yaw: 0.1 },
  { x: 13, z: 5, yaw: 1.3 },
  { x: -13, z: -2, yaw: -1.2 },
  { x: 3, z: 14, yaw: 2.8 },
  { x: 15, z: -8, yaw: 0.9 },
];
const BIG_TREE = new THREE.Vector2(-9, 8);
const WELL = new THREE.Vector2(8.5, 10.5);

const SNOW = new THREE.Color(0xdfe7f4);
const WOOD = 0x5a3a22;
const WHITE = 0xf1f5fc;

function clearOfSquare(x: number, z: number, pad: number): boolean {
  if (STALLS.some((s) => Math.hypot(s.x - x, s.z - z) < 2.6 + pad)) return false;
  if (Math.hypot(BIG_TREE.x - x, BIG_TREE.y - z) < 5 + pad) return false;
  return Math.hypot(WELL.x - x, WELL.y - z) >= 1.8 + pad;
}

function free(x: number, z: number, lanePad: number, housePad: number): boolean {
  return laneDistance(x, z) > lanePad && !nearHouse(x, z, housePad) && clearOfSquare(x, z, 1);
}

/** Fine ground over the village with packed-snow lanes, cobbles and drifts. */
function villageGround(snowTex: THREE.Texture): THREE.Mesh {
  const size = 440;
  const seg = 220;
  const geo = new THREE.PlaneGeometry(size, size, seg, seg);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const packed = new THREE.Color(0xa9b1c2);
  const cobble = new THREE.Color(0x868a96);
  const shade = new THREE.Color(0xc4d2ea);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    // Tucked under the river's own ground strip where it crosses.
    const rv = riverInfo(x, z);
    const under = rv.fade > 0 ? 3 * smoothstep(riverStripHalf(rv.at) - 1, riverStripHalf(rv.at) - 4, rv.d) * rv.fade : 0;
    pos.setY(i, groundHeight(x, z) + 0.08 - under);
    c.copy(SNOW);
    const drift = fbm2(x * 0.045, z * 0.045, 3, 91);
    c.lerp(shade, smoothstep(0.45, 0.2, drift) * 0.5);
    c.multiplyScalar(0.96 + drift * 0.08);
    const ld = laneDistance(x, z) + (fbm2(x * 0.25, z * 0.25, 2, 5) - 0.5) * 1.4;
    c.lerp(packed, smoothstep(3.4, 1.0, ld) * 0.8);
    const sq = smoothstep(22, 16, r + (fbm2(x * 0.2, z * 0.2, 2, 7) - 0.5) * 4);
    c.lerp(cobble, sq * (0.35 + 0.4 * fbm2(x * 0.6, z * 0.6, 2, 9)));
    c.lerp(SNOW, smoothstep(170, 212, r));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const tex = snowTex.clone();
  tex.repeat.set(70, 70);
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.84,
    bumpMap: tex,
    bumpScale: 0.4,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function boulderGeometry(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = 1 + (fbm2(x * 1.3 + z * 0.7 + seed, y * 1.5 - z * 0.4, 3, seed) - 0.5) * 0.7;
    pos.setXYZ(i, x * k * 1.15, y * k * 0.72, z * k);
  }
  g.computeVertexNormals();
  const nor = g.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  const rock = new THREE.Color(0x4b4f5a);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(rock).multiplyScalar(0.8 + fbm2(pos.getX(i) * 3, pos.getZ(i) * 3, 2, seed + 1) * 0.5);
    c.lerp(SNOW, smoothstep(0.35, 0.65, nor.getY(i)));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function birchGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.07, 0.13, 6, 6);
  trunk.translate(0, 3, 0);
  parts.push(tint(trunk, 0xd6d2ca));
  const rnd = mulberry32(17);
  for (let i = 0; i < 8; i++) {
    const len = 1.1 + rnd() * 1.2;
    const b = new THREE.CylinderGeometry(0.012, 0.035, len, 4);
    b.translate(0, len / 2, 0);
    b.rotateZ(0.6 + rnd() * 0.5);
    b.rotateY(rnd() * Math.PI * 2);
    b.translate(0, 2.2 + i * 0.45, 0);
    parts.push(tint(b, 0x3b3532));
  }
  return merge(parts);
}

function woodpileGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(23);
  for (let row = 0; row < 4; row++) {
    for (let i = 0; i < 9 - row; i++) {
      const log = new THREE.CylinderGeometry(0.13, 0.13, 1.0, 7);
      log.rotateZ(Math.PI / 2);
      log.translate((rnd() - 0.5) * 0.12, 0.13 + row * 0.23, -1.05 + (i + row * 0.5) * 0.26);
      parts.push(tint(log, new THREE.Color(WOOD).multiplyScalar(0.8 + rnd() * 0.6)));
    }
  }
  const cap = new THREE.BoxGeometry(1.1, 0.12, 2.0);
  cap.translate(0, 1.02, -0.2);
  parts.push(tint(cap, WHITE));
  const roof = new THREE.BoxGeometry(1.3, 0.05, 2.6);
  roof.rotateX(0);
  roof.translate(0.0, 1.25, -0.1);
  parts.push(tint(roof, 0x3a2214));
  const roofSnow = new THREE.BoxGeometry(1.35, 0.1, 2.65);
  roofSnow.translate(0, 1.32, -0.1);
  parts.push(tint(roofSnow, WHITE));
  return merge(parts);
}

function fencePostGeometry(): THREE.BufferGeometry {
  const post = new THREE.BoxGeometry(0.12, 1.1, 0.12);
  post.translate(0, 0.55, 0);
  const cap = new THREE.BoxGeometry(0.17, 0.09, 0.17);
  cap.translate(0, 1.13, 0);
  return merge([tint(post, WOOD), tint(cap, WHITE)]);
}

function fenceRailGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const y of [0.45, 0.85]) {
    const rail = new THREE.BoxGeometry(1, 0.07, 0.05);
    rail.translate(0, y, 0);
    parts.push(tint(rail, 0x6a4529));
    const sn = new THREE.BoxGeometry(1, 0.04, 0.08);
    sn.translate(0, y + 0.05, 0);
    parts.push(tint(sn, WHITE));
  }
  return merge(parts);
}

function wreathGeometry(): THREE.BufferGeometry {
  const ring = new THREE.TorusGeometry(0.3, 0.1, 6, 16);
  const bow = new THREE.BoxGeometry(0.2, 0.12, 0.06);
  bow.translate(0, -0.3, 0.06);
  const parts = [tint(ring, 0x1c4a2a), tint(bow, 0xa0101e)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    const berry = new THREE.SphereGeometry(0.035, 6, 4);
    berry.translate(Math.cos(a) * 0.3, Math.sin(a) * 0.3, 0.09);
    parts.push(tint(berry, 0xd01a22));
  }
  return merge(parts);
}

function sledGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const x of [-0.24, 0.24]) {
    const runner = new THREE.BoxGeometry(0.05, 0.06, 1.3);
    runner.translate(x, 0.03, 0);
    parts.push(tint(runner, 0x2a2a2e));
    const curl = new THREE.BoxGeometry(0.05, 0.06, 0.3);
    curl.rotateX(-0.9);
    curl.translate(x, 0.13, 0.72);
    parts.push(tint(curl, 0x2a2a2e));
    for (const z of [-0.4, 0.35]) {
      const leg = new THREE.BoxGeometry(0.05, 0.18, 0.05);
      leg.translate(x, 0.13, z);
      parts.push(tint(leg, 0x5a2a18));
    }
  }
  const seat = new THREE.BoxGeometry(0.6, 0.05, 1.0);
  seat.translate(0, 0.24, 0);
  parts.push(tint(seat, 0x8a1f17));
  const sn = new THREE.BoxGeometry(0.5, 0.05, 0.6);
  sn.translate(0, 0.28, -0.1);
  parts.push(tint(sn, WHITE));
  return merge(parts);
}

function benchGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const seat = new THREE.BoxGeometry(1.8, 0.08, 0.45);
  seat.translate(0, 0.45, 0);
  parts.push(tint(seat, 0x6a4529));
  const back = new THREE.BoxGeometry(1.8, 0.4, 0.06);
  back.translate(0, 0.8, -0.22);
  parts.push(tint(back, 0x6a4529));
  for (const x of [-0.8, 0.8]) {
    const leg = new THREE.BoxGeometry(0.08, 0.45, 0.45);
    leg.translate(x, 0.22, 0);
    parts.push(tint(leg, 0x1b1b20));
  }
  const sn = new THREE.BoxGeometry(1.75, 0.08, 0.42);
  sn.translate(0, 0.53, 0.01);
  parts.push(tint(sn, WHITE));
  return merge(parts);
}

function crateGeometry(): THREE.BufferGeometry {
  const box = new THREE.BoxGeometry(0.7, 0.6, 0.7);
  box.translate(0, 0.3, 0);
  const sn = new THREE.BoxGeometry(0.66, 0.08, 0.66);
  sn.translate(0, 0.64, 0);
  return merge([tint(box, 0x7a5432), tint(sn, WHITE)]);
}

function barrelGeometry(): THREE.BufferGeometry {
  const b = new THREE.CylinderGeometry(0.32, 0.32, 0.85, 12);
  b.translate(0, 0.425, 0);
  const parts = [tint(b, 0x5d3b20)];
  for (const y of [0.15, 0.7]) {
    const hoop = new THREE.CylinderGeometry(0.335, 0.335, 0.05, 12);
    hoop.translate(0, y, 0);
    parts.push(tint(hoop, 0x222226));
  }
  const sn = new THREE.CylinderGeometry(0.3, 0.3, 0.07, 12);
  sn.translate(0, 0.88, 0);
  parts.push(tint(sn, WHITE));
  return merge(parts);
}

function lampPostGeometry(): THREE.BufferGeometry {
  const post = new THREE.CylinderGeometry(0.06, 0.1, 3.2, 6);
  post.translate(0, 1.6, 0);
  const arm = new THREE.BoxGeometry(0.75, 0.05, 0.05);
  arm.translate(0.36, 3.1, 0);
  const hang = new THREE.BoxGeometry(0.02, 0.18, 0.02);
  hang.translate(0.68, 3.0, 0);
  const roof = new THREE.ConeGeometry(0.26, 0.2, 4);
  roof.rotateY(Math.PI / 4);
  roof.translate(0.68, 2.92, 0);
  const sn = new THREE.ConeGeometry(0.24, 0.1, 4);
  sn.rotateY(Math.PI / 4);
  sn.translate(0.68, 3.0, 0);
  return merge([tint(post, 0x1b1b20), tint(arm, 0x1b1b20), tint(hang, 0x1b1b20), tint(roof, 0x1b1b20), tint(sn, WHITE)]);
}

function snowman(rnd: () => number, snowMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const coal = new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.6 });
  const carrot = new THREE.MeshStandardMaterial({ color: 0xe0741c, roughness: 0.5 });
  const scarf = new THREE.MeshStandardMaterial({ color: rnd() > 0.5 ? 0xa0101e : 0x0f5a33, roughness: 0.8 });
  const stick = new THREE.MeshStandardMaterial({ color: 0x3b2616, roughness: 0.9 });
  const sizes: [number, number][] = [
    [0.62, 0.5],
    [0.45, 1.25],
    [0.32, 1.85],
  ];
  for (const [r, y] of sizes) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(r, 18, 12), snowMat);
    s.position.y = y;
    s.scale.y = 0.92;
    s.castShadow = true;
    g.add(s);
  }
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 8), carrot);
  nose.rotation.x = Math.PI / 2;
  nose.position.set(0, 1.86, 0.42);
  g.add(nose);
  for (const x of [-0.11, 0.11]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 6, 4), coal);
    eye.position.set(x, 1.96, 0.28);
    g.add(eye);
  }
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.04, 6, 4), coal);
    b.position.set(0, 1.05 + i * 0.17, 0.43 - Math.abs(i - 1) * 0.02);
    g.add(b);
  }
  const sc = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.07, 6, 16), scarf);
  sc.rotation.x = Math.PI / 2;
  sc.position.y = 1.6;
  g.add(sc);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.4, 0.04), scarf);
  tail.position.set(0.16, 1.4, 0.3);
  tail.rotation.z = 0.2;
  g.add(tail);
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.32, 14), coal);
  hat.position.y = 2.25;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.03, 14), coal);
  brim.position.y = 2.1;
  g.add(hat, brim);
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.025, 0.9, 5), stick);
    arm.position.set(side * 0.7, 1.4, 0);
    arm.rotation.z = side * (1.0 + rnd() * 0.4);
    g.add(arm);
  }
  return g;
}

function well(stoneMat: THREE.Material, snowMat: THREE.Material, woodMat: THREE.Material): THREE.Group {
  const g = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.2, 0.95, 16, 1, true), stoneMat);
  ring.position.y = 0.47;
  ring.castShadow = true;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.13, 6, 20), snowMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.97;
  const water = new THREE.Mesh(new THREE.CircleGeometry(1.05, 20), new THREE.MeshStandardMaterial({ color: 0x0b1424, roughness: 0.1 }));
  water.rotation.x = -Math.PI / 2;
  water.position.y = 0.6;
  g.add(ring, rim, water);
  for (const x of [-1.05, 1.05]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.4, 0.16), woodMat);
    post.position.set(x, 1.2, 0);
    post.castShadow = true;
    g.add(post);
  }
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-1.5, 0);
  roofShape.lineTo(1.5, 0);
  roofShape.lineTo(0, 0.9);
  roofShape.lineTo(-1.5, 0);
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 1.6, bevelEnabled: false });
  roofGeo.translate(0, 2.35, -0.8);
  const roof = new THREE.Mesh(roofGeo, snowMat);
  roof.castShadow = true;
  g.add(roof);
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.1, 8), woodMat);
  axle.rotation.z = Math.PI / 2;
  axle.position.y = 1.9;
  const bucket = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.13, 0.28, 10), woodMat);
  bucket.position.set(0.2, 1.35, 0);
  g.add(axle, bucket);
  return g;
}

/** Resamples a lane polyline at even spacing, offset to one side. */
function offsetLane(pts: THREE.Vector2[], spacing: number, offset: number): { x: number; z: number; nx: number; nz: number; s: number }[] {
  const out: { x: number; z: number; nx: number; nz: number; s: number }[] = [];
  let s = 0;
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (!a || !b) continue;
    const len = a.distanceTo(b);
    const dx = (b.x - a.x) / len;
    const dz = (b.y - a.y) / len;
    let t = carry;
    while (t < len) {
      const x = a.x + dx * t;
      const z = a.y + dz * t;
      out.push({ x: x - dz * offset, z: z + dx * offset, nx: -dz, nz: dx, s: s + t });
      t += spacing;
    }
    carry = t - len;
    s += len;
  }
  return out;
}

export interface AlpineDetails {
  group: THREE.Group;
  lampLights: THREE.PointLight[];
  update(t: number, gain: number): void;
}

export function createAlpineDetails(mats: { snow: THREE.Material; stone: THREE.Material; wood: THREE.Material }): AlpineDetails {
  const group = new THREE.Group();
  const rnd = mulberry32(777);
  const snowTex = snowBump();
  group.add(villageGround(snowTex));

  const vcMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const driftTex = snowTex.clone();
  driftTex.repeat.set(3, 3);
  const driftMat = new THREE.MeshStandardMaterial({ color: 0xeef3fb, roughness: 0.78, bumpMap: driftTex, bumpScale: 0.3 });
  const iceMat = new THREE.MeshStandardMaterial({ color: 0xd8f0ff, roughness: 0.06, metalness: 0.1, emissive: 0x2a5a9a, emissiveIntensity: 0.35 });

  const near = HOUSES.filter((h) => Math.hypot(h.x, h.z) < 240);

  // --- Snow drifts against walls, along fences and across the meadows ------
  const driftGeo = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const drifts: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  for (const h of HOUSES) {
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const side = rnd() < 0.5 ? -1 : 1;
      if (rnd() < 0.5) {
        drifts.push({ p: houseLocal(h, side * (h.w / 2 + 0.25), -0.05, (rnd() - 0.5) * h.d * 0.6), s: new THREE.Vector3(0.9 + rnd() * 0.9, 0.5 + rnd() * 0.7, h.d * (0.2 + rnd() * 0.25)), yaw: h.yaw });
      } else {
        drifts.push({ p: houseLocal(h, (rnd() - 0.5) * h.w * 0.6, -0.05, -(h.d / 2 + 0.25)), s: new THREE.Vector3(h.w * (0.2 + rnd() * 0.25), 0.5 + rnd() * 0.7, 0.9 + rnd() * 0.9), yaw: h.yaw });
      }
    }
  }
  for (const s of scatter(420, 41, 26, 520, (x, z) => free(x, z, 4, 2.5))) {
    drifts.push({ p: new THREE.Vector3(s.x, groundHeight(s.x, s.z) - 0.12, s.z), s: new THREE.Vector3(2 + s.r * 6, 0.25 + s.r * 0.8, 1.4 + s.r * 3), yaw: s.r * 37 });
  }

  // --- Fences along the lanes, with gaps and the odd leaning post ---------
  const posts: { p: THREE.Vector3; s: number; yaw: number; tilt: number }[] = [];
  const rails: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  LANES.forEach((pts, li) => {
    for (const side of [-1, 1]) {
      const line = offsetLane(pts, 2.4, side * 4.3);
      let prev: THREE.Vector3 | null = null;
      for (const q of line) {
        const r = Math.hypot(q.x, q.z);
        const on = r > 26 && fbm2(q.s * 0.02, li * 5 + side, 2, 11) > 0.47 && !nearHouse(q.x, q.z, 0.8) && clearOfSquare(q.x, q.z, 0.5);
        if (!on) {
          prev = null;
          continue;
        }
        const p = new THREE.Vector3(q.x, groundHeight(q.x, q.z), q.z);
        posts.push({ p, s: 0.9 + rnd() * 0.2, yaw: rnd() * 0.4, tilt: (rnd() - 0.5) * 0.12 });
        if (prev) {
          const mid = prev.clone().add(p).multiplyScalar(0.5);
          const len = prev.distanceTo(p);
          rails.push({ p: mid, s: new THREE.Vector3(len, 1, 1), yaw: Math.atan2(-(p.z - prev.z), p.x - prev.x) });
        }
        if (rnd() < 0.18) {
          drifts.push({ p: p.clone().setY(p.y - 0.1), s: new THREE.Vector3(1.6 + rnd() * 2, 0.3 + rnd() * 0.5, 0.8 + rnd()), yaw: Math.atan2(-q.nz, q.nx) + Math.PI / 2 });
        }
        prev = p;
      }
    }
  });
  group.add(instance(fencePostGeometry(), vcMat, posts, { castShadow: true, receiveShadow: true }));
  group.add(instance(fenceRailGeometry(), vcMat, rails, { castShadow: true, receiveShadow: true }));
  group.add(instance(driftGeo, driftMat, drifts, { receiveShadow: true }));

  // --- Icicles under every eave, wreaths on the doors ----------------------
  const icicleGeo = new THREE.ConeGeometry(1, 1, 5, 1);
  icicleGeo.rotateX(Math.PI);
  icicleGeo.translate(0, -0.5, 0);
  const icicles: { p: THREE.Vector3; s: THREE.Vector3 }[] = [];
  const wreaths: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  const woodpiles: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  const saplings: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  for (const h of near) {
    const span = h.d + 1;
    const n = Math.floor(span / 0.3);
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        if (rnd() < 0.35) continue;
        const len = 0.12 + rnd() * rnd() * 0.95;
        icicles.push({ p: houseLocal(h, (side * (h.w + 1.35)) / 2 - side * 0.05, h.h + 0.72, -span / 2 + (i + rnd()) * 0.3), s: new THREE.Vector3(0.04 + len * 0.05, len, 0.04 + len * 0.05) });
      }
    }
    if (h.kind !== 'barn' && rnd() < 0.7) wreaths.push({ p: houseLocal(h, 0, 2.2, h.d / 2 + 0.2), s: 1, yaw: h.yaw });
    if (rnd() < 0.6) {
      const side = rnd() < 0.5 ? -1 : 1;
      woodpiles.push({ p: houseLocal(h, side * (h.w / 2 + 0.75), 0, (rnd() - 0.5) * Math.max(0, h.d - 3.5)), s: 0.9 + rnd() * 0.3, yaw: h.yaw });
    }
    const k = Math.floor(rnd() * 3);
    for (let i = 0; i < k; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.max(h.w, h.d) * 0.62 + 2.5 + rnd() * 4;
      const x = h.x + Math.cos(a) * rr;
      const z = h.z + Math.sin(a) * rr;
      if (!free(x, z, 3.2, 1.2)) continue;
      const sc = 1.6 + rnd() * 2.4;
      saplings.push({ p: new THREE.Vector3(x, groundHeight(x, z) - 0.1, z), s: new THREE.Vector3(sc * (0.85 + rnd() * 0.3), sc * (0.9 + rnd() * 0.35), sc), yaw: rnd() * 6 });
    }
  }
  group.add(instance(icicleGeo, iceMat, icicles));
  group.add(instance(wreathGeometry(), vcMat, wreaths));
  group.add(instance(woodpileGeometry(), vcMat, woodpiles, { castShadow: true, receiveShadow: true }));
  group.add(instance(pineGeometry(true), vcMat, saplings, { castShadow: true, receiveShadow: true }));

  // --- Boulders in clusters, birch groves, stumps ----------------------------
  const rocksA = boulderGeometry(13);
  const rocksB = boulderGeometry(57);
  const rockItems: { p: THREE.Vector3; s: THREE.Vector3; yaw: number; tilt: number }[][] = [[], []];
  for (const s of scatter(320, 61, 24, 1500, (x, z, r) => free(x, z, 4.5, 2) && (fbm2(x * 0.012, z * 0.012, 2, 63) > 0.5 || r() < 0.08))) {
    const k = 0.4 + Math.pow(s.r, 3) * 4.5;
    rockItems[Math.floor(s.r * 977) % 2]?.push({
      p: new THREE.Vector3(s.x, groundHeight(s.x, s.z) - k * 0.25, s.z),
      s: new THREE.Vector3(k * (0.8 + (s.r * 13) % 0.5), k * (0.7 + (s.r * 7) % 0.6), k),
      yaw: s.r * 41,
      tilt: ((s.r * 17) % 1 - 0.5) * 0.3,
    });
  }
  LANES.forEach((pts) => {
    for (const q of offsetLane(pts, 7, 3.2)) {
      if (rnd() < 0.55) continue;
      const side = rnd() < 0.5 ? -1 : 1;
      const x = q.x + q.nx * (side < 0 ? -6.4 : 0) + (rnd() - 0.5);
      const z = q.z + q.nz * (side < 0 ? -6.4 : 0) + (rnd() - 0.5);
      if (!free(x, z, 2.6, 0.6)) continue;
      const k = 0.25 + rnd() * 0.45;
      rockItems[0]?.push({ p: new THREE.Vector3(x, groundHeight(x, z) - k * 0.2, z), s: new THREE.Vector3(k, k, k), yaw: rnd() * 6, tilt: 0 });
    }
  });
  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
  group.add(instance(rocksA, rockMat, rockItems[0] ?? [], { castShadow: true, receiveShadow: true }));
  group.add(instance(rocksB, rockMat, rockItems[1] ?? [], { castShadow: true, receiveShadow: true }));

  const birches = scatter(420, 71, 45, 1300, (x, z, r) => free(x, z, 5, 3) && (fbm2(x * 0.005, z * 0.005, 3, 88) > 0.54 || r() < 0.04));
  group.add(
    instance(
      birchGeometry(),
      vcMat,
      birches.map((s) => ({ p: new THREE.Vector3(s.x, groundHeight(s.x, s.z) - 0.2, s.z), s: new THREE.Vector3(0.8 + s.r * 0.7, 0.75 + s.r * 0.9, 0.8 + s.r * 0.7), yaw: s.r * 50, tilt: (s.r - 0.5) * 0.12 })),
      { castShadow: true },
    ),
  );
  const stumpGeo = merge([
    (() => {
      const g = new THREE.CylinderGeometry(0.3, 0.38, 0.5, 8);
      g.translate(0, 0.25, 0);
      return tint(g, 0x4a2f1c);
    })(),
    (() => {
      const g = new THREE.CylinderGeometry(0.32, 0.3, 0.12, 8);
      g.translate(0, 0.54, 0);
      return tint(g, WHITE);
    })(),
  ]);
  const stumps = scatter(160, 83, 60, 900, (x, z) => free(x, z, 4, 2));
  group.add(instance(stumpGeo, vcMat, stumps.map((s) => ({ p: new THREE.Vector3(s.x, groundHeight(s.x, s.z) - 0.05, s.z), s: 0.8 + s.r, yaw: s.r * 9 })), { castShadow: true }));

  // --- Sleds, snowmen, benches, market crates, the well ----------------------
  const sleds: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  const squareHouses = HOUSES.filter((h) => Math.hypot(h.x, h.z) < 60);
  squareHouses.forEach((h: HousePlan, i) => {
    if (i % 2 === 0) {
      const p = houseLocal(h, (rnd() < 0.5 ? -1 : 1) * (1.5 + rnd()), 0.02, h.d / 2 + 1.5);
      if (clearOfSquare(p.x, p.z, 0.5)) sleds.push({ p, s: 1, yaw: h.yaw + (rnd() - 0.5) * 1.2 });
    }
  });
  group.add(instance(sledGeometry(), vcMat, sleds, { castShadow: true }));

  let snowmen = 0;
  for (const h of squareHouses) {
    if (snowmen >= 5 || rnd() < 0.4) continue;
    const p = houseLocal(h, (rnd() - 0.5) * 5, 0, h.d / 2 + 4 + rnd() * 2);
    if (!clearOfSquare(p.x, p.z, 1.2) || laneDistance(p.x, p.z) < 2.5 || Math.hypot(p.x - 6, p.z + 2.6) < 6) continue;
    const sm = snowman(rnd, mats.snow);
    sm.position.copy(p);
    sm.rotation.y = h.yaw + Math.PI + (rnd() - 0.5) * 0.8;
    sm.scale.setScalar(0.9 + rnd() * 0.25);
    group.add(sm);
    snowmen++;
  }
  for (const s of scatter(3, 97, 55, 110, (x, z) => free(x, z, 4, 4))) {
    const sm = snowman(rnd, mats.snow);
    sm.position.set(s.x, groundHeight(s.x, s.z), s.z);
    sm.rotation.y = s.r * 6;
    group.add(sm);
  }

  const benches: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  for (let i = 0; i < 3; i++) {
    const a = 0.6 + i * 2.1;
    const x = BIG_TREE.x + Math.cos(a) * 6.5;
    const z = BIG_TREE.y + Math.sin(a) * 6.5;
    benches.push({ p: new THREE.Vector3(x, groundHeight(x, z), z), s: 1, yaw: Math.atan2(BIG_TREE.x - x, BIG_TREE.y - z) });
  }
  group.add(instance(benchGeometry(), vcMat, benches, { castShadow: true }));

  const crates: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  const barrels: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  STALLS.forEach((st, i) => {
    if (i === 0) return; // keep the globe stall clean for the camera
    const k = 2 + Math.floor(rnd() * 3);
    for (let j = 0; j < k; j++) {
      const local = new THREE.Vector3((rnd() < 0.5 ? -1 : 1) * (2.0 + rnd() * 0.6), 0, -0.6 + rnd() * 1.4).applyAxisAngle(up, st.yaw);
      const p = new THREE.Vector3(st.x + local.x, 0, st.z + local.z);
      p.y = groundHeight(p.x, p.z);
      (rnd() < 0.55 ? crates : barrels).push({ p, s: 0.85 + rnd() * 0.3, yaw: rnd() * 3 });
      if (rnd() < 0.3) crates.push({ p: p.clone().add(new THREE.Vector3(0, 0.62, 0)), s: 0.7, yaw: rnd() * 3 });
    }
  });
  group.add(instance(crateGeometry(), vcMat, crates, { castShadow: true, receiveShadow: true }));
  group.add(instance(barrelGeometry(), vcMat, barrels, { castShadow: true, receiveShadow: true }));

  const w = well(mats.stone, mats.snow, mats.wood);
  w.position.set(WELL.x, groundHeight(WELL.x, WELL.y), WELL.y);
  w.rotation.y = 0.7;
  group.add(w);

  // --- Lanterns along the lanes -------------------------------------------
  const lampItems: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  const glassItems: { p: THREE.Vector3; s: number }[] = [];
  LANES.forEach((pts, li) => {
    let side = li % 2 ? 1 : -1;
    for (const q of offsetLane(pts, 17 + li * 1.3, 0)) {
      const r = Math.hypot(q.x, q.z);
      if (r < 21 || r > 150) continue;
      side = -side;
      const x = q.x + q.nx * side * 2.7;
      const z = q.z + q.nz * side * 2.7;
      if (nearHouse(x, z, 0.3)) continue;
      const yaw = Math.atan2(q.nz * side, -q.nx * side);
      const p = new THREE.Vector3(x, groundHeight(x, z), z);
      lampItems.push({ p, s: 1, yaw });
      glassItems.push({ p: new THREE.Vector3(x + Math.cos(yaw) * 0.68, p.y + 2.72, z - Math.sin(yaw) * 0.68), s: 1 });
    }
  });
  // A few posts inside the square too.
  for (const [x, z] of [
    [9, -12],
    [-16, 9],
    [-4, 18],
    [18, 1],
  ] as const) {
    const yaw = Math.atan2(z, -x);
    const p = new THREE.Vector3(x, groundHeight(x, z), z);
    lampItems.push({ p, s: 1, yaw });
    glassItems.push({ p: new THREE.Vector3(x + Math.cos(yaw) * 0.68, p.y + 2.72, z - Math.sin(yaw) * 0.68), s: 1 });
  }
  group.add(instance(lampPostGeometry(), vcMat, lampItems, { castShadow: true }));
  const glassMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 3.2, 1.4) });
  const glassGeo = new THREE.BoxGeometry(0.24, 0.32, 0.24);
  group.add(instance(glassGeo, glassMat, glassItems));
  const lampLights: THREE.PointLight[] = [];
  [...glassItems]
    .sort((a, b) => a.p.length() - b.p.length())
    .slice(0, 6)
    .forEach((g) => {
      const pl = new THREE.PointLight(0xffa850, 9, 15, 1.7);
      pl.position.copy(g.p);
      group.add(pl);
      lampLights.push(pl);
    });

  // --- Lights strung between the square's houses and along their eaves ------
  const bulbPts: THREE.Vector3[] = [];
  const front = HOUSES.filter((h) => Math.hypot(h.x, h.z) < 45);
  let strings = 0;
  for (let i = 0; i < front.length && strings < 9; i++) {
    for (let j = i + 1; j < front.length && strings < 9; j++) {
      const a = front[i];
      const b = front[j];
      if (!a || !b) continue;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < 11 || d > 26 || rnd() < 0.4) continue;
      const pa = houseLocal(a, 0, a.h + 0.3, a.d / 2 + 0.3);
      const pb = houseLocal(b, 0, b.h + 0.3, b.d / 2 + 0.3);
      bulbPts.push(...garland(pa, pb, 1.4 + d * 0.06, Math.round(d * 2.2)));
      strings++;
    }
  }
  for (const h of HOUSES.filter((hh) => Math.hypot(hh.x, hh.z) < 70)) {
    if (rnd() < 0.45) continue;
    const side = rnd() < 0.5 ? -1 : 1;
    const n = Math.round(h.d * 3);
    const a = houseLocal(h, (side * (h.w + 1.35)) / 2, h.h + 0.62, -(h.d + 1) / 2);
    const b = houseLocal(h, (side * (h.w + 1.35)) / 2, h.h + 0.62, (h.d + 1) / 2);
    bulbPts.push(...garland(a, b, 0.12, n));
  }
  const bulbs = twinkleBulbs(bulbPts, 0.05, 19);
  group.add(bulbs.mesh);

  const glassBase = new THREE.Color(5, 3.2, 1.4);
  return {
    group,
    lampLights,
    update(t: number, gain: number) {
      uni(bulbs.material, 'uTime').value = t;
      uni(bulbs.material, 'uGain').value = gain;
      glassMat.color.copy(glassBase).multiplyScalar(gain * (0.95 + Math.sin(t * 9) * 0.03));
      lampLights.forEach((l, i) => {
        l.intensity = (9 + Math.sin(t * 7 + i * 3) * 0.6 + Math.sin(t * 13 + i) * 0.4) * gain;
      });
    },
  };
}
