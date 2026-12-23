/**
 * Shared AI routing module (Read my sheet music + Compose). Callers name a task; the router
 * picks the binding from server config, sends the call through a gateway adapter, validates
 * the output against a typed schema and records a privacy-safe trace entry.
 *
 * The router never sends tools, never reads a model name from caller input and never logs
 * prompts, images, lyrics or credentials.
 */
import { z } from 'zod';
import { bindingFor, fallbackFor, type TaskBinding, type TaskName } from './config';

export type InputPart = { type: 'text'; text: string } | { type: 'image'; mime: 'image/png' | 'image/jpeg'; data: Buffer };

export interface AdapterRequest {
  binding: TaskBinding;
  system: string;
  parts: InputPart[];
  /** JSON Schema for structured output. */
  jsonSchema: { name: string; schema: Record<string, unknown> };
  signal?: AbortSignal;
}

export interface AdapterResponse {
  text: string;
  model: string;
  usage?: { inputTokens?: number; outputTokens?: number; reasoningTokens?: number };
}

export interface ModelAdapter {
  call(req: AdapterRequest): Promise<AdapterResponse>;
}

export type FailureKind = 'unavailable' | 'rate_limited' | 'timeout' | 'invalid_output' | 'cancelled' | 'denied' | 'error';

export class RouteError extends Error {
  constructor(
    readonly kind: FailureKind,
    message: string,
    readonly model?: string
  ) {
    super(message);
  }
  get transient(): boolean {
    return this.kind === 'unavailable' || this.kind === 'rate_limited' || this.kind === 'timeout';
  }
}

export interface TraceEntry {
  at: string;
  task: TaskName;
  reason: string;
  model: string;
  effort: string;
  elapsedMs: number;
  retries: number;
  inputTokens?: number;
  outputTokens?: number;
  outcome: 'ok' | FailureKind;
  jobId?: string;
}

const TRACE_LIMIT = 500;
const trace: TraceEntry[] = [];
export const getTrace = (): readonly TraceEntry[] => trace;
export const clearTrace = () => void trace.splice(0);
function record(e: TraceEntry) {
  trace.push(e);
  if (trace.length > TRACE_LIMIT) trace.splice(0, trace.length - TRACE_LIMIT);
}

export interface RunOptions<T> {
  task: TaskName;
  /** Machine-readable reason code, e.g. "transcribe.system", "verify.pitch_conflict". */
  reason: string;
  system: string;
  parts: InputPart[];
  schema: z.ZodType<T>;
  jsonSchema: { name: string; schema: Record<string, unknown> };
  signal?: AbortSignal;
  jobId?: string;
  /** Use this binding instead of the task's own (only from server code: fallbacks, rereads). */
  bindingOverride?: TaskBinding;
}

export interface RunResult<T> {
  value: T;
  model: string;
  effort: string;
}

export class Router {
  constructor(private readonly adapter: ModelAdapter) {}

  binding(task: TaskName): TaskBinding {
    return bindingFor(task);
  }

  fallback(task: TaskName): TaskBinding | null {
    return fallbackFor(task);
  }

  /** One model call (no hidden retries: callers own the per-passage call budget). */
  async run<T>(opts: RunOptions<T>): Promise<RunResult<T>> {
    const binding = opts.bindingOverride ?? bindingFor(opts.task);
    const started = Date.now();
    const base = { at: new Date().toISOString(), task: opts.task, reason: opts.reason, model: binding.model, effort: binding.effort, retries: 0, jobId: opts.jobId };
    if (opts.signal?.aborted) throw new RouteError('cancelled', 'Cancelled', binding.model);
    let res: AdapterResponse;
    try {
      res = await this.adapter.call({ binding, system: opts.system, parts: opts.parts, jsonSchema: opts.jsonSchema, signal: opts.signal });
    } catch (e) {
      const err = e instanceof RouteError ? e : new RouteError('error', 'Model call failed', binding.model);
      record({ ...base, elapsedMs: Date.now() - started, outcome: err.kind });
      throw err;
    }
    const usage = { inputTokens: res.usage?.inputTokens, outputTokens: res.usage?.outputTokens };
    let parsed: T;
    try {
      const json: unknown = JSON.parse(extractJson(res.text));
      const r = opts.schema.safeParse(json);
      if (!r.success) throw new Error('schema');
      parsed = r.data;
    } catch {
      record({ ...base, ...usage, elapsedMs: Date.now() - started, outcome: 'invalid_output' });
      throw new RouteError('invalid_output', 'The model returned an unreadable answer', binding.model);
    }
    record({ ...base, ...usage, elapsedMs: Date.now() - started, outcome: 'ok' });
    return { value: parsed, model: binding.model, effort: binding.effort };
  }
}

function extractJson(text: string): string {
  const t = text.trim();
  if (t.startsWith('{')) return t;
  const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(t);
  if (fence?.[1]) return fence[1].trim();
  const i = t.indexOf('{');
  const j = t.lastIndexOf('}');
  return i >= 0 && j > i ? t.slice(i, j + 1) : t;
}

/* ───────────────────────── Unity Gateway adapter ───────────────────────── */

export interface GatewayCredentials {
  host: string;
  token: string;
}

function normalizeHost(h: string): string {
  const withScheme = /^https?:\/\//.test(h) ? h : `https://${h}`;
  return withScheme.replace(/\/+$/, '');
}

/**
 * Calls the Neon AI Gateway (OpenAI-compatible) with the app's gateway token, which stays
 * server-side. Bindings name Databricks system models (`system.ai.<name>`); Neon names the same
 * models without the prefix. Neon serves the Responses API only for OpenAI models, so other
 * models' `responses` bindings go to chat completions instead.
 */
