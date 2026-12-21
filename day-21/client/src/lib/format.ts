const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** "1917-12-17" → "December 17, 1917" (no timezone shifts). */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Date unknown';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return 'Date unknown';
  const month = MONTHS[Number(m[2]) - 1];
  if (!month) return 'Date unknown';
  return `${month} ${Number(m[3])}, ${m[1]}`;
}

/** "1917-12-17" → "DEC 17" */
export function postmarkDay(iso: string | null | undefined): string {
  const m = iso ? /^(\d{4})-(\d{2})-(\d{2})/.exec(iso) : null;
  if (!m) return '';
  const month = MONTHS[Number(m[2]) - 1];
  return month ? `${month.slice(0, 3).toUpperCase()} ${Number(m[3])}` : '';
}

const intFmt = new Intl.NumberFormat('en-US');

export function fmtInt(v: number | string | null | undefined): string {
  const n = Number(v);
  return v == null || !Number.isFinite(n) ? '—' : intFmt.format(n);
}

/** 0–1 ratio → "17%" (one decimal under 10%). */
export function fmtShare(v: number | string | null | undefined): string {
  const n = Number(v);
  if (v == null || !Number.isFinite(n)) return '—';
  const pct = n * 100;
  return pct < 10 && pct > 0 ? `${pct.toFixed(1)}%` : `${Math.round(pct)}%`;
}

export function yearsAgo(year: number): number {
  return new Date().getFullYear() - year;
}

/** Link to the page of the source PDF, when the source and page are known. */
export function sourcePageUrl(sourceUrl: string | null | undefined, pdfPage: number | string | null | undefined): string | null {
  if (!sourceUrl || !/^https:\/\//.test(sourceUrl)) return null;
  const page = Number(pdfPage);
  return Number.isFinite(page) && page > 0 ? `${sourceUrl}#page=${page}` : sourceUrl;
}
