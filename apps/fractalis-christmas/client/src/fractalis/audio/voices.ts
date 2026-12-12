/**
 * Synth voices for the score. One Voices instance = one mix bus; releasing it fades the bus and
 * disconnects it, so seeking or pausing never leaves notes ringing.
 */
let sharedNoise: AudioBuffer | null = null;
const impulseCache = new WeakMap<BaseAudioContext, AudioBuffer>();

function noiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  if (sharedNoise && sharedNoise.sampleRate === ctx.sampleRate) return sharedNoise;
  const len = ctx.sampleRate * 2;
  const b = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  sharedNoise = b;
  return b;
}

/** A long, shimmering hall: stereo noise with exponential decay and a darkening tail. */
function impulse(ctx: BaseAudioContext): AudioBuffer {
  const cached = impulseCache.get(ctx);
  if (cached) return cached;
  const secs = 4.2;
  const len = Math.floor(ctx.sampleRate * secs);
  const b = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < len; i++) {
      const x = i / len;
      const k = 0.15 + 0.8 * x;
      lp = lp + (Math.random() * 2 - 1 - lp) * (1 - k * 0.9);
      d[i] = lp * Math.pow(1 - x, 3.2) * (i < 40 ? i / 40 : 1);
    }
  }
  impulseCache.set(ctx, b);
  return b;
}

