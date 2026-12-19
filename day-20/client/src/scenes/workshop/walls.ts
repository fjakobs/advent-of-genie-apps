import * as THREE from 'three';
import { mulberry32, valueNoise2 } from '../../engine/noise';
import { boxUV, merge, tint } from '../shared';

/**
 * Relief for the workshop walls, so they stop reading as flat painted planes:
 * raised-panel oak wainscoting with skirting and a moulded chair rail below,
 * individually bevelled, colour-varied stone blocks above, and deep wooden
 * casements around the two windows.
 */

export interface WallReliefOptions {
  room: { hx: number; hz: number; h: number };
  wood: THREE.Material;
  stone: THREE.MeshStandardMaterial;
  /** Windows in the back wall (z = -hz): centre x, centre y, width, height. */
  windows: { x: number; y: number; w: number; h: number }[];
  /** Spans (along the wall's own u axis) kept clear, per wall index. */
  clear: { wall: number; u0: number; u1: number; v0: number; v1: number }[];
}

interface WallFrame {
  m: THREE.Matrix4;
  w: number;
}

const PANEL_TOP = 2.6;

export function createWallRelief(o: WallReliefOptions): THREE.Group {
  const { hx, hz, h } = o.room;
  const group = new THREE.Group();
  const rnd = mulberry32(2412);
  const frames: WallFrame[] = [
    { m: new THREE.Matrix4().makeTranslation(0, 0, -hz), w: hx * 2 },
    { m: new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, 0, hz), w: hx * 2 },
    { m: new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(-hx, 0, 0), w: hz * 2 },
    { m: new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(hx, 0, 0), w: hz * 2 },
  ];
  const holes = (wall: number): WallReliefOptions['clear'] => {
    const list = o.clear.filter((c) => c.wall === wall);
    if (wall === 0) for (const win of o.windows) list.push({ wall, u0: win.x - win.w / 2 - 0.35, u1: win.x + win.w / 2 + 0.35, v0: win.y - win.h / 2 - 0.35, v1: win.y + win.h / 2 + 0.35 });
    return list;
  };
  const blocked = (list: WallReliefOptions['clear'], u0: number, u1: number, v0: number, v1: number): boolean =>
    list.some((c) => u1 > c.u0 && u0 < c.u1 && v1 > c.v0 && v0 < c.v1);

  const wood: THREE.BufferGeometry[] = [];
  const stones: THREE.BufferGeometry[] = [];
  const box = (f: WallFrame, w: number, hh: number, d: number, u: number, v: number, col: number): void => {
    const g = new THREE.BoxGeometry(w, hh, d);
    g.translate(u, v, d / 2);
    wood.push(tint(g, col).applyMatrix4(f.m));
  };

  frames.forEach((f, wi) => {
    const clear = holes(wi);
    const half = f.w / 2;

    // --- Wainscoting -------------------------------------------------------
    const bays = Math.round(f.w / 1.35);
    const bw = f.w / bays;
    const oak = 0xd8a878;
    const dark = 0x7a5034;
    for (let b = 0; b < bays; b++) {
      const u0 = -half + b * bw;
      const uc = u0 + bw / 2;
      if (blocked(clear, u0, u0 + bw, 0, PANEL_TOP)) continue;
      // skirting, rails and the stile at the bay's left edge
      box(f, bw, 0.26, 0.06, uc, 0.13, dark);
      box(f, bw, 0.03, 0.075, uc, 0.27, dark);
      box(f, bw, 0.14, 0.035, uc, 0.36, oak);
      box(f, bw, 0.12, 0.035, uc, 1.36, oak);
      box(f, bw, 0.14, 0.035, uc, 2.36, oak);
      box(f, 0.13, 2.1, 0.03, u0 + 0.065, 1.36, oak);
      if (b === bays - 1) box(f, 0.13, 2.1, 0.03, u0 + bw - 0.065, 1.36, oak);
      // two raised fields per bay, each a stepped bevel
      for (const [v0, v1] of [
        [0.43, 1.3],
        [1.42, 2.29],
      ] satisfies [number, number][]) {
        const fw = bw - 0.13;
        const fh = v1 - v0;
        const vc = (v0 + v1) / 2;
        const shade = rnd() * 0.15;
        const col = new THREE.Color(oak).multiplyScalar(0.92 + shade).getHex();
        box(f, fw - 0.04, fh - 0.04, 0.012, uc, vc, dark);
        box(f, fw - 0.16, fh - 0.16, 0.05, uc, vc, col);
        box(f, fw - 0.3, fh - 0.3, 0.075, uc, vc, col);
      }
      // chair rail: cap, bead and cove
      box(f, bw, 0.09, 0.1, uc, PANEL_TOP - 0.04, dark);
      box(f, bw, 0.035, 0.12, uc, PANEL_TOP + 0.02, oak);
      box(f, bw, 0.05, 0.06, uc, PANEL_TOP - 0.12, oak);
    }

    // --- Stone blocks ------------------------------------------------------
    let v = PANEL_TOP + 0.06;
    let row = 0;
    while (v < h - 0.1) {
      const rh = Math.min(0.3 + rnd() * 0.14, h - v);
      let u = -half + (row % 2 === 0 ? 0 : -0.3 - rnd() * 0.2);
      while (u < half) {
        const sw = 0.5 + rnd() * 0.45;
        const a = Math.max(u, -half);
        const b = Math.min(u + sw, half);
        u += sw;
        if (b - a < 0.15 || blocked(clear, a, b, v, v + rh)) continue;
        stones.push(stone(a, b, v, v + rh, rnd, f.m));
      }
      v += rh;
      row++;
    }
  });

  // --- Window casements -------------------------------------------------------
  const back = frames[0];
  if (back) {
    const sill = 0x4a2c18;
    for (const win of o.windows) {
      const l = win.x - win.w / 2;
      const r = win.x + win.w / 2;
      const bot = win.y - win.h / 2;
      const top = win.y + win.h / 2;
      // deep stone reveal
      for (const [w, hh, u, vv] of [
        [0.3, win.h + 0.6, l - 0.15, win.y],
        [0.3, win.h + 0.6, r + 0.15, win.y],
        [win.w, 0.3, win.x, top + 0.15],
      ] satisfies [number, number, number, number][]) {
        const g = new THREE.BoxGeometry(w, hh, 0.32);
        g.translate(u, vv, 0.16);
        stones.push(tint(g, 0x8a8178).applyMatrix4(back.m));
      }
      // keystone
      const key = new THREE.BoxGeometry(0.34, 0.42, 0.36);
      key.translate(win.x, top + 0.2, 0.18);
      stones.push(tint(key, 0x9c9286).applyMatrix4(back.m));
      // casement frame, mullion, transom and glazing bars
      box(back, win.w + 0.1, 0.12, 0.12, win.x, top - 0.02, sill);
      box(back, win.w + 0.1, 0.12, 0.12, win.x, bot + 0.02, sill);
      box(back, 0.12, win.h, 0.12, l, win.y, sill);
      box(back, 0.12, win.h, 0.12, r, win.y, sill);
      box(back, 0.1, win.h, 0.1, win.x, win.y, sill);
      box(back, win.w, 0.1, 0.1, win.x, win.y + win.h * 0.18, sill);
      for (const fu of [0.25, 0.75]) box(back, 0.035, win.h, 0.05, l + win.w * fu, win.y, sill);
      for (const fv of [0.2, 0.42, 0.82]) box(back, win.w, 0.035, 0.05, win.x, bot + win.h * fv, sill);
      // deep sill board and its bracket
      box(back, win.w + 0.7, 0.1, 0.46, win.x, bot - 0.08, sill);
      box(back, win.w + 0.4, 0.14, 0.2, win.x, bot - 0.2, 0x3a2214);
    }
  }

  const woodMat = o.wood.clone();
  woodMat.vertexColors = true;
  const woodMesh = new THREE.Mesh(boxUV(merge(wood), 0.9), woodMat);
  woodMesh.receiveShadow = true;
  group.add(woodMesh);
  const stoneMat = o.stone.clone();
  stoneMat.vertexColors = true;
  stoneMat.color.set(0xffffff);
  stoneMat.map = null;
  stoneMat.bumpScale = 2;
  const stoneMesh = new THREE.Mesh(merge(stones), stoneMat);
  stoneMesh.receiveShadow = true;
  group.add(stoneMesh);
  return group;
}

