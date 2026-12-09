import { z } from 'zod';
import { HttpError, requireEnv, type WsPost } from './security';

const chatResponse = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.union([
            z.string(),
            z.array(z.object({ type: z.string().optional(), text: z.string().optional() })),
            z.null(),
          ]),
        }),
      }),
    )
    .min(1),
  usage: z.object({ total_tokens: z.number().optional() }).optional(),
});

export interface AiCallMeta {
  model: string;
  latencyMs: number;
  totalTokens: number | null;
}

function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model reply contained no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

/** Calls the configured serving endpoint as the signed-in principal and parses a JSON reply. */
export async function chatJson<T>(
  post: WsPost,
  schema: z.ZodType<T>,
  system: string,
  user: string,
  maxTokens = 2500,
): Promise<{ data: T; meta: AiCallMeta }> {
  const endpoint = requireEnv('DATABRICKS_SERVING_ENDPOINT_NAME');
  const started = Date.now();
  const res = await post(`/serving-endpoints/${encodeURIComponent(endpoint)}/invocations`, {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
  });
  const bodyText = res.text;
  if (!res.ok) {
    console.error(`[ai] ${endpoint} HTTP ${res.status}: ${bodyText.slice(0, 500)}`);
    throw new HttpError(502, `The AI model returned an error (HTTP ${res.status}).`);
  }
  const parsed = chatResponse.safeParse(JSON.parse(bodyText));
  if (!parsed.success) {
    console.error('[ai] unexpected response shape', bodyText.slice(0, 500));
    throw new HttpError(502, 'The AI model returned an unexpected response.');
  }
  const content = parsed.data.choices[0]?.message.content ?? null;
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((p) => p.text ?? '').join('')
        : '';
  let json: unknown;
  try {
    json = extractJson(text);
  } catch (e) {
    console.error('[ai] could not parse JSON', text.slice(0, 800), e);
    throw new HttpError(502, 'The AI model reply could not be read. Try again.');
  }
  const out = schema.safeParse(json);
  if (!out.success) {
    console.error('[ai] schema mismatch', out.error.message, text.slice(0, 800));
    throw new HttpError(502, 'The AI model reply was incomplete. Try again.');
  }
  return {
    data: out.data,
    meta: {
      model: endpoint,
      latencyMs: Date.now() - started,
      totalTokens: parsed.data.usage?.total_tokens ?? null,
    },
  };
}
