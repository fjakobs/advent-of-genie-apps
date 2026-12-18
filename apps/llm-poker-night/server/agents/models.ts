/**
 * Model access for poker agents. Runs as the app service principal: games run in the background,
 * independent of any spectator's browser session.
 */
import { createWorkspaceClient } from '@databricks/appkit';
import { z } from 'zod';
import type { ModelOption } from '../../shared/types/poker';

type Client = ReturnType<typeof createWorkspaceClient>;
let client: Client | null = null;
function ws(): Client {
  if (!client) client = createWorkspaceClient();
  return client;
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: unknown;
  tool_calls?: unknown[];
  tool_call_id?: string;
  name?: string;
  [k: string]: unknown;
}

export interface ToolSpec {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface ToolCall {
  id: string;
  name: string;
  args: string;
}

export interface ChatResult {
  /** The assistant message exactly as returned (provider fields like thought signatures preserved). */
  message: ChatMessage;
  text: string | null;
  toolCalls: ToolCall[];
  inputTokens: number;
  outputTokens: number;
  latencyMs: number;
}

export class InferenceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly contextLimit: boolean,
  ) {
    super(message);
  }
}

const toolCallSchema = z.object({
  id: z.string().optional(),
  function: z.object({ name: z.string(), arguments: z.union([z.string(), z.record(z.string(), z.unknown())]).optional() }),
});
const responseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z
          .object({
            content: z.unknown().optional(),
            tool_calls: z.array(z.unknown()).nullish(),
          })
          .passthrough(),
      }),
    )
    .min(1),
  usage: z.object({ prompt_tokens: z.number().optional(), completion_tokens: z.number().optional() }).partial().optional(),
});

/** Text from string content or from an array of content parts (Gemini returns parts). */
export function contentText(content: unknown): string | null {
  if (typeof content === 'string') return content.trim() || null;
  if (Array.isArray(content)) {
    const parts = content
      .map((p: unknown) => {
        if (typeof p === 'string') return p;
        if (p && typeof p === 'object' && 'text' in p && typeof p.text === 'string') return p.text;
        return '';
      })
      .filter(Boolean);
    return parts.join('\n').trim() || null;
  }
  return null;
}

/** Models that reject function tools unless reasoning is turned off. Learned at runtime too. */
const needsReasoningOff = new Set<string>();
const rejectsReasoningField = new Set<string>();

/** OpenAI reasoning models (GPT-5.x, GPT-6.x) reject function tools on chat completions unless reasoning is off. */
function isGptReasoning(model: string) {
  return /gpt-(5|6)(?![0-9])/.test(model);
}

/** Models that only accept function tools on the Responses API (learned at runtime). */
const useResponses = new Set<string>();

const RESPONSES_PATH = '/ai-gateway/mlflow/v1/responses';

function asText(content: unknown): string {
  if (typeof content === 'string') return content;
  return contentText(content) ?? (content == null ? '' : JSON.stringify(content));
}

/** Chat-completions history → Responses API input items. */
function toResponsesInput(messages: ChatMessage[]): unknown[] {
  const items: unknown[] = [];
  for (const m of messages) {
    if (m.role === 'tool') {
      items.push({ type: 'function_call_output', call_id: m.tool_call_id ?? '', output: asText(m.content) });
      continue;
    }
    const text = asText(m.content);
    if (text) items.push({ role: m.role, content: text });
    if (m.role === 'assistant') {
      for (const tc of m.tool_calls ?? []) {
        const p = toolCallSchema.safeParse(tc);
        if (!p.success) continue;
        const args = typeof p.data.function.arguments === 'string' ? p.data.function.arguments : JSON.stringify(p.data.function.arguments ?? {});
        items.push({ type: 'function_call', call_id: p.data.id ?? '', name: p.data.function.name, arguments: args });
      }
    }
  }
  return items;
}

const fnCallItem = z.object({ type: z.literal('function_call'), call_id: z.string(), name: z.string(), arguments: z.string().optional() });
const messageItem = z.object({ type: z.literal('message'), content: z.array(z.object({ text: z.string().optional() })).optional() });
const responsesSchema = z.object({
  output: z.array(z.unknown()),
  usage: z.object({ input_tokens: z.number().optional(), output_tokens: z.number().optional() }).partial().optional(),
});

