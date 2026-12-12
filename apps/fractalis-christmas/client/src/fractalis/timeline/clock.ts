/**
 * The shared timeline clock. While audio is running, the AudioContext is the master clock so that
 * visuals and music can never drift apart; otherwise performance.now() drives it.
 */
export class Clock {
  private startWall = 0;
  private offset = 0;
  private running = false;
  private audioCtx: AudioContext | null = null;
  private startAudio = 0;
  /** Seconds. */
  duration = 90;
  // Smoothed visual clock (see visualTime).
  private vt = 0;
  private vtWall = -1;

  attachAudio(ctx: AudioContext | null) {
    const t = this.time;
    this.audioCtx = ctx;
    this.seek(t);
  }

  private now(): number {
    return this.audioCtx && this.audioCtx.state === 'running' ? this.audioCtx.currentTime : performance.now() / 1000;
  }

  get time(): number {
    if (!this.running) return this.offset;
    const base = this.audioCtx && this.audioCtx.state === 'running' ? this.startAudio : this.startWall;
    return Math.min(this.offset + (this.now() - base), this.duration);
  }

  /**
   * Timeline time for drawing a frame at display time `nowMs` (the rAF timestamp). AudioContext
   * time moves in buffer-sized jumps (tens of ms on some systems), which makes motion stutter even
   * at a steady frame rate. This advances by the display's own even steps and is pulled gently
   * towards the master clock, snapping only if they drift apart by more than ~0.1 s.
   */
  visualTime(nowMs: number): number {
    const raw = this.time;
    if (!this.running || this.vtWall < 0) {
      this.vt = raw;
      this.vtWall = nowMs;
      return raw;
    }
    const predicted = this.vt + (nowMs - this.vtWall) / 1000;
    const err = raw - predicted;
    this.vt = Math.abs(err) > 0.12 ? raw : predicted + err * 0.06;
    this.vtWall = nowMs;
    return Math.min(Math.max(this.vt, 0), this.duration);
  }

  get playing(): boolean {
    return this.running;
  }

  play() {
    if (this.running) return;
    this.vtWall = -1;
    this.startWall = performance.now() / 1000;
    this.startAudio = this.audioCtx ? this.audioCtx.currentTime : 0;
    this.running = true;
  }

  pause() {
    if (!this.running) return;
    this.vtWall = -1;
    this.offset = this.time;
    this.running = false;
  }

  seek(t: number) {
    this.vtWall = -1;
    this.offset = Math.max(0, Math.min(t, this.duration));
    this.startWall = performance.now() / 1000;
    this.startAudio = this.audioCtx ? this.audioCtx.currentTime : 0;
  }

  /** Audio-context time corresponding to timeline time `t` (for sample-accurate scheduling). */
  audioTimeFor(t: number): number {
    if (!this.audioCtx) return 0;
    return this.startAudio + (t - this.offset);
  }
}
