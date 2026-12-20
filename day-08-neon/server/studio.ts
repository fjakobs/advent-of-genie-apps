import { z } from 'zod';
import { generateImage } from './ai.js';
import { drainDeletions } from './deletions.js';
import { decodeDataUrl, type Query } from './db.js';
import { copyImage, deleteImages, getImage, objectKey, putImage, type ImageMime } from './storage.js';

const Stored = z.object({ image_key: z.string(), image_size: z.coerce.number(), mime: z.enum(['image/jpeg','image/png','image/webp']), original_key: z.string() });
async function reference(uid: string, key: string, mime: string) {
  return `data:${mime};base64,${(await getImage(uid, key)).toString('base64')}`;
}


/** Background presets the user can pick for cleaned-up photos. `original` keeps the photo as uploaded. */
export const BACKGROUND_PRESETS = {
  white: 'a seamless pure white studio backdrop',
  cream: 'a seamless warm cream / off-white studio backdrop',
  grey: 'a seamless soft light-grey studio backdrop',
  sand: 'a seamless warm sand-beige studio backdrop',
  blush: 'a seamless soft blush-pink studio backdrop',
  festive: 'a softly lit, warm, out-of-focus festive Christmas interior with subtle golden bokeh lights',
  original: '',
} as const;
const Preset = z.enum(['white', 'cream', 'grey', 'sand', 'blush', 'festive', 'original']);

