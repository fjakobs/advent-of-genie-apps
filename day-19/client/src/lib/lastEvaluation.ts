import { useSyncExternalStore } from 'react';

const KEY = 'poker-night:last-eval';
const listeners = new Set<() => void>();

export function setLastEvaluation(id: string) {
  localStorage.setItem(KEY, id);
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Id of the evaluation the spectator last opened, so views can link to it. */
export function useLastEvaluation(): string | null {
  return useSyncExternalStore(subscribe, () => localStorage.getItem(KEY));
}
