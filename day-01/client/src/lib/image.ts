const MAX_EDGE = 1536;

/** Downscale an uploaded/captured image to a JPEG data URL (max edge ~1536px). */
export async function fileToDownscaledDataUrl(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale);
  const height = Math.round(bitmap.height * scale);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process the image.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.9);
}

export const LOADING_MESSAGES = [
  'Knitting 400 tiny reindeer…',
  'Gluing on the 3D pom-poms…',
  'Teaching the elves about fashion crimes…',
  'Stringing up the blinking lights…',
  'Consulting Santa\u2019s stylist (he\u2019s busy)…',
  'Adding one more candy cane. Okay, ten more…',
  'Measuring maximum Christmas magic…',
  'Untangling the tinsel situation…',
  'Rendering questionable taste in HD…',
  'Warming up the fireplace…',
];

export function sweaterFilename(sceneLabel: string): string {
  const slug = sceneLabel
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `ugly-sweater-${slug || 'photo'}-${Date.now()}.jpg`;
}
