import type { Correction } from '@/music/score/types';
/** Thin client for the Caroloke server routes. No model names or settings live on the client. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PassageView {
  id: string;
  measures: number[];
  page: number;
  systemIndex: number;
  box: Box;
  reasons: string[];
  status: 'verified' | 'corrected' | 'unresolved';
  summary: string;
  alternatives: { label: string; musicxml: string }[];
}

export interface ScanResultView {
  musicxml: string;
  measures: { index: number; page: number; systemIndex: number; box: Box }[];
  passages: PassageView[];
  recapture: { page: number; code: string; message: string }[];
  tempo: { kind: 'printed' | 'suggested'; qpm: number; text: string | null; beatUnit: string | null };
  notation: { page: number; systemIndex: number; notation: string }[];
  lyricsPresent: boolean;
  /** The song's title as written on the sheet; null when none was legible. */
  title?: string | null;
  fullyVerified: boolean;
  notes: string[];
}

export interface JobView {
  id: string;
  status: 'running' | 'done' | 'failed' | 'cancelled';
  message: string;
  fraction: number;
  /** Current reading step (absent on older servers). */
  step?: { stage: 'find' | 'read' | 'check' | 'build'; done: number; total: number } | null;
  /** Seconds since the reading started, and since the current step started. */
  elapsedSec?: number;
  stepSec?: number;
  error: { code: string; message: string; recapture?: { page: number; code: string; message: string }[] } | null;
  result: ScanResultView | null;
}

export interface SongSummary {
  id: string;
  title: string;
  kind: 'scan' | 'import';
  revision: number;
  needsReview: number;
  updatedAt: string;
}

