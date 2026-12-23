/**
 * Orchestra voices: ten procedurally synthesized instruments (no samples, no SoundFonts).
 *
 * - celesta      modal synthesis: five inharmonic bar modes, each with its own decay; felt hammer
 *                noise; velocity opens the upper modes; a quiet sympathetic resonator
 * - rhodes       two-operator FM tine (bark grows with velocity) + bell transient + a warm
 *                additive resonator, soft tanh saturation, key thump, stereo tremolo, optional chorus
 * - organ*       additive pipe ranks (Bourdon 16', Principal 8', Flute 8', Octave 4', Super Octave 2',
 *                Mixture, Trumpet), per-rank speech delay and chiff, per-pipe tuning, wind noise,
 *                three registrations, and its own feedback-delay-network cathedral reverb
 * - accordion*   band-limited free-reed spectra, musette (three reeds), bellows pressure envelope with
 *                push/pull direction, key and valve noise; separate bass/chord register
 * - harp         waveguide string (triangle pluck at a position, pitch-dependent damping, fractional
 *                delay), soundboard resonances, octave sympathetic string, damping
 * - nylonGuitar  waveguide string with finger/nail excitation, faster upper-harmonic decay, guitar
 *                body (air + top resonances), per-string tuning, occasional finger noise
 * - brushKit     brush taps, circular sweeps with moving spectrum and pressure, accents, felt kick,
 *                ride cymbal, pedal hi-hat; every stroke varies
 * - horn*        harmonic brass source with a time-varying low-pass (harmonics bloom in), bell
 *                formant, breath attack, delayed vibrato, soft/sustained/accented/legato; solo + section
 * - pizz*        waveguide pizzicato for violin, viola, cello and double bass with their own bodies;
 *                a three-player section that picks the register-appropriate instrument
 * - choir*       glottal source per singer through vowel formant banks (Ah, Oh, Ooh, Ee, Mm) for S/A/T/B,
 *                per-singer vibrato, detune, entrance, tilt and breathing; vowel glides; three sizes
 *
 * Every voice is deterministic for a given note seed so offline renders repeat exactly.
 */
import type { InstrumentKind } from '../arrangement/arrange';
import { cachedBuffer, finish, noiseSource, wave, type VoiceHandle, type VoiceShape } from './synth';

/* ───────────────────────── Shared helpers ───────────────────────── */

export type SynthQuality = 'high' | 'medium' | 'low';
let liveQuality: SynthQuality = 'high';
/** Live playback detail (singers per note, partial count). Offline renders always use 'high'. */
export function setSynthQuality(q: SynthQuality) {
  liveQuality = q;
}
export function synthQuality(): SynthQuality {
  return liveQuality;
}
const isOffline = (ctx: BaseAudioContext) => typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
const qualityOf = (ctx: BaseAudioContext): SynthQuality => (isOffline(ctx) ? 'high' : liveQuality);

/** User-adjustable character options (read at note-on). */
export interface OrchOptions {
  rhodesTremolo: number;
  rhodesChorus: number;
  cathedralDecay: number;
  cathedralPreDelay: number;
  cathedralWet: number;
  choirVowel: Vowel | null;
}
export const ORCH_OPTIONS: OrchOptions = {
  rhodesTremolo: 0.14,
  rhodesChorus: 0,
  cathedralDecay: 3.4,
  cathedralPreDelay: 0.028,
  cathedralWet: 0.3,
  choirVowel: null,
};

/** Per-note deterministic variation (0…1). */
function vary(shape: VoiceShape | undefined, salt: number): number {
  let h = ((shape?.seed ?? 0x9e3779b9) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  return (h >>> 0) / 0x100000000;
}
/** Deterministic variation from integers only (per pipe, per string). */
function hash01(a: number, b: number): number {
  let h = (Math.imul(a + 0x632be5ab, 0x9e3779b1) ^ Math.imul(b + 0x1b873593, 0x85ebca77)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 0x100000000;
}
const hz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const at = (xs: readonly number[], i: number) => xs[i] ?? 0;

function biquad(ctx: BaseAudioContext, type: BiquadFilterType, f: number, q = 0.707, gain = 0): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = Math.min(f, ctx.sampleRate * 0.45);
  b.Q.value = q;
  b.gain.value = gain;
  return b;
}
function sine(ctx: BaseAudioContext, f: number, when: number): OscillatorNode {
  const o = ctx.createOscillator();
  o.frequency.value = f;
  o.start(when);
  return o;
}
function panner(ctx: BaseAudioContext, pan: number): AudioNode {
  if (typeof ctx.createStereoPanner !== 'function') return ctx.createGain();
  const p = ctx.createStereoPanner();
  p.pan.value = clamp(pan, -1, 1);
  return p;
}
/** A short filtered noise burst (hammer, key, chiff, breath). */
function burst(
  ctx: BaseAudioContext,
  out: AudioNode,
  when: number,
  type: BiquadFilterType,
  f: number,
  q: number,
  level: number,
  tau: number,
  attack = 0.001
): AudioScheduledSourceNode {
  const n = noiseSource(ctx, when);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(level, when + attack);
  g.gain.setTargetAtTime(0, when + attack, tau);
  n.connect(biquad(ctx, type, f, q)).connect(g).connect(out);
  n.stop(when + attack + tau * 8 + 0.02);
  return n;
}
function softClip(ctx: BaseAudioContext, drive: number): WaveShaperNode {
  const ws = ctx.createWaveShaper();
  const n = 1024;
  const c = new Float32Array(n);
  const k = Math.tanh(drive);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(drive * x) / k;
  }
  ws.curve = c;
  ws.oversample = '2x';
  return ws;
}

/* ───────────────────────── Waveguide strings ───────────────────────── */

interface Guide {
  /** Seconds to fall 60 dB at this pitch. */
  t60: number;
  /** Loop low-pass amount 0…0.95 (higher = upper harmonics die faster, warmer string). */
  damp: number;
  /** Excitation brightness 0…1 (finger ≈ 0.3, nail ≈ 0.7, pick ≈ 0.9). */
  bright: number;
  /** Pluck position 0.05…0.5 of the string length. */
  pick: number;
  /** Fraction of noise in the excitation (finger grit). */
  grit: number;
  seconds: number;
}

/** Waveguide string (triangle displacement + loss filter + all-pass fractional delay), cached per pitch and layer. */
function guideBuffer(ctx: BaseAudioContext, key: string, f: number, m: Guide, seed: number): AudioBuffer {
  return cachedBuffer(ctx, key, () => {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * m.seconds));
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    // Loop delay: N = sr/f minus the loss filter's phase delay (~a/(1-a) samples at low f) minus all-pass.
    // Loss per pass, scaled with pitch: high strings make more passes per second, so the same filter
    // would strip their overtones far too fast and leave a bare sine.
    const a = clamp(m.damp * Math.sqrt(160 / f), 0.01, 0.6);
    const lossDelay = a / (1 - a);
    const N = sr / f - lossDelay;
    const L = Math.max(2, Math.floor(N - 0.5));
    const frac = N - L; // 0.5…1.5
    const ap = (1 - frac) / (1 + frac);
    // Loop gain so the fundamental falls 60 dB in t60 (|H(f)| of the one-pole compensated).
    const w = (2 * Math.PI * f) / sr;
    const mag = (1 - a) / Math.sqrt(1 - 2 * a * Math.cos(w) + a * a);
    const rho = Math.pow(10, -3 / (m.t60 * f)) / Math.max(0.2, mag);
    // Excitation: plucked triangle with apex at the pick point, smoothed by brightness, plus grit.
    const line = new Float32Array(L);
    const apex = Math.max(1, Math.round(L * m.pick));
    let s = (seed >>> 0) || 1;
    const rnd = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return ((s >>> 0) / 0x100000000) * 2 - 1;
    };
    const g = (i: number) => line[i] ?? 0;
    for (let i = 0; i < L; i++) line[i] = i < apex ? i / apex : (L - i) / (L - apex);
    let mean = 0;
    for (let i = 0; i < L; i++) {
      const v = g(i) * (1 - m.grit) + rnd() * m.grit;
      line[i] = v;
      mean += v;
    }
    mean /= L;
    // Brightness: repeated one-pole smoothing of the excitation (softer flesh = more passes).
    const passes = Math.round((1 - m.bright) * 6);
    for (let p = 0; p < passes; p++) {
      let y = g(0);
      for (let i = 0; i < L; i++) {
        y = 0.5 * y + 0.5 * g(i);
        line[i] = y;
      }
    }
    let peak = 1e-6;
    for (let i = 0; i < L; i++) {
      line[i] = g(i) - mean;
      peak = Math.max(peak, Math.abs(g(i)));
    }
    for (let i = 0; i < L; i++) line[i] = g(i) / peak;
    let idx = 0;
    let lp = 0;
    let apX = 0;
    let apY = 0;
    let dc = 0;
    let dcY = 0;
    for (let n = 0; n < len; n++) {
      const x = g(idx);
      lp = (1 - a) * x + a * lp;
      const y = ap * (lp * rho) + apX - ap * apY;
      apX = lp * rho;
      apY = y;
      line[idx] = y;
      idx = idx + 1 === L ? 0 : idx + 1;
      // DC blocker on the output only.
      dcY = x - dc + 0.995 * dcY;
      dc = x;
      out[n] = dcY;
    }
    // Finger / nail contact: a few milliseconds of noise on top of the string (not fed back), brighter
    // for brighter plucks. It is what tells the ear a string was touched.
    const tN = Math.min(len, Math.floor(sr * 0.008));
    const tau = sr * (0.0008 + 0.0012 * (1 - m.bright));
    let tl = 0;
    for (let n = 0; n < tN; n++) {
      const z = rnd();
      tl = tl + (z - tl) * (0.25 + 0.7 * m.bright);
      out[n] = (out[n] ?? 0) + tl * Math.exp(-n / tau) * (0.12 + 0.35 * m.bright);
    }
    // Fade the tail so the buffer never clicks when it ends.
    const fade = Math.min(len, Math.floor(sr * 0.05));
    for (let i = 0; i < fade; i++) out[len - 1 - i] = (out[len - 1 - i] ?? 0) * (i / fade);
    return buf;
  });
}

