/**
 * Live-band voices for the style arrangements, synthesized like the rest of synth.ts (no samples):
 *
 * - glassPluck: two-operator FM, the modulation index falls within ~60 ms (glassy attack, sine tail)
 * - sawPad: three detuned band-limited saws plus a sub saw, panned wide, through a resonant
 *   low-pass; the 'open' technique sweeps the filter across the note (pre-chorus lift)
 * - danceBass: sine sub plus a square layer through an enveloped resonant low-pass
 * - mutedGuitar / cleanGuitar / cavaquinho / cello pizz / string pizz: a Karplus-Strong string
 *   (delay line + loss filter + all-pass fractional delay, so every pitch is in tune), computed once
 *   per pitch into a buffer with a seeded excitation; 'mute', 'up', 'down' change damping, brightness
 * - steelpan: bank of damped partials (1, 2, 3 and an inharmonic 5.02) with a mallet thump; 'roll'
 *   re-strikes the same note at ~14 Hz
 * - violins / violas: three players each with its own detune, timing offset and vibrato (a section),
 *   a bow-noise burst, a body filter, and articulations arco, slur, spicc, pizz
 * - bandDrum: snap, open hat, riser, pandeiro (heel, slap, jingle), ganzá, agogô, congas, cowbell
 */
import { cachedBuffer, finish, noiseSource, wave, type VoiceHandle, type VoiceShape } from './synth';
import type { InstrumentKind } from '../arrangement/arrange';

/** Kit keys this file plays; the rest stay in synth.ts's drumKit. */
export const BAND_KEYS = new Set([32, 46, 52, 54, 55, 56, 58, 62, 63, 64, 67, 68, 82]);

/** Per-note deterministic variation (0…1) from the note's seed and a salt. */
function vary(shape: VoiceShape | undefined, salt: number): number {
  let h = ((shape?.seed ?? 0x9e3779b9) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  return (h >>> 0) / 0x100000000;
}

interface StringModel {
  /** Seconds to fall 60 dB (sets the loop gain for every pitch alike). */
  t60: number;
  /** Excitation low-pass, 0…1 (1 = bright pick). */
  bright: number;
  /** Pluck position as a fraction of the string (comb on the excitation). */
  pick: number;
  seconds: number;
}

/** Karplus-Strong with an all-pass fractional delay, computed into a buffer (cached per pitch). */
function stringBuffer(ctx: BaseAudioContext, key: string, f: number, m: StringModel): AudioBuffer {
  return cachedBuffer(ctx, key, () => {
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * m.seconds));
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    const N = sr / f;
    const L = Math.max(2, Math.floor(N - 0.5));
    const frac = Math.max(0, N - 0.5 - L);
    const C = (1 - frac) / (1 + frac);
    const rho = Math.pow(0.001, 1 / Math.max(1, f * m.t60));
    // Seeded excitation (same pitch and model → same pluck), low-passed and pick-combed.
    let s = 0x1234567 ^ Math.round(f * 1000);
    const rnd = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return ((s >>> 0) / 0xffffffff) * 2 - 1;
    };
    const ring = new Float32Array(L);
    let lp = 0;
    for (let i = 0; i < L; i++) {
      lp += m.bright * (rnd() - lp);
      ring[i] = lp;
    }
    const P = Math.max(1, Math.floor(L * m.pick));
    const raw = Float32Array.from(ring);
    let mean = 0;
    for (let i = 0; i < L; i++) {
      ring[i] = (raw[i] ?? 0) - (i >= P ? (raw[i - P] ?? 0) : 0);
      mean += ring[i] ?? 0;
    }
    mean /= L;
    for (let i = 0; i < L; i++) ring[i] = (ring[i] ?? 0) - mean;
    let idx = 0;
    let prev = 0;
    let apX = 0;
    let apY = 0;
    let peak = 1e-6;
    for (let n = 0; n < len; n++) {
      const d = ring[idx] ?? 0;
      const loss = rho * 0.5 * (d + prev); // two-point average: half a sample of delay
      prev = d;
      const y = C * loss + apX - C * apY; // all-pass: the remaining fraction of a sample
      apX = loss;
      apY = y;
      ring[idx] = y;
      out[n] = d;
      peak = Math.max(peak, Math.abs(d));
      idx = (idx + 1) % L;
    }
    for (let n = 0; n < len; n++) out[n] = (out[n] ?? 0) / peak;
    return buf;
  });
}

