/**
 * "Grand": the additive piano voice (12 stretched partials, two detuned oscillators per partial,
 * velocity brightness, independent partial decay). All voices of one bus are computed by a single
 * AudioWorklet node, so a chord or a ringing pedal adds no Web Audio nodes.
 *
 * Live playback posts each note to the node as the scheduler reaches it (the scheduler runs ahead
 * of the audio clock, so the message always arrives before the note is due). Offline renders hand
 * the processor the whole note list at construction, so a render never depends on message timing.
 */
import type { VoiceHandle, VoiceShape } from './synth';

/** Relative partial amplitudes (h = 1…12). */
export const GRAND_PARTIALS = [1.0, 0.49, 0.26, 0.12, 0.08, 0.068, 0.035, 0.021, 0.01, 0.015, 0.006, 0.003];
export const GRAND_INHARMONICITY = 0.000105;
/** Output scale per voice at velocity 1 (keeps headroom for a ringing chord plus the melody). */
export const GRAND_LEVEL = 0.36;

interface GrandNote {
  type: 'note';
  id: number;
  midi: number;
  /** 0–1. */
  vel: number;
  when: number;
  /** Seconds until the key is released (the tail decays after it). */
  dur: number;
  /** Release rate multiplier (1 = 11 s⁻¹). */
  releaseScale: number;
  /** Decay rate multiplier (1 = as specified, < 1 rings longer). */
  decayScale: number;
}

const PROCESSOR = `
const A = ${JSON.stringify(GRAND_PARTIALS)};
const B = ${GRAND_INHARMONICITY};
const LEVEL = ${GRAND_LEVEL};
const MAX_VOICES = 64;
class GrandProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.pending = [];
    this.voices = [];
    this.stops = new Map();
    const notes = options && options.processorOptions && options.processorOptions.notes;
    if (notes) for (const n of notes) this.queue(n);
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'note') this.queue(m);
      else if (m.type === 'stop') this.stop(m.id, m.at, m.fade);
    };
  }
  queue(n) {
    let i = this.pending.length;
    while (i > 0 && this.pending[i - 1].when > n.when) i--;
    this.pending.splice(i, 0, n);
  }
  stop(id, at, fade) {
    const p = this.pending.findIndex((n) => n.id === id);
    if (p >= 0 && this.pending[p].when >= at) { this.pending.splice(p, 1); return; }
    const v = this.voices.find((x) => x.id === id);
    if (v) { v.killAt = Math.min(v.killAt, at); v.killRate = Math.exp(-1 / (Math.max(0.002, fade) * sampleRate)); }
    else this.stops.set(id, { at, fade });
  }
  start(n, offset) {
    const f0 = 440 * Math.pow(2, (n.midi - 69) / 12);
    const nyq = sampleRate * 0.5 * 0.96;
    const vel = Math.max(0.01, Math.min(1, n.vel));
    const parts = [];
    for (let h = 1; h <= A.length; h++) {
      const f = f0 * h * Math.sqrt(1 + B * (h * h - 1));
      if (f * 1.00125 >= nyq) break;
      const amp = A[h - 1] * Math.pow(vel, 0.31 * (h - 1));
      if (amp < 1e-5) continue;
      const rate = (0.68 + f0 / 830 + 0.31 * (h - 1)) * n.decayScale;
      const w1 = (2 * Math.PI * f) / sampleRate;
      const w2 = (2 * Math.PI * f * 1.00125) / sampleRate;
      parts.push({ amp, d: Math.exp(-rate / sampleRate), c1: Math.cos(w1), s1: Math.sin(w1), c2: Math.cos(w2), s2: Math.sin(w2), x1: 1, y1: 0, x2: 1, y2: 0, e: 1 });
    }
    if (this.voices.length >= MAX_VOICES) {
      // Never cut a voice mid-note: drop the quietest one that is already releasing.
      let q = -1, qv = Infinity;
      for (let i = 0; i < this.voices.length; i++) { const v = this.voices[i]; const lvl = v.gain * v.body * v.rel; if (v.released && lvl < qv) { qv = lvl; q = i; } }
      if (q >= 0) this.voices.splice(q, 1);
    }
    const s = this.stops.get(n.id);
    this.voices.push({
      id: n.id, parts, gain: vel * LEVEL, att: 1, attD: Math.exp(-370 / sampleRate), body: 1, bodyD: Math.exp(-9 / sampleRate),
      rel: 1, relD: Math.exp(-(11 * n.releaseScale) / sampleRate), released: false,
      offAt: n.when + Math.max(0.01, n.dur), killAt: s ? s.at : Infinity, killRate: s ? Math.exp(-1 / (Math.max(0.002, s.fade) * sampleRate)) : 1, kill: 1, startOffset: offset,
    });
    if (s) this.stops.delete(n.id);
  }
  process(inputs, outputs) {
    const out = outputs[0];
    const L = out[0];
    const len = L.length;
    const t0 = currentTime;
    const end = t0 + len / sampleRate;
    while (this.pending.length && this.pending[0].when < end) {
      const n = this.pending.shift();
      this.start(n, Math.max(0, Math.round((n.when - t0) * sampleRate)));
    }
    L.fill(0);
    const alive = [];
    for (const v of this.voices) {
      const from = v.startOffset; v.startOffset = 0;
      const offIdx = Math.round((v.offAt - t0) * sampleRate);
      const killIdx = Math.round((v.killAt - t0) * sampleRate);
      for (const p of v.parts) {
        let x1 = p.x1, y1 = p.y1, x2 = p.x2, y2 = p.y2, e = p.e;
        const c1 = p.c1, s1 = p.s1, c2 = p.c2, s2 = p.s2, d = p.d, a = p.amp;
        let att = v.att, body = v.body, rel = v.rel, kill = v.kill;
        for (let i = from; i < len; i++) {
          const nx1 = x1 * c1 - y1 * s1; y1 = y1 * c1 + x1 * s1; x1 = nx1;
          const nx2 = x2 * c2 - y2 * s2; y2 = y2 * c2 + x2 * s2; x2 = nx2;
          att *= v.attD; body *= v.bodyD; e *= d;
          if (i >= offIdx) rel *= v.relD;
          if (i >= killIdx) kill *= v.killRate;
          L[i] += a * e * (0.6 * y1 + 0.4 * y2) * (1 - att) * (0.69 + 0.31 * body) * rel * kill * v.gain;
        }
        // Renormalise the rotating phasors (keeps them on the unit circle).
        const k1 = 1.5 - 0.5 * (x1 * x1 + y1 * y1), k2 = 1.5 - 0.5 * (x2 * x2 + y2 * y2);
        p.x1 = x1 * k1; p.y1 = y1 * k1; p.x2 = x2 * k2; p.y2 = y2 * k2; p.e = e;
      }
      // Advance the shared envelopes once for the block.
      const n = len - from;
      v.att *= Math.pow(v.attD, n);
      v.body *= Math.pow(v.bodyD, n);
      const relN = Math.max(0, len - Math.max(from, offIdx));
      if (relN > 0) { v.rel *= Math.pow(v.relD, relN); v.released = true; }
      const killN = Math.max(0, len - Math.max(from, killIdx));
      if (killN > 0) v.kill *= Math.pow(v.killRate, killN);
      let peak = 0;
      for (const p of v.parts) peak += p.amp * p.e;
      if (peak * v.rel * v.kill * v.gain > 1e-5) alive.push(v);
    }
    this.voices = alive;
    for (let c = 1; c < out.length; c++) out[c].set(L);
    return true;
  }
}
registerProcessor('caroloke-grand', GrandProcessor);
`;

