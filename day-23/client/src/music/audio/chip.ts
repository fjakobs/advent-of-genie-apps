/**
 * 8-bit Christmas: voices modelled on the classic console sound chips.
 *
 * - Pulse channels at 12.5 %, 25 % and 50 % duty, with 16-step volume envelopes that move on the
 *   60 Hz frame clock, delayed vibrato and the composer's "echo" trick (a quieter repeat a few
 *   frames later).
 * - A 32-step, 4-bit triangle bass: no volume control, just on or off, as on the real chip.
 * - A wave-channel flute: a 32-sample 4-bit wavetable with only four volume levels.
 * - A noise-channel kit driven by a 15-bit LFSR in its long (hiss) and short (metallic) modes,
 *   with a triangle-drop kick and Christmas jingle bells.
 *
 * Every voice goes through one shared output stage per destination that copies the console's
 * output filters (high-pass ~90 Hz, low-pass ~12 kHz), so a chip arrangement sits together.
 */
import type { InstrumentKind } from '../arrangement/arrange';
import { cachedBuffer, finish, type VoiceHandle, type VoiceShape } from './synth';

export const CHIP_KINDS: ReadonlySet<string> = new Set<InstrumentKind>([
  'chipLead',
  'chipSquare',
  'chipArp',
  'chipChime',
  'chipBass',
  'chipFlute',
  'chipDrums',
]);

const FRAME = 1 / 60;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

function vary(shape: VoiceShape | undefined, salt: number): number {
  let h = ((shape?.seed ?? 0x9e3779b9) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d);
  h ^= h >>> 15;
  return (h >>> 0) / 0x100000000;
}

/* ───────────────────────── Waves ───────────────────────── */

const waves = new WeakMap<BaseAudioContext, Map<string, PeriodicWave>>();

function periodic(ctx: BaseAudioContext, key: string, make: () => [Float32Array, Float32Array]): PeriodicWave {
  const m = waves.get(ctx) ?? new Map<string, PeriodicWave>();
  waves.set(ctx, m);
  let w = m.get(key);
  if (!w) {
    const [re, im] = make();
    w = ctx.createPeriodicWave(re, im, { disableNormalization: false });
    m.set(key, w);
  }
  return w;
}

/** Band-limited pulse of the given duty (0…1). */
function pulse(ctx: BaseAudioContext, duty: number): PeriodicWave {
  return periodic(ctx, `pulse:${duty}`, () => {
    const n = 64;
    const re = new Float32Array(n + 1);
    const im = new Float32Array(n + 1);
    for (let k = 1; k <= n; k++) {
      // Pulse starting at phase 0: a_k = sin(2πkd)/(πk), b_k = (1 − cos(2πkd))/(πk).
      re[k] = Math.sin(2 * Math.PI * k * duty) / (Math.PI * k);
      im[k] = (1 - Math.cos(2 * Math.PI * k * duty)) / (Math.PI * k);
    }
    return [re, im];
  });
}

/**
 * A 32-step wavetable held step by step (zero-order hold), as the chip plays it: its spectrum is
 * the table's own harmonics plus the faint images above the 16th that give the 8-bit buzz.
 */
function steppedWave(ctx: BaseAudioContext, key: string, table: readonly number[]): PeriodicWave {
  return periodic(ctx, key, () => {
    const N = table.length;
    const H = 80;
    const mean = table.reduce((s, v) => s + v, 0) / N;
    const re = new Float32Array(H + 1);
    const im = new Float32Array(H + 1);
    for (let k = 1; k <= H; k++) {
      let a = 0;
      let b = 0;
      for (let j = 0; j < N; j++) {
        const v = (table[j] ?? 0) - mean;
        // Exact Fourier coefficient of a step held over [j/N, (j+1)/N).
        const t0 = (2 * Math.PI * k * j) / N;
        const t1 = (2 * Math.PI * k * (j + 1)) / N;
        a += (v * (Math.sin(t1) - Math.sin(t0))) / (Math.PI * k);
        b += (v * (Math.cos(t0) - Math.cos(t1))) / (Math.PI * k);
      }
      re[k] = a;
      im[k] = b;
    }
    return [re, im];
  });
}

