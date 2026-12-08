import type { Application, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { drainDeletions } from './deletions.js';
import { copyImage, deleteImages, deleteUserImages, getImage, headImage, imageUrl, MAX_UPLOAD_BYTES, objectKey, putImage, uploadUrl, type ImageMime } from './storage.js';
import { askAboutImage, chat, extractJson, generateImage, type ImageRef } from './ai.js';
import { Background, describeBackground, getBackground, processBodyPhoto, processItem, restoreOriginal, restyleAll } from './studio.js';
import {
  Angle,
  BodyPhotoRow,
  CATEGORIES,
  Category,
  ItemRow,
  LookRow,
  decodeDataUrl,
  listHairstyles,
  listItems,
  type HairRow,
  type Query,
} from './db.js';

const Mime = z.enum(['image/jpeg', 'image/png', 'image/webp']);
const ObjectRow = z.object({ image_key: z.string(), mime: Mime, image_size: z.coerce.number() });
const Uuid = z.string().uuid();

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function userId(req: Request): string {
  return req.res!.locals.userId as string;
}

/** Reject browser writes from other origins; identity headers are never trusted. */
function sameOrigin(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.header('origin');
  if (!origin) return next();
  try {
    if (new URL(origin).host === req.header('host')) return next();
  } catch { /* Reject malformed origins. */ }
  return res.status(403).json({ error: 'Forbidden' });
}

type Handler = (req: Request, res: Response) => Promise<void>;

function wrap(fn: Handler) {
  return (req: Request, res: Response) => {
    Promise.resolve()
      .then(() => fn(req, res))
      .catch((err: unknown) => {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      console.error('[fitting-room]', req.method, req.path, err);
      if (!res.headersSent) res.status(500).json({ error: 'Something went wrong. Please try again.' });
    });
  };
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new HttpError(400, 'Invalid request');
  return r.data;
}

/** Streams one NDJSON line with heartbeats so long AI calls survive proxy timeouts. */
async function streamResult(res: Response, work: () => Promise<unknown>) {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.flushHeaders();
  const heartbeat = setInterval(() => res.write('\n'), 10_000);
  try {
    res.end(JSON.stringify(await work()) + '\n');
  } catch (err) {
    console.error('[fitting-room] AI task failed', err);
    const message = err instanceof HttpError ? err.message : 'The AI request failed. Please try again.';
    res.end(JSON.stringify({ error: message }) + '\n');
  } finally {
    clearInterval(heartbeat);
  }
}

async function dataUrl(uid: string, row: z.infer<typeof ObjectRow>) {
  const bytes = await getImage(uid, row.image_key);
  return `data:${row.mime};base64,${bytes.toString('base64')}`;
}

function wardrobeContext(items: ItemRow[], hair: HairRow[]): string {
  const itemLines = items.map((i) => `- id=${i.id} | ${i.category} | ${i.name} | color: ${i.color} | ${i.description}`);
  const hairLines = hair.map((h) => `- id=${h.id} | ${h.name}${h.notes ? ` | ${h.notes}` : ''}`);
  return `WARDROBE ITEMS:\n${itemLines.join('\n') || '(none yet)'}\n\nHAIRSTYLES:\n${hairLines.join('\n') || '(none yet)'}`;
}

const OutfitPick = z.object({
  title: z.string().catch('Your look'),
  itemIds: z.array(z.string()).catch([]),
  hairstyleId: z.string().nullable().optional().catch(null),
  why: z.string().optional().catch(''),
});

export function registerRoutes(app: Application, query: Query) {
  app.use('/api', sameOrigin);
  app.use('/api', async (req, res, next) => {
    try { await drainDeletions(query, userId(req)); next(); }
    catch { res.status(503).json({ error: 'Unable to finish image cleanup' }); }
  });

  // Uploads are staged under a server-issued key. Confirm copies them to a
  // different key so a still-valid PUT cannot overwrite a persisted image.
  app.post('/api/uploads', wrap(async (req, res) => {
    const body = parse(z.object({ mime: Mime, size: z.number().int().min(1).max(MAX_UPLOAD_BYTES), kind: z.enum(['items', 'photos', 'hair']) }), req.body);
    const uid = userId(req);
    const expired = await query('DELETE FROM fitting.uploads WHERE user_id = $1 AND expires_at < NOW() RETURNING object_key', [uid]);
    await deleteImages(uid, (expired.rows as { object_key: string }[]).map((r) => r.object_key));
    const id = randomUUID();
    const key = objectKey(uid, 'uploads', body.mime);
    const url = await uploadUrl(uid, key, body.mime, body.size);
    await query("INSERT INTO fitting.uploads (id, user_id, object_key, mime, size, kind, expires_at) VALUES ($1,$2,$3,$4,$5,$6,NOW() + INTERVAL '30 minutes')", [id, uid, key, body.mime, body.size, body.kind]);
    res.status(201).json({ id, url });
  }));
  app.post('/api/uploads/:id/confirm', wrap(async (req, res) => {
    const id = parse(Uuid, req.params.id); const uid = userId(req);
    const { rows } = await query("SELECT object_key, mime, size, kind FROM fitting.uploads WHERE id=$1 AND user_id=$2 AND NOT confirmed AND expires_at > NOW()", [id, uid]);
    const row = z.object({ object_key: z.string(), mime: Mime, size: z.coerce.number(), kind: z.enum(['items','photos','hair']) }).safeParse(rows[0]);
    if (!row.success) throw new HttpError(404, 'Upload not found');
    const head = await headImage(uid, row.data.object_key).catch(() => null);
    if (!head || head.ContentLength !== row.data.size || head.ContentType !== row.data.mime) throw new HttpError(400, 'Upload did not match its declared size and type');
    const key = objectKey(uid, row.data.kind, row.data.mime);
    await copyImage(uid, row.data.object_key, key);
    const copied = await headImage(uid, key);
    if (copied.ContentLength !== row.data.size || copied.ContentType !== row.data.mime) { await deleteImages(uid, [key]); throw new HttpError(400, 'Upload changed during confirmation'); }
    const updated = await query("UPDATE fitting.uploads SET object_key=$3, confirmed=true WHERE id=$1 AND user_id=$2 AND NOT confirmed RETURNING id", [id, uid, key]);
    if (!updated.rows[0]) { await deleteImages(uid, [key]); throw new HttpError(409, 'Upload already confirmed'); }
    await deleteImages(uid, [row.data.object_key]);
    res.json({ ok: true });
  }));
  async function consumeUpload(uid: string, id: string, kind: 'items' | 'photos' | 'hair') {
    const { rows } = await query('DELETE FROM fitting.uploads WHERE id=$1 AND user_id=$2 AND kind=$3 AND confirmed AND expires_at > NOW() RETURNING object_key, mime, size', [id, uid, kind]);
    const parsed = z.object({ object_key: z.string(), mime: Mime, size: z.coerce.number() }).safeParse(rows[0]);
    if (!parsed.success) throw new HttpError(404, 'Upload not found');
    return parsed.data;
  }
  async function deleteOwned(uid: string, sql: string, id: string) {
    const { rows } = await query(sql, [id, uid]);
    if (!rows[0]) throw new HttpError(404, 'Not found');
    await drainDeletions(query, uid);
  }

  // ---------- Full-body photos + settings ----------
  async function loadProfile(uid: string) {
    const [photosRes, settingsRes] = await Promise.all([
      query('SELECT id, status, error, background, created_at, updated_at FROM fitting.body_photos WHERE user_id = $1 ORDER BY created_at DESC', [uid]),
      query('SELECT background, active_photo_id::text AS active_photo_id FROM fitting.settings WHERE user_id = $1', [uid]),
    ]);
    const photos = z.array(BodyPhotoRow).parse(photosRes.rows);
    const settings = z.array(z.object({ background: z.string(), active_photo_id: z.string().nullable() })).parse(settingsRes.rows)[0];
    const active =
      photos.find((p) => p.id === settings?.active_photo_id) ?? photos.find((p) => p.status === 'ready') ?? photos[0] ?? null;
    return { background: settings?.background ?? 'white', activePhotoId: active?.id ?? null, photos };
  }

  app.get(
    '/api/profile',
    wrap(async (req, res) => {
      res.json(await loadProfile(userId(req)));
    }),
  );

  app.put(
    '/api/settings',
    wrap(async (req, res) => {
      const body = parse(z.object({ background: Background.optional(), activePhotoId: Uuid.nullable().optional() }), req.body);
      const uid = userId(req);
      await query(
        `INSERT INTO fitting.settings (user_id, background, active_photo_id) VALUES ($1, COALESCE($2, 'white'), $3)
         ON CONFLICT (user_id) DO UPDATE SET background = COALESCE($2, fitting.settings.background),
           active_photo_id = CASE WHEN $4 THEN $3 ELSE fitting.settings.active_photo_id END`,
        [uid, body.background ?? null, body.activePhotoId ?? null, body.activePhotoId !== undefined],
      );
      res.json(await loadProfile(uid));
    }),
  );

  app.post(
    '/api/photos',
    wrap(async (req, res) => {
      const body = parse(z.object({ image: Uuid }), req.body);
      const uid = userId(req);
      const count = await query('SELECT COUNT(*)::int AS n FROM fitting.body_photos WHERE user_id = $1', [uid]);
      if ((z.array(z.object({ n: z.number() })).parse(count.rows)[0]?.n ?? 0) >= 12) throw new HttpError(400, 'You can keep up to 12 photos. Delete one first.');
      const bg = await getBackground(query, uid);
      const restyle = bg !== 'original';
      const img = await consumeUpload(uid, body.image, 'photos');
      let rows: unknown[];
      try { ({ rows } = await query(
        `INSERT INTO fitting.body_photos (user_id, image_key, image_size, mime, original_key, original_size, original_mime, status, background)
         VALUES ($1, $2, $3, $4, $2, $3, $4, $5, $6) RETURNING id, status, error, background, created_at, updated_at`,
        [uid, img.object_key, img.size, img.mime, restyle ? 'processing' : 'ready', restyle ? bg : 'original'],
      )); } catch (err) { await deleteImages(uid, [img.object_key]); throw err; }
      const photo = BodyPhotoRow.parse(rows[0]);
      await query(
        `INSERT INTO fitting.settings (user_id, active_photo_id) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET active_photo_id = COALESCE(fitting.settings.active_photo_id, EXCLUDED.active_photo_id)`,
        [uid, photo.id],
      );
      if (restyle) await processBodyPhoto(query, uid, photo.id, bg);
      res.status(201).json(restyle ? (await loadProfile(uid)).photos.find((p) => p.id === photo.id) : photo);
    }),
  );

  app.post(
    '/api/photos/:id/restyle',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const uid = userId(req);
      const bg = parse(z.object({ background: Background.optional() }), req.body ?? {}).background ?? (await getBackground(query, uid));
      if (bg === 'original') {
        if (!await restoreOriginal(query, uid, id, 'body_photos')) throw new HttpError(409, 'This photo can’t be restyled right now.');
      } else {
        const { rows } = await query(
          "UPDATE fitting.body_photos SET status = 'processing', error = '', updated_at = NOW() WHERE id = $1 AND user_id = $2 AND status <> 'processing' RETURNING id",
          [id, uid],
        );
        if (rows[0]) await processBodyPhoto(query, uid, id, bg);
      }
      res.json(await loadProfile(uid));
    }),
  );

  app.post(
    '/api/restyle-all',
    wrap(async (req, res) => {
      const body = parse(z.object({ target: z.enum(['items', 'photos', 'all']).default('all') }), req.body ?? {});
      const uid = userId(req);
      const queued = await restyleAll(query, uid, body.target, await getBackground(query, uid));
      res.json({ queued });
    }),
  );

  app.delete(
    '/api/photos/:id',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const uid = userId(req);
      await deleteOwned(uid, 'DELETE FROM fitting.body_photos WHERE id = $1 AND user_id = $2 RETURNING id', id);
      await query('UPDATE fitting.settings SET active_photo_id = NULL WHERE user_id = $1 AND active_photo_id = $2', [uid, id]);
      res.json(await loadProfile(uid));
    }),
  );

  app.delete(
    '/api/me',
    wrap(async (req, res) => {
      const uid = userId(req);
      await query('DELETE FROM fitting.uploads WHERE user_id = $1', [uid]);
      await query('DELETE FROM fitting.looks WHERE user_id = $1', [uid]);
      await query('DELETE FROM fitting.hairstyles WHERE user_id = $1', [uid]);
      await query('DELETE FROM fitting.items WHERE user_id = $1', [uid]);
      await query('DELETE FROM fitting.profiles WHERE user_id = $1', [uid]);
      await query('DELETE FROM fitting.body_photos WHERE user_id = $1', [uid]);
      await query('DELETE FROM fitting.settings WHERE user_id = $1', [uid]);
      await deleteUserImages(uid);
      await drainDeletions(query, uid);
      res.status(204).end();
    }),
  );

  // ---------- Images (owner only) ----------
  const imageSql: Record<string, string> = {
    item: 'SELECT image_key, image_size, mime FROM fitting.items WHERE id = $1 AND user_id = $2',
    hair: 'SELECT image_key, image_size, mime FROM fitting.hair_photos WHERE id = $1 AND user_id = $2',
    look: 'SELECT image_key, image_size, mime FROM fitting.looks WHERE id = $1 AND user_id = $2',
    photo: 'SELECT image_key, image_size, mime FROM fitting.body_photos WHERE id = $1 AND user_id = $2',
    'photo-original': 'SELECT original_key AS image_key, original_size AS image_size, original_mime AS mime FROM fitting.body_photos WHERE id = $1 AND user_id = $2',
    'item-original': 'SELECT COALESCE(original_key, image_key) AS image_key, COALESCE(original_size, image_size) AS image_size, COALESCE(original_mime, mime) AS mime FROM fitting.items WHERE id = $1 AND user_id = $2',
  };
  app.get(
    '/api/images/:kind/:id',
    wrap(async (req, res) => {
      const sql = imageSql[String(req.params.kind)];
      const id = Uuid.safeParse(req.params.id);
      if (!sql || !id.success) throw new HttpError(404, 'Not found');
      const { rows } = await query(sql, [id.data, userId(req)]);
      const row = ObjectRow.safeParse(rows[0]);
      if (!row.success) throw new HttpError(404, 'Not found');
      res.setHeader('Cache-Control', 'private, no-store');
      res.redirect(302, await imageUrl(userId(req), row.data.image_key, row.data.mime));
    }),
  );

  // ---------- Wardrobe ----------
  app.get(
    '/api/items',
    wrap(async (req, res) => {
      res.json(await listItems(query, userId(req)));
    }),
  );

  app.post(
    '/api/items',
    wrap((req, res) => {
      const body = parse(z.object({ image: Uuid, hint: z.string().max(200).optional() }), req.body);
      const uid = userId(req);
      return streamResult(res, async () => {
        const img = await consumeUpload(uid, body.image, 'items');
        let saved = false;
        try {
        const prompt = `You are a fashion cataloguer. The photo shows a person wearing a clothing item they want to add to their digital wardrobe.${
          body.hint ? ` The user says the item is: "${body.hint}".` : ' Identify the single most prominent featured garment or accessory.'
        }
Reply with JSON only: {"category": one of ${CATEGORIES.map((c) => `"${c}"`).join(', ')}, "name": short elegant product-style name (max 5 words), "color": main color(s), "description": one sentence covering fabric, cut, pattern and details}.`;
        const text = await askAboutImage(prompt, await dataUrl(uid, { image_key: img.object_key, image_size: img.size, mime: img.mime }));
        const info = z
          .object({
            category: Category.catch('top'),
            name: z.string().min(1).catch('New item'),
            color: z.string().catch(''),
            description: z.string().catch(''),
          })
          .parse(extractJson(text) ?? {});
        const bg = await getBackground(query, uid);
        const restyle = bg !== 'original';
        const { rows } = await query(
          `INSERT INTO fitting.items (user_id, category, name, color, description, image_key, image_size, mime, original_key, original_size, original_mime, status, background)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $6, $7, $8, $9, $10) RETURNING id, category, name, color, description, status, error, background, original_key IS NOT NULL AS has_original, created_at, updated_at`,
          [uid, info.category, info.name.slice(0, 80), info.color.slice(0, 80), info.description.slice(0, 400), img.object_key, img.size, img.mime, restyle ? 'processing' : 'ready', restyle ? bg : 'original'],
        );
        const item = ItemRow.parse(rows[0]);
        saved = true;
        if (restyle) await processItem(query, uid, item.id, bg);
        return { item: restyle ? (await listItems(query, uid)).find((i) => i.id === item.id) : item };
        } finally { if (!saved) await deleteImages(uid, [img.object_key]); }
      });
    }),
  );

  app.patch(
    '/api/items/:id',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const body = parse(
        z.object({ category: Category.optional(), name: z.string().min(1).max(80).optional(), color: z.string().max(80).optional() }),
        req.body,
      );
      const { rows } = await query(
        `UPDATE fitting.items SET category = COALESCE($3, category), name = COALESCE($4, name), color = COALESCE($5, color)
         WHERE id = $1 AND user_id = $2 RETURNING id, category, name, color, description, status, error, background, original_key IS NOT NULL AS has_original, created_at, updated_at`,
        [id, userId(req), body.category ?? null, body.name ?? null, body.color ?? null],
      );
      if (!rows[0]) throw new HttpError(404, 'Not found');
      res.json(ItemRow.parse(rows[0]));
    }),
  );

  app.post(
    '/api/items/:id/restyle',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const uid = userId(req);
      const bg = parse(z.object({ background: Background.optional() }), req.body ?? {}).background ?? (await getBackground(query, uid));
      let rows: unknown[];
      if (bg === 'original') {
        rows = await restoreOriginal(query, uid, id, 'items') ? (await listItems(query, uid)).filter((i) => i.id === id) : [];
      } else {
        ({ rows } = await query(
          `UPDATE fitting.items SET status = 'processing', error = '', updated_at = NOW()
           WHERE id = $1 AND user_id = $2 AND original_key IS NOT NULL AND status <> 'processing' RETURNING id, category, name, color, description, status, error, background, original_key IS NOT NULL AS has_original, created_at, updated_at`,
          [id, uid],
        ));
        if (rows[0]) {
          await processItem(query, uid, id, bg);
          rows = (await listItems(query, uid)).filter((i) => i.id === id);
        }
      }
      if (!rows[0]) throw new HttpError(409, 'This item can’t be restyled right now.');
      res.json(ItemRow.parse(rows[0]));
    }),
  );

  app.delete(
    '/api/items/:id',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const uid = userId(req);
      await deleteOwned(uid, 'DELETE FROM fitting.items WHERE id = $1 AND user_id = $2 RETURNING id', id);
      res.status(204).end();
    }),
  );

  // ---------- Hairstyles ----------
  app.get(
    '/api/hairstyles',
    wrap(async (req, res) => {
      res.json(await listHairstyles(query, userId(req)));
    }),
  );

  const PhotoInput = z.object({ angle: Angle, image: Uuid });

  async function addHairPhoto(uid: string, hairstyleId: string, photo: z.infer<typeof PhotoInput>) {
    const img = await consumeUpload(uid, photo.image, 'hair');
    try { await query(
      'INSERT INTO fitting.hair_photos (hairstyle_id, user_id, angle, image_key, image_size, mime) VALUES ($1, $2, $3, $4, $5, $6)',
      [hairstyleId, uid, photo.angle, img.object_key, img.size, img.mime],
    ); } catch (err) { await deleteImages(uid, [img.object_key]); throw err; }
  }

  app.post(
    '/api/hairstyles',
    wrap(async (req, res) => {
      const body = parse(
        z.object({ name: z.string().min(1).max(60), notes: z.string().max(300).default(''), photos: z.array(PhotoInput).min(1).max(6) }),
        req.body,
      );
      const uid = userId(req);
      const { rows } = await query('INSERT INTO fitting.hairstyles (user_id, name, notes) VALUES ($1, $2, $3) RETURNING id', [
        uid,
        body.name,
        body.notes,
      ]);
      const id = z.array(z.object({ id: z.string() })).parse(rows)[0]?.id;
      if (!id) throw new Error('Insert failed');
      for (const p of body.photos) await addHairPhoto(uid, id, p);
      res.status(201).json({ id });
    }),
  );

  app.post(
    '/api/hairstyles/:id/photos',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const body = parse(PhotoInput, req.body);
      const uid = userId(req);
      const { rows } = await query('SELECT id FROM fitting.hairstyles WHERE id = $1 AND user_id = $2', [id, uid]);
      if (!rows[0]) throw new HttpError(404, 'Not found');
      await addHairPhoto(uid, id, body);
      res.status(201).json({ ok: true });
    }),
  );

  app.delete(
    '/api/hair-photos/:id',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const uid = userId(req);
      await deleteOwned(uid, 'DELETE FROM fitting.hair_photos WHERE id = $1 AND user_id = $2 RETURNING id', id);
      res.status(204).end();
    }),
  );

  app.delete(
    '/api/hairstyles/:id',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const uid = userId(req);
      await deleteOwned(uid, 'DELETE FROM fitting.hairstyles WHERE id = $1 AND user_id = $2 RETURNING id', id);
      res.status(204).end();
    }),
  );

  // ---------- Looks ----------
  app.get(
    '/api/looks',
    wrap(async (req, res) => {
      const favorites = req.query.favorites === '1';
      const { rows } = await query(
        `SELECT id, item_ids::text[] AS item_ids, hairstyle_id::text AS hairstyle_id, title, occasion, source, liked, favorite, created_at FROM fitting.looks WHERE user_id = $1 AND ($2::boolean = false OR favorite) ORDER BY created_at DESC LIMIT 200`,
        [userId(req), favorites],
      );
      res.json(z.array(LookRow).parse(rows));
    }),
  );

  app.patch(
    '/api/looks/:id',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const body = parse(
        z.object({ liked: z.boolean().optional(), favorite: z.boolean().optional(), title: z.string().min(1).max(80).optional() }),
        req.body,
      );
      const { rows } = await query(
        `UPDATE fitting.looks SET liked = COALESCE($3, liked), favorite = COALESCE($4, favorite), title = COALESCE($5, title)
         WHERE id = $1 AND user_id = $2 RETURNING id, item_ids::text[] AS item_ids, hairstyle_id::text AS hairstyle_id, title, occasion, source, liked, favorite, created_at`,
        [id, userId(req), body.liked ?? null, body.favorite ?? null, body.title ?? null],
      );
      if (!rows[0]) throw new HttpError(404, 'Not found');
      res.json(LookRow.parse(rows[0]));
    }),
  );

  app.delete(
    '/api/looks/:id',
    wrap(async (req, res) => {
      const id = parse(Uuid, req.params.id);
      const uid = userId(req);
      await deleteOwned(uid, 'DELETE FROM fitting.looks WHERE id = $1 AND user_id = $2 RETURNING id', id);
      res.status(204).end();
    }),
  );

  // ---------- AI: try on ----------
  const GenerateInput = z.object({
    itemIds: z.array(Uuid).min(1).max(8),
    hairstyleId: Uuid.nullable().optional(),
    occasion: z.string().max(120).optional(),
    title: z.string().max(80).optional(),
    source: z.enum(['fitting', 'surprise', 'stylist']).default('fitting'),
    photoId: Uuid.nullable().optional(),
  });

  app.post(
    '/api/generate',
    wrap((req, res) => {
      const body = parse(GenerateInput, req.body);
      const uid = userId(req);
      return streamResult(res, async () => {
        const prof = await query(
          `SELECT b.image_key, b.image_size, b.mime FROM fitting.body_photos b
           LEFT JOIN fitting.settings s ON s.user_id = b.user_id
           WHERE b.user_id = $1 AND ($2::uuid IS NULL OR b.id = $2)
           ORDER BY (b.id = s.active_photo_id) DESC NULLS LAST, (b.status = 'ready') DESC, b.created_at DESC LIMIT 1`,
          [uid, body.photoId ?? null],
        );
        const profile = z.array(ObjectRow).parse(prof.rows)[0];
        if (!profile) throw new HttpError(400, 'Add a full-body photo on the Profile tab first.');
        const bgText = describeBackground(await getBackground(query, uid));

        const itemRes = await query(
          `SELECT id, category, name, color, description, status, error, background, original_key IS NOT NULL AS has_original, created_at, updated_at, image_key, image_size, mime FROM fitting.items WHERE user_id = $1 AND id = ANY($2::uuid[])`,
          [uid, body.itemIds],
        );
        const items = z.array(ItemRow.extend(ObjectRow.shape)).parse(itemRes.rows);
        if (items.length === 0) throw new HttpError(400, 'Pick at least one item from your wardrobe.');

        const refs: ImageRef[] = [{ label: 'THE PERSON (identity, face, skin tone, body shape and proportions to preserve)', dataUrl: await dataUrl(uid, profile) }];
        for (const i of items) {
          refs.push({ label: `GARMENT — ${i.category}: ${i.name} (${i.color}). ${i.description} Copy only this garment from the photo.`, dataUrl: await dataUrl(uid, i) });
        }
        let hairText = 'Keep the person’s current hairstyle.';
        if (body.hairstyleId) {
          const h = await query(
            `SELECT h.name, h.notes, p.angle, p.image_key, p.image_size, p.mime FROM fitting.hairstyles h
             JOIN fitting.hair_photos p ON p.hairstyle_id = h.id
             WHERE h.id = $1 AND h.user_id = $2 ORDER BY p.created_at LIMIT 3`,
            [body.hairstyleId, uid],
          );
          const photos = z.array(ObjectRow.extend({ name: z.string(), notes: z.string(), angle: z.string() })).parse(h.rows);
          if (photos[0]) {
            hairText = `Style the hair exactly as the "${photos[0].name}" hairstyle references show${photos[0].notes ? ` (${photos[0].notes})` : ''}.`;
            for (const p of photos) refs.push({ label: `HAIRSTYLE "${p.name}" — ${p.angle} view. Copy only the hairstyle.`, dataUrl: await dataUrl(uid, p) });
          }
        }
        const prompt = `Create one photorealistic, full-body, editorial fashion photograph of the exact person in reference image 1.
Preserve their identity precisely: same face, facial features, skin tone, age, body shape, height and proportions. Do not slim, beautify or change the body.
Dress them in ALL of these garments together, reproducing each one faithfully (exact color, fabric, texture, pattern, cut, length, buttons, prints and other details) from its reference:
${items.map((i) => `- ${i.category}: ${i.name} (${i.color})`).join('\n')}
${hairText}
${body.occasion ? `Occasion: ${body.occasion}.` : ''}
Composition: vertical 2:3 portrait, head-to-toe framing with shoes visible, natural confident pose, soft flattering studio light. Background: ${bgText}. No text, no watermark, a single person only.`;
        const generatedDataUrl = await generateImage(prompt, refs);
        const img = decodeDataUrl(generatedDataUrl);
        if (!img) throw new Error('Bad image from model');
        const title = body.title?.trim() || items.map((i) => i.name).slice(0, 2).join(' & ');
        const key = objectKey(uid, 'looks', img.mime as ImageMime);
        await putImage(uid, key, img.bytes, img.mime);
        let rows: unknown[];
        try { ({ rows } = await query(
          `INSERT INTO fitting.looks (user_id, image_key, image_size, mime, item_ids, hairstyle_id, title, occasion, source)
           VALUES ($1, $2, $3, $4, $5::uuid[], $6, $7, $8, $9) RETURNING id, item_ids::text[] AS item_ids, hairstyle_id::text AS hairstyle_id, title, occasion, source, liked, favorite, created_at`,
          [uid, key, img.bytes.length, img.mime, items.map((i) => i.id), body.hairstyleId ?? null, title.slice(0, 80), body.occasion ?? '', body.source],
        )); } catch (err) { await deleteImages(uid, [key]); throw err; }
        return { look: LookRow.parse(rows[0]) };
      });
    }),
  );

  // ---------- AI: surprise me ----------
  app.post(
    '/api/surprise',
    wrap((req, res) => {
      const body = parse(
        z.object({
          lockedItemIds: z.array(Uuid).max(8).default([]),
          lockedHairstyleId: Uuid.nullable().optional(),
          occasion: z.string().max(120).optional(),
        }),
        req.body,
      );
      const uid = userId(req);
      return streamResult(res, async () => {
        const [items, hair] = await Promise.all([listItems(query, uid), listHairstyles(query, uid)]);
        if (items.length === 0) throw new HttpError(400, 'Add a few wardrobe items first.');
        const locked = items.filter((i) => body.lockedItemIds.includes(i.id));
        const reply = await chat([
          {
            role: 'system',
            content:
              'You are an elegant personal fashion stylist. Build one cohesive, flattering outfit using ONLY the ids listed in the user wardrobe. Rules: at most one item per category except accessories (max 2); a dress replaces top + pants/skirt; include shoes if available; pants and skirt never together. Reply with JSON only: {"title": short evocative look name, "itemIds": [...], "hairstyleId": id or null, "why": one sentence}.',
          },
          {
            role: 'user',
            content: `${wardrobeContext(items, hair)}

Must include these locked items: ${locked.map((i) => i.id).join(', ') || 'none'}.
${body.lockedHairstyleId ? `Must use hairstyle ${body.lockedHairstyleId}.` : 'Choose a hairstyle if one fits, else null.'}
Occasion: ${body.occasion || 'a festive Christmas party'}. Surprise me with a fresh combination (random seed ${Math.floor(Math.random() * 10000)}).`,
          },
        ]);
        const pick = OutfitPick.parse(extractJson(reply) ?? {});
        const valid = new Set(items.map((i) => i.id));
        const ids = [...new Set([...locked.map((i) => i.id), ...pick.itemIds.filter((id) => valid.has(id))])];
        if (ids.length === 0) throw new HttpError(502, 'The stylist could not build an outfit. Try again.');
        const hairIds = new Set(hair.map((h) => h.id));
        const hairstyleId = body.lockedHairstyleId ?? (pick.hairstyleId && hairIds.has(pick.hairstyleId) ? pick.hairstyleId : null);
        return { title: pick.title, itemIds: ids, hairstyleId, why: pick.why ?? '' };
      });
    }),
  );

  // ---------- AI: stylist chat ----------
  app.post(
    '/api/stylist',
    wrap((req, res) => {
      const body = parse(
        z.object({
          messages: z.array(z.object({ role: z.enum(['user', 'assistant']), content: z.string().min(1).max(4000) })).min(1).max(30),
          preferences: z
            .object({
              occasion: z.string().max(80).optional(),
              season: z.string().max(40).optional(),
              colors: z.string().max(120).optional(),
              style: z.string().max(200).optional(),
            })
            .default({}),
        }),
        req.body,
      );
      const uid = userId(req);
      return streamResult(res, async () => {
        const [items, hair] = await Promise.all([listItems(query, uid), listHairstyles(query, uid)]);
        const prefs = body.preferences;
        const reply = await chat([
          {
            role: 'system',
            content: `You are a warm, concise personal stylist inside a virtual fitting room app. Give practical, personalized styling advice (colors, silhouettes, layering, accessories, hair) based on the user's own wardrobe below. Keep replies under 150 words, friendly, no markdown headings; short bullet points are fine. When suggesting outfits, use ONLY the item ids below (max 3 outfits). If the wardrobe lacks something, say what to add.
Preferences: occasion=${prefs.occasion || 'any'}, season=${prefs.season || 'any'}, favorite colors=${prefs.colors || 'any'}, style notes=${prefs.style || 'none'}.

${wardrobeContext(items, hair)}

Reply with JSON only: {"reply": "your advice text", "outfits": [{"title": "...", "itemIds": ["..."], "hairstyleId": "..." or null, "why": "..."}]}`,
          },
          ...body.messages,
        ]);
        const parsed = z
          .object({ reply: z.string().catch(''), outfits: z.array(OutfitPick).catch([]) })
          .safeParse(extractJson(reply));
        const valid = new Set(items.map((i) => i.id));
        const hairIds = new Set(hair.map((h) => h.id));
        if (!parsed.success) return { reply: reply.trim() || 'Sorry, I lost my train of thought. Ask me again?', outfits: [] };
        const outfits = parsed.data.outfits
          .map((o) => ({
            title: o.title,
            why: o.why ?? '',
            itemIds: o.itemIds.filter((id) => valid.has(id)),
            hairstyleId: o.hairstyleId && hairIds.has(o.hairstyleId) ? o.hairstyleId : null,
          }))
          .filter((o) => o.itemIds.length > 0);
        return { reply: parsed.data.reply || reply.trim(), outfits };
      });
    }),
  );
}
