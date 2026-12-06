import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';

export const ELF_IDS = ['penny', 'sparky', 'holly', 'dash', 'jingles'] as const;
export type ElfId = (typeof ELF_IDS)[number];
export type Speaker = ElfId | 'santa';
export type ElfColor = 'chart-1' | 'chart-2' | 'chart-3' | 'chart-4' | 'chart-5';
export type Elf = { id: ElfId; name: string; title: string; focus: string; color: ElfColor };

/** The five council members. These are app constants; their words come from the model. */
export const elves: Elf[] = [
  { id: 'penny', name: 'Penny', title: 'Chief Financial Elf', focus: 'Costs and budgets', color: 'chart-1' },
  { id: 'sparky', name: 'Sparky', title: 'Chief Innovation Elf', focus: 'Technology and automation', color: 'chart-2' },
  { id: 'holly', name: 'Holly', title: 'Chief Sustainability Elf', focus: 'Nature, ethics and animals', color: 'chart-3' },
  { id: 'dash', name: 'Dash', title: 'Chief Operations Elf', focus: 'Logistics and reliability', color: 'chart-4' },
  { id: 'jingles', name: 'Jingles', title: 'Chief Christmas Spirit Elf', focus: 'Traditions and magic', color: 'chart-5' },
];

export const collection = {
  name: 'Advent of Genie Apps',
  dayLabel: 'DAY 06 / 24',
  appTitle: 'The AI Elf Council',
  logoPath:
    'M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z',
};

const elfId = z.enum(ELF_IDS);
const speaker = z.enum([...ELF_IDS, 'santa']);
const stance = z.enum(['for', 'against', 'cautious']);

const DilemmaS = z.object({ id: z.string(), title: z.string(), summary: z.string() });
const MessageS = z.object({
  id: z.string(),
  seq: z.number(),
  round: z.number(),
  speaker,
  kind: z.enum(['opening', 'debate', 'question', 'answer', 'interrupt', 'info', 'reaction']),
  content: z.string(),
  stance: stance.nullable(),
  changedMind: z.boolean(),
  replyTo: z.string().nullable(),
  createdAt: z.string(),
});
const VoteS = z.object({
  elf: elfId,
  position: z.enum(['for', 'against']),
  rationale: z.string(),
  changedMind: z.boolean(),
  order: z.number(),
});
const RecommendationS = z.object({
  headline: z.string(),
  majorityPosition: z.enum(['for', 'against', 'tie']),
  majoritySummary: z.string(),
  minoritySummary: z.string(),
  conditions: z.array(z.string()),
  tally: z.object({ for: z.number(), against: z.number() }),
});
const DecisionS = z.object({
  decision: z.enum(['majority', 'minority', 'custom']),
  rationale: z.string(),
  decidedAt: z.string(),
});
const SummaryS = z.object({
  id: z.string(),
  dilemmaKey: z.string().nullable(),
  title: z.string(),
  text: z.string(),
  isCustom: z.boolean(),
  status: z.enum(['open', 'voted', 'decided']),
  createdAt: z.string(),
  votesFor: z.number().nullable(),
  votesAgainst: z.number().nullable(),
  headline: z.string().nullable(),
  decision: DecisionS.nullable(),
});
const DetailS = SummaryS.extend({
  messages: z.array(MessageS),
  votes: z.array(VoteS),
  recommendation: RecommendationS.nullable(),
});

export type Dilemma = z.infer<typeof DilemmaS>;
export type Message = z.infer<typeof MessageS>;
export type Vote = z.infer<typeof VoteS>;
export type Recommendation = z.infer<typeof RecommendationS>;
export type SessionSummary = z.infer<typeof SummaryS>;
export type SessionDetail = z.infer<typeof DetailS>;
export type DecisionChoice = z.infer<typeof DecisionS>['decision'];

const EventS = z.discriminatedUnion('type', [
  z.object({ type: z.literal('speaking'), speaker }),
  z.object({ type: z.literal('message'), message: MessageS }),
  z.object({ type: z.literal('vote'), vote: VoteS }),
  z.object({ type: z.literal('recommendation'), recommendation: RecommendationS }),
  z.object({ type: z.literal('done'), session: DetailS }),
  z.object({ type: z.literal('error'), error: z.string() }),
]);
type CouncilEvent = z.infer<typeof EventS>;

