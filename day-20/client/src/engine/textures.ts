import * as THREE from 'three';
import { fbm2, mulberry32, smoothstep, valueNoise2 } from './noise';

/**
 * Procedurally painted textures (wood, stone, snow, brass, ice and
 * environment panoramas). They are generated once at start-up on canvases,
 * cached, and shared between worlds.
 */

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  return [c, ctx];
}

function finish(c: HTMLCanvasElement, color: boolean, repeat = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
}

function cached(key: string, make: () => THREE.Texture): THREE.Texture {
  const hit = cache.get(key);
  if (hit) return hit;
  const t = make();
  cache.set(key, t);
  return t;
}

function rgba(hex: number, alpha: number): string {
  return `rgba(${(hex >> 16) & 255},${(hex >> 8) & 255},${hex & 255},${alpha})`;
}

function rgb(hex: number, k = 1): string {
  const r = Math.min(255, Math.round(((hex >> 16) & 255) * k));
  const g = Math.min(255, Math.round(((hex >> 8) & 255) * k));
  const b = Math.min(255, Math.round((hex & 255) * k));
  return `rgb(${r},${g},${b})`;
}

/** Grayscale pixel painter helper. */
function paintGray(size: number, fn: (x: number, y: number) => number): HTMLCanvasElement {
  const [c, ctx] = canvas(size, size);
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.max(0, Math.min(255, Math.round(fn(x / size, y / size) * 255)));
      const i = (y * size + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Tileable fbm (sampled on a torus-like wrap by blending edges). */
function tileFbm(u: number, v: number, scale: number, seed: number, oct = 5): number {
  const a = fbm2(u * scale, v * scale, oct, seed);
  const b = fbm2((u - 1) * scale, v * scale, oct, seed);
  const c = fbm2(u * scale, (v - 1) * scale, oct, seed);
  const d = fbm2((u - 1) * scale, (v - 1) * scale, oct, seed);
  const ab = a * (1 - u) + b * u;
  const cd = c * (1 - u) + d * u;
  return ab * (1 - v) + cd * v;
}

export interface WoodOptions {
  base: number;
  dark: number;
  planks: number;
  seed: number;
  /** Paint a weathered, slightly snowy look. */
  weathered?: boolean;
}

export function woodTextures(o: WoodOptions): { map: THREE.Texture; bump: THREE.Texture } {
  const key = `wood-${o.base}-${o.dark}-${o.planks}-${o.seed}-${o.weathered ? 1 : 0}`;
  const map = cached(`${key}-map`, () => {
    const size = 512;
    const [c, ctx] = canvas(size, size);
    const rnd = mulberry32(o.seed);
    const pw = size / o.planks;
    for (let p = 0; p < o.planks; p++) {
      const tone = 0.82 + rnd() * 0.32;
      ctx.fillStyle = rgb(o.base, tone);
      ctx.fillRect(p * pw, 0, pw, size);
      // grain lines
      const lines = 26 + Math.floor(rnd() * 14);
      for (let l = 0; l < lines; l++) {
        const x0 = p * pw + rnd() * pw;
        ctx.strokeStyle = rgb(o.dark, 0.85 + rnd() * 0.3);
        ctx.globalAlpha = 0.12 + rnd() * 0.22;
        ctx.lineWidth = 0.6 + rnd() * 1.6;
        ctx.beginPath();
        for (let y = 0; y <= size; y += 8) {
          const wob = Math.sin(y * 0.02 + l + p * 3) * 2.2 + (valueNoise2(l, y * 0.01, o.seed) - 0.5) * 4;
          if (y === 0) ctx.moveTo(x0 + wob, y);
          else ctx.lineTo(x0 + wob, y);
        }
        ctx.stroke();
      }
      // knots
      const knots = Math.floor(rnd() * 2.4);
      for (let k = 0; k < knots; k++) {
        const kx = p * pw + pw * (0.25 + rnd() * 0.5);
        const ky = rnd() * size;
        for (let r = 9; r > 0; r -= 1.5) {
          ctx.globalAlpha = 0.18;
          ctx.strokeStyle = rgb(o.dark, 0.7);
          ctx.beginPath();
          ctx.ellipse(kx, ky, r * 0.7, r * 1.6, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // plank seams
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = rgb(o.dark, 0.45);
      ctx.fillRect(p * pw, 0, 2, size);
      ctx.globalAlpha = 1;
    }
    if (o.weathered) {
      const img = ctx.getImageData(0, 0, size, size);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const n = tileFbm(x / size, y / size, 6, o.seed + 3, 4);
          const i = (y * size + x) * 4;
          const k = 0.8 + n * 0.4;
          img.data[i] = Math.min(255, (img.data[i] ?? 0) * k);
          img.data[i + 1] = Math.min(255, (img.data[i + 1] ?? 0) * k);
          img.data[i + 2] = Math.min(255, (img.data[i + 2] ?? 0) * k);
        }
      }
      ctx.putImageData(img, 0, 0);
    }
    return finish(c, true);
  });
  const bump = cached(`${key}-bump`, () => {
    // Height field: bevelled plank edges, butt joints, warped grain ridges,
    // knots sunk into the surface and the odd crack, so light rakes across it.
    const size = 512;
    const rnd = mulberry32(o.seed + 101);
    const planks = Array.from({ length: o.planks }, () => ({
      joint: rnd(),
      cup: 0.6 + rnd() * 0.4,
      knots: Array.from({ length: Math.floor(rnd() * 2.4) }, () => ({ u: 0.25 + rnd() * 0.5, v: rnd() })),
      crack: rnd() < 0.45 ? { u: 0.2 + rnd() * 0.6, v0: rnd(), len: 0.15 + rnd() * 0.35 } : null,
    }));
    const c = paintGray(size, (u, v) => {
      const pi = Math.min(o.planks - 1, Math.floor(u * o.planks));
      const pu = u * o.planks - pi;
      const pl = planks[pi];
      if (!pl) return 0.5;
      const bevel = smoothstep(0, 0.07, pu) * smoothstep(1, 0.93, pu);
      const dj = Math.abs(v - pl.joint);
      const joint = o.planks > 1 ? smoothstep(0.003, 0.012, Math.min(dj, 1 - dj)) : 1;
      const warp = tileFbm(u, v, 6, o.seed + 11, 3);
      const ridge = 0.5 + 0.5 * Math.sin(u * o.planks * Math.PI * 2 * 9 + warp * 9 + Math.sin(v * Math.PI * 2 * 3 + pi) * 1.5);
      const fine = 0.5 + 0.25 * Math.sin(u * size * 0.9 + v * 31) * Math.sin(v * Math.PI * 2 * 23 + u * 7);
      let knot = 0;
      for (const k of pl.knots) {
        const dx = (pu - k.u) * 2.2;
        const dv = Math.abs(v - k.v);
        const dy = Math.min(dv, 1 - dv) * 6;
        const r = Math.hypot(dx, dy);
        knot = Math.max(knot, smoothstep(0.32, 0.05, r) * (0.6 + 0.4 * Math.sin(r * 60)));
      }
      let crack = 0;
      if (pl.crack) {
        const dv = (v - pl.crack.v0 + 1) % 1;
        if (dv < pl.crack.len) {
          const cu = pl.crack.u + Math.sin(dv * 40) * 0.01;
          crack = smoothstep(0.018, 0.0, Math.abs(pu - cu)) * Math.sin((dv / pl.crack.len) * Math.PI);
        }
      }
      const cup = 1 - pl.cup * 0.12 * Math.pow(Math.abs(pu - 0.5) * 2, 2);
      return bevel * joint * (0.45 + 0.22 * ridge + 0.18 * warp + 0.08 * fine) * cup - knot * 0.22 - crack * 0.35 + 0.05;
    });
    return finish(c, false);
  });
  return { map, bump };
}

export function stoneTextures(seed = 7): { map: THREE.Texture; bump: THREE.Texture } {
  const map = cached(`stone-map-${seed}`, () => {
    const size = 512;
    const [c, ctx] = canvas(size, size);
    ctx.fillStyle = '#5e5a57';
    ctx.fillRect(0, 0, size, size);
    const rnd = mulberry32(seed);
    const rows = 8;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      let x = -rnd() * 60;
      while (x < size) {
        const w = 40 + rnd() * 50;
        const tone = 0.75 + rnd() * 0.45;
        ctx.fillStyle = rgb(0x8a8580, tone);
        ctx.beginPath();
        ctx.roundRect(x + 2, r * rh + 2, w - 4, rh - 4, 8);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fillRect(x + 4, r * rh + 3, w - 10, 3);
        x += w;
      }
    }
    return finish(c, true);
  });
  const bump = cached(`stone-bump-${seed}`, () => {
    const size = 256;
    const rows = 8;
    return finish(
      paintGray(size, (u, v) => {
        const fr = (v * rows) % 1;
        const edge = Math.min(fr, 1 - fr) < 0.06 ? 0.15 : 0.8;
        return edge * (0.7 + 0.3 * tileFbm(u, v, 12, seed, 3));
      }),
      false,
    );
  });
  return { map, bump };
}

/** Fine sparkly noise used for snow and ice bump / roughness. */
export function snowBump(): THREE.Texture {
  return cached('snow-bump', () =>
    finish(
      paintGray(256, (u, v) => {
        const big = tileFbm(u, v, 5, 11, 4);
        const fine = valueNoise2(u * 180, v * 180, 5);
        return 0.45 + big * 0.4 + (fine > 0.93 ? 0.25 : 0) - 0.08;
      }),
      false,
    ),
  );
}

export function brassRoughness(): THREE.Texture {
  return cached('brass-rough', () => {
    const size = 256;
    const [c, ctx] = canvas(size, size);
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const n = tileFbm(x / size, y / size, 8, 21, 4);
        const v = Math.round((0.28 + n * 0.35) * 255);
        const i = (y * size + x) * 4;
        img.data[i] = v;
        img.data[i + 1] = v;
        img.data[i + 2] = v;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const rnd = mulberry32(5);
    ctx.strokeStyle = 'rgba(20,20,20,0.35)';
    for (let i = 0; i < 140; i++) {
      ctx.lineWidth = 0.5 + rnd();
      ctx.beginPath();
      const x = rnd() * size;
      const y = rnd() * size;
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rnd() - 0.5) * 60, y + (rnd() - 0.5) * 8);
      ctx.stroke();
    }
    return finish(c, false);
  });
}

