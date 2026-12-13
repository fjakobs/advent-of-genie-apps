// Procedural pixel-art sprites. Each structure is painted twice (lit and dark) so the renderer can
// cross-fade between them as power changes. Pure artwork: no simulation logic lives here.
import { col, GIFT_COLORS, type PaletteName } from './palette';
import { hash, isoX, isoY, makeCanvas, ctx2d, Px, pixelText, rng } from './iso';
import type { Structure, StructureKind } from './layout';

type S = (u: number, v: number, w: number, h: number) => string | null;
export type V3 = [number, number, number];

export interface StructureSprite {
  lit: HTMLCanvasElement;
  dark: HTMLCanvasElement;
  /** Canvas pixel that corresponds to the structure's footprint origin (x, y, 0). */
  ox: number;
  oy: number;
  anchors: Record<string, V3>;
  /** Window centres (local world coords) that emit glow when lit. */
  glows: V3[];
  /** Decorative string-light points (local world coords). */
  lights: V3[];
  alpha: Uint8ClampedArray;
}

// ---------- shaders ----------
const noisy = (name: PaletteName, f: number, amt = 0.1, seed = 1): S => (u, v) => col(name, f * (1 + (hash(u, v, seed) - 0.5) * amt));

const brick = (f: number): S => (u, v) => {
  const row = Math.floor(v / 3);
  const off = (row % 2) * 4;
  if (v % 3 === 0) return col('mortar', f * 0.78);
  if ((u + off) % 8 === 0) return col('mortar', f * 0.72);
  const k = hash(Math.floor((u + off) / 8), row, 3);
  return col(k < 0.25 ? 'brick-2' : k > 0.92 ? 'brick-3' : 'brick-1', f);
};

const corrugated = (name: PaletteName, f: number): S => (u, v) => col(name, f * (u % 3 === 0 ? 0.82 : u % 3 === 1 ? 1.04 : 1) * (v % 16 === 0 ? 0.9 : 1));

const planks = (name: PaletteName, f: number): S => (u, v) => {
  if (v % 4 === 0) return col(name, f * 0.72);
  return col(name, f * (1 + (hash(Math.floor((u + (Math.floor(v / 4) % 2) * 5) / 10), Math.floor(v / 4), 9) - 0.5) * 0.16));
};

const panels = (name: PaletteName, f: number): S => (u, v) => {
  if (v % 9 === 0 || u % 14 === 0) return col(name, f * 0.8);
  return col(name, f * (1 + (hash(u >> 2, v >> 2, 5) - 0.5) * 0.06));
};

const snowTop: S = (u, v) => {
  const k = hash(u >> 2, v >> 1, 11);
  return col(k > 0.9 ? 'snow-2' : 'snow-1');
};

/** Snow lying on the top edge of a wall, with irregular drips. */
const capped = (base: S, f: number): S => (u, v, w, h) => {
  const depth = 1 + (hash(u, 0, 21) < 0.35 ? 1 : 0) + (hash(u, 1, 22) < 0.12 ? 1 : 0);
  if (v >= h - depth) return col(v === h - 1 ? 'snow-hi' : 'snow-1', f);
  return base(u, v, w, h);
};

/** Snow drifts piled against the base of a wall. */
const drifted = (base: S, f: number): S => (u, v, w, h) => {
  const d = 1 + Math.round(Math.abs(Math.sin(u * 0.21) * 2 + Math.sin(u * 0.07 + 1)));
  if (v < d) return col(v === d - 1 ? 'snow-1' : 'snow-2', f);
  return base(u, v, w, h);
};

interface WinSpec {
  period: number;
  offset: number;
  ww: number;
  v0: number;
  vh: number;
  rows?: number;
  gap?: number;
  count?: number;
}

const windows = (base: S, spec: WinSpec, lit: boolean, glow?: (u: number, v: number) => void): S => {
  const rows = spec.rows ?? 1;
  return (u, v, w, h) => {
    const du = u - spec.offset;
    if (du >= 0) {
      const i = Math.floor(du / spec.period);
      const iu = du % spec.period;
      if ((spec.count === undefined || i < spec.count) && iu < spec.ww && du + spec.ww <= w) {
        for (let r = 0; r < rows; r++) {
          const vb = spec.v0 + r * (spec.vh + (spec.gap ?? 4));
          const iv = v - vb;
          if (iv >= 0 && iv < spec.vh) {
            if (glow && iu === Math.floor(spec.ww / 2) && iv === Math.floor(spec.vh / 2)) glow(u, v);
            if (iu === 0 || iu === spec.ww - 1 || iv === 0) return col('stone-4', 0.8);
            if (iv === spec.vh - 1) return col('snow-1');
            if (lit) {
              if (iu === Math.floor(spec.ww / 2) && spec.ww > 4) return col('win-warm');
              return col(iv >= spec.vh - 3 ? 'win-hot' : 'win-lit', 1 - (iv / spec.vh) * 0.12);
            }
            return col(iu + iv === spec.ww - 1 ? 'win-dark-2' : 'win-dark');
          }
        }
      }
    }
    return base(u, v, w, h);
  };
};

/** Small pixel bitmap: each char maps to a color (space = transparent). */
export function bitmap(g: CanvasRenderingContext2D, x: number, y: number, rows: string[], map: Record<string, string>, flip = false) {
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) {
      const ch = row[flip ? row.length - 1 - i : i];
      if (!ch || ch === ' ') continue;
      const c = map[ch];
      if (!c) continue;
      g.fillStyle = c;
      g.fillRect(Math.round(x) + i, Math.round(y) + j, 1, 1);
    }
  });
}

