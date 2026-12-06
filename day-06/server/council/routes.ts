import type { Application, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { DILEMMAS } from './dilemmas';
import { ELF_IDS, PERSONAS } from './elves';
import { askElf, interrupt, runDebateRound, runOpenings, runVote, shareInfo, type CouncilEvent } from './engine';
import { ensureImages, imagesGenerating, IMAGE_KEYS, isImageKey } from './images';
import {
  createSession,
  getImage,
  getSession,
  listImageKeys,
  listSessions,
  saveDecision,
  type Db,
  type SessionDetail,
} from './store';

function currentUser(req: Request): string {
  const email = req.header('x-forwarded-email') ?? req.header('x-forwarded-preferred-username');
  return email?.trim() || 'local-santa';
}

function hostname(value: string | undefined): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim() ?? '';
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname;
  } catch {
    return null;
  }
}

/** Rejects state-changing requests from another site. */
function sameOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.header('origin');
  if (origin) {
    const expected = hostname(req.header('x-forwarded-host')) ?? hostname(req.header('host'));
    if (!expected || hostname(origin) !== expected) {
      res.status(403).json({ error: 'Request blocked' });
      return;
    }
  }
  next();
}

const busy = new Set<string>();

/** Waits briefly for a session's running action to stop (after Santa cut it off). */
async function waitIdle(id: string, ms = 20_000): Promise<boolean> {
  const until = Date.now() + ms;
  while (busy.has(id)) {
    if (Date.now() > until) return false;
    await new Promise((r) => setTimeout(r, 200));
  }
  return true;
}

/** Streams council events as NDJSON with a heartbeat, so long model calls never hit the 60 s proxy limit. */
async function stream(
  res: Response,
  work: (emit: (e: CouncilEvent) => void, signal: AbortSignal) => Promise<SessionDetail>,
) {
  // Santa can cut the council off: when the client disconnects, the running round stops after the current speaker.
  const abort = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) abort.abort();
  });
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.setHeader('Cache-Control', 'no-cache');
  res.flushHeaders();
  const write = (e: CouncilEvent) => {
    if (!abort.signal.aborted) res.write(`${JSON.stringify(e)}\n`);
  };
  const heartbeat = setInterval(() => res.write('\n'), 10_000);
  try {
    const session = await work(write, abort.signal);
    write({ type: 'done', session });
  } catch (err) {
    console.error('[council] action failed:', err);
    write({ type: 'error', error: 'The council could not finish that. Please try again.' });
  } finally {
    clearInterval(heartbeat);
    res.end();
  }
}

const Id = z.string().uuid();
const NewSession = z.union([
  z.object({ dilemmaId: z.string().min(1).max(64) }),
  z.object({ custom: z.string().trim().min(10).max(1000) }),
]);
const Question = z.object({ elf: z.enum(ELF_IDS), question: z.string().trim().min(3).max(500) });
const Interrupt = z.object({ text: z.string().trim().min(3).max(500), elf: z.enum(ELF_IDS).nullable().optional() });
const Info = z.object({ info: z.string().trim().min(5).max(800) });
const Decision = z.object({
  decision: z.enum(['majority', 'minority', 'custom']),
  rationale: z.string().trim().max(800).default(''),
});

function titleFromCustom(text: string): string {
  const firstSentence = text.split(/(?<=[.?!])\s/)[0] ?? text;
  return firstSentence.length > 90 ? `${firstSentence.slice(0, 89)}…` : firstSentence;
}

