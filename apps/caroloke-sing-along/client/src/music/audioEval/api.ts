/**
 * window.caroloke.audioEval — the callable audio evaluation loop.
 *
 *   const ev = window.caroloke.audioEval
 *   const routes   = await ev.probe()
 *   const base     = await ev.capture({ song: "practice", range: "full", mix: "full", seed: 42, countIn: false })
 *   const critique = await ev.listen({ renderId: base.id })
 *   const take     = await ev.improve({ baseId: base.id, reviewId: critique.id })
 *   const test     = await ev.compare({ a: base.id, b: take.id, blind: true, swapOrder: true })
 *   const evidence = await ev.report({ runId: test.runId })
 *   ev.play({ renderId }), ev.restore({ renderId }), ev.run({ song: "practice", maxCandidates: 2 })
 *
 * Audio bytes stay in the app; callers pass opaque handles.
 */
import { loadPracticeSong, type LoadedSong } from '../load';
import { getCurrentSong } from '../../pages/caroloke/songStore';
import { getEngine } from '../../pages/caroloke/useCaroloke';
import { captureSong, resolveRange, RENDER_ENGINE_VERSION, type Check, type Fault } from './capture';
import { activePatch, applyPerformance, setActivePatch, songKeyOf } from '../performance/defaults';
import type { MixMode } from '../audio/render';
import { encodeWav, decodeWav, toBase64 } from '../../../../shared/audio/wav';
import { isRecord } from '../../../../shared/audio/json';
import { PerformancePatch } from '../../../../shared/audio/performance';
import type { Measures } from '../../../../shared/audio/measure';

import { audition } from './audition';

const BASE = '/api/audio-eval';

export class AudioEvalError extends Error {
  readonly kind: string;
  constructor(message: string, kind: string) {
    super(message);
    this.kind = kind;
  }
}

async function call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
  const res = await fetch(BASE + path, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = isRecord(json) && typeof json.error === 'string' ? json.error : `Request failed (${res.status})`;
    throw new AudioEvalError(msg, String(res.status));
  }
  return json;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Starts a job (202 + jobId) or returns an immediate result, then polls to completion. */
async function job(path: string, body: unknown, onStep?: (s: string) => void): Promise<unknown> {
  const started = await call('POST', path, body);
  if (!isRecord(started) || typeof started.jobId !== 'string') return started;
  const id = started.jobId;
  const deadline = Date.now() + 20 * 60_000;
  while (Date.now() < deadline) {
    await sleep(1500);
    const j = await call('GET', `/jobs/${id}`);
    if (!isRecord(j)) continue;
    if (typeof j.step === 'string') onStep?.(j.step);
    if (j.status === 'done') return j.result;
    if (j.status === 'failed') {
      const e = isRecord(j.error) ? j.error : {};
      throw new AudioEvalError(typeof e.message === 'string' ? e.message : 'Audio evaluation failed', typeof e.kind === 'string' ? e.kind : 'error');
    }
  }
  throw new AudioEvalError('Audio evaluation timed out', 'timeout');
}

export interface RenderInfo {
  id: string;
  fingerprint: string;
  duration: number;
  revision: string;
  instruments: string[];
  checks: Check[];
  faults: Fault[];
  measures: Measures;
  song: 'practice' | 'current';
  range: { label: string; from: number; to: number };
  mix: MixMode;
  speed: number;
  seed: number;
  patch: PerformancePatch;
  audio: string;
}

function asRender(v: unknown): RenderInfo {
  if (!isRecord(v) || typeof v.id !== 'string') throw new AudioEvalError('Unexpected render response', 'error');
  const patch = PerformancePatch.parse(v.patch);
  const r: RenderInfo = {
    id: v.id,
    fingerprint: String(v.fingerprint),
    duration: Number(v.duration),
    revision: String(v.revision),
    instruments: Array.isArray(v.instruments) ? v.instruments.map(String) : [],
    checks: Array.isArray(v.checks) ? v.checks.filter(isCheck) : [],
    faults: Array.isArray(v.faults) ? v.faults.filter(isFault) : [],
    measures: isMeasures(v.measures) ? v.measures : emptyMeasures(),
    song: v.song === 'current' ? 'current' : 'practice',
    range: isRecord(v.range) ? { label: String(v.range.label), from: Number(v.range.from), to: Number(v.range.to) } : { label: 'full', from: 0, to: 0 },
    mix: v.mix === 'guide' || v.mix === 'accompaniment' ? v.mix : 'full',
    speed: Number(v.speed),
    seed: Number(v.seed),
    patch,
    audio: String(v.audio),
  };
  return r;
}
function isCheck(c: unknown): c is Check {
  return isRecord(c) && typeof c.name === 'string' && typeof c.pass === 'boolean' && typeof c.detail === 'string';
}
function isFault(c: unknown): c is Fault {
  return isRecord(c) && typeof c.name === 'string' && typeof c.found === 'boolean' && typeof c.detail === 'string';
}
function isMeasures(m: unknown): m is Measures {
  return isRecord(m) && typeof m.integratedLufs === 'number' && Array.isArray(m.sections);
}
function emptyMeasures(): Measures {
  return { sampleRate: 0, channels: 0, durationSec: 0, integratedLufs: -70, maxShortTermLufs: -70, samplePeakDb: -120, truePeakDb: -120, clippedSamples: 0, dcOffset: 0, clicks: { count: 0, at: [] }, dropouts: { count: 0, at: [] }, plr: 0, tailDb: -120, sections: [] };
}