/** The triangle channel's sequence: 15 down to 0, then 0 back up to 15. */
const TRIANGLE = [...Array.from({ length: 16 }, (_, i) => 15 - i), ...Array.from({ length: 16 }, (_, i) => i)];
/** Wave-channel flute: a rounded 4-bit wave with a touch of second harmonic for breathiness. */
/** A 16-sample wave held to eight levels: the coarse steps give the buzzy edge of a console wave channel. */
const FLUTE = Array.from({ length: 16 }, (_, i) => 2 * Math.round(3.5 + 3.5 * Math.sin((2 * Math.PI * i) / 16) + 0.5 * Math.sin((4 * Math.PI * i) / 16 + 0.6)));

/* ───────────────────────── Noise channel ───────────────────────── */

/**
 * LFSR noise clocked at `rate` Hz. Long mode taps bits 0 and 1 (a 32767-step hiss); short mode
 * taps bits 0 and 6 (a 93-step loop that rings with a metallic pitch).
 */
function lfsrBuffer(ctx: BaseAudioContext, rate: number, short: boolean): AudioBuffer {
  return cachedBuffer(ctx, `chip:lfsr:${rate}:${short ? 's' : 'l'}`, () => {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * (short ? 0.25 : 1));
    const buf = ctx.createBuffer(1, len, sr);
    const out = buf.getChannelData(0);
    let reg = 1;
    let phase = 0;
    const step = rate / sr;
    const tap = short ? 6 : 1;
    // Averaging the register's output over each sample keeps clocks above the sample rate from aliasing.
    for (let n = 0; n < len; n++) {
      phase += step;
      let acc = 0;
      let count = 0;
      while (phase >= 1) {
        phase -= 1;
        const fb = (reg & 1) ^ ((reg >> tap) & 1);
        reg = (reg >> 1) | (fb << 14);
        acc += reg & 1 ? -1 : 1;
        count++;
      }
      out[n] = count ? acc / count : n > 0 ? (out[n - 1] ?? 0) : 1;
    }
    return buf;
  });
}

/** The chip's noise clock settings (NTSC CPU clock ÷ period). */
const NOISE_RATE = [447443, 223722, 111861, 55930, 27965, 18643, 13983, 11186, 8860, 7046, 4710, 3523, 2349, 1762, 880, 440];
const noiseRate = (i: number) => NOISE_RATE[clamp(i, 0, NOISE_RATE.length - 1)] ?? 447443;

/* ───────────────────────── Output stage ───────────────────────── */

const buses = new WeakMap<AudioNode, GainNode>();

/** Shared per destination: the console's DC-blocking high-pass and output low-pass. */
function chipBus(ctx: BaseAudioContext, dest: AudioNode): GainNode {
  let bus = buses.get(dest);
  if (!bus) {
    bus = ctx.createGain();
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 90;
    hp.Q.value = 0.5;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 12000;
    lp.Q.value = 0.5;
    bus.connect(hp).connect(lp).connect(dest);
    buses.set(dest, bus);
  }
  return bus;
}

/* ───────────────────────── Envelopes ───────────────────────── */

/**
 * Writes a stepped volume envelope: `levels` are 0…15, one per frame from `when`; the last level
 * holds until `release`, then the volume steps down `relFrames` frames to silence.
 */
function stepEnvelope(
  g: AudioParam,
  when: number,
  release: number,
  levels: readonly number[],
  relFrames: number,
  scale: number,
  sustain?: { every: number; floor: number }
) {
  g.setValueAtTime(0, Math.max(0, when - 0.0005));
  let t = when;
  let last = 0;
  for (const l of levels) {
    if (t >= release) break;
    last = l;
    g.setValueAtTime((l / 15) * scale, t);
    t += FRAME;
  }
  // A held note keeps sinking one volume step at a time, as game music drivers did, so it never sits dead still.
  if (sustain) {
    while (last > sustain.floor && t + sustain.every * FRAME < release) {
      t += sustain.every * FRAME;
      last--;
      g.setValueAtTime((last / 15) * scale, t);
    }
    t += FRAME;
  }
  const hold = last;
  const start = Math.max(release, t);
  for (let i = 1; i <= relFrames; i++) {
    const l = Math.round(hold * (1 - i / relFrames));
    g.setValueAtTime((l / 15) * scale, start + (i - 1) * FRAME);
  }
  g.setValueAtTime(0, start + relFrames * FRAME);
  return start + relFrames * FRAME;
}