/** Text painted onto a Y-facing wall so it follows the 2:1 slope. */
function faceTextY(p: Px, Yc: number, X0: number, z: number, text: string, color: string) {
  const tmp = makeCanvas(text.length * 4, 5);
  const g = ctx2d(tmp);
  pixelText(g, text, 0, 0, color);
  const data = g.getImageData(0, 0, tmp.width, tmp.height).data;
  const x0 = p.sx(X0, Yc);
  for (let i = 0; i < tmp.width; i++) {
    for (let j = 0; j < 5; j++) {
      if ((data[(j * tmp.width + i) * 4 + 3] ?? 0) > 0) {
        const sx = x0 + i;
        const sy = p.oy + Math.round(16 * Yc) + Math.floor((sx - p.ox) / 2) - z + j;
        p.px(sx, sy, color);
      }
    }
  }
}
function faceTextX(p: Px, Xc: number, Y0: number, z: number, text: string, color: string) {
  const tmp = makeCanvas(text.length * 4, 5);
  const g = ctx2d(tmp);
  pixelText(g, text, 0, 0, color);
  const data = g.getImageData(0, 0, tmp.width, tmp.height).data;
  const x0 = p.sx(Xc, Y0);
  for (let i = 0; i < tmp.width; i++) {
    for (let j = 0; j < 5; j++) {
      if ((data[(j * tmp.width + i) * 4 + 3] ?? 0) > 0) {
        const sx = x0 + i;
        const sy = p.oy + Math.round(16 * Xc) - Math.ceil((sx - p.ox) / 2) - z + j;
        p.px(sx, sy, color);
      }
    }
  }
}

const roofSnow = (name: PaletteName, f: number): S => (u, v) => {
  if (v < 2) return col(name, f * 0.7);
  if (v < 4) return col((u >> 1) % 3 === 0 ? 'snow-1' : name, f);
  // subtle ridge lines every few rows instead of per-pixel speckle
  return col(v % 7 === 0 ? 'snow-2' : 'snow-1', f);
};

// ---------- building painters ----------
interface Ctx {
  p: Px;
  lit: boolean;
  anchors: Record<string, V3>;
  glows: V3[];
  lights: V3[];
  first: boolean;
}

function stack(c: Ctx, X: number, Y: number, s: number, h: number, name: string) {
  const { p } = c;
  const band = (base: S): S => (u, v, w, hh) => (v > h - 10 && v < h - 6) || (v > h - 26 && v < h - 23) ? col('white', 0.9) : base(u, v, w, hh);
  p.box(X, Y, 0, s, s, h, { left: band(brick(0.92)), right: band(brick(0.7)), top: col('black'), rim: col('stone-3') });
  c.anchors[name] = [X + s / 2, Y + s / 2, h + 2];
}

function paintFactory(c: Ctx) {
  const { p, lit } = c;
  stack(c, 0.6, 0.8, 0.75, 96, 'smoke1');
  stack(c, 2.2, 0.5, 0.7, 84, 'smoke2');
  const H = 36;
  const winRow: WinSpec = { period: 14, offset: 5, ww: 8, v0: 8, vh: 9, rows: 2, gap: 5 };
  p.box(0, 0, 0, 5.4, 6, H, {
    left: drifted(capped(windows(brick(0.95), winRow, lit), 0.95), 0.95),
    right: drifted(capped(windows(brick(0.72), { ...winRow, offset: 6 }, lit), 0.75), 0.75),
    top: snowTop,
  });
  // double gable roof with snow
  p.gableX(0, 0, H, 5.4, 3, 14, { slope: roofSnow('roof-2', 0.95), gable: brick(0.72), eave: col('snow-hi') });
  p.gableX(0, 3, H, 5.4, 3, 14, { slope: roofSnow('roof-2', 0.95), gable: windows(brick(0.72), { period: 40, offset: 19, ww: 7, v0: 3, vh: 6 }, lit), eave: col('snow-hi'), ridge: col('snow-hi') });
  // main door
  p.faceY(6, 1.5, 3.1, 0, 20, (u, v, w) => {
    if (u === 0 || u === w - 1 || v === 19) return col('stone-3');
    if (lit) return v < 6 && (u % 6 === 2) ? col('metal-3') : col(v > 14 ? 'win-hot' : 'win-lit', 0.92 - v * 0.005);
    return col('win-dark', 1 + (u % 4 === 0 ? 0.2 : 0));
  });
  faceTextY(p, 6, 0.55, 30, 'TOY FACTORY', col('gold'));
  // annex with rooftop units
  const ann: WinSpec = { period: 10, offset: 3, ww: 6, v0: 9, vh: 7 };
  p.box(5.4, 0.7, 0, 1.6, 4.6, 24, {
    left: drifted(capped(corrugated('teal-2', 0.95), 0.95), 0.95),
    right: drifted(capped(windows(corrugated('teal-2', 0.72), ann, lit), 0.75), 0.75),
    top: snowTop,
  });
  p.box(5.7, 1.2, 24, 0.6, 0.7, 7, { left: col('metal-2'), right: col('metal-3'), top: col('snow-1') });
  p.box(5.7, 2.6, 24, 0.8, 0.6, 5, { left: col('metal-2'), right: col('metal-3'), top: col('snow-1') });
  // belt port toward the wrapping center
  p.faceX(7, 3.8, 4.7, 8, 17, (u, v, w) => (u === 0 || u === w - 1 || v === 8 ? col('metal-3') : col(lit ? 'win-warm' : 'win-dark', 0.7)));
  c.anchors.gear = [7, 2.2, 15];
  c.anchors.piston = [5.95, 3.6, 24];
  c.anchors.tag = [3, 3, 64];
  c.glows.push([2.3, 6, 10], [0.9, 6, 14], [3.6, 6, 14], [5.4, 2, 14], [5.4, 4.6, 14], [7, 3, 12]);
  for (let i = 0; i <= 10; i++) c.lights.push([i * 0.54, 6, H - 1]);
  for (let i = 0; i <= 8; i++) c.lights.push([5.4 + 0.2 * (i % 2), 6 - i * 0.66, H - 1]);
}

