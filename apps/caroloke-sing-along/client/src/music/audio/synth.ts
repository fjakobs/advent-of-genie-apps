/**
 * Synthesized instruments (no samples are bundled; see CAROLOKE.md). Each voice has its own
 * attack, decay and release, velocity response and a final VCA so it can be released with a
 * tiny fade. Works on AudioContext and OfflineAudioContext.
 */
import type { InstrumentKind } from '../arrangement/arrange';

export type VoiceKind = InstrumentKind | 'click';

/**
 * Optional articulation from the performance layer. Every field left undefined keeps the voice's
 * original behaviour exactly (the EXACT performance patch renders bit-identically).
 */
export interface VoiceShape {
  /** Attack time multiplier (guide). */
  attackScale?: number;
  /** Natural decay multiplier (piano). */
  decayScale?: number;
  /** Release time constant in seconds (piano, bass). */
  releaseTime?: number;
  /** Gap left before the written end so the next attack is re-articulated (guide), seconds. */
  breath?: number;
}

export interface VoiceHandle {
  when: number;
  /** Audio time when the voice is silent on its own. */
  end: number;
  /** Release at `at` with a short fade; before start this cancels the voice. */
  stop(at: number, fade?: number): void;
}

interface Bank {
  waves: Map<string, PeriodicWave>;
  noise: AudioBuffer;
}
const banks = new WeakMap<BaseAudioContext, Bank>();

function bank(ctx: BaseAudioContext): Bank {
  let b = banks.get(ctx);
  if (!b) {
    const len = Math.floor(ctx.sampleRate * 1.0);
    const noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 0x2545f491;
    for (let i = 0; i < len; i++) {
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      data[i] = ((seed >>> 0) / 0xffffffff) * 2 - 1;
    }
    b = { waves: new Map(), noise };
    banks.set(ctx, b);
  }
  return b;
}

function wave(ctx: BaseAudioContext, name: string, harmonics: number[]): PeriodicWave {
  const b = bank(ctx);
  let w = b.waves.get(name);
  if (!w) {
    const real = new Float32Array(harmonics.length + 1);
    const imag = new Float32Array(harmonics.length + 1);
    harmonics.forEach((h, i) => (imag[i + 1] = h));
    w = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
    b.waves.set(name, w);
  }
  return w;
}

export const midiToHz = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const velGain = (v: number) => Math.pow(Math.max(1, Math.min(127, v)) / 127, 1.5);

/** A finished voice: sources feed `vca`; `stop` fades the VCA and stops the sources. */
function finish(
  ctx: BaseAudioContext,
  vca: GainNode,
  sources: AudioScheduledSourceNode[],
  when: number,
  end: number
): VoiceHandle {
  for (const s of sources) s.stop(end + 0.02);
  const last = sources[sources.length - 1];
  if (last) last.onended = () => vca.disconnect();
  let stopped = false;
  return {
    when,
    end,
    stop(at: number, fade = 0.012) {
      if (stopped) return;
      stopped = true;
      const t = Math.max(at, ctx.currentTime);
      if (t <= when) {
        vca.gain.cancelScheduledValues(0);
        vca.gain.setValueAtTime(0, ctx.currentTime);
        for (const s of sources) {
          try {
            s.stop(t);
          } catch {
            /* already stopped */
          }
        }
        return;
      }
      const g = vca.gain;
      if ('cancelAndHoldAtTime' in g && typeof g.cancelAndHoldAtTime === 'function') g.cancelAndHoldAtTime(t);
      else {
        g.cancelScheduledValues(t);
      }
      g.linearRampToValueAtTime(0, t + fade);
      for (const s of sources) {
        try {
          s.stop(t + fade + 0.01);
        } catch {
          /* already stopped */
        }
      }
    },
  };
}

/** Per-context random source for noise start offsets. Offline renders seed it so takes repeat exactly. */
const rngs = new WeakMap<BaseAudioContext, () => number>();
export function seedVoices(ctx: BaseAudioContext, seed: number) {
  let s = (seed >>> 0) || 1;
  rngs.set(ctx, () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 0x100000000;
  });
}

