import type { Application, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { drainDeletions } from './deletions.js';
import { copyImage, deleteImages, deleteUserImages, getImage, headImage, imageUrl, MAX_UPLOAD_BYTES, objectKey, uploadUrl } from './storage.js';
import {
  AiError,
  complete,
  CONTEXT_SYSTEM,
  EVAL_SYSTEM,
  EXTRACT_SYSTEM,
  MNEMONIC_SYSTEM,
  extractJson,
  streamComplete,
  uiLangName,
  type ChatMessage,
  type ContentPart,
} from './ai.js';

const toRating = (n: number): Rating => (n <= 1 ? 1 : n === 2 ? 2 : n === 3 ? 3 : 4);
import { CardRow, ModuleRow, WordRow, num, one, rows, type CardRowT, type QueryFn, type WordRowT } from './db.js';
import { DAY, isSemanticCorrect, masteryLevel, ratingFor, retrievability, schedule, type Rating, type Verdict } from './fsrs.js';

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function userOf(req: Request): string {
  const id = req.res?.locals.userId as string | undefined;
  if (!id) throw new HttpError(401, 'Not signed in');
  return id;
}

const hostnameOf = (value: string | undefined): string | null => {
  if (!value) return null;
  try {
    return new URL(value.includes('://') ? value : `http://${value.split(',')[0]?.trim() ?? ''}`).hostname;
  } catch {
    return null;
  }
};

function originGuard(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.header('origin');
  if (!origin) return next();
  const expected = hostnameOf(req.header('x-forwarded-host')) ?? hostnameOf(req.header('host'));
  if (!expected || hostnameOf(origin) !== expected) {
    res.status(403).json({ error: 'Request origin not allowed' });
    return;
  }
  next();
}

type Handler = (req: Request, res: Response) => Promise<void>;
const h =
  (fn: Handler) =>
  (req: Request, res: Response): void => {
    fn(req, res).catch((err: unknown) => {
      if (err instanceof HttpError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      if (err instanceof AiError) {
        console.error('AI error:', err.message);
        if (!res.headersSent) res.status(err.status === 401 || err.status === 403 ? err.status : 502).json({ error: err.message });
        return;
      }
      if (err instanceof z.ZodError) {
        console.error('Validation error:', err.message);
        if (!res.headersSent) res.status(400).json({ error: 'Invalid request' });
        return;
      }
      console.error('Server error:', err);
      if (!res.headersSent) res.status(500).json({ error: 'Something went wrong' });
    });
  };

function body<T>(schema: z.ZodType<T>, req: Request): T {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid request');
  return parsed.data;
}

const Uuid = z.string().uuid();
const param = (req: Request, name: string): string => {
  const parsed = Uuid.safeParse(req.params[name]);
  if (!parsed.success) throw new HttpError(400, 'Invalid id');
  return parsed.data;
};

// ---------- Preferences ----------

const PrefsSchema = z.object({
  uiLang: z.enum(['en', 'nl', 'de']).default('en'),
  sessionSize: z.number().int().min(5).max(60).default(20),
  newPerSession: z.number().int().min(0).max(30).default(8),
  retention: z.number().min(0.75).max(0.97).default(0.9),
  style: z.enum(['mixed', 'typed', 'flashcards']).default('mixed'),
  autoSpeak: z.boolean().default(false),
  strictAccents: z.boolean().default(true),
});
type Prefs = z.infer<typeof PrefsSchema>;

async function loadPrefs(query: QueryFn, user: string): Promise<Prefs> {
  const row = await one(query, z.object({ data: z.unknown() }), 'SELECT data FROM lexi.prefs WHERE user_id = $1', [user]);
  const parsed = PrefsSchema.safeParse(row?.data ?? {});
  return parsed.success ? parsed.data : PrefsSchema.parse({});
}

// ---------- Card helpers ----------

const CardWordRow = CardRow.extend({
  module_id: z.string(),
  term: z.string(),
  translation: z.string(),
  grammar: z.string().nullable(),
  pos: z.string().nullable(),
  gender: z.string().nullable(),
  example: z.string().nullable(),
  position: num,
  context: z.unknown().nullable(),
  mnemonic: z.unknown().nullable(),
  module_name: z.string(),
  source_lang: z.string(),
  target_lang: z.string(),
  exam_date: z.string().nullable(),
  wrong_recent: num,
  last_verdict: z.string().nullable(),
});
type CardWord = z.infer<typeof CardWordRow>;

const CARD_WORD_SQL = `
SELECT c.id, c.word_id, c.direction, c.stability, c.difficulty, c.reps, c.lapses, c.last_review, c.due,
       w.module_id, w.term, w.translation, w.grammar, w.pos, w.gender, w.example, w.position, w.context, w.mnemonic,
       m.name AS module_name, m.source_lang, m.target_lang, m.exam_date::text AS exam_date,
       COALESCE(r.wrong_recent, 0) AS wrong_recent, r.last_verdict
FROM lexi.cards c
JOIN lexi.words w ON w.id = c.word_id
JOIN lexi.modules m ON m.id = w.module_id
LEFT JOIN LATERAL (
  SELECT COUNT(*) FILTER (WHERE NOT rv.semantic_ok OR NOT rv.exact_ok) AS wrong_recent,
         (ARRAY_AGG(rv.verdict ORDER BY rv.created_at DESC))[1] AS last_verdict
  FROM (SELECT * FROM lexi.reviews WHERE card_id = c.id ORDER BY created_at DESC LIMIT 6) rv
) r ON TRUE
WHERE c.user_id = $1 AND ($2::uuid[] IS NULL OR w.module_id = ANY($2::uuid[]))
`;

async function loadCards(query: QueryFn, user: string, moduleIds: string[] | null): Promise<CardWord[]> {
  return rows(query, CardWordRow, CARD_WORD_SQL, [user, moduleIds]);
}

const daysBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / DAY;
const examDateOf = (s: string | null): Date | null => (s ? new Date(`${s}T08:00:00`) : null);

function currentR(c: { reps: number; stability: number; last_review: Date | null }, at: Date): number {
  if (c.reps === 0 || !c.last_review) return 0;
  return retrievability(daysBetween(c.last_review, at), c.stability);
}

const ContextSchema = z.object({ sentence: z.string(), answer: z.string(), hint: z.string() });

const Mnemonics = z.record(z.string(), z.string());

function toItem(c: CardWord, exercise: 'typed' | 'flashcard' | 'context' | 'intro') {
  const recognize = c.direction === 'recognize';
  const ctx = ContextSchema.safeParse(c.context);
  return {
    cardId: c.id,
    wordId: c.word_id,
    moduleId: c.module_id,
    moduleName: c.module_name,
    direction: c.direction,
    exercise: exercise === 'context' && !ctx.success ? 'typed' : exercise,
    prompt: recognize ? c.term : c.translation,
    expected: recognize ? c.translation : c.term,
    promptLang: recognize ? c.source_lang : c.target_lang,
    answerLang: recognize ? c.target_lang : c.source_lang,
    sourceLang: c.source_lang,
    term: c.term,
    translation: c.translation,
    grammar: c.grammar,
    pos: c.pos,
    gender: c.gender,
    example: c.example,
    reps: c.reps,
    mastery: masteryLevel(c.stability, c.reps),
    context: exercise === 'context' && ctx.success ? ctx.data : null,
    mnemonics: Mnemonics.catch({}).parse(c.mnemonic ?? {}),
  };
}
type Item = ReturnType<typeof toItem>;

/** Round-robin across modules and keeps the two directions of one word apart. */
function interleave<T extends { wordId: string; moduleId: string }>(items: T[]): T[] {
  const byModule = new Map<string, T[]>();
  for (const it of items) {
    const list = byModule.get(it.moduleId) ?? [];
    list.push(it);
    byModule.set(it.moduleId, list);
  }
  const queues = [...byModule.values()];
  const merged: T[] = [];
  while (queues.some((q) => q.length)) {
    for (const q of queues) {
      const next = q.shift();
      if (next) merged.push(next);
    }
  }
  // Push same-word neighbours apart.
  for (let i = 1; i < merged.length; i++) {
    const cur = merged[i];
    const prev = merged[i - 1];
    if (cur && prev && cur.wordId === prev.wordId) {
      const j = merged.findIndex((x, k) => k > i && x.wordId !== cur.wordId);
      if (j > 0) {
        const swap = merged[j];
        if (swap) {
          merged[j] = cur;
          merged[i] = swap;
        }
      }
    }
  }
  return merged;
}

function priority(c: CardWord, now: Date): number {
  const r = currentR(c, now);
  let p = 1 - r;
  p += Math.min(c.lapses, 5) * 0.08 + c.wrong_recent * 0.06;
  if (c.last_verdict && c.last_verdict !== 'correct') p += 0.15;
  const exam = examDateOf(c.exam_date);
  if (exam) {
    const d = daysBetween(now, exam);
    if (d >= 0 && d <= 21) p += 0.6 * (1 - d / 21);
  }
  return p;
}

const SessionQuery = z.object({
  scope: z.enum(['due', 'all', 'weak', 'exam', 'test']).default('due'),
  modules: z.string().optional(),
  style: z.enum(['mixed', 'typed', 'flashcards']).optional(),
  size: z.coerce.number().int().min(5).max(100).optional(),
  dir: z.enum(['both', 'recognize', 'produce']).default('both'),
});

function buildSession(allCards: CardWord[], prefs: Prefs, q: z.infer<typeof SessionQuery>, now: Date): Item[] {
  const size = q.size ?? prefs.sessionSize;
  const style = q.style ?? prefs.style;
  const recognizeReps = new Map<string, number>();
  for (const c of allCards) if (c.direction === 'recognize') recognizeReps.set(c.word_id, c.reps);
  // A chosen direction limits the session to that side of each word.
  const cards = q.dir === 'both' ? allCards : allCards.filter((c) => c.direction === q.dir);
  const unseen = (c: CardWord) => c.direction === 'recognize' || (recognizeReps.get(c.word_id) ?? 0) === 0;

  const exerciseFor = (c: CardWord): 'typed' | 'flashcard' | 'context' => {
    if (style === 'flashcards') return 'flashcard';
    if (style === 'mixed' && c.direction === 'produce' && c.stability >= 3 && c.context && Math.random() < 0.45) return 'context';
    return 'typed';
  };

  if (q.scope === 'test') {
    const shuffled = [...cards].sort(() => Math.random() - 0.5);
    const seen = new Set<string>();
    const picked: CardWord[] = [];
    for (const c of shuffled) {
      if (seen.has(c.word_id)) continue;
      seen.add(c.word_id);
      picked.push(c);
      if (picked.length >= size) break;
    }
    return picked.map((c) => toItem(c, 'typed'));
  }

  let pool: CardWord[];
  if (q.scope === 'weak') {
    pool = cards
      .filter((c) => c.reps > 0 && (c.lapses > 0 || c.wrong_recent > 0 || currentR(c, now) < 0.8 || c.difficulty > 7))
      .sort((a, b) => priority(b, now) - priority(a, now));
  } else if (q.scope === 'exam') {
    pool = cards
      .filter((c) => c.exam_date && daysBetween(now, examDateOf(c.exam_date) ?? now) >= -1)
      .map((c) => ({ c, r: c.reps ? retrievability(daysBetween(c.last_review ?? now, examDateOf(c.exam_date) ?? now), c.stability) : -1 }))
      .sort((a, b) => a.r - b.r)
      .map((x) => x.c);
  } else if (q.scope === 'all') {
    pool = [...cards].sort((a, b) => priority(b, now) - priority(a, now));
  } else {
    pool = cards.filter((c) => c.reps > 0 && c.due <= now).sort((a, b) => priority(b, now) - priority(a, now));
  }

  const items: Item[] = [];
  for (const c of pool) {
    if (items.length >= size) break;
    if (c.reps === 0) continue;
    items.push(toItem(c, exerciseFor(c)));
  }

  // New words: in "both", recognition comes first and production once recognition has been seen.
  // When the learner picks meaning → word only, new words start there directly.
  const room = Math.max(0, size - items.length);
  const newLimit = Math.min(room, q.scope === 'weak' ? 0 : q.scope === 'due' ? prefs.newPerSession : room);
  if (newLimit > 0) {
    const fresh = cards
      .filter((c) => c.reps === 0 && (q.dir === 'produce' || c.direction === 'recognize' || (recognizeReps.get(c.word_id) ?? 0) > 0))
      .sort((a, b) => {
        const ea = examDateOf(a.exam_date)?.getTime() ?? Infinity;
        const eb = examDateOf(b.exam_date)?.getTime() ?? Infinity;
        if (ea !== eb) return ea - eb;
        if (a.direction !== b.direction) return a.direction === 'produce' ? -1 : 1;
        return a.position - b.position;
      });
    for (const c of fresh.slice(0, newLimit)) {
      items.push(toItem(c, unseen(c) && style !== 'flashcards' ? 'intro' : exerciseFor(c)));
    }
  }
  return interleave(items);
}

// ---------- Stats ----------

interface ModuleStats {
  words: number;
  due: number;
  fresh: number;
  mastery: number;
  readiness: number | null;
}

function moduleStats(cards: CardWord[], now: Date): Map<string, ModuleStats> {
  const acc = new Map<string, { words: Set<string>; due: number; fresh: number; lvl: number; n: number; ready: number }>();
  for (const c of cards) {
    const a = acc.get(c.module_id) ?? { words: new Set<string>(), due: 0, fresh: 0, lvl: 0, n: 0, ready: 0 };
    a.words.add(c.word_id);
    if (c.reps === 0) a.fresh += 1;
    else if (c.due <= now) a.due += 1;
    a.lvl += masteryLevel(c.stability, c.reps) / 4;
    a.n += 1;
    const exam = examDateOf(c.exam_date);
    if (exam && c.reps > 0 && c.last_review) a.ready += retrievability(daysBetween(c.last_review, exam > now ? exam : now), c.stability);
    acc.set(c.module_id, a);
  }
  const out = new Map<string, ModuleStats>();
  for (const [id, a] of acc) {
    const hasExam = cards.some((c) => c.module_id === id && c.exam_date);
    out.set(id, {
      words: a.words.size,
      due: a.due,
      fresh: a.fresh,
      mastery: a.n ? a.lvl / a.n : 0,
      readiness: hasExam && a.n ? a.ready / a.n : null,
    });
  }
  return out;
}

// ---------- Routes ----------

const Mime = z.enum(['image/jpeg', 'image/png', 'image/webp']);
const UploadRow = z.object({ object_key: z.string(), mime: Mime, size: z.coerce.number() });

const EntrySchema = z.object({
  term: z.string().trim().min(1).max(300),
  translation: z.string().trim().min(1).max(500),
  grammar: z.string().trim().max(300).nullish(),
  pos: z.string().trim().max(40).nullish(),
  gender: z.string().trim().max(10).nullish(),
  example: z.string().trim().max(600).nullish(),
});

const LangCode = z.string().trim().min(2).max(12);
const DateStr = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .nullable();

export function registerRoutes(app: Application, query: QueryFn): void {
  app.use('/api', originGuard);
  app.use('/api', (req, res, next) => {
    const user = userOf(req);
    query('DELETE FROM lexi.uploads WHERE user_id=$1 AND expires_at < NOW()', [user])
      .then(() => query(`WITH expired AS (DELETE FROM lexi.object_pending WHERE user_id=$1 AND expires_at < NOW() RETURNING user_id, object_key)
        INSERT INTO lexi.object_deletions(user_id, object_key) SELECT user_id, object_key FROM expired ON CONFLICT DO NOTHING`, [user]))
      .then(() => drainDeletions(query, user))
      .then(() => next(), () => res.status(503).json({ error: 'Image cleanup unavailable' }));
  });

  app.delete('/api/data', h(async (req, res) => {
    const user = userOf(req);
    // Cascades queue image keys in the same transaction as the row deletion.
    for (const table of ['modules', 'reviews', 'cards', 'words', 'uploads', 'prefs']) {
      await query(`DELETE FROM lexi.${table} WHERE user_id=$1`, [user]);
    }
    await drainDeletions(query, user);
    await deleteUserImages(user);
    await query('DELETE FROM lexi.object_pending WHERE user_id=$1', [user]);
    res.status(204).end();
  }));

  async function trackCopy(user: string, key: string) {
    await query("INSERT INTO lexi.object_pending(user_id,object_key,expires_at) VALUES ($1,$2,NOW()+INTERVAL '15 minutes')", [user,key]);
  }
  async function discardCopy(user: string, key: string) {
    try {
      await deleteImages(user, [key]);
      await query('DELETE FROM lexi.object_pending WHERE user_id=$1 AND object_key=$2', [user,key]);
    } catch { /* Retain the pending row for a later retry. */ }
  }

  async function uploadFor(user: string, id: string) {
    const row = await one(query, UploadRow, 'SELECT object_key, mime, size FROM lexi.uploads WHERE id=$1 AND user_id=$2 AND confirmed AND expires_at > NOW()', [id, user]);
    if (!row) throw new HttpError(404, 'Upload not found');
    return row;
  }
  app.post('/api/uploads', h(async (req, res) => {
    const user = userOf(req);
    const input = body(z.object({ mime: Mime, size: z.number().int().min(1).max(MAX_UPLOAD_BYTES) }), req);
    await query('DELETE FROM lexi.uploads WHERE user_id=$1 AND expires_at < NOW()', [user]);
    await drainDeletions(query, user);
    const id = randomUUID();
    const key = objectKey(user, 'uploads', input.mime);
    const url = await uploadUrl(user, key, input.mime, input.size);
    await query("INSERT INTO lexi.uploads(id,user_id,object_key,mime,size,expires_at) VALUES ($1,$2,$3,$4,$5,NOW()+INTERVAL '30 minutes')", [id, user, key, input.mime, input.size]);
    res.status(201).json({ id, url });
  }));
  app.post('/api/uploads/:id/confirm', h(async (req, res) => {
    const user = userOf(req); const id = param(req, 'id');
    const row = await one(query, UploadRow, 'SELECT object_key,mime,size FROM lexi.uploads WHERE id=$1 AND user_id=$2 AND NOT confirmed AND expires_at > NOW()', [id,user]);
    if (!row) throw new HttpError(404, 'Upload not found');
    const head = await headImage(user, row.object_key).catch(() => null);
    if (!head || head.ContentLength !== row.size || head.ContentType !== row.mime) throw new HttpError(400, 'Upload size or type mismatch');
    const key = objectKey(user, 'pages', row.mime);
    await trackCopy(user, key);
    try {
      await copyImage(user, row.object_key, key);
      const copied = await headImage(user, key);
      if (copied.ContentLength !== row.size || copied.ContentType !== row.mime) throw new HttpError(400, 'Upload changed during confirmation');
      const updated = await query(`WITH confirmed AS (
        UPDATE lexi.uploads SET object_key=$3,confirmed=true WHERE id=$1 AND user_id=$2 AND NOT confirmed AND expires_at > NOW() RETURNING id
      ), untrack AS (
        DELETE FROM lexi.object_pending WHERE user_id=$2 AND object_key=$3 AND EXISTS (SELECT 1 FROM confirmed)
      ) SELECT id FROM confirmed`, [id,user,key]);
      if (!updated.rows.length) throw new HttpError(409, 'Upload already confirmed');
    } catch (error) { await discardCopy(user, key); throw error; }
    res.json({ ok: true });
  }));

  async function insertWords(user: string, moduleId: string, entries: z.infer<typeof EntrySchema>[], startPos: number) {
    if (!entries.length) return;
    const ids = await rows(
      query,
      z.object({ id: z.string() }),
      `INSERT INTO lexi.words (module_id, user_id, term, translation, grammar, pos, gender, example, position)
       SELECT $1, $2, t, tr, g, p, ge, ex, pos
       FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::int[]) AS x(t, tr, g, p, ge, ex, pos)
       RETURNING id`,
      [
        moduleId,
        user,
        entries.map((e) => e.term),
        entries.map((e) => e.translation),
        entries.map((e) => e.grammar || null),
        entries.map((e) => e.pos || null),
        entries.map((e) => e.gender || null),
        entries.map((e) => e.example || null),
        entries.map((_, i) => startPos + i),
      ],
    );
    await query(
      `INSERT INTO lexi.cards (word_id, user_id, direction)
       SELECT w, $2, d FROM unnest($1::uuid[]) AS w CROSS JOIN (VALUES ('recognize'), ('produce')) AS v(d)`,
      [ids.map((r) => r.id), user],
    );
  }

  async function ownModule(user: string, id: string) {
    const m = await one(
      query,
      ModuleRow,
      'SELECT id, name, source_lang, target_lang, exam_date::text AS exam_date, created_at FROM lexi.modules WHERE id = $1 AND user_id = $2',
      [id, user],
    );
    if (!m) throw new HttpError(404, 'Module not found');
    return m;
  }

  app.get(
    '/api/me',
    h(async (req, res) => {
      const user = userOf(req);
      const prefs = await loadPrefs(query, user);
      res.json({ user, prefs });
    }),
  );

  app.put(
    '/api/prefs',
    h(async (req, res) => {
      const user = userOf(req);
      const current = await loadPrefs(query, user);
      const patch = body(PrefsSchema.partial(), req);
      const next = PrefsSchema.parse({ ...current, ...patch });
      await query(
        `INSERT INTO lexi.prefs (user_id, data, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [user, JSON.stringify(next)],
      );
      res.json(next);
    }),
  );

  app.get(
    '/api/modules',
    h(async (req, res) => {
      const user = userOf(req);
      const now = new Date();
      const [mods, cards, images] = await Promise.all([
        rows(
          query,
          ModuleRow,
          'SELECT id, name, source_lang, target_lang, exam_date::text AS exam_date, created_at FROM lexi.modules WHERE user_id = $1 ORDER BY created_at DESC',
          [user],
        ),
        loadCards(query, user, null),
        rows(
          query,
          z.object({ module_id: z.string(), n: num, first_id: z.string().nullable() }),
          `SELECT module_id, COUNT(*) AS n, (ARRAY_AGG(id ORDER BY position))[1]::text AS first_id
           FROM lexi.module_images WHERE user_id = $1 GROUP BY module_id`,
          [user],
        ),
      ]);
      const stats = moduleStats(cards, now);
      const imgs = new Map(images.map((i) => [i.module_id, i]));
      res.json(
        mods.map((m) => {
          const s = stats.get(m.id);
          return {
            id: m.id,
            name: m.name,
            sourceLang: m.source_lang,
            targetLang: m.target_lang,
            examDate: m.exam_date,
            words: s?.words ?? 0,
            due: s?.due ?? 0,
            fresh: s?.fresh ?? 0,
            mastery: s?.mastery ?? 0,
            readiness: s?.readiness ?? null,
            imageCount: imgs.get(m.id)?.n ?? 0,
            coverImageId: imgs.get(m.id)?.first_id ?? null,
          };
        }),
      );
    }),
  );

  app.post(
    '/api/modules',
    h(async (req, res) => {
      const user = userOf(req);
      const input = body(
        z.object({
          name: z.string().trim().min(1).max(120),
          sourceLang: LangCode,
          targetLang: LangCode,
          examDate: DateStr.optional(),
          entries: z.array(EntrySchema).max(1000),
        }),
        req,
      );
      const m = await one(
        query,
        z.object({ id: z.string() }),
        'INSERT INTO lexi.modules (user_id, name, source_lang, target_lang, exam_date) VALUES ($1, $2, $3, $4, $5) RETURNING id',
        [user, input.name, input.sourceLang, input.targetLang, input.examDate ?? null],
      );
      if (!m) throw new Error('module insert failed');
      await insertWords(user, m.id, input.entries, 0);
      res.status(201).json({ id: m.id });
    }),
  );

  app.get(
    '/api/modules/:id',
    h(async (req, res) => {
      const user = userOf(req);
      const id = param(req, 'id');
      const m = await ownModule(user, id);
      const now = new Date();
      const [words, cards, images, acc] = await Promise.all([
        rows(query, WordRow, 'SELECT id, module_id, term, translation, grammar, pos, gender, example, position FROM lexi.words WHERE module_id = $1 AND user_id = $2 ORDER BY position, created_at', [id, user]),
        loadCards(query, user, [id]),
        rows(query, z.object({ id: z.string() }), 'SELECT id FROM lexi.module_images WHERE module_id = $1 AND user_id = $2 ORDER BY position, created_at', [id, user]),
        rows(
          query,
          z.object({ word_id: z.string(), attempts: num, ok: num, exact: num }),
          `SELECT c.word_id, COUNT(r.id) AS attempts, COUNT(r.id) FILTER (WHERE r.semantic_ok) AS ok, COUNT(r.id) FILTER (WHERE r.exact_ok) AS exact
           FROM lexi.cards c JOIN lexi.reviews r ON r.card_id = c.id JOIN lexi.words w ON w.id = c.word_id
           WHERE w.module_id = $1 AND c.user_id = $2 AND r.mode <> 'flashcard' GROUP BY c.word_id`,
          [id, user],
        ),
      ]);
      const byWord = new Map<string, CardWord[]>();
      for (const c of cards) byWord.set(c.word_id, [...(byWord.get(c.word_id) ?? []), c]);
      const accMap = new Map(acc.map((a) => [a.word_id, a]));
      const stats = moduleStats(cards, now).get(id);
      res.json({
        id: m.id,
        name: m.name,
        sourceLang: m.source_lang,
        targetLang: m.target_lang,
        examDate: m.exam_date,
        mastery: stats?.mastery ?? 0,
        readiness: stats?.readiness ?? null,
        due: stats?.due ?? 0,
        images: images.map((i) => i.id),
        words: words.map((w: WordRowT) => {
          const cs = byWord.get(w.id) ?? [];
          const rec = cs.find((c) => c.direction === 'recognize');
          const pro = cs.find((c) => c.direction === 'produce');
          const a = accMap.get(w.id);
          return {
            id: w.id,
            term: w.term,
            translation: w.translation,
            grammar: w.grammar,
            pos: w.pos,
            gender: w.gender,
            example: w.example,
            recognize: rec ? masteryLevel(rec.stability, rec.reps) : 0,
            produce: pro ? masteryLevel(pro.stability, pro.reps) : 0,
            attempts: a?.attempts ?? 0,
            accuracy: a && a.attempts ? a.ok / a.attempts : null,
            textbookAccuracy: a && a.attempts ? a.exact / a.attempts : null,
          };
        }),
      });
    }),
  );

  app.patch(
    '/api/modules/:id',
    h(async (req, res) => {
      const user = userOf(req);
      const id = param(req, 'id');
      await ownModule(user, id);
      const p = body(
        z.object({ name: z.string().trim().min(1).max(120).optional(), examDate: DateStr.optional(), sourceLang: LangCode.optional(), targetLang: LangCode.optional() }),
        req,
      );
      await query(
        `UPDATE lexi.modules SET name = COALESCE($3, name), source_lang = COALESCE($4, source_lang), target_lang = COALESCE($5, target_lang),
           exam_date = CASE WHEN $6 THEN $7::date ELSE exam_date END
         WHERE id = $1 AND user_id = $2`,
        [id, user, p.name ?? null, p.sourceLang ?? null, p.targetLang ?? null, p.examDate !== undefined, p.examDate ?? null],
      );
      res.json({ ok: true });
    }),
  );

  app.delete(
    '/api/modules/:id',
    h(async (req, res) => {
      const user = userOf(req);
      const id = param(req, 'id');
      await query('DELETE FROM lexi.modules WHERE id = $1 AND user_id = $2', [id, user]);
      res.status(204).end();
    }),
  );

  app.post(
    '/api/modules/:id/words',
    h(async (req, res) => {
      const user = userOf(req);
      const id = param(req, 'id');
      await ownModule(user, id);
      const input = body(z.object({ entries: z.array(EntrySchema).min(1).max(1000) }), req);
      const max = await one(query, z.object({ p: num }), 'SELECT COALESCE(MAX(position), -1) AS p FROM lexi.words WHERE module_id = $1', [id]);
      await insertWords(user, id, input.entries, (max?.p ?? -1) + 1);
      res.status(201).json({ ok: true });
    }),
  );

  app.patch(
    '/api/words/:id',
    h(async (req, res) => {
      const user = userOf(req);
      const id = param(req, 'id');
      const p = body(EntrySchema.partial(), req);
      await query(
        `UPDATE lexi.words SET term = COALESCE($3, term), translation = COALESCE($4, translation),
           grammar = CASE WHEN $5 THEN $6 ELSE grammar END, example = CASE WHEN $7 THEN $8 ELSE example END,
           gender = CASE WHEN $9 THEN $10 ELSE gender END, context = NULL, mnemonic = NULL
         WHERE id = $1 AND user_id = $2`,
        [id, user, p.term ?? null, p.translation ?? null, p.grammar !== undefined, p.grammar || null, p.example !== undefined, p.example || null, p.gender !== undefined, p.gender || null],
      );
      res.json({ ok: true });
    }),
  );

  // A memory trick for one word, in the app's language; kept so it shows again next time.
  app.post(
    '/api/words/:id/mnemonic',
    h(async (req, res) => {
      const user = userOf(req);
      const id = param(req, 'id');
      const input = body(z.object({ uiLang: z.enum(['en', 'nl', 'de']), again: z.boolean().default(false) }), req);
      const w = await one(
        query,
        z.object({ term: z.string(), translation: z.string(), grammar: z.string().nullable(), source_lang: z.string(), target_lang: z.string(), mnemonic: z.unknown().nullable() }),
        `SELECT w.term, w.translation, w.grammar, m.source_lang, m.target_lang, w.mnemonic
         FROM lexi.words w JOIN lexi.modules m ON m.id = w.module_id WHERE w.id = $1 AND w.user_id = $2`,
        [id, user],
      );
      if (!w) throw new HttpError(404, 'Word not found');
      const saved = Mnemonics.catch({}).parse(w.mnemonic ?? {});
      const existing = saved[input.uiLang];
      if (existing && !input.again) {
        res.json({ mnemonic: existing });
        return;
      }
      const prompt = [
        `Learned word (${w.source_lang}): ${w.term}`,
        `Meaning (${w.target_lang}): ${w.translation}`,
        w.grammar ? `Grammar: ${w.grammar}` : '',
        existing ? `Write a different one than: ${existing}` : '',
      ]
        .filter(Boolean)
        .join('\n');
      const text = await complete(
        req,
        [
          { role: 'system', content: MNEMONIC_SYSTEM.replace(/\{UI_LANG\}/g, uiLangName(input.uiLang)) },
          { role: 'user', content: prompt },
        ],
        // The main model: memory tricks need creativity, and they're only made on request.
        1500,
      );
      const parsed = z.object({ mnemonic: z.string().min(1).max(600) }).safeParse(extractJson(text));
      if (!parsed.success) throw new AiError('Unexpected AI response', 502);
      await query(`UPDATE lexi.words SET mnemonic = COALESCE(mnemonic, '{}'::jsonb) || jsonb_build_object($3::text, $4::text) WHERE id = $1 AND user_id = $2`, [
        id,
        user,
        input.uiLang,
        parsed.data.mnemonic,
      ]);
      res.json({ mnemonic: parsed.data.mnemonic });
    }),
  );

  app.delete(
    '/api/words/:id',
    h(async (req, res) => {
      const user = userOf(req);
      const id = param(req, 'id');
      await query('DELETE FROM lexi.words WHERE id = $1 AND user_id = $2', [id, user]);
      res.status(204).end();
    }),
  );

  app.post('/api/modules/:id/images', h(async (req, res) => {
    const user = userOf(req); const id = param(req, 'id');
    await ownModule(user, id);
    const input = body(z.object({ uploadId: Uuid, position: z.number().int().min(0).max(100) }), req);
    const upload = await uploadFor(user, input.uploadId);
    const key = objectKey(user, 'pages', upload.mime);
    await trackCopy(user, key);
    try {
      await copyImage(user, upload.object_key, key);
      const head = await headImage(user, key);
      if (head.ContentLength !== upload.size || head.ContentType !== upload.mime) throw new HttpError(400, 'Image copy mismatch');
      const row = await one(query, z.object({ id: z.string() }),
        `WITH inserted AS (
          INSERT INTO lexi.module_images(module_id,user_id,mime,object_key,image_size,position)
          SELECT id,$2,$3,$4,$5,$6 FROM lexi.modules WHERE id=$1 AND user_id=$2 RETURNING id
        ), untrack AS (
          DELETE FROM lexi.object_pending WHERE user_id=$2 AND object_key=$4 AND EXISTS (SELECT 1 FROM inserted)
        ) SELECT id FROM inserted`,
        [id,user,upload.mime,key,upload.size,input.position]);
      if (!row) throw new HttpError(404, 'Module not found');
      res.status(201).json({ id: row.id });
    } catch (error) { await discardCopy(user, key); throw error; }
  }));
  app.get('/api/images/:id', h(async (req, res) => {
    const user = userOf(req);
    const row = await one(query, z.object({ object_key: z.string(), mime: Mime }), 'SELECT object_key,mime FROM lexi.module_images WHERE id=$1 AND user_id=$2', [param(req, 'id'),user]);
    if (!row) throw new HttpError(404, 'Image not found');
    res.set('Cache-Control', 'private, no-store').redirect(302, await imageUrl(user, row.object_key, row.mime));
  }));
  app.delete('/api/images/:id', h(async (req, res) => {
    const user = userOf(req);
    await query('DELETE FROM lexi.module_images WHERE id=$1 AND user_id=$2', [param(req, 'id'),user]);
    await drainDeletions(query, user);
    res.status(204).end();
  }));

  // ----- AI extraction (streamed so long pages don't hit proxy timeouts) -----
  const ExtractResult = z.object({
    sourceLang: z.string().nullish(),
    targetLang: z.string().nullish(),
    title: z.string().nullish(),
    entries: z.array(
      z.object({
        term: z.string(),
        translation: z.string(),
        grammar: z.string().nullish(),
        pos: z.string().nullish(),
        gender: z.string().nullish(),
        example: z.string().nullish(),
      }),
    ),
  });

  app.post(
    '/api/extract',
    h(async (req, res) => {
      const user = userOf(req);
      const input = body(
        z.object({ images: z.array(Uuid).min(1).max(8), sourceLang: LangCode.nullish(), targetLang: LangCode.nullish() }),
        req,
      );
      const hint = [
        input.sourceLang ? `The learned language is "${input.sourceLang}".` : 'Detect the learned language.',
        input.targetLang ? `The meaning language is "${input.targetLang}".` : 'Detect the meaning language.',
        `There are ${input.images.length} image(s), in page order.`,
      ].join(' ');
      const images = await Promise.all(input.images.map(async (id) => {
        const upload = await uploadFor(user, id);
        const bytes = await getImage(user, upload.object_key);
        if (bytes.length !== upload.size || bytes.length > MAX_UPLOAD_BYTES) throw new HttpError(400, 'Invalid image size');
        return `data:${upload.mime};base64,${bytes.toString('base64')}`;
      }));
      const messages: ChatMessage[] = [
        { role: 'system', content: EXTRACT_SYSTEM },
        {
          role: 'user',
          content: [{ type: 'text', text: hint }, ...images.map((url): ContentPart => ({ type: 'image_url', image_url: { url } }))],
        },
      ];
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.setHeader('Cache-Control', 'no-cache');
      res.flushHeaders();
      const send = (obj: unknown) => res.write(`${JSON.stringify(obj)}\n`);
      let count = 0;
      try {
        const text = await streamComplete(req, messages, 16000, (delta) => {
          const n = (delta.match(/"term"/g) ?? []).length;
          if (n) {
            count += n;
            send({ type: 'progress', entries: count });
          }
        });
        const parsed = ExtractResult.safeParse(extractJson(text));
        if (!parsed.success) throw new AiError('The AI reply could not be read', 502);
        send({ type: 'result', data: parsed.data });
      } catch (err) {
        console.error('extract failed', err);
        send({ type: 'error', error: err instanceof AiError ? err.message : 'Extraction failed' });
      }
      res.end();
    }),
  );

  // ----- AI evaluation of a typed answer -----
  app.post(
    '/api/evaluate',
    h(async (req, res) => {
      userOf(req);
      const input = body(
        z.object({
          prompt: z.string().max(500),
          expected: z.string().max(500),
          answer: z.string().max(500),
          answerLang: LangCode,
          promptLang: LangCode,
          grammar: z.string().max(300).nullish(),
          uiLang: z.enum(['en', 'nl', 'de']),
          sentence: z.string().max(600).nullish(),
          strictAccents: z.boolean().default(false),
        }),
        req,
      );
      const user = [
        `Prompt shown (${input.promptLang}): ${input.sentence ? `fill the blank in "${input.sentence}"` : input.prompt}`,
        `Textbook answer (${input.answerLang}): ${input.expected}`,
        input.grammar ? `Textbook grammar info: ${input.grammar}` : '',
        `Student answer: ${input.answer}`,
      ]
        .filter(Boolean)
        .join('\n');
      const text = await complete(
        req,
        [
          {
            role: 'system',
            content: EVAL_SYSTEM.replace('{UI_LANG}', uiLangName(input.uiLang)).replace(
              '{ACCENTS}',
              input.strictAccents && input.answerLang !== 'la'
                ? 'accents are required; use "accent" when they are missing or wrong.'
                : 'accents, diacritics and Latin macrons are optional; missing ones still count as "correct", but use "accent" for a clearly wrong accent.',
            ),
          },
          { role: 'user', content: user },
        ],
        200,
        'grader',
      );
      const parsed = z
        .object({ verdict: z.enum(['correct', 'alternative', 'accent', 'spelling', 'grammar', 'partial', 'incorrect']), feedback: z.string().default('') })
        .safeParse(extractJson(text));
      if (!parsed.success) throw new AiError('Unexpected AI response', 502);
      res.json(parsed.data);
    }),
  );

  // ----- Sessions -----
  async function warmContexts(req: Request, user: string, cards: CardWord[]) {
    const need = cards.filter((c) => c.direction === 'produce' && c.reps > 0 && c.stability >= 2 && !c.context).slice(0, 8);
    if (!need.length) return;
    const list = need.map((c) => ({ id: c.word_id, term: c.term, meaning: c.translation, grammar: c.grammar, language: c.source_lang, learnerLanguage: c.target_lang }));
    const text = await complete(req, [{ role: 'system', content: CONTEXT_SYSTEM }, { role: 'user', content: JSON.stringify(list) }], 2000);
    const parsed = z.array(ContextSchema.extend({ id: z.string() })).safeParse(extractJson(text));
    if (!parsed.success) return;
    for (const c of parsed.data) {
      if (!c.sentence.includes('___')) continue;
      await query('UPDATE lexi.words SET context = $3 WHERE id = $1 AND user_id = $2', [c.id, user, JSON.stringify({ sentence: c.sentence, answer: c.answer, hint: c.hint })]);
    }
  }

  app.get(
    '/api/session',
    h(async (req, res) => {
      const user = userOf(req);
      const q = SessionQuery.parse(req.query);
      const moduleIds = q.modules ? z.array(Uuid).parse(q.modules.split(',').filter(Boolean)) : null;
      const [prefs, cards] = await Promise.all([loadPrefs(query, user), loadCards(query, user, moduleIds && moduleIds.length ? moduleIds : null)]);
      const items = buildSession(cards, prefs, q, new Date());
      res.json({ items });
      if (prefs.style === 'mixed') warmContexts(req, user, cards).catch((e: unknown) => console.error('context warmup failed', e));
    }),
  );

  app.get(
    '/api/overview',
    h(async (req, res) => {
      const user = userOf(req);
      const now = new Date();
      const [prefs, cards] = await Promise.all([loadPrefs(query, user), loadCards(query, user, null)]);
      const due = cards.filter((c) => c.reps > 0 && c.due <= now).length;
      const recognizeSeen = new Set(cards.filter((c) => c.direction === 'recognize' && c.reps > 0).map((c) => c.word_id));
      const fresh = cards.filter((c) => c.reps === 0 && (c.direction === 'recognize' || recognizeSeen.has(c.word_id))).length;
      const dueOf = (d: string) => cards.filter((c) => c.direction === d && c.reps > 0 && c.due <= now).length;
      const freshOf = (d: string) => cards.filter((c) => c.direction === d && c.reps === 0).length;
      const stats = moduleStats(cards, now);
      const exams = new Map<string, { moduleId: string; name: string; date: string }>();
      for (const c of cards) {
        const ex = examDateOf(c.exam_date);
        if (c.exam_date && ex && daysBetween(now, ex) >= -1) exams.set(c.module_id, { moduleId: c.module_id, name: c.module_name, date: c.exam_date });
      }
      const nextExam = [...exams.values()].sort((a, b) => a.date.localeCompare(b.date))[0] ?? null;
      const weak = cards.filter((c) => c.reps > 0 && (c.lapses > 0 || c.wrong_recent > 0 || currentR(c, now) < 0.8)).length;
      const dueLater = cards.filter((c) => c.reps > 0 && c.due > now).sort((a, b) => a.due.getTime() - b.due.getTime())[0]?.due ?? null;
      res.json({
        due,
        fresh,
        byDirection: {
          recognize: { due: dueOf('recognize'), fresh: freshOf('recognize') },
          produce: { due: dueOf('produce'), fresh: freshOf('produce') },
        },
        sessionSize: prefs.sessionSize,
        newPerSession: prefs.newPerSession,
        words: new Set(cards.map((c) => c.word_id)).size,
        weak,
        nextDue: dueLater ? dueLater.toISOString() : null,
        nextExam: nextExam ? { ...nextExam, readiness: stats.get(nextExam.moduleId)?.readiness ?? 0 } : null,
      });
    }),
  );

  // ----- Reviews -----
  const ReviewInput = z.object({
    cardId: Uuid,
    verdict: z.enum(['correct', 'alternative', 'accent', 'spelling', 'grammar', 'partial', 'incorrect']),
    answer: z.string().max(500).default(''),
    mode: z.enum(['typed', 'flashcard', 'context', 'test']),
    ms: z.number().int().min(0).max(3_600_000).default(0),
    hinted: z.boolean().default(false),
    selfRating: z.number().int().min(1).max(4).optional(),
  });

  async function cardWithExam(user: string, cardId: string) {
    const c = await one(
      query,
      CardRow.extend({ exam_date: z.string().nullable() }),
      `SELECT c.id, c.word_id, c.direction, c.stability, c.difficulty, c.reps, c.lapses, c.last_review, c.due, m.exam_date::text AS exam_date
       FROM lexi.cards c JOIN lexi.words w ON w.id = c.word_id JOIN lexi.modules m ON m.id = w.module_id
       WHERE c.id = $1 AND c.user_id = $2`,
      [cardId, user],
    );
    if (!c) throw new HttpError(404, 'Card not found');
    return c;
  }

  function apply(c: CardRowT, rating: Rating, now: Date, examDate: string | null, retention: number) {
    return schedule(
      { stability: c.stability, difficulty: c.difficulty, reps: c.reps, lapses: c.lapses, lastReview: c.last_review, due: c.due },
      rating,
      now,
      { retention, examDate: examDateOf(examDate) },
    );
  }

  async function saveCard(user: string, id: string, s: ReturnType<typeof schedule>) {
    await query(
      'UPDATE lexi.cards SET stability = $3, difficulty = $4, reps = $5, lapses = $6, last_review = $7, due = $8 WHERE id = $1 AND user_id = $2',
      [id, user, s.stability, s.difficulty, s.reps, s.lapses, s.lastReview, s.due],
    );
  }

  app.post(
    '/api/reviews',
    h(async (req, res) => {
      const user = userOf(req);
      const r = body(ReviewInput, req);
      const [c, prefs] = await Promise.all([cardWithExam(user, r.cardId), loadPrefs(query, user)]);
      const verdict: Verdict = r.verdict;
      const fast = r.ms > 0 && r.ms < 5000 && c.reps >= 2;
      const rating: Rating = r.mode === 'flashcard' && r.selfRating ? toRating(r.selfRating) : ratingFor(verdict, { fast, hinted: r.hinted });
      const now = new Date();
      const next = apply(c, rating, now, c.exam_date, prefs.retention);
      await saveCard(user, c.id, next);
      const prev = { stability: c.stability, difficulty: c.difficulty, reps: c.reps, lapses: c.lapses, last_review: c.last_review?.toISOString() ?? null, due: c.due.toISOString() };
      const ins = await one(
        query,
        z.object({ id: z.coerce.string() }),
        `INSERT INTO lexi.reviews (card_id, user_id, mode, answer, verdict, rating, semantic_ok, exact_ok, prev)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING id`,
        [c.id, user, r.mode, r.answer, verdict, rating, isSemanticCorrect(verdict), verdict === 'correct', JSON.stringify(prev)],
      );
      res.json({ reviewId: ins?.id, rating, due: next.due.toISOString(), mastery: masteryLevel(next.stability, next.reps) });
    }),
  );

  // ----- Progress -----
  app.get(
    '/api/progress',
    h(async (req, res) => {
      const user = userOf(req);
      const tz = z.coerce.number().int().min(-840).max(840).default(0).parse(req.query.tz);
      const now = new Date();
      const [cards, daily, totals, mistakes] = await Promise.all([
        loadCards(query, user, null),
        rows(
          query,
          z.object({ day: z.string(), n: num, ok: num }),
          `SELECT to_char((created_at - make_interval(mins => $2))::date, 'YYYY-MM-DD') AS day, COUNT(*) AS n, COUNT(*) FILTER (WHERE semantic_ok) AS ok
           FROM lexi.reviews WHERE user_id = $1 AND created_at > NOW() - INTERVAL '120 days' GROUP BY 1 ORDER BY 1`,
          [user, tz],
        ),
        one(
          query,
          z.object({ n: num, ok: num, exact: num, spell: num }),
          `SELECT COUNT(*) AS n, COUNT(*) FILTER (WHERE semantic_ok) AS ok, COUNT(*) FILTER (WHERE exact_ok) AS exact,
                  COUNT(*) FILTER (WHERE verdict IN ('spelling', 'accent')) AS spell
           FROM lexi.reviews WHERE user_id = $1 AND mode <> 'flashcard' AND created_at > NOW() - INTERVAL '30 days'`,
          [user],
        ),
        rows(
          query,
          z.object({ word_id: z.string(), term: z.string(), translation: z.string(), module_name: z.string(), misses: num, last_wrong: z.string().nullable(), kinds: z.array(z.string()) }),
          `SELECT w.id AS word_id, w.term, w.translation, m.name AS module_name, COUNT(*) AS misses,
                  (ARRAY_AGG(r.answer ORDER BY r.created_at DESC))[1] AS last_wrong, ARRAY_AGG(DISTINCT r.verdict) AS kinds
           FROM lexi.reviews r JOIN lexi.cards c ON c.id = r.card_id JOIN lexi.words w ON w.id = c.word_id JOIN lexi.modules m ON m.id = w.module_id
           WHERE r.user_id = $1 AND r.verdict <> 'correct' AND r.created_at > NOW() - INTERVAL '60 days'
           GROUP BY w.id, w.term, w.translation, m.name HAVING COUNT(*) >= 2 ORDER BY misses DESC LIMIT 8`,
          [user],
        ),
      ]);

      // Streak counted in the user's local days.
      const localDay = (d: Date) => new Date(d.getTime() - tz * 60_000).toISOString().slice(0, 10);
      const days = new Set(daily.map((d) => d.day));
      let streak = 0;
      const cursor = new Date(now);
      if (!days.has(localDay(cursor))) cursor.setTime(cursor.getTime() - DAY);
      while (days.has(localDay(cursor))) {
        streak += 1;
        cursor.setTime(cursor.getTime() - DAY);
      }
      const history: { day: string; reviews: number; correct: number }[] = [];
      const byDay = new Map(daily.map((d) => [d.day, d]));
      for (let i = 13; i >= 0; i--) {
        const d = localDay(new Date(now.getTime() - i * DAY));
        const v = byDay.get(d);
        history.push({ day: d, reviews: v?.n ?? 0, correct: v?.ok ?? 0 });
      }

      // Mastery distribution and per language.
      const levels = [0, 0, 0, 0, 0];
      const langs = new Map<string, { sum: number; n: number; words: Set<string> }>();
      for (const c of cards) {
        const lvl = masteryLevel(c.stability, c.reps);
        levels[lvl] = (levels[lvl] ?? 0) + 1;
        const key = `${c.source_lang}>${c.target_lang}`;
        const l = langs.get(key) ?? { sum: 0, n: 0, words: new Set<string>() };
        l.sum += lvl / 4;
        l.n += 1;
        l.words.add(c.word_id);
        langs.set(key, l);
      }
      const endOfDay = new Date(now.getTime() + DAY - ((now.getTime() - tz * 60_000) % DAY));
      const weakList = [...new Map(cards.filter((c) => c.reps > 0).map((c) => [c.word_id, c])).values()]
        .map((c) => {
          const both = cards.filter((x) => x.word_id === c.word_id);
          const score = both.reduce((s, x) => s + (1 - currentR(x, now)) + x.lapses * 0.2 + x.wrong_recent * 0.15, 0);
          return { wordId: c.word_id, term: c.term, translation: c.translation, moduleName: c.module_name, score, mastery: Math.min(...both.map((x) => masteryLevel(x.stability, x.reps))) };
        })
        .filter((x) => x.score > 0.5)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);

      res.json({
        dueNow: cards.filter((c) => c.reps > 0 && c.due <= now).length,
        dueToday: cards.filter((c) => c.reps > 0 && c.due <= endOfDay).length,
        streak,
        reviews30: totals?.n ?? 0,
        retention: totals && totals.n ? totals.ok / totals.n : null,
        textbookAccuracy: totals && totals.n ? totals.exact / totals.n : null,
        spellingAccuracy: totals && totals.ok ? 1 - totals.spell / totals.ok : null,
        levels,
        history,
        languages: [...langs.entries()].map(([k, v]) => {
          const [source, target] = k.split('>');
          return { source, target, words: v.words.size, mastery: v.n ? v.sum / v.n : 0 };
        }),
        weak: weakList,
        mistakes: mistakes.map((m) => ({ wordId: m.word_id, term: m.term, translation: m.translation, moduleName: m.module_name, misses: m.misses, lastWrong: m.last_wrong, kinds: m.kinds })),
      });
    }),
  );
}
