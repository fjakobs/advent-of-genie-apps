import { Link, useParams } from 'react-router';
import { z } from 'zod';
import { Button, Skeleton, useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { LEXICON_BY_ID, matchLexicon } from '../../../shared/lexicon';
import { cleanForDisplay } from '../../../shared/letterText';
import { formatDate, sourcePageUrl, yearsAgo } from '../lib/format';
import { Citation, LetterSheet } from '../components/LetterSheet';
import { ScanViewer } from '../components/ScanViewer';
import { NEWSPAPER_NAME, SCAN_ATTRIBUTION, SCAN_RIGHTS, SCAN_TERMS_URL, samePage, scanFor, type LetterScan } from '../../../shared/scans';
import { ScanPreview } from '../components/ScanParts';

const AiWish = z.object({
  original_wish: z.string().nullish(),
  normalized_gift: z.string().nullish(),
  category: z.string().nullish(),
  intended_recipient: z.string().nullish(),
  evidence: z.string().nullish(),
});
const AiLabel = z.object({ label: z.string().nullish(), evidence: z.string().nullish() });

function parseJsonArray<T>(raw: string | null | undefined, schema: z.ZodType<T>): T[] {
  if (!raw) return [];
  try {
    const parsed = z.array(schema).safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function inText(text: string, phrase: string | null | undefined): boolean {
  return !!phrase && phrase.trim().length > 2 && text.toLowerCase().includes(phrase.trim().toLowerCase());
}

/** Other scanned letters printed on the same newspaper page. */
function AlsoOnPage({ scan }: { scan: LetterScan }) {
  const others = samePage(scan);
  if (others.length === 0) return null;
  return (
    <div className="mt-6">
      <p className="font-sans text-xs uppercase tracking-[0.12em] text-muted-foreground">Also on this page</p>
      <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {others.map((o) => (
          <li key={o.letterKey}>
            <Link
              to={`/letters/${o.letterKey}`}
              className="block border border-border transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-ring"
              aria-label={`Another letter from page ${o.newspaperPage}, column ${o.newspaperColumn}`}
            >
              {o.crop || o.region ? (
                <ScanPreview scan={o} size="sm" className="min-h-24 p-2" />
              ) : (
                <span className="flex min-h-24 items-center justify-center bg-card p-3 text-center text-xs text-muted-foreground">
                  Letter in column {o.newspaperColumn} (no clipping)
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LetterPage() {
  const { key = '' } = useParams();
  const detail = useAnalyticsQuery('letter_detail', { key: sql.string(key) });
  const related = useAnalyticsQuery('related_letters', { key: sql.string(key) });
  const row = detail.data?.[0];

  if (detail.loading && !row) {
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-12 sm:px-6 lg:px-8">
        <Skeleton className="mx-auto h-[480px] max-w-2xl bg-paper-edge/50" />
      </div>
    );
  }
  const keyScan = scanFor(key);
  if (detail.error && keyScan) {
    // The scan is bundled with the app, so it can still be shown when the transcription can't be fetched
    return (
      <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
        <Link to="/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
          Back to the mailroom
        </Link>
        <h1 className="mt-6 font-display text-4xl">Letter to Santa, {formatDate(keyScan.newspaperDate)}</h1>
        <div className="mt-6 grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-start">
          <div>
            <ScanViewer scan={keyScan} />
            <AlsoOnPage scan={keyScan} />
          </div>
          <p className="text-sm text-destructive lg:pt-9">The transcription couldn’t be fetched from the archive. Reload the page to try again.</p>
        </div>
      </div>
    );
  }
  if (detail.error || !row) {
    return (
      <div className="mx-auto max-w-xl px-4 py-24 text-center">
        <p className="font-display text-3xl">{detail.error ? 'This letter couldn’t be fetched' : 'This letter isn’t in the archive'}</p>
        <Button asChild className="mt-6">
          <Link to="/">Back to the mailroom</Link>
        </Button>
      </div>
    );
  }

  const letter = { ...row, letter_year: Number(row.letter_year), pdf_page: Number(row.pdf_page) };
  const text = cleanForDisplay(letter.letter_text).text;
  const aiWishes = parseJsonArray(row.ai_wishes_json, AiWish).filter((w) => inText(text, w.evidence) || inText(text, w.original_wish));
  const aiThemes = parseJsonArray(row.ai_themes_json, AiLabel).filter((t) => inText(text, t.evidence));
  const aiRefs = parseJsonArray(row.ai_references_json, AiLabel).filter((t) => inText(text, t.evidence));
  const matched = matchLexicon(text);
  const gifts = matched.filter((id) => LEXICON_BY_ID[id]?.kind === 'gift');
  const themes = matched.filter((id) => LEXICON_BY_ID[id]?.kind === 'theme');
  const aiPhrases = aiWishes.flatMap((w) => [w.original_wish ?? '', w.evidence ?? '']).filter((p) => inText(text, p));
  const pageUrl = sourcePageUrl(row.source_url, row.pdf_page);
  const scan = scanFor(letter.letter_key);

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6 lg:px-8 lg:py-14">
      <Link to="/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
        Back to the mailroom
      </Link>
      <div className={scan ? 'mt-6 space-y-12' : 'mt-6 grid grid-cols-1 gap-10 lg:grid-cols-12'}>
        {scan ? (
          <div>
            <h1 className="font-display text-4xl">Letter to Santa, {formatDate(letter.publication_date)}</h1>
            <p className="mb-6 mt-1 text-muted-foreground">
              The newspaper page as printed, beside the transcription. Written {yearsAgo(letter.letter_year)} years ago.
            </p>
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-2 lg:items-start">
              <div>
                <ScanViewer scan={scan} />
                <AlsoOnPage scan={scan} />
              </div>
              <div className="lg:pt-9">
                <p className="mb-2 font-sans text-xs uppercase tracking-[0.12em] text-muted-foreground">Transcription</p>
                <LetterSheet letter={letter} aiPhrases={aiPhrases} showScanPreview={false} className="letter-rise" footer={<Citation letter={letter} />} />
              </div>
            </div>
          </div>
        ) : (
          <div className="lg:col-span-8">
            <h1 className="sr-only">Letter to Santa published {formatDate(letter.publication_date)}</h1>
            <p className="mb-4 font-display text-xl italic text-muted-foreground">
              Written {yearsAgo(letter.letter_year)} years ago
            </p>
            <LetterSheet letter={letter} aiPhrases={aiPhrases} className="letter-rise" footer={<Citation letter={letter} />} />
          </div>
        )}
        <aside className={scan ? 'grid grid-cols-1 gap-10 md:grid-cols-3' : 'space-y-8 lg:col-span-4 lg:pt-12'}>
          <section>
            <h2 className="font-display text-2xl">Wishes in this letter</h2>
            {gifts.length === 0 && aiWishes.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">No gifts recognised in this letter.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {aiWishes.map((w, i) => (
                  <li key={`ai-${i}`} className="border-b border-border pb-2">
                    <span className="font-letter">{w.original_wish ?? w.normalized_gift}</span>
                    {w.intended_recipient && !/^(self|writer|me|child)$/i.test(w.intended_recipient) ? (
                      <span className="block text-xs text-muted-foreground">for {w.intended_recipient}</span>
                    ) : null}
                  </li>
                ))}
                {aiWishes.length === 0
                  ? gifts.map((id) => (
                      <li key={id} className="border-b border-border pb-2">
                        <Link to={`/time-machine?item=${id}`} className="font-letter hover:underline">
                          {LEXICON_BY_ID[id]?.label}
                        </Link>
                        <span className="block text-xs text-muted-foreground">{LEXICON_BY_ID[id]?.category}</span>
                      </li>
                    ))
                  : null}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              {aiWishes.length > 0
                ? 'Wishes extracted by AI and checked against the letter’s own words.'
                : 'Wishes found by matching the letter’s words against a list of period gifts.'}
            </p>
          </section>

          {themes.length > 0 || aiThemes.length > 0 || aiRefs.length > 0 ? (
            <section>
              <h2 className="font-display text-2xl">Beyond the gifts</h2>
              <ul className="mt-3 space-y-2">
                {themes.map((id) => (
                  <li key={id} className="font-letter">
                    {LEXICON_BY_ID[id]?.label}
                  </li>
                ))}
                {aiThemes.map((t, i) => (
                  <li key={`t-${i}`} className="font-letter">
                    <span className="capitalize">{t.label}</span>
                    <span className="block text-xs text-muted-foreground">“{t.evidence}”</span>
                  </li>
                ))}
                {aiRefs.map((t, i) => (
                  <li key={`r-${i}`} className="font-letter">
                    {t.label}
                    <span className="block text-xs text-muted-foreground">“{t.evidence}”</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="border-t border-border pt-6 text-sm text-muted-foreground">
            <h2 className="mb-2 font-display text-2xl text-foreground">Source</h2>
            <p>
              Printed in the Denton Record-Chronicle on {formatDate(letter.publication_date)}, transcribed in the Denton Public
              Library’s Santa letters compilation.
            </p>
            {pageUrl ? (
              <p className="mt-2">
                <a href={pageUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">
                  Open the archive page{letter.pdf_page ? ` (p. ${letter.pdf_page})` : ''}
                </a>
              </p>
            ) : null}
            {scan ? (
              <div className="mt-3 space-y-2 text-xs">
                <p>
                  Original scan: {NEWSPAPER_NAME}, {formatDate(scan.newspaperDate)}, page {scan.newspaperPage}, column{' '}
                  {scan.newspaperColumn}. {SCAN_ATTRIBUTION}.
                </p>
                <p>
                  <a href={scan.archivePageUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">
                    Original archive page
                  </a>
                  {' · '}
                  <a href={scan.page.sourceUrl} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    Archive image
                  </a>
                </p>
                <p>
                  {SCAN_RIGHTS}{' '}
                  <a href={SCAN_TERMS_URL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                    Terms of use
                  </a>
                </p>
                <p>The scan was matched to this letter by automated checks against the transcription.</p>
                <p>Street addresses are withheld in the transcription; the scan is shown as printed.</p>
              </div>
            ) : (
              <p className="mt-3 text-xs">
                Only the transcription of this letter is available. Street addresses are withheld.
              </p>
            )}
            {row.rights_basis ? <p className="mt-3 text-xs">Rights: {row.rights_basis}</p> : null}
          </section>
        </aside>
      </div>

      <section className="mt-16" aria-labelledby="related">
        <h2 id="related" className="font-display text-3xl">
          Children who wished for the same things
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">Letters sharing the most wishes with this one, from the furthest years first.</p>
        {related.loading && !related.data ? <Skeleton className="mt-6 h-48 bg-paper-edge/50" /> : null}
        {related.data && related.data.length === 0 ? <p className="mt-6 text-sm text-muted-foreground">No related letters found.</p> : null}
        <ul className="mt-6 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {(related.data ?? []).map((r) => (
            <li key={r.letter_key}>
              <Link to={`/letters/${r.letter_key}`} className="block transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-ring">
                <LetterSheet
                  size="compact"
                  letter={{ ...r, letter_year: Number(r.letter_year), pdf_page: Number(r.pdf_page) }}
                  highlightIds={gifts.concat(themes)}
                  kinds={['gift', 'theme']}
                  footer={<span className="font-sans text-xs text-ink-faded">{Number(r.shared_items)} shared wishes or themes</span>}
                />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
