/**
 * The three audio transports, behind one call shape. Each sends neutrally labelled WAV clips
 * plus a task prompt and returns the model's structured JSON answer:
 *
 *  A  'astra-tool'   Astra on the OpenAI Responses route. The model calls the application
 *                    function listen_to_render with opaque handles; the backend resolves them
 *                    and returns the audio as function_call_output content (input_audio).
 *  B  'astra-direct' Astra on the same route, input_audio in the user message.
 *  C  'gemini-chat'  Gemini on the Chat Completions route, one audio_url item per clip.
 *
 * No store / previous_response_id / background (Databricks pay-per-token models).
 */
import { randomBytes } from 'node:crypto';
import { GATEWAY_PATHS, GatewayCallError, LISTENER_MODELS, type GatewayClient } from './gateway';
import { toBase64 } from '../../shared/audio/wav';

export type RouteId = 'astra-tool' | 'astra-direct' | 'gemini-chat' | 'gemini-hydrogen-chat';
export const ROUTE_ORDER: RouteId[] = ['astra-tool', 'astra-direct', 'gemini-chat', 'gemini-hydrogen-chat'];

export const ROUTE_INFO: Record<RouteId, { model: string; path: string; api: string; listener: string }> = {
  'astra-tool': { model: LISTENER_MODELS.astra, path: GATEWAY_PATHS.openaiResponses, api: 'openai.responses/v1+function_call_output', listener: 'GPT-6.3 Astra (audio returned by listen_to_render)' },
  'astra-direct': { model: LISTENER_MODELS.astra, path: GATEWAY_PATHS.openaiResponses, api: 'openai.responses/v1+input_audio', listener: 'GPT-6.3 Astra (audio in the user message)' },
  'gemini-chat': { model: LISTENER_MODELS.carbon, path: GATEWAY_PATHS.chat, api: 'chat.completions/v1+audio_url', listener: 'Gemini 4 Carbon (audio_url)' },
  'gemini-hydrogen-chat': { model: LISTENER_MODELS.hydrogen, path: GATEWAY_PATHS.chat, api: 'chat.completions/v1+audio_url', listener: 'Gemini 4 Hydrogen (audio_url)' },
};

export interface Clip {
  label: string;
  wav: Uint8Array;
}

export interface ListenTask {
  system: string;
  prompt: string;
  schemaName: string;
  schema: Record<string, unknown>;
  effort?: 'low' | 'medium' | 'high';
  maxOutputTokens?: number;
  timeoutMs?: number;
}

export interface ListenResult {
  route: RouteId;
  model: string;
  json: unknown;
  /** True when the audio actually travelled inside a function_call_output. */
  toolRoundTrip: boolean;
  ms: number;
}

const dataUrl = (wav: Uint8Array) => `data:audio/wav;base64,${toBase64(wav)}`;

type Item = Record<string, unknown>;
const isItem = (x: unknown): x is Item => !!x && typeof x === 'object' && !Array.isArray(x);

function outputItems(resp: unknown): Item[] {
  if (!isItem(resp) || !Array.isArray(resp.output)) return [];
  return resp.output.filter(isItem);
}

function outputText(resp: unknown): string {
  if (isItem(resp) && typeof resp.output_text === 'string') return resp.output_text;
  let s = '';
  for (const it of outputItems(resp)) {
    if (it.type !== 'message' || !Array.isArray(it.content)) continue;
    for (const c of it.content) if (isItem(c) && typeof c.text === 'string') s += c.text;
  }
  return s;
}

function parseJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
  try {
    return JSON.parse(t);
  } catch {
    throw new GatewayCallError('error', 'The listener answered without readable JSON', 200);
  }
}

const textFormat = (task: ListenTask) => ({ format: { type: 'json_schema', name: task.schemaName, strict: true, schema: task.schema } });

async function astraDirect(gw: GatewayClient, clips: Clip[], task: ListenTask): Promise<unknown> {
  const content: Item[] = [{ type: 'input_text', text: task.prompt }];
  for (const c of clips) {
    content.push({ type: 'input_text', text: c.label });
    content.push({ type: 'input_audio', audio_url: dataUrl(c.wav) });
  }
  const resp = await gw.post(
    GATEWAY_PATHS.openaiResponses,
    {
      model: LISTENER_MODELS.astra,
      reasoning: { effort: task.effort ?? 'low' },
      max_output_tokens: task.maxOutputTokens ?? 4000,
      instructions: task.system,
      input: [{ role: 'user', content }],
      text: textFormat(task),
    },
    task.timeoutMs ?? 180_000
  );
  return parseJson(outputText(resp));
}

const TOOL = {
  type: 'function',
  name: 'listen_to_render',
  description: 'Returns the audio of the listed clips, in the order given, so you can hear them. Only handles from this conversation are valid.',
  strict: true,
  parameters: {
    type: 'object',
    properties: { handles: { type: 'array', items: { type: 'string' }, description: 'Opaque clip handles, in the order you want to hear them.' } },
    required: ['handles'],
    additionalProperties: false,
  },
};

