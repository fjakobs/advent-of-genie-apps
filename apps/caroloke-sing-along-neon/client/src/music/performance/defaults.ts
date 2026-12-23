/**
 * Which performance each song plays with. The practice edition's default is the candidate that
 * won the blind audio evaluation (see CAROLOKE.md → Audio evaluation); a singer can switch back
 * to the original or keep a suggestion from "Improve playback" (stored on this device).
 */
import type { CarolokeEngine } from '../audio/engine';
import type { LoadedSong } from '../load';
import { buildPerformer } from './expression';
import { canonical, EXACT, PerformancePatch } from '../../../../shared/audio/performance';

/** Default performance of the practice edition (EXACT until an evaluated candidate wins). */
export const PRACTICE_DEFAULT: PerformancePatch = EXACT;

const KEY = 'caroloke.performance.';

export const songKeyOf = (song: LoadedSong) => (song.isPractice ? 'practice-edition' : `score:${song.timeline.scoreId}`);

export const defaultPatch = (song: LoadedSong): PerformancePatch => (song.isPractice ? PRACTICE_DEFAULT : EXACT);

export function activePatch(song: LoadedSong): PerformancePatch {
  try {
    const raw = localStorage.getItem(KEY + songKeyOf(song));
    if (raw) {
      const p = PerformancePatch.safeParse(JSON.parse(raw));
      if (p.success) return p.data;
    }
  } catch {
    /* fall back to the default */
  }
  return defaultPatch(song);
}

export function setActivePatch(song: LoadedSong, patch: PerformancePatch | null) {
  const key = KEY + songKeyOf(song);
  if (!patch || canonical(patch) === canonical(defaultPatch(song))) localStorage.removeItem(key);
  else localStorage.setItem(key, canonical(patch));
}

/** Installs the song's active performance on the live player. */
export function applyPerformance(engine: CarolokeEngine, song: LoadedSong, patch: PerformancePatch = activePatch(song)) {
  engine.setPerformer(buildPerformer(song.arrangement, song.timeline, patch));
}
