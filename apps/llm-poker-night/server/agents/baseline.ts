import type { ActionType, Card } from '../../shared/types/poker';
import { createRng, rankOf, suitOf } from '../poker/cards';
import { evaluateBest } from '../poker/evaluator';
import type { LegalActions } from '../poker/engine';

/** Preflop strength 0..1 from a simplified Chen formula. */
function preflopStrength(hole: Card[]): number {
  const [a, b] = hole;
  if (!a || !b) return 0;
  const hi = Math.max(rankOf(a), rankOf(b));
  const lo = Math.min(rankOf(a), rankOf(b));
  const base = hi === 14 ? 10 : hi === 13 ? 8 : hi === 12 ? 7 : hi === 11 ? 6 : hi / 2;
  let score = base;
  if (hi === lo) score = Math.max(5, base * 2);
  else {
    if (suitOf(a) === suitOf(b)) score += 2;
    const gap = hi - lo - 1;
    score -= gap === 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
    if (gap <= 1 && hi < 12) score += 1;
  }
  return Math.max(0, Math.min(1, score / 20));
}

/** Postflop strength 0..1 from made-hand category with a small kicker adjustment. */
function postflopStrength(hole: Card[], board: Card[]): number {
  const v = evaluateBest([...hole, ...board]);
  const cat = v.score[0] ?? 0;
  const boardOnly = board.length >= 5 ? evaluateBest(board).score[0] ?? 0 : -1;
  const plays = cat > boardOnly ? 1 : 0.6; // hand improves on the board
  const table = [0.15, 0.45, 0.65, 0.75, 0.82, 0.86, 0.92, 0.97, 0.99];
  return (table[cat] ?? 0.1) * plays;
}

/**
 * Deterministic rule-based player: same seed and state → same decision.
 * Raises strong hands, calls when the price fits its strength, checks or folds otherwise.
 */
export function baselineDecision(opts: {
  hole: Card[];
  board: Card[];
  legal: LegalActions;
  pot: number;
  bigBlind: number;
  seed: string;
}): { action: ActionType; amount?: number; reasoning: string } {
  const { legal, pot, bigBlind } = opts;
  const rng = createRng(opts.seed);
  const strength = opts.board.length ? postflopStrength(opts.hole, opts.board) : preflopStrength(opts.hole);
  const potOdds = legal.toCall > 0 ? legal.toCall / (pot + legal.toCall) : 0;
  const jitter = (rng() - 0.5) * 0.1;
  const s = strength + jitter;
  const has = (a: ActionType) => legal.actions.includes(a);

  if (s > 0.72) {
    const target = Math.round(Math.max(pot * 0.75, bigBlind * 3));
    if (has('raise') && legal.minRaiseTo !== null && legal.maxRaiseTo !== null) {
      return { action: 'raise', amount: Math.min(legal.maxRaiseTo, Math.max(legal.minRaiseTo, legal.minRaiseTo + target)), reasoning: 'Strong hand: raise for value.' };
    }
    if (has('bet') && legal.minBet !== null && legal.maxBet !== null) {
      return { action: 'bet', amount: Math.min(legal.maxBet, Math.max(legal.minBet, target)), reasoning: 'Strong hand: bet for value.' };
    }
    if (has('call')) return { action: 'call', reasoning: 'Strong hand: call.' };
    if (has('all_in')) return { action: 'all_in', reasoning: 'Strong hand: all-in.' };
  }
  if (s > 0.45 && has('bet') && legal.minBet !== null && legal.maxBet !== null && rng() < 0.4) {
    return { action: 'bet', amount: Math.min(legal.maxBet, Math.max(legal.minBet, Math.round(pot * 0.5))), reasoning: 'Decent hand: probe bet.' };
  }
  if (has('check')) return { action: 'check', reasoning: 'Check when it is free.' };
  if (has('call') && s > potOdds + 0.12) return { action: 'call', reasoning: 'Price fits hand strength: call.' };
  return { action: 'fold', reasoning: 'Too expensive for this hand: fold.' };
}