function filter(ctx: BaseAudioContext, type: BiquadFilterType, freq: number, q = 0.7, gain = 0): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = type;
  b.frequency.value = freq;
  b.Q.value = q;
  b.gain.value = gain;
  return b;
}

function panner(ctx: BaseAudioContext, dest: AudioNode, pan: number): StereoPannerNode {
  const p = ctx.createStereoPanner();
  p.pan.value = Math.max(-1, Math.min(1, pan));
  p.connect(dest);
  return p;
}

function pluck(
  ctx: BaseAudioContext,
  vca: GainNode,
  kind: string,
  midi: number,
  f: number,
  v: number,
  when: number,
  dur: number,
  shape: VoiceShape | undefined
): VoiceHandle {
  const tech = shape?.tech ?? '';
  const g = vca.gain;
  let model: StringModel;
  let chain: AudioNode;
  let peak: number;
  let relT = 0.05;
  const pan = (vary(shape, 7) - 0.5) * 0.3;
  switch (kind) {
    case 'mutedGuitar':
      // Palm-muted single notes: short loop decay, dark pick, tight low-pass.
      model = { t60: 0.16, bright: 0.3, pick: 0.18, seconds: 0.4 };
      chain = filter(ctx, 'lowpass', 1500 + 700 * v, 1.1);
      peak = 0.34 * v;
      relT = 0.02;
      break;
    case 'cavaquinho':
      // Small steel-strung guitar: bright, short sustain, little low end.
      model = { t60: tech === 'mute' ? 0.12 : 0.75, bright: 0.85, pick: 0.12, seconds: tech === 'mute' ? 0.35 : 1.0 };
      chain = filter(ctx, 'highpass', 320, 0.7);
      peak = 0.24 * v;
      relT = 0.03;
      break;
    case 'cello':
      model = { t60: 0.9, bright: 0.3, pick: 0.25, seconds: 1.4 };
      chain = filter(ctx, 'lowpass', 900, 0.8);
      peak = 0.5 * v;
      relT = 0.12;
      break;
    case 'violins':
    case 'violas':
      model = { t60: 0.55, bright: 0.45, pick: 0.2, seconds: 0.9 };
      chain = filter(ctx, 'lowpass', kind === 'violins' ? 3000 : 2200, 0.8);
      peak = 0.26 * v;
      relT = 0.1;
      break;
    default: {
      // Clean electric guitar: upstrokes are thinner and brighter, mutes are chops.
      const up = tech === 'up';
      const mute = tech === 'mute';
      model = { t60: mute ? 0.09 : 1.6, bright: up ? 0.7 : 0.5, pick: up ? 0.1 : 0.16, seconds: mute ? 0.3 : 1.8 };
      const body = filter(ctx, 'peaking', 2400, 1.2, 3);
      body.connect(filter(ctx, 'highpass', up ? 260 : 140, 0.7)).connect(panner(ctx, vca, pan));
      chain = body;
      peak = (up ? 0.24 : 0.28) * v;
      relT = mute ? 0.015 : 0.05;
      break;
    }
  }
  if (kind !== 'cleanGuitar' && kind !== 'guitar') chain.connect(panner(ctx, vca, pan));
  const src = ctx.createBufferSource();
  src.buffer = stringBuffer(ctx, `ks:${kind}:${tech}:${midi}`, f, model);
  src.connect(chain);
  g.setValueAtTime(peak, when);
  const rel = when + Math.max(0.03, dur);
  g.setTargetAtTime(0, rel, relT);
  src.start(when);
  const end = Math.min(when + model.seconds, rel + relT * 6);
  return finish(ctx, vca, [src], when, end);
}