/** A 16-step decay from `from` to `to`, one step every `every` frames. */
function decay(from: number, to: number, every: number): number[] {
  const out: number[] = [];
  for (let l = from; l >= to; l--) for (let i = 0; i < every; i++) out.push(l);
  return out;
}

/** Vibrato that waits `delay` seconds, as chip composers wrote it, so short notes stay straight. */
function vibrato(ctx: BaseAudioContext, o: OscillatorNode, when: number, delay: number, cents: number, rate: number) {
  const lfo = ctx.createOscillator();
  lfo.type = 'triangle';
  lfo.frequency.value = rate;
  const d = ctx.createGain();
  d.gain.setValueAtTime(0, when);
  d.gain.setValueAtTime(0, when + delay);
  d.gain.linearRampToValueAtTime(cents, when + delay + 0.15);
  lfo.connect(d).connect(o.detune);
  lfo.start(when);
  return lfo;
}

/* ───────────────────────── Polyphony ───────────────────────── */

/** Chip channels are few; a voice past its limit releases the oldest (the bass is truly mono). */
const POLY: Partial<Record<InstrumentKind, number>> = {
  chipLead: 2,
  chipSquare: 6,
  chipArp: 3,
  chipChime: 6,
  chipBass: 1,
  chipFlute: 2,
};
const sounding = new WeakMap<BaseAudioContext, Map<string, VoiceHandle[]>>();

function claim(ctx: BaseAudioContext, kind: InstrumentKind, when: number) {
  const max = POLY[kind];
  if (!max) return;
  const m = sounding.get(ctx) ?? new Map<string, VoiceHandle[]>();
  sounding.set(ctx, m);
  const list = (m.get(kind) ?? []).filter((v) => v.end > when);
  while (list.length >= max) list.shift()?.stop(when, 0.004);
  m.set(kind, list);
}

/* ───────────────────────── Voices ───────────────────────── */

interface PulseSpec {
  duty: number;
  level: number;
  attack: readonly number[];
  relFrames: number;
  vib?: { delay: number; cents: number; rate: number };
  sustain?: { every: number; floor: number };
  /** Narrower duties buzz in the top octave, so composers switched to a square there. */
  highDuty?: { above: number; duty: number };
}

const vol = (vn: number) => clamp(Math.round(4 + vn * 11), 1, 15) / 15;

function pulseVoice(ctx: BaseAudioContext, out: AudioNode, spec: PulseSpec, f: number, vn: number, when: number, dur: number, steps?: readonly number[]): VoiceHandle {
  const vca = ctx.createGain();
  vca.gain.value = 0;
  vca.connect(out);
  const o = ctx.createOscillator();
  o.setPeriodicWave(pulse(ctx, spec.highDuty && f > spec.highDuty.above ? spec.highDuty.duty : spec.duty));
  o.frequency.value = f;
  const accent = ctx.createGain();
  // Arpeggio: the pitch jumps between chord tones every two frames, the chip's way of playing a chord on one channel.
  // The root of each cycle is a volume step louder, so the ear hears a pulse rather than a rattle.
  if (steps && steps.length) {
    let t = when;
    let i = 0;
    const endAt = when + dur;
    while (t < endAt) {
      const step = i % steps.length;
      o.frequency.setValueAtTime(f * Math.pow(2, (steps[step] ?? 0) / 12), t);
      accent.gain.setValueAtTime(step === 0 ? 1 : 0.8, t);
      t += FRAME * 2;
      i++;
    }
  }
  o.connect(accent).connect(vca);
  const srcs: AudioScheduledSourceNode[] = [];
  if (spec.vib && dur > spec.vib.delay) srcs.push(vibrato(ctx, o, when, spec.vib.delay, spec.vib.cents, spec.vib.rate));
  o.start(when);
  srcs.push(o);
  const end = stepEnvelope(vca.gain, when, when + Math.max(FRAME * 2, dur), spec.attack, spec.relFrames, spec.level * vol(vn), spec.sustain);
  return finish(ctx, vca, srcs, when, end + 0.01);
}

