import { useEffect, useState } from 'react';
import { z } from 'zod';
import { fetchJson, fetchOrThrow } from './fetch-or-throw';

export const PrefsSchema = z.object({
  uiLang: z.enum(['en', 'nl', 'de']),
  sessionSize: z.number(),
  newPerSession: z.number(),
  retention: z.number(),
  style: z.enum(['mixed', 'typed', 'flashcards']),
  autoSpeak: z.boolean(),
  strictAccents: z.boolean(),
});
export type Prefs = z.infer<typeof PrefsSchema>;
export const MeSchema = z.object({ user: z.string(), prefs: PrefsSchema });

export const ModuleSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceLang: z.string(),
  targetLang: z.string(),
  examDate: z.string().nullable(),
  words: z.number(),
  due: z.number(),
  fresh: z.number(),
  mastery: z.number(),
  readiness: z.number().nullable(),
  imageCount: z.number(),
  coverImageId: z.string().nullable(),
});
export type ModuleSummary = z.infer<typeof ModuleSummarySchema>;

export const WordSchema = z.object({
  id: z.string(),
  term: z.string(),
  translation: z.string(),
  grammar: z.string().nullable(),
  pos: z.string().nullable(),
  gender: z.string().nullable(),
  example: z.string().nullable(),
  recognize: z.number(),
  produce: z.number(),
  attempts: z.number(),
  accuracy: z.number().nullable(),
  textbookAccuracy: z.number().nullable(),
});
export type Word = z.infer<typeof WordSchema>;

export const ModuleDetailSchema = z.object({
  id: z.string(),
  name: z.string(),
  sourceLang: z.string(),
  targetLang: z.string(),
  examDate: z.string().nullable(),
  mastery: z.number(),
  readiness: z.number().nullable(),
  due: z.number(),
  images: z.array(z.string()),
  words: z.array(WordSchema),
});
export type ModuleDetail = z.infer<typeof ModuleDetailSchema>;

export const ItemSchema = z.object({
  cardId: z.string(),
  wordId: z.string(),
  moduleId: z.string(),
  moduleName: z.string(),
  direction: z.enum(['recognize', 'produce']),
  exercise: z.enum(['typed', 'flashcard', 'context', 'intro']),
  prompt: z.string(),
  expected: z.string(),
  promptLang: z.string(),
  answerLang: z.string(),
  sourceLang: z.string(),
  term: z.string(),
  translation: z.string(),
  grammar: z.string().nullable(),
  pos: z.string().nullable(),
  gender: z.string().nullable(),
  example: z.string().nullable(),
  reps: z.number(),
  mastery: z.number(),
  context: z.object({ sentence: z.string(), answer: z.string(), hint: z.string() }).nullable(),
  mnemonics: z.record(z.string(), z.string()).default({}),
});
export type Item = z.infer<typeof ItemSchema>;
export const SessionSchema = z.object({ items: z.array(ItemSchema) });

export const OverviewSchema = z.object({
  due: z.number(),
  fresh: z.number(),
  byDirection: z.object({
    recognize: z.object({ due: z.number(), fresh: z.number() }),
    produce: z.object({ due: z.number(), fresh: z.number() }),
  }),
  sessionSize: z.number(),
  newPerSession: z.number(),
  words: z.number(),
  weak: z.number(),
  nextDue: z.string().nullable(),
  nextExam: z.object({ moduleId: z.string(), name: z.string(), date: z.string(), readiness: z.number().nullable() }).nullable(),
});
export type Overview = z.infer<typeof OverviewSchema>;

export const ProgressSchema = z.object({
  dueNow: z.number(),
  dueToday: z.number(),
  streak: z.number(),
  reviews30: z.number(),
  retention: z.number().nullable(),
  textbookAccuracy: z.number().nullable(),
  spellingAccuracy: z.number().nullable(),
  levels: z.array(z.number()),
  history: z.array(z.object({ day: z.string(), reviews: z.number(), correct: z.number() })),
  languages: z.array(z.object({ source: z.string().optional(), target: z.string().optional(), words: z.number(), mastery: z.number() })),
  weak: z.array(z.object({ wordId: z.string(), term: z.string(), translation: z.string(), moduleName: z.string(), score: z.number(), mastery: z.number() })),
  mistakes: z.array(
    z.object({ wordId: z.string(), term: z.string(), translation: z.string(), moduleName: z.string(), misses: z.number(), lastWrong: z.string().nullable(), kinds: z.array(z.string()) }),
  ),
});
export type Progress = z.infer<typeof ProgressSchema>;

export const EntrySchema = z.object({
  term: z.string(),
  translation: z.string(),
  grammar: z.string().nullish(),
  pos: z.string().nullish(),
  gender: z.string().nullish(),
  example: z.string().nullish(),
});
export type Entry = z.infer<typeof EntrySchema>;

const fail = (r: Response) => `Request failed (${r.status})`;
const jsonInit = (method: string, data: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

export const api = {
  get: <T>(url: string, schema: z.ZodType<T>) => fetchJson(url, undefined, schema, fail),
  send: <T>(method: string, url: string, data: unknown, schema: z.ZodType<T>) => fetchJson(url, jsonInit(method, data), schema, fail),
  sendRaw: (method: string, url: string, data?: unknown) => fetchOrThrow(url, data === undefined ? { method } : jsonInit(method, data), fail),
};

/** Loads JSON from `url` (null skips); `reload` re-fetches. */
export function useApi<T>(url: string | null, schema: z.ZodType<T>) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean; key: string | null }>({
    data: null,
    error: null,
    loading: url !== null,
    key: null,
  });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (url === null) return;
    let alive = true;
    api.get(url, schema).then(
      (data) => alive && setState({ data, error: null, loading: false, key: url }),
      (e: unknown) => alive && setState((s) => ({ ...s, error: e instanceof Error ? e.message : 'Error', loading: false, key: url })),
    );
    return () => {
      alive = false;
    };
  }, [url, schema, nonce]);
  const reload = () => setNonce((n) => n + 1);
  const stale = state.key !== url;
  return { data: stale && state.key !== null ? null : state.data, error: stale ? null : state.error, loading: url !== null && (stale || state.loading), reload };
}
