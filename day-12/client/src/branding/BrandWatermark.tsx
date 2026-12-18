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
 *
 * Reusable: this file, `logo-geometry.ts` and `databricks-logo.json` are packaged as the
 * `databricks-logo-overlay` skill in `skills/databricks-logo-overlay/template/`. Keep them in sync
 * (a test fails when they drift).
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
