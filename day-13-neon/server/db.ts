import { z } from 'zod';

export type QueryFn = (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;

export const SCHEMA_SQL = `
CREATE SCHEMA IF NOT EXISTS lexi;
CREATE TABLE IF NOT EXISTS lexi.prefs (
  user_id TEXT PRIMARY KEY,
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS lexi.modules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  source_lang TEXT NOT NULL,
  target_lang TEXT NOT NULL,
  exam_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS modules_user_idx ON lexi.modules(user_id);
CREATE TABLE IF NOT EXISTS lexi.module_images (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id UUID NOT NULL REFERENCES lexi.modules(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  mime TEXT NOT NULL,
  object_key TEXT NOT NULL,
  image_size BIGINT NOT NULL,
  position INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS images_module_idx ON lexi.module_images(module_id);
CREATE TABLE IF NOT EXISTS lexi.words (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id UUID NOT NULL REFERENCES lexi.modules(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  term TEXT NOT NULL,
  translation TEXT NOT NULL,
  grammar TEXT,
  pos TEXT,
  gender TEXT,
  example TEXT,
  position INT NOT NULL DEFAULT 0,
  context JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS words_module_idx ON lexi.words(module_id);
CREATE INDEX IF NOT EXISTS words_user_idx ON lexi.words(user_id);
CREATE TABLE IF NOT EXISTS lexi.cards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  word_id UUID NOT NULL REFERENCES lexi.words(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('recognize', 'produce')),
  stability DOUBLE PRECISION NOT NULL DEFAULT 0,
  difficulty DOUBLE PRECISION NOT NULL DEFAULT 0,
  reps INT NOT NULL DEFAULT 0,
  lapses INT NOT NULL DEFAULT 0,
  last_review TIMESTAMPTZ,
  due TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (word_id, direction)
);
CREATE INDEX IF NOT EXISTS cards_user_idx ON lexi.cards(user_id);
CREATE TABLE IF NOT EXISTS lexi.reviews (
  id BIGSERIAL PRIMARY KEY,
  card_id UUID NOT NULL REFERENCES lexi.cards(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  answer TEXT NOT NULL DEFAULT '',
  verdict TEXT NOT NULL,
  rating INT NOT NULL,
  semantic_ok BOOLEAN NOT NULL,
  exact_ok BOOLEAN NOT NULL,
  prev JSONB NOT NULL,
  overridden BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS reviews_user_idx ON lexi.reviews(user_id, created_at);
CREATE INDEX IF NOT EXISTS reviews_card_idx ON lexi.reviews(card_id);
CREATE TABLE IF NOT EXISTS lexi.uploads (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  mime TEXT NOT NULL,
  size BIGINT NOT NULL,
  confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS lexi.object_deletions (
  user_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  not_before TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, object_key)
);
ALTER TABLE lexi.object_deletions ADD COLUMN IF NOT EXISTS not_before TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE TABLE IF NOT EXISTS lexi.object_pending (
  user_id TEXT NOT NULL,
  object_key TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, object_key)
);
CREATE OR REPLACE FUNCTION lexi.queue_deleted_object() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.object_key IS DISTINCT FROM NEW.object_key THEN
    INSERT INTO lexi.object_deletions(user_id, object_key, not_before)
      VALUES (OLD.user_id, OLD.object_key, CASE WHEN OLD.object_key LIKE 'users/%/uploads/%' THEN NOW() + INTERVAL '3 minutes' ELSE NOW() END)
      ON CONFLICT (user_id, object_key) DO UPDATE SET not_before = GREATEST(lexi.object_deletions.not_before, EXCLUDED.not_before);
  END IF;
  RETURN OLD;
END; $$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS module_image_deleted ON lexi.module_images;
CREATE TRIGGER module_image_deleted AFTER DELETE OR UPDATE OF object_key ON lexi.module_images FOR EACH ROW EXECUTE FUNCTION lexi.queue_deleted_object();
DROP TRIGGER IF EXISTS upload_deleted ON lexi.uploads;
CREATE TRIGGER upload_deleted AFTER DELETE OR UPDATE OF object_key ON lexi.uploads FOR EACH ROW EXECUTE FUNCTION lexi.queue_deleted_object();
-- Memory tricks per app language, e.g. {"de": "..."}.
ALTER TABLE lexi.words ADD COLUMN IF NOT EXISTS mnemonic JSONB;
`;

export async function initSchema(query: QueryFn): Promise<void> {
  const res = await query(
    "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'lexi') THEN has_schema_privilege('lexi', 'CREATE') ELSE true END AS can_ddl",
  );
  const row = z.object({ can_ddl: z.boolean() }).safeParse(res.rows[0]);
  if (row.success && row.data.can_ddl) await query(SCHEMA_SQL);
}

/** Runs a query and validates every row against `schema`. */
export async function rows<T>(query: QueryFn, schema: z.ZodType<T>, text: string, params: unknown[] = []): Promise<T[]> {
  const res = await query(text, params);
  return z.array(schema).parse(res.rows);
}

export async function one<T>(query: QueryFn, schema: z.ZodType<T>, text: string, params: unknown[] = []): Promise<T | null> {
  const r = await rows(query, schema, text, params);
  return r[0] ?? null;
}

export const num = z.coerce.number();
export const nullableStr = z.string().nullable();

export const CardRow = z.object({
  id: z.string(),
  word_id: z.string(),
  direction: z.enum(['recognize', 'produce']),
  stability: num,
  difficulty: num,
  reps: num,
  lapses: num,
  last_review: z.date().nullable(),
  due: z.date(),
});
export type CardRowT = z.infer<typeof CardRow>;

export const WordRow = z.object({
  id: z.string(),
  module_id: z.string(),
  term: z.string(),
  translation: z.string(),
  grammar: nullableStr,
  pos: nullableStr,
  gender: nullableStr,
  example: nullableStr,
  position: num,
});
export type WordRowT = z.infer<typeof WordRow>;

export const ModuleRow = z.object({
  id: z.string(),
  name: z.string(),
  source_lang: z.string(),
  target_lang: z.string(),
  exam_date: nullableStr,
  created_at: z.date(),
});
export type ModuleRowT = z.infer<typeof ModuleRow>;
