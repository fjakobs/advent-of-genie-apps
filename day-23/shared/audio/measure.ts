/**
 * Objective measurements of a rendered mix, shared by the browser and the server. All values are
 * computed on the unmodified output (before any loudness matching).
 *
 *  - Integrated loudness per ITU-R BS.1770-4 (K-weighting, 400 ms blocks, absolute + relative gates)
 *  - Max short-term loudness (3 s), sample peak and 4x-oversampled true peak
 *  - Clipped samples, DC offset, discontinuity clicks, dropouts inside the music
 *  - Per-section loudness and brightness (energy above ~4 kHz relative to the whole band)
 *  - Guide attack detection against the expected onsets (for guide-only renders)
 */
import type { Pcm } from './wav';

const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -Infinity);
const r2 = (x: number) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : x);

function biquad(x: Float32Array, b0: number, b1: number, b2: number, a1: number, a2: number): Float32Array {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i] ?? 0;
    const yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    y[i] = yi;
    x2 = x1; x1 = xi; y2 = y1; y1 = yi;
  }
  return y;
}

/** BS.1770 K-weighting for any sample rate. */
function kWeight(x: Float32Array, fs: number): Float32Array {
  let K = Math.tan((Math.PI * 1681.974450955533) / fs);
  const Vh = Math.pow(10, 3.999843853973347 / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let Q = 0.7071752369554196;
  let a0 = 1 + K / Q + K * K;
  const s1 = biquad(x, (Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
  K = Math.tan((Math.PI * 38.13547087602444) / fs);
  Q = 0.5003270373238773;
  a0 = 1 + K / Q + K * K;
  return biquad(s1, 1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0);
}

function blockPowers(weighted: Float32Array[], fs: number, blockSec: number, from = 0, to = Infinity): number[] {
  const n = weighted[0]?.length ?? 0;
  const size = Math.floor(blockSec * fs);
  const hop = Math.floor(size / 4);
  const start = Math.max(0, Math.floor(from * fs));
  const end = Math.min(n, Math.floor(to * fs));
  const out: number[] = [];
  for (let s = start; s + size <= end; s += hop) {
    let sum = 0;
    for (const ch of weighted) {
      let acc = 0;
      for (let i = s; i < s + size; i++) acc += (ch[i] ?? 0) ** 2;
      sum += acc / size;
    }
    out.push(sum);
  }
  return out;
}

const lufsOf = (p: number) => (p > 0 ? -0.691 + 10 * Math.log10(p) : -Infinity);

function gated(powers: number[]): number {
  const abs = powers.filter((p) => lufsOf(p) > -70);
  if (abs.length === 0) return -Infinity;
  const mean = abs.reduce((a, b) => a + b, 0) / abs.length;
  const rel = lufsOf(mean) - 10;
  const kept = abs.filter((p) => lufsOf(p) > rel);
  if (kept.length === 0) return -Infinity;
  return lufsOf(kept.reduce((a, b) => a + b, 0) / kept.length);
}

export function integratedLufs(pcm: Pcm, from = 0, to = Infinity): number {
  const w = pcm.channels.map((c) => kWeight(c, pcm.sampleRate));
  return gated(blockPowers(w, pcm.sampleRate, 0.4, from, to));
}

/** 4x oversampled peak (windowed-sinc interpolation between samples). */
function truePeak(ch: Float32Array): number {
  const taps = 8;
  let peak = 0;
  for (let i = 0; i < ch.length; i++) peak = Math.max(peak, Math.abs(ch[i] ?? 0));
  for (let i = taps; i < ch.length - taps; i++) {
    const a = Math.abs(ch[i] ?? 0);
    const b = Math.abs(ch[i + 1] ?? 0);
    if (Math.max(a, b) < peak * 0.7) continue;
    for (const frac of [0.25, 0.5, 0.75]) {
      let v = 0;
      for (let k = -taps + 1; k <= taps; k++) {
        const x = k - frac;
        const sinc = Math.sin(Math.PI * x) / (Math.PI * x);
        const win = 0.5 + 0.5 * Math.cos((Math.PI * x) / taps);
        v += (ch[i + k] ?? 0) * sinc * win;
      }
      peak = Math.max(peak, Math.abs(v));
    }
  }
  return peak;
}

export interface SectionMeasure {
  label: string;
  start: number;
  end: number;
  loudness: number;
  peakDb: number;
  /** dB of the >4 kHz band relative to the full band; higher is brighter/harsher. */
  brightnessDb: number;
}

export interface Measures {
  sampleRate: number;
  channels: number;
  durationSec: number;
  integratedLufs: number;
  maxShortTermLufs: number;
  samplePeakDb: number;
  truePeakDb: number;
  clippedSamples: number;
  dcOffset: number;
  clicks: { count: number; at: number[] };
  dropouts: { count: number; at: number[] };
  /** Peak-to-loudness ratio, dB (a flattened mix has a low value). */
  plr: number;
  tailDb: number;
  sections: SectionMeasure[];
}

function hiBandRatio(mono: Float32Array, fs: number, from: number, to: number): number {
  const a = Math.exp((-2 * Math.PI * 4000) / fs);
  let lp = 0, hiE = 0, allE = 0;
  const s = Math.max(0, Math.floor(from * fs));
  const e = Math.min(mono.length, Math.floor(to * fs));
  for (let i = s; i < e; i++) {
    const x = mono[i] ?? 0;
    lp = (1 - a) * x + a * lp;
    const hp = x - lp;
    hiE += hp * hp;
    allE += x * x;
  }
  return allE > 0 ? 10 * Math.log10(hiE / allE + 1e-12) : -Infinity;
}

function mixMono(pcm: Pcm): Float32Array {
  const n = pcm.channels[0]?.length ?? 0;
  const out = new Float32Array(n);
  for (const ch of pcm.channels) for (let i = 0; i < n; i++) out[i] = (out[i] ?? 0) + (ch[i] ?? 0) / pcm.channels.length;
  return out;
}

/** Sudden discontinuities: second difference far above its local level and above an absolute floor. */
function findClicks(mono: Float32Array, fs: number): number[] {
  const win = Math.floor(fs * 0.01);
  const d2 = new Float32Array(mono.length);
  for (let i = 2; i < mono.length; i++) d2[i] = Math.abs((mono[i] ?? 0) - 2 * (mono[i - 1] ?? 0) + (mono[i - 2] ?? 0));
  const at: number[] = [];
  let acc = 0;
  for (let i = 0; i < mono.length; i++) {
    acc += (d2[i] ?? 0) ** 2;
    if (i >= win) acc -= (d2[i - win] ?? 0) ** 2;
    const rms = Math.sqrt(Math.max(0, acc) / win);
    const v = d2[i] ?? 0;
    if (i > win && v > 0.03 && v > 10 * rms) {
      const t = i / fs;
      if (at.length === 0 || t - (at[at.length - 1] ?? 0) > 0.02) at.push(r2(t));
    }
  }
  return at;
}

function findDropouts(mono: Float32Array, fs: number, musicEnd: number): number[] {
  const win = Math.floor(fs * 0.05);
  const at: number[] = [];
  const end = Math.min(mono.length, Math.floor(musicEnd * fs));
  for (let s = 0; s + win <= end; s += win) {
    let acc = 0;
    for (let i = s; i < s + win; i++) acc += (mono[i] ?? 0) ** 2;
    if (db(Math.sqrt(acc / win)) < -60) at.push(r2(s / fs));
  }
  return at;
}

export function measure(pcm: Pcm, opts: { musicEnd: number; sections: { label: string; start: number; end: number }[] }): Measures {
  const fs = pcm.sampleRate;
  const n = pcm.channels[0]?.length ?? 0;
  const w = pcm.channels.map((c) => kWeight(c, fs));
  const integrated = gated(blockPowers(w, fs, 0.4));
  const st = blockPowers(w, fs, 3).map(lufsOf);
  let samplePeak = 0, clipped = 0, dc = 0, tp = 0;
  for (const ch of pcm.channels) {
    for (let i = 0; i < n; i++) {
      const a = Math.abs(ch[i] ?? 0);
      if (a > samplePeak) samplePeak = a;
      if (a >= 0.999) clipped++;
      dc += ch[i] ?? 0;
    }
    tp = Math.max(tp, truePeak(ch));
  }
  const mono = mixMono(pcm);
  const tailN = Math.min(n, Math.floor(fs * 0.5));
  let tailE = 0;
  for (let i = n - tailN; i < n; i++) tailE += (mono[i] ?? 0) ** 2;
  const clicks = findClicks(mono, fs);
  const drops = findDropouts(mono, fs, opts.musicEnd);
  const sections = opts.sections.map((s) => {
    let pk = 0;
    for (const ch of pcm.channels) for (let i = Math.floor(s.start * fs); i < Math.min(n, Math.floor(s.end * fs)); i++) pk = Math.max(pk, Math.abs(ch[i] ?? 0));
    return { label: s.label, start: s.start, end: s.end, loudness: r2(gated(blockPowers(w, fs, 0.4, s.start, s.end))), peakDb: r2(db(pk)), brightnessDb: r2(hiBandRatio(mono, fs, s.start, s.end)) };
  });
  return {
    sampleRate: fs,
    channels: pcm.channels.length,
    durationSec: r2(n / fs),
    integratedLufs: r2(integrated),
    maxShortTermLufs: r2(st.length ? Math.max(...st) : -Infinity),
    samplePeakDb: r2(db(samplePeak)),
    truePeakDb: r2(db(tp)),
    clippedSamples: clipped,
    dcOffset: Math.round((dc / Math.max(1, n * pcm.channels.length)) * 1e6) / 1e6,
    clicks: { count: clicks.length, at: clicks.slice(0, 20) },
    dropouts: { count: drops.length, at: drops.slice(0, 20) },
    plr: r2(db(tp) - integrated),
    tailDb: r2(db(Math.sqrt(tailE / Math.max(1, tailN)))),
    sections,
  };
}

export interface AttackReport {
  expected: number;
  detected: number;
  /** Worst onset error among detected attacks, ms. */
  maxErrorMs: number;
  missed: number[];
}

/**
 * For each expected onset, looks for a clear rise of the short-time envelope (≥ 4 dB from the
 * quietest point just before to the loudest just after) whose onset lies within `tolMs`.
 */
export function detectAttacks(pcm: Pcm, expected: number[], tolMs = 20): AttackReport {
  const fs = pcm.sampleRate;
  const mono = mixMono(pcm);
  const hop = Math.max(1, Math.floor(fs * 0.001));
  const win = Math.floor(fs * 0.004);
  const env: number[] = [];
  for (let s = 0; s + win <= mono.length; s += hop) {
    let acc = 0;
    for (let i = s; i < s + win; i++) acc += (mono[i] ?? 0) ** 2;
    env.push(10 * Math.log10(acc / win + 1e-12));
  }
  const at = (t: number) => Math.max(0, Math.min(env.length - 1, Math.round((t * fs) / hop)));
  const missed: number[] = [];
  let worst = 0;
  for (const t of expected) {
    const lo = at(t - 0.03);
    const mid = at(t + 0.005);
    const hi = at(t + 0.06);
    let minV = Infinity, minI = lo;
    for (let i = lo; i <= mid; i++) if ((env[i] ?? 0) < minV) { minV = env[i] ?? 0; minI = i; }
    let maxV = -Infinity;
    for (let i = mid; i <= hi; i++) maxV = Math.max(maxV, env[i] ?? -Infinity);
    const rise = maxV - minV;
    if (rise < 4) { missed.push(r2(t)); continue; }
    let onset = minI;
    for (let i = minI; i <= hi; i++) if ((env[i] ?? 0) >= minV + rise * 0.25) { onset = i; break; }
    const err = Math.abs((onset * hop) / fs - t) * 1000;
    if (err > tolMs) { missed.push(r2(t)); continue; }
    worst = Math.max(worst, err);
  }
  return { expected: expected.length, detected: expected.length - missed.length, maxErrorMs: Math.round(worst * 10) / 10, missed: missed.slice(0, 20) };
}

/** Constant gain (dB) that brings `lufs` to `target`. */
export const matchGainDb = (lufs: number, target: number) => target - lufs;

export function applyGain(pcm: Pcm, gainDb: number): Pcm {
  const g = Math.pow(10, gainDb / 20);
  return { sampleRate: pcm.sampleRate, channels: pcm.channels.map((c) => c.map((x) => x * g)) };
}