async function chatResponses(opts: Parameters<typeof chat>[0], started: number): Promise<ChatResult> {
  const body: Record<string, unknown> = {
    model: opts.model,
    input: toResponsesInput(opts.messages),
    // Reasoning tokens count against the output budget; leave room for a short think.
    max_output_tokens: opts.maxTokens + 2000,
    reasoning: { effort: 'low' },
    store: false,
  };
  if (opts.tools.length) {
    body.tools = opts.tools.map((t) => ({ type: 'function', name: t.function.name, description: t.function.description, parameters: t.function.parameters }));
    body.tool_choice = opts.toolChoice ?? 'auto';
  }
  const res = await post(RESPONSES_PATH, body, opts.signal);
  if (res.status < 200 || res.status >= 300) {
    const lower = res.text.toLowerCase();
    if (isUnroutable(lower)) markUnroutable(opts.model);
    const contextLimit = /context|too long|maximum.*tokens|token limit/.test(lower) && res.status === 400;
    throw new InferenceError(`Model call failed (${res.status}): ${res.text.slice(0, 400)}`, res.status, contextLimit);
  }
  let json: unknown;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new InferenceError('Model returned a non-JSON response', 502, false);
  }
  const parsed = responsesSchema.safeParse(json);
  if (!parsed.success) throw new InferenceError('Model returned an unexpected response shape', 502, false);
  const texts: string[] = [];
  const toolCalls: ToolCall[] = [];
  for (const item of parsed.data.output) {
    const fn = fnCallItem.safeParse(item);
    if (fn.success) {
      toolCalls.push({ id: fn.data.call_id, name: fn.data.name, args: fn.data.arguments ?? '{}' });
      continue;
    }
    const msg = messageItem.safeParse(item);
    if (msg.success) for (const c of msg.data.content ?? []) if (c.text) texts.push(c.text);
  }
  const text = texts.join('\n').trim() || null;
  // Keep history in chat-completions shape so the harness stays provider-agnostic.
  const message: ChatMessage = { role: 'assistant', content: text ?? '' };
  if (toolCalls.length) {
    message.tool_calls = toolCalls.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: t.args } }));
  }
  return {
    message,
    text,
    toolCalls,
    inputTokens: parsed.data.usage?.input_tokens ?? 0,
    outputTokens: parsed.data.usage?.output_tokens ?? 0,
    latencyMs: Date.now() - started,
  };
}

async function post(path: string, body: Record<string, unknown>, signal: AbortSignal): Promise<{ status: number; text: string }> {
  const c = ws();
  const host = await c.getHost();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  await c.authenticate(headers);
  const res = await fetch(`${host}${path}`, { method: 'POST', headers, body: JSON.stringify(body), signal });
  return { status: res.status, text: await res.text() };
}

