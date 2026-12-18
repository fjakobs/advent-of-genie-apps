---
name: databricks-logo-overlay
description: Add the animated 3D Databricks logo as a corner watermark to a React app (AppKit/Vite or any React 18+ app). Use when asked to brand an app with the Databricks logo, add a Databricks watermark or badge, or reuse the Fractalbricks logo overlay in another app.
---

# Advent of Genie Apps — Databricks Logo Overlay

You are building one app in the Advent of Genie Apps collection. Follow this guide when the app-specific prompt asks for the animated Databricks logo watermark. It's a small, self-contained Three.js overlay: the Databricks stacked-layers mark built from real 3D bars, in brand red `#FF3621`, gently tilting in a viewport corner. It has its own canvas, renderer, camera and clock, so it never interacts with the app's rendering, state or routing. Copy the code below as written.

What you get:

- Fixed to a viewport corner, `pointer-events: none`, `aria-hidden`, so it never blocks clicks or screen readers.
- Stays visible in fullscreen: it moves itself into `document.fullscreenElement` and back.
- Respects `prefers-reduced-motion` (shows a still mark) and renders nothing without WebGL.
- Cleans up fully on unmount (geometry, material, GL context, canvas).
- Unlit material, so the brand colour is exact whatever the app does with tone mapping or light.

## Install

