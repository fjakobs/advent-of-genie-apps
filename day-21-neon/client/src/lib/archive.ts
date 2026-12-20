import { useEffect, useState } from 'react';
import { z } from 'zod';
import { ArchiveRows, type ArchiveName, type ArchiveParams, type ArchiveRow } from '../../../shared/archive';

function urlFor(name: ArchiveName, params: Record<string, string | number>): string {
  const query = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
  const key = encodeURIComponent(String(params.key ?? ''));
  switch (name) {
    case 'overview':
      return '/api/archive/overview';
    case 'year_counts':
      return '/api/archive/year-counts';
    case 'yearly_mentions':
      return '/api/archive/yearly-mentions';
    case 'yearly_categories':
      return '/api/archive/yearly-categories';
    case 'browse':
      return `/api/letters?${query}`;
    case 'by_keys':
      return `/api/letters/by-keys?${query}`;
    case 'detail':
      return `/api/letters/${key}`;
    case 'related':
      return `/api/letters/${key}/related`;
  }
}

const ErrorBody = z.object({ error: z.string() });
const FALLBACK = 'The archive couldn’t be read just now.';

type State<T> = { url: string; data: T[] | null; error: string | null };

/** Reads one of the archive routes. Keeps the previous rows while a new request loads. */
export function useArchive<K extends ArchiveName>(name: K, params: ArchiveParams[K]) {
  const url = urlFor(name, params);
  const [state, setState] = useState<State<ArchiveRow<K>>>({ url: '', data: null, error: null });

  useEffect(() => {
    const ctrl = new AbortController();
    const schema = z.object({ data: z.array(ArchiveRows[name]) });
    fetch(url, { signal: ctrl.signal })
      .then(async (res) => {
        const body: unknown = await res.json();
        if (!res.ok) throw new Error(ErrorBody.safeParse(body).data?.error ?? FALLBACK);
        const parsed = schema.safeParse(body);
        if (!parsed.success) throw new Error(FALLBACK);
        setState({ url, data: parsed.data.data, error: null });
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        setState((s) => ({ url, data: s.data, error: err instanceof Error ? err.message : FALLBACK }));
      });
    return () => ctrl.abort();
  }, [url, name]);

  return { data: state.data, loading: state.url !== url, error: state.url === url ? state.error : null };
}
