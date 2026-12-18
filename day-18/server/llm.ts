import { getExecutionContext } from '@databricks/appkit';
import { z } from 'zod';

/** Chat model behind Databricks AI Gateway. Required; set in app.yaml. */
export function llmEndpoint(): string {
  const name = process.env.LLM_ENDPOINT?.trim();
  if (!name) throw new Error('LLM_ENDPOINT is not configured');
  return name;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

type Message = { role: 'system' | 'user' | 'assistant'; content: string };

const ChatResponse = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }).loose())]).nullable(),
        }).loose(),
      }).loose(),
    )
    .min(1),
}).loose();

/**
 * Calls the chat endpoint in the current execution context (the signed-in user inside
 * `appkit.asUser(req).run`). Uses native fetch so long generations are not cut off.
 */
async function chatOnce(messages: Message[], maxTokens: number, timeoutMs: number, schema?: Record<string, unknown>): Promise<string> {
  const { client } = getExecutionContext();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  await client.authenticate(headers);
  const body: Record<string, unknown> = { messages, max_tokens: maxTokens, temperature: 0.4 };
  if (schema) body.response_format = { type: 'json_schema', json_schema: { name: 'result', schema, strict: false } };
  const url = new URL(`/serving-endpoints/${encodeURIComponent(llmEndpoint())}/invocations`, await client.getHost());
  const res = await fetch(url.toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new LlmError(`Model request failed (${res.status}): ${text.slice(0, 300)}`, res.status);
  const parsed = ChatResponse.safeParse(JSON.parse(text));
  if (!parsed.success) throw new LlmError('Model returned an unexpected response shape');
  const content = parsed.data.choices[0]?.message.content;
  const out = typeof content === 'string' ? content : (content ?? []).map((p) => p.text ?? '').join('');
  if (!out.trim()) throw new LlmError('Model returned an empty response');
  return out;
}

/** Pulls the first JSON object out of model text (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced?.[1] ?? text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new LlmError('Model response contained no JSON object');
  return JSON.parse(candidate.slice(start, end + 1));
}

/**
 * Asks for JSON matching `schema`, validates it, and retries once with the validation
 * error when the first answer is empty, malformed or off-schema.
 */
export async function chatJson<T>(opts: {
  system: string;
  user: string;
  schema: z.ZodType<T>;
  jsonSchema?: Record<string, unknown>;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<T> {
  const messages: Message[] = [
    { role: 'system', content: opts.system },
    { role: 'user', content: opts.user },
  ];
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const text = await chatOnce(messages, opts.maxTokens ?? 1200, opts.timeoutMs ?? 30_000, opts.jsonSchema);
      const result = opts.schema.safeParse(extractJson(text));
      if (result.success) return result.data;
      lastError = new LlmError(`Model JSON failed validation: ${z.prettifyError(result.error).slice(0, 400)}`);
      messages.push({ role: 'assistant', content: text });
      messages.push({ role: 'user', content: `That JSON was invalid: ${z.prettifyError(result.error).slice(0, 600)}. Reply again with corrected JSON only.` });
    } catch (err) {
      lastError = err;
      if (err instanceof LlmError && err.status && err.status < 500 && err.status !== 429) break;
    }
  }
  throw lastError instanceof Error ? lastError : new LlmError('Model request failed');
}

/** Plain-text completion with one retry; returns null instead of throwing. */
export async function chatText(system: string, user: string, maxTokens = 300): Promise<string | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return (await chatOnce([{ role: 'system', content: system }, { role: 'user', content: user }], maxTokens, 20_000)).trim();
    } catch (err) {
      console.warn('chatText failed:', err instanceof Error ? err.message : String(err));
    }
  }
  return null;
}