function playBuffer(ctx: BaseAudioContext, buf: AudioBuffer, out: AudioNode, when: number, detuneCents = 0): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buf;
  if (detuneCents) src.playbackRate.value = Math.pow(2, detuneCents / 1200);
  src.connect(out);
  src.start(when);
  return src;
}

/* ───────────────────────── Celesta ───────────────────────── */

function celesta(ctx: BaseAudioContext, vca: GainNode, midi: number, vel: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  const f = hz(midi + 12); // the celesta sounds an octave above written pitch
  const nyq = ctx.sampleRate * 0.45;
  // Bar modes: steel plate over a wooden resonator — near-harmonic 2nd (resonator), inharmonic above.
  const modes: [number, number, number][] = [
    [1, 1, 1],
    [2.003, 0.3, 0.62],
    [3.99, 0.17, 0.32],
    [5.42, 0.075, 0.2],
    [7.14, 0.03, 0.12],
  ];
  const base = clamp(2.6 - (midi - 60) * 0.045, 0.45, 2.6); // low bars ring longer
  const out = biquad(ctx, 'lowpass', 5200 + 5200 * vn, 0.5);
  out.connect(vca);
  const srcs: AudioScheduledSourceNode[] = [];
  const att = 0.0025 + (1 - vn) * 0.003; // felt hammer: slightly softer attack when soft
  modes.forEach(([r, amp, decay], k) => {
    const fr = f * r * (1 + (vary(shape, k) - 0.5) * 0.0008);
    if (fr > nyq) return;
    const o = sine(ctx, fr, when);
    const g = ctx.createGain();
    const a = amp * Math.pow(vn, k * 0.45);
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(a, when + att);
    g.gain.setTargetAtTime(0, when + att, base * decay);
    o.connect(g).connect(out);
    srcs.push(o);
  });
  // Felt hammer contact.
  srcs.push(burst(ctx, out, when, 'bandpass', Math.min(nyq, f * 3), 0.8, 0.05 * vn, 0.004));
  // Sympathetic resonance: the wooden resonator box blooms a little after the strike.
  const sym = sine(ctx, f * 1.0012, when);
  const sg = ctx.createGain();
  sg.gain.setValueAtTime(0, when);
  sg.gain.linearRampToValueAtTime(0.06 * vn, when + 0.05);
  sg.gain.setTargetAtTime(0, when + 0.05, base * 1.2);
  sym.connect(sg).connect(out);
  srcs.push(sym);
  const g = vca.gain;
  const peak = 0.2 * Math.pow(vn, 1.2);
  g.setValueAtTime(peak, when);
  // Dampers: the celesta's felt dampers stop the bar gently when the key lifts.
  const rel = when + Math.max(0.12, dur);
  const relT = shape?.releaseTime ?? 0.22;
  g.setValueAtTime(peak, rel);
  g.setTargetAtTime(0, rel, relT);
  const end = Math.min(when + base * 6, rel + relT * 6);
  return finish(ctx, vca, srcs, when, end);
}

/* ───────────────────────── Rhodes ───────────────────────── */

function rhodes(ctx: BaseAudioContext, vca: GainNode, midi: number, vel: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  const f = hz(midi);
  const nyq = ctx.sampleRate * 0.45;
  const srcs: AudioScheduledSourceNode[] = [];
  const sum = ctx.createGain();
  // Tine: FM pair. The index (bark) grows with velocity and falls within ~0.4 s.
  const car = sine(ctx, f, when);
  const mod = sine(ctx, f, when);
  const idx = ctx.createGain();
  const i0 = f * (0.25 + 2.4 * vn * vn);
  idx.gain.setValueAtTime(i0, when);
  idx.gain.setTargetAtTime(f * 0.12 * vn, when + 0.002, 0.28);
  mod.connect(idx).connect(car.frequency);
  const carG = ctx.createGain();
  const tineDecay = clamp(2.8 - (midi - 48) * 0.04, 0.8, 3.4);
  carG.gain.setValueAtTime(0, when);
  carG.gain.linearRampToValueAtTime(0.55, when + 0.003);
  carG.gain.setTargetAtTime(0.18, when + 0.003, tineDecay * 0.35);
  car.connect(carG).connect(sum);
  srcs.push(mod, car);
  // Bell transient: the tine's inharmonic overtone, louder when struck hard.
  if (f * 7.1 < nyq) {
    const bell = sine(ctx, f * 7.1, when);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0, when);
    bg.gain.linearRampToValueAtTime(0.14 * vn, when + 0.001);
    bg.gain.setTargetAtTime(0, when + 0.001, 0.05 + 0.03 * (1 - vn));
    bell.connect(bg).connect(sum);
    srcs.push(bell);
  }
  // Tonebar resonator: warm, long sine body with a little second harmonic.
  const res = sine(ctx, f, when);
  const rg = ctx.createGain();
  rg.gain.setValueAtTime(0, when);
  rg.gain.linearRampToValueAtTime(0.5, when + 0.012);
  rg.gain.setTargetAtTime(0, when + 0.012, tineDecay);
  res.connect(rg).connect(sum);
  const res2 = sine(ctx, f * 2, when);
  const r2 = ctx.createGain();
  r2.gain.setValueAtTime(0, when);
  r2.gain.linearRampToValueAtTime(0.08 + 0.06 * vn, when + 0.01);
  r2.gain.setTargetAtTime(0, when + 0.01, tineDecay * 0.4);
  res2.connect(r2).connect(sum);
  srcs.push(res, res2);
  if (ORCH_OPTIONS.rhodesChorus > 0) {
    const ch = sine(ctx, f * Math.pow(2, 7 / 1200), when);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(0, when);
    cg.gain.linearRampToValueAtTime(0.25 * ORCH_OPTIONS.rhodesChorus, when + 0.02);
    cg.gain.setTargetAtTime(0, when + 0.02, tineDecay);
    ch.connect(cg).connect(sum);
    srcs.push(ch);
  }
  // Pickup saturation: harder playing pushes into a soft tanh.
  const drive = softClip(ctx, 1 + 2.6 * vn);
  const pre = ctx.createGain();
  pre.gain.value = 0.8 + 0.6 * vn;
  const tone = biquad(ctx, 'lowpass', 3800 + 3200 * vn, 0.6);
  // A 1:1 FM pair puts a sideband at 0 Hz: block it before the pickup stage.
  sum.connect(biquad(ctx, 'highpass', 30, 0.7)).connect(pre).connect(drive).connect(tone);
  // Stereo tremolo: two sides moving in opposite phase.
  const depth = ORCH_OPTIONS.rhodesTremolo;
  const left = ctx.createGain();
  const right = ctx.createGain();
  left.gain.value = 1 - depth;
  right.gain.value = 1 - depth;
  if (depth > 0) {
    const lfo = sine(ctx, 4.4, when);
    const lg = ctx.createGain();
    lg.gain.value = depth;
    const rgn = ctx.createGain();
    rgn.gain.value = -depth;
    lfo.connect(lg).connect(left.gain);
    lfo.connect(rgn).connect(right.gain);
    srcs.unshift(lfo);
  }
  const pl = panner(ctx, -0.45);
  const pr = panner(ctx, 0.45);
  // Saturating an asymmetric FM wave leaves an offset: block it after the pickup too.
  const dcBlock = biquad(ctx, 'highpass', 25, 0.7);
  tone.connect(dcBlock);
  dcBlock.connect(left).connect(pl).connect(vca);
  dcBlock.connect(right).connect(pr).connect(vca);
  // Key noise: hammer thump at note-on, damper felt at release.
  burst(ctx, vca, when, 'bandpass', 900, 1.2, 0.012 * vn, 0.006);
  const g = vca.gain;
  const peak = 0.15 * Math.pow(vn, 0.9);
  g.setValueAtTime(peak, when);
  const rel = when + Math.max(0.08, dur);
  const relT = shape?.releaseTime ?? 0.09;
  g.setValueAtTime(peak, rel);
  g.setTargetAtTime(0, rel, relT);
  if (rel < when + tineDecay * 4) burst(ctx, vca, rel, 'bandpass', 380, 1.5, 0.006 * vn, 0.01);
  return finish(ctx, vca, srcs, when, Math.min(when + tineDecay * 6, rel + relT * 7));
}

/* ───────────────────────── Church organ ───────────────────────── */

