import { randomUUID } from 'node:crypto';
import type { Application, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { EvaluationConfig, ModelOption, MemoryInfluenceRecord, StoredEvent } from '../shared/types/poker';
import { listModels, probeRoute } from './agents/models';
import { computeStats } from './runtime/analytics';
import { liveGames } from './runtime/gameLog';
import { EvaluationRunner, runners } from './runtime/runner';
import type { Store } from './store/store';

const participantSchema = z.object({
  id: z.string().regex(/^p[1-6]$/),
  kind: z.enum(['llm', 'baseline']),
  model: z.string().max(200),
  route: z.enum(['model-service', 'serving-endpoint', 'none']),
  name: z.string().trim().min(1).max(40),
  color: z.number().int().min(1).max(6),
});

const configSchema = z.object({
  mode: z.enum(['poker-night', 'continuous']),
  participants: z.array(participantSchema).min(2).max(6),
  startingStack: z.number().int().min(100).max(1_000_000),
  smallBlind: z.number().int().min(1),
  bigBlind: z.number().int().min(2),
  handsPerGame: z.number().int().min(1).max(500),
  durationMinutes: z.number().int().min(1).max(24 * 60),
  graceSeconds: z.number().int().min(0).max(3600),
  memoryEnabled: z.boolean(),
  seed: z.string().trim().min(1).max(80),
  decisionTimeoutSeconds: z.number().int().min(0).max(600),
  decisionBudget: z.number().int().min(1).max(10),
  reflectionBudget: z.number().int().min(0).max(12),
  maxOutputTokens: z.number().int().min(128).max(8000),
  contextTokenBudget: z.number().int().min(4000).max(1_000_000),
  memorySnapshotFrom: z.string().uuid().nullable(),
});

const askSchema = z.object({ question: z.string().trim().min(1).max(500) });
const idParam = z.string().uuid();

/** listModels caches for 5 minutes and drops models the gateway can't route to. */
function models(): Promise<ModelOption[]> {
  return listModels();
}

function hostname(v: string | undefined): string | null {
  if (!v) return null;
  const first = v.split(',')[0]?.trim() ?? '';
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname;
  } catch {
    return null;
  }
}

/** Rejects state-changing requests from other origins. */
function sameOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.headers.origin;
  if (!origin) return next();
  const fwd = req.headers['x-forwarded-host'];
  const host = hostname(typeof fwd === 'string' ? fwd : undefined) ?? hostname(req.headers.host);
  if (host && hostname(origin) === host) return next();
  res.status(403).json({ error: 'Cross-origin request rejected' });
}