export function bandVoice(
  ctx: BaseAudioContext,
  vca: GainNode,
  kind: InstrumentKind,
  midi: number,
  f: number,
  v: number,
  when: number,
  dur: number,
  shape: VoiceShape | undefined
): VoiceHandle {
  const g = vca.gain;
  const tech = shape?.tech ?? '';
  switch (kind) {
    case 'glassPluck': {
      const car = ctx.createOscillator();
      car.type = 'sine';
      car.frequency.value = f;
      const mod = ctx.createOscillator();
      mod.type = 'sine';
      mod.frequency.value = f * 2;
      const idx = ctx.createGain();
      idx.gain.setValueAtTime(f * (1.4 + 2 * v), when);
      idx.gain.setTargetAtTime(f * 0.12, when, 0.06);
      mod.connect(idx).connect(car.frequency);
      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      shimmer.frequency.value = f * 4.2;
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.12, when);
      sg.gain.setTargetAtTime(0, when, 0.1);
      const out = panner(ctx, vca, (vary(shape, 3) - 0.5) * 0.6);
      car.connect(out);
      shimmer.connect(sg).connect(out);
      const peak = 0.2 * v;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.0015);
      g.setTargetAtTime(0, when + 0.002, 0.3);
      const rel = when + Math.max(0.05, dur);
      g.setTargetAtTime(0, rel, 0.06);
      const end = Math.min(when + 1.6, rel + 0.4);
      car.start(when);
      mod.start(when);
      shimmer.start(when);
      return finish(ctx, vca, [shimmer, mod, car], when, end);
    }
    case 'sawPad': {
      const open = tech === 'open';
      const lp = filter(ctx, 'lowpass', 1200 + 1800 * v, 1.6);
      if (open) {
        lp.frequency.setValueAtTime(420, when);
        lp.frequency.exponentialRampToValueAtTime(5200, when + Math.max(0.2, dur));
      }
      lp.connect(vca);
      const oscs: OscillatorNode[] = [];
      const voices: [number, number, number][] = [
        [-14, -0.6, 0.075],
        [0, 0, 0.075],
        [14, 0.6, 0.075],
        [-1200, 0, 0.04],
      ];
      voices.forEach(([cents, pan, level], i) => {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = cents + (vary(shape, i) - 0.5) * 4;
        const og = ctx.createGain();
        og.gain.value = level;
        o.connect(og).connect(panner(ctx, lp, pan));
        o.start(when);
        oscs.push(o);
      });
      const peak = v * (open ? 0.9 : 1);
      const att = open ? 0.08 : 0.012;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + att);
      g.setTargetAtTime(peak * 0.78, when + att, 0.15);
      const rel = when + Math.max(0.05, dur);
      g.setTargetAtTime(0, rel, 0.05);
      return finish(ctx, vca, oscs, when, rel + 0.35);
    }
    case 'danceBass': {
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = f;
      const sq = ctx.createOscillator();
      sq.setPeriodicWave(wave(ctx, 'dbass', [1, 0, 0.33, 0, 0.2, 0, 0.14, 0, 0.11]));
      sq.frequency.value = f;
      const lp = filter(ctx, 'lowpass', 300 + 1400 * v, 4);
      lp.frequency.setValueAtTime(300 + 1400 * v, when);
      lp.frequency.setTargetAtTime(Math.max(160, f * 2), when + 0.005, 0.07);
      const sqg = ctx.createGain();
      sqg.gain.value = 0.3;
      sq.connect(sqg).connect(lp).connect(vca);
      const subg = ctx.createGain();
      subg.gain.value = 0.7;
      sub.connect(subg).connect(vca);
      const peak = 0.5 * v;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.003);
      g.setTargetAtTime(peak * 0.75, when + 0.004, 0.2);
      const rel = when + Math.max(0.05, dur);
      g.setTargetAtTime(0, rel, 0.025);
      sub.start(when);
      sq.start(when);
      return finish(ctx, vca, [sq, sub], when, rel + 0.2);
    }
    case 'steelpan': {
      const partials: [number, number, number][] = [
        [1, 1, 1.3],
        [2, 0.6, 0.9],
        [3, 0.3, 0.45],
        [5.02, 0.08, 0.18],
      ];
      const out = panner(ctx, vca, 0.15);
      const rel = when + Math.max(0.08, dur);
      const roll = tech === 'roll' && dur > 0.2;
      const strikes: [number, number][] = [];
      if (roll) {
        const step = 1 / 14;
        for (let t = when, k = 0; t < rel - 0.02; t += step, k++) strikes.push([t, k === 0 ? 1 : 0.55 + 0.25 * vary(shape, k)]);
      } else strikes.push([when, 1]);
      const oscs: AudioScheduledSourceNode[] = [];
      for (const [ratio, amp, decay] of partials) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = f * ratio;
        const pg = ctx.createGain();
        pg.gain.setValueAtTime(0, when);
        for (const [t, a] of strikes) {
          pg.gain.setTargetAtTime(amp * a, t, 0.0015);
          pg.gain.setTargetAtTime(0, t + 0.006, decay * 0.4);
        }
        o.connect(pg).connect(out);
        o.start(when);
        oscs.push(o);
      }
      // Mallet thump on the first strike.
      const n = noiseSource(ctx, when);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.25, when);
      ng.gain.exponentialRampToValueAtTime(0.001, when + 0.018);
      n.connect(filter(ctx, 'bandpass', Math.min(6000, f * 2), 2)).connect(ng).connect(out);
      oscs.unshift(n);
      g.setValueAtTime(0.24 * v, when);
      g.setTargetAtTime(0, rel, 0.18);
      return finish(ctx, vca, oscs, when, rel + 1.1);
    }
    case 'violins':
    case 'violas': {
      if (tech === 'pizz') return pluck(ctx, vca, kind, midi, f, v, when, dur, shape);
      const violins = kind === 'violins';
      const spicc = tech === 'spicc';
      const att = spicc ? 0.006 : tech === 'slur' ? 0.035 : violins ? 0.09 : 0.07;
      const body = filter(ctx, 'lowpass', violins ? 5200 : 3400, 0.7);
      const formant = filter(ctx, 'peaking', violins ? 2800 : 1600, 1, 4);
      const hp = filter(ctx, 'highpass', violins ? 200 : 120, 0.7);
      formant.connect(body).connect(hp).connect(vca);
      const srcs: AudioScheduledSourceNode[] = [];
      for (let p = 0; p < 3; p++) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = (vary(shape, 10 + p) - 0.5) * 14;
        const off = spicc ? 0 : vary(shape, 20 + p) * 0.012;
        const lfo = ctx.createOscillator();
        lfo.frequency.value = 5.2 + vary(shape, 30 + p) * 0.8;
        const depth = ctx.createGain();
        depth.gain.setValueAtTime(0, when);
        depth.gain.linearRampToValueAtTime(spicc ? 0 : f * 0.0035, when + 0.25);
        lfo.connect(depth).connect(o.frequency);
        const pg = ctx.createGain();
        pg.gain.value = 0;
        pg.gain.setValueAtTime(0, when + off);
        pg.gain.linearRampToValueAtTime(0.06, when + off + att);
        o.connect(pg).connect(panner(ctx, formant, (p - 1) * 0.35));
        o.start(when);
        lfo.start(when);
        srcs.push(lfo, o);
      }
      // Bow noise at the start of each bow stroke (not on slurred notes).
      if (tech !== 'slur') {
        const n = noiseSource(ctx, when);
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.05, when);
        ng.gain.exponentialRampToValueAtTime(0.001, when + (spicc ? 0.04 : 0.09));
        n.connect(filter(ctx, 'bandpass', violins ? 3600 : 2600, 0.8)).connect(ng).connect(vca);
        srcs.unshift(n);
      }
      const peak = v;
      g.setValueAtTime(peak, when);
      if (spicc) {
        g.setTargetAtTime(0, when + 0.03, 0.05);
        return finish(ctx, vca, srcs, when, when + Math.min(0.4, Math.max(0.15, dur + 0.1)));
      }
      const rel = when + Math.max(0.1, dur);
      g.setValueAtTime(peak, rel);
      g.setTargetAtTime(0, rel, 0.1);
      return finish(ctx, vca, srcs, when, rel + 0.6);
    }
    case 'cello':
    case 'mutedGuitar':
    case 'cleanGuitar':
    case 'cavaquinho':
    default:
      return pluck(ctx, vca, kind, midi, f, v, when, dur, shape);
  }
}

