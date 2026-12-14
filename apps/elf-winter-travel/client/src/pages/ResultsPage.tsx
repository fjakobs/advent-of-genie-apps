import {
  Button,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { AlertCircle, Info, Loader2, RotateCcw, X } from 'lucide-react';
import { Link, Navigate } from 'react-router';
import { removeChip, specChips } from '../../../shared/chips';
import { SORTS, type Alternative, type ConstraintKey, type SearchSpec, type SortKey } from '../../../shared/travel';
import { Composer } from '@/components/Composer';
import { FeaturedCard, PropertyCard } from '@/components/PropertyCard';
import { useSearch } from '@/lib/search';

const SORT_LABEL: Record<SortKey, string> = {
  best: 'Best match',
  price_asc: 'Price: low to high',
  price_desc: 'Price: high to low',
  rating: 'Highest rated',
};
const isSort = (v: string): v is SortKey => SORTS.some((s) => s === v);

/** Drops one constraint family so the traveller can accept a suggested alternative. */
function relax(spec: SearchSpec, c: ConstraintKey): SearchSpec {
  switch (c) {
    case 'guests': return { ...spec, travellers: null };
    case 'price': return { ...spec, maxNightlyPrice: null, totalBudget: null };
    case 'bedrooms': return { ...spec, minBedrooms: null };
    case 'place': return { ...spec, region: null, destinations: [], countries: [], continents: [], excludeDestinations: [] };
    case 'type': return { ...spec, propertyTypes: [], excludePropertyTypes: [] };
    case 'features': return { ...spec, requiredFeatures: [] };
    case 'exclusions': return { ...spec, excludedFeatures: [] };
    case 'climate': return { ...spec, climateRequired: false };
    case 'festive': return { ...spec, festive: 'preferred' };
    case 'interests': return { ...spec, interestsRequired: false };
    case 'rating': return { ...spec, minRating: null };
  }
}

function Requirements() {
  const s = useSearch();
  const chips = specChips(s.spec);
  const busy = s.status === 'searching' || s.status === 'interpreting';
  if (chips.length === 0) {
    return <p className="text-sm text-muted-foreground">No specific requirements yet. Showing our best-reviewed stays.</p>;
  }
  return (
    <ul className="flex flex-wrap gap-2" aria-label="Your requirements">
      {chips.map((c) => (
        <li key={c.key}>
          <span
            className={`inline-flex h-8 items-center gap-1 rounded-full border pl-3 pr-1 text-sm ${
              c.hard ? 'border-primary/40 bg-primary/10 text-foreground' : 'border-dashed border-gold bg-accent/50 text-accent-foreground'
            }`}
          >
            {c.label}
            {!c.hard && <span className="text-xs text-muted-foreground">preferred</span>}
            <button
              type="button"
              disabled={busy}
              onClick={() => void s.applySpec(removeChip(s.spec, c.key))}
              className="ml-0.5 grid size-6 place-items-center rounded-full hover:bg-foreground/10 focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
              aria-label={`Remove requirement: ${c.label}`}
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Changes() {
  const { changes } = useSearch();
  if (changes.length === 0) return null;
  return (
    <p className="text-sm text-muted-foreground" aria-live="polite">
      <span className="font-medium text-foreground">Updated: </span>
      {changes
        .map((c) => (c.kind === 'added' ? `added ${c.value}` : c.kind === 'removed' ? `removed ${c.value}` : c.value))
        .join('; ')}
    </p>
  );
}

function NoResults({ alternatives }: { alternatives: Alternative[] }) {
  const s = useSearch();
  return (
    <section className="rounded-2xl border border-border bg-card p-6 sm:p-10" aria-labelledby="no-results">
      <h2 id="no-results" className="display text-3xl">Nothing meets every wish at once</h2>
      <p className="mt-3 max-w-2xl text-muted-foreground">
        No stay in the catalogue satisfies all of these requirements together. Here is what loosening a single one would open up.
        We won’t change anything unless you choose.
      </p>
      {alternatives.length > 0 ? (
        <ul className="mt-6 grid grid-cols-1 gap-3 md:grid-cols-2">
          {alternatives.map((a) => (
            <li key={a.constraint} className="flex flex-col gap-3 rounded-xl border border-border bg-background p-5">
              <div>
                <p className="font-medium">{a.label}</p>
                <p className="mt-1 text-sm text-muted-foreground">{a.detail}</p>
              </div>
              <Button variant="outline" className="self-start" onClick={() => void s.applySpec(relax(s.spec, a.constraint))}>
                Show {a.count} {a.count === 1 ? 'stay' : 'stays'}
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-6 text-sm">Several requirements conflict. Try removing two of the requirements above, or start a new search.</p>
      )}
    </section>
  );
}

function LoadingState({ phase }: { phase: 'interpreting' | 'searching' }) {
  return (
    <div aria-busy="true">
      <p className="mb-6 flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        {phase === 'interpreting' ? 'Reading your request…' : 'Searching more than 18,000 stays…'}
      </p>
      <Skeleton className="h-[460px] rounded-2xl" />
      <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-96 rounded-2xl" />)}
      </div>
    </div>
  );
}

export function ResultsPage() {
  const s = useSearch();
  if (s.status === 'idle') return <Navigate to="/" replace />;
  const busy = s.status === 'interpreting' || s.status === 'searching';
  const latest = s.messages[s.messages.length - 1];
  const [lead, ...rest] = s.results;

  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-8">
      <section aria-labelledby="shortlist" className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h1 id="shortlist" className="display text-4xl sm:text-5xl">Your shortlist</h1>
          {latest && (
            <blockquote className="mt-4 text-lg leading-relaxed text-pretty text-muted-foreground">“{latest}”</blockquote>
          )}
          {s.messages.length > 1 && (
            <details className="mt-2 text-sm text-muted-foreground">
              <summary className="cursor-pointer">Earlier in this conversation ({s.messages.length - 1})</summary>
              <ol className="mt-2 list-decimal space-y-1 pl-5">
                {s.messages.slice(0, -1).map((m, i) => <li key={`${i}-${m}`}>{m}</li>)}
              </ol>
            </details>
          )}
        </div>
        <div className="lg:col-span-5 lg:pt-3">
          <Composer
            compact
            onSubmit={(t) => void s.refine(t)}
            busy={busy}
            label="Refine this search"
            placeholder="Actually, under $200 and in the Alps…"
            submitLabel="Refine"
          />
          <Button variant="link" className="mt-1 h-auto px-0 text-muted-foreground" asChild>
            <Link to="/" onClick={() => s.reset()}>Start a new search</Link>
          </Button>
        </div>
      </section>

      <section aria-label="Requirements" className="mt-8 space-y-3 border-y border-border py-5">
        <Requirements />
        <Changes />
        {s.notice && (
          <p className="flex items-start gap-2 text-sm text-warning-foreground">
            <Info className="mt-0.5 size-4 flex-none text-warning" aria-hidden="true" />
            <span className="text-foreground">{s.notice}</span>
          </p>
        )}
      </section>

      <div className="mt-8">
        {busy && <LoadingState phase={s.status === 'interpreting' ? 'interpreting' : 'searching'} />}

        {s.status === 'error' && (
          <div role="alert" className="flex flex-col items-start gap-4 rounded-2xl border border-destructive/40 bg-card p-6">
            <p className="flex items-center gap-2 font-medium"><AlertCircle className="size-5 text-destructive" aria-hidden="true" />{s.error}</p>
            <Button variant="outline" onClick={() => void s.retry()}><RotateCcw className="size-4" aria-hidden="true" />Try again</Button>
          </div>
        )}

        {s.status === 'ready' && s.total === 0 && <NoResults alternatives={s.alternatives} />}

        {s.status === 'ready' && lead && (
          <>
            <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl">
                <p className="text-sm font-medium">
                  {s.total.toLocaleString('en-US')} {s.total === 1 ? 'stay matches' : 'stays match'} your requirements
                </p>
                {s.intro ? (
                  <p className="mt-1 text-pretty text-muted-foreground">{s.intro}</p>
                ) : (
                  <p className="mt-1 text-muted-foreground">Ranked by how closely each stay fits, with no single destination crowding the top.</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <span id="sort-label" className="text-sm text-muted-foreground">Sort by</span>
                <Select value={s.sort} onValueChange={(v) => { if (isSort(v)) void s.setSort(v); }}>
                  <SelectTrigger aria-labelledby="sort-label" className="w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {SORTS.map((k) => <SelectItem key={k} value={k}>{SORT_LABEL[k]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <FeaturedCard p={lead} />

            {rest.length > 0 && (
              <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {rest.map((p) => <PropertyCard key={p.propertyId} p={p} />)}
              </div>
            )}

            {s.results.length < s.total && (
              <div className="mt-10 flex justify-center">
                <Button variant="outline" size="lg" onClick={() => void s.loadMore()} disabled={s.loadingMore}>
                  {s.loadingMore && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
                  Show more stays
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
