import type { Application, Request, Response } from 'express';
import { z } from 'zod';
import {
  DIRECTOR_SYSTEM_PROMPT,
  directorPlanSchema,
  directorRequestSchema,
  type DirectorPlan,
} from '../shared/director';

/**
 * POST /api/director — turns a natural-language direction into a validated DirectorPlan.
 * The model call runs as the signed-in user (on-behalf-of) against the configured serving
 * endpoint. It happens once per request, never inside the rendering loop.
 */
type Invoke = (req: Request, body: Record<string, unknown>) => Promise<unknown>;

const chatResponse = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.union([
            z.string(),
            z.array(z.object({ type: z.string().optional(), text: z.string().optional() })),
          ]),
        }),
      }),
    )
    .min(1),
});

/** AppKit wraps plugin results as { ok, data }; accept both wrapped and bare replies. */
const wrapped = z.object({ ok: z.literal(true), data: z.unknown() });

function messageText(raw: unknown): string | null {
  const unwrapped = wrapped.safeParse(raw);
  const parsed = chatResponse.safeParse(unwrapped.success ? unwrapped.data.data : raw);
  if (!parsed.success) return null;
  const content = parsed.data.choices[0]?.message.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    // Reasoning models interleave reasoning blocks; only text blocks carry the answer.
    return content
      .filter((c) => c.type === undefined || c.type === 'text')
      .map((c) => c.text ?? '')
      .join('');
  }
  return null;
}

function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

function hostname(value: string | undefined): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim();
  if (!first) return null;
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname;
  } catch {
    return null;
  }
}

/** Rejects cross-site POSTs: Origin (when present) must match the app's own host. */
function sameOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  const originHost = hostname(origin);
  const fwd = req.headers['x-forwarded-host'];
  const appHost = hostname(Array.isArray(fwd) ? fwd[0] : fwd) ?? hostname(req.headers.host);
  return originHost !== null && originHost === appHost;
}

export function registerDirector(app: Application, invoke: Invoke) {
  app.post('/api/director', async (req: Request, res: Response) => {
    if (!sameOrigin(req)) {
      res.status(403).json({ error: 'Request blocked.' });
      return;
    }
    const body = directorRequestSchema.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'Please describe the journey in a few words (up to 600 characters).' });
      return;
    }
    try {
      const raw = await invoke(req, {
        messages: [
          { role: 'system', content: DIRECTOR_SYSTEM_PROMPT },
          { role: 'user', content: body.data.prompt },
        ],
        max_tokens: 1800,
      });
      const text = messageText(raw);
      const json = text ? extractJson(text) : null;
      const plan = directorPlanSchema.safeParse(json);
      if (!plan.success) {
        console.warn(
          '[director] model reply did not match the plan schema',
          text === null ? 'unexpected response shape' : `reply length ${text.length}`,
        );
        res.status(502).json({ error: 'The director could not shape that into a journey. Try rephrasing.' });
        return;
      }
      const out: DirectorPlan = plan.data;
      res.json({ plan: out });
    } catch (err) {
      console.error('[director] model call failed:', err instanceof Error ? err.message : 'unknown error');
      res.status(502).json({ error: 'The AI director is unavailable right now. The default journey still plays.' });
    }
  });
}
