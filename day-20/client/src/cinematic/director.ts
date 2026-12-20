import * as THREE from 'three';
import { Soundtrack } from '../audio/soundtrack';
import { Engine } from '../engine/Engine';
import { clamp, smoothstep } from '../engine/noise';
import { WORLD_RING, nextWorld, prevWorld, type WorldId, type WorldParams } from '../engine/types';
import { SplineView } from '../editor/spline-view';
import { defaultParams, type SceneSettings } from '../editor/settings-store';
import { createAlpineVillage } from '../scenes/alpineVillage';
import { createClockworkWorkshop } from '../scenes/clockworkWorkshop';
import { createFrozenKingdom } from '../scenes/frozenKingdom';
import { PlaybackClock } from './clock';
import { defaultTrack } from './default-track';
import { TrackSampler, cloneTrack, sortKeys, type Track, type TrackKey } from './track';

export type CameraMode = 'cinematic' | 'free';

export interface DirectorState {
  time: number;
  duration: number;
  playing: boolean;
  rate: number;
  world: WorldId;
  mode: CameraMode;
  fps: number;
  pixelRatio: number;
  keyCount: number;
  activeKey: number;
  audio: boolean;
  muted: boolean;
  /** Bumps whenever the camera path changes. */
  revision: number;
}

/**
 * Runs the show: owns the engine, plays the camera track, drives the
 * soundtrack mix, and offers a free-fly camera for authoring keys.
 */
export class Director {
  readonly engine: Engine;
  readonly clock: PlaybackClock;
  readonly sampler: TrackSampler;
  readonly audio = new Soundtrack();
  params: Record<WorldId, WorldParams> = defaultParams();
  mode: CameraMode = 'cinematic';
  effects = true;

  private readonly canvas: HTMLCanvasElement;
  private readonly spline: SplineView;
  private raf = 0;
  private last = 0;
  private listeners = new Set<(s: DirectorState) => void>();
  private lastEmit = 0;
  private crossings: { time: number; to: WorldId }[] = [];
  private prevTime = 0;
  private prevWorld: WorldId = 'workshop';
  private muted = false;
  private revision = 0;
  private readonly keys = new Set<string>();
  private yaw = 0;
  private pitch = 0;
  private dragging: { x: number; y: number } | null = null;
  private readonly cleanup: (() => void)[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.engine = new Engine(canvas, {
      alpine: createAlpineVillage,
      frozen: createFrozenKingdom,
      workshop: createClockworkWorkshop,
    });
    const track = defaultTrack();
    this.clock = new PlaybackClock(track.duration);
    const engine = this.engine;
    this.sampler = new TrackSampler(track, {
      link: (host) => engine.links[host],
      globe: (host) => engine.worlds[host].globe,
    });
    this.spline = new SplineView(engine.worlds);
    this.trackChanged();
    this.bindInput();
  }

  // ---- lifecycle -----------------------------------------------------------