function paintWrapping(c: Ctx) {
  const { p, lit } = c;
  const H = 30;
  const ribbon = (base: S): S => (u, v, w, h) => {
    const mid = Math.floor(w / 2);
    if (Math.abs(u - mid) <= 3) return col(Math.abs(u - mid) === 3 ? 'red-dark' : 'lava', 0.9 + (u === mid - 1 ? 0.12 : 0));
    return base(u, v, w, h);
  };
  const win: WinSpec = { period: 11, offset: 4, ww: 6, v0: 7, vh: 7, rows: 2, gap: 4 };
  const dots = (name: PaletteName, f: number): S => (u, v) => ((u + (v >> 2) * 3) % 9 === 0 && v % 4 === 1 ? col('gold', f) : noisy(name, f, 0.05)(u, v, 0, 0));
  p.box(0.4, 0.4, 0, 4.2, 4.2, H, {
    left: drifted(capped(ribbon(windows(dots('teal-1', 0.95), win, lit)), 0.95), 0.95),
    right: drifted(capped(ribbon(windows(dots('teal-1', 0.72), win, lit)), 0.75), 0.75),
    top: snowTop,
  });
  p.top(2.25, 2.75, 0.4, 4.6, H, col('lava', 1.05));
  p.top(0.4, 4.6, 2.25, 2.75, H, col('lava', 1.05));
  // bow on the roof
  const bx = p.sx(2.5, 2.5);
  const by = p.sy(2.5, 2.5, H);
  bitmap(p.g, bx - 11, by - 14, [
    '  rrrr       rrrr  ',
    ' rRRRRr     rRRRRr ',
    'rRRrrRRr   rRRrrRRr',
    'rRr  rRRr rRRr  rRr',
    'rRr   rRRgRRr   rRr',
    ' rRr  rRgGgRr  rRr ',
    '  rRRRRgGGGgRRRRr  ',
    '   rrrrrgGgrrrrr   ',
    '      rRr rRr      ',
    '     rRr   rRr     ',
    '    rRr     rRr    ',
    '    rr       rr    ',
  ], { r: col('red-dark'), R: col('lava'), g: col('gold-dark'), G: col('gold') });
  faceTextY(p, 4.6, 0.75, 41 - 16, 'WRAP', col('white'));
  // ribbon machine hut
  p.box(0.6, 4.62, 0, 1.2, 0.3, 10, { left: col('metal-2'), right: col('metal-3'), top: col('snow-1') });
  c.anchors.roll = [3.6, 4.9, 6];
  c.anchors.bow = [2.5, 2.5, H + 12];
  c.anchors.tag = [2.5, 2.5, 60];
  c.glows.push([1.2, 4.6, 10], [3.8, 4.6, 10], [1.2, 4.6, 20], [3.8, 4.6, 20], [4.6, 1.2, 15], [4.6, 3.8, 15]);
  for (let i = 0; i <= 9; i++) c.lights.push([0.4 + i * 0.466, 4.6, H - 1]);
  for (let i = 0; i <= 9; i++) c.lights.push([4.6, 4.6 - i * 0.466, H - 1]);
}

function paintWarehouse(c: Ctx) {
  const { p, lit } = c;
  const H = 28;
  const door = (X0: number, X1: number) =>
    p.faceY(5, X0, X1, 0, 16, (u, v, w) => {
      if (u === 0 || u === w - 1 || v === 15) return col('gold-dark');
      if (v === 14 && u % 4 === 0) return col('gold');
      if (!lit) return col('win-dark', v % 3 === 0 ? 1.15 : 1);
      if (v < 7 && u > 3 && u < w - 4 && (u >> 2) % 2 === 0) return col('wood-2', 0.9);
      return col(v > 11 ? 'win-hot' : 'win-lit', 0.95);
    });
  const win: WinSpec = { period: 9, offset: 3, ww: 5, v0: 19, vh: 5 };
  p.box(0, 0, 0, 8, 5, H, {
    left: drifted(capped(windows(corrugated('roof-1', 1.05), win, lit), 0.95), 0.95),
    right: drifted(capped(windows(corrugated('roof-1', 0.78), { period: 12, offset: 8, ww: 6, v0: 9, vh: 8 }, lit), 0.75), 0.75),
    top: snowTop,
  });
  p.gableX(0, 0, H, 8, 5, 16, { slope: roofSnow('roof-3', 1), gable: planks('wood-2', 0.75), eave: col('snow-hi'), ridge: col('snow-hi') });
  door(2.0, 3.2);
  door(5.0, 6.2);
  door(7.0, 7.7);
  faceTextY(p, 5, 2.3, 24, '1', col('gold'));
  faceTextY(p, 5, 5.3, 24, '2', col('gold'));
  // canopy over the docks
  p.box(1.6, 5.0, 17, 5.4, 0.5, 2, { left: col('stone-3'), right: col('stone-4'), top: col('snow-hi') });
  faceTextX(p, 8, 3.4, 37, 'NPDC', col('gold'));
  c.anchors.tag = [4, 2.5, 58];
  c.anchors.beacon = [8, 0.2, 30];
  c.glows.push([2.6, 5, 8], [5.6, 5, 8], [7.3, 5, 8], [8, 1.5, 13], [8, 3.5, 13]);
  for (let i = 0; i <= 14; i++) c.lights.push([i * 0.57, 5, H - 1]);
}

