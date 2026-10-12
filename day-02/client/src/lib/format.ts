// Formatting helpers. All numeric data is right-aligned and uses tabular
// numerals per the design system's tables-and-charts guidance.

const n = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0));

export function int(v: unknown): string {
  return n(v).toLocaleString('en-US', { maximumFractionDigits: 0 });
}

export function dec(v: unknown, digits = 1): string {
  return n(v).toLocaleString('en-US', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function usd(v: unknown, digits = 0): string {
  return n(v).toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function compact(v: unknown): string {
  const value = n(v);
  if (Math.abs(value) >= 1000) {
    return value.toLocaleString('en-US', {
      notation: 'compact',
      maximumFractionDigits: 1,
    });
  }
  return int(value);
}

export function compactUsd(v: unknown): string {
  const value = n(v);
  if (Math.abs(value) >= 1000) {
    return (
      '$' +
      value.toLocaleString('en-US', {
        notation: 'compact',
        maximumFractionDigits: 1,
      })
    );
  }
  return usd(value);
}

/** Minutes → "12m" or "1h 05m". */
export function minutes(v: unknown): string {
  const total = Math.round(n(v));
  if (total < 60) return `${total}m`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${h}h ${m.toString().padStart(2, '0')}m`;
}
