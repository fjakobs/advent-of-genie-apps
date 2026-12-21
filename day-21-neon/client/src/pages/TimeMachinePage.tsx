import { useRef, useState } from 'react';
import { useArchive } from '../lib/archive';
import { useSearchParams } from 'react-router';
import { BarChart, LineChart } from '../components/charts';
import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from '../components/ui';
import { GIFT_CATEGORIES, LEXICON, LEXICON_BY_ID, THEME_CATEGORY } from '../../../shared/lexicon';
import { fmtInt, fmtShare, yearsAgo } from '../lib/format';
import { cn } from '../lib/utils';
import { LetterGrid } from '../components/LetterBrowser';

/** Years with fewer letters than this are shown but left out of share comparisons. */
const MIN_LETTERS = 20;
const EARLY = [1909, 1914] as const;
const LATE = [1915, 1920] as const;
const DEFAULT_TREND = ['sleepy_doll', 'war', 'air_gun', 'airplane'];

interface Focus {
  year: number;
  item: string;
  category: string;
  title: string;
}

const shareFmt = (v: string | number) => fmtShare(Number(v));

function SectionTitle({ children, sub }: { children: string; sub?: string }) {
  return (
    <div className="mb-4">
      <h3 className="font-display text-2xl text-foreground">{children}</h3>
      {sub ? <p className="text-sm text-muted-foreground">{sub}</p> : null}
    </div>
  );
}