const ready = new WeakMap<BaseAudioContext, Promise<boolean>>();
const loaded = new WeakSet<BaseAudioContext>();

/** Loads the processor into a context once. Resolves false when AudioWorklet is unavailable. */
export function ensureGrand(ctx: BaseAudioContext): Promise<boolean> {
  let p = ready.get(ctx);
  if (!p) {
    p = (async () => {
      if (!ctx.audioWorklet || typeof AudioWorkletNode === 'undefined') return false;
      const url = URL.createObjectURL(new Blob([PROCESSOR], { type: 'application/javascript' }));
      try {
        await ctx.audioWorklet.addModule(url);
        loaded.add(ctx);
        return true;
      } catch {
        return false;
      } finally {
        URL.revokeObjectURL(url);
      }
    })();
    ready.set(ctx, p);
  }
  return p;
}

export const grandReady = (ctx: BaseAudioContext) => loaded.has(ctx);

interface Bus {
  node: AudioWorkletNode | null;
  /** Offline renders: notes collected until flushGrand builds the node. */
  offline: GrandNote[] | null;
}
const buses = new WeakMap<BaseAudioContext, Map<AudioNode, Bus>>();
let nextId = 1;

const isOffline = (ctx: BaseAudioContext) => typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;

function busFor(ctx: BaseAudioContext, dest: AudioNode): Bus {
  let m = buses.get(ctx);
  if (!m) {
    m = new Map();
    buses.set(ctx, m);
  }
  let b = m.get(dest);
  if (!b) {
    if (isOffline(ctx)) b = { node: null, offline: [] };
    else {
      const node = new AudioWorkletNode(ctx, 'caroloke-grand', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [1] });
      node.connect(dest);
      b = { node, offline: null };
    }
    m.set(dest, b);
  }
  return b;
}

/** Offline renders: builds each bus's processor with its full note list. Call before rendering. */
export function flushGrand(ctx: BaseAudioContext) {
  const m = buses.get(ctx);
  if (!m) return;
  for (const [dest, b] of m) {
    if (!b.offline || b.node) continue;
    const node = new AudioWorkletNode(ctx, 'caroloke-grand', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: { notes: b.offline },
    });
    node.connect(dest);
    b.node = node;
  }
}

/** Plays one note on the additive piano. `velocity` is MIDI 1–127. */
export function grandNote(ctx: BaseAudioContext, dest: AudioNode, midi: number, velocity: number, when: number, dur: number, shape?: VoiceShape): VoiceHandle {
  const b = busFor(ctx, dest);
  const id = nextId++;
  const note: GrandNote = {
    type: 'note',
    id,
    midi,
    vel: Math.max(1, Math.min(127, velocity)) / 127,
    when,
    dur: Math.max(0.02, dur),
    // A final note ('ring') is let go slowly, like lifting the pedal at the very end.
    releaseScale: shape?.tech === 'ring' ? 0.24 : shape?.releaseTime ? Math.max(0.25, Math.min(4, 0.09 / shape.releaseTime)) : 1,
    decayScale: shape?.decayScale ? Math.max(0.4, Math.min(2.5, 1 / shape.decayScale)) : 1,
  };
  if (b.offline) b.offline.push(note);
  else b.node?.port.postMessage(note);
  // Audible until the release tail falls below −60 dB (11 s⁻¹ → ~0.63 s).
  const end = when + note.dur + 0.7 / note.releaseScale;
  let stopped = false;
  return {
    when,
    end,
    stop(at: number, fade = 0.012) {
      if (stopped || !b.node) return;
      stopped = true;
      b.node.port.postMessage({ type: 'stop', id, at: Math.max(at, ctx.currentTime), fade });
    },
  };
}
