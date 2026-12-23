import express from 'express';
import { clearSession, createSession, loadAccess, requireAdmin, requireApproval, requireSession } from './auth';
import { query } from './db';
import { registerCarolokeRoutes } from './caroloke';
import { registerAudioEvalRoutes } from './audioEval/routes';
import { SongStore } from './storage/songs';
import { ArrangementStore } from './storage/arrangements';
import { LibraryStore } from './storage/library';

/**
 * Caroloke on Neon: the same routes as the Databricks version behind Neon Auth sign-in and
 * admin approval. Every route below /api/caroloke sees the verified Neon user id.
 */
const app = express();
app.disable('x-powered-by');
// Photos arrive base64 in JSON. Vercel caps request bodies at 4.5 MB; the client keeps photos smaller.
app.use(express.json({ limit: '12mb' }));
app.get('/health', (_req, res) => {
  res.json({ ok: true });
});
app.post('/api/session', createSession);
app.delete('/api/session', clearSession);
app.use('/api', requireSession);
app.use('/api', loadAccess(query));
app.get('/api/access', (_req, res) => {
  res.set('Cache-Control', 'no-store').json({ role: res.locals.role });
});
app.use('/api', requireApproval);
app.get('/api/admin/users', requireAdmin, async (req, res) => {
  const offset = Number(req.query.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) {
    res.status(400).json({ error: 'Invalid offset' });
    return;
  }
  try {
    const result = await query('SELECT id, name, email, role, banned FROM neon_auth."user" ORDER BY "createdAt" DESC, id LIMIT 51 OFFSET $1', [offset]);
    res.set('Cache-Control', 'no-store').json({ users: result.rows.slice(0, 50), hasMore: result.rows.length > 50 });
  } catch {
    res.status(503).json({ error: 'Unable to list users' });
  }
});

const songs = new SongStore(query);
songs.init().catch((e: unknown) => console.error('[caroloke] storage init failed', e instanceof Error ? e.message : 'unknown'));
const arrangements = new ArrangementStore(query, () => songs.init());
arrangements.init().catch((e: unknown) => console.error('[caroloke] arrangements init failed', e instanceof Error ? e.message : 'unknown'));
const library = new LibraryStore(query, () => songs.init());
library.init().catch((e: unknown) => console.error('[caroloke] library init failed', e instanceof Error ? e.message : 'unknown'));

registerCarolokeRoutes(app, { songs, arrangements, library });
registerAudioEvalRoutes(app);

export default app;