export function TimeMachinePage() {
  const [params] = useSearchParams();
  const initialItem = params.get('item');
  const yc = useArchive('year_counts', {});
  const ym = useArchive('yearly_mentions', {});
  const ycat = useArchive('yearly_categories', {});
  const [year, setYear] = useState(1917);
  const [compareYear, setCompareYear] = useState<number | null>(null);
  const [trendItems, setTrendItems] = useState<string[]>(
    initialItem && LEXICON_BY_ID[initialItem] ? [initialItem, ...DEFAULT_TREND.filter((i) => i !== initialItem)].slice(0, 4) : DEFAULT_TREND,
  );
  const [focus, setFocus] = useState<Focus | null>(null);
  const lettersRef = useRef<HTMLDivElement>(null);

  const counts = new Map<number, number>((yc.data ?? []).map((r) => [Number(r.letter_year), Number(r.letters)]));
  const years = [...counts.keys()].sort((a, b) => a - b);
  const maxCount = Math.max(1, ...counts.values());
  const reliable = years.filter((y) => (counts.get(y) ?? 0) >= MIN_LETTERS);
  const mentions = new Map<string, number>();
  for (const r of ym.data ?? []) mentions.set(`${Number(r.letter_year)}|${r.item_id}`, Number(r.letters));
  const catMentions = new Map<string, number>();
  for (const r of ycat.data ?? []) catMentions.set(`${Number(r.letter_year)}|${r.category}`, Number(r.letters));
  const totalLetters = [...counts.values()].reduce((a, b) => a + b, 0);

  const n = (y: number, id: string) => mentions.get(`${y}|${id}`) ?? 0;
  const share = (y: number, id: string) => n(y, id) / Math.max(1, counts.get(y) ?? 0);
  const periodShare = (id: string, [a, b]: readonly [number, number]) => {
    let hit = 0;
    let tot = 0;
    for (const y of years) {
      if (y < a || y > b) continue;
      hit += n(y, id);
      tot += counts.get(y) ?? 0;
    }
    return tot ? hit / tot : 0;
  };
  const overallShare = (id: string) => years.reduce((acc, y) => acc + n(y, id), 0) / Math.max(1, totalLetters);

  const openLetters = (f: Focus) => {
    setFocus(f);
    requestAnimationFrame(() => lettersRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const loading = (yc.loading && !yc.data) || (ym.loading && !ym.data);
  const failed = yc.error || ym.error;
  const yearCount = counts.get(year) ?? 0;
  const thin = yearCount < MIN_LETTERS;

  const gifts = LEXICON.filter((e) => e.kind === 'gift');
  const themes = LEXICON.filter((e) => e.kind === 'theme');

  const topGifts = gifts
    .map((e) => ({ id: e.id, wish: e.label, share: share(year, e.id), letters: n(year, e.id) }))
    .filter((r) => r.letters > 0)
    .sort((a, b) => b.share - a.share)
    .slice(0, 12)
    .reverse();

  const categoryRows = [...GIFT_CATEGORIES]
    .map((c) => ({ category: c, share: (catMentions.get(`${year}|${c}`) ?? 0) / Math.max(1, yearCount) }))
    .sort((a, b) => a.share - b.share);

  const themeRows = themes
    .map((e) => ({ id: e.id, theme: e.label, share: share(year, e.id) }))
    .sort((a, b) => a.share - b.share);

  // What stood out: items far above their archive-wide share in this year
  const standouts = thin
    ? []
    : LEXICON.map((e) => ({ e, s: share(year, e.id), o: overallShare(e.id), k: n(year, e.id) }))
        .filter((r) => r.k >= 6 && r.o > 0 && r.s / r.o >= 1.6)
        .sort((a, b) => b.s / b.o - a.s / a.o)
        .slice(0, 3);
  const firstSeen = LEXICON.filter((e) => {
    const first = years.find((y) => n(y, e.id) >= 3);
    return first === year && years.length > 0 && year > (years[0] ?? year);
  });

  // Emerging and fading, early vs late period
  const shifts = LEXICON.map((e) => ({ e, early: periodShare(e.id, EARLY), late: periodShare(e.id, LATE) }))
    .filter((r) => r.early + r.late > 0.01)
    .map((r) => ({ ...r, ratio: (r.late + 0.005) / (r.early + 0.005) }));
  const rising = [...shifts].sort((a, b) => b.ratio - a.ratio).slice(0, 5);
  const fading = [...shifts].sort((a, b) => a.ratio - b.ratio).slice(0, 5);
  const rare = gifts
    .map((e) => ({ e, total: years.reduce((acc, y) => acc + n(y, e.id), 0) }))
    .filter((r) => r.total > 0 && r.total <= 25)
    .sort((a, b) => a.total - b.total);

  const compareRows = (() => {
    if (!compareYear) return [];
    const ids = new Set<string>();
    for (const y of [year, compareYear]) {
      gifts
        .map((e) => ({ id: e.id, s: share(y, e.id) }))
        .sort((a, b) => b.s - a.s)
        .slice(0, 6)
        .forEach((r) => ids.add(r.id));
    }
    return [...ids]
      .map((id) => ({ id, wish: LEXICON_BY_ID[id]?.label ?? id, [String(year)]: share(year, id), [String(compareYear)]: share(compareYear, id) }))
      .sort((a, b) => Number(a[String(year)]) - Number(b[String(year)]));
  })();

  const trendRows = reliable.map((y) => {
    const row: Record<string, string | number> = { year: String(y) };
    for (const id of trendItems) row[LEXICON_BY_ID[id]?.label ?? id] = share(y, id);
    return row;
  });
  const trendKeys = trendItems.map((id) => LEXICON_BY_ID[id]?.label ?? id);

  return (
    <div>
      {/* The dial */}
      <section className="bg-wood pb-10 pt-12 text-wood-foreground">
        <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
          <h1 className="font-display text-5xl sm:text-6xl">The Christmas Time Machine</h1>
          <p className="mt-3 max-w-2xl text-lg text-wood-foreground/75">
            Turn the dial to a Christmas and see what children asked for. Shares are the percentage of that year’s letters, so
            busy and quiet years compare fairly.
          </p>
          {loading ? (
            <Skeleton className="mt-10 h-32 bg-wood-foreground/10" />
          ) : failed ? (
            <p className="mt-10 text-sm">The timeline couldn’t be loaded from the archive.</p>
          ) : (
            <div className="mt-10 overflow-x-auto pb-2">
              <div role="group" aria-label="Choose a year" className="flex min-w-[720px] items-end gap-1">
                {years.map((y) => {
                  const c = counts.get(y) ?? 0;
                  const active = y === year;
                  const compared = y === compareYear;
                  return (
                    <button
                      key={y}
                      type="button"
                      onClick={() => {
                        setYear(y);
                        setFocus(null);
                      }}
                      aria-pressed={active}
                      aria-label={`${y}, ${c} letters`}
                      className={cn(
                        'group flex flex-1 flex-col items-center gap-2 rounded-sm px-1 pb-2 pt-1 transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-brass',
                        active ? 'bg-wood-foreground/10' : 'hover:bg-wood-foreground/5',
                      )}
                    >
                      <span className="font-mono text-[11px] text-wood-foreground/60">{c}</span>
                      <span
                        aria-hidden="true"
                        className={cn('w-full max-w-8 rounded-t-sm', active ? 'bg-brass' : compared ? 'bg-accent' : 'bg-wood-foreground/30 group-hover:bg-wood-foreground/50')}
                        style={{ height: `${Math.max(4, (c / maxCount) * 80)}px` }}
                      />
                      <span className={cn('font-display text-lg', active ? 'text-brass' : compared ? 'text-accent' : 'text-wood-foreground/80')}>{y}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-wood-foreground/60">Letters printed each year. 1921 and 1922 have very few, so they’re left out of trend lines.</p>
            </div>
          )}
        </div>
      </section>

      <div className="mx-auto max-w-[1200px] space-y-16 px-4 py-12 sm:px-6 lg:px-8">
        {/* The selected Christmas */}
        <section aria-labelledby="year-heading">
          <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-6">
            <div>
              <h2 id="year-heading" className="font-display text-6xl leading-none">
                Christmas {year}
              </h2>
              <p className="mt-2 text-muted-foreground">
                {fmtInt(yearCount)} letters · {yearsAgo(year)} years ago
                {thin ? ' · too few letters for reliable percentages' : ''}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground" id="compare-label">
                Compare with
              </span>
              <Select value={compareYear ? String(compareYear) : 'none'} onValueChange={(v) => setCompareYear(v === 'none' ? null : Number(v))}>
                <SelectTrigger aria-labelledby="compare-label" className="w-36 bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No year</SelectItem>
                  {reliable
                    .filter((y) => y !== year)
                    .map((y) => (
                      <SelectItem key={y} value={String(y)}>
                        {y}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="mt-8 grid grid-cols-12 gap-8">
            <div className="col-span-12 min-w-0 lg:col-span-7">
              <SectionTitle sub="Share of the year’s letters mentioning each gift. Click a bar to read them.">
                {topGifts.at(-1) ? `${topGifts.at(-1)?.wish} topped the list` : 'Most wished-for gifts'}
              </SectionTitle>
              <BarChart
                data={topGifts}
                loading={loading}
                xKey="wish"
                yKey="share"
                orientation="horizontal"
                height={Math.max(220, topGifts.length * 28 + 60)}
                showLegend={false}
                valueFormatter={shareFmt}
                selected={focus?.year === year && focus.item ? LEXICON_BY_ID[focus.item]?.label : undefined}
                onDataClick={(d) => {
                  const row = topGifts.find((r) => r.wish === d.name);
                  if (row) openLetters({ year, item: row.id, category: '', title: `${row.wish} in ${year}` });
                }}
                ariaLabel={`Top gifts in ${year}`}
              />
            </div>
            <div className="col-span-12 lg:col-span-5">
              <SectionTitle>{`What stood out in ${year}`}</SectionTitle>
              {standouts.length === 0 && firstSeen.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {thin ? 'Too few letters this year to compare.' : 'This year’s wishes were close to the archive’s usual mix.'}
                </p>
              ) : (
                <ul className="space-y-5">
                  {standouts.map(({ e, s, o }) => (
                    <li key={e.id} className="border-l-2 border-accent pl-4">
                      <button
                        type="button"
                        className="text-left focus-visible:outline-2 focus-visible:outline-ring"
                        onClick={() => openLetters({ year, item: e.id, category: '', title: `${e.label} in ${year}` })}
                      >
                        <span className="font-display text-2xl">{e.label}</span>
                        <span className="block text-sm text-muted-foreground">
                          In {fmtShare(s)} of letters — {(s / o).toFixed(1)}× its share across all years ({fmtShare(o)}).
                        </span>
                        <span className="text-sm font-semibold text-primary">Read these letters</span>
                      </button>
                    </li>
                  ))}
                  {firstSeen.slice(0, 2).map((e) => (
                    <li key={e.id} className="border-l-2 border-brass pl-4">
                      <button
                        type="button"
                        className="text-left focus-visible:outline-2 focus-visible:outline-ring"
                        onClick={() => openLetters({ year, item: e.id, category: '', title: `${e.label} in ${year}` })}
                      >
                        <span className="font-display text-2xl">{e.label}</span>
                        <span className="block text-sm text-muted-foreground">First asked for by several children this year.</span>
                        <span className="text-sm font-semibold text-primary">Read these letters</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="col-span-12 min-w-0 lg:col-span-6">
              <SectionTitle sub="Share of letters asking for anything in each category.">Kinds of gifts</SectionTitle>
              <BarChart
                data={categoryRows}
                loading={ycat.loading && !ycat.data}
                error={ycat.error ?? undefined}
                xKey="category"
                yKey="share"
                orientation="horizontal"
                height={GIFT_CATEGORIES.length * 28 + 60}
                showLegend={false}
                valueFormatter={shareFmt}
                onDataClick={(d) => openLetters({ year, item: '', category: d.name, title: `${d.name} in ${year}` })}
                ariaLabel={`Gift categories in ${year}`}
              />
            </div>
            <div className="col-span-12 min-w-0 lg:col-span-6">
              <SectionTitle sub="Letters that ask for something other than presents.">Wishes beyond gifts</SectionTitle>
              <BarChart
                data={themeRows}
                loading={loading}
                xKey="theme"
                yKey="share"
                orientation="horizontal"
                height={GIFT_CATEGORIES.length * 28 + 60}
                showLegend={false}
                valueFormatter={shareFmt}
                onDataClick={(d) => {
                  const row = themeRows.find((r) => r.theme === d.name);
                  if (row) openLetters({ year, item: row.id, category: '', title: `${row.theme} in ${year}` });
                }}
                ariaLabel={`Wishes beyond gifts in ${year}`}
              />
            </div>
          </div>
        </section>

        {compareYear ? (
          <section aria-labelledby="compare-heading">
            <h2 id="compare-heading" className="font-display text-4xl">
              {year} beside {compareYear}
            </h2>
            <p className="mb-6 mt-1 text-sm text-muted-foreground">
              Share of each year’s letters ({fmtInt(yearCount)} in {year}, {fmtInt(counts.get(compareYear))} in {compareYear}). Click a bar to
              read that year’s letters.
            </p>
            <BarChart
              data={compareRows}
              xKey="wish"
              yKey={[String(year), String(compareYear)]}
              orientation="horizontal"
              height={Math.min(480, compareRows.length * 28 + 120)}
              valueFormatter={shareFmt}
              onDataClick={(d) => {
                const row = compareRows.find((r) => r.wish === d.name);
                const y = d.seriesIndex === 1 ? compareYear : year;
                if (row) openLetters({ year: y, item: row.id, category: '', title: `${row.wish} in ${y}` });
              }}
              ariaLabel={`Gifts compared between ${year} and ${compareYear}`}
            />
          </section>
        ) : null}

        {/* Letters behind a click */}
        <div ref={lettersRef} className="scroll-mt-24">
          {focus ? (
            <section aria-labelledby="focus-heading" className="border-t-2 border-brass pt-8">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <h2 id="focus-heading" className="font-display text-4xl">
                  Letters: {focus.title}
                </h2>
                <Button variant="outline" onClick={() => setFocus(null)}>
                  Close letters
                </Button>
              </div>
              <LetterGrid filters={{ search: '', year: focus.year, item: focus.item, category: focus.category }} pageSize={6} />
            </section>
          ) : null}
        </div>

        {/* Across the years */}
        <section aria-labelledby="trend-heading">
          <h2 id="trend-heading" className="font-display text-4xl">
            How wishes changed, {reliable[0] ?? ''}–{reliable.at(-1) ?? ''}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Share of each year’s letters. Choose up to four wishes; click a point to read that year’s letters.
          </p>
          <div className="mb-6 mt-4 flex flex-wrap gap-2" role="group" aria-label="Wishes on the chart">
            {LEXICON.map((e) => {
              const on = trendItems.includes(e.id);
              return (
                <button
                  key={e.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() =>
                    setTrendItems((cur) => (on ? cur.filter((i) => i !== e.id) : cur.length >= 4 ? [...cur.slice(1), e.id] : [...cur, e.id]))
                  }
                  className={cn(
                    'rounded-full border px-3 py-1 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-ring',
                    on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-foreground hover:border-primary',
                    e.category === THEME_CATEGORY && !on && 'italic',
                  )}
                >
                  {e.label}
                </button>
              );
            })}
          </div>
          {trendKeys.length ? (
            <LineChart
              data={trendRows}
              loading={loading}
              xKey="year"
              xType="category"
              yKey={trendKeys}
              smooth={false}
              showSymbol
              height={360}
              valueFormatter={shareFmt}
              onDataClick={(d) => {
                const id = trendItems[d.seriesIndex];
                const y = Number(d.name);
                if (id && Number.isFinite(y)) openLetters({ year: y, item: id, category: '', title: `${LEXICON_BY_ID[id]?.label} in ${y}` });
              }}
              ariaLabel={`Trend of ${trendKeys.join(', ')} across the years`}
            />
          ) : (
            <p className="py-12 text-center text-sm text-muted-foreground">Choose a wish above to draw its line.</p>
          )}
        </section>

        <section className="grid grid-cols-1 gap-10 md:grid-cols-3" aria-label="Emerging, fading and rare wishes">
          {[
            { title: `Rose after ${LATE[0]}`, rows: rising, tone: 'border-primary' },
            { title: `Faded after ${LATE[0]}`, rows: fading, tone: 'border-accent' },
          ].map((col) => (
            <div key={col.title}>
              <h3 className="font-display text-2xl">{col.title}</h3>
              <p className="mb-3 text-xs text-muted-foreground">
                Share of letters {EARLY[0]}–{EARLY[1]} → {LATE[0]}–{LATE[1]}
              </p>
              <ul className="space-y-1">
                {col.rows.map(({ e, early, late }) => (
                  <li key={e.id}>
                    <button
                      type="button"
                      onClick={() => openLetters({ year: 0, item: e.id, category: '', title: e.label })}
                      className={cn('flex w-full items-baseline justify-between gap-3 border-l-2 py-1.5 pl-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring', col.tone)}
                    >
                      <span className="font-letter">{e.label}</span>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {fmtShare(early)} → {fmtShare(late)}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div>
            <h3 className="font-display text-2xl">Rare requests</h3>
            <p className="mb-3 text-xs text-muted-foreground">Gifts named in 25 letters or fewer across all years</p>
            <ul className="space-y-1">
              {rare.map(({ e, total }) => (
                <li key={e.id}>
                  <button
                    type="button"
                    onClick={() => openLetters({ year: 0, item: e.id, category: '', title: e.label })}
                    className="flex w-full items-baseline justify-between gap-3 border-l-2 border-brass py-1.5 pl-3 text-left hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="font-letter">{e.label}</span>
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">{total} letters</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </section>
        <p className="text-xs text-muted-foreground">
          Wishes are recognised by matching each letter’s words against a list of {LEXICON.length} period gifts and themes, so a few
          mentions may be missed or miscounted (a “ball” can be a party). Each letter counts once per wish.
        </p>
      </div>
    </div>
  );
}
