import type { SoundEvent } from '@/music/performance/timeline';

/** Longest hop between two notes, in seconds. */
export const HOP_SEC = 0.32;

/** Where the star is: on note `from`, hopping toward note `to` (`p` 0..1 of the hop). */
export interface Ball {
  from: string;
  to: string;
  p: number;
  /** Index of the note the star last landed on (-1 before the first). */
  landed: number;
}

export function ballAt(notes: readonly Pick<SoundEvent, 'id' | 'startSec'>[], t: number, reduced: boolean): Ball | null {
  const first = notes[0];
  if (!first) return null;
  let i = -1;
  while (i + 1 < notes.length && (notes[i + 1]?.startSec ?? Infinity) <= t + 1e-6) i++;
  const cur = notes[Math.max(0, i)] ?? first;
  const nxt = i >= 0 ? notes[i + 1] : undefined;
  if (!nxt || reduced) return { from: cur.id, to: cur.id, p: 0, landed: i };
  // Wait on the note, then hop so the star lands exactly as the next note starts.
  const hop = Math.min(HOP_SEC, 0.6 * (nxt.startSec - cur.startSec));
  const p = Math.max(0, Math.min(1, (t - (nxt.startSec - hop)) / (hop || 1)));
  return { from: cur.id, to: nxt.id, p, landed: i };
}

