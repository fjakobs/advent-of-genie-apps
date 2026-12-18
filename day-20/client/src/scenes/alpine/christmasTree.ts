import * as THREE from 'three';
import { mulberry32, smoothstep, valueNoise2 } from '../../engine/noise';
import { softDot } from '../../engine/textures';
import { uni } from '../../engine/uniforms';
import { garland, merge, tint, twinkleBulbs } from '../shared';

/**
 * The great Christmas tree on the village square, built bough by bough:
 * irregular whorls of drooping, needled branches with side shoots and snow
 * lying on top, a slightly leaning crown, baubles, glass icicles, gold bead
 * garlands, hundreds of fairy lights placed along the boughs, a gold star and
 * presents in the snow underneath.
 */

export interface ChristmasTree {
  group: THREE.Group;
  update(t: number, gain: number): void;
}

const H = 16;
const R = 6.3;
const FIRST = 1.7;

interface Mesher {
  pos: number[];
  col: number[];
  uv: number[];
  idx: number[];
}

/**
 * Herringbone needle texture: rows of fine needles slanting out from a
 * central twig, tiling along the bough (u) and around it (v).
 */
function needleTexture(): THREE.CanvasTexture {
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const vv = y / size;
      // Four twigs around the bough, needles slanting forward off each.
      const across = Math.abs(((vv * 4) % 1) - 0.5) * 2;
      const s = u * 18 + across * 5 + valueNoise2(u * 30, vv * 30, 3) * 0.6;
      const needle = Math.pow(Math.abs(Math.sin(s * Math.PI)), 0.35);
      const gap = smoothstep(0.98, 0.8, across);
      const tone = 0.45 + 0.55 * needle * gap * (0.7 + 0.5 * valueNoise2(u * 60, vv * 9, 4));
      const val = Math.max(0, Math.min(255, Math.round(tone * 255)));
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = val;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

interface Profile {
  /** Half width (sideways), half thickness, centre-line height at u (0..1 along the bough). */
  w: number;
  th: number;
  cy: number;
}

const RINGS = 9;
const SEG = 10;
const v = new THREE.Vector3();
const c = new THREE.Color();

/** A tube along local +X shaped by `profile`, transformed by m. */
function tube(
  out: Mesher,
  m: THREE.Matrix4,
  L: number,
  seed: number,
  u0: number,
  u1: number,
  profile: (u: number) => Profile,
  color: (u: number, up: number, n: number) => THREE.Color,
): void {
  const start = out.pos.length / 3;
  for (let k = 0; k < RINGS; k++) {
    const u = u0 + ((u1 - u0) * k) / (RINGS - 1);
    const p = profile(u);
    for (let j = 0; j < SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const n = valueNoise2(u * 9 + seed * 3.1, j * 1.3 + seed, 7);
      const rag = 0.7 + 0.6 * n;
      const s = Math.sin(a);
      v.set(u * L + (n - 0.5) * 0.08 * L, p.cy + s * p.th * rag * (s > 0 ? 1 : 0.75), Math.cos(a) * p.w * rag).applyMatrix4(m);
      out.pos.push(v.x, v.y, v.z);
      const col = color(u, s, n);
      out.col.push(col.r, col.g, col.b);
      out.uv.push((u * L) / 1.1, j / SEG);
    }
  }
  for (let k = 0; k < RINGS - 1; k++) {
    for (let j = 0; j < SEG; j++) {
      const a = start + k * SEG + j;
      const b = start + k * SEG + ((j + 1) % SEG);
      const d = a + SEG;
      const e = b + SEG;
      out.idx.push(a, d, b, b, d, e);
    }
  }
}

function star(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const r = i % 2 ? 0.36 : 0.92;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 });
  g.translate(0, 0, -0.08);
  return g;
}

export interface ChristmasTreeOptions {
  /** Indoors: no snow on the boughs, a tree skirt instead of a snow mound, no presents. */
  indoor?: boolean;
  /** Uniform scale; the outdoor tree is 16 m tall at 1. */
  scale?: number;
}

