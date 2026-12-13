// Special-character input per language: direct characters, combining accent keys, and Greek transliteration.

export interface KeySet {
  chars: string[];
  marks: { label: string; mark: string }[];
  greek: boolean;
}

const M = {
  acute: '\u0301',
  grave: '\u0300',
  circ: '\u0342',
  smooth: '\u0313',
  rough: '\u0314',
  iota: '\u0345',
  diaer: '\u0308',
  macron: '\u0304',
  breve: '\u0306',
};

const SETS: Record<string, KeySet> = {
  de: { chars: ['ä', 'ö', 'ü', 'ß', 'Ä', 'Ö', 'Ü'], marks: [], greek: false },
  nl: { chars: ['é', 'ë', 'ï', 'ö', 'ü', 'è', 'ĳ'], marks: [], greek: false },
  fr: { chars: ['é', 'è', 'ê', 'ë', 'à', 'â', 'ç', 'î', 'ï', 'ô', 'û', 'ù', 'ü', 'œ', 'æ'], marks: [], greek: false },
  es: { chars: ['á', 'é', 'í', 'ó', 'ú', 'ñ', 'ü', '¿', '¡'], marks: [], greek: false },
  it: { chars: ['à', 'è', 'é', 'ì', 'ò', 'ù'], marks: [], greek: false },
  pt: { chars: ['á', 'â', 'ã', 'à', 'ç', 'é', 'ê', 'í', 'ó', 'ô', 'õ', 'ú'], marks: [], greek: false },
  la: {
    chars: ['ā', 'ē', 'ī', 'ō', 'ū', 'ȳ', 'ă', 'ĕ', 'ĭ', 'ŏ', 'ŭ', 'æ', 'œ'],
    marks: [
      { label: '¯', mark: M.macron },
      { label: '˘', mark: M.breve },
    ],
    greek: false,
  },
  grc: {
    chars: ['ς', 'ά', 'έ', 'ή', 'ί', 'ό', 'ύ', 'ώ', 'ἀ', 'ἁ', 'ῆ', 'ῶ', 'ᾳ', 'ῃ', 'ῳ'],
    marks: [
      { label: '´', mark: M.acute },
      { label: '`', mark: M.grave },
      { label: '῀', mark: M.circ },
      { label: '᾿', mark: M.smooth },
      { label: '῾', mark: M.rough },
      { label: 'ͅ', mark: M.iota },
      { label: '¨', mark: M.diaer },
    ],
    greek: true,
  },
  el: {
    chars: ['ά', 'έ', 'ή', 'ί', 'ό', 'ύ', 'ώ', 'ϊ', 'ϋ', 'ς'],
    marks: [
      { label: '´', mark: M.acute },
      { label: '¨', mark: M.diaer },
    ],
    greek: true,
  },
  sv: { chars: ['å', 'ä', 'ö'], marks: [], greek: false },
  da: { chars: ['æ', 'ø', 'å'], marks: [], greek: false },
  nb: { chars: ['æ', 'ø', 'å'], marks: [], greek: false },
  fi: { chars: ['ä', 'ö', 'å'], marks: [], greek: false },
  pl: { chars: ['ą', 'ć', 'ę', 'ł', 'ń', 'ó', 'ś', 'ź', 'ż'], marks: [], greek: false },
  cs: { chars: ['á', 'č', 'ď', 'é', 'ě', 'í', 'ň', 'ó', 'ř', 'š', 'ť', 'ú', 'ů', 'ý', 'ž'], marks: [], greek: false },
  tr: { chars: ['ç', 'ğ', 'ı', 'İ', 'ö', 'ş', 'ü'], marks: [], greek: false },
};

export function keySetFor(lang: string): KeySet | null {
  return SETS[lang.split('-')[0] ?? lang] ?? null;
}

const GREEK: Record<string, string> = {
  a: 'α', b: 'β', g: 'γ', d: 'δ', e: 'ε', z: 'ζ', h: 'η', q: 'θ', i: 'ι', k: 'κ', l: 'λ', m: 'μ', n: 'ν', c: 'ξ', o: 'ο', p: 'π',
  r: 'ρ', s: 'σ', t: 'τ', u: 'υ', f: 'φ', x: 'χ', y: 'ψ', w: 'ω', v: 'ϝ',
};

/** Converts Latin letters to Greek (beta-code style); final sigma at word ends. */
export function transliterateGreek(s: string): string {
  const mapped = [...s]
    .map((ch) => {
      const lower = ch.toLowerCase();
      const g = GREEK[lower];
      if (!g) return ch;
      return ch === lower ? g : g.toUpperCase();
    })
    .join('');
  return mapped.replace(/ς(?=\p{L})/gu, 'σ').replace(/σ(?=$|[\s.,;:!?·])/g, 'ς');
}

/** Inserts text or a combining mark at the caret; returns the new value and caret. */
export function insertAt(value: string, start: number, end: number, insert: string, isMark: boolean): { value: string; caret: number } {
  if (isMark) {
    const before = value.slice(0, start);
    const composed = (before + insert).normalize('NFC');
    const rest = value.slice(end);
    return { value: composed + rest, caret: composed.length };
  }
  const next = value.slice(0, start) + insert + value.slice(end);
  return { value: next.normalize('NFC'), caret: start + insert.length };
}
