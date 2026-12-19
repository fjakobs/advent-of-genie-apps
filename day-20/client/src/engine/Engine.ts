import * as THREE from 'three';
import { uni } from './uniforms';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { patchFogChunks } from './atmosphere';
import { clamp, lerp, smoothstep } from './noise';
import { FilmFinishPass, WorldPass } from './passes';
import { createSanitizePass, repairNormals } from './sanitize';
import { PortalLink, sphereFootprint, type Footprint } from './portals/PortalLink';
import {
  DEFAULT_WORLD_PARAMS,
  WORLD_RING,
  nextWorld,
  prevWorld,
  type World,
  type WorldFactoryContext,
  type WorldId,
  type WorldParams,
} from './types';

export type WorldFactory = (ctx: WorldFactoryContext) => World;

export interface CameraPose {
  world: WorldId;
  position: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
  roll: number;
  /** True while the pose belongs to a dive: outside the entry sphere means "still in the host". */
  allowExit: boolean;
}

export interface EngineStats {
  fps: number;
  pixelRatio: number;
  world: WorldId;
  portals: number;
}

/** Portal recursion depth: globes inside globes, then plain glowing glass. */
const MAX_DEPTH = 2;
/** Resolution scale of each nested level relative to the screen. */
const LEVEL_SCALE = [1, 0.6, 0.45];

