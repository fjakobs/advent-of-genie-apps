import * as THREE from 'three';
import { mulberry32 } from '../../engine/noise';
import { uni } from '../../engine/uniforms';
import { garland, instance, merge, tint, twinkleBulbs } from '../shared';

/**
 * Clutter for the Clockwork Workshop: patterned rugs, hanging lanterns and
 * paper stars, a bookcase, a tool wall and cabinet, copper steam pipes,
 * window sills with candles, stockings on the mantel, wood shavings and
 * toys left on the floor.
 */

export interface WorkshopDetailOptions {
  room: { hx: number; hz: number; h: number };
  benchTop: number;
  bench: { x: number; z: number; yaw: number };
  fireplace: { x: number; z: number };
  track: { x: number; z: number; r: number };
  tree: THREE.Vector3;
  mats: { brass: THREE.Material; copper: THREE.Material; steel: THREE.Material; wood: THREE.Material };
}

export interface WorkshopDetails {
  group: THREE.Group;
  lights: THREE.PointLight[];
  update(t: number, gain: number): void;
}

/** Canvas texture for a woven rug: borders, a medallion and small motifs. */
interface RugPalette {
  field: number;
  border: number;
  accent: number;
  light: number;
}

const css = (n: number): string => `#${new THREE.Color(n).getHexString()}`;

export function rugTexture(palette: RugPalette, round: boolean): THREE.CanvasTexture {
  const colors = { field: css(palette.field), border: css(palette.border), accent: css(palette.accent), light: css(palette.light) };
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = round ? 512 : 352;
  const ctx = c.getContext('2d');
  if (ctx) {
    const w = c.width;
    const h = c.height;
    const rnd = mulberry32(round ? 7 : 8);
    ctx.fillStyle = colors.field;
    ctx.fillRect(0, 0, w, h);
    if (round) {
      for (const [r, col] of [
        [250, colors.border],
        [228, colors.light],
        [218, colors.accent],
        [196, colors.field],
      ] as const) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ctx.fillStyle = i % 2 ? colors.light : colors.border;
        ctx.beginPath();
        ctx.arc(w / 2 + Math.cos(a) * 207, h / 2 + Math.sin(a) * 207, 7, 0, Math.PI * 2);
        ctx.fill();
      }
    } else {
      const band = (inset: number, col: string): void => {
        ctx.fillStyle = col;
        ctx.fillRect(inset, inset, w - inset * 2, h - inset * 2);
      };
      band(0, colors.border);
      band(16, colors.light);
      band(24, colors.accent);
      band(44, colors.border);
      band(52, colors.field);
      for (let x = 34; x < w - 30; x += 22) {
        ctx.fillStyle = colors.light;
        ctx.save();
        ctx.translate(x, 34);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-5, -5, 10, 10);
        ctx.restore();
        ctx.save();
        ctx.translate(x, h - 34);
        ctx.rotate(Math.PI / 4);
        ctx.fillRect(-5, -5, 10, 10);
        ctx.restore();
      }
    }
    // Central medallion.
    const cx = w / 2;
    const cy = h / 2;
    const s = round ? 120 : 90;
    for (const [k, col] of [
      [1, colors.border],
      [0.78, colors.light],
      [0.58, colors.accent],
      [0.3, colors.light],
    ] as const) {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * k);
      ctx.lineTo(cx + s * k * (round ? 1 : 1.6), cy);
      ctx.lineTo(cx, cy + s * k);
      ctx.lineTo(cx - s * k * (round ? 1 : 1.6), cy);
      ctx.closePath();
      ctx.fill();
    }
    // Scattered motifs and wear.
    for (let i = 0; i < 40; i++) {
      const x = 70 + rnd() * (w - 140);
      const y = 70 + rnd() * (h - 140);
      if (Math.abs(x - cx) < s * 1.5 && Math.abs(y - cy) < s) continue;
      ctx.fillStyle = rnd() < 0.5 ? colors.accent : colors.light;
      ctx.fillRect(x - 3, y - 3, 6, 6);
    }
    const img = ctx.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (rnd() - 0.5) * 26;
      img.data[i] = Math.max(0, Math.min(255, (img.data[i] ?? 0) + n));
      img.data[i + 1] = Math.max(0, Math.min(255, (img.data[i + 1] ?? 0) + n));
      img.data[i + 2] = Math.max(0, Math.min(255, (img.data[i + 2] ?? 0) + n));
    }
    ctx.putImageData(img, 0, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export const RUG_RED: RugPalette = { field: 0x7a1420, border: 0x2b0d10, accent: 0xc48a2a, light: 0xe8d6b0 };
const RUG_BLUE: RugPalette = { field: 0x1d2f5a, border: 0x0d1428, accent: 0xa3341f, light: 0xe3cfa2 };
const RUG_GREEN: RugPalette = { field: 0x173d29, border: 0x0b1a12, accent: 0xb3121f, light: 0xe9dcbc };

function lantern(brass: THREE.Material, glass: THREE.Material, chainLen: number): { pivot: THREE.Group; glow: THREE.Vector3 } {
  const pivot = new THREE.Group();
  const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, chainLen, 4), brass);
  chain.position.y = -chainLen / 2;
  pivot.add(chain);
  const body = new THREE.Group();
  body.position.y = -chainLen - 0.2;
  for (const [x, z] of [
    [-0.12, -0.12],
    [0.12, -0.12],
    [-0.12, 0.12],
    [0.12, 0.12],
  ] as const) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.4, 0.025), brass);
    bar.position.set(x, 0, z);
    body.add(bar);
  }
  const g = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.34, 0.22), glass);
  body.add(g);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.16, 4), brass);
  roof.rotation.y = Math.PI / 4;
  roof.position.y = 0.28;
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.04, 0.3), brass);
  base.position.y = -0.21;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.008, 4, 10), brass);
  ring.position.y = 0.38;
  body.add(roof, base, ring);
  pivot.add(body);
  return { pivot, glow: new THREE.Vector3(0, -chainLen - 0.2, 0) };
}

