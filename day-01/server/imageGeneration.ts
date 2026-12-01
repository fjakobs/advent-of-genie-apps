import { getExecutionContext } from '@databricks/appkit';
import { z } from 'zod';

class ServingError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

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

const ImageResponse = z.object({
  output: z.array(
    z.object({ type: z.string(), result: z.string().optional(), output_format: z.string().optional() }).loose()
  ),
});

/**
 * Render tiers trade speed for detail. Turbo and Balanced call a GPT model through
 * the Responses API `image_generation` tool, which renders with GPT Image 2.6
 * Sunburst; `quality: low` roughly halves generation time versus `high`.
 * Deluxe renders with Gemini Nano Banana through Unity Gateway; its `model` and
 * `quality` are only the fallback for workspaces without that model service.
 */
export const MODEL_TIERS = {
  turbo: { label: 'Turbo', hint: 'Fastest · ~15s', model: 'databricks-gpt-5-4-nano', quality: 'low' },
  balanced: { label: 'Balanced', hint: 'More detail · ~25s', model: 'databricks-gpt-5-4-mini', quality: 'medium' },
  deluxe: { label: 'Deluxe', hint: 'Gemini Nano Banana · ~25s', model: 'databricks-gpt-5-5', quality: 'high' },
} as const;

const IMAGE_TOOL_MODEL = 'gpt-image-2.6-sunburst';

const GEMINI_MODEL_SERVICE = 'system.ai.gemini-nano-banana-2-1';

const GeminiResponse = z.object({
  candidates: z
    .array(
      z.object({
        content: z
          .object({
            parts: z
              .array(
                z.object({ inlineData: z.object({ mimeType: z.string(), data: z.string() }).optional() }).loose()
              )
              .default([]),
          })
          .optional(),
      })
    )
    .default([]),
});

