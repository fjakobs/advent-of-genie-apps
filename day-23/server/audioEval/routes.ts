/**
 * Audio evaluation backend, /api/audio-eval. Every operation is authenticated and bound to the
 * signed-in user; handles are opaque; audio never leaves the app except to the workspace gateway.
 *
 *  GET  /capabilities          cached listening-route results for this workspace (or null)
 *  POST /probe                 job: test the audio routes (A tool, B direct, C Gemini)
 *  POST /renders               upload a rendered WAV + metadata → render handle, fingerprint, measures
 *  GET  /renders/:id           metadata + measures
 *  GET  /renders/:id/audio     the WAV (for playback and A/B after a reload)
 *  POST /listen                job: critique of a render (ears first, no score)
 *  POST /propose               job: validated performance patch for a render + verified critique
 *  POST /compare               job: blind, loudness-matched, order-swapped A/B
 *  GET  /jobs/:id              progress / result of a job
 *  GET  /reports/:runId        everything a run produced, with replay handles
 */
import type { Application, NextFunction, Request, Response } from 'express';
import { randomUUID, createHash, randomInt } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { z } from 'zod';
import { decodeWav, encodeWav, WavError, durationOf } from '../../shared/audio/wav';
import { measure, applyGain, integratedLufs, type Measures } from '../../shared/audio/measure';
import { canonical, diffPatch, PerformancePatch } from '../../shared/audio/performance';
import { GatewayCallError, RestGateway, type GatewayClient } from './gateway';
import { probeAll, PROBE_VERSION, type Capabilities } from './probe';
import { ROUTE_INFO, type RouteId } from './listeners';
import { audition, critique, judge, propose, PROMPT_VERSION, type Critique, type Judgment, type Proposal } from './judge';
import { EvalStore } from './store';
import { isRecord } from '../../shared/audio/json';

const isDev = process.env.NODE_ENV === 'development';

function ownerOf(req: Request): string | null {
  const u = req.header('x-forwarded-user')?.trim() || req.header('x-forwarded-email')?.trim();
  if (u) return u;
  return isDev ? 'local-dev-user' : null;
}

const hostname = (v: string | undefined) => {
  if (!v) return null;
  try {
    return new URL(v.includes('://') ? v : `http://${v}`).hostname.toLowerCase();
  } catch {
    return null;
  }
};

function sameOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.header('origin');
  if (origin && req.method !== 'GET') {
    const own = hostname(req.header('x-forwarded-host')?.split(',')[0]?.trim()) ?? hostname(req.header('host'));
    if (!own || hostname(origin) !== own) {
      res.status(403).json({ error: 'Request origin not allowed' });
      return;
    }
  }
  next();
}

function gatewayFor(req: Request): GatewayClient {
  const token = req.header('x-forwarded-access-token')?.trim();
  const host = process.env.DATABRICKS_HOST?.trim();
  if (!host) throw new GatewayCallError('unavailable', 'DATABRICKS_HOST is not set', 0);
  if (!token) throw new GatewayCallError('permissions', 'No user token was forwarded', 0);
  return new RestGateway(host, token);
}

const workspaceOf = () => hostname(process.env.DATABRICKS_HOST?.trim()) ?? 'unknown-workspace';

/* ───────────────────────────── schemas ───────────────────────────── */

const Handle = (p: string) => z.string().regex(new RegExp(`^${p}_[0-9a-f]{32}$`));
const RenderId = Handle('r');
const ReviewId = Handle('v');
const PatchId = Handle('p');
const RunId = z.string().regex(/^run_[0-9a-f]{32}$/);

const Section = z.strictObject({ label: z.string().max(40), start: z.number().min(0).max(600), end: z.number().min(0).max(600) });
const Check = z.strictObject({ name: z.string().max(80), pass: z.boolean(), detail: z.string().max(200) });