export interface SavedRevision {
  songId: string;
  title: string;
  kind: 'scan' | 'import';
  revision: number;
  musicxml: string;
  corrections: Correction[];
  passages: { status?: string }[];
  selectedGuide: string | null;
  band: { seat: string; instrument: string }[] | null;
  tempo: { kind?: string } | null;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function errorOf(text: string): { error: string; code: string | undefined } {
  let error = 'Something went wrong. Try again.';
  let code: string | undefined;
  try {
    const b: unknown = JSON.parse(text);
    if (b && typeof b === 'object') {
      if ('error' in b && typeof b.error === 'string') error = b.error;
      if ('code' in b && typeof b.code === 'string') code = b.code;
    }
  } catch {
    // non-JSON error body
  }
  return { error, code };
}

/** Responses come from this app's own routes, whose shapes the server defines; every one is a JSON object. */
function isBody<T>(v: unknown): v is T {
  return v !== null && typeof v === 'object';
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => {
      const url = typeof r.result === 'string' ? r.result : '';
      resolve(url.slice(url.indexOf(',') + 1));
    };
    r.onerror = () => reject(new ApiError('This photo couldn’t be read.', 0));
    r.readAsDataURL(blob);
  });
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/caroloke${path}`, { credentials: 'same-origin', ...init });
  const text = await res.text();
  if (!res.ok) {
    const { error, code } = errorOf(text);
    throw new ApiError(error, res.status, code);
  }
  const out: unknown = text ? JSON.parse(text) : {};
  if (!isBody<T>(out)) throw new ApiError('Unexpected response from the server.', res.status);
  return out;
}

const json = (method: string, data: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(data),
});

export const api = {
  upload: async (blob: Blob) => call<{ uploadId: string }>('/uploads', json('POST', { mime: blob.type || 'image/jpeg', data: await toBase64(blob) })),
  startScan: (pages: { uploadId: string; crop: Box | null; rotation: 0 | 90 | 180 | 270 }[], title: string | null) =>
    call<{ jobId: string }>('/scans', json('POST', { pages, title })),
  job: (id: string) => call<JobView>(`/scans/${id}`),
  cancel: (id: string) => call<{ ok: boolean }>(`/scans/${id}`, { method: 'DELETE' }),
  choose: (id: string, passage: string, option: number) => call<JobView>(`/scans/${id}/passages/${encodeURIComponent(passage)}/choose`, json('POST', { option })),
  retry: (id: string, passage: string, uploadId: string | null) => call<JobView>(`/scans/${id}/passages/${encodeURIComponent(passage)}/retry`, json('POST', { uploadId })),
  performPlan: (body: unknown) => call<{ plan: unknown; source: 'ai' | 'cache' | 'local' }>('/perform/plan', json('POST', body)),
  band: (features: unknown) => call<{ choice: { seat: string; instrument: string }[] | null; source: 'ai' | 'local' }>('/band', json('POST', features)),
  songs: () => call<{ songs: SongSummary[] }>('/songs'),
  song: (id: string) => call<SavedRevision>(`/songs/${id}`),
  saveSong: (body: {
    title: string;
    kind: 'scan' | 'import';
    jobId: string | null;
    musicxml: string;
    corrections: unknown[];
    passages: unknown[];
    selectedGuide: string | null;
    band: unknown;
    tempo: unknown;
    needsReview: number;
  }) => call<{ id: string }>('/songs', json('POST', body)),
  patchSong: (id: string, patch: Record<string, unknown>) => call<{ ok: boolean; revision: number | null }>(`/songs/${id}`, json('PATCH', patch)),
  deleteSong: (id: string) => call<{ ok: boolean }>(`/songs/${id}`, { method: 'DELETE' }),

  // ── Compose ──
  composeTurn: (body: unknown) => call<{ jobId: string; duplicate: boolean }>('/compose/turn', json('POST', body)),
  composeArrange: (body: unknown) => call<{ jobId: string; duplicate: boolean }>('/compose/arrange', json('POST', body)),
  composeJob: (id: string) => call<ComposeJobView>(`/compose/jobs/${id}`),
  arrangements: (songId: string) => call<{ songRevision: number; arrangements: ArrangementRowView[] }>(`/songs/${songId}/arrangements`),
  saveArrangement: (songId: string, body: unknown) => call<{ arrangement: ArrangementRowView }>(`/songs/${songId}/arrangements`, json('POST', body)),
  renameArrangement: (id: string, name: string) => call<{ ok: boolean }>(`/arrangements/${id}`, json('PATCH', { name })),
  duplicateArrangement: (id: string, name: string) => call<{ arrangement: ArrangementRowView }>(`/arrangements/${id}/duplicate`, json('POST', { name })),
  deleteArrangement: (id: string) => call<{ ok: boolean }>(`/arrangements/${id}`, { method: 'DELETE' }),
  chat: (songId: string) => call<{ messages: SavedChatMessage[] }>(`/songs/${songId}/chat`),
  addChat: (songId: string, m: { role: 'user' | 'assistant'; text: string; options: string[] | null }) => call<{ id: string }>(`/songs/${songId}/chat`, json('POST', m)),
  clearChat: (songId: string) => call<{ ok: boolean }>(`/songs/${songId}/chat`, { method: 'DELETE' }),
  revision: (songId: string, rev: number) => call<{ musicxml: string; revision: number }>(`/songs/${songId}/revisions/${rev}`),
};

export interface ModelCallView {
  task: string;
  model: string;
  effort: string;
  fallback: boolean;
  prompt: string;
}

export interface ComposeJobView {
  id: string;
  requestId: string;
  baseRevision: number;
  status: 'working' | 'done' | 'failed';
  progress: string;
  reply: string | null;
  action: unknown;
  plan: unknown;
  repaired: boolean;
  band: { seat: string; instrument: string }[] | null;
  error: { kind: 'unavailable' | 'invalid' | 'denied' | 'failed'; message: string; details: string[] } | null;
  models: ModelCallView[];
}

export interface ArrangementRowView {
  id: string;
  songId: string;
  name: string;
  scoreRevision: number;
  config: unknown;
  events: unknown;
  createdAt: string;
  updatedAt: string;
}

export interface SavedChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  options: string[] | null;
  createdAt: string;
}