/** Route A: the model asks for the audio through the application function. */
async function astraTool(gw: GatewayClient, clips: Clip[], task: ListenTask): Promise<{ json: unknown; roundTrip: boolean }> {
  const handles = clips.map(() => `clip_${randomBytes(6).toString('hex')}`);
  const byHandle = new Map(handles.map((h, i) => [h, clips[i]]));
  const listing = clips.map((c, i) => `${c.label}: handle ${handles[i]}`).join('\n');
  const user = {
    role: 'user',
    content: [{ type: 'input_text', text: `${task.prompt}\n\nThe clips are available through listen_to_render. Request all of them, in this order:\n${listing}` }],
  };
  const first = await gw.post(
    GATEWAY_PATHS.openaiResponses,
    {
      model: LISTENER_MODELS.astra,
      reasoning: { effort: task.effort ?? 'low' },
      max_output_tokens: task.maxOutputTokens ?? 4000,
      instructions: task.system,
      input: [user],
      tools: [TOOL],
      tool_choice: { type: 'function', name: 'listen_to_render' },
      parallel_tool_calls: false,
    },
    task.timeoutMs ?? 180_000
  );
  const items = outputItems(first);
  const call = items.find((i) => i.type === 'function_call' && i.name === 'listen_to_render');
  if (!call || typeof call.call_id !== 'string') throw new GatewayCallError('unsupported_modality', 'The model did not call listen_to_render', 200);
  let asked: string[] = [];
  try {
    const args: unknown = JSON.parse(typeof call.arguments === 'string' ? call.arguments : '{}');
    if (isItem(args) && Array.isArray(args.handles)) asked = args.handles.filter((h): h is string => typeof h === 'string');
  } catch {
    asked = [];
  }
  // Only handles attached to this run resolve; unknown ones are ignored. Missing ones are added in order.
  const order = [...asked.filter((h) => byHandle.has(h)), ...handles.filter((h) => !asked.includes(h))].filter((h, i, a) => a.indexOf(h) === i);
  const output: Item[] = [];
  for (const h of order) {
    const c = byHandle.get(h);
    if (!c) continue;
    output.push({ type: 'input_text', text: c.label });
    output.push({ type: 'input_audio', audio_url: dataUrl(c.wav) });
  }
  const result = { type: 'function_call_output', call_id: call.call_id, output };
  const follow = async (replayed: Item[]) =>
    gw.post(
      GATEWAY_PATHS.openaiResponses,
      {
        model: LISTENER_MODELS.astra,
        reasoning: { effort: task.effort ?? 'low' },
        max_output_tokens: task.maxOutputTokens ?? 4000,
        instructions: task.system,
        input: [user, ...replayed, result],
        tools: [TOOL],
        tool_choice: 'none',
        text: textFormat(task),
      },
      task.timeoutMs ?? 180_000
    );
  let second: unknown;
  try {
    second = await follow(items);
  } catch (e) {
    // Reasoning items can't always be replayed without storage; retry with the function call only.
    if (!(e instanceof GatewayCallError) || e.kind !== 'invalid_payload') throw e;
    second = await follow(items.filter((i) => i.type === 'function_call'));
  }
  return { json: parseJson(outputText(second)), roundTrip: true };
}

async function geminiChat(gw: GatewayClient, model: string, clips: Clip[], task: ListenTask): Promise<unknown> {
  const content: Item[] = [{ type: 'text', text: task.prompt }];
  for (const c of clips) {
    content.push({ type: 'text', text: c.label });
    content.push({ type: 'audio_url', audio_url: { url: dataUrl(c.wav) } });
  }
  const resp = await gw.post(
    GATEWAY_PATHS.chat,
    {
      model,
      max_tokens: task.maxOutputTokens ?? 4000,
      reasoning_effort: task.effort ?? 'low',
      messages: [
        { role: 'system', content: task.system },
        { role: 'user', content },
      ],
      response_format: { type: 'json_schema', json_schema: { name: task.schemaName, strict: true, schema: task.schema } },
    },
    task.timeoutMs ?? 240_000
  );
  const msg = isItem(resp) && Array.isArray(resp.choices) && isItem(resp.choices[0]) ? resp.choices[0].message : null;
  const c = isItem(msg) ? msg.content : null;
  const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => (isItem(p) && typeof p.text === 'string' ? p.text : '')).join('') : '';
  return parseJson(text);
}

export async function listenVia(gw: GatewayClient, route: RouteId, clips: Clip[], task: ListenTask): Promise<ListenResult> {
  const t0 = Date.now();
  const info = ROUTE_INFO[route];
  if (route === 'astra-tool') {
    const r = await astraTool(gw, clips, task);
    return { route, model: info.model, json: r.json, toolRoundTrip: r.roundTrip, ms: Date.now() - t0 };
  }
  const json = route === 'astra-direct' ? await astraDirect(gw, clips, task) : await geminiChat(gw, info.model, clips, task);
  return { route, model: info.model, json, toolRoundTrip: false, ms: Date.now() - t0 };
}
