import express from 'express';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { loadAccess, requireApproval } from './auth.js';
import type { Query } from './db.js';
import { registerRoutes } from './routes.js';

const mock = vi.hoisted(() => ({ deleteImages: vi.fn(async () => {}), imageUrl: vi.fn(async () => 'https://storage.invalid/signed'), headImage: vi.fn(async () => ({ ContentLength: 3, ContentType: 'image/jpeg' })), copyImage: vi.fn(async () => {}), uploadUrl: vi.fn(async () => 'https://storage.invalid/put') }));
vi.mock('./storage.js', async (importOriginal) => ({ ...(await importOriginal<typeof import('./storage.js')>()), ...mock }));

const itemA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const itemB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const keyA = 'users/user-a/items/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg';
const keyB = 'users/user-b/items/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.jpg';
const originalA = 'users/user-a/items/cccccccc-cccc-4ccc-8ccc-cccccccccccc.jpg';
const objects = new Map([[itemA, { owner: 'user-a', image_key: keyA, original_key: originalA }], [itemB, { owner: 'user-b', image_key: keyB, original_key: keyB }]]);
const pending = new Map<string, string[]>();
const uploads = new Map<string, { user_id: string; object_key: string; mime: string; size: number; kind: string; confirmed: boolean }>();
const query: Query = async (sql, params = []) => {
  if (sql.startsWith('DELETE FROM fitting.uploads WHERE user_id')) return { rows: [] };
  if (sql.startsWith('INSERT INTO fitting.uploads')) { uploads.set(String(params[0]), { user_id: String(params[1]), object_key: String(params[2]), mime: String(params[3]), size: Number(params[4]), kind: String(params[5]), confirmed: false }); return { rows: [] }; }
  if (sql.startsWith('SELECT object_key, mime, size, kind FROM fitting.uploads')) { const u = uploads.get(String(params[0])); return { rows: u && u.user_id === params[1] && !u.confirmed ? [u] : [] }; }
  if (sql.startsWith('UPDATE fitting.uploads SET object_key')) { const u = uploads.get(String(params[0])); if (!u || u.user_id !== params[1] || u.confirmed) return { rows: [] }; u.object_key = String(params[2]); u.confirmed = true; return { rows: [{ id: params[0] }] }; }
  if (sql.startsWith('SELECT object_key FROM fitting.object_deletions')) return { rows: (pending.get(String(params[0])) ?? []).map((object_key) => ({ object_key })) };
  if (sql.startsWith('DELETE FROM fitting.object_deletions')) { pending.delete(String(params[0])); return { rows: [] }; }
  if (sql.includes('neon_auth."user"')) return { rows: [{ role: params[0] === 'pending' ? 'pending' : 'approved', banned: false }] };
  if (sql.startsWith('SELECT') && sql.includes('FROM fitting.items') && sql.includes('WHERE id = $1 AND user_id = $2')) {
    const item = objects.get(String(params[0]));
    return { rows: item?.owner === params[1] ? [{ ...item, image_size: 10, mime: 'image/jpeg' }] : [] };
  }
  if (sql.startsWith('DELETE FROM fitting.items')) { const item = objects.get(String(params[0])); if (!item || item.owner !== params[1]) return { rows: [] }; objects.delete(String(params[0])); pending.set(item.owner, [...new Set([item.image_key, item.original_key])]); return { rows: [{ id: params[0] }] }; }
  if (sql.includes('FROM fitting.items WHERE user_id')) {
    return { rows: [...objects.entries()].filter(([, v]) => v.owner === params[0]).map(([id]) => ({ id, category: 'top', name: 'top', color: '', description: '', status: 'ready', error: '', background: 'original', has_original: true, created_at: '2026-01-01', updated_at: '2026-01-01' })) };
  }
  throw new Error(`Unexpected query: ${sql}`);
};
const app = express();
app.use(express.json());
// In production requireSession verifies the JWT before setting this value.
app.use('/api', (req, res, next) => { res.locals.userId = req.header('x-test-user'); next(); });
app.use('/api', loadAccess(query), requireApproval);
registerRoutes(app, query);
let server: ReturnType<typeof app.listen>;
let base = '';
beforeAll(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No port');
  base = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close((err) => err ? reject(err) : resolve())); });
