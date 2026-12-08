export const toNum = (v: number | string | null | undefined): number => {
  const n = typeof v === 'string' ? parseFloat(v) : (v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

/** Compact signed currency, e.g. $12.4M, -$3.1M, $920K. */
export function money(value: number, opts: { sign?: boolean } = {}): string {
  const sign = value < 0 ? '-' : opts.sign && value > 0 ? '+' : '';
  const abs = Math.abs(value);
  let body: string;
  if (abs >= 1_000_000_000) body = `${(abs / 1_000_000_000).toFixed(1)}B`;
  else if (abs >= 1_000_000) body = `${(abs / 1_000_000).toFixed(1)}M`;
  else if (abs >= 1_000) body = `${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
  else body = abs.toFixed(0);
  return `${sign}$${body}`;
}

/** Precise currency, e.g. $53.20. */
export function price(value: number): string {
  return `$${value.toFixed(2)}`;
}

/** Compact integer, e.g. 2.4M, 812K, 940. */
export function count(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
  return Math.round(abs).toString();
}

export function pct(value: number, digits = 0): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function pctPts(value: number, digits = 0): string {
  return `${value.toFixed(digits)}%`;
}