const LEAD: PulseSpec = {
  duty: 0.25,
  level: 0.16,
  attack: [11, 14, 13, 12, 12, 11, 11, 10],
  relFrames: 8,
  vib: { delay: 0.28, cents: 18, rate: 5.8 },
  sustain: { every: 10, floor: 6 },
  highDuty: { above: 880, duty: 0.5 },
};
/** Chord stabs: a narrow pulse that decays like a plucked key, not a held organ stop. */
/** Chord stabs: a plucked pulse that falls away fast, the way a console comp channel is played. */
const SQUARE: PulseSpec = { duty: 0.25, level: 0.09, attack: [15, 13, 11, 9, 8, 7, 6, 5], relFrames: 3, sustain: { every: 3, floor: 2 } };
const ARP: PulseSpec = { duty: 0.25, level: 0.1, attack: [12, 12, 11, 11, 10, 10, 9, 9, 8], relFrames: 4, sustain: { every: 12, floor: 5 } };
const CHIME: PulseSpec = { duty: 0.125, level: 0.15, attack: decay(15, 0, 2), relFrames: 2 };

function multi(handles: VoiceHandle[], when: number): VoiceHandle {
  return {
    when,
    end: Math.max(...handles.map((h) => h.end)),
    stop(at: number, fade?: number) {
      for (const h of handles) h.stop(at, fade);
    },
  };
}

function chime(ctx: BaseAudioContext, out: AudioNode, f: number, vn: number, when: number): VoiceHandle {
  // The echo trick: the same note again on a spare channel, 9 and 18 frames later, quieter each time.
  const hs = [
    pulseVoice(ctx, out, CHIME, f, vn, when, 0.5),
    pulseVoice(ctx, out, { ...CHIME, level: CHIME.level * 0.4 }, f, vn, when + FRAME * 9, 0.4),
    pulseVoice(ctx, out, { ...CHIME, level: CHIME.level * 0.16 }, f, vn, when + FRAME * 18, 0.3),
  ];
  return multi(hs, when);
}

function triangleBass(ctx: BaseAudioContext, out: AudioNode, f: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const vca = ctx.createGain();
  vca.connect(out);
  const o = ctx.createOscillator();
  o.setPeriodicWave(steppedWave(ctx, 'chip:tri', TRIANGLE));
  o.frequency.value = f;
  o.connect(vca);
  o.start(when);
  // No volume register: the triangle is simply gated. A 2 ms edge stands in for the chip halting mid-step.
  const gate = shape?.tech === 'mute' ? Math.min(dur, 0.09) : Math.max(FRAME * 3, dur - FRAME);
  const level = 0.3;
  vca.gain.setValueAtTime(0, when);
  vca.gain.linearRampToValueAtTime(level, when + 0.002);
  vca.gain.setValueAtTime(level, when + gate);
  vca.gain.linearRampToValueAtTime(0, when + gate + 0.002);
  return finish(ctx, vca, [o], when, when + gate + 0.01);
}

/**
 * One pass of the wave-channel flute. The pitch register is rewritten once per frame, so the
 * attack blip and the vibrato move in audible steps; volume uses the channel's four settings.
 */
function flutePass(ctx: BaseAudioContext, out: AudioNode, f: number, level: number, when: number, rel: number, dur: number): VoiceHandle {
  const vca = ctx.createGain();
  vca.gain.value = 0;
  vca.connect(out);
  const o = ctx.createOscillator();
  o.setPeriodicWave(steppedWave(ctx, 'chip:flute8', FLUTE));
  const fr = o.frequency;
  // Attack blip: one semitone under for two frames, then on pitch.
  fr.setValueAtTime(f * Math.pow(2, -1 / 12), when);
  fr.setValueAtTime(f, when + FRAME * 2);
  // Delayed vibrato: a four-position table (0, +, 0, -), three frames each.
  const start = when + 0.26;
  if (dur > 0.4) {
    const up = f * Math.pow(2, 22 / 1200);
    const down = f * Math.pow(2, -22 / 1200);
    const table = [f, up, f, down];
    for (let t = start, i = 0; t < rel; t += FRAME * 3, i++) fr.setValueAtTime(table[i % 4] ?? f, t);
  }
  o.connect(vca);
  o.start(when);
  const g = vca.gain;
  g.setValueAtTime(0, when);
  g.setValueAtTime(level, when);
  // Long notes step down to half volume after half a second, the way trackers wrote it.
  if (rel - when > 0.8) g.setValueAtTime(level * 0.5, when + 0.5);
  g.setValueAtTime(rel - when > 0.8 ? level * 0.25 : level * 0.5, rel);
  g.setValueAtTime(0, rel + FRAME * 2);
  return finish(ctx, vca, [o], when, rel + FRAME * 2 + 0.01);
}

