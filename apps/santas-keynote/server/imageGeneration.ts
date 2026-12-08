// Generates the cinematic slide backdrops via the databricks-gpt-5 Responses API
// (image_generation tool) as the app service principal, and writes them to
// client/public/slides/. Uses native fetch with a long timeout per the Advent of
// Genie image-generation guide (the SDK HTTP client times out too early).
import { getExecutionContext } from '@databricks/appkit';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

const STYLE =
  'Cinematic 3D rendered illustration, Pixar / Disney animation film quality, dramatic volumetric ' +
  'lighting and god rays, rich depth of field and bokeh, deep midnight navy (#0B2026) and evergreen ' +
  'palette with warm gold (#E8B85A) highlights and candy-red (#FF3621) Christmas accents, falling snow, ' +
  'ultra detailed, polished, magical holiday keynote backdrop, 16:9 widescreen, generous dark negative ' +
  'space for overlaid text, absolutely no text, no words, no letters, no logos, no watermark.';

export const SLIDE_PROMPTS: { file: string; prompt: string }[] = [
  {
    file: 'slide1.jpg',
    prompt:
      "Santa's grand workshop stage at the North Pole at night. Santa Claus stands confidently center " +
      'stage between a team of majestic glowing-antlered reindeer on the left and a fleet of sleek ' +
      'futuristic electric delivery drones with red and gold lights on the right. Epic cinematic keynote ' +
      'opening shot, spotlight, aurora in the sky.',
  },
  {
    file: 'slide2.jpg',
    prompt:
      'Santa Claus looking concerned at a huge glowing holographic world map with tangled delivery ' +
      'routes, swirling blizzard storms, towering mountains of wrapped gift parcels and an overwhelmed ' +
      'toy workshop. The feeling of an enormous logistics challenge on Christmas Eve.',
  },
  {
    file: 'slide3.jpg',
    prompt:
      'Epic head-to-head showdown composition. On the left, eight powerful magical reindeer with glowing ' +
      'antlers and jingling harness bells. On the right, a disciplined squadron of futuristic electric ' +
      'delivery drones with glowing red and gold lights carrying gift boxes. Dramatic face-off under ' +
      'northern lights.',
  },
  {
    file: 'slide4.jpg',
    prompt:
      "A thrilling race across a snowy moonlit sky. Santa's sleigh pulled by reindeer races neck and neck " +
      'with a formation of glowing electric drones streaking bright light trails over a cozy Christmas ' +
      'village below. Motion blur, speed lines, pure excitement and spectacle.',
  },
  {
    file: 'slide5.jpg',
    prompt:
      'A futuristic North Pole command center. Santa and elves review a glowing holographic investment ' +
      'dashboard and financial charts for an electric drone fleet, surrounded by stacks of golden coins ' +
      'and neatly wrapped gift budgets. Warm gold data-driven lighting, premium and hopeful.',
  },
  {
    file: 'slide6.jpg',
    prompt:
      'A triumphant grand finale on a glowing stage. Santa raises his hand to announce a decision while ' +
      'majestic reindeer and sleek electric delivery drones stand united together, fireworks, confetti ' +
      'and a brilliant aurora over the North Pole. Celebratory, emotional, the hopeful future of ' +
      'Christmas delivery.',
  },
  {
    file: 'slide7.jpg',
    prompt:
      'A magical North Pole mission-control room at night. Santa and a few elves study a giant glowing ' +
      'holographic globe criss-crossed with luminous reindeer delivery flight paths and floating live ' +
      'bar-chart and line-chart data panels. Cozy wood-and-brass control desks, soft blue and gold ' +
      'instrument glow, aurora through tall frosted windows. A data-driven war room for Christmas Eve.',
  },
];

const ImageResponse = z.object({
  output: z.array(
    z
      .object({ type: z.string(), result: z.string().optional() })
      .loose()
  ),
});

async function callResponses(payload: unknown): Promise<unknown> {
  const { config } = getExecutionContext().client;
  await config.ensureResolved();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  await config.authenticate(headers);
  const res = await fetch(new URL('/serving-endpoints/responses', await config.getHost()).toString(), {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(280_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Serving request failed (${res.status}): ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

export const slidesDir = path.resolve(process.cwd(), 'client/public/slides');

async function generateOne(prompt: string): Promise<Buffer> {
  const body = ImageResponse.parse(
    await callResponses({
      model: 'databricks-gpt-5',
      input: `${prompt}\n\nStyle: ${STYLE}`,
      tools: [{ type: 'image_generation', output_format: 'jpeg', size: '1536x1024', quality: 'high' }],
    })
  );
  const call = body.output.find((o) => o.type === 'image_generation_call' && o.result);
  if (!call?.result) throw new Error('Model returned no image');
  return Buffer.from(call.result, 'base64');
}

export interface SlideGenProgress {
  file: string;
  status: 'ok' | 'skipped' | 'error';
  error?: string;
}

/** Generates all missing slide images (or all when force=true), writing to disk. */
export async function generateSlides(
  force: boolean,
  onProgress?: (p: SlideGenProgress) => void
): Promise<SlideGenProgress[]> {
  await mkdir(slidesDir, { recursive: true });
  const results: SlideGenProgress[] = [];
  for (const slide of SLIDE_PROMPTS) {
    const dest = path.join(slidesDir, slide.file);
    if (!force && existsSync(dest)) {
      const p: SlideGenProgress = { file: slide.file, status: 'skipped' };
      results.push(p);
      onProgress?.(p);
      continue;
    }
    try {
      const buf = await generateOne(slide.prompt);
      await writeFile(dest, buf);
      const p: SlideGenProgress = { file: slide.file, status: 'ok' };
      results.push(p);
      onProgress?.(p);
    } catch (err) {
      const p: SlideGenProgress = {
        file: slide.file,
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      };
      results.push(p);
      onProgress?.(p);
    }
  }
  return results;
}

export function slidesStatus(): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const slide of SLIDE_PROMPTS) out[slide.file] = existsSync(path.join(slidesDir, slide.file));
  return out;
}