const ErrorBody = z.object({ error: z.string() });

async function errorMessage(res: Response): Promise<string> {
  try {
    const parsed = ErrorBody.safeParse(await res.json());
    if (parsed.success) return parsed.data.error;
  } catch {
    // fall through
  }
  return `Something went wrong (${res.status}). Please try again.`;
}

async function getJson<T>(url: string, schema: z.ZodType<T>): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(await errorMessage(res));
  return schema.parse(await res.json());
}

/** Posts an action and reads the council's NDJSON event stream as it arrives. */
async function streamAction(
  url: string,
  body: unknown,
  onEvent: (e: CouncilEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(await errorMessage(res));
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const handle = (line: string) => {
    const t = line.trim();
    if (!t) return;
    const parsed = EventS.safeParse(JSON.parse(t));
    if (parsed.success) onEvent(parsed.data);
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl = buffer.indexOf('\n');
    while (nl >= 0) {
      handle(buffer.slice(0, nl));
      buffer = buffer.slice(nl + 1);
      nl = buffer.indexOf('\n');
    }
  }
  handle(buffer);
}

export type Busy = null | 'start' | 'debate' | 'question' | 'interrupt' | 'info' | 'vote' | 'decision' | 'load';

type Setter<T> = (v: T | ((prev: T) => T)) => void;

type Ctx = {
  abortRef: { current: AbortController | null };
  setSessions: Setter<SessionSummary[]>;
  setSessionsLoading: Setter<boolean>;
  setSessionsError: Setter<string | null>;
  setSession: Setter<SessionDetail | null>;
  setSpeaking: Setter<Speaker | null>;
  setBusy: Setter<Busy>;
  setError: Setter<string | null>;
};

const errText = (err: unknown, fallback: string) => (err instanceof Error ? err.message : fallback);

async function loadSessions(ctx: Ctx): Promise<void> {
  try {
    const r = await getJson('/api/council/sessions', z.object({ sessions: z.array(SummaryS) }));
    ctx.setSessions(r.sessions);
    ctx.setSessionsError(null);
  } catch {
    ctx.setSessionsError('Could not load past sessions.');
  }
  ctx.setSessionsLoading(false);
}

function applyEvent(ctx: Ctx, e: CouncilEvent) {
  if (e.type === 'speaking') ctx.setSpeaking(e.speaker);
  else if (e.type === 'message') {
    ctx.setSpeaking(null);
    ctx.setSession((s) => (s ? { ...s, messages: [...s.messages.filter((m) => m.id !== e.message.id), e.message] } : s));
  } else if (e.type === 'vote') {
    ctx.setSession((s) => (s ? { ...s, votes: [...s.votes.filter((v) => v.elf !== e.vote.elf), e.vote] } : s));
  } else if (e.type === 'recommendation') {
    ctx.setSession((s) => (s ? { ...s, recommendation: e.recommendation, status: 'voted' } : s));
  } else if (e.type === 'done') ctx.setSession(e.session);
  else ctx.setError(e.error);
}

async function runAction(ctx: Ctx, kind: Exclude<Busy, null>, url: string, body: unknown): Promise<void> {
  ctx.abortRef.current?.abort();
  const ctrl = new AbortController();
  ctx.abortRef.current = ctrl;
  ctx.setBusy(kind);
  ctx.setError(null);
  try {
    await streamAction(url, body, (e) => applyEvent(ctx, e), ctrl.signal);
  } catch (err) {
    if (!ctrl.signal.aborted) ctx.setError(errText(err, 'Something went wrong.'));
  }
  if (ctx.abortRef.current === ctrl) {
    ctx.abortRef.current = null;
    ctx.setBusy(null);
    ctx.setSpeaking(null);
  }
  await loadSessions(ctx);
}

async function postDecision(ctx: Ctx, id: string, decision: DecisionChoice, rationale: string): Promise<boolean> {
  ctx.setBusy('decision');
  ctx.setError(null);
  let ok = false;
  try {
    const res = await fetch(`/api/council/sessions/${id}/decision`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ decision, rationale }),
    });
    if (res.ok) {
      const r = z.object({ session: DetailS }).parse(await res.json());
      ctx.setSession(r.session);
      ok = true;
    } else ctx.setError(await errorMessage(res));
  } catch (err) {
    ctx.setError(errText(err, 'Could not save your decision.'));
  }
  ctx.setBusy(null);
  if (ok) await loadSessions(ctx);
  return ok;
}

