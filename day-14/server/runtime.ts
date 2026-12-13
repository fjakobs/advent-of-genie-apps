import { randomUUID } from 'node:crypto';
import type { Application, NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import type { AgentPlan, RecoveryAction } from '../shared/sim-types';
import { ActionSchema, diagnose } from './agent';
import type { Persistence } from './persistence';
import { Simulation } from './sim/engine';
import { SCENARIO } from './sim/scenario';

const SPEEDS = [1, 4, 16, 60] as const;
const TICK_MS = 50;
const BROADCAST_MS = 200;
const SAVE_MS = 5000;

export class SimRuntime {
  sim!: Simulation;
  private clients = new Set<Response>();
  private acc = 0;
  private last = Date.now();
  private plans = new Map<number, { runId: string; actions: RecoveryAction[] }>();
  private localPlanId = 1_000_000;

  constructor(private db: Persistence) {}

  private makeSim(runId: string) {
    return new Simulation(runId, {
      onTelemetry: (t) => this.db.saveTelemetry(runId, t),
      onIncident: (i) => this.db.saveIncident(runId, i),
    });
  }

  async start() {
    let restored = false;
    try {
      await this.db.init();
      const prev = await this.db.latestActiveRun();
      if (prev) {
        this.sim = this.makeSim(prev.runId);
        this.sim.restore(prev.state);
        restored = true;
      }
    } catch (err) {
      this.db.ok = false;
      this.db.message = 'Lakebase unavailable; running in memory';
      console.error('[persistence] init failed:', err instanceof Error ? err.message : err);
    }
    if (!restored) await this.reset();
    setInterval(() => this.tick(), TICK_MS);
    setInterval(() => this.broadcast(), BROADCAST_MS);
    setInterval(() => this.db.saveState(this.sim.runId, this.sim.simMinute, this.sim.serialize()), SAVE_MS);
  }

  async reset() {
    const runId = `run-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}-${randomUUID().slice(0, 6)}`;
    this.sim = this.makeSim(runId);
    this.acc = 0;
    try {
      await this.db.createRun(runId);
      this.db.saveState(runId, 0, this.sim.serialize());
    } catch (err) {
      this.db.ok = false;
      this.db.message = 'Lakebase unavailable; running in memory';
      console.error('[persistence] createRun failed:', err instanceof Error ? err.message : err);
    }
  }

  private tick() {
    const now = Date.now();
    const realDt = Math.min(0.5, (now - this.last) / 1000);
    this.last = now;
    if (this.sim.paused || this.sim.phase === 'departed') return;
    this.acc += realDt * this.sim.speed;
    let steps = 0;
    while (this.acc >= SCENARIO.dt && steps < 400) {
      this.sim.step(SCENARIO.dt);
      this.acc -= SCENARIO.dt;
      steps++;
    }
  }

  snapshot() {
    return this.sim.snapshot({ ok: this.db.ok, message: this.db.message });
  }

  private broadcast() {
    if (!this.clients.size) return;
    const data = `data: ${JSON.stringify(this.snapshot())}\n\n`;
    for (const c of this.clients) c.write(data);
  }

  routes(app: Application) {
    const sameOrigin = (req: Request, res: Response, next: NextFunction) => {
      const origin = req.header('origin');
      if (origin) {
        const host = (req.header('x-forwarded-host') ?? req.header('host') ?? '').split(',')[0]?.trim().split(':')[0] ?? '';
        let originHost = '';
        try {
          originHost = new URL(origin).hostname;
        } catch {
          originHost = '';
        }
        if (!host || originHost !== host) {
          res.status(403).json({ error: 'Cross-origin request rejected' });
          return;
        }
      }
      next();
    };

    app.get('/api/sim/state', (_req, res) => {
      res.json(this.snapshot());
    });

    app.get('/api/sim/stream', (req, res) => {
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders();
      res.write(`data: ${JSON.stringify(this.snapshot())}\n\n`);
      this.clients.add(res);
      req.on('close', () => this.clients.delete(res));
    });

    const Control = z.discriminatedUnion('command', [
      z.object({ command: z.literal('pause') }),
      z.object({ command: z.literal('resume') }),
      z.object({ command: z.literal('reset') }),
      z.object({ command: z.literal('launch') }),
      z.object({ command: z.literal('speed'), speed: z.union(SPEEDS.map((s) => z.literal(s))) }),
    ]);
    app.post('/api/sim/control', sameOrigin, async (req, res) => {
      const p = Control.safeParse(req.body);
      if (!p.success) {
        res.status(400).json({ error: 'Invalid command' });
        return;
      }
      const c = p.data;
      if (c.command === 'pause') this.sim.paused = true;
      if (c.command === 'resume') this.sim.paused = false;
      if (c.command === 'speed') this.sim.speed = c.speed;
      if (c.command === 'launch' && !this.sim.launch()) {
        res.status(409).json({ error: 'The sleigh is not fully loaded yet.' });
        return;
      }
      if (c.command === 'reset') await this.reset();
      res.json(this.snapshot());
    });

    const Incident = z.object({ type: z.enum(['energy_crisis', 'factory_breakdown', 'wrapping_bottleneck']) });
    app.post('/api/sim/incident', sameOrigin, (req, res) => {
      const p = Incident.safeParse(req.body);
      if (!p.success) {
        res.status(400).json({ error: 'Invalid incident' });
        return;
      }
      const r = this.sim.inject(p.data.type);
      if (!r.ok) {
        res.status(409).json({ error: r.reason });
        return;
      }
      res.json({ ok: true });
    });

    app.post('/api/sim/action', sameOrigin, (req, res) => {
      const p = z.object({ action: ActionSchema }).safeParse(req.body);
      if (!p.success) {
        res.status(400).json({ error: 'Invalid action' });
        return;
      }
      const v = this.sim.apply(p.data.action);
      if (!v.valid) {
        res.status(409).json({ error: v.reason });
        return;
      }
      res.json(v);
    });

    // AI diagnosis: streamed with heartbeats because model calls can exceed the proxy's 60 s header timeout.
    app.post('/api/agent/diagnose', sameOrigin, (_req, res) => {
      res.setHeader('Content-Type', 'application/x-ndjson');
      res.flushHeaders();
      const heartbeat = setInterval(() => res.write('\n'), 10_000);
      const sim = this.sim;
      const minute = sim.simMinute;
      void (async () => {
        try {
          const { plan, telemetry, model } = await diagnose(sim);
          const validated = plan.actions.map((a) =>
            a.action
              ? { ...sim.validate(a.action), rationale: a.rationale }
              : { action: { type: 'activate_battery' as const }, valid: false, reason: `Unsupported action: ${JSON.stringify(a.raw).slice(0, 80)}`, rationale: a.rationale },
          );
          const actions = plan.actions.flatMap((a) => (a.action ? [a.action] : []));
          let id: number;
          try {
            id = await this.db.createIntervention({ runId: sim.runId, minute, source: 'ai-agent', model, telemetry, diagnosis: { diagnosis: plan.diagnosis, rootCause: plan.rootCause, bottlenecks: plan.bottlenecks }, plan: { actions, expectedOutcome: plan.expectedOutcome, risk: plan.risk }, validation: validated });
          } catch (err) {
            console.error('[persistence] intervention insert failed:', err instanceof Error ? err.message : err);
            id = ++this.localPlanId;
          }
          this.plans.set(id, { runId: sim.runId, actions });
          const out: AgentPlan = {
            interventionId: id,
            simMinute: minute,
            diagnosis: plan.diagnosis,
            rootCause: plan.rootCause,
            bottlenecks: plan.bottlenecks,
            expectedOutcome: plan.expectedOutcome,
            risk: plan.risk,
            actions: validated,
            model,
          };
          res.end(JSON.stringify({ plan: out }) + '\n');
        } catch (err) {
          console.error('[agent] diagnosis failed:', err instanceof Error ? err.message : err);
          res.end(JSON.stringify({ error: 'The operations agent could not produce a plan. Try again.' }) + '\n');
        } finally {
          clearInterval(heartbeat);
        }
      })();
    });

    app.post('/api/agent/apply', sameOrigin, async (req, res) => {
      const p = z.object({ interventionId: z.number().int().positive() }).safeParse(req.body);
      if (!p.success) {
        res.status(400).json({ error: 'Invalid plan id' });
        return;
      }
      const id = p.data.interventionId;
      let actions = this.plans.get(id)?.runId === this.sim.runId ? this.plans.get(id)?.actions : undefined;
      if (!actions) {
        try {
          const stored = z.object({ actions: z.array(ActionSchema) }).safeParse(await this.db.getInterventionPlan(id, this.sim.runId));
          if (stored.success) actions = stored.data.actions;
        } catch (err) {
          console.error('[persistence] plan lookup failed:', err instanceof Error ? err.message : err);
        }
      }
      if (!actions) {
        res.status(404).json({ error: 'This plan belongs to a previous run or no longer exists.' });
        return;
      }
      // Re-validate against the state right now; the world may have moved on since the diagnosis.
      const results = actions.map((a) => this.sim.apply(a));
      const applied = results.filter((r) => r.valid).length;
      this.sim.lastIntervention = { id, minute: this.sim.simMinute, applied, rejected: results.length - applied };
      this.db.markApplied(id, this.sim.simMinute, results);
      res.json({ results, applied });
    });
  }
}
