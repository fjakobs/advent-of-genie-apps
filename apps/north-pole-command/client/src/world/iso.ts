// Isometric 2:1 pixel rasterizer. Everything is drawn with integer fillRect calls so edges stay crisp
// (no anti-aliasing) and every slope uses the classic 2-pixel stair-step.
//
// World coordinates: X, Y in tiles, Z in art pixels. One tile is 32x16 art pixels.
// Screen (art px): sx = (X - Y) * 16, sy = (X + Y) * 8 - Z.

export const TW = 32;
export const TH = 16;

export function isoX(X: number, Y: number) {
  return (X - Y) * (TW / 2);
}
export function isoY(X: number, Y: number, Z = 0) {
  return (X + Y) * (TH / 2) - Z;
}

export type Shader = string | ((u: number, v: number, w: number, h: number) => string | null);

export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w));
  c.height = Math.max(1, Math.ceil(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const g = c.getContext('2d');
  if (!g) throw new Error('Canvas 2D is not available');
  g.imageSmoothingEnabled = false;
  return g;
}

/** A sprite canvas whose world origin (0,0,0) sits at pixel (ox, oy). */
export class Px {
  readonly c: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  readonly ox: number;
  readonly oy: number;
  constructor(w: number, h: number, ox: number, oy: number) {
    this.ox = ox;
    this.oy = oy;
    this.c = makeCanvas(w, h);
    this.g = ctx2d(this.c);
  }

  px(x: number, y: number, color: string) {
    this.g.fillStyle = color;
    this.g.fillRect(Math.floor(x), Math.floor(y), 1, 1);
  }
  rect(x: number, y: number, w: number, h: number, color: string) {
    this.g.fillStyle = color;
    this.g.fillRect(Math.floor(x), Math.floor(y), Math.round(w), Math.round(h));
  }

  sx(X: number, Y: number) {
    return Math.round(this.ox + isoX(X, Y));
  }
  sy(X: number, Y: number, Z = 0) {
    return Math.round(this.oy + isoY(X, Y, Z));
  }

  /** Screen y of the ground line Y = Yc at column sx. */
  private lineY(Yc: number, sx: number) {
    return this.oy + Math.round(16 * Yc) + Math.floor((sx - this.ox) / 2);
  }
  /** Screen y of the ground line X = Xc at column sx. */
  private lineX(Xc: number, sx: number) {
    return this.oy + Math.round(16 * Xc) - Math.ceil((sx - this.ox) / 2);
  }

  private paintColumn(sx: number, top: number, h: number, shader: Shader, u: number, w: number) {
    if (h <= 0) return;
    if (typeof shader === 'string') {
      this.g.fillStyle = shader;
      this.g.fillRect(sx, top, 1, h);
      return;
    }
    for (let i = 0; i < h; i++) {
      const color = shader(u, h - 1 - i, w, h);
      if (color) {
        this.g.fillStyle = color;
        this.g.fillRect(sx, top + i, 1, 1);
      }
    }
  }

  /** Vertical wall on plane Y = Yc (faces down-left), X from X0 to X1, Z from z0 to z1. u runs left to right, v bottom to top. */
  faceY(Yc: number, X0: number, X1: number, z0: number, z1: number, shader: Shader) {
    const a = this.sx(X0, Yc);
    const b = this.sx(X1, Yc);
    const h = Math.round(z1 - z0);
    for (let sx = a; sx < b; sx++) this.paintColumn(sx, this.lineY(Yc, sx) - Math.round(z1), h, shader, sx - a, b - a);
  }

  /** Vertical wall on plane X = Xc (faces down-right), Y from Y0 to Y1. u runs left (Y1) to right (Y0). */
  faceX(Xc: number, Y0: number, Y1: number, z0: number, z1: number, shader: Shader) {
    const a = this.sx(Xc, Y1);
    const b = this.sx(Xc, Y0);
    const h = Math.round(z1 - z0);
    for (let sx = a; sx < b; sx++) this.paintColumn(sx, this.lineX(Xc, sx) - Math.round(z1), h, shader, sx - a, b - a);
  }

  /** Horizontal parallelogram at height z. u = column index, v = row index from top. */
  top(X0: number, X1: number, Y0: number, Y1: number, z: number, shader: Shader) {
    const left = this.sx(X0, Y1);
    const right = this.sx(X1, Y0);
    const topX = this.sx(X0, Y0);
    const botX = this.sx(X1, Y1);
    for (let sx = left; sx < right; sx++) {
      const up = sx < topX ? this.lineX(X0, sx) : this.lineY(Y0, sx);
      const lo = sx < botX ? this.lineY(Y1, sx) : this.lineX(X1, sx);
      const t = up - Math.round(z);
      const h = lo - up;
      if (typeof shader === 'string') this.paintColumn(sx, t, h, shader, sx - left, right - left);
      else {
        for (let i = 0; i < h; i++) {
          const color = shader(sx - left, i + (up - this.lineX(X0, topX)), right - left, h);
          if (color) this.px(sx, t + i, color);
        }
      }
    }
  }

  /** Solid box with optional per-face shaders and a highlighted top rim. */
  box(X: number, Y: number, z: number, a: number, b: number, h: number, s: { top: Shader; left: Shader; right: Shader; rim?: string; edge?: string }) {
    this.faceY(Y + b, X, X + a, z, z + h, s.left);
    this.faceX(X + a, Y, Y + b, z, z + h, s.right);
    this.top(X, X + a, Y, Y + b, z + h, s.top);
    if (s.rim) {
      // rim along the two front top edges
      const l = this.sx(X, Y + b);
      const m = this.sx(X + a, Y + b);
      const r = this.sx(X + a, Y);
      for (let sx = l; sx < m; sx++) this.px(sx, this.lineY(Y + b, sx) - Math.round(z + h), s.rim);
      for (let sx = m; sx < r; sx++) this.px(sx, this.lineX(X + a, sx) - Math.round(z + h), s.rim);
    }
    if (s.edge) {
      const ex = this.sx(X + a, Y + b);
      const ey = this.sy(X + a, Y + b, z + h);
      this.rect(ex, ey, 1, Math.round(h), s.edge);
    }
  }

  /**
   * Gable roof running along X (ridge parallel to X axis) over footprint [X, X+a] x [Y, Y+b] at height z.
   * The front slope faces down-left; the right gable end is a triangle on plane X = X+a.
   */
  gableX(X: number, Y: number, z: number, a: number, b: number, rise: number, s: { slope: Shader; back?: Shader; gable: Shader; ridge?: string; eave?: string }) {
    const mid = Y + b / 2;
    // back slope (visible as a thin band above the ridge)
    if (s.back) this.slopeY(X, X + a, Y, mid, z, z + rise, s.back);
    // front slope
    this.slopeY(X, X + a, Y + b, mid, z, z + rise, s.slope);
    // gable triangle on X = X+a
    const a0 = this.sx(X + a, Y + b);
    const a1 = this.sx(X + a, Y);
    const w = a1 - a0;
    for (let sx = a0; sx < a1; sx++) {
      const t = (sx - a0 + 0.5) / w;
      const hh = Math.round(rise * (1 - Math.abs(t * 2 - 1)));
      const base = this.lineX(X + a, sx) - Math.round(z);
      this.paintColumn(sx, base - hh, hh, s.gable, sx - a0, w);
    }
    if (s.ridge) {
      const r0 = this.sx(X, mid);
      const r1 = this.sx(X + a, mid);
      for (let sx = r0; sx < r1; sx++) this.px(sx, this.lineY(mid, sx) - Math.round(z + rise) - 1, s.ridge);
    }
    if (s.eave) {
      const e0 = this.sx(X, Y + b);
      const e1 = this.sx(X + a, Y + b);
      for (let sx = e0; sx < e1; sx++) this.px(sx, this.lineY(Y + b, sx) - Math.round(z), s.eave);
    }
  }

  /** A sloped quad between line Y = yLow (at zLow) and Y = yHigh (at zHigh) spanning X0..X1. */
  slopeY(X0: number, X1: number, yLow: number, yHigh: number, zLow: number, zHigh: number, shader: Shader) {
    // Rasterize by sampling rows along Y from low edge to ridge.
    const steps = Math.max(2, Math.ceil(Math.abs(yLow - yHigh) * 16 + Math.abs(zHigh - zLow)));
    let last = -1;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const Y = yLow + (yHigh - yLow) * t;
      const Z = zLow + (zHigh - zLow) * t;
      const a = this.sx(X0, Y);
      const b = this.sx(X1, Y);
      const row = Math.round(t * steps);
      if (row === last) continue;
      last = row;
      for (let sx = a; sx < b; sx++) {
        const y = this.lineY(Y, sx) - Math.round(Z);
        const color = typeof shader === 'string' ? shader : shader(sx - a, i, b - a, steps);
        if (color) this.px(sx, y, color);
      }
    }
  }

  /** Pixel line (Bresenham). */
  line(x0: number, y0: number, x1: number, y1: number, color: string) {
    line(this.g, x0, y0, x1, y1, color);
  }
}

