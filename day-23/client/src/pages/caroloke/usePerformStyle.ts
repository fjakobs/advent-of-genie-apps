/**
 * How a melody-only song is played: the singer picks a style; the deterministic plan plays at once
 * and the AI director's plan (cached per song + style) replaces it when it arrives, unless music
 * is playing, so nothing jumps under the singer.
 */
import { useEffect, useRef, useState } from 'react';
import type { CarolokeEngine } from '@/music/audio/engine';
import type { LoadedSong } from '@/music/load';
import { performSong, performSongOf } from '@/music/perform/perform';
import { api } from '@/lib/api';
import { DEFAULT_PERFORM_STYLE, PERFORM_STYLES, PerformancePlan, type PerformStyle } from '../../../../shared/perform/plan';

const STYLE_KEY = 'caroloke.perform.style';
const PLAN_PREFIX = 'caroloke.perform.plan.';

const isStyle = (s: string | null): s is PerformStyle => PERFORM_STYLES.some((x) => x === s);

function readStyle(): PerformStyle {
  const s = localStorage.getItem(STYLE_KEY);
  return isStyle(s) ? s : DEFAULT_PERFORM_STYLE;
}

async function songKey(song: LoadedSong, style: PerformStyle): Promise<string> {
  const ps = performSongOf(song);
  const text = JSON.stringify([style, ps.barStarts, ps.digest.melody.map((n) => [n.midi, n.q, n.dur, n.syl])]);
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf).slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

function cachedPlan(key: string): PerformancePlan | null {
  try {
    const raw = localStorage.getItem(PLAN_PREFIX + key);
    const p = raw ? PerformancePlan.safeParse(JSON.parse(raw)) : null;
    return p?.success ? p.data : null;
  } catch {
    return null;
  }
}

export interface PerformStyleState {
  /** Null when the song has its own written accompaniment (style doesn't apply). */
  style: PerformStyle | null;
  setStyle: (s: PerformStyle) => void;
  /** 'ai' once the director's plan is playing. */
  source: 'local' | 'ai';
  character: string | null;
}

export function usePerformStyle(engine: CarolokeEngine, original: LoadedSong | null, onOriginal: (s: LoadedSong) => void): PerformStyleState {
  const [style, setStyleState] = useState<PerformStyle>(readStyle);
  const [source, setSource] = useState<'local' | 'ai'>('local');
  const pending = useRef<LoadedSong | null>(null);
  const applies = !!(original && (original.originalArrangement ?? original.arrangement).melodyOnly);
  const current = original?.arrangement.perform;

  // The director's plan for this song + style (cache first, then the server).
  useEffect(() => {
    if (!original || !applies) return;
    let alive = true;
    const base: LoadedSong = { ...original, arrangement: original.originalArrangement ?? original.arrangement };
    const put = (plan: PerformancePlan | null, src: 'local' | 'ai') => {
      if (!alive) return;
      const next = performSong(base, style, plan);
      setSource(src);
      if (engine.state === 'playing' && current?.style === style) pending.current = next;
      else onOriginal(next);
    };
    void songKey(base, style).then((key) => {
      const hit = cachedPlan(key);
      if (hit) return put(hit, 'ai');
      if (current?.style !== style) put(null, 'local');
      if (style === 'as-written') return;
      void api
        .performPlan({ song: performSongOf(base, base.score.title ?? ''), style, direction: null })
        .then((r) => {
          const p = PerformancePlan.safeParse(r.plan);
          if (!p.success) return;
          localStorage.setItem(PLAN_PREFIX + key, JSON.stringify(p.data));
          put(p.data, 'ai');
        })
        .catch(() => undefined);
    });
    return () => {
      alive = false;
    };
    // Re-run per song (its score) and style only.
  }, [original?.score, style, applies]);

  // A plan that arrived mid-song goes on once the music stops.
  useEffect(() => {
    if (engine.state !== 'playing' && pending.current) {
      const next = pending.current;
      pending.current = null;
      onOriginal(next);
    }
  });

  const setStyle = (s: PerformStyle) => {
    localStorage.setItem(STYLE_KEY, s);
    setStyleState(s);
  };
  return { style: applies ? style : null, setStyle, source, character: current?.plan.character ?? null };
}
