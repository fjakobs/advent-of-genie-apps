import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import type { Cluster, Neighbor, UniverseEntity } from '../lib/types';
import { GOLD, IVORY, NIGHT, labelColor, starColor } from '../lib/palette';
import { displayName, typeLabel } from '../lib/format';
import { createSky } from '../lib/sky';

/** World units: the [0,1] UMAP square is scaled to WORLD × WORLD. */
const WORLD = 1000;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface UniverseHandle {
  flyToEntity: (id: string, zoom?: number) => void;
  flyToCluster: (clusterId: number) => void;
  fitEntities: (ids: string[]) => void;
  reset: () => void;
  zoomBy: (factor: number) => void;
}

interface Props {
  entities: UniverseEntity[];
  clusters: Cluster[];
  neighbors: Map<string, Neighbor[]>;
  selectedId: string | null;
  /** Strength 0–1 per emphasized entity. null: nothing emphasized, everything at full brightness. */
  emphasis: Map<string, number> | null;
  /** Entities the current answer names: drawn with a pulsing gold halo. */
  answerIds: Set<string>;
  insets: Insets;
  clusterNames: Map<number, string>;
  onSelect: (id: string | null) => void;
  onClusterClick: (clusterId: number) => void;
}

interface Camera {
  cx: number;
  cy: number;
  k: number;
}

interface Flight {
  from: Camera;
  to: Camera;
  start: number;
  duration: number;
  dip: number;
}

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

