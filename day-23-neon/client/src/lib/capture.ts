/**
 * Device-side capture: decode photos and PDF pages, reject blank or unusable captures locally,
 * and re-encode pixels only (no EXIF, GPS or file name) before upload.
 */
import type { Box } from './api';

export type Rotation = 0 | 90 | 180 | 270;

export interface DraftPage {
  key: string;
  /** Clean pixels (metadata already dropped by re-encoding). */
  blob: Blob;
  url: string;
  width: number;
  height: number;
  rotation: Rotation;
  crop: Box | null;
  label: string;
}

export class CaptureProblem extends Error {}

const SCORE_FILE = /\.(musicxml|xml|mxl)$/i;
export const isScoreFile = (f: File) => SCORE_FILE.test(f.name) || /musicxml/.test(f.type);
export const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
// Neon port: Vercel caps request bodies at 4.5 MB, and photos are sent base64 in JSON.
const MAX_EDGE = 2400;
const MAX_BYTES = 15 * 1024 * 1024;

let seq = 0;
const key = () => `p${Date.now().toString(36)}${(seq++).toString(36)}`;

function canvasOf(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new CaptureProblem('This browser can’t prepare images.');
  return { c, ctx };
}

/** Luminance spread of a tiny thumbnail: a blank or black capture has almost none. */
function looksBlank(src: CanvasImageSource): boolean {
  const { ctx } = canvasOf(48, 48);
  ctx.drawImage(src, 0, 0, 48, 48);
  const d = ctx.getImageData(0, 0, 48, 48).data;
  let sum = 0;
  let sq = 0;
  const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) {
    const y = 0.299 * (d[i] ?? 0) + 0.587 * (d[i + 1] ?? 0) + 0.114 * (d[i + 2] ?? 0);
    sum += y;
    sq += y * y;
  }
  const mean = sum / n;
  return Math.sqrt(Math.max(0, sq / n - mean * mean)) < 6;
}

async function encode(src: CanvasImageSource, w: number, h: number, label: string): Promise<DraftPage> {
  if (w < 200 || h < 80) throw new CaptureProblem(`${label} is too small to read. Take the photo a little closer.`);
  if (looksBlank(src)) throw new CaptureProblem(`${label} looks blank. Check the lens and lighting, then try again.`);
  const s = Math.min(1, MAX_EDGE / Math.max(w, h));
  const cw = Math.round(w * s);
  const ch = Math.round(h * s);
  const { c, ctx } = canvasOf(cw, ch);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(src, 0, 0, cw, ch);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.88));
  if (!blob) throw new CaptureProblem(`${label} couldn’t be prepared.`);
  return { key: key(), blob, url: URL.createObjectURL(blob), width: cw, height: ch, rotation: 0, crop: null, label };
}

export async function imageToPage(source: Blob, label: string): Promise<DraftPage> {
  if (source.size > MAX_BYTES) throw new CaptureProblem(`${label} is larger than 15 MB.`);
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(source, { imageOrientation: 'from-image' });
  } catch {
    throw new CaptureProblem(`${label} isn’t an image this browser can open. Try JPEG or PNG.`);
  }
  try {
    return await encode(bmp, bmp.width, bmp.height, label);
  } finally {
    bmp.close();
  }
}

export async function pdfToPages(file: File, maxPages = 12): Promise<DraftPage[]> {
  if (file.size > MAX_BYTES * 2) throw new CaptureProblem('This PDF is too large.');
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
  const out: DraftPage[] = [];
  try {
    const n = Math.min(doc.numPages, maxPages);
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, 2400 / Math.max(base.width, base.height)) });
      const { c, ctx } = canvasOf(Math.ceil(vp.width), Math.ceil(vp.height));
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
      out.push(await encode(c, c.width, c.height, `Page ${i}`));
    }
  } finally {
    await doc.destroy();
  }
  return out;
}

export async function urlToPage(url: string, label: string): Promise<DraftPage> {
  const res = await fetch(url);
  if (!res.ok) throw new CaptureProblem('The sample couldn’t be loaded.');
  return imageToPage(await res.blob(), label);
}

export function releasePage(p: DraftPage) {
  URL.revokeObjectURL(p.url);
}
