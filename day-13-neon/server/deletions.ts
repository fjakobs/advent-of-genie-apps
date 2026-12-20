import type { QueryFn } from './db.js';
import { deleteImages } from './storage.js';

/** The trigger queues keys transactionally, so a failed delete can be retried. */
export async function drainDeletions(query: QueryFn, userId: string) {
  const { rows } = await query('SELECT object_key FROM lexi.object_deletions WHERE user_id=$1 AND not_before <= NOW()', [userId]);
  const keys = (rows as { object_key: string }[]).map((r) => r.object_key);
  if (!keys.length) return;
  await deleteImages(userId, keys);
  await query('DELETE FROM lexi.object_deletions WHERE user_id=$1 AND object_key = ANY($2::text[])', [userId, keys]);
}
