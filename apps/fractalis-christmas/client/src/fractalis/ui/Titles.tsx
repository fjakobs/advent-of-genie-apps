import type { CSSProperties } from 'react';
import { engine } from '../engine';
import { useEngine } from './useEngine';

/** In-film titles, timed by the journey. CSS animation is offset to the clock so seeks line up. */
export function Titles() {
  const snap = useEngine();
  const t = snap.time;
  const active = engine.journey.titles.filter((c) => t >= c.at && t < c.at + c.duration);
  if (snap.state === 'idle') return null;
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-live="polite">
      {active.map((c) => {
        const style: CSSProperties & Record<'--fx-dur', string> = {
          '--fx-dur': `${c.duration}s`,
          animationDelay: `${-(t - c.at)}s`,
          animationPlayState: snap.state === 'playing' ? 'running' : 'paused',
        };
        return (
          <h2
            key={`${c.text}-${c.at}-${snap.revision}`}
            style={style}
            className={
              c.kind === 'title'
                ? 'fx-title fx-glow pl-[0.3em] text-center text-3xl font-extralight tracking-[0.3em] text-foreground sm:text-6xl lg:text-7xl'
                : 'fx-title fx-glow mt-[40vh] pl-[0.35em] text-center text-xl font-light tracking-[0.35em] text-foreground sm:text-3xl'
            }
          >
            {c.text}
          </h2>
        );
      })}
    </div>
  );
}