interface Rank {
  /** Frequency multiple of the written pitch (16' = 0.5, 8' = 1, 4' = 2 …). */
  mult: number;
  harm: number[];
  /** Speech: time the pipe takes to reach its tone. */
  speech: number;
  /** Chiff level at the onset (flutes chiff more). */
  chiff: number;
  /** Extra low-pass on the rank (reeds). */
  lp?: number;
}
const PRINCIPAL = [1, 0.48, 0.32, 0.2, 0.13, 0.085, 0.055, 0.035, 0.022, 0.014];
const RANKS: Record<string, Rank> = {
  bourdon16: { mult: 0.5, harm: [1, 0.02, 0.2, 0.01, 0.07, 0, 0.025], speech: 0.07, chiff: 0.35 },
  principal8: { mult: 1, harm: PRINCIPAL, speech: 0.04, chiff: 0.12 },
  flute8: { mult: 1, harm: [1, 0.16, 0.06, 0.02], speech: 0.05, chiff: 0.5 },
  octave4: { mult: 2, harm: PRINCIPAL, speech: 0.03, chiff: 0.1 },
  superOctave2: { mult: 4, harm: PRINCIPAL.slice(0, 6), speech: 0.025, chiff: 0.1 },
  mix223: { mult: 3, harm: PRINCIPAL.slice(0, 5), speech: 0.025, chiff: 0.05 },
  mix113: { mult: 6, harm: PRINCIPAL.slice(0, 4), speech: 0.02, chiff: 0.05 },
  mix1: { mult: 8, harm: PRINCIPAL.slice(0, 3), speech: 0.02, chiff: 0.05 },
  trumpet8: { mult: 1, harm: [1, 0.9, 0.8, 0.72, 0.62, 0.55, 0.46, 0.4, 0.33, 0.28, 0.22, 0.18, 0.14, 0.1], speech: 0.02, chiff: 0.02, lp: 2800 },
};
const REGISTRATION: Record<'organChapel' | 'organCathedral' | 'organGrand', Record<string, number>> = {
  // A chapel organ's voice is its 8' Principal; the flute only rounds it (a flute-led mix reads as a Hammond).
  organChapel: { principal8: 0.6, flute8: 0.42, octave4: 0.24 },
  organCathedral: { bourdon16: 0.32, principal8: 0.62, flute8: 0.38, octave4: 0.38, superOctave2: 0.16 },
  organGrand: {
    bourdon16: 0.36,
    principal8: 0.6,
    flute8: 0.3,
    octave4: 0.42,
    superOctave2: 0.26,
    mix223: 0.16,
    mix113: 0.11,
    mix1: 0.08,
    trumpet8: 0.3,
  },
};

/** One shared cathedral FDN reverb per destination bus. */
const cathedrals = new WeakMap<AudioNode, GainNode>();
/**
 * Cathedral tail: a convolution reverb whose impulse response is generated here (no samples):
 * sparse early reflections, then a dense stereo tail whose high frequencies die faster than the
 * lows (air absorption). Stable by construction and computed once per context.
 */
function cathedralIr(ctx: BaseAudioContext): AudioBuffer {
  return cachedBuffer(ctx, `cathedral-ir:${ORCH_OPTIONS.cathedralDecay}`, () => {
    const sr = ctx.sampleRate;
    const T60 = ORCH_OPTIONS.cathedralDecay;
    const len = Math.floor(sr * Math.min(6, T60 * 1.15));
    const ir = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let seed = 0x1234567 + ch * 0x9e3779b9;
      const rnd = () => {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        return ((seed >>> 0) / 0x100000000) * 2 - 1;
      };
      let dark = 0;
      let darker = 0;
      const onset = Math.floor(sr * 0.012);
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        const n = rnd();
        dark = dark * 0.82 + n * 0.18;
        darker = darker * 0.95 + n * 0.05;
        // Bright part decays at 0.45·T60, mid at 0.75·T60, lows at the full T60.
        const env = (k: number) => Math.exp((-6.91 * t) / (T60 * k));
        const fadeIn = i < onset ? i / onset : 1;
        d[i] = fadeIn * (n * 0.22 * env(0.45) + dark * 0.9 * env(0.75) + darker * 2.2 * env(1));
      }
      // Early reflections: a few discrete taps off the nave walls.
      const taps = ch === 0 ? [0.019, 0.031, 0.047, 0.063, 0.081] : [0.023, 0.037, 0.052, 0.071, 0.089];
      taps.forEach((tt, k) => {
        const i = Math.floor(tt * sr);
        if (i < len) d[i] = (d[i] ?? 0) + 0.5 * Math.pow(0.78, k) * (k % 2 ? -1 : 1);
      });
    }
    // Normalise so the tail carries about the energy of a unit impulse.
    let e = 0;
    for (let ch = 0; ch < 2; ch++) for (const x of ir.getChannelData(ch)) e += x * x;
    const k = 1 / Math.sqrt(Math.max(1e-9, e / 2));
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (d[i] ?? 0) * k;
    }
    return ir;
  });
}

export function cathedral(ctx: BaseAudioContext, dest: AudioNode): GainNode {
  const have = cathedrals.get(dest);
  if (have) return have;
  const input = ctx.createGain();
  const pre = ctx.createDelay(0.2);
  pre.delayTime.value = ORCH_OPTIONS.cathedralPreDelay;
  // Keep low end out of the tail so bass pedals never muddy the mix.
  const hp = biquad(ctx, 'highpass', 170, 0.6);
  const conv = ctx.createConvolver();
  conv.normalize = false;
  conv.buffer = cathedralIr(ctx);
  const wet = ctx.createGain();
  wet.gain.value = ORCH_OPTIONS.cathedralWet;
  input.connect(pre).connect(hp).connect(conv).connect(wet).connect(dest);
  cathedrals.set(dest, input);
  return input;
}

function organ(
  ctx: BaseAudioContext,
  dest: AudioNode,
  vca: GainNode,
  kind: 'organChapel' | 'organCathedral' | 'organGrand',
  midi: number,
  vel: number,
  when: number,
  dur: number
): VoiceHandle {
  const reg = REGISTRATION[kind];
  const nyq = ctx.sampleRate * 0.45;
  const srcs: AudioScheduledSourceNode[] = [];
  const sum = ctx.createGain();
  const hp = biquad(ctx, 'highpass', 38, 0.7);
  sum.connect(hp).connect(vca);
  // A post-fader send into the shared cathedral tail.
  const send = ctx.createGain();
  send.gain.value = kind === 'organChapel' ? 0.95 : 1;
  vca.connect(send).connect(cathedral(ctx, dest));
  // Tracker action and wind: each key of a chord speaks, and lets go, a few milliseconds apart.
  const keyIn = hash01(midi * 3 + Math.round(when * 50), 5) * 0.018;
  const keyOut = (hash01(midi * 5 + Math.round(when * 50), 9) - 0.3) * 0.04;
  when += keyIn;
  const rel = when + Math.max(0.06, dur + keyOut);
  for (const [name, level] of Object.entries(reg)) {
    const r = RANKS[name];
    if (!r) continue;
    let mult = r.mult;
    // Mixture breaks back an octave in the treble so the ranks never shriek.
    while (name.startsWith('mix') && hz(midi) * mult > 3400) mult /= 2;
    let lv = level;
    // Deep pedal notes: thin the 16' so the bass stays clear.
    if (name === 'bourdon16' && midi < 48) lv *= 0.55;
    const f = hz(midi) * mult;
    if (f > nyq || f < 16) continue;
    const o = ctx.createOscillator();
    o.setPeriodicWave(wave(ctx, `org:${name}`, r.harm));
    o.frequency.value = f;
    o.detune.value = (hash01(midi, name.length * 7 + mult * 13) - 0.5) * 3; // each pipe slightly its own
    const g = ctx.createGain();
    // Speech: bigger pipes speak later and more slowly.
    const speech = r.speech * (1 + clamp((60 - midi) / 40, -0.3, 0.8));
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(lv * 0.6, when + speech * 0.4);
    g.gain.setTargetAtTime(lv, when + speech * 0.4, speech * 0.5);
    g.gain.setValueAtTime(lv, rel);
    // Pallet closes, the pipe's air column dies away over tens of milliseconds (the room carries on).
    g.gain.setTargetAtTime(0, rel, 0.06 + speech * 0.5);
    let node: AudioNode = o;
    if (r.lp) {
      const lp = biquad(ctx, 'lowpass', r.lp, 0.7);
      o.connect(lp);
      node = lp;
    }
    node.connect(g).connect(sum);
    o.start(when + speech * 0.15);
    srcs.push(o);
    if (r.chiff > 0) srcs.push(burst(ctx, sum, when, 'bandpass', Math.min(nyq, f * 2.2), 6, r.chiff * lv * 0.05, speech * 0.4, speech * 0.2));
  }
  // Wind: a faint breath of air in the pipes while the key is held.
  const air = noiseSource(ctx, when);
  const ag = ctx.createGain();
  ag.gain.setValueAtTime(0, when);
  ag.gain.linearRampToValueAtTime(0.006, when + 0.05);
  ag.gain.setValueAtTime(0.006, rel);
  ag.gain.setTargetAtTime(0, rel, 0.05);
  air.connect(biquad(ctx, 'bandpass', clamp(hz(midi) * 6, 800, 6000), 1.5)).connect(ag).connect(sum);
  srcs.push(air);
  const peak = 0.12 * (0.75 + 0.25 * (vel / 127)); // organs have no touch dynamics: only slight balance
  vca.gain.setValueAtTime(peak, when);
  return finish(ctx, vca, srcs, when, rel + 0.6);
}