beforeEach(() => { mock.deleteImages.mockClear(); mock.imageUrl.mockClear(); mock.copyImage.mockClear(); mock.headImage.mockClear(); mock.uploadUrl.mockClear(); uploads.clear(); pending.clear(); objects.set(itemA, { owner: 'user-a', image_key: keyA, original_key: originalA }); objects.set(itemB, { owner: 'user-b', image_key: keyB, original_key: keyB }); });
const request = (url: string, user = 'user-a', init: RequestInit = {}) => fetch(base + url, { ...init, redirect: 'manual', headers: { ...init.headers, 'x-test-user': user } });

describe('image routes enforce ownership and approval', () => {
  test('cannot read, list or delete another user’s image', async () => {
    expect((await request(`/api/images/item/${itemB}`)).status).toBe(404);
    expect(mock.imageUrl).not.toHaveBeenCalled();
    const list = await request('/api/items');
    expect(list.status).toBe(200);
    expect((await list.json() as { id: string }[]).map((x) => x.id)).toEqual([itemA]);
    expect((await request('/api/images')).status).toBe(404);
    expect((await request(`/api/items/${itemB}`, 'user-a', { method: 'DELETE' })).status).toBe(404);
    expect(mock.deleteImages).not.toHaveBeenCalled();
    expect(objects.has(itemB)).toBe(true);
  });
  test('unapproved users cannot use image routes', async () => {
    expect((await request(`/api/images/item/${itemA}`, 'pending')).status).toBe(403);
    expect((await request('/api/items', 'pending')).status).toBe(403);
    expect((await request('/api/uploads', 'pending', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(403);
    expect((await request(`/api/items/${itemA}`, 'pending', { method: 'DELETE' })).status).toBe(403);
  });
  test('upload uses an owner-scoped signed key and requires matching HEAD before confirmation', async () => {
    const body = JSON.stringify({ mime: 'image/jpeg', size: 3, kind: 'hair' });
    const create = await request('/api/uploads', 'user-a', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    expect(create.status).toBe(201);
    const { id } = await create.json() as { id: string };
    const staged = uploads.get(id)!;
    expect(staged.object_key).toMatch(/^users\/user-a\/uploads\/[a-f0-9-]{36}\.jpg$/);
    expect((await request(`/api/uploads/${id}/confirm`, 'user-b', { method: 'POST' })).status).toBe(404);
    mock.headImage.mockResolvedValueOnce({ ContentLength: 4, ContentType: 'image/jpeg' });
    expect((await request(`/api/uploads/${id}/confirm`, 'user-a', { method: 'POST' })).status).toBe(400);
    expect(mock.copyImage).not.toHaveBeenCalled();
    expect((await request(`/api/uploads/${id}/confirm`, 'user-a', { method: 'POST' })).status).toBe(200);
    expect(staged.object_key).toMatch(/^users\/user-a\/hair\/[a-f0-9-]{36}\.jpg$/);
    expect(mock.copyImage).toHaveBeenCalledOnce();
    expect((await request(`/api/uploads/${id}/confirm`, 'user-a', { method: 'POST' })).status).toBe(404);
    const tooLarge = await request('/api/uploads', 'user-a', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mime: 'image/jpeg', size: 9 * 1024 * 1024, kind: 'hair' }) });
    expect(tooLarge.status).toBe(400);
  });
  test('owner can get an authenticated short-lived image redirect', async () => {
    const res = await request(`/api/images/item/${itemA}`);
    expect(res.status).toBe(302); expect(mock.imageUrl).toHaveBeenCalledWith('user-a', keyA, 'image/jpeg');
    expect(res.headers.get('cache-control')).toBe('private, no-store');
  });
  test('failed object deletion is queued and retried on the next request', async () => {
    mock.deleteImages.mockRejectedValueOnce(new Error('storage unavailable'));
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect((await request(`/api/items/${itemA}`, 'user-a', { method: 'DELETE' })).status).toBe(500);
      expect(objects.has(itemA)).toBe(false);
      expect(pending.get('user-a')).toEqual([keyA, originalA]);
      expect((await request('/api/items')).status).toBe(200);
      expect(pending.has('user-a')).toBe(false);
      expect(mock.deleteImages).toHaveBeenCalledTimes(2);
    } finally { errorLog.mockRestore(); }
  });
  test('deleting an item deletes both object renditions', async () => {
    expect((await request(`/api/items/${itemA}`, 'user-a', { method: 'DELETE' })).status).toBe(204);
    expect(mock.deleteImages).toHaveBeenCalledWith('user-a', [keyA, originalA]);
    expect(objects.has(itemA)).toBe(false);
  });
});
