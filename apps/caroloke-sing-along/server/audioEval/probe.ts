import { isRecord } from '../../shared/audio/json';
/**
 * Transport sanity check: can a route really hear audio? Two short generated WAVs with an
 * unpredictable number of separated piano strikes (different counts). The model is asked for both
 * counts in order; then, in a fresh call, the order is reversed. Both answers must be exact.
 * Expected counts, durations and event times never enter the model context. This is not a
 * musical quality score.
 */
import { randomInt } from 'node:crypto';
import { encodeWav } from '../../shared/audio/wav';
import { GatewayCallError, type GatewayClient, type ProbeFailure } from './gateway';
import { listenVia, ROUTE_INFO, ROUTE_ORDER, type RouteId } from './listeners';

export const PROBE_VERSION = 'strikes/1';

export type RouteStatus = 'supported' | 'failed' | 'untested';
export interface RouteResult {
  route: RouteId;
  model: string;
  path: string;
  api: string;
  status: RouteStatus;
  /** Why it failed (classified), or null. */
  failure: ProbeFailure | 'inconclusive' | null;
  reason: string | null;
  ms: number | null;
  /** Whether the audio travelled in a function result (route A only). */
  toolRoundTrip: boolean;
}

export interface Capabilities {
  probeVersion: string;
  workspace: string;
  at: string;
  routes: RouteResult[];
  /** First supported route in the preferred order, the listener used for critiques. */
  selected: RouteId | null;
  /** An independent second listener (a different model family) when one passes. */
  independent: RouteId | null;
}

const SR = 22050;

function strikeClip(count: number): Uint8Array {
  const lead = 0.25 + randomInt(0, 300) / 1000;
  const gaps = Array.from({ length: count }, () => 0.42 + randomInt(0, 260) / 1000);
  const total = lead + gaps.reduce((a, b) => a + b, 0) + 0.6;
  const n = Math.floor(total * SR);
  const ch = new Float32Array(n);
  let t = lead;
  for (let k = 0; k < count; k++) {
    const midi = 55 + randomInt(0, 14);
    const f = 440 * Math.pow(2, (midi - 69) / 12);
    const start = Math.floor(t * SR);
    const len = Math.floor(0.38 * SR);
    for (let i = 0; i < len && start + i < n; i++) {
      const s = i / SR;
      const env = Math.min(1, s / 0.003) * Math.exp(-s / 0.09);
      const v = Math.sin(2 * Math.PI * f * s) + 0.45 * Math.sin(4 * Math.PI * f * s) + 0.2 * Math.sin(6 * Math.PI * f * s);
      ch[start + i] = (ch[start + i] ?? 0) + 0.32 * env * v;
    }
    t += gaps[k] ?? 0.5;
  }
  return encodeWav({ sampleRate: SR, channels: [ch] });
}

const COUNT_SCHEMA = {
  type: 'object',
  properties: {
    clip1: { type: 'integer', description: 'Number of separate piano strikes heard in Clip 1' },
    clip2: { type: 'integer', description: 'Number of separate piano strikes heard in Clip 2' },
  },
  required: ['clip1', 'clip2'],
  additionalProperties: false,
};

const TASK = {
  system: 'You are an attentive listener. Answer only from what you hear in the audio.',
  prompt: 'Listen to Clip 1 and Clip 2. Each contains separate piano strikes with silence between them. Count the strikes in each clip.',
  schemaName: 'strike_counts',
  schema: COUNT_SCHEMA,
  effort: 'low' as const,
  maxOutputTokens: 3000,
  timeoutMs: 150_000,
};

function readCounts(j: unknown): [number, number] | null {
  if (!isRecord(j)) return null;
  const o = j;
  return typeof o.clip1 === 'number' && typeof o.clip2 === 'number' ? [o.clip1, o.clip2] : null;
}

export async function probeRoute(gw: GatewayClient, route: RouteId): Promise<RouteResult> {
  const info = ROUTE_INFO[route];
  const base = { route, model: info.model, path: info.path, api: info.api, toolRoundTrip: false };
  const a = 3 + randomInt(0, 6);
  let b = 3 + randomInt(0, 6);
  if (b === a) b = a >= 6 ? a - 2 : a + 2;
  const wa = strikeClip(a);
  const wb = strikeClip(b);
  const t0 = Date.now();
  try {
    const r1 = await listenVia(gw, route, [{ label: 'Clip 1', wav: wa }, { label: 'Clip 2', wav: wb }], TASK);
    const r2 = await listenVia(gw, route, [{ label: 'Clip 1', wav: wb }, { label: 'Clip 2', wav: wa }], TASK);
    const c1 = readCounts(r1.json);
    const c2 = readCounts(r2.json);
    const ok = c1 && c2 && c1[0] === a && c1[1] === b && c2[0] === b && c2[1] === a;
    const ms = Date.now() - t0;
    if (ok) return { ...base, status: 'supported', failure: null, reason: null, ms, toolRoundTrip: r1.toolRoundTrip && r2.toolRoundTrip };
    return {
      ...base,
      status: 'failed',
      failure: 'inconclusive',
      reason: `Counts did not match in both orders (answered ${c1 ? c1.join('/') : '?'} then ${c2 ? c2.join('/') : '?'}).`,
      ms,
      toolRoundTrip: r1.toolRoundTrip,
    };
  } catch (e) {
    const ms = Date.now() - t0;
    if (e instanceof GatewayCallError) return { ...base, status: 'failed', failure: e.kind, reason: `${e.status || ''} ${e.message}`.trim(), ms };
    return { ...base, status: 'failed', failure: 'error', reason: e instanceof Error ? e.message.slice(0, 200) : 'unknown', ms };
  }
}

/**
 * Tries A, then B only if A failed, then C (and Hydrogen if Carbon is unavailable). When a GPT route
 * passes, Gemini is still tried as an independent judge.
 */
export async function probeAll(gw: GatewayClient, workspace: string): Promise<Capabilities> {
  const results = new Map<RouteId, RouteResult>();
  const untested = (route: RouteId): RouteResult => ({ route, model: ROUTE_INFO[route].model, path: ROUTE_INFO[route].path, api: ROUTE_INFO[route].api, status: 'untested', failure: null, reason: null, ms: null, toolRoundTrip: false });
  const a = await probeRoute(gw, 'astra-tool');
  results.set('astra-tool', a);
  results.set('astra-direct', a.status === 'supported' ? untested('astra-direct') : await probeRoute(gw, 'astra-direct'));
  const c = await probeRoute(gw, 'gemini-chat');
  results.set('gemini-chat', c);
  results.set('gemini-hydrogen-chat', c.status === 'supported' ? untested('gemini-hydrogen-chat') : await probeRoute(gw, 'gemini-hydrogen-chat'));
  const routes = ROUTE_ORDER.map((r) => results.get(r) ?? untested(r));
  const ok = routes.filter((r) => r.status === 'supported').map((r) => r.route);
  const selected = ok[0] ?? null;
  const gpt = (r: RouteId) => r.startsWith('astra');
  const independent = selected ? (ok.find((r) => gpt(r) !== gpt(selected)) ?? null) : null;
  return { probeVersion: PROBE_VERSION, workspace, at: new Date().toISOString(), routes, selected, independent };
}
