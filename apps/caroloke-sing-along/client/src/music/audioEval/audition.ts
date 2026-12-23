/**
 * Instrument auditions: renders one instrument alone through the real voice + master chain on an
 * OfflineAudioContext, measures it (peak, RMS, clipping, NaN, DC, tail), and can send clips for blind
 * listening (the listener is not told the intended instrument).
 *
 *   const a = window.caroloke.audition
 *   await a.measure('harp')                       → numbers only
 *   await a.listen(['harp', 'nylonGuitar'])       → blind identification + quality per clip
 */
import { buildMaster, playVoice, seedVoices, type VoiceKind, type VoiceShape } from '../audio/synth';
import { encodeWav, toBase64, type Pcm } from '../../../../shared/audio/wav';
import { isRecord } from '../../../../shared/audio/json';

/** [midi, startBeat, beats, velocity, tech?] */
type N = [number, number, number, number, string?];

const MELODY: N[] = [
  [67, 0, 1.5, 70], [69, 1.5, 0.5, 76], [67, 2, 1, 72], [64, 3, 3, 64],
  [67, 6, 1.5, 80], [69, 7.5, 0.5, 86], [67, 8, 1, 82], [64, 9, 3, 72],
  [74, 12, 2, 100], [74, 14, 1, 96], [71, 15, 3, 84],
  [72, 18, 2, 70], [72, 20, 1, 62], [67, 21, 3, 50],
];
const CHORDS: N[] = [
  ...[48, 60, 64, 67].map((m): N => [m, 0, 3.8, 70]),
  ...[45, 60, 64, 69].map((m): N => [m, 4, 3.8, 74]),
  ...[41, 60, 65, 69].map((m): N => [m, 8, 3.8, 82]),
  ...[43, 59, 62, 67].map((m): N => [m, 12, 3.8, 90]),
  ...[48, 55, 60, 64].map((m): N => [m, 16, 6, 60]),
];
const ARPEGGIO: N[] = [
  ...[48, 55, 60, 64, 67, 72, 76, 79].map((m, i): N => [m, i * 0.5, 4 - i * 0.4, 60 + i * 5]),
  ...[45, 52, 57, 60, 64, 69, 72, 76].map((m, i): N => [m, 4 + i * 0.5, 4 - i * 0.4, 90 - i * 5]),
  ...[41, 48, 53, 57, 60, 65, 69, 72].map((m, i): N => [m, 8 + i * 0.5, 4 - i * 0.4, 50 + i * 3]),
  [43, 12, 4, 80], [55, 12.02, 4, 78], [59, 12.04, 4, 76], [62, 12.06, 4, 74], [67, 12.08, 4, 72],
];
const PIZZ: N[] = [
  [48, 0, 0.5, 80], [55, 1, 0.5, 64], [52, 2, 0.5, 74], [55, 3, 0.5, 60],
  [45, 4, 0.5, 90], [52, 5, 0.5, 70], [57, 6, 0.5, 80], [52, 7, 0.5, 60],
  [60, 8, 0.5, 70], [64, 8.5, 0.5, 74], [67, 9, 0.5, 80], [72, 9.5, 0.5, 90], [76, 10, 0.5, 100], [79, 10.5, 1, 110],
  [43, 12, 0.5, 110], [36, 13, 1, 100],
];
const BASSLINE: N[] = [
  [36, 0, 1, 90], [40, 1, 1, 70], [43, 2, 1, 80], [45, 3, 1, 70],
  [33, 4, 1, 96], [36, 5, 1, 72], [40, 6, 1, 80], [43, 7, 1, 74],
  [29, 8, 1, 92], [33, 9, 1, 70], [36, 10, 1, 84], [38, 11, 1, 72], [31, 12, 2, 100], [36, 14, 2, 60],
];
const BRUSH: N[] = (() => {
  const out: N[] = [];
  for (let bar = 0; bar < 4; bar++) {
    const b = bar * 4;
    out.push([71, b, 2, 70], [71, b + 2, 2, 74]);
    out.push([38, b + 1, 0.2, 62], [38, b + 3, 0.2, 66], [44, b + 1, 0.2, 60], [44, b + 3, 0.2, 60]);
    for (const t of [0, 1, 1.67, 2, 3, 3.67]) out.push([51, b + t, 0.4, t % 1 ? 52 : 70]);
    out.push([36, b, 0.3, 54]);
  }
  out.push([40, 15.67, 0.3, 100], [36, 16, 0.5, 80], [51, 16, 2, 90]);
  return out;
})();

