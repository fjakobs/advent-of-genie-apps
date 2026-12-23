/**
 * Browser playback engine: one AudioContext clock, a 25 ms pump feeding the pure Scheduler
 * with a 120 ms horizon, per-seat buses for the instrument mixer, and the audible playhead
 * (output latency accounted where the browser reports it) for every animation.
 */
import type { Arrangement, InstrumentKind, Seat } from '../arrangement/arrange';
import {
  HORIZON_S,
  Scheduler,
  TICK_MS,
  type PlaybackControls,
  type Position,
  type Program,
  type ScheduledNote,
} from '../playback/scheduler';
import { buildMaster, playVoice, type MasterChain, type VoiceHandle } from './synth';
import { ensureGrand } from './grand';
import { buildBuses, resetDucks, seatGain, voiceNote, type BandBuses, type MixSnapshot, type Performer } from './render';

export interface SeatMix {
  level: number;
  muted: boolean;
  solo: boolean;
  kind: InstrumentKind;
}

export type EngineState = 'idle' | 'playing' | 'paused' | 'ended';

interface Live {
  note: ScheduledNote;
  voice: VoiceHandle;
}

type Listener = () => void;

/** Unprefixed AudioContext (Safari 14.1+, all current browsers). */
function audioContextCtor(): typeof AudioContext | undefined {
  return typeof window.AudioContext === 'function' ? window.AudioContext : undefined;
}

export class CarolokeEngine {
  private ctx: AudioContext | null = null;
  private master: MasterChain | null = null;
  private buses = new Map<Seat | 'click', GainNode>();
  private band: BandBuses | null = null;
  private scheduler: Scheduler | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private live: Live[] = [];
  private listeners = new Set<Listener>();
  private arrangement: Arrangement | null = null;
  private program: Program | null = null;
  private pausedAt: { pass: number; songT: number } | null = null;
  state: EngineState = 'idle';
  controls: PlaybackControls = { speed: 1, transpose: 0 };
  mix = new Map<Seat, SeatMix>();
  guideLevel = 0.75;
  clickLevel = 0.6;
  /** Measured once: seconds between scheduling and hearing (reported in the self-test). */
  latency = 0;
  /** Performance layer applied to every note (null shaper = exactly as written). */
  performer: Performer = { shaper: null };
  /** The additive piano processor finished loading (or failed and falls back). */
  private grandChecked = false;
  /** Bumped by every play/stop so a deferred start never fires after the singer moved on. */
  private playToken = 0;

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private emit() {
    for (const fn of this.listeners) fn();
  }

  /** Creates/resumes the context inside a user gesture (iOS needs a sound played in the gesture). */
  unlock(): AudioContext {
    if (!this.ctx) {
      const Ctor = audioContextCtor();
      if (!Ctor) throw new Error('This browser has no Web Audio support.');
      this.ctx = new Ctor({ latencyHint: 'interactive' });
      this.master = buildMaster(this.ctx);
      const ctx = this.ctx;
      void ensureGrand(ctx).then(() => (this.grandChecked = true));
      this.band = buildBuses(this.ctx, this.master.input);
      this.band.duckOn = this.arrangement?.duck ?? false;
      this.buses = this.band.buses;
      this.applyMix();
      const silent = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = silent;
      src.connect(this.ctx.destination);
      src.start();
    }
    if (this.ctx.state !== 'running') void this.ctx.resume();
    this.latency = (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0);
    return this.ctx;
  }

  load(arrangement: Arrangement) {
    this.stop();
    this.arrangement = arrangement;
    if (this.band) this.band.duckOn = arrangement.duck ?? false;
    const prev = this.mix;
    this.mix = new Map();
    for (const t of arrangement.tracks) {
      const old = prev.get(t.seat);
      this.mix.set(t.seat, {
        level: old?.level ?? t.level,
        muted: old?.muted ?? false,
        solo: false,
        kind: old?.kind ?? t.kind,
      });
    }
    this.applyMix();
    this.emit();
  }

  /** True when the browser is holding audio back until the next tap. */
  get blocked(): boolean {
    return !!this.ctx && this.ctx.state === 'suspended' && this.state === 'playing';
  }