/** A pillowed stone face: bevelled edges, a lumpy top and its own tint. */
function stone(u0: number, u1: number, v0: number, v1: number, rnd: () => number, m: THREE.Matrix4): THREE.BufferGeometry {
  const gap = 0.022;
  const w = u1 - u0 - gap * 2;
  const hh = v1 - v0 - gap * 2;
  const g = new THREE.PlaneGeometry(w, hh, 4, 3);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const bevel = 0.05 + rnd() * 0.03;
  const depth = 0.05 + rnd() * 0.05;
  const seed = rnd() * 100;
  const cu = (u0 + u1) / 2;
  const cv = (v0 + v1) / 2;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const edge = Math.min(w / 2 - Math.abs(x), hh / 2 - Math.abs(y));
    const inner = edge > 0.001;
    const lump = valueNoise2(x * 3 + seed, y * 3, 5) * 0.03;
    const z = inner ? depth + lump + 0.02 : 0.02;
    // pull interior vertices in a little so the edge reads as a chamfer
    const px = inner ? x * (1 - bevel / w) : x;
    const py = inner ? y * (1 - bevel / hh) : y;
    pos.setXYZ(i, px + cu, py + cv, z);
    uv.setXY(i, (px + cu) * 0.45, (py + cv) * 0.45);
  }
  g.computeVertexNormals();
  const n = rnd();
  const base = new THREE.Color(0x8c857c).lerp(new THREE.Color(n < 0.3 ? 0x5e5853 : n < 0.6 ? 0x9a8f80 : 0xb4aca0), 0.4 + rnd() * 0.6);
  return tint(g, base.getHex()).applyMatrix4(m);
}
