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

  get playing(): boolean {
    return this.running;
  }

  play() {
    if (this.running) return;
    this.startWall = performance.now() / 1000;
    this.startAudio = this.audioCtx ? this.audioCtx.currentTime : 0;
    this.running = true;
  }

  pause() {
    if (!this.running) return;
    this.offset = this.time;
    this.running = false;
  }

  seek(t: number) {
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
