/**
 * Verses printed as plain text below the music ("3. No more let sin…"): fitted to the tune's
 * sung slots so the player can sing them after the verses printed under the staves.
 */
import type { ReadEvent, SystemReading } from './schema';

export interface PrintedStanza {
  number: number | null;
  text: string;
}

export interface FittedStanza {
  verse: number;
  syllables: { text: string; syllabic: ReadEvent['lyrics'][number]['syllabic'] }[];
}

type Syl = FittedStanza['syllables'][number];

/** The staff/voice carrying the most verse-1 syllables: the sung tune. */
function melodyVoice(readings: SystemReading[]): string | null {
  const counts = new Map<string, number>();
  for (const r of readings)
    for (const m of r.measures)
      for (const v of m.voices)
        for (const e of v.events)
          if (!e.grace && e.lyrics.some((l) => l.verse === 1 && l.text.trim())) {
            const k = `${v.staff}:${v.voice}`;
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
  let best: string | null = null;
  let most = 0;
  for (const [k, c] of counts) if (c > most) [best, most] = [k, c];
  return best;
}

/** The tune's sung slots in order: every melody event with a verse-1 syllable. */
export function melodySlots(readings: SystemReading[]): ReadEvent[] {
  const voice = melodyVoice(readings);
  if (!voice) return [];
  const out: ReadEvent[] = [];
  for (const r of readings)
    for (const m of r.measures)
      for (const v of m.voices) {
        if (`${v.staff}:${v.voice}` !== voice) continue;
        for (const e of v.events) if (!e.grace && e.lyrics.some((l) => l.verse === 1 && l.text.trim())) out.push(e);
      }
  return out;
}

/** Highest verse number printed under the staves. */
export function printedVerses(readings: SystemReading[]): number {
  let most = 0;
  for (const e of melodySlots(readings)) for (const l of e.lyrics) if (l.text.trim()) most = Math.max(most, l.verse);
  return most;
}

/** The stanzas still to fit, numbered: printed numbers kept, unnumbered ones continue the count. */
export function numberStanzas(stanzas: PrintedStanza[], underStaves: number): { verse: number; text: string }[] {
  const out: { verse: number; text: string }[] = [];
  let next = underStaves + 1;
  for (const s of stanzas) {
    const text = s.text.trim();
    if (!text) continue;
    const verse = s.number ?? next;
    if (verse <= underStaves || verse > 12 || out.some((o) => o.verse === verse)) continue;
    out.push({ verse, text });
    next = verse + 1;
  }
  return out.sort((a, b) => a.verse - b.verse);
}

/** The slot list the fitting model sees: slot number and the syllables already sung there. */
export function slotText(slots: ReadEvent[]): string {
  return slots
    .map((e, i) => {
      const sung = [...e.lyrics]
        .filter((l) => l.text.trim())
        .sort((a, b) => a.verse - b.verse)
        .map((l) => `v${l.verse} "${l.text.trim()}${l.syllabic === 'begin' || l.syllabic === 'middle' ? '-' : ''}"`)
        .join(', ');
      return `${i + 1}: ${sung}`;
    })
    .join('\n');
}

const letters = (s: string) => s.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The words a fitted verse sings: syllables joined into words; "‿" between whole words splits them. */
function sungWords(syllables: Syl[], known: Set<string>): string[] {
  const out: string[] = [];
  let word = '';
  for (const s of syllables) {
    if (!s.text.trim()) continue;
    if (s.syllabic === 'single') {
      // "ev‿ry" is one elided word; "and‿the" is two words sung on one note.
      out.push(...(known.has(letters(s.text)) ? [s.text] : s.text.split('‿')));
      continue;
    }
    word += s.text;
    if (s.syllabic === 'end') {
      out.push(word);
      word = '';
    }
  }
  if (word) out.push(word);
  return out.map(letters).filter(Boolean);
}

/**
 * Why a fitted verse can't be used, or null when it fits: one syllable per slot, every printed word
 * sung in order, and nothing sung that isn't printed (repeats of printed words, as in a refrain, are fine).
 */
export function fitProblem(syllables: Syl[], slots: number, printed: string): string | null {
  if (syllables.length !== slots) return `It has ${syllables.length} syllables for ${slots} slots.`;
  const want = printed.split(/\s+/).map(letters).filter(Boolean);
  const known = new Set(want);
  const sung = sungWords(syllables, known);
  const extra = sung.find((w) => !known.has(w));
  if (extra) return `It sings "${extra}", which is not in the printed verse.`;
  let i = 0;
  for (const w of sung) if (w === want[i]) i++;
  if (i < want.length) return `It leaves out or reorders the printed words from "${want[i]}" on.`;
  return null;
}

/** Readings with the fitted verses added as lyrics on the tune's slots (inputs untouched). */
export function withStanzas(readings: SystemReading[], stanzas: FittedStanza[]): SystemReading[] {
  if (stanzas.length === 0) return readings;
  const copy = structuredClone(readings);
  const slots = melodySlots(copy);
  for (const st of stanzas)
    st.syllables.forEach((syl, i) => {
      const e = slots[i];
      const text = syl.text.trim();
      if (!e || !text || e.lyrics.some((l) => l.verse === st.verse)) return;
      e.lyrics.push({ verse: st.verse, text, syllabic: syl.syllabic, extend: false });
    });
  return copy;
}