function paintTerminal(c: Ctx) {
  const { p, lit } = c;
  const H = 30;
  const base = (f: number): S => (u, v) => {
    if (v < 6) return col('red', f * (v === 5 ? 1.2 : 1));
    if (v > H - 4) return col('gold', f * 0.95);
    return col('cream-1', f * (1 + (hash(u >> 1, v >> 1, 4) - 0.5) * 0.04));
  };
  const win: WinSpec = { period: 8, offset: 3, ww: 4, v0: 17, vh: 6 };
  p.box(0, 0, 0, 6, 5, H, {
    left: drifted(capped(windows(base(0.95), win, lit), 0.95), 0.95),
    right: drifted(capped(windows(base(0.72), { ...win, offset: 5 }, lit), 0.75), 0.75),
    top: snowTop,
  });
  p.gableX(0, 0, H, 6, 5, 18, { slope: roofSnow('red-dark', 1.1), gable: (u, v) => col(u % 8 < 4 ? 'red' : 'cream-1', 0.75 + v * 0.002), eave: col('snow-hi'), ridge: col('snow-hi') });
  // hangar door
  p.faceY(5, 1.2, 4.4, 0, 18, (u, v, w) => {
    if (u === 0 || u === w - 1 || v === 17) return col('gold-dark');
    if (!lit) return col('win-dark', v % 4 === 0 ? 1.2 : 1);
    return col(v > 12 ? 'win-hot' : 'win-lit', 0.9);
  });
  faceTextX(p, 6, 3.6, 40, 'SLEIGH', col('gold'));
  c.anchors.board = [2.8, 5, 27];
  c.anchors.tag = [3, 2.5, 60];
  c.glows.push([2.8, 5, 9], [0.6, 5, 20], [5.4, 5, 20], [6, 1.2, 20], [6, 3.8, 20]);
  for (let i = 0; i <= 10; i++) c.lights.push([i * 0.6, 5, H - 1]);
}

function paintTower(c: Ctx) {
  const { p, lit } = c;
  p.box(0.2, 0.2, 0, 0.9, 0.9, 58, { left: panels('stone-1', 0.95), right: panels('stone-1', 0.72), top: col('stone-3') });
  const glass = (f: number): S => (u, v, w) => (u === 0 || u === w - 1 || v === 0 ? col('stone-4') : lit ? col(v > 6 ? 'win-hot' : 'win-lit', f) : col('win-dark', f + 0.2));
  p.box(0, 0, 58, 1.3, 1.3, 11, { left: glass(1), right: glass(0.9), top: col('stone-3') });
  p.box(-0.1, -0.1, 69, 1.5, 1.5, 3, { left: col('red'), right: col('red-dark'), top: col('snow-hi') });
  c.anchors.beacon = [0.65, 0.65, 76];
  c.glows.push([0.65, 1.3, 63], [1.3, 0.65, 63]);
}

function paintEnergyHall(c: Ctx) {
  const { p, lit } = c;
  const H = 26;
  const hazard = (base: S): S => (u, v, w, h) => (v < 4 ? col(((u + v) >> 2) % 2 ? 'gold' : 'black', 0.85) : base(u, v, w, h));
  const vents = (base: S): S => (u, v, w, h) => (v > 9 && v < 15 && u % 20 > 13 && u % 20 < 19 ? col(v % 2 ? 'stone-4' : 'metal-3') : base(u, v, w, h));
  const win: WinSpec = { period: 10, offset: 4, ww: 6, v0: 17, vh: 5 };
  p.box(0, 0, 0, 6, 4, H, {
    left: capped(hazard(vents(windows(panels('stone-2', 1), win, lit))), 0.95),
    right: capped(hazard(vents(windows(panels('stone-2', 0.75), win, lit))), 0.75),
    top: snowTop,
  });
  p.box(0.6, 0.6, H, 0.6, 0.6, 16, { left: col('metal-2'), right: col('metal-3'), top: col('black') });
  p.box(1.6, 0.5, H, 0.6, 0.6, 12, { left: col('metal-2'), right: col('metal-3'), top: col('black') });
  p.box(3.2, 1.2, H, 2, 1.6, 4, { left: col('metal-3'), right: col('metal-4'), top: col('snow-1') });
  faceTextY(p, 4, 0.8, 9, 'ENERGY', col('gold'));
  // lightning bolt on the right face
  const bx = p.sx(6, 2.6);
  const by = p.sy(6, 2.6, 22);
  bitmap(p.g, bx, by, ['  GG', ' GG ', 'GGGG', ' GG ', 'GG  ', 'G   '], { G: col('gold') });
  c.anchors.smoke1 = [0.9, 0.9, H + 17];
  c.anchors.smoke2 = [1.9, 0.8, H + 13];
  c.anchors.tag = [3, 2, 54];
  c.glows.push([1.5, 4, 19], [3.5, 4, 19], [6, 1.5, 19], [6, 3, 19]);
}

function paintGenerator(c: Ctx) {
  const { p } = c;
  const grille = (f: number): S => (u, v) => (v > 3 && v < 12 && u % 3 === 1 ? col('metal-4', f) : col('metal-2', f * (v === 13 ? 1.15 : 1)));
  p.box(0.1, 0.1, 0, 1.4, 1.4, 16, { left: capped(grille(1), 1), right: capped(grille(0.75), 0.75), top: col('metal-3') });
  p.box(0.25, 0.25, 16, 0.3, 0.3, 11, { left: col('metal-3'), right: col('metal-4'), top: col('black') });
  c.anchors.fan = [0.9, 0.9, 16];
  c.anchors.lamp = [1.5, 0.8, 12];
  c.anchors.smoke = [0.4, 0.4, 28];
}