/** Reads a JSON body whether or not a body parser ran before us. */
async function jsonBody(req: Request): Promise<unknown> {
  const existing: unknown = req.body;
  if (existing && typeof existing === 'object') return existing;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = Buffer.isBuffer(c) ? c : Buffer.from(String(c));
    size += b.length;
    if (size > 64_000) throw new Error('Body too large');
    chunks.push(b);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function fail(res: Response, err: unknown, what: string) {
  console.error(`[poker] ${what}`, err instanceof Error ? err.message : err);
  res.status(500).json({ error: `Could not ${what}` });
}

export function registerRoutes(app: Application, store: Store) {
  app.get('/api/models', async (_req, res) => {
    try {
      res.json(await models());
    } catch (err) {
      fail(res, err, 'list models');
    }
  });

  app.get('/api/evaluations', async (_req, res) => {
    try {
      res.json(await store.listEvaluations());
    } catch (err) {
      fail(res, err, 'list evaluations');
    }
  });

  app.post('/api/evaluations', sameOrigin, async (req, res) => {
    let body: unknown;
    try {
      body = await jsonBody(req);
    } catch {
      res.status(400).json({ error: 'Invalid request body' });
      return;
    }
    const parsed = configSchema.safeParse(body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid evaluation settings' });
      return;
    }
    const cfg: EvaluationConfig = parsed.data;
    if (cfg.bigBlind <= cfg.smallBlind) {
      res.status(400).json({ error: 'Big blind must be larger than the small blind' });
      return;
    }
    if (new Set(cfg.participants.map((p) => p.id)).size !== cfg.participants.length) {
      res.status(400).json({ error: 'Each seat needs its own id' });
      return;
    }
    try {
      const available = await models();
      for (const p of cfg.participants) {
        if (p.kind === 'baseline') {
          p.model = '';
          p.route = 'none';
          continue;
        }
        const m = available.find((x) => x.model === p.model);
        if (!m) {
          res.status(400).json({ error: `Model is not available: ${p.model.slice(0, 80)}` });
          return;
        }
        p.route = m.route;
        if (m.route === 'model-service' && !(await probeRoute(m.model))) {
          res.status(400).json({ error: `${m.shortName} isn’t answering right now. Pick another model for that seat.` });
          return;
        }
      }
      // Unique display names so agents can tell players apart.
      const seen = new Map<string, number>();
      for (const p of cfg.participants) {
        const n = (seen.get(p.name) ?? 0) + 1;
        seen.set(p.name, n);
        if (n > 1) p.name = `${p.name} (${n})`.slice(0, 48);
      }
      const active = [...runners.values()].find((r) => ['pending', 'running', 'paused', 'stopping'].includes(r.status));
      if (active) {
        res.status(409).json({ error: 'Another evaluation is still running. Stop it or wait for it to finish.', evaluationId: active.id });
        return;
      }
      if (!cfg.memoryEnabled) cfg.memorySnapshotFrom = null;
      if (cfg.memorySnapshotFrom && !(await store.getEvaluation(cfg.memorySnapshotFrom))) {
        res.status(400).json({ error: 'The table to continue from no longer exists' });
        return;
      }
      const id = randomUUID();
      await store.createEvaluation(id, cfg);
      const runner = new EvaluationRunner(id, cfg, store);
      runners.set(id, runner);
      void runner.run();
      res.status(201).json({ id });
    } catch (err) {
      fail(res, err, 'start the evaluation');
    }
  });

  app.get('/api/evaluations/:id', async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    try {
      const evaluation = await store.getEvaluation(id.data);
      if (!evaluation) {
        res.status(404).json({ error: 'Evaluation not found' });
        return;
      }
      const runner = runners.get(id.data);
      if (runner) {
        evaluation.status = runner.status;
        evaluation.currentGameId = runner.currentGameId;
      }
      const games = await store.listGames(id.data);
      res.json({
        evaluation,
        games,
        agentStates: runner ? Object.fromEntries(runner.agentStates) : {},
        canAsk: !!runner,
      });
    } catch (err) {
      fail(res, err, 'load the evaluation');
    }
  });

  for (const op of ['pause', 'resume', 'stop'] as const) {
    app.post(`/api/evaluations/:id/${op}`, sameOrigin, (req, res) => {
      const id = idParam.safeParse(req.params.id);
      const runner = id.success ? runners.get(id.data) : undefined;
      if (!runner) {
        res.status(404).json({ error: 'This evaluation is not running' });
        return;
      }
      runner[op]();
      res.json({ status: runner.status });
    });
  }

  app.post('/api/evaluations/:id/participants/:pid/ask', sameOrigin, async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    const pid = z.string().regex(/^p[1-6]$/).safeParse(req.params.pid);
    if (!id.success || !pid.success) {
      res.status(400).json({ error: 'Invalid player' });
      return;
    }
    let body: unknown;
    try {
      body = await jsonBody(req);
    } catch {
      res.status(400).json({ error: 'Invalid request body' });
      return;
    }
    const q = askSchema.safeParse(body);
    if (!q.success) {
      res.status(400).json({ error: 'Ask a question of up to 500 characters' });
      return;
    }
    const runner = runners.get(id.data);
    if (!runner) {
      res.status(409).json({ error: "Players can only be asked while their evaluation is loaded on the server. This one has ended and its players' working memory is gone." });
      return;
    }
    try {
      res.json(await runner.ask(pid.data, q.data.question));
    } catch (err) {
      fail(res, err, 'ask the player');
    }
  });

  app.get('/api/games/:id/events', async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    try {
      const live = liveGames.get(id.data);
      res.json(live ? live.events : await store.gameEvents(id.data));
    } catch (err) {
      fail(res, err, 'load game events');
    }
  });

  /** Server-sent events: full history from `from`, then live events until the game ends. */
  app.get('/api/games/:id/stream', async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    const from = z.coerce.number().int().min(0).catch(0).parse(req.query.from);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();
    const send = (e: StoredEvent) => res.write(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`);
    const live = liveGames.get(id.data);
    try {
      if (!live) {
        for (const e of await store.gameEvents(id.data, from)) send(e);
        res.write('event: end\ndata: {}\n\n');
        res.end();
        return;
      }
      let last = from - 1;
      const unsubscribe = live.subscribe((e) => {
        if (e.seq > last) {
          last = e.seq;
          send(e);
        }
      });
      for (const e of live.events.slice(from)) {
        if (e.seq > last) {
          last = e.seq;
          send(e);
        }
      }
      const heartbeat = setInterval(() => {
        res.write(': ping\n\n');
        if (live.closed && !liveGames.has(id.data)) {
          res.write('event: end\ndata: {}\n\n');
          cleanup();
          res.end();
        }
      }, 10_000);
      const cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
      };
      req.on('close', cleanup);
    } catch (err) {
      console.error('[poker] stream failed', err instanceof Error ? err.message : err);
      res.end();
    }
  });

  app.get('/api/evaluations/:id/memories', async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    try {
      const [memories, events, influenceEvents] = await Promise.all([
        store.loadMemories(id.data),
        store.memoryEvents(id.data),
        store.evaluationEvents(id.data, ['memory_influence']),
      ]);
      const influences: MemoryInfluenceRecord[] = influenceEvents.flatMap((s) =>
        s.event.type === 'memory_influence' ? [{ ...s.event, gameId: s.gameId, seq: s.seq }] : [],
      );
      res.json({ memories, events, influences });
    } catch (err) {
      fail(res, err, 'load memories');
    }
  });

  app.get('/api/evaluations/:id/stats', async (req, res) => {
    const id = idParam.safeParse(req.params.id);
    if (!id.success) {
      res.status(400).json({ error: 'Invalid id' });
      return;
    }
    try {
      const evaluation = await store.getEvaluation(id.data);
      if (!evaluation) {
        res.status(404).json({ error: 'Evaluation not found' });
        return;
      }
      const [games, events, memoryEvents] = await Promise.all([
        store.listGames(id.data),
        store.evaluationEvents(id.data, ['game_start', 'hand_start', 'hole_cards', 'action', 'showdown', 'pot_awarded', 'hand_end', 'game_end', 'invalid_action', 'agent_failure', 'inference']),
        store.memoryEvents(id.data),
      ]);
      res.json(computeStats(evaluation, games, events, memoryEvents));
    } catch (err) {
      fail(res, err, 'compute statistics');
    }
  });
}
