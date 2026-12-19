import * as THREE from 'three';
import { fbm2, mulberry32, smoothstep } from '../../engine/noise';
import { uni } from '../../engine/uniforms';
import { instance, merge, pineGeometry, scatter, tint, twinkleBulbs } from '../shared';

/**
 * Texture for the Frozen Kingdom: cracks and snow patches across the lake,
 * pressure ridges, ice floes, a frozen-waterfall cliff behind the palace,
 * icicles on walls and bridges, an avenue of ice obelisks and frosted forests.
 */

export interface FrozenTower {
  x: number;
  z: number;
  r: number;
  h: number;
}

export interface FrozenDetailOptions {
  palace: THREE.Vector3;
  globe: THREE.Vector3;
  height: (x: number, z: number) => number;
  towers: FrozenTower[];
  walls: [THREE.Vector2, THREE.Vector2][];
  bridges: THREE.Vector3[][];
  shardMat: THREE.Material;
}

export interface FrozenDetails {
  group: THREE.Group;
  update(t: number, gain: number): void;
}

/** Ground plan of the low camera flight; big obstacles keep clear of it. */
const CAMERA_CLEAR: [number, number][] = [
  [60, 22],
  [-30, -2],
  [-12, 42],
  [0, 30],
];

function clearOfCamera(x: number, z: number, pad: number): boolean {
  return CAMERA_CLEAR.every(([cx, cz]) => Math.hypot(x - cx, z - cz) > pad);
}

function blobGeometry(seed: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const n = 28;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = 1 + (fbm2(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6, 3, seed) - 0.5) * 0.9;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  const g = new THREE.ShapeGeometry(s);
  g.rotateX(-Math.PI / 2);
  return g;
}

