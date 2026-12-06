import { CHAMBER_PROMPT, ELF_IDS, PERSONAS, portraitPrompt } from './elves';
import { generateImageBase64 } from './llm';
import { listImageKeys, saveImage, type Db } from './store';

export const IMAGE_KEYS = ['chamber', ...ELF_IDS] as const;
export type ImageKey = (typeof IMAGE_KEYS)[number];

export const isImageKey = (k: string): k is ImageKey => IMAGE_KEYS.some((x) => x === k);

function promptFor(key: ImageKey): { prompt: string; size: string } {
  if (key === 'chamber') return { prompt: CHAMBER_PROMPT, size: '1536x1024' };
  return { prompt: portraitPrompt(PERSONAS[key]), size: '1024x1024' };
}

const failures = new Map<ImageKey, number>();
let running = false;

/** Generates every missing illustration in the background, one at a time, and caches it in Lakebase. */
export async function ensureImages(db: Db): Promise<void> {
  if (running) return;
  running = true;
  try {
    const ready = new Set(await listImageKeys(db));
    for (const key of IMAGE_KEYS) {
      if (ready.has(key)) continue;
      if ((failures.get(key) ?? 0) >= 2) continue;
      const { prompt, size } = promptFor(key);
      try {
        const data = await generateImageBase64(prompt, size);
        await saveImage(db, key, prompt, data);
        console.log(`[council] generated illustration: ${key}`);
      } catch (err) {
        failures.set(key, (failures.get(key) ?? 0) + 1);
        console.error(`[council] illustration ${key} failed:`, err instanceof Error ? err.message : err);
      }
    }
  } finally {
    running = false;
  }
}

export const imagesGenerating = () => running;