export class Voices {
  private bus: GainNode;
  private dry: GainNode;
  private verb: GainNode;
  private delay: GainNode;
  private nodes: AudioNode[] = [];
  private ctx: AudioContext;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 10;
    comp.ratio.value = 3.5;
    comp.attack.value = 0.004;
    comp.release.value = 0.2;
    this.bus = ctx.createGain();
    this.bus.gain.value = 0.0001;
    this.bus.gain.setTargetAtTime(0.9, ctx.currentTime, 0.04);
    this.bus.connect(comp);
    comp.connect(ctx.destination);
    this.dry = ctx.createGain();
    this.dry.connect(this.bus);
    const conv = ctx.createConvolver();
    conv.buffer = impulse(ctx);
    this.verb = ctx.createGain();
    this.verb.gain.value = 0.9;
    this.verb.connect(conv);
    conv.connect(this.bus);
    // Dotted-eighth echo with a darkening feedback loop (tracker-era ping-pong feel).
    const dl = ctx.createDelay(2);
    dl.delayTime.value = (60 / 96) * 0.75;
    const fb = ctx.createGain();
    fb.gain.value = 0.38;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    this.delay = ctx.createGain();
    this.delay.connect(dl);
    dl.connect(lp);
    lp.connect(fb);
    fb.connect(dl);
    lp.connect(this.bus);
    lp.connect(this.verb);
    this.nodes.push(comp, conv, dl, fb, lp);
  }

  release() {
    const now = this.ctx.currentTime;
    this.bus.gain.cancelScheduledValues(now);
    this.bus.gain.setTargetAtTime(0.0001, now, 0.05);
    const bus = this.bus;
    const nodes = this.nodes;
    window.setTimeout(() => {
      bus.disconnect();
      nodes.forEach((n) => n.disconnect());
    }, 600);
  }

  private out(node: AudioNode, dry: number, verb: number, delay = 0) {
    if (dry > 0) {
      const g = this.ctx.createGain();
      g.gain.value = dry;
      node.connect(g);
      g.connect(this.dry);
    }
    if (verb > 0) {
      const g = this.ctx.createGain();
      g.gain.value = verb;
      node.connect(g);
      g.connect(this.verb);
    }
    if (delay > 0) {
      const g = this.ctx.createGain();
      g.gain.value = delay;
      node.connect(g);
      g.connect(this.delay);
    }
  }

  private env(at: number, attack: number, peak: number, decay: number, end: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), at + attack);
    g.gain.setTargetAtTime(0.0001, at + attack, decay);
    g.gain.setValueAtTime(0.0001, end);
    return g;
  }

  private osc(type: OscillatorType, f: number, at: number, end: number, detune = 0): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, at);
    o.detune.value = detune;
    o.start(at);
    o.stop(end + 0.05);
    return o;
  }

  /** FM bell: inharmonic modulator, bright attack, long shimmering decay. */
  bell(f: number, at: number, vol: number, decay: number) {
    const end = at + decay * 1.6;
    const car = this.osc('sine', f, at, end);
    const mod = this.osc('sine', f * 3.5, at, end);
    const mg = this.ctx.createGain();
    mg.gain.setValueAtTime(f * 2.2, at);
    mg.gain.exponentialRampToValueAtTime(f * 0.05, at + decay * 0.6);
    mod.connect(mg);
    mg.connect(car.frequency);
    const shimmer = this.osc('sine', f * 2.01, at, end);
    const sg = this.env(at, 0.002, vol * 0.25, decay * 0.3, end);
    shimmer.connect(sg);
    const g = this.env(at, 0.003, vol, decay * 0.38, end);
    car.connect(g);
    this.out(g, 0.55, 0.7, 0.25);
    this.out(sg, 0.4, 0.6);
  }

  pad(freqs: number[], at: number, dur: number, vol: number, cutoff: number) {
    const end = at + dur + 1.5;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff * 0.5, at);
    lp.frequency.linearRampToValueAtTime(cutoff, at + dur * 0.6);
    lp.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + Math.min(1.1, dur * 0.4));
    g.gain.setValueAtTime(vol, at + dur);
    g.gain.linearRampToValueAtTime(0.0001, end);
    for (const f of freqs) {
      for (const dt of [-9, 7]) {
        const o = this.osc('sawtooth', f, at, end, dt);
        o.connect(lp);
      }
    }
    lp.connect(g);
    this.out(g, 0.45, 0.8);
  }

  choir(freqs: number[], at: number, dur: number, vol: number) {
    const end = at + dur + 1.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + 1.4);
    g.gain.setValueAtTime(vol, at + dur);
    g.gain.linearRampToValueAtTime(0.0001, end);
    for (const formant of [730, 1090, 2440]) {
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = formant;
      bp.Q.value = 7;
      for (const f of freqs) {
        const o = this.osc('sawtooth', f, at, end);
        const vib = this.osc('sine', 5.2, at, end);
        const vg = this.ctx.createGain();
        vg.gain.value = f * 0.006;
        vib.connect(vg);
        vg.connect(o.frequency);
        o.connect(bp);
      }
      bp.connect(g);
    }
    this.out(g, 0.5, 1.0);
  }

  bass(f: number, at: number, dur: number, vol: number, cutoff: number) {
    const end = at + dur + 0.1;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff * 2.2, at);
    lp.frequency.exponentialRampToValueAtTime(cutoff * 0.5, at + dur);
    lp.Q.value = 4;
    const g = this.env(at, 0.006, vol, dur * 0.5, end);
    this.osc('sawtooth', f, at, end).connect(lp);
    const sub = this.osc('sine', f / 2, at, end);
    const sg = this.ctx.createGain();
    sg.gain.value = 0.8;
    sub.connect(sg);
    sg.connect(g);
    lp.connect(g);
    this.out(g, 0.9, 0.08);
  }

  arp(f: number, at: number, dur: number, vol: number, cutoff: number) {
    const end = at + dur + 0.05;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, at);
    lp.frequency.exponentialRampToValueAtTime(Math.max(cutoff * 0.15, 200), at + dur);
    lp.Q.value = 6;
    const g = this.env(at, 0.003, vol, dur * 0.35, end);
    this.osc('square', f, at, end).connect(lp);
    lp.connect(g);
    this.out(g, 0.5, 0.25, 0.45);
  }

  lead(f: number, at: number, dur: number, vol: number) {
    const end = at + dur + 0.4;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(5200, at);
    lp.frequency.exponentialRampToValueAtTime(1800, at + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(vol, at + 0.02);
    g.gain.setValueAtTime(vol * 0.8, at + dur);
    g.gain.linearRampToValueAtTime(0.0001, end);
    for (const dt of [-14, -5, 5, 14]) this.osc('sawtooth', f, at, end, dt).connect(lp);
    lp.connect(g);
    this.out(g, 0.5, 0.5, 0.35);
  }

  kick(at: number, vol: number) {
    const end = at + 0.5;
    const o = this.osc('sine', 150, at, end);
    o.frequency.setValueAtTime(160, at);
    o.frequency.exponentialRampToValueAtTime(42, at + 0.14);
    const g = this.env(at, 0.002, vol, 0.12, end);
    o.connect(g);
    this.out(g, 1, 0.05);
  }

  private noise(at: number, end: number): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = noiseBuffer(this.ctx);
    s.loop = true;
    s.start(at, Math.random());
    s.stop(end + 0.05);
    return s;
  }

  snare(at: number, vol: number) {
    const end = at + 0.4;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900;
    bp.Q.value = 0.9;
    const g = this.env(at, 0.002, vol, 0.07, end);
    this.noise(at, end).connect(bp);
    bp.connect(g);
    const tone = this.osc('triangle', 190, at, end);
    const tg = this.env(at, 0.002, vol * 0.5, 0.05, end);
    tone.connect(tg);
    this.out(g, 0.8, 0.35);
    this.out(tg, 0.7, 0.1);
  }

  hat(at: number, vol: number) {
    const end = at + 0.12;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 8000;
    const g = this.env(at, 0.001, vol, 0.025, end);
    this.noise(at, end).connect(hp);
    hp.connect(g);
    this.out(g, 0.7, 0.12);
  }

  /** Metallic escapement tick: a tiny ring-modulated click. */
  tick(at: number, vol: number) {
    const end = at + 0.15;
    const a = this.osc('square', 3150, at, end);
    const b = this.osc('square', 4730, at, end);
    const rm = this.ctx.createGain();
    rm.gain.value = 0;
    b.connect(rm.gain);
    a.connect(rm);
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 5200;
    bp.Q.value = 3;
    const g = this.env(at, 0.001, vol, 0.018, end);
    rm.connect(bp);
    bp.connect(g);
    this.out(g, 0.6, 0.3, 0.2);
  }

  tom(at: number, vol: number, f: number) {
    const end = at + 0.4;
    const o = this.osc('sine', f * 1.6, at, end);
    o.frequency.exponentialRampToValueAtTime(f, at + 0.12);
    const g = this.env(at, 0.002, vol, 0.1, end);
    o.connect(g);
    this.out(g, 0.8, 0.3);
  }

  /** Rising noise sweep into the dimensional break. */
  riser(at: number, dur: number, vol: number) {
    const end = at + dur;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 2;
    bp.frequency.setValueAtTime(300, at);
    bp.frequency.exponentialRampToValueAtTime(9000, end);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, end - 0.02);
    g.gain.linearRampToValueAtTime(0.0001, end + 0.05);
    this.noise(at, end).connect(bp);
    bp.connect(g);
    this.out(g, 0.6, 0.6);
  }

  /** Sub drop + noise burst + bell cluster at the moment reality breaks. */
  impact(at: number, vol: number) {
    const end = at + 3;
    const o = this.osc('sine', 70, at, end);
    o.frequency.exponentialRampToValueAtTime(28, at + 2.2);
    const g = this.env(at, 0.004, vol, 0.9, end);
    o.connect(g);
    this.out(g, 1, 0.3);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(6000, at);
    lp.frequency.exponentialRampToValueAtTime(200, at + 1.5);
    const ng = this.env(at, 0.002, vol * 0.5, 0.4, end);
    this.noise(at, end).connect(lp);
    lp.connect(ng);
    this.out(ng, 0.6, 0.9);
  }
}
