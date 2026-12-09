const guard =
  (f: (n: number) => string) =>
  (v: string | number | null | undefined): string =>
    v == null || v === '' || !Number.isFinite(Number(v)) ? '—' : f(Number(v));

export const fmt = {
  int: guard((n) => Math.round(n).toLocaleString('en-US')),
  seconds: guard((n) => `${(n / 1000).toFixed(1)} s`),
  percent: guard((n) => `${Math.round(n)}%`),
};

export function fmtDate(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v.length === 10 ? `${v}T00:00:00Z` : v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

export function fmtTime(v: string | null | undefined): string {
  if (!v) return '—';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' });
}