/* ───────────────────────── Accordion ───────────────────────── */

const REED = Array.from({ length: 28 }, (_, i) => {
  const n = i + 1;
  return (1 / Math.pow(n, 0.82)) * (n % 2 === 0 ? 0.78 : 1) * (n > 12 ? 0.7 : 1);
});
const BASS_REED = Array.from({ length: 16 }, (_, i) => 1 / Math.pow(i + 1, 1.05));

function accordion(ctx: BaseAudioContext, vca: GainNode, kind: 'accordion' | 'accordionBass', midi: number, vel: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  const bassSide = kind === 'accordionBass' || midi < 50;
  const f = hz(midi);
  const srcs: AudioScheduledSourceNode[] = [];
  const pull = shape?.tech === 'up'; // bellows opening: softer, slightly darker
  const sum = ctx.createGain();
  const wob = ctx.createGain();
  // Tone: reeds speak dull and brighten as the pressure builds; the top is capped by pitch so the
  // treble never turns into a buzzing synth lead.
  const bright = Math.min((bassSide ? 1500 : 2200) + 2600 * vn * (pull ? 0.8 : 1), f * 9 + 900);
  const tone = biquad(ctx, 'lowpass', bright * 0.45, 0.5);
  tone.frequency.setTargetAtTime(bright, when, pull ? 0.06 : 0.035);
  // Cabinet: reed-block chamber, the wooden case and the grille's soft notch.
  const chamber = biquad(ctx, 'peaking', bassSide ? 600 : 1150, 1.4, 4);
  const box = biquad(ctx, 'peaking', bassSide ? 260 : 420, 1.1, 3);
  const grille = biquad(ctx, 'peaking', 3300, 1.2, -6);
  sum.connect(wob).connect(box).connect(chamber).connect(grille).connect(tone).connect(vca);
  // Reeds: treble musette (middle, sharp, flat); bass side a dry 8' + 16' pair (Stradella bass).
  const reeds: [number, number][] = bassSide
    ? [
        [1, 0.7],
        [0.5, 0.55],
      ]
    : [
        [1, 0.6],
        [Math.pow(2, 9 / 1200), 0.45],
        [Math.pow(2, -7 / 1200), 0.4],
      ];
  const rel = when + Math.max(0.06, dur);
  for (const [r, a] of reeds) {
    const o = ctx.createOscillator();
    o.setPeriodicWave(wave(ctx, bassSide ? 'accB' : 'accT', bassSide ? BASS_REED : REED));
    o.frequency.value = f * r;
    const dc = (vary(shape, Math.round(r * 1000)) - 0.5) * 2;
    // A reed speaks a touch flat until the air column settles.
    o.detune.setValueAtTime(dc - 12, when);
    o.detune.setTargetAtTime(dc, when, 0.03);
    const g = ctx.createGain();
    g.gain.value = a;
    o.connect(g).connect(sum);
    o.start(when + (vary(shape, 3) * 0.006));
    srcs.push(o);
  }
  // Bellows pressure: reeds speak in ~20 ms (push) or ~38 ms (pull); long notes swell a little and waver.
  const g = vca.gain;
  const peak = 0.24 * (0.45 + 0.55 * vn);
  const speak = pull ? 0.065 : 0.045;
  g.setValueAtTime(0, when);
  g.linearRampToValueAtTime(peak * 0.85, when + speak);
  if (dur > 0.6) g.linearRampToValueAtTime(peak * 1.1, when + Math.min(dur, 1.6));
  else g.setTargetAtTime(peak, when + speak, 0.08);
  if (dur > 0.4) {
    // The player's arm never holds the bellows perfectly still.
    const lfo = sine(ctx, 0.5 + vary(shape, 9) * 0.9, when);
    const lg = ctx.createGain();
    lg.gain.value = 0.045;
    lfo.connect(lg).connect(wob.gain);
    srcs.unshift(lfo);
  }
  g.cancelScheduledValues(rel);
  g.setTargetAtTime(0, rel, 0.06);
  // Mechanics: key pallet clack, air through the valve.
  burst(ctx, vca, when, 'bandpass', 2600, 1.4, 0.03 * vn, 0.004);
  burst(ctx, vca, when, 'highpass', 3000, 0.6, 0.012, 0.03, 0.01);
  // Bellows air: a faint breath through the reed chamber for as long as the key is held.
  const air = noiseSource(ctx, when);
  const ag = ctx.createGain();
  ag.gain.setValueAtTime(0, when);
  ag.gain.linearRampToValueAtTime(0.018 * (0.5 + vn), when + speak);
  ag.gain.setValueAtTime(0.018 * (0.5 + vn), rel);
  ag.gain.setTargetAtTime(0, rel, 0.05);
  air.connect(biquad(ctx, 'bandpass', bassSide ? 900 : 1800, 0.9)).connect(ag).connect(vca);
  srcs.push(air);
  return finish(ctx, vca, srcs, when, rel + 0.4);
}

/* ───────────────────────── Harp ───────────────────────── */

function harp(ctx: BaseAudioContext, vca: GainNode, midi: number, vel: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  const f = hz(midi);
  const layer = vn > 0.75 ? 2 : vn > 0.45 ? 1 : 0;
  const t60 = clamp(7 - (midi - 36) * 0.12, 1.2, 7);
  const model: Guide = {
    t60,
    damp: clamp(0.05 + (84 - midi) * 0.0008, 0.04, 0.09),
    bright: 0.45 + layer * 0.17,
    // Plucked with the finger pad a little off the middle: round, but never the hollow dead-centre tone.
    pick: 0.41 - layer * 0.05 + (vary(shape, 4) - 0.5) * 0.04,
    grit: 0.1,
    seconds: Math.min(6, t60 * 0.9),
  };
  const buf = guideBuffer(ctx, `harp2:${midi}:${layer}:${Math.round(model.pick * 100)}`, f, model, midi * 31 + layer);
  // A harp's long soundboard is broad and light: no guitar air-boom, a gentle mid lift and a bright shimmer.
  const body = biquad(ctx, 'peaking', 320, 0.7, 2.5);
  const body2 = biquad(ctx, 'peaking', 1500, 0.9, 2.5);
  const hp = biquad(ctx, 'highpass', 80, 0.7);
  const air = biquad(ctx, 'lowpass', 5500 + 3500 * vn, 0.5);
  body.connect(body2).connect(hp).connect(air).connect(vca);
  const srcs: AudioScheduledSourceNode[] = [playBuffer(ctx, buf, body, when, (vary(shape, 1) - 0.5) * 2)];
  // Sympathetic: the octave string rings very quietly.
  if (midi + 12 <= 103) {
    const sb = guideBuffer(ctx, `harp:${midi + 12}:0`, hz(midi + 12), { ...model, t60: t60 * 0.8, bright: 0.3, pick: 0.5, seconds: Math.min(5, t60 * 0.7) }, midi * 31 + 7);
    const sg = ctx.createGain();
    sg.gain.value = 0.08;
    const s = ctx.createBufferSource();
    s.buffer = sb;
    s.connect(sg).connect(body);
    s.start(when + 0.03);
    srcs.push(s);
  }

  // The finger pad leaving the gut string: a soft, quick brush of contact noise.
  srcs.push(burst(ctx, body, when, 'bandpass', Math.min(6000, f * 6), 0.9, 0.05 * vn, 0.005));
  const g = vca.gain;
  const peak = 0.22 * Math.pow(vn, 1.1);
  g.setValueAtTime(peak, when);
  // Strings ring past the written length; 'damp' stops them with the palm.
  const damp = shape?.tech === 'damp' || shape?.tech === 'mute';
  // Harpists rarely damp: strings ring on through the next notes.
  const rel = when + Math.max(0.05, dur) + (damp ? 0 : 0.8);
  const relT = damp ? 0.05 : 0.5;
  g.setValueAtTime(peak, rel);
  g.setTargetAtTime(0, rel, relT);
  return finish(ctx, vca, srcs, when, Math.min(when + model.seconds, rel + relT * 6));
}

/* ───────────────────────── Nylon guitar ───────────────────────── */

const OPEN_STRINGS = [40, 45, 50, 55, 59, 64];

