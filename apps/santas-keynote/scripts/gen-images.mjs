// Build-time slide image generator.
// Calls the databricks-gpt-5 Responses API (image_generation tool) as the app
// service principal via the Databricks CLI passthrough, and writes cinematic
// JPEG backdrops to client/public/slides/.
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import path from 'node:path';

const execFileAsync = promisify(execFile);

const STYLE =
  'Cinematic 3D rendered illustration, Pixar / Disney animation film quality, dramatic volumetric ' +
  'lighting and god rays, rich depth of field and bokeh, deep midnight navy (#0B2026) and evergreen ' +
  'palette with warm gold (#E8B85A) highlights and candy-red (#FF3621) Christmas accents, falling snow, ' +
  'ultra detailed, polished, magical holiday keynote backdrop, 16:9 widescreen, generous dark negative ' +
  'space for overlaid text, absolutely no text, no words, no letters, no logos, no watermark.';

const SLIDES = [
  {
    file: 'slide1.jpg',
    prompt:
      "Santa's grand workshop stage at the North Pole at night. Santa Claus stands confidently " +
      'center stage between a team of majestic glowing-antlered reindeer on the left and a fleet of ' +
      'sleek futuristic electric delivery drones with red and gold lights on the right. Epic cinematic ' +
      'keynote opening shot, spotlight, aurora in the sky.',
  },
  {
    file: 'slide2.jpg',
    prompt:
      'Santa Claus looking concerned at a huge glowing holographic world map with tangled delivery ' +
      'routes, swirling blizzard storms, towering mountains of wrapped gift parcels and an overwhelmed ' +
      "toy workshop. The feeling of an enormous logistics challenge on Christmas Eve.",
  },
  {
    file: 'slide3.jpg',
    prompt:
      'Epic head-to-head showdown composition. On the left, eight powerful magical reindeer with ' +
      'glowing antlers and jingling harness bells. On the right, a disciplined squadron of futuristic ' +
      'electric delivery drones with glowing red and gold lights carrying gift boxes. Dramatic face-off ' +
      'under northern lights.',
  },
  {
    file: 'slide4.jpg',
    prompt:
      "A thrilling race across a snowy moonlit sky. Santa's sleigh pulled by reindeer races neck and " +
      'neck with a formation of glowing electric drones streaking bright light trails over a cozy ' +
      'Christmas village below. Motion blur, speed lines, pure excitement and spectacle.',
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
];

const outDir = path.resolve(process.cwd(), 'client/public/slides');

async function generate(slide) {
  const payload = {
    model: 'databricks-gpt-5',
    input: `${slide.prompt}\n\nStyle: ${STYLE}`,
    tools: [{ type: 'image_generation', output_format: 'jpeg', size: '1536x1024', quality: 'high' }],
  };
  const { stdout } = await execFileAsync(
    'databricks',
    ['api', 'post', '/serving-endpoints/responses', '--profile', 'app', '--json', JSON.stringify(payload)],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  const body = JSON.parse(stdout);
  const call = (body.output ?? []).find((o) => o.type === 'image_generation_call' && o.result);
  if (!call?.result) throw new Error(`No image for ${slide.file}: ${stdout.slice(0, 300)}`);
  await writeFile(path.join(outDir, slide.file), Buffer.from(call.result, 'base64'));
  console.log(`✓ ${slide.file}`);
}

await mkdir(outDir, { recursive: true });
const results = await Promise.allSettled(SLIDES.map(generate));
const failed = results.filter((r) => r.status === 'rejected');
for (const f of failed) console.error('✗', f.reason?.message ?? f.reason);
console.log(`Done: ${results.length - failed.length}/${results.length} images generated.`);
if (failed.length) process.exit(1);