export const RenderMeta = z.strictObject({
  song: z.enum(['practice', 'current']),
  songKey: z.string().max(120),
  title: z.string().max(120),
  range: z.strictObject({ label: z.string().max(40), from: z.number().min(0).max(600), to: z.number().min(0).max(600) }),
  mix: z.enum(['full', 'guide', 'accompaniment']),
  speed: z.number().min(0.5).max(1.25),
  seed: z.number().int().min(0).max(2_147_483_647),
  countIn: z.literal(false),
  engineVersion: z.string().max(40),
  revision: z.string().max(80),
  patch: PerformancePatch,
  instruments: z.array(z.string().max(60)).max(12),
  scheduleHash: z.string().max(80),
  musicEnd: z.number().min(0).max(600),
  sections: z.array(Section).max(24),
  checks: z.array(Check).max(40),
  events: z.record(z.string().max(20), z.unknown()),
  faults: z.array(z.strictObject({ name: z.string().max(80), found: z.boolean(), detail: z.string().max(240) })).max(12),
  parent: z.strictObject({ renderId: RenderId.nullable(), reviewId: ReviewId.nullable(), patchId: PatchId.nullable() }),
  source: z.enum(['offline', 'live-tap']),
});
export type RenderMeta = z.infer<typeof RenderMeta>;

const UploadBody = z.strictObject({
  meta: RenderMeta,
  wav: z.string().min(8).max(11 * 1024 * 1024).regex(/^[A-Za-z0-9+/]+=*$/),
});
const ListenBody = z.strictObject({ renderId: RenderId, runId: RunId.optional() });
const ProposeBody = z.strictObject({ baseId: RenderId, reviewId: ReviewId, attempt: z.number().int().min(1).max(4).default(1), avoid: z.array(PatchId).max(4).default([]) });
const CompareBody = z.strictObject({ a: RenderId, b: RenderId, blind: z.literal(true).default(true), swapOrder: z.literal(true).default(true), runId: RunId.optional(), label: z.string().max(60).optional() });
const AuditionBody = z.strictObject({
  clips: z
    .array(z.strictObject({ label: z.string().min(1).max(40), wav: z.string().min(8).max(4 * 1024 * 1024).regex(/^[A-Za-z0-9+/]+=*$/) }))
    .min(1)
    .max(6),
});
const ProbeBody = z.strictObject({ force: z.boolean().default(false) });

interface RenderRec {
  meta: RenderMeta;
  fingerprint: string;
  bytes: number;
  duration: number;
  measures: Measures;
}
interface ReviewRec {
  renderId: string;
  route: RouteId;
  model: string;
  promptVersion: string;
  critique: Critique;
  verification: { index: number; verified: boolean; notes: string[] }[];
}
interface PatchRec {
  baseId: string;
  reviewId: string;
  model: string;
  promptVersion: string;
  proposal: Proposal;
  diff: ReturnType<typeof diffPatch>;
}
interface CompareRec {
  runId: string;
  label: string;
  a: string;
  b: string;
  identical: boolean;
  route: RouteId | null;
  loudness: { a: number; b: number; gainDb: { a: number; b: number }; matchedDiff: number } | null;
  judgments: { order: ['a' | 'b', 'a' | 'b']; preferred: 'a' | 'b' | 'none'; confidence: number; reasons: string; regressions: (Judgment['regressions'][number] & { candidate: 'a' | 'b' })[] }[];
  hardChecks: { a: boolean; b: boolean; failed: { candidate: 'a' | 'b'; name: string; detail: string }[] };
  decision: 'a' | 'b' | 'keep_previous' | 'identical';
  reason: string;
}

/* ───────────────────────────── jobs ───────────────────────────── */

interface Job {
  id: string;
  owner: string;
  status: 'working' | 'done' | 'failed';
  step: string;
  result: unknown;
  error: { kind: string; message: string } | null;
  at: number;
}
const jobs = new Map<string, Job>();
const JOB_TTL = 60 * 60_000;