/** Hand percussion and the K-pop kit's extra tones. */
export function bandDrum(
  ctx: BaseAudioContext,
  vca: GainNode,
  key: number,
  v: number,
  when: number,
  dur: number,
  shape: VoiceShape | undefined
): VoiceHandle {
  const g = vca.gain;
  const tech = shape?.tech ?? '';
  const PAN: Record<number, number> = { 62: -0.35, 63: -0.35, 64: -0.25, 56: 0.4, 67: 0.3, 68: 0.3, 82: 0.45, 54: -0.2, 55: -0.2, 58: -0.2 };
  const out = panner(ctx, vca, PAN[key] ?? 0);
  const tone = (from: number, to: number, decay: number, level: number, type: OscillatorType = 'sine') => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(to, when + Math.max(0.01, decay * 0.6));
    const og = ctx.createGain();
    og.gain.setValueAtTime(level, when);
    og.gain.setTargetAtTime(0, when + 0.004, decay * 0.35);
    o.connect(og).connect(out);
    o.start(when);
    return o;
  };
  const noise = (type: BiquadFilterType, freq: number, q: number, decay: number, level: number, attack = 0) => {
    const n = noiseSource(ctx, when);
    const ng = ctx.createGain();
    if (attack > 0) {
      ng.gain.setValueAtTime(0.0005, when);
      ng.gain.exponentialRampToValueAtTime(level, when + attack);
    } else ng.gain.setValueAtTime(level, when);
    ng.gain.exponentialRampToValueAtTime(0.0005, when + attack + decay);
    n.connect(filter(ctx, type, freq, q)).connect(ng).connect(out);
    return n;
  };
  g.setValueAtTime(0.6 * v, when);
  const muted = tech === 'mute' || tech === 'damp';
  switch (key) {
    case 32: // finger snap: two tight bursts
      return finish(ctx, vca, [noise('bandpass', 2600, 3, 0.03, 0.8), tone(1900, 1700, 0.02, 0.15)], when, when + 0.1);
    case 46: {
      const len = Math.min(0.5, Math.max(0.14, dur));
      return finish(ctx, vca, [noise('highpass', 6800, 0.8, len, 0.32)], when, when + len + 0.05);
    }
    case 52: {
      // Riser: band-passed noise sweeping up into the next downbeat.
      const n = noiseSource(ctx, when);
      const bp = filter(ctx, 'bandpass', 500, 2.5);
      const len = Math.max(0.2, dur);
      bp.frequency.setValueAtTime(500, when);
      bp.frequency.exponentialRampToValueAtTime(7000, when + len);
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.001, when);
      ng.gain.exponentialRampToValueAtTime(0.4, when + len * 0.95);
      ng.gain.linearRampToValueAtTime(0, when + len);
      n.connect(bp).connect(ng).connect(out);
      return finish(ctx, vca, [n], when, when + len + 0.02);
    }
    case 54: // pandeiro jingles (platinelas)
      return finish(ctx, vca, [noise('bandpass', 7400, 2.2, 0.09, 0.4), noise('bandpass', 9800, 3, 0.06, 0.25)], when, when + 0.15);
    case 55: // pandeiro slap
      return finish(ctx, vca, [tone(320, 260, 0.05, 0.5), noise('bandpass', 1800, 1.4, 0.05, 0.45), noise('bandpass', 7400, 2.2, 0.07, 0.25)], when, when + 0.15);
    case 58: // pandeiro heel (bass tone)
      return finish(ctx, vca, [tone(110, 75, 0.14, 0.9), noise('bandpass', 7400, 2.2, 0.05, 0.12)], when, when + 0.25);
    case 56: {
      // Cowbell: two square partials through a band-pass.
      const bp = filter(ctx, 'bandpass', 1000, 1.4);
      bp.connect(out);
      const mk = (fq: number) => {
        const o = ctx.createOscillator();
        o.type = 'square';
        o.frequency.value = fq;
        const og = ctx.createGain();
        og.gain.setValueAtTime(0.25, when);
        og.gain.setTargetAtTime(0, when + 0.004, muted ? 0.03 : 0.09);
        o.connect(og).connect(bp);
        o.start(when);
        return o;
      };
      return finish(ctx, vca, [mk(545), mk(815)], when, when + 0.4);
    }
    case 62: // conga high (open tone)
      return finish(ctx, vca, [tone(340, 318, muted ? 0.06 : 0.2, 0.8)], when, when + 0.3);
    case 64: // conga low
      return finish(ctx, vca, [tone(230, 212, muted ? 0.08 : 0.28, 0.85)], when, when + 0.4);
    case 63: // conga slap
      return finish(ctx, vca, [tone(380, 340, 0.05, 0.5), noise('bandpass', 1500, 1.2, 0.045, 0.55)], when, when + 0.12);
    case 67:
    case 68: {
      const fq = key === 67 ? 920 : 690;
      return finish(ctx, vca, [tone(fq, fq * 0.99, 0.32, 0.4), tone(fq * 2.4, fq * 2.38, 0.18, 0.18)], when, when + 0.4);
    }
    case 82: // ganzá: short swish with a soft attack
      return finish(ctx, vca, [noise('bandpass', 5200, 1.1, 0.05, 0.36, 0.006)], when, when + 0.1);
    default:
      return finish(ctx, vca, [noise('bandpass', 1200, 1, 0.08, 0.4)], when, when + 0.15);
  }
}
