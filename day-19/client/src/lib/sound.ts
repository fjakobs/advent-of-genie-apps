import { useSyncExternalStore } from 'react';

/** Procedural sound effects (Web Audio). No audio files. Off by default. */

const KEY = 'poker-night:sound';
const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;

export function setSoundEnabled(on: boolean) {
  localStorage.setItem(KEY, on ? '1' : '0');
  if (on && !ctx) ctx = new AudioContext();
  listeners.forEach((l) => l());
}

export function useSoundEnabled(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => localStorage.getItem(KEY) === '1',
  );
}

function audio(): AudioContext | null {
  if (localStorage.getItem(KEY) !== '1') return null;
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function noiseBurst(a: AudioContext, duration: number, freq: number, gain: number, delay = 0) {
  const len = Math.floor(a.sampleRate * duration);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = a.createBufferSource();
  src.buffer = buf;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 1.2;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(a.destination);
  src.start(a.currentTime + delay);
}

function tone(a: AudioContext, freq: number, duration: number, gain: number, delay = 0, type: OscillatorType = 'sine') {
  const osc = a.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const g = a.createGain();
  const t = a.currentTime + delay;
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  osc.connect(g).connect(a.destination);
  osc.start(t);
  osc.stop(t + duration + 0.05);
}

export const sfx = {
  deal() {
    const a = audio();
    if (a) noiseBurst(a, 0.09, 2400, 0.25);
  },
  flip() {
    const a = audio();
    if (a) noiseBurst(a, 0.06, 3200, 0.3);
  },
  chips(count = 3) {
    const a = audio();
    if (!a) return;
    for (let i = 0; i < Math.min(count, 6); i++) {
      tone(a, 2600 + Math.random() * 900, 0.05, 0.08, i * 0.035, 'triangle');
      noiseBurst(a, 0.03, 5000, 0.12, i * 0.035);
    }
  },
  check() {
    const a = audio();
    if (!a) return;
    noiseBurst(a, 0.04, 400, 0.5);
    noiseBurst(a, 0.04, 400, 0.4, 0.12);
  },
  fold() {
    const a = audio();
    if (a) noiseBurst(a, 0.16, 1200, 0.18);
  },
  memory() {
    const a = audio();
    if (a) tone(a, 1318, 0.25, 0.05, 0, 'sine');
  },
  win() {
    const a = audio();
    if (!a) return;
    [784, 988, 1175, 1568].forEach((f, i) => tone(a, f, 0.5, 0.07, i * 0.11, 'sine'));
    [1568, 2093].forEach((f, i) => tone(a, f, 0.9, 0.04, 0.5 + i * 0.08, 'triangle'));
  },
};