function startJob(owner: string, step: string, work: (setStep: (s: string) => void) => Promise<unknown>): Job {
  for (const [id, j] of jobs) if (Date.now() - j.at > JOB_TTL) jobs.delete(id);
  const job: Job = { id: randomUUID(), owner, status: 'working', step, result: null, error: null, at: Date.now() };
  jobs.set(job.id, job);
  work((s) => (job.step = s))
    .then((r) => {
      job.result = r;
      job.status = 'done';
    })
    .catch((e: unknown) => {
      job.status = 'failed';
      job.error =
        e instanceof GatewayCallError
          ? { kind: e.kind, message: e.message }
          : e instanceof EvalError
            ? { kind: e.kind, message: e.message }
            : { kind: 'error', message: 'Audio evaluation failed' };
      if (!(e instanceof GatewayCallError) && !(e instanceof EvalError)) console.error('[audio-eval] job failed', e instanceof Error ? e.name : 'unknown');
    });
  return job;
}

class EvalError extends Error {
  constructor(
    readonly kind: 'not_found' | 'stale' | 'no_listener' | 'invalid',
    message: string
  ) {
    super(message);
  }
}

/* ───────────────────────────── capabilities ───────────────────────────── */

const CAP_TTL = 24 * 60 * 60_000;
const capKey = () => `${workspaceOf()}|${PROBE_VERSION}|${Object.values(ROUTE_INFO).map((r) => `${r.model}@${r.api}`).join(',')}`;
const capFile = () => join(tmpdir(), 'caroloke-audio-eval', `capabilities-${createHash('sha256').update(capKey()).digest('hex').slice(0, 16)}.json`);
let capCache: { key: string; caps: Capabilities } | null = null;
const CapsFile = z.object({ key: z.string(), caps: z.custom<Capabilities>((v) => isRecord(v) && typeof v.at === 'string' && Array.isArray(v.routes)) });

function cachedCaps(): Capabilities | null {
  if (capCache?.key === capKey() && Date.now() - Date.parse(capCache.caps.at) < CAP_TTL) return capCache.caps;
  try {
    const c = CapsFile.safeParse(JSON.parse(readFileSync(capFile(), 'utf8')));
    if (c.success && c.data.key === capKey() && Date.now() - Date.parse(c.data.caps.at) < CAP_TTL) {
      capCache = c.data;
      return c.data.caps;
    }
  } catch {
    /* none cached */
  }
  return null;
}
function saveCaps(caps: Capabilities) {
  capCache = { key: capKey(), caps };
  try {
    writeFileSync(capFile(), JSON.stringify(capCache), { mode: 0o600 });
  } catch {
    /* memory cache still works */
  }
}

/* ───────────────────────────── helpers ───────────────────────────── */

function verifyCritique(c: Critique, r: RenderRec): ReviewRec['verification'] {
  const present = new Set(r.meta.instruments.map((i) => i.split(':')[0]));
  const seatOf: Record<string, string> = { 'guide melody': 'guide', piano: 'piano', bass: 'bass', glockenspiel: 'glock', drum: 'drum', lead: 'lead', rhythm: 'rhythm', 'hand drums': 'hand', 'whole mix': '*' };
  return c.findings.map((f, index) => {
    const notes: string[] = [];
    let ok = true;
    const fail = (why: string) => {
      ok = false;
      notes.push(why);
    };
    if (f.end < f.start) fail('end before start');
    if (f.start > r.duration) fail('starts after the recording ends');
    const seat = seatOf[f.instrument] ?? '*';
    if (seat !== '*' && !present.has(seat)) fail(`${f.instrument} is not in this mix`);
    const sec = r.measures.sections.find((s) => f.start >= s.start && f.start < s.end);
    if (sec) notes.push(`${sec.label}: ${sec.loudness} LUFS, brightness ${sec.brightnessDb} dB`);
    return { index, verified: ok, notes };
  });
}

const hardFailures = (r: RenderRec) => {
  const f = r.meta.checks.filter((c) => !c.pass).map((c) => ({ name: c.name, detail: c.detail }));
  if (r.measures.clippedSamples > 0) f.push({ name: 'no clipping', detail: `${r.measures.clippedSamples} clipped samples` });
  if (r.measures.dropouts.count > 0) f.push({ name: 'no dropouts', detail: `${r.measures.dropouts.count} silent 50 ms windows inside the music` });
  return f;
};

