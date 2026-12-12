import { CameraTrack } from './camera/choreography';
import type { CameraState } from './camera/camera';
import { cloneParams, type FractalParams, type ScalarKey } from './fractal/params';
import type { PresetKey } from './scenes/presets';
import { Renderer, type FrameState } from './render/Renderer';
import { DEFAULT_JOURNEY } from './scenes/defaultJourney';
import { Clock } from './timeline/clock';
import { fxAt, invalidateAct, locate, paramsAt } from './timeline/evaluate';
import { journeyDuration, type Journey } from './timeline/journey';
import { Soundtrack } from './audio/soundtrack';

export type PlayState = 'idle' | 'playing' | 'paused' | 'ended';

export interface EngineSnapshot {
  time: number;
  duration: number;
  state: PlayState;
  actIndex: number;
  actName: string;
  muted: boolean;
  fps: number;
  renderScale: number;
  journeyName: string;
  /** Bumped on every journey edit so studio views re-read it. */
  revision: number;
  error: string | null;
}

/**
 * The engine owns the frame loop. It is deliberately outside React: React only renders the thin
 * UI layer and subscribes to coarse snapshots. Model calls never happen here.
 */
export class Engine {
  journey: Journey = DEFAULT_JOURNEY;
  track = new CameraTrack(DEFAULT_JOURNEY);
  clock = new Clock();
  renderer: Renderer | null = null;
  soundtrack: Soundtrack | null = typeof AudioContext === 'undefined' ? null : new Soundtrack();
  revision = 0;
  error: string | null = null;
  state: PlayState = 'idle';
  muted = false;
  /** Studio: when set, replaces the choreographed camera. */
  cameraOverride: CameraState | null = null;
  /** Studio: applied on top of the timeline's params every frame. */
  paramOverride: Partial<FractalParams> | null = null;
  lastFrame: FrameState | null = null;
  private raf = 0;
  private listeners = new Set<() => void>();
  private lastEmit = 0;
  private snapshot: EngineSnapshot;
  /** When true the loop stops drawing (debug stills). */
  frozen = false;
  /** Automated-check mode: fixed low render scale. */
  agentMode = false;

  constructor() {
    this.clock.duration = journeyDuration(this.journey);
    this.snapshot = this.makeSnapshot();
  }

