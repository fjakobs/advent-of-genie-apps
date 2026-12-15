// In-memory live-presentation store. The app runs on a single machine, so all
// session state lives in process memory and is shared across every connected
// client. Presence (how many people are live) is tracked by the WebSocket hub.
import { POLL_LIST, POLLS, SLIDE_COUNT, type PollConfig } from './deck';

export interface PollState {
  id: string;
  open: boolean;
  counts: Record<string, number>; // optionId -> votes (choice/prediction/final)
  sliderValues: number[]; // raw slider submissions (invest)
  voters: Record<string, string | number>; // participantId -> their answer
}

export interface Participant {
  id: string;
  username: string;
  joinedAt: number;
}

export interface Session {
  code: string;
  createdAt: number;
  currentSlide: number;
  participants: Record<string, Participant>;
  polls: Record<string, PollState>;
  version: number;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no ambiguous chars (0/O/1/I)
const sessions = new Map<string, Session>();

function freshPoll(cfg: PollConfig): PollState {
  const counts: Record<string, number> = {};
  for (const id of cfg.optionIds) counts[id] = 0;
  return { id: cfg.id, open: false, counts, sliderValues: [], voters: {} };
}

function freshPolls(): Record<string, PollState> {
  const polls: Record<string, PollState> = {};
  for (const cfg of POLL_LIST) polls[cfg.id] = freshPoll(cfg);
  return polls;
}

function makeCode(): string {
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
  } while (sessions.has(code));
  return code;
}

export function createSession(): Session {
  const code = makeCode();
  const session: Session = {
    code,
    createdAt: Date.now(),
    currentSlide: 0,
    participants: {},
    polls: freshPolls(),
    version: 1,
  };
  sessions.set(code, session);
  return session;
}

export function getSession(code: string): Session | undefined {
  return sessions.get(code.toUpperCase());
}

function bump(session: Session): void {
  session.version += 1;
}

export function registerParticipant(session: Session, id: string, username: string): Participant {
  const clean = username.trim().slice(0, 24) || 'Guest';
  const existing = session.participants[id];
  if (existing) {
    if (existing.username !== clean) {
      existing.username = clean;
      bump(session);
    }
    return existing;
  }
  const participant: Participant = { id, username: clean, joinedAt: Date.now() };
  session.participants[id] = participant;
  bump(session);
  return participant;
}

export function setSlide(session: Session, slide: number): void {
  const next = Math.max(0, Math.min(SLIDE_COUNT - 1, Math.floor(slide)));
  if (next !== session.currentSlide) {
    session.currentSlide = next;
    bump(session);
  }
}

export function setPollOpen(session: Session, pollId: string, open: boolean): boolean {
  const poll = session.polls[pollId];
  if (!poll) return false;
  if (poll.open !== open) {
    poll.open = open;
    bump(session);
  }
  return true;
}

export function resetPolls(session: Session): void {
  session.polls = freshPolls();
  bump(session);
}

export interface VoteResult {
  ok: boolean;
  reason?: 'no-poll' | 'closed' | 'already-voted' | 'bad-answer';
}

export function recordVote(
  session: Session,
  pollId: string,
  participantId: string,
  answer: string | number
): VoteResult {
  const cfg = POLLS[pollId];
  const poll = session.polls[pollId];
  if (!cfg || !poll) return { ok: false, reason: 'no-poll' };
  if (!poll.open) return { ok: false, reason: 'closed' };
  if (participantId in poll.voters) return { ok: false, reason: 'already-voted' };

  if (cfg.type === 'slider') {
    const num = typeof answer === 'number' ? answer : Number(answer);
    if (!Number.isFinite(num)) return { ok: false, reason: 'bad-answer' };
    const clamped = Math.max(cfg.min ?? 0, Math.min(cfg.max ?? 100, num));
    poll.sliderValues.push(clamped);
    poll.voters[participantId] = clamped;
  } else {
    const choice = String(answer);
    if (!cfg.optionIds.includes(choice)) return { ok: false, reason: 'bad-answer' };
    poll.counts[choice] = (poll.counts[choice] ?? 0) + 1;
    poll.voters[participantId] = choice;
  }
  bump(session);
  return { ok: true };
}

// --- serialization helpers --------------------------------------------------

export interface PollResults {
  id: string;
  type: PollConfig['type'];
  open: boolean;
  total: number;
  counts: Record<string, number>;
  sliderAverage: number | null;
  sliderHistogram: number[]; // 10 buckets 0-100
}

export function pollResults(session: Session): Record<string, PollResults> {
  const out: Record<string, PollResults> = {};
  for (const cfg of POLL_LIST) {
    const poll = session.polls[cfg.id];
    if (cfg.type === 'slider') {
      const n = poll.sliderValues.length;
      const avg = n ? poll.sliderValues.reduce((a, b) => a + b, 0) / n : null;
      const histogram = new Array<number>(10).fill(0);
      for (const v of poll.sliderValues) {
        const bucket = Math.min(9, Math.floor((v / 100) * 10));
        histogram[bucket] += 1;
      }
      out[cfg.id] = { id: cfg.id, type: cfg.type, open: poll.open, total: n, counts: {}, sliderAverage: avg, sliderHistogram: histogram };
    } else {
      const total = Object.values(poll.counts).reduce((a, b) => a + b, 0);
      out[cfg.id] = { id: cfg.id, type: cfg.type, open: poll.open, total, counts: { ...poll.counts }, sliderAverage: null, sliderHistogram: [] };
    }
  }
  return out;
}

export function myVotes(session: Session, participantId: string): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const cfg of POLL_LIST) {
    const v = session.polls[cfg.id]?.voters[participantId];
    if (v !== undefined) out[cfg.id] = v;
  }
  return out;
}
