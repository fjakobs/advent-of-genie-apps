import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mulberry32, valueNoise2 } from '../../engine/noise';
import { boxUV, merge, tint } from '../shared';
import { eaveIcicles, snowSlab } from './roofSnow';

/**
 * The village church, built for close fly-bys: stone nave with buttresses,
 * lancet windows of stained glass, an apse with a rose window, a west tower
 * with an arched door, clock faces, an open belfry with its bell, an
 * octagonal spire with pinnacles and a gilded cross, and a snowy churchyard.
 *
 * Local frame: nave centred on the origin along z (east end +z), ground at
 * y=0 at the centre; the tower stands at the west end (−z).
 */
export interface ChurchMaterials {
  stone: THREE.Material;
  slate: THREE.Material;
  snow: THREE.Material;
}

export interface Church {
  group: THREE.Group;
  update(t: number, gain: number): void;
}

const NAVE = { w: 10, h: 9, d: 20 };
const TOWER = { s: 5, z: -11, shaft: 15.8, belfry: 4.4 };

function lancet(w: number, spring: number, y0 = 0): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, y0);
  s.lineTo(-w / 2, y0 + spring);
  s.absarc(w / 2, y0 + spring, w, Math.PI, (Math.PI * 2) / 3, true);
  s.absarc(-w / 2, y0 + spring, w, Math.PI / 3, 0, true);
  s.lineTo(w / 2, y0);
  s.lineTo(-w / 2, y0);
  return s;
}

function lancetPath(w: number, spring: number, y0 = 0): THREE.Path {
  const p = new THREE.Path();
  p.moveTo(-w / 2, y0);
  p.lineTo(w / 2, y0);
  p.lineTo(w / 2, y0 + spring);
  p.absarc(-w / 2, y0 + spring, w, 0, Math.PI / 3, false);
  p.absarc(w / 2, y0 + spring, w, (Math.PI * 2) / 3, Math.PI, false);
  p.lineTo(-w / 2, y0);
  return p;
}

