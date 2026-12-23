/**
 * Compose HTTP routes.
 *  POST /compose/turn       one chat turn (chat.turn; then music.arrange or band.select if asked)
 *  POST /compose/arrange    a style button: the built-in style arranger (no model call, same song → same plan)
 *  GET  /compose/jobs/:id   progress / result of either (owner-scoped)
 *  GET|POST /songs/:id/arrangements, PATCH|DELETE /arrangements/:id, POST /arrangements/:id/duplicate
 *  GET  /songs/:id/revisions/:rev   an older score revision, to replay an arrangement saved on it
 * One request id per turn: repeating a request id returns the same job (no second model call).
 */
import type { Application, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { RouteError, Router, type ModelAdapter } from '../routing/router';
import { bindingFor } from '../routing/config';
import {
  ArrangementPlan,
  ENGINE_VERSION,
  PROMPT_VERSIONS,
  ScoreDigest,
  SEATS,
  SettingsPatch,
  VersionSettings,
  type SolTurn,
} from '../../shared/compose/plan';
import { STYLES, STYLE_IDS } from '../../shared/compose/styles';
import { compilePlan } from '../../shared/compose/compile';
import { arrangeStyle } from '../../shared/compose/arranger';
import { ArrangeInvalid, arrangeMusic, chatTurn, chooseBand, Lock, TurnState, type CallInfo } from './assistant';
import { inBackground } from '../background';
import type { ArrangementStore } from '../storage/arrangements';

type JobStatus = 'working' | 'done' | 'failed';
interface ComposeJob {
  id: string;
  owner: string;
  requestId: string;
  baseRevision: number;
  status: JobStatus;
  progress: string;
  reply: string | null;
  action: SolTurn['action'] | null;
  plan: ArrangementPlan | null;
  repaired: boolean;
  band: { seat: string; instrument: string }[] | null;
  error: { kind: 'unavailable' | 'invalid' | 'denied' | 'failed'; message: string; details: string[] } | null;
  calls: CallInfo[];
  at: number;
}

const jobs = new Map<string, ComposeJob>();
const byRequest = new Map<string, string>();
const JOB_TTL = 30 * 60_000;
function sweep() {
  const now = Date.now();
  for (const [id, j] of jobs) {
    if (now - j.at > JOB_TTL) {
      jobs.delete(id);
      byRequest.delete(`${j.owner}|${j.requestId}`);
    }
  }
}

const Common = { requestId: z.uuid(), baseRevision: z.number().int().min(0).max(1_000_000) };
const TurnBody = z.strictObject({
  ...Common,
  title: z.string().max(160),
  message: z.string().trim().min(1).max(500),
  history: z.array(z.strictObject({ role: z.enum(['user', 'assistant']), text: z.string().max(400) })).max(8),
  state: TurnState,
  digest: ScoreDigest,
  lock: Lock.nullable(),
});
const ArrangeBody = z.strictObject({
  ...Common,
  style: z.enum(STYLE_IDS),
  digest: ScoreDigest,
  previous: ArrangementPlan.nullable(),
  lock: Lock.nullable(),
});
const Name = z.string().trim().min(1).max(60);
const SaveBody = z.strictObject({
  name: Name,
  scoreRevision: z.number().int().min(1),
  config: z.strictObject({
    schema: z.literal('caroloke.arrangement-config/1'),
    engine: z.string().max(40),
    prompt: z.string().max(600).nullable(),
    plan: ArrangementPlan.nullable(),
    lock: z.boolean(),
    settings: VersionSettings,
    seed: z.number().int(),
    models: z
      .array(
        z.strictObject({
          task: z.string().max(40),
          model: z.string().max(120),
          effort: z.string().max(20),
          prompt: z.string().max(40),
        })
      )
      .max(6),
    tempoMap: z.array(z.strictObject({ q: z.number(), qpm: z.number() })).max(200),
    meter: z.strictObject({ beats: z.number().int(), beatType: z.number().int() }),
  }),
  events: z.strictObject({
    schema: z.literal('caroloke.events/1'),
    totalSec: z.number().min(0),
    tracks: z.array(z.unknown()).max(8),
    lyrics: z.array(z.unknown()).max(4000),
  }),
});
const Id = z.uuid();

export interface ComposeDeps {
  base: string;
  requireOwner: (req: Request, res: Response) => string | null;
  adapterFor: (req: Request) => ModelAdapter;
  arrangements: ArrangementStore | null;
}

const failure = (e: unknown): NonNullable<ComposeJob['error']> => {
  if (e instanceof ArrangeInvalid)
    return {
      kind: 'invalid',
      message: 'The new arrangement didn’t pass the musical checks.',
      details: e.errors.slice(0, 8),
    };
  if (e instanceof RouteError) {
    if (e.kind === 'denied')
      return { kind: 'denied', message: 'You don’t have access to the composing model.', details: [] };
    if (e.transient) return { kind: 'unavailable', message: 'The composer is busy or offline right now.', details: [] };
  }
  return { kind: 'failed', message: 'The composer couldn’t finish this request.', details: [] };
};

export function registerComposeRoutes(app: Application, deps: ComposeDeps) {
  const { base, requireOwner } = deps;

  const start = (
    owner: string,
    requestId: string,
    baseRevision: number,
    progress: string,
    work: (j: ComposeJob) => Promise<void>,
    res: Response
  ) => {
    sweep();
    const key = `${owner}|${requestId}`;
    const existing = byRequest.get(key);
    if (existing && jobs.get(existing)) {
      res.status(200).json({ jobId: existing, duplicate: true });
      return;
    }
    const j: ComposeJob = {
      id: randomUUID(),
      owner,
      requestId,
      baseRevision,
      status: 'working',
      progress,
      reply: null,
      action: null,
      plan: null,
      repaired: false,
      band: null,
      error: null,
      calls: [],
      at: Date.now(),
    };
    jobs.set(j.id, j);
    byRequest.set(key, j.id);
    inBackground(work(j)).then(
      () => {
        j.status = 'done';
      },
      (e: unknown) => {
        console.error('[compose] job failed', e instanceof Error ? `${e.name}: ${e.message.slice(0, 200)}` : 'unknown');
        j.error = failure(e);
        j.status = 'failed';
      }
    );
    res.status(202).json({ jobId: j.id, duplicate: false });
  };

  const routerFor = (req: Request, res: Response): Router | null => {
    try {
      return new Router(deps.adapterFor(req));
    } catch {
      res.status(503).json({ error: 'The composer is offline right now.', kind: 'unavailable' });
      return null;
    }
  };

  app.post(`${base}/compose/turn`, (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const b = TurnBody.safeParse(req.body);
    if (!b.success) {
      res.status(400).json({ error: 'Invalid compose request' });
      return;
    }
    const router = routerFor(req, res);
    if (!router) return;
    const d = b.data;
    start(
      owner,
      d.requestId,
      d.baseRevision,
      'Listening',
      async (j) => {
        const turn = await chatTurn(
          router,
          { message: d.message, history: d.history, state: d.state, title: d.title },
          j.calls
        );
        j.reply = turn.reply;
        j.action = turn.action;
        if (turn.action.type === 'arrange') {
          j.progress = turn.action.progress || 'Writing the new arrangement';
          const r = await arrangeMusic(
            router,
            { request: turn.action.request, digest: d.digest, previous: d.state.activePlan, lock: d.lock },
            j.calls,
            (m) => (j.progress = m)
          );
          j.plan = r.plan;
          j.repaired = r.repaired;
        } else if (turn.action.type === 'chooseBand') {
          j.progress = 'Choosing the band';
          j.band = await chooseBand(
            router,
            {
              brief: turn.action.brief,
              seats: d.state.settings.seats.map((s) => ({ seat: s.seat, kind: s.kind })),
              keep: turn.action.keep,
              context: `${d.title}; ${d.state.activeVersion}`,
            },
            j.calls
          );
        }
      },
      res
    );
  });

  app.post(`${base}/compose/arrange`, (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const b = ArrangeBody.safeParse(req.body);
    if (!b.success) {
      res.status(400).json({ error: 'Invalid arrange request' });
      return;
    }
    const d = b.data;
    const style = STYLES[d.style];
    start(
      owner,
      d.requestId,
      d.baseRevision,
      style.progress,
      (j) =>
        new Promise<void>((resolve) => {
          // Deterministic (a throw here rejects the job, it never escapes the request): the style's rules applied to this song's melody, phrases and chords.
          const plan = ArrangementPlan.parse(arrangeStyle(d.style, d.digest, d.lock));
          const checked = compilePlan(d.digest, plan, { lock: d.lock });
          if (!checked.ok) throw new ArrangeInvalid(checked.errors);
          j.plan = plan;
          j.repaired = false;
          j.action = { type: 'arrange', request: style.brief, progress: style.progress, patch: null };
          resolve();
        }),
      res
    );
  });

  app.get(`${base}/compose/jobs/:id`, (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const j = Id.safeParse(req.params.id).success ? jobs.get(req.params.id) : undefined;
    if (!j || j.owner !== owner) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    res.json({
      id: j.id,
      requestId: j.requestId,
      baseRevision: j.baseRevision,
      status: j.status,
      progress: j.progress,
      reply: j.reply,
      action: j.action,
      plan: j.plan,
      repaired: j.repaired,
      band: j.band,
      error: j.error,
      models: j.calls.map((c) => ({
        task: c.task,
        model: c.model,
        effort: c.effort,
        fallback: c.fallback,
        prompt:
          c.task === 'music.arrange'
            ? PROMPT_VERSIONS.arrange
            : c.task === 'band.select'
              ? PROMPT_VERSIONS.band
              : PROMPT_VERSIONS.chatTurn,
      })),
    });
  });

  app.get(`${base}/compose/routes`, (req, res) => {
    if (!requireOwner(req, res)) return;
    res.json({
      engine: ENGINE_VERSION,
      prompts: PROMPT_VERSIONS,
      tasks: (['chat.turn', 'band.select', 'music.arrange'] as const).map((t) => bindingFor(t)),
    });
  });

  // ── Saved arrangements ──
  const store = (res: Response): ArrangementStore | null => {
    if (!deps.arrangements) res.status(503).json({ error: 'Saving isn’t available right now.' });
    return deps.arrangements;
  };

  app.get(`${base}/songs/:id/arrangements`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    if (!Id.safeParse(req.params.id).success) return void res.status(404).json({ error: 'Not found' });
    try {
      const rev = await s.songRevision(owner, req.params.id);
      if (rev === null) return void res.status(404).json({ error: 'Not found' });
      res.json({ songRevision: rev, arrangements: await s.list(owner, req.params.id) });
    } catch (e) {
      console.error('[compose] list failed', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
      res.status(503).json({ error: 'Saved arrangements aren’t available right now.' });
    }
  });

  app.post(`${base}/songs/:id/arrangements`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const b = SaveBody.safeParse(req.body);
    if (!Id.safeParse(req.params.id).success || !b.success)
      return void res.status(400).json({ error: 'Invalid arrangement' });
    if (Buffer.byteLength(JSON.stringify(b.data)) > 4_000_000)
      return void res.status(413).json({ error: 'This arrangement is too large to save.' });
    try {
      const row = await s.create(owner, req.params.id, b.data);
      if (!row) return void res.status(404).json({ error: 'Not found' });
      res.status(201).json({ arrangement: row });
    } catch (e) {
      console.error('[compose] save failed', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
      res.status(503).json({ error: 'Couldn’t save right now.' });
    }
  });

  app.patch(`${base}/arrangements/:id`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const b = z.strictObject({ name: Name }).safeParse(req.body);
    if (!Id.safeParse(req.params.id).success || !b.success) return void res.status(400).json({ error: 'Invalid name' });
    const ok = await s.rename(owner, req.params.id, b.data.name).catch(() => false);
    res.status(ok ? 200 : 404).json({ ok });
  });

  app.post(`${base}/arrangements/:id/duplicate`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const b = z.strictObject({ name: Name }).safeParse(req.body);
    if (!Id.safeParse(req.params.id).success || !b.success) return void res.status(400).json({ error: 'Invalid name' });
    const row = await s.duplicate(owner, req.params.id, b.data.name).catch(() => null);
    if (!row) return void res.status(404).json({ error: 'Not found' });
    res.status(201).json({ arrangement: row });
  });

  app.delete(`${base}/arrangements/:id`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const ok = Id.safeParse(req.params.id).success && (await s.remove(owner, req.params.id).catch(() => false));
    res.status(ok ? 200 : 404).json({ ok });
  });

  app.get(`${base}/songs/:id/revisions/:rev`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const rev = Number(req.params.rev);
    if (!Id.safeParse(req.params.id).success || !Number.isInteger(rev) || rev < 1)
      return void res.status(404).json({ error: 'Not found' });
    const r = await s.revision(owner, req.params.id, rev).catch(() => null);
    if (!r) return void res.status(404).json({ error: 'Not found' });
    res.json(r);
  });
}

export const _forTests = { jobs, SettingsPatch, SEATS };
