import express, { type Application, type Request, type Response } from 'express';
import { z } from 'zod';
import { loadIncident, logEvent, upsertIncident, type Db } from './lib/db';
import {
  classifyCandidates,
  draftActions,
  extractIdentifiers,
  extractionSchema,
  prioritizePlan,
  summarizeImpact,
  type Impact,
  type MatchedProduct,
} from './lib/investigation';
import { publishToSlack } from './lib/slack';
import { actorOf, HttpError, sameOriginGuard, type WsPost } from './lib/security';
import { getImpact, getRecall, searchCatalog, type RunSql } from './lib/warehouse';

interface Deps {
  db: Db;
  runAsUser: (req: Request) => RunSql;
  postAsUser: (req: Request) => WsPost;
}

const recallIdParam = z.coerce.number().int().positive().max(10_000_000);
const approveBody = z.object({ actionIds: z.array(z.string().min(1).max(120)).min(1).max(50) });
const matchesSchema = z.object({ products: z.array(z.custom<MatchedProduct>()) });
const impactSchema = z.custom<Impact>((v) => typeof v === 'object' && v !== null && 'totals' in v);

function handle(fn: (req: Request, res: Response) => Promise<void>) {
  return (req: Request, res: Response) => {
    fn(req, res).catch((err: unknown) => {
      if (err instanceof HttpError) {
        if (err.message !== err.publicMessage) console.error(`[api] ${req.method} ${req.path}: ${err.message}`);
        res.status(err.status).json({ error: err.publicMessage });
        return;
      }
      console.error(`[api] ${req.method} ${req.path} failed`, err);
      res.status(500).json({ error: 'Something went wrong. Try again.' });
    });
  };
}

function recallIdOf(req: Request): number {
  const parsed = recallIdParam.safeParse(req.params.recallId);
  if (!parsed.success) throw new HttpError(400, 'Invalid recall.');
  return parsed.data;
}

async function requireRecall(run: RunSql, recallId: number) {
  const found = await getRecall(run, recallId);
  if (!found) throw new HttpError(404, 'Recall not found.');
  return found;
}

