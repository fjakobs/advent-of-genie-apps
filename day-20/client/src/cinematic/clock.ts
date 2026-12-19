/** Playback clock for the looping cinematic: play/pause, seek and speed. */
export class PlaybackClock {
  time = 0;
  playing = true;
  rate = 1;
  duration: number;
  /** Running time that never wraps or pauses, for ambient animation. */
  ambient = 0;

  constructor(duration: number) {
    this.duration = duration;
  }

  /** Advances by `dt` wall seconds (clamped so a background tab doesn't jump). */
  tick(dt: number): number {
    const step = Math.min(Math.max(dt, 0), 0.1);
    this.ambient += step;
    if (this.playing) this.time = this.wrap(this.time + step * this.rate);
    return step;
  }

  seek(t: number): void {
    this.time = this.wrap(t);
  }

  wrap(t: number): number {
    const d = this.duration;
    return ((t % d) + d) % d;
  }
}
