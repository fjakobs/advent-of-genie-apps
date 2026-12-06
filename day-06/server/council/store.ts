import { z } from 'zod';
import { ELF_IDS, type ElfId, type Speaker } from './elves';

export type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> };

export type Stance = 'for' | 'against' | 'cautious';
export type MessageKind = 'opening' | 'debate' | 'question' | 'answer' | 'interrupt' | 'info' | 'reaction';

export type Message = {
  id: string;
  seq: number;
  round: number;
  speaker: Speaker;
  kind: MessageKind;
  content: string;
  stance: Stance | null;
  changedMind: boolean;
  replyTo: string | null;
  createdAt: string;
};

export type Vote = { elf: ElfId; position: 'for' | 'against'; rationale: string; changedMind: boolean; order: number };

export type Recommendation = {
  headline: string;
  majorityPosition: 'for' | 'against' | 'tie';
  majoritySummary: string;
  minoritySummary: string;
  conditions: string[];
  tally: { for: number; against: number };
};

export type Decision = { decision: 'majority' | 'minority' | 'custom'; rationale: string; decidedAt: string };

export type SessionSummary = {
  id: string;
  dilemmaKey: string | null;
  title: string;
  text: string;
  isCustom: boolean;
  status: 'open' | 'voted' | 'decided';
  createdAt: string;
  votesFor: number | null;
  votesAgainst: number | null;
  headline: string | null;
  decision: Decision | null;
};

export type SessionDetail = SessionSummary & {
  createdBy: string;
  messages: Message[];
  votes: Vote[];
  recommendation: Recommendation | null;
};

const speakerSchema = z.enum([...ELF_IDS, 'santa']);
const elfSchema = z.enum(ELF_IDS);
const stanceSchema = z.enum(['for', 'against', 'cautious']);
const ts = z.union([z.date(), z.string()]).transform((v) => (v instanceof Date ? v.toISOString() : v));

const SessionRow = z.object({
  id: z.string(),
  dilemma_key: z.string().nullable(),
  dilemma_title: z.string(),
  dilemma_text: z.string(),
  is_custom: z.boolean(),
  status: z.enum(['open', 'voted', 'decided']),
  created_by: z.string(),
  created_at: ts,
  headline: z.string().nullable().optional(),
  vote_tally: z.object({ for: z.number(), against: z.number() }).nullable().optional(),
  decision: z.enum(['majority', 'minority', 'custom']).nullable().optional(),
  decision_rationale: z.string().nullable().optional(),
  decided_at: ts.nullable().optional(),
});

const MessageRow = z.object({
  id: z.string(),
  seq: z.coerce.number(),
  round: z.coerce.number(),
  speaker: speakerSchema,
  kind: z.enum(['opening', 'debate', 'question', 'answer', 'interrupt', 'info', 'reaction']),
  content: z.string(),
  stance: stanceSchema.nullable(),
  changed_mind: z.boolean(),
  reply_to_message_id: z.string().nullable(),
  created_at: ts,
});

const VoteRow = z.object({
  elf: elfSchema,
  position: z.enum(['for', 'against']),
  rationale: z.string(),
  changed_mind: z.boolean(),
  revealed_order: z.coerce.number(),
});

const RecRow = z.object({
  headline: z.string(),
  majority_position: z.enum(['for', 'against', 'tie']),
  majority_summary: z.string(),
  minority_summary: z.string(),
  conditions: z.array(z.string()),
  vote_tally: z.object({ for: z.number(), against: z.number() }),
});

