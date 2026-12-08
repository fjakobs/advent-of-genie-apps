import { z } from 'zod';
import { generateImage } from './ai';
import { ImageRow, decodeDataUrl, toDataUrl, type Query } from './db';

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

// ---------- Tiny in-process job queue (limits concurrent image generations) ----------
const MAX_CONCURRENT = 3;
let running = 0;
const waiting: (() => void)[] = [];

function enqueue(task: () => Promise<void>) {
  const run = () => {
    running++;
    task()
      .catch((err: unknown) => console.error('[fitting-room] studio job failed', err))
      .finally(() => {
        running--;
        waiting.shift()?.();
      });
  };
  if (running < MAX_CONCURRENT) run();
  else waiting.push(run);
}

function friendly(err: unknown): string {
  const msg = err instanceof Error ? err.message : '';
  if (/safety|policy|moderation/i.test(msg)) return 'The image service declined this photo. Try a different one.';
  return 'Couldn’t restyle this photo. Try again.';
}

const ItemInfo = z.object({ category: z.string(), name: z.string(), color: z.string(), description: z.string() });

/** Turns a worn-garment photo into an e-commerce product shot. */
export function processItem(query: Query, userId: string, itemId: string, background: string) {
  enqueue(async () => {
    const { rows } = await query(
      'SELECT category, name, color, description, original AS image, original_mime AS mime FROM fitting.items WHERE id = $1 AND user_id = $2',
      [itemId, userId],
    );
    const row = z.array(ImageRow.extend(ItemInfo.shape)).parse(rows)[0];
    if (!row) return;
    const prompt = `Create a professional e-commerce product photo of ONLY this ${row.category}: "${row.name}" (${row.color}). ${row.description}
The reference shows it being worn by a person. Remove the person entirely — show the garment on its own, as a "ghost mannequin" shot (or a neat flat lay for shoes and accessories), front view, centered, filling about 80% of a vertical 2:3 frame with even margins.
Reproduce the garment exactly: same color, fabric, texture, pattern, print, cut, length, buttons, seams and details. Do not invent or change design elements.
Background: ${describeBackground(background)}. Soft, even, diffused studio lighting with a gentle natural shadow beneath. Crisp focus, high-end fashion retailer look. No people, no body parts, no hanger, no text, no logos added, no watermark.`;
    try {
      const out = decodeDataUrl(await generateImage(prompt, [{ label: `Photo of the ${row.category} being worn`, dataUrl: toDataUrl(row) }]));
      if (!out) throw new Error('Bad image from model');
      await query(
        "UPDATE fitting.items SET image = $3, mime = $4, status = 'ready', error = '', background = $5, updated_at = NOW() WHERE id = $1 AND user_id = $2",
        [itemId, userId, out.bytes, out.mime, background],
      );
    } catch (err) {
      console.error('[fitting-room] item restyle failed', err);
      await query("UPDATE fitting.items SET status = 'failed', error = $3, updated_at = NOW() WHERE id = $1 AND user_id = $2", [itemId, userId, friendly(err)]);
    }
  });
}

