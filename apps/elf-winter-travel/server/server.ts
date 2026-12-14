import { analytics, createApp, lakebase, server } from '@databricks/appkit';
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import {
  PropertySnapshotSchema,
  SORTS,
  SearchSpecSchema,
  TripDetailsSchema,
  normalizeSpec,
  type Brochure,
} from '../shared/travel';
import { generateBrochure, loadContext, matchNarrative, resultsIntro, templateBrochure } from './brochure';
import { interpret } from './interpret';
import { searchProperties, type RunQuery } from './search';
import * as store from './store';

/* ------------------------------------------------------------------ */
/* Request helpers                                                     */
/* ------------------------------------------------------------------ */

const header = (req: Request, name: string) => {
  const v = req.headers[name];
  return (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
};

/** The signed-in user from the Databricks Apps proxy. No fallback identity. */
function userOf(req: Request): { id: string; name: string } | null {
  const id = header(req, 'x-forwarded-email') ?? header(req, 'x-forwarded-user');
  if (!id) return null;
  const name = header(req, 'x-forwarded-preferred-username') ?? id;
  return { id, name };
}

const hostname = (value: string | undefined) => {
  if (!value) return undefined;
  try {
    return new URL(value.includes('://') ? value : `http://${value}`).hostname.toLowerCase();
  } catch {
    return undefined;
  }
};

/** Rejects cross-site state changes: Origin (when present) must match the app's own host. */
function sameOrigin(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = header(req, 'origin');
  if (!origin) return next();
  const expected = hostname(header(req, 'x-forwarded-host')?.split(',')[0]) ?? hostname(header(req, 'host'));
  if (expected && hostname(origin) === expected) return next();
  res.status(403).json({ error: 'Request blocked' });
}

function fail(res: Response, err: unknown, message: string, status = 500) {
  console.error(message, err instanceof Error ? err.message : String(err));
  if (!res.headersSent) res.status(status).json({ error: message });
}

/** Long-running AI work: flush headers, heartbeat, then one JSON line (errors go in the body). */
async function streamResult(res: Response, work: () => Promise<unknown>) {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.flushHeaders();
  const heartbeat = setInterval(() => res.write('\n'), 10_000);
  try {
    res.end(`${JSON.stringify(await work())}\n`);
  } catch (err) {
    console.error('Streamed request failed:', err instanceof Error ? err.message : String(err));
    res.end(`${JSON.stringify({ error: 'We could not finish this request. Please try again.' })}\n`);
  } finally {
    clearInterval(heartbeat);
  }
}

/* ------------------------------------------------------------------ */
/* Schemas                                                             */
/* ------------------------------------------------------------------ */

const InterpretBody = z.object({ query: z.string().trim().min(2).max(600), previous: SearchSpecSchema.nullable().optional() });
const SearchBody = z.object({
  spec: SearchSpecSchema,
  sort: z.enum(SORTS).default('best'),
  page: z.number().int().min(0).max(50).default(0),
  pageSize: z.number().int().min(1).max(48).default(13),
});
const IntroBody = z.object({ query: z.string().max(600), summary: z.string().max(600), total: z.number().int().min(0), top: z.array(z.string().max(120)).max(5) });
const NarrativeBody = z.object({ query: z.string().max(600), spec: SearchSpecSchema, propertyId: z.number().int().positive() });
const CreatePlanBody = z.object({
  title: z.string().trim().min(1).max(120),
  query: z.string().max(600),
  spec: SearchSpecSchema,
  property: PropertySnapshotSchema,
  trip: TripDetailsSchema,
});
const UpdatePlanBody = z.object({ title: z.string().trim().min(1).max(120).optional(), trip: TripDetailsSchema.optional() });
const IdParam = z.string().uuid();
const RefParam = z.string().regex(/^ELF-[A-Z0-9]{6}$/);
const PropertyIdParam = z.coerce.number().int().positive();

/* ------------------------------------------------------------------ */
/* App                                                                 */
/* ------------------------------------------------------------------ */

await createApp({
  plugins: [server(), analytics(), lakebase({ pool: { max: 10 } })],
  async onPluginsReady(appkit) {
    let dbReady = false;
    try {
      await store.initStore(appkit.lakebase);
      dbReady = true;
    } catch (err) {
      console.error('Lakebase initialisation failed; saved holidays are unavailable:', err instanceof Error ? err.message : String(err));
    }
    const db = appkit.lakebase;

    appkit.server.extend((app) => {
      app.use('/api', sameOrigin);

      /** Saved-holiday routes need a signed-in user and a ready database. */
      const withUser = (handler: (req: Request, res: Response, user: { id: string; name: string }) => Promise<void>) =>
        async (req: Request, res: Response) => {
          const user = userOf(req);
          if (!user) return void res.status(401).json({ error: 'Sign in to save holidays' });
          if (!dbReady) return void res.status(503).json({ error: 'Saved holidays are unavailable right now' });
          try {
            await handler(req, res, user);
          } catch (err) {
            fail(res, err, 'Something went wrong with your saved holidays');
          }
        };

      const runner = (req: Request): RunQuery => (statement, params) => appkit.asUser(req).analytics.query(statement, params);

      app.get('/api/config', (_req, res) => {
        const day = Number(process.env.ADVENT_DAY);
        res.json({ day: Number.isInteger(day) && day >= 1 && day <= 24 ? day : null });
      });

      app.get('/api/me', (req, res) => {
        const user = userOf(req);
        res.json({ signedIn: !!user, name: user?.name ?? null });
      });

      /* Search ------------------------------------------------------- */

      app.post('/api/interpret', async (req, res) => {
        const body = InterpretBody.safeParse(req.body);
        if (!body.success) return void res.status(400).json({ error: 'Please describe your escape in a few words' });
        try {
          const previous = body.data.previous ? normalizeSpec(body.data.previous) : null;
          const result = await appkit.asUser(req).run(() => interpret(body.data.query, previous));
          res.json(result);
        } catch (err) {
          fail(res, err, 'We could not read that request');
        }
      });

      app.post('/api/search', async (req, res) => {
        const body = SearchBody.safeParse(req.body);
        if (!body.success) return void res.status(400).json({ error: 'Invalid search' });
        try {
          const spec = normalizeSpec(body.data.spec);
          const principal = userOf(req)?.id ?? 'anonymous';
          res.json(await searchProperties(runner(req), principal, spec, body.data.sort, body.data.page, body.data.pageSize));
        } catch (err) {
          fail(res, err, 'The catalogue search failed. Please try again.');
        }
      });

      app.post('/api/intro', async (req, res) => {
        const body = IntroBody.safeParse(req.body);
        if (!body.success) return void res.status(400).json({ error: 'Invalid request' });
        const { query, summary, total, top } = body.data;
        const text = await appkit.asUser(req).run(() => resultsIntro(query, summary, total, top)).catch(() => null);
        res.json({ text });
      });

      app.post('/api/match-narrative', async (req, res) => {
        const body = NarrativeBody.safeParse(req.body);
        if (!body.success) return void res.status(400).json({ error: 'Invalid request' });
        try {
          const text = await appkit.asUser(req).run(async () => {
            const ctx = await loadContext(runner(req), body.data.propertyId);
            return ctx ? matchNarrative(body.data.query, normalizeSpec(body.data.spec), ctx.detail) : null;
          });
          res.json({ text });
        } catch (err) {
          console.warn('match narrative failed', err instanceof Error ? err.message : String(err));
          res.json({ text: null });
        }
      });

      /* Saved properties --------------------------------------------- */

      app.get('/api/saved', withUser(async (_req, res, user) => {
        res.json({ saved: await store.listSaved(db, user.id) });
      }));
      app.post('/api/saved', withUser(async (req, res, user) => {
        const body = PropertySnapshotSchema.safeParse(req.body);
        if (!body.success) return void res.status(400).json({ error: 'Invalid property' });
        await store.saveProperty(db, user.id, body.data);
        res.json({ ok: true });
      }));
      app.delete('/api/saved/:id', withUser(async (req, res, user) => {
        const id = PropertyIdParam.safeParse(req.params.id);
        if (!id.success) return void res.status(400).json({ error: 'Invalid property' });
        await store.unsaveProperty(db, user.id, id.data);
        res.json({ ok: true });
      }));

      /* Holiday plans -------------------------------------------------- */

      app.get('/api/plans', withUser(async (_req, res, user) => {
        res.json({ plans: await store.listPlans(db, user.id) });
      }));
      app.get('/api/plans/:id', withUser(async (req, res, user) => {
        const id = IdParam.safeParse(req.params.id);
        const plan = id.success ? await store.getPlan(db, user.id, id.data) : null;
        if (!plan) return void res.status(404).json({ error: 'Holiday not found' });
        res.json({ plan });
      }));
      app.post('/api/plans', withUser(async (req, res, user) => {
        const body = CreatePlanBody.safeParse(req.body);
        if (!body.success) return void res.status(400).json({ error: 'Invalid holiday' });
        res.json({ plan: await store.createPlan(db, user.id, { ...body.data, spec: normalizeSpec(body.data.spec) }) });
      }));
      app.patch('/api/plans/:id', withUser(async (req, res, user) => {
        const id = IdParam.safeParse(req.params.id);
        const body = UpdatePlanBody.safeParse(req.body);
        if (!id.success || !body.success) return void res.status(400).json({ error: 'Invalid update' });
        const plan = await store.updatePlan(db, user.id, id.data, body.data);
        if (!plan) return void res.status(404).json({ error: 'Holiday not found' });
        res.json({ plan });
      }));
      app.delete('/api/plans/:id', withUser(async (req, res, user) => {
        const id = IdParam.safeParse(req.params.id);
        if (!id.success) return void res.status(400).json({ error: 'Invalid holiday' });
        await store.deletePlan(db, user.id, id.data);
        res.json({ ok: true });
      }));

      app.post('/api/plans/:id/brochure', withUser(async (req, res, user) => {
        const id = IdParam.safeParse(req.params.id);
        const plan = id.success ? await store.getPlan(db, user.id, id.data) : null;
        if (!plan) return void res.status(404).json({ error: 'Holiday not found' });
        await streamResult(res, async () => {
          const result = await appkit.asUser(req).run(async () => {
            const ctx = await loadContext(runner(req), plan.property.propertyId);
            if (!ctx) throw new Error('Property not found in the catalogue');
            try {
              const { brochure, sources } = await generateBrochure({ query: plan.query, spec: plan.spec, trip: plan.trip, ...ctx });
              return { brochure, sourceCount: sources.length, notice: null };
            } catch (err) {
              console.warn('AI brochure failed, using template:', err instanceof Error ? err.message : String(err));
              const brochure: Brochure = templateBrochure({ spec: plan.spec, trip: plan.trip, ...ctx });
              return { brochure, sourceCount: ctx.facts.length, notice: 'Our AI editor is unavailable, so this brochure was assembled directly from the catalogue and guide.' };
            }
          });
          const saved = await store.updatePlan(db, user.id, plan.id, { brochure: result.brochure });
          return { plan: saved, notice: result.notice };
        });
      }));

      app.post('/api/plans/:id/reserve', withUser(async (req, res, user) => {
        const id = IdParam.safeParse(req.params.id);
        const plan = id.success ? await store.getPlan(db, user.id, id.data) : null;
        if (!plan) return void res.status(404).json({ error: 'Holiday not found' });
        res.json({ reservation: await store.reservePlan(db, user.id, user.name, plan) });
      }));

      /* Simulated reservations ---------------------------------------- */

      app.get('/api/reservations', withUser(async (_req, res, user) => {
        res.json({ reservations: await store.listReservations(db, user.id) });
      }));
      app.get('/api/reservations/:ref', withUser(async (req, res, user) => {
        const ref = RefParam.safeParse(req.params.ref);
        const reservation = ref.success ? await store.getReservation(db, user.id, ref.data) : null;
        if (!reservation) return void res.status(404).json({ error: 'Voucher not found' });
        res.json({ reservation });
      }));

      /* Travel preferences -------------------------------------------- */

      app.get('/api/prefs', withUser(async (_req, res, user) => {
        res.json({ prefs: await store.getPreferences(db, user.id) });
      }));
      app.put('/api/prefs', withUser(async (req, res, user) => {
        const body = store.PreferencesSchema.safeParse(req.body);
        if (!body.success) return void res.status(400).json({ error: 'Invalid preferences' });
        await store.setPreferences(db, user.id, body.data);
        res.json({ ok: true });
      }));
    });
  },
});
