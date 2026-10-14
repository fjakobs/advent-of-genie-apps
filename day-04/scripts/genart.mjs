// One-off development script: pre-generate the game's fixed artwork with the
// Databricks GPT-5 image_generation tool and write JPEGs into client/public/art.
// Run in the editor sandbox: `node scripts/genart.mjs [name ...]`
// NOT part of the app build or runtime.
import { writeFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HOST = process.env.DATABRICKS_HOST;
const TOKEN = process.env.DATABRICKS_TOKEN;
if (!HOST || !TOKEN) {
  console.error('DATABRICKS_HOST / DATABRICKS_TOKEN must be set');
  process.exit(1);
}

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'client', 'public', 'art');

const STYLE =
  'Children\'s picture-book digital painting, warm cozy North Pole toy workshop palette of ' +
  'evergreen, cranberry red, gold and cream, soft painterly shading, gentle golden Christmas ' +
  'lighting, charming and whimsical, high detail, no text, no words, no letters.';

const PORTRAIT =
  'Centered head-and-shoulders character portrait, friendly expressive face, looking at the viewer, ' +
  'simple softly-vignetted dark teal background, subtle warm rim light. ';

const MANIFEST = {
  'suspect-jingles': {
    size: '1024x1024',
    quality: 'high',
    prompt:
      PORTRAIT +
      'A cheerful hyperactive male Christmas elf with pointy ears, a tall green pointed hat with white fur trim and a little gold jingle bell, rosy cheeks and a wide excited grin, clutching a steaming mug of hot cocoa. ' +
      STYLE,
  },
  'suspect-mrs_claus': {
    size: '1024x1024',
    quality: 'high',
    prompt:
      PORTRAIT +
      'A warm grandmotherly Mrs. Claus with silver-white hair in a neat bun, round spectacles, very rosy cheeks, a red dress with a white collar, a kind but slightly sly smile, a faint dusting of flour on her shoulder. ' +
      STYLE,
  },
  'suspect-comet': {
    size: '1024x1024',
    quality: 'high',
    prompt:
      PORTRAIT +
      'A vain glamorous reindeer with large elegant antlers, glossy chestnut-brown fur, a shiny bright red nose, long fluttering eyelashes and a smug self-satisfied expression, a sprig of holly tucked behind one ear. ' +
      STYLE,
  },
  'suspect-frost': {
    size: '1024x1024',
    quality: 'high',
    prompt:
      PORTRAIT +
      'A grumpy snowman night-watchman with coal eyes under angry frowning coal eyebrows, a crooked carrot nose, a slightly battered black top hat and a green knitted scarf, holding up a small glowing lantern, deeply suspicious scowl. ' +
      STYLE,
  },
  'suspect-tinsel': {
    size: '1024x1024',
    quality: 'high',
    prompt:
      PORTRAIT +
      'A crafty little garden-gnome workshop bookkeeper with a long round nose, an enormous pointed burgundy hat that flops down over his eyes, a big fluffy white beard, holding a quill and a thick ledger book, a sly knowing smirk. ' +
      STYLE,
  },
  'crime-scene': {
    size: '1536x1024',
    quality: 'high',
    prompt:
      'Wide cinematic interior of Santa\'s cozy toy workshop at night. On the left a frosted window with a full moon and falling snow, and just below it an EMPTY wooden wire cooling rack with a few stray crumbs. In the center a flour-dusted baking mixing station with bowls and a rolling pin, and a tall open ledger book on a brass stand. On the right a big warm brick chimney with hanging stockings and glowing embers, and a straw-filled reindeer stable archway. A cluttered toy workbench with half-finished toys, warm golden string lights strung across the ceiling, and a small decorated Christmas tree. Empty of people. ' +
      STYLE,
  },
};

async function gen(name, { prompt, size, quality }) {
  const t0 = Date.now();
  const res = await fetch(new URL('/serving-endpoints/responses', HOST).toString(), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({
      model: 'databricks-gpt-5',
      input: prompt,
      tools: [{ type: 'image_generation', output_format: 'jpeg', size, quality }],
    }),
    signal: AbortSignal.timeout(280_000),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${name}: ${res.status} ${text.slice(0, 300)}`);
  const body = JSON.parse(text);
  const call = (body.output ?? []).find((o) => o.type === 'image_generation_call' && o.result);
  if (!call?.result) throw new Error(`${name}: no image in response`);
  const buf = Buffer.from(call.result, 'base64');
  await writeFile(join(OUT, `${name}.jpg`), buf);
  console.log(`✓ ${name}.jpg (${(buf.length / 1024).toFixed(0)} KB, ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const only = process.argv.slice(2);
  const names = only.length ? only : Object.keys(MANIFEST);
  // Small concurrency pool to keep wall-clock down without hammering the endpoint.
  const pool = 2;
  let i = 0;
  async function worker() {
    while (i < names.length) {
      const name = names[i++];
      const spec = MANIFEST[name];
      if (!spec) {
        console.error(`unknown image: ${name}`);
        continue;
      }
      try {
        await gen(name, spec);
      } catch (e) {
        console.error(`✗ ${e instanceof Error ? e.message : e}`);
        process.exitCode = 1;
      }
    }
  }
  await Promise.all(Array.from({ length: pool }, worker));
}

main();