let practice: Promise<LoadedSong> | null = null;

async function songFor(which: 'practice' | 'current'): Promise<LoadedSong> {
  if (which === 'current') {
    const s = getCurrentSong();
    if (!s) throw new AudioEvalError('No song is open on the stage', 'invalid');
    return s;
  }
  // Always the practice edition as written (never a composed version on the stage).
  practice ??= loadPracticeSong();
  return practice;
}

export interface CaptureOptions {
  song?: 'practice' | 'current';
  /** "full" or a section label (A, B, A′). */
  range?: string;
  mix?: MixMode;
  seed?: number;
  countIn?: false;
  speed?: number;
  /** Performance to render (default: the song's active performance). */
  patch?: PerformancePatch;
  parent?: { renderId?: string | null; reviewId?: string | null; patchId?: string | null };
}

async function capture(opts: CaptureOptions = {}): Promise<RenderInfo> {
  if (opts.countIn !== undefined && opts.countIn !== false) throw new AudioEvalError('Renders never include a count-in', 'invalid');
  const which = opts.song ?? 'practice';
  const song = await songFor(which);
  const range = resolveRange(song, opts.range ?? 'full');
  const speed = opts.speed ?? 1;
  const seed = opts.seed ?? 42;
  const mode = opts.mix ?? 'full';
  const patch = opts.patch ? PerformancePatch.parse(opts.patch) : activePatch(song);
  const songKey = songKeyOf(song);
  const c = await captureSong({ song, songKey, range, mode, speed, seed, patch });
  const wav = encodeWav(c.pcm);
  const meta = {
    song: which,
    songKey,
    title: song.score.title.slice(0, 120) || 'Song',
    range,
    mix: mode,
    speed,
    seed,
    countIn: false,
    engineVersion: RENDER_ENGINE_VERSION,
    revision: c.revision,
    patch,
    instruments: c.instruments,
    scheduleHash: c.scheduleHash,
    musicEnd: c.musicEnd,
    sections: c.sections,
    checks: c.checks,
    events: c.events,
    faults: c.faults,
    parent: { renderId: opts.parent?.renderId ?? null, reviewId: opts.parent?.reviewId ?? null, patchId: opts.parent?.patchId ?? null },
    source: 'offline',
  };
  return asRender(await call('POST', '/renders', { meta, wav: toBase64(wav) }));
}

async function render(renderId: string): Promise<RenderInfo> {
  return asRender(await call('GET', `/renders/${encodeURIComponent(renderId)}`));
}

async function probe(opts: { force?: boolean } = {}) {
  return job('/probe', { force: !!opts.force });
}

async function listen(opts: { renderId: string }) {
  return job('/listen', { renderId: opts.renderId });
}

async function improve(opts: { baseId: string; reviewId: string; attempt?: number; avoid?: string[] }) {
  const base = await render(opts.baseId);
  const proposal = await job('/propose', { baseId: opts.baseId, reviewId: opts.reviewId, attempt: opts.attempt ?? 1, avoid: opts.avoid ?? [] });
  if (!isRecord(proposal) || typeof proposal.id !== 'string') throw new AudioEvalError('Unexpected proposal', 'error');
  const inner = isRecord(proposal.proposal) ? proposal.proposal : {};
  const patch = PerformancePatch.parse(inner.patch);
  const take = await capture({ song: base.song, range: base.range.label, mix: base.mix, seed: base.seed, speed: base.speed, countIn: false, patch, parent: { renderId: base.id, reviewId: opts.reviewId, patchId: proposal.id } });
  return { ...take, patchId: proposal.id, baseId: base.id, diff: proposal.diff, explanation: inner.explanation, changes: inner.changes };
}

async function compare(opts: { a: string; b: string; blind?: true; swapOrder?: true; runId?: string; label?: string }) {
  return job('/compare', { a: opts.a, b: opts.b, blind: true, swapOrder: true, runId: opts.runId, label: opts.label });
}

async function report(opts: { runId: string }) {
  return call('GET', `/reports/${encodeURIComponent(opts.runId)}`);
}

/* ─────────────── playback of stored renders ─────────────── */

const buffers = new Map<string, AudioBuffer>();
let current: AudioBufferSourceNode | null = null;

export async function loadBuffer(renderId: string): Promise<AudioBuffer> {
  const hit = buffers.get(renderId);
  if (hit) return hit;
  const res = await fetch(`${BASE}/renders/${encodeURIComponent(renderId)}/audio`);
  if (!res.ok) throw new AudioEvalError('Render not found', String(res.status));
  const pcm = decodeWav(new Uint8Array(await res.arrayBuffer()));
  const ctx = getEngine().unlock();
  const buf = ctx.createBuffer(pcm.channels.length, pcm.channels[0]?.length ?? 0, pcm.sampleRate);
  pcm.channels.forEach((ch, i) => buf.copyToChannel(new Float32Array(ch), i));
  buffers.set(renderId, buf);
  return buf;
}

