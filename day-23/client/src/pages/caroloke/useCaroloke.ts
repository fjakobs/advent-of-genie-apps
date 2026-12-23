import { useEffect, useReducer, useRef, useState } from 'react';
import { CarolokeEngine } from '@/music/audio/engine';
import type { LoadedSong } from '@/music/load';
import type { PerformanceTimeline } from '@/music/performance/timeline';
import type { Position, ScheduledNote } from '@/music/playback/scheduler';

let shared: CarolokeEngine | null = null;
/** One engine for the whole tab: a single AudioContext survives route changes. */
export function getEngine(): CarolokeEngine {
  shared ??= new CarolokeEngine();
  return shared;
}

/** Re-renders whenever the engine reports a state or mix change. */
export function useEngine(): CarolokeEngine {
  const engine = getEngine();
  const [, bump] = useReducer((x: number) => x + 1, 0);
  useEffect(() => engine.subscribe(bump), [engine]);
  return engine;
}

export interface Frame {
  pos: Position | null;
  active: ScheduledNote[];
}

/** Per-animation-frame playhead, read from the audible clock (not from timers). */
export function useFrame(engine: CarolokeEngine): Frame {
  const [frame, setFrame] = useState<Frame>({ pos: null, active: [] });
  const playing = engine.state === 'playing';
  const raf = useRef(0);
  useEffect(() => {
    if (!playing) return;
    const loop = () => {
      setFrame({ pos: engine.position(), active: engine.activeNotes() });
      raf.current = requestAnimationFrame(loop);
    };
    raf.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf.current);
  }, [engine, playing]);
  return playing ? frame : { pos: engine.position(), active: [] };
}

/** The line to show as "current" at song time t: the first line that hasn't finished. */
export function lineIndexAt(tl: PerformanceTimeline, t: number): number {
  const i = tl.phrases.findIndex((p) => t < p.endSec - 1e-6);
  return i === -1 ? tl.phrases.length - 1 : i;
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

export type PracticeMode = 'song' | 'from' | 'loop' | 'teach';

export interface SongState {
  song: LoadedSong | null;
  error: string | null;
  loading: boolean;
}
