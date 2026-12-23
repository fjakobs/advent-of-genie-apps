/**
 * Song export: renders the song on the stage offline (same voices, mix, performance, key and
 * speed the singer hears) and encodes it as WAV or MP3 for download. Runs entirely in the browser.
 */
import { encodeWav, type Pcm } from '../../../../shared/audio/wav';
import type { CarolokeEngine } from '../audio/engine';
import { renderOffline, type MixMode } from '../audio/render';
import type { LoadedSong } from '../load';

export type ExportFormat = 'mp3' | 'wav';
/** 'full' = band and melody; 'accompaniment' = backing track only, for singing over. */
export type ExportMix = Extract<MixMode, 'full' | 'accompaniment'>;

const SAMPLE_RATE = 44100;
const TAIL_SEC = 2.5;
const MP3_KBPS = 192;

function toInt16(x: Float32Array): Int16Array {
  const out = new Int16Array(x.length);
  for (let i = 0; i < x.length; i++) {
    const s = Math.max(-1, Math.min(1, x[i] ?? 0));
    out[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return out;
}

async function encodeMp3(pcm: Pcm): Promise<Blob> {
  const { Mp3Encoder } = await import('@breezystack/lamejs');
  const left = pcm.channels[0] ?? new Float32Array(0);
  const right = pcm.channels[1] ?? left;
  const stereo = pcm.channels.length > 1;
  const enc = new Mp3Encoder(stereo ? 2 : 1, pcm.sampleRate, MP3_KBPS);
  const l16 = toInt16(left);
  const r16 = stereo ? toInt16(right) : undefined;
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const block = 1152 * 64;
  for (let i = 0; i < l16.length; i += block) {
    const chunk = enc.encodeBuffer(l16.subarray(i, i + block), r16?.subarray(i, i + block));
    if (chunk.length) parts.push(new Uint8Array(chunk));
    // Let the page breathe between blocks so the button's progress text stays responsive.
    await new Promise((r) => setTimeout(r, 0));
  }
  const end = enc.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}

export async function renderSongFile(opts: { song: LoadedSong; engine: CarolokeEngine; format: ExportFormat; mix: ExportMix }): Promise<Blob> {
  const { song, engine } = opts;
  const out = await renderOffline({
    arrangement: song.arrangement,
    timeline: song.timeline,
    mix: engine.mixSnapshot(),
    mode: opts.mix,
    from: 0,
    to: song.timeline.durationSec,
    speed: engine.controls.speed,
    transpose: engine.controls.transpose,
    seed: 1,
    tailSec: TAIL_SEC,
    sampleRate: SAMPLE_RATE,
    performer: engine.performer,
  });
  if (opts.format === 'wav') return new Blob([new Uint8Array(encodeWav(out.pcm))], { type: 'audio/wav' });
  return encodeMp3(out.pcm);
}

/** A safe file name from the song title. */
export function exportFileName(title: string, mix: ExportMix, format: ExportFormat): string {
  const base = title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'MerryMix song';
  return `${base}${mix === 'accompaniment' ? ' (backing track)' : ''}.${format}`;
}

export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
