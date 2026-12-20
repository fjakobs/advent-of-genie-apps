import { describe, expect, test, vi } from 'vitest';
const storage = vi.hoisted(() => ({ deleteImages: vi.fn(async () => {}) }));
vi.mock('./storage.js', () => storage);
import { drainDeletions } from './deletions.js';

describe('deletion queue', () => {
  test('drains only due keys and removes them after storage succeeds', async () => {
    const query = vi.fn(async (sql: string) => sql.startsWith('SELECT') ? { rows: [{ object_key: 'users/u/pages/00000000-0000-4000-8000-000000000000.jpg' }] } : { rows: [] });
    await drainDeletions(query, 'u');
    expect(query.mock.calls[0]?.[0]).toContain('not_before <= NOW()');
    expect(storage.deleteImages).toHaveBeenCalledOnce();
    expect(query.mock.calls[1]?.[0]).toContain('DELETE FROM lexi.object_deletions');
  });
  test('retains the queue when storage deletion fails', async () => {
    storage.deleteImages.mockRejectedValueOnce(new Error('offline'));
    const query = vi.fn(async () => ({ rows: [{ object_key: 'users/u/pages/00000000-0000-4000-8000-000000000000.jpg' }] }));
    await expect(drainDeletions(query, 'u')).rejects.toThrow('offline');
    expect(query).toHaveBeenCalledTimes(1);
  });
});
