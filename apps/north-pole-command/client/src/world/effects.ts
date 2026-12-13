// Pixel-art lighting and particle effects: dithered glows, smoke, sparkles and falling snow.
import { col, type PaletteName } from './palette';
import { ctx2d, makeCanvas } from './iso';

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Ordered-dither radial glow, the classic way to draw light in a limited palette. */
export function glowSprite(radius: number, color: PaletteName, flatten = 0.55): HTMLCanvasElement {
  const w = radius * 2 + 1;
  const h = Math.ceil(radius * 2 * flatten) + 1;
  const c = makeCanvas(w, h);
  const g = ctx2d(c);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (x - radius) / radius;
      const dy = (y - h / 2) / (radius * flatten);
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > 1) continue;
      const intensity = (1 - d) ** 1.6;
      const th = (BAYER[(y % 4) * 4 + (x % 4)] ?? 0) / 16;
      if (intensity * 1.15 > th) {
        g.fillStyle = col(color, 1, Math.min(1, 0.25 + intensity * 0.75));
        g.fillRect(x, y, 1, 1);
      }
    }
  }
  return c;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
  kind: 'smoke' | 'dark-smoke' | 'spark' | 'sparkle' | 'steam';
  hue: number;
}

export class Particles {
  list: Particle[] = [];
  private cap = 900;

  emit(p: Omit<Particle, 'life'>) {
    if (this.list.length >= this.cap) this.list.shift();
    this.list.push({ ...p, life: 0 });
  }

  update(dt: number, wind: number) {
    const out: Particle[] = [];
    for (const p of this.list) {
      p.life += dt;
      if (p.life >= p.max) continue;
      if (p.kind === 'smoke' || p.kind === 'dark-smoke' || p.kind === 'steam') {
        p.vx += wind * dt * 1.6;
        p.vy *= 0.995;
      } else if (p.kind === 'spark') {
        p.vy += 60 * dt;
      } else {
        p.vy += 8 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      out.push(p);
    }
    this.list = out;
  }

  draw(g: CanvasRenderingContext2D, ox: number, oy: number, only?: Particle['kind'][]) {
    const sparkle: PaletteName[] = ['gold', 'win-hot', 'white', 'ice-1'];
    for (const p of this.list) {
      if (only && !only.includes(p.kind)) continue;
      const t = p.life / p.max;
      const x = Math.round(p.x - ox);
      const y = Math.round(p.y - oy);
      if (p.kind === 'smoke' || p.kind === 'steam') {
        const s = Math.max(1, Math.round(p.size * (0.6 + t * 1.4)));
        g.fillStyle = col(p.kind === 'steam' ? 'snow-hi' : t < 0.5 ? 'smoke-1' : 'smoke-2', 1, (1 - t) * (p.kind === 'steam' ? 0.35 : 0.55));
        g.fillRect(x - (s >> 1), y - (s >> 1), s, s);
      } else if (p.kind === 'dark-smoke') {
        const s = Math.max(1, Math.round(p.size * (0.8 + t * 1.6)));
        g.fillStyle = col('stone-4', 0.6, (1 - t) * 0.7);
        g.fillRect(x - (s >> 1), y - (s >> 1), s, s);
      } else if (p.kind === 'spark') {
        g.fillStyle = col(t < 0.4 ? 'win-hot' : 'status-warn', 1, 1 - t);
        g.fillRect(x, y, 1, 1);
      } else {
        const c = sparkle[p.hue % sparkle.length] ?? 'gold';
        g.fillStyle = col(c, 1, 1 - t);
        g.fillRect(x, y, 1, 1);
        if (t < 0.35 && p.size > 1) {
          g.fillRect(x - 1, y, 3, 1);
          g.fillRect(x, y - 1, 1, 3);
        }
      }
    }
  }
}

export class Snowfall {
  private flakes: Array<{ x: number; y: number; s: number; v: number; ph: number }> = [];
  private w = 0;
  private h = 0;

  /** Keeps existing flakes (rescaled) so snowfall doesn't flicker while the view zooms. */
  resize(w: number, h: number) {
    const sx = this.w ? w / this.w : 1;
    const sy = this.h ? h / this.h : 1;
    for (const f of this.flakes) {
      f.x *= sx;
      f.y *= sy;
    }
    this.w = w;
    this.h = h;
    const n = Math.round((w * h) / 2600);
    if (this.flakes.length > n) this.flakes.length = n;
    while (this.flakes.length < n) this.flakes.push({ x: Math.random() * w, y: Math.random() * h, s: Math.random() < 0.12 ? 2 : 1, v: 8 + Math.random() * 12, ph: Math.random() * 6.28 });
  }

  update(dt: number, wind: number, panDx: number, panDy: number) {
    for (const f of this.flakes) {
      f.y += f.v * dt * (f.s === 2 ? 1.3 : 1) - panDy * (f.s === 2 ? 0.25 : 0.1);
      f.x += (Math.sin(f.ph + f.y * 0.05) * 6 + wind * 10) * dt - panDx * (f.s === 2 ? 0.25 : 0.1);
      if (f.y > this.h) {
        f.y -= this.h + 2;
        f.x = Math.random() * this.w;
      }
      if (f.y < -2) f.y += this.h;
      if (f.x < -2) f.x += this.w + 4;
      if (f.x > this.w + 2) f.x -= this.w + 4;
    }
  }

  draw(g: CanvasRenderingContext2D) {
    g.fillStyle = col('snow-hi', 1, 0.7);
    for (const f of this.flakes) g.fillRect(Math.round(f.x), Math.round(f.y), f.s, f.s);
  }
}
