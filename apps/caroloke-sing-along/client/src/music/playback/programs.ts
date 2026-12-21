/** Builds scheduler programs for the practice actions: whole song, from a line, loop, teach. */
import type { PerformanceTimeline } from '../performance/timeline';
import { entryCountIn, type Program, type Segment } from './scheduler';

function beatSecAt(tl: PerformanceTimeline): number {
  const b0 = tl.beats[0];
  const b1 = tl.beats[1];
  if (b0 && b1) return b1.sec - b0.sec;
  const qpm = tl.tempo[0]?.qpm ?? 120;
  return ((tl.beatQ.n / tl.beatQ.d) * 60) / qpm;
}

/** Segment that starts with a counted entry at `entrySec` and plays to `end`. */
export function entrySegment(
  tl: PerformanceTimeline,
  entrySec: number,
  end: number,
  guide = true,
  label?: string
): Segment {
  const c = entryCountIn(tl.beats, entrySec, tl.beatsPerBar, beatSecAt(tl));
  return { start: entrySec - c.leadIn, end, countInBeats: c.countInBeats, beatSec: c.beatSec, guide, label };
}

/** Where line `i` ends for looping: the next line's start (or the end of the music). */
export function lineEnd(tl: PerformanceTimeline, i: number): number {
  return tl.phrases[i + 1]?.startSec ?? tl.durationSec;
}

export function wholeSong(tl: PerformanceTimeline, countIn = true): Program {
  const seg = countIn
    ? entrySegment(tl, 0, tl.durationSec, true, 'song')
    : { start: 0, end: tl.durationSec, countInBeats: 0, beatSec: beatSecAt(tl), guide: true };
  return { segments: [seg], repeat: 1 };
}

export function fromLine(tl: PerformanceTimeline, i: number): Program {
  const ph = tl.phrases[i];
  if (!ph) return wholeSong(tl);
  return { segments: [entrySegment(tl, ph.startSec, tl.durationSec, true, `from-${ph.id}`)], repeat: 1 };
}

export function fromLyric(tl: PerformanceTimeline, lyricId: string): Program {
  const ly = tl.lyrics.find((l) => l.id === lyricId);
  if (!ly) return wholeSong(tl);
  return { segments: [entrySegment(tl, ly.startSec, tl.durationSec, true, `from-${ly.id}`)], repeat: 1 };
}

/** Loop lines first..last (inclusive). Each pass gets a count-in cue. */
export function loopLines(tl: PerformanceTimeline, first: number, last: number, repeat = Infinity): Program {
  const ph = tl.phrases[first];
  if (!ph) return wholeSong(tl);
  return { segments: [entrySegment(tl, ph.startSec, lineEnd(tl, last), true, `loop-${first}-${last}`)], repeat };
}

/** "Teach me this line": once with the guide, a cued entry, then again with just the backing. */
export function teachLine(tl: PerformanceTimeline, i: number): Program {
  const ph = tl.phrases[i];
  if (!ph) return wholeSong(tl);
  const end = lineEnd(tl, i);
  return {
    segments: [
      entrySegment(tl, ph.startSec, end, true, 'teach-listen'),
      entrySegment(tl, ph.startSec, end, false, 'teach-sing'),
    ],
    repeat: 1,
  };
}
