import { z } from 'zod';
import { directorPlanSchema } from '../../../../shared/director';
import type { Journey } from '../timeline/journey';
import { compilePlan } from './compile';

const reply = z.union([z.object({ plan: directorPlanSchema }), z.object({ error: z.string() })]);

/** Asks the AI director for a plan and compiles it. Throws with a viewer-facing message. */
export async function direct(prompt: string, signal?: AbortSignal): Promise<Journey> {
  let res: Response;
  try {
    res = await fetch('/api/director', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt }),
      signal,
    });
  } catch {
    throw new Error('Could not reach the director. The current journey keeps playing.');
  }
  const body: unknown = await res.json().catch(() => null);
  const parsed = reply.safeParse(body);
  if (!parsed.success) throw new Error('The director replied in an unexpected way. Try again.');
  if ('error' in parsed.data) throw new Error(parsed.data.error);
  return compilePlan(parsed.data.plan);
}
