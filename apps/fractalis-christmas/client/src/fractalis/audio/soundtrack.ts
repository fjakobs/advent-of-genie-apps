import type { Clock } from '../timeline/clock';
import { actStarts, journeyDuration, type ActConfig, type Instrument, type Journey } from '../timeline/journey';
import { fxAt, locate } from '../timeline/evaluate';
import { Voices } from './voices';

/**
 * Procedural score in D minor at the journey's BPM, scheduled on a 16th-note grid against the
 * shared clock. Everything — chords, the recurring motif, percussion, accents at transitions — is
 * derived from the same Journey the visuals use, so geometry, light and music move together.
 */
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

// Chord tones (MIDI) per bar. Calm: i–VI–III–VII. Crescendo: iv–VI–i–V.
const CALM = [
  [50, 57, 62, 65, 69], // Dm
  [46, 53, 58, 62, 65], // Bb
  [41, 53, 57, 60, 65], // F
  [48, 55, 60, 64, 67], // C
];
const RISE = [
  [43, 55, 58, 62, 67], // Gm
  [46, 53, 58, 62, 65], // Bb
  [50, 57, 62, 65, 69], // Dm
  [45, 57, 61, 64, 69], // A
];

/** The recurring motif: [step offset in 16ths within two bars, MIDI note, length in 16ths]. */
export const MOTIF: [number, number, number][] = [
  [0, 69, 4], [4, 74, 2], [6, 72, 2], [8, 69, 6],
  [16, 67, 2], [18, 69, 2], [20, 65, 4], [24, 64, 8],
];

function has(act: ActConfig, i: Instrument) {
  return act.music.instruments.includes(i);
}

export class Soundtrack {
  private ctx: AudioContext | null = null;
  private voices: Voices | null = null;
  private timer = 0;
  private nextStep = 0;
  private journey: Journey | null = null;
  private clock: Clock | null = null;

  get context() {
    return this.ctx;
  }

