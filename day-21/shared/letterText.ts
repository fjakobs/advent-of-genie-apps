/**
 * Display rules for historical letter text.
 *
 * The words, spelling and grammar are kept as published. Three things change on screen only:
 * street addresses are withheld, slurs are masked, and lines the scanner turned into
 * stray characters are shown as an "illegible" marker instead of noise.
 */

const ADDRESS_RE =
  /\b\d{1,5}\s+(?:[NSEW]\.?\s+|North\s+|South\s+|East\s+|West\s+)?(?:[A-Za-z]+\.?\s+){0,2}(?:Street|St\.|Avenue|Ave\.?|Road|Drive|Boulevard|Blvd\.?)(?=[\s.,;]|$)/gi;
const SLUR_RE = /\bnigg\w*|\bpickaninn\w*|\bdarke?y\b/gi;

export const ADDRESS_MARK = '[address withheld]';
export const SLUR_MARK = '[offensive term]';

export function cleanForDisplay(text: string): { text: string; masked: boolean } {
  let masked = false;
  const out = text
    .replace(ADDRESS_RE, () => ADDRESS_MARK)
    .replace(SLUR_RE, () => {
      masked = true;
      return SLUR_MARK;
    });
  return { text: out, masked };
}

function isNoisyLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) return false;
  const tokens = trimmed.split(/\s+/);
  if (tokens.length === 1 && trimmed.length <= 3 && !/^(?:I|a|A|me|my|to|Oh)[.,!]?$/.test(trimmed)) return true;
  if (tokens.length < 3) return false;
  const tiny = tokens.filter((t) => t.replace(/[^A-Za-z]/g, '').length <= 2).length;
  const gappy = /\S\s{5,}\S/.test(line);
  return tiny / tokens.length > 0.6 || (gappy && tiny / tokens.length > 0.4);
}

export type LetterBlock = { kind: 'text'; text: string } | { kind: 'illegible' };

/** Joins wrapped scan lines into running text and marks garbled lines. */
export function toBlocks(raw: string): LetterBlock[] {
  const blocks: LetterBlock[] = [];
  let buffer: string[] = [];
  const flush = () => {
    if (buffer.length > 0) {
      blocks.push({ kind: 'text', text: buffer.join(' ').replace(/\s{2,}/g, ' ').trim() });
      buffer = [];
    }
  };
  for (const line of raw.split(/\r?\n/)) {
    if (line.trim().length === 0) continue;
    if (isNoisyLine(line)) {
      flush();
      if (blocks.at(-1)?.kind !== 'illegible') blocks.push({ kind: 'illegible' });
    } else {
      buffer.push(line.trim());
    }
  }
  flush();
  // Drop an "illegible" marker at the very start or end when it's only scanner debris
  while (blocks[0]?.kind === 'illegible') blocks.shift();
  while (blocks.at(-1)?.kind === 'illegible') blocks.pop();
  return blocks;
}

/** Plain readable text: cleaned, joined, garbled lines removed. */
export function readableText(raw: string): string {
  const { text } = cleanForDisplay(raw);
  return toBlocks(text)
    .map((b) => (b.kind === 'text' ? b.text : '[…]'))
    .join(' ');
}

/** Share of lines that look garbled (0–1). */
export function noiseRatio(raw: string): number {
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return 1;
  return lines.filter(isNoisyLine).length / lines.length;
}

export interface NewspaperCitation {
  section?: string;
  page?: string;
  column?: string;
}

/** Parses the archive's "section, page, column" citation such as "1,2,5". */
export function parseCitation(ref: string | null | undefined): NewspaperCitation | null {
  if (!ref) return null;
  const parts = ref.split(/[,\s]+/).filter(Boolean);
  if (parts.length !== 3 || !parts.every((p) => /^\d+$/.test(p))) return null;
  return { section: parts[0], page: parts[1], column: parts[2] };
}