export async function chat(opts: {
  model: string;
  route: 'model-service' | 'serving-endpoint';
  messages: ChatMessage[];
  tools: ToolSpec[];
  maxTokens: number;
  signal: AbortSignal;
  /** 'none' keeps the tool definitions (history with tool calls stays valid) but asks for a text-only reply. */
  toolChoice?: 'auto' | 'none';
}): Promise<ChatResult> {
  const started = Date.now();
  if (opts.route === 'model-service' && useResponses.has(opts.model)) return chatResponses(opts, started);
  const path =
    opts.route === 'serving-endpoint'
      ? `/serving-endpoints/${encodeURIComponent(opts.model)}/invocations`
      : '/ai-gateway/mlflow/v1/chat/completions';
  const base: Record<string, unknown> = {
    messages: plainRoles.has(opts.model) ? toPlainRoles(opts.messages) : opts.messages,
    max_tokens: opts.maxTokens,
  };
  if (opts.tools.length) {
    base.tools = opts.tools;
    base.tool_choice = opts.toolChoice ?? 'auto';
  }
  if (opts.route === 'model-service') base.model = opts.model;

  const withReasoning = (b: Record<string, unknown>) =>
    needsReasoningOff.has(opts.model) || (isGptReasoning(opts.model) && !rejectsReasoningField.has(opts.model))
      ? { ...b, reasoning_effort: 'none' }
      : b;

  let res = await post(path, withReasoning(base), opts.signal);
  // e.g. GPT-6.3: tools need reasoning off on chat completions, but the model can't turn reasoning off.
  const needsResponsesApi = (t: string) => t.includes('/v1/responses') || (t.includes('reasoning_effort') && t.includes("does not support 'none'"));
  if (res.status === 400 && opts.route === 'model-service' && needsResponsesApi(res.text.toLowerCase())) {
    useResponses.add(opts.model);
    return chatResponses(opts, started);
  }
  if (res.status === 400 && !plainRoles.has(opts.model) && res.text.toLowerCase().includes('roles must alternate')) {
    plainRoles.add(opts.model);
    base.messages = toPlainRoles(opts.messages);
    res = await post(path, withReasoning(base), opts.signal);
  }
  if (res.status === 400) {
    const t = res.text.toLowerCase();
    // "Function tools with reasoning_effort are not supported ... set reasoning_effort to 'none'": turn reasoning off.
    const wantsOff = t.includes('reasoning') && (t.includes('tool') || t.includes("'none'"));
    if (wantsOff && !needsReasoningOff.has(opts.model)) {
      needsReasoningOff.add(opts.model);
      rejectsReasoningField.delete(opts.model);
      res = await post(path, withReasoning(base), opts.signal);
    } else if (!wantsOff && t.includes('reasoning_effort') && !rejectsReasoningField.has(opts.model)) {
      // The model doesn't know the field at all: drop it.
      rejectsReasoningField.add(opts.model);
      needsReasoningOff.delete(opts.model);
      res = await post(path, base, opts.signal);
    }
  }
  if (res.status < 200 || res.status >= 300) {
    const lower = res.text.toLowerCase();
    if (isUnroutable(lower)) markUnroutable(opts.model);
    const contextLimit = /context|too long|maximum.*tokens|token limit|prompt is too long/.test(lower) && res.status === 400;
    throw new InferenceError(`Model call failed (${res.status}): ${res.text.slice(0, 400)}`, res.status, contextLimit);
  }
  let json: unknown;
  try {
    json = JSON.parse(res.text);
  } catch {
    throw new InferenceError('Model returned a non-JSON response', 502, false);
  }
  const parsed = responseSchema.safeParse(json);
  if (!parsed.success) throw new InferenceError('Model returned an unexpected response shape', 502, false);
  const choice = parsed.data.choices[0];
  if (!choice) throw new InferenceError('Model returned no choices', 502, false);
  const raw = choice.message;
  const toolCalls: ToolCall[] = [];
  const normalizedCalls: unknown[] = [];
  (raw.tool_calls ?? []).forEach((tc, i) => {
    const p = toolCallSchema.safeParse(tc);
    if (!p.success) return;
    const args = typeof p.data.function.arguments === 'string' ? p.data.function.arguments : JSON.stringify(p.data.function.arguments ?? {});
    // Some providers reuse ids (e.g. the function name); make them unique within the message.
    const id = `${p.data.id ?? 'call'}_${i}`;
    toolCalls.push({ id, name: p.data.function.name, args });
    const original = tc && typeof tc === 'object' ? tc : {};
    normalizedCalls.push({ ...original, id, type: 'function', function: { name: p.data.function.name, arguments: args } });
  });
  const text = contentText(raw.content);
  if (!toolCalls.length && text && opts.tools.length && opts.toolChoice !== 'none') {
    const recovered = toolCallFromText(text, opts.tools);
    if (recovered) {
      const id = `textcall_${Date.now().toString(36)}`;
      toolCalls.push({ id, name: recovered.name, args: recovered.args });
      normalizedCalls.push({ id, type: 'function', function: { name: recovered.name, arguments: recovered.args } });
    }
  }
  const message: ChatMessage = { ...raw, role: 'assistant', content: text ?? '', tool_calls: undefined };
  if (normalizedCalls.length) message.tool_calls = normalizedCalls;
  else delete message.tool_calls;
  return {
    message,
    text,
    toolCalls,
    inputTokens: parsed.data.usage?.prompt_tokens ?? 0,
    outputTokens: parsed.data.usage?.completion_tokens ?? 0,
    latencyMs: Date.now() - started,
  };
}

