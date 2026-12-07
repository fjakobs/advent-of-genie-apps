import { useEffect, useRef, useState } from 'react';
import { fallbackBriefing, readinessFor, type BriefingInput } from '@/lib/readiness';

export interface Briefing {
  text: string;
  source: 'model' | 'fallback';
  forKey: string;
}

/** Stable key: only meaningful changes (mode, levels, Kp to 1 decimal, times) trigger a new briefing. */
export function briefingKey(b: BriefingInput): string {
  return [b.mode, b.G, b.S, b.R, b.kp == null ? 'x' : b.kp.toFixed(1), b.scalesObservedMs, b.kpObservedMs].join('|');
}

/** Calls the backend briefing route; on any failure returns the deterministic explanation. */
export async function fetchBriefing(b: BriefingInput): Promise<Briefing> {
  const forKey = briefingKey(b);
  const fallback: Briefing = {
    text: fallbackBriefing({ ...b, readiness: readinessFor({ G: b.G, S: b.S, R: b.R }) }),
    source: 'fallback',
    forKey,
  };
  try {
    const res = await fetch('/api/briefing', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: b.mode,
        G: b.G,
        S: b.S,
        R: b.R,
        kp: b.kp,
        scalesObservedMs: b.scalesObservedMs,
        kpObservedMs: b.kpObservedMs,
      }),
    });
    if (!res.ok) return fallback;
    const json: unknown = await res.json();
    if (!json || typeof json !== 'object') return fallback;
    const text = 'text' in json && typeof json.text === 'string' ? json.text : null;
    if (!text) return fallback;
    return { text, source: 'source' in json && json.source === 'model' ? 'model' : 'fallback', forKey };
  } catch {
    return fallback;
  }
}

/**
 * AI mission briefing for the given inputs, debounced so slider drags don't call the model.
 * The readiness decision is never taken from the response.
 */
export function useBriefing(input: BriefingInput | null, debounceMs = 1400) {
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const reqId = useRef(0);
  const lastTick = useRef(0);
  const inputRef = useRef(input);
  const key = input ? briefingKey(input) : null;

  useEffect(() => {
    inputRef.current = input;
  });

  useEffect(() => {
    if (!key) return;
    const manual = tick !== lastTick.current;
    lastTick.current = tick;
    const t = window.setTimeout(
      () => {
        const b = inputRef.current;
        if (!b) return;
        const id = ++reqId.current;
        setLoading(true);
        void fetchBriefing(b).then((r) => {
          if (id !== reqId.current) return;
          setBriefing(r);
          setLoading(false);
        });
      },
      manual ? 0 : debounceMs,
    );
    return () => window.clearTimeout(t);
  }, [key, tick, debounceMs]);

  return {
    briefing,
    loading,
    refresh: () => setTick((n) => n + 1),
    stale: briefing != null && briefing.forKey !== key,
  };
}
