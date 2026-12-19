import type { Card } from '../../shared/types/poker';

export const RANKS = '23456789TJQKA';
export const SUITS = 'cdhs';

export function rankOf(card: Card): number {
  return RANKS.indexOf(card.charAt(0)) + 2;
}
export function suitOf(card: Card): string {
  return card.charAt(1);
}

export function fullDeck(): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) for (const r of RANKS) deck.push(r + s);
  return deck;
}

/** FNV-1a 32-bit hash for deriving numeric seeds from strings. */
export function hashString(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** sfc32 PRNG: small, fast, good statistical quality, fully deterministic. */
export function createRng(seed: string): () => number {
  let a = hashString(seed + ':a');
  let b = hashString(seed + ':b');
  let c = hashString(seed + ':c');
  let d = hashString(seed + ':d') | 1;
  const next = () => {
    a >>>= 0;
    b >>>= 0;
    c >>>= 0;
    d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  for (let i = 0; i < 16; i++) next();
  return next;
}

/** Fisher–Yates shuffle of a fresh deck for one hand. Same seed → same order. */
export function shuffledDeck(seed: string): Card[] {
  const rng = createRng(seed);
  const deck = fullDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = must(deck[i]);
    deck[i] = must(deck[j]);
    deck[j] = tmp;
  }
  return deck;
}

/** Returns the value or throws: for invariants the type system can't see. */
export function must<T>(v: T | null | undefined, what = 'value'): T {
  if (v === null || v === undefined) throw new Error(`Invariant failed: missing ${what}`);
  return v;
}