export function registerCouncilRoutes(app: Application, db: Db) {
  app.get('/api/council/config', (_req, res) => {
    res.json({
      dilemmas: DILEMMAS,
      elves: ELF_IDS.map((id) => ({ id, name: PERSONAS[id].name, role: PERSONAS[id].role })),
    });
  });

  app.get('/api/council/sessions', async (req, res) => {
    try {
      res.json({ sessions: await listSessions(db, currentUser(req)) });
    } catch (err) {
      console.error('[council] list failed:', err);
      res.status(500).json({ error: 'Could not load past sessions' });
    }
  });

  /** Loads a session the caller owns, or answers 404. */
  async function owned(req: Request, res: Response): Promise<SessionDetail | null> {
    const id = Id.safeParse(req.params.id);
    if (!id.success) {
      res.status(404).json({ error: 'Session not found' });
      return null;
    }
    const s = await getSession(db, id.data);
    if (!s || s.createdBy !== currentUser(req)) {
      res.status(404).json({ error: 'Session not found' });
      return null;
    }
    return s;
  }

  app.get('/api/council/sessions/:id', async (req, res) => {
    try {
      const s = await owned(req, res);
      if (s) res.json({ session: s });
    } catch (err) {
      console.error('[council] get failed:', err);
      res.status(500).json({ error: 'Could not load the session' });
    }
  });

  app.post('/api/council/sessions', sameOrigin, async (req, res) => {
    const parsed = NewSession.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Choose a dilemma or describe your own (at least 10 characters).' });
      return;
    }
    let input: { dilemmaKey: string | null; title: string; text: string; isCustom: boolean };
    if ('dilemmaId' in parsed.data) {
      const key = parsed.data.dilemmaId;
      const d = DILEMMAS.find((x) => x.id === key);
      if (!d) {
        res.status(400).json({ error: 'Unknown dilemma' });
        return;
      }
      input = { dilemmaKey: d.id, title: d.title, text: d.summary, isCustom: false };
    } else {
      input = { dilemmaKey: null, title: titleFromCustom(parsed.data.custom), text: parsed.data.custom, isCustom: true };
    }
    const user = currentUser(req);
    await stream(res, async (emit, signal) => {
      const id = await createSession(db, { ...input, createdBy: user });
      const s = await getSession(db, id);
      if (!s) throw new Error('Session vanished');
      busy.add(id);
      try {
        emit({ type: 'done', session: s });
        await runOpenings(db, s, emit, signal);
        return s;
      } finally {
        busy.delete(id);
      }
    });
  });

  function action(
    path: string,
    schema: z.ZodType<unknown>,
    allowedWhenVoted: boolean,
    run: (s: SessionDetail, body: unknown, emit: (e: CouncilEvent) => void, signal: AbortSignal) => Promise<void>,
  ) {
    app.post(`/api/council/sessions/:id/${path}`, sameOrigin, async (req, res) => {
      const body = schema.safeParse(req.body ?? {});
      if (!body.success) {
        res.status(400).json({ error: 'Please check what you entered and try again.' });
        return;
      }
      let s: SessionDetail | null;
      try {
        s = await owned(req, res);
      } catch (err) {
        console.error('[council] load failed:', err);
        res.status(500).json({ error: 'Could not load the session' });
        return;
      }
      if (!s) return;
      if (s.status === 'decided' || (s.status === 'voted' && !allowedWhenVoted)) {
        res.status(409).json({ error: 'This session is already closed for that.' });
        return;
      }
      if (!(await waitIdle(s.id))) {
        res.status(409).json({ error: 'The council is still speaking. Wait a moment.' });
        return;
      }
      // Reload: the action that just stopped may have added messages.
      const session = (await getSession(db, s.id)) ?? s;
      busy.add(session.id);
      await stream(res, async (emit, signal) => {
        try {
          await run(session, body.data, emit, signal);
          return (await getSession(db, session.id)) ?? session;
        } finally {
          busy.delete(session.id);
        }
      });
    });
  }

  action('debate', z.object({}).loose(), true, (s, _b, emit, signal) => runDebateRound(db, s, emit, signal));
  action('question', Question, false, (s, b, emit) => {
    const q = Question.parse(b);
    return askElf(db, s, emit, q.elf, q.question);
  });
  action('interrupt', Interrupt, false, (s, b, emit) => {
    const i = Interrupt.parse(b);
    return interrupt(db, s, emit, i.text, i.elf ?? null);
  });
  action('info', Info, false, (s, b, emit, signal) => shareInfo(db, s, emit, Info.parse(b).info, signal));
  action('vote', z.object({}).loose(), false, (s, _b, emit) => runVote(db, s, emit));

  app.post('/api/council/sessions/:id/decision', sameOrigin, async (req, res) => {
    const body = Decision.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'Please check your decision and try again.' });
      return;
    }
    try {
      const s = await owned(req, res);
      if (!s) return;
      if (!(await waitIdle(s.id))) {
        res.status(409).json({ error: 'The council is still speaking. Wait a moment.' });
        return;
      }
      if (body.data.decision === 'custom' && body.data.rationale.length < 3) {
        res.status(400).json({ error: 'Write your ruling first.' });
        return;
      }
      await saveDecision(db, s.id, body.data);
      res.json({ session: await getSession(db, s.id) });
    } catch (err) {
      console.error('[council] decision failed:', err);
      res.status(500).json({ error: 'Could not save your decision' });
    }
  });

  app.get('/api/council/images', async (_req, res) => {
    try {
      const ready = await listImageKeys(db);
      const missing = IMAGE_KEYS.filter((k) => !ready.includes(k));
      if (missing.length > 0 && !imagesGenerating()) void ensureImages(db);
      res.json({ ready, generating: imagesGenerating() });
    } catch (err) {
      console.error('[council] images list failed:', err);
      res.status(500).json({ error: 'Could not load illustrations' });
    }
  });

  app.get('/api/council/images/:key', async (req, res) => {
    const key = String(req.params.key);
    if (!isImageKey(key)) {
      res.status(404).end();
      return;
    }
    try {
      const img = await getImage(db, key);
      if (!img) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', img.mime);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.send(img.data);
    } catch (err) {
      console.error('[council] image failed:', err);
      res.status(500).end();
    }
  });
}
