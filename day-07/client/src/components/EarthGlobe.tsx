import { useEffect, useRef, useState } from 'react';
import { GlobeScene, webglAvailable } from '@/lib/globe/scene';
import type { Tuning } from '@/lib/globe/tuning';

export interface EarthGlobeProps {
  kp: number | null;
  sunTimeMs: number;
  autoRotate: boolean;
  reducedMotion: boolean;
  resetToken: number;
  /** Look overrides (the /design page); defaults come from DEFAULT_TUNING. */
  tuning?: Partial<Tuning>;
  /** Pixels covered by UI on the left/right; the globe is centred in the space between. */
  insetLeft?: number;
  insetRight?: number;
  /** When true, the planet appears and the intro plays (it waits for loading if needed). */
  introStart?: boolean;
  onWebglChange?: (ok: boolean) => void;
  /** Called once the textures have loaded and the first frame has rendered. */
  onReady?: () => void;
}

/** Full-bleed interactive Three.js Earth. Falls back to a static illustration without WebGL. */
export default function EarthGlobe({
  kp,
  sunTimeMs,
  autoRotate,
  reducedMotion,
  resetToken,
  tuning,
  insetLeft = 0,
  insetRight = 0,
  introStart = true,
  onWebglChange,
  onReady,
}: EarthGlobeProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GlobeScene | null>(null);
  const [failed, setFailed] = useState(() => !webglAvailable());
  const initial = useRef({ reducedMotion, tuning });
  const readyRef = useRef(onReady);
  useEffect(() => {
    readyRef.current = onReady;
  });

  useEffect(() => {
    onWebglChange?.(!failed);
  }, [failed, onWebglChange]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || failed) return;
    let scene: GlobeScene;
    try {
      scene = new GlobeScene(host, {
        quality: 'high',
        reducedMotion: initial.current.reducedMotion,
        tuning: initial.current.tuning,
        onReady: () => readyRef.current?.(),
        onFrame: ({ poleScreen }) => {
          const el = labelRef.current;
          if (!el) return;
          el.style.transform = `translate(${poleScreen.x}px, ${poleScreen.y}px)`;
          el.style.opacity = poleScreen.visible ? '1' : '0';
        },
      });
    } catch {
      // WebGL context could not be created; show the static fallback instead.
      queueMicrotask(() => setFailed(true));
      return;
    }
    sceneRef.current = scene;
    const canvas = host.querySelector('canvas');
    const onLost = (e: Event) => {
      e.preventDefault();
      setFailed(true);
    };
    canvas?.addEventListener('webglcontextlost', onLost);
    return () => {
      canvas?.removeEventListener('webglcontextlost', onLost);
      scene.dispose();
      sceneRef.current = null;
    };
  }, [failed]);

  useEffect(() => sceneRef.current?.setKp(kp), [kp, failed]);
  useEffect(() => sceneRef.current?.setSunTime(sunTimeMs), [sunTimeMs, failed]);
  useEffect(() => sceneRef.current?.setAutoRotate(autoRotate), [autoRotate, failed]);
  useEffect(() => {
    if (introStart) sceneRef.current?.startIntro();
  }, [introStart, failed]);
  useEffect(() => sceneRef.current?.setInsets(insetLeft, insetRight), [insetLeft, insetRight, failed]);
  useEffect(() => {
    if (tuning) sceneRef.current?.setTuning(tuning);
  }, [tuning, failed]);
  useEffect(() => sceneRef.current?.setReducedMotion(reducedMotion), [reducedMotion, failed]);
  useEffect(() => {
    if (resetToken > 0) sceneRef.current?.resetCamera();
  }, [resetToken]);

  if (failed) {
    return (
      <div className="absolute inset-0 flex items-center justify-center p-6" role="img" aria-label="Static Earth illustration: 3D graphics are unavailable on this device">
        <div className="relative aspect-square w-[min(70vw,60vh)] rounded-full bg-gradient-to-br from-chart-1/60 via-background to-background shadow-[0_0_80px_var(--chart-1)]">
          <div className="absolute inset-[6%] rounded-full border-4 border-chart-5/50 [clip-path:inset(0_0_70%_0)]" />
          <span className="absolute left-1/2 top-[8%] -translate-x-1/2 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
            Santa HQ · North Pole
          </span>
        </div>
        <p className="absolute bottom-4 max-w-sm text-center text-sm text-muted-foreground">
          3D graphics (WebGL) aren&rsquo;t available here, so the globe is shown as a simple picture. Readiness and data still work.
        </p>
      </div>
    );
  }

  return (
    <div className="absolute inset-0">
      <div
        ref={hostRef}
        className="absolute inset-0 cursor-grab active:cursor-grabbing"
        role="img"
        aria-label="Interactive 3D Earth seen from space over the Arctic, with an illustrative aurora driven by the Kp index. Drag to rotate, scroll or pinch to zoom."
      />
      <div
        ref={labelRef}
        className="pointer-events-none absolute left-0 top-0 transition-opacity duration-300"
        aria-hidden="true"
      >
        <span className="-translate-x-1/2 -translate-y-[160%] inline-block whitespace-nowrap rounded-full border border-primary/60 bg-background/70 px-2 py-0.5 text-xs font-semibold text-primary backdrop-blur-sm">
          Santa HQ · North Pole
        </span>
      </div>
    </div>
  );
}