function nylon(ctx: BaseAudioContext, vca: GainNode, midi: number, vel: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  const f = hz(midi);
  const nail = vn > 0.7 || shape?.tech === 'down';
  const muted = shape?.tech === 'mute';
  const layer = muted ? 3 : nail ? 2 : vn > 0.4 ? 1 : 0;
  // Which string a player would use: the highest one at or below the note within 5 frets.
  let str = 0;
  for (let i = OPEN_STRINGS.length - 1; i >= 0; i--) {
    if (midi >= (OPEN_STRINGS[i] ?? 0)) {
      str = i;
      break;
    }
  }
  const t60 = muted ? 0.15 : clamp(3.4 - (midi - 40) * 0.06, 0.9, 3.4);
  const model: Guide = {
    t60,
    damp: muted ? 0.55 : 0.2,
    bright: nail ? 0.75 : 0.5 + 0.1 * layer,
    pick: 0.16 + str * 0.01,
    grit: nail ? 0.08 : 0.03,
    seconds: Math.min(4, t60 + 0.2),
  };
  const buf = guideBuffer(ctx, `nylon:${midi}:${layer}`, f, model, midi * 17 + layer * 3 + str);
  // Body: air cavity, top plate, and a gentle dip in the harsh region.
  const air = biquad(ctx, 'peaking', 98, 2, 5);
  const top = biquad(ctx, 'peaking', 205, 2.2, 4);
  const mid = biquad(ctx, 'peaking', 420, 1.4, 1.5);
  const dip = biquad(ctx, 'peaking', 2600, 1, -3);
  const lp = biquad(ctx, 'lowpass', muted ? 1400 : 5200, 0.5);
  air.connect(top).connect(mid).connect(dip).connect(lp).connect(vca);
  const tuning = (hash01(str, 5) - 0.5) * 3; // each string slightly its own
  const srcs: AudioScheduledSourceNode[] = [playBuffer(ctx, buf, air, when, tuning)];
  // Finger noise: occasional soft squeak as the hand moves along the wound strings.
  if (str < 3 && vary(shape, 4) < 0.25) srcs.push(burst(ctx, vca, Math.max(0, when - 0.04), 'bandpass', 1900, 3, 0.012, 0.025, 0.01));
  const g = vca.gain;
  const peak = 0.25 * Math.pow(vn, 1.05);
  g.setValueAtTime(peak, when);
  const rel = when + Math.max(0.05, dur) + (muted ? 0 : 0.12);
  const relT = muted ? 0.03 : 0.12;
  g.setValueAtTime(peak, rel);
  g.setTargetAtTime(0, rel, relT);
  return finish(ctx, vca, srcs, when, Math.min(when + model.seconds, rel + relT * 6));
}

/* ───────────────────────── Brushed drums ───────────────────────── */

/** Keys the brush kit plays (kick 36, rim 37, tap 38, accent 40, hat 42, pedal hat 44, ride 51, sweep 71). */
function brushKit(ctx: BaseAudioContext, vca: GainNode, key: number, vel: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  const r = (s: number) => vary(shape, s);
  const g = vca.gain;
  const srcs: AudioScheduledSourceNode[] = [];
  g.setValueAtTime(1, when);
  const out = ctx.createGain();
  out.connect(vca);
  const metal = (base: number, hpf: number, level: number, decay: number) => {
    // Dense, inharmonic partials (no two related) plus a noise wash: a cymbal shimmers, it never sings a pitch.
    const ratios = [2, 2.37, 3, 3.61, 4.16, 4.89, 5.43, 6.11, 6.79, 7.53, 8.21, 9.07];
    const bp = biquad(ctx, 'highpass', hpf, 0.7);
    const eg = ctx.createGain();
    eg.gain.setValueAtTime(0, when);
    eg.gain.linearRampToValueAtTime(level, when + 0.002);
    eg.gain.setTargetAtTime(0, when + 0.002, decay);
    bp.connect(eg).connect(out);
    for (const q of ratios) {
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = base * q * (1 + (r(q * 10) - 0.5) * 0.01);
      const og = ctx.createGain();
      og.gain.value = 0.09;
      o.connect(og).connect(bp);
      o.start(when);
      o.stop(when + decay * 8 + 0.05);
      srcs.push(o);
    }
    srcs.push(burst(ctx, out, when, 'highpass', hpf * 1.2, 0.5, level * 0.9, decay * 0.8, 0.002));
  };
  let end = when + 0.5;
  switch (key) {
    case 71: {
      // Sweep: the brush circles the head; band centre and pressure move with the circle.
      const len = Math.max(0.25, dur);
      const n = noiseSource(ctx, when);
      const bp = biquad(ctx, 'bandpass', 2300 + r(1) * 600, 0.7);
      const hp = biquad(ctx, 'highpass', 700, 0.6);
      const pg = ctx.createGain();
      const lvl = 0.05 * (0.5 + 0.5 * vn) * (0.85 + r(2) * 0.3);
      pg.gain.setValueAtTime(0, when);
      pg.gain.linearRampToValueAtTime(lvl, when + len * 0.25);
      pg.gain.linearRampToValueAtTime(lvl * 0.7, when + len * 0.75);
      pg.gain.linearRampToValueAtTime(0, when + len);
      const circle = sine(ctx, (0.8 + r(3) * 0.4) / len, when);
      const cg = ctx.createGain();
      cg.gain.value = 1100;
      circle.connect(cg).connect(bp.frequency);
      const pres = ctx.createGain();
      pres.gain.value = lvl * 0.35;
      circle.connect(pres).connect(pg.gain);
      // Friction: bristles catch and release on the coated head, so the hiss is grainy and uneven.
      const grain = noiseSource(ctx, when);
      const grf = biquad(ctx, 'lowpass', 28 + r(4) * 12, 0.7);
      const grg = ctx.createGain();
      grg.gain.value = lvl * 2.2;
      grain.connect(grf).connect(grg).connect(pg.gain);
      // ...and at the scale of single bristles: fast, fine flutter in the friction noise.
      const fine = biquad(ctx, 'bandpass', 220 + r(5) * 120, 0.5);
      const fg = ctx.createGain();
      fg.gain.value = lvl * 1.6;
      grain.connect(fine).connect(fg).connect(pg.gain);
      // A brighter crackle of individual wires on top.
      const crk = ctx.createGain();
      crk.gain.value = 0.35;
      n.connect(biquad(ctx, 'highpass', 6000, 0.7)).connect(crk).connect(pg);
      // The snares underneath answer the pressure faintly.
      const sz = ctx.createGain();
      sz.gain.value = 0.3;
      n.connect(biquad(ctx, 'bandpass', 4200, 1.2)).connect(sz).connect(pg);
      n.connect(hp).connect(bp).connect(pg).connect(out);
      n.stop(when + len + 0.05);
      grain.stop(when + len + 0.05);
      circle.stop(when + len + 0.05);
      srcs.push(circle, grain, n);
      end = when + len + 0.05;
      break;
    }
    case 38:
    case 40:
    case 37: {
      // Tap / accent / rim click. A brush is dozens of wires: they land as a spray of tiny impacts over a few
      // milliseconds, the coated head rings briefly, and the snare wires underneath rattle.
      const accent = key === 40;
      const lv = (accent ? 0.34 : 0.2) * vn * (0.88 + r(1) * 0.24);
      const spread = (accent ? 0.009 : 0.006) * (0.7 + r(2) * 0.6);
      for (let w = 0; w < 6; w++) {
        const t = when + spread * Math.pow(r(10 + w), 1.5);
        const f = (key === 37 ? 5200 : 3800) * (0.6 + r(20 + w) * 0.9);
        srcs.push(burst(ctx, out, t, 'bandpass', f, 1.1, lv * (0.35 + r(30 + w) * 0.45), 0.004 + r(40 + w) * 0.006, 0.0005));
      }
      if (key !== 37) {
        // Head: a few inharmonic membrane modes, heavily damped by the brush resting on it.
        const modes: [number, number][] = [[182, 1], [291, 0.55], [398, 0.35], [504, 0.2]];
        const hg = ctx.createGain();
        hg.gain.value = lv * 0.12; // felt more than heard: the wires and snares carry the stroke
        hg.connect(out);
        const tune = 0.96 + r(3) * 0.08;
        for (const [mf, ma] of modes) {
          const o = sine(ctx, mf * tune, when);
          const og = ctx.createGain();
          og.gain.setValueAtTime(ma, when);
          og.gain.setTargetAtTime(0, when + 0.002, 0.03 * (accent ? 1.4 : 1) / Math.sqrt(ma + 0.5));
          o.connect(og).connect(hg);
          o.stop(when + 0.3);
          srcs.push(o);
        }
        // Snare wires: a buzzy, slightly delayed rattle that outlasts the head.
        const sn = noiseSource(ctx, when + 0.003);
        const sg = ctx.createGain();
        const slv = lv * (accent ? 0.7 : 0.5);
        sg.gain.setValueAtTime(0, when + 0.003);
        sg.gain.linearRampToValueAtTime(slv, when + 0.008);
        sg.gain.setTargetAtTime(0, when + 0.008, accent ? 0.075 : 0.05);
        sn.connect(biquad(ctx, 'bandpass', 3200 + r(4) * 900, 0.6)).connect(sg).connect(out);
        sn.stop(when + 0.5);
        srcs.push(sn);
      }
      end = when + 0.45;
      break;
    }
    case 36: {
      // Felt kick, muffled.
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(62, when);
      o.frequency.exponentialRampToValueAtTime(46, when + 0.1);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.55 * vn, when);
      og.gain.setTargetAtTime(0, when + 0.005, 0.06);
      o.connect(og).connect(out);
      o.start(when);
      o.stop(when + 0.5);
      srcs.push(o);
      srcs.push(burst(ctx, out, when, 'lowpass', 320, 0.7, 0.12 * vn, 0.01));
      end = when + 0.5;
      break;
    }
    case 51:
      // Ride: light stick-tip ping over a metallic wash.
      metal(330 + r(1) * 20, 3200, 0.06 * vn, 0.7);
      srcs.push(burst(ctx, out, when, 'bandpass', 5200 + r(2) * 800, 3, 0.05 * vn, 0.012));
      end = when + 6;
      break;
    case 44:
      // Pedal hat: closed "chick" plus the foot.
      metal(420, 6500, 0.05 * vn, 0.03);
      srcs.push(burst(ctx, out, when, 'lowpass', 500, 0.7, 0.04 * vn, 0.008));
      end = when + 0.4;
      break;
    default:
      // Closed hat played with the brush.
      metal(400, 7000, 0.035 * vn, 0.045);
      end = when + 0.4;
  }
  return finish(ctx, vca, srcs, when, end);
}