function noiseSource(ctx: BaseAudioContext, when: number): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = bank(ctx).noise;
  src.loop = true;
  src.start(when, (rngs.get(ctx) ?? Math.random)() * 0.5);
  return src;
}

export function playVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  kind: VoiceKind,
  midi: number,
  velocity: number,
  when: number,
  dur: number,
  shape?: VoiceShape
): VoiceHandle {
  const v = velGain(velocity);
  const f = midiToHz(midi);
  const vca = ctx.createGain();
  vca.gain.value = 0;
  vca.connect(dest);
  const g = vca.gain;
  switch (kind) {
    case 'piano':
    case 'celesta': {
      const isCel = kind === 'celesta';
      const freq = isCel ? f * 2 : f;
      const o1 = ctx.createOscillator();
      o1.setPeriodicWave(
        isCel ? wave(ctx, 'cel', [1, 0.08, 0.25, 0.02]) : wave(ctx, 'pno', [1, 0.55, 0.3, 0.2, 0.11, 0.07, 0.04, 0.025])
      );
      o1.frequency.value = freq;
      const o2 = ctx.createOscillator();
      o2.setPeriodicWave(wave(ctx, 'pno2', [1, 0.35, 0.12]));
      o2.frequency.value = freq;
      o2.detune.value = 4;
      const o2g = ctx.createGain();
      o2g.gain.value = 0.35;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      const bright = 1800 + 5200 * v;
      lp.frequency.setValueAtTime(bright, when);
      lp.frequency.exponentialRampToValueAtTime(Math.max(600, bright * 0.25), when + 0.9);
      o1.connect(lp);
      o2.connect(o2g).connect(lp);
      lp.connect(vca);
      const peak = 0.32 * v * (midi > 72 ? 0.85 : 1);
      const hold = Math.max(0.05, dur);
      const decayT = (isCel ? 0.35 : 0.55 + Math.max(0, 72 - midi) * 0.02) * (shape?.decayScale ?? 1);
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.004);
      g.setTargetAtTime(peak * 0.35, when + 0.004, decayT * 0.4);
      g.setTargetAtTime(peak * 0.08, when + 0.25, decayT * 3);
      const rel = when + hold;
      const relT = isCel ? 0.12 : (shape?.releaseTime ?? 0.07);
      g.setTargetAtTime(0, rel, relT);
      const end = rel + Math.max(0.5, relT * 6);
      o1.start(when);
      o2.start(when);
      // Hammer: tiny noise tick.
      const n = noiseSource(ctx, when);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(8000, freq * 4);
      bp.Q.value = 1.2;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.06 * v, when);
      ng.gain.exponentialRampToValueAtTime(0.0001, when + 0.025);
      n.connect(bp).connect(ng).connect(vca);
      return finish(ctx, vca, [n, o2, o1], when, end);
    }
    case 'bass': {
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave(ctx, 'bass', [1, 0.5, 0.22, 0.1, 0.04]));
      o.frequency.value = f;
      const sub = ctx.createOscillator();
      sub.type = 'sine';
      sub.frequency.value = f;
      const sg = ctx.createGain();
      sg.gain.value = 0.5;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(500 + 900 * v, when);
      lp.frequency.exponentialRampToValueAtTime(320, when + 0.35);
      o.connect(lp);
      sub.connect(sg).connect(lp);
      lp.connect(vca);
      const peak = 0.5 * v;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.008);
      g.setTargetAtTime(peak * 0.5, when + 0.008, 0.18);
      const rel = when + Math.max(0.06, dur);
      const relT = shape?.releaseTime ?? 0.045;
      g.setTargetAtTime(0, rel, relT);
      o.start(when);
      sub.start(when);
      return finish(ctx, vca, [sub, o], when, rel + Math.max(0.3, relT * 6));
    }
    case 'cello': {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.2;
      const lfoG = ctx.createGain();
      lfoG.gain.setValueAtTime(0, when);
      lfoG.gain.linearRampToValueAtTime(f * 0.004, when + 0.35);
      lfo.connect(lfoG).connect(o.frequency);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 900 + 600 * v;
      lp.Q.value = 0.7;
      o.connect(lp).connect(vca);
      const peak = 0.26 * v;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.07);
      const rel = when + Math.max(0.1, dur);
      g.setValueAtTime(peak, rel);
      g.setTargetAtTime(0, rel, 0.08);
      o.start(when);
      lfo.start(when);
      return finish(ctx, vca, [lfo, o], when, rel + 0.5);
    }
    case 'glockenspiel':
    case 'tubularBells': {
      const bells = kind === 'tubularBells';
      const partials = bells
        ? [
            [1, 1, 1.6],
            [2.0, 0.5, 1.1],
            [3.0, 0.3, 0.8],
            [4.2, 0.2, 0.5],
          ]
        : [
            [1, 1, 0.9],
            [2.76, 0.35, 0.35],
            [5.4, 0.16, 0.15],
          ];
      const freq = bells ? f : f;
      const sources: OscillatorNode[] = [];
      const peak = (bells ? 0.16 : 0.2) * v;
      g.setValueAtTime(peak, when);
      for (const [ratio, amp, decay] of partials) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = freq * (ratio ?? 1);
        const pg = ctx.createGain();
        pg.gain.setValueAtTime(0, when);
        pg.gain.linearRampToValueAtTime(amp ?? 0, when + 0.002);
        pg.gain.setTargetAtTime(0, when + 0.002, (decay ?? 0.5) / 3);
        o.connect(pg).connect(vca);
        o.start(when);
        sources.push(o);
      }
      const end = when + (bells ? 2.4 : 1.4);
      return finish(ctx, vca, sources, when, end);
    }
    case 'guideFlute': {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const o2 = ctx.createOscillator();
      o2.type = 'triangle';
      o2.frequency.value = f;
      const o2g = ctx.createGain();
      o2g.gain.value = 0.22;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5;
      const lfoG = ctx.createGain();
      lfoG.gain.setValueAtTime(0, when);
      lfoG.gain.linearRampToValueAtTime(0, when + 0.22);
      lfoG.gain.linearRampToValueAtTime(f * 0.0035, when + 0.5);
      lfo.connect(lfoG);
      lfoG.connect(o.frequency);
      lfoG.connect(o2.frequency);
      o.connect(vca);
      o2.connect(o2g).connect(vca);
      const breath = noiseSource(ctx, when);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = Math.min(9000, f * 2);
      bp.Q.value = 2.5;
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0, when);
      bg.gain.linearRampToValueAtTime(0.05, when + 0.02);
      bg.gain.setTargetAtTime(0.012, when + 0.03, 0.08);
      breath.connect(bp).connect(bg).connect(vca);
      const peak = 0.3 * (0.6 + 0.4 * v);
      g.setValueAtTime(0, when);
      const attack = 0.035 * (shape?.attackScale ?? 1);
      g.linearRampToValueAtTime(peak, when + attack);
      g.setTargetAtTime(peak * 0.82, when + attack, 0.12);
      // Small breath before the next note so repeated pitches are re-articulated for singers.
      const rel = when + Math.max(0.08, dur - (shape?.breath ?? 0.05));
      g.setTargetAtTime(0, rel, 0.02);
      o.start(when);
      o2.start(when);
      lfo.start(when);
      return finish(ctx, vca, [breath, lfo, o2, o], when, rel + 0.2);
    }
    case 'musicBox': {
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave(ctx, 'mbox', [1, 0.02, 0.12, 0.0, 0.05]));
      o.frequency.value = f * 2;
      const peak = 0.28 * (0.6 + 0.4 * v);
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.003);
      g.setTargetAtTime(peak * 0.45, when + 0.003, 0.25);
      const rel = when + Math.max(0.08, dur);
      g.setTargetAtTime(0, rel, 0.08);
      o.start(when);
      return finish(ctx, vca, [o], when, rel + 0.4);
    }
    case 'frameDrum': {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(115, when);
      o.frequency.exponentialRampToValueAtTime(62, when + 0.14);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.8, when);
      og.gain.setTargetAtTime(0, when + 0.01, 0.09);
      o.connect(og).connect(vca);
      const n = noiseSource(ctx, when);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 850;
      bp.Q.value = 0.8;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.35, when);
      ng.gain.exponentialRampToValueAtTime(0.0005, when + 0.06);
      n.connect(bp).connect(ng).connect(vca);
      g.setValueAtTime(0.55 * v, when);
      o.start(when);
      return finish(ctx, vca, [n, o], when, when + 0.5);
    }
    case 'sleighBells': {
      const n = noiseSource(ctx, when);
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = 8200;
      hp.Q.value = 1.5;
      n.connect(hp).connect(vca);
      const peak = 0.3 * v;
      g.setValueAtTime(0, when);
      for (let k = 0; k < 4; k++) {
        const t = when + k * 0.018;
        g.linearRampToValueAtTime(peak * (1 - k * 0.2), t + 0.002);
        g.setTargetAtTime(peak * 0.05, t + 0.003, 0.012);
      }
      g.setTargetAtTime(0, when + 0.09, 0.03);
      return finish(ctx, vca, [n], when, when + 0.35);
    }
    case 'organ': {
      // Drawbar-style organ: stable sine partials, quick key click, held while the key is down.
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave(ctx, 'organ', [1, 0.7, 0.45, 0.3, 0, 0.2, 0, 0.12]));
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600 + 1800 * v;
      o.connect(lp).connect(vca);
      const peak = 0.16 * v;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.008);
      const rel = when + Math.max(0.04, dur);
      g.setValueAtTime(peak, rel);
      g.setTargetAtTime(0, rel, 0.02);
      o.start(when);
      return finish(ctx, vca, [o], when, rel + 0.15);
    }
    case 'guitar': {
      // Plucked string: bright attack, fast decay; short durations give damped "skank" chops.
      const o = ctx.createOscillator();
      o.setPeriodicWave(wave(ctx, 'gtr', [1, 0.8, 0.55, 0.42, 0.3, 0.2, 0.12, 0.08, 0.05]));
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(3200 + 2400 * v, when);
      lp.frequency.exponentialRampToValueAtTime(700, when + 0.4);
      o.connect(lp).connect(vca);
      const peak = 0.22 * v;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.003);
      g.setTargetAtTime(peak * 0.2, when + 0.004, 0.18);
      const rel = when + Math.max(0.04, dur);
      g.setTargetAtTime(0, rel, 0.03);
      o.start(when);
      return finish(ctx, vca, [o], when, rel + 0.25);
    }
    case 'strings': {
      // Small string section: two detuned saws, slow bow attack, gentle vibrato.
      const o1 = ctx.createOscillator();
      o1.type = 'sawtooth';
      o1.frequency.value = f;
      o1.detune.value = -6;
      const o2 = ctx.createOscillator();
      o2.type = 'sawtooth';
      o2.frequency.value = f;
      o2.detune.value = 7;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 5.4;
      const lfoG = ctx.createGain();
      lfoG.gain.setValueAtTime(0, when);
      lfoG.gain.linearRampToValueAtTime(f * 0.003, when + 0.4);
      lfo.connect(lfoG).connect(o1.frequency);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400 + 1200 * v;
      o1.connect(lp);
      o2.connect(lp);
      lp.connect(vca);
      const peak = 0.11 * v;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.16);
      const rel = when + Math.max(0.12, dur);
      g.setValueAtTime(peak, rel);
      g.setTargetAtTime(0, rel, 0.14);
      o1.start(when);
      o2.start(when);
      lfo.start(when);
      return finish(ctx, vca, [lfo, o2, o1], when, rel + 0.7);
    }
    case 'kit':
      return drumKit(ctx, vca, midi, v, when);
    case 'click': {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = midi === 1 ? 2100 : 1500;
      o.connect(vca);
      const peak = 0.32 * v;
      g.setValueAtTime(0, when);
      g.linearRampToValueAtTime(peak, when + 0.001);
      g.setTargetAtTime(0, when + 0.002, 0.018);
      o.start(when);
      return finish(ctx, vca, [o], when, when + 0.15);
    }
  }
}