/* ---------------- replies that put the tool call in text ---------------- */

/** Models whose chat template only accepts strictly alternating user/assistant turns (e.g. Gemma). */
const plainRoles = new Set<string>();

/** Flattens system/tool messages into alternating user/assistant turns for strict chat templates. */
function toPlainRoles(messages: ChatMessage[]): ChatMessage[] {
  const out: { role: 'user' | 'assistant'; content: string }[] = [];
  const push = (role: 'user' | 'assistant', content: string) => {
    const last = out[out.length - 1];
    if (last && last.role === role) last.content = `${last.content}\n\n${content}`;
    else out.push({ role, content });
  };
  for (const m of messages) {
    const text = asText(m.content);
    if (m.role === 'assistant') {
      const calls = Array.isArray(m.tool_calls) ? m.tool_calls : [];
      const called = calls
        .map((c) => {
          const fn: unknown = c && typeof c === 'object' && 'function' in c ? c.function : null;
          if (!fn || typeof fn !== 'object' || !('name' in fn)) return '';
          const args = 'arguments' in fn && typeof fn.arguments === 'string' ? fn.arguments : '{}';
          return `{"name": "${String(fn.name)}", "arguments": ${args}}`;
        })
        .filter(Boolean)
        .join('\n');
      push('assistant', [text, called].filter(Boolean).join('\n') || '(no reply)');
    } else if (m.role === 'tool') push('user', `Tool result: ${text}`);
    else push('user', m.role === 'system' ? `Instructions:\n${text}` : text);
  }
  if (out[0]?.role === 'assistant') out.unshift({ role: 'user', content: '(start)' });
  return out;
}

