const bad = (n: number | null | undefined): n is null | undefined => n == null || Number.isNaN(n);

export function money(n: number | null | undefined, cents = false): string {
  if (bad(n)) return '—';
  return n.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  });
}

export function rating(avg: number | null | undefined, count: number | null | undefined): string {
  if (bad(count) || count === 0 || bad(avg)) return 'No reviews yet';
  return `${avg.toFixed(2)} · ${count} ${count === 1 ? 'review' : 'reviews'}`;
}

export function plural(n: number | null | undefined, one: string, many = `${one}s`): string {
  if (bad(n)) return '—';
  return `${n} ${n === 1 ? one : many}`;
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Tidies raw listing titles like "Cabin in Innsbruck" without changing their meaning. */
export function displayTitle(title: string): string {
  return title.trim();
}