function paintBackupGen(c: Ctx) {
  const { p } = c;
  const ribs = (f: number): S => (u, v) => col('red-dark', f * (u % 4 === 0 ? 0.75 : 1) * (v > 11 ? 1.1 : 1));
  p.box(0, 0, 0, 2.4, 1.2, 14, { left: capped(ribs(1), 1), right: capped(ribs(0.75), 0.75), top: col('snow-1') });
  faceTextY(p, 1.2, 0.9, 9, 'B', col('gold'));
  p.box(1.9, 0.3, 14, 0.25, 0.25, 8, { left: col('metal-3'), right: col('metal-4'), top: col('black') });
  c.anchors.lamp = [2.4, 0.6, 11];
  c.anchors.smoke = [2.0, 0.4, 23];
}

function paintBattery(c: Ctx) {
  const { p } = c;
  for (let i = 0; i < 4; i++) {
    p.box(i * 0.9 + 0.05, 0.05, 0, 0.8, 1.0, 15, {
      left: capped((u, v) => (u === 1 || v === 1 ? col('teal-3') : col('teal-2', 1)), 1),
      right: capped(noisy('teal-3', 0.9, 0.05), 0.8),
      top: col('snow-1'),
    });
    c.anchors[`cell${i}`] = [i * 0.9 + 0.45, 1.05, 4];
  }
}

function paintTransformer(c: Ctx) {
  const { p } = c;
  p.box(0, 0, 0, 1.4, 1.4, 5, { left: col('stone-2'), right: col('stone-3'), top: col('snow-1') });
  p.box(0.3, 0.3, 5, 0.8, 0.8, 12, { left: (u) => col('metal-2', u % 2 ? 1 : 0.85), right: (u) => col('metal-3', u % 2 ? 1 : 0.85), top: col('metal-3') });
  for (const [x, y] of [[0.45, 0.45], [0.7, 0.7], [0.95, 0.95]] as const) {
    const sx = p.sx(x, y);
    const sy = p.sy(x, y, 17);
    p.rect(sx, sy - 7, 1, 7, col('metal-1'));
    p.rect(sx - 1, sy - 3, 3, 1, col('blue'));
    p.rect(sx - 1, sy - 6, 3, 1, col('blue'));
  }
  c.anchors.spark = [0.7, 0.7, 22];
}

function paintTurbine(c: Ctx) {
  const { p } = c;
  const sx = p.sx(0.3, 0.3);
  const sy = p.sy(0.3, 0.3, 0);
  for (let z = 0; z < 96; z++) {
    const w = z < 30 ? 3 : 2;
    p.rect(sx - 1, sy - z, w, 1, col('metal-1', z % 7 === 0 ? 0.9 : 1));
  }
  p.rect(sx - 3, sy - 1, 7, 2, col('stone-3'));
  p.box(0.1, 0.15, 96, 0.5, 0.3, 5, { left: col('metal-1'), right: col('metal-2'), top: col('snow-hi') });
  c.anchors.hub = [0.35, 0.45, 99];
}

function paintCottage(c: Ctx, variant: number) {
  const { p, lit } = c;
  const woods: PaletteName[] = ['wood-2', 'berry', 'teal-2'];
  const wood = woods[variant % 3] ?? 'wood-2';
  const win: WinSpec = { period: 12, offset: 4, ww: 5, v0: 5, vh: 5, count: 2 };
  p.box(0.2, 0.2, 0, 1.6, 1.6, 13, {
    left: drifted(windows(planks(wood, 0.95), { ...win, offset: 3 }, lit), 0.95),
    right: drifted(windows(planks(wood, 0.72), win, lit), 0.75),
    top: snowTop,
  });
  p.box(1.15, 0.5, 17, 0.3, 0.3, 10, { left: brick(0.9), right: brick(0.7), top: col('black') });
  p.gableX(0.05, 0.05, 13, 1.9, 1.9, 10, { slope: roofSnow('roof-2', 0.9), gable: planks(wood, 0.7), eave: col('snow-hi'), ridge: col('snow-hi') });
  // door with wreath
  p.faceY(1.8, 1.2, 1.5, 0, 8, (u, v, w) => (u === 0 || u === w - 1 ? col('wood-3') : lit && v < 6 ? col('win-warm', 0.8) : col('wood-3', 0.8)));
  const dx = p.sx(1.35, 1.8);
  const dy = p.sy(1.35, 1.8, 11);
  bitmap(p.g, dx - 2, dy, [' GG ', 'G  G', 'G  G', ' GR '], { G: col('pine-1'), R: col('red') });
  c.anchors.smoke = [1.3, 0.65, 28];
  c.glows.push([0.7, 1.8, 7], [1.8, 0.9, 7]);
  for (let i = 0; i <= 5; i++) c.lights.push([0.05 + i * 0.38, 1.95, 13]);
}

