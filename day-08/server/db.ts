import { z } from 'zod';

export type Query = (sql: string, params?: unknown[]) => Promise<{ rows: unknown[] }>;

export const CATEGORIES = ['top', 'pants', 'skirt', 'dress', 'jacket', 'shoes', 'accessory'] as const;
export const Category = z.enum(CATEGORIES);
export const ANGLES = ['front', 'side', 'back', 'other'] as const;
export const Angle = z.enum(ANGLES);

export async function initSchema(query: Query): Promise<void> {
  const { rows } = await query(
    "SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'fitting') THEN has_schema_privilege('fitting', 'CREATE') ELSE true END AS can_ddl",
  );
  const canDdl = z.array(z.object({ can_ddl: z.boolean() })).parse(rows)[0]?.can_ddl;
  if (!canDdl) return;
  await query(`
    CREATE SCHEMA IF NOT EXISTS fitting;
    CREATE TABLE IF NOT EXISTS fitting.profiles (
      user_id TEXT PRIMARY KEY,
      image BYTEA NOT NULL,
      mime TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS fitting.items (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id TEXT NOT NULL,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      image BYTEA NOT NULL,
      mime TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS items_user_idx ON fitting.items(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS fitting.hairstyles (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS fitting.hair_photos (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      hairstyle_id UUID NOT NULL REFERENCES fitting.hairstyles(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      angle TEXT NOT NULL,
      image BYTEA NOT NULL,
      mime TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS fitting.looks (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id TEXT NOT NULL,
      image BYTEA NOT NULL,
      mime TEXT NOT NULL,
      item_ids UUID[] NOT NULL DEFAULT '{}',
      hairstyle_id UUID,
      title TEXT NOT NULL DEFAULT '',
      occasion TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'fitting',
      liked BOOLEAN NOT NULL DEFAULT false,
      favorite BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS looks_user_idx ON fitting.looks(user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS fitting.settings (
      user_id TEXT PRIMARY KEY,
      background TEXT NOT NULL DEFAULT 'white',
      active_photo_id UUID
    );
    CREATE TABLE IF NOT EXISTS fitting.body_photos (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id TEXT NOT NULL,
      image BYTEA NOT NULL,
      mime TEXT NOT NULL,
      original BYTEA NOT NULL,
      original_mime TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'ready',
      error TEXT NOT NULL DEFAULT '',
      background TEXT NOT NULL DEFAULT '',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS body_photos_user_idx ON fitting.body_photos(user_id, created_at DESC);
    ALTER TABLE fitting.items
      ADD COLUMN IF NOT EXISTS original BYTEA,
      ADD COLUMN IF NOT EXISTS original_mime TEXT,
      ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ready',
      ADD COLUMN IF NOT EXISTS error TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS background TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    UPDATE fitting.items SET original = image, original_mime = mime WHERE original IS NULL;
    INSERT INTO fitting.body_photos (user_id, image, mime, original, original_mime)
      SELECT p.user_id, p.image, p.mime, p.image, p.mime FROM fitting.profiles p
      WHERE NOT EXISTS (SELECT 1 FROM fitting.body_photos b WHERE b.user_id = p.user_id);
  `);
  // Jobs don't survive a restart: anything still marked as processing was interrupted.
  await query("UPDATE fitting.items SET status = 'failed', error = 'Interrupted — try again.' WHERE status = 'processing'");
  await query("UPDATE fitting.body_photos SET status = 'failed', error = 'Interrupted — try again.' WHERE status = 'processing'");
}

const ts = z.union([z.date(), z.string()]).transform((v) => (v instanceof Date ? v.toISOString() : v));

export const Status = z.enum(['processing', 'ready', 'failed']).catch('ready');

export const ItemRow = z.object({
  id: z.string(),
  category: Category.catch('accessory'),
  name: z.string(),
  color: z.string(),
  description: z.string(),
  status: Status,
  error: z.string().catch(''),
  background: z.string().catch(''),
  has_original: z.boolean().catch(false),
  created_at: ts,
  updated_at: ts,
});

export const BodyPhotoRow = z.object({
  id: z.string(),
  status: Status,
  error: z.string(),
  background: z.string(),
  created_at: ts,
  updated_at: ts,
});
export type BodyPhotoRow = z.infer<typeof BodyPhotoRow>;
export type ItemRow = z.infer<typeof ItemRow>;

export const HairRow = z.object({
  id: z.string(),
  name: z.string(),
  notes: z.string(),
  created_at: ts,
  photos: z.array(z.object({ id: z.string(), angle: z.string() })).nullable().transform((v) => v ?? []),
});
export type HairRow = z.infer<typeof HairRow>;

export const LookRow = z.object({
  id: z.string(),
  item_ids: z.array(z.string()),
  hairstyle_id: z.string().nullable(),
  title: z.string(),
  occasion: z.string(),
  source: z.string(),
  liked: z.boolean(),
  favorite: z.boolean(),
  created_at: ts,
});
export type LookRow = z.infer<typeof LookRow>;

export const ImageRow = z.object({ image: z.instanceof(Buffer), mime: z.string() });

export async function listItems(query: Query, userId: string): Promise<ItemRow[]> {
  const { rows } = await query('SELECT id, category, name, color, description, status, error, background, original IS NOT NULL AS has_original, created_at, updated_at FROM fitting.items WHERE user_id = $1 ORDER BY created_at DESC', [userId]);
  return z.array(ItemRow).parse(rows);
}

export async function listHairstyles(query: Query, userId: string): Promise<HairRow[]> {
  const { rows } = await query(
    `SELECT h.id, h.name, h.notes, h.created_at,
       (SELECT json_agg(json_build_object('id', p.id, 'angle', p.angle) ORDER BY p.created_at)
          FROM fitting.hair_photos p WHERE p.hairstyle_id = h.id) AS photos
     FROM fitting.hairstyles h WHERE h.user_id = $1 ORDER BY h.created_at DESC`,
    [userId],
  );
  return z.array(HairRow).parse(rows);
}

/** Parses `data:image/...;base64,...` into bytes. */
export function decodeDataUrl(dataUrl: string): { mime: string; bytes: Buffer } | null {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s.exec(dataUrl);
  const mime = m?.[1];
  const data = m?.[2];
  if (!mime || !data) return null;
  return { mime, bytes: Buffer.from(data, 'base64') };
}

export function toDataUrl(row: z.infer<typeof ImageRow>): string {
  return `data:${row.mime};base64,${row.image.toString('base64')}`;
}