function waveFlute(ctx: BaseAudioContext, out: AudioNode, f: number, vn: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  // High notes drop to the next volume step so the coarse wave does not turn shrill.
  const full = 0.24 * (vn > 0.35 ? 1 : 0.5) * (f > 700 ? 0.7 : 1);
  const gap = Math.min(shape?.breath ?? 0.03, dur * 0.3);
  const rel = when + Math.max(FRAME * 3, dur - gap);
  const dry = flutePass(ctx, out, f, full, when, rel, dur);
  // The classic echo: a second channel replays the line six frames late at a quarter of the volume.
  const lag = FRAME * 6;
  const echo = flutePass(ctx, out, f, full * 0.25, when + lag, rel + lag, dur);
  return multi([dry, echo], when);
}

/* ───────────────────────── Noise kit ───────────────────────── */

function noiseHit(ctx: BaseAudioContext, out: AudioNode, rate: number, short: boolean, levels: readonly number[], scale: number, when: number, offset = 0): AudioScheduledSourceNode {
  const vca = ctx.createGain();
  vca.gain.value = 0;
  vca.connect(out);
  const src = ctx.createBufferSource();
  src.buffer = lfsrBuffer(ctx, rate, short);
  src.loop = true;
  src.connect(vca);
  src.start(when, offset % 0.2);
  const end = stepEnvelope(vca.gain, when, when + levels.length * FRAME, levels, 1, scale);
  src.stop(end + 0.02);
  src.onended = () => vca.disconnect();
  return src;
}

function triDrop(ctx: BaseAudioContext, out: AudioNode, from: number, to: number, frames: number, level: number, when: number): AudioScheduledSourceNode {
  const vca = ctx.createGain();
  vca.connect(out);
  const o = ctx.createOscillator();
  o.setPeriodicWave(steppedWave(ctx, 'chip:tri', TRIANGLE));
  // The pitch register is rewritten every frame: a stepped sweep, not a glide.
  for (let i = 0; i < frames; i++) o.frequency.setValueAtTime(from * Math.pow(to / from, i / Math.max(1, frames - 1)), when + i * FRAME);
  o.connect(vca);
  vca.gain.setValueAtTime(0, when);
  vca.gain.linearRampToValueAtTime(level, when + 0.002);
  vca.gain.setValueAtTime(level, when + frames * FRAME);
  vca.gain.linearRampToValueAtTime(0, when + frames * FRAME + 0.002);
  o.start(when);
  o.stop(when + frames * FRAME + 0.02);
  o.onended = () => vca.disconnect();
  return o;
}

/** A handle over one-shot sources that schedule their own ends. */
function group(srcs: AudioScheduledSourceNode[], when: number, end: number): VoiceHandle {
  return {
    when,
    end,
    stop(at: number) {
      for (const x of srcs) {
        try {
          x.stop(Math.max(at, when));
        } catch {
          /* already stopped */
        }
      }
    },
  };
}

