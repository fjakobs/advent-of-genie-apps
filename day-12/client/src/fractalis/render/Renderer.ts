import { gearTwist, lightDirection, type FractalParams } from '../fractal/params';
import { cameraBasis, type CameraState } from '../camera/camera';
import { BRIGHT_FS, COMPOSITE_FS, DOWN_FS, FULLSCREEN_VS, MARCH_FS, UP_FS } from './shaders';

/** Everything the renderer needs for one frame. Produced by the timeline, never by React. */
export interface FrameState {
  params: FractalParams;
  camera: CameraState;
  time: number;
  /** 0..~0.5, a slow breath (≈ 9 s) that swells glow; deliberately not tied to the music. */
  beat: number;
  /** Clockwork phase (advances smoothly with time); see gearTwist. */
  tick: number;
  warp: number;
  flash: number;
  chroma: number;
  /** 1 = visible, 0 = black. */
  fade: number;
}

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  w: number;
  h: number;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;

interface Program {
  prog: WebGLProgram;
  u: Uniforms;
}

const BLOOM_LEVELS = 5;

export interface RenderStats {
  fps: number;
  frameMs: number;
  scale: number;
  tier: number;
  width: number;
  height: number;
}

/**
 * Quality ladder, best first. When adaptive, the renderer trades resolution first, then these:
 * march steps, shadow steps, reflection steps and the hit-epsilon multiplier ("detail").
 * `cost` is the measured-ish relative GPU cost per pixel, used by calibration.
 */
export const QUALITY_TIERS = [
  { name: 'Cinematic', steps: 160, shadow: 28, refl: 56, detail: 0.9, cost: 1 },
  { name: 'High', steps: 130, shadow: 18, refl: 32, detail: 1.1, cost: 0.72 },
  { name: 'Balanced', steps: 110, shadow: 12, refl: 0, detail: 1.4, cost: 0.5 },
  { name: 'Fast', steps: 90, shadow: 6, refl: 0, detail: 1.8, cost: 0.36 },
  { name: 'Fastest', steps: 72, shadow: 0, refl: 0, detail: 2.4, cost: 0.27 },
] as const;

/** Target frame rate. Frames are paced to whole display refreshes to hit it evenly. */
export const TARGET_FPS = 30;
/** Frame-time line drawn on the FPS meter. */
export const TARGET_MS = 1000 / TARGET_FPS;

/** Common display refresh intervals (ms), used to snap the measured rAF cadence. */
const REFRESH_STEPS = [1000 / 144, 1000 / 120, 1000 / 90, 1000 / 75, 1000 / 60, 1000 / 50, 1000 / 30];

interface TimerExt {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}

function isTimerExt(x: unknown): x is TimerExt {
  return typeof x === 'object' && x !== null && 'TIME_ELAPSED_EXT' in x && 'GPU_DISJOINT_EXT' in x;
}

/**
 * WebGL2 renderer: ray-marched HDR scene at an adaptive resolution, a mip-chain bloom, and a
 * filmic composite at full output resolution.
 */
