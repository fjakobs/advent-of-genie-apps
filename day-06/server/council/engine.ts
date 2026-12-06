import { z } from 'zod';
import { ELF_IDS, PERSONAS, type ElfId, type Speaker } from './elves';
import { chatJson } from './llm';
import {
  addMessage,
  reopenSession,
  saveRecommendation,
  saveVotes,
  type Db,
  type Message,
  type MessageKind,
  type Recommendation,
  type SessionDetail,
  type Stance,
  type Vote,
} from './store';

export type CouncilEvent =
  | { type: 'speaking'; speaker: Speaker }
  | { type: 'message'; message: Message }
  | { type: 'vote'; vote: Vote }
  | { type: 'recommendation'; recommendation: Recommendation }
  | { type: 'done'; session: SessionDetail }
  | { type: 'error'; error: string };

export type Emit = (e: CouncilEvent) => void;

const stanceSchema = z.enum(['for', 'against', 'cautious']);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function speakerLabel(s: Speaker): string {
  return s === 'santa' ? 'Santa' : `${PERSONAS[s].name} (${PERSONAS[s].role})`;
}

function renderTranscript(s: SessionDetail, limit = 40): string {
  const bySeq = new Map(s.messages.map((m) => [m.id, m.seq]));
  const msgs = s.messages.slice(-limit);
  if (msgs.length === 0) return '(nothing has been said yet)';
  return msgs
    .map((m) => {
      const reply = m.replyTo && bySeq.has(m.replyTo) ? `, replying to #${bySeq.get(m.replyTo)}` : '';
      const stance = m.stance ? `, stance: ${m.stance}` : '';
      return `#${m.seq} ${speakerLabel(m.speaker)} [${m.kind}, round ${m.round}${reply}${stance}]: ${m.content}`;
    })
    .join('\n');
}

function dilemmaBlock(s: SessionDetail): string {
  return `The dilemma Santa brought to the council: "${s.title}"\nDetails: ${s.text}\n"For" means adopting the proposal (saying yes); "against" means rejecting it.`;
}

function systemFor(elf: ElfId): string {
  const p = PERSONAS[elf];
  return `You are ${p.name}, the ${p.role}, a member of the AI Elf Council at the North Pole. Santa chairs the council and makes the final decision.
Your colleagues: Penny (Chief Financial Elf), Sparky (Chief Innovation Elf), Holly (Chief Sustainability Elf), Dash (Chief Operations Elf), Jingles (Chief Christmas Spirit Elf).

Your perspective and personality:
${p.persona}

Rules:
- Stay fully in character and speak in first person, in plain, lively, conversational English.
- Keep each contribution to 2-4 sentences (at most about 80 words). Be concrete and specific to this dilemma.
- Hold a genuine opinion from your own perspective. Disagree openly when you disagree; agree only when you truly do.
- Never mention being an AI or a language model. No emoji, no stage directions, no lists.
- Always answer with a single JSON object exactly in the requested shape.`;
}

function latestStance(s: SessionDetail, elf: ElfId): Stance | null {
  for (let i = s.messages.length - 1; i >= 0; i--) {
    const m = s.messages[i];
    if (m && m.speaker === elf && m.stance) return m.stance;
  }
  return null;
}

function openingStance(s: SessionDetail, elf: ElfId): Stance | null {
  return s.messages.find((m) => m.speaker === elf && m.kind === 'opening')?.stance ?? null;
}

const currentRound = (s: SessionDetail) => s.messages.reduce((m, x) => Math.max(m, x.round), 1);

function shuffle<T>(items: readonly T[]): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i];
    const u = a[j];
    if (t === undefined || u === undefined) continue;
    a[i] = u;
    a[j] = t;
  }
  return a;
}

async function push(db: Db, s: SessionDetail, emit: Emit, m: Omit<Message, 'id' | 'seq' | 'createdAt'>) {
  const saved = await addMessage(db, s.id, { ...m, content: clip(m.content.trim(), 1200) });
  s.messages.push(saved);
  emit({ type: 'message', message: saved });
  return saved;
}

const Statement = z.object({ statement: z.string().min(1), stance: stanceSchema });

export async function runOpenings(db: Db, s: SessionDetail, emit: Emit, signal?: AbortSignal) {
  // Each elf forms a view independently: none of them sees the others' statements.
  const pending = ELF_IDS.map((elf) =>
    chatJson(
      systemFor(elf),
      `${dilemmaBlock(s)}

This is the opening round. You have NOT heard your colleagues yet. Give your own independent opening statement on the dilemma.
Return JSON: {"statement": string, "stance": "for" | "against" | "cautious"} where stance is your honest current position.`,
      Statement,
    ).then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e }),
    ),
  );
  for (let i = 0; i < ELF_IDS.length; i++) {
    const elf = ELF_IDS[i];
    const p = pending[i];
    if (!elf || !p) continue;
    emit({ type: 'speaking', speaker: elf });
    const r = await p;
    if (!r.ok) throw r.e;
    if (signal?.aborted) return;
    await push(db, s, emit, {
      round: 1,
      speaker: elf,
      kind: 'opening',
      content: r.v.statement,
      stance: r.v.stance,
      changedMind: false,
      replyTo: null,
    });
  }
}