/** Branching random-walk cracks as flat ribbons. */
function crackGeometry(o: FrozenDetailOptions): THREE.BufferGeometry {
  const rnd = mulberry32(303);
  const pos: number[] = [];
  const col: number[] = [];
  const walk = (x: number, z: number, a: number, steps: number, step: number, w0: number, depth: number): void => {
    let px = x;
    let pz = z;
    let ang = a;
    for (let i = 0; i < steps; i++) {
      ang += (rnd() - 0.5) * 0.7;
      const len = step * (0.6 + rnd() * 0.8);
      const nx = px + Math.cos(ang) * len;
      const nz = pz + Math.sin(ang) * len;
      if (Math.hypot(nx, nz) > 880 || Math.hypot(nx - o.palace.x, nz - o.palace.z) < 42) return;
      const f = 1 - i / steps;
      const w = w0 * (0.35 + 0.65 * f);
      const ox = -Math.sin(ang) * w;
      const oz = Math.cos(ang) * w;
      const y = 0.035;
      pos.push(px - ox, y, pz - oz, px + ox, y, pz + oz, nx + ox, y, nz + oz);
      pos.push(px - ox, y, pz - oz, nx + ox, y, nz + oz, nx - ox, y, nz - oz);
      const b = 0.45 + 0.55 * f;
      for (let k = 0; k < 6; k++) col.push(b, b, b);
      if (depth < 2 && rnd() < 0.09) walk(nx, nz, ang + (rnd() < 0.5 ? -1 : 1) * (0.6 + rnd() * 0.6), Math.floor(steps * 0.45), step * 0.8, w * 0.8, depth + 1);
      px = nx;
      pz = nz;
    }
  };
  // Starburst under the globe dais.
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + rnd() * 0.4;
    walk(o.globe.x + Math.cos(a) * 8, o.globe.z + Math.sin(a) * 8, a, 26 + Math.floor(rnd() * 20), 1.4, 0.12, 0);
  }
  // Long cracks across the whole lake.
  for (let i = 0; i < 70; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 30 + Math.sqrt(rnd()) * 780;
    const scale = 1 + r / 220;
    walk(Math.cos(a) * r, Math.sin(a) * r, rnd() * Math.PI * 2, 20 + Math.floor(rnd() * 50), 2.2 * scale, 0.12 * scale, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function floeGeometry(seed: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const k = 1 + (fbm2(x * 1.7 + seed, z * 1.7 + y, 2, seed) - 0.5) * 0.8;
    p.setXYZ(i, x * k * 1.3, y * k * (y > 0 ? 0.9 : 0.4), z * k);
  }
  g.computeVertexNormals();
  return g;
}

const CLIFF_R = 165;
const CLIFF_SPAN = 1.05;
const CLIFF_MID = -Math.PI / 2;

function cliffHeight(theta: number): number {
  const edge = smoothstep(0, 0.3, CLIFF_SPAN - Math.abs(theta - CLIFF_MID));
  return (30 + fbm2(theta * 4, 1.3, 3, 21) * 28) * edge;
}

function cliffRadius(theta: number, v: number): number {
  return CLIFF_R + (fbm2(theta * 6, v * 2.2, 3, 5) - 0.5) * 12 + (fbm2(theta * 40, v * 6, 2, 9) - 0.5) * 2.5 + v * 8;
}

function cliffGeometry(center: THREE.Vector3): THREE.BufferGeometry {
  const cols = 140;
  const face = 26;
  const back = [14, 40, 80];
  const rows = face + back.length;
  const pos: number[] = [];
  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= cols; i++) {
      const th = CLIFF_MID - CLIFF_SPAN + (i / cols) * CLIFF_SPAN * 2;
      const hh = cliffHeight(th);
      let r: number;
      let y: number;
      if (j <= face) {
        const v = j / face;
        r = cliffRadius(th, v);
        y = -2 + v * (hh + 2) + (fbm2(th * 30, v * 8, 2, 6) - 0.5) * 1.2 * v;
      } else {
        r = cliffRadius(th, 1) + (back[j - face - 1] ?? 0);
        y = hh + (fbm2(th * 6, j, 2, 8) - 0.5) * 6;
      }
      pos.push(center.x + Math.cos(th) * r, y, center.z + Math.sin(th) * r);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      const b = a + 1;
      const c = a + cols + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nor = g.getAttribute('normal');
  const p = g.getAttribute('position');
  const col = new Float32Array(p.count * 3);
  // Blue-grey ice-rock with pale frozen seams, snow on every ledge and the top.
  const rock = new THREE.Color(0x6c86a8);
  const ice = new THREE.Color(0xa9d4f2);
  const snow = new THREE.Color(0xeef6ff);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    c.copy(rock).multiplyScalar(0.85 + fbm2(x * 0.05 + z * 0.05, y * 0.12, 3, 3) * 0.4);
    c.lerp(ice, smoothstep(0.55, 0.75, fbm2(x * 0.12 + z * 0.12, y * 0.02, 2, 4)) * 0.7);
    const up = nor.getY(i);
    c.lerp(snow, Math.max(smoothstep(0.15, 0.45, up), smoothstep(0.88, 1, y / Math.max(1, cliffHeight(Math.atan2(z - center.z, x - center.x))))));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function streakTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, '#d8f3ff');
    g.addColorStop(0.6, '#7cc4f0');
    g.addColorStop(1, '#bfe8ff');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 256);
    const rnd = mulberry32(12);
    for (let i = 0; i < 90; i++) {
      const x = rnd() * 128;
      const w = 1 + rnd() * 4;
      ctx.globalAlpha = 0.15 + rnd() * 0.5;
      ctx.fillStyle = rnd() < 0.5 ? '#ffffff' : '#3d84c4';
      ctx.fillRect(x, rnd() * 40, w, 200 + rnd() * 60);
    }
    ctx.globalAlpha = 1;
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function waterfallGeometry(center: THREE.Vector3, theta: number, width: number): THREE.BufferGeometry {
  const cols = 10;
  const rows = 24;
  const h = cliffHeight(theta);
  const pos: number[] = [];
  const uv: number[] = [];
  const half = width / 2 / CLIFF_R;
  for (let j = 0; j <= rows; j++) {
    const v = j / rows;
    for (let i = 0; i <= cols; i++) {
      const u = i / cols;
      const th = theta - half + u * half * 2;
      const bulge = Math.sin(v * Math.PI) * 2.5 + (1 - v) * 3 * (1 - Math.abs(u - 0.5) * 2);
      const r = cliffRadius(th, v) - 1.8 - bulge;
      const y = -1 + v * (h + 0.5);
      pos.push(center.x + Math.cos(th) * r, y, center.z + Math.sin(th) * r);
      uv.push(u * 2, v);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const a = j * (cols + 1) + i;
      idx.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function createFrozenDetails(o: FrozenDetailOptions): FrozenDetails {
  const group = new THREE.Group();
  const rnd = mulberry32(919);
  const onLake = (x: number, z: number, pad: number): boolean =>
    Math.hypot(x, z) < 860 && Math.hypot(x - o.palace.x, z - o.palace.z) > 52 + pad && Math.hypot(x - o.globe.x, z - o.globe.z) > 10 + pad;

  // --- Snow patches and cracks across the ice ------------------------------
  const patchMat = new THREE.MeshStandardMaterial({ color: 0xe6f1ff, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const patchSets: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[][] = [[], []];
  for (const s of scatter(320, 51, 14, 860, (x, z) => onLake(x, z, 0))) {
    const r = Math.hypot(s.x, s.z);
    const k = (2 + Math.pow(s.r, 2) * 30) * (0.5 + r / 600);
    patchSets[Math.floor(s.r * 1000) % 2]?.push({ p: new THREE.Vector3(s.x, 0.05, s.z), s: new THREE.Vector3(k * (0.6 + (s.r * 7) % 0.9), 1, k), yaw: s.r * 31 });
  }
  group.add(instance(blobGeometry(3), patchMat, patchSets[0] ?? [], { receiveShadow: true }));
  group.add(instance(blobGeometry(9), patchMat, patchSets[1] ?? [], { receiveShadow: true }));

  const crackMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(0.8, 1.0, 1.25),
    vertexColors: true,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  group.add(new THREE.Mesh(crackGeometry(o), crackMat));

  // --- Pressure ridges of up-tilted ice slabs -------------------------------
  const slabGeo = new THREE.BoxGeometry(1, 1, 1);
  slabGeo.translate(0, 0.5, 0);
  const slabs: { p: THREE.Vector3; s: THREE.Vector3; yaw: number; tilt: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const a0 = rnd() * Math.PI * 2;
    const r0 = 150 + rnd() * 450;
    let x = Math.cos(a0) * r0;
    let z = Math.sin(a0) * r0;
    let dir = rnd() * Math.PI * 2;
    const len = 80 + rnd() * 180;
    for (let d = 0; d < len; d += 1.3) {
      dir += (fbm2(d * 0.02, i * 3, 2, 70 + i) - 0.5) * 0.08;
      x += Math.cos(dir) * 1.3;
      z += Math.sin(dir) * 1.3;
      if (!onLake(x, z, 15) || !clearOfCamera(x, z, 30)) continue;
      const k = smoothstep(0, 20, d) * smoothstep(len, len - 20, d);
      slabs.push({
        p: new THREE.Vector3(x + (rnd() - 0.5) * 2, -0.3, z + (rnd() - 0.5) * 2),
        s: new THREE.Vector3(1.5 + rnd() * 2.5, (0.5 + rnd() * 2.4) * (0.3 + k), 0.25 + rnd() * 0.4),
        yaw: -dir + (rnd() - 0.5) * 0.9,
        tilt: (rnd() - 0.5) * 1.1,
      });
    }
  }
  const slabMat = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, roughness: 0.08, metalness: 0.1, emissive: 0x1a4a7a, emissiveIntensity: 0.5, flatShading: true, envMapIntensity: 1.6 });
  group.add(instance(slabGeo, slabMat, slabs, { castShadow: true, receiveShadow: true }));

  // --- Ice floes and bergs locked in the lake -------------------------------
  const floeA = floeGeometry(4);
  const floeB = floeGeometry(11);
  const floes: { p: THREE.Vector3; s: THREE.Vector3; yaw: number; tilt: number }[][] = [[], []];
  for (const s of scatter(80, 81, 120, 840, (x, z) => onLake(x, z, 20) && clearOfCamera(x, z, 40))) {
    const k = 2.5 + Math.pow(s.r, 2.5) * 16;
    floes[Math.floor(s.r * 1000) % 2]?.push({ p: new THREE.Vector3(s.x, -k * 0.15, s.z), s: new THREE.Vector3(k, k * (0.5 + (s.r * 5) % 0.8), k * (0.7 + (s.r * 3) % 0.5)), yaw: s.r * 19, tilt: (s.r - 0.5) * 0.3 });
  }
  group.add(instance(floeA, slabMat, floes[0] ?? [], { castShadow: true, receiveShadow: true }));
  group.add(instance(floeB, slabMat, floes[1] ?? [], { castShadow: true, receiveShadow: true }));

  // --- Snow drifts along the shore, palace footings and floes ---------------
  const driftGeo = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  const drifts: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  for (let i = 0; i < 320; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 395 + rnd() * 90;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    drifts.push({ p: new THREE.Vector3(x, o.height(x, z) - 0.3, z), s: new THREE.Vector3(6 + rnd() * 14, 0.6 + rnd() * 2.2, 3 + rnd() * 6), yaw: -a + (rnd() - 0.5) * 0.6 });
  }
  for (const tw of o.towers) {
    const n = 3 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = tw.r + 0.6;
      drifts.push({ p: new THREE.Vector3(tw.x + Math.cos(a) * rr, -0.2, tw.z + Math.sin(a) * rr), s: new THREE.Vector3(2 + rnd() * 3, 0.6 + rnd() * 1.4, 1.2 + rnd() * 1.5), yaw: -a + Math.PI / 2 });
    }
  }
  for (const [a, b] of o.walls) {
    const len = a.distanceTo(b);
    const nx = -(b.y - a.y) / len;
    const nz = (b.x - a.x) / len;
    for (let t = 0.1; t < 0.95; t += 0.18 + rnd() * 0.15) {
      const side = rnd() < 0.5 ? -1 : 1;
      drifts.push({
        p: new THREE.Vector3(a.x + (b.x - a.x) * t + nx * side * 1.4, -0.2, a.y + (b.y - a.y) * t + nz * side * 1.4),
        s: new THREE.Vector3(2.5 + rnd() * 3, 0.8 + rnd() * 1.6, 1 + rnd()),
        yaw: Math.atan2(-(b.y - a.y), b.x - a.x),
      });
    }
  }

  // --- Icicles on walls, tower rings and bridges -----------------------------
  const icicleGeo = new THREE.ConeGeometry(1, 1, 5, 1);
  icicleGeo.rotateX(Math.PI);
  icicleGeo.translate(0, -0.5, 0);
  const icicles: { p: THREE.Vector3; s: THREE.Vector3 }[] = [];
  const hang = (x: number, y: number, z: number, scale: number): void => {
    const len = (0.3 + rnd() * rnd() * 2.6) * scale;
    icicles.push({ p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(0.06 + len * 0.06, len, 0.06 + len * 0.06) });
  };
  for (const [a, b] of o.walls) {
    const len = a.distanceTo(b);
    const nx = -(b.y - a.y) / len;
    const nz = (b.x - a.x) / len;
    for (let d = 0; d < len; d += 0.45) {
      if (rnd() < 0.3) continue;
      const t = d / len;
      for (const side of [-1, 1]) hang(a.x + (b.x - a.x) * t + nx * side * 1.25, 16, a.y + (b.y - a.y) * t + nz * side * 1.25, 1);
    }
  }
  for (const tw of o.towers) {
    const n = Math.round(tw.r * 6);
    for (let i = 0; i < n; i++) {
      if (rnd() < 0.25) continue;
      const a = (i / n) * Math.PI * 2;
      hang(tw.x + Math.cos(a) * tw.r * 1.06, tw.h * 0.98 - 0.6, tw.z + Math.sin(a) * tw.r * 1.06, 1.2);
    }
  }
  for (const curve of o.bridges) {
    for (const p of curve) {
      if (rnd() < 0.2) continue;
      hang(p.x + (rnd() - 0.5) * 1.2, p.y - 0.9, p.z + (rnd() - 0.5) * 1.2, 0.9);
    }
  }
  const icicleMat = new THREE.MeshStandardMaterial({ color: 0xd6f2ff, roughness: 0.05, metalness: 0.1, emissive: 0x3a8ad0, emissiveIntensity: 0.7, envMapIntensity: 1.8 });

  // --- Cliff with frozen waterfalls behind the palace ------------------------
  const cliffMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, envMapIntensity: 1.6, emissive: 0x0e2238, emissiveIntensity: 1 });
  const cliff = new THREE.Mesh(cliffGeometry(o.palace), cliffMat);
  cliff.castShadow = true;
  cliff.receiveShadow = true;
  group.add(cliff);
  const streaks = streakTexture();
  const fallMat = new THREE.MeshStandardMaterial({ map: streaks, emissiveMap: streaks, emissive: 0x4a9ae0, emissiveIntensity: 0.8, roughness: 0.08, metalness: 0.05, envMapIntensity: 1.8 });
  const falls = [
    { th: CLIFF_MID - 0.55, w: 14 },
    { th: CLIFF_MID + 0.12, w: 20 },
    { th: CLIFF_MID + 0.62, w: 11 },
  ];
  for (const f of falls) {
    const m = new THREE.Mesh(waterfallGeometry(o.palace, f.th, f.w), fallMat);
    m.receiveShadow = true;
    group.add(m);
    const r = cliffRadius(f.th, 0) - 5;
    const fx = o.palace.x + Math.cos(f.th) * r;
    const fz = o.palace.z + Math.sin(f.th) * r;
    const pool = new THREE.Mesh(driftGeo, slabMat);
    pool.position.set(fx, -0.5, fz);
    pool.scale.set(f.w * 0.7, 3.5, 6);
    pool.rotation.y = -f.th + Math.PI / 2;
    group.add(pool);
    const top = cliffHeight(f.th);
    const n = Math.round(f.w * 1.6);
    for (let i = 0; i < n; i++) {
      const th = f.th - f.w / 2 / CLIFF_R + (i / n) * (f.w / CLIFF_R);
      const rr = cliffRadius(th, 1) - 2.2;
      hang(o.palace.x + Math.cos(th) * rr, top - 0.4, o.palace.z + Math.sin(th) * rr, 2.2);
    }
  }
  // Fringe of icicles along the whole cliff lip.
  for (let i = 0; i < 420; i++) {
    const th = CLIFF_MID - CLIFF_SPAN + 0.2 + rnd() * (CLIFF_SPAN * 2 - 0.4);
    const rr = cliffRadius(th, 1) - 0.6;
    hang(o.palace.x + Math.cos(th) * rr, cliffHeight(th) - 0.8, o.palace.z + Math.sin(th) * rr, 1.8);
  }
  group.add(instance(icicleGeo, icicleMat, icicles));

  // --- Avenue of ice obelisks from the dais to the gate ----------------------
  const obeliskGeo = merge([
    (() => {
      const g = new THREE.CylinderGeometry(0.35, 0.7, 5.5, 6);
      g.translate(0, 2.75, 0);
      return tint(g, 0xffffff);
    })(),
    (() => {
      const g = new THREE.OctahedronGeometry(0.55, 0);
      g.scale(1, 2, 1);
      g.translate(0, 6.4, 0);
      return tint(g, 0xffffff);
    })(),
    (() => {
      const g = new THREE.CylinderGeometry(1.0, 1.1, 0.5, 6);
      g.translate(0, 0.25, 0);
      return tint(g, 0xffffff);
    })(),
  ]);
  const obelisks: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  const lampPts: THREE.Vector3[] = [];
  const gateZ = o.palace.z + 30;
  for (let z = o.globe.z - 11; z > gateZ; z -= 7.5) {
    for (const side of [-1, 1]) {
      const x = o.palace.x + side * 7.5;
      const h = 0.9 + rnd() * 0.25;
      obelisks.push({ p: new THREE.Vector3(x, -0.1, z), s: new THREE.Vector3(1, h, 1), yaw: rnd() });
      lampPts.push(new THREE.Vector3(x, 6.4 * h + 1.4, z));
      drifts.push({ p: new THREE.Vector3(x, -0.2, z), s: new THREE.Vector3(1.8, 0.5, 1.8), yaw: 0 });
    }
  }
  group.add(instance(obeliskGeo, o.shardMat, obelisks, { castShadow: true }));
  const driftMat = new THREE.MeshStandardMaterial({ color: 0xe4f0ff, roughness: 0.7, envMapIntensity: 1.1 });
  group.add(instance(driftGeo, driftMat, drifts, { receiveShadow: true }));
  const lamps = twinkleBulbs(lampPts, 0.28, 5, [0x9fe8ff, 0xd6c2ff, 0xffffff]);
  group.add(lamps.mesh);

  // --- Frosted pine forests on the shore ------------------------------------
  const frostMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xa9c9e2, roughness: 0.8, envMapIntensity: 1.2 });
  const pines = scatter(1500, 91, 440, 1900, (x, z, r) => {
    const h = o.height(x, z);
    if (h > 380) return false;
    const slope = Math.abs(o.height(x + 8, z) - o.height(x - 8, z)) + Math.abs(o.height(x, z + 8) - o.height(x, z - 8));
    if (slope > 14) return false;
    return fbm2(x * 0.004, z * 0.004, 3, 92) > 0.47 || r() < 0.05;
  });
  const pr = mulberry32(93);
  group.add(
    instance(
      pineGeometry(true),
      frostMat,
      pines.map((s) => {
        const k = 6 + Math.pow(pr(), 0.8) * 14;
        return { p: new THREE.Vector3(s.x, o.height(s.x, s.z) - 0.4, s.z), s: new THREE.Vector3(k * (0.8 + pr() * 0.3), k * (0.9 + pr() * 0.5), k * (0.8 + pr() * 0.3)), yaw: s.r * 20 };
      }),
      { castShadow: true, receiveShadow: true },
    ),
  );

  return {
    group,
    update(t: number, gain: number) {
      fallMat.emissiveIntensity = (0.75 + Math.sin(t * 0.6) * 0.12) * gain;
      icicleMat.emissiveIntensity = (0.65 + Math.sin(t * 1.1) * 0.1) * gain;
      uni(lamps.material, 'uTime').value = t;
      uni(lamps.material, 'uGain').value = gain;
    },
  };
}
