import { CameraTrack } from './camera/choreography';
import type { CameraState } from './camera/camera';
import { cloneParams, type FractalParams, type ScalarKey } from './fractal/params';
import type { PresetKey } from './scenes/presets';
import { QUALITY_TIERS, Renderer, type FrameState } from './render/Renderer';
import { DEFAULT_JOURNEY } from './scenes/defaultJourney';
import { Clock } from './timeline/clock';
import { fxAt, invalidateAct, locate, paramsAt } from './timeline/evaluate';
import { actStarts, journeyDuration, type Journey } from './timeline/journey';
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
  /** 0..1 while the flight is planned and quality calibrated before playback; null otherwise. */
  preparing: number | null;
  qualityTier: number;
  /** Recent frame times in ms (oldest first), for the FPS meter. */
  frameTimes: number[];
}

export interface QualityHint {
  scale: number;
  tier: number;
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Picks the best tier that still reaches a decent resolution within the frame budget. */
function planFor(msAtProbe: number, probeScale: number, minScale: number, budgetMs: number): QualityHint {
  const overhead = 1.2;
  const base = Math.max(0.05, msAtProbe - overhead) / (probeScale * probeScale);
  for (let t = 0; t < QUALITY_TIERS.length; t++) {
    const cost = QUALITY_TIERS[t]?.cost ?? 1;
    const s = Math.sqrt(Math.max(0.5, budgetMs - overhead) / (base * cost));
    if (s >= 0.6 || t === QUALITY_TIERS.length - 1) return { scale: Math.min(1, Math.max(minScale, s)), tier: t };
  }
  return { scale: minScale, tier: QUALITY_TIERS.length - 1 };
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
  preparing: number | null = null;
  /** Per-act starting quality, measured before playback so the film starts at the right level. */
  private qualityPlan: QualityHint[] | null = null;
  private preparedRevision = -1;
  private hintedAct = -1;
  private prepareRun: Promise<void> | null = null;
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
      if (!this.frozen && this.preparing === null && this.renderer?.shouldRender(now)) this.frame(now);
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
      preparing: this.preparing,
      qualityTier: this.renderer?.stats.tier ?? 0,
      frameTimes: this.renderer?.recentFrameTimes() ?? [],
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
    // The audio clock advances in buffer-sized steps; the visual clock follows it smoothly.
    let t = this.clock.visualTime(now);
    if (this.state === 'playing' && this.clock.time >= this.clock.duration - 1e-3) {
      this.clock.pause();
      this.state = 'ended';
      this.soundtrack?.stop();
      this.emit(true);
    }
    // Before the film begins, the opening crystal turns slowly in darkness (time keeps flowing
    // for its spin while the timeline holds at 0).
    if (this.state === 'idle') t = 0;
    else if (this.qualityPlan && this.hintedAct === -1) {
      // Start (or re-start after a seek) at the calibrated level; from then on the controller
      // steers gently, so act boundaries never cause a visible jump in sharpness.
      const idx = locate(this.journey, t).index;
      const hint = this.qualityPlan[idx];
      this.hintedAct = idx;
      if (hint) r.applyHint(hint);
    }
    this.track.bakeUntil(t + 3, 4);
    const fs = this.frameState(t);
    if (this.state === 'idle') fs.time = performance.now() / 1000;
    this.lastFrame = fs;
    r.render(fs, now);
    this.emit();
  }

  /**
   * Everything that can be done ahead of time without rendering the film: plan the whole camera
   * flight, compile and warm the shaders, and measure each act once so playback starts at a
   * resolution and quality tier the GPU can hold in real time.
   */
  prepare(): Promise<void> {
    if (this.preparedRevision === this.revision && this.qualityPlan) return Promise.resolve();
    if (this.prepareRun) return this.prepareRun;
    const run = this.runPrepare().finally(() => {
      this.prepareRun = null;
    });
    this.prepareRun = run;
    return run;
  }

  private async runPrepare() {
    const r = this.renderer;
    if (!r) return;
    const rev = this.revision;
    const j = this.journey;
    const dur = journeyDuration(j);
    this.preparing = 0;
    this.emit(true);
    await nextFrame();
    for (let t = 0; t <= dur + 1; t += 5) {
      this.track.bakeUntil(t);
      this.preparing = 0.5 * Math.min(1, t / dur);
      this.emit(true);
      await nextFrame();
    }
    const starts = actStarts(j);
    const probe = 0.25;
    const plan: QualityHint[] = [];
    let slowDevice = false;
    // Warm-up draw: drivers often finish compiling on first use.
    r.measure(this.frameState(0), 0.1, 0);
    for (let i = 0; i < j.acts.length; i++) {
      const act = j.acts[i];
      const st = starts[i] ?? 0;
      if (!act) continue;
      if (slowDevice) {
        plan.push({ scale: r.minScale, tier: QUALITY_TIERS.length - 1 });
        continue;
      }
      const samples = [st + Math.min(act.transitionIn, act.duration) * 0.5, st + act.duration * 0.8];
      let worst = 0;
      for (const t of samples) {
        const fs = this.frameState(Math.min(t, dur - 0.01));
        fs.fade = 1;
        worst = Math.max(worst, r.measure(fs, probe, 0));
      }
      // A single probe this slow means the device will sit at the bottom of the ladder anyway.
      if (worst > 400) slowDevice = true;
      plan.push(planFor(worst, probe, r.minScale, r.frameBudget));
      this.preparing = 0.5 + 0.5 * ((i + 1) / j.acts.length);
      this.emit(true);
      await nextFrame();
    }
    if (rev !== this.revision) {
      this.preparing = null;
      this.emit(true);
      return;
    }
    this.qualityPlan = plan;
    this.preparedRevision = rev;
    this.hintedAct = -1;
    this.preparing = null;
    r.resetTiming();
    this.emit(true);
  }

  async play() {
    // Unlock audio inside the click, before any await, so the browser allows it.
    if (this.soundtrack && !this.muted) this.soundtrack.unlock();
    await this.prepare();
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
    this.hintedAct = -1;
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
    this.qualityPlan = null;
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