async function openSession(ctx: Ctx, id: string): Promise<SessionDetail | null> {
  ctx.abortRef.current?.abort();
  ctx.abortRef.current = null;
  ctx.setSpeaking(null);
  ctx.setBusy('load');
  ctx.setError(null);
  let result: SessionDetail | null = null;
  try {
    const r = await getJson(`/api/council/sessions/${id}`, z.object({ session: DetailS }));
    ctx.setSession(r.session);
    result = r.session;
  } catch (err) {
    ctx.setError(errText(err, 'Could not open that session.'));
  }
  ctx.setBusy(null);
  return result;
}

async function pollImages(setImages: Setter<string[]>, isStopped: () => boolean, schedule: (fn: () => void) => void) {
  try {
    const r = await getJson('/api/council/images', z.object({ ready: z.array(z.string()), generating: z.boolean() }));
    if (isStopped()) return;
    setImages(r.ready);
    if (r.ready.length < 6 && r.generating) schedule(() => void pollImages(setImages, isStopped, schedule));
  } catch {
    // Illustrations are decorative; the drawn portraits stay in place.
  }
}

/** Everything the council chamber shows: dilemmas, past sessions, illustrations and the live session. */
export function useHomeData() {
  const [dilemmas, setDilemmas] = useState<Dilemma[]>([]);
  const [configError, setConfigError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [sessionsError, setSessionsError] = useState<string | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [session, setSession] = useState<SessionDetail | null>(null);
  const [speaking, setSpeaking] = useState<Speaker | null>(null);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const ctx: Ctx = {
    abortRef,
    setSessions,
    setSessionsLoading,
    setSessionsError,
    setSession,
    setSpeaking,
    setBusy,
    setError,
  };

  useEffect(() => {
    getJson('/api/council/config', z.object({ dilemmas: z.array(DilemmaS) }))
      .then((c) => setDilemmas(c.dilemmas))
      .catch(() => setConfigError('Could not load the dilemmas.'));
    void loadSessions({
      abortRef,
      setSessions,
      setSessionsLoading,
      setSessionsError,
      setSession,
      setSpeaking,
      setBusy,
      setError,
    });
  }, []);

  // Illustrations are drawn once on the server and cached; poll until all six are ready.
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    void pollImages(
      setImages,
      () => stopped,
      (fn) => {
        timer = window.setTimeout(fn, 12_000);
      },
    );
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, []);

  const actions = {
    start: (input: { dilemmaId: string } | { custom: string }) => {
      setSession(null);
      return runAction(ctx, 'start', '/api/council/sessions', input);
    },
    debate: (id: string) => runAction(ctx, 'debate', `/api/council/sessions/${id}/debate`, {}),
    ask: (id: string, elf: ElfId, question: string) =>
      runAction(ctx, 'question', `/api/council/sessions/${id}/question`, { elf, question }),
    interrupt: (id: string, text: string, elf: ElfId | null) =>
      runAction(ctx, 'interrupt', `/api/council/sessions/${id}/interrupt`, { text, elf }),
    info: (id: string, info: string) => runAction(ctx, 'info', `/api/council/sessions/${id}/info`, { info }),
    vote: (id: string) => runAction(ctx, 'vote', `/api/council/sessions/${id}/vote`, {}),
    /** Santa raises his hand: stops the council mid-round. */
    halt: () => {
      abortRef.current?.abort();
      abortRef.current = null;
      setBusy(null);
      setSpeaking(null);
    },
    decide: (id: string, decision: DecisionChoice, rationale: string) => postDecision(ctx, id, decision, rationale),
    open: (id: string) => openSession(ctx, id),
    clearError: () => setError(null),
  };

  return {
    dilemmas,
    configError,
    sessions,
    sessionsLoading,
    sessionsError,
    images,
    session,
    speaking,
    busy,
    error,
    actions,
  };
}