/* ───────────────────────── French horn ───────────────────────── */

const HORN = Array.from({ length: 18 }, (_, i) => Math.pow(i + 1, -1.05) * Math.exp(-0.1 * i));

function hornPlayer(ctx: BaseAudioContext, out: AudioNode, midi: number, vn: number, when: number, dur: number, shape: VoiceShape | undefined, salt: number, srcs: AudioScheduledSourceNode[]) {
  const f = hz(midi);
  const legato = shape?.tech === 'slur';
  const accent = shape?.tech === 'spicc' || vn > 0.88;
  const o = ctx.createOscillator();
  o.setPeriodicWave(wave(ctx, 'horn', HORN));
  o.frequency.value = f;
  o.detune.value = (vary(shape, salt) - 0.5) * (salt ? 10 : 2);
  // Lips settle onto the pitch: a tiny scoop from below (less on legato, none if accented).
  if (!accent) {
    o.detune.setValueAtTime(o.detune.value - (legato ? 8 : 18), when);
    o.detune.linearRampToValueAtTime(o.detune.value, when + (legato ? 0.04 : 0.07));
  }
  // Delayed vibrato, small and slow (horn players use little).
  const vib = sine(ctx, 4.6 + vary(shape, salt + 3) * 0.8, when);
  const vg = ctx.createGain();
  vg.gain.setValueAtTime(0, when);
  vg.gain.linearRampToValueAtTime(0, when + 0.35);
  vg.gain.linearRampToValueAtTime(dur > 0.6 ? 6 : 0, when + 0.9);
  vib.connect(vg).connect(o.detune);
  // Harmonics bloom in as the air column fills; louder notes open further.
  const lp = biquad(ctx, 'lowpass', 260, 0.9);
  const att = accent ? 0.025 : legato ? 0.045 : 0.06 + (1 - vn) * 0.08;
  const open = 600 + 2400 * vn * vn;
  lp.frequency.setValueAtTime(260, when);
  lp.frequency.linearRampToValueAtTime(open * (accent ? 1.3 : 1), when + att * 1.6);
  if (accent) lp.frequency.setTargetAtTime(open * 0.8, when + att * 1.6, 0.2);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(accent ? 1.15 : 1, when + att);
  if (accent) g.gain.setTargetAtTime(0.75, when + att, 0.12);
  // Long notes breathe: a gentle messa di voce.
  if (dur > 1.4 && !accent) {
    g.gain.linearRampToValueAtTime(1.12, when + dur * 0.45);
    g.gain.linearRampToValueAtTime(0.92, when + dur * 0.95);
  }
  const rel = when + Math.max(0.08, dur);
  g.gain.cancelScheduledValues(rel);
  g.gain.setTargetAtTime(0, rel, legato ? 0.05 : 0.08);
  o.connect(lp).connect(g).connect(out);
  o.start(when);
  srcs.push(vib, o);
  if (!legato) srcs.push(burst(ctx, out, when, 'bandpass', Math.min(ctx.sampleRate * 0.4, f * 3), 2, 0.05 * vn, 0.03, 0.01));
}

function horn(ctx: BaseAudioContext, vca: GainNode, kind: 'frenchHorn' | 'hornSection', midi: number, vel: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  // Bell facing backwards: round, covered; a formant near 400 Hz, highs softened.
  const body = biquad(ctx, 'peaking', 380, 1, 3);
  const cover = biquad(ctx, 'lowpass', 3200, 0.6);
  body.connect(cover).connect(vca);
  const srcs: AudioScheduledSourceNode[] = [];
  const players = kind === 'hornSection' ? (qualityOf(ctx) === 'low' ? 2 : 3) : 1;
  for (let p = 0; p < players; p++) {
    const offset = p === 0 ? 0 : vary(shape, 40 + p) * 0.02;
    const pan = players > 1 ? (p - (players - 1) / 2) * 0.4 : 0;
    const pn = panner(ctx, pan);
    pn.connect(body);
    hornPlayer(ctx, pn, midi, vn, when + offset, dur, shape, p, srcs);
  }
  const peak = (0.22 / Math.sqrt(players)) * (0.35 + 0.65 * vn);
  vca.gain.setValueAtTime(peak, when);
  return finish(ctx, vca, srcs, when, when + Math.max(0.08, dur) + 0.6);
}

/* ───────────────────────── Pizzicato strings ───────────────────────── */

type PizzInst = 'violin' | 'viola' | 'cello' | 'bass';
const PIZZ: Record<PizzInst, { t60: number; damp: number; body: [number, number, number][]; lp: number; level: number }> = {
  violin: { t60: 0.4, damp: 0.28, body: [[290, 2, 4], [520, 2, 2], [2800, 1.2, 3]], lp: 6500, level: 0.34 },
  viola: { t60: 0.5, damp: 0.3, body: [[230, 2, 4], [420, 2, 2], [2000, 1.2, 2]], lp: 5200, level: 0.36 },
  cello: { t60: 0.9, damp: 0.33, body: [[110, 2, 4], [230, 2, 3], [600, 1.5, 2]], lp: 3800, level: 0.42 },
  // The bass reads as a string through its wiry mid (600–1200 Hz), not its boom.
  // A double bass body barely radiates its fundamental: the note is heard through harmonics 2–4 and a
  // woody 200–500 Hz bloom, with a short, thumpy tail — a boomy sub-bass is what makes it a synth.
  bass: { t60: 0.85, damp: 0.14, body: [[45, 0.7, -9], [115, 1.4, 2], [240, 1.3, 4], [520, 1.5, 2.5], [1100, 1.3, 3]], lp: 3400, level: 0.6 },
};
const pizzFor = (midi: number): PizzInst => (midi < 43 ? 'bass' : midi < 55 ? 'cello' : midi < 67 ? 'viola' : 'violin');

function pizzicato(ctx: BaseAudioContext, vca: GainNode, kind: InstrumentKind, midi: number, vel: number, when: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  const inst: PizzInst =
    kind === 'pizzViolin' ? 'violin' : kind === 'pizzViola' ? 'viola' : kind === 'pizzCello' ? 'cello' : kind === 'pizzBass' ? 'bass' : pizzFor(midi);
  const spec = PIZZ[inst];
  const layer = vn > 0.7 ? 1 : 0;
  let chain: AudioNode = vca;
  const lp = biquad(ctx, 'lowpass', spec.lp, 0.5);
  lp.connect(vca);
  chain = lp;
  for (const [f, q, gdb] of spec.body.slice().reverse()) {
    const b = biquad(ctx, 'peaking', f, q, gdb);
    b.connect(chain);
    chain = b;
  }
  const srcs: AudioScheduledSourceNode[] = [];
  const players = kind === 'pizzSection' ? (qualityOf(ctx) === 'low' ? 2 : 3) : 1;
  const f = hz(midi);
  // Where and how hard the finger takes the string changes a little every note (three cached takes).
  const pv = Math.floor(vary(shape, 40) * 3);
  for (let p = 0; p < players; p++) {
    const model: Guide = {
      t60: spec.t60 * (1 - p * 0.08),
      damp: spec.damp,
      // The bass is plucked with the side of the finger: a fat, mid-heavy pluck, never a bright snap.
      bright: (inst === 'bass' ? 0.34 + pv * 0.04 : 0.42) + layer * (inst === 'bass' ? 0.12 : 0.2),
      pick: (inst === 'bass' ? 0.15 + pv * 0.03 : 0.22) + p * 0.04, // plucked over the fingerboard, each player a little differently
      grit: inst === 'bass' ? 0.08 : 0.05,
      seconds: Math.min(3, spec.t60 + 0.3),
    };
    const buf = guideBuffer(ctx, `pizz:${inst}:${midi}:${layer}:${p}:${pv}`, f, model, midi * 13 + p * 101 + layer);
    const off = p === 0 ? 0 : vary(shape, 20 + p) * 0.024;
    const pn = panner(ctx, players > 1 ? (p - 1) * 0.35 : 0);
    pn.connect(chain);
    const cents = players > 1 ? (vary(shape, 30 + p) - 0.5) * 12 : 0;
    const src = playBuffer(ctx, buf, pn, when + off, cents);
    // Tension modulation: a hard pluck stretches the string, so it starts sharp and sags onto pitch.
    const sag = (inst === 'bass' ? 22 : inst === 'cello' ? 12 : 6) * vn;
    src.detune.setValueAtTime(cents + sag, when + off);
    src.detune.setTargetAtTime(cents, when + off, inst === 'bass' ? 0.045 : 0.025);
    srcs.push(src);
  }

  // Finger snap off the string.
  // (On the bass it sits well above the note: a low snap would read as a kick drum.)
  const snapF = inst === 'bass' ? 1400 + vary(shape, 41) * 600 : Math.min(5000, f * 4);
  srcs.push(burst(ctx, chain, when, 'bandpass', snapF, 1.2, (inst === 'bass' ? 0.018 : 0.04) * vn, 0.004));
  const g = vca.gain;
  const peak = ((spec.level * 1.35) / Math.sqrt(players)) * Math.pow(vn, 1.1);
  // Flesh, not a plectrum: the string leaves the finger over a few milliseconds.
  const soft = inst === 'bass' ? 0.006 : inst === 'cello' ? 0.003 : 0.0015;
  g.setValueAtTime(0, when);
  g.linearRampToValueAtTime(peak, when + soft);
  const end = when + spec.t60 + 0.35;
  return finish(ctx, vca, srcs, when, end);
}

