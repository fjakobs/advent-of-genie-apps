import type { ReactNode } from 'react';
import { cleanForDisplay, parseCitation, toBlocks } from '../../../shared/letterText';
import { giftRanges, LEXICON_BY_ID, type LexiconKind } from '../../../shared/lexicon';
import { formatDate, postmarkDay, sourcePageUrl } from '../lib/format';
import { cn } from '../lib/utils';
import { scanFor } from '../../../shared/scans';
import { ScanBadge, ScanPreview } from './ScanParts';

export interface LetterLike {
  letter_key: string;
  publication_date: string | null;
  letter_year: number | null;
  letter_text: string;
  newspaper_reference?: string | null;
  pdf_page?: number | null;
  source_url?: string | null;
}

interface Mark {
  start: number;
  end: number;
  ai: boolean;
  label: string;
}

/** Finds wish marks in one block of text: lexicon matches plus verbatim AI evidence. */
function findMarks(text: string, onlyIds: string[] | undefined, aiPhrases: string[], kinds: LexiconKind[]): Mark[] {
  const marks: Mark[] = [];
  const lower = text.toLowerCase();
  for (const phrase of aiPhrases) {
    const p = phrase.trim().toLowerCase();
    if (p.length < 3) continue;
    const at = lower.indexOf(p);
    if (at >= 0) marks.push({ start: at, end: at + p.length, ai: true, label: phrase });
  }
  for (const r of giftRanges(text, kinds)) {
    if (onlyIds && !onlyIds.includes(r.id)) continue;
    marks.push({ start: r.start, end: r.end, ai: false, label: LEXICON_BY_ID[r.id]?.label ?? r.id });
  }
  // Longest first, then drop overlaps
  marks.sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start));
  const out: Mark[] = [];
  for (const m of marks) {
    const last = out.at(-1);
    if (last && m.start < last.end) {
      if (m.end > last.end && !last.ai) last.end = m.end;
      continue;
    }
    out.push({ ...m });
  }
  return out;
}

function renderMarked(text: string, marks: Mark[]): ReactNode[] {
  const nodes: ReactNode[] = [];
  let cursor = 0;
  marks.forEach((m, i) => {
    if (m.start > cursor) nodes.push(text.slice(cursor, m.start));
    nodes.push(
      <mark key={i} className={m.ai ? 'wish-mark-ai' : 'wish-mark'} title={m.ai ? 'Wish identified by AI' : `Wish: ${m.label}`}>
        {text.slice(m.start, m.end)}
      </mark>,
    );
    cursor = m.end;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

export function Postmark({ date, year, className }: { date: string | null; year: number | null; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex h-20 w-20 shrink-0 rotate-[-12deg] flex-col items-center justify-center rounded-full border-2 border-accent/70 text-accent/80',
        className,
      )}
    >
      <span className="font-sans text-[9px] font-bold tracking-[0.2em]">DENTON</span>
      <span className="font-display text-lg leading-none">{year ?? '—'}</span>
      <span className="font-sans text-[9px] font-bold tracking-[0.15em]">{postmarkDay(date)}</span>
    </div>
  );
}

export function Citation({ letter, className }: { letter: LetterLike; className?: string }) {
  const cite = parseCitation(letter.newspaper_reference);
  const href = sourcePageUrl(letter.source_url, letter.pdf_page);
  return (
    <p className={cn('font-sans text-xs text-ink-faded', className)}>
      Published {formatDate(letter.publication_date)}
      {cite ? ` · Denton Record-Chronicle, section ${cite.section}, page ${cite.page}, column ${cite.column}` : ''}
      {href ? (
        <>
          {' · '}
          <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2 hover:text-ink">
            Archive transcription{letter.pdf_page ? `, p. ${letter.pdf_page}` : ''}
          </a>
        </>
      ) : null}
    </p>
  );
}

export function LetterBody({
  text,
  highlightIds,
  aiPhrases = [],
  kinds = ['gift'],
  size = 'full',
  clamp,
}: {
  text: string;
  highlightIds?: string[];
  aiPhrases?: string[];
  kinds?: LexiconKind[];
  size?: 'full' | 'compact';
  clamp?: boolean;
}) {
  const { text: cleaned, masked } = cleanForDisplay(text);
  const blocks = toBlocks(cleaned);
  return (
    <div className={cn('font-letter text-ink', size === 'full' ? 'text-lg leading-[1.85] sm:text-xl' : 'text-[15px] leading-7', clamp && 'line-clamp-5')}>
      {blocks.length === 0 ? <p className="italic text-ink-faded">This letter is illegible in the source.</p> : null}
      {blocks.map((b, i) =>
        b.kind === 'illegible' ? (
          <p key={i} className="my-2 font-sans text-xs italic text-ink-faded">
            [a line here is illegible in the source]
          </p>
        ) : (
          <p key={i} className="mb-3 last:mb-0">
            {renderMarked(b.text, findMarks(b.text, highlightIds, aiPhrases, kinds))}
          </p>
        ),
      )}
      {masked && size === 'full' ? (
        <p className="mt-4 font-sans text-xs text-ink-faded">A slur in the original letter is masked here.</p>
      ) : null}
    </div>
  );
}

/** A full sheet of historical correspondence. */
export function LetterSheet({
  letter,
  highlightIds,
  aiPhrases,
  kinds,
  size = 'full',
  footer,
  className,
  showScanPreview,
}: {
  letter: LetterLike;
  highlightIds?: string[];
  aiPhrases?: string[];
  kinds?: LexiconKind[];
  size?: 'full' | 'compact';
  footer?: ReactNode;
  className?: string;
  /** Show the original clipping inside a compact sheet when the letter has one. */
  showScanPreview?: boolean;
}) {
  const scan = scanFor(letter.letter_key);
  const withPreview = showScanPreview ?? size === 'compact';
  return (
    <article className={cn('letter-paper relative', size === 'full' ? 'px-6 py-8 sm:px-12 sm:py-12' : 'px-5 py-6', className)}>
      <div className="mb-5 flex items-start justify-between gap-4">
        <div>
          <p className="font-sans text-xs uppercase tracking-[0.12em] text-ink-faded">Letter to Santa · published</p>
          <p className={cn('font-display text-ink', size === 'full' ? 'text-2xl' : 'text-lg')}>{formatDate(letter.publication_date)}</p>
          {scan ? <ScanBadge className="mt-1.5" /> : null}
        </div>
        <Postmark date={letter.publication_date} year={letter.letter_year} className={size === 'compact' ? 'h-14 w-14 [&>span:first-child]:hidden' : ''} />
      </div>
      {scan && withPreview ? <ScanPreview scan={scan} size="sm" className="mb-4" /> : null}
      <LetterBody text={letter.letter_text} highlightIds={highlightIds} aiPhrases={aiPhrases} kinds={kinds} size={size} clamp={size === 'compact'} />
      {footer ? <div className="mt-6 border-t border-paper-edge pt-4">{footer}</div> : null}
    </article>
  );
}