/** A four-bar 8-bit groove: kick, snare, hats, jingle bells on the off-beats and a crash to finish. */
const CHIP_BEAT: N[] = [];
for (let b = 0; b < 16; b++) {
  CHIP_BEAT.push(b % 2 === 0 ? [36, b, 0.5, 110] : [38, b, 0.5, 104], [42, b, 0.25, 70], [42, b + 0.5, 0.25, 58]);
  if (b % 2 === 1) CHIP_BEAT.push([83, b + 0.5, 0.25, 80]);
}
CHIP_BEAT.push([49, 16, 2, 110], [36, 16, 0.5, 110]);

export const AUDITIONS: Record<string, { kind: VoiceKind; notes: N[]; bpm: number; shift?: number }> = {
  celesta: { kind: 'celesta', notes: MELODY, bpm: 84 },
  rhodes: { kind: 'rhodes', notes: [...CHORDS.map((n): N => [n[0] + (n[0] < 50 ? 12 : 0), n[1], n[2], n[3]])], bpm: 84 },
  rhodesMelody: { kind: 'rhodes', notes: MELODY, bpm: 84 },
  organChapel: { kind: 'organChapel', notes: CHORDS, bpm: 72 },
  organCathedral: { kind: 'organCathedral', notes: CHORDS, bpm: 72 },
  organGrand: { kind: 'organGrand', notes: CHORDS, bpm: 72 },
  accordion: { kind: 'accordion', notes: MELODY.map((n, i): N => [n[0], n[1], n[2], n[3], i < 8 ? 'down' : 'up']), bpm: 96 },
  harp: { kind: 'harp', notes: ARPEGGIO, bpm: 80 },
  nylonGuitar: { kind: 'nylonGuitar', notes: ARPEGGIO.map((n): N => [Math.max(40, n[0]), n[1], n[2], n[3]]), bpm: 80 },
  brushKit: { kind: 'brushKit', notes: BRUSH, bpm: 110 },
  frenchHorn: { kind: 'frenchHorn', notes: MELODY.map((n): N => [n[0] - 12, n[1], n[2], n[3]]), bpm: 76 },
  hornSection: { kind: 'hornSection', notes: MELODY.map((n): N => [n[0] - 12, n[1], n[2], n[3]]), bpm: 76 },
  pizzSection: { kind: 'pizzSection', notes: PIZZ, bpm: 100 },
  pizzBass: { kind: 'pizzBass', notes: BASSLINE, bpm: 100 },
  choirChamber: { kind: 'choirChamber', notes: CHORDS.map((n): N => [n[0] < 46 ? n[0] + 12 : n[0], n[1], n[2], n[3]]), bpm: 60 },
  choirChurch: { kind: 'choirChurch', notes: CHORDS.map((n): N => [n[0] < 46 ? n[0] + 12 : n[0], n[1], n[2], n[3]]), bpm: 60 },
  choirGrand: { kind: 'choirGrand', notes: CHORDS.map((n): N => [n[0] < 46 ? n[0] + 12 : n[0], n[1], n[2], n[3]]), bpm: 60 },
  choirMelody: { kind: 'choirChurch', notes: MELODY, bpm: 66 },
  chipLead: { kind: 'chipLead', notes: MELODY, bpm: 120 },
  chipFlute: { kind: 'chipFlute', notes: MELODY, bpm: 100 },
  chipChime: { kind: 'chipChime', notes: MELODY.map((n): N => [n[0] + 12, n[1], n[2], n[3]]), bpm: 110 },
  chipSquare: { kind: 'chipSquare', notes: CHORDS.filter((n) => n[0] >= 50).flatMap((n) => [0.5, 1.5, 2.5, 3.5].map((o): N => [n[0], n[1] + o, 0.4, n[3]])), bpm: 120 },
  chipArp: { kind: 'chipArp', notes: CHORDS.filter((_, i) => i % 3 === 0), bpm: 90 },
  chipBass: { kind: 'chipBass', notes: BASSLINE, bpm: 110 },
  chipDrums: { kind: 'chipDrums', notes: CHIP_BEAT, bpm: 120 },
};

export interface AuditionMeasure {
  name: string;
  seconds: number;
  peakDb: number;
  rmsDb: number;
  clipped: number;
  nonFinite: number;
  dc: number;
  tailDb: number;
  renderMs: number;
}