  /** Audio time currently reaching the listener's ears. */
  audibleTime(): number {
    const ctx = this.ctx;
    if (!ctx) return 0;
    if (typeof ctx.getOutputTimestamp === 'function') {
      const ts = ctx.getOutputTimestamp();
      if (ts.contextTime !== undefined && ts.performanceTime !== undefined && ts.contextTime > 0) {
        return ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
      }
    }
    return ctx.currentTime - (ctx.outputLatency || 0) - (ctx.baseLatency || 0);
  }

  position(): Position | null {
    if (this.state === 'paused' && this.pausedAt) {
      return { pass: this.pausedAt.pass, segment: 0, songT: this.pausedAt.songT, inCountIn: false, finished: false };
    }
    if (!this.scheduler || this.state !== 'playing') return null;
    return this.scheduler.positionAt(this.audibleTime());
  }

  isAudible(seat: Seat | 'click'): boolean {
    if (seat === 'click') return true;
    const m = this.mix.get(seat);
    if (!m || m.muted) return false;
    const anySolo = [...this.mix.values()].some((x) => x.solo);
    if (anySolo && !m.solo) return false;
    return seat === 'guide' ? this.guideLevel > 0 : m.level > 0;
  }

  /** Notes sounding at the audible playhead on unmuted seats (drives the instrument animation). */
  activeNotes(): ScheduledNote[] {
    const t = this.audibleTime();
    return this.live
      .filter((l) => l.note.when <= t && t < l.note.when + Math.max(l.note.dur, 0.12) && this.isAudible(l.note.seat))
      .map((l) => l.note);
  }

  play(program: Program, opts?: { offsetSong?: number }) {
    const ctx = this.unlock();
    const token = ++this.playToken;
    if (!this.grandChecked && [...this.mix.values()].some((m) => m.kind === 'grand')) {
      // The piano processor loads once per context (a few ms): start as soon as it is in.
      void ensureGrand(ctx).then(() => {
        this.grandChecked = true;
        if (token === this.playToken) this.play(program, opts);
      });
      return;
    }
    this.cancel(ctx.currentTime, true);
    this.program = program;
    this.scheduler = new Scheduler(this.arrangement?.tracks.flatMap((t) => t.events) ?? [], program, this.controls);
    this.scheduler.isGuideEnabled = () => this.isAudible('guide');
    const startAt = ctx.currentTime + 0.06;
    this.scheduler.start(startAt, opts?.offsetSong);
    this.state = 'playing';
    this.pausedAt = null;
    this.pump();
    if (!this.timer) this.timer = setInterval(() => this.pump(), TICK_MS);
    this.emit();
  }

  /** Scheduling pump. It only moves the scheduler forward; every sound starts on the audio clock. */
  private pump() {
    const ctx = this.ctx;
    const s = this.scheduler;
    if (!ctx || !s || this.state !== 'playing') return;
    const notes = s.tick(ctx.currentTime, HORIZON_S);
    for (const note of notes) {
      const bus = this.buses.get(note.seat);
      if (!bus) continue;
      const kind = note.seat === 'click' ? 'click' : (this.mix.get(note.seat)?.kind ?? 'piano');
      const voice = voiceNote(ctx, bus, kind, note, this.performer.shaper, ctx.currentTime, this.band ?? undefined);
      this.live.push({ note, voice });
    }
    const now = ctx.currentTime;
    this.live = this.live.filter((l) => l.voice.end > now - 0.5);
    if (now > s.endTime() + 0.3) {
      this.state = 'ended';
      this.stopTimer();
      this.emit();
    }
  }

  /** Cancels queued voices; sounding voices get a tiny fade when `all` is set. */
  private cancel(now: number, all: boolean) {
    const keep: Live[] = [];
    for (const l of this.live) {
      if (l.voice.when > now) l.voice.stop(now);
      else if (all) l.voice.stop(now, 0.015);
      else keep.push(l);
    }
    this.live = keep;
    if (all && this.band) resetDucks(this.band, now);
  }

  pause() {
    this.playToken++;
    const ctx = this.ctx;
    if (!ctx || !this.scheduler || this.state !== 'playing') return;
    const pos = this.scheduler.positionAt(this.audibleTime());
    this.pausedAt = { pass: pos.pass, songT: pos.songT };
    this.cancel(ctx.currentTime, true);
    this.state = 'paused';
    this.stopTimer();
    this.emit();
  }

