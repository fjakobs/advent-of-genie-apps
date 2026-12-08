// FSRS-5 scheduler (default parameters), with exam-aware interval capping.

const W = [
  0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11,
  0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621,
];
const DECAY = -0.5;
const FACTOR = 19 / 81;
const DAY_MS = 86_400_000;

export type Rating = 1 | 2 | 3 | 4;

export interface CardState {
  stability: number;
  difficulty: number;
  reps: number;
  lapses: number;
  lastReview: Date | null;
  due: Date;
}

const w = (i: number): number => W[i] ?? 0;
const clampD = (d: number) => Math.min(10, Math.max(1, d));

export function retrievability(elapsedDays: number, stability: number): number {
  if (stability <= 0) return 0;
  return Math.pow(1 + (FACTOR * Math.max(0, elapsedDays)) / stability, DECAY);
}

/** Interval (days) at which predicted recall drops to `retention`. */
export function intervalFor(stability: number, retention: number): number {
  return (stability / FACTOR) * (Math.pow(retention, 1 / DECAY) - 1);
}

function initDifficulty(g: Rating): number {
  return clampD(w(4) - Math.exp(w(5) * (g - 1)) + 1);
}

function nextDifficulty(d: number, g: Rating): number {
  const delta = -w(6) * (g - 3);
  const dPrime = d + (delta * (10 - d)) / 9;
  return clampD(w(7) * initDifficulty(4) + (1 - w(7)) * dPrime);
}

function recallStability(d: number, s: number, r: number, g: Rating): number {
  const hard = g === 2 ? w(15) : 1;
  const easy = g === 4 ? w(16) : 1;
  return s * (1 + Math.exp(w(8)) * (11 - d) * Math.pow(s, -w(9)) * (Math.exp(w(10) * (1 - r)) - 1) * hard * easy);
}

function forgetStability(d: number, s: number, r: number): number {
  const sf = w(11) * Math.pow(d, -w(12)) * (Math.pow(s + 1, w(13)) - 1) * Math.exp(w(14) * (1 - r));
  return Math.min(sf, s);
}

function shortTermStability(s: number, g: Rating): number {
  return s * Math.exp(w(17) * (g - 3 + w(18)));
}

export interface ScheduleOptions {
  retention: number;
  examDate: Date | null;
}

export function schedule(card: CardState, g: Rating, now: Date, opts: ScheduleOptions): CardState {
  let stability: number;
  let difficulty: number;
  let lapses = card.lapses;

  if (card.reps === 0 || card.lastReview === null || card.stability <= 0) {
    stability = w(g - 1);
    difficulty = initDifficulty(g);
  } else {
    const elapsed = (now.getTime() - card.lastReview.getTime()) / DAY_MS;
    if (elapsed < 1) {
      stability = shortTermStability(card.stability, g);
    } else {
      const r = retrievability(elapsed, card.stability);
      stability = g === 1 ? forgetStability(card.difficulty, card.stability, r) : recallStability(card.difficulty, card.stability, r, g);
    }
    difficulty = nextDifficulty(card.difficulty, g);
  }
  if (g === 1) lapses += 1;
  stability = Math.max(0.05, stability);

  let due: Date;
  if (g === 1) {
    due = new Date(now.getTime() + 60_000);
  } else if (g === 2 && stability < 1) {
    due = new Date(now.getTime() + 10 * 60_000);
  } else {
    const days = Math.max(1, Math.round(intervalFor(stability, opts.retention)));
    due = new Date(now.getTime() + days * DAY_MS);
    // Before an exam, never schedule past the day before it, so every word gets a last review in time.
    if (opts.examDate && opts.examDate.getTime() > now.getTime() + DAY_MS) {
      const cap = opts.examDate.getTime() - DAY_MS;
      if (due.getTime() > cap) due = new Date(Math.max(now.getTime() + DAY_MS, cap));
    }
  }

  return { stability, difficulty, reps: card.reps + 1, lapses, lastReview: now, due };
}

export type Verdict = 'correct' | 'alternative' | 'accent' | 'spelling' | 'grammar' | 'partial' | 'incorrect';

/** Maps an evaluated answer to an FSRS rating; error type sets how much the interval shrinks. */
export function ratingFor(verdict: Verdict, opts: { fast: boolean; hinted: boolean }): Rating {
  if (opts.hinted) return verdict === 'incorrect' || verdict === 'partial' ? 1 : 2;
  switch (verdict) {
    case 'correct':
      return opts.fast ? 4 : 3;
    case 'alternative':
    case 'accent':
    case 'spelling':
    case 'grammar':
      return 2;
    case 'partial':
    case 'incorrect':
      return 1;
  }
}

export function isSemanticCorrect(v: Verdict): boolean {
  return v === 'correct' || v === 'alternative' || v === 'accent' || v === 'spelling' || v === 'grammar';
}

export function masteryLevel(stability: number, reps: number): 0 | 1 | 2 | 3 | 4 {
  if (reps === 0) return 0;
  if (stability < 3) return 1;
  if (stability < 10) return 2;
  if (stability < 30) return 3;
  return 4;
}

export const DAY = DAY_MS;
