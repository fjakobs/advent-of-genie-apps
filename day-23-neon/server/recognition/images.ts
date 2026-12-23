/**
 * Image preparation. Every image is decoded and re-encoded here, which strips EXIF/XMP/ICC
 * metadata: only pixels reach a model. Original page coordinates are kept so a region can be
 * re-read or retaken locally.
 */
import sharp from 'sharp';
import type { Box } from './schema';

export const LIMITS = {
  maxUploadBytes: 8 * 1024 * 1024,
  maxPages: 12,
  maxPixels: 60_000_000,
};

export class ImageProblem extends Error {
  constructor(
    readonly code: 'unreadable' | 'blank' | 'too_small' | 'too_large',
    message: string
  ) {
    super(message);
  }
}

export interface PreparedPage {
  /** Clean pixels after rotation + crop, metadata stripped (PNG). */
  png: Buffer;
  width: number;
  height: number;
}

/** Decode, rotate, crop to the confirmed area, normalise lighting. Rejects blank captures. */
export async function preparePage(bytes: Buffer, crop: Box | null, rotation: 0 | 90 | 180 | 270): Promise<PreparedPage> {
  let meta: sharp.Metadata;
  try {
    meta = await sharp(bytes, { limitInputPixels: LIMITS.maxPixels }).metadata();
  } catch {
    throw new ImageProblem('unreadable', 'This file isn’t an image we can read.');
  }
  if (!meta.width || !meta.height) throw new ImageProblem('unreadable', 'This file isn’t an image we can read.');
  // Apply EXIF orientation first, then the user's rotation; everything after is pixel-only.
  const rotated = await sharp(bytes, { limitInputPixels: LIMITS.maxPixels }).rotate().rotate(rotation).toBuffer({ resolveWithObject: true });
  const W = rotated.info.width;
  const H = rotated.info.height;
  let img = sharp(rotated.data);
  if (crop) {
    const left = clamp(Math.round(crop.x * W), 0, W - 1);
    const top = clamp(Math.round(crop.y * H), 0, H - 1);
    const width = clamp(Math.round(crop.w * W), 1, W - left);
    const height = clamp(Math.round(crop.h * H), 1, H - top);
    img = img.extract({ left, top, width, height });
  }
  const out = await img.normalise({ lower: 1, upper: 99 }).png().toBuffer({ resolveWithObject: true });
  if (out.info.width < 200 || out.info.height < 80) throw new ImageProblem('too_small', 'The selected area is too small to read. Select more of the page.');
  await assertNotBlank(out.data);
  return { png: out.data, width: out.info.width, height: out.info.height };
}

async function assertNotBlank(png: Buffer) {
  const stats = await sharp(png).greyscale().stats();
  const ch = stats.channels[0];
  if (!ch) return;
  // A page of music has dark ink on light paper: very low spread means a blank or flat capture.
  if (ch.stdev < 6) throw new ImageProblem('blank', 'This page looks blank. Retake the photo with the music in view.');
}

/** Downscaled overview of a page for locating systems. */
export async function overviewImage(page: PreparedPage, maxEdge = 2000): Promise<Buffer> {
  return sharp(page.png).resize({ width: maxEdge, height: maxEdge, fit: 'inside', withoutEnlargement: true }).png().toBuffer();
}

/** Sharp crop of a normalised region (with padding), upscaled so small print stays legible. */
export async function cropRegion(page: PreparedPage, box: Box, pad = 0.01, minWidth = 1600): Promise<Buffer> {
  const W = page.width;
  const H = page.height;
  const x0 = clamp(Math.floor((box.x - pad) * W), 0, W - 1);
  const y0 = clamp(Math.floor((box.y - pad * 2) * H), 0, H - 1);
  const x1 = clamp(Math.ceil((box.x + box.w + pad) * W), x0 + 1, W);
  const y1 = clamp(Math.ceil((box.y + box.h + pad * 2) * H), y0 + 1, H);
  const width = x1 - x0;
  const img = sharp(page.png).extract({ left: x0, top: y0, width, height: y1 - y0 });
  const scaled = width < minWidth ? img.resize({ width: Math.min(minWidth, width * 3), kernel: 'lanczos3' }) : img;
  return scaled.sharpen({ sigma: 0.8 }).png().toBuffer();
}

/** Sub-box of a system box from fractional x positions inside that system crop. */
export function subBox(system: Box, fx0: number, fx1: number): Box {
  const x = system.x + clamp(fx0, 0, 1) * system.w;
  const w = Math.max(0.005, (clamp(fx1, 0, 1) - clamp(fx0, 0, 1)) * system.w);
  return { x, y: system.y, w: Math.min(w, 1 - x), h: system.h };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