export const Background = z.union([Preset, z.string().regex(/^#[0-9a-fA-F]{6}$/)]);

export function describeBackground(bg: string): string {
  const preset = Preset.safeParse(bg);
  if (preset.success) return BACKGROUND_PRESETS[preset.data] || 'a clean, light studio backdrop';
  return `a seamless, evenly lit studio backdrop in the solid color ${bg}`;
}

export async function getBackground(query: Query, userId: string): Promise<string> {
  const { rows } = await query('SELECT background FROM fitting.settings WHERE user_id = $1', [userId]);
  return z.array(z.object({ background: z.string() })).parse(rows)[0]?.background ?? 'white';
}

// Await jobs before responding so they are not abandoned by serverless runtimes.
const waiting: (() => void)[] = [];
let running = 0;
async function enqueue(task: () => Promise<void>): Promise<void> {
  if (running >= 3) await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
  try { await task(); }
  finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function friendly(err: unknown): string {
  const msg = err instanceof Error ? err.message : '';
  if (/safety|policy|moderation/i.test(msg)) return 'The image service declined this photo. Try a different one.';
  return 'Couldn’t restyle this photo. Try again.';
}

const ItemInfo = z.object({ category: z.string(), name: z.string(), color: z.string(), description: z.string() });

/** Turns a worn-garment photo into an e-commerce product shot. */
export async function processItem(query: Query, userId: string, itemId: string, background: string) {
  await enqueue(async () => {
    const { rows } = await query(
      'SELECT category, name, color, description, image_key, image_size, original_key, original_mime AS mime FROM fitting.items WHERE id = $1 AND user_id = $2',
      [itemId, userId],
    );
    const row = z.array(Stored.extend(ItemInfo.shape)).parse(rows)[0];
    if (!row) return;
    const prompt = `Create a professional e-commerce product photo of ONLY this ${row.category}: "${row.name}" (${row.color}). ${row.description}
The reference shows it being worn by a person. Remove the person entirely — show the garment on its own, as a "ghost mannequin" shot (or a neat flat lay for shoes and accessories), front view, centered, filling about 80% of a vertical 2:3 frame with even margins.
Reproduce the garment exactly: same color, fabric, texture, pattern, print, cut, length, buttons, seams and details. Do not invent or change design elements.
Background: ${describeBackground(background)}. Soft, even, diffused studio lighting with a gentle natural shadow beneath. Crisp focus, high-end fashion retailer look. No people, no body parts, no hanger, no text, no logos added, no watermark.`;
    try {
      const out = decodeDataUrl(await generateImage(prompt, [{ label: `Photo of the ${row.category} being worn`, dataUrl: await reference(userId, row.original_key, row.mime) }]));
      if (!out) throw new Error('Bad image from model');
      const key = objectKey(userId, 'items', out.mime as ImageMime);
      await putImage(userId, key, out.bytes, out.mime);
      let saved = false;
      try {
        const result = await query(
          "UPDATE fitting.items SET image_key = $3, image_size = $4, mime = $5, status = 'ready', error = '', background = $6, updated_at = NOW() WHERE id = $1 AND user_id = $2 AND image_key = $7 AND status = 'processing' RETURNING id",
          [itemId, userId, key, out.bytes.length, out.mime, background, row.image_key],
        );
        saved = !!result.rows[0];
      } finally { if (!saved) await deleteImages(userId, [key]); }
      if (saved) await drainDeletions(query, userId);
    } catch (err) {
      console.error('[fitting-room] item restyle failed', err);
      await query("UPDATE fitting.items SET status = 'failed', error = $3, updated_at = NOW() WHERE id = $1 AND user_id = $2", [itemId, userId, friendly(err)]);
    }
  });
}

/** Turns a full-body snapshot into a clean studio fashion photo of the same person. */
export async function processBodyPhoto(query: Query, userId: string, photoId: string, background: string) {
  await enqueue(async () => {
    const { rows } = await query('SELECT image_key, image_size, original_key, original_mime AS mime FROM fitting.body_photos WHERE id = $1 AND user_id = $2', [photoId, userId]);
    const row = z.array(Stored).parse(rows)[0];
    if (!row) return;
    const prompt = `Retouch this into a clean, professional full-body fashion lookbook photo of the SAME person.
Preserve them exactly: identical face and facial features, skin tone, age, hair, body shape, height and proportions, pose and the exact clothes they are wearing. Do not slim, beautify, reshape or restyle them.
Replace the surroundings with ${describeBackground(background)}. Soft, flattering, even studio lighting; natural soft floor shadow. Vertical 2:3 frame, head-to-toe with feet visible and a little space above the head, person centered. Photorealistic. No text, no watermark, a single person only.`;
    try {
      const out = decodeDataUrl(await generateImage(prompt, [{ label: 'THE PERSON (preserve identity and body exactly)', dataUrl: await reference(userId, row.original_key, row.mime) }]));
      if (!out) throw new Error('Bad image from model');
      const key = objectKey(userId, 'photos', out.mime as ImageMime);
      await putImage(userId, key, out.bytes, out.mime);
      let saved = false;
      try {
        const result = await query(
          "UPDATE fitting.body_photos SET image_key = $3, image_size = $4, mime = $5, status = 'ready', error = '', background = $6, updated_at = NOW() WHERE id = $1 AND user_id = $2 AND image_key = $7 AND status = 'processing' RETURNING id",
          [photoId, userId, key, out.bytes.length, out.mime, background, row.image_key],
        );
        saved = !!result.rows[0];
      } finally { if (!saved) await deleteImages(userId, [key]); }
      if (saved) await drainDeletions(query, userId);
    } catch (err) {
      console.error('[fitting-room] body photo restyle failed', err);
      await query("UPDATE fitting.body_photos SET status = 'failed', error = $3, updated_at = NOW() WHERE id = $1 AND user_id = $2", [
        photoId,
        userId,
        friendly(err),
      ]);
    }
  });
}

/** Restore by copying the immutable original, then remove the old rendition. */
export async function restoreOriginal(query: Query, userId: string, id: string, table: 'items' | 'body_photos'): Promise<boolean> {
  const { rows } = await query(`SELECT image_key, original_key, original_size, original_mime FROM fitting.${table} WHERE id = $1 AND user_id = $2 AND status <> 'processing'`, [id, userId]);
  const result = z.object({ image_key: z.string(), original_key: z.string(), original_size: z.coerce.number(), original_mime: z.enum(['image/jpeg','image/png','image/webp']) }).safeParse(rows[0]);
  if (!result.success) return false;
  const row = result.data;
  const key = objectKey(userId, table === 'items' ? 'items' : 'photos', row.original_mime);
  await copyImage(userId, row.original_key, key);
  let saved = false;
  try {
    const update = await query(`UPDATE fitting.${table} SET image_key=$3, image_size=original_size, mime=original_mime, status='ready', error='', background='original', updated_at=NOW() WHERE id=$1 AND user_id=$2 AND image_key=$4 AND status <> 'processing' RETURNING id`, [id, userId, key, row.image_key]);
    saved = !!update.rows[0];
  } finally { if (!saved) await deleteImages(userId, [key]); }
  if (saved) await drainDeletions(query, userId);
  return saved;
}

/** Re-applies the given background to every item and/or full-body photo of one user. */
export async function restyleAll(query: Query, userId: string, target: 'items' | 'photos' | 'all', background: string): Promise<number> {
  let n = 0;
  const Ids = z.array(z.object({ id: z.string() }));
  for (const table of ['items', 'body_photos'] as const) {
    if ((table === 'items' && target === 'photos') || (table === 'body_photos' && target === 'items')) continue;
    if (background === 'original') {
      const r = await query(`SELECT id FROM fitting.${table} WHERE user_id = $1 AND original_key IS NOT NULL AND status <> 'processing'`, [userId]);
      for (const { id } of Ids.parse(r.rows)) if (await restoreOriginal(query, userId, id, table)) n++;
    } else {
      const r = await query(`UPDATE fitting.${table} SET status = 'processing', error = '', updated_at = NOW() WHERE user_id = $1 AND original_key IS NOT NULL AND status <> 'processing' AND background <> $2 RETURNING id`, [userId, background]);
      await Promise.all(Ids.parse(r.rows).map(({ id }) => table === 'items' ? processItem(query, userId, id, background) : processBodyPhoto(query, userId, id, background)));
      n += r.rows.length;
    }
  }
  return n;
}
