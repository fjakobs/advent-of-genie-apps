/**
 * Reads compressed MusicXML (.mxl = ZIP) with explicit bounds on file size,
 * entry count and expansion. Uses the platform DecompressionStream (browser and Node 18+).
 */
import { child, childrenNamed, parseXml } from './xml';

export const SCORE_LIMITS = {
  /** Largest accepted upload, compressed or plain. */
  maxFileBytes: 5 * 1024 * 1024,
  /** Largest expanded MusicXML document. */
  maxExpandedBytes: 25 * 1024 * 1024,
  /** Largest total expansion across all entries we read. */
  maxTotalExpandedBytes: 30 * 1024 * 1024,
  /** Refuse archives with more entries than this. */
  maxEntries: 512,
  /** Refuse an entry expanding by more than this ratio (zip-bomb guard). */
  maxRatio: 200,
} as const;

export class ScoreFileError extends Error {}

interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  declaredSize: number;
  localHeaderOffset: number;
}

function u16(b: Uint8Array, o: number): number {
  return (b[o] ?? 0) | ((b[o + 1] ?? 0) << 8);
}
function u32(b: Uint8Array, o: number): number {
  return (u16(b, o) | (u16(b, o + 2) << 16)) >>> 0;
}

export function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function readEntries(bytes: Uint8Array): ZipEntry[] {
  // End of central directory: signature 0x06054b50, search the last 64 KiB + 22 bytes
  const minPos = Math.max(0, bytes.length - 65557);
  let eocd = -1;
  for (let p = bytes.length - 22; p >= minPos; p--) {
    if (u32(bytes, p) === 0x06054b50) {
      eocd = p;
      break;
    }
  }
  if (eocd < 0) throw new ScoreFileError('This .mxl file is not a valid ZIP archive.');
  const count = u16(bytes, eocd + 10);
  if (count > SCORE_LIMITS.maxEntries) throw new ScoreFileError('This .mxl archive has too many files.');
  let p = u32(bytes, eocd + 16);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let k = 0; k < count; k++) {
    if (p + 46 > bytes.length || u32(bytes, p) !== 0x02014b50) {
      throw new ScoreFileError('The .mxl archive directory is damaged.');
    }
    const method = u16(bytes, p + 10);
    const compressedSize = u32(bytes, p + 20);
    const declaredSize = u32(bytes, p + 24);
    const nameLen = u16(bytes, p + 28);
    const extraLen = u16(bytes, p + 30);
    const commentLen = u16(bytes, p + 32);
    const localHeaderOffset = u32(bytes, p + 42);
    const name = decoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    entries.push({ name, method, compressedSize, declaredSize, localHeaderOffset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

async function inflateBounded(data: Uint8Array, limit: number): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  void writer.write(new Uint8Array(data)).catch(() => undefined);
  void writer.close().catch(() => undefined);
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw new ScoreFileError('The .mxl archive expands beyond the allowed size.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
}

async function readEntry(bytes: Uint8Array, e: ZipEntry, budget: { left: number }): Promise<Uint8Array> {
  const p = e.localHeaderOffset;
  if (p + 30 > bytes.length || u32(bytes, p) !== 0x04034b50) throw new ScoreFileError('The .mxl archive is damaged.');
  const start = p + 30 + u16(bytes, p + 26) + u16(bytes, p + 28);
  const end = start + e.compressedSize;
  if (end > bytes.length) throw new ScoreFileError('The .mxl archive is truncated.');
  const data = bytes.subarray(start, end);
  const limit = Math.min(
    SCORE_LIMITS.maxExpandedBytes,
    budget.left,
    Math.max(64 * 1024, e.compressedSize * SCORE_LIMITS.maxRatio)
  );
  let out: Uint8Array;
  if (e.method === 0) {
    if (data.byteLength > limit) throw new ScoreFileError('The .mxl archive expands beyond the allowed size.');
    out = data;
  } else if (e.method === 8) {
    out = await inflateBounded(data, limit);
  } else {
    throw new ScoreFileError('This .mxl archive uses an unsupported compression method.');
  }
  budget.left -= out.byteLength;
  return out;
}

/** Returns the root MusicXML document text from an .mxl archive. */
export async function extractMxl(bytes: Uint8Array): Promise<{ xml: string; rootPath: string }> {
  if (bytes.byteLength > SCORE_LIMITS.maxFileBytes) throw new ScoreFileError('The score file is larger than 5 MB.');
  const entries = readEntries(bytes);
  const budget = { left: SCORE_LIMITS.maxTotalExpandedBytes };
  const decoder = new TextDecoder();
  let rootPath: string | undefined;
  const container = entries.find((e) => e.name === 'META-INF/container.xml');
  if (container) {
    const doc = parseXml(decoder.decode(await readEntry(bytes, container, budget)));
    const rootfiles = childrenNamed(child(doc, 'rootfiles'), 'rootfile');
    const first =
      rootfiles.find((r) => !r.attrs['media-type'] || r.attrs['media-type'].includes('musicxml')) ?? rootfiles[0];
    rootPath = first?.attrs['full-path'];
  }
  if (!rootPath) {
    rootPath = entries.find((e) => !e.name.startsWith('META-INF/') && /\.(musicxml|xml)$/i.test(e.name))?.name;
  }
  const entry = entries.find((e) => e.name === rootPath);
  if (!entry || !rootPath) throw new ScoreFileError('No MusicXML score was found inside the .mxl archive.');
  return { xml: decoder.decode(await readEntry(bytes, entry, budget)), rootPath };
}

/** Builds a stored (uncompressed) ZIP. Used to produce .mxl downloads and in tests. */
export function buildStoredZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const enc = new TextEncoder();
  const crcTable = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc32 = (d: Uint8Array) => {
    let c = 0xffffffff;
    for (const b of d) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const local = new Uint8Array(30 + name.length);
    const dv = new DataView(local.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint32(14, crc, true);
    dv.setUint32(18, f.data.length, true);
    dv.setUint32(22, f.data.length, true);
    dv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, f.data.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    parts.push(local, f.data);
    central.push(cen);
    offset += local.length + f.data.length;
  }
  const cenSize = central.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cenSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, eocd];
  const out = new Uint8Array(all.reduce((s, c) => s + c.length, 0));
  let o = 0;
  for (const c of all) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}