  /** Resume exactly where paused (no count-in), keeping the remaining passes of the program. */
  resume() {
    if (this.state !== 'paused' || !this.program || !this.pausedAt) return;
    const { pass, songT } = this.pausedAt;
    const segs = this.program.segments;
    const n = segs.length;
    const finite = Number.isFinite(this.program.repeat);
    const count = finite ? this.program.repeat * n - pass : n;
    const seq: Program = {
      segments: Array.from({ length: Math.max(1, count) }, (_, k) => segs[(pass + k) % n]).filter(
        (x): x is NonNullable<typeof x> => !!x
      ),
      repeat: finite ? 1 : Infinity,
    };
    this.play(seq, { offsetSong: songT });
  }

  stop() {
    this.playToken++;
    if (this.ctx) this.cancel(this.ctx.currentTime, true);
    this.stopTimer();
    this.scheduler = null;
    this.state = 'idle';
    this.pausedAt = null;
    this.emit();
  }

  private stopTimer() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Speed/key change mid-play: cancel queued sounds, re-base the clock, reschedule. */
  setControls(c: Partial<PlaybackControls>) {
    this.controls = { ...this.controls, ...c };
    const ctx = this.ctx;
    if (ctx && this.scheduler && this.state === 'playing') {
      const now = ctx.currentTime + 0.01;
      this.cancel(now, c.transpose !== undefined);
      this.scheduler.retime(now, this.controls);
      this.pump();
    }
    this.emit();
  }

  setSeat(seat: Seat, patch: Partial<SeatMix>) {
    const m = this.mix.get(seat);
    if (!m) return;
    const kindChanged = patch.kind && patch.kind !== m.kind;
    this.mix.set(seat, { ...m, ...patch });
    if (patch.solo) for (const [k, v] of this.mix) if (k !== seat) this.mix.set(k, { ...v, solo: false });
    this.applyMix();
    if (kindChanged && this.state === 'playing' && this.ctx) {
      // Arrangement change: swap voices for queued notes of that seat.
      const now = this.ctx.currentTime;
      for (const l of this.live) if (l.note.seat === seat && l.voice.when > now) l.voice.stop(now);
      this.live = this.live.filter((l) => !(l.note.seat === seat && l.voice.when > now));
      this.scheduler?.retime(now + 0.01, this.controls);
      this.pump();
    }
    this.emit();
  }

  setGuideLevel(level: number) {
    this.guideLevel = Math.max(0, Math.min(1, level));
    this.applyMix();
    this.emit();
  }

  private applyMix() {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const snap = this.mixSnapshot();
    for (const [seat, bus] of this.buses) bus.gain.setTargetAtTime(seatGain(seat, snap, this.performer.balance), now, 0.012);
    const room = this.performer.room ?? 'hall';
    this.master?.setRoom(room, this.performer.wet ?? (room === 'studio' ? 0.18 : 0.16), now);
  }

  /** Current mixer state, as the offline renderer needs it. */
  mixSnapshot(): MixSnapshot {
    return { seats: Object.fromEntries([...this.mix].map(([k, m]) => [k, { ...m }])), guideLevel: this.guideLevel, clickLevel: this.clickLevel };
  }

  /** Installs a performance layer for live playback (applies from the next scheduled note). */
  setPerformer(p: Performer) {
    this.performer = p;
    this.applyMix();
    if (this.ctx && this.scheduler && this.state === 'playing') {
      const now = this.ctx.currentTime + 0.01;
      this.cancel(now, false);
      this.scheduler.retime(now, this.controls);
      this.pump();
    }
    this.emit();
  }

  /** Final master output for a capture tap (null before the first gesture). */
  outputTap(): { ctx: AudioContext; node: AudioNode } | null {
    return this.ctx && this.master ? { ctx: this.ctx, node: this.master.output } : null;
  }

  /** "Hear my first note": plays the pitch on the guide voice even when the guide is off. */
  playNote(midi: number, seconds = 1.2, voiceKind?: InstrumentKind) {
    const ctx = this.unlock();
    const master = this.master;
    if (!master) return;
    const kind = voiceKind ?? this.mix.get('guide')?.kind ?? 'guideFlute';
    const g = ctx.createGain();
    g.gain.value = 1.1;
    g.connect(master.input);
    const v = playVoice(ctx, g, kind, midi + this.controls.transpose, 96, ctx.currentTime + 0.03, seconds);
    setTimeout(() => g.disconnect(), (seconds + 1) * 1000);
    return v;
  }

  dispose() {
    this.stop();
    void this.ctx?.close();
    this.ctx = null;
  }
}
