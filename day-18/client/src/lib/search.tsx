import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { diffSpecs } from '../../../shared/chips';
import {
  AlternativeSchema,
  EMPTY_SPEC,
  PropertyResultSchema,
  SORTS,
  SearchSpecSchema,
  SpecChangeSchema,
  type PropertyResult,
  type SearchSpec,
  type SortKey,
} from '../../../shared/travel';
import { api } from './api';

const PersistedSchema = z.object({
  messages: z.array(z.string()),
  spec: SearchSpecSchema,
  summary: z.string(),
  changes: z.array(SpecChangeSchema),
  notice: z.string().nullable(),
  sort: z.enum(SORTS),
  results: z.array(PropertyResultSchema),
  total: z.number(),
  alternatives: z.array(AlternativeSchema),
  page: z.number(),
  status: z.enum(['idle', 'interpreting', 'searching', 'ready', 'error']),
  loadingMore: z.boolean(),
  error: z.string().nullable(),
  intro: z.string().nullable(),
});

export type SearchState = z.infer<typeof PersistedSchema>;
export type SearchStatus = SearchState['status'];

const INITIAL: SearchState = {
  messages: [], spec: EMPTY_SPEC, summary: '', changes: [], notice: null, sort: 'best', results: [], total: 0,
  alternatives: [], page: 0, status: 'idle', loadingMore: false, error: null, intro: null,
};

type Actions = {
  start: (text: string) => Promise<void>;
  refine: (text: string) => Promise<void>;
  applySpec: (spec: SearchSpec) => Promise<void>;
  setSort: (sort: SortKey) => Promise<void>;
  loadMore: () => Promise<void>;
  retry: () => Promise<void>;
  reset: () => void;
};

const Ctx = createContext<(SearchState & Actions) | null>(null);
const STORAGE_KEY = 'elf-search-v1';

function restore(): SearchState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return INITIAL;
    const parsed = PersistedSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return INITIAL;
    const s = { ...parsed.data, loadingMore: false };
    if (s.status === 'ready' || s.status === 'idle') return s;
    return { ...s, status: 'error', error: 'Your last search was interrupted.' };
  } catch {
    return INITIAL;
  }
}

const message = (err: unknown) => (err instanceof Error && err.message ? err.message : 'Something went wrong. Please try again.');

export function SearchProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SearchState>(restore);
  const stateRef = useRef(state);
  const requestId = useRef(0);

  useEffect(() => {
    stateRef.current = state;
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [state]);

  const fetchIntro = (id: number, query: string, summary: string, total: number, results: PropertyResult[]) => {
    if (total === 0) return;
    api
      .intro({ query, summary, total, top: results.slice(0, 3).map((r) => `${r.title} (${r.destination})`) })
      .then(({ text }) => {
        if (requestId.current === id) setState((s) => ({ ...s, intro: text }));
      })
      .catch(() => undefined);
  };

  const runSearch = async (next: Partial<SearchState> & { spec: SearchSpec; sort: SortKey }) => {
    const id = ++requestId.current;
    const base = { ...stateRef.current, ...next };
    setState((s) => ({ ...s, ...next, status: 'searching', error: null, intro: null, page: 0 }));
    try {
      const res = await api.search(next.spec, next.sort, 0);
      if (requestId.current !== id) return;
      setState((s) => ({ ...s, results: res.results, total: res.total, alternatives: res.alternatives, status: 'ready' }));
      fetchIntro(id, base.messages.join(' / '), base.summary, res.total, res.results);
    } catch (err) {
      if (requestId.current === id) setState((s) => ({ ...s, status: 'error', error: message(err) }));
    }
  };

  const interpretAndSearch = async (text: string, refine: boolean) => {
    const id = ++requestId.current;
    const prev = stateRef.current;
    const messages = refine ? [...prev.messages, text] : [text];
    setState((s) => ({ ...(refine ? s : INITIAL), messages, status: 'interpreting', error: null, changes: [], intro: null }));
    try {
      const res = await api.interpret(text, refine ? prev.spec : null);
      if (requestId.current !== id) return;
      await runSearch({ spec: res.spec, summary: res.summary, changes: res.changes, notice: res.notice, sort: refine ? prev.sort : 'best', messages });
    } catch (err) {
      if (requestId.current === id) setState((s) => ({ ...s, status: 'error', error: message(err) }));
    }
  };

  const actions: Actions = {
    start: (text) => interpretAndSearch(text, false),
    refine: (text) => interpretAndSearch(text, true),
    applySpec: (spec) => {
      const prev = stateRef.current;
      return runSearch({ spec, sort: prev.sort, changes: diffSpecs(prev.spec, spec) });
    },
    setSort: (sort) => runSearch({ spec: stateRef.current.spec, sort, changes: [] }),
    loadMore: async () => {
      const s = stateRef.current;
      if (s.loadingMore || s.results.length >= s.total) return;
      const id = requestId.current;
      setState((x) => ({ ...x, loadingMore: true }));
      try {
        const res = await api.search(s.spec, s.sort, s.page + 1);
        if (requestId.current !== id) return;
        setState((x) => ({ ...x, results: [...x.results, ...res.results], page: x.page + 1, loadingMore: false }));
      } catch (err) {
        setState((x) => ({ ...x, loadingMore: false, error: message(err) }));
      }
    },
    retry: async () => {
      const s = stateRef.current;
      if (s.messages.length === 0) return;
      if (s.summary) await runSearch({ spec: s.spec, sort: s.sort });
      else await interpretAndSearch(s.messages[s.messages.length - 1] ?? '', false);
    },
    reset: () => {
      requestId.current++;
      setState(INITIAL);
    },
  };

  return <Ctx.Provider value={{ ...state, ...actions }}>{children}</Ctx.Provider>;
}

export function useSearch() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useSearch must be used inside SearchProvider');
  return ctx;
}