async function renderClip(name: string, sr = 44100): Promise<{ pcm: Pcm; m: AuditionMeasure }> {
  const a = AUDITIONS[name];
  if (!a) throw new Error(`Unknown audition ${name}`);
  const beat = 60 / a.bpm;
  const last = Math.max(...a.notes.map((n) => (n[1] + n[2]) * beat));
  const seconds = Math.min(28, last + 2.5);
  const ctx = new OfflineAudioContext({ numberOfChannels: 2, length: Math.ceil(seconds * sr), sampleRate: sr });
  seedVoices(ctx, 7);
  const master = buildMaster(ctx, true, 0.14, 'hall');
  const t0 = performance.now();
  a.notes.forEach((n, i) => {
    const shape: VoiceShape = { seed: (i + 1) * 2654435761, ...(n[4] ? { tech: n[4] } : {}) };
    playVoice(ctx, master.input, a.kind, n[0] + (a.shift ?? 0), n[3], 0.25 + n[1] * beat, n[2] * beat, shape);
  });
  const buf = await ctx.startRendering();
  const renderMs = performance.now() - t0;
  const channels = [buf.getChannelData(0), buf.getChannelData(1)];
  let peak = 0;
  let sq = 0;
  let clipped = 0;
  let nonFinite = 0;
  let sum = 0;
  let tail = 0;
  const tailFrom = buf.length - Math.floor(sr * 0.05);
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i] ?? 0;
      if (!Number.isFinite(x)) {
        nonFinite++;
        continue;
      }
      const ax = Math.abs(x);
      if (ax > peak) peak = ax;
      if (ax >= 0.999) clipped++;
      sq += x * x;
      sum += x;
      if (i >= tailFrom) tail = Math.max(tail, ax);
    }
  }
  const n = channels.length * buf.length;
  const db = (x: number) => Math.round(20 * Math.log10(Math.max(1e-9, x)) * 10) / 10;
  return {
    pcm: { sampleRate: sr, channels },
    m: { name, seconds: Math.round(seconds * 10) / 10, peakDb: db(peak), rmsDb: db(Math.sqrt(sq / n)), clipped, nonFinite, dc: Math.round((sum / n) * 1e5) / 1e5, tailDb: db(tail), renderMs: Math.round(renderMs) },
  };
}

async function measure(names: string[] | string = Object.keys(AUDITIONS)): Promise<AuditionMeasure[]> {
  const list = Array.isArray(names) ? names : [names];
  const out: AuditionMeasure[] = [];
  for (const n of list) out.push((await renderClip(n)).m);
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Blind listening: clips are labelled "Clip 1…n", never by instrument. */
async function listen(names: string[]): Promise<{ measures: AuditionMeasure[]; labels: Record<string, string>; result: unknown }> {
  const clips: { label: string; wav: string }[] = [];
  const measures: AuditionMeasure[] = [];
  const labels: Record<string, string> = {};
  for (const [i, name] of names.entries()) {
    // Listening copies: mono at 32 kHz keeps each request small (the listeners resample lower anyway).
    const { pcm, m } = await renderClip(name, 32000);
    measures.push(m);
    const [l, r] = pcm.channels;
    const mono = new Float32Array(l?.length ?? 0);
    for (let k = 0; k < mono.length; k++) mono[k] = ((l?.[k] ?? 0) + (r?.[k] ?? 0)) * 0.5;
    const label = `Clip ${i + 1}`;
    labels[label] = name;
    clips.push({ label, wav: toBase64(encodeWav({ sampleRate: pcm.sampleRate, channels: [mono] })) });
  }
  const res = await fetch('/api/audio-eval/audition', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ clips }) });
  const started: unknown = await res.json();
  if (!res.ok || !isRecord(started) || typeof started.jobId !== 'string') throw new Error(`Audition failed (${res.status})`);
  const deadline = Date.now() + 6 * 60_000;
  while (Date.now() < deadline) {
    await sleep(2000);
    const j: unknown = await (await fetch(`/api/audio-eval/jobs/${started.jobId}`)).json();
    if (!isRecord(j)) continue;
    if (j.status === 'done') return { measures, labels, result: j.result };
    if (j.status === 'failed') throw new Error(isRecord(j.error) && typeof j.error.message === 'string' ? j.error.message : 'Audition failed');
  }
  throw new Error('Audition timed out');
}

export const audition = { measure, listen, names: () => Object.keys(AUDITIONS) };
