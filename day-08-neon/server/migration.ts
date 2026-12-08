import { createHash } from 'node:crypto';
import type { Query } from './db.js';
import { copyImage, getImage, headImage, objectKey, putImage, type ImageKind, type ImageMime } from './storage.js';

const tables = [
  { table: 'profiles', id: 'user_id', kind: 'profiles', originals: false },
  { table: 'items', id: 'id', kind: 'items', originals: true },
  { table: 'hair_photos', id: 'id', kind: 'hair', originals: false },
  { table: 'looks', id: 'id', kind: 'looks', originals: false },
  { table: 'body_photos', id: 'id', kind: 'photos', originals: true },
] as const;
const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex');
function legacyKey(uid: string, kind: ImageKind, mime: ImageMime, id: string, column: string, bytes: Buffer) {
  const hash = createHash('sha256').update(uid).update('\0').update(id).update('\0').update(column).update('\0').update(bytes).digest('hex');
  const uuid = `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  return objectKey(uid, kind, mime).replace(/[a-f0-9-]{36}(?=\.)/, uuid);
}
function mimeType(value: unknown): ImageMime {
  if (value === 'image/jpeg' || value === 'image/png' || value === 'image/webp') return value;
  throw new Error('Unsupported legacy image MIME type');
}

/** Call inside the schema advisory-lock transaction. Old writers are blocked while copying. */
export async function migrateLegacyImages(query: Query) {
  await query('LOCK TABLE fitting.profiles, fitting.items, fitting.hair_photos, fitting.looks, fitting.body_photos IN SHARE ROW EXCLUSIVE MODE');
  for (const { table, id, kind, originals } of tables) {
    const cols = await query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'fitting' AND table_name = $1", [table]);
    const columns = new Set((cols.rows as { column_name: string }[]).map((r) => r.column_name));
    for (const field of ['image', ...(originals ? ['original'] : [])]) {
      if (!columns.has(field)) continue;
      const mimeColumn = field === 'image' ? 'mime' : 'original_mime';
      const { rows } = await query(`SELECT ${id}::text AS id, user_id, ${field} AS bytes, ${mimeColumn} AS mime, ${field}_key AS key FROM fitting.${table} WHERE ${field} IS NOT NULL`);
      for (const row of rows as { id: string; user_id: string; bytes: Buffer; mime: string; key: string | null }[]) {
        if (row.key) continue; // A newer key-only write must not be replaced by stale legacy bytes.
        const mime = mimeType(row.mime);
        const key = legacyKey(row.user_id, kind, mime, row.id, field, row.bytes);
        await putImage(row.user_id, key, row.bytes, mime);
        const copy = await getImage(row.user_id, key);
        if (copy.length !== row.bytes.length || digest(copy) !== digest(row.bytes)) throw new Error(`Legacy ${table}.${field} verification failed`);
        await query(`UPDATE fitting.${table} SET ${field}_key=$2, ${field}_size=$3 WHERE ${id}=$1 AND ${field}_key IS NULL`, [row.id, key, row.bytes.length]);
      }
    }
    // Old items can have a null original. Their current image is the original.
    if (table === 'items') await query('UPDATE fitting.items SET original_key = image_key, original_size = image_size, original_mime = mime WHERE original_key IS NULL AND image_key IS NOT NULL');
  }
  // The original app promoted a legacy profile into a body photo. Preserve that
  // behavior exactly once, without sharing keys between independently deletable rows.
  const profiles = await query('SELECT user_id, image_key, image_size, mime FROM fitting.profiles WHERE NOT migrated_body');
  for (const row of profiles.rows as { user_id: string; image_key: string | null; image_size: string | number | null; mime: string }[]) {
    if (!row.image_key || !row.image_size) throw new Error('Legacy profile has no verified object');
    const exists = await query('SELECT 1 FROM fitting.body_photos WHERE user_id=$1 LIMIT 1', [row.user_id]);
    if (!exists.rows[0]) {
      const mime = mimeType(row.mime);
      const bytes = await getImage(row.user_id, row.image_key);
      if (String(bytes.length) !== String(row.image_size)) throw new Error('Legacy profile size mismatch');
      const key = legacyKey(row.user_id, 'photos', mime, row.user_id, 'profile-copy', bytes);
      await copyImage(row.user_id, row.image_key, key);
      const copied = await getImage(row.user_id, key);
      if (digest(copied) !== digest(bytes)) throw new Error('Legacy profile copy verification failed');
      await query('INSERT INTO fitting.body_photos (user_id, image_key, image_size, mime, original_key, original_size, original_mime) VALUES ($1,$2,$3,$4,$2,$3,$4)', [row.user_id, key, bytes.length, mime]);
    }
    await query('UPDATE fitting.profiles SET migrated_body = true WHERE user_id=$1', [row.user_id]);
  }
}

/** Verify every persisted key before permitting removal of legacy bytes. */
export async function verifyStoredImages(query: Query) {
  for (const { table, originals } of tables) {
    const { rows } = await query(`SELECT user_id, image_key, image_size, mime${originals ? ', original_key, original_size, original_mime' : ''} FROM fitting.${table}`);
    for (const row of rows as Record<string, unknown>[]) {
      for (const field of ['image', ...(originals ? ['original'] : [])]) {
        const key = row[`${field}_key`]; const size = row[`${field}_size`];
        const mime = row[field === 'image' ? 'mime' : 'original_mime'];
        if (typeof key !== 'string' || !size || typeof mime !== 'string') throw new Error(`Missing ${table}.${field} object metadata`);
        const head = await headImage(String(row.user_id), key);
        if (String(head.ContentLength) !== String(size) || head.ContentType !== mime) throw new Error(`Invalid ${table}.${field} object metadata`);
      }
    }
  }
}
