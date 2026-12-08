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

async function callServing(path: string, payload: unknown): Promise<unknown> {
  const { client } = getExecutionContext();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  await client.authenticate(headers);
  const res = await fetch(new URL(path, await client.getHost()).toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(280_000),
  });
  const text = await res.text();
  if (!res.ok) throw new ServingError(`Serving request failed (${res.status}): ${text.slice(0, 400)}`, res.status);
  return JSON.parse(text);
}

const RESPONSES_MODEL = 'databricks-gpt-5-4-mini';
const IMAGE_MODEL = 'gpt-image-2.6-sunburst';

const ResponsesOutput = z.object({
  output: z.array(
    z
      .object({
        type: z.string(),
        result: z.string().optional(),
        output_format: z.string().optional(),
        content: z.array(z.object({ type: z.string(), text: z.string().optional() }).loose()).optional(),
      })
      .loose(),
  ),
});

export interface ImageRef {
  label: string;
  dataUrl: string;
}

/** Generates one image from a prompt and any number of labelled reference images. Returns a data URL. */
export async function generateImage(prompt: string, refs: ImageRef[]): Promise<string> {
  const content: unknown[] = [{ type: 'input_text', text: prompt }];
  refs.forEach((r, i) => {
    content.push({ type: 'input_text', text: `Reference image ${i + 1}: ${r.label}` });
    content.push({ type: 'input_image', image_url: r.dataUrl });
  });
  const input = [{ role: 'user', content }];
  const request = (imageModel?: string) =>
    callServing('/serving-endpoints/responses', {
      model: RESPONSES_MODEL,
      input,
      tools: [
        {
          type: 'image_generation',
          output_format: 'jpeg',
          size: '1024x1536',
          ...(imageModel ? { model: imageModel } : {}),
        },
      ],
    });
  let raw: unknown;
  try {
    raw = await request(IMAGE_MODEL);
  } catch (err) {
    if (!(err instanceof ServingError && err.status === 400 && err.message.includes(IMAGE_MODEL))) throw err;
    raw = await request();
  }
  const body = ResponsesOutput.parse(raw);
  const call = body.output.find((o) => o.type === 'image_generation_call' && o.result);
  if (!call?.result) {
    const text = responsesText(body);
    throw new Error(text ? `The model returned no image: ${text.slice(0, 200)}` : 'The model returned no image. Try again.');
  }
  return `data:image/${call.output_format ?? 'jpeg'};base64,${call.result}`;
}

function responsesText(body: z.infer<typeof ResponsesOutput>): string {
  return body.output
    .filter((o) => o.type === 'message')
    .flatMap((o) => o.content ?? [])
    .map((c) => c.text ?? '')
    .join('\n')
    .trim();
}

/** Asks the vision model about one image and returns its text reply. */
export async function askAboutImage(prompt: string, dataUrl: string): Promise<string> {
  const raw = await callServing('/serving-endpoints/responses', {
    model: RESPONSES_MODEL,
    input: [
      {
        role: 'user',
        content: [
          { type: 'input_text', text: prompt },
          { type: 'input_image', image_url: dataUrl },
        ],
      },
    ],
  });
  return responsesText(ResponsesOutput.parse(raw));
}

const ChatOutput = z.object({
  choices: z.array(
    z.object({
      message: z.object({
        content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }).loose()), z.null()]),
      }).loose(),
    }).loose(),
  ),
});

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Chat completion on the app's stylist endpoint (falls back to the responses model when none is configured). */
export async function chat(messages: ChatMessage[]): Promise<string> {
  const endpoint = process.env.DATABRICKS_SERVING_ENDPOINT_NAME?.trim();
  if (!endpoint) {
    const raw = await callServing('/serving-endpoints/responses', {
      model: RESPONSES_MODEL,
      input: messages.map((m) => ({ role: m.role === 'system' ? 'developer' : m.role, content: m.content })),
    });
    return responsesText(ResponsesOutput.parse(raw));
  }
  const raw = await callServing(`/serving-endpoints/${encodeURIComponent(endpoint)}/invocations`, {
    messages,
    max_tokens: 2000,
  });
  const body = ChatOutput.parse(raw);
  const content = body.choices[0]?.message.content;
  if (typeof content === 'string') return content;
  if (!content) return '';
  return content
    .filter((c) => c.type === 'text')
    .map((c) => c.text ?? '')
    .join('')
    .trim();
}

/** Pulls the first JSON object out of a model reply (tolerates code fences and prose). */
export function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}