function paintCanteen(c: Ctx) {
  const { p, lit } = c;
  const win: WinSpec = { period: 10, offset: 3, ww: 6, v0: 4, vh: 7 };
  p.box(0.2, 0.2, 0, 2.6, 1.8, 15, {
    left: drifted(capped(windows(noisy('cream-1', 0.95, 0.05), win, lit), 0.95), 0.95),
    right: drifted(capped(windows(noisy('cream-1', 0.72, 0.05), { ...win, offset: 4 }, lit), 0.75), 0.75),
    top: snowTop,
  });
  p.gableX(0.05, 0.05, 15, 2.9, 2.1, 12, { slope: roofSnow('red-dark', 1.1), gable: noisy('cream-2', 0.7, 0.05), eave: col('snow-hi'), ridge: col('snow-hi') });
  p.box(0.6, 0.5, 20, 0.35, 0.35, 10, { left: brick(0.9), right: brick(0.7), top: col('black') });
  // mug sign
  const mx = p.sx(2.9, 1.3);
  const my = p.sy(2.9, 1.3, 25);
  bitmap(p.g, mx - 1, my, [' w w ', 'wWWWw', 'WCCCWw', 'WCCCW w', 'WCCCWw', ' WWW '], { w: col('smoke-1'), W: col('white'), C: col('wood-3') });
  faceTextY(p, 2, 0.6, 14, 'COCOA', col('red-dark'));
  c.anchors.smoke = [0.78, 0.68, 32];
  c.glows.push([0.8, 2, 7], [1.6, 2, 7], [2.4, 2, 7], [2.8, 1.1, 7]);
  for (let i = 0; i <= 7; i++) c.lights.push([0.05 + i * 0.41, 2.15, 15]);
}

function pineInto(g: CanvasRenderingContext2D, cx: number, by: number, height: number, width: number, seed: number) {
  const r = rng(seed);
  const tiers = Math.max(3, Math.round(height / 9));
  g.fillStyle = col('trunk');
  g.fillRect(cx - 1, by - 4, 3, 4);
  for (let t = 0; t < tiers; t++) {
    const top = by - 3 - height + (t * height) / tiers;
    const bottom = by - 3 - height + ((t + 1) * height) / tiers + 3;
    const halfMax = (width / 2) * (0.45 + (0.55 * (t + 1)) / tiers);
    for (let y = Math.floor(top); y < bottom; y++) {
      const k = (y - top) / (bottom - top);
      const half = Math.max(1, Math.round(halfMax * k));
      for (let x = -half; x <= half; x++) {
        const edge = y === Math.floor(bottom) - 1 || Math.abs(x) === half;
        let name: PaletteName = x < -half * 0.3 ? 'pine-1' : x > half * 0.4 ? 'pine-3' : 'pine-2';
        if (edge) name = 'pine-4';
        if (k < 0.45 && Math.abs(x) <= half - (k < 0.2 ? 0 : 1) && r() < 0.8 - k) name = x > half * 0.4 ? 'snow-2' : 'snow-1';
        else if (y >= bottom - 2 && r() < 0.5 && !edge) name = 'snow-1';
        g.fillStyle = col(name);
        g.fillRect(cx + x, y, 1, 1);
      }
    }
  }
}

function paintGiantTree(c: Ctx) {
  const { p } = c;
  const cx = p.sx(0.8, 0.8);
  const by = p.sy(0.8, 0.8, 0);
  pineInto(p.g, cx, by, 84, 40, 77);
  bitmap(p.g, cx - 3, by - 93, ['   G   ', '  GGG  ', 'GGGHGGG', ' GGHGG ', '  GGG  ', ' G   G '], { G: col('gold'), H: col('win-hot') });
  const r = rng(91);
  for (let i = 0; i < 46; i++) {
    const k = 0.1 + r() * 0.88;
    const z = 6 + (1 - k) * 78;
    const spread = k * 0.55;
    const t = (r() - 0.5) * 2 * spread;
    c.lights.push([0.8 + t, 0.8 - t, z]);
  }
  c.anchors.star = [0.8, 0.8, 90];
}

function paintPoleMarker(c: Ctx) {
  const { p } = c;
  p.box(0, 0, 0, 0.3, 0.3, 40, { left: (_u, v) => col(((v >> 2) % 2) ? 'red' : 'white', 0.95), right: (_u, v) => col(((v + 2) >> 2) % 2 ? 'red' : 'white', 0.75), top: col('white') });
  const bx = p.sx(0.15, 0.15);
  const by = p.sy(0.15, 0.15, 46);
  bitmap(p.g, bx - 3, by, [' GGG ', 'GHGGG', 'GGGGg', ' GGg '], { G: col('gold'), H: col('win-hot'), g: col('gold-dark') });
  c.anchors.top = [0.15, 0.15, 44];
}

const PAINTERS: Record<StructureKind, (c: Ctx, s: Structure) => void> = {
  factory: (c) => paintFactory(c),
  wrapping: (c) => paintWrapping(c),
  warehouse: (c) => paintWarehouse(c),
  terminal: (c) => paintTerminal(c),
  'energy-hall': (c) => paintEnergyHall(c),
  generator: (c) => paintGenerator(c),
  'backup-gen': (c) => paintBackupGen(c),
  battery: (c) => paintBattery(c),
  transformer: (c) => paintTransformer(c),
  turbine: (c) => paintTurbine(c),
  cottage: (c, s) => paintCottage(c, s.variant ?? 0),
  canteen: (c) => paintCanteen(c),
  'giant-tree': (c) => paintGiantTree(c),
  'pole-marker': (c) => paintPoleMarker(c),
  tower: (c) => paintTower(c),
};

const MAX_H: Partial<Record<StructureKind, number>> = { factory: 110, turbine: 110, tower: 84, 'giant-tree': 100, wrapping: 60, terminal: 56, warehouse: 50, 'energy-hall': 48 };

export function buildStructureSprite(s: Structure): StructureSprite {
  const m = 6;
  const maxH = MAX_H[s.kind] ?? 40;
  const w = Math.ceil((s.w + s.d) * 16) + m * 2;
  const h = Math.ceil((s.w + s.d) * 8) + maxH + m;
  const ox = Math.round(s.d * 16) + m;
  const oy = maxH;
  const make = (lit: boolean) => {
    const p = new Px(w, h, ox, oy);
    const c: Ctx = { p, lit, anchors: {}, glows: [], lights: [], first: lit };
    PAINTERS[s.kind](c, s);
    return c;
  };
  const lit = make(true);
  const dark = make(false);
  const alpha = lit.p.g.getImageData(0, 0, w, h).data;
  return { lit: lit.p.c, dark: dark.p.c, ox, oy, anchors: lit.anchors, glows: lit.glows, lights: lit.lights, alpha };
}

