/**
 * Expression layer: turns a PerformancePatch into a Performer the live player and the offline
 * renderer both use. It changes only how written notes are played (velocity, length, release,
 * attack, a bounded piano roll, balance and room). It never adds, drops or re-pitches a note,
 * and guide attacks never move. The EXACT patch yields a null shaper (bit-identical playback).
 */
import type { Arrangement, ArrangedEvent, Seat } from '../arrangement/arrange';
import type { PerformanceTimeline } from './timeline';
import type { Performer, Shaper } from '../audio/render';
import type { ScheduledNote } from '../playback/scheduler';
import { isExact, MAX_OFFSET_MS, type PerformancePatch } from '../../../../shared/audio/performance';

interface EventInfo {
  e: ArrangedEvent;
  /** Position inside its phrase, 0–1. */
  phrasePos: number;
  phraseIndex: number;
  onBeat: boolean;
  downbeat: boolean;
  /** Last bar of a section (cadence). */
  cadence: boolean;
  /** In the final return of the opening section. */
  inReturn: boolean;
  /** Same pitch as the previous note of its seat. */
  repeated: boolean;
  /** Next onset of the same seat (song seconds), for legato / sustain caps. */
  nextOnset: number | null;
  nextRepeated: boolean;
  /** Rank within a simultaneous chord of its seat (0 = lowest). */
  chordRank: number;
  /** Deterministic variation in [-1, 1]. */
  jitter: number;
}

