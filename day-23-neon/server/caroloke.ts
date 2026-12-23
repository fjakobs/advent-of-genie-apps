/**
 * Caroloke HTTP routes: uploads → scan jobs (recognition), passage review, band selection,
 * and per-user saved songs. Model calls use the signed-in user's token (Unity Gateway);
 * storage is app-owned Lakebase scoped by the authenticated user id.
 */
import type { Application, NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { GatewayAdapter, getTrace, RouteError, Router, type ModelAdapter } from './routing/router';
import { ALL_TASKS, bindingFor } from './routing/config';
import { ImageProblem, LIMITS, preparePage, type PreparedPage } from './recognition/images';
import { choosePassage, RecaptureError, recognise, render, retryPassage } from './recognition/pipeline';
import { cancelJob, createJob, getJob, type Job } from './recognition/jobs';
import { BandFeatures, selectBand } from './recognition/band';
import { Box } from './recognition/schema';
import type { SongStore } from './storage/songs';
import type { ArrangementStore } from './storage/arrangements';
import type { LibraryStore } from './storage/library';
import { registerComposeRoutes } from './compose/routes';
import { DirectRequest, directPerformance } from './perform/director';
import { inBackground } from './background';

/** Authenticated user id. Fails closed in production. */
function ownerOf(req: Request): string | null {
  // Set by requireSession (server/auth.ts) from the verified Neon Auth token.
  const id: unknown = req.res?.locals.userId;
  return typeof id === 'string' && id ? id : null;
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


interface Upload {
  owner: string;
  bytes: Buffer;
  at: number;
}
const UploadBody = z.strictObject({ mime: z.enum(['image/jpeg', 'image/png', 'image/webp']), data: z.string().min(1).max(12 * 1024 * 1024).regex(/^[A-Za-z0-9+/]+=*$/) });
const uploads = new Map<string, Upload>();
const UPLOAD_TTL = 30 * 60_000;

const ScanBody = z.strictObject({
  title: z.string().max(120).nullable(),
  pages: z.array(z.strictObject({ uploadId: z.uuid(), crop: Box.nullable(), rotation: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]) })).min(1).max(LIMITS.maxPages),
});
const ChooseBody = z.strictObject({ option: z.number().int().min(0).max(8) });
const RetryBody = z.strictObject({ uploadId: z.uuid().nullable() });
const Id = z.uuid();
const SongBody = z.strictObject({
  title: z.string().min(1).max(120),
  kind: z.enum(['scan', 'import']),
  jobId: z.uuid().nullable(),
  musicxml: z.string().min(20).max(5_000_000),
  corrections: z.array(z.unknown()).max(2000),
  passages: z.array(z.unknown()).max(500),
  selectedGuide: z.string().max(80).nullable(),
  band: z.unknown(),
  tempo: z.unknown(),
  needsReview: z.number().int().min(0).max(500),
});
const SongPatch = z.strictObject({
  title: z.string().min(1).max(120).optional(),
  musicxml: z.string().min(20).max(5_000_000).optional(),
  corrections: z.array(z.unknown()).max(2000).optional(),
  passages: z.array(z.unknown()).max(500).optional(),
  selectedGuide: z.string().max(80).nullable().optional(),
  band: z.unknown().optional(),
  tempo: z.unknown().optional(),
  needsReview: z.number().int().min(0).max(500).optional(),
});

export interface CarolokeDeps {
  songs: SongStore | null;
  arrangements?: ArrangementStore | null;
  /** Uploaded photos, scans and Compose chat (same database). */
  library?: LibraryStore | null;
  /** Tests inject a mock adapter; production builds a gateway adapter per request. */
  adapterFor?: (req: Request) => ModelAdapter;
}

function gatewayFor(req: Request): ModelAdapter {
  // Neon AI Gateway; its token stays on the server. Approval gates who can reach this.
  void req;
  const host = process.env.NEON_AI_GATEWAY_BASE_URL?.trim();
  const token = process.env.NEON_AI_GATEWAY_TOKEN?.trim();
  if (!host || !token) throw new RouteError('unavailable', 'The AI Gateway is not configured');
  return new GatewayAdapter({ host, token });
}

