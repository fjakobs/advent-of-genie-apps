import { WORLD_RING, type WorldId } from '../engine/types';

/**
 * Generative soundtrack with one original theme per world, all synthesised
 * with Web Audio and kept in lock-step so crossfades between worlds stay in
 * time and in key:
 *  - Alpine Village: plucked arpeggios, a warm pad and sleigh-bell shakers.
 *  - Frozen Kingdom: slow detuned pads and shimmering glass chimes.
 *  - Clockwork Workshop: a ticking clock and a music-box melody.
 */
const BPM = 76;
const STEP = 60 / BPM / 4; // sixteenth note
const LOOKAHEAD = 0.25;

const midi = (n: number): number => 440 * Math.pow(2, (n - 69) / 12);

// Shared four-bar progression (one chord per bar): C – Am – F – G, voiced per theme.
const CHORDS: number[][] = [
  [48, 55, 60, 64, 67],
  [45, 52, 57, 60, 64],
  [41, 48, 53, 57, 60],
  [43, 50, 55, 59, 62],
];
// Music-box tune over the progression (16ths, -1 = rest). Original melody.
const TUNE: number[] = [
  76, -1, 79, -1, 84, -1, 83, 79, 76, -1, 74, -1, 72, -1, -1, -1,
  76, -1, 72, -1, 69, -1, 72, 76, 81, -1, 79, -1, 76, -1, -1, -1,
  77, -1, 81, -1, 84, -1, 81, 77, 72, -1, 74, -1, 77, -1, 76, -1,
  74, -1, 79, -1, 83, -1, 86, 83, 79, -1, 77, -1, 74, -1, -1, -1,
];
const PENTA = [72, 74, 76, 79, 81, 84, 86, 88, 91];

export class Soundtrack {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private buses: Partial<Record<WorldId, GainNode>> = {};
  private noise: AudioBuffer | null = null;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private volume = 0.7;
  private muted = false;
  private seed = 1;

  get started(): boolean {
    return this.ctx !== null;
  }