function hash32(s: string, seed: number): number {
  let h = (seed ^ 0x811c9dc5) >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** Sections = form parts (A B A for the practice edition): two phrases each when the count is even. */
export function sectionsOf(tl: PerformanceTimeline): { label: string; start: number; end: number }[] {
  const ph = tl.phrases;
  if (ph.length >= 4 && ph.length % 2 === 0) {
    const out: { label: string; start: number; end: number }[] = [];
    for (let i = 0; i < ph.length; i += 2) {
      const a = ph[i];
      const b = ph[i + 1];
      if (!a || !b) continue;
      const first = ph[0];
      const same = i > 0 && first && a.text === first.text;
      out.push({ label: same ? `${out[0]?.label ?? 'A'}′` : String.fromCharCode(65 + out.filter((s) => !s.label.endsWith('′')).length), start: i === 0 ? 0 : a.startSec, end: b.endSec });
    }
    const last = out[out.length - 1];
    if (last) last.end = tl.durationSec;
    return out;
  }
  return ph.map((p, i) => ({ label: `Phrase ${i + 1}`, start: i === 0 ? 0 : p.startSec, end: i === ph.length - 1 ? tl.durationSec : p.endSec }));
}

function analyse(arrangement: Arrangement, tl: PerformanceTimeline, seed: number): Map<string, EventInfo> {
  const info = new Map<string, EventInfo>();
  const sections = sectionsOf(tl);
  const returnStart = sections.length >= 3 ? (sections[sections.length - 1]?.start ?? Infinity) : Infinity;
  const barSec = tl.beats.length > 1 ? ((tl.beats[1]?.sec ?? 0) - (tl.beats[0]?.sec ?? 0)) * tl.beatsPerBar : 2;
  const phraseAt = (t: number) => {
    let idx = 0;
    for (const [i, p] of tl.phrases.entries()) if (t + 1e-6 >= (i === 0 ? 0 : p.startSec)) idx = i;
    return idx;
  };
  for (const track of arrangement.tracks) {
    const evs = [...track.events].sort((a, b) => a.t - b.t || a.midi - b.midi);
    const onsets = [...new Set(evs.map((e) => Math.round(e.t * 1e6)))].sort((a, b) => a - b);
    let prevMidi: number | null = null;
    let prevT = -1;
    for (const [i, e] of evs.entries()) {
      const pi = phraseAt(e.t);
      const p = tl.phrases[pi];
      const pStart = pi === 0 ? 0 : (p?.startSec ?? 0);
      const pEnd = p?.endSec ?? tl.durationSec;
      const beat = tl.beats.find((b) => Math.abs(b.sec - e.t) < 0.002);
      const sec = sections.find((s) => e.t >= s.start - 1e-6 && e.t < s.end);
      const tKey = Math.round(e.t * 1e6);
      const nextKey = onsets.find((k) => k > tKey);
      const sameT = evs.filter((x) => Math.round(x.t * 1e6) === tKey);
      const next = evs.slice(i + 1).find((x) => Math.round(x.t * 1e6) > tKey);
      const repeated = prevMidi !== null && prevMidi === e.midi && prevT !== tKey;
      info.set(e.id, {
        e,
        phrasePos: Math.min(1, Math.max(0, (e.t - pStart) / Math.max(0.01, pEnd - pStart))),
        phraseIndex: pi,
        onBeat: !!beat,
        downbeat: !!beat?.downbeat,
        cadence: !!sec && e.t >= sec.end - barSec - 1e-6,
        inReturn: e.t >= returnStart - 1e-6,
        repeated,
        nextOnset: nextKey !== undefined ? nextKey / 1e6 : null,
        nextRepeated: !!next && next.midi === e.midi,
        chordRank: sameT.findIndex((x) => x.id === e.id),
        jitter: (hash32(e.id, seed) / 0xffffffff) * 2 - 1,
      });
      if (sameT.length === 1 || sameT[sameT.length - 1]?.id === e.id) {
        prevMidi = sameT.length === 1 ? e.midi : (sameT[sameT.length - 1]?.midi ?? e.midi);
        prevT = tKey;
      }
    }
  }
  return info;
}

/** Relative weight of one note (1 = as written). */
function weight(p: PerformancePatch, x: EventInfo, seat: Seat): number {
  const d = p.dynamics;
  let w = 1;
  // Phrase arc: swell to ~60 % of the phrase, then ease off.
  const arc = Math.sin(Math.PI * Math.min(1, x.phrasePos / 1.2)) - 0.45;
  w *= 1 + d.phraseArc * arc;
  if (x.downbeat) w *= 1 + d.downbeatAccent;
  else if (!x.onBeat) w *= 1 - d.weakBeatSoftening * 1.2;
  else w *= 1 - d.weakBeatSoftening * 0.6;
  if (x.inReturn) w *= 1 - d.returnSoftening;
  if (x.cadence) w *= 1 - d.cadenceSoftening;
  if (x.repeated || seat === 'drum') w *= 1 + d.repeatedNoteVariation * x.jitter;
  // The guide stays steady: it gets half of the shaping.
  if (seat === 'guide') w = 1 + (w - 1) * 0.5;
  return w;
}

export function buildPerformer(arrangement: Arrangement, tl: PerformanceTimeline, patch: PerformancePatch): Performer {
  const room = arrangement.room;
  if (isExact(patch)) return { shaper: null, ...(room ? { room } : {}) };
  const info = analyse(arrangement, tl, patch.seed);
  const shaper: Shaper = (note: ScheduledNote) => {
    const x = note.seat === 'click' ? undefined : info.get(note.eventId);
    if (!x || note.seat === 'click') return { velocity: note.velocity, when: note.when, dur: note.dur };
    const seat = note.seat;
    // Audio seconds per song second for this pass (speed).
    const k = x.e.dur > 0 ? note.dur / x.e.dur : 1;
    const velocity = Math.max(1, Math.min(127, Math.round(note.velocity * weight(patch, x, seat))));
    const gapToNext = x.nextOnset !== null ? Math.max(0, (x.nextOnset - (x.e.t + x.e.dur)) * k) : 0;
    const untilNext = x.nextOnset !== null ? (x.nextOnset - x.e.t) * k : Infinity;
    if (seat === 'guide') {
      // Every attack keeps the requested breath (a little more before a repeated pitch).
      const breath = (patch.guide.breathMs / 1000) * (x.nextRepeated ? 1.25 : 1);
      return { velocity, when: note.when, dur: note.dur + gapToNext * patch.guide.legato, shape: { attackScale: patch.guide.attackScale, breath } };
    }
    if (seat === 'piano') {
      const roll = Math.min(MAX_OFFSET_MS, patch.piano.rollMs) / 1000;
      const offset = Math.min(roll, x.chordRank * (roll / 3));
      const dur = Math.max(0.05, Math.min(note.dur * patch.piano.sustain, untilNext - offset + 0.02));
      return { velocity, when: note.when + offset, dur, shape: { releaseTime: patch.piano.releaseTime, decayScale: patch.piano.decayScale } };
    }
    if (seat === 'bass') {
      return { velocity, when: note.when, dur: Math.max(0.06, Math.min(note.dur * patch.bass.length, untilNext)), shape: { releaseTime: patch.bass.releaseTime } };
    }
    return { velocity, when: note.when, dur: note.dur };
  };
  const balance: Partial<Record<Seat, number>> = { ...patch.balance };
  return { shaper, balance, wet: patch.room.wet, ...(room ? { room } : {}) };
}
