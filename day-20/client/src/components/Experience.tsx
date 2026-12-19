import { Skeleton } from '@databricks/appkit-ui/react';
import { useEffect, useRef, useState } from 'react';
import { clearanceReport } from '../cinematic/clearance';
import { Director } from '../cinematic/director';
import type { WorldId } from '../engine/types';
import { loadSettings } from '../editor/settings-store';

interface ExperienceProps {
  onDirector: (d: Director | null) => void;
}

/** Full-screen canvas that hosts the three nested worlds. */
export function Experience({ onDirector }: ExperienceProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    let director: Director;
    try {
      director = new Director(canvas);
    } catch (err) {
      console.error('Could not start the 3D view', err);
      requestAnimationFrame(() => setStatus('error'));
      return;
    }
    let cancelled = false;
    director.effects = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const size = (): void => director.resize(Math.max(1, wrap.clientWidth), Math.max(1, wrap.clientHeight));
    size();
    const ro = new ResizeObserver(size);
    ro.observe(wrap);
    // Keep the loading screen up while every shader, texture and shadow map is prepared, so the
    // first run plays as smoothly as the later ones.
    void director.engine
      .warmUp()
      .catch((err: unknown) => console.warn('Warm-up incomplete', err))
      .then(() => {
        if (cancelled) return;
        director.start();
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            if (!cancelled) setStatus('ready');
          }),
        );
      });
    void loadSettings().then((saved) => {
      if (!cancelled && saved) director.applySettings(saved.settings);
    });
    onDirector(director);
    if (import.meta.env.DEV) {
      const d = director;
      Object.assign(window, { director: d, clearance: (world: WorldId, pad?: number) => clearanceReport(d, world, pad) });
    }
    return () => {
      cancelled = true;
      ro.disconnect();
      onDirector(null);
      director.dispose();
    };
  }, [onDirector]);

  return (
    <div ref={wrapRef} className="absolute inset-0">
      <canvas ref={canvasRef} className="block h-full w-full touch-none" aria-label="The Infinite Snow Globe, a looping flight through three nested worlds" />
      {status === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-background">
          <Skeleton className="h-56 w-56 rounded-full" />
          <p className="text-sm text-muted-foreground">Shaking the snow globe…</p>
        </div>
      )}
      {status === 'error' && (
        <div className="absolute inset-0 flex items-center justify-center bg-background p-6">
          <div className="glass-panel max-w-md rounded-xl p-6 text-center">
            <h2 className="text-lg font-semibold">The snow globe can&rsquo;t open here</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              This browser couldn&rsquo;t start 3D graphics (WebGL 2). Try a recent Chrome, Edge, Firefox or Safari with hardware acceleration turned on.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
