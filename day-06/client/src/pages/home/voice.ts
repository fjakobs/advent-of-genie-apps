import { useEffect, useRef, useState } from 'react';
import type { Speaker } from './data';

const STORAGE_KEY = 'elf-council-voice';

/** Each speaker's voice character: which of the available voices, and how high and fast it speaks. */
const character: Record<Speaker, { slot: number; pitch: number; rate: number }> = {
  penny: { slot: 0, pitch: 1.05, rate: 1.0 },
  sparky: { slot: 1, pitch: 1.4, rate: 1.08 },
  holly: { slot: 2, pitch: 1.15, rate: 0.95 },
  dash: { slot: 3, pitch: 0.8, rate: 0.97 },
  jingles: { slot: 4, pitch: 1.5, rate: 1.0 },
  santa: { slot: 5, pitch: 0.6, rate: 0.9 },
};

// macOS novelty voices (singing, whispering, robots) make the elves hard to understand.
const NOVELTY =
  /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|pipe organ|superstar|trinoids|whisper|wobble|zarvox|deranged|hysterical|princess)\b/i;

export const voiceSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

function usableVoices(): SpeechSynthesisVoice[] {
  if (!voiceSupported()) return [];
  const all = window.speechSynthesis.getVoices();
  const en = all.filter((v) => v.lang.toLowerCase().startsWith('en') && !NOVELTY.test(v.name));
  const pool = en.length > 0 ? en : all;
  // Voices installed on the device first: they don't cut out on long lines.
  return [...pool].sort((a, b) => Number(b.localService) - Number(a.localService));
}

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

function writeStored(on: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // Private mode: the choice just isn't remembered.
  }
}

/** Splits a statement into sentence-sized pieces with their start offsets; some browsers stop long utterances after about 15 seconds. */
function chunks(text: string): { text: string; start: number }[] {
  const out: { text: string; start: number }[] = [];
  const re = /[^.!?;]+[.!?;]*\s*/g;
  let bufStart = 0;
  let buf = '';
  let m = re.exec(text);
  if (!m) return [{ text, start: 0 }];
  while (m) {
    if (buf && (buf + m[0]).length > 180) {
      out.push({ text: buf, start: bufStart });
      bufStart = m.index;
      buf = m[0];
    } else {
      if (!buf) bufStart = m.index;
      buf += m[0];
    }
    m = re.exec(text);
  }
  if (buf.trim()) out.push({ text: buf, start: bufStart });
  return out;
}

export type VoiceLine = { id: string; speaker: Speaker; text: string };
/** How far the current line has been read: characters up to `end` are spoken. */
export type VoiceProgress = { id: string; end: number };

/** Reads council lines aloud and reports who is speaking and how far they've got. Off until the user turns it on. */
export function useVoice() {
  const supported = voiceSupported();
  const [enabled, setEnabled] = useState<boolean>(() => supported && readStored());
  const [current, setCurrent] = useState<VoiceLine | null>(null);
  const [progress, setProgress] = useState<VoiceProgress | null>(null);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => usableVoices());
  const tokenRef = useRef(0);

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const onChange = () => setVoices(usableVoices());
    synth.addEventListener('voiceschanged', onChange);
    return () => {
      synth.removeEventListener('voiceschanged', onChange);
      synth.cancel();
    };
  }, [supported]);

  const say = (line: VoiceLine, onDone?: () => void) => {
    const synth = window.speechSynthesis;
    const token = tokenRef.current;
    const c = character[line.speaker];
    const voice = voices.length > 0 ? voices[c.slot % voices.length] : undefined;
    const pieces = chunks(line.text);
    const finish = () => {
      setCurrent((cur) => (cur?.id === line.id ? null : cur));
      // Only a line that played to the end (not one Santa cut off) moves the council on.
      if (tokenRef.current === token) onDone?.();
    };
    pieces.forEach((piece, i) => {
      const u = new SpeechSynthesisUtterance(piece.text);
      if (voice) u.voice = voice;
      u.lang = voice?.lang ?? 'en-US';
      u.pitch = c.pitch;
      u.rate = c.rate;
      u.volume = 1;
      u.onstart = () => {
        if (i === 0) setCurrent(line);
        setProgress({ id: line.id, end: piece.start });
      };
      u.onboundary = (e) => {
        if (e.name !== 'word') return;
        const rest = piece.text.slice(e.charIndex);
        const word = /^\S+/.exec(rest)?.[0].length ?? 0;
        setProgress({ id: line.id, end: piece.start + e.charIndex + word });
      };
      if (i === pieces.length - 1) {
        u.onend = () => {
          setProgress({ id: line.id, end: line.text.length });
          finish();
        };
        u.onerror = () => finish();
      }
      synth.speak(u);
    });
    // Chrome sometimes leaves speech paused; nudge it.
    if (synth.paused) synth.resume();
  };

  const speak = (line: VoiceLine, onDone?: () => void) => {
    if (supported && enabled) say(line, onDone);
  };

  const stop = () => {
    if (!supported) return;
    tokenRef.current += 1;
    window.speechSynthesis.cancel();
    setCurrent(null);
    setProgress(null);
  };

  /** Turns voices on or off. `greet` says a short hello so the user hears it working. */
  const toggle = (greet: boolean) => {
    const next = !enabled;
    setEnabled(next);
    writeStored(next);
    stop();
    if (next && greet && supported) {
      say({ id: 'voice-check', speaker: 'santa', text: 'Ho ho ho! The council will speak aloud.' });
    }
  };

  return { supported, enabled, toggle, speak, stop, current, progress };
}
