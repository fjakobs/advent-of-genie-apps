import type { Card } from '../../shared/types/poker';
import { must, rankOf, suitOf } from './cards';

export const CATEGORY_NAMES = [
  'High card',
  'Pair',
  'Two pair',
  'Three of a kind',
  'Straight',
  'Flush',
  'Full house',
  'Four of a kind',
  'Straight flush',
] as const;

export interface HandValue {
  /** [category, tiebreak ranks...] compared lexicographically. */
  score: number[];
  name: string;
  best: Card[];
}

const RANK_NAMES: Record<number, string> = {
  2: 'Twos', 3: 'Threes', 4: 'Fours', 5: 'Fives', 6: 'Sixes', 7: 'Sevens', 8: 'Eights',
  9: 'Nines', 10: 'Tens', 11: 'Jacks', 12: 'Queens', 13: 'Kings', 14: 'Aces',
};
const HIGH_NAMES: Record<number, string> = {
  2: 'Two', 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven', 8: 'Eight',
  9: 'Nine', 10: 'Ten', 11: 'Jack', 12: 'Queen', 13: 'King', 14: 'Ace',
};

export function compareScores(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Highest card of a straight in these distinct ranks (desc), or 0. Handles the wheel A-2-3-4-5. */
function straightHigh(ranksDesc: number[]): number {
  const set = new Set(ranksDesc);
  if (set.has(14)) set.add(1);
  for (let high = 14; high >= 5; high--) {
    let ok = true;
    for (let k = 0; k < 5; k++) if (!set.has(high - k)) { ok = false; break; }
    if (ok) return high;
  }
  return 0;
}

/** Scores exactly five cards. */
export function evaluateFive(cards: Card[]): HandValue {
  const ranks = cards.map(rankOf).sort((x, y) => y - x);
  const flush = cards.every((c) => suitOf(c) === suitOf(must(cards[0])));
  const sHigh = straightHigh([...new Set(ranks)]);
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // Groups sorted by count desc, then rank desc.
  const groups = [...counts.entries()].sort((x, y) => y[1] - x[1] || y[0] - x[0]);
  const g0 = must(groups[0]);
  const g1 = groups[1];
  const byGroups = groups.map((g) => g[0]);
  const ordered = [...cards].sort((x, y) => {
    const cx = counts.get(rankOf(x)) ?? 0;
    const cy = counts.get(rankOf(y)) ?? 0;
    return cy - cx || rankOf(y) - rankOf(x);
  });

  if (flush && sHigh) {
    return { score: [8, sHigh], name: sHigh === 14 ? 'Royal flush' : `Straight flush, ${HIGH_NAMES[sHigh]} high`, best: ordered };
  }
  if (g0[1] === 4) return { score: [7, ...byGroups], name: `Four of a kind, ${RANK_NAMES[g0[0]]}`, best: ordered };
  if (g0[1] === 3 && g1 && g1[1] === 2)
    return { score: [6, ...byGroups], name: `Full house, ${RANK_NAMES[g0[0]]} full of ${RANK_NAMES[g1[0]]}`, best: ordered };
  if (flush) return { score: [5, ...ranks], name: `Flush, ${HIGH_NAMES[must(ranks[0])]} high`, best: ordered };
  if (sHigh) return { score: [4, sHigh], name: `Straight, ${HIGH_NAMES[sHigh]} high`, best: ordered };
  if (g0[1] === 3) return { score: [3, ...byGroups], name: `Three of a kind, ${RANK_NAMES[g0[0]]}`, best: ordered };
  if (g0[1] === 2 && g1 && g1[1] === 2)
    return { score: [2, ...byGroups], name: `Two pair, ${RANK_NAMES[g0[0]]} and ${RANK_NAMES[g1[0]]}`, best: ordered };
  if (g0[1] === 2) return { score: [1, ...byGroups], name: `Pair of ${RANK_NAMES[g0[0]]}`, best: ordered };
  return { score: [0, ...ranks], name: `High card, ${HIGH_NAMES[must(ranks[0])]}`, best: ordered };
}

/** Best five-card hand from 5–7 cards. */
export function evaluateBest(cards: Card[]): HandValue {
  if (cards.length < 5) throw new Error('Need at least five cards');
  let best: HandValue | null = null;
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const v = evaluateFive([must(cards[a]), must(cards[b]), must(cards[c]), must(cards[d]), must(cards[e])]);
            if (!best || compareScores(v.score, best.score) > 0) best = v;
          }
  if (!best) throw new Error('No hand');
  return best;
}