export async function migrate(db: Db): Promise<void> {
  await db.query(`CREATE SCHEMA IF NOT EXISTS council`);
  await db.query(`CREATE TABLE IF NOT EXISTS council.council_session (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dilemma_key TEXT,
    dilemma_title TEXT NOT NULL,
    dilemma_text TEXT NOT NULL,
    is_custom BOOLEAN NOT NULL DEFAULT FALSE,
    status TEXT NOT NULL DEFAULT 'open',
    created_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS council.council_message (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    session_id UUID NOT NULL REFERENCES council.council_session(id) ON DELETE CASCADE,
    seq INTEGER NOT NULL,
    round INTEGER NOT NULL,
    speaker TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    stance TEXT,
    changed_mind BOOLEAN NOT NULL DEFAULT FALSE,
    reply_to_message_id UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await db.query(`CREATE INDEX IF NOT EXISTS council_message_session_idx ON council.council_message(session_id, seq)`);
  await db.query(`CREATE TABLE IF NOT EXISTS council.council_vote (
    session_id UUID NOT NULL REFERENCES council.council_session(id) ON DELETE CASCADE,
    elf TEXT NOT NULL,
    position TEXT NOT NULL,
    rationale TEXT NOT NULL,
    changed_mind BOOLEAN NOT NULL DEFAULT FALSE,
    revealed_order INTEGER NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (session_id, elf)
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS council.council_recommendation (
    session_id UUID PRIMARY KEY REFERENCES council.council_session(id) ON DELETE CASCADE,
    headline TEXT NOT NULL,
    majority_position TEXT NOT NULL,
    majority_summary TEXT NOT NULL,
    minority_summary TEXT NOT NULL,
    conditions JSONB NOT NULL DEFAULT '[]'::jsonb,
    vote_tally JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS council.santa_decision (
    session_id UUID PRIMARY KEY REFERENCES council.council_session(id) ON DELETE CASCADE,
    decision TEXT NOT NULL,
    rationale TEXT NOT NULL,
    decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await db.query(`CREATE TABLE IF NOT EXISTS council.image_cache (
    key TEXT PRIMARY KEY,
    prompt TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    image_base64 TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
}

function toSummary(r: z.infer<typeof SessionRow>): SessionSummary {
  return {
    id: r.id,
    dilemmaKey: r.dilemma_key,
    title: r.dilemma_title,
    text: r.dilemma_text,
    isCustom: r.is_custom,
    status: r.status,
    createdAt: r.created_at,
    votesFor: r.vote_tally?.for ?? null,
    votesAgainst: r.vote_tally?.against ?? null,
    headline: r.headline ?? null,
    decision:
      r.decision && r.decided_at
        ? { decision: r.decision, rationale: r.decision_rationale ?? '', decidedAt: r.decided_at }
        : null,
  };
}

const SESSION_SELECT = `SELECT s.id::text AS id, s.dilemma_key, s.dilemma_title, s.dilemma_text, s.is_custom, s.status, s.created_by, s.created_at,
    r.headline, r.vote_tally, d.decision, d.rationale AS decision_rationale, d.decided_at
  FROM council.council_session s
  LEFT JOIN council.council_recommendation r ON r.session_id = s.id
  LEFT JOIN council.santa_decision d ON d.session_id = s.id`;

export async function listSessions(db: Db, user: string): Promise<SessionSummary[]> {
  const { rows } = await db.query(`${SESSION_SELECT} WHERE s.created_by = $1 ORDER BY s.created_at DESC LIMIT 100`, [
    user,
  ]);
  return rows.map((r) => toSummary(SessionRow.parse(r)));
}

export async function getSession(db: Db, id: string): Promise<SessionDetail | null> {
  const { rows } = await db.query(`${SESSION_SELECT} WHERE s.id = $1`, [id]);
  const first = rows[0];
  if (!first) return null;
  const row = SessionRow.parse(first);
  const [msgs, votes, recs] = await Promise.all([
    db.query(
      `SELECT id::text AS id, seq, round, speaker, kind, content, stance, changed_mind, reply_to_message_id::text AS reply_to_message_id, created_at
       FROM council.council_message WHERE session_id = $1 ORDER BY seq`,
      [id],
    ),
    db.query(
      `SELECT elf, position, rationale, changed_mind, revealed_order FROM council.council_vote WHERE session_id = $1 ORDER BY revealed_order`,
      [id],
    ),
    db.query(
      `SELECT headline, majority_position, majority_summary, minority_summary, conditions, vote_tally FROM council.council_recommendation WHERE session_id = $1`,
      [id],
    ),
  ]);
  const rec = recs.rows[0] ? RecRow.parse(recs.rows[0]) : null;
  return {
    ...toSummary(row),
    createdBy: row.created_by,
    messages: msgs.rows.map((m) => {
      const r = MessageRow.parse(m);
      return {
        id: r.id,
        seq: r.seq,
        round: r.round,
        speaker: r.speaker,
        kind: r.kind,
        content: r.content,
        stance: r.stance,
        changedMind: r.changed_mind,
        replyTo: r.reply_to_message_id,
        createdAt: r.created_at,
      };
    }),
    votes: votes.rows.map((v) => {
      const r = VoteRow.parse(v);
      return { elf: r.elf, position: r.position, rationale: r.rationale, changedMind: r.changed_mind, order: r.revealed_order };
    }),
    recommendation: rec
      ? {
          headline: rec.headline,
          majorityPosition: rec.majority_position,
          majoritySummary: rec.majority_summary,
          minoritySummary: rec.minority_summary,
          conditions: rec.conditions,
          tally: rec.vote_tally,
        }
      : null,
  };
}

export async function createSession(
  db: Db,
  input: { dilemmaKey: string | null; title: string; text: string; isCustom: boolean; createdBy: string },
): Promise<string> {
  const { rows } = await db.query(
    `INSERT INTO council.council_session (dilemma_key, dilemma_title, dilemma_text, is_custom, created_by)
     VALUES ($1, $2, $3, $4, $5) RETURNING id::text AS id`,
    [input.dilemmaKey, input.title, input.text, input.isCustom, input.createdBy],
  );
  return z.object({ id: z.string() }).parse(rows[0]).id;
}

export async function addMessage(
  db: Db,
  sessionId: string,
  m: Omit<Message, 'id' | 'seq' | 'createdAt'>,
): Promise<Message> {
  const { rows } = await db.query(
    `INSERT INTO council.council_message (session_id, seq, round, speaker, kind, content, stance, changed_mind, reply_to_message_id)
     VALUES ($1, (SELECT COALESCE(MAX(seq), 0) + 1 FROM council.council_message WHERE session_id = $1), $2, $3, $4, $5, $6, $7, $8)
     RETURNING id::text AS id, seq, round, speaker, kind, content, stance, changed_mind, reply_to_message_id::text AS reply_to_message_id, created_at`,
    [sessionId, m.round, m.speaker, m.kind, m.content, m.stance, m.changedMind, m.replyTo],
  );
  await db.query(`UPDATE council.council_session SET updated_at = now() WHERE id = $1`, [sessionId]);
  const r = MessageRow.parse(rows[0]);
  return {
    id: r.id,
    seq: r.seq,
    round: r.round,
    speaker: r.speaker,
    kind: r.kind,
    content: r.content,
    stance: r.stance,
    changedMind: r.changed_mind,
    replyTo: r.reply_to_message_id,
    createdAt: r.created_at,
  };
}

export async function saveVotes(db: Db, sessionId: string, votes: Vote[]): Promise<void> {
  await db.query(`DELETE FROM council.council_vote WHERE session_id = $1`, [sessionId]);
  for (const v of votes) {
    await db.query(
      `INSERT INTO council.council_vote (session_id, elf, position, rationale, changed_mind, revealed_order) VALUES ($1, $2, $3, $4, $5, $6)`,
      [sessionId, v.elf, v.position, v.rationale, v.changedMind, v.order],
    );
  }
}

export async function saveRecommendation(db: Db, sessionId: string, r: Recommendation): Promise<void> {
  await db.query(
    `INSERT INTO council.council_recommendation (session_id, headline, majority_position, majority_summary, minority_summary, conditions, vote_tally)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
     ON CONFLICT (session_id) DO UPDATE SET headline = EXCLUDED.headline, majority_position = EXCLUDED.majority_position,
       majority_summary = EXCLUDED.majority_summary, minority_summary = EXCLUDED.minority_summary,
       conditions = EXCLUDED.conditions, vote_tally = EXCLUDED.vote_tally, created_at = now()`,
    [sessionId, r.headline, r.majorityPosition, r.majoritySummary, r.minoritySummary, JSON.stringify(r.conditions), JSON.stringify(r.tally)],
  );
  await db.query(`UPDATE council.council_session SET status = 'voted', updated_at = now() WHERE id = $1`, [sessionId]);
}

export async function saveDecision(
  db: Db,
  sessionId: string,
  d: { decision: Decision['decision']; rationale: string },
): Promise<void> {
  await db.query(
    `INSERT INTO council.santa_decision (session_id, decision, rationale) VALUES ($1, $2, $3)
     ON CONFLICT (session_id) DO UPDATE SET decision = EXCLUDED.decision, rationale = EXCLUDED.rationale, decided_at = now()`,
    [sessionId, d.decision, d.rationale],
  );
  await db.query(`UPDATE council.council_session SET status = 'decided', updated_at = now() WHERE id = $1`, [sessionId]);
}

export async function reopenSession(db: Db, sessionId: string): Promise<void> {
  await db.query(`UPDATE council.council_session SET status = 'open', updated_at = now() WHERE id = $1`, [sessionId]);
}

const ImageRow = z.object({ key: z.string(), mime_type: z.string(), image_base64: z.string() });

export async function listImageKeys(db: Db): Promise<string[]> {
  const { rows } = await db.query(`SELECT key FROM council.image_cache`);
  return rows.map((r) => z.object({ key: z.string() }).parse(r).key);
}

export async function getImage(db: Db, key: string): Promise<{ mime: string; data: Buffer } | null> {
  const { rows } = await db.query(`SELECT key, mime_type, image_base64 FROM council.image_cache WHERE key = $1`, [key]);
  if (!rows[0]) return null;
  const r = ImageRow.parse(rows[0]);
  return { mime: r.mime_type, data: Buffer.from(r.image_base64, 'base64') };
}

export async function saveImage(db: Db, key: string, prompt: string, base64: string): Promise<void> {
  await db.query(
    `INSERT INTO council.image_cache (key, prompt, mime_type, image_base64) VALUES ($1, $2, 'image/jpeg', $3)
     ON CONFLICT (key) DO UPDATE SET prompt = EXCLUDED.prompt, image_base64 = EXCLUDED.image_base64, created_at = now()`,
    [key, prompt, base64],
  );
}
