import { waitUntil } from '@vercel/functions';

/**
 * Keeps work started by a request running after its response is sent. On Vercel the function
 * would otherwise be frozen once it responds; elsewhere the promise simply runs.
 */
export function inBackground<T>(work: Promise<T>): Promise<T> {
  waitUntil(work.then(() => undefined, () => undefined));
  return work;
}