/** Drum kit keyed General-MIDI-style (kick 36, rim 37, snare 38, clap 39, surdo 41/45, hat 42, shaker 70, tamborim 76). */
function drumKit(ctx: BaseAudioContext, vca: GainNode, key: number, v: number, when: number): VoiceHandle {
  const g = vca.gain;
  const tone = (from: number, to: number, decay: number, level: number) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(from, when);
    o.frequency.exponentialRampToValueAtTime(to, when + decay * 0.6);
    const og = ctx.createGain();
    og.gain.setValueAtTime(level, when);
    og.gain.setTargetAtTime(0, when + 0.005, decay * 0.35);
    o.connect(og).connect(vca);
    o.start(when);
    return o;
  };
  const noise = (type: BiquadFilterType, freq: number, q: number, decay: number, level: number) => {
    const n = noiseSource(ctx, when);
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(level, when);
    ng.gain.exponentialRampToValueAtTime(0.0005, when + decay);
    n.connect(f).connect(ng).connect(vca);
    return n;
  };
  g.setValueAtTime(0.6 * v, when);
  switch (key) {
    case 36:
      return finish(ctx, vca, [tone(140, 48, 0.22, 1)], when, when + 0.4);
    case 37:
      return finish(ctx, vca, [noise('bandpass', 1900, 4, 0.04, 0.6), tone(820, 760, 0.04, 0.35)], when, when + 0.15);
    case 38:
      return finish(ctx, vca, [tone(220, 160, 0.1, 0.45), noise('highpass', 1800, 0.7, 0.16, 0.55)], when, when + 0.3);
    case 39:
      return finish(ctx, vca, [noise('bandpass', 1300, 1.2, 0.09, 0.7)], when, when + 0.2);
    case 41:
      return finish(ctx, vca, [tone(78, 58, 0.45, 1)], when, when + 0.6);
    case 45:
      return finish(ctx, vca, [tone(118, 96, 0.12, 0.8), noise('bandpass', 600, 1, 0.04, 0.2)], when, when + 0.25);
    case 42:
      return finish(ctx, vca, [noise('highpass', 7600, 0.8, 0.045, 0.35)], when, when + 0.1);
    case 70:
      return finish(ctx, vca, [noise('bandpass', 6200, 1.6, 0.06, 0.3)], when, when + 0.12);
    case 76:
      return finish(ctx, vca, [tone(1250, 1180, 0.06, 0.4), noise('bandpass', 5200, 3, 0.05, 0.25)], when, when + 0.12);
    default:
      return finish(ctx, vca, [noise('bandpass', 1200, 1, 0.08, 0.4)], when, when + 0.15);
  }
}