/* ───────────────────────── Choir ───────────────────────── */

export type Vowel = 'ah' | 'oh' | 'ooh' | 'ee' | 'mm';
type Section = 'soprano' | 'alto' | 'tenor' | 'bass';
type Formants = [number[], number[], number[]]; // freqs, amps dB, bandwidths

const F: Record<Section, Record<Exclude<Vowel, 'mm'>, Formants>> = {
  soprano: {
    ah: [[800, 1150, 2900, 3900, 4950], [0, -6, -32, -20, -50], [80, 90, 120, 130, 140]],
    oh: [[450, 800, 2830, 3800, 4950], [0, -11, -22, -22, -50], [70, 80, 100, 130, 135]],
    ooh: [[325, 700, 2700, 3800, 4950], [0, -16, -35, -40, -60], [50, 60, 170, 180, 200]],
    ee: [[270, 2140, 2950, 3900, 4950], [0, -12, -26, -26, -44], [60, 90, 100, 120, 120]],
  },
  alto: {
    ah: [[800, 1150, 2800, 3500, 4950], [0, -4, -20, -36, -60], [80, 90, 120, 130, 140]],
    oh: [[450, 800, 2830, 3500, 4950], [0, -9, -16, -28, -55], [70, 80, 100, 130, 135]],
    ooh: [[325, 700, 2530, 3500, 4950], [0, -12, -30, -40, -64], [50, 60, 170, 180, 200]],
    ee: [[350, 1700, 2700, 3700, 4950], [0, -20, -30, -36, -60], [50, 100, 120, 150, 200]],
  },
  tenor: {
    ah: [[650, 1080, 2650, 2900, 3250], [0, -6, -7, -8, -22], [80, 90, 120, 130, 140]],
    oh: [[400, 800, 2600, 2800, 3000], [0, -10, -12, -12, -26], [40, 80, 100, 120, 120]],
    ooh: [[350, 600, 2700, 2900, 3300], [0, -20, -17, -14, -26], [40, 60, 100, 120, 120]],
    ee: [[290, 1870, 2800, 3250, 3540], [0, -15, -18, -20, -30], [40, 90, 100, 120, 120]],
  },
  bass: {
    ah: [[600, 1040, 2250, 2450, 2750], [0, -7, -9, -9, -20], [60, 70, 110, 120, 130]],
    oh: [[400, 750, 2400, 2600, 2900], [0, -11, -21, -20, -40], [40, 80, 100, 120, 120]],
    ooh: [[350, 600, 2400, 2675, 2950], [0, -20, -32, -28, -36], [40, 80, 100, 120, 120]],
    ee: [[250, 1750, 2600, 3050, 3340], [0, -30, -16, -22, -28], [60, 90, 100, 120, 120]],
  },
};
/** Humming: a nasal murmur — one strong low resonance, the upper formants nearly closed. */
function formantsOf(section: Section, vowel: Vowel): Formants {
  if (vowel !== 'mm') return F[section][vowel];
  const u = F[section].ooh;
  return [[260, 1000, 2300, at(u[0], 3), at(u[0], 4)], [0, -28, -38, -50, -60], [60, 120, 150, 180, 200]];
}
/** Blend of two vowel shapes (x = 0 → a, 1 → b). */
export function vowelMix(section: Section, a: Vowel, b: Vowel, x: number): Formants {
  const A = formantsOf(section, a);
  const B = formantsOf(section, b);
  const mix = (p: number[], q: number[]) => p.map((v, i) => v + (at(q, i) - v) * x);
  return [mix(A[0], B[0]), mix(A[1], B[1]), mix(A[2], B[2])];
}
const sectionFor = (midi: number): Section => (midi >= 65 ? 'soprano' : midi >= 57 ? 'alto' : midi >= 48 ? 'tenor' : 'bass');
const VOWEL_TECH: Partial<Record<string, Vowel>> = { open: 'ah', arco: 'oh', slur: 'ooh', mute: 'mm' };
const CHOIR_SIZE = { choirChamber: 5, choirChurch: 6, choirGrand: 9 } as const;
const CHOIR_VOWEL: Record<keyof typeof CHOIR_SIZE, Vowel> = { choirChamber: 'ooh', choirChurch: 'oh', choirGrand: 'ah' };
/** Last vowel each section sang per context, so consecutive notes glide between shapes. */
const lastVowel = new WeakMap<BaseAudioContext, Map<Section, { vowel: Vowel; end: number }>>();

/**
 * A recorded-like vocal-fold source at 220 Hz: Rosenberg glottal pulses (flow derivative, i.e. with lip
 * radiation), cycle-to-cycle jitter and shimmer, and aspiration noise that only flows while the folds are
 * open. Each singer loops their own take; the loop ends on a pulse boundary so it is seamless.
 */
const GLOTTAL_REF = 220;
function glottalBuffer(ctx: BaseAudioContext, take: number, bright: boolean): AudioBuffer {
  return cachedBuffer(ctx, `glotbuf:${take}:${bright ? 'b' : 's'}`, () => {
    const sr = ctx.sampleRate;
    const target = 1.3 + take * 0.23;
    const max = Math.ceil(sr * (target + 0.05));
    const tmp = new Float32Array(max);
    let seed = (0x2f6b + take * 7919) >>> 0;
    const rnd = () => {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      return ((seed >>> 0) / 0x100000000) * 2 - 1;
    };
    const oq = bright ? 0.52 : 0.66; // open quotient: louder singing closes the folds faster
    const sq = bright ? 0.78 : 0.68; // share of the open phase spent opening
    let n = 0;
    let jit = 0;
    let shim = 0;
    let end = 0;
    let prev = 0;
    let lp = 0;
    while (n < max) {
      jit = 0.9 * jit + 0.1 * rnd() * 0.012; // ~0.6 % jitter, slowly wandering
      shim = 0.85 * shim + 0.15 * rnd() * 0.08; // ~4 % shimmer
      const T = Math.round(sr / (GLOTTAL_REF * (1 + jit)));
      const To = T * oq;
      const Tp = To * sq;
      const amp = 1 + shim;
      for (let i = 0; i < T && n < max; i++, n++) {
        // Rosenberg flow: rise over Tp, fall to closure at To, closed afterwards.
        const flow = i < Tp ? 0.5 * (1 - Math.cos((Math.PI * i) / Tp)) : i < To ? Math.cos((Math.PI * (i - Tp)) / (2 * (To - Tp))) : 0;
        const d = (flow - prev) * amp;
        prev = flow;
        // Aspiration: turbulence through the open glottis, strongest as the folds open widest.
        const noise = i < To ? rnd() * flow * (bright ? 0.05 : 0.08) : rnd() * 0.004;
        lp += (noise - lp) * 0.6;
        tmp[n] = d * 10 + lp;
      }
      if (n >= sr * target && end === 0) end = n;
      if (end) break;
    }
    const len = end || max;
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    let mean = 0;
    for (let i = 0; i < len; i++) mean += tmp[i] ?? 0;
    mean /= len;
    let peak = 1e-6;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs((tmp[i] ?? 0) - mean));
    for (let i = 0; i < len; i++) out[i] = ((tmp[i] ?? 0) - mean) / peak;
    return buf;
  });
}

