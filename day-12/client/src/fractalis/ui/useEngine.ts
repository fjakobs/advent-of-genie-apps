import { useSyncExternalStore } from 'react';
import { engine, type EngineSnapshot } from '../engine';

const subscribe = (fn: () => void) => engine.subscribe(fn);

export function useEngine(): EngineSnapshot {
  return useSyncExternalStore(subscribe, engine.getSnapshot);
}

export function formatTime(t: number): string {
  const s = Math.max(0, Math.floor(t));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