function stocking(color: number): THREE.BufferGeometry {
  const leg = new THREE.BoxGeometry(0.12, 0.42, 0.22);
  leg.translate(0, -0.3, 0);
  const foot = new THREE.BoxGeometry(0.12, 0.16, 0.24);
  foot.translate(0, -0.47, 0.13);
  const cuff = new THREE.BoxGeometry(0.14, 0.12, 0.25);
  cuff.translate(0, -0.06, 0);
  return merge([tint(leg, color), tint(foot, color), tint(cuff, 0xf2efe6)]);
}

function rockingHorse(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.CapsuleGeometry(0.16, 0.5, 4, 10);
  body.rotateZ(Math.PI / 2);
  body.translate(0, 0.62, 0);
  parts.push(tint(body, 0xd8c3a0));
  const neck = new THREE.CapsuleGeometry(0.09, 0.28, 4, 8);
  neck.rotateZ(-0.6);
  neck.translate(0.38, 0.85, 0);
  parts.push(tint(neck, 0xd8c3a0));
  const head = new THREE.BoxGeometry(0.28, 0.14, 0.14);
  head.rotateZ(-0.4);
  head.translate(0.55, 0.98, 0);
  parts.push(tint(head, 0xd8c3a0));
  const mane = new THREE.BoxGeometry(0.3, 0.06, 0.06);
  mane.rotateZ(-0.9);
  mane.translate(0.33, 0.98, 0);
  parts.push(tint(mane, 0x2a170c));
  const saddle = new THREE.BoxGeometry(0.26, 0.05, 0.3);
  saddle.translate(-0.04, 0.79, 0);
  parts.push(tint(saddle, 0xa51520));
  for (const x of [-0.25, 0.25]) {
    for (const z of [-0.1, 0.1]) {
      const leg = new THREE.CylinderGeometry(0.03, 0.035, 0.4, 6);
      leg.rotateX(z > 0 ? 0.15 : -0.15);
      leg.translate(x, 0.33, z * 1.2);
      parts.push(tint(leg, 0xd8c3a0));
    }
  }
  for (const z of [-0.16, 0.16]) {
    const rocker = new THREE.TorusGeometry(1.0, 0.025, 4, 24, 0.9);
    rocker.rotateZ(-Math.PI / 2 - 0.45);
    rocker.translate(0, 1.13, z);
    parts.push(tint(rocker, 0x6a3a1c));
  }
  return merge(parts);
}