/** General MIDI drum keys onto the noise and triangle channels. */
function chipDrum(ctx: BaseAudioContext, out: AudioNode, key: number, vn: number, when: number, shape?: VoiceShape): VoiceHandle {
  const s = 0.32 * vol(vn);
  const srcs: AudioScheduledSourceNode[] = [];
  const off = vary(shape, 1) * 0.2;
  let end = when + 0.1;
  if (key === 35 || key === 36) {
    srcs.push(triDrop(ctx, out, 160, 48, 6, 0.42 * vol(vn), when));
    srcs.push(noiseHit(ctx, out, noiseRate(12), false, [10, 4, 1], s * 0.5, when, off));
    end = when + 0.12;
  } else if (key === 38 || key === 40 || key === 39) {
    srcs.push(noiseHit(ctx, out, noiseRate(key === 39 ? 4 : 5), false, [15, 12, 9, 7, 5, 3, 2, 1], s, when, off));
    srcs.push(triDrop(ctx, out, 240, 150, 3, 0.25 * vol(vn), when));
    end = when + 0.16;
  } else if (key === 37) {
    srcs.push(noiseHit(ctx, out, noiseRate(3), true, [12, 6, 2], s * 0.7, when, off));
  } else if (key === 42 || key === 44) {
    srcs.push(noiseHit(ctx, out, noiseRate(0), false, [9, 5, 2], s * 0.55, when, off));
  } else if (key === 46) {
    srcs.push(noiseHit(ctx, out, noiseRate(0), false, [10, 9, 8, 7, 6, 5, 4, 3, 2, 2, 1, 1], s * 0.5, when, off));
    end = when + 0.25;
  } else if (key === 49 || key === 57 || key === 52 || key === 55) {
    srcs.push(noiseHit(ctx, out, noiseRate(2), false, decay(13, 0, 3), s * 0.5, when, off));
    end = when + 0.8;
  } else if (key === 51 || key === 53 || key === 59) {
    srcs.push(noiseHit(ctx, out, noiseRate(1), true, decay(8, 0, 2), s * 0.32, when, off));
    end = when + 0.35;
  } else if (key === 54 || key === 83 || key === 82 || key === 70 || key === 69 || key === 58) {
    // Jingle bells: three metallic noise shakes a frame apart and a tiny high blip on top.
    for (let i = 0; i < 3; i++) srcs.push(noiseHit(ctx, out, noiseRate(1), true, [9 - i * 2, 5 - i, 2], s * 0.4, when + i * FRAME * 1.5, off + i * 0.03));
    const blip = pulseVoice(ctx, out, { duty: 0.125, level: 0.05, attack: [10, 6, 3], relFrames: 1 }, 2637 + vary(shape, 2) * 300, vn, when, FRAME * 3);
    return multi([blip, group(srcs, when, when + 0.15)], when);
  } else {
    // Toms, congas, agogos…: a short triangle drop pitched from the key.
    const f = clamp(hz(key + 12), 80, 900);
    srcs.push(triDrop(ctx, out, f * 1.5, f, 5, 0.3 * vol(vn), when));
    end = when + 0.12;
  }
  return group(srcs, when, end);
}

/* ───────────────────────── Dispatch ───────────────────────── */

/** Harmony-safe arpeggio shape: root, fifth, octave (no third, so it never fights the chord's quality). */
const ARP_STEPS = [0, 7, 12, 7];

export function chipVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  kind: InstrumentKind,
  midi: number,
  velocity: number,
  when: number,
  dur: number,
  shape?: VoiceShape
): VoiceHandle {
  claim(ctx, kind, when);
  const out = chipBus(ctx, dest);
  const vn = clamp(velocity / 127, 0.05, 1);
  const f = hz(midi);
  let h: VoiceHandle;
  switch (kind) {
    case 'chipLead':
      h = pulseVoice(ctx, out, LEAD, f, vn, when, dur);
      break;
    case 'chipSquare':
      h = pulseVoice(ctx, out, SQUARE, f, vn, when, shape?.tech === 'mute' ? Math.min(dur, 0.1) : dur);
      break;
    case 'chipArp':
      h = pulseVoice(ctx, out, ARP, f, vn, when, dur, ARP_STEPS);
      break;
    case 'chipChime':
      h = chime(ctx, out, f, vn, when);
      break;
    case 'chipBass':
      h = triangleBass(ctx, out, f, when, dur, shape);
      break;
    case 'chipFlute':
      h = waveFlute(ctx, out, f, vn, when, dur, shape);
      break;
    default:
      h = chipDrum(ctx, out, midi, vn, when, shape);
  }
  const m = sounding.get(ctx);
  if (POLY[kind]) m?.get(kind)?.push(h);
  return h;
}
