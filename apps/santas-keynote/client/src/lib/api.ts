import type { PollType } from '../deck';

export interface PollResults {
  id: string;
  type: PollType;
  open: boolean;
  total: number;
  counts: Record<string, number>;
  sliderAverage: number | null;
  sliderHistogram: number[];
}

export interface ParticipantSummary {
  id: string;
  username: string;
}

/** State pushed to the presenter socket. */
export interface PresenterState {
  role: 'presenter';
  code: string;
  currentSlide: number;
  version: number;
  participantCount: number;
  participants: ParticipantSummary[];
  polls: Record<string, PollResults>;
}

/** State pushed to a participant socket. */
export interface ParticipantState {
  role: 'participant';
  code: string;
  currentSlide: number;
  version: number;
  participantCount: number;
  polls: Record<string, PollResults>;
  myVotes: Record<string, string | number>;
  you: { participantId: string } | null;
}

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(text || `Request failed (${res.status})`);
  }
  return (await res.json()) as T;
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  return (await res.json()) as T;
}

/** Thin REST surface used only to bootstrap a session; live traffic is WebSocket. */
export const api = {
  createSession: () => postJson<{ code: string }>('/api/session/create'),
  sessionExists: (code: string) => getJson<{ exists: boolean }>(`/api/session/${code}/exists`),
};
