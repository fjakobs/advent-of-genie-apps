/**
 * Application-level Databricks watermark.
 *
 * The mark is the same 3D bar model as `logo-geometry.ts`, with the same resting tilt and sway, but it
 * is drawn on a plain 2D canvas instead of a second WebGL context. The material is a single unlit
 * colour, so the picture is exactly the silhouette of the bars: each bar's projected outline (the
 * convex hull of its eight corners) filled in the brand colour. Keeping it off WebGL means it can
 * never compete with the main renderer for GPU contexts or compositing.
 *
 * The canvas is created imperatively so it can follow `document.fullscreenElement`.
 */
import { useEffect } from 'react';
import * as THREE from 'three';
import rawParams from './databricks-logo.json';
import { buildLogo, logoParamsSchema, logoRotation } from './logo-geometry';

const params = logoParamsSchema.parse(rawParams);

/** Half extent of the orthographic view, in logo units. Fixed so the mark never rescales. */
const FRUSTUM_HALF = 1.85;

export type WatermarkCorner = 'top-right' | 'top-left' | 'bottom-right' | 'bottom-left';

export interface BrandWatermarkProps {
  /** On-screen size in CSS pixels. Default 52. */
  size?: number;
  /** Distance from the viewport edges in CSS pixels. Default 18. */
  inset?: number;
  /** Which viewport corner the mark sits in. Default 'top-right'. */
  corner?: WatermarkCorner;
  /** CSS z-index. Default: just under the maximum, so it stays above app UI. */
  zIndex?: number;
  /** Override the brand red, e.g. '#FFFFFF' on a red background. */
  color?: string;
  /** Gentle tilt animation. Default true; always off when the user prefers reduced motion. */
  animate?: boolean;
}

/** Convex hull (monotone chain) of 2D points, counter-clockwise. */
function hull(pts: THREE.Vector2[]): THREE.Vector2[] {
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: THREE.Vector2, a: THREE.Vector2, b: THREE.Vector2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: THREE.Vector2[] = [];
  for (const q of p) {
    while (lower.length >= 2) {
      const a = lower[lower.length - 2];
      const b = lower[lower.length - 1];
      if (!a || !b || cross(a, b, q) > 0) break;
      lower.pop();
    }
    lower.push(q);
  }
  const upper: THREE.Vector2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    if (!q) continue;
    while (upper.length >= 2) {
      const a = upper[upper.length - 2];
      const b = upper[upper.length - 1];
      if (!a || !b || cross(a, b, q) > 0) break;
      upper.pop();
    }
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

export function BrandWatermark({
  size = 52,
  inset = 18,
  corner = 'top-right',
  zIndex = 2147483000,
  color = params.color,
  animate = true,
}: BrandWatermarkProps = {}) {
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.brandWatermark = '';
    const [vertical, horizontal] = corner.split('-');
    Object.assign(canvas.style, {
      position: 'fixed',
      [vertical === 'bottom' ? 'bottom' : 'top']: `${inset}px`,
      [horizontal === 'left' ? 'left' : 'right']: `${inset}px`,
      width: `${size}px`,
      height: `${size}px`,
      pointerEvents: 'none',
      userSelect: 'none',
      zIndex: String(zIndex),
    });
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Geometry only; nothing is ever rendered through WebGL.
    const material = new THREE.MeshBasicMaterial();
    const { group, geometries } = buildLogo(params, material);
    group.rotation.order = 'XYZ';
    // buildLogo adds one child per geometry, in the same order.
    const corners: { obj: THREE.Object3D; list: THREE.Vector3[] }[] = [];
    geometries.forEach((g, i) => {
      const obj = group.children[i];
      g.computeBoundingBox();
      const b = g.boundingBox;
      if (!obj || !b) return;
      const list: THREE.Vector3[] = [];
      for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) list.push(new THREE.Vector3(x, y, z));
      corners.push({ obj, list });
    });

    let px = size;
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 3);
      px = Math.round(size * dpr);
      canvas.width = px;
      canvas.height = px;
    };
    fit();

    const host = () => document.fullscreenElement ?? document.body;
    host().appendChild(canvas);
    const onFullscreen = () => {
      const target = host();
      if (canvas.parentElement !== target) target.appendChild(canvas);
    };
    document.addEventListener('fullscreenchange', onFullscreen);

    const v = new THREE.Vector3();
    const draw = (elapsedSeconds: number) => {
      const r = logoRotation(params, elapsedSeconds);
      group.rotation.set(r.x, r.y, r.z, 'XYZ');
      group.updateMatrixWorld(true);
      ctx.clearRect(0, 0, px, px);
      ctx.fillStyle = color;
      const k = px / (FRUSTUM_HALF * 2);
      for (const { obj, list } of corners) {
        const pts = list.map((c) => {
          v.copy(c).applyMatrix4(obj.matrixWorld);
          return new THREE.Vector2(px / 2 + v.x * k, px / 2 - v.y * k);
        });
        const poly = hull(pts);
        const first = poly[0];
        if (!first) continue;
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        for (const q of poly.slice(1)) ctx.lineTo(q.x, q.y);
        ctx.closePath();
        ctx.fill();
      }
    };

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      draw((performance.now() - start) / 1000);
      raf = requestAnimationFrame(tick);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (animate && !reducedMotion.matches) tick();
      else draw(0);
    };
    run();
    reducedMotion.addEventListener('change', run);

    const onResize = () => {
      fit();
      if (!animate || reducedMotion.matches) draw(0);
    };
    window.addEventListener('resize', onResize);

    return () => {
      cancelAnimationFrame(raf);
      reducedMotion.removeEventListener('change', run);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('resize', onResize);
      for (const g of geometries) g.dispose();
      material.dispose();
      canvas.remove();
    };
  }, [size, inset, corner, zIndex, color, animate]);

  return null;
}