function drum(): THREE.BufferGeometry {
  const shell = new THREE.CylinderGeometry(0.22, 0.22, 0.28, 18);
  shell.translate(0, 0.14, 0);
  const parts = [tint(shell, 0xa51520)];
  for (const y of [0.01, 0.27]) {
    const rim = new THREE.CylinderGeometry(0.23, 0.23, 0.035, 18);
    rim.translate(0, y, 0);
    parts.push(tint(rim, 0xf2efe6));
  }
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const cord = new THREE.BoxGeometry(0.01, 0.26, 0.01);
    cord.rotateZ(i % 2 ? 0.5 : -0.5);
    cord.rotateY(-a);
    cord.translate(Math.cos(a) * 0.225, 0.14, Math.sin(a) * 0.225);
    parts.push(tint(cord, 0xd9a441));
  }
  return merge(parts);
}

function teddy(): THREE.BufferGeometry {
  const col = 0x8a5a33;
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, x: number, y: number, z: number, c = col): void => {
    g.translate(x, y, z);
    parts.push(tint(g, c));
  };
  add(new THREE.SphereGeometry(0.16, 12, 10), 0, 0.17, 0);
  add(new THREE.SphereGeometry(0.11, 12, 10), 0, 0.4, 0.02);
  add(new THREE.SphereGeometry(0.045, 8, 6), -0.08, 0.5, 0);
  add(new THREE.SphereGeometry(0.045, 8, 6), 0.08, 0.5, 0);
  add(new THREE.SphereGeometry(0.045, 8, 6), 0, 0.38, 0.11, 0xd8b88a);
  add(new THREE.SphereGeometry(0.06, 8, 6), -0.15, 0.22, 0.05);
  add(new THREE.SphereGeometry(0.06, 8, 6), 0.15, 0.22, 0.05);
  add(new THREE.SphereGeometry(0.065, 8, 6), -0.09, 0.05, 0.12);
  add(new THREE.SphereGeometry(0.065, 8, 6), 0.09, 0.05, 0.12);
  const bow = new THREE.BoxGeometry(0.12, 0.04, 0.03);
  add(bow, 0, 0.31, 0.1, 0xb3121f);
  return merge(parts);
}

