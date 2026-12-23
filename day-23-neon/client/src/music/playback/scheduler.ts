/**
 * Pure look-ahead scheduler. It never reads a UI timer: the caller passes the audio clock on each
 * tick and the scheduler emits notes whose audio start falls inside the horizon. Every pass start
 * is computed from one base time by formula, so loops never accumulate drift, and each note is
 * keyed per pass so it can never be attacked twice.
 */
import type { ArrangedEvent, Seat } from '../arrangement/arrange';

export const TICK_MS = 25;
export const HORIZON_S = 0.12;

/** One played span of song time, optionally preceded by count-in clicks. */
export interface Segment {
  /** Song seconds at speed 1 (written tempo). */
  start: number;
  end: number;
  countInBeats: number;
  /** Seconds per count-in beat at speed 1. */
  beatSec: number;
  /** Play the guide in this pass. */
  guide: boolean;
  label?: string;
}

export interface Program {
  segments: Segment[];
  /** How many times the segment list plays; Infinity loops until stopped. */
  repeat: number;
}

export interface PlaybackControls {
  /** 0.5–1.25; tempo only, pitch unchanged. */
  speed: number;
  /** Semitones, applied to pitched events at schedule time. */
  transpose: number;
}

export interface ScheduledNote {
  key: string;
  eventId: string;
  seat: Seat | 'click';
  midi: number;
  velocity: number;
  percussion: boolean;
  /** Audio-clock start and duration (seconds). */
  when: number;
  dur: number;
  pass: number;
  /** Song seconds this note represents (negative inside a count-in, relative to the segment). */
  songT: number;
  downbeat?: boolean;
  /** Playing technique (style arrangements). */
  tech?: string;
  /** Echo delay in audio seconds (speed applied). */
  echo?: number;
}

export interface Position {
  pass: number;
  segment: number;
  /** Song seconds; during count-in it is < segment.start. */
  songT: number;
  inCountIn: boolean;
  /** Count-in beat number (1-based) while counting in. */
  countBeat?: number;
  finished: boolean;
}

interface PassInfo {
  pass: number;
  segIndex: number;
  seg: Segment;
  /** Audio time the pass (its count-in) starts. */
  audioStart: number;
  countInSec: number;
}

export class Scheduler {
  private events: ArrangedEvent[];
  private program: Program;
  private controls: PlaybackControls;
  private base = 0;
  /** Song-span seconds (speed 1) that elapse before `base` maps to; used when re-basing. */
  private baseSpan = 0;
  private emitted = new Set<string>();
  private pass = 0;
  private cursor = 0;
  private clicksDone = 0;
  private resumeAt: number | null = null;
  private readonly spans: number[];
  private readonly cycleSpan: number;
  private readonly prefix: number[];
  private readonly byId: Map<string, ArrangedEvent>;
  isGuideEnabled: () => boolean = () => true;

  constructor(events: ArrangedEvent[], program: Program, controls: PlaybackControls) {
    this.events = [...events].sort((a, b) => a.t - b.t || a.midi - b.midi);
    this.byId = new Map(this.events.map((e) => [e.id, e]));
    this.program = program;
    this.controls = { ...controls };
    this.spans = program.segments.map((s) => s.countInBeats * s.beatSec + (s.end - s.start));
    this.prefix = [];
    let acc = 0;
    for (const s of this.spans) {
      this.prefix.push(acc);
      acc += s;
    }
    this.cycleSpan = acc;
  }

  get speed() {
    return this.controls.speed;
  }
  get transpose() {
    return this.controls.transpose;
  }
  get totalPasses() {
    return this.program.segments.length * this.program.repeat;
  }

  /** Start at audio time `when`. `offsetSong` optionally starts inside the first segment, skipping its count-in. */
  start(when: number, offsetSong?: number): void {
    this.base = when;
    this.baseSpan = 0;
    this.emitted.clear();
    this.pass = 0;
    this.clicksDone = 0;
    const seg = this.program.segments[0];
    if (seg && offsetSong !== undefined && offsetSong > seg.start) {
      // Begin mid-segment: shift the base so offsetSong lands at `when`.
      const intoPass = seg.countInBeats * seg.beatSec + (offsetSong - seg.start);
      this.base = when - intoPass / this.controls.speed;
      this.clicksDone = seg.countInBeats;
      this.resumeAt = offsetSong;
    } else {
      this.resumeAt = null;
    }
    this.cursor = this.firstIndexAtOrAfter(this.resumeAt ?? seg?.start ?? 0);
  }

