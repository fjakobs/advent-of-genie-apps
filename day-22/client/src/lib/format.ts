const intFmt = new Intl.NumberFormat('en-US');
const pctFmt = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 0 });

export const formatCount = (n: number) => intFmt.format(n);
/** Cosine similarity 0–1 shown as a percentage of closeness. */
export const formatSimilarity = (s: number) => pctFmt.format(s);
export const plural = (n: number, one: string, many = `${one}s`) => `${formatCount(n)} ${n === 1 ? one : many}`;

const TYPE_LABELS: Record<string, string> = {
  festival: 'Festival',
  tradition: 'Tradition',
  character: 'Character',
  symbol: 'Symbol',
  food: 'Food & drink',
  figure: 'Historical figure',
  legend: 'Legend',
  music: 'Music',
  event: 'Event',
  ritual: 'Ritual',
};
export const typeLabel = (t: string) => TYPE_LABELS[t] ?? t.charAt(0).toUpperCase() + t.slice(1);

/** Clean "Nisse (folklore)" → "Nisse" for display labels where the qualifier is noise. */
export const displayName = (name: string) => name.replace(/\s*\((folklore|holiday|mythology)\)\s*$/i, '');