function jobView(j: Job) {
  const result = j.result ? (({ state: _s, raw: _r, ...rest }) => rest)(j.result) : null;
  const now = Date.now();
  return {
    id: j.id,
    status: j.status,
    message: j.message,
    fraction: j.fraction,
    step: j.step,
    elapsedSec: Math.round((now - j.createdAt) / 1000),
    stepSec: Math.round((now - j.stepStartedAt) / 1000),
    error: j.error,
    result,
  };
}

export function registerCarolokeRoutes(app: Application, deps: CarolokeDeps) {
  const adapterFor = deps.adapterFor ?? gatewayFor;
  const base = '/api/caroloke';
  app.use(base, sameOrigin);

  const requireOwner = (req: Request, res: Response): string | null => {
    const o = ownerOf(req);
    if (!o) res.status(401).json({ error: 'Sign in to use this feature' });
    return o;
  };

  const lib = deps.library ?? null;
  /** Best-effort write: the live request never fails because a background save did. */
  const keep = (what: string, p: Promise<unknown> | undefined) =>
    void p?.catch((e: unknown) => console.error(`[caroloke] persist ${what}`, e instanceof Error ? e.message : 'unknown'));
  const persistResult = (owner: string, j: Job) => keep('scan result', lib?.updateScanResult(owner, j.id, jobView(j).result));

  app.get(`${base}/status`, (req, res) => {
    const owner = ownerOf(req);
    res.json({ signedIn: !!owner, storage: !!deps.songs, tasks: ALL_TASKS.length });
  });

  // Raw image/PDF-page upload (already rasterised on the device). Metadata is stripped later.
  app.post(`${base}/uploads`, async (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    // Photos arrive base64 in JSON: some proxies in front of the app stall raw image bodies.
    const parsed = UploadBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(415).json({ error: 'Upload a photo (JPEG, PNG or WebP).' });
      return;
    }
    try {
      const bytes = Buffer.from(parsed.data.data, 'base64');
      if (bytes.length > LIMITS.maxUploadBytes) throw new ImageProblem('too_large', 'This photo is too large. Try a smaller one.');
      if (bytes.length === 0) {
        res.status(400).json({ error: 'The file is empty.' });
        return;
      }
      const now = Date.now();
      for (const [k, u] of uploads) if (now - u.at > UPLOAD_TTL) uploads.delete(k);
      const id = randomUUID();
      uploads.set(id, { owner, bytes, at: now });
      if (lib) {
        try {
          await lib.saveUpload(owner, id, bytes);
        } catch (e) {
          console.error('[caroloke] persist upload', e instanceof Error ? e.message : 'unknown');
        }
      }
      res.json({ uploadId: id });
    } catch (e) {
      res.status(e instanceof ImageProblem ? 413 : 400).json({ error: e instanceof ImageProblem ? e.message : 'Upload failed.' });
    }
  });

  app.post(`${base}/scans`, async (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const body = ScanBody.safeParse(req.body);
    if (!body.success) {
      res.status(400).json({ error: 'Invalid scan request' });
      return;
    }
    const raw: (z.infer<typeof ScanBody>['pages'][number] & { up: { owner: string; bytes: Buffer } | undefined })[] = [];
    for (const p of body.data.pages) {
      let up: { owner: string; bytes: Buffer } | undefined = uploads.get(p.uploadId);
      if (!up && lib) {
        const bytes = await lib.upload(owner, p.uploadId).catch(() => null);
        if (bytes) up = { owner, bytes };
      }
      raw.push({ ...p, up });
    }
    if (raw.some((p) => !p.up || p.up.owner !== owner)) {
      res.status(404).json({ error: 'A page upload expired. Add the photo again.' });
      return;
    }
    let pages: PreparedPage[];
    try {
      pages = [];
      for (const p of raw) if (p.up) pages.push(await preparePage(p.up.bytes, p.crop, p.rotation));
    } catch (e) {
      if (e instanceof ImageProblem) {
        res.status(422).json({ error: e.message, code: e.code });
        return;
      }
      console.error('[caroloke] prepare failed', e instanceof Error ? e.message : 'unknown');
      res.status(400).json({ error: 'We couldn’t read that image.' });
      return;
    }
    let adapter: ModelAdapter;
    try {
      adapter = adapterFor(req);
    } catch {
      res.status(503).json({ error: 'Reading music isn’t available right now. You can still import MusicXML or play the practice edition.' });
      return;
    }
    const job = createJob(
      owner,
      pages.map((pg, i) => ({ mime: 'image/png', bytes: pg.png, crop: raw[i]?.crop ?? null, rotation: raw[i]?.rotation ?? 0 }))
    );
    const router = new Router(adapter);
    if (lib) {
      try {
        await lib.startScan(owner, job.id, { title: body.data.title ?? null, uploadIds: raw.map((p) => p.uploadId), pages: job.sources });
      } catch (e) {
        console.error('[caroloke] persist scan', e instanceof Error ? e.message : 'unknown');
      }
    }
    res.status(202).json({ jobId: job.id });
    void inBackground(recognise(pages, {
      router,
      signal: job.abort.signal,
      jobId: job.id,
      title: body.data.title ?? undefined,
      onProgress: (message, fraction, step) => {
        if (job.status !== 'running') return;
        if (step && step.stage !== job.step?.stage) job.stepStartedAt = Date.now();
        Object.assign(job, { message, fraction, step: step ?? job.step });
      },
    })
      .then((result) => {
        if (job.status !== 'running') return;
        Object.assign(job, { status: 'done', result, message: 'Done', fraction: 1 });
        keep('scan', lib?.finishScan(owner, job.id, 'done', jobView(job).result, null));
      })
      .catch((e: unknown) => {
        if (job.status !== 'running') return;
        job.status = 'failed';
        if (e instanceof RecaptureError) job.error = { code: 'recapture', message: e.message, recapture: e.requests };
        else if (e instanceof RouteError) job.error = { code: e.kind, message: e.kind === 'cancelled' ? 'Cancelled' : 'Reading music isn’t available right now. Your current song is unchanged.' };
        else {
          console.error('[caroloke] recognition failed', e instanceof Error ? e.message : 'unknown');
          job.error = { code: 'error', message: 'Something went wrong while reading. Your current song is unchanged.' };
        }
        keep('scan', lib?.finishScan(owner, job.id, job.error.code === 'cancelled' ? 'cancelled' : 'failed', null, job.error));
      }));
  });

  app.get(`${base}/scans/:id`, async (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const valid = Id.safeParse(req.params.id).success;
    const j = valid ? getJob(owner, req.params.id) : null;
    if (j) {
      res.json(jobView(j));
      return;
    }
    // The live job expired or the server restarted: answer from the database.
    const saved = valid && lib ? await lib.scan(owner, req.params.id).catch(() => null) : null;
    if (!saved) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    const elapsedSec = Math.round((Date.now() - Date.parse(saved.createdAt)) / 1000);
    res.json({ id: saved.id, status: saved.status, message: saved.status === 'done' ? 'Done' : 'Stopped', fraction: 1, step: null, elapsedSec, stepSec: 0, error: saved.error, result: saved.result });
  });

  app.delete(`${base}/scans/:id`, (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const ok = Id.safeParse(req.params.id).success && cancelJob(owner, req.params.id);
    res.status(ok ? 200 : 404).json({ ok });
  });

  app.post(`${base}/scans/:id/passages/:pid/choose`, (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const body = ChooseBody.safeParse(req.body);
    const j = Id.safeParse(req.params.id).success ? getJob(owner, req.params.id) : null;
    if (!body.success || !j?.result || !choosePassage(j.result.state, String(req.params.pid), body.data.option)) {
      res.status(400).json({ error: 'Could not apply that choice' });
      return;
    }
    j.result = render(j.result.state);
    persistResult(owner, j);
    res.json(jobView(j));
  });

  app.post(`${base}/scans/:id/passages/:pid/retry`, async (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const body = RetryBody.safeParse(req.body);
    const j = Id.safeParse(req.params.id).success ? getJob(owner, req.params.id) : null;
    if (!body.success || !j?.result) {
      res.status(400).json({ error: 'Invalid retry request' });
      return;
    }
    if (j.busy) {
      res.status(409).json({ error: 'Already reading this passage' });
      return;
    }
    let strip: Buffer | null = null;
    if (body.data.uploadId) {
      let up: { owner: string; bytes: Buffer } | undefined = uploads.get(body.data.uploadId);
      if (!up && lib) {
        const bytes = await lib.upload(owner, body.data.uploadId).catch(() => null);
        if (bytes) up = { owner, bytes };
      }
      if (!up || up.owner !== owner) {
        res.status(404).json({ error: 'The photo upload expired.' });
        return;
      }
      try {
        strip = (await preparePage(up.bytes, null, 0)).png;
      } catch (e) {
        res.status(422).json({ error: e instanceof ImageProblem ? e.message : 'We couldn’t read that photo.' });
        return;
      }
    }
    j.busy = true;
    try {
      const ok = await retryPassage(j.result.state, String(req.params.pid), strip, { router: new Router(adapterFor(req)), jobId: j.id });
      if (!ok) {
        res.status(404).json({ error: 'Passage not found' });
        return;
      }
      j.result = render(j.result.state);
      persistResult(owner, j);
      res.json(jobView(j));
    } catch (e) {
      res.status(503).json({ error: e instanceof RouteError ? 'The second reading isn’t available right now.' : 'Retry failed.' });
    } finally {
      j.busy = false;
    }
  });

  app.post(`${base}/band`, async (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const f = BandFeatures.safeParse(req.body);
    if (!f.success) {
      res.status(400).json({ error: 'Invalid band request' });
      return;
    }
    let router: Router;
    try {
      router = new Router(adapterFor(req));
    } catch {
      res.json({ choice: null, source: 'local' });
      return;
    }
    const r = await selectBand(router, f.data);
    res.json(r ? { choice: r.choice, source: 'ai' } : { choice: null, source: 'local' });
  });

  // ── Musical director: how a melody-only song is played ──
  app.post(`${base}/perform/plan`, async (req, res) => {
    const owner = requireOwner(req, res);
    if (!owner) return;
    const f = DirectRequest.safeParse(req.body);
    if (!f.success) {
      res.status(400).json({ error: 'Invalid performance request' });
      return;
    }
    let router: Router;
    try {
      router = new Router(adapterFor(req));
    } catch {
      res.json({ plan: null, source: 'local' });
      return;
    }
    try {
      const r = await directPerformance(router, f.data);
      res.json(r.source === 'local' ? { plan: null, source: 'local' } : { plan: r.plan, source: r.source, key: r.key });
    } catch (e) {
      console.error('[perform] director failed', e instanceof Error ? e.message : 'unknown');
      res.json({ plan: null, source: 'local' });
    }
  });

  // ── Compose chat, per saved song ──
  const ChatBody = z.strictObject({
    role: z.enum(['user', 'assistant']),
    text: z.string().min(1).max(4000),
    options: z.array(z.string().max(200)).max(8).nullable(),
  });
  const chatStore = (res: Response): LibraryStore | null => {
    if (!lib) res.status(503).json({ error: 'Saving isn’t available right now.' });
    return lib;
  };
  app.get(`${base}/songs/:id/chat`, async (req, res) => {
    const owner = requireOwner(req, res);
    const l = owner && chatStore(res);
    if (!owner || !l) return;
    if (!Id.safeParse(req.params.id).success) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    try {
      res.json({ messages: await l.chat(owner, req.params.id) });
    } catch (e) {
      console.error('[caroloke] read chat', e instanceof Error ? e.message : 'unknown');
      res.status(503).json({ error: 'The chat couldn’t be loaded right now.' });
    }
  });
  app.post(`${base}/songs/:id/chat`, async (req, res) => {
    const owner = requireOwner(req, res);
    const l = owner && chatStore(res);
    if (!owner || !l) return;
    const b = ChatBody.safeParse(req.body);
    if (!Id.safeParse(req.params.id).success || !b.success) {
      res.status(400).json({ error: 'Invalid message' });
      return;
    }
    try {
      const id = await l.addChat(owner, req.params.id, b.data);
      if (!id) res.status(404).json({ error: 'Not found' });
      else res.json({ id });
    } catch (e) {
      console.error('[caroloke] save chat', e instanceof Error ? e.message : 'unknown');
      res.status(503).json({ error: 'The message couldn’t be saved right now.' });
    }
  });
  app.delete(`${base}/songs/:id/chat`, async (req, res) => {
    const owner = requireOwner(req, res);
    const l = owner && chatStore(res);
    if (!owner || !l) return;
    if (!Id.safeParse(req.params.id).success) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    try {
      await l.clearChat(owner, req.params.id);
      res.json({ ok: true });
    } catch (e) {
      console.error('[caroloke] clear chat', e instanceof Error ? e.message : 'unknown');
      res.status(503).json({ error: 'The chat couldn’t be cleared right now.' });
    }
  });

  // ── Saved songs ──
  const store = (res: Response): SongStore | null => {
    if (!deps.songs) res.status(503).json({ error: 'Saving isn’t available right now.' });
    return deps.songs;
  };

  app.get(`${base}/songs`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    try {
      res.json({ songs: await s.list(owner) });
    } catch (e) {
      console.error('[caroloke] list songs', e instanceof Error ? e.message : 'unknown');
      res.status(503).json({ error: 'Your songs couldn’t be loaded right now.' });
    }
  });

  app.post(`${base}/songs`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const b = SongBody.safeParse(req.body);
    if (!b.success) {
      res.status(400).json({ error: 'Invalid song' });
      return;
    }
    const job = b.data.jobId ? getJob(owner, b.data.jobId) : null;
    // Pages come from the live job, else from the stored scan (job expired or server restarted).
    const sources = job?.sources ?? (b.data.jobId && lib ? await lib.scanPages(owner, b.data.jobId).catch(() => []) : []);
    try {
      const id = await s.create(owner, {
        title: b.data.title,
        kind: b.data.kind,
        needsReview: b.data.needsReview,
        revision: {
          musicxml: b.data.musicxml,
          corrections: b.data.corrections,
          passages: b.data.passages,
          selectedGuide: b.data.selectedGuide,
          band: b.data.band ?? null,
          tempo: b.data.tempo ?? null,
          meta: job?.result ? { promptVersion: job.result.promptVersion, notation: job.result.notation, modelCalls: job.result.modelCalls } : null,
        },
        sources,
      });
      res.json({ id });
    } catch (e) {
      console.error('[caroloke] save song', e instanceof Error ? e.message : 'unknown');
      res.status(503).json({ error: 'The song couldn’t be saved right now.' });
    }
  });

  app.get(`${base}/songs/:id`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    if (!Id.safeParse(req.params.id).success) {
      res.status(404).json({ error: 'Not found' });
      return;
    }
    try {
      const song = await s.open(owner, req.params.id);
      if (!song) res.status(404).json({ error: 'Not found' });
      else res.json(song);
    } catch (e) {
      console.error('[caroloke] open song', e instanceof Error ? e.message : 'unknown');
      res.status(503).json({ error: 'The song couldn’t be opened right now.' });
    }
  });

  app.get(`${base}/songs/:id/sources/:page`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const page = Number(req.params.page);
    if (!Id.safeParse(req.params.id).success || !Number.isInteger(page) || page < 0 || page > 50) {
      res.status(404).end();
      return;
    }
    const src = await s.source(owner, req.params.id, page).catch(() => null);
    if (!src) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', src.mime === 'image/png' ? 'image/png' : 'application/octet-stream');
    res.setHeader('Cache-Control', 'private, max-age=300');
    res.end(src.bytes);
  });

  app.patch(`${base}/songs/:id`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const b = SongPatch.safeParse(req.body);
    if (!b.success || !Id.safeParse(req.params.id).success) {
      res.status(400).json({ error: 'Invalid change' });
      return;
    }
    try {
      const { title, ...rev } = b.data;
      if (title && !(await s.rename(owner, req.params.id, title))) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      let revision: number | null = null;
      if (Object.keys(rev).length) {
        revision = await s.revise(owner, req.params.id, rev);
        if (revision === null) {
          res.status(404).json({ error: 'Not found' });
          return;
        }
      }
      res.json({ ok: true, revision });
    } catch (e) {
      console.error('[caroloke] update song', e instanceof Error ? e.message : 'unknown');
      res.status(503).json({ error: 'The change couldn’t be saved right now.' });
    }
  });

  app.delete(`${base}/songs/:id`, async (req, res) => {
    const owner = requireOwner(req, res);
    const s = owner && store(res);
    if (!owner || !s) return;
    const ok = Id.safeParse(req.params.id).success && (await s.remove(owner, req.params.id).catch(() => false));
    res.status(ok ? 200 : 404).json({ ok });
  });

  registerComposeRoutes(app, { base, requireOwner, adapterFor, arrangements: deps.arrangements ?? null });

  // Development-only diagnostics: routes and trace (no images, lyrics or credentials).
  if (process.env.NODE_ENV === 'development') {
    app.get(`${base}/diagnostics`, (_req, res) => {
      res.json({ bindings: ALL_TASKS.map((t) => bindingFor(t)), trace: getTrace() });
    });
  }
}