export function neonModel(model: string): string {
  return model.replace(/^system\.ai\./, '');
}
function neonApi(binding: AdapterRequest['binding']): 'responses' | 'chat' {
  return binding.api === 'responses' && neonModel(binding.model).startsWith('gpt-') ? 'responses' : 'chat';
}

export class GatewayAdapter implements ModelAdapter {
  constructor(private readonly creds: GatewayCredentials) {
    if (!creds.host) throw new Error('NEON_AI_GATEWAY_BASE_URL is not set.');
    if (!creds.token) throw new Error('NEON_AI_GATEWAY_TOKEN is not set.');
  }

  async call(req: AdapterRequest): Promise<AdapterResponse> {
    const binding = { ...req.binding, model: neonModel(req.binding.model) };
    const api = neonApi(req.binding);
    const url = `${normalizeHost(this.creds.host)}/${api === 'responses' ? 'openai/v1/responses' : 'v1/chat/completions'}`;
    const body = api === 'responses' ? responsesBody({ ...req, binding }) : chatBody({ ...req, binding });
    const timeout = AbortSignal.timeout(binding.timeoutMs);
    const signal = req.signal ? AbortSignal.any([req.signal, timeout]) : timeout;
    let resp: Response;
    try {
      resp = await fetch(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.creds.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      });
    } catch (e) {
      if (req.signal?.aborted) throw new RouteError('cancelled', 'Cancelled', binding.model);
      if (timeout.aborted) throw new RouteError('timeout', 'The model took too long', binding.model);
      throw new RouteError('unavailable', e instanceof Error ? e.message : 'Network error', binding.model);
    }
    const text = await resp.text();
    if (!resp.ok) {
      const kind: FailureKind =
        resp.status === 429 || /rate limit/i.test(text)
          ? 'rate_limited'
          : resp.status === 401 || resp.status === 403
            ? 'denied'
            : resp.status === 404 || resp.status >= 500
              ? 'unavailable'
              : 'error';
      throw new RouteError(kind, `Gateway ${resp.status}`, binding.model);
    }
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw new RouteError('invalid_output', 'Gateway returned non-JSON', binding.model);
    }
    return api === 'responses' ? readResponses(json, binding.model) : readChat(json, binding.model);
  }
}

function responsesBody(req: AdapterRequest) {
  const { binding } = req;
  return {
    model: binding.model,
    reasoning: { effort: binding.effort },
    max_output_tokens: binding.maxOutputTokens,
    instructions: req.system,
    input: [
      {
        role: 'user',
        content: req.parts.map((p) =>
          p.type === 'text'
            ? { type: 'input_text', text: p.text }
            : {
                type: 'input_image',
                image_url: `data:${p.mime};base64,${p.data.toString('base64')}`,
                ...(binding.imageDetail ? { detail: binding.imageDetail } : {}),
              }
        ),
      },
    ],
    text: { format: { type: 'json_schema', name: req.jsonSchema.name, strict: true, schema: req.jsonSchema.schema } },
  };
}

function chatBody(req: AdapterRequest) {
  const { binding } = req;
  return {
    model: binding.model,
    reasoning_effort: binding.effort,
    max_tokens: binding.maxOutputTokens,
    messages: [
      { role: 'system', content: req.system },
      {
        role: 'user',
        content: req.parts.map((p) =>
          p.type === 'text'
            ? { type: 'text', text: p.text }
            : { type: 'image_url', image_url: { url: `data:${p.mime};base64,${p.data.toString('base64')}`, ...(binding.imageDetail ? { detail: binding.imageDetail } : {}) } }
        ),
      },
    ],
    response_format: { type: 'json_schema', json_schema: { name: req.jsonSchema.name, strict: true, schema: req.jsonSchema.schema } },
  };
}

const ResponsesJson = z.object({
  model: z.string().optional(),
  output: z.array(z.object({ type: z.string().optional(), content: z.array(z.object({ type: z.string().optional(), text: z.string().optional() })).nullish() })).optional(),
  usage: z
    .object({ input_tokens: z.number().optional(), output_tokens: z.number().optional(), output_tokens_details: z.object({ reasoning_tokens: z.number().optional() }).nullish() })
    .nullish(),
});

function readResponses(json: unknown, model: string): AdapterResponse {
  const p = ResponsesJson.safeParse(json);
  if (!p.success) throw new RouteError('invalid_output', 'Unexpected gateway response', model);
  const r = p.data;
  const text = (r.output ?? [])
    .filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? [])
    .filter((c) => c.type === 'output_text')
    .map((c) => c.text ?? '')
    .join('');
  if (!text) throw new RouteError('invalid_output', 'The model returned no answer', model);
  return {
    text,
    model: r.model ?? model,
    usage: { inputTokens: r.usage?.input_tokens, outputTokens: r.usage?.output_tokens, reasoningTokens: r.usage?.output_tokens_details?.reasoning_tokens },
  };
}

const ChatJson = z.object({
  model: z.string().optional(),
  choices: z.array(z.object({ message: z.object({ content: z.string().nullish() }).optional() })).optional(),
  usage: z.object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() }).nullish(),
});

function readChat(json: unknown, model: string): AdapterResponse {
  const p = ChatJson.safeParse(json);
  if (!p.success) throw new RouteError('invalid_output', 'Unexpected gateway response', model);
  const r = p.data;
  const text = r.choices?.[0]?.message?.content ?? '';
  if (!text) throw new RouteError('invalid_output', 'The model returned no answer', model);
  return { text, model: r.model ?? model, usage: { inputTokens: r.usage?.prompt_tokens, outputTokens: r.usage?.completion_tokens } };
}