/** Flat glass shape with UVs normalised to its bounding box. */
function glassFrom(shape: THREE.Shape): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(shape, 12);
  g.computeBoundingBox();
  const bb = g.boundingBox;
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  if (bb) {
    const sx = bb.max.x - bb.min.x || 1;
    const sy = bb.max.y - bb.min.y || 1;
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = (pos.getX(i) - bb.min.x) / sx;
      uv[i * 2 + 1] = (pos.getY(i) - bb.min.y) / sy;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** Stained glass: leaded panes of jewel colours with a lighter centre. */
function stainedGlass(seed: number, radial: boolean): THREE.CanvasTexture {
  const size = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const img = ctx.createImageData(size, size);
  const palette = [
    [0.75, 0.12, 0.12],
    [0.12, 0.22, 0.75],
    [0.95, 0.72, 0.2],
    [0.15, 0.55, 0.3],
    [0.55, 0.2, 0.6],
    [0.95, 0.9, 0.75],
  ];
  const rnd = mulberry32(seed);
  const cells = 9;
  const pts: { x: number; y: number; c: number[] }[] = [];
  for (let i = 0; i < cells * cells; i++) {
    pts.push({
      x: ((i % cells) + 0.2 + rnd() * 0.6) / cells,
      y: (Math.floor(i / cells) + 0.2 + rnd() * 0.6) / cells,
      c: palette[Math.floor(rnd() * palette.length)] ?? [1, 1, 1],
    });
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let u = x / size;
      let v = y / size;
      if (radial) {
        const dx = u - 0.5;
        const dy = v - 0.5;
        u = (Math.atan2(dy, dx) / (Math.PI * 2) + 0.5) * 2 % 1;
        v = Math.hypot(dx, dy) * 2;
      }
      let best = 9;
      let second = 9;
      let col: number[] = [1, 1, 1];
      for (const p of pts) {
        const d = Math.hypot(p.x - u, p.y - v);
        if (d < best) {
          second = best;
          best = d;
          col = p.c;
        } else if (d < second) second = d;
      }
      const lead = second - best < 0.012 ? 0.06 : 1;
      const glow = 0.75 + 0.35 * valueNoise2(u * 40, v * 40, seed);
      const i = (y * size + x) * 4;
      img.data[i] = Math.min(255, Math.round((col[0] ?? 1) * glow * lead * 255));
      img.data[i + 1] = Math.min(255, Math.round((col[1] ?? 1) * glow * lead * 255));
      img.data[i + 2] = Math.min(255, Math.round((col[2] ?? 1) * glow * lead * 255));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** A bell: lathe profile with lip, waist and crown. */
function bellGeometry(): THREE.BufferGeometry {
  const pts = [
    [0, 0.05],
    [0.62, 0],
    [0.66, 0.08],
    [0.58, 0.16],
    [0.46, 0.4],
    [0.4, 0.7],
    [0.38, 0.92],
    [0.3, 1.02],
    [0.1, 1.06],
    [0, 1.06],
  ].map(([x, y]) => new THREE.Vector2(x ?? 0, y ?? 0));
  return new THREE.LatheGeometry(pts, 28);
}

export function createChurch(base: THREE.Matrix4, mats: ChurchMaterials, ground: (lx: number, lz: number) => number, icicles: THREE.Matrix4[]): Church {
  const group = new THREE.Group();
  group.matrixAutoUpdate = false;
  group.matrix.copy(base);
  const rnd = mulberry32(1871);

  const stone: THREE.BufferGeometry[] = [];
  const slate: THREE.BufferGeometry[] = [];
  const snow: THREE.BufferGeometry[] = [];
  const deco: THREE.BufferGeometry[] = [];
  const gold: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const dials: THREE.BufferGeometry[] = [];
  const sideGlass: THREE.BufferGeometry[] = [];
  const roseGlass: THREE.BufferGeometry[] = [];

  const box = (list: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): THREE.BufferGeometry => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (ry) g.rotateY(ry);
    g.translate(x, y, z);
    list.push(g);
    return g;
  };
  const snowCap = (w: number, d: number, x: number, y: number, z: number, ry = 0, t = 0.16): void => {
    const g = new RoundedBoxGeometry(w + 0.08, t, d + 0.08, 2, t * 0.45);
    if (ry) g.rotateY(ry);
    g.translate(x, y + t / 2 - 0.02, z);
    snow.push(g);
  };
  /** Places a shape-based geometry on a wall: `ry` turns +z to face outward. */
  const onWall = (g: THREE.BufferGeometry, x: number, y: number, z: number, ry: number): THREE.BufferGeometry => {
    g.rotateY(ry);
    g.translate(x, y, z);
    return g;
  };

  // --- Nave ---------------------------------------------------------------
  const { w: NW, h: NH, d: ND } = NAVE;
  box(stone, NW + 0.7, 2.4, ND + 0.7, 0, -0.6, 0); // plinth, runs into the slope
  snowCap(NW + 0.7, ND + 0.7, 0, 0.6, 0, 0, 0.12);
  box(stone, NW, NH, ND, 0, NH / 2, 0);
  // Cornice under the eaves.
  box(stone, NW + 0.5, 0.35, ND + 0.3, 0, NH - 0.1, 0);
  // Quoins on the four corners.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (let k = 0; k < 10; k++) {
        const y = 0.9 + k * 0.82;
        const long = k % 2 === 0;
        box(stone, long ? 1.0 : 0.6, 0.42, 0.14, sx * (NW / 2 - (long ? 0.5 : 0.3)), y, sz * (ND / 2 + 0.05));
        box(stone, 0.14, 0.42, long ? 0.6 : 1.0, sx * (NW / 2 + 0.05), y, sz * (ND / 2 - (long ? 0.3 : 0.5)));
      }
    }
  }

  // Buttresses between the windows, stepped, each set-off capped in snow.
  const winZ = [-6, -2, 2, 6];
  for (const sx of [-1, 1]) {
    for (const z of [-8, -4, 0, 4, 8]) {
      box(stone, 1.3, 5.4, 1.0, sx * (NW / 2 + 0.6), 2.7, z);
      const slope = new THREE.BoxGeometry(1.3, 0.6, 1.0);
      slope.rotateZ(sx * 0.6);
      slope.translate(sx * (NW / 2 + 0.55), 5.55, z);
      stone.push(slope);
      snowCap(0.9, 1.0, sx * (NW / 2 + 0.75), 5.55, z, 0, 0.14);
      box(stone, 0.7, 2.8, 0.8, sx * (NW / 2 + 0.35), 7.1, z);
      snowCap(0.7, 0.8, sx * (NW / 2 + 0.35), 8.5, z, 0, 0.14);
    }
    // Lancet windows with stone surrounds, mullions and snowy sills.
    for (const z of winZ) {
      const x = sx * (NW / 2 + 0.02);
      const ry = sx * (Math.PI / 2);
      const w = 1.5;
      const spring = 3.0;
      sideGlass.push(onWall(glassFrom(lancet(w, spring)), x, 2.6, z, ry));
      const ring = lancet(w + 0.5, spring, -0.25);
      ring.holes.push(lancetPath(w, spring));
      stone.push(onWall(new THREE.ExtrudeGeometry(ring, { depth: 0.22, bevelEnabled: false, curveSegments: 10 }), x, 2.6, z, ry));
      // Mullion and a transom.
      box(stone, 0.12, spring + w * 0.7, 0.12, 0, 0, 0);
      const mul = stone.pop();
      if (mul) stone.push(onWall(mul.translate(0, (spring + w * 0.7) / 2, 0.06), x, 2.6, z, ry));
      const tr = new THREE.BoxGeometry(w, 0.1, 0.12);
      tr.translate(0, spring * 0.55, 0.06);
      stone.push(onWall(tr, x, 2.6, z, ry));
      box(stone, 0.45, 0.18, w + 0.7, sx * (NW / 2 + 0.2), 2.45, z);
      snowCap(0.4, w + 0.6, sx * (NW / 2 + 0.22), 2.54, z, 0, 0.12);
    }
  }

  // Roof: dark slate deck under a heavy snow blanket with icicles.
  const RW = NW + 1.6;
  const RH = 6.2;
  const RD = ND + 1.0;
  const deckShape = new THREE.Shape();
  deckShape.moveTo(-RW / 2, 0);
  deckShape.lineTo(RW / 2, 0);
  deckShape.lineTo(0, RH);
  deckShape.lineTo(-RW / 2, 0);
  const deck = new THREE.ExtrudeGeometry(deckShape, { depth: RD, bevelEnabled: false });
  deck.translate(0, NH - 0.05, -RD / 2);
  slate.push(deck);
  // Stone gable walls standing proud of the slate at both ends.
  {
    const gh = RH * (NW / RW);
    const tri = new THREE.Shape();
    tri.moveTo(-NW / 2, 0);
    tri.lineTo(NW / 2, 0);
    tri.lineTo(0, gh);
    tri.lineTo(-NW / 2, 0);
    for (const z of [RD / 2, -RD / 2 - 0.12]) {
      const g = new THREE.ExtrudeGeometry(tri, { depth: 0.12, bevelEnabled: false });
      g.translate(0, NH - 0.05, z);
      stone.push(g);
    }
  }
  const roofSnow = snowSlab(RW, RH, RD, 41, 0.55);
  roofSnow.translate(0, NH - 0.05, 0);
  snow.push(roofSnow);
  eaveIcicles(RW, RH, RD, 41, icicles, new THREE.Matrix4().multiplyMatrices(base, new THREE.Matrix4().makeTranslation(0, NH - 0.05, 0)), 1.3);
  // Gable cross on the east end.
  box(gold, 0.16, 1.4, 0.16, 0, NH + RH + 0.9, ND / 2 + 0.2);
  box(gold, 0.8, 0.16, 0.16, 0, NH + RH + 1.1, ND / 2 + 0.2);

  // --- Apse with conical roof ----------------------------------------------
  const AR = 3.8;
  const apse = new THREE.CylinderGeometry(AR, AR, 6.0, 24, 1, false, 0, Math.PI);
  apse.rotateY(-Math.PI / 2);
  apse.translate(0, 3.0, ND / 2);
  stone.push(apse);
  const apseBase = new THREE.CylinderGeometry(AR + 0.3, AR + 0.3, 2.4, 24, 1, false, 0, Math.PI);
  apseBase.rotateY(-Math.PI / 2);
  apseBase.translate(0, -0.6, ND / 2);
  stone.push(apseBase);
  const apseDeck = new THREE.ConeGeometry(AR + 0.55, 2.3, 24, 1, false, 0, Math.PI);
  apseDeck.rotateY(-Math.PI / 2);
  apseDeck.translate(0, 6.0 + 1.15, ND / 2);
  slate.push(apseDeck);
  const apseRoof = new THREE.ConeGeometry(AR + 0.75, 2.5, 24, 3, false, 0, Math.PI);
  apseRoof.rotateY(-Math.PI / 2);
  apseRoof.translate(0, 6.15 + 1.25, ND / 2);
  snow.push(apseRoof);
  // Narrow apse windows.
  for (const a of [-0.9, 0, 0.9]) {
    const x = Math.sin(a) * (AR + 0.02);
    const z = ND / 2 + Math.cos(a) * (AR + 0.02);
    sideGlass.push(onWall(glassFrom(lancet(0.8, 1.9)), x, 2.6, z, a));
    const ring = lancet(1.2, 1.9, -0.2);
    ring.holes.push(lancetPath(0.8, 1.9));
    stone.push(onWall(new THREE.ExtrudeGeometry(ring, { depth: 0.2, bevelEnabled: false, curveSegments: 8 }), x, 2.6, z, a));
  }
  // Rose window high in the east gable, above the apse roof.
  {
    const z = RD / 2 + 0.15;
    const cy = NH + 1.9;
    const r = 1.45;
    const disc = glassFrom(
      (() => {
        const s = new THREE.Shape();
        s.absarc(0, 0, r, 0, Math.PI * 2, false);
        return s;
      })(),
    );
    roseGlass.push(onWall(disc, 0, cy, z, 0));
    const outer = new THREE.TorusGeometry(r + 0.12, 0.16, 8, 40);
    stone.push(onWall(outer, 0, cy, z + 0.05, 0));
    const inner = new THREE.TorusGeometry(r * 0.32, 0.08, 6, 24);
    stone.push(onWall(inner, 0, cy, z + 0.06, 0));
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const spoke = new THREE.BoxGeometry(0.07, r * 0.68, 0.08);
      spoke.translate(0, r * 0.32 + r * 0.34, 0);
      spoke.rotateZ(a);
      stone.push(onWall(spoke, 0, cy, z + 0.06, 0));
      const foil = new THREE.TorusGeometry(r * 0.17, 0.035, 5, 14);
      foil.translate(Math.cos(a + Math.PI / 12) * r * 0.72, Math.sin(a + Math.PI / 12) * r * 0.72, 0);
      stone.push(onWall(foil, 0, cy, z + 0.06, 0));
    }
  }

  // --- West tower -------------------------------------------------------------
  const TS = TOWER.s;
  const tz = TOWER.z;
  box(stone, TS + 0.6, 2.4, TS + 0.6, 0, -0.6, tz);
  box(stone, TS, TOWER.shaft, TS, 0, TOWER.shaft / 2, tz);
  // Corner buttresses rising in three stages.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * (TS / 2 + 0.1);
      const cz = tz + sz * (TS / 2 + 0.1);
      box(stone, 1.0, 6, 1.0, cx, 3, cz);
      snowCap(1.0, 1.0, cx, 6, cz, 0, 0.14);
      box(stone, 0.8, 5.5, 0.8, cx, 8.75, cz);
      snowCap(0.8, 0.8, cx, 11.5, cz, 0, 0.14);
      box(stone, 0.6, 4, 0.6, cx, 13.5, cz);
    }
  }
  // Belt courses.
  for (const y of [6.2, 11.6, TOWER.shaft]) {
    box(stone, TS + 0.5, 0.32, TS + 0.5, 0, y, tz);
    snowCap(TS + 0.5, TS + 0.5, 0, y + 0.16, tz, 0, 0.1);
  }
  // Clock faces on all four sides.
  const hands: THREE.Object3D[] = [];
  const handMat = new THREE.MeshStandardMaterial({ color: 0x15110c, roughness: 0.5, metalness: 0.4 });
  const clockY = 13.6;
  for (let k = 0; k < 4; k++) {
    const ry = (k * Math.PI) / 2;
    const out = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    const c = new THREE.Vector3(0, clockY, tz).addScaledVector(out, TS / 2 + 0.03);
    const dial = new THREE.CircleGeometry(1.05, 36);
    dials.push(onWall(dial, c.x, c.y, c.z, ry));
    const rim = new THREE.TorusGeometry(1.12, 0.1, 8, 36);
    gold.push(onWall(rim, c.x, c.y, c.z + 0, ry));
    const surround = new THREE.TorusGeometry(1.35, 0.16, 6, 36);
    stone.push(onWall(surround, c.x, c.y, c.z, ry));
    for (let hgt = 0; hgt < 12; hgt++) {
      const a = (hgt / 12) * Math.PI * 2;
      const mark = new THREE.BoxGeometry(0.05, hgt % 3 === 0 ? 0.24 : 0.14, 0.03);
      mark.translate(0, 0.86, 0.02);
      mark.rotateZ(a);
      deco.push(onWall(tint(mark, 0x1a140d), c.x, c.y, c.z, ry));
    }
    for (const [len, wid] of [
      [0.62, 0.07],
      [0.88, 0.045],
    ]) {
      const hg = new THREE.BoxGeometry(wid ?? 0.05, len ?? 0.7, 0.03);
      hg.translate(0, (len ?? 0.7) / 2 - 0.08, 0);
      const pivot = new THREE.Mesh(hg, handMat);
      pivot.position.copy(c).addScaledVector(out, 0.06);
      pivot.rotation.set(0, ry, 0);
      hands.push(pivot);
      group.add(pivot);
    }
  }

  // Open belfry: four piers, pointed openings, the bell hung on a headstock.
  const by = TOWER.shaft + 0.16;
  const BH = TOWER.belfry;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      box(stone, 1.25, BH, 1.25, sx * (TS / 2 - 0.62), by + BH / 2, tz + sz * (TS / 2 - 0.62));
    }
  }
  for (let k = 0; k < 4; k++) {
    const ry = (k * Math.PI) / 2;
    // Arched head spanning the opening, cut as a pointed arch.
    const span = TS - 2.5;
    const HH = 2.6;
    const head = new THREE.Shape();
    head.moveTo(-TS / 2, 0);
    head.lineTo(-span / 2, 0);
    head.absarc(span / 2, 0, span, Math.PI, (Math.PI * 2) / 3, true);
    head.absarc(-span / 2, 0, span, Math.PI / 3, 0, true);
    head.lineTo(TS / 2, 0);
    head.lineTo(TS / 2, HH);
    head.lineTo(-TS / 2, HH);
    head.lineTo(-TS / 2, 0);
    const hg = new THREE.ExtrudeGeometry(head, { depth: 0.5, bevelEnabled: false, curveSegments: 8 });
    hg.translate(0, by + BH - HH, TS / 2 - 0.5);
    hg.rotateY(ry);
    hg.translate(0, 0, tz);
    stone.push(hg);
    // Balustrade at the sill.
    const sill = new THREE.BoxGeometry(span, 0.25, 0.5);
    sill.translate(0, by + 0.9, TS / 2 - 0.25);
    sill.rotateY(ry);
    sill.translate(0, 0, tz);
    stone.push(sill);
    for (let b = 0; b < 5; b++) {
      const post = new THREE.CylinderGeometry(0.07, 0.09, 0.75, 6);
      post.translate(-span / 2 + 0.2 + (b * (span - 0.4)) / 4, by + 0.4, TS / 2 - 0.25);
      post.rotateY(ry);
      post.translate(0, 0, tz);
      stone.push(post);
    }
    const cap = new RoundedBoxGeometry(span + 0.05, 0.12, 0.55, 2, 0.05);
    cap.translate(0, by + 1.06, TS / 2 - 0.25);
    cap.rotateY(ry);
    cap.translate(0, 0, tz);
    snow.push(cap);
  }
  // Belfry floor so you never see down the shaft.
  box(stone, TS - 0.2, 0.2, TS - 0.2, 0, by + 0.05, tz);
  // Headstock beam and bell.
  box(deco, TS - 1.2, 0.28, 0.32, 0, by + BH - 1.0, tz);
  const beam = deco.pop();
  if (beam) deco.push(tint(beam, 0x3a2414));
  const bellPivot = new THREE.Group();
  bellPivot.position.set(0, by + BH - 1.15, tz);
  const bronze = new THREE.MeshStandardMaterial({ color: 0xb07a3a, metalness: 0.9, roughness: 0.32, side: THREE.DoubleSide });
  const bell = new THREE.Mesh(bellGeometry(), bronze);
  bell.scale.setScalar(1.05);
  bell.position.y = -1.12;
  const clapper = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), handMat);
  clapper.position.y = -0.92;
  bellPivot.add(bell, clapper);
  group.add(bellPivot);
  // Corbelled cornice and parapet.
  const top = by + BH;
  box(stone, TS + 0.7, 0.55, TS + 0.7, 0, top + 0.27, tz);
  for (let i = 0; i < 4; i++) {
    const ry = (i * Math.PI) / 2;
    for (let c = 0; c < 6; c++) {
      const corb = new THREE.BoxGeometry(0.32, 0.35, 0.3);
      corb.translate(-TS / 2 + 0.4 + (c * (TS - 0.8)) / 5, top - 0.15, TS / 2 + 0.12);
      corb.rotateY(ry);
      corb.translate(0, 0, tz);
      stone.push(corb);
    }
  }
  snowCap(TS + 0.7, TS + 0.7, 0, top + 0.55, tz, 0, 0.18);
  // Pinnacles on the four corners.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const px = sx * (TS / 2 + 0.05);
      const pz = tz + sz * (TS / 2 + 0.05);
      box(stone, 0.55, 1.0, 0.55, px, top + 1.0, pz);
      const cone = new THREE.ConeGeometry(0.42, 2.4, 4);
      cone.rotateY(Math.PI / 4);
      cone.translate(px, top + 2.7, pz);
      slate.push(cone);
      const sc = new THREE.ConeGeometry(0.44, 0.7, 4, 1, true);
      sc.rotateY(Math.PI / 4);
      sc.translate(px, top + 3.25, pz);
      snow.push(sc);
      const ball = new THREE.SphereGeometry(0.13, 10, 8);
      ball.translate(px, top + 4.0, pz);
      gold.push(ball);
    }
  }
  // Octagonal broach spire with lucarnes and snow lodged on its base.
  const spireBase = top + 0.55;
  const SPH = 13.5;
  const spire = new THREE.ConeGeometry(TS * 0.5, SPH, 8, 6);
  spire.rotateY(Math.PI / 8);
  spire.translate(0, spireBase + SPH / 2, tz);
  slate.push(spire);
  const broach = new THREE.ConeGeometry(TS * 0.62, 2.6, 4, 1);
  broach.rotateY(Math.PI / 4);
  broach.translate(0, spireBase + 1.3, tz);
  slate.push(broach);
  const broachSnow = new THREE.ConeGeometry(TS * 0.64, 1.3, 4, 1, true);
  broachSnow.rotateY(Math.PI / 4);
  broachSnow.translate(0, spireBase + 0.95, tz);
  snow.push(broachSnow);
  for (let k = 0; k < 4; k++) {
    const ry = (k * Math.PI) / 2;
    const out = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    const p = new THREE.Vector3(0, spireBase + 3.6, tz).addScaledVector(out, TS * 0.38);
    const front = new THREE.BoxGeometry(0.9, 1.2, 0.5);
    front.translate(0, 0, 0.25);
    stone.push(onWall(front, p.x, p.y, p.z, ry));
    const louver = glassFrom(lancet(0.5, 0.45, -0.45));
    glow.push(onWall(louver, p.x, p.y, p.z + 0, ry).translate(out.x * 0.51, 0, out.z * 0.51));
    const hood = new THREE.ConeGeometry(0.7, 0.9, 4, 1);
    hood.rotateY(Math.PI / 4);
    hood.scale(1, 1, 0.7);
    hood.translate(0, 0.98, 0.25);
    slate.push(onWall(hood, p.x, p.y, p.z, ry));
    const hs = new THREE.ConeGeometry(0.72, 0.4, 4, 1, true);
    hs.rotateY(Math.PI / 4);
    hs.scale(1, 1, 0.72);
    hs.translate(0, 1.22, 0.25);
    snow.push(onWall(hs, p.x, p.y, p.z, ry));
  }
  // Gilded orb, cross and weather vane.
  const apex = spireBase + SPH;
  const orb = new THREE.SphereGeometry(0.32, 16, 12);
  orb.translate(0, apex + 0.1, tz);
  gold.push(orb);
  box(gold, 0.14, 2.2, 0.14, 0, apex + 1.4, tz);
  box(gold, 1.1, 0.14, 0.14, 0, apex + 1.9, tz);
  const vane = new THREE.Group();
  vane.position.set(0, apex + 2.75, tz);
  const arrow = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.04), new THREE.MeshStandardMaterial({ color: 0xd4a640, metalness: 1, roughness: 0.25 }));
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.25, 4), arrow.material);
  tip.rotation.z = -Math.PI / 2;
  tip.position.x = 0.68;
  vane.add(arrow, tip);
  group.add(vane);

  // West door: deep pointed arch with three orders, studded oak doors,
  // iron strap hinges, a wreath, snowy steps and two lanterns.
  const fz = tz - TS / 2;
  {
    const w = 1.9;
    const spring = 2.0;
    for (let order = 0; order < 3; order++) {
      const ww = w + 0.5 + order * 0.45;
      const ring = lancet(ww, spring, -0.02);
      ring.holes.push(lancetPath(ww - 0.45, spring, -0.02));
      const g = new THREE.ExtrudeGeometry(ring, { depth: 0.3 + order * 0.18, bevelEnabled: false, curveSegments: 10 });
      stone.push(onWall(g, 0, 0.6, fz - 0.02 - order * 0.18, Math.PI));
    }
    // Hood mould and its snow.
    const hood = new THREE.BoxGeometry(w + 2.2, 0.22, 0.6);
    hood.translate(0, 0.6 + spring + w * 0.866 + 0.62, fz - 0.3);
    stone.push(hood);
    snowCap(w + 2.2, 0.6, 0, 0.6 + spring + w * 0.866 + 0.73, fz - 0.3, 0, 0.12);
    // Recess back wall (dark) and the two leaves.
    for (const s of [-1, 1]) {
      const leaf = new THREE.Shape();
      leaf.moveTo(0, 0);
      leaf.lineTo(s * w * 0.5, 0);
      leaf.lineTo(s * w * 0.5, spring);
      leaf.absarc(-s * w * 0.5, spring, w, s > 0 ? 0 : Math.PI, s > 0 ? Math.PI / 3 : (Math.PI * 2) / 3, s < 0);
      leaf.lineTo(0, 0);
      const lg = new THREE.ExtrudeGeometry(leaf, { depth: 0.08, bevelEnabled: false, curveSegments: 8 });
      deco.push(onWall(tint(lg, 0x4a2814), 0, 0.6, fz + 0.02, Math.PI));
      // Strap hinges.
      for (const hy of [0.6, 1.7, 2.6]) {
        const strap = new THREE.BoxGeometry(w * 0.42, 0.08, 0.03);
        strap.translate(s * w * 0.27, hy, 0);
        deco.push(onWall(tint(strap, 0x1c1b1c), 0, 0.6, fz - 0.08, Math.PI));
      }
      // Studs.
      for (let r = 0; r < 6; r++) {
        for (let c = 0; c < 3; c++) {
          const stud = new THREE.SphereGeometry(0.025, 5, 4);
          stud.translate(s * (0.15 + c * 0.27), 0.3 + r * 0.42, 0);
          deco.push(onWall(tint(stud, 0x262426), 0, 0.6, fz - 0.08, Math.PI));
        }
      }
      // Ring pull.
      const pull = new THREE.TorusGeometry(0.08, 0.015, 5, 12);
      pull.translate(s * 0.14, 1.2, 0);
      deco.push(onWall(tint(pull, 0x262426), 0, 0.6, fz - 0.1, Math.PI));
    }
    // Wreath with a red bow above the door.
    const wreathY = 0.6 + spring + 0.75;
    const wreath = new THREE.TorusGeometry(0.42, 0.12, 8, 20);
    const wp = wreath.getAttribute('position');
    for (let i = 0; i < wp.count; i++) {
      const n = 1 + 0.25 * valueNoise2(wp.getX(i) * 18, wp.getY(i) * 18, 5);
      wp.setXYZ(i, wp.getX(i) * n, wp.getY(i) * n, wp.getZ(i) * n);
    }
    wreath.computeVertexNormals();
    deco.push(onWall(tint(wreath, 0x1d4a2a), 0, wreathY, fz - 0.14, Math.PI));
    for (const s of [-1, 1]) {
      const loop = new THREE.SphereGeometry(0.13, 8, 6);
      loop.scale(1.3, 0.8, 0.5);
      loop.translate(s * 0.13, -0.42, 0);
      deco.push(onWall(tint(loop, 0xa3121c), 0, wreathY, fz - 0.2, Math.PI));
      const tail = new THREE.BoxGeometry(0.07, 0.36, 0.03);
      tail.rotateZ(s * 0.25);
      tail.translate(s * 0.08, -0.62, 0);
      deco.push(onWall(tint(tail, 0xa3121c), 0, wreathY, fz - 0.2, Math.PI));
    }
    for (let b = 0; b < 7; b++) {
      const a = (b / 7) * Math.PI * 2 + 0.4;
      const berry = new THREE.SphereGeometry(0.04, 6, 4);
      berry.translate(Math.cos(a) * 0.42, Math.sin(a) * 0.42, 0.1);
      deco.push(onWall(tint(berry, 0xc4161c), 0, wreathY, fz - 0.14, Math.PI));
    }
    // Steps down to the path.
    for (let s = 0; s < 3; s++) {
      const sw = w + 2.4 + s * 0.6;
      box(stone, sw, 0.3, 0.55, 0, 0.45 - s * 0.3, fz - 0.55 - s * 0.55);
      snowCap(sw, 0.3, 0, 0.6 - s * 0.3, fz - 0.4 - s * 0.55, 0, 0.08);
    }
    // Lanterns on iron brackets either side.
    for (const s of [-1, 1]) {
      const lx = s * (w / 2 + 1.35);
      box(deco, 0.06, 0.06, 0.5, lx, 2.9, fz - 0.25);
      const arm = deco.pop();
      if (arm) deco.push(tint(arm, 0x1c1b1c));
      const cage = new THREE.BoxGeometry(0.3, 0.42, 0.3);
      cage.translate(lx, 2.65, fz - 0.5);
      deco.push(tint(cage, 0x1c1b1c));
      const flame = new THREE.BoxGeometry(0.22, 0.32, 0.22);
      flame.translate(lx, 2.65, fz - 0.5);
      glow.push(flame);
      const cap = new THREE.ConeGeometry(0.24, 0.2, 4);
      cap.rotateY(Math.PI / 4);
      cap.translate(lx, 2.96, fz - 0.5);
      snow.push(cap);
    }
  }
  // A tall lancet above the door, lighting the tower stair.
  {
    const x = 0;
    const z = fz - 0.02;
    sideGlass.push(onWall(glassFrom(lancet(1.0, 2.2)), x, 7.0, z, Math.PI));
    const ring = lancet(1.4, 2.2, -0.2);
    ring.holes.push(lancetPath(1.0, 2.2));
    stone.push(onWall(new THREE.ExtrudeGeometry(ring, { depth: 0.2, bevelEnabled: false, curveSegments: 8 }), x, 7.0, z, Math.PI));
    box(stone, 1.5, 0.16, 0.4, 0, 6.9, fz - 0.15);
    snowCap(1.5, 0.4, 0, 6.98, fz - 0.15, 0, 0.1);
  }

  // --- Churchyard -----------------------------------------------------------
  const yard = { x0: -10, x1: 10, z0: -19, z1: 16 };
  const wallPts: [number, number][] = [];
  const edge = (ax: number, az: number, bx: number, bz: number, gap?: [number, number]): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.ceil(len / 1.2);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const x = ax + (bx - ax) * f;
      const z = az + (bz - az) * f;
      if (gap && x > gap[0] && x < gap[1]) continue;
      wallPts.push([x, z]);
    }
  };
  edge(yard.x0, yard.z0, yard.x1, yard.z0, [-2.4, 2.4]);
  edge(yard.x1, yard.z0, yard.x1, yard.z1);
  edge(yard.x1, yard.z1, yard.x0, yard.z1);
  edge(yard.x0, yard.z1, yard.x0, yard.z0);
  for (const [x, z] of wallPts) {
    const along = Math.abs(z - yard.z0) < 0.01 || Math.abs(z - yard.z1) < 0.01;
    const gy = ground(x, z);
    const seg = new THREE.BoxGeometry(along ? 1.24 : 0.55, 1.3, along ? 0.55 : 1.24);
    seg.translate(x, gy + 0.1, z);
    stone.push(seg);
    snowCap(along ? 1.24 : 0.55, along ? 0.55 : 1.24, x, gy + 0.75, z, 0, 0.14);
  }
  // Gate piers with snow-capped balls.
  for (const s of [-1, 1]) {
    const x = s * 2.6;
    const gy = ground(x, yard.z0);
    box(stone, 0.8, 2.2, 0.8, x, gy + 0.6, yard.z0);
    snowCap(0.8, 0.8, x, gy + 1.7, yard.z0, 0, 0.12);
    const ball = new THREE.SphereGeometry(0.3, 12, 8);
    ball.translate(x, gy + 2.1, yard.z0);
    stone.push(ball);
    const sb = new THREE.SphereGeometry(0.31, 12, 6, 0, Math.PI * 2, 0, Math.PI * 0.35);
    sb.translate(x, gy + 2.12, yard.z0);
    snow.push(sb);
  }
  // Gravestones, a few leaning, each wearing a snow cap.
  for (let i = 0; i < 22; i++) {
    const side = i % 2 ? 1 : -1;
    const x = side * (6.8 + rnd() * 2.3);
    const z = -12 + rnd() * 26;
    if (Math.abs(x) < NW / 2 + 1.8) continue;
    const gy = ground(x, z);
    const h = 0.7 + rnd() * 0.5;
    const w = 0.45 + rnd() * 0.25;
    const lean = (rnd() - 0.5) * 0.16;
    const ry = side * Math.PI * 0.5 + (rnd() - 0.5) * 0.2;
    const parts: THREE.BufferGeometry[] = [];
    const slab = new THREE.BoxGeometry(w, h, 0.12);
    slab.translate(0, h / 2 - 0.15, 0);
    parts.push(slab);
    const cross = rnd() < 0.3;
    if (cross) {
      const arm = new THREE.BoxGeometry(w * 1.5, 0.12, 0.12);
      arm.translate(0, h * 0.72, 0);
      parts.push(arm);
    } else {
      const head = new THREE.CylinderGeometry(w / 2, w / 2, 0.12, 14, 1, false, -Math.PI / 2, Math.PI);
      head.rotateX(Math.PI / 2);
      head.translate(0, h - 0.15, 0);
      parts.push(head);
    }
    const m = new THREE.Matrix4().makeRotationY(ry).premultiply(new THREE.Matrix4().makeTranslation(x, gy, z));
    m.multiply(new THREE.Matrix4().makeRotationX(lean));
    for (const p of parts) stone.push(p.applyMatrix4(m));
    const sc = new RoundedBoxGeometry(cross ? w * 0.3 : w * 0.85, 0.08, 0.16, 2, 0.035);
    sc.translate(0, h - 0.15 + (cross ? 0 : w / 2) + 0.03, 0);
    snow.push(sc.applyMatrix4(m));
  }

  // --- Meshes -----------------------------------------------------------------
  const add = (parts: THREE.BufferGeometry[], mat: THREE.Material, shadow = true): void => {
    if (!parts.length) return;
    const mesh = new THREE.Mesh(merge(parts), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    group.add(mesh);
  };
  add([boxUV(merge(stone), 0.35)], mats.stone);
  add(slate, mats.slate);
  add(snow, mats.snow);
  add(deco, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  add(gold, new THREE.MeshStandardMaterial({ color: 0xd4a640, metalness: 1, roughness: 0.25, emissive: 0x2a1a00 }));
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.0, 2.1, 1.1) });
  add(glow, glowMat, false);
  add(dials, new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.86, 0.68) }), false);
  const glassMat = new THREE.MeshBasicMaterial({ map: stainedGlass(7, false), color: new THREE.Color(2.4, 2.0, 1.6) });
  add(sideGlass, glassMat, false);
  const roseMat = new THREE.MeshBasicMaterial({ map: stainedGlass(12, true), color: new THREE.Color(2.6, 2.2, 1.8) });
  add(roseGlass, roseMat, false);

  const baseGlass = glassMat.color.clone();
  const baseRose = roseMat.color.clone();
  const baseGlow = glowMat.color.clone();
  return {
    group,
    update(t: number, gain: number) {
      // Clock reads the loop's own time so the hands creep visibly.
      const minutes = t * 2;
      hands.forEach((h, i) => {
        h.rotation.z = i % 2 ? -(minutes / 60) * Math.PI * 2 : -(minutes / 720) * Math.PI * 2 - 1.2;
      });
      bellPivot.rotation.x = Math.sin(t * 1.7) * 0.35;
      clapper.position.z = Math.sin(t * 1.7 - 0.6) * 0.12;
      vane.rotation.y = 0.6 + Math.sin(t * 0.13) * 0.4 + Math.sin(t * 0.71) * 0.08;
      const g = 0.4 + 0.6 * gain;
      glassMat.color.copy(baseGlass).multiplyScalar(g);
      roseMat.color.copy(baseRose).multiplyScalar(g);
      glowMat.color.copy(baseGlow).multiplyScalar(g * (0.95 + 0.05 * Math.sin(t * 9)));
    },
  };
}
