import { z } from 'zod';

export interface Db {
  query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;
}

export const SCHEMA_SQL = [
  `CREATE SCHEMA IF NOT EXISTS recall_ops`,
  `CREATE TABLE IF NOT EXISTS recall_ops.incidents (
     recall_id BIGINT PRIMARY KEY,
     phase TEXT NOT NULL DEFAULT 'alert',
     extraction JSONB,
     matches JSONB,
     impact JSONB,
     plan JSONB,
     created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
     updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
   )`,
  `CREATE TABLE IF NOT EXISTS recall_ops.actions (
     id TEXT PRIMARY KEY,
     recall_id BIGINT NOT NULL,
     seq INT NOT NULL,
     priority TEXT NOT NULL,
     kind TEXT NOT NULL,
     title TEXT NOT NULL,
     detail TEXT NOT NULL,
     rationale TEXT,
     warehouse_id TEXT,
     quantity INT NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'proposed',
     approved_by TEXT,
     approved_at TIMESTAMPTZ,
     completed_at TIMESTAMPTZ,
     result JSONB
   )`,
  `CREATE INDEX IF NOT EXISTS actions_recall_idx ON recall_ops.actions (recall_id, seq)`,
  `CREATE TABLE IF NOT EXISTS recall_ops.events (
     id SERIAL PRIMARY KEY,
     recall_id BIGINT NOT NULL,
     at TIMESTAMPTZ NOT NULL DEFAULT now(),
     kind TEXT NOT NULL,
     actor TEXT,
     message TEXT NOT NULL,
     payload JSONB
   )`,
  `CREATE INDEX IF NOT EXISTS events_recall_idx ON recall_ops.events (recall_id, at)`,
];

export async function initSchema(db: Db) {
  for (const stmt of SCHEMA_SQL) await db.query(stmt);
}

const incidentRow = z.object({
  recall_id: z.union([z.string(), z.number()]).transform(Number),
  phase: z.string(),
  extraction: z.unknown(),
  matches: z.unknown(),
  impact: z.unknown(),
  plan: z.unknown(),
  updated_at: z.union([z.date(), z.string()]).transform((d) => new Date(d).toISOString()),
});

const actionRow = z.object({
  id: z.string(),
  seq: z.number(),
  priority: z.string(),
  kind: z.string(),
  title: z.string(),
  detail: z.string(),
  rationale: z.string().nullable(),
  warehouse_id: z.string().nullable(),
  quantity: z.number(),
  status: z.string(),
  approved_by: z.string().nullable(),
  approved_at: z.union([z.date(), z.null()]).transform((d) => (d ? d.toISOString() : null)),
  completed_at: z.union([z.date(), z.null()]).transform((d) => (d ? d.toISOString() : null)),
  result: z.unknown(),
});
export type ActionRow = z.infer<typeof actionRow>;

const eventRow = z.object({
  id: z.number(),
  at: z.date().transform((d) => d.toISOString()),
  kind: z.string(),
  actor: z.string().nullable(),
  message: z.string(),
  payload: z.unknown(),
});

export async function loadIncident(db: Db, recallId: number) {
  const [inc, acts, evs] = await Promise.all([
    db.query(`SELECT recall_id, phase, extraction, matches, impact, plan, updated_at FROM recall_ops.incidents WHERE recall_id = $1`, [recallId]),
    db.query(
      `SELECT id, seq, priority, kind, title, detail, rationale, warehouse_id, quantity, status, approved_by, approved_at, completed_at, result
       FROM recall_ops.actions WHERE recall_id = $1 ORDER BY seq`,
      [recallId],
    ),
    db.query(`SELECT id, at, kind, actor, message, payload FROM recall_ops.events WHERE recall_id = $1 ORDER BY at DESC, id DESC LIMIT 60`, [recallId]),
  ]);
  const incident = inc.rows[0] ? incidentRow.parse(inc.rows[0]) : null;
  return {
    recallId,
    phase: incident?.phase ?? 'alert',
    extraction: incident?.extraction ?? null,
    matches: incident?.matches ?? null,
    impact: incident?.impact ?? null,
    plan: incident?.plan ?? null,
    updatedAt: incident?.updated_at ?? null,
    actions: z.array(actionRow).parse(acts.rows),
    events: z.array(eventRow).parse(evs.rows),
  };
}

type IncidentField = 'phase' | 'extraction' | 'matches' | 'impact' | 'plan';
const UPDATE_SQL: Record<IncidentField, string> = {
  phase: 'UPDATE recall_ops.incidents SET phase = $2, updated_at = now() WHERE recall_id = $1',
  extraction: 'UPDATE recall_ops.incidents SET extraction = $2::jsonb, updated_at = now() WHERE recall_id = $1',
  matches: 'UPDATE recall_ops.incidents SET matches = $2::jsonb, updated_at = now() WHERE recall_id = $1',
  impact: 'UPDATE recall_ops.incidents SET impact = $2::jsonb, updated_at = now() WHERE recall_id = $1',
  plan: 'UPDATE recall_ops.incidents SET plan = $2::jsonb, updated_at = now() WHERE recall_id = $1',
};
const FIELDS: IncidentField[] = ['phase', 'extraction', 'matches', 'impact', 'plan'];

export async function upsertIncident(db: Db, recallId: number, fields: Partial<Record<IncidentField, unknown>>) {
  await db.query('INSERT INTO recall_ops.incidents (recall_id) VALUES ($1) ON CONFLICT (recall_id) DO NOTHING', [recallId]);
  for (const k of FIELDS) {
    if (!(k in fields)) continue;
    const v = fields[k];
    await db.query(UPDATE_SQL[k], [recallId, k === 'phase' ? v : JSON.stringify(v ?? null)]);
  }
}

export async function logEvent(db: Db, recallId: number, kind: string, actor: string | null, message: string, payload?: unknown) {
  await db.query(`INSERT INTO recall_ops.events (recall_id, kind, actor, message, payload) VALUES ($1, $2, $3, $4, $5::jsonb)`, [
    recallId,
    kind,
    actor,
    message,
    JSON.stringify(payload ?? null),
  ]);
}