export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private march: Program;
  private bright: Program;
  private down: Program;
  private up: Program;
  private composite: Program;
  private vao: WebGLVertexArrayObject;
  private scene: Target | null = null;
  private bloomDown: Target[] = [];
  private bloomUp: Target[] = [];
  /** Render-resolution scale relative to the output buffer. */
  scale = 0.5;
  minScale = 0.25;
  maxScale = 1;
  adaptive = true;
  /** Index into QUALITY_TIERS (used while adaptive). */
  tier = 1;
  /** Quality knobs exposed to the studio. */
  maxSteps = 160;
  shadowSteps = 28;
  reflSteps = 56;
  detail = 0.9;
  private frameTimes: number[] = [];
  // ── Frame pacing ──
  /** Measured display refresh interval (ms). */
  refreshMs = 1000 / 60;
  /**
   * Render on every Nth display refresh: the largest N that still gives ≥ 30 fps (2 at 60 Hz,
   * 4 at 120/144 Hz, 3 at 90 Hz), so every frame is on screen for the same time.
   */
  divider = 1;
  private rafDeltas: number[] = [];
  private lastRaf = 0;
  private rafCount = 0;
  // ── GPU timing (EXT_disjoint_timer_query_webgl2, where available) ──
  private timerExt: TimerExt | null = null;
  private queryPool: WebGLQuery[] = [];
  private pendingQueries: WebGLQuery[] = [];
  /** Smoothed GPU time per frame (ms); 0 until measured or when timers are unavailable. */
  gpuMs = 0;
  private lastChange = 0;
  private ceiling = 1;
  private ceilingUntil = 0;
  /** Last 90 frame times (ms) for the on-screen meter; not cleared when quality changes. */
  private history: number[] = [];
  private lastFrame = 0;
  private frameIndex = 0;
  stats: RenderStats = { fps: 0, frameMs: 0, scale: 0.5, tier: 1, width: 0, height: 0 };

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      powerPreference: 'high-performance',
      // No preserved buffer for viewers: it costs a copy per frame and hurts pacing on some GPUs.
      // The ?agent test mode keeps it so frozen stills stay on screen for inspection.
      preserveDrawingBuffer: new URLSearchParams(window.location.search).has('agent'),
    });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    const timer: unknown = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.timerExt = isTimerExt(timer) ? timer : null;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) {
      throw new Error('This GPU cannot render to floating-point buffers.');
    }
    this.march = this.makeProgram(MARCH_FS, [
      'uRes', 'uFovT', 'uRoll', 'uTime', 'uCamPos', 'uCamRot', 'uMorph', 'uBox', 'uBox2', 'uBulb',
      'uJulia', 'uSnow', 'uNest', 'uWarp', 'uPalA', 'uPalB', 'uPalC', 'uPalD', 'uMat', 'uEmissive',
      'uLightDir', 'uLightCol', 'uAmbCol', 'uRimCol', 'uFogCol', 'uGlowCol', 'uLantern', 'uFog',
      'uFx', 'uQual', 'uMaxDist', 'uJitter',
    ]);
    this.bright = this.makeProgram(BRIGHT_FS, ['uSrc', 'uTexel']);
    this.down = this.makeProgram(DOWN_FS, ['uSrc', 'uTexel']);
    this.up = this.makeProgram(UP_FS, ['uSrc', 'uBase', 'uTexel']);
    this.composite = this.makeProgram(COMPOSITE_FS, ['uScene', 'uBloom', 'uPost', 'uPost2', 'uOutRes']);
    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    if (!vao || !buf) throw new Error('Could not allocate GPU buffers.');
    this.vao = vao;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type);
    if (!sh) throw new Error('Could not create shader.');
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) ?? 'unknown error';
      throw new Error(`Shader compile failed: ${log}`);
    }
    return sh;
  }

  private makeProgram(fs: string, uniforms: string[]): Program {
    const gl = this.gl;
    const prog = gl.createProgram();
    if (!prog) throw new Error('Could not create program.');
    gl.attachShader(prog, this.compile(gl.VERTEX_SHADER, FULLSCREEN_VS));
    gl.attachShader(prog, this.compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link failed: ${gl.getProgramInfoLog(prog) ?? ''}`);
    }
    const u: Uniforms = {};
    for (const name of uniforms) u[name] = gl.getUniformLocation(prog, name);
    return { prog, u };
  }

  private makeTarget(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture();
    const fb = gl.createFramebuffer();
    if (!tex || !fb) throw new Error('Could not allocate render target.');
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, w, h };
  }

  private freeTarget(t: Target | null) {
    if (!t) return;
    this.gl.deleteFramebuffer(t.fb);
    this.gl.deleteTexture(t.tex);
  }

  /** Keeps the drawing buffer matched to the CSS size (capped DPR) and targets matched to scale. */
  private ensureTargets() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const cw = Math.max(2, Math.round(this.canvas.clientWidth * dpr));
    const ch = Math.max(2, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    const sw = Math.max(2, Math.round(cw * this.scale));
    const sh = Math.max(2, Math.round(ch * this.scale));
    if (!this.scene || this.scene.w !== sw || this.scene.h !== sh) {
      this.freeTarget(this.scene);
      this.bloomDown.forEach((t) => this.freeTarget(t));
      this.bloomUp.forEach((t) => this.freeTarget(t));
      this.scene = this.makeTarget(sw, sh);
      this.bloomDown = [];
      this.bloomUp = [];
      let w = Math.max(2, Math.round(sw / 2));
      let h = Math.max(2, Math.round(sh / 2));
      for (let i = 0; i < BLOOM_LEVELS; i++) {
        this.bloomDown.push(this.makeTarget(w, h));
        this.bloomUp.push(this.makeTarget(w, h));
        w = Math.max(2, Math.round(w / 2));
        h = Math.max(2, Math.round(h / 2));
      }
    }
  }

  /**
   * Called on every display refresh. Learns the refresh rate and decides whether this refresh
   * draws a frame, so playback runs at an evenly paced ~30 fps instead of an uneven mix.
   */
  shouldRender(now: number): boolean {
    if (this.lastRaf > 0) {
      const d = now - this.lastRaf;
      if (d > 2 && d < 100) {
        this.rafDeltas.push(d);
        if (this.rafDeltas.length > 120) this.rafDeltas.shift();
      }
    }
    this.lastRaf = now;
    if (this.rafDeltas.length >= 30) {
      // The fast end of the cadence is the display's true interval (slow ones are missed frames).
      const sorted = [...this.rafDeltas].sort((a, b) => a - b);
      const low = sorted[Math.floor(sorted.length * 0.2)] ?? 16.67;
      let best = REFRESH_STEPS[0] ?? 16.67;
      for (const r of REFRESH_STEPS) if (Math.abs(r - low) < Math.abs(best - low)) best = r;
      this.refreshMs = best;
      this.divider = Math.max(1, Math.floor(TARGET_MS / best + 0.01));
    }
    this.rafCount++;
    return this.rafCount % this.divider === 0;
  }

  /** GPU-time budget per frame for the current pacing, with headroom so frames never miss. */
  get frameBudget(): number {
    return this.refreshMs * this.divider * 0.8;
  }

  private pollTimers() {
    const ext = this.timerExt;
    if (!ext) return;
    const gl = this.gl;
    const disjoint = Boolean(gl.getParameter(ext.GPU_DISJOINT_EXT));
    while (this.pendingQueries.length > 0) {
      const q = this.pendingQueries[0];
      if (!q || !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pendingQueries.shift();
      if (!disjoint) {
        const ns = Number(gl.getQueryParameter(q, gl.QUERY_RESULT));
        const ms = ns / 1e6;
        if (ms > 0 && ms < 1000) this.gpuMs = this.gpuMs > 0 ? this.gpuMs * 0.85 + ms * 0.15 : ms;
      }
      this.queryPool.push(q);
    }
  }

  private adapt(now: number) {
    if (this.lastFrame > 0) {
      const dt = now - this.lastFrame;
      // Keep slow frames too (that is exactly when the reading matters); only skip gaps from a
      // hidden tab or a debugger pause.
      if (dt > 0 && dt < 2000) {
        this.frameTimes.push(dt);
        this.history.push(dt);
        if (this.history.length > 90) this.history.shift();
      }
      if (this.frameTimes.length > 60) this.frameTimes.shift();
    }
    this.lastFrame = now;
    this.pollTimers();
    if (this.frameTimes.length < 3) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.stats.frameMs = avg;
    this.stats.fps = 1000 / avg;
    // Enough evidence: 10 frames, or 1.5 s worth on a very slow device.
    const sampled = this.frameTimes.reduce((a, b) => a + b, 0);
    if (!this.adaptive || (this.frameTimes.length < 10 && sampled < 1500)) return;
    // Changes are rare and deliberate: every resolution change reallocates buffers and is visible.
    if (now - this.lastChange < 800) return;

    const interval = this.refreshMs * this.divider;
    const budget = this.frameBudget;
    const recent = this.frameTimes.slice(-30);
    const misses = recent.filter((d) => d > interval * 1.5).length;
    let next = this.scale;
    if (this.gpuMs > 0) {
      // Measured GPU time: steer straight at the budget (cost ∝ scale²).
      const load = this.gpuMs / budget;
      if (load > 1 || misses >= 4) next = this.scale * Math.max(0.75, Math.sqrt(1 / Math.max(load, 1.1)) * 0.97);
      else if (load < 0.7) next = this.scale * Math.min(1.1, Math.sqrt(0.85 / load));
    } else if (misses >= 3) {
      // No GPU timers: missed refreshes are the signal. Back off and remember the ceiling.
      next = this.scale * 0.88;
      this.ceiling = this.scale * 0.97;
      this.ceilingUntil = now + 20000;
    } else if (misses === 0 && this.frameTimes.length >= 60 && now - this.lastChange > 3000) {
      next = this.scale * 1.04;
      if (now < this.ceilingUntil) next = Math.min(next, this.ceiling);
    }
    let tier = this.tier;
    if (next < this.minScale && tier < QUALITY_TIERS.length - 1) {
      tier++;
      next = this.scale;
    } else if (next > 0.85 && tier > 0 && (this.gpuMs > 0 ? this.gpuMs / budget < 0.55 : misses === 0)) {
      tier--;
      next = Math.min(next, 0.8);
    }
    // Quantise so tiny corrections never trigger a reallocation.
    next = Math.round(Math.min(this.maxScale, Math.max(this.minScale, next)) * 40) / 40;
    if (next !== this.scale || tier !== this.tier) {
      this.scale = next;
      this.tier = tier;
      this.lastChange = now;
      this.frameTimes = [];
      this.gpuMs = 0;
    }
  }

  /** Starting point for a stretch of film (from calibration). Adaptation continues from here. */
  applyHint(hint: { scale: number; tier: number }) {
    if (!this.adaptive) return;
    this.scale = Math.round(Math.min(this.maxScale, Math.max(this.minScale, hint.scale)) * 40) / 40;
    this.tier = Math.min(QUALITY_TIERS.length - 1, Math.max(0, Math.round(hint.tier)));
    this.frameTimes = [];
    this.gpuMs = 0;
  }

  /**
   * Renders one frame at the given settings and waits for the GPU (1-pixel readback), returning
   * wall time in ms. Used before playback to calibrate; never called during playback.
   */
  measure(state: FrameState, scale: number, tier: number): number {
    const prev = { scale: this.scale, tier: this.tier, adaptive: this.adaptive };
    this.adaptive = false;
    this.scale = scale;
    this.tier = tier;
    const px = new Uint8Array(4);
    const t0 = performance.now();
    this.render(state, t0);
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, px);
    const ms = performance.now() - t0;
    this.scale = prev.scale;
    this.tier = prev.tier;
    this.adaptive = prev.adaptive;
    this.lastFrame = 0;
    return ms;
  }

  render(state: FrameState, now: number) {
    this.adapt(now);
    this.ensureTargets();
    const gl = this.gl;
    const scene = this.scene;
    if (!scene) return;
    const ext = this.timerExt;
    let query: WebGLQuery | null = null;
    if (ext && this.pendingQueries.length < 6) {
      query = this.queryPool.pop() ?? gl.createQuery();
      if (query) gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    }
    const p = state.params;
    this.frameIndex++;

    gl.bindVertexArray(this.vao);
    // ── Ray-march pass ──
    gl.bindFramebuffer(gl.FRAMEBUFFER, scene.fb);
    gl.viewport(0, 0, scene.w, scene.h);
    const m = this.march;
    gl.useProgram(m.prog);
    const u = m.u;
    const cam = state.camera;
    gl.uniform2f(u.uRes ?? null, scene.w, scene.h);
    gl.uniform1f(u.uFovT ?? null, Math.tan(((cam.fov * Math.PI) / 180) * 0.5));
    gl.uniform1f(u.uRoll ?? null, cam.roll);
    gl.uniform1f(u.uTime ?? null, state.time);
    gl.uniform3f(u.uCamPos ?? null, cam.pos[0], cam.pos[1], cam.pos[2]);
    gl.uniformMatrix3fv(u.uCamRot ?? null, false, cameraBasis(cam));
    gl.uniform1f(u.uMorph ?? null, p.morph);
    gl.uniform4f(u.uBox ?? null, p.boxScale, p.boxMinR, p.boxFixedR, p.boxFold);
    gl.uniform4f(u.uBox2 ?? null, gearTwist(p, state.tick), p.boxIter, 0, 0);
    gl.uniform4f(u.uBulb ?? null, p.bulbPower, p.bulbIter, p.bulbPulse, p.bulbPhase);
    gl.uniform4f(u.uJulia ?? null, p.juliaC[0], p.juliaC[1], p.juliaC[2], p.julia);
    gl.uniform4f(u.uSnow ?? null, p.snow, p.snowThick, p.snowSpin * state.time, p.snowScale);
    gl.uniform4f(u.uNest ?? null, p.nest, p.nestScale, p.nestHole, 0);
    gl.uniform4f(u.uWarp ?? null, state.warp, state.beat, 0, 0);
    gl.uniform3fv(u.uPalA ?? null, p.palA);
    gl.uniform3fv(u.uPalB ?? null, p.palB);
    gl.uniform3fv(u.uPalC ?? null, p.palC);
    gl.uniform3fv(u.uPalD ?? null, p.palD);
    gl.uniform4f(u.uMat ?? null, p.metal, p.rough, p.emissive, p.emissiveThresh);
    gl.uniform3fv(u.uEmissive ?? null, p.emissiveCol);
    const ld = lightDirection(p);
    gl.uniform3f(u.uLightDir ?? null, ld[0], ld[1], ld[2]);
    gl.uniform3fv(u.uLightCol ?? null, p.lightCol);
    gl.uniform3fv(u.uAmbCol ?? null, p.ambCol);
    gl.uniform3fv(u.uRimCol ?? null, p.rimCol);
    gl.uniform3fv(u.uFogCol ?? null, p.fogCol);
    gl.uniform3fv(u.uGlowCol ?? null, p.glowCol);
    gl.uniform4f(u.uLantern ?? null, p.lanternCol[0], p.lanternCol[1], p.lanternCol[2], p.lanternFalloff);
    gl.uniform4f(u.uFog ?? null, p.fogDensity, p.glow, p.trapScale, p.trapOffset);
    gl.uniform4f(u.uFx ?? null, state.beat, p.reflect, p.stars, state.flash);
    const q = QUALITY_TIERS[this.tier] ?? QUALITY_TIERS[0];
    if (this.adaptive) gl.uniform4f(u.uQual ?? null, q.steps, q.shadow, q.refl, q.detail);
    else gl.uniform4f(u.uQual ?? null, this.maxSteps, this.shadowSteps, this.reflSteps, this.detail);
    gl.uniform1f(u.uMaxDist ?? null, p.nest > 0.001 ? p.nestScale * 12 : 40);
    gl.uniform2f(u.uJitter ?? null, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ── Bloom chain ──
    const first = this.bloomDown[0];
    if (!first) return;
    gl.useProgram(this.bright.prog);
    gl.bindFramebuffer(gl.FRAMEBUFFER, first.fb);
    gl.viewport(0, 0, first.w, first.h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.uniform1i(this.bright.u.uSrc ?? null, 0);
    gl.uniform2f(this.bright.u.uTexel ?? null, 0.5 / scene.w, 0.5 / scene.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.useProgram(this.down.prog);
    gl.uniform1i(this.down.u.uSrc ?? null, 0);
    for (let i = 1; i < this.bloomDown.length; i++) {
      const src = this.bloomDown[i - 1];
      const dst = this.bloomDown[i];
      if (!src || !dst) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      gl.uniform2f(this.down.u.uTexel ?? null, 1 / src.w, 1 / src.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.useProgram(this.up.prog);
    gl.uniform1i(this.up.u.uSrc ?? null, 0);
    gl.uniform1i(this.up.u.uBase ?? null, 1);
    let prev = this.bloomDown[this.bloomDown.length - 1];
    for (let i = this.bloomDown.length - 2; i >= 0; i--) {
      const base = this.bloomDown[i];
      const dst = this.bloomUp[i];
      if (!prev || !base || !dst) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb);
      gl.viewport(0, 0, dst.w, dst.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, prev.tex);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, base.tex);
      gl.uniform2f(this.up.u.uTexel ?? null, 1 / prev.w, 1 / prev.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      prev = dst;
    }

    // ── Composite ──
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const c = this.composite;
    gl.useProgram(c.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, scene.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, (this.bloomUp[0] ?? first).tex);
    gl.uniform1i(c.u.uScene ?? null, 0);
    gl.uniform1i(c.u.uBloom ?? null, 1);
    gl.uniform4f(c.u.uPost ?? null, p.exposure, p.bloom * 0.35, 0.55, 0.035);
    gl.uniform4f(c.u.uPost2 ?? null, state.chroma, state.flash, state.time, state.fade);
    gl.uniform2f(c.u.uOutRes ?? null, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);

    if (ext && query) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      this.pendingQueries.push(query);
    }
    this.stats.scale = this.scale;
    this.stats.tier = this.tier;
    this.stats.width = scene.w;
    this.stats.height = scene.h;
  }

  /** Clears the frame-time history (after a pause, so a stall doesn't drop the resolution). */
  resetTiming() {
    this.frameTimes = [];
    this.lastFrame = 0;
    this.gpuMs = 0;
  }

  recentFrameTimes(): number[] {
    return this.history.slice();
  }

  get frames() {
    return this.frameIndex;
  }
}