export function stopPreview() {
  try {
    current?.stop();
  } catch {
    /* already stopped */
  }
  current = null;
}

/** Plays a stored render from `at` seconds; returns the audio-clock start of second 0. */
export async function playBuffer(renderId: string, at = 0): Promise<{ startedAt: number; duration: number }> {
  const buf = await loadBuffer(renderId);
  const engine = getEngine();
  engine.stop();
  const ctx = engine.unlock();
  stopPreview();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  const when = ctx.currentTime + 0.02;
  src.start(when, Math.max(0, Math.min(at, buf.duration - 0.01)));
  src.onended = () => {
    if (current === src) current = null;
  };
  current = src;
  return { startedAt: when - at, duration: buf.duration };
}

async function play(opts: { renderId: string; at?: number }) {
  const r = await playBuffer(opts.renderId, opts.at ?? 0);
  return { playing: opts.renderId, duration: r.duration, stop: stopPreview };
}

/** Makes a render's performance the song's active one on this device (live player included). */
async function restore(opts: { renderId: string }) {
  const r = await render(opts.renderId);
  const song = await songFor(r.song);
  setActivePatch(song, r.patch);
  const cur = getCurrentSong();
  if (cur && songKeyOf(cur) === songKeyOf(song) && cur.arrangement.mode === song.arrangement.mode) applyPerformance(getEngine(), cur, r.patch);
  return { restored: r.id, revision: r.revision, patch: r.patch };
}

export interface RunCandidate {
  take: string;
  patchId: string;
  slow: string;
  slowChecksPass: boolean;
  decision: string;
  reason: string;
  explanation: string;
  checks: Check[];
}

/** The whole loop: probe → baseline → listen → up to N candidates (blind, both orders, 75 % check) → report. */
async function run(opts: { song?: 'practice' | 'current'; maxCandidates?: number; onStep?: (s: string) => void } = {}) {
  const step = opts.onStep ?? (() => undefined);
  const max = Math.max(1, Math.min(2, opts.maxCandidates ?? 2));
  step('Checking which model can listen');
  const routes = await probe();
  step('Recording the current playback');
  const base = await capture({ song: opts.song ?? 'practice', range: 'full', mix: 'full', seed: 42, countIn: false });
  step('Listening to it');
  const critique = await listen({ renderId: base.id });
  if (!isRecord(critique) || typeof critique.id !== 'string') throw new AudioEvalError('Unexpected critique', 'error');
  let runId: string | undefined;
  const tried: string[] = [];
  let winner: (Awaited<ReturnType<typeof improve>> & { slow: RenderInfo }) | null = null;
  const candidates: RunCandidate[] = [];
  for (let i = 1; i <= max; i++) {
    step(`Preparing suggestion ${i}`);
    const take = await improve({ baseId: base.id, reviewId: critique.id, attempt: i, avoid: tried });
    tried.push(take.patchId);
    const slow = await capture({ song: base.song, range: 'full', mix: 'full', seed: 42, speed: 0.75, countIn: false, patch: take.patch, parent: { renderId: take.id, reviewId: null, patchId: take.patchId } });
    step(`Blind comparison ${i}`);
    const test = await compare({ a: base.id, b: take.id, runId, label: `candidate ${i}` });
    if (isRecord(test) && typeof test.runId === 'string') runId = test.runId;
    const slowOk = slow.checks.every((c) => c.pass);
    candidates.push({ take: take.id, patchId: take.patchId, slow: slow.id, slowChecksPass: slowOk, decision: isRecord(test) && typeof test.decision === 'string' ? test.decision : 'keep_previous', reason: isRecord(test) && typeof test.reason === 'string' ? test.reason : '', explanation: typeof take.explanation === 'string' ? take.explanation : '', checks: take.checks });
    if (isRecord(test) && test.decision === 'b' && slowOk && take.checks.every((c) => c.pass)) {
      winner = { ...take, slow };
      break;
    }
  }
  const evidence = runId ? await report({ runId }) : null;
  return { runId, routes, base: base.id, baseChecks: base.checks, critique: critique.id, candidates, winner: winner ? { renderId: winner.id, patchId: winner.patchId, patch: winner.patch, explanation: typeof winner.explanation === 'string' ? winner.explanation : '' } : null, decision: winner ? 'adopt_candidate' : 'keep_previous', evidence };
}

export const audioEval = { probe, capture, listen, improve, compare, report, play, restore, run, render };
export type AudioEvalApi = typeof audioEval;

declare global {
  interface Window {
    caroloke?: { audioEval: AudioEvalApi; audition?: typeof audition };
  }
}

export function installAudioEval() {
  window.caroloke = { ...(window.caroloke ?? {}), audioEval, audition };
}
