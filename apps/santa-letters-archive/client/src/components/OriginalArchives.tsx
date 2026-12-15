import { Link } from 'react-router';
import { useState } from 'react';
import { Button, Skeleton, useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { NEWSPAPER_NAME, SCANS, SCAN_KEYS, type LetterScan } from '../../../shared/scans';
import { readableText } from '../../../shared/letterText';
import { formatDate } from '../lib/format';
import { ScanPreview } from './ScanParts';

function excerpt(text: string, max = 150): string {
  const t = readableText(text);
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  return `${cut.slice(0, cut.lastIndexOf(' '))}…`;
}

const FIRST_SHOWN = 8;

/** One letter per newspaper issue first, so the opening rows span the years; then the rest by date. */
function displayOrder(scans: LetterScan[]): LetterScan[] {
  const seen = new Set<string>();
  const firsts: LetterScan[] = [];
  const rest: LetterScan[] = [];
  for (const s of scans) {
    if (seen.has(s.newspaperDate)) rest.push(s);
    else {
      seen.add(s.newspaperDate);
      firsts.push(s);
    }
  }
  return [...firsts, ...rest];
}

const ORDERED = displayOrder(SCANS);

/** Homepage section for the four letters matched to their printed newspaper pages. */
export function OriginalArchives() {
  const { data, loading, error } = useAnalyticsQuery('letters_by_keys', { keys: sql.string(SCAN_KEYS.join(',')) });
  const byKey = new Map((data ?? []).map((r) => [r.letter_key, r]));
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? ORDERED : ORDERED.slice(0, FIRST_SHOWN);
  const issues = new Set(SCANS.map((s) => s.newspaperDate)).size;

  return (
    <section aria-labelledby="original-archives" className="border-y border-border bg-card/60 py-16">
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <h2 id="original-archives" className="font-display text-4xl">
              From the Original Archives
            </h2>
            <p className="mt-3 max-w-2xl text-muted-foreground">
              {SCANS.length} letters in this mailroom, from {issues} December issues, have been matched to the newspaper pages
              they were printed on. Here they are as readers first saw them.
            </p>
          </div>
          <p className="text-sm text-muted-foreground lg:col-span-5 lg:text-right">
            Every other letter is available as a transcription only.
            <br />
            Scans courtesy of Denton Public Library and The Portal to Texas History.
          </p>
        </div>

        <ul className="mt-10 grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-4">
          {shown.map((scan) => {
            const row = byKey.get(scan.letterKey);
            return (
              <li key={scan.letterKey}>
                <Link
                  to={`/letters/${scan.letterKey}`}
                  className="group block focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
                >
                  <figure>
                    <ScanPreview scan={scan} className="min-h-44 border border-border transition-shadow duration-200 group-hover:shadow-md" />
                    <figcaption className="mt-4">
                      <p className="font-display text-2xl">{formatDate(scan.newspaperDate)}</p>
                      <p className="text-xs text-muted-foreground">
                        {NEWSPAPER_NAME} · page {scan.newspaperPage}, column {scan.newspaperColumn}
                        {scan.crop ? '' : ' · full page'}
                      </p>
                      {row ? (
                        <p className="mt-3 font-letter text-[15px] leading-7 text-foreground/90">“{excerpt(row.letter_text)}”</p>
                      ) : loading ? (
                        <Skeleton className="mt-3 h-16 bg-paper-edge/50" />
                      ) : error ? (
                        <p className="mt-3 text-xs text-muted-foreground">The transcription couldn’t be loaded.</p>
                      ) : null}
                      <span className="mt-3 inline-block text-sm font-semibold text-primary group-hover:underline">Compare scan and letter</span>
                    </figcaption>
                  </figure>
                </Link>
              </li>
            );
          })}
        </ul>
        {ORDERED.length > FIRST_SHOWN ? (
          <div className="mt-12 flex justify-center">
            <Button type="button" variant="outline" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
              {showAll ? 'Show fewer' : `Show all ${ORDERED.length} scanned letters`}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
