import { getExecutionContext } from '@databricks/appkit';
import { z } from 'zod';

export class ServingError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function endpointName(): string {
  const name = process.env.DATABRICKS_SERVING_ENDPOINT_NAME?.trim();
  if (!name) throw new Error('DATABRICKS_SERVING_ENDPOINT_NAME is not set');
  return name;
}

/** POSTs to a workspace serving path as the app service principal, with native fetch (long timeouts). */
async function callServing(path: string, payload: unknown, timeoutMs: number): Promise<unknown> {
  const client = getExecutionContext().client;
  const headers = new Headers({ 'Content-Type': 'application/json' });
  await client.authenticate(headers);
  const res = await fetch(new URL(path, await client.getHost()).toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) throw new ServingError(`Serving request failed (${res.status}): ${text.slice(0, 400)}`, res.status);
  return JSON.parse(text);
}

const ChatResponse = z.object({
  choices: z
    .array(z.object({ message: z.object({ content: z.string().nullable().optional() }).loose() }).loose())
    .min(1),
});

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(trimmed.slice(start, end + 1));
    throw new Error('The model did not return JSON');
  }
}

/** Asks the chat model for a JSON object and validates it. Retries once on malformed output. */
export async function chatJson<T>(
  system: string,
  user: string,
  schema: z.ZodType<T>,
  opts: { temperature?: number; maxTokens?: number } = {},
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raw = await callServing(
        `/serving-endpoints/${encodeURIComponent(endpointName())}/invocations`,
        {
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
          response_format: { type: 'json_object' },
          temperature: opts.temperature ?? 0.9,
          max_tokens: opts.maxTokens ?? 600,
        },
        90_000,
      );
      const content = ChatResponse.parse(raw).choices[0]?.message.content ?? '';
      return schema.parse(extractJson(content));
    } catch (err) {
      lastError = err;
      if (err instanceof ServingError && err.status !== 429 && err.status < 500) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('The model call failed');
}

const IMAGE_MODEL = 'gpt-image-2.6-sunburst';

const ImageResponse = z.object({
  output: z.array(
    z.object({ type: z.string(), result: z.string().optional(), output_format: z.string().optional() }).loose(),
  ),
});

/** Generates one JPEG image. Returns its base64 data. */
export async function generateImageBase64(prompt: string, size: string): Promise<string> {
  const request = (imageModel?: string) =>
    callServing(
      '/serving-endpoints/responses',
      {
        model: endpointName(),
        input: prompt,
        tools: [
          {
            type: 'image_generation',
            output_format: 'jpeg',
            quality: 'medium',
            size,
            ...(imageModel ? { model: imageModel } : {}),
          },
        ],
      },
      280_000,
    );
  let raw: unknown;
  try {
    raw = await request(IMAGE_MODEL);
  } catch (err) {
    if (!(err instanceof ServingError && err.status === 400 && err.message.includes(IMAGE_MODEL))) throw err;
    raw = await request();
  }
  const body = ImageResponse.parse(raw);
  const call = body.output.find((o) => o.type === 'image_generation_call' && o.result);
  if (!call?.result) throw new Error('The model returned no image');
  return call.result;
}
