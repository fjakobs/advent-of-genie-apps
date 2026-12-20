import express from 'express';
import pg from 'pg';
import { createSession, clearSession, requireSession, loadAccess, requireApproval, requireAdmin } from './auth.js';
import { initSchema, type Query } from './db.js';
import { registerRoutes } from './routes.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '128kb' }));
app.get('/health', (_req, res) => { res.json({ ok: true }); });
app.post('/api/session', createSession);
app.delete('/api/session', clearSession);
app.use('/api', requireSession);

let pool: pg.Pool | undefined;
let ready: Promise<void> | undefined;
const query: Query = async (sql, params) => {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  }
  const result = await pool.query(sql, params);
  return { rows: result.rows };
};
app.use('/api', loadAccess(query));
app.get('/api/access', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ role: res.locals.role });
});
app.use('/api', requireApproval);
app.get('/api/admin/users', requireAdmin, async (req, res) => {
  const offset = Number(req.query.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) { res.status(400).json({ error: 'Invalid offset' }); return; }
  try {
    const result = await query('SELECT id, name, email, role, banned FROM neon_auth."user" ORDER BY "createdAt" DESC, id LIMIT 51 OFFSET $1', [offset]);
    res.set('Cache-Control', 'no-store').json({ users: result.rows.slice(0, 50), hasMore: result.rows.length > 50 });
  } catch { res.status(503).json({ error: 'Unable to list users' }); }
});

async function initialize() {
  if (!pool) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not configured');
    pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('fitting-schema-migration'))");
    await initSchema(async (sql, params) => ({ rows: (await client.query(sql, params)).rows }));
    // A serverless invocation may be killed mid-job; avoid disturbing live jobs on cold starts.
    for (const table of ['items', 'body_photos']) {
      await client.query(`UPDATE fitting.${table} SET status = 'failed', error = 'Interrupted — try again.' WHERE status = 'processing' AND updated_at < NOW() - INTERVAL '15 minutes'`);
    }
    await client.query('COMMIT');
  } catch (err) { await client.query('ROLLBACK'); throw err; }
  finally { client.release(); }
}
app.use('/api', async (_req, res, next) => {
  try {
    ready ??= initialize().catch((err: unknown) => { ready = undefined; throw err; });
    await ready;
    next();
  } catch (err) { console.error('[fitting-room] database initialization failed', err instanceof Error ? err.message : 'unknown error'); res.status(503).json({ error: 'Database unavailable' }); }
});
registerRoutes(app, query);
export default app;