  attach(canvas: HTMLCanvasElement) {
    cancelAnimationFrame(this.raf);
    try {
      this.renderer = new Renderer(canvas);
      this.error = null;
    } catch (e) {
      this.renderer = null;
      this.error = e instanceof Error ? e.message : 'WebGL2 is not available in this browser.';
      this.emit(true);
      return;
    }
    if (this.agentMode) {
      this.renderer.adaptive = false;
      this.renderer.scale = 0.5;
    }
    this.track.bakeUntil(4);
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      if (!this.frozen) this.frame(now);
    };
    this.raf = requestAnimationFrame(loop);
  }

  detach() {
    cancelAnimationFrame(this.raf);
    this.renderer = null;
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getSnapshot = (): EngineSnapshot => this.snapshot;

  private makeSnapshot(): EngineSnapshot {
    const t = this.clock.time;
    const loc = locate(this.journey, t);
    return {
      time: t,
      duration: this.clock.duration,
      state: this.state,
      actIndex: loc.index,
      actName: loc.act.name,
      muted: this.muted,
      fps: this.renderer?.stats.fps ?? 0,
      renderScale: this.renderer?.stats.scale ?? 0,
      journeyName: this.journey.name,
      revision: this.revision,
      error: this.error,
    };
  }

  emit(force = false) {
    const now = performance.now();
    if (!force && now - this.lastEmit < 100) return;
    this.lastEmit = now;
    this.snapshot = this.makeSnapshot();
    this.listeners.forEach((l) => l());
  }

  /** Computes the full frame state for timeline time t. */
  frameState(t: number): FrameState {
    const j = this.journey;
    let params = paramsAt(j, t);
    if (this.paramOverride) params = { ...cloneParams(params), ...this.paramOverride };
    const fx = fxAt(j, t);
    const ctx = { params, time: t, tick: fx.tick, beat: fx.beat };
    const camera = this.cameraOverride ?? this.track.sampleGuarded(t, ctx);
    return {
      params,
      camera,
      time: t,
      beat: fx.beat,
      tick: fx.tick,
      warp: fx.warp,
      flash: fx.flash,
      chroma: fx.chroma,
      fade: this.state === 'idle' ? Math.min(1, performance.now() / 2500) : fx.fade,
    };
  }

  private frame(now: number) {
    const r = this.renderer;
    if (!r) return;
    let t = this.clock.time;
    if (this.state === 'playing' && t >= this.clock.duration - 1e-3) {
      this.clock.pause();
      this.state = 'ended';
      this.soundtrack?.stop();
      this.emit(true);
    }
    // Before the film begins, the opening crystal turns slowly in darkness (time keeps flowing
    // for its spin while the timeline holds at 0).
    if (this.state === 'idle') t = 0;
    this.track.bakeUntil(t + 3, 4);
    const fs = this.frameState(t);
    if (this.state === 'idle') fs.time = performance.now() / 1000;
    this.lastFrame = fs;
    r.render(fs, now);
    this.emit();
  }

  async play() {
    if (this.state === 'ended') this.clock.seek(0);
    if (this.soundtrack && !this.muted) {
      await this.soundtrack.start(this.journey, this.clock);
    }
    this.clock.play();
    this.renderer?.resetTiming();
    this.state = 'playing';
    this.emit(true);
  }

  pause() {
    this.clock.pause();
    this.soundtrack?.stop();
    this.state = 'paused';
    this.emit(true);
  }

  async replay() {
    this.soundtrack?.stop();
    this.clock.pause();
    this.clock.seek(0);
    this.state = 'paused';
    await this.play();
  }

  async seek(t: number) {
    const wasPlaying = this.state === 'playing';
    this.soundtrack?.stop();
    this.clock.pause();
    this.clock.seek(t);
    this.track.bakeUntil(t + 1);
    if (this.state === 'idle' || this.state === 'ended') this.state = 'paused';
    if (wasPlaying) await this.play();
    this.emit(true);
  }

  async setMuted(m: boolean) {
    this.muted = m;
    if (m) this.soundtrack?.stop();
    else if (this.state === 'playing' && this.soundtrack) {
      this.clock.pause();
      await this.soundtrack.start(this.journey, this.clock);
      this.clock.play();
    }
    this.emit(true);
  }

  /** Swaps in a new journey (AI direction, import, studio edits) and re-bakes its camera flight. */
  setJourney(j: Journey, restart = true) {
    this.journey = j;
    this.revision++;
    this.track = new CameraTrack(j);
    this.clock.duration = journeyDuration(j);
    this.track.bakeUntil(restart ? 4 : this.clock.time + 2);
    if (restart) {
      this.soundtrack?.stop();
      this.clock.pause();
      this.clock.seek(0);
      if (this.state !== 'idle') this.state = 'paused';
    }
    this.emit(true);
  }

  // ── Studio edits (all journey mutation goes through the engine) ──────────
  private rebakeTimer = 0;

  /** Sets one scalar parameter on an act; geometry edits re-plan the flight shortly after. */
  editActParam(actIndex: number, key: ScalarKey, value: number, geometry: boolean) {
    const act = this.journey.acts[actIndex];
    if (!act) return;
    act.overrides[key] = value;
    invalidateAct(act);
    if (geometry) {
      window.clearTimeout(this.rebakeTimer);
      this.rebakeTimer = window.setTimeout(() => this.rebake(), 300);
    }
    this.revision++;
    this.emit(true);
  }

  resetAct(actIndex: number) {
    const act = this.journey.acts[actIndex];
    if (!act) return;
    act.overrides = {};
    invalidateAct(act);
    this.rebake();
  }

  setActPreset(actIndex: number, preset: PresetKey) {
    const act = this.journey.acts[actIndex];
    if (!act) return;
    act.preset = preset;
    invalidateAct(act);
    this.rebake();
  }

  /** Studio free camera: null returns control to the choreography. */
  setCamera(cam: CameraState | null) {
    this.cameraOverride = cam;
    this.emit(true);
  }

  setRenderOptions(opts: { adaptive?: boolean; maxSteps?: number }) {
    const r = this.renderer;
    if (!r) return;
    if (opts.adaptive !== undefined) r.adaptive = opts.adaptive;
    if (opts.maxSteps !== undefined) r.maxSteps = Math.round(Math.min(300, Math.max(60, opts.maxSteps)));
    this.emit(true);
  }

  /** Re-bakes the camera after in-place edits to the journey (studio). */
  rebake() {
    this.revision++;
    this.track = new CameraTrack(this.journey);
    this.clock.duration = journeyDuration(this.journey);
    this.track.bakeUntil(this.clock.time + 2);
    this.emit(true);
  }

  /** Renders one still at timeline time t (studio previews and agent checks). */
  renderStill(t: number) {
    const r = this.renderer;
    if (!r) return;
    this.clock.seek(t);
    const fs = this.frameState(t);
    this.lastFrame = fs;
    r.render(fs, performance.now());
    r.gl.finish();
  }
}

export const engine = new Engine();
