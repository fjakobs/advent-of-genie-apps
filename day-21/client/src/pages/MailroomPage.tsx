import { Link } from 'react-router';
import { Button, Skeleton, useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { FEATURED } from '../lib/featured';
import { fmtInt, formatDate, yearsAgo } from '../lib/format';
import { LetterBrowser } from '../components/LetterBrowser';
import { LetterSheet, Citation } from '../components/LetterSheet';
import { OriginalArchives } from '../components/OriginalArchives';

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="border-l border-brass/60 pl-4">
      <p className="font-display text-4xl leading-none text-foreground tabular-nums sm:text-5xl">{value}</p>
      <p className="mt-2 text-sm text-muted-foreground">{label}</p>
    </div>
  );
}

export function MailroomPage() {
  const overview = useAnalyticsQuery('archive_overview', {});
  const years = useAnalyticsQuery('year_counts', {});
  const featured = useAnalyticsQuery('letters_by_keys', { keys: sql.string(FEATURED.map((f) => f.key).join(',')) });

  const o = overview.data?.[0];
  const firstYear = o ? Number(o.first_date.slice(0, 4)) : null;
  const lastYear = o ? Number(o.last_date.slice(0, 4)) : null;
  const featuredRows = FEATURED.flatMap((f) => {
    const row = featured.data?.find((r) => r.letter_key === f.key);
    return row ? [{ ...row, caption: f.caption, letter_year: Number(row.letter_year), pdf_page: Number(row.pdf_page) }] : [];
  });
  const [hero, ...rest] = featuredRows;

  return (
    <div>
      {/* Arrival: the scale of the collection and one letter on the desk */}
      <section className="mx-auto grid max-w-[1200px] grid-cols-1 gap-12 px-4 pb-16 pt-10 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-8 lg:pt-16">
        <div className="lg:col-span-6">
          <h1 className="font-display text-5xl leading-[1.05] text-foreground sm:text-6xl">
            Every December, children wrote to Santa Claus. The newspaper printed their letters.
          </h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground">
            Letters from the Denton Record-Chronicle, kept here as they were transcribed — misspellings, wartime worries,
            sleepy dolls and all.
          </p>
          {o ? (
            <div className="mt-10 grid grid-cols-2 gap-x-6 gap-y-8">
              <Stat value={fmtInt(o.total_letters)} label="letters to Santa" />
              <Stat value={firstYear && lastYear ? `${firstYear}–${lastYear}` : '—'} label={`${fmtInt(o.year_count)} Christmases, the first ${firstYear ? yearsAgo(firstYear) : '—'} years ago`} />
              <Stat value={fmtInt(o.gift_kinds)} label={`kinds of gifts traced across ${fmtInt(o.wish_mentions)} wishes`} />
              <Stat value={fmtInt(o.letters_beyond_gifts)} label="letters that ask for more than toys" />
            </div>
          ) : overview.error ? (
            <p className="mt-10 text-sm text-destructive">The archive totals couldn’t be loaded.</p>
          ) : (
            <div className="mt-10 grid grid-cols-2 gap-6">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-20 bg-paper-edge/50" />
              ))}
            </div>
          )}
          <div className="mt-10 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link to="/dear-santa">Write your own letter</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link to="/time-machine">Travel through the years</Link>
            </Button>
          </div>
        </div>
        <div className="lg:col-span-6">
          {hero ? (
            <div className="letter-rise relative mx-auto max-w-lg lg:mt-4">
              <div aria-hidden="true" className="letter-paper absolute inset-0 translate-x-3 translate-y-3 rotate-[3deg] opacity-80" />
              <div aria-hidden="true" className="letter-paper absolute inset-0 -translate-x-2 translate-y-1 rotate-[-2.5deg] opacity-90" />
              <Link to={`/letters/${hero.letter_key}`} className="relative block rotate-[-0.6deg] transition-transform duration-300 hover:rotate-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
                <LetterSheet
                  letter={hero}
                  footer={
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display text-lg italic text-accent">{hero.caption}</span>
                      <span className="font-sans text-sm font-semibold text-primary">Open this letter</span>
                    </div>
                  }
                />
              </Link>
            </div>
          ) : featured.loading ? (
            <Skeleton className="mx-auto h-[420px] max-w-lg bg-paper-edge/50" />
          ) : null}
        </div>
      </section>

      <OriginalArchives />

      {/* The sorting table: curated letters */}
      <section className="bg-wood py-16 text-wood-foreground" aria-labelledby="sorting-table">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <h2 id="sorting-table" className="font-display text-4xl">
            From the sorting table
          </h2>
          <p className="mt-2 max-w-2xl text-wood-foreground/75">
            A few letters the mailroom keeps coming back to. Wishes are underlined in gold.
          </p>
          {featured.error ? <p className="mt-8 text-sm">These letters couldn’t be loaded.</p> : null}
          <ul className="mt-10 grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-4">
            {rest.map((row, i) => (
              <li key={row.letter_key} className={i % 2 === 0 ? 'lg:rotate-[-0.8deg]' : 'lg:translate-y-6 lg:rotate-[0.7deg]'}>
                <p className="mb-3 font-display text-xl italic text-brass">{row.caption}</p>
                <Link to={`/letters/${row.letter_key}`} className="block transition-transform duration-200 hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring">
                  <LetterSheet size="compact" letter={row} footer={<Citation letter={{ ...row, source_url: null }} />} />
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Browsing the whole archive */}
      <section className="mx-auto max-w-[1200px] px-4 py-16 sm:px-6 lg:px-8" aria-labelledby="archive-drawers">
        <h2 id="archive-drawers" className="font-display text-4xl">
          Open the drawers
        </h2>
        <p className="mb-8 mt-2 max-w-2xl text-muted-foreground">
          Search every letter{o ? ` published from ${formatDate(o.first_date)} to ${formatDate(o.last_date)}` : ''}, or narrow by year
          and wish.
        </p>
        <LetterBrowser years={(years.data ?? []).map((r) => Number(r.letter_year))} />
      </section>
    </div>
  );
}
