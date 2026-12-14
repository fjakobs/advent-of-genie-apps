import { z } from 'zod';
import {
  InterpretResponseSchema,
  PlanSchema,
  PropertySnapshotSchema,
  ReservationSchema,
  SearchResponseSchema,
  type PropertySnapshot,
  type SearchSpec,
  type SortKey,
  type TripDetails,
} from '../../../shared/travel';

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const ErrorBody = z.object({ error: z.string() });

async function call<T>(schema: z.ZodType<T>, url: string, init?: { method?: string; body?: unknown; signal?: AbortSignal }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? 'GET',
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    signal: init?.signal,
  });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const err = ErrorBody.safeParse(json);
    throw new ApiError(err.success ? err.data.error : 'Something went wrong. Please try again.', res.status);
  }
  return schema.parse(json);
}

/** Reads a newline-delimited JSON stream that ends with one result line (blank lines are heartbeats). */
async function stream<T>(schema: z.ZodType<T>, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });
  const text = await res.text();
  const line = text.split('\n').map((l) => l.trim()).filter(Boolean).pop();
  const json: unknown = line ? JSON.parse(line) : null;
  const err = ErrorBody.safeParse(json);
  if (!res.ok || err.success) throw new ApiError(err.success ? err.data.error : 'Something went wrong. Please try again.', res.status);
  return schema.parse(json);
}

const Ok = z.object({ ok: z.boolean() });
const Text = z.object({ text: z.string().nullable() });

export const api = {
  config: () => call(z.object({ day: z.number().nullable() }), '/api/config'),
  me: () => call(z.object({ signedIn: z.boolean(), name: z.string().nullable() }), '/api/me'),

  interpret: (query: string, previous: SearchSpec | null) =>
    call(InterpretResponseSchema, '/api/interpret', { method: 'POST', body: { query, previous } }),
  search: (spec: SearchSpec, sort: SortKey, page: number, signal?: AbortSignal) =>
    call(SearchResponseSchema, '/api/search', { method: 'POST', body: { spec, sort, page, pageSize: 13 }, signal }),
  intro: (body: { query: string; summary: string; total: number; top: string[] }) =>
    call(Text, '/api/intro', { method: 'POST', body }),
  matchNarrative: (body: { query: string; spec: SearchSpec; propertyId: number }) =>
    call(Text, '/api/match-narrative', { method: 'POST', body }),

  saved: () => call(z.object({ saved: z.array(PropertySnapshotSchema) }), '/api/saved'),
  save: (snapshot: PropertySnapshot) => call(Ok, '/api/saved', { method: 'POST', body: snapshot }),
  unsave: (id: number) => call(Ok, `/api/saved/${id}`, { method: 'DELETE' }),

  plans: () => call(z.object({ plans: z.array(PlanSchema) }), '/api/plans'),
  plan: (id: string) => call(z.object({ plan: PlanSchema }), `/api/plans/${encodeURIComponent(id)}`),
  createPlan: (body: { title: string; query: string; spec: SearchSpec; property: PropertySnapshot; trip: TripDetails }) =>
    call(z.object({ plan: PlanSchema }), '/api/plans', { method: 'POST', body }),
  updatePlan: (id: string, body: { title?: string; trip?: TripDetails }) =>
    call(z.object({ plan: PlanSchema }), `/api/plans/${encodeURIComponent(id)}`, { method: 'PATCH', body }),
  deletePlan: (id: string) => call(Ok, `/api/plans/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  generateBrochure: (id: string) =>
    stream(z.object({ plan: PlanSchema.nullable(), notice: z.string().nullable() }), `/api/plans/${encodeURIComponent(id)}/brochure`),
  reserve: (id: string) =>
    call(z.object({ reservation: ReservationSchema }), `/api/plans/${encodeURIComponent(id)}/reserve`, { method: 'POST', body: {} }),

  reservations: () => call(z.object({ reservations: z.array(ReservationSchema) }), '/api/reservations'),
  reservation: (ref: string) => call(z.object({ reservation: ReservationSchema }), `/api/reservations/${encodeURIComponent(ref)}`),
};
