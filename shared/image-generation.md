# Advent of Genie Apps — Shared Image Generation Guide

You are building one app in the Advent of Genie Apps collection. Follow this guide whenever the app-specific prompt asks you to generate or edit an image. It covers one pattern: the user clicks a button, and the app generates one image or edits the current one. Copy the code below as written. Adapt only the prompt text and the UI.

Use the Databricks Foundation Model endpoint `databricks-gpt-5-4-mini` through the Responses API with the `image_generation` tool, rendering with `gpt-image-2.6-sunburst`. One endpoint both generates and edits. Don't use `databricks-gpt-5`, `-5-mini`, or `-5-nano`: they're deprecated and return `400`. `system.ai.*` endpoints need no app resource and no OBO, because calls run as the app service principal (your own credentials in local dev).

## Rules

- **Stream the response.** Image calls take 12–30s, and longer at `quality: high` or under load. Spaces apps return a `502` on plain responses after 60s. Flush headers first, then send a heartbeat every 10s. The hard cap is 5 minutes.
- **Set `output_format: "jpeg"`.** A PNG at medium/high quality goes over the 4 MB response limit and fails with `400 MAX_READ_SIZE_EXCEEDED`.
- **Use native `fetch`.** The SDK HTTP client times out after 5s, which shows up as a misleading `502`.
- **Use `getExecutionContext().client`.** The top-level `getWorkspaceClient()` export belongs to Lakebase and throws.
- **Raise `server({ bodyLimit: '25mb' })`.** The 1 MB default rejects reference images with a `413`.
- **To edit, send the previous image back as a data URL.** `previous_response_id` isn't supported. Downscale uploads client-side first (max edge ~1536px, JPEG).
- **Don't use top-level `background`, `store`, or `previous_response_id`.** They return `400`.
- **Fall back if Sunburst is unknown.** Some workspaces reject the tool's `model` with `400 … does not exist`. Retry without it, which uses the tool's default image model.

## Server

```ts
// server/imageGeneration.ts
import { getExecutionContext } from '@databricks/appkit';
import { z } from 'zod';

async function callServing(path: string, payload: unknown): Promise<unknown> {
  const { config } = getExecutionContext().client;
  await config.ensureResolved();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  await config.authenticate(headers);
  const res = await fetch(new URL(path, await config.getHost()).toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(280_000),
  });
  const text = await res.text();
  if (!res.ok) throw new ServingError(`Serving request failed (${res.status}): ${text.slice(0, 400)}`, res.status);
  return JSON.parse(text);
}

class ServingError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const IMAGE_MODEL = 'gpt-image-2.6-sunburst';

const ImageResponse = z.object({
  output: z.array(z.object({ type: z.string(), result: z.string().optional(), output_format: z.string().optional() }).loose()),
});

/** Generates an image, or edits `referenceDataUrl` when given. Returns a data URL. */
export async function generateImage(prompt: string, referenceDataUrl?: string): Promise<string> {
  const input = referenceDataUrl
    ? [{ role: 'user', content: [
        { type: 'input_text', text: prompt },
        { type: 'input_image', image_url: referenceDataUrl },
      ] }]
    : prompt;
  const request = (imageModel?: string) => callServing('/serving-endpoints/responses', {
    model: 'databricks-gpt-5-4-mini', // or databricks-gpt-5-4-nano: a little faster
    input,
    // optional: size, quality (low|medium|high)
    tools: [{ type: 'image_generation', output_format: 'jpeg', ...(imageModel ? { model: imageModel } : {}) }],
  });
  let raw: unknown;
  try {
    raw = await request(IMAGE_MODEL);
  } catch (err) {
    if (!(err instanceof ServingError && err.status === 400 && err.message.includes(IMAGE_MODEL))) throw err;
    raw = await request(); // workspace without Sunburst
  }
  const body = ImageResponse.parse(raw);
  const call = body.output.find((o) => o.type === 'image_generation_call' && o.result);
  if (!call?.result) throw new Error('The model returned no image. Rephrase the prompt.');
  return `data:image/${call.output_format ?? 'jpeg'};base64,${call.result}`;
}
```

```ts
// server/server.ts
import { createApp, server } from '@databricks/appkit';
import type { Response } from 'express';
import { z } from 'zod';
import { generateImage } from './imageGeneration';

const GenerateRequest = z.object({
  prompt: z.string().min(1),
  image: z.string().startsWith('data:image/').max(20_000_000).optional(),
});

// Once headers are flushed the status is always 200, so errors are sent in the body as { error }
async function streamResult(res: Response, work: () => Promise<unknown>) {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.flushHeaders();
  const heartbeat = setInterval(() => res.write('\n'), 10_000);
  try {
    res.end(JSON.stringify(await work()) + '\n');
  } catch (err) {
    res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }) + '\n');
  } finally {
    clearInterval(heartbeat);
  }
}

await createApp({
  plugins: [server({ bodyLimit: '25mb' })],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      app.post('/api/generate-image', (req, res) => {
        const parsed = GenerateRequest.safeParse(req.body);
        if (!parsed.success) return res.status(400).json({ error: parsed.error.message });
        void streamResult(res, async () => ({ dataUrl: await generateImage(parsed.data.prompt, parsed.data.image) }));
      });
    });
  },
});
```

## Client

```ts
// client/src/generateImage.ts
import { z } from 'zod';

const GenerateResult = z.union([z.object({ dataUrl: z.string() }), z.object({ error: z.string() })]);

/** Pass `image` (a previous dataUrl or a downscaled upload) to edit it. */
export async function generateImage(prompt: string, image?: string): Promise<string> {
  const res = await fetch('/api/generate-image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt, image }),
  });
  const text = await res.text(); // blank heartbeat lines, then one JSON result line
  let parsed: unknown;
  try { parsed = JSON.parse(text.trim().split('\n').pop() ?? ''); } catch { throw new Error(`Unexpected response (${res.status})`); }
  const result = GenerateResult.parse(parsed);
  if ('error' in result) throw new Error(result.error);
  return result.dataUrl;
}
```

Render the result with `<img src={dataUrl} />`. To edit it, call `generateImage('add a hat', dataUrl)`.