export function iceTextures(): { map: THREE.Texture; bump: THREE.Texture } {
  const map = cached('ice-map', () => {
    const size = 512;
    const [c, ctx] = canvas(size, size);
    const g = ctx.createLinearGradient(0, 0, size, size);
    g.addColorStop(0, '#a9dcf0');
    g.addColorStop(1, '#6fb6d8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const rnd = mulberry32(99);
    for (let i = 0; i < 70; i++) {
      ctx.strokeStyle = `rgba(255,255,255,${0.15 + rnd() * 0.4})`;
      ctx.lineWidth = 0.6 + rnd() * 1.4;
      ctx.beginPath();
      let x = rnd() * size;
      let y = rnd() * size;
      ctx.moveTo(x, y);
      const segs = 3 + Math.floor(rnd() * 6);
      for (let s = 0; s < segs; s++) {
        x += (rnd() - 0.5) * 90;
        y += (rnd() - 0.5) * 90;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    return finish(c, true);
  });
  const bump = cached('ice-bump', () =>
    finish(
      paintGray(256, (u, v) => 0.5 + (tileFbm(u, v, 4, 41, 5) - 0.5) * 0.8),
      false,
    ),
  );
  return { map, bump };
}

/** Painted panorama used for reflections on glass and as a PMREM source. */
export interface PanoramaSpec {
  key: string;
  zenith: string;
  horizon: string;
  ground: string;
  glow?: { hex: number; alpha: number; azimuth: number; elevation: number; size: number }[];
  stars?: boolean;
  aurora?: boolean;
}

export function panorama(spec: PanoramaSpec): THREE.Texture {
  return cached(`pano-${spec.key}`, () => {
    const w = 1024;
    const h = 512;
    const [c, ctx] = canvas(w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, spec.zenith);
    g.addColorStop(0.47, spec.horizon);
    g.addColorStop(0.53, spec.horizon);
    g.addColorStop(1, spec.ground);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    if (spec.stars) {
      const rnd = mulberry32(3);
      for (let i = 0; i < 500; i++) {
        const y = rnd() * h * 0.45;
        ctx.fillStyle = `rgba(255,255,255,${0.3 + rnd() * 0.7})`;
        ctx.fillRect(rnd() * w, y, 1.2, 1.2);
      }
    }
    if (spec.aurora) {
      for (let band = 0; band < 3; band++) {
        ctx.globalCompositeOperation = 'lighter';
        for (let x = 0; x < w; x += 2) {
          const y = h * (0.18 + band * 0.07) + Math.sin(x * 0.012 + band * 2) * 26;
          const grad = ctx.createLinearGradient(0, y - 60, 0, y + 10);
          grad.addColorStop(0, 'rgba(160,60,220,0)');
          grad.addColorStop(0.6, band === 1 ? 'rgba(150,80,230,0.18)' : 'rgba(60,255,170,0.16)');
          grad.addColorStop(1, 'rgba(60,255,170,0)');
          ctx.fillStyle = grad;
          ctx.fillRect(x, y - 60, 2, 70);
        }
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    for (const gl of spec.glow ?? []) {
      const x = ((gl.azimuth / (Math.PI * 2)) % 1) * w;
      const y = (0.5 - gl.elevation / Math.PI) * h;
      ctx.globalCompositeOperation = 'lighter';
      for (const dx of [-w, 0, w]) {
        const r = ctx.createRadialGradient(x + dx, y, 0, x + dx, y, gl.size);
        r.addColorStop(0, rgba(gl.hex, gl.alpha));
        r.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = r;
        ctx.fillRect(x + dx - gl.size, y - gl.size, gl.size * 2, gl.size * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    const t = finish(c, true, false);
    t.mapping = THREE.EquirectangularReflectionMapping;
    t.wrapS = THREE.RepeatWrapping;
    return t;
  });
}

/** Soft round sprite for snow, sparkles and smoke. */
export function softDot(): THREE.Texture {
  return cached('soft-dot', () => {
    const size = 64;
    const [c, ctx] = canvas(size, size);
    const r = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.35, 'rgba(255,255,255,0.65)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, size, size);
    return finish(c, false, false);
  });
}

/** Solid round dot with an anti-aliased rim, for point markers that must read as circles. */
export function discDot(): THREE.Texture {
  return cached('disc-dot', () => {
    const size = 64;
    const [c, ctx] = canvas(size, size);
    const r = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)');
    r.addColorStop(0.8, 'rgba(255,255,255,1)');
    r.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = r;
    ctx.fillRect(0, 0, size, size);
    return finish(c, false, false);
  });
}

export function disposeTextureCache(): void {
  for (const t of cache.values()) t.dispose();
  cache.clear();
}