export function line(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, color: string) {
  x0 = Math.round(x0);
  y0 = Math.round(y0);
  x1 = Math.round(x1);
  y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  g.fillStyle = color;
  for (let guard = 0; guard < 4000; guard++) {
    g.fillRect(x0, y0, 1, 1);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
}

/** Seeded PRNG for reproducible art. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic hash noise in [0,1) for dithering patterns. */
export function hash(x: number, y: number, s = 0) {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// 3x5 bitmap font for in-world signs and the departure board.
const FONT: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111',
  '4': '101101111001001', '5': '111100111001111', '6': '111100111101111', '7': '111001010010010',
  '8': '111101111101111', '9': '111101111001111', ':': '000010000010000', '-': '000000111000000',
  ' ': '000000000000000', A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', R: '110101110101101', S: '011100010001110', T: '111010010010010', U: '101101101101111',
  W: '101101111111101', Y: '101101010010010', '+': '000010111010000',
};

export function pixelText(g: CanvasRenderingContext2D, text: string, x: number, y: number, color: string) {
  g.fillStyle = color;
  let cx = Math.round(x);
  for (const ch of text.toUpperCase()) {
    const bits = FONT[ch] ?? FONT[' '] ?? '';
    for (let i = 0; i < 15; i++) if (bits[i] === '1') g.fillRect(cx + (i % 3), Math.round(y) + Math.floor(i / 3), 1, 1);
    cx += 4;
  }
}
export function pixelTextWidth(text: string) {
  return text.length * 4 - 1;
}
