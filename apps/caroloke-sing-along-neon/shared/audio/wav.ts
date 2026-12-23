/**
 * WAV PCM16 encode/decode shared by the browser renderer, the server and dev scripts.
 * Only plain RIFF/WAVE PCM16 (format 1) is accepted; anything else is rejected, never guessed.
 */

export interface Pcm {
  sampleRate: number;
  /** One Float32Array per channel, samples in [-1, 1]. */
  channels: Float32Array[];
}

export class WavError extends Error {}

export function encodeWav(pcm: Pcm): Uint8Array {
  const ch = pcm.channels.length;
  const n = pcm.channels[0]?.length ?? 0;
  const bytes = 44 + n * ch * 2;
  const buf = new ArrayBuffer(bytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, bytes - 8, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, pcm.sampleRate, true);
  v.setUint32(28, pcm.sampleRate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, n * ch * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, pcm.channels[c]?.[i] ?? 0));
      v.setInt16(o, s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), true);
      o += 2;
    }
  }
  return new Uint8Array(buf);
}

export function decodeWav(bytes: Uint8Array): Pcm {
  if (bytes.length < 44) throw new WavError('The file is empty or too short to be a WAV.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new WavError('Not a RIFF/WAVE file.');
  let o = 12;
  let fmt: { ch: number; rate: number; bits: number; format: number } | null = null;
  while (o + 8 <= bytes.length) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    const body = o + 8;
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > bytes.length) throw new WavError('Broken fmt chunk.');
      fmt = { format: v.getUint16(body, true), ch: v.getUint16(body + 2, true), rate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
    } else if (id === 'data') {
      if (!fmt) throw new WavError('Data before fmt chunk.');
      if (fmt.format !== 1 || fmt.bits !== 16) throw new WavError('Only PCM16 WAV is accepted.');
      if (fmt.ch < 1 || fmt.ch > 2) throw new WavError('Only mono or stereo WAV is accepted.');
      if (fmt.rate < 8000 || fmt.rate > 96000) throw new WavError('Unsupported sample rate.');
      const avail = Math.min(size, bytes.length - body);
      const frames = Math.floor(avail / (2 * fmt.ch));
      if (frames === 0) throw new WavError('The WAV has no audio.');
      const channels = Array.from({ length: fmt.ch }, () => new Float32Array(frames));
      let p = body;
      for (let i = 0; i < frames; i++) {
        for (let c = 0; c < fmt.ch; c++) {
          const s = v.getInt16(p, true);
          const arr = channels[c];
          if (arr) arr[i] = s < 0 ? s / 0x8000 : s / 0x7fff;
          p += 2;
        }
      }
      return { sampleRate: fmt.rate, channels };
    }
    o = body + size + (size % 2);
  }
  throw new WavError('No audio data chunk found.');
}

export const durationOf = (p: Pcm) => (p.channels[0]?.length ?? 0) / p.sampleRate;

export function toBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
