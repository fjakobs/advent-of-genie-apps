import { useEffect, useState } from 'react';
import { useSemanticSearch } from './useSemanticSearch';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue, Skeleton } from '@databricks/appkit-ui/react';
import { Compass, Loader2, Search, SlidersHorizontal, Sparkles, X } from 'lucide-react';
import type { Cluster, UniverseEntity } from '../lib/types';
import { displayName, formatCount, typeLabel } from '../lib/format';
import { starColor } from '../lib/palette';

export interface Filters {
  type: string;
  place: string;
  cluster: string;
}
export const NO_FILTERS: Filters = { type: 'all', place: 'all', cluster: 'all' };

interface Props {
  entities: UniverseEntity[];
  clusters: Cluster[];
  filters: Filters;
  onFilters: (f: Filters) => void;
  matchCount: number | null;
  semanticQuery: string;
  onSemanticQuery: (q: string) => void;
  onSemanticResults: (r: { id: string; score: number }[] | null) => void;
  onPick: (id: string) => void;
  /** Starts the guided tour; omitted when the tour stops are not in the data. */
  onStartTour?: () => void;
}

export function ControlPanel(p: Props) {
  const [mode, setMode] = useState<'name' | 'meaning'>('name');
  const [text, setText] = useState('');
  const [open, setOpen] = useState(true);
  const [activeIdx, setActiveIdx] = useState(0);

  const nameMatches = (() => {
    const q = text.trim().toLowerCase();
    if (mode !== 'name' || q.length < 1) return [];
    type Match = { e: UniverseEntity; s: number; alias: string | null };
    const scored = p.entities.flatMap((e): Match[] => {
      const n = e.name.toLowerCase();
      const alias = e.aliases.find((a) => a.toLowerCase().includes(q));
      if (n.startsWith(q)) return [{ e, s: 3, alias: null }];
      if (n.includes(q)) return [{ e, s: 2, alias: null }];
      if (alias) return [{ e, s: 1, alias }];
      return [];
    });
    return scored.sort((a, b) => b.s - a.s || b.e.sourceCount - a.e.sourceCount).slice(0, 7);
  })();

  const places = (() => {
    const regions = new Map<string, number>();
    const countries = new Map<string, number>();
    for (const e of p.entities) {
      for (const r of new Set(e.regions)) regions.set(r, (regions.get(r) ?? 0) + 1);
      for (const c of new Set(e.countries)) countries.set(c, (countries.get(c) ?? 0) + 1);
    }
    const top = (m: Map<string, number>, min: number) =>
      [...m.entries()].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return { regions: top(regions, 2), countries: top(countries, 2) };
  })();

  const types = (() => {
    const m = new Map<string, number>();
    for (const e of p.entities) m.set(e.type, (m.get(e.type) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  })();

  const active = p.filters.type !== 'all' || p.filters.place !== 'all' || p.filters.cluster !== 'all' || p.semanticQuery !== '';

  const submitMeaning = () => {
    const q = text.trim();
    if (q.length >= 3) p.onSemanticQuery(q);
  };

  return (
    <div className="glass pointer-events-auto w-full rounded-2xl p-3 sm:w-[340px]">
      <div className="flex items-center justify-between gap-2">
        <div className="flex rounded-lg bg-secondary/60 p-0.5 text-[12.5px] font-medium" role="group" aria-label="Search mode">
          <button
            type="button"
            aria-pressed={mode === 'name'}
            onClick={() => setMode('name')}
            className={`rounded-md px-2.5 py-1 transition ${mode === 'name' ? 'mode-on' : 'text-starlight-muted hover:text-starlight'}`}
          >
            Find by name
          </button>
          <button
            type="button"
            aria-pressed={mode === 'meaning'}
            onClick={() => setMode('meaning')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 transition ${mode === 'meaning' ? 'mode-on' : 'text-starlight-muted hover:text-starlight'}`}
          >
            <Sparkles className="size-3" aria-hidden="true" /> By meaning
          </button>
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? 'Hide filters' : 'Show filters'}
          className="grid size-8 place-items-center rounded-lg text-starlight-muted transition hover:bg-secondary hover:text-starlight"
        >
          <SlidersHorizontal className="size-4" />
        </button>
      </div>

      <form
        className="relative mt-2.5"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (mode === 'meaning') submitMeaning();
          else if (nameMatches[activeIdx]) {
            p.onPick(nameMatches[activeIdx].e.id);
            setText('');
          }
        }}
      >
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-starlight-muted" aria-hidden="true" />
        <label htmlFor="universe-search" className="sr-only">
          {mode === 'name' ? 'Search folklore by name' : 'Describe what you are looking for'}
        </label>
        <input
          id="universe-search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setActiveIdx(0);
          }}
          onKeyDown={(e) => {
            if (mode !== 'name' || !nameMatches.length) return;
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIdx((i) => Math.min(nameMatches.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIdx((i) => Math.max(0, i - 1));
            } else if (e.key === 'Escape') setText('');
          }}
          autoComplete="off"
          role={mode === 'name' ? 'combobox' : undefined}
          aria-expanded={mode === 'name' ? nameMatches.length > 0 : undefined}
          aria-controls={mode === 'name' ? 'name-results' : undefined}
          placeholder={mode === 'name' ? 'Krampus, Yule log, Befana…' : 'e.g. "fearsome winter spirits" — press Enter'}
          className="h-10 w-full rounded-lg border border-foreground/15 bg-secondary/50 pl-9 pr-9 text-[14px] text-starlight placeholder:text-starlight-muted focus:border-gold focus:outline-none"
        />
        {text && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => setText('')}
            className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-starlight-muted hover:text-starlight"
          >
            <X className="size-3.5" />
          </button>
        )}
      </form>

      {mode === 'name' && nameMatches.length > 0 && (
        <ul id="name-results" role="listbox" className="mt-1.5 max-h-64 overflow-y-auto">
          {nameMatches.map(({ e, alias }, i) => (
            <li key={e.id} role="option" aria-selected={i === activeIdx}>
              <button
                type="button"
                onMouseEnter={() => setActiveIdx(i)}
                onClick={() => {
                  p.onPick(e.id);
                  setText('');
                }}
                className={`flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left ${i === activeIdx ? 'bg-secondary' : ''}`}
              >
                <span className="size-2 shrink-0 rounded-full" style={{ background: starColor(e.clusterId, 1) }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] text-starlight">{displayName(e.name)}</span>
                  {alias && <span className="block truncate text-[11.5px] text-starlight-muted">also “{alias}”</span>}
                </span>
                <span className="text-[11px] text-starlight-muted">{typeLabel(e.type)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {mode === 'name' && text.trim() && nameMatches.length === 0 && (
        <p className="mt-2 px-1 text-[12.5px] text-starlight-muted">
          No name matches. Try <button type="button" className="underline hover:text-starlight" onClick={() => { setMode('meaning'); p.onSemanticQuery(text.trim()); }}>searching by meaning</button>.
        </p>
      )}

      {p.semanticQuery && (
        <SemanticResults
          query={p.semanticQuery}
          entities={p.entities}
          onResults={p.onSemanticResults}
          onPick={p.onPick}
          onClear={() => p.onSemanticQuery('')}
        />
      )}

      {open && (
        <div className="mt-3 grid grid-cols-2 gap-1.5">
          <Select value={p.filters.type} onValueChange={(v) => p.onFilters({ ...p.filters, type: v })}>
            <SelectTrigger size="sm" aria-label="Filter by type" className="filter-trigger w-full min-w-0">
              <SelectValue placeholder="Type" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {types.map(([t, n]) => (
                <SelectItem key={t} value={t}>
                  {typeLabel(t)} <span className="text-muted-foreground tabular-nums">· {n}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={p.filters.place} onValueChange={(v) => p.onFilters({ ...p.filters, place: v })}>
            <SelectTrigger size="sm" aria-label="Filter by country or region" className="filter-trigger w-full min-w-0">
              <SelectValue placeholder="Place" />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              <SelectItem value="all">All places</SelectItem>
              <SelectGroup>
                <SelectLabel>Regions</SelectLabel>
                {places.regions.map(([r, n]) => (
                  <SelectItem key={`r:${r}`} value={`r:${r}`}>
                    {r} <span className="text-muted-foreground tabular-nums">· {n}</span>
                  </SelectItem>
                ))}
              </SelectGroup>
              <SelectGroup>
                <SelectLabel>Countries</SelectLabel>
                {places.countries.map(([c, n]) => (
                  <SelectItem key={`c:${c}`} value={`c:${c}`}>
                    {c} <span className="text-muted-foreground tabular-nums">· {n}</span>
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
          <Select value={p.filters.cluster} onValueChange={(v) => p.onFilters({ ...p.filters, cluster: v })}>
            <SelectTrigger size="sm" aria-label="Filter by theme" className="filter-trigger col-span-2 w-full min-w-0">
              <SelectValue placeholder="Theme" />
            </SelectTrigger>
            <SelectContent className="max-h-80">
              <SelectItem value="all">All themes</SelectItem>
              {p.clusters.map((c) => (
                <SelectItem key={c.id} value={String(c.id)}>
                  {c.name} <span className="text-muted-foreground tabular-nums">· {c.size}</span>
                </SelectItem>
              ))}
              <SelectItem value="outliers">Outliers · unclustered</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      <div className="mt-2.5 flex min-h-6 items-center justify-between gap-2 px-0.5 text-[12px] text-starlight-muted">
        <span className="tabular-nums">
          {p.matchCount != null ? `${formatCount(p.matchCount)} of ${formatCount(p.entities.length)} lit` : `${formatCount(p.entities.length)} entities · ${p.clusters.length} themes`}
        </span>
        {active && (
          <button
            type="button"
            onClick={() => {
              p.onFilters(NO_FILTERS);
              p.onSemanticQuery('');
              setText('');
            }}
            className="font-medium text-gold-bright hover:underline"
          >
            Clear all
          </button>
        )}
        {!active && p.onStartTour && (
          <button type="button" onClick={p.onStartTour} className="flex items-center gap-1 font-medium text-gold-bright hover:underline">
            <Compass className="size-3.5" aria-hidden="true" /> Take the 5-stop tour
          </button>
        )}
      </div>
    </div>
  );
}

function SemanticResults({
  query,
  entities,
  onResults,
  onPick,
  onClear,
}: {
  query: string;
  entities: UniverseEntity[];
  onResults: (r: { id: string; score: number }[] | null) => void;
  onPick: (id: string) => void;
  onClear: () => void;
}) {
  const q = useSemanticSearch(query);
  const byId = new Map(entities.map((e) => [e.id, e]));
  const results = (q.data ?? []).filter((r) => byId.has(r.id));
  const rows = q.data;
  useEffect(() => {
    if (rows) onResults(rows);
  }, [rows, onResults]);
  useEffect(() => () => onResults(null), [onResults]);

  return (
    <div className="mt-3 border-t border-foreground/10 pt-2.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="min-w-0 truncate text-[12px] text-starlight-muted">
          Closest in meaning to <span className="text-starlight">“{query}”</span>
        </span>
        <button type="button" onClick={onClear} aria-label="Clear meaning search" className="text-starlight-muted hover:text-starlight">
          <X className="size-3.5" />
        </button>
      </div>
      {q.loading ? (
        <div className="mt-2 space-y-1.5" role="status">
          <span className="sr-only">Searching by meaning</span>
          <Loader2 className="size-4 animate-spin text-starlight-muted" aria-hidden="true" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-6 w-full opacity-20" />
          ))}
        </div>
      ) : q.error ? (
        <p className="mt-2 px-0.5 text-[12.5px] text-starlight-muted">Meaning search is unavailable right now. Try again in a moment.</p>
      ) : results.length === 0 ? (
        <p className="mt-2 px-0.5 text-[12.5px] text-starlight-muted">Nothing close in meaning. Try different words.</p>
      ) : (
        <ul className="mt-1.5 max-h-56 overflow-y-auto">
          {results.slice(0, 8).map((r) => {
            const e = byId.get(r.id);
            if (!e) return null;
            return (
              <li key={r.id}>
                <button type="button" onClick={() => onPick(r.id)} className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-secondary">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: starColor(e.clusterId, 1) }} aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-[14px] text-starlight">{displayName(e.name)}</span>
                  <span className="text-[11px] text-starlight-muted">{typeLabel(e.type)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