const DebateTurn = z.object({
  repliesTo: z.union([z.number(), z.string(), z.null()]).optional(),
  statement: z.string().min(1),
  stance: stanceSchema,
});

function resolveReply(s: SessionDetail, ref: number | string | null | undefined): string | null {
  if (ref == null) return null;
  const n = typeof ref === 'number' ? ref : Number(String(ref).replace(/[^0-9]/g, ''));
  if (!Number.isFinite(n)) return null;
  return s.messages.find((m) => m.seq === n)?.id ?? null;
}

export async function runDebateRound(db: Db, s: SessionDetail, emit: Emit, signal?: AbortSignal) {
  if (s.status !== 'open') {
    await reopenSession(db, s.id);
    s.status = 'open';
  }
  const hasDebate = s.messages.some((m) => m.kind === 'debate');
  const round = hasDebate ? currentRound(s) + 1 : Math.max(2, currentRound(s) + 1);
  for (const elf of shuffle(ELF_IDS)) {
    if (signal?.aborted) return;
    emit({ type: 'speaking', speaker: elf });
    const before = latestStance(s, elf);
    const turn = await chatJson(
      systemFor(elf),
      `${dilemmaBlock(s)}

Council transcript so far:
${renderTranscript(s)}

Your current stance: ${before ?? 'not stated yet'}.
It is now your turn in debate round ${round}. Respond directly to a specific point a colleague (or Santa) made: name them, then challenge it, build on it, or propose a concrete compromise.
Bring something new; do not repeat your earlier points. If the discussion has genuinely persuaded you, you may change your stance and say so plainly. If not, hold your ground.
Return JSON: {"repliesTo": number (the # of the message you are responding to) or null, "statement": string, "stance": "for" | "against" | "cautious"}`,
      DebateTurn,
    );
    if (signal?.aborted) return;
    await push(db, s, emit, {
      round,
      speaker: elf,
      kind: 'debate',
      content: turn.statement,
      stance: turn.stance,
      changedMind: before !== null && before !== turn.stance,
      replyTo: resolveReply(s, turn.repliesTo),
    });
  }
}

const Answer = z.object({ statement: z.string().min(1), stance: stanceSchema });

async function elfAnswer(
  s: SessionDetail,
  emit: Emit,
  elf: ElfId,
  instruction: string,
  kind: MessageKind,
  replyTo: string,
) {
  emit({ type: 'speaking', speaker: elf });
  const before = latestStance(s, elf);
  const a = await chatJson(
    systemFor(elf),
    `${dilemmaBlock(s)}

Council transcript so far:
${renderTranscript(s)}

Your current stance: ${before ?? 'not stated yet'}.
${instruction}
Return JSON: {"statement": string, "stance": "for" | "against" | "cautious"} with your stance after this exchange.`,
    Answer,
  );
  return {
    round: currentRound(s),
    speaker: elf,
    kind,
    content: a.statement,
    stance: a.stance,
    changedMind: before !== null && before !== a.stance,
    replyTo,
  } satisfies Omit<Message, 'id' | 'seq' | 'createdAt'>;
}

export async function askElf(db: Db, s: SessionDetail, emit: Emit, elf: ElfId, question: string) {
  const q = await push(db, s, emit, {
    round: currentRound(s),
    speaker: 'santa',
    kind: 'question',
    content: `${PERSONAS[elf].name}, ${question}`,
    stance: null,
    changedMind: false,
    replyTo: null,
  });
  const answer = await elfAnswer(
    s,
    emit,
    elf,
    `Santa has just asked you directly (message #${q.seq}): "${question}". Answer Santa directly and honestly from your perspective.`,
    'answer',
    q.id,
  );
  await push(db, s, emit, answer);
}

export async function interrupt(db: Db, s: SessionDetail, emit: Emit, text: string, target: ElfId | null) {
  const lastElf = [...s.messages].reverse().find((m) => m.speaker !== 'santa')?.speaker;
  const responder: ElfId = target ?? (lastElf && lastElf !== 'santa' ? lastElf : 'penny');
  const said = await push(db, s, emit, {
    round: currentRound(s),
    speaker: 'santa',
    kind: 'interrupt',
    content: text,
    stance: null,
    changedMind: false,
    replyTo: [...s.messages].reverse().find((m) => m.speaker === responder)?.id ?? null,
  });
  const answer = await elfAnswer(
    s,
    emit,
    responder,
    `Santa has just interrupted the debate (message #${said.seq}) and said: "${text}". Respond to Santa briefly and directly.`,
    'answer',
    said.id,
  );
  await push(db, s, emit, answer);
}