/** Gemini returns draft images while it thinks; the last image part is the final one. */
async function generateWithGemini(prompt: string, referenceDataUrl: string | undefined): Promise<string> {
  const reference = referenceDataUrl?.match(/^data:(image\/[\w+.-]+);base64,(.*)$/s);
  const parts: unknown[] = [{ text: prompt }];
  if (reference) parts.push({ inlineData: { mimeType: reference[1], data: reference[2] } });
  const body = GeminiResponse.parse(
    await callServing(`/ai-gateway/gemini/v1beta/models/${GEMINI_MODEL_SERVICE}:generateContent`, {
      contents: [{ role: 'user', parts }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    })
  );
  const images = (body.candidates[0]?.content?.parts ?? []).filter((p) => p.inlineData);
  const image = images[images.length - 1]?.inlineData;
  if (!image) throw new Error('The model returned no image. Try a different photo or scene.');
  return `data:${image.mimeType};base64,${image.data}`;
}

export type TierId = keyof typeof MODEL_TIERS;

export function resolveTier(tier: string): (typeof MODEL_TIERS)[TierId] {
  return (MODEL_TIERS as Record<string, (typeof MODEL_TIERS)[TierId]>)[tier] ?? MODEL_TIERS.turbo;
}

/** Generates an image, or edits `referenceDataUrl` when given. Returns a data URL. */
export async function generateImage(
  prompt: string,
  referenceDataUrl: string | undefined,
  tier: TierId = 'turbo'
): Promise<string> {
  if (tier === 'deluxe') {
    try {
      return await generateWithGemini(prompt, referenceDataUrl);
    } catch (err) {
      // Not every workspace has Unity Gateway or this model service yet.
      if (!(err instanceof ServingError && (err.status === 403 || err.status === 404))) throw err;
      console.warn('[deluxe] Gemini unavailable, falling back to GPT-5:', err.message);
    }
  }
  const { model, quality } = resolveTier(tier);
  const input = referenceDataUrl
    ? [
        {
          role: 'user',
          content: [
            { type: 'input_text', text: prompt },
            { type: 'input_image', image_url: referenceDataUrl },
          ],
        },
      ]
    : prompt;
  const request = (toolModel?: string) =>
    callServing('/serving-endpoints/responses', {
      model,
      input,
      tools: [{ type: 'image_generation', output_format: 'jpeg', quality, ...(toolModel ? { model: toolModel } : {}) }],
    });
  let raw: unknown;
  try {
    raw = await request(IMAGE_TOOL_MODEL);
  } catch (err) {
    // Workspaces without Sunburst reject the tool model; use the tool's default image model there.
    if (!(err instanceof ServingError && err.status === 400 && err.message.includes(IMAGE_TOOL_MODEL))) throw err;
    raw = await request();
  }
  const body = ImageResponse.parse(raw);
  const call = body.output.find((o) => o.type === 'image_generation_call' && o.result);
  if (!call?.result) throw new Error('The model returned no image. Try a different photo or scene.');
  return `data:image/${call.output_format ?? 'jpeg'};base64,${call.result}`;
}

export type SceneId =
  | 'cozy-cabin'
  | 'snowy-market'
  | 'north-pole'
  | 'ski-lodge'
  | 'enchanted-forest'
  | 'rooftop-lights';

export const SCENES: { id: SceneId; label: string; blurb: string; description: string }[] = [
  {
    id: 'cozy-cabin',
    label: 'Cozy Cabin',
    blurb: 'Crackling fireplace & stockings',
    description:
      'a cozy wooden log cabin living room beside a crackling stone fireplace, hung stockings, a decorated Christmas tree, warm candlelight and a thick knitted blanket',
  },
  {
    id: 'snowy-market',
    label: 'Snowy Market',
    blurb: 'European Christmas market',
    description:
      'a snowy European Christmas market at night, glowing wooden stalls, string lights, falling snow, a giant lit Christmas tree in the background',
  },
  {
    id: 'north-pole',
    label: 'North Pole',
    blurb: "Santa's toy workshop",
    description:
      "Santa's bustling North Pole workshop, shelves of toys, candy-cane pillars, elves' workbenches, warm golden light and festive garlands",
  },
  {
    id: 'ski-lodge',
    label: 'Ski Lodge',
    blurb: 'Alpine après-ski vibes',
    description:
      'a chic alpine ski lodge après-ski scene, snowy mountain window view, roaring fire, hot cocoa mugs, pine garlands and twinkling lights',
  },
  {
    id: 'enchanted-forest',
    label: 'Enchanted Forest',
    blurb: 'Fairy-lit snowy pines',
    description:
      'an enchanted snowy pine forest at dusk, thousands of warm fairy lights strung between the trees, soft falling snow and a magical glow',
  },
  {
    id: 'rooftop-lights',
    label: 'City Rooftop',
    blurb: 'Festive skyline glow',
    description:
      'a festive city rooftop terrace at night decorated with holiday lights and garlands, a glittering skyline and gentle snowfall in the background',
  },
];

export function resolveScene(scene: string): { id: SceneId; label: string; description: string } {
  const pick =
    scene === 'random' || !SCENES.some((s) => s.id === scene)
      ? SCENES[Math.floor(Math.random() * SCENES.length)]
      : SCENES.find((s) => s.id === scene)!;
  return { id: pick.id, label: pick.label, description: pick.description };
}

// Variation pools — a different random mix is drawn on every generation so
// repeated photos don't produce near-identical sweaters.
const KNIT_PATTERNS = [
  'chunky Fair Isle knit',
  'bold Nordic snowflake pattern',
  'retro argyle diamonds',
  'cozy cable-knit ribbing',
  'intarsia colour-block stripes',
  'patchwork granny-square crochet',
  'zig-zag chevron knit',
  'polka-dot bobble knit',
];
const MOTIFS = [
  'leaping reindeer',
  'a jolly winking Santa face',
  'dancing gingerbread people',
  'candy canes',
  'chubby snowmen in scarves',
  'penguins in earmuffs',
  'decorated Christmas trees',
  'glittering baubles',
  'festive llamas in Santa hats',
  'googly-eyed elves',
  'roasting chestnuts',
  'a grinning yeti',
  'cats tangled in fairy lights',
  'flying gift boxes',
];
const EMBELLISHMENTS = [
  '3D pom-poms',
  'jingle bells that look like they rattle',
  'battery string-lights that actually glow',
  'glued-on tinsel trim',
  'sequin snowflakes',
  'fuzzy pipe-cleaner garlands',
  'a stuffed 3D reindeer nose that sticks out',
  'dangling mini ornaments',
  'pom-pom fringe along the hem',
  'faux-fur collar trim',
];
const COLOR_SCHEMES = [
  'clashing fire-engine red and emerald green',
  'retro mustard-yellow and teal',
  'hot pink and lime green',
  'classic cream and crimson',
  'royal blue and gold',
  'purple and silver tinsel tones',
  'candy-cane red and white',
  'burnt orange and forest green',
];
const ACCESSORIES = [
  'matching pom-pom beanies',
  'oversized novelty earmuffs',
  'light-up bow ties',
  'crooked Santa hats',
  'tinsel feather boas',
  'reindeer-antler headbands',
  'giant jingle-bell necklaces',
  'clip-on light-up brooches',
];
const VIBES = [
  'tacky',
  'gloriously garish',
  'maximalist',
  'charmingly hideous',
  'wonderfully tasteless',
  'eye-wateringly festive',
];

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
function pickSome<T>(arr: readonly T[], n: number): T[] {
  return [...arr].sort(() => Math.random() - 0.5).slice(0, n);
}

// Pre-baked sweater "styles" — one is picked at random each generation, and each
// still draws random details from the pools above, so variety compounds.
const SWEATER_STYLES: (() => string)[] = [
  () =>
    `Dress every single person in a maximalist ${pick(KNIT_PATTERNS)} ugly Christmas sweater in ${pick(COLOR_SCHEMES)}, crammed with ${pickSome(MOTIFS, 3).join(', ')} and finished with ${pickSome(EMBELLISHMENTS, 2).join(' and ')}, plus ${pick(ACCESSORIES)}.`,
  () =>
    `Dress every single person in a battery-powered light-up ugly Christmas sweater: knitted ${pick(COLOR_SCHEMES)} wool woven with glowing fibre-optic string lights and twinkling LED bulbs that cast a warm glow, with a flashing slogan across the chest.`,
  () =>
    `Dress every single person in an ugly Christmas sweater dominated by one enormous 3D centerpiece bursting off the chest — ${pick(['a plush reindeer head with a light-up red nose', 'a fluffy pom-pom snowman', 'a miniature decorated Christmas tree with real baubles', 'a stuffed Santa climbing out of a knitted chimney'])} — surrounded by ${pick(COLOR_SCHEMES)} knit and dangling ornaments.`,
  () =>
    `Dress every single person in a lumpy, lovingly hand-knitted ugly Christmas sweater that looks homemade by a well-meaning grandma: mismatched ${pick(COLOR_SCHEMES)} yarn, wonky ${pickSome(MOTIFS, 2).join(' and ')}, uneven stitches, oversized sleeves and a few charming 'mistakes'.`,
  () =>
    `Dress every single person in a retro 1980s après-ski Christmas sweater: bold geometric zig-zags and snowflake bands in ${pick(['neon pink, teal and purple', 'mustard, rust and cream', 'electric blue and hot red'])}, with a chunky turtleneck and vintage colour-blocking.`,
  () =>
    `Dress every single person in an ugly Christmas sweater overrun with festive animals — ${pickSome(['pugs in Santa hats', 'cats tangled in tinsel', 'penguins on sleds', 'llamas with jingle bells', 'reindeer in scarves', 'corgis dressed as elves'], 3).join(', ')} — knitted in clashing ${pick(COLOR_SCHEMES)}.`,
  () =>
    `Dress every single person in a sugary ugly Christmas sweater themed around holiday treats: 3D gingerbread people, candy canes, gumdrops and frosting swirls in ${pick(['red and white', 'pastel pink and mint', 'chocolate brown and cream'])}, with pom-pom 'candy' sewn on.`,
  () =>
    `Dress every single person in an ugly Christmas sweater knitted with an entire winter-wonderland scene across the front — snowy hills, a tiny village, pine trees and a grinning snowman — in ${pick(COLOR_SCHEMES)}, framed by a Fair Isle snowflake border.`,
  () =>
    `Dress every person in a wildly different themed ugly Christmas sweater as if at a chaotic office holiday party — one in ${pick(COLOR_SCHEMES)} reindeer knit, another smothered in tinsel and bells, another with giant 3D baubles — each clearly competing to be the ugliest.`,
  () =>
    `Dress every single person in a complete coordinated festive outfit: a loud ${pick(KNIT_PATTERNS)} ugly Christmas sweater in ${pick(COLOR_SCHEMES)} plus matching ${pick(ACCESSORIES)} and a chunky knitted scarf — head-to-toe holiday overload.`,
  () =>
    `Dress every single person in a glitzy ugly Christmas sweater drenched in gold and silver sequins, metallic tinsel, sparkly baubles and shimmering lamé snowflakes — gaudy, glamorous and blindingly festive.`,
  () =>
    `Dress every single person in a chaotic patchwork ugly Christmas sweater that mashes up ${pickSome(KNIT_PATTERNS, 3).join(', ')} into one garment, scattered with ${pickSome(MOTIFS, 3).join(', ')} and trimmed with ${pick(EMBELLISHMENTS)}.`,
  () =>
    `Dress every single person in an "ugly Christmas jumper" shaped like wearable wrapping paper: knitted bows, gift tags, ribbon trim and 3D present boxes in ${pick(COLOR_SCHEMES)}, topped with ${pick(ACCESSORIES)}.`,
  () =>
    `Dress every single person in a cottagecore nordic ugly Christmas sweater: dense Fair Isle reindeer-and-snowflake bands in ${pick(COLOR_SCHEMES)}, with a fuzzy faux-fur collar, wooden toggle buttons and pom-pom tassels.`,
];

export function buildSweaterPrompt(sceneDescription: string): string {
  const style = pick(SWEATER_STYLES)();

  return [
    `Transform this photo into a hilarious, ${pick(VIBES)}, over-the-top ugly Christmas sweater portrait.`,
    style,
    'Give EACH person a completely different and unique sweater design — vary the patterns, motifs and colours between people so no two match.',
    'CRITICAL IDENTITY RULES: keep every person\u2019s face, likeness, hairstyle, skin tone, expression and pose',
    'instantly recognizable and unchanged. Keep the exact same number of people. Do NOT swap or distort faces.',
    `Place everyone naturally inside ${sceneDescription}.`,
    'Warm cinematic holiday lighting, playful and joyful mood, high-quality photorealistic result, G-rated and wholesome.',
  ].join(' ');
}