/** Master chain: per-seat buses → dry + small room → gentle compressor → output. */
export interface MasterChain {
  input: GainNode;
  output: GainNode;
  /** Room send level (absent without reverb). */
  wet: GainNode | null;
}

export function buildMaster(ctx: BaseAudioContext, reverb = true, wetLevel = 0.16): MasterChain {
  const input = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10;
  comp.knee.value = 8;
  comp.ratio.value = 3;
  comp.attack.value = 0.004;
  comp.release.value = 0.2;
  const output = ctx.createGain();
  output.gain.value = 0.8;
  input.connect(comp);
  let wetNode: GainNode | null = null;
  if (reverb) {
    const conv = ctx.createConvolver();
    conv.buffer = roomImpulse(ctx, 1.6);
    const wet = ctx.createGain();
    wet.gain.value = wetLevel;
    input.connect(conv).connect(wet).connect(comp);
    wetNode = wet;
  }
  comp.connect(output).connect(ctx.destination);
  return { input, output, wet: wetNode };
}

function roomImpulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  let seed = 12345;
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const r = (seed / 0x7fffffff) * 2 - 1;
      const t = i / ctx.sampleRate;
      d[i] = r * Math.exp(-t * 3.2) * (t < 0.01 ? t / 0.01 : 1) * 0.5;
    }
  }
  return buf;
}