function scalar(v: string): unknown {
  const t = v.trim().replace(/,$/, '').trim();
  const unq = t.replace(/^(['"])([\s\S]*)\1$/, '$2');
  if (unq !== t) return unq;
  if (/^-?\d+$/.test(t)) return Number(t);
  if (t.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(t.replace(/'/g, '"'));
      return parsed;
    } catch {
      return [];
    }
  }
  return t;
}

/** `play(action=bet, amount=20, reasoning=...)` → args. Values may be unquoted and contain commas. */
function parsePythonicArgs(body: string): Record<string, unknown> {
  const keys = [...body.matchAll(/(?:^|[,\s(])([a-z_]+)\s*=/g)];
  const args: Record<string, unknown> = {};
  keys.forEach((k, i) => {
    const start = (k.index ?? 0) + k[0].length;
    const end = i + 1 < keys.length ? (keys[i + 1]?.index ?? body.length) : body.length;
    const name = k[1];
    if (name) args[name] = scalar(body.slice(start, end));
  });
  return args;
}

function firstJsonObject(text: string): unknown {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === '\\') i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      try {
        const parsed: unknown = JSON.parse(text.slice(start, i + 1));
        return parsed;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Some models write the tool call as text (JSON or `name(k=v)`); recover it so their turn still counts. */
function toolCallFromText(text: string, tools: ToolSpec[]): { name: string; args: string } | null {
  const names = tools.map((t) => t.function.name);
  const pythonic = text.match(new RegExp(`\\b(${names.join('|')})\\s*\\(([\\s\\S]*)\\)`));
  if (pythonic?.[1] && pythonic[2] !== undefined) {
    const body = pythonic[2].trim();
    const asJson = body.startsWith('{') ? firstJsonObject(body) : null;
    const args = asJson && typeof asJson === 'object' ? asJson : parsePythonicArgs(body);
    return { name: pythonic[1], args: JSON.stringify(args) };
  }
  const obj = firstJsonObject(text) ?? firstJsonObject(text.replace(/[\r\n\t]+/g, ' '));
  if (!obj || typeof obj !== 'object') {
    // Last resort for near-JSON (cut off, stray characters): pull the play fields out directly.
    const action = text.match(/"action"\s*:\s*"(fold|check|call|bet|raise|all_in)"/)?.[1];
    if (!action || !names.includes('play')) return null;
    const amount = text.match(/"amount"\s*:\s*(\d+)/)?.[1];
    const reasoning = text.match(/"reasoning"\s*:\s*"((?:[^"\\]|\\.)*)/)?.[1];
    return { name: 'play', args: JSON.stringify({ action, ...(amount ? { amount: Number(amount) } : {}), ...(reasoning ? { reasoning } : {}) }) };
  }
  if ('name' in obj && typeof obj.name === 'string' && names.includes(obj.name)) {
    const inner = 'arguments' in obj ? obj.arguments : 'parameters' in obj ? obj.parameters : {};
    const args = typeof inner === 'string' ? inner : JSON.stringify(inner ?? {});
    return { name: obj.name, args };
  }
  if ('action' in obj && names.includes('play')) return { name: 'play', args: JSON.stringify(obj) };
  return null;
}

/* ---------------- model discovery ---------------- */

/** Some models are listed in the catalog but nothing serves them ("Could not route request"): hide those. */
const UNROUTABLE_TTL_MS = 30 * 60_000;
const routeChecks = new Map<string, { at: number; ok: boolean; flaky: boolean }>();

/** Errors (or refusals) that mean the platform won't serve this model to the app, not a one-off failure. */
function isUnroutable(lowerText: string): boolean {
  return (
    lowerText.includes('could not route request') ||
    lowerText.includes('rate limit set to 0') ||
    lowerText.includes('is deprecated') ||
    lowerText.includes('endpoint_not_found') ||
    lowerText.includes('does not support the requested unified mlflow api') ||
    (lowerText.includes('blocked by') && lowerText.includes('service policy'))
  );
}

function markUnroutable(model: string) {
  routeChecks.set(model, { at: Date.now(), ok: false, flaky: false });
  cache = null;
}

/** How long a failed check hides a model when the failure may be temporary (timeouts, 5xx, rate limits). */
const FLAKY_TTL_MS = 10 * 60_000;

/**
 * One tiny call. Hidden: models the platform won't serve, and ones that time out, error (5xx) or are
 * rate-limited right now. A 400 about parameters still means the model is served, so it stays.
 */
export async function probeRoute(model: string): Promise<boolean> {
  const hit = routeChecks.get(model);
  if (hit && Date.now() - hit.at < (hit.ok || !hit.flaky ? UNROUTABLE_TTL_MS : FLAKY_TTL_MS)) return hit.ok;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  let ok = true;
  let flaky = false;
  try {
    const res = await post('/ai-gateway/mlflow/v1/chat/completions', { model, messages: [{ role: 'user', content: 'hi' }], max_tokens: 16 }, ctrl.signal);
    // A policy block can come back as a normal reply whose text says so, hence the text check on any status.
    if (isUnroutable(res.text.toLowerCase().slice(0, 4000))) ok = false;
    else if (res.status === 429 || res.status >= 500) {
      ok = false;
      flaky = true;
    }
  } catch {
    // No answer within 20 s: too slow to seat at a table.
    ok = false;
    flaky = true;
  }
  clearTimeout(timer);
  routeChecks.set(model, { at: Date.now(), ok, flaky });
  return ok;
}

let probing: Promise<void> | null = null;

/** Checks every catalog model in the background; when one turns out unusable, the next listing drops it. */
function probeInBackground(models: ModelOption[]) {
  if (probing) return;
  const now = Date.now();
  const queue = models.filter((m) => {
    const hit = routeChecks.get(m.model);
    const ttl = hit && !hit.ok && hit.flaky ? FLAKY_TTL_MS : UNROUTABLE_TTL_MS;
    return m.route === 'model-service' && (!hit || now - hit.at >= ttl);
  });
  if (!queue.length) return;
  let dropped = false;
  const workers = Array.from({ length: 8 }, async () => {
    for (let m = queue.shift(); m; m = queue.shift()) if (!(await probeRoute(m.model))) dropped = true;
  });
  probing = Promise.all(workers).then(() => {
    probing = null;
    if (dropped) cache = null;
  });
}

const listSchema = z.object({
  model_services: z
    .array(
      z.object({
        name: z.string(),
        supported_api_types: z.array(z.string()).optional(),
        capabilities: z.object({ function_calling: z.boolean().optional() }).partial().optional(),
        availability: z.string().optional(),
      }),
    )
    .optional(),
  next_page_token: z.string().optional(),
});

/** Models confirmed to complete tool calls on this workspace; others are listed but flagged. */
export const VERIFIED = new Set([
  'system.ai.claude-sonnet-5-5',
  'system.ai.claude-sonnet-4-5',
  'system.ai.gemini-3-5-flash',
  'system.ai.gemini-3-1-pro',
  'system.ai.gpt-5-6-terra',
  'system.ai.gpt-5-4-mini',
  'system.ai.grok-4-6',
  'system.ai.llama-4-maverick',
  'system.ai.qwen3-next-80b-a3b-instruct',
]);

export function shortName(model: string): string {
  const base = model.replace(/^system\.ai\./, '').replace(/^databricks-/, '');
  const pretty = base
    .split('-')
    .map((w) => {
      if (/^\d+$/.test(w)) return w;
      if (w === 'gpt') return 'GPT';
      if (/^[a-z]\d/.test(w)) return w.toUpperCase();
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ')
    // "5 5" → "5.5"
    .replace(/(\d) (\d)(?!\d)/g, '$1.$2');
  return pretty.replace(/^GPT (\d)/, 'GPT-$1');
}

let cache: { at: number; models: ModelOption[] } | null = null;

/** Models left out of the lobby on purpose (owner's choice), whatever the catalog offers. */
const EXCLUDED = new Set(['system.ai.amazon-ergo-1-0', 'system.ai.gemini-4-neon']);

export async function listModels(): Promise<ModelOption[]> {
  if (cache && Date.now() - cache.at < 5 * 60_000) return cache.models;
  const c = ws();
  const out: ModelOption[] = [];
  let token: string | undefined;
  for (let page = 0; page < 10; page++) {
    const query: Record<string, string> = { parent: 'schemas/system.ai', page_size: '500' };
    if (token) query.page_token = token;
    const res = await c.request({ method: 'GET', path: '/api/2.1/unity-catalog/model-services', query });
    const parsed = listSchema.safeParse(await res.json());
    if (!parsed.success) break;
    for (const m of parsed.data.model_services ?? []) {
      const full = m.name.replace(/^model-services\//, '');
      const chatOk = (m.supported_api_types ?? []).includes('mlflow/v1/chat/completions');
      const tools = m.capabilities?.function_calling !== false;
      const available = !m.availability || m.availability === 'AVAILABILITY_AVAILABLE';
      if (!chatOk || !tools || !available || EXCLUDED.has(full)) continue;
      out.push({ model: full, route: 'model-service', label: full, shortName: shortName(full) });
    }
    token = parsed.data.next_page_token || undefined;
    if (!token) break;
  }
  const endpoint = process.env.DATABRICKS_SERVING_ENDPOINT_NAME;
  if (endpoint && endpoint.trim()) {
    out.unshift({ model: endpoint, route: 'serving-endpoint', label: `${endpoint} (serving endpoint)`, shortName: shortName(endpoint) });
  }
  out.sort((a, b) => {
    const va = a.route === 'serving-endpoint' || VERIFIED.has(a.model) ? 0 : 1;
    const vb = b.route === 'serving-endpoint' || VERIFIED.has(b.model) ? 0 : 1;
    return va - vb || a.shortName.localeCompare(b.shortName);
  });
  probeInBackground(out);
  const usable = out.filter((m) => routeChecks.get(m.model)?.ok !== false);
  cache = { at: Date.now(), models: usable };
  return usable;
}

export function isVerified(m: ModelOption): boolean {
  return m.route === 'serving-endpoint' || VERIFIED.has(m.model);
}