export const Universe = forwardRef<UniverseHandle, Props>(function Universe(props, ref) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);

  const [hover, setHover] = useState<string | null>(null);
  const hoverRef = useRef<string | null>(null);
  const [hoverCluster, setHoverCluster] = useState<number | null>(null);
  const hoverClusterRef = useRef<number | null>(null);

  const size = useRef({ w: 800, h: 600, dpr: 1 });
  const cam = useRef<Camera>({ cx: WORLD / 2, cy: WORLD / 2, k: 0.6 });
  const flight = useRef<Flight | null>(null);
  const insetAnim = useRef<Insets>({ ...props.insets });
  const fitted = useRef(false);
  const images = useRef(new Map<string, HTMLImageElement>());
  const clusterHit = useRef<{ id: number; x: number; y: number; w: number; h: number }[]>([]);

  // Bounds of the layout, for fitting.
  const bounds = (() => {
    if (!props.entities.length) return { x0: 0, y0: 0, x1: WORLD, y1: WORLD };
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const e of props.entities) {
      x0 = Math.min(x0, e.x * WORLD);
      y0 = Math.min(y0, e.y * WORLD);
      x1 = Math.max(x1, e.x * WORLD);
      y1 = Math.max(y1, e.y * WORLD);
    }
    return { x0, y0, x1, y1 };
  })();
  const boundsRef = useRef(bounds);

  // Per-entity static render info.
  const stars = (props.entities.map((e) => ({
        e,
        wx: e.x * WORLD,
        wy: e.y * WORLD,
        r: Math.min(8.5, 1.9 + Math.sqrt(e.sourceCount) * 0.3),
        bright: 0.55 + 0.45 * Math.min(1, Math.log(e.sourceCount + 1) / Math.log(300)),
        phase: hash(e.id) * Math.PI * 2,
        speed: 0.6 + hash(`${e.id}s`) * 1.4,
      })));
  const starsRef = useRef(stars);

  // Cluster label anchors: mean of member positions (falls back to the table centroid).
  const clusterAnchors = (() => {
    const acc = new Map<number, { x: number; y: number; n: number; top: number }>();
    for (const e of props.entities) {
      if (e.clusterId == null) continue;
      const a = acc.get(e.clusterId) ?? { x: 0, y: 0, n: 0, top: Infinity };
      a.x += e.x * WORLD;
      a.y += e.y * WORLD;
      a.n += 1;
      a.top = Math.min(a.top, e.y * WORLD);
      acc.set(e.clusterId, a);
    }
    return props.clusters.map((c) => {
      const a = acc.get(c.id);
      return {
        c,
        wx: a ? a.x / a.n : c.cx * WORLD,
        wy: a ? a.y / a.n : c.cy * WORLD,
      };
    });
  })();
  const anchorsRef = useRef(clusterAnchors);

  // Background dust, in normalized screen space.
  const dust = (Array.from({ length: 520 }, (_, i) => ({
        x: hash(`dx${i}`),
        y: hash(`dy${i}`),
        r: 0.3 + hash(`dr${i}`) * 1.1,
        a: 0.15 + hash(`da${i}`) * 0.45,
        p: hash(`dp${i}`) * Math.PI * 2,
        depth: 0.02 + hash(`dd${i}`) * 0.08,
      })));

  // Glow sprites per cluster color.
  const sprites = (() => {
    const map = new Map<string, HTMLCanvasElement>();
    const make = (key: string, color: (a: number) => string) => {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d');
      if (!g) return;
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, color(0.9));
      grad.addColorStop(0.18, color(0.45));
      grad.addColorStop(0.5, color(0.1));
      grad.addColorStop(1, color(0));
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
      map.set(key, c);
    };
    make('outlier', (a) => starColor(null, a));
    make('gold', GOLD);
    for (const c of props.clusters) make(String(c.id), (a) => starColor(c.id, a));
    return map;
  })();
  const spritesRef = useRef(sprites);

  // Nebula layer: soft cluster light rendered once into world space.
  const nebula = (() => {
    const S = 1024;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    if (!g) return c;
    g.globalCompositeOperation = 'lighter';
    const pad = 0.12;
    const toPx = (w: number) => (w / WORLD) * S * (1 - 2 * pad) + S * pad;
    for (const e of props.entities) {
      if (e.clusterId == null) continue;
      const x = toPx(e.x * WORLD);
      const y = toPx(e.y * WORLD);
      const R = 70;
      const grad = g.createRadialGradient(x, y, 0, x, y, R);
      grad.addColorStop(0, starColor(e.clusterId, 0.11));
      grad.addColorStop(0.5, starColor(e.clusterId, 0.04));
      grad.addColorStop(1, starColor(e.clusterId, 0));
      g.fillStyle = grad;
      g.fillRect(x - R, y - R, R * 2, R * 2);
    }
    return c;
  })();
  const nebulaRef = useRef(nebula);
  // The render loop reads the latest values through refs.
  useLayoutEffect(() => {
    propsRef.current = props;
    boundsRef.current = bounds;
    starsRef.current = stars;
    anchorsRef.current = clusterAnchors;
    spritesRef.current = sprites;
    nebulaRef.current = nebula;
  });

  // Lazy-load illustrations.
  useEffect(() => {
    for (const e of props.entities) {
      if (!e.image || images.current.has(e.id)) continue;
      const img = new Image();
      img.decoding = 'async';
      img.src = e.image;
      images.current.set(e.id, img);
    }
  }, [props.entities]);

  /* ---------------- camera helpers ---------------- */

  const focus = () => {
    const { w, h } = size.current;
    const i = insetAnim.current;
    return { fx: i.left + (w - i.left - i.right) / 2, fy: i.top + (h - i.top - i.bottom) / 2, fw: Math.max(200, w - i.left - i.right), fh: Math.max(200, h - i.top - i.bottom) };
  };
  const targetFocus = () => {
    const { w, h } = size.current;
    const i = propsRef.current.insets;
    return { fw: Math.max(200, w - i.left - i.right), fh: Math.max(200, h - i.top - i.bottom) };
  };

  const fitK = (useTarget = true) => {
    const b = boundsRef.current;
    const { fw, fh } = useTarget ? targetFocus() : focus();
    return Math.min(fw / ((b.x1 - b.x0) * 1.12 + 40), fh / ((b.y1 - b.y0) * 1.12 + 40));
  };
  const homeCamera = (): Camera => {
    const b = boundsRef.current;
    return { cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2, k: fitK() };
  };
  const clampK = (k: number) => {
    const base = fitK();
    return Math.max(base * 0.55, Math.min(base * 16, k));
  };

  const flyTo = (to: Camera) => {
    const from = { ...cam.current };
    to = { ...to, k: clampK(to.k) };
    if (prefersReducedMotion()) {
      cam.current = to;
      flight.current = null;
      return;
    }
    const kAvg = Math.sqrt(from.k * to.k);
    const distPx = Math.hypot(to.cx - from.cx, to.cy - from.cy) * kAvg;
    const { w } = size.current;
    const dip = Math.min(0.9, (distPx / w) * 0.7);
    const duration = 750 + Math.min(900, distPx * 0.6) + Math.abs(Math.log(to.k / from.k)) * 160;
    flight.current = { from, to, start: performance.now(), duration, dip };
  };

  const fitTo = (pts: [number, number][], maxZoom: number) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const [x, y] of pts) {
      x0 = Math.min(x0, x);
      y0 = Math.min(y0, y);
      x1 = Math.max(x1, x);
      y1 = Math.max(y1, y);
    }
    const { fw, fh } = targetFocus();
    const k = Math.min(fw / (x1 - x0 + 160), fh / (y1 - y0 + 160), fitK() * maxZoom);
    flyTo({ cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, k: Math.max(k, fitK()) });
  };

  useImperativeHandle(ref, () => ({
    flyToEntity(id, zoom = 4.2) {
      const s = starsRef.current.find((x) => x.e.id === id);
      if (!s) return;
      flyTo({ cx: s.wx, cy: s.wy, k: Math.max(cam.current.k, fitK() * zoom) });
    },
    flyToCluster(clusterId) {
      const members = starsRef.current.filter((s) => s.e.clusterId === clusterId);
      if (!members.length) return;
      fitTo(members.map((m) => [m.wx, m.wy]), 3.2);
    },
    fitEntities(ids) {
      const set = new Set(ids);
      const pts = starsRef.current.filter((s) => set.has(s.e.id)).map((s): [number, number] => [s.wx, s.wy]);
      if (pts.length) fitTo(pts, 3);
    },
    reset() {
      flyTo(homeCamera());
    },
    zoomBy(f) {
      flyTo({ ...cam.current, k: cam.current.k * f });
    },
  }));

  /* ---------------- render loop ---------------- */

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      size.current = { w: rect.width, h: rect.height, dpr };
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let raf = 0;
    const reduced = prefersReducedMotion();
    const drawSky = createSky();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const p = propsRef.current;
      const st = starsRef.current;
      if (!st.length) {
        // Still loading: show the sky on its own.
        const { w, h, dpr } = size.current;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        drawSky(ctx, { w, h, time: reduced ? 0 : now / 1000, parX: 0, parY: 0, reduced, dim: 0 });
        return;
      }
      if (!fitted.current) {
        insetAnim.current = { ...p.insets };
        cam.current = homeCamera();
        fitted.current = true;
      }
      // Ease insets toward their target so panels slide the scene, not jump it.
      const ia = insetAnim.current;
      for (const key of ['top', 'right', 'bottom', 'left'] as const) {
        ia[key] += (p.insets[key] - ia[key]) * (reduced ? 1 : 0.14);
      }
      // Camera flight.
      const fl = flight.current;
      if (fl) {
        const t = Math.min(1, (now - fl.start) / fl.duration);
        const e = ease(t);
        const lk = Math.log(fl.from.k) + (Math.log(fl.to.k) - Math.log(fl.from.k)) * e - fl.dip * Math.sin(Math.PI * t);
        cam.current = {
          cx: fl.from.cx + (fl.to.cx - fl.from.cx) * e,
          cy: fl.from.cy + (fl.to.cy - fl.from.cy) * e,
          k: Math.exp(lk),
        };
        if (t >= 1) flight.current = null;
      }

      const { w, h, dpr } = size.current;
      const { cx, cy, k } = cam.current;
      const { fx, fy } = focus();
      const base = fitK(false);
      const zr = k / base; // semantic zoom ratio: 1 = whole universe
      const time = reduced ? 0 : now / 1000;
      const sx = (wx: number) => (wx - cx) * k + fx;
      const sy = (wy: number) => (wy - cy) * k + fy;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // 1. Night sky (Milky Way, aurora, snow), then dust with slight parallax.
      const parX = cx * k;
      const parY = cy * k;
      drawSky(ctx, { w, h, time, parX, parY, reduced, dim: p.emphasis ? 1 : 0 });
      for (const d of dust) {
        let x = (d.x * w - parX * d.depth) % w;
        let y = (d.y * h - parY * d.depth) % h;
        if (x < 0) x += w;
        if (y < 0) y += h;
        const tw = reduced ? 1 : 0.6 + 0.4 * Math.sin(time * 1.3 + d.p);
        ctx.fillStyle = IVORY(d.a * tw);
        ctx.fillRect(x, y, d.r, d.r);
      }

      // 2. Nebula layer.
      const neb = nebulaRef.current;
      const pad = 0.12;
      const span = WORLD / (1 - 2 * pad);
      const nx = sx(-span * pad);
      const ny = sy(-span * pad);
      ctx.globalAlpha = p.emphasis ? 0.45 : 0.9;
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(neb, nx, ny, span * k, span * k);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';

      const emph = p.emphasis;
      const hoverId = hoverRef.current;
      const hc = hoverClusterRef.current;
      const alphaOf = (id: string, clusterId: number | null) => {
        if (emph) {
          const s = emph.get(id);
          return s == null ? 0.13 : 0.55 + 0.45 * s;
        }
        if (hc != null) return clusterId === hc ? 1 : 0.35;
        return 1;
      };
      const starScale = Math.min(2.4, Math.max(1, Math.sqrt(zr) * 0.95));

      // 3. Constellation lines for the answer: link emphasized answer entities to their nearest answer neighbor.
      if (p.answerIds.size > 1) {
        ctx.lineWidth = 1;
        ctx.setLineDash([]);
        for (const id of p.answerIds) {
          const a = st.find((s) => s.e.id === id);
          const list = p.neighbors.get(id) ?? [];
          for (const nb of list) {
            if (!p.answerIds.has(nb.id) || nb.id < id) continue;
            const b = st.find((s) => s.e.id === nb.id);
            if (!a || !b) continue;
            ctx.strokeStyle = GOLD(0.18 + (nb.similarity - 0.5) * 0.5);
            ctx.beginPath();
            ctx.moveTo(sx(a.wx), sy(a.wy));
            ctx.lineTo(sx(b.wx), sy(b.wy));
            ctx.stroke();
          }
        }
      }

      // 4. Semantic neighbor lines for the selected (or hovered) star.
      const lineFor = (id: string, strong: boolean) => {
        const a = st.find((s) => s.e.id === id);
        if (!a) return;
        const list = p.neighbors.get(id) ?? [];
        ctx.setLineDash(strong ? [3, 5] : [2, 6]);
        ctx.lineDashOffset = reduced ? 0 : -time * 14;
        for (const nb of list) {
          const b = st.find((s) => s.e.id === nb.id);
          if (!b) continue;
          const strength = Math.max(0, (nb.similarity - 0.5) / 0.42);
          ctx.strokeStyle = GOLD((strong ? 0.25 : 0.12) + strength * (strong ? 0.55 : 0.25));
          ctx.lineWidth = strong ? 0.8 + strength * 1.6 : 0.8;
          ctx.beginPath();
          ctx.moveTo(sx(a.wx), sy(a.wy));
          ctx.lineTo(sx(b.wx), sy(b.wy));
          ctx.stroke();
        }
        ctx.setLineDash([]);
      };
      if (p.selectedId) lineFor(p.selectedId, true);
      if (hoverId && hoverId !== p.selectedId) lineFor(hoverId, false);
      const selNeighbors = new Set((p.selectedId ? p.neighbors.get(p.selectedId) ?? [] : []).map((n) => n.id));

      // 5. Stars.
      const portraitT = Math.max(0, Math.min(1, (zr - 3) / 1.2));
      const drawn: { s: (typeof st)[number]; x: number; y: number; r: number; a: number; portrait: number }[] = [];
      ctx.globalCompositeOperation = 'lighter';
      for (const s of st) {
        const x = sx(s.wx);
        const y = sy(s.wy);
        if (x < -80 || y < -80 || x > w + 80 || y > h + 80) continue;
        let a = alphaOf(s.e.id, s.e.clusterId);
        if (p.selectedId && !emph && s.e.id !== p.selectedId && !selNeighbors.has(s.e.id)) a *= 0.55;
        const tw = reduced ? 1 : 0.86 + 0.14 * Math.sin(time * s.speed + s.phase);
        const r = s.r * starScale;
        const sprite = spritesRef.current.get(s.e.clusterId == null ? 'outlier' : String(s.e.clusterId));
        const glowR = r * (emph?.has(s.e.id) ? 7 : 5);
        if (sprite) {
          ctx.globalAlpha = Math.min(1, a * s.bright * tw);
          ctx.drawImage(sprite, x - glowR, y - glowR, glowR * 2, glowR * 2);
        }
        const img = s.e.image ? images.current.get(s.e.id) : undefined;
        const portrait = img && img.complete && img.naturalWidth > 0 && a > 0.4 ? portraitT : 0;
        drawn.push({ s, x, y, r, a, portrait });
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      for (const d of drawn) {
        const tw = reduced ? 1 : 0.9 + 0.1 * Math.sin(time * d.s.speed + d.s.phase);
        ctx.fillStyle = IVORY(Math.min(1, d.a * (0.7 + 0.3 * d.s.bright) * tw));
        ctx.beginPath();
        ctx.arc(d.x, d.y, Math.max(1, d.r * 0.55), 0, Math.PI * 2);
        ctx.fill();
      }

      // 6. Halos: answer entities (gold pulse), selection ring, hover ring.
      for (const d of drawn) {
        const id = d.s.e.id;
        if (p.answerIds.has(id)) {
          const pulse = reduced ? 0.5 : 0.5 + 0.5 * Math.sin(time * 2.4 + d.s.phase);
          ctx.strokeStyle = GOLD(0.35 + 0.35 * pulse);
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.r + 6 + pulse * 3, 0, Math.PI * 2);
          ctx.stroke();
        }
        if (id === p.selectedId) {
          const pulse = reduced ? 0 : Math.sin(time * 3);
          ctx.strokeStyle = GOLD(0.95);
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.r + 8 + pulse * 1.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = GOLD(0.3);
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.r + 15 + pulse * 2.5, 0, Math.PI * 2);
          ctx.stroke();
        } else if (id === hoverId) {
          ctx.strokeStyle = IVORY(0.85);
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.arc(d.x, d.y, d.r + 6, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // 7. Portraits at close zoom.
      const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
      const overlaps = (r: { x0: number; y0: number; x1: number; y1: number }) =>
        placed.some((q) => r.x0 < q.x1 && r.x1 > q.x0 && r.y0 < q.y1 && r.y1 > q.y0);
      const portraitSize = Math.min(88, 34 + (zr - 3) * 9);
      for (const d of drawn) {
        if (d.portrait <= 0) continue;
        const img = images.current.get(d.s.e.id);
        if (!img) continue;
        const R = portraitSize / 2;
        const cy0 = d.y - R - d.r - 6;
        ctx.save();
        ctx.globalAlpha = d.portrait * Math.min(1, d.a + 0.2);
        ctx.beginPath();
        ctx.arc(d.x, cy0, R, 0, Math.PI * 2);
        ctx.closePath();
        ctx.fillStyle = NIGHT(0.9);
        ctx.fill();
        ctx.clip();
        ctx.drawImage(img, d.x - R, cy0 - R, R * 2, R * 2);
        ctx.restore();
        ctx.globalAlpha = d.portrait;
        ctx.strokeStyle = d.s.e.id === p.selectedId ? GOLD(1) : GOLD(0.7);
        ctx.lineWidth = d.s.e.id === p.selectedId ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.arc(d.x, cy0, R, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
        placed.push({ x0: d.x - R, y0: cy0 - R, x1: d.x + R, y1: cy0 + R });
      }

      // 8. Cluster labels (wide view), fading out as you zoom in.
      const clusterAlpha = Math.max(0, Math.min(1, (2.4 - zr) / 0.9));
      clusterHit.current = [];
      if (clusterAlpha > 0.02) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const { c, wx, wy } of anchorsRef.current) {
          const x = sx(wx);
          const y = sy(wy) - 4;
          const dim = emph ? 0.5 : hc != null && hc !== c.id ? 0.45 : 1;
          ctx.font = '600 15px "DM Sans", system-ui, sans-serif';
          const tw = ctx.measureText(c.name).width;
          const rect = { x0: x - tw / 2 - 6, y0: y - 12, x1: x + tw / 2 + 6, y1: y + 22 };
          placed.push(rect);
          clusterHit.current.push({ id: c.id, x: rect.x0, y: rect.y0, w: rect.x1 - rect.x0, h: rect.y1 - rect.y0 });
          ctx.lineJoin = 'round';
          ctx.lineWidth = 4;
          ctx.strokeStyle = NIGHT(0.75 * clusterAlpha * dim);
          ctx.strokeText(c.name, x, y);
          ctx.fillStyle = labelColor(c.id, clusterAlpha * dim * (hc === c.id ? 1 : 0.92));
          ctx.fillText(c.name, x, y);
          ctx.font = '500 11px "DM Mono", ui-monospace, monospace';
          ctx.strokeText(`${c.size} entities`, x, y + 16);
          ctx.fillStyle = IVORY(0.55 * clusterAlpha * dim);
          ctx.fillText(`${c.size} entities`, x, y + 16);
        }
      }

      // 9. Entity labels with greedy collision avoidance.
      const labelAlpha = Math.max(0, Math.min(1, (zr - 1.35) / 0.6));
      const priority = (d: (typeof drawn)[number]) => {
        const id = d.s.e.id;
        if (id === p.selectedId) return 1e9;
        if (id === hoverId) return 9e8;
        if (p.answerIds.has(id)) return 8e8 + d.s.e.sourceCount;
        if (emph?.has(id)) return 7e8 + (emph.get(id) ?? 0) * 1e6;
        if (selNeighbors.has(id)) return 6e8;
        return d.s.e.sourceCount;
      };
      const ordered = [...drawn].sort((a, b) => priority(b) - priority(a));
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      for (const d of ordered) {
        const id = d.s.e.id;
        const forced = id === p.selectedId || id === hoverId || p.answerIds.has(id) || (emph?.has(id) ?? false) || selNeighbors.has(id);
        const la = forced ? 1 : labelAlpha * (emph ? 0.35 : 1);
        if (la < 0.03 || d.a < 0.2) continue;
        const name = displayName(d.s.e.name);
        const strong = id === p.selectedId || p.answerIds.has(id);
        ctx.font = `${strong ? 600 : 500} ${strong ? 13.5 : 12.5}px "DM Sans", system-ui, sans-serif`;
        const tw = ctx.measureText(name).width;
        const hasPortrait = d.portrait > 0.3;
        const lx = hasPortrait ? d.x - tw / 2 : d.x + d.r + 7;
        const ly = hasPortrait ? d.y + d.r + 12 : d.y;
        const rect = { x0: lx - 3, y0: ly - 9, x1: lx + tw + 3, y1: ly + 9 };
        if (!forced && overlaps(rect)) continue;
        if (!forced && (rect.x0 < 0 || rect.x1 > w || rect.y0 < 0 || rect.y1 > h)) continue;
        placed.push(rect);
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3.5;
        ctx.strokeStyle = NIGHT(0.8 * la);
        ctx.strokeText(name, lx, ly);
        ctx.fillStyle = strong ? GOLD(la) : IVORY(la * (0.75 + 0.25 * Math.min(1, d.a)));
        ctx.fillText(name, lx, ly);
      }

      // Tooltip follows its star while the camera moves.
      const tip = tooltipRef.current;
      if (tip && hoverId) {
        const d = drawn.find((x) => x.s.e.id === hoverId);
        if (d) {
          const tx = Math.min(w - 300, Math.max(8, d.x + 16));
          const ty = Math.max(8, Math.min(h - 120, d.y + 14));
          tip.style.transform = `translate(${tx}px, ${ty}px)`;
        }
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
    // The loop reads everything through refs.
  }, [dust]);

  // Refit the home view when the data arrives.
  useEffect(() => {
    fitted.current = false;
  }, [props.entities]);

  /* ---------------- interaction ---------------- */

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ moved: number; lastX: number; lastY: number; pinch: number | null } | null>(null);

  const hitTest = (mx: number, my: number) => {
    const { cx, cy, k } = cam.current;
    const { fx, fy } = focus();
    const zr = k / fitK(false);
    const scale = Math.min(2.4, Math.max(1, Math.sqrt(zr) * 0.95));
    const emph = propsRef.current.emphasis;
    let best: string | null = null;
    let bestD = Infinity;
    for (const s of starsRef.current) {
      const x = (s.wx - cx) * k + fx;
      const y = (s.wy - cy) * k + fy;
      const d = Math.hypot(x - mx, y - my);
      const reach = Math.max(11, s.r * scale + 7);
      const penalty = emph && !emph.has(s.e.id) ? 6 : 0;
      if (d < reach && d + penalty < bestD) {
        best = s.e.id;
        bestD = d + penalty;
      }
    }
    return best;
  };
  const clusterAt = (mx: number, my: number) =>
    clusterHit.current.find((r) => mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h)?.id ?? null;

  const local = (e: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  };

  const setHoverBoth = (id: string | null, cl: number | null) => {
    if (hoverRef.current !== id) {
      hoverRef.current = id;
      setHover(id);
    }
    if (hoverClusterRef.current !== cl) {
      hoverClusterRef.current = cl;
      setHoverCluster(cl);
    }
  };

  const zoomAt = (mx: number, my: number, factor: number) => {
    flight.current = null;
    const c = cam.current;
    const { fx, fy } = focus();
    const k2 = clampK(c.k * factor);
    const wx = (mx - fx) / c.k + c.cx;
    const wy = (my - fy) / c.k + c.cy;
    cam.current = { k: k2, cx: wx - (mx - fx) / k2, cy: wy - (my - fy) / k2 };
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { x, y } = local(e);
      zoomAt(x, y, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const hovered = hover ? props.entities.find((e) => e.id === hover) : undefined;
  const hoveredClusterName = hovered?.clusterId != null ? props.clusterNames.get(hovered.clusterId) : 'Outlier · unclustered';

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        role="application"
        aria-label="Semantic universe of Christmas folklore. Drag to pan, scroll to zoom, click a star to open it. Use the search box for keyboard access."
        className={`block h-full w-full touch-none outline-none ${hover || hoverCluster != null ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const pt = local(e);
          pointers.current.set(e.pointerId, pt);
          if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            drag.current = { moved: 99, lastX: pt.x, lastY: pt.y, pinch: a && b ? Math.hypot(a.x - b.x, a.y - b.y) : null };
          } else {
            drag.current = { moved: 0, lastX: pt.x, lastY: pt.y, pinch: null };
          }
          flight.current = null;
        }}
        onPointerMove={(e) => {
          const pt = local(e);
          if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, pt);
          const d = drag.current;
          if (d) {
            const [a, b] = [...pointers.current.values()];
            if (a && b && d.pinch) {
              const dist = Math.hypot(a.x - b.x, a.y - b.y);
              zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, dist / d.pinch);
              d.pinch = dist;
              return;
            }
            const dx = pt.x - d.lastX;
            const dy = pt.y - d.lastY;
            d.moved += Math.abs(dx) + Math.abs(dy);
            d.lastX = pt.x;
            d.lastY = pt.y;
            if (d.moved > 4) {
              cam.current = { ...cam.current, cx: cam.current.cx - dx / cam.current.k, cy: cam.current.cy - dy / cam.current.k };
              setHoverBoth(null, null);
              return;
            }
          }
          const id = hitTest(pt.x, pt.y);
          setHoverBoth(id, id ? null : clusterAt(pt.x, pt.y));
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          const d = drag.current;
          if (pointers.current.size > 0) return;
          drag.current = null;
          if (d && d.moved <= 4) {
            const pt = local(e);
            const id = hitTest(pt.x, pt.y);
            if (id) props.onSelect(id);
            else {
              const cl = clusterAt(pt.x, pt.y);
              if (cl != null) props.onClusterClick(cl);
              else props.onSelect(null);
            }
          }
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          drag.current = null;
        }}
        onPointerLeave={() => {
          if (!drag.current) setHoverBoth(null, null);
        }}
        onKeyDown={(e) => {
          const step = 60 / cam.current.k;
          const c = cam.current;
          if (e.key === 'ArrowLeft') cam.current = { ...c, cx: c.cx - step };
          else if (e.key === 'ArrowRight') cam.current = { ...c, cx: c.cx + step };
          else if (e.key === 'ArrowUp') cam.current = { ...c, cy: c.cy - step };
          else if (e.key === 'ArrowDown') cam.current = { ...c, cy: c.cy + step };
          else if (e.key === '+' || e.key === '=') flyTo({ ...c, k: c.k * 1.5 });
          else if (e.key === '-') flyTo({ ...c, k: c.k / 1.5 });
          else return;
          e.preventDefault();
        }}
      />
      <div
        ref={tooltipRef}
        aria-hidden="true"
        className="universe-tooltip pointer-events-none absolute left-0 top-0 w-72 rounded-lg px-3 py-2.5"
        style={{ opacity: hovered ? 1 : 0 }}
      >
        {hovered && (
          <>
            <div className="text-[15px] font-semibold leading-tight text-gold-bright">{displayName(hovered.name)}</div>
            <div className="mt-0.5 text-[11px] uppercase tracking-wider text-foreground/60">
              {typeLabel(hovered.type)} · {hoveredClusterName}
            </div>
            {hovered.short && <p className="mt-1.5 line-clamp-3 text-[13px] leading-snug text-foreground/85">{hovered.short}</p>}
          </>
        )}
      </div>
    </div>
  );
});