export async function shareInfo(db: Db, s: SessionDetail, emit: Emit, info: string, signal?: AbortSignal) {
  const said = await push(db, s, emit, {
    round: currentRound(s),
    speaker: 'santa',
    kind: 'info',
    content: info,
    stance: null,
    changedMind: false,
    replyTo: null,
  });
  const instruction = `Santa has just shared new information with the council (message #${said.seq}): "${info}". React from your perspective: does this change your view, and how? Be honest; if it changes your stance, say so.`;
  const pending = ELF_IDS.map((elf) =>
    elfAnswer(s, () => undefined, elf, instruction, 'reaction', said.id).then(
      (v) => ({ ok: true as const, v }),
      (e: unknown) => ({ ok: false as const, e }),
    ),
  );
  for (let i = 0; i < ELF_IDS.length; i++) {
    const elf = ELF_IDS[i];
    const p = pending[i];
    if (!elf || !p) continue;
    emit({ type: 'speaking', speaker: elf });
    const r = await p;
    if (!r.ok) throw r.e;
    if (signal?.aborted) return;
    await push(db, s, emit, r.v);
  }
}

const Ballot = z.object({ vote: z.enum(['for', 'against']), reason: z.string().min(1) });
const Clerk = z.object({
  headline: z.string().min(1),
  majoritySummary: z.string().min(1),
  minoritySummary: z.string(),
  conditions: z.array(z.string()).max(6).default([]),
});

export async function runVote(db: Db, s: SessionDetail, emit: Emit) {
  const ballots = await Promise.all(
    ELF_IDS.map(async (elf) => {
      const b = await chatJson(
        systemFor(elf),
        `${dilemmaBlock(s)}

Full council transcript:
${renderTranscript(s, 60)}

Santa now calls the vote. Your opening stance was ${openingStance(s, elf) ?? 'not stated'}; your latest stance was ${latestStance(s, elf) ?? 'not stated'}.
Weigh everything you heard and cast your own vote on adopting the proposal. You must choose "for" or "against"; no abstaining.
Return JSON: {"vote": "for" | "against", "reason": string (1-2 sentences, in character, explaining your vote)}`,
        Ballot,
        { temperature: 0.7, maxTokens: 300 },
      );
      const opening = openingStance(s, elf);
      return {
        elf,
        position: b.vote,
        rationale: clip(b.reason.trim(), 600),
        changedMind: opening !== null && opening !== 'cautious' && opening !== b.vote,
      };
    }),
  );
  const votes: Vote[] = shuffle(ballots).map((b, i) => ({ ...b, order: i + 1 }));
  await saveVotes(db, s.id, votes);
  s.votes = votes;
  for (const v of votes) emit({ type: 'vote', vote: v });

  const tally = {
    for: votes.filter((v) => v.position === 'for').length,
    against: votes.filter((v) => v.position === 'against').length,
  };
  const majorityPosition: Recommendation['majorityPosition'] =
    tally.for > tally.against ? 'for' : tally.against > tally.for ? 'against' : 'tie';
  const name = (e: ElfId) => PERSONAS[e].name;
  const majority = votes.filter((v) => v.position === majorityPosition).map((v) => name(v.elf));
  const minority = votes.filter((v) => v.position !== majorityPosition).map((v) => name(v.elf));

  const clerk = await chatJson(
    `You are the neutral Clerk of the AI Elf Council at the North Pole. You summarise the council's debate and vote for Santa fairly, without adding your own opinion. Answer with one JSON object.`,
    `${dilemmaBlock(s)}

Transcript:
${renderTranscript(s, 60)}

Votes:
${votes.map((v) => `${name(v.elf)}: ${v.position} — ${v.rationale}`).join('\n')}

Result: ${tally.for} for, ${tally.against} against. Majority (${majorityPosition}): ${majority.join(', ') || 'none'}. Minority: ${minority.join(', ') || 'none (unanimous)'}.

Write the council's recommendation to Santa.
Return JSON: {
 "headline": string (the recommendation in at most 14 words, phrased as advice to Santa),
 "majoritySummary": string (2-3 sentences: the majority opinion and its strongest arguments),
 "minoritySummary": string (2-3 sentences: the dissenting opinion and its concerns; if unanimous, the reservations still raised in debate),
 "conditions": string[] (2-4 short conditions, safeguards or compromises raised in the debate)
}`,
    Clerk,
    { temperature: 0.4, maxTokens: 700 },
  );
  const recommendation: Recommendation = {
    headline: clip(clerk.headline.trim(), 200),
    majorityPosition,
    majoritySummary: clerk.majoritySummary.trim(),
    minoritySummary: clerk.minoritySummary.trim(),
    conditions: clerk.conditions.map((c) => clip(c.trim(), 200)).filter(Boolean),
    tally,
  };
  await saveRecommendation(db, s.id, recommendation);
  s.recommendation = recommendation;
  s.status = 'voted';
  emit({ type: 'recommendation', recommendation });
}
