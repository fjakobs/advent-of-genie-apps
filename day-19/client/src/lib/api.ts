import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import type {
  AskResult,
  EvaluationConfig,
  EvaluationStats,
  EvaluationSummary,
  GameSummary,
  Memory,
  MemoryEventRecord,
  MemoryInfluenceRecord,
  ModelOption,
  StoredEvent,
} from '../../../shared/types/poker';

export class ApiError extends Error {
  readonly status: number;
  /** Set on a 409 when another evaluation is already running. */
  readonly evaluationId: string | null;
  constructor(message: string, status: number, evaluationId: string | null = null) {
    super(message);
    this.status = status;
    this.evaluationId = evaluationId;
  }
}

/** Response bodies follow the shared contract in shared/types/poker.ts; only the outer shape is checked here. */
function body<T>() {
  return z.custom<T>((v) => v !== null && typeof v === 'object');
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    let evaluationId: string | null = null;
    try {
      const body: unknown = await res.json();
      if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') msg = body.error;
      if (body && typeof body === 'object' && 'evaluationId' in body && typeof body.evaluationId === 'string') evaluationId = body.evaluationId;
    } catch {
      // keep the generic message
    }
    throw new ApiError(msg, res.status, evaluationId);
  }
  const json: unknown = await res.json();
  return body<T>().parse(json);
}

export interface EvaluationDetail {
  evaluation: EvaluationSummary;
  games: GameSummary[];
  agentStates: Record<string, string>;
  canAsk: boolean;
}

export const api = {
  models: () => request<ModelOption[]>('/api/models'),
  evaluations: () => request<EvaluationSummary[]>('/api/evaluations'),
  evaluation: (id: string) => request<EvaluationDetail>(`/api/evaluations/${id}`),
  create: (config: EvaluationConfig) => request<{ id: string }>('/api/evaluations', { method: 'POST', body: JSON.stringify(config) }),
  control: (id: string, op: 'pause' | 'resume' | 'stop') => request<{ status: string }>(`/api/evaluations/${id}/${op}`, { method: 'POST' }),
  ask: (id: string, pid: string, question: string) =>
    request<AskResult>(`/api/evaluations/${id}/participants/${pid}/ask`, { method: 'POST', body: JSON.stringify({ question }) }),
  memories: (id: string) => request<{ memories: Memory[]; events: MemoryEventRecord[]; influences: MemoryInfluenceRecord[] }>(`/api/evaluations/${id}/memories`),
  stats: (id: string) => request<EvaluationStats>(`/api/evaluations/${id}/stats`),
};

/** Fetches once and optionally re-polls. */
/** `key` identifies the request; a new key refetches from scratch. */
export function usePolling<T>(fn: (() => Promise<T>) | null, intervalMs: number | null, key: string) {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null; done: boolean }>({ key: '', data: null, error: null, done: false });
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const tick = async () => {
      const f = fnRef.current;
      if (!f) {
        setState({ key, data: null, error: null, done: true });
        return;
      }
      let next: { data: T | null; error: string | null } = { data: null, error: null };
      try {
        next = { data: await f(), error: null };
      } catch (err) {
        next = { data: null, error: err instanceof Error ? err.message : 'Something went wrong' };
      }
      if (!alive) return;
      setState((prev) => ({ key, done: true, error: next.error, data: next.data ?? (prev.key === key ? prev.data : null) }));
      if (intervalMs) timer = setTimeout(() => void tick(), intervalMs);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [key, intervalMs]);
  const current = state.key === key;
  return { data: current ? state.data : null, error: current ? state.error : null, loading: !current || !state.done };
}

type StreamStatus = 'connecting' | 'live' | 'ended' | 'error';
const storedEvent = z.custom<StoredEvent>((v) => v !== null && typeof v === 'object' && 'seq' in v && 'event' in v);

/** All events of a game: history first, then live updates over server-sent events. */
export function useGameEvents(gameId: string | null) {
  const [state, setState] = useState<{ gameId: string | null; events: StoredEvent[]; status: StreamStatus }>({ gameId: null, events: [], status: 'connecting' });
  useEffect(() => {
    if (!gameId) return;
    const buffer: StoredEvent[] = [];
    let ended = false;
    let raf: number | null = null;
    const flush = () => {
      raf = null;
      if (!buffer.length) return;
      const batch = buffer.splice(0);
      setState((prev) => {
        const events = prev.gameId === gameId ? prev.events.slice() : [];
        for (const e of batch) if (e.seq === events.length) events.push(e);
        return { gameId, events, status: prev.gameId === gameId ? prev.status : 'live' };
      });
    };
    const setStatus = (status: StreamStatus) =>
      setState((prev) => (prev.gameId === gameId ? { ...prev, status } : { gameId, events: [], status }));
    const es = new EventSource(`/api/games/${gameId}/stream`);
    es.onopen = () => setStatus('live');
    es.onmessage = (m) => {
      try {
        const parsed = storedEvent.safeParse(JSON.parse(String(m.data)));
        if (!parsed.success) return;
        buffer.push(parsed.data);
        if (raf === null) raf = requestAnimationFrame(flush);
      } catch {
        // ignore malformed frames
      }
    };
    es.addEventListener('end', () => {
      ended = true;
      flush();
      setStatus('ended');
      es.close();
    });
    es.onerror = () => {
      if (!ended) setStatus('error');
    };
    return () => {
      es.close();
      if (raf !== null) cancelAnimationFrame(raf);
    };
  }, [gameId]);
  const current = gameId !== null && state.gameId === gameId;
  return { events: current ? state.events : [], status: current ? state.status : 'connecting' };
}