/* ───────────────────────────── routes ───────────────────────────── */

export interface AudioEvalDeps {
  store?: EvalStore<RenderRec, ReviewRec, PatchRec, CompareRec>;
  clientFor?: (req: Request) => GatewayClient;
}

export function registerAudioEvalRoutes(app: Application, deps: AudioEvalDeps = {}) {
  const store = deps.store ?? new EvalStore<RenderRec, ReviewRec, PatchRec, CompareRec>();
  const clientFor = deps.clientFor ?? gatewayFor;
  const base = '/api/audio-eval';
  app.use(base, sameOrigin);
  setInterval(() => store.sweep(), 30 * 60_000).unref();

  const owner = (req: Request, res: Response): string | null => {
    const o = ownerOf(req);
    if (!o) res.status(401).json({ error: 'Sign in to use this feature' });
    return o;
  };
  const bad = (res: Response, msg = 'Invalid request') => res.status(400).json({ error: msg });
  const gw = (req: Request, res: Response): GatewayClient | null => {
    try {
      return clientFor(req);
    } catch (e) {
      res.status(e instanceof GatewayCallError && e.kind === 'permissions' ? 401 : 503).json({ error: 'Listening models are not reachable' });
      return null;
    }
  };
  const listenerRoute = (): RouteId => {
    const caps = cachedCaps();
    if (!caps) throw new EvalError('no_listener', 'Run probe() first: no listening route has been verified yet.');
    if (!caps.selected) throw new EvalError('no_listener', 'No model in this workspace passed the listening check.');
    return caps.selected;
  };

  app.get(`${base}/capabilities`, (req, res) => {
    if (!owner(req, res)) return;
    res.json({ capabilities: cachedCaps() });
  });

  app.post(`${base}/probe`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const body = ProbeBody.safeParse(req.body ?? {});
    if (!body.success) return void bad(res);
    const cached = cachedCaps();
    if (cached && !body.data.force) return void res.json({ capabilities: cached, cached: true });
    const client = gw(req, res);
    if (!client) return;
    const job = startJob(o, 'Testing listening routes', async () => {
      const caps = await probeAll(client, workspaceOf());
      saveCaps(caps);
      return { capabilities: caps, cached: false };
    });
    res.status(202).json({ jobId: job.id });
  });

  app.post(`${base}/renders`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const body = UploadBody.safeParse(req.body);
    if (!body.success) return void bad(res, 'Invalid render upload');
    const bytes = new Uint8Array(Buffer.from(body.data.wav, 'base64'));
    let pcm;
    try {
      pcm = decodeWav(bytes);
    } catch (e) {
      return void bad(res, e instanceof WavError ? e.message : 'Unreadable WAV');
    }
    const duration = durationOf(pcm);
    if (duration > 120) return void bad(res, 'Render is too long');
    const meta = body.data.meta;
    if (meta.parent.renderId && !store.renders.get(o, meta.parent.renderId)) return void res.status(404).json({ error: 'Parent render not found' });
    const fingerprint = createHash('sha256').update(bytes).digest('hex');
    const m = measure(pcm, { musicEnd: meta.musicEnd, sections: meta.sections });
    const rec = store.renders.put(o, { meta, fingerprint, bytes: bytes.length, duration, measures: m }, bytes);
    res.status(201).json(renderView(rec.id, rec.data));
  });

  const renderView = (id: string, r: RenderRec) => ({
    id,
    fingerprint: r.fingerprint,
    duration: Math.round(r.duration * 1000) / 1000,
    revision: r.meta.revision,
    song: r.meta.song,
    songKey: r.meta.songKey,
    patch: r.meta.patch,
    instruments: r.meta.instruments,
    range: r.meta.range,
    mix: r.meta.mix,
    speed: r.meta.speed,
    seed: r.meta.seed,
    source: r.meta.source,
    checks: r.meta.checks,
    faults: r.meta.faults,
    measures: r.measures,
    parent: r.meta.parent,
    audio: `${base}/renders/${id}/audio`,
  });

  app.get(`${base}/renders/:id`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const rec = store.renders.get(o, String(req.params.id));
    if (!rec) return void res.status(404).json({ error: 'Render not found' });
    res.json(renderView(rec.id, rec.data));
  });

  app.get(`${base}/renders/:id/audio`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const bytes = store.renders.audio(o, String(req.params.id));
    if (!bytes) return void res.status(404).json({ error: 'Render not found' });
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(Buffer.from(bytes));
  });

  app.post(`${base}/listen`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const body = ListenBody.safeParse(req.body);
    if (!body.success) return void bad(res);
    const rec = store.renders.get(o, body.data.renderId);
    const bytes = store.renders.audio(o, body.data.renderId);
    if (!rec || !bytes) return void res.status(404).json({ error: 'Render not found' });
    const client = gw(req, res);
    if (!client) return;
    const job = startJob(o, 'Listening', async () => {
      const route = listenerRoute();
      const c = await critique(client, route, bytes, rec.data.meta.instruments.map((i) => i.split(':')[1] ?? i));
      const review: ReviewRec = { renderId: rec.id, route, model: ROUTE_INFO[route].model, promptVersion: PROMPT_VERSION.critique, critique: c, verification: verifyCritique(c, rec.data) };
      const saved = store.reviews.put(o, review);
      return { id: saved.id, ...review, listener: ROUTE_INFO[route] };
    });
    res.status(202).json({ jobId: job.id });
  });

  app.post(`${base}/audition`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const body = AuditionBody.safeParse(req.body);
    if (!body.success) return void bad(res);
    const clips: { label: string; wav: Uint8Array }[] = [];
    for (const c of body.data.clips) {
      const wav = new Uint8Array(Buffer.from(c.wav, 'base64'));
      try {
        if (durationOf(decodeWav(wav)) > 30) return void bad(res, 'Clip is too long');
      } catch {
        return void bad(res, 'Unreadable WAV');
      }
      clips.push({ label: c.label, wav });
    }
    const client = gw(req, res);
    if (!client) return;
    const job = startJob(o, 'Listening to instruments', async () => {
      const route = listenerRoute();
      return { route, model: ROUTE_INFO[route].model, audition: await audition(client, route, clips) };
    });
    res.status(202).json({ jobId: job.id });
  });

  app.post(`${base}/propose`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const body = ProposeBody.safeParse(req.body);
    if (!body.success) return void bad(res);
    const baseRec = store.renders.get(o, body.data.baseId);
    const review = store.reviews.get(o, body.data.reviewId);
    if (!baseRec || !review) return void res.status(404).json({ error: 'Render or review not found' });
    if (review.data.renderId !== baseRec.id) return void res.status(409).json({ error: 'That review belongs to a different render (stale result)' });
    const avoid = body.data.avoid.map((id) => store.patches.get(o, id)?.data.proposal.patch).filter(Boolean);
    const client = gw(req, res);
    if (!client) return;
    const job = startJob(o, 'Proposing a performance change', async () => {
      const verified = review.data.critique.findings.filter((_, i) => review.data.verification[i]?.verified);
      const proposal = await propose(client, {
        critique: { overall: review.data.critique.overall, aspects: review.data.critique.aspects, findings: verified },
        events: baseRec.data.meta.events,
        phrases: baseRec.data.meta.sections,
        current: baseRec.data.meta.patch,
        faults: baseRec.data.meta.faults,
        measures: { integratedLufs: baseRec.data.measures.integratedLufs, truePeakDb: baseRec.data.measures.truePeakDb, plr: baseRec.data.measures.plr, sections: baseRec.data.measures.sections },
        attempt: body.data.attempt,
        avoid: avoid.length ? avoid : null,
      });
      const patch = PerformancePatch.parse(proposal.patch);
      if (canonical(patch) === canonical(baseRec.data.meta.patch)) throw new EvalError('invalid', 'The proposal did not change anything');
      const rec: PatchRec = { baseId: baseRec.id, reviewId: review.id, model: 'system.ai.gpt-6-3-astra', promptVersion: PROMPT_VERSION.propose, proposal: { ...proposal, patch }, diff: diffPatch(baseRec.data.meta.patch, patch) };
      const saved = store.patches.put(o, rec);
      return { id: saved.id, ...rec };
    });
    res.status(202).json({ jobId: job.id });
  });

  app.post(`${base}/compare`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const body = CompareBody.safeParse(req.body);
    if (!body.success) return void bad(res);
    const a = store.renders.get(o, body.data.a);
    const b = store.renders.get(o, body.data.b);
    const wa = store.renders.audio(o, body.data.a);
    const wb = store.renders.audio(o, body.data.b);
    if (!a || !b || !wa || !wb) return void res.status(404).json({ error: 'Render not found' });
    const runId = body.data.runId ?? `run_${randomUUID().replace(/-/g, '')}`;
    const label = body.data.label ?? `${a.data.meta.range.label} @ ${a.data.meta.speed}x`;
    const failedA = hardFailures(a.data).map((f) => ({ candidate: 'a' as const, ...f }));
    const failedB = hardFailures(b.data).map((f) => ({ candidate: 'b' as const, ...f }));
    const hardChecks = { a: failedA.length === 0, b: failedB.length === 0, failed: [...failedA, ...failedB] };
    if (a.data.fingerprint === b.data.fingerprint) {
      const rec: CompareRec = { runId, label, a: a.id, b: b.id, identical: true, route: null, loudness: null, judgments: [], hardChecks, decision: 'identical', reason: 'Both handles hold byte-identical audio; no listening needed.' };
      const saved = store.compares.put(o, rec);
      return void res.json({ id: saved.id, ...rec });
    }
    if (a.data.meta.range.from !== b.data.meta.range.from || a.data.meta.range.to !== b.data.meta.range.to || a.data.meta.speed !== b.data.meta.speed)
      return void res.status(409).json({ error: 'The two renders cover different music; compare the same range and speed.' });
    const client = gw(req, res);
    if (!client) return;
    const job = startJob(o, 'Blind comparison', async (setStep) => {
      const route = listenerRoute();
      const pa = decodeWav(wa);
      const pb = decodeWav(wb);
      // Unmodified loudness first, then one constant gain on the louder clip.
      const la = integratedLufs(pa);
      const lb = integratedLufs(pb);
      const target = Math.min(la, lb);
      const ga = target - la;
      const gb = target - lb;
      const ma = encodeWav(applyGain(pa, ga));
      const mb = encodeWav(applyGain(pb, gb));
      const matchedDiff = Math.abs(integratedLufs(decodeWav(ma)) - integratedLufs(decodeWav(mb)));
      if (matchedDiff > 0.5) throw new EvalError('invalid', 'Could not match loudness within 0.5 LU');
      const aFirst = randomInt(0, 2) === 0;
      const orders: ['a' | 'b', 'a' | 'b'][] = aFirst ? [['a', 'b'], ['b', 'a']] : [['b', 'a'], ['a', 'b']];
      const clip = { a: ma, b: mb };
      const judgments: CompareRec['judgments'] = [];
      for (const [i, order] of orders.entries()) {
        setStep(`Blind listening ${i + 1} of 2`);
        const j = await judge(client, route, clip[order[0]], clip[order[1]]);
        const map = (c: 'Clip 1' | 'Clip 2') => (c === 'Clip 1' ? order[0] : order[1]);
        judgments.push({
          order,
          preferred: j.preferred === 'no preference' ? 'none' : map(j.preferred),
          confidence: j.confidence,
          reasons: j.reasons,
          regressions: j.regressions.map((r) => ({ ...r, candidate: map(r.clip) })),
        });
      }
      const prefs = judgments.map((j) => j.preferred);
      const first = prefs[0];
      const agreed: 'a' | 'b' | null = (first === 'a' || first === 'b') && prefs.every((p) => p === first) ? first : null;
      let decision: CompareRec['decision'] = 'keep_previous';
      let reason: string;
      if (!agreed) reason = `The two blind orders did not agree (${prefs.join(' / ')}); keeping the previous default.`;
      else {
        const regress = judgments.flatMap((j) => j.regressions).filter((r) => r.candidate === agreed && r.severity !== 'low');
        const checksOk = agreed === 'a' ? hardChecks.a : hardChecks.b;
        if (regress.length) reason = `Preferred ${agreed}, but the judge heard a regression in it (${regress[0]?.issue}); keeping the previous default.`;
        else if (!checksOk) reason = `Preferred ${agreed}, but it failed a hard check; keeping the previous default.`;
        else {
          decision = agreed;
          reason = agreed === 'b' ? 'Both blind orders preferred the candidate, with no regression and all hard checks passing.' : 'Both blind orders preferred the original.';
        }
      }
      const rec: CompareRec = { runId, label, a: a.id, b: b.id, identical: false, route, loudness: { a: Math.round(la * 100) / 100, b: Math.round(lb * 100) / 100, gainDb: { a: Math.round(ga * 100) / 100, b: Math.round(gb * 100) / 100 }, matchedDiff: Math.round(matchedDiff * 100) / 100 }, judgments, hardChecks, decision, reason };
      const saved = store.compares.put(o, rec);
      return { id: saved.id, ...rec, listener: ROUTE_INFO[route] };
    });
    res.status(202).json({ jobId: job.id, runId });
  });

  app.get(`${base}/jobs/:id`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const job = jobs.get(String(req.params.id));
    if (!job || job.owner !== o) return void res.status(404).json({ error: 'Job not found' });
    res.json({ id: job.id, status: job.status, step: job.step, result: job.result, error: job.error });
  });

  app.get(`${base}/reports/:runId`, (req, res) => {
    const o = owner(req, res);
    if (!o) return;
    const runId = RunId.safeParse(req.params.runId);
    if (!runId.success) return void bad(res);
    const comparisons = store.compares.list(o).filter((c) => c.data.runId === runId.data).sort((x, y) => x.at - y.at);
    if (comparisons.length === 0) return void res.status(404).json({ error: 'Run not found' });
    const renderIds = new Set<string>();
    for (const c of comparisons) {
      renderIds.add(c.data.a);
      renderIds.add(c.data.b);
    }
    // Walk lineage: parents, their reviews and patches.
    const renders: ReturnType<typeof renderView>[] = [];
    const reviewIds = new Set<string>();
    const patchIds = new Set<string>();
    const queue = [...renderIds];
    const seen = new Set<string>();
    while (queue.length) {
      const id = queue.shift() ?? '';
      if (seen.has(id)) continue;
      seen.add(id);
      const r = store.renders.get(o, id);
      if (!r) continue;
      renders.push(renderView(r.id, r.data));
      const p = r.data.meta.parent;
      if (p.renderId) queue.push(p.renderId);
      if (p.reviewId) reviewIds.add(p.reviewId);
      if (p.patchId) patchIds.add(p.patchId);
    }
    for (const v of store.reviews.list(o)) if (seen.has(v.data.renderId)) reviewIds.add(v.id);
    const reviews = [...reviewIds].map((id) => store.reviews.get(o, id)).filter((x) => !!x).map((v) => ({ id: v.id, ...v.data, listener: ROUTE_INFO[v.data.route] }));
    const patches = [...patchIds].map((id) => store.patches.get(o, id)).filter((x) => !!x).map((p) => ({ id: p.id, ...p.data }));
    const caps = cachedCaps();
    res.json({
      runId: runId.data,
      workspace: workspaceOf(),
      capabilities: caps,
      promptVersions: PROMPT_VERSION,
      renders,
      reviews,
      patches,
      comparisons: comparisons.map((c) => ({ id: c.id, ...c.data })),
      decision: comparisons.every((c) => c.data.decision === 'b') ? 'adopt_candidate' : 'keep_previous',
    });
  });
}
