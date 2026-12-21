import { useEffect, useState } from 'react';

export interface SemanticHit {
  id: string;
  score: number;
}

interface State {
  query: string;
  data: SemanticHit[] | null;
  error: boolean;
}

function isHit(v: unknown): v is SemanticHit {
  return typeof v === 'object' && v !== null && 'id' in v && typeof v.id === 'string' && 'score' in v && typeof v.score === 'number';
}

async function fetchHits(query: string, signal: AbortSignal): Promise<SemanticHit[]> {
  const res = await fetch('/api/semantic', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal,
  });
  if (!res.ok) throw new Error(`Meaning search failed (${res.status})`);
  const body: unknown = await res.json();
  const results = typeof body === 'object' && body !== null && 'results' in body ? body.results : null;
  return Array.isArray(results) ? results.filter(isHit) : [];
}

/** Entities closest in meaning to a free-text description (embedded on the server). */
export function useSemanticSearch(query: string) {
  const [state, setState] = useState<State>({ query: '', data: null, error: false });

  useEffect(() => {
    const controller = new AbortController();
    fetchHits(query, controller.signal).then(
      (data) => setState({ query, data, error: false }),
      (err: unknown) => {
        if (controller.signal.aborted) return;
        console.error(err);
        setState({ query, data: null, error: true });
      },
    );
    return () => controller.abort();
  }, [query]);

  const current = state.query === query;
  return {
    data: current ? state.data : null,
    loading: !current,
    error: current && state.error,
  };
}