// ---------- small sprites ----------
export interface SmallSprite {
  c: HTMLCanvasElement;
  ax: number;
  ay: number;
}

export function pineSprite(size: number, seed: number): SmallSprite {
  const heights = [20, 28, 40];
  const widths = [12, 16, 22];
  const hh = heights[size] ?? 28;
  const ww = widths[size] ?? 16;
  const c = makeCanvas(ww + 4, hh + 10);
  const g = ctx2d(c);
  // shadow ellipse on snow
  g.fillStyle = col('snow-4', 1, 0.6);
  for (let x = -ww / 2; x <= ww / 2; x++) g.fillRect(Math.round(c.width / 2 + x + 2), hh + 7, 1, 1);
  pineInto(g, Math.floor(c.width / 2), hh + 8, hh, ww, seed);
  return { c, ax: Math.floor(c.width / 2), ay: hh + 8 };
}

export function lampSprite(): SmallSprite {
  const c = makeCanvas(7, 24);
  const g = ctx2d(c);
  g.fillStyle = col('black');
  g.fillRect(3, 6, 1, 17);
  g.fillRect(2, 22, 3, 2);
  bitmap(g, 1, 1, [' sss ', 'sMMMs', ' MHM ', ' MHM ', ' MMM '], { s: col('snow-hi'), M: col('black'), H: col('win-dark') });
  return { c, ax: 3, ay: 23 };
}

/** Lamp head drawn over the base sprite when lit. */
export function lampHeadLit(): SmallSprite {
  const c = makeCanvas(7, 24);
  const g = ctx2d(c);
  bitmap(g, 1, 1, ['     ', '     ', ' WHW ', ' WHW ', '     '], { W: col('win-lit'), H: col('win-hot') });
  return { c, ax: 3, ay: 23 };
}

export function giftBoxSprite(color: PaletteName): SmallSprite {
  const p = new Px(13, 13, 6, 7);
  const ribbon: PaletteName = color === 'gold' || color === 'white' ? 'red' : color === 'lava' ? 'gold' : 'white';
  p.box(0, 0, 0, 0.36, 0.36, 6, {
    left: (u, _v, w) => (u === Math.floor(w / 2) ? col(ribbon, 0.95) : col(color, 0.95)),
    right: (u, _v, w) => (u === Math.floor(w / 2) ? col(ribbon, 0.75) : col(color, 0.72)),
    top: col(color, 1.15),
  });
  p.top(0.15, 0.21, 0, 0.36, 6, col(ribbon, 1.1));
  p.top(0, 0.36, 0.15, 0.21, 6, col(ribbon, 1.1));
  return { c: p.c, ax: 6, ay: 7 };
}
export const giftSprites = () => GIFT_COLORS.map(giftBoxSprite);

export function crateSprite(): SmallSprite {
  const p = new Px(20, 20, 9, 10);
  p.box(0, 0, 0, 0.55, 0.55, 9, { left: planks('wood-1', 0.95), right: planks('wood-1', 0.72), top: col('snow-1') });
  return { c: p.c, ax: 9, ay: 10 };
}

/** Cargo sled: dir 'x' moves along X (screen down-right/up-left), 'y' along Y. load 0..3 crates. */
export function sledSprite(dir: 'x' | 'y', load: number): SmallSprite {
  const p = new Px(40, 34, 20, 22);
  const a = dir === 'x' ? 1.0 : 0.55;
  const b = dir === 'x' ? 0.55 : 1.0;
  const X = -a / 2;
  const Y = -b / 2;
  // runners
  p.box(X, Y, 0, a, b, 2, { left: col('metal-1'), right: col('metal-2'), top: col('metal-2') });
  p.box(X + 0.05, Y + 0.05, 2, a - 0.1, b - 0.1, 5, { left: col('red', 0.95), right: col('red-dark', 0.9), top: col('wood-2'), rim: col('gold') });
  const colors: PaletteName[] = ['gold', 'green', 'blue'];
  for (let i = 0; i < load; i++) {
    const t = (i - (load - 1) / 2) * 0.28;
    const cx = dir === 'x' ? t : 0;
    const cy = dir === 'y' ? t : 0;
    const cc = colors[i % 3] ?? 'gold';
    p.box(cx - 0.13, cy - 0.13, 7, 0.26, 0.26, 6, { left: col(cc, 0.95), right: col(cc, 0.72), top: col(cc, 1.15) });
  }
  // elf driver at the front
  const fx = dir === 'x' ? a / 2 - 0.12 : 0;
  const fy = dir === 'y' ? b / 2 - 0.12 : 0;
  const sx = p.sx(fx, fy);
  const sy = p.sy(fx, fy, 7);
  bitmap(p.g, sx - 2, sy - 7, [' R ', 'RRR', 'SSS', 'GGG', 'GGG'], { R: col('red'), S: col('skin'), G: col('green') });
  return { c: p.c, ax: 20, ay: 22 };
}

export function elfFrames(): SmallSprite[] {
  const map = { R: col('red'), W: col('white'), S: col('skin'), G: col('green'), g: col('pine-2'), B: col('black'), Y: col('gold') };
  const frames = [
    ['  W  ', ' RR  ', ' RRR ', ' SSS ', 'GGYGG', ' GGG ', ' B B ', ' B B '],
    ['  W  ', ' RR  ', ' RRR ', ' SSS ', 'GGYGG', ' GGG ', ' B B ', 'B   B'],
  ];
  return frames.map((rows) => {
    const c = makeCanvas(5, 8);
    bitmap(ctx2d(c), 0, 0, rows, map);
    return { c, ax: 2, ay: 8 };
  });
}