  /** Must be called from a user gesture (browsers block autoplay). */
  async start(): Promise<void> {
    if (this.ctx) {
      await this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    comp.connect(ctx.destination);
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : this.volume;
    master.connect(comp);
    this.master = master;

    const reverb = ctx.createConvolver();
    reverb.buffer = this.impulse(3.2);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    reverb.connect(wet).connect(master);
    this.reverb = reverb;

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    for (const id of WORLD_RING) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(master);
      g.connect(reverb);
      this.buses[id] = g;
    }
    this.nextTime = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 60);
    await ctx.resume();
  }

  setVolume(v: number): void {
    this.volume = v;
    this.applyGain();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.applyGain();
  }

  private applyGain(): void {
    if (!this.ctx || !this.master) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.1);
  }

  /** Sets how much of each world's theme is heard (weights should sum to ~1). */
  setMix(weights: Record<WorldId, number>): void {
    if (!this.ctx) return;
    for (const id of WORLD_RING) {
      const bus = this.buses[id];
      if (bus) bus.gain.setTargetAtTime(Math.sqrt(Math.max(0, weights[id])), this.ctx.currentTime, 0.25);
    }
  }

  /** Airy rush of passing through glass. */
  whoosh(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || !this.reverb) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(300, t);
    bp.frequency.exponentialRampToValueAtTime(4200, t + 0.9);
    bp.frequency.exponentialRampToValueAtTime(600, t + 2.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    src.connect(bp).connect(g);
    g.connect(this.master);
    g.connect(this.reverb);
    src.start(t);
    src.stop(t + 2.5);
    // A bright glass "ting" at the crossing.
    this.bell(t + 0.85, midi(96), 0.12, 3, this.master);
    this.bell(t + 0.9, midi(103), 0.07, 3, this.master);
  }

  stop(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    void this.ctx?.close();
    this.ctx = null;
    this.buses = {};
  }

  private rand(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private impulse(seconds: number): AudioBuffer {
    const ctx = this.ctx;
    if (!ctx) throw new Error('Audio not started');
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return buf;
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    // After a long pause (hidden tab) skip ahead instead of bursting notes.
    if (this.nextTime < ctx.currentTime - 0.5) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += STEP;
      this.step = (this.step + 1) % 64;
    }
  }

  private playStep(step: number, t: number): void {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const chord = CHORDS[bar] ?? CHORDS[0] ?? [];
    const alpine = this.buses.alpine;
    const frozen = this.buses.frozen;
    const workshop = this.buses.workshop;

    if (alpine) {
      // Plucked arpeggio up and down the chord.
      const pattern = [0, 2, 3, 4, 3, 2, 1, 2];
      const idx = pattern[s % 8] ?? 0;
      const note = chord[idx];
      if (note !== undefined && s % 2 === 0) this.pluck(t, midi(note + 12), 0.16, alpine);
      if (s === 0) for (const n of chord.slice(0, 3)) this.pad(t, midi(n), STEP * 16, 0.035, 900, alpine);
      if (s % 4 === 2) this.shaker(t, 0.05, alpine);
      if (s % 8 === 6) this.shaker(t + STEP * 0.5, 0.03, alpine);
      if (s === 0 || s === 8) this.pluck(t, midi((chord[0] ?? 48) - 12), 0.2, alpine, 0.9);
    }
    if (frozen) {
      if (s === 0) {
        for (const n of chord) {
          this.pad(t, midi(n + 2), STEP * 17, 0.03, 1400, frozen, 1.6);
          this.pad(t, midi(n + 14), STEP * 17, 0.012, 2400, frozen, 2.2);
        }
      }
      if (this.rand() < 0.28) {
        const n = PENTA[Math.floor(this.rand() * PENTA.length)] ?? 84;
        this.bell(t, midi(n + 2), 0.05 + this.rand() * 0.04, 2.4, frozen);
      }
    }
    if (workshop) {
      if (s % 4 === 0) this.tick(t, s % 8 === 0 ? 1900 : 1400, 0.22, workshop);
      const n = TUNE[step];
      if (n !== undefined && n > 0) this.musicBox(t, midi(n), 0.11, workshop);
      if (s === 0) this.musicBox(t, midi((chord[0] ?? 48) + 12), 0.06, workshop);
      if (s === 8) this.musicBox(t, midi((chord[2] ?? 60) + 12), 0.05, workshop);
    }
  }

  private envGain(t: number, peak: number, attack: number, decay: number, dest: AudioNode): GainNode {
    const ctx = this.ctx;
    if (!ctx) throw new Error('Audio not started');
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    g.connect(dest);
    return g;
  }

  private osc(type: OscillatorType, f: number, t: number, dur: number, dest: AudioNode, detune = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pluck(t: number, f: number, vol: number, dest: AudioNode, decay = 0.6): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(f * 6, t);
    lp.frequency.exponentialRampToValueAtTime(f * 1.2, t + decay);
    const g = this.envGain(t, vol, 0.005, decay, lp);
    lp.connect(dest);
    this.osc('triangle', f, t, decay + 0.1, g);
    this.osc('sine', f * 2, t, decay * 0.5, this.envGain(t, vol * 0.3, 0.003, decay * 0.4, dest));
  }

  private pad(t: number, f: number, dur: number, vol: number, cutoff: number, dest: AudioNode, attack = 0.8): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = cutoff;
    lp.connect(dest);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur - 1));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.6);
    g.connect(lp);
    this.osc('sawtooth', f, t, dur + 0.6, g, -7);
    this.osc('sawtooth', f, t, dur + 0.6, g, 7);
  }

  private bell(t: number, f: number, vol: number, decay: number, dest: AudioNode): void {
    this.osc('sine', f, t, decay, this.envGain(t, vol, 0.002, decay, dest));
    this.osc('sine', f * 2.76, t, decay * 0.4, this.envGain(t, vol * 0.35, 0.002, decay * 0.35, dest));
    this.osc('sine', f * 5.4, t, decay * 0.2, this.envGain(t, vol * 0.15, 0.001, decay * 0.15, dest));
  }

  private musicBox(t: number, f: number, vol: number, dest: AudioNode): void {
    this.osc('sine', f, t, 1.4, this.envGain(t, vol, 0.002, 1.3, dest));
    this.osc('sine', f * 4, t, 0.3, this.envGain(t, vol * 0.25, 0.001, 0.25, dest));
  }

  private noiseHit(t: number, vol: number, type: BiquadFilterType, freq: number, q: number, decay: number, dest: AudioNode): void {
    const ctx = this.ctx;
    if (!ctx || !this.noise) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = this.envGain(t, vol, 0.002, decay, dest);
    src.connect(f).connect(g);
    const offset = this.rand() * 1.5;
    src.start(t, offset);
    src.stop(t + decay + 0.05);
  }

  private shaker(t: number, vol: number, dest: AudioNode): void {
    this.noiseHit(t, vol, 'highpass', 7000, 0.7, 0.09, dest);
    this.bell(t, 2900 + this.rand() * 400, vol * 0.25, 0.25, dest);
  }

  private tick(t: number, freq: number, vol: number, dest: AudioNode): void {
    this.noiseHit(t, vol, 'bandpass', freq, 8, 0.04, dest);
    this.osc('square', freq / 4, t, 0.02, this.envGain(t, vol * 0.08, 0.001, 0.02, dest));
  }
}
