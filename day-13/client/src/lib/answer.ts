export const VERDICTS = ['correct', 'alternative', 'accent', 'spelling', 'grammar', 'partial', 'incorrect'] as const;
export type Verdict = (typeof VERDICTS)[number];

const ARTICLES: Record<string, string[]> = {
  de: ['der', 'die', 'das', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer'],
  nl: ['de', 'het', 'een', "'t"],
  fr: ['le', 'la', 'les', "l'", 'un', 'une', 'des'],
  es: ['el', 'la', 'los', 'las', 'un', 'una'],
  it: ['il', 'lo', 'la', 'i', 'gli', 'le', "l'", 'un', 'uno', 'una', "un'"],
  pt: ['o', 'a', 'os', 'as', 'um', 'uma'],
  sv: ['en', 'ett'],
  grc: ['ὁ', 'ἡ', 'τό', 'τὸ', 'οἱ', 'αἱ', 'τά', 'τὰ'],
  el: ['ο', 'η', 'το', 'οι', 'τα'],
  en: ['the', 'a', 'an', 'to'],
};

export function stripDiacritics(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
}

export function normalize(s: string): string {
  return s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[’`´]/g, "'")
    .replace(/ς/g, 'σ')
    .replace(/["“”„«»]/g, '')
    .replace(/[.!?;:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Splits a textbook answer into accepted variants: "to carry, to bring (off)" → several forms. */
export function variants(expected: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of expected) {
    if (ch === '(' || ch === '[') depth++;
    if (ch === ')' || ch === ']') depth = Math.max(0, depth - 1);
    if (depth === 0 && (ch === ',' || ch === ';' || ch === '/')) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  const out = new Set<string>();
  const add = (s: string) => {
    const n = normalize(s);
    if (n) out.add(n);
  };
  add(expected);
  for (const p of parts) {
    add(p);
    add(p.replace(/\([^)]*\)|\[[^\]]*\]/g, ''));
    add(p.replace(/[()[\]]/g, ''));
  }
  return [...out];
}

/** True when the answer holds no content word: only articles (and "to" in English). */
export function onlyArticles(answer: string, lang: string): boolean {
  const list = ARTICLES[lang.split('-')[0] ?? lang] ?? [];
  const extra = lang.startsWith('en') ? ['to'] : [];
  const tokens = normalize(answer)
    .split(/[\s']+/)
    .filter(Boolean);
  if (!tokens.length) return true;
  const words = new Set([...list, ...extra].map((a) => a.replace(/'$/, '')));
  return tokens.every((t) => words.has(t));
}

function stripArticle(s: string, lang: string): string {
  const list = ARTICLES[lang.split('-')[0] ?? lang];
  if (!list) return s;
  for (const a of list) {
    if (a.endsWith("'") && s.startsWith(a)) return s.slice(a.length).trim();
    if (s.startsWith(`${a} `)) return s.slice(a.length + 1).trim();
  }
  return s;
}

export function levenshtein(a: string, b: string): number {
  const A = [...a];
  const B = [...b];
  // Optimal string alignment: a swapped pair of letters ("gril") counts as one typo.
  let before: number[] = [];
  let prev = Array.from({ length: B.length + 1 }, (_, i) => i);
  for (let i = 1; i <= A.length; i++) {
    const cur = [i];
    for (let j = 1; j <= B.length; j++) {
      const cost = A[i - 1] === B[j - 1] ? 0 : 1;
      let v = Math.min((prev[j] ?? 0) + 1, (cur[j - 1] ?? 0) + 1, (prev[j - 1] ?? 0) + cost);
      if (i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) v = Math.min(v, (before[j - 2] ?? 0) + 1);
      cur[j] = v;
    }
    before = prev;
    prev = cur;
  }
  return prev[B.length] ?? 0;
}

export interface LocalResult {
  verdict: Verdict;
  /** Whether the local check is certain; otherwise ask the AI. */
  conclusive: boolean;
  closest: string;
}

export function localEvaluate(answer: string, expected: string, lang: string, strictAccents: boolean): LocalResult {
  const a = normalize(answer);
  const vs = variants(expected);
  const closestOf = () =>
    vs.reduce((best, v) => (levenshtein(stripDiacritics(a), stripDiacritics(v)) < levenshtein(stripDiacritics(a), stripDiacritics(best)) ? v : best), vs[0] ?? '');
  if (!a) return { verdict: 'incorrect', conclusive: true, closest: vs[0] ?? '' };
  if (vs.includes(a)) return { verdict: 'correct', conclusive: true, closest: a };

  const base = lang.split('-')[0] ?? lang;
  // English infinitive "to" and articles are not graded.
  if (base === 'en') {
    const sa = stripArticle(a, 'en');
    if (vs.some((v) => stripArticle(v, 'en') === sa)) return { verdict: 'correct', conclusive: true, closest: a };
  }

  const bare = stripDiacritics(a);
  const accentMatch = vs.find((v) => stripDiacritics(v) === bare);
  if (accentMatch) {
    // Latin macrons are length marks, rarely required in typed answers.
    const lenient = !strictAccents || base === 'la';
    return { verdict: lenient ? 'correct' : 'accent', conclusive: true, closest: accentMatch };
  }

  const articleMatch = vs.find((v) => stripArticle(v, base) === stripArticle(a, base) && stripArticle(v, base) !== v);
  if (articleMatch) return { verdict: 'grammar', conclusive: true, closest: articleMatch };
  const articleMatch2 = vs.find((v) => stripDiacritics(stripArticle(v, base)) === stripDiacritics(stripArticle(a, base)));
  if (articleMatch2) return { verdict: 'grammar', conclusive: true, closest: articleMatch2 };

  const closest = closestOf();
  const dist = levenshtein(stripDiacritics(a), stripDiacritics(closest));
  const len = Math.max([...closest].length, 1);
  const verdict: Verdict = dist <= Math.max(1, Math.round(len * 0.25)) ? 'spelling' : 'incorrect';
  return { verdict, conclusive: false, closest };
}

export type DiffPart = { text: string; kind: 'same' | 'diff' };

/** Character alignment of `target` against `source`: marks target characters the source got wrong or missed. */
export function diffMarks(source: string, target: string): DiffPart[] {
  const S = [...source.toLowerCase()];
  const Traw = [...target];
  const T = Traw.map((c) => c.toLowerCase());
  const dp: number[][] = Array.from({ length: S.length + 1 }, () => new Array<number>(T.length + 1).fill(0));
  for (let i = S.length - 1; i >= 0; i--) {
    const row = dp[i];
    const next = dp[i + 1];
    if (!row || !next) continue;
    for (let j = T.length - 1; j >= 0; j--) {
      row[j] = S[i] === T[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const marks: boolean[] = new Array<boolean>(T.length).fill(true);
  let i = 0;
  let j = 0;
  while (i < S.length && j < T.length) {
    if (S[i] === T[j]) {
      marks[j] = false;
      i++;
      j++;
    } else if ((dp[i + 1]?.[j] ?? 0) >= (dp[i]?.[j + 1] ?? 0)) i++;
    else j++;
  }
  const parts: DiffPart[] = [];
  Traw.forEach((ch, k) => {
    const kind = marks[k] && ch.trim() ? 'diff' : 'same';
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += ch;
    else parts.push({ text: ch, kind });
  });
  return parts;
}
