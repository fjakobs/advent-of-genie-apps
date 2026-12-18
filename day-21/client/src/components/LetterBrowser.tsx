import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import {
  Button,
  Checkbox,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  useAnalyticsQuery,
} from '@databricks/appkit-ui/react';
import { sql } from '@databricks/appkit-ui/js';
import { GIFT_CATEGORIES, LEXICON, LEXICON_BY_ID, THEME_CATEGORY } from '../../../shared/lexicon';
import { fmtInt } from '../lib/format';
import { LetterSheet } from './LetterSheet';
import { SCAN_KEYS } from '../../../shared/scans';

const PAGE_SIZE = 12;
const ALL = 'all';

export interface BrowseFilters {
  search: string;
  year: number;
  category: string;
  item: string;
  /** Only the letters with an original newspaper scan. */
  scansOnly?: boolean;
}

export function LetterGrid({ filters, pageSize = PAGE_SIZE }: { filters: BrowseFilters; pageSize?: number }) {
  const [page, setPage] = useState(0);
  const [lastFilters, setLastFilters] = useState(filters);
  if (JSON.stringify(lastFilters) !== JSON.stringify(filters)) {
    setLastFilters(filters);
    setPage(0);
  }
  const { data, loading, error } = useAnalyticsQuery('letters_browse', {
    search: sql.string(filters.search),
    year: sql.int(filters.year),
    item: sql.string(filters.item),
    category: sql.string(filters.category),
    page_size: sql.int(pageSize),
    page_offset: sql.int(page * pageSize),
    only_keys: sql.string(filters.scansOnly ? SCAN_KEYS.join(',') : ''),
  });
  const total = Number(data?.[0]?.total_matches ?? 0);
  const highlightIds = filters.item ? [filters.item] : undefined;
  const kinds = filters.item && LEXICON_BY_ID[filters.item]?.kind === 'theme' ? (['theme'] as const) : filters.category === THEME_CATEGORY ? (['theme'] as const) : (['gift'] as const);

  if (error) {
    return <p className="py-10 text-center text-sm text-destructive">The letters couldn’t be fetched from the archive. Try again in a moment.</p>;
  }
  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-56 w-full bg-paper-edge/50" />
        ))}
      </div>
    );
  }
  if (!data || data.length === 0) {
    return (
      <div className="py-12 text-center">
        <p className="font-display text-2xl">No letters match</p>
        <p className="mt-2 text-sm text-muted-foreground">Try another word, or clear the year or wish filter.</p>
      </div>
    );
  }
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div>
      <p className="mb-4 text-sm text-muted-foreground" aria-live="polite">
        {fmtInt(total)} {total === 1 ? 'letter' : 'letters'}
        {pages > 1 ? ` · page ${page + 1} of ${fmtInt(pages)}` : ''}
      </p>
      <ul className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {data.map((row) => (
          <li key={row.letter_key}>
            <Link
              to={`/letters/${row.letter_key}`}
              className="block transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring"
            >
              <LetterSheet
                size="compact"
                letter={{ ...row, letter_year: Number(row.letter_year), pdf_page: Number(row.pdf_page) }}
                highlightIds={highlightIds}
                kinds={[...kinds]}
                footer={<span className="font-sans text-xs font-semibold text-primary">Read the letter</span>}
              />
            </Link>
          </li>
        ))}
      </ul>
      {pages > 1 ? (
        <div className="mt-8 flex items-center justify-center gap-3">
          <Button variant="outline" disabled={page === 0 || loading} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <Button variant="outline" disabled={page + 1 >= pages || loading} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function LetterBrowser({ years }: { years: number[] }) {
  const [draft, setDraft] = useState('');
  const [filters, setFilters] = useState<BrowseFilters>({ search: '', year: 0, category: '', item: '', scansOnly: false });
  const items = LEXICON.filter((e) => !filters.category || e.category === filters.category);

  const onSearch = (e: FormEvent) => {
    e.preventDefault();
    setFilters((f) => ({ ...f, search: draft.trim() }));
  };
  const hasFilter = filters.search || filters.year || filters.category || filters.item || filters.scansOnly;

  return (
    <div>
      <form onSubmit={onSearch} className="mb-8 grid grid-cols-1 gap-4 border-y border-border py-5 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] lg:items-end">
        <div className="space-y-1.5">
          <Label htmlFor="letter-search">Search the letters</Label>
          <div className="flex gap-2">
            <Input
              id="letter-search"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. sleepy doll, France, baby sister"
              className="bg-card"
            />
            <Button type="submit">Search</Button>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="letter-year">Year</Label>
          <Select value={filters.year ? String(filters.year) : ALL} onValueChange={(v) => setFilters((f) => ({ ...f, year: v === ALL ? 0 : Number(v) }))}>
            <SelectTrigger id="letter-year" className="w-full bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All years</SelectItem>
              {years.map((y) => (
                <SelectItem key={y} value={String(y)}>
                  {y}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="letter-category">Category or theme</Label>
          <Select
            value={filters.category || ALL}
            onValueChange={(v) => setFilters((f) => ({ ...f, category: v === ALL ? '' : v, item: '' }))}
          >
            <SelectTrigger id="letter-category" className="w-full bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Everything</SelectItem>
              {GIFT_CATEGORIES.map((c) => (
                <SelectItem key={c} value={c}>
                  {c}
                </SelectItem>
              ))}
              <SelectItem value={THEME_CATEGORY}>{THEME_CATEGORY}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="letter-item">Wish</Label>
          <Select value={filters.item || ALL} onValueChange={(v) => setFilters((f) => ({ ...f, item: v === ALL ? '' : v }))}>
            <SelectTrigger id="letter-item" className="w-full bg-card">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any wish</SelectItem>
              {items.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          type="button"
          variant="ghost"
          disabled={!hasFilter}
          onClick={() => {
            setDraft('');
            setFilters({ search: '', year: 0, category: '', item: '', scansOnly: false });
          }}
        >
          Clear
        </Button>
      </form>
      <div className="-mt-4 mb-8 flex items-center gap-2">
        <Checkbox
          id="letter-scans"
          checked={!!filters.scansOnly}
          onCheckedChange={(v) => setFilters((f) => ({ ...f, scansOnly: v === true }))}
        />
        <Label htmlFor="letter-scans" className="font-normal">
          Original scans available <span className="text-muted-foreground">({SCAN_KEYS.length} letters)</span>
        </Label>
      </div>
      <LetterGrid filters={filters} />
    </div>
  );
}