function choir(ctx: BaseAudioContext, vca: GainNode, kind: keyof typeof CHOIR_SIZE, midi: number, vel: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vn = clamp(vel / 127, 0.05, 1);
  const f0 = hz(midi);
  const section = sectionFor(midi);
  const vowel: Vowel = (shape?.tech && VOWEL_TECH[shape.tech]) || ORCH_OPTIONS.choirVowel || CHOIR_VOWEL[kind];
  const q = qualityOf(ctx);
  const size = Math.max(2, Math.round(CHOIR_SIZE[kind] * (q === 'high' ? 1 : q === 'medium' ? 0.6 : 0.4)));
  const srcs: AudioScheduledSourceNode[] = [];
  const rel = when + Math.max(0.15, dur);
  // Where the section is coming from: glide from its previous vowel (or a closed 'ooh' onset).
  const memo = lastVowel.get(ctx) ?? new Map<Section, { vowel: Vowel; end: number }>();
  lastVowel.set(ctx, memo);
  const prev = memo.get(section);
  // A fresh entry opens from closed lips: a soft 'm' blooming into the vowel, as a choir really starts.
  const from: Vowel = prev && when - prev.end < 0.35 ? prev.vowel : 'mm';
  memo.set(section, { vowel, end: rel });
  const start = vowelMix(section, from, vowel, from === vowel ? 1 : prev ? 0.35 : 0);
  const target = formantsOf(section, vowel);
  // Two formant banks: half the singers each, slightly different vocal tracts.
  const out = ctx.createGain();
  // Leave room for the human singer: soften the 2–4 kHz presence region and the very top.
  const presence = biquad(ctx, 'peaking', 3000, 0.8, -4);
  const top = biquad(ctx, 'lowpass', 6500, 0.5);
  out.connect(presence).connect(top).connect(vca);
  // Three vocal-tract sizes: singers never share exactly the same mouth.
  const banks = [0.955, 1, 1.045].map((scale) => {
    const input = ctx.createGain();
    for (let k = 0; k < 5; k++) {
      let fr = at(start[0], k) * scale;
      let tf = at(target[0], k) * scale;
      // Sopranos tune F1 to the sung pitch on high notes (it would otherwise sit below the fundamental).
      if (k === 0) {
        fr = Math.max(fr, f0 * 1.08);
        tf = Math.max(tf, f0 * 1.08);
      }
      const bp = biquad(ctx, 'bandpass', fr, fr / at(start[2], k));
      bp.frequency.setTargetAtTime(Math.min(tf, ctx.sampleRate * 0.45), when + 0.03, 0.07);
      bp.Q.setTargetAtTime(tf / at(target[2], k), when, 0.08);
      const gg = ctx.createGain();
      const amp = Math.pow(10, at(start[1], k) / 20) * (k === 0 ? 1 : 1.8);
      gg.gain.setValueAtTime(amp, when);
      gg.gain.setTargetAtTime(Math.pow(10, at(target[1], k) / 20) * (k === 0 ? 1 : 1.8), when, 0.08);
      input.connect(bp).connect(gg).connect(out);
    }
    return input;
  });
  // Breath: a little air through the same vocal tracts, mostly at the onset.
  const br = noiseSource(ctx, when);
  const bg = ctx.createGain();
  bg.gain.setValueAtTime(0, when);
  bg.gain.linearRampToValueAtTime(0.05 * (vowel === 'mm' ? 0.3 : 1), when + 0.08);
  const air = vowel === 'ooh' || vowel === 'mm' ? 0.022 : 0.013; // rounded, closed vowels are breathier
  bg.gain.setTargetAtTime(air, when + 0.08, 0.2);
  bg.gain.setValueAtTime(air, rel);
  bg.gain.setTargetAtTime(0, rel, 0.1);
  br.connect(biquad(ctx, 'highpass', 900, 0.6)).connect(bg);
  for (const b of banks) bg.connect(b);
  srcs.push(br);
  const louder = 1.45 - 0.35 * vn; // spectral tilt: louder singing has more upper harmonics
  for (let s = 0; s < size; s++) {
    const r = (k: number) => vary(shape, s * 17 + k);
    const enter = when + r(1) * 0.16;
    // Each singer loops their own take of the vocal-fold source, transposed to the sung pitch.
    const o = ctx.createBufferSource();
    const take = glottalBuffer(ctx, s % 5, louder < 1.2);
    o.buffer = take;
    o.loop = true;
    o.playbackRate.value = f0 / GLOTTAL_REF;
    // Singers scoop a little into the pitch; an organ pipe never does.
    const cents = (r(3) - 0.5) * (size > 3 ? 12 : 7);
    o.detune.setValueAtTime(cents - 18 - r(10) * 14, enter);
    o.detune.setTargetAtTime(cents, enter, 0.035 + r(11) * 0.03);
    // Vibrato: each singer their own rate and depth, arriving after the note settles.
    const vib = sine(ctx, 4.9 + r(4) * 1.4, enter);
    const vg = ctx.createGain();
    // Choral vibrato is light (a soloist's would be 30–50 cents); small choirs blend straighter still.
    const depth = (8 + r(5) * 12) * (vowel === 'mm' ? 0.5 : 1);
    vg.gain.setValueAtTime(0, enter);
    vg.gain.linearRampToValueAtTime(0, enter + 0.25 + r(6) * 0.2);
    vg.gain.linearRampToValueAtTime(depth, enter + 0.8 + r(7) * 0.4);
    vib.connect(vg).connect(o.detune);
    // Slow pitch drift: real singers wander a few cents.
    const drift = sine(ctx, 0.17 + r(8) * 0.2, enter);
    const dg = ctx.createGain();
    dg.gain.value = 2 + r(9) * 3;
    drift.connect(dg).connect(o.detune);
    const sg = ctx.createGain();
    const lv = (0.8 + r(10) * 0.3) / Math.sqrt(size);
    sg.gain.setValueAtTime(0, enter);
    sg.gain.setTargetAtTime(lv, enter, 0.07 + r(11) * 0.06); // consonant-free swell
    // Staggered breathing on long notes: each singer sneaks a breath at a different moment.
    if (dur > 3.2) {
      const at = enter + dur * (0.35 + r(12) * 0.4);
      sg.gain.setTargetAtTime(lv * 0.08, at, 0.05);
      sg.gain.setTargetAtTime(lv, at + 0.3, 0.1);
    }
    sg.gain.setTargetAtTime(0, rel + r(13) * 0.04, 0.09 + r(14) * 0.05);
    const bank = banks[s % 3];
    if (bank) o.connect(sg).connect(bank);
    o.start(enter, r(15) * take.duration);
    srcs.push(vib, drift, o);
  }
  const g = vca.gain;
  const peak = 0.36 * (0.3 + 0.7 * vn);
  g.setValueAtTime(peak, when);
  // Shared phrase shape: long notes swell gently and settle.
  if (dur > 1.2) {
    g.linearRampToValueAtTime(peak * 1.12, when + dur * 0.4);
    g.linearRampToValueAtTime(peak * 0.95, rel);
  }
  return finish(ctx, vca, srcs, when, rel + 0.6);
}

/* ───────────────────────── Dispatch ───────────────────────── */

export const ORCHESTRA_KINDS: ReadonlySet<string> = new Set<InstrumentKind>([
  'celesta',
  'rhodes',
  'organChapel',
  'organCathedral',
  'organGrand',
  'accordion',
  'accordionBass',
  'harp',
  'nylonGuitar',
  'brushKit',
  'frenchHorn',
  'hornSection',
  'pizzViolin',
  'pizzViola',
  'pizzCello',
  'pizzBass',
  'pizzSection',
  'choirChamber',
  'choirChurch',
  'choirGrand',
]);

/** Most simultaneous notes each instrument keeps; the oldest is released when exceeded. */
const POLYPHONY: Partial<Record<InstrumentKind, number>> = {
  choirChamber: 8,
  choirChurch: 8,
  choirGrand: 6,
  hornSection: 6,
  frenchHorn: 4,
  organChapel: 10,
  organCathedral: 10,
  organGrand: 10,
  harp: 16,
  nylonGuitar: 6,
  pizzSection: 12,
  celesta: 16,
  rhodes: 12,
  accordion: 8,
  accordionBass: 4,
};
const active = new WeakMap<BaseAudioContext, Map<string, VoiceHandle[]>>();

function limit(ctx: BaseAudioContext, kind: InstrumentKind, when: number) {
  const max = POLYPHONY[kind];
  if (!max) return;
  const byKind = active.get(ctx) ?? new Map<string, VoiceHandle[]>();
  active.set(ctx, byKind);
  const list = (byKind.get(kind) ?? []).filter((v) => v.end > when);
  while (list.length >= max) list.shift()?.stop(when, 0.04);
  byKind.set(kind, list);
}

export function orchestraVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  kind: InstrumentKind,
  midi: number,
  velocity: number,
  when: number,
  dur: number,
  shape?: VoiceShape
): VoiceHandle {
  limit(ctx, kind, when);
  const vca = ctx.createGain();
  vca.gain.value = 0;
  vca.connect(dest);
  let h: VoiceHandle;
  switch (kind) {
    case 'celesta':
      h = celesta(ctx, vca, midi, velocity, when, dur, shape);
      break;
    case 'rhodes':
      h = rhodes(ctx, vca, midi, velocity, when, dur, shape);
      break;
    case 'organChapel':
    case 'organCathedral':
    case 'organGrand':
      h = organ(ctx, dest, vca, kind, midi, velocity, when, dur);
      break;
    case 'accordion':
    case 'accordionBass':
      h = accordion(ctx, vca, kind, midi, velocity, when, dur, shape);
      break;
    case 'harp':
      h = harp(ctx, vca, midi, velocity, when, dur, shape);
      break;
    case 'nylonGuitar':
      h = nylon(ctx, vca, midi, velocity, when, dur, shape);
      break;
    case 'brushKit':
      h = brushKit(ctx, vca, midi, velocity, when, dur, shape);
      break;
    case 'frenchHorn':
    case 'hornSection':
      h = horn(ctx, vca, kind, midi, velocity, when, dur, shape);
      break;
    case 'choirChamber':
    case 'choirChurch':
    case 'choirGrand':
      h = choir(ctx, vca, kind, midi, velocity, when, dur, shape);
      break;
    default:
      h = pizzicato(ctx, vca, kind, midi, velocity, when, shape);
  }
  active.get(ctx)?.get(kind)?.push(h);
  return h;
}