  private firstIndexAtOrAfter(t: number): number {
    let lo = 0;
    let hi = this.events.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((this.events[mid]?.t ?? Infinity) < t - 1e-9) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** Exact audio start of pass `p` (its count-in), from the base by formula. */
  passInfo(p: number): PassInfo | undefined {
    const n = this.program.segments.length;
    if (n === 0 || p >= this.totalPasses) return undefined;
    const segIndex = p % n;
    const cycle = Math.floor(p / n);
    const seg = this.program.segments[segIndex];
    if (!seg) return undefined;
    const span = cycle * this.cycleSpan + (this.prefix[segIndex] ?? 0) - this.baseSpan;
    return {
      pass: p,
      segIndex,
      seg,
      audioStart: this.base + span / this.controls.speed,
      countInSec: seg.countInBeats * seg.beatSec,
    };
  }

  /** Maps a song time inside pass `p` to audio time. */
  audioAt(p: number, songT: number): number {
    const info = this.passInfo(p);
    if (!info) return Infinity;
    return info.audioStart + (info.countInSec + (songT - info.seg.start)) / this.controls.speed;
  }

  /** Audio time at which the program ends. */
  endTime(): number {
    if (!Number.isFinite(this.program.repeat)) return Infinity;
    const last = this.totalPasses - 1;
    const info = this.passInfo(last);
    return info ? this.audioAt(last, info.seg.end) : this.base;
  }

  /** Where the given audio time falls (use the audible time for animation). */
  positionAt(audioTime: number): Position {
    let p = Math.max(0, this.pass - 1);
    // Walk back if needed (audible time lags the scheduling frontier).
    while (p > 0 && (this.passInfo(p)?.audioStart ?? 0) > audioTime) p--;
    while (p + 1 < this.totalPasses && (this.passInfo(p + 1)?.audioStart ?? Infinity) <= audioTime) p++;
    const info = this.passInfo(p);
    if (!info) return { pass: 0, segment: 0, songT: 0, inCountIn: false, finished: true };
    const elapsed = (audioTime - info.audioStart) * this.controls.speed;
    const songT = info.seg.start + elapsed - info.countInSec;
    const finished = p === this.totalPasses - 1 && songT >= info.seg.end;
    const inCountIn = elapsed < info.countInSec;
    return {
      pass: p,
      segment: info.segIndex,
      songT: Math.min(songT, info.seg.end),
      inCountIn,
      countBeat: inCountIn ? Math.floor(elapsed / info.seg.beatSec) + 1 : undefined,
      finished,
    };
  }

  /** Emits every note whose audio start is before now + horizon and that has not been emitted. */
  tick(now: number, horizon = HORIZON_S): ScheduledNote[] {
    const out: ScheduledNote[] = [];
    const until = now + horizon;
    for (let guard = 0; guard < 10_000; guard++) {
      const info = this.passInfo(this.pass);
      if (!info) break;
      const { seg } = info;
      // Count-in clicks.
      while (this.clicksDone < seg.countInBeats) {
        const k = this.clicksDone;
        const when = info.audioStart + (k * seg.beatSec) / this.controls.speed;
        if (when >= until) return out;
        this.clicksDone++;
        const key = `click:${this.pass}:${k}`;
        if (this.emitted.has(key)) continue;
        this.emitted.add(key);
        out.push({
          key,
          eventId: key,
          seat: 'click',
          midi: k === 0 ? 1 : 0,
          velocity: k === 0 ? 100 : 80,
          percussion: true,
          when,
          dur: 0.05,
          pass: this.pass,
          songT: seg.start - (seg.countInBeats - k) * seg.beatSec,
          downbeat: k === 0,
        });
      }
      // Notes in [seg.start, seg.end).
      while (this.cursor < this.events.length) {
        const e = this.events[this.cursor];
        if (!e || e.t >= seg.end - 1e-9) break;
        const when = this.audioAt(this.pass, e.t);
        if (when >= until) return out;
        this.cursor++;
        if (e.t < seg.start - 1e-9) continue;
        if (e.seat === 'guide' && !seg.guide) continue;
        if (e.doublesGuide && (!seg.guide || !this.isGuideEnabled())) continue;
        const key = `${e.id}#${this.pass}`;
        if (this.emitted.has(key)) continue;
        this.emitted.add(key);
        const songEnd = Math.min(e.t + e.dur, seg.end);
        out.push({
          key,
          eventId: e.id,
          seat: e.seat,
          midi: e.percussion ? e.midi : e.midi + this.controls.transpose,
          velocity: e.velocity,
          percussion: e.percussion,
          when,
          dur: Math.max(0.02, (songEnd - e.t) / this.controls.speed),
          pass: this.pass,
          songT: e.t,
          ...(e.tech ? { tech: e.tech } : {}),
          ...(e.echo ? { echo: e.echo / this.controls.speed } : {}),
        });
      }
      // Pass finished: move to the next one (its start comes from the formula, not from timing).
      const segEndAudio = this.audioAt(this.pass, seg.end);
      if (this.cursor < this.events.length && segEndAudio >= until) return out;
      if (this.pass + 1 >= this.totalPasses) return out;
      this.pass++;
      this.clicksDone = 0;
      this.resumeAt = null;
      const next = this.passInfo(this.pass);
      this.cursor = this.firstIndexAtOrAfter(next?.seg.start ?? 0);
      // Forget keys from older passes to bound memory on long loops.
      if (this.emitted.size > 5000) {
        const keep = `#${this.pass}`;
        for (const k of this.emitted) if (!k.endsWith(keep)) this.emitted.delete(k);
      }
    }
    return out;
  }

  /**
   * Change speed or transpose mid-play. Keeps the song position at `now` fixed, re-bases the
   * clock and rewinds the cursor so queued (not yet started) notes are rescheduled. The caller
   * must cancel voices queued after `now` first.
   */
  retime(now: number, controls: Partial<PlaybackControls>): void {
    const pos = this.positionAt(now);
    const pInfo = this.passInfo(pos.pass);
    if (!pInfo) return;
    const n = this.program.segments.length;
    const cycle = Math.floor(pos.pass / n);
    const spanToPass = cycle * this.cycleSpan + (this.prefix[pos.segment] ?? 0);
    const intoPass = (now - pInfo.audioStart) * this.controls.speed;
    this.controls = { ...this.controls, ...controls };
    this.baseSpan = spanToPass + intoPass;
    this.base = now;
    // Rewind to the first not-yet-started item in the current pass.
    this.pass = pos.pass;
    const seg = pInfo.seg;
    const startedBeats = Math.min(seg.countInBeats, Math.floor(intoPass / seg.beatSec + 1e-9) + 1);
    this.clicksDone = pos.inCountIn ? startedBeats : seg.countInBeats;
    this.cursor = this.firstIndexAtOrAfter(pos.inCountIn ? seg.start : pos.songT + 1e-6);
    // Allow rescheduling of everything queued after `now` (the caller cancelled those voices).
    for (const k of [...this.emitted]) {
      if (k.startsWith('click:')) {
        const [, passStr, beatStr] = k.split(':');
        const p = Number(passStr);
        if (p > pos.pass || (p === pos.pass && Number(beatStr) >= this.clicksDone)) this.emitted.delete(k);
        continue;
      }
      const cut = k.lastIndexOf('#');
      const p = Number(k.slice(cut + 1));
      if (p > pos.pass) {
        this.emitted.delete(k);
        continue;
      }
      const ev = this.byId.get(k.slice(0, cut));
      if (p === pos.pass && ev && (pos.inCountIn || ev.t > pos.songT + 1e-6)) this.emitted.delete(k);
    }
  }
}

/** Count-in for an entry: beats from the previous downbeat (at least two), on the beat grid. */
export function entryCountIn(
  beats: { sec: number; number: number }[],
  entrySec: number,
  beatsPerBar: number,
  fallbackBeatSec: number
): { countInBeats: number; beatSec: number; leadIn: number } {
  let prev = beats[0];
  let idx = 0;
  beats.forEach((b, i) => {
    if (b.sec <= entrySec + 1e-6) {
      prev = b;
      idx = i;
    }
  });
  const next = beats[idx + 1];
  const beatSec = prev && next ? next.sec - prev.sec : fallbackBeatSec;
  if (!prev) return { countInBeats: beatsPerBar, beatSec, leadIn: 0 };
  const onBeat = Math.abs(prev.sec - entrySec) < 1e-6;
  let count = prev.number - 1 + (onBeat ? 0 : 1);
  if (count < 2) count += beatsPerBar;
  // Off-beat entries: the song part before the entry (up to the beat) is played as lead-in.
  return { countInBeats: count, beatSec, leadIn: onBeat ? 0 : entrySec - prev.sec };
}
