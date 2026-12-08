import type { Query } from './db.js';
import { deleteImages } from './storage.js';

/** The trigger queues keys transactionally, so a failed delete can be retried. */
export async function drainDeletions(query: Query, userId: string) {
  const { rows } = await query('SELECT object_key FROM fitting.object_deletions WHERE user_id=$1', [userId]);
  const keys = (rows as { object_key: string }[]).map((r) => r.object_key);
  if (!keys.length) return;
  await deleteImages(userId, keys);
  await query('DELETE FROM fitting.object_deletions WHERE user_id=$1 AND object_key = ANY($2::text[])', [userId, keys]);
}
