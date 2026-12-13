import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { loadAccess, requireApproval } from './auth.js';
import type { QueryFn } from './db.js';
import { registerRoutes } from './routes.js';

const mock = vi.hoisted(() => ({
  deleteImages: vi.fn(async () => {}),
  imageUrl: vi.fn(async () => 'https://storage.invalid/signed'),
  headImage: vi.fn(async () => ({ ContentLength: 3, ContentType: 'image/jpeg' })),
  copyImage: vi.fn(async () => {}),
  uploadUrl: vi.fn(async () => 'https://storage.invalid/upload'),
}));
vi.mock('./storage.js', async (original) => ({ ...(await original<typeof import('./storage.js')>()), ...mock }));
const imageId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const key = 'users/user-b/pages/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg';
const uploads = new Map<string, { user: string; object_key: string; mime: string; size: number; confirmed: boolean }>();
const query: QueryFn = async (sql, params = []) => {
  if (sql.includes('neon_auth."user"')) return { rows: [{ role: params[0] === 'pending' ? 'user' : 'approved', banned: false }] };
  if (sql.startsWith('DELETE FROM lexi.uploads WHERE user_id=') || sql.startsWith('WITH expired AS') || sql.startsWith('INSERT INTO lexi.object_pending') || sql.startsWith('DELETE FROM lexi.object_pending')) return { rows: [] };
  if (sql.startsWith('SELECT object_key FROM lexi.object_deletions')) return { rows: [] };
  if (sql.startsWith('INSERT INTO lexi.uploads')) { uploads.set(String(params[0]), { user: String(params[1]), object_key: String(params[2]), mime: String(params[3]), size: Number(params[4]), confirmed: false }); return { rows: [] }; }
  if (sql.startsWith('SELECT object_key,mime,size FROM lexi.uploads')) { const u = uploads.get(String(params[0])); return { rows: u && u.user === params[1] && !u.confirmed ? [u] : [] }; }
  if (sql.startsWith('WITH confirmed AS')) { const u = uploads.get(String(params[0])); if (!u || u.user !== params[1] || u.confirmed) return { rows: [] }; u.object_key = String(params[2]); u.confirmed = true; return { rows: [{ id: params[0] }] }; }
  if (sql.startsWith('SELECT object_key,mime FROM lexi.module_images')) return { rows: params[0] === imageId && params[1] === 'user-b' ? [{ object_key: key, mime: 'image/jpeg' }] : [] };
  throw new Error(`Unexpected query: ${sql}`);
};
const app = express();
app.use(express.json());
app.use('/api', (req, res, next) => { res.locals.userId = req.header('x-test-user'); next(); });
app.use('/api', loadAccess(query), requireApproval);
registerRoutes(app, query);
let server: ReturnType<typeof app.listen>; let base = '';
beforeAll(async () => { server = app.listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', r)); const a = server.address(); if (!a || typeof a === 'string') throw Error('No port'); base = `http://127.0.0.1:${a.port}`; });
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close(e => e ? reject(e) : resolve())); });
beforeEach(() => { uploads.clear(); vi.clearAllMocks(); });
const request = (route: string, user: string, init: RequestInit = {}) => fetch(base + route, { ...init, redirect: 'manual', headers: { ...init.headers, 'x-test-user': user } });
describe('page image routes', () => {
  test('requires approval and ownership before issuing image URL', async () => {
    expect((await request(`/api/images/${imageId}`, 'pending')).status).toBe(403);
    expect((await request(`/api/images/${imageId}`, 'user-a')).status).toBe(404);
    expect(mock.imageUrl).not.toHaveBeenCalled();
    const own = await request(`/api/images/${imageId}`, 'user-b');
    expect(own.status).toBe(302);
    expect(own.headers.get('cache-control')).toBe('private, no-store');
    expect(mock.imageUrl).toHaveBeenCalledWith('user-b', key, 'image/jpeg');
  });
  test('checks size and owner before copying a staged upload', async () => {
    const create = await request('/api/uploads', 'user-a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mime: 'image/jpeg', size: 3 }) });
    expect(create.status).toBe(201);
    const { id } = await create.json() as { id: string };
    expect(uploads.get(id)?.object_key).toMatch(/^users\/user-a\/uploads\//);
    expect((await request(`/api/uploads/${id}/confirm`, 'user-b', { method: 'POST' })).status).toBe(404);
    mock.headImage.mockResolvedValueOnce({ ContentLength: 4, ContentType: 'image/jpeg' });
    expect((await request(`/api/uploads/${id}/confirm`, 'user-a', { method: 'POST' })).status).toBe(400);
    expect(mock.copyImage).not.toHaveBeenCalled();
    expect((await request(`/api/uploads/${id}/confirm`, 'user-a', { method: 'POST' })).status).toBe(200);
    expect(uploads.get(id)?.object_key).toMatch(/^users\/user-a\/pages\//);
    expect((await request(`/api/uploads/${id}/confirm`, 'user-a', { method: 'POST' })).status).toBe(404);
    expect((await request('/api/uploads', 'user-a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mime: 'image/jpeg', size: 9 * 1024 * 1024 }) })).status).toBe(400);
  });
  test('discards a copied object if verification of the copy fails', async () => {
    const create = await request('/api/uploads', 'user-a', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mime: 'image/jpeg', size: 3 }) });
    const { id } = await create.json() as { id: string };
    mock.headImage.mockResolvedValueOnce({ ContentLength: 3, ContentType: 'image/jpeg' }).mockResolvedValueOnce({ ContentLength: 2, ContentType: 'image/jpeg' });
    expect((await request(`/api/uploads/${id}/confirm`, 'user-a', { method: 'POST' })).status).toBe(400);
    expect(mock.copyImage).toHaveBeenCalledOnce();
    expect(mock.deleteImages).toHaveBeenCalledOnce();
    expect(uploads.get(id)?.confirmed).toBe(false);
  });
});