export function createChristmasTree(base: THREE.Vector3, snowMat: THREE.Material, opts: ChristmasTreeOptions = {}): ChristmasTree {
  const indoor = opts.indoor ?? false;
  const scale = opts.scale ?? 1;
  const group = new THREE.Group();
  group.position.copy(base);
  group.scale.setScalar(scale);
  const rnd = mulberry32(1225);
  const needles: Mesher = { pos: [], col: [], uv: [], idx: [] };
  const snow: Mesher = { pos: [], col: [], uv: [], idx: [] };

  const dark = new THREE.Color(0x0f2e1c);
  const mid = new THREE.Color(0x1d5232);
  const tipCol = new THREE.Color(0x356f45);
  const blue = new THREE.Color(0x2a5a52);
  const snowWhite = new THREE.Color(0xf2f7ff);
  const snowBlue = new THREE.Color(0xc9d8ef);

  // Crown leans a touch and bulges unevenly, so no side looks the same.
  const lean = (f: number): THREE.Vector3 => new THREE.Vector3(0.35 * f * f, 0, -0.25 * f * f);
  const reach = (ang: number, f: number): number =>
    (R * Math.pow(1 - f, 0.92) + 0.35) * (1 + 0.16 * (valueNoise2(ang * 0.9, f * 2.5, 31) - 0.5) * 2);

  interface Tip {
    p: THREE.Vector3;
    f: number;
    ang: number;
  }
  const tips: Tip[] = [];
  const along: { p: THREE.Vector3; f: number }[] = [];

  const m = new THREE.Matrix4();
  const sub = new THREE.Matrix4();
  const tmp = new THREE.Matrix4();
  const levels = 24;
  let phase = 0;
  for (let lv = 0; lv < levels; lv++) {
    const f0 = lv / (levels - 1);
    const y = FIRST + f0 * (H - 1.4 - FIRST) + (rnd() - 0.5) * 0.35;
    const f = (y - FIRST) / (H - FIRST);
    const count = Math.round(5 + 8 * (1 - f) + rnd() * 2);
    phase += 2.39996 + (rnd() - 0.5) * 0.6;
    const trunkAt = lean(f).add(new THREE.Vector3(0, y, 0));
    for (let j = 0; j < count; j++) {
      if (rnd() < 0.08) continue;
      const ang = phase + (j / count) * Math.PI * 2 + (rnd() - 0.5) * 0.45;
      const pitch = THREE.MathUtils.lerp(-0.38, 0.42, f) + (rnd() - 0.5) * 0.24;
      const droop = THREE.MathUtils.lerp(0.34, 0.08, f) + rnd() * 0.14;
      const L = Math.max(0.5, reach(ang, f) * (0.8 + rnd() * 0.32)) / Math.cos(pitch);
      const thick = 0.75 + rnd() * 0.5;
      const hueMix = rnd() * 0.35;
      const seed = lv * 17 + j * 3.7;
      const prof = (u: number): Profile => {
        const w = L * (0.035 + 0.2 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.1 + u * 0.95)), 0.8)) * (1 - 0.35 * f);
        return { w, th: w * 0.4 * thick, cy: -droop * L * u * u + 0.12 * L * smoothstep(0.7, 1, u) * droop };
      };
      const green = (u: number, up: number, n: number): THREE.Color => {
        c.copy(dark).lerp(mid, smoothstep(0, 0.55, u)).lerp(tipCol, smoothstep(0.55, 1, u) * (0.5 + n * 0.6));
        c.lerp(blue, hueMix);
        return c.multiplyScalar((up < 0 ? 0.5 : 1.15) * (0.8 + n * 0.35));
      };
      m.makeTranslation(trunkAt.x, trunkAt.y, trunkAt.z)
        .multiply(tmp.makeRotationY(ang))
        .multiply(tmp.makeRotationZ(pitch));
      tube(needles, m, L, seed, 0, 1, prof, green);

      // Side shoots.
      const shoots = 2 + Math.floor(rnd() * 3);
      for (let s = 0; s < shoots; s++) {
        const u0 = 0.3 + rnd() * 0.5;
        const p0 = prof(u0);
        const side = s % 2 ? 1 : -1;
        const sl = L * (0.28 + rnd() * 0.22) * (1 - u0 * 0.4);
        sub.copy(m)
          .multiply(tmp.makeTranslation(u0 * L, p0.cy, 0))
          .multiply(tmp.makeRotationY(side * (0.55 + rnd() * 0.45)))
          .multiply(tmp.makeRotationZ(-0.1 - rnd() * 0.2));
        const sd = droop * 0.8;
        tube(
          needles,
          sub,
          sl,
          seed + s * 5.3,
          0,
          1,
          (u) => {
            const w = sl * (0.05 + 0.24 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.95)), 0.8));
            return { w, th: w * 0.42, cy: -sd * sl * u * u };
          },
          (u, up, n) => green(0.45 + u * 0.55, up, n),
        );
      }

      // Snow lying along the top, ragged, heavier low and on the outside.
      const cover = rnd();
      if (!indoor && cover < 0.88) {
        const amount = 0.55 + 0.45 * rnd();
        const end = 0.55 + rnd() * 0.4;
        tube(
          snow,
          m,
          L,
          seed + 91,
          0.12,
          end,
          (u) => {
            const p = prof(u);
            const lump = 0.6 + 0.6 * valueNoise2(u * 6 + seed, 2, 13);
            return { w: p.w * 0.82 * amount * lump, th: p.th * 0.5 * lump, cy: p.cy + p.th * 0.95 };
          },
          (_u, up, n) => c.copy(snowBlue).lerp(snowWhite, (up > 0 ? 0.7 : 0.2) + n * 0.3),
        );
      }

      const tipP = new THREE.Vector3(L * 0.88, prof(0.88).cy, 0).applyMatrix4(m);
      tips.push({ p: tipP, f, ang });
      for (let k = 0; k < 3; k++) {
        const u = 0.35 + rnd() * 0.65;
        const p = prof(u);
        along.push({ p: new THREE.Vector3(u * L, p.cy + p.th * 0.9, (rnd() - 0.5) * p.w).applyMatrix4(m), f });
      }
    }
  }
  // Leader at the very top.
  {
    const top = lean(1).add(new THREE.Vector3(0, H - 1.5, 0));
    m.makeTranslation(top.x, top.y, top.z).multiply(tmp.makeRotationZ(Math.PI / 2 - 0.04));
    tube(needles, m, 1.7, 3, 0, 1, (u) => ({ w: 0.22 * (1 - u) + 0.03, th: 0.22 * (1 - u) + 0.03, cy: 0 }), (u, _up, n) => c.copy(mid).lerp(tipCol, u).multiplyScalar(0.8 + n * 0.4));
  }

  const toGeo = (mm: Mesher): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(mm.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(mm.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(mm.uv, 2));
    g.setIndex(mm.idx);
    g.computeVertexNormals();
    return g;
  };
  const needleTex = needleTexture();
  const needleBump = needleTex.clone();
  needleBump.colorSpace = THREE.NoColorSpace;
  const needleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, map: needleTex, bumpMap: needleBump, bumpScale: 3 });
  const boughs = new THREE.Mesh(toGeo(needles), needleMat);
  boughs.castShadow = true;
  boughs.receiveShadow = true;
  group.add(boughs);
  const snowMesh = new THREE.Mesh(toGeo(snow), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }));
  snowMesh.receiveShadow = true;
  group.add(snowMesh);

  // Dark inner core so you cannot see straight through the boughs, plus trunk.
  const core = new THREE.ConeGeometry(R * 0.5, H - FIRST - 0.5, 20, 6);
  core.translate(0, FIRST + (H - FIRST - 0.5) / 2 - 0.3, 0);
  const cp = core.getAttribute('position');
  for (let i = 0; i < cp.count; i++) {
    const f = (cp.getY(i) - FIRST) / (H - FIRST);
    const l = lean(Math.max(0, f));
    cp.setXYZ(i, cp.getX(i) + l.x, cp.getY(i), cp.getZ(i) + l.z);
  }
  const trunk = new THREE.CylinderGeometry(0.16, 0.42, 3.2, 14, 3);
  trunk.translate(0, 1.6, 0);
  const flare: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const root = new THREE.ConeGeometry(0.22, 1.1, 6);
    root.rotateZ(Math.PI / 2 + 0.25);
    root.translate(0.55, 0.1, 0);
    root.rotateY((i / 5) * Math.PI * 2 + rnd());
    flare.push(tint(root, 0x2e1c0f));
  }
  const wood = new THREE.Mesh(
    merge([tint(core, 0x0a1f13), tint(trunk, 0x3b2616), ...flare]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
  );
  wood.castShadow = true;
  group.add(wood);

  if (indoor) {
    // Velvet skirt with a fur trim, and a brass-banded wooden tub.
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, 0.12, 40), new THREE.MeshStandardMaterial({ color: 0x7a0f18, roughness: 0.95 }));
    skirt.position.y = 0.06;
    skirt.receiveShadow = true;
    const fur = new THREE.Mesh(new THREE.TorusGeometry(4.5, 0.22, 8, 48), new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 1 }));
    fur.rotation.x = Math.PI / 2;
    fur.position.y = 0.15;
    fur.receiveShadow = true;
    const tub = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.2, 1.8, 24), new THREE.MeshStandardMaterial({ color: 0x5a3018, roughness: 0.7 }));
    tub.position.y = 0.9;
    tub.castShadow = tub.receiveShadow = true;
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xc49a4a, metalness: 1, roughness: 0.3 });
    for (const [y, r] of [
      [0.35, 1.27],
      [1.45, 1.46],
    ]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(r ?? 1.3, 0.06, 6, 32), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = y ?? 0.5;
      group.add(band);
    }
    group.add(skirt, fur, tub);
  } else {
    // Snow mound around the foot.
    const mound = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 10, 0, Math.PI * 2, 0, Math.PI / 2), snowMat);
    mound.scale.set(4.6, 0.45, 4.2);
    mound.position.y = -0.2;
    mound.receiveShadow = true;
    group.add(mound);
  }

  // --- Baubles ----------------------------------------------------------------
  const palette = [0xb3121f, 0xd4a537, 0xc8ced8, 0x1d3f8a, 0x7a1430, 0xd4a537, 0xb3121f, 0x2f6b3a, 0xe8dcc6];
  const hang = tips.filter((t) => t.f < 0.94);
  const baubleGeo = new THREE.SphereGeometry(1, 14, 10);
  const baubleMat = new THREE.MeshStandardMaterial({ metalness: 0.75, roughness: 0.18, envMapIntensity: 1.6 });
  const nB = Math.min(140, hang.length);
  const baubles = new THREE.InstancedMesh(baubleGeo, baubleMat, nB);
  const bm = new THREE.Matrix4();
  const used = new Set<number>();
  const capPts: THREE.Vector3[] = [];
  for (let i = 0; i < nB; i++) {
    let k = Math.floor(rnd() * hang.length);
    for (let g = 0; g < 6 && used.has(k); g++) k = Math.floor(rnd() * hang.length);
    used.add(k);
    const tip = hang[k];
    if (!tip) continue;
    const r = 0.13 + (1 - tip.f) * 0.12 + rnd() * 0.08;
    const p = tip.p.clone().add(new THREE.Vector3((rnd() - 0.5) * 0.4, -0.25 - r - rnd() * 0.2, (rnd() - 0.5) * 0.4));
    bm.compose(p, new THREE.Quaternion(), new THREE.Vector3(r, r, r));
    baubles.setMatrixAt(i, bm);
    baubles.setColorAt(i, c.setHex(palette[Math.floor(rnd() * palette.length)] ?? 0xb3121f));
    capPts.push(p.clone().add(new THREE.Vector3(0, r * 0.98, 0)));
  }
  baubles.castShadow = true;
  group.add(baubles);
  const caps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 0.08, 8), new THREE.MeshStandardMaterial({ color: 0xd4a537, metalness: 0.9, roughness: 0.3 }), capPts.length);
  capPts.forEach((p, i) => {
    bm.makeTranslation(p.x, p.y, p.z);
    caps.setMatrixAt(i, bm);
  });
  group.add(caps);

  // Glass icicles hanging from the upper boughs.
  const icicleGeo = new THREE.ConeGeometry(0.06, 0.6, 8);
  icicleGeo.rotateX(Math.PI);
  const icicleItems = tips.filter((t, i) => i % 3 === 1 && t.f > 0.15);
  const icicles = new THREE.InstancedMesh(icicleGeo, new THREE.MeshStandardMaterial({ color: 0xe2ecf8, metalness: 0.95, roughness: 0.06, envMapIntensity: 2 }), icicleItems.length);
  icicleItems.forEach((t, i) => {
    const s = 0.7 + rnd() * 0.8;
    bm.compose(t.p.clone().add(new THREE.Vector3(0.15, -0.4 * s, 0.1)), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
    icicles.setMatrixAt(i, bm);
  });
  group.add(icicles);

  // --- Gold bead garlands draped loop to loop ----------------------------------
  const beadPts: THREE.Vector3[] = [];
  for (let strand = 0; strand < 5; strand++) {
    const a0 = rnd() * Math.PI * 2;
    const fTop = 0.12 + strand * 0.16 + rnd() * 0.04;
    const anchors: THREE.Vector3[] = [];
    const steps = 9;
    for (let k = 0; k <= steps; k++) {
      const ang = a0 + k * 0.62 + (rnd() - 0.5) * 0.15;
      const f = fTop + k * 0.012 + (rnd() - 0.5) * 0.03;
      const y = FIRST + f * (H - FIRST) + 0.3;
      const r = reach(ang, f) * 0.86;
      anchors.push(lean(f).add(new THREE.Vector3(Math.cos(ang) * r, y, -Math.sin(ang) * r)));
    }
    for (let k = 0; k < anchors.length - 1; k++) {
      const a = anchors[k];
      const b = anchors[k + 1];
      if (a && b) beadPts.push(...garland(a, b, 0.35 + rnd() * 0.35, 18).slice(k ? 1 : 0));
    }
  }
  const beads = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.055, 0), new THREE.MeshStandardMaterial({ color: 0xe0b44a, metalness: 0.9, roughness: 0.25 }), beadPts.length);
  beadPts.forEach((p, i) => {
    bm.makeTranslation(p.x, p.y, p.z);
    beads.setMatrixAt(i, bm);
  });
  group.add(beads);

  // --- Fairy lights scattered along the boughs ----------------------------------
  const warm = [0xffc46b, 0xffd890, 0xffb347, 0xfff1c1, 0xffc46b, 0xff4040, 0x5ab0ff, 0xffd890];
  const bulbs = twinkleBulbs(along.filter(() => rnd() < 0.72).map((a) => a.p), 0.065 * scale, 31, warm);
  group.add(bulbs.mesh);

  // --- Star ------------------------------------------------------------------------
  const starMesh = new THREE.Mesh(
    star(),
    new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: new THREE.Color(1, 0.72, 0.28), emissiveIntensity: indoor ? 1.2 : 3, metalness: 0.6, roughness: 0.3 }),
  );
  const topAt = lean(1).add(new THREE.Vector3(0, H + 0.55, 0));
  starMesh.position.copy(topAt);
  group.add(starMesh);
  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: softDot(), color: indoor ? new THREE.Color(0.45, 0.32, 0.15) : new THREE.Color(1.6, 1.1, 0.5), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
  );
  halo.scale.setScalar(indoor ? 2.4 : 4.2);
  halo.position.copy(topAt);
  group.add(halo);

  if (!indoor) {
  // --- Presents in the snow ---------------------------------------------------------
  const wraps: [number, number][] = [
    [0xb3121f, 0xe0b44a],
    [0x1f6b3a, 0xb3121f],
    [0x1d3f8a, 0xe8e8f0],
    [0xe8dcc6, 0xb3121f],
    [0xd4a537, 0x1f6b3a],
    [0x6b3a8a, 0xe0b44a],
  ];
  const gift: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 14; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 1.6 + rnd() * 3.4;
    const w = 0.45 + rnd() * 0.6;
    const h = 0.35 + rnd() * 0.55;
    const d = 0.45 + rnd() * 0.5;
    const [paper, ribbon] = wraps[i % wraps.length] ?? [0xb3121f, 0xe0b44a];
    const gm = new THREE.Matrix4().makeRotationY(rnd() * 6).setPosition(Math.cos(a) * r, -0.05, Math.sin(a) * r);
    const box = new THREE.BoxGeometry(w, h, d);
    box.translate(0, h / 2, 0);
    const r1 = new THREE.BoxGeometry(w + 0.02, h + 0.02, 0.07);
    r1.translate(0, h / 2, 0);
    const r2 = new THREE.BoxGeometry(0.07, h + 0.02, d + 0.02);
    r2.translate(0, h / 2, 0);
    gift.push(tint(box, paper).applyMatrix4(gm), tint(r1, ribbon).applyMatrix4(gm), tint(r2, ribbon).applyMatrix4(gm));
    for (const s of [-1, 1]) {
      const bow = new THREE.TorusGeometry(0.08, 0.025, 6, 12);
      bow.rotateY(Math.PI / 2);
      bow.rotateX(s * 0.6);
      bow.translate(0, h + 0.07, s * 0.07);
      gift.push(tint(bow, ribbon).applyMatrix4(gm));
    }
  }
  const gifts = new THREE.Mesh(merge(gift), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }));
  gifts.castShadow = true;
  gifts.receiveShadow = true;
  group.add(gifts);

  }

  return {
    group,
    update(t: number, gain: number) {
      uni(bulbs.material, 'uTime').value = t;
      uni(bulbs.material, 'uGain').value = gain;
      starMesh.rotation.y = Math.sin(t * 0.5) * 0.6;
      halo.material.opacity = (0.75 + Math.sin(t * 2.7) * 0.15) * gain;
    },
  };
}