/** Turns a full-body snapshot into a clean studio fashion photo of the same person. */
export function processBodyPhoto(query: Query, userId: string, photoId: string, background: string) {
  enqueue(async () => {
    const { rows } = await query('SELECT original AS image, original_mime AS mime FROM fitting.body_photos WHERE id = $1 AND user_id = $2', [photoId, userId]);
    const row = z.array(ImageRow).parse(rows)[0];
    if (!row) return;
    const prompt = `Retouch this into a clean, professional full-body fashion lookbook photo of the SAME person.
Preserve them exactly: identical face and facial features, skin tone, age, hair, body shape, height and proportions, pose and the exact clothes they are wearing. Do not slim, beautify, reshape or restyle them.
Replace the surroundings with ${describeBackground(background)}. Soft, flattering, even studio lighting; natural soft floor shadow. Vertical 2:3 frame, head-to-toe with feet visible and a little space above the head, person centered. Photorealistic. No text, no watermark, a single person only.`;
    try {
      const out = decodeDataUrl(await generateImage(prompt, [{ label: 'THE PERSON (preserve identity and body exactly)', dataUrl: toDataUrl(row) }]));
      if (!out) throw new Error('Bad image from model');
      await query(
        "UPDATE fitting.body_photos SET image = $3, mime = $4, status = 'ready', error = '', background = $5, updated_at = NOW() WHERE id = $1 AND user_id = $2",
        [photoId, userId, out.bytes, out.mime, background],
      );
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

const Pending = z.array(z.object({ id: z.string(), user_id: z.string(), background: z.string() }));

/**
 * Queues restyling for photos uploaded before post-processing existed (they have no background yet),
 * using each owner's chosen background. Owners who picked "original" are skipped.
 */
export async function backfillStudio(query: Query): Promise<void> {
  const items = await query(
    `UPDATE fitting.items i SET status = 'processing', error = '', updated_at = NOW()
     FROM (SELECT x.id, COALESCE(s.background, 'white') AS bg FROM fitting.items x
           LEFT JOIN fitting.settings s ON s.user_id = x.user_id
           WHERE x.background = '' AND x.original IS NOT NULL AND COALESCE(s.background, 'white') <> 'original' LIMIT 500) t
     WHERE i.id = t.id RETURNING i.id, i.user_id, t.bg AS background`,
  );
  for (const r of Pending.parse(items.rows)) processItem(query, r.user_id, r.id, r.background);
  const photos = await query(
    `UPDATE fitting.body_photos b SET status = 'processing', error = '', updated_at = NOW()
     FROM (SELECT x.id, COALESCE(s.background, 'white') AS bg FROM fitting.body_photos x
           LEFT JOIN fitting.settings s ON s.user_id = x.user_id
           WHERE x.background = '' AND COALESCE(s.background, 'white') <> 'original' LIMIT 200) t
     WHERE b.id = t.id RETURNING b.id, b.user_id, t.bg AS background`,
  );
  for (const r of Pending.parse(photos.rows)) processBodyPhoto(query, r.user_id, r.id, r.background);
  const n = items.rows.length + photos.rows.length;
  if (n) console.log(`[fitting-room] queued ${n} existing photo(s) for studio restyling`);
}

/** Re-applies the given background to every item and/or full-body photo of one user. Returns how many were queued. */
export async function restyleAll(query: Query, userId: string, target: 'items' | 'photos' | 'all', background: string): Promise<number> {
  let n = 0;
  if (background === 'original') {
    if (target !== 'photos') {
      const r = await query(
        "UPDATE fitting.items SET image = original, mime = original_mime, status = 'ready', error = '', background = 'original', updated_at = NOW() WHERE user_id = $1 AND original IS NOT NULL AND status <> 'processing' RETURNING id",
        [userId],
      );
      n += r.rows.length;
    }
    if (target !== 'items') {
      const r = await query(
        "UPDATE fitting.body_photos SET image = original, mime = original_mime, status = 'ready', error = '', background = 'original', updated_at = NOW() WHERE user_id = $1 AND status <> 'processing' RETURNING id",
        [userId],
      );
      n += r.rows.length;
    }
    return n;
  }
  const Ids = z.array(z.object({ id: z.string() }));
  if (target !== 'photos') {
    const r = await query(
      "UPDATE fitting.items SET status = 'processing', error = '', updated_at = NOW() WHERE user_id = $1 AND original IS NOT NULL AND status <> 'processing' AND background <> $2 RETURNING id",
      [userId, background],
    );
    for (const { id } of Ids.parse(r.rows)) processItem(query, userId, id, background);
    n += r.rows.length;
  }
  if (target !== 'items') {
    const r = await query(
      "UPDATE fitting.body_photos SET status = 'processing', error = '', updated_at = NOW() WHERE user_id = $1 AND status <> 'processing' AND background <> $2 RETURNING id",
      [userId, background],
    );
    for (const { id } of Ids.parse(r.rows)) processBodyPhoto(query, userId, id, background);
    n += r.rows.length;
  }
  return n;
}
