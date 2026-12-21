/**
 * The night sky behind the semantic universe: a Milky Way band, aurora curtains,
 * a few bright diffraction-spiked stars, slow snowfall and the odd shooting star.
 * Purely decorative and drawn in screen space, so it never moves the data.
 */

const rand = (seed: string) => {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
};

/** Approximate normal sample from two seeded uniforms (Box–Muller). */
const gauss = (a: number, b: number) => Math.sqrt(-2 * Math.log(Math.max(a, 1e-6))) * Math.cos(2 * Math.PI * b);

const AURORA = [
  { rgb: '90, 230, 175', y: 0.1, amp: 0.05, speed: 0.12, height: 0.16, alpha: 0.16 },
  { rgb: '120, 190, 255', y: 0.17, amp: 0.04, speed: -0.09, height: 0.12, alpha: 0.1 },
  { rgb: '170, 120, 255', y: 0.07, amp: 0.035, speed: 0.07, height: 0.1, alpha: 0.11 },
];

function makeCurtain(rgb: string) {
  // One vertical strip of aurora light: bright foot, long fading rays upward.
  const c = document.createElement('canvas');
  c.width = 2;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) return c;
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, `rgba(${rgb}, 0)`);
  grad.addColorStop(0.55, `rgba(${rgb}, 0.35)`);
  grad.addColorStop(0.86, `rgba(${rgb}, 1)`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 2, 256);
  return c;
}

function makeBand(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const g = c.getContext('2d');
  if (!g) return c;
  const diag = Math.hypot(w, h);
  g.translate(w / 2, h / 2);
  g.rotate(-0.5);
  const thick = Math.max(160, h * 0.34);

  // Soft glow of the band.
  const grad = g.createLinearGradient(0, -thick, 0, thick);
  grad.addColorStop(0, 'rgba(120, 110, 220, 0)');
  grad.addColorStop(0.35, 'rgba(130, 120, 230, 0.07)');
  grad.addColorStop(0.5, 'rgba(205, 195, 255, 0.13)');
  grad.addColorStop(0.65, 'rgba(130, 120, 230, 0.07)');
  grad.addColorStop(1, 'rgba(120, 110, 220, 0)');
  g.fillStyle = grad;
  g.fillRect(-diag / 2, -thick, diag, thick * 2);

  // Coloured star clouds along the band.
  g.globalCompositeOperation = 'lighter';
  const tints = ['255, 170, 200', '140, 220, 230', '200, 180, 255', '255, 210, 150'];
  for (let i = 0; i < 16; i++) {
    const x = (rand(`bx${i}`) - 0.5) * diag;
    const y = gauss(rand(`by${i}`), rand(`bz${i}`)) * thick * 0.22;
    const r = thick * (0.25 + rand(`br${i}`) * 0.5);
    const tint = tints[i % tints.length] ?? tints[0];
    const cg = g.createRadialGradient(x, y, 0, x, y, r);
    cg.addColorStop(0, `rgba(${tint}, 0.07)`);
    cg.addColorStop(1, `rgba(${tint}, 0)`);
    g.fillStyle = cg;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  // Dense, fine star field concentrated on the band's spine.
  const count = Math.round((diag / 1400) * 2600);
  for (let i = 0; i < count; i++) {
    const x = (rand(`sx${i}`) - 0.5) * diag;
    const y = gauss(rand(`sy${i}`), rand(`sz${i}`)) * thick * 0.3;
    const a = 0.12 + rand(`sa${i}`) * 0.5;
    const r = rand(`sr${i}`) < 0.93 ? 0.7 : 1.3;
    g.fillStyle = `rgba(235, 230, 255, ${a})`;
    g.fillRect(x, y, r, r);
  }

  // Dark dust lanes break the band up, like the Great Rift.
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 9; i++) {
    const x = (rand(`dx${i}`) - 0.5) * diag;
    const y = (rand(`dy${i}`) - 0.5) * thick * 0.35;
    const rx = thick * (0.5 + rand(`dr${i}`) * 0.9);
    const ry = thick * (0.05 + rand(`dq${i}`) * 0.08);
    g.save();
    g.translate(x, y);
    g.scale(1, ry / rx);
    const dg = g.createRadialGradient(0, 0, 0, 0, 0, rx);
    dg.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
    dg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    g.fillStyle = dg;
    g.fillRect(-rx, -rx, rx * 2, rx * 2);
    g.restore();
  }
  return c;
}

export interface SkyFrame {
  w: number;
  h: number;
  /** Seconds; 0 when motion is reduced. */
  time: number;
  /** Camera pan in screen pixels, for parallax. */
  parX: number;
  parY: number;
  reduced: boolean;
  /** 0..1: fade the sky back while results are emphasised. */
  dim: number;
}

