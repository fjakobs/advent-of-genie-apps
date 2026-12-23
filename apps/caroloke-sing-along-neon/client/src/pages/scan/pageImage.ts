import type { Box } from '@/lib/api';
import type { DraftPage } from '@/lib/capture';

async function bitmap(page: DraftPage) {
  return createImageBitmap(page.blob);
}

/** Page pixels after the user's rotation, as a blob URL (crop editing happens in this space). */
export async function rotatedUrl(page: DraftPage): Promise<{ url: string; width: number; height: number }> {
  if (page.rotation === 0) return { url: page.url, width: page.width, height: page.height };
  const bmp = await bitmap(page);
  const swap = page.rotation === 90 || page.rotation === 270;
  const w = swap ? bmp.height : bmp.width;
  const h = swap ? bmp.width : bmp.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.translate(w / 2, h / 2);
  ctx.rotate((page.rotation * Math.PI) / 180);
  ctx.drawImage(bmp, -bmp.width / 2, -bmp.height / 2);
  bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
  if (!blob) throw new Error('Rotate failed');
  return { url: URL.createObjectURL(blob), width: w, height: h };
}

/**
 * A region of what recognition saw (rotated, then cropped) mapped back to rotated-page
 * coordinates, so passages link to the original pixels.
 */
export function toPageBox(crop: Box | null, box: Box): Box {
  const c = crop ?? { x: 0, y: 0, w: 1, h: 1 };
  return { x: c.x + box.x * c.w, y: c.y + box.y * c.h, w: box.w * c.w, h: box.h * c.h };
}
