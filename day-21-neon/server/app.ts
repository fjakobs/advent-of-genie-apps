import express, { type Request, type Response } from 'express';
import pg from 'pg';
import { BrowseQuery, KeysQuery, LetterKey, browse, byKeys, detail, overview, related, yearCounts, yearlyCategories, yearlyMentions, type Pg } from './archive.js';
import { seedArchive } from './archiveSeed.js';

/**
 * Santa's Mailroom API on Postgres (Neon). Read-only and public: the archive is public-domain
 * newspaper letters, and nothing is stored per visitor.
 */

const app = express();
app.disable('x-powered-by');
app.get('/health', (_req, res) => {
  res.json({ ok: true });
});

let pool: pg.Pool | undefined;
function getPool(): pg.Pool {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  }
  return pool;
}
const db: Pg = {
  query: async (text, values) => ({ rows: (await getPool().query(text, values)).rows }),
};

/** Loads the snapshot once per instance, under a lock so concurrent cold starts don't race. */
async function initialize(): Promise<void> {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('mailroom-archive-seed'))");
    const result = await seedArchive({ query: async (text, values) => ({ rows: (await client.query(text, values)).rows }) });
    await client.query('COMMIT');
    if (result === 'loaded') console.log('[archive] snapshot loaded');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
let ready: Promise<void> | undefined;
app.use('/api', async (_req, res, next) => {
  try {
    ready ??= initialize().catch((err: unknown) => {
      ready = undefined;
      throw err;
    });
    await ready;
    next();
  } catch (err) {
    console.error('[archive] database initialization failed', err instanceof Error ? err.message.slice(0, 300) : 'unknown');
    res.status(503).json({ error: 'The archive couldn’t be read just now.' });
  }
});

/** Runs an archive read and answers with `{ data }`, or a generic error. */
const answer = (label: string, read: (req: Request) => Promise<unknown> | null) => async (req: Request, res: Response) => {
  const pending = read(req);
  if (!pending) {
    res.status(400).json({ error: 'That request isn’t valid.' });
    return;
  }
  try {
    res.set('Cache-Control', 'public, max-age=300').json({ data: await pending });
  } catch (err) {
    console.error(`[archive] ${label} failed`, err instanceof Error ? err.message.slice(0, 300) : 'unknown');
    res.status(503).json({ error: 'The archive couldn’t be read just now.' });
  }
};

app.get('/api/archive/overview', answer('overview', () => overview(db)));
app.get('/api/archive/year-counts', answer('year counts', () => yearCounts(db)));
app.get('/api/archive/yearly-mentions', answer('yearly mentions', () => yearlyMentions(db)));
app.get('/api/archive/yearly-categories', answer('yearly categories', () => yearlyCategories(db)));
app.get('/api/letters', answer('browse', (req) => {
  const q = BrowseQuery.safeParse(req.query);
  return q.success ? browse(db, q.data) : null;
}));
app.get('/api/letters/by-keys', answer('by keys', (req) => {
  const q = KeysQuery.safeParse(req.query);
  if (!q.success) return null;
  const keys = q.data.keys.split(',').filter(Boolean).slice(0, 100);
  return keys.every((k) => LetterKey.safeParse(k).success) ? byKeys(db, keys) : null;
}));
app.get('/api/letters/:key', answer('detail', (req) => {
  const key = LetterKey.safeParse(req.params.key);
  return key.success ? detail(db, key.data) : null;
}));
app.get('/api/letters/:key/related', answer('related', (req) => {
  const key = LetterKey.safeParse(req.params.key);
  return key.success ? related(db, key.data) : null;
}));
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

export default app;
