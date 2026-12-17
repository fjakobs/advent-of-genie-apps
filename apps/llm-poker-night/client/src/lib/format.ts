const int = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });
const one = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const pct = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 0 });
const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const dateTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', second: '2-digit' });

export const fmt = {
  chips: (n: number) => int.format(n),
  signedChips: (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${int.format(Math.abs(n))}`,
  bb: (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${one.format(Math.abs(n))} BB`,
  decimal: (n: number | null) => (n === null ? '—' : one.format(n)),
  percent: (n: number | null) => (n === null ? '—' : pct.format(n)),
  tokens: (n: number) => compact.format(n),
  ms: (n: number) => (n < 1000 ? `${int.format(n)} ms` : `${one.format(n / 1000)} s`),
  dateTime: (iso: string | number) => dateTime.format(new Date(iso)),
  time: (ts: string | number) => time.format(new Date(ts)),
  count: (n: number) => int.format(n),
};