  start(): void {
    const loop = (now: number): void => {
      this.raf = requestAnimationFrame(loop);
      const dt = this.last ? (now - this.last) / 1000 : 1 / 60;
      this.last = now;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  resize(w: number, h: number): void {
    this.engine.resize(w, h);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    this.audio.stop();
    this.spline.dispose();
    this.engine.dispose();
    this.listeners.clear();
  }

  subscribe(fn: (s: DirectorState) => void): () => void {
    this.listeners.add(fn);
    fn(this.state());
    return () => this.listeners.delete(fn);
  }

  state(): DirectorState {
    const t = this.clock.time;
    return {
      time: t,
      duration: this.clock.duration,
      playing: this.clock.playing,
      rate: this.clock.rate,
      world: this.engine.current,
      mode: this.mode,
      fps: this.engine.stats.fps,
      pixelRatio: this.engine.stats.pixelRatio,
      keyCount: this.sampler.track.keys.length,
      activeKey: this.sampler.segmentAt(t),
      audio: this.audio.started,
      muted: this.muted,
      revision: this.revision,
    };
  }

  private emit(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastEmit < 200) return;
    this.lastEmit = now;
    const s = this.state();
    this.listeners.forEach((fn) => fn(s));
  }

  // ---- per frame -------------------------------------------------------------

  private frame(dt: number): void {
    const step = this.clock.tick(dt);
    const engine = this.engine;
    if (this.mode === 'cinematic') {
      const pose = this.sampler.sample(this.clock.time);
      engine.setPose(pose);
      this.cueWhooshes();
    } else {
      this.fly(step);
      const sample = this.sampler.sample(this.clock.time);
      this.spline.setPlayhead(sample.world, sample.position);
    }
    if (engine.current !== this.prevWorld) {
      if (this.mode === 'free') this.audio.whoosh();
      this.prevWorld = engine.current;
    }
    engine.render(this.clock.ambient, step, this.effects);
    this.mixAudio();
    this.prevTime = this.clock.time;
    this.emit();
  }

  private cueWhooshes(): void {
    if (!this.clock.playing) return;
    const lead = 0.85;
    const a = this.prevTime;
    const b = this.clock.time;
    for (const c of this.crossings) {
      const cue = this.clock.wrap(c.time - lead * this.clock.rate);
      const passed = a <= b ? cue > a && cue <= b : cue > a || cue <= b;
      if (passed && Math.abs(b - a) < 1) this.audio.whoosh();
    }
  }

  private mixAudio(): void {
    const e = this.engine;
    const world = e.worlds[e.current];
    const g = world.globe;
    const outside = e.camera.position.distanceTo(g.center) / g.radius - 1;
    const toward = 1 - smoothstep(0, 2.5, outside);
    const w: Record<WorldId, number> = { alpine: 0, frozen: 0, workshop: 0 };
    w[e.current] += 1 - toward * 0.6;
    w[nextWorld(e.current)] += toward * 0.6;
    this.audio.setMix(w);
  }

  // ---- playback --------------------------------------------------------------

  setPlaying(p: boolean): void {
    this.clock.playing = p;
    this.emit(true);
  }

  seek(t: number): void {
    this.clock.seek(t);
    this.prevTime = this.clock.time;
    this.emit(true);
  }

  setRate(r: number): void {
    this.clock.rate = r;
    this.emit(true);
  }

  async enableAudio(): Promise<void> {
    await this.audio.start();
    this.audio.setMuted(this.muted);
    this.emit(true);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    this.audio.setMuted(m);
    this.emit(true);
  }

  setMode(mode: CameraMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    if (mode === 'free') {
      const eul = new THREE.Euler().setFromQuaternion(this.engine.camera.quaternion, 'YXZ');
      this.yaw = eul.y;
      this.pitch = eul.x;
    }
    this.spline.setVisible(mode === 'free');
    this.emit(true);
  }

  // ---- authoring -------------------------------------------------------------

  get track(): Track {
    return this.sampler.track;
  }

  /** Adds (or replaces, within 0.3 s) a key at the playhead from the free camera. */
  addKeyHere(): void {
    const cam = this.engine.camera;
    const world = this.engine.current;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const scale = this.engine.worlds[world].entry.radius * 0.05;
    const key: TrackKey = {
      world,
      time: this.clock.time,
      position: cam.position.clone(),
      target: cam.position.clone().addScaledVector(forward, scale),
      fov: cam.fov,
      roll: 0,
    };
    const keys = this.sampler.track.keys;
    const near = keys.findIndex((k) => Math.abs(k.time - key.time) < 0.3);
    if (near >= 0) keys[near] = key;
    else keys.push(key);
    this.trackChanged();
  }

  removeKey(i: number): void {
    if (this.sampler.track.keys.length <= 2) return;
    this.sampler.track.keys.splice(i, 1);
    this.trackChanged();
  }

  setKeyTime(i: number, time: number): void {
    const k = this.sampler.track.keys[i];
    if (!k) return;
    k.time = clamp(time, 0, this.clock.duration - 0.01);
    this.trackChanged();
  }

  /** Puts the free camera exactly where key `i` looks from. */
  viewKey(i: number): void {
    const k = this.sampler.track.keys[i];
    if (!k) return;
    this.seek(k.time);
    this.setMode('free');
    this.engine.setPose({ world: k.world, position: k.position, target: k.target, fov: k.fov, roll: k.roll, allowExit: false });
    const eul = new THREE.Euler().setFromQuaternion(this.engine.camera.quaternion, 'YXZ');
    this.yaw = eul.y;
    this.pitch = eul.x;
  }

  setParams(id: WorldId, p: WorldParams): void {
    this.params = { ...this.params, [id]: { ...p } };
    this.engine.setParams(id, p);
    for (const w of WORLD_RING) this.engine.worlds[w].shadowsDirty = true;
  }

  applySettings(s: SceneSettings): void {
    this.sampler.track = cloneTrack(s.track);
    this.clock.duration = s.track.duration;
    for (const id of WORLD_RING) this.setParams(id, s.params[id]);
    this.trackChanged();
  }

  resetToDefault(): void {
    this.applySettings({ track: defaultTrack(), params: defaultParams() });
  }

  settings(): SceneSettings {
    return { track: cloneTrack(this.sampler.track), params: this.params };
  }

  /** Stretches of the loop spent in each world, split at the glass crossings. */
  chapters(): { start: number; end: number; world: WorldId }[] {
    const d = this.clock.duration;
    const cs = [...this.crossings].sort((a, b) => a.time - b.time);
    const last = cs[cs.length - 1];
    if (!last) {
      const first = this.sampler.track.keys[0];
      return [{ start: 0, end: d, world: first ? first.world : 'workshop' }];
    }
    const out: { start: number; end: number; world: WorldId }[] = [];
    let start = 0;
    let world: WorldId = last.to;
    for (const c of cs) {
      if (c.time > start) out.push({ start, end: c.time, world });
      start = c.time;
      world = c.to;
    }
    out.push({ start, end: d, world });
    return out;
  }

  private trackChanged(): void {
    sortKeys(this.sampler.track);
    this.revision++;
    this.crossings = this.sampler.crossings();
    this.spline.rebuild(this.sampler);
    this.emit(true);
  }

  // ---- free-fly camera -----------------------------------------------------

  private bindInput(): void {
    const c = this.canvas;
    const down = (e: PointerEvent): void => {
      if (this.mode !== 'free') return;
      this.dragging = { x: e.clientX, y: e.clientY };
      c.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragging.x;
      const dy = e.clientY - this.dragging.y;
      this.dragging = { x: e.clientX, y: e.clientY };
      this.yaw -= dx * 0.004;
      this.pitch = clamp(this.pitch - dy * 0.004, -1.5, 1.5);
    };
    const up = (e: PointerEvent): void => {
      this.dragging = null;
      if (c.hasPointerCapture(e.pointerId)) c.releasePointerCapture(e.pointerId);
    };
    const kd = (e: KeyboardEvent): void => {
      if (this.mode !== 'free') return;
      const el = e.target;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return;
      this.keys.add(e.code);
    };
    const ku = (e: KeyboardEvent): void => {
      this.keys.delete(e.code);
    };
    const blur = (): void => this.keys.clear();
    c.addEventListener('pointerdown', down);
    c.addEventListener('pointermove', move);
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    window.addEventListener('blur', blur);
    this.cleanup.push(() => {
      c.removeEventListener('pointerdown', down);
      c.removeEventListener('pointermove', move);
      c.removeEventListener('pointerup', up);
      c.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
      window.removeEventListener('blur', blur);
    });
  }

  /** Moves the free camera along a held direction, e.g. from on-screen buttons. */
  nudge(code: string, held: boolean): void {
    if (held) this.keys.add(code);
    else this.keys.delete(code);
  }

  private fly(dt: number): void {
    const e = this.engine;
    const cam = e.camera;
    const world = e.worlds[e.current];
    const g = world.globe;
    cam.quaternion.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
    const k = this.keys;
    const dir = new THREE.Vector3(
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0),
      (k.has('KeyE') || k.has('PageUp') ? 1 : 0) - (k.has('KeyQ') || k.has('PageDown') ? 1 : 0),
      (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0),
    );
    if (dir.lengthSq() > 0) {
      const base = world.entry.radius * 0.06;
      const gap = cam.position.distanceTo(g.center) - g.radius;
      let speed = clamp(gap * 0.8, g.radius * 0.25, base);
      if (k.has('ShiftLeft') || k.has('ShiftRight')) speed *= 4;
      dir.normalize().applyQuaternion(cam.quaternion).multiplyScalar(speed * dt);
      cam.position.add(dir);
    }
    cam.updateMatrixWorld(true);
    let changed = e.resolveCrossing();
    // Flying out past a world's edge lands you outside the globe that holds it.
    const entry = e.worlds[e.current].entry;
    if (cam.position.distanceTo(entry.origin) > entry.radius * 1.02) {
      const host = prevWorld(e.current);
      const link = e.links[host];
      cam.position.applyMatrix4(link.M);
      cam.quaternion.premultiply(link.q);
      e.current = host;
      cam.updateMatrixWorld(true);
      changed = true;
    }
    if (changed) {
      const eul = new THREE.Euler().setFromQuaternion(cam.quaternion, 'YXZ');
      this.yaw = eul.y;
      this.pitch = eul.x;
    }
  }
}