export function registerRoutes(app: Application, { db, runAsUser, postAsUser }: Deps) {
  const api = express.Router();
  api.use(express.json({ limit: '100kb' }));
  api.use(sameOriginGuard);

  api.get('/config', (req, res) => {
    res.json({
      slackConnection: process.env.SLACK_MCP_SERVICE ?? null,
      slackChannel: process.env.SLACK_CHANNEL_NAME ?? process.env.SLACK_CHANNEL ?? null,
      model: process.env.DATABRICKS_SERVING_ENDPOINT_NAME ?? null,
      user: req.header('x-forwarded-email') ?? null,
    });
  });

  api.get(
    '/incidents/:recallId',
    handle(async (req, res) => {
      res.json(await loadIncident(db, recallIdOf(req)));
    }),
  );

  // Step 1 — AI extracts product identifiers from the official recall text.
  api.post(
    '/incidents/:recallId/extract',
    handle(async (req, res) => {
      const recallId = recallIdOf(req);
      const post = postAsUser(req);
      const run = runAsUser(req);
      const { recall, products } = await requireRecall(run, recallId);
      const { data, meta } = await extractIdentifiers(post, recall, products);
      const extraction = { ...data, meta };
      await upsertIncident(db, recallId, { phase: 'investigating', extraction, matches: null, impact: null, plan: null });
      await db.query(`DELETE FROM recall_ops.actions WHERE recall_id = $1`, [recallId]);
      await logEvent(db, recallId, 'ai', actorOf(req), `AI extracted ${data.search_terms.length} search terms from recall ${recall.recall_number}`, meta);
      res.json(extraction);
    }),
  );

  // Step 2 — SQL candidate search over the catalog + AI classification with evidence.
  api.post(
    '/incidents/:recallId/match',
    handle(async (req, res) => {
      const recallId = recallIdOf(req);
      const post = postAsUser(req);
      const run = runAsUser(req);
      const incident = await loadIncident(db, recallId);
      const extraction = extractionSchema.safeParse(incident.extraction);
      if (!extraction.success) throw new HttpError(409, 'Run the identifier extraction first.');
      const { recall } = await requireRecall(run, recallId);
      const e = extraction.data;
      const terms = [...e.search_terms, ...e.brands, ...e.manufacturers, ...e.model_numbers];
      const sqlStarted = Date.now();
      const candidates = await searchCatalog(run, terms);
      const sqlMs = Date.now() - sqlStarted;
      if (candidates.length === 0) {
        const matches = { products: [], candidatesSearched: 0, terms, sqlMs, meta: null };
        await upsertIncident(db, recallId, { matches });
        await logEvent(db, recallId, 'sql', actorOf(req), 'Catalog search found no candidate products');
        res.json(matches);
        return;
      }
      const { matched, meta } = await classifyCandidates(post, e, recall, candidates);
      const matches = { products: matched, candidatesSearched: candidates.length, terms, sqlMs, meta };
      await upsertIncident(db, recallId, { matches });
      const c = matched.filter((m) => m.verdict === 'confirmed').length;
      const p = matched.filter((m) => m.verdict === 'potential').length;
      await logEvent(db, recallId, 'ai', actorOf(req), `AI reviewed ${matched.length} catalog candidates: ${c} confirmed, ${p} need review`, meta);
      res.json(matches);
    }),
  );

  // Step 3 — operational impact from inventory and shipments.
  api.post(
    '/incidents/:recallId/impact',
    handle(async (req, res) => {
      const recallId = recallIdOf(req);
      const run = runAsUser(req);
      const incident = await loadIncident(db, recallId);
      const matches = matchesSchema.safeParse(incident.matches);
      if (!matches.success) throw new HttpError(409, 'Run the catalog match first.');
      const flagged = matches.data.products.filter((m) => m.verdict !== 'unaffected').map((m) => m.product_id);
      const started = Date.now();
      const data = flagged.length ? await getImpact(run, flagged) : { inventory: [], shipments: [], inTransit: [], warehouses: [] };
      const impact = { ...summarizeImpact(data, matches.data.products), sqlMs: Date.now() - started };
      await upsertIncident(db, recallId, { impact, phase: 'investigated' });
      await logEvent(
        db,
        recallId,
        'sql',
        actorOf(req),
        `Impact traced: ${impact.totals.confirmed_on_hand.toLocaleString('en-US')} units in ${impact.totals.warehouses_affected} distribution centers, ${impact.totals.in_transit_shipments} shipments in transit`,
      );
      res.json(impact);
    }),
  );

  // Step 4 — AI prioritizes a response plan built from the traced impact.
  api.post(
    '/incidents/:recallId/plan',
    handle(async (req, res) => {
      const recallId = recallIdOf(req);
      const post = postAsUser(req);
      const run = runAsUser(req);
      const incident = await loadIncident(db, recallId);
      const impact = impactSchema.safeParse(incident.impact);
      const extraction = extractionSchema.safeParse(incident.extraction);
      if (!impact.success || !extraction.success) throw new HttpError(409, 'Finish the investigation first.');
      const { recall } = await requireRecall(run, recallId);
      const drafts = draftActions(recallId, impact.data);
      const { data, meta } = await prioritizePlan(post, recall, extraction.data, impact.data, drafts);
      const ranked = new Map(data.actions.map((a) => [a.id, a]));
      const ordered = drafts
        .map((d, i) => ({ d, r: ranked.get(d.id), i }))
        .sort((a, b) => (a.r?.priority ?? 'P3').localeCompare(b.r?.priority ?? 'P3') || (a.r?.order ?? 99) - (b.r?.order ?? 99) || a.i - b.i);
      await db.query(`DELETE FROM recall_ops.actions WHERE recall_id = $1`, [recallId]);
      for (const [seq, { d, r }] of ordered.entries()) {
        await db.query(
          `INSERT INTO recall_ops.actions (id, recall_id, seq, priority, kind, title, detail, rationale, warehouse_id, quantity)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [d.id, recallId, seq, r?.priority ?? 'P3', d.kind, d.title, d.detail, r?.rationale ?? null, d.warehouse_id, d.quantity],
        );
      }
      await upsertIncident(db, recallId, { plan: { headline: data.headline, summary: data.summary, meta }, phase: 'planned' });
      await logEvent(db, recallId, 'ai', actorOf(req), `AI proposed a ${drafts.length}-step response plan`, meta);
      res.json(await loadIncident(db, recallId));
    }),
  );

  api.post(
    '/incidents/:recallId/approve',
    handle(async (req, res) => {
      const recallId = recallIdOf(req);
      const body = approveBody.safeParse(req.body);
      if (!body.success) throw new HttpError(400, 'Choose at least one action to approve.');
      const actor = actorOf(req);
      const r = await db.query(
        `UPDATE recall_ops.actions SET status = 'approved', approved_by = $3, approved_at = now()
         WHERE recall_id = $1 AND id = ANY($2::text[]) AND status = 'proposed' RETURNING id`,
        [recallId, body.data.actionIds, actor],
      );
      await upsertIncident(db, recallId, { phase: 'approved' });
      await logEvent(db, recallId, 'approval', actor, `Santa approved ${r.rows.length} action${r.rows.length === 1 ? '' : 's'}`);
      res.json(await loadIncident(db, recallId));
    }),
  );

  // Executes approved containment steps against the fictional North Pole incident log.
  api.post(
    '/incidents/:recallId/execute',
    handle(async (req, res) => {
      const recallId = recallIdOf(req);
      const actor = actorOf(req);
      const r = await db.query(
        `UPDATE recall_ops.actions SET status = 'completed', completed_at = now(),
           result = jsonb_build_object('recorded', true, 'note', 'Recorded in the North Pole incident log (fictional operations data).')
         WHERE recall_id = $1 AND status = 'approved' AND kind <> 'notify_slack' RETURNING id, title`,
        [recallId],
      );
      for (const row of z.array(z.object({ id: z.string(), title: z.string() })).parse(r.rows)) {
        await logEvent(db, recallId, 'action', actor, `Completed: ${row.title}`);
      }
      await refreshPhase(db, recallId);
      res.json(await loadIncident(db, recallId));
    }),
  );

  // Publishes the incident notice to Slack through the managed MCP connection. Requires an approved Slack action.
  api.post(
    '/incidents/:recallId/slack',
    handle(async (req, res) => {
      const recallId = recallIdOf(req);
      const post = postAsUser(req);
      const actor = actorOf(req);
      const run = runAsUser(req);
      const incident = await loadIncident(db, recallId);
      const slackAction = incident.actions.find((a) => a.kind === 'notify_slack');
      if (!slackAction || (slackAction.status !== 'approved' && slackAction.status !== 'failed'))
        throw new HttpError(409, 'Approve the Slack notification before publishing.');
      const impact = impactSchema.safeParse(incident.impact);
      if (!impact.success) throw new HttpError(409, 'Finish the investigation first.');
      const { recall } = await requireRecall(run, recallId);
      const message = buildSlackMessage(recall, impact.data, incident.actions);
      try {
        const result = await publishToSlack(post, message);
        await db.query(
          `UPDATE recall_ops.actions SET status = $3, completed_at = CASE WHEN $3 = 'completed' THEN now() ELSE NULL END, result = $4::jsonb WHERE recall_id = $1 AND id = $2`,
          [recallId, slackAction.id, result.ok ? 'completed' : 'failed', JSON.stringify({ ...result, message })],
        );
        await logEvent(db, recallId, 'slack', actor, result.ok ? `Slack notice published to ${result.channel}` : `Slack reported an error posting to ${result.channel}`, result);
      } catch (err) {
        const msg = err instanceof HttpError ? err.publicMessage : 'Slack publish failed.';
        await db.query(`UPDATE recall_ops.actions SET status = 'failed', result = $3::jsonb WHERE recall_id = $1 AND id = $2`, [
          recallId,
          slackAction.id,
          JSON.stringify({ ok: false, error: msg, message }),
        ]);
        await logEvent(db, recallId, 'slack', actor, `Slack publish failed: ${msg}`);
        if (!(err instanceof HttpError)) console.error('[slack] publish failed', err);
      }
      await refreshPhase(db, recallId);
      res.json(await loadIncident(db, recallId));
    }),
  );

  api.post(
    '/incidents/:recallId/reset',
    handle(async (req, res) => {
      const recallId = recallIdOf(req);
      await db.query(`DELETE FROM recall_ops.actions WHERE recall_id = $1`, [recallId]);
      await db.query(`DELETE FROM recall_ops.events WHERE recall_id = $1`, [recallId]);
      await db.query(`DELETE FROM recall_ops.incidents WHERE recall_id = $1`, [recallId]);
      res.json(await loadIncident(db, recallId));
    }),
  );

  app.use('/api/recall', api);
}

async function refreshPhase(db: Db, recallId: number) {
  const r = await db.query(`SELECT count(*)::int total, count(*) FILTER (WHERE status = 'completed')::int done FROM recall_ops.actions WHERE recall_id = $1`, [recallId]);
  const row = z.object({ total: z.number(), done: z.number() }).parse(r.rows[0]);
  if (row.total > 0 && row.total === row.done) await upsertIncident(db, recallId, { phase: 'contained' });
  else if (row.done > 0) await upsertIncident(db, recallId, { phase: 'containing' });
}

function buildSlackMessage(
  recall: { recall_number: string; title: string; url: string; hazards: string; remedies: string },
  impact: Impact,
  actions: { kind: string; title: string; status: string; priority: string }[],
) {
  const n = (v: number) => v.toLocaleString('en-US');
  const t = impact.totals;
  const steps = actions
    .filter((a) => a.kind !== 'notify_slack')
    .map((a) => `• [${a.priority}] ${a.title} — ${a.status === 'completed' ? 'done' : a.status}`)
    .join('\n');
  const managers = impact.warehouses
    .filter((w) => w.confirmed_on_hand + w.in_transit_units + w.pending_units > 0)
    .map((w) => `• ${w.warehouse_name} (${w.warehouse_id}) manager: quarantine ${n(w.confirmed_on_hand)}, intercept ${n(w.in_transit_units)}, hold ${n(w.pending_units)}`)
    .join('\n');
  return [
    `:rotating_light: *Santa's Toy Recall Emergency — FICTIONAL SIMULATION*`,
    `*Real CPSC recall ${recall.recall_number}:* ${recall.title}`,
    `Source: ${recall.url}`,
    `*Hazard (official):* ${recall.hazards.slice(0, 280)}${recall.hazards.length > 280 ? '…' : ''}`,
    '',
    `*North Pole exposure (synthetic data, AI-assisted match — not official recall information):*`,
    `• ${t.confirmed_products} confirmed product(s), ${t.potential_products} under review`,
    `• ${n(t.confirmed_on_hand)} units in ${t.warehouses_affected} distribution centers`,
    `• ${t.in_transit_shipments} shipments (${n(t.in_transit_units)} units) already dispatched`,
    `• ${n(t.pending_units)} units queued for dispatch · ${n(t.delivered_units)} delivered`,
    '',
    `*Warehouse managers — required actions:*`,
    managers || '• None',
    '',
    `*Approved response plan:*`,
    steps || '• None',
  ].join('\n');
}
