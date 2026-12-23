/**
 * Exact rational numbers for musical positions and durations, in quarter-note units.
 * Always normalized: denominator > 0 and gcd(|n|, d) = 1.
 */
export interface Rat {
  readonly n: number;
  readonly d: number;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

export function rat(n: number, d = 1): Rat {
  if (!Number.isInteger(n) || !Number.isInteger(d) || d === 0) {
    throw new RangeError(`Invalid rational ${n}/${d}`);
  }
  const sign = d < 0 ? -1 : 1;
  const g = gcd(n, d);
  return { n: (sign * n) / g, d: Math.abs(d) / g };
}

export const ZERO: Rat = rat(0);
export const ONE: Rat = rat(1);

export const add = (a: Rat, b: Rat): Rat => rat(a.n * b.d + b.n * a.d, a.d * b.d);
export const sub = (a: Rat, b: Rat): Rat => rat(a.n * b.d - b.n * a.d, a.d * b.d);
export const mul = (a: Rat, b: Rat): Rat => rat(a.n * b.n, a.d * b.d);
export const div = (a: Rat, b: Rat): Rat => {
  if (b.n === 0) throw new RangeError('Division by zero');
  return rat(a.n * b.d, a.d * b.n);
};
export const cmp = (a: Rat, b: Rat): number => a.n * b.d - b.n * a.d;
export const eq = (a: Rat, b: Rat): boolean => a.n === b.n && a.d === b.d;
export const lt = (a: Rat, b: Rat): boolean => cmp(a, b) < 0;
export const le = (a: Rat, b: Rat): boolean => cmp(a, b) <= 0;
export const gt = (a: Rat, b: Rat): boolean => cmp(a, b) > 0;
export const max = (a: Rat, b: Rat): Rat => (cmp(a, b) >= 0 ? a : b);
export const min = (a: Rat, b: Rat): Rat => (cmp(a, b) <= 0 ? a : b);
export const toNumber = (a: Rat): number => a.n / a.d;
export const ratToString = (a: Rat): string => (a.d === 1 ? `${a.n}` : `${a.n}/${a.d}`);
export const isZero = (a: Rat): boolean => a.n === 0;