  private ensure(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'playback' });
    return this.ctx;
  }

  /** Creates/resumes the audio context synchronously (call inside a user gesture). */
  unlock() {
    const ctx = this.ensure();
    if (ctx.state !== 'running') void ctx.resume().catch(() => undefined);
  }

  /** Starts the score at the clock's position. Resolves false when the browser keeps audio locked. */
  async start(j: Journey, clock: Clock): Promise<boolean> {
    this.stop();
    const ctx = this.ensure();
    if (ctx.state !== 'running') {
      // Autoplay policies can leave resume() pending forever; never let that hold the film.
      await Promise.race([ctx.resume().catch(() => undefined), new Promise((r) => window.setTimeout(r, 500))]);
    }
    if (ctx.state !== 'running') {
      clock.attachAudio(null);
      return false;
    }
    clock.attachAudio(ctx);
    this.journey = j;
    this.clock = clock;
    this.voices = new Voices(ctx);
    const stepDur = 60 / j.bpm / 4;
    const t = clock.time;
    this.nextStep = Math.ceil(t / stepDur - 1e-6);
    // Re-enter mid-bar: restart the sustained layers for the remainder of the current bar.
    const barSteps = 16;
    const barStart = Math.floor(this.nextStep / barSteps) * barSteps;
    if (this.nextStep !== barStart) this.sustain(barStart, clock.audioTimeFor(t) + 0.02, (barStart + barSteps) * stepDur - t);
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 25);
    return true;
  }

  stop() {
    window.clearInterval(this.timer);
    this.timer = 0;
    this.voices?.release();
    this.voices = null;
  }

  private tick() {
    const j = this.journey;
    const clock = this.clock;
    const v = this.voices;
    if (!j || !clock || !v || !clock.playing) return;
    const stepDur = 60 / j.bpm / 4;
    const horizon = clock.time + 0.18;
    const end = journeyDuration(j);
    while (this.nextStep * stepDur < horizon && this.nextStep * stepDur < end + 4) {
      const t = this.nextStep * stepDur;
      const at = clock.audioTimeFor(t);
      if (at >= (this.ctx?.currentTime ?? 0) - 0.01) this.schedule(this.nextStep, t, at, stepDur);
      this.nextStep++;
    }
  }

  private chordFor(j: Journey, bar: number, t: number): number[] {
    const loc = locate(j, Math.min(t, journeyDuration(j) - 0.01));
    const prog = loc.act.music.intensity > 0.85 ? RISE : CALM;
    return prog[bar % 4] ?? CALM[0] ?? [];
  }

  /** Bar-long sustained layers (pads, choir, bass drones). */
  private sustain(barStep: number, at: number, dur: number) {
    const j = this.journey;
    const v = this.voices;
    if (!j || !v) return;
    const stepDur = 60 / j.bpm / 4;
    const t = barStep * stepDur;
    if (t >= journeyDuration(j)) return;
    const loc = locate(j, t);
    const act = loc.act;
    const fx = fxAt(j, t);
    const chord = this.chordFor(j, barStep / 16, t);
    const I = fx.intensity;
    if (has(act, 'pads')) v.pad(chord.slice(1).map(midi), at, dur + 0.4, 0.05 + I * 0.05, 600 + I * 3200);
    if (has(act, 'choir')) v.choir([midi((chord[2] ?? 62) + 12), midi((chord[4] ?? 69) + 12)], at, dur + 0.6, 0.035 + I * 0.02);
    if (has(act, 'bass') && !has(act, 'percussion')) v.bass(midi(chord[0] ?? 50), at, dur * 0.95, 0.12, 380);
  }

  private schedule(step: number, t: number, at: number, stepDur: number) {
    const j = this.journey;
    const v = this.voices;
    if (!j || !v) return;
    const total = journeyDuration(j);
    if (t >= total) {
      if (Math.abs(t - total) < stepDur * 0.5) v.bell(midi(74), at, 0.14, 6);
      return;
    }
    const loc = locate(j, t);
    const act = loc.act;
    const fx = fxAt(j, t);
    const I = fx.intensity;
    const s16 = step % 16;
    const bar = Math.floor(step / 16);
    const chord = this.chordFor(j, bar, t);

    if (s16 === 0) this.sustain(step, at, stepDur * 16);

    // ── The motif: bells early, plucked arps mid, supersaw lead at the crescendo ──
    const m = step % 32;
    for (const [off, note, len] of MOTIF) {
      if (off !== m) continue;
      if (has(act, 'lead') && I > 0.65) v.lead(midi(note), at, len * stepDur * 0.95, 0.05 + I * 0.05);
      else if (has(act, 'bells')) v.bell(midi(note + 12), at, 0.07 + I * 0.04, 2.6);
    }
    // Crystalline sparkle: sparse high bells on off-beats.
    if (has(act, 'bells') && (s16 === 6 || s16 === 14) && hash(step) > 0.45) {
      const n = chord[1 + Math.floor(hash(step * 7) * 4)] ?? 69;
      v.bell(midi(n + 24), at, 0.025 + 0.02 * (1 - I), 3.2);
    }
    // ── Tracker arpeggio ──
    if (has(act, 'arp')) {
      const pattern = [1, 2, 3, 4, 3, 2, 4, 3];
      const n = (chord[pattern[s16 % 8] ?? 1] ?? 62) + (s16 >= 8 ? 12 : 0);
      v.arp(midi(n), at, stepDur * 0.9, 0.035 + I * 0.035, 900 + I * 4500);
    }
    // ── Percussion ──
    if (has(act, 'percussion')) {
      if (s16 % 4 === 0) v.kick(at, 0.5 + I * 0.4);
      if (s16 === 4 || s16 === 12) v.snare(at, 0.18 + I * 0.2);
      const hatOn = I > 0.8 ? true : s16 % 2 === 0;
      if (hatOn) v.hat(at, (s16 % 4 === 2 ? 0.09 : 0.045) * (0.6 + I));
      // Escapement ticks: the clockwork's own rhythm.
      if ([3, 7, 10, 15].includes(s16)) v.tick(at, 0.06 + I * 0.05);
      if (has(act, 'bass')) {
        const root = chord[0] ?? 50;
        const n = s16 % 4 === 2 ? root + 12 : root;
        if (s16 % 2 === 0) v.bass(midi(n), at, stepDur * 1.7, 0.12 + I * 0.06, 500 + I * 1800);
      }
      // Fill into the next act.
      const starts = actStarts(j);
      const nextStart = starts[loc.index + 1];
      if (nextStart !== undefined && nextStart - t <= stepDur * 8 && nextStart - t > 0) {
        if (s16 % 2 === 1) v.tom(at, 0.25 + I * 0.2, 90 + (8 - (nextStart - t) / stepDur) * 18);
      }
    }

    // ── Transition accents ──
    const starts = actStarts(j);
    for (let i = 1; i < j.acts.length; i++) {
      const a = j.acts[i];
      const st = starts[i];
      if (!a || st === undefined) continue;
      if (a.transitionStyle === 'dive') {
        const hitT = st + a.transitionIn * 0.62;
        const riseT = hitT - 2.5;
        if (Math.abs(t - riseT) < stepDur * 0.5) v.riser(at, 2.5, 0.25);
        if (Math.abs(t - hitT) < stepDur * 0.5) v.impact(at, 0.9);
      }
      if (Math.abs(t - st) < stepDur * 0.5 && i > 0) v.bell(midi((chord[2] ?? 62) + 12), at, 0.09, 4);
    }
    for (const cue of j.titles) {
      if (Math.abs(t - cue.at) < stepDur * 0.5) {
        chord.slice(1, 4).forEach((n, k) => v.bell(midi(n + 24), at + k * 0.09, 0.07, 5));
      }
    }
  }
}

function hash(n: number): number {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
