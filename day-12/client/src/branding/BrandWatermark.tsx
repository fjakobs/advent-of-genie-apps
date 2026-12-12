/**
 * Application-level Databricks watermark.
 *
 * A fully independent overlay: its own canvas, WebGLRenderer, Scene and OrthographicCamera, its own
 * wall-clock animation loop. It shares nothing with the engine, player, studio state, composition,
 * scene registry or serialisation, so camera moves, lighting, fog, post-processing, transitions,
 * pausing and scrubbing never touch it. Mounted once in the app shell, outside the router.
 *
 * The canvas is created imperatively (not through JSX) so it can follow `document.fullscreenElement`
 * when the presentation stage goes fullscreen, without React owning its position in the DOM.
 */
import { useEffect } from 'react';
import * as THREE from 'three';
import rawParams from './databricks-logo.json';
import { buildLogo, logoParamsSchema, logoRotation } from './logo-geometry';

const params = logoParamsSchema.parse(rawParams);

/** On-screen size of the watermark, in CSS pixels, and its inset from the viewport corner. */
const SIZE_PX = 52;
const INSET_PX = 18;
/** Half extent of the orthographic frustum, in logo units. Fixed so the mark never rescales. */
const FRUSTUM_HALF = 1.85;

export function BrandWatermark() {
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.dataset.brandWatermark = '';
    Object.assign(canvas.style, {
      position: 'fixed',
      top: `${INSET_PX}px`,
      right: `${INSET_PX}px`,
      width: `${SIZE_PX}px`,
      height: `${SIZE_PX}px`,
      pointerEvents: 'none',
      userSelect: 'none',
      zIndex: '2147483000',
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
    renderer.setSize(SIZE_PX, SIZE_PX, false);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-FRUSTUM_HALF, FRUSTUM_HALF, FRUSTUM_HALF, -FRUSTUM_HALF, 0.1, 20);
    camera.position.set(0, 0, 10);
    camera.lookAt(0, 0, 0);

    // Unlit, so the exact brand red survives regardless of any lighting anywhere else.
    const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(params.color), toneMapped: false, fog: false });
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

    const onResize = () => renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 3));
    window.addEventListener('resize', onResize);

    // Own wall clock, independent of the composition timeline.
    const start = performance.now();
    let raf = 0;
    const tick = () => {
      const elapsedSeconds = (performance.now() - start) / 1000;
      const r = logoRotation(params, elapsedSeconds);
      group.rotation.set(r.x, r.y, r.z, 'XYZ');
      renderer.render(scene, camera);
      raf = requestAnimationFrame(tick);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('fullscreenchange', onFullscreen);
      window.removeEventListener('resize', onResize);
      for (const g of geometries) g.dispose();
      material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    };
  }, []);

  return null;
}