export function createWorkshopDetails(o: WorkshopDetailOptions): WorkshopDetails {
  const { room, mats } = o;
  const group = new THREE.Group();
  const rnd = mulberry32(2024);
  const vc = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 });
  const lights: THREE.PointLight[] = [];
  const offTrack = (x: number, z: number, pad: number): boolean => Math.abs(Math.hypot(x - o.track.x, z - o.track.z) - o.track.r) > pad;
  const nearBench = (x: number, z: number, pad: number): boolean => {
    const dx = x - o.bench.x;
    const dz = z - o.bench.z;
    const c = Math.cos(o.bench.yaw);
    const s = Math.sin(o.bench.yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    return Math.abs(lx) < 1.7 + pad && Math.abs(lz) < 0.75 + pad;
  };

  // --- Rugs ----------------------------------------------------------------
  const benchRug = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 2.7), new THREE.MeshStandardMaterial({ map: rugTexture(RUG_BLUE, false), roughness: 0.95 }));
  benchRug.rotation.set(-Math.PI / 2, 0, o.bench.yaw);
  benchRug.position.set(o.bench.x, 0.012, o.bench.z);
  benchRug.receiveShadow = true;
  const hearthRug = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.4), new THREE.MeshStandardMaterial({ map: rugTexture(RUG_GREEN, false), roughness: 0.95 }));
  hearthRug.rotation.set(-Math.PI / 2, 0, Math.PI / 2 + 0.04);
  hearthRug.geometry.rotateZ(Math.PI / 2);
  hearthRug.position.set(o.fireplace.x + 2.4, 0.012, o.fireplace.z);
  hearthRug.receiveShadow = true;
  group.add(benchRug, hearthRug);

  // --- Lanterns and paper stars hanging from the beams ----------------------
  const glassMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.5, 2.8, 1.2) });
  const lanterns: { pivot: THREE.Group; phase: number }[] = [];
  const lanternSpots: [number, number, number][] = [
    [-8.1, 4.2, 1.9],
    [-2.7, -5.5, 1.6],
    [2.7, 5.8, 2.2],
    [8.1, -2.8, 1.8],
    [5.4, 2.0, 2.4],
    [-5.4, -1.4, 2.0],
  ];
  lanternSpots.forEach(([x, z, len], i) => {
    const l = lantern(mats.brass, glassMat, len);
    l.pivot.position.set(x, room.h - 0.5, z);
    group.add(l.pivot);
    lanterns.push({ pivot: l.pivot, phase: i * 1.7 });
    if (i < 3) {
      const pl = new THREE.PointLight(0xffb060, 3.5, 6, 1.8);
      pl.position.copy(l.glow);
      l.pivot.add(pl);
      lights.push(pl);
    }
  });
  const starMat = new THREE.MeshStandardMaterial({ color: 0xe9c46a, metalness: 0.9, roughness: 0.25, emissive: 0x3a2405 });
  const stars: THREE.Group[] = [];
  for (let i = 0; i < 14; i++) {
    const bx = (Math.floor(rnd() * 9) - 4) * 2.7;
    const z = (rnd() - 0.5) * (room.hz * 2 - 3);
    const len = 0.6 + rnd() * 1.4;
    const g = new THREE.Group();
    g.position.set(bx, room.h - 0.5, z);
    const thread = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, len, 3), mats.steel);
    thread.position.y = -len / 2;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), starMat);
    star.scale.set(1, 1.3, 0.35);
    star.position.y = -len - 0.1;
    g.add(thread, star);
    group.add(g);
    stars.push(g);
  }

  // --- Bookcase on the left wall --------------------------------------------
  const caseX = -room.hx + 0.3;
  const caseZ0 = 2.2;
  const caseZ1 = 5.8;
  const caseParts: THREE.BufferGeometry[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.translate(x, y, z);
    caseParts.push(b);
  };
  box(0.05, 3.3, caseZ1 - caseZ0, caseX - 0.22, 1.65, (caseZ0 + caseZ1) / 2);
  for (const z of [caseZ0, caseZ1]) box(0.5, 3.3, 0.06, caseX, 1.65, z);
  const shelfYs = [0.08, 0.75, 1.42, 2.09, 2.76, 3.3];
  for (const y of shelfYs) box(0.5, 0.05, caseZ1 - caseZ0, caseX, y, (caseZ0 + caseZ1) / 2);
  const bookcase = new THREE.Mesh(merge(caseParts), mats.wood);
  bookcase.castShadow = true;
  bookcase.receiveShadow = true;
  group.add(bookcase);
  const bookCols = [0x6e1a1a, 0x1b3a5c, 0x2d4a22, 0x5a3a1c, 0x8a6a2a, 0x3a1f4a, 0x1f1f24, 0x7a4a2a];
  const books: { p: THREE.Vector3; s: THREE.Vector3; yaw: number; tilt: number }[] = [];
  const bookColors: number[] = [];
  for (let row = 0; row < 5; row++) {
    const y = (shelfYs[row] ?? 0) + 0.025;
    let z = caseZ0 + 0.08;
    while (z < caseZ1 - 0.15) {
      if (rnd() < 0.08) {
        z += 0.25 + rnd() * 0.3;
        continue;
      }
      const th = 0.04 + rnd() * 0.06;
      const h = 0.32 + rnd() * 0.24;
      const lean = rnd() < 0.1;
      books.push({ p: new THREE.Vector3(caseX + 0.02, y, z + th / 2), s: new THREE.Vector3(0.3 + rnd() * 0.08, h, th), yaw: 0, tilt: lean ? 0 : 0 });
      bookColors.push(bookCols[Math.floor(rnd() * bookCols.length)] ?? 0x5a3a1c);
      z += th + 0.004;
    }
  }
  const bookGeo = new THREE.BoxGeometry(1, 1, 1);
  bookGeo.translate(0, 0.5, 0);
  const bookMesh = instance(bookGeo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), books, { castShadow: true, receiveShadow: true });
  const bc = new THREE.Color();
  bookColors.forEach((c, i) => bookMesh.setColorAt(i, bc.set(c)));
  if (bookMesh.instanceColor) bookMesh.instanceColor.needsUpdate = true;
  group.add(bookMesh);
  // Jars and a small globe on top of the bookcase.
  const jarMat = new THREE.MeshPhysicalMaterial({ color: 0xcfe6d8, roughness: 0.05, transmission: 0.6, thickness: 0.05, transparent: true, opacity: 0.7 });
  for (let i = 0; i < 3; i++) {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 14), jarMat);
    jar.position.set(caseX, 3.44, caseZ0 + 0.4 + i * 0.35);
    group.add(jar);
  }
  const deskGlobe = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14), new THREE.MeshStandardMaterial({ color: 0x3a6a8a, roughness: 0.5 }));
  deskGlobe.position.set(caseX, 3.55, caseZ1 - 0.6);
  const globeRing = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.01, 4, 24), mats.brass);
  globeRing.position.copy(deskGlobe.position);
  globeRing.rotation.y = Math.PI / 2;
  group.add(deskGlobe, globeRing);

  // --- Tool wall and cabinet in the back-right corner -------------------------
  const backZ = -room.hz + 0.02;
  const cab = new THREE.Group();
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.0, 0.6), mats.wood);
  cabBody.position.set(10.0, 0.5, backZ + 0.32);
  cabBody.castShadow = cabBody.receiveShadow = true;
  cab.add(cabBody);
  for (let i = 0; i < 4; i++) {
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), mats.brass);
    knob.position.set(9.0 + i * 0.66, 0.72, backZ + 0.63);
    const knob2 = knob.clone();
    knob2.position.y = 0.36;
    cab.add(knob, knob2);
  }
  const board = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.5, 0.04), new THREE.MeshStandardMaterial({ color: 0x8a6a4a, roughness: 0.8 }));
  board.position.set(10.0, 3.35, backZ + 0.03);
  board.receiveShadow = true;
  cab.add(board);
  const toolParts: THREE.BufferGeometry[] = [];
  const handleParts: THREE.BufferGeometry[] = [];
  const tz = backZ + 0.08;
  for (let i = 0; i < 3; i++) {
    const saw = new THREE.BoxGeometry(0.16 + i * 0.04, 0.55 + i * 0.08, 0.01);
    saw.translate(9.0 + i * 0.35, 3.45, tz);
    toolParts.push(saw);
    const h = new THREE.BoxGeometry(0.1, 0.14, 0.04);
    h.translate(9.0 + i * 0.35, 3.8 + i * 0.04, tz);
    handleParts.push(h);
  }
  for (let i = 0; i < 4; i++) {
    const wrench = new THREE.BoxGeometry(0.035, 0.3 + i * 0.06, 0.015);
    wrench.translate(10.15 + i * 0.14, 3.6, tz);
    toolParts.push(wrench);
    const jaw = new THREE.TorusGeometry(0.035, 0.012, 4, 8);
    jaw.translate(10.15 + i * 0.14, 3.62 + (0.3 + i * 0.06) / 2, tz);
    toolParts.push(jaw);
  }
  for (let i = 0; i < 2; i++) {
    const head = new THREE.BoxGeometry(0.16, 0.05, 0.05);
    head.translate(10.85 + i * 0.3, 3.85, tz + 0.02);
    toolParts.push(head);
    const h = new THREE.BoxGeometry(0.03, 0.34, 0.03);
    h.translate(10.85 + i * 0.3, 3.66, tz + 0.02);
    handleParts.push(h);
  }
  for (let i = 0; i < 5; i++) {
    const sd = new THREE.BoxGeometry(0.012, 0.18, 0.012);
    sd.translate(9.1 + i * 0.12, 2.95, tz);
    toolParts.push(sd);
    const h = new THREE.CylinderGeometry(0.018, 0.018, 0.1, 6);
    h.translate(9.1 + i * 0.12, 3.08, tz);
    handleParts.push(tint(h, [0xa51520, 0xd9a441, 0x0f5a33][i % 3] ?? 0xa51520));
  }
  const tools = new THREE.Mesh(merge(toolParts), mats.steel);
  tools.castShadow = true;
  const handles = new THREE.Mesh(merge(handleParts.map((g) => (g.getAttribute('color') ? g : tint(g, 0x6a3a1c)))), vc);
  cab.add(tools, handles);
  // Things on the cabinet: a vise, an oil can, jars of screws.
  const vise = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.18, 0.2), mats.steel);
  vise.position.set(9.1, 1.09, backZ + 0.35);
  const oil = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 0.2, 12), mats.copper);
  oil.position.set(9.6, 1.1, backZ + 0.3);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.015, 0.25, 6), mats.copper);
  spout.position.set(9.7, 1.28, backZ + 0.3);
  spout.rotation.z = -0.8;
  cab.add(vise, oil, spout);
  for (let i = 0; i < 3; i++) {
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.16, 12), jarMat);
    jar.position.set(10.3 + i * 0.22, 1.08, backZ + 0.3);
    cab.add(jar);
  }
  group.add(cab);

  // --- Copper steam pipes along the back wall -------------------------------
  const pipeParts: THREE.BufferGeometry[] = [];
  const pipe = (a: THREE.Vector3, b: THREE.Vector3, r: number): void => {
    const len = a.distanceTo(b);
    const g = new THREE.CylinderGeometry(r, r, len, 10);
    g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    g.applyQuaternion(q);
    g.translate(a.x, a.y, a.z);
    pipeParts.push(g);
  };
  const pz = backZ + 0.14;
  pipe(new THREE.Vector3(-room.hx + 0.2, 6.75, pz), new THREE.Vector3(room.hx - 0.2, 6.75, pz), 0.07);
  pipe(new THREE.Vector3(-room.hx + 0.2, 6.5, pz + 0.05), new THREE.Vector3(4.6, 6.5, pz + 0.05), 0.045);
  for (const x of [-4.9, 4.6, 9.0]) {
    pipe(new THREE.Vector3(x, 6.75, pz), new THREE.Vector3(x, x > 8 ? 4.3 : 2.7, pz), 0.055);
  }
  const fittings: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  for (let x = -room.hx + 1; x < room.hx; x += 2.2) fittings.push({ p: new THREE.Vector3(x, 6.75, pz), s: 1, yaw: 0 });
  const pipes = new THREE.Mesh(merge(pipeParts), mats.copper);
  pipes.castShadow = true;
  group.add(pipes);
  const collar = new THREE.CylinderGeometry(0.09, 0.09, 0.08, 10);
  collar.rotateZ(Math.PI / 2);
  group.add(instance(collar, mats.brass, fittings));
  const valves: THREE.Mesh[] = [];
  for (const [x, y] of [
    [-4.9, 3.4],
    [4.6, 3.1],
    [9.0, 4.6],
  ] as const) {
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.02, 6, 16), mats.brass);
    wheel.position.set(x, y, pz + 0.12);
    group.add(wheel);
    valves.push(wheel);
    const gauge = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.05, 20), mats.brass);
    gauge.rotation.x = Math.PI / 2;
    gauge.position.set(x, y + 0.6, pz + 0.1);
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.1, 20), new THREE.MeshStandardMaterial({ color: 0xf5ecd6, emissive: 0x3a2a10, roughness: 0.3 }));
    face.position.set(x, y + 0.6, pz + 0.13);
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.08, 0.005), new THREE.MeshBasicMaterial({ color: 0x8a0f12 }));
    needle.geometry.translate(0, 0.035, 0);
    needle.position.set(x, y + 0.6, pz + 0.135);
    needle.rotation.z = (rnd() - 0.5) * 2;
    group.add(gauge, face, needle);
  }

  // --- Window sills with candles ---------------------------------------------
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 3, 1), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const waxMat = new THREE.MeshStandardMaterial({ color: 0xf2e8d0, roughness: 0.5, emissive: 0x3a2008 });
  const flames: THREE.Mesh[] = [];
  const candle = (x: number, y: number, z: number, h: number): void => {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, h, 10), waxMat);
    c.position.set(x, y + h / 2, z);
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.07, 6), flameMat);
    f.position.set(x, y + h + 0.045, z);
    group.add(c, f);
    flames.push(f);
  };
  for (const x of [-6.5, 6.5]) {
    const sill = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 0.34), mats.wood);
    sill.position.set(x, 2.36, backZ + 0.16);
    sill.castShadow = true;
    group.add(sill);
    candle(x - 0.8, 2.4, backZ + 0.18, 0.22);
    candle(x - 0.62, 2.4, backZ + 0.2, 0.14);
    candle(x + 0.75, 2.4, backZ + 0.18, 0.18);
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 0.16, 12), new THREE.MeshStandardMaterial({ color: 0x9a4a2a, roughness: 0.8 }));
    pot.position.set(x + 0.1, 2.48, backZ + 0.18);
    const plant = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshStandardMaterial({ color: 0x1b4630, roughness: 0.8 }));
    plant.position.set(x + 0.1, 2.64, backZ + 0.18);
    const berries = new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), new THREE.MeshStandardMaterial({ color: 0xd01a22 }));
    berries.position.set(x + 0.16, 2.72, backZ + 0.28);
    group.add(pot, plant, berries);
  }

  // --- Stockings, candles, nutcrackers and a garland on the mantel ----------
  const mantelFront = o.fireplace.x + 1.12;
  const mantelTop = 3.55;
  const stockingItems: THREE.BufferGeometry[] = [];
  [-1.5, -0.55, 0.45, 1.4].forEach((dz, i) => {
    const g = stocking(i % 2 ? 0x0f5a33 : 0xa51520);
    g.rotateY(Math.PI / 2);
    g.translate(mantelFront + 0.07, 3.38, o.fireplace.z + dz);
    stockingItems.push(g);
  });
  const stockings = new THREE.Mesh(merge(stockingItems), vc);
  stockings.castShadow = true;
  group.add(stockings);
  candle(o.fireplace.x + 0.7, mantelTop, o.fireplace.z - 1.9, 0.3);
  candle(o.fireplace.x + 0.7, mantelTop, o.fireplace.z - 1.7, 0.2);
  candle(o.fireplace.x + 0.7, mantelTop, o.fireplace.z + 1.8, 0.26);
  const red = new THREE.MeshStandardMaterial({ color: 0xa51520, roughness: 0.4 });
  const black = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.4 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xf0c8a0, roughness: 0.5 });
  for (const dz of [-1.0, 1.0]) {
    const n = new THREE.Group();
    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.2, 10), black);
    legs.position.y = 0.1;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.065, 0.22, 10), red);
    body.position.y = 0.31;
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.12, 10), skin);
    head.position.y = 0.48;
    const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.18, 10), black);
    hat.position.y = 0.63;
    const plume = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), mats.brass);
    plume.position.y = 0.74;
    n.add(legs, body, head, hat, plume);
    n.position.set(o.fireplace.x + 0.75, mantelTop, o.fireplace.z + dz);
    n.rotation.y = Math.PI / 2;
    n.traverse((x) => (x.castShadow = true));
    group.add(n);
  }
  const bulbPts = garland(new THREE.Vector3(mantelFront + 0.02, 3.5, o.fireplace.z - 2.15), new THREE.Vector3(mantelFront + 0.02, 3.5, o.fireplace.z + 2.15), 0.28, 40);
  // Garland of greenery under the bulbs.
  const greenParts: THREE.BufferGeometry[] = [];
  for (const p of garland(new THREE.Vector3(mantelFront, 3.48, o.fireplace.z - 2.15), new THREE.Vector3(mantelFront, 3.48, o.fireplace.z + 2.15), 0.26, 46)) {
    const s = new THREE.IcosahedronGeometry(0.07 + rnd() * 0.03, 0);
    s.translate(p.x, p.y, p.z);
    greenParts.push(tint(s, rnd() < 0.1 ? 0xb3121f : 0x1b4630));
  }
  group.add(new THREE.Mesh(merge(greenParts), vc));
  const bulbs = twinkleBulbs(bulbPts, 0.025, 31);
  group.add(bulbs.mesh);

  // --- Floor: shavings, blocks, toys, sacks, crates --------------------------
  const shaving = new THREE.TorusGeometry(0.035, 0.01, 4, 8, Math.PI * 1.3);
  const shavings: { p: THREE.Vector3; s: number; yaw: number; tilt: number }[] = [];
  for (let i = 0; i < 220; i++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 1.9;
    const lx = Math.cos(a) * r * 1.3;
    const lz = Math.sin(a) * r * 0.7;
    const c = Math.cos(o.bench.yaw);
    const s = Math.sin(o.bench.yaw);
    shavings.push({ p: new THREE.Vector3(o.bench.x + lx * c + lz * s, 0.02, o.bench.z - lx * s + lz * c), s: 0.6 + rnd() * 0.9, yaw: rnd() * 6, tilt: Math.PI / 2 + (rnd() - 0.5) });
  }
  group.add(instance(shaving, new THREE.MeshStandardMaterial({ color: 0xe0b98a, roughness: 0.8 }), shavings));

  const blockGeo = new THREE.BoxGeometry(0.13, 0.13, 0.13);
  blockGeo.translate(0, 0.065, 0);
  const blocks: { p: THREE.Vector3; s: number; yaw: number; tilt: number }[] = [];
  const blockCols: number[] = [];
  const blockPalette = [0xb3121f, 0x0f5a33, 0xd9a441, 0x1d3f8a, 0xf2efe6];
  let guard = 0;
  while (blocks.length < 34 && guard++ < 400) {
    const x = -5.2 + (rnd() - 0.5) * 4.5;
    const z = 3.6 + (rnd() - 0.5) * 4;
    if (!offTrack(x, z, 0.4) || nearBench(x, z, 0.4)) continue;
    blocks.push({ p: new THREE.Vector3(x, 0.012, z), s: 1, yaw: rnd() * 3, tilt: 0 });
    blockCols.push(blockPalette[Math.floor(rnd() * blockPalette.length)] ?? 0xffffff);
    if (rnd() < 0.3) {
      blocks.push({ p: new THREE.Vector3(x, 0.142, z), s: 1, yaw: rnd() * 3, tilt: 0 });
      blockCols.push(blockPalette[Math.floor(rnd() * blockPalette.length)] ?? 0xffffff);
    }
  }
  const blockMesh = instance(blockGeo, new THREE.MeshStandardMaterial({ roughness: 0.5 }), blocks, { castShadow: true });
  blockCols.forEach((c, i) => blockMesh.setColorAt(i, bc.set(c)));
  if (blockMesh.instanceColor) blockMesh.instanceColor.needsUpdate = true;
  group.add(blockMesh);

  const horse = new THREE.Mesh(rockingHorse(), vc);
  horse.position.set(-6.2, 0.012, 4.8);
  horse.rotation.y = 0.7;
  horse.castShadow = true;
  const drumMesh = new THREE.Mesh(drum(), vc);
  drumMesh.position.set(-7.4, 0.012, 2.6);
  drumMesh.castShadow = true;
  const bear = new THREE.Mesh(teddy(), vc);
  bear.position.set(o.tree.x + 1.6, 0, o.tree.z - 1.4);
  bear.rotation.y = 2.4;
  bear.castShadow = true;
  const ball = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 12), new THREE.MeshStandardMaterial({ color: 0x1d3f8a, roughness: 0.35 }));
  ball.position.set(-3.0, 0.14, 6.6);
  ball.castShadow = true;
  group.add(horse, drumMesh, bear, ball);

  // Santa's sacks and a stack of crates by the front wall.
  const sackMat = new THREE.MeshStandardMaterial({ color: 0x8a6a40, roughness: 0.95 });
  for (const [x, z, k] of [
    [9.2, 8.6, 1],
    [10.3, 8.9, 0.8],
    [8.4, 9.1, 0.7],
  ] as const) {
    const sack = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), sackMat);
    sack.scale.set(k, k * 1.1, k * 0.9);
    sack.position.set(x, 0.48 * k, z);
    sack.castShadow = true;
    const neck = new THREE.Mesh(new THREE.ConeGeometry(0.16 * k, 0.3 * k, 10), sackMat);
    neck.position.set(x, 1.0 * k, z);
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.1 * k, 0.02, 4, 12), red);
    tie.rotation.x = Math.PI / 2;
    tie.position.set(x, 0.92 * k, z);
    group.add(sack, neck, tie);
  }
  const crateMat = new THREE.MeshStandardMaterial({ color: 0x9a6a3a, roughness: 0.85 });
  for (const [x, y, z, s, yaw] of [
    [11.0, 0.35, 7.4, 0.7, 0.1],
    [11.05, 1.0, 7.45, 0.6, -0.2],
    [10.9, 0.3, 6.5, 0.6, 0.3],
  ] as const) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), crateMat);
    c.position.set(x, y, z);
    c.rotation.y = yaw;
    c.castShadow = c.receiveShadow = true;
    group.add(c);
  }

  return {
    group,
    lights,
    update(t: number, gain: number) {
      lanterns.forEach((l) => {
        l.pivot.rotation.z = Math.sin(t * 0.7 + l.phase) * 0.035;
        l.pivot.rotation.x = Math.sin(t * 0.53 + l.phase * 1.3) * 0.025;
      });
      stars.forEach((s, i) => {
        s.rotation.y = t * 0.3 + i;
        s.rotation.z = Math.sin(t * 0.6 + i) * 0.05;
      });
      lights.forEach((l, i) => {
        l.intensity = 3.5 * gain * (1 + Math.sin(t * 9 + i * 2) * 0.06);
      });
      glassMat.color.setRGB(4.5 * gain, 2.8 * gain, 1.2 * gain);
      flameMat.color.setRGB(6 * gain, 3 * gain, 1 * gain);
      flames.forEach((f, i) => {
        f.scale.y = 0.85 + Math.abs(Math.sin(t * (7 + (i % 3)) + i)) * 0.35;
      });
      valves[0]?.rotation.set(0, 0, t * 0.15);
      uni(bulbs.material, 'uTime').value = t;
      uni(bulbs.material, 'uGain').value = gain;
    },
  };
}
