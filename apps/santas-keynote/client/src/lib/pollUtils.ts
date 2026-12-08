import type { PollDef } from '../deck';
import type { PollResults } from './api';

/** Finds the leading option id for a poll (null on ties / no votes / slider). */
export function winnerOf(poll: PollDef, results: PollResults): string | null {
  if (poll.type === 'slider' || results.total === 0) return null;
  let best: string | null = null;
  let bestCount = -1;
  let tie = false;
  for (const opt of poll.options) {
    const c = results.counts[opt.id] ?? 0;
    if (c > bestCount) {
      best = opt.id;
      bestCount = c;
      tie = false;
    } else if (c === bestCount) {
      tie = true;
    }
  }
  return tie ? null : best;
}