export function createSky() {
  const curtains = AURORA.map((a) => makeCurtain(a.rgb));
  let band: { w: number; h: number; c: HTMLCanvasElement } | null = null;

  const bright = Array.from({ length: 16 }, (_, i) => ({
    x: rand(`bsx${i}`),
    y: rand(`bsy${i}`),
    r: 1.1 + rand(`bsr${i}`) * 1.7,
    p: rand(`bsp${i}`) * Math.PI * 2,
    depth: 0.015 + rand(`bsd${i}`) * 0.03,
    warm: rand(`bsw${i}`) < 0.35,
  }));

  const snow = Array.from({ length: 110 }, (_, i) => ({
    x: rand(`fx${i}`),
    y: rand(`fy${i}`),
    r: 0.6 + rand(`fr${i}`) * 1.5,
    speed: 7 + rand(`fs${i}`) * 16,
    sway: 6 + rand(`fw${i}`) * 16,
    p: rand(`fp${i}`) * Math.PI * 2,
    a: 0.18 + rand(`fa${i}`) * 0.32,
  }));

  let meteor: { x: number; y: number; vx: number; vy: number; start: number; life: number } | null = null;
  let nextMeteor = 3;

  return function draw(ctx: CanvasRenderingContext2D, f: SkyFrame) {
    const { w, h, time, parX, parY, reduced } = f;
    const fade = 1 - 0.55 * f.dim;

    // Milky Way, rebuilt only when the stage size changes.
    if (!band || Math.abs(band.w - w) > 1 || Math.abs(band.h - h) > 1) band = { w, h, c: makeBand(w, h) };
    ctx.globalAlpha = fade;
    ctx.drawImage(band.c, -parX * 0.004, -parY * 0.004, w, h);

    // Aurora curtains across the top of the sky.
    ctx.globalCompositeOperation = 'lighter';
    const step = Math.max(4, Math.round(w / 260));
    AURORA.forEach((a, i) => {
      const curtain = curtains[i];
      if (!curtain) return;
      const drift = -parX * 0.01;
      for (let x = -step; x < w + step; x += step) {
        const u = x + drift;
        const base = h * (a.y + a.amp * Math.sin(u * 0.0035 + time * a.speed + i * 1.7) + a.amp * 0.45 * Math.sin(u * 0.011 - time * a.speed * 1.9));
        const rays = 0.55 + 0.45 * Math.sin(u * 0.045 + time * 0.9 + i) * Math.sin(u * 0.013 - time * 0.35);
        const hgt = h * a.height * (0.7 + 0.5 * rays);
        const edge = Math.min(1, x / (w * 0.12), (w - x) / (w * 0.12));
        ctx.globalAlpha = Math.max(0, a.alpha * (0.45 + 0.55 * rays) * edge * fade);
        ctx.drawImage(curtain, x, base - hgt * 0.86, step + 1, hgt);
      }
    });

    // Bright, spiked stars.
    for (const s of bright) {
      let x = (s.x * w - parX * s.depth) % w;
      let y = (s.y * h - parY * s.depth) % h;
      if (x < 0) x += w;
      if (y < 0) y += h;
      const tw = reduced ? 1 : 0.7 + 0.3 * Math.sin(time * 0.8 + s.p);
      const rgb = s.warm ? '255, 222, 170' : '215, 225, 255';
      const R = s.r * 7;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, R);
      glow.addColorStop(0, `rgba(${rgb}, ${0.55 * tw})`);
      glow.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.globalAlpha = fade;
      ctx.fillStyle = glow;
      ctx.fillRect(x - R, y - R, R * 2, R * 2);
      ctx.strokeStyle = `rgba(${rgb}, ${0.35 * tw})`;
      ctx.lineWidth = 0.7;
      const L = s.r * 9 * tw;
      ctx.beginPath();
      ctx.moveTo(x - L, y);
      ctx.lineTo(x + L, y);
      ctx.moveTo(x, y - L);
      ctx.lineTo(x, y + L);
      ctx.stroke();
    }

    // A shooting star now and then.
    if (!reduced) {
      if (!meteor && time > nextMeteor) {
        const speed = 520 + Math.random() * 380;
        const angle = Math.PI * (0.78 + Math.random() * 0.12);
        meteor = {
          x: w * (0.35 + Math.random() * 0.6),
          y: h * Math.random() * 0.35,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          start: time,
          life: 0.9 + Math.random() * 0.5,
        };
      }
      if (meteor) {
        const t = time - meteor.start;
        if (t > meteor.life || t < 0) {
          meteor = null;
          nextMeteor = time + 6 + Math.random() * 9;
        } else {
          const hx = meteor.x + meteor.vx * t;
          const hy = meteor.y + meteor.vy * t;
          const tail = 0.18;
          const fadeIn = Math.min(1, t / 0.15) * Math.min(1, (meteor.life - t) / 0.3);
          const grad = ctx.createLinearGradient(hx, hy, hx - meteor.vx * tail, hy - meteor.vy * tail);
          grad.addColorStop(0, `rgba(255, 245, 220, ${0.9 * fadeIn})`);
          grad.addColorStop(1, 'rgba(255, 210, 127, 0)');
          ctx.globalAlpha = fade;
          ctx.strokeStyle = grad;
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(hx, hy);
          ctx.lineTo(hx - meteor.vx * tail, hy - meteor.vy * tail);
          ctx.stroke();
          ctx.lineCap = 'butt';
        }
      }
    }

    // Slow snowfall, far behind the stars.
    ctx.globalCompositeOperation = 'source-over';
    for (const s of snow) {
      let y = (s.y * (h + 20) + time * s.speed - parY * 0.03) % (h + 20);
      let x = (s.x * w + Math.sin(time * 0.45 + s.p) * s.sway - parX * 0.03) % w;
      if (y < 0) y += h + 20;
      if (x < 0) x += w;
      ctx.globalAlpha = s.a * fade;
      ctx.fillStyle = 'rgba(244, 239, 227, 1)';
      ctx.beginPath();
      ctx.arc(x, y - 10, s.r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  };
}