1. Add the dependencies with the app's package manager (pinned to the tested versions). `zod` is usually already there in AppKit apps.

   ```bash
   pnpm add three@0.187.0 zod
   pnpm add -D @types/three@0.187.0
   ```

   The client tsconfig must allow JSON imports (`resolveJsonModule`, on by default with Vite's `moduleResolution: "bundler"` templates).

2. Create the files below in `client/src/branding/`.

3. Mount it **once**, at the top of the app shell, outside any router or page:

   ```tsx
   import { BrandWatermark } from './branding/BrandWatermark';

   export default function App() {
     return (
       <>
         <BrandWatermark />
         {/* …the rest of the app… */}
       </>
     );
   }
   ```

4. Check the preview: a red mark about 52 px wide in the top-right corner, tilting slowly. Make sure it doesn't cover a control in that corner. If it does, move it with `corner` or `inset`. Never give the app's own controls `pointer-events: none` to work around it.

## Options

All props are optional.

| Prop | Default | Notes |
| --- | --- | --- |
| `size` | `52` | CSS pixels, square |
| `inset` | `18` | CSS pixels from both edges of the chosen corner |
| `corner` | `'top-right'` | `'top-left'`, `'bottom-right'`, `'bottom-left'` |
| `zIndex` | `2147483000` | Above app UI; lower it if a modal should cover the mark |
| `color` | `#FF3621` | Brand red. Use `#FFFFFF` only on red or very dark-red backgrounds |
| `animate` | `true` | `false` shows the still mark at its resting tilt |

```tsx
<BrandWatermark corner="bottom-left" size={40} inset={12} />
```

To change the mark's shape, edit `databricks-logo.json`, not the code: `layers`, `squareSize`, `layerSpacing`, `barThickness` and `topOpening` set the proportions; `rotationX/Y/Z` is the resting tilt in degrees; `animationAmplitude` (degrees) and `animationPeriod` (seconds) set the X-axis sway; `color` is the default colour. If you change the proportions, update the bar count in the test to match.

## Rules

- Mount exactly one instance per page. Each one owns a WebGL context.
- Don't render it inside a component that remounts often (route pages, modals). That rebuilds the GL context every time.
- Keep it decorative: no click handlers, links or text on the canvas.
- Lint-safe in AppKit apps: no literal palette classes, no `dangerouslySetInnerHTML`, no type assertions.

## `client/src/branding/databricks-logo.json`

```json
{
  "layers": 4,
  "squareSize": 2,
  "rotationX": 32.8,
  "rotationY": 45,
  "rotationZ": 0,
  "barThickness": 0.105,
  "layerSpacing": 0.52,
  "topOpening": 0.25,
  "animationAmplitude": 12,
  "animationPeriod": 8,
  "color": "#FF3621"
}
```

## `client/src/branding/logo-geometry.ts`

```ts
/**
 * Databricks logo as real Three.js geometry: square-section bars outlining stacked square layers.
 *
 * Local frame (before rotation): layers lie in the XZ plane, centred on the origin, Y up. After the
 * fixed 45° Y rotation the square reads as a diamond whose corners point at the viewer (front),
 * away (back), left and right:
 *   front = (-h, +h)   right = (+h, +h)   back = (+h, -h)   left = (-h, -h)    (x, z), h = size / 2
 *
 * Only the edges the logo silhouette needs are kept:
 * - top layer: the full square, except that the back-right edge stops `topOpening * squareSize`
 *   short of the right corner, leaving the opening at the top right of the mark;
 * - every lower layer: just the front chevron (left → front → right);
 * - vertical connectors between consecutive layers, alternating right, left, right, … from the top.
 *
 * This module is pure (no DOM, no clock) so it can be unit tested.
 */
import * as THREE from 'three';
import { z } from 'zod';

export const logoParamsSchema = z.object({
  layers: z.number().int().min(1),
  squareSize: z.number().positive(),
  rotationX: z.number(),
  rotationY: z.number(),
  rotationZ: z.number(),
  barThickness: z.number().positive(),
  layerSpacing: z.number().positive(),
  topOpening: z.number().min(0).max(1),
  animationAmplitude: z.number(),
  animationPeriod: z.number().positive(),
  color: z.string(),
});

export type LogoParams = z.infer<typeof logoParamsSchema>;

/** A straight bar between two points, with a square cross-section of side `t`. */
export interface Bar {
  from: THREE.Vector3;
  to: THREE.Vector3;
}

/** Y of layer `i`, counted from the top (0 = top layer), with the stack centred on the origin. */
export function layerY(p: LogoParams, i: number): number {
  return ((p.layers - 1) / 2 - i) * p.layerSpacing;
}

/** Bar centre-lines for the logo. Bars are extended by half a thickness at open ends by the mesher. */
export function logoBars(p: LogoParams): Bar[] {
  const h = p.squareSize / 2;
  const v = (x: number, y: number, zz: number) => new THREE.Vector3(x, y, zz);
  const bars: Bar[] = [];

  for (let i = 0; i < p.layers; i++) {
    const y = layerY(p, i);
    const front = v(-h, y, h);
    const right = v(h, y, h);
    const left = v(-h, y, -h);
    // Front chevron, present on every layer.
    bars.push({ from: left, to: front }, { from: front, to: right });

    if (i === 0) {
      // Back edges of the top layer. The back-left edge is whole; the back-right edge runs from the
      // back corner towards the right corner and stops short of it, leaving the opening at the
      // top right of the mark (where the first connector drops down).
      const back = v(h, y, -h);
      const cut = Math.min(p.topOpening * p.squareSize, p.squareSize);
      bars.push({ from: left, to: back });
      if (cut < p.squareSize) bars.push({ from: back, to: v(h, y, h - cut) });
    }
  }

  // Vertical connectors: right, left, right, …
  for (let i = 0; i < p.layers - 1; i++) {
    const onRight = i % 2 === 0;
    const x = onRight ? h : -h;
    const zz = onRight ? h : -h;
    bars.push({ from: v(x, layerY(p, i), zz), to: v(x, layerY(p, i + 1), zz) });
  }
  return bars;
}

/** Builds one merged-free group of box meshes sharing `material`. Caller owns disposal. */
export function buildLogo(p: LogoParams, material: THREE.Material): { group: THREE.Group; geometries: THREE.BufferGeometry[] } {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const t = p.barThickness;
  const yAxis = new THREE.Vector3(0, 1, 0);

  for (const bar of logoBars(p)) {
    const dir = new THREE.Vector3().subVectors(bar.to, bar.from);
    const length = dir.length();
    if (length === 0) continue;
    // Extend by the thickness so bars overlap cleanly at corners (square, mitre-free joints).
    const geometry = new THREE.BoxGeometry(t, length + t, t);
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.addVectors(bar.from, bar.to).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(yAxis, dir.normalize());
    group.add(mesh);
  }
  return { group, geometries };
}

const DEG = Math.PI / 180;

/** The calm architectural tilt: X oscillates sinusoidally, Y and Z stay fixed. Returns radians. */
export function logoRotation(p: LogoParams, elapsedSeconds: number): { x: number; y: number; z: number } {
  const xDeg = p.rotationX + p.animationAmplitude * Math.sin((2 * Math.PI * elapsedSeconds) / p.animationPeriod);
  return { x: xDeg * DEG, y: p.rotationY * DEG, z: p.rotationZ * DEG };
}
```

## `client/src/branding/BrandWatermark.tsx`

```tsx
/**
 * Application-level Databricks watermark.
 *
 * A fully independent overlay: its own canvas, WebGLRenderer, Scene and OrthographicCamera, its own
 * wall-clock animation loop. It shares nothing with the host app's rendering, state or routing, so
 * nothing the app does (camera moves, post-processing, pausing, scrubbing) ever touches it. Mount it
 * once in the app shell, outside the router.
 *
 * The canvas is created imperatively (not through JSX) so it can follow `document.fullscreenElement`
 * when any element goes fullscreen, without React owning its position in the DOM.
 */
import { useEffect } from 'react';
import * as THREE from 'three';
import rawParams from './databricks-logo.json';
import { buildLogo, logoParamsSchema, logoRotation } from './logo-geometry';

const params = logoParamsSchema.parse(rawParams);

/** Half extent of the orthographic frustum, in logo units. Fixed so the mark never rescales. */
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

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true });
    } catch {
      // No WebGL: branding is decorative, so the app carries on without it.
      return;
    }
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    renderer.setSize(size, size, false);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-FRUSTUM_HALF, FRUSTUM_HALF, FRUSTUM_HALF, -FRUSTUM_HALF, 0.1, 20);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);

    // Unlit, so the exact brand colour survives regardless of any lighting anywhere else.
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(color), toneMapped: false, fog: false });
    const { group, geometries } = buildLogo(params, material);
    // Euler 'XYZ' composes as Rx·Ry·Rz: vertices get the Y rotation first, then the X tilt.
    group.rotation.order = 'XYZ';
    scene.add(group);

    const host = () => document.fullscreenElement ?? document.body;
    host().appendChild(canvas);
    const onFullscreen = () => {
      const target = host();
      if (canvas.parentElement !== target) target.appendChild(canvas);
    };
    document.addEventListener('fullscreenchange', onFullscreen);

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const draw = (elapsedSeconds: number) => {
      const r = logoRotation(params, elapsedSeconds);
      group.rotation.set(r.x, r.y, r.z, 'XYZ');
      renderer.render(scene, camera);
    };

    // Own wall clock, independent of anything the host app animates.
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      draw((performance.now() - start) / 1000);
      raf = requestAnimationFrame(tick);
    };
    const run = () => {
      cancelAnimationFrame(raf);
      if (animate && !reducedMotion.matches) tick();
      else draw(0); // Still mark at its resting tilt.
    };
    run();
    reducedMotion.addEventListener('change', run);

    const onResize = () => {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
      renderer.setSize(size, size, false);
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
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, [size, inset, corner, zIndex, color, animate]);

  return null;
}
```

## `client/src/branding/tests/logo-geometry.test.ts`

Optional; add it if the app runs Vitest.

```ts
import { describe, expect, it } from 'vitest';
import rawParams from '../databricks-logo.json';
import { layerY, logoBars, logoParamsSchema, logoRotation } from '../logo-geometry';

const p = logoParamsSchema.parse(rawParams);
const h = p.squareSize / 2;

describe('Databricks logo geometry', () => {
  it('has a chevron per layer, two shortened back edges on top and three connectors', () => {
    // 4 layers × 2 front edges + 2 top back edges + 3 connectors.
    expect(logoBars(p)).toHaveLength(4 * 2 + 2 + 3);
  });

  it('leaves the top opening on the back-right edge, next to the right corner', () => {
    const top = layerY(p, 0);
    const back = { x: h, z: -h };
    const bars = logoBars(p).filter((b) => Math.abs(b.from.y - top) < 1e-9 && Math.abs(b.to.y - top) < 1e-9);
    const backRight = bars.filter((b) => b.from.x === h && b.to.x === h);
    expect(backRight).toHaveLength(1);
    // Starts at the back corner, ends topOpening * size before the right corner.
    const [edge] = backRight;
    expect(edge?.from.z).toBeCloseTo(back.z);
    expect(edge?.to.z).toBeCloseTo(h - p.topOpening * p.squareSize);
  });

  it('keeps the top-left back edge closed', () => {
    const top = layerY(p, 0);
    const backCorner = { x: h, z: -h };
    const ends = logoBars(p)
      .flatMap((b) => [b.from, b.to])
      .filter((v) => Math.abs(v.y - top) < 1e-9);
    const nearest = Math.min(...ends.map((v) => Math.hypot(v.x - backCorner.x, v.z - backCorner.z)));
    expect(nearest).toBeCloseTo(0);
  });

  it('alternates vertical connectors right, left, right', () => {
    const verticals = logoBars(p).filter((b) => b.from.x === b.to.x && b.from.z === b.to.z);
    expect(verticals.map((b) => (b.from.x > 0 ? 'right' : 'left'))).toEqual(['right', 'left', 'right']);
  });

  it('tilts only around X with the specified sinusoid', () => {
    const deg = Math.PI / 180;
    const q = p.animationPeriod / 4;
    expect(logoRotation(p, 0).x).toBeCloseTo(p.rotationX * deg);
    expect(logoRotation(p, q).x).toBeCloseTo((p.rotationX + p.animationAmplitude) * deg);
    expect(logoRotation(p, 3 * q).x).toBeCloseTo((p.rotationX - p.animationAmplitude) * deg);
    expect(logoRotation(p, 5).y).toBeCloseTo(45 * deg);
    expect(logoRotation(p, 5).z).toBe(0);
  });
});
```