/**
 * Owns the WebGL renderer, the post-processing chain, all worlds and the
 * recursive portal rendering. The camera always lives in exactly one world;
 * other worlds are only ever seen through glass.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  readonly worlds: Record<WorldId, World>;
  readonly links: Record<WorldId, PortalLink>;
  current: WorldId = 'workshop';
  stats: EngineStats = { fps: 60, pixelRatio: 1, world: 'workshop', portals: 0 };
  /** Signed distance to the nearest glass in globe radii (+ outside, − just inside). */
  glassDistance = 10;

  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly film: FilmFinishPass;
  private readonly rts: THREE.WebGLRenderTarget[] = [];
  private readonly portalCams: THREE.PerspectiveCamera[] = [];
  private readonly fp: Footprint = { visible: false, full: false, rect: new THREE.Vector4() };
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly tmpV = new THREE.Vector3();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpM = new THREE.Matrix4();
  private width = 1;
  private height = 1;
  private fullW = 1;
  private fullH = 1;
  private pixelRatio: number;
  private maxPixelRatio: number;
  private frameTimes: number[] = [];
  private lastQualityChange = 0;
  private portalsThisFrame = 0;
  private exposure = 1;
  private shakeTime = 0;

  constructor(canvas: HTMLCanvasElement, factories: Record<WorldId, WorldFactory>) {
    patchFogChunks();
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
    this.pixelRatio = Math.min(1, this.maxPixelRatio);
    this.renderer.setPixelRatio(this.pixelRatio);

    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    const ctx: WorldFactoryContext = { renderer: this.renderer, pmrem: this.pmrem };
    this.worlds = {
      alpine: factories.alpine(ctx),
      frozen: factories.frozen(ctx),
      workshop: factories.workshop(ctx),
    };
    for (const id of WORLD_RING) repairNormals(this.worlds[id].scene);
    this.links = {
      alpine: new PortalLink(this.worlds.alpine, this.worlds[nextWorld('alpine')]),
      frozen: new PortalLink(this.worlds.frozen, this.worlds[nextWorld('frozen')]),
      workshop: new PortalLink(this.worlds.workshop, this.worlds[nextWorld('workshop')]),
    };

    for (let i = 0; i < MAX_DEPTH; i++) {
      this.rts.push(
        new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true }),
      );
      this.portalCams.push(new THREE.PerspectiveCamera());
    }

    const main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, main);
    this.composer.addPass(new WorldPass((target) => this.drawFrame(target)));
    this.composer.addPass(createSanitizePass());
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.6, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.film = new FilmFinishPass();
    this.composer.addPass(this.film);
  }

  private sizeDirty = false;

  /**
   * Prepares everything the GPU would otherwise build the first time it is seen, so the first
   * pass through the loop does not stall or drop frames:
   *  1. every material's program, compiled for the HDR render targets the worlds are drawn into
   *  2. every texture uploaded,
   *  3. each world drawn once from its entry point with shadows on (shadow-depth programs and
   *     shadow maps), and
   *  4. one full frame through bloom, output and film passes.
   * Run it after the first resize.
   */
  async warmUp(): Promise<void> {
    const r = this.renderer;
    const target = this.rts[0];
    if (!target) return;
    const cam = new THREE.PerspectiveCamera(50, this.width / this.height);
    // Compilation skips hidden objects, so show them for the duration.
    const hidden: THREE.Object3D[] = [];
    for (const id of WORLD_RING) {
      this.worlds[id].scene.traverse((o) => {
        if (o.visible) return;
        hidden.push(o);
        o.visible = true;
      });
    }
    r.setRenderTarget(target);
    for (const id of WORLD_RING) {
      const world = this.worlds[id];
      world.update(0);
      cam.near = world.near;
      cam.far = world.far;
      cam.updateProjectionMatrix();
      // compileAsync trips over materials three skips (it then reads a missing program), so
      // compile synchronously and yield a frame between worlds to keep the page responsive.
      r.compile(world.scene, cam, world.scene);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    }
    r.setRenderTarget(null);
    for (const o of hidden) o.visible = false;

    const seen = new Set<THREE.Texture>();
    for (const id of WORLD_RING) {
      this.worlds[id].scene.traverse((o) => {
        const m: unknown = Reflect.get(o, 'material');
        for (const mat of Array.isArray(m) ? m : [m]) {
          if (!(mat instanceof THREE.Material)) continue;
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) seen.add(v);
          if (mat instanceof THREE.ShaderMaterial) {
            for (const u of Object.values(mat.uniforms)) if (u.value instanceof THREE.Texture) seen.add(u.value);
          }
        }
      });
    }
    for (const tex of seen) r.initTexture(tex);

    for (const id of WORLD_RING) {
      const world = this.worlds[id];
      cam.near = world.near;
      cam.far = world.far;
      cam.position.copy(world.entry.origin);
      cam.lookAt(world.globe.center);
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      r.setRenderTarget(target);
      r.shadowMap.needsUpdate = true;
      r.render(world.scene, cam);
      world.shadowsDirty = true;
    }
    r.setRenderTarget(null);

    this.render(0, 1 / 60, true);
    this.frameTimes = [];
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.applySize();
  }

  private applySize(): void {
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(this.pixelRatio);
    this.composer.setSize(this.width, this.height);
    this.fullW = Math.floor(this.width * this.pixelRatio);
    this.fullH = Math.floor(this.height * this.pixelRatio);
    this.rts.forEach((rt, i) => {
      const s = LEVEL_SCALE[i] ?? 0.5;
      rt.setSize(Math.max(1, Math.ceil(this.fullW * s)), Math.max(1, Math.ceil(this.fullH * s)));
    });
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  setParams(id: WorldId, p: WorldParams): void {
    this.worlds[id].setParams(p);
  }

  resetParams(): void {
    for (const id of WORLD_RING) this.worlds[id].setParams(DEFAULT_WORLD_PARAMS);
  }

  /**
   * Places the camera, resolving which world it is really in: a pose inside a
   * globe moves into the world behind the glass, and a dive pose that is
   * still outside its world's entry sphere is mapped back out to the host.
   */
  setPose(pose: CameraPose): void {
    let world = pose.world;
    const p = this.tmpV.copy(pose.position);
    const look = new THREE.Matrix4().lookAt(pose.position, pose.target, new THREE.Vector3(0, 1, 0));
    const q = this.tmpQ.setFromRotationMatrix(look);
    if (pose.roll !== 0) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), pose.roll));

    if (pose.allowExit) {
      const e = this.worlds[world].entry;
      if (p.distanceTo(e.origin) > e.radius) {
        const host = prevWorld(world);
        const link = this.links[host];
        p.applyMatrix4(link.M);
        q.premultiply(link.q);
        world = host;
      }
    }
    for (let i = 0; i < 3; i++) {
      const g = this.worlds[world].globe;
      if (p.distanceTo(g.center) >= g.radius) break;
      const link = this.links[world];
      p.applyMatrix4(link.Minv);
      q.premultiply(link.qInv);
      world = link.dest.id;
    }
    this.current = world;
    this.camera.position.copy(p);
    this.camera.quaternion.copy(q);
    this.camera.fov = pose.fov;
    this.camera.updateMatrixWorld(true);
  }

  /** Moves the main camera through any glass it crossed (free-fly mode). */
  resolveCrossing(): boolean {
    const g = this.worlds[this.current].globe;
    if (this.camera.position.distanceTo(g.center) >= g.radius) return false;
    const link = this.links[this.current];
    this.camera.position.applyMatrix4(link.Minv);
    this.camera.quaternion.premultiply(link.qInv);
    this.current = link.dest.id;
    this.camera.updateMatrixWorld(true);
    return true;
  }

  /** Renders one frame for cinematic time `t`; `dt` is wall-clock seconds. */
  render(t: number, dt: number, effects = true): void {
    if (this.sizeDirty) {
      this.sizeDirty = false;
      this.applySize();
    }
    for (const id of WORLD_RING) this.worlds[id].update(t);

    const world = this.worlds[this.current];
    const link = this.links[this.current];
    const g = world.globe;
    const cam = this.camera;

    // Signed distances to the glass on either side of the crossing.
    const outside = cam.position.distanceTo(g.center) / g.radius - 1;
    const inside = 1 - cam.position.distanceTo(world.entry.origin) / world.entry.radius;
    const nearInside = inside >= 0 && inside < 0.25 ? inside : 10;
    this.glassDistance = Math.min(outside, nearInside) === outside ? outside : -nearInside;

    // Near plane shrinks as the eye approaches the glass so it is never clipped.
    const gap = Math.max(1e-6, cam.position.distanceTo(g.center) - g.radius);
    cam.near = clamp(gap * 0.5, world.near * 1e-4, world.near);
    cam.far = Math.min(world.far, Math.max(cam.near * 4e5, g.radius * 20));
    cam.aspect = this.width / this.height;
    cam.updateProjectionMatrix();

    // Exposure eases towards the destination as the globe fills the view.
    const w = 1 - smoothstep(0, 1.2, outside);
    this.exposure = lerp(world.exposure, link.dest.exposure, w);
    this.renderer.toneMappingExposure = this.exposure;

    // Glass fades out at the crossing so the portal image matches the world.
    g.setGlass(smoothstep(0.0, 0.4, outside), smoothstep(0.0, 0.6, outside));

    // Ripple / flash driven by signed distance to the glass.
    const s = Math.abs(this.glassDistance);
    const ripple = effects ? Math.exp(-s * 18) : 0;
    this.film.uniforms.uRipple.value = ripple;
    this.film.uniforms.uPhase.value = this.glassDistance * 120 + t * 2;
    this.film.uniforms.uFlash.value = effects ? Math.exp(-s * 40) : 0;
    this.film.uniforms.uTime.value = t;
    const fx = effects ? 1 : 0;
    this.film.uniforms.uGrain.value = 0.035 * fx;
    this.film.uniforms.uVignette.value = 0.55 * fx;
    this.film.uniforms.uCA.value = fx;
    this.film.uniforms.uBlur.value = fx;
    this.bloom.strength = effects ? 0.55 : 0.3;
    this.shakeTime = t;

    this.portalsThisFrame = 0;
    this.composer.render(dt);
    this.trackPerformance(dt);
    this.stats.world = this.current;
    this.stats.portals = this.portalsThisFrame;
  }

  private drawFrame(target: THREE.WebGLRenderTarget): void {
    const full = new THREE.Vector4(0, 0, 1, 1);
    target.viewport.set(0, 0, target.width, target.height);
    this.drawWorld(
      this.worlds[this.current],
      this.camera,
      target,
      full,
      new THREE.Vector2(target.width, target.height),
      0,
      this.exposure,
      0,
    );
  }

  private drawWorld(
    world: World,
    cam: THREE.PerspectiveCamera,
    target: THREE.WebGLRenderTarget,
    parentRect: THREE.Vector4,
    parentPx: THREE.Vector2,
    depth: number,
    hostExposure: number,
    fogOffset: number,
  ): void {
    const globe = world.globe;
    const link = this.links[world.id];
    let shown = false;
    globe.update(this.shakeTime);

    if (depth < MAX_DEPTH) {
      const fp = sphereFootprint(globe.center, globe.radius, cam, this.fp);
      if (fp.visible) {
        const x0 = Math.max(fp.rect.x, parentRect.x);
        const y0 = Math.max(fp.rect.y, parentRect.y);
        const x1 = Math.min(fp.rect.x + fp.rect.z, parentRect.x + parentRect.z);
        const y1 = Math.min(fp.rect.y + fp.rect.w, parentRect.y + parentRect.w);
        const rt = this.rts[depth];
        const pc = this.portalCams[depth];
        const scale = LEVEL_SCALE[depth] ?? 0.5;
        const pxW = (x1 - x0) * this.fullW * scale;
        const pxH = (y1 - y0) * this.fullH * scale;
        if (rt && pc && pxW >= 2 && pxH >= 2) {
          const child = new THREE.Vector4(x0, y0, x1 - x0, y1 - y0);
          const dest = link.dest;
          link.hostCameraToDest(cam, pc);
          // Near plane on the glass: depth of the sphere's front, in destination units.
          this.tmpV.copy(globe.center).applyMatrix4(cam.matrixWorldInverse);
          const front = Math.max(0, -this.tmpV.z - globe.radius);
          pc.near = Math.max((front / link.k) * 0.995, dest.near * 0.5);
          pc.far = pc.near + dest.far;
          pc.setViewOffset(
            this.fullW,
            this.fullH,
            x0 * this.fullW,
            (1 - y1) * this.fullH,
            (x1 - x0) * this.fullW,
            (y1 - y0) * this.fullH,
          );
          pc.updateProjectionMatrix();
          const vpW = Math.min(rt.width, Math.ceil(pxW));
          const vpH = Math.min(rt.height, Math.ceil(pxH));
          rt.viewport.set(0, 0, vpW, vpH);
          this.drawWorld(dest, pc, rt, child, new THREE.Vector2(vpW, vpH), depth + 1, dest.exposure, pc.near);
          globe.setPortal(rt.texture, child, new THREE.Vector2(vpW / rt.width, vpH / rt.height));
          uni(globe.material, 'uExposure').value = dest.exposure / hostExposure;
          shown = true;
          this.portalsThisFrame++;
        }
      }
    }
    if (!shown) globe.setPortal(null);
    if (depth > 0) globe.setGlass(1, 1);
    globe.setParent(parentRect, parentPx);

    const fog = world.scene.fog;
    if (fog instanceof THREE.Fog) fog.near = fogOffset;
    this.renderer.setRenderTarget(target);
    this.renderer.shadowMap.needsUpdate = world.shadowsDirty;
    this.renderer.render(world.scene, cam);
    world.shadowsDirty = false;
  }

  /** Steps the pixel ratio to hold a smooth frame rate. */
  private trackPerformance(dt: number): void {
    if (dt <= 0 || dt > 0.5) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length > 60) this.frameTimes.shift();
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.stats.fps = 1 / avg;
    this.stats.pixelRatio = this.pixelRatio;
    const now = performance.now();
    if (this.frameTimes.length < 40 || now - this.lastQualityChange < 2000) return;
    let next = this.pixelRatio;
    if (avg > 1 / 45) next = Math.max(0.6, this.pixelRatio - 0.15);
    else if (avg < 1 / 58) next = Math.min(this.maxPixelRatio, this.pixelRatio + 0.1);
    if (Math.abs(next - this.pixelRatio) > 0.01) {
      this.pixelRatio = next;
      this.lastQualityChange = now;
      this.frameTimes = [];
      // Resizing clears the canvas, so wait until just before the next frame is drawn;
      // resizing right after a frame left that frame black on screen.
      this.sizeDirty = true;
    }
  }

  /** Matrix mapping points of world `from` into an enclosing world `to`. */
  matrixInto(from: WorldId, to: WorldId): THREE.Matrix4 {
    // Maps points of `from` into `to` by walking outward (from is inside to's globe).
    const m = this.tmpM.identity().clone();
    let w = from;
    for (let i = 0; i < 3 && w !== to; i++) {
      const host = prevWorld(w);
      m.premultiply(this.links[host].M);
      w = host;
    }
    return m;
  }

  dispose(): void {
    for (const id of WORLD_RING) {
      this.worlds[id].dispose();
      this.worlds[id].globe.dispose();
    }
    for (const rt of this.rts) rt.dispose();
    this.composer.dispose();
    this.film.dispose();
    this.bloom.dispose();
    this.pmrem.dispose();
    this.renderer.dispose();
  }
}