export function reindeerFrames(rudolph: boolean): SmallSprite[] {
  const map: Record<string, string> = { A: col('wood-3'), B: col('wood-2'), b: col('wood-1'), W: col('cream-1'), K: col('black'), N: rudolph ? col('red') : col('black'), H: col('gold') };
  const frames = [
    ['   A A    ', '    AA    ', '   BBN    ', '  BBK     ', ' bBBBBBB  ', ' WBBBBBB  ', '  B    B  ', '  B    B  '],
    ['   A A    ', '    AA    ', '   BBN    ', '  BBK     ', ' bBBBBBB  ', ' WBBBBBB  ', ' B  B  B  ', 'B      B  '],
  ];
  return frames.map((rows) => {
    const c = makeCanvas(10, 8);
    bitmap(ctx2d(c), 0, 0, rows, map, true);
    return { c, ax: 5, ay: 8 };
  });
}

export function sleighSprite(): SmallSprite {
  const c = makeCanvas(30, 22);
  const g = ctx2d(c);
  bitmap(g, 0, 0, [
    '                              ',
    '        WW                    ',
    '       WRRW                   ',
    '       RRRR                   ',
    '       SSSW                   ',
    '      WWWWWR                  ',
    '  RR  RRRRRR                  ',
    ' RRRRRRRRRRRRRRRRRRRRRR   GG  ',
    ' RHHHHHHHHHHHHHHHHHHHHRR GGG  ',
    ' RRRRRRRRRRRRRRRRRRRRRRRRGG   ',
    ' rRRRRRRRRRRRRRRRRRRRRRRRG    ',
    '  rRRRRRRRRRRRRRRRRRRRRRR     ',
    '   rrrrrrrrrrrrrrrrrrrrr      ',
    '    G     G        G     G    ',
    '    G     G        G     G    ',
    ' GGGGGGGGGGGGGGGGGGGGGGGGGGG  ',
    '  GGGGGGGGGGGGGGGGGGGGGGGGG GG',
    '                           GG ',
  ], { R: col('red'), r: col('red-dark'), H: col('gold'), G: col('gold'), W: col('white'), S: col('skin') });
  return { c, ax: 14, ay: 17 };
}

export function snowmanSprite(): SmallSprite {
  const c = makeCanvas(9, 16);
  bitmap(ctx2d(c), 0, 0, [
    '   KKK   ', '   KKK   ', '  KKKKK  ', '  WWWWW  ', '  WKWKW  ', '  WWOWW  ', '  RRRRR  ', ' WWWWWWW ',
    'WWWKWWWWs', 'WWWWWWWWs', ' WWKWWWs ', 'WWWWWWWWs', 'WWWWWWWWs', 'WWWWWWWss', ' WWWWWss ', '  sssss  ',
  ], { K: col('black'), W: col('snow-hi'), s: col('snow-2'), O: col('lava'), R: col('red') });
  return { c, ax: 4, ay: 15 };
}

export function candySprite(): SmallSprite {
  const c = makeCanvas(5, 14);
  bitmap(ctx2d(c), 0, 0, [' RWR ', 'W   R', 'R   W', '    R', '    W', '    R', '    W', '    R', '    W', '    R', '    W', '    R', '    W', '   ss'], { R: col('red'), W: col('white'), s: col('snow-2') });
  return { c, ax: 4, ay: 13 };
}

export function benchSprite(): SmallSprite {
  const p = new Px(24, 16, 10, 10);
  p.box(0, 0, 3, 0.8, 0.25, 2, { left: col('wood-1'), right: col('wood-2'), top: col('snow-1') });
  p.box(0, 0, 5, 0.8, 0.08, 4, { left: col('wood-2'), right: col('wood-3'), top: col('snow-hi') });
  return { c: p.c, ax: 10, ay: 10 };
}

export function presentsSprite(seed: number): SmallSprite {
  const p = new Px(26, 22, 12, 14);
  const r = rng(seed);
  const spots: Array<[number, number, number]> = [[0, 0, 0], [0.35, 0.05, 0], [0.1, 0.35, 0], [0.12, 0.1, 7]];
  for (const [x, y, z] of spots) {
    const cc = GIFT_COLORS[Math.floor(r() * GIFT_COLORS.length)] ?? 'gold';
    p.box(x, y, z, 0.32, 0.32, 7, { left: col(cc, 0.95), right: col(cc, 0.72), top: col(cc, 1.15) });
  }
  return { c: p.c, ax: 12, ay: 14 };
}

/** Pre-render a rotating gear in 8 frames. */
export function gearFrames(radius: number): SmallSprite[] {
  const out: SmallSprite[] = [];
  const size = radius * 2 + 5;
  for (let f = 0; f < 8; f++) {
    const c = makeCanvas(size, size);
    const g = ctx2d(c);
    const cx = size / 2;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cx;
        const d = Math.hypot(dx, dy);
        const a = Math.atan2(dy, dx) + (f / 8) * (Math.PI / 4);
        const tooth = Math.cos(a * 8) > 0.3 ? 1.6 : 0;
        if (d <= radius + tooth && d > 1.5) {
          g.fillStyle = col(d < radius * 0.45 ? 'metal-3' : dx + dy < 0 ? 'gold' : 'gold-dark');
          g.fillRect(x, y, 1, 1);
        }
      }
    }
    out.push({ c, ax: Math.floor(cx), ay: Math.floor(cx) });
  }
  return out;
}

export { isoX, isoY };
