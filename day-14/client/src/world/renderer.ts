// The living North Pole: camera, depth-sorted scene, ambient animation and simulation-driven visuals.
// Reads simulation snapshots from the store; never modifies simulation state.
import { PROCESS_IDS, type FacilityId, type ProcessId, type SimSnapshot, type SledSnapshot } from '../../../shared/sim-types';
import { simStore } from '../sim/store';
import { glowSprite, Particles, Snowfall } from './effects';
import { col, GIFT_COLORS, lerpCol, loadPalette, type PaletteName } from './palette';
import { ctx2d, hash, isoX, isoY, line, makeCanvas, pixelText, pixelTextWidth, rng } from './iso';
import {
  BELTS, buildHeights, buildTiles, buildTrees, LAMPS, LEVEL, MAP_H, MAP_W, PILES, POWER_LINES, PROPS, RUNWAY, SLED, SLEIGH_HOME, STRUCTURES, WALKS,
  type PileDef, type Pt, type Structure, type Zone,
} from './layout';
import {
  benchSprite, buildStructureSprite, candySprite, crateSprite, elfFrames, gearFrames, giftSprites, lampHeadLit, lampSprite,
  pineSprite, presentsSprite, reindeerFrames, sledSprite, sleighSprite, snowmanSprite, type SmallSprite, type StructureSprite,
} from './sprites';
import { buildTerrain, CLIFF, type Terrain } from './terrain';

interface Drawable {
  key: number;
  draw: () => void;
}

interface Elf {
  walk: number;
  t: number;
  dir: number;
  speed: number;
  rank: number;
  carry: number;
}

export interface TagPosition {
  x: number;
  y: number;
  visible: boolean;
}

export type DepartureStage = 'idle' | 'takeoff' | 'flying' | 'gone';

/** Terrain level per tile, set once the world is built. */
let GROUND: number[][] = [];
let PLAZA: boolean[][] = [];
const groundPx = (X: number, Y: number) => (GROUND[Math.floor(X)]?.[Math.floor(Y)] ?? 0) * LEVEL;
/** Project a point standing on the terrain (Z is height above the local ground). */
const W = (X: number, Y: number, Z = 0): [number, number] => [isoX(X, Y), isoY(X, Y, Z + groundPx(X, Y))];
/** Project without terrain lift (Z is absolute). */
const W0 = (X: number, Y: number, Z = 0): [number, number] => [isoX(X, Y), isoY(X, Y, Z)];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const ZONES: Zone[] = ['factory', 'wrapping', 'warehouse', 'terminal', 'energy', 'decor', 'canteen', 'always'];
const PILE_IDS: Array<keyof typeof PILES> = ['factoryOut', 'wrapIn', 'wrapOut', 'storage', 'staging', 'ramp'];
const MAIN_STRUCTURES = new Set(['factory', 'wrapping', 'warehouse', 'terminal', 'energy-hall']);

export class World {
  private g: CanvasRenderingContext2D;
  private buf: HTMLCanvasElement;
  private bg: CanvasRenderingContext2D;
  private terrain: Terrain;
  private sprites = new Map<string, StructureSprite>();
  private trees: Array<{ x: number; y: number; sprite: SmallSprite; key: number; lights: Array<[number, number]>; seed: number }> = [];
  private small: Record<string, SmallSprite> = {};
  private gifts: SmallSprite[];
  private sledSprites: Record<string, SmallSprite> = {};
  private elfF: SmallSprite[];
  private deerF: SmallSprite[];
  private rudolfF: SmallSprite[];
  private gear: SmallSprite[];
  private glows: Record<string, HTMLCanvasElement> = {};
  private particles = new Particles();
  private snow = new Snowfall();
  private elves: Elf[] = [];
  private raf = 0;
  private last = 0;
  private time = 0;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  cam = { x: 120, y: 420, zoom: 1.5 };
  /** Zoom actually used to draw: snapped so every art pixel maps to a whole number of device pixels. */
  private rz = 1;
  /** World point kept under the cursor while a zoom animates. */
  private anchor: { sx: number; sy: number; wx: number; wy: number } | null = null;
  private up: HTMLCanvasElement = makeCanvas(1, 1);
  private ug: CanvasRenderingContext2D = ctx2d(this.up);
  private target = { x: 120, y: 420, zoom: 1.5 };
  private minZoom = 1;
  private follow: (() => [number, number]) | null = null;
  light: Record<Zone, number> = { factory: 1, wrapping: 1, warehouse: 1, terminal: 1, energy: 1, decor: 1, canteen: 1, always: 1 };
  private anim = { gear: 0, belt: [0, 0], turbine: [0, 2, 4], fans: [0, 0, 0, 0], roll: 0, piston: 0 };
  private sledProgress = new Map<number, { p: number; state: string }>();
  private departure: { stage: DepartureStage; t: number; runId: string } = { stage: 'idle', t: 0, runId: '' };
  selected: FacilityId | null = null;
  hover: FacilityId | null = null;
  tags: Record<string, TagPosition> = {};
  onDeparture: ((stage: DepartureStage) => void) | null = null;
  freeze = false;

  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    loadPalette();
    this.g = ctx2d(canvas);
    this.buf = makeCanvas(10, 10);
    this.bg = ctx2d(this.buf);
    const tiles = buildTiles();
    const heights = buildHeights(tiles);
    GROUND = heights;
    PLAZA = tiles.map((c) => c.map((k) => k === 'plaza'));
    this.terrain = buildTerrain(tiles, heights);
    for (const s of STRUCTURES) this.sprites.set(s.id, buildStructureSprite(s));
    const treeSprites = [0, 1, 2].flatMap((size) => [0, 1, 2].map((v) => pineSprite(size, 100 + size * 10 + v)));
    for (const t of buildTrees(tiles)) {
      const seed = Math.floor(hash(Math.round(t.x * 10), Math.round(t.y * 10)) * 3);
      const sprite = treeSprites[t.size * 3 + seed] ?? treeSprites[0];
      if (!sprite) continue;
      const lights: Array<[number, number]> = [];
      if (t.lights) {
        const r = rng(Math.round(t.x * 100 + t.y));
        const hgt = sprite.ay - 6;
        for (let i = 0; i < 8; i++) {
          const k = 0.2 + r() * 0.75;
          lights.push([Math.round((r() - 0.5) * k * sprite.c.width * 0.8), -Math.round(4 + (1 - k) * hgt)]);
        }
      }
      this.trees.push({ x: t.x, y: t.y, sprite, key: this.pointKey(t.x, t.y), lights, seed: Math.floor(t.x * 7 + t.y * 13) });
    }
    this.small = {
      lamp: lampSprite(), lampLit: lampHeadLit(), snowman: snowmanSprite(), candy: candySprite(), bench: benchSprite(), crate: crateSprite(),
      presents0: presentsSprite(3), presents1: presentsSprite(8), sleigh: sleighSprite(),
    };
    this.gifts = giftSprites();
    for (const d of ['x', 'y'] as const) for (let l = 0; l <= 3; l++) this.sledSprites[`${d}${l}`] = sledSprite(d, l);
    this.elfF = elfFrames();
    this.deerF = reindeerFrames(false);
    this.rudolfF = reindeerFrames(true);
    this.gear = gearFrames(6);
    this.glows = {
      win: glowSprite(6, 'glow', 0.8),
      lamp: glowSprite(16, 'glow', 0.55),
      lampBig: glowSprite(26, 'glow', 0.5),
      red: glowSprite(7, 'status-bad', 0.8),
      green: glowSprite(5, 'status-ok', 0.8),
      amber: glowSprite(7, 'status-warn', 0.8),
      power: glowSprite(4, 'power', 0.8),
      gold: glowSprite(10, 'gold', 0.8),
      head: glowSprite(12, 'win-hot', 0.5),
      tiny: glowSprite(3, 'win-hot', 1),
    };
    // elves: assign walkers to routes
    let rank = 0;
    WALKS.forEach((wk, i) => {
      const n = wk.zone === 'decor' ? 6 : 4;
      for (let j = 0; j < n; j++) this.elves.push({ walk: i, t: (j / n + hash(i, j) * 0.2) % 1, dir: j % 2 ? 1 : -1, speed: 0.7 + hash(j, i) * 0.6, rank: j, carry: hash(i, j, 3) < 0.4 ? 1 : 0 });
      rank += n;
    });
    void rank;
    this.fitView(true);
  }

  // ---------- lifecycle ----------
  start() {
    this.last = performance.now();
    const loop = (t: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (t - this.last) / 1000);
      this.last = t;
      this.frame(this.freeze ? 0 : dt);
    };
    this.raf = requestAnimationFrame(loop);
  }
  stop() {
    cancelAnimationFrame(this.raf);
  }

  resize(cssW: number, cssH: number, dpr: number) {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = dpr;
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.g = ctx2d(this.canvas);
    const fit = Math.min(this.cssW / 1250, this.cssH / 640);
    this.minZoom = clamp(fit, 0.75, 2);
    this.target.zoom = clamp(this.target.zoom, this.minZoom, 6);
    this.cam.zoom = clamp(this.cam.zoom, this.minZoom, 6);
  }

  fitView(immediate = false) {
    const [cx, cy] = W(29, 20, 0);
    this.target = { x: cx - 10, y: cy + 10, zoom: Math.max(this.minZoom, Math.min(this.cssW / 1150, this.cssH / 620)) };
    this.anchor = null;
    this.follow = null;
    if (immediate) this.cam = { ...this.target };
  }

  focus(id: FacilityId) {
    const s = STRUCTURES.find((x) => x.facility === id && MAIN_STRUCTURES.has(x.kind));
    if (!s) return;
    const extra = id === 'energy' ? 5 : 0;
    const [x, y] = W(s.x + s.w / 2 + extra / 2, s.y + s.d / 2 + (id === 'terminal' ? 3 : 0), 20);
    this.target = { x, y, zoom: clamp(Math.max(2.6, this.minZoom * 2), this.minZoom, 6) };
    this.follow = null;
    this.anchor = null;
  }

  pan(dx: number, dy: number) {
    this.follow = null;
    if (this.anchor) {
      this.anchor.wx -= dx / this.rz;
      this.anchor.wy -= dy / this.rz;
    }
    this.target.x -= dx / this.rz;
    this.target.y -= dy / this.rz;
    this.cam.x = this.target.x;
    this.cam.y = this.target.y;
    this.clampCam();
  }

  zoomAt(factor: number, sx: number, sy: number) {
    const [wx, wy] = this.toWorld(sx, sy);
    const z = clamp(this.target.zoom * factor, this.minZoom, 6);
    this.target.zoom = z;
    this.anchor = { sx, sy, wx, wy };
    this.target.x = wx - (sx - this.cssW / 2) / z;
    this.target.y = wy - (sy - this.cssH / 2) / z;
    this.follow = null;
  }

  private clampCam() {
    const minX = isoX(0, MAP_H) - 100;
    const maxX = isoX(MAP_W, 0) + 100;
    const maxY = isoY(MAP_W, MAP_H) + CLIFF;
    this.target.x = clamp(this.target.x, minX, maxX);
    this.target.y = clamp(this.target.y, -260, maxY);
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [this.cam.x + (sx - this.cssW / 2) / this.rz, this.cam.y + (sy - this.cssH / 2) / this.rz];
  }
  toScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.cam.x) * this.rz + this.cssW / 2, (wy - this.cam.y) * this.rz + this.cssH / 2];
  }

  hitTest(sx: number, sy: number): FacilityId | null {
    const [wx, wy] = this.toWorld(sx, sy);
    let best: { id: FacilityId; key: number } | null = null;
    for (const s of STRUCTURES) {
      if (!s.facility) continue;
      const sp = this.sprites.get(s.id);
      if (!sp) continue;
      const [bx, by] = W0(s.x, s.y, this.sg(s));
      const lx = Math.floor(wx - bx + sp.ox);
      const ly = Math.floor(wy - by + sp.oy);
      if (lx < 0 || ly < 0 || lx >= sp.lit.width || ly >= sp.lit.height) continue;
      if ((sp.alpha[(ly * sp.lit.width + lx) * 4 + 3] ?? 0) < 10) continue;
      const key = this.structKey(s);
      if (!best || key > best.key) best = { id: s.facility, key };
    }
    if (best) return best.id;
    // sleigh and runway belong to the terminal
    const [hx, hy] = W(SLEIGH_HOME[0] + 1.5, SLEIGH_HOME[1]);
    if (Math.abs(wx - hx) < 40 && Math.abs(wy - hy + 6) < 16) return 'terminal';
    return null;
  }

  // ---------- depth ----------
  private structKey(s: Structure) {
    return s.x + s.y + (s.w + s.d) / 2;
  }
  /** Terrain lift under a structure, measured at its centre. */
  private sg(s: Structure) {
    return groundPx(s.x + s.w / 2, s.y + s.d / 2);
  }
  private pointKey(X: number, Y: number) {
    let k = X + Y;
    // things standing on a hill tile draw after that tile's terrain strip
    const tx = Math.floor(X);
    const ty = Math.floor(Y);
    if ((GROUND[tx]?.[ty] ?? 0) > 0 && !PLAZA[tx]?.[ty]) k = Math.max(k, tx + ty + 1.001);
    for (const s of STRUCTURES) {
      if (s.w * s.d < 1.5) continue;
      if (X < s.x - 4 || X > s.x + s.w + 4 || Y < s.y - 4 || Y > s.y + s.d + 4) continue;
      const sk = this.structKey(s);
      const front = X >= s.x + s.w || Y >= s.y + s.d;
      if (front && k <= sk) k = sk + 0.01;
      if (!front && k >= sk) k = sk - 0.01;
    }
    return k;
  }

  // ---------- frame ----------
  private bx0 = 0;
  private by0 = 0;

  private frame(dt: number) {
    this.time += dt;
    const snap = simStore.snap;
    const simNow = simStore.simNow();
    if (snap) this.updateLights(snap, dt);
    this.updateDeparture(snap, dt);

    // camera easing
    if (this.follow) {
      const [fx, fy] = this.follow();
      this.target.x = fx;
      this.target.y = fy;
    }
    const k = Math.min(1, dt * 5);
    const px = this.cam.x;
    const py = this.cam.y;
    this.cam.x += (this.target.x - this.cam.x) * k;
    this.cam.y += (this.target.y - this.cam.y) * k;
    // zoom eases a little faster and, while anchored, keeps the point under the cursor fixed
    const kz = Math.min(1, dt * 9);
    this.cam.zoom += (this.target.zoom - this.cam.zoom) * kz;
    if (Math.abs(this.target.zoom - this.cam.zoom) < 0.0005) this.cam.zoom = this.target.zoom;
    if (this.anchor) {
      const a = this.anchor;
      this.cam.x = a.wx - (a.sx - this.cssW / 2) / this.cam.zoom;
      this.cam.y = a.wy - (a.sy - this.cssH / 2) / this.cam.zoom;
      if (this.cam.zoom === this.target.zoom) this.anchor = null;
    }
    this.rz = this.cam.zoom;
    const zoom = this.rz;
    const bw = Math.ceil(this.cssW / zoom) + 4;
    const bh = Math.ceil(this.cssH / zoom) + 4;
    if (this.buf.width !== bw || this.buf.height !== bh) {
      this.buf.width = bw;
      this.buf.height = bh;
      this.bg = ctx2d(this.buf);
      this.snow.resize(bw, bh);
    }
    const left = this.cam.x - this.cssW / 2 / zoom;
    const top = this.cam.y - this.cssH / 2 / zoom;
    this.bx0 = Math.floor(left) - 2;
    this.by0 = Math.floor(top) - 2;
    const g = this.bg;
    g.imageSmoothingEnabled = false;

    this.drawSky(g, bw, bh);
    g.drawImage(this.terrain.canvas, this.terrain.x0 - this.bx0, this.terrain.y0 - this.by0);
    this.drawGroundEffects(g, snap);

    const speed = snap?.speed ?? 1;
    const simRate = snap && !snap.paused ? Math.min(3, Math.sqrt(speed)) : 0;
    this.advanceAnim(dt, snap, simRate);

    const items: Drawable[] = [];
    this.collectStructures(items, snap);
    this.collectStatic(items);
    this.collectTerrain(items);
    if (snap) {
      this.collectBelts(items, snap, simNow);
      this.collectPiles(items, snap);
      this.collectSleds(items, snap, dt);
      this.collectElves(items, snap, dt, simRate);
      this.collectSleigh(items, snap);
    }
    items.sort((a, b) => a.key - b.key);
    for (const it of items) it.draw();

    this.drawPowerLines(g, snap);
    this.emitParticles(snap, dt, simRate);
    this.particles.update(dt, (snap?.energy.wind.speed ?? 9) / 9);
    this.particles.draw(g, this.bx0, this.by0, ['smoke', 'dark-smoke', 'steam']);

    // darkness: the campus loses its glow as power fails
    const dark = 1 - (this.light.factory + this.light.wrapping + this.light.warehouse + this.light.terminal + this.light.decor * 0.7 + this.light.energy * 0.6) / 5.3;
    const night = 0.14 + dark * 0.5;
    g.fillStyle = col('night', 1, night);
    g.fillRect(0, 0, bw, bh);

    g.globalCompositeOperation = 'lighter';
    this.drawGlows(g, snap);
    g.globalCompositeOperation = 'source-over';
    this.drawOverlays(g, snap, simNow);
    this.particles.draw(g, this.bx0, this.by0, ['spark', 'sparkle']);
    this.snow.update(dt, (snap?.energy.wind.speed ?? 9) / 12, this.cam.x - px, this.cam.y - py);
    this.snow.draw(g);

    // Blit. At whole-number scales draw nearest-neighbour directly. In between, upscale crisply to the
    // next whole scale and then resample down smoothly ("sharp bilinear"): zoom glides continuously
    // while every art pixel stays the same size, with only a soft 1px edge instead of uneven pixels.
    const out = this.g;
    const s = zoom * this.dpr;
    out.setTransform(1, 0, 0, 1, 0, 0);
    out.fillStyle = col('sky-0');
    out.fillRect(0, 0, this.canvas.width, this.canvas.height);
    const dx = (this.bx0 - left) * s;
    const dy = (this.by0 - top) * s;
    const whole = Math.round(s);
    if (Math.abs(s - whole) < 0.02 && whole >= 1) {
      out.imageSmoothingEnabled = false;
      out.drawImage(this.buf, Math.round(dx), Math.round(dy), bw * whole, bh * whole);
    } else {
      const n = Math.max(1, Math.ceil(s));
      if (this.up.width !== bw * n || this.up.height !== bh * n) {
        this.up.width = bw * n;
        this.up.height = bh * n;
        this.ug = ctx2d(this.up);
      }
      this.ug.imageSmoothingEnabled = false;
      this.ug.drawImage(this.buf, 0, 0, bw * n, bh * n);
      out.imageSmoothingEnabled = true;
      out.imageSmoothingQuality = 'high';
      out.drawImage(this.up, dx, dy, bw * s, bh * s);
    }

    this.updateTags();
  }

  private updateLights(snap: SimSnapshot, dt: number) {
    const target: Record<Zone, number> = { factory: 1, wrapping: 1, warehouse: 1, terminal: 1, energy: 1, decor: 1, canteen: 1, always: 1 };
    for (const id of PROCESS_IDS) {
      const f = snap.facilities[id];
      let l = f.powerRatio < 0.3 ? 0 : f.powerRatio;
      if (f.powerRatio > 0.3 && f.powerRatio < 0.95 && Math.random() < 0.08) l *= 0.45;
      target[id] = l;
    }
    const online = snap.energy.generators.some((g) => (g.status === 'online' || g.status === 'overloaded') && g.kind === 'main');
    target.energy = online || snap.energy.battery.active ? 1 : 0.15;
    const cons = (id: string) => {
      const c = snap.energy.consumers.find((x) => x.id === id);
      return c && c.demand > 0 ? c.supplied / c.demand : 0;
    };
    target.decor = cons('decor');
    target.canteen = cons('canteen');
    target.always = 1;
    const rate = Math.min(1, dt * 1.6);
    for (const zone of ZONES) this.light[zone] += (target[zone] - this.light[zone]) * rate;
  }

  private advanceAnim(dt: number, snap: SimSnapshot | null, simRate: number) {
    const fac = snap?.facilities;
    this.anim.gear += dt * 6 * (fac?.factory.activity ?? 0) * simRate;
    this.anim.piston += dt * 5 * (fac?.factory.activity ?? 0) * simRate;
    this.anim.roll += dt * 7 * (fac?.wrapping.activity ?? 0) * simRate;
    snap?.belts.forEach((b, i) => {
      this.anim.belt[i] = (this.anim.belt[i] ?? 0) + dt * 10 * (b.moving ? b.rate / b.capacity : 0) * simRate * 1.5;
    });
    const wind = snap?.energy.wind.speed ?? 9;
    this.anim.turbine = this.anim.turbine.map((a, i) => a + dt * (wind / 9) * (1.6 + i * 0.15));
    snap?.energy.generators.forEach((g, i) => {
      const on = g.status === 'online' || g.status === 'overloaded';
      this.anim.fans[i] = (this.anim.fans[i] ?? 0) + dt * (on ? 14 : g.status === 'starting' ? 4 : 0);
    });
  }

  // ---------- sky & ground ----------
  private drawSky(g: CanvasRenderingContext2D, bw: number, bh: number) {
    const bands: PaletteName[] = ['sky-0', 'sky-1', 'sky-2'];
    const horizon = isoY(0, 0) - this.by0;
    for (let y = 0; y < bh; y++) {
      const t = clamp((y - horizon + 260) / 520, 0, 1);
      const idx = Math.min(2, Math.floor(t * 3));
      const frac = t * 3 - idx;
      const name = bands[idx] ?? 'sky-1';
      const next = bands[Math.min(2, idx + 1)] ?? name;
      g.fillStyle = col(name);
      g.fillRect(0, y, bw, 1);
      if (frac > 0.5) {
        g.fillStyle = col(next);
        for (let x = (y % 2) * 2; x < bw; x += frac > 0.8 ? 2 : 4) g.fillRect(x, y, 1, 1);
      }
    }
    // stars with gentle parallax
    const ox = this.cam.x * 0.15;
    const oy = this.cam.y * 0.15;
    for (let i = 0; i < 160; i++) {
      const sx = ((hash(i, 1, 9) * 2000 - ox) % bw + bw) % bw;
      const sy = ((hash(i, 2, 9) * 1400 - oy) % bh + bh) % bh;
      const tw = Math.sin(this.time * (1 + hash(i, 3)) * 2 + i) > 0.6 ? 1 : 0.55;
      g.fillStyle = col('star', 1, tw * (0.4 + hash(i, 4) * 0.6));
      g.fillRect(Math.round(sx), Math.round(sy), 1, 1);
    }
    // aurora ribbons
    for (let r = 0; r < 2; r++) {
      const base = horizon - 200 - r * 60 - this.cam.y * 0.05;
      for (let x = 0; x < bw; x += 2) {
        const wx = x + this.bx0 * 0.3;
        const y = base + Math.sin(wx * 0.008 + this.time * 0.15 + r) * 30 + Math.sin(wx * 0.021 - this.time * 0.2) * 10;
        const hgt = 30 + Math.sin(wx * 0.013 + this.time * 0.3 + r * 2) * 18;
        for (let j = 0; j < hgt; j += 2) {
          const a = (1 - j / hgt) * 0.18 * (0.6 + 0.4 * Math.sin(wx * 0.03 + this.time));
          if ((x + j) % 4 !== 0) continue;
          g.fillStyle = col(r === 0 ? 'aurora' : 'aurora-2', 1, a);
          g.fillRect(x, Math.round(y - j), 2, 2);
        }
      }
    }
  }

  private drawGroundEffects(g: CanvasRenderingContext2D, snap: SimSnapshot | null) {
    // runway edge lights (bases), drawn on the ground
    const ready = snap?.phase === 'ready';
    const l = this.light.terminal;
    for (let x = RUNWAY.x0; x <= RUNWAY.x1; x += 1) {
      for (const y of [RUNWAY.y0, RUNWAY.y1]) {
        const [wx, wy] = W(x, y);
        g.fillStyle = col('black');
        g.fillRect(Math.round(wx - this.bx0), Math.round(wy - this.by0), 2, 1);
        const i = Math.round(x - RUNWAY.x0);
        const chase = ((i - this.time * (ready ? 14 : 6)) % 12 + 12) % 12;
        const on = l > 0.3 && (chase < 2 || ready);
        if (on) {
          g.fillStyle = col(y === RUNWAY.y0 ? 'gold' : 'win-hot', 1, l);
          g.fillRect(Math.round(wx - this.bx0), Math.round(wy - this.by0) - 1, 2, 1);
        }
      }
    }
  }

  // ---------- structures ----------
  private collectStructures(items: Drawable[], snap: SimSnapshot | null) {
    const g = this.bg;
    for (const s of STRUCTURES) {
      const sp = this.sprites.get(s.id);
      if (!sp) continue;
      const [wx, wy] = W0(s.x, s.y, this.sg(s));
      const x = Math.round(wx - sp.ox - this.bx0);
      const y = Math.round(wy - sp.oy - this.by0);
      if (x > this.buf.width || y > this.buf.height || x + sp.lit.width < 0 || y + sp.lit.height < 0) continue;
      items.push({
        key: this.structKey(s),
        draw: () => {
          const l = clamp(this.light[s.zone], 0, 1);
          g.drawImage(sp.dark, x, y);
          if (l > 0.01) {
            g.globalAlpha = l;
            g.drawImage(sp.lit, x, y);
            g.globalAlpha = 1;
          }
          const sel = this.selected !== null && s.facility === this.selected && MAIN_STRUCTURES.has(s.kind);
          const hov = !sel && this.hover !== null && s.facility === this.hover && MAIN_STRUCTURES.has(s.kind);
          if (sel || hov) this.outline(sp, x, y, sel ? 'gold' : 'ice-1');
          this.structureDynamics(s, sp, snap);
        },
      });
    }
  }

  private outlineCache = new Map<string, HTMLCanvasElement>();
  private outline(sp: StructureSprite, x: number, y: number, color: PaletteName) {
    const key = `${sp.lit.width}x${sp.lit.height}-${sp.ox}-${color}-${sp.oy}-${sp.alpha.length}`;
    let c = this.outlineCache.get(key);
    if (!c) {
      c = makeCanvas(sp.lit.width, sp.lit.height);
      const og = ctx2d(c);
      og.fillStyle = col(color);
      const w = sp.lit.width;
      const a = (i: number, j: number) => i >= 0 && j >= 0 && i < w && j < sp.lit.height && (sp.alpha[(j * w + i) * 4 + 3] ?? 0) > 10;
      for (let j = 0; j < sp.lit.height; j++) for (let i = 0; i < w; i++) if (!a(i, j) && (a(i - 1, j) || a(i + 1, j) || a(i, j - 1) || a(i, j + 1))) og.fillRect(i, j, 1, 1);
      this.outlineCache.set(key, c);
    }
    const pulse = 0.65 + Math.sin(this.time * 4) * 0.25;
    this.bg.globalAlpha = pulse;
    this.bg.drawImage(c, x, y);
    this.bg.globalAlpha = 1;
  }

  private at(s: Structure, a: [number, number, number] | undefined): [number, number] | null {
    if (!a) return null;
    const [wx, wy] = W0(s.x + a[0], s.y + a[1], a[2] + this.sg(s));
    return [Math.round(wx - this.bx0), Math.round(wy - this.by0)];
  }

  private structureDynamics(s: Structure, sp: StructureSprite, snap: SimSnapshot | null) {
    const g = this.bg;
    const blink = (period: number, duty = 0.5, phase = 0) => ((this.time + phase) % period) / period < duty;
    if (s.kind === 'factory') {
      const p = this.at(s, sp.anchors.gear);
      const fr = this.gear[Math.floor(this.anim.gear) % 8];
      if (p && fr) g.drawImage(fr.c, p[0] - fr.ax, p[1] - fr.ay);
      const pp = this.at(s, sp.anchors.piston);
      if (pp) {
        const h = 3 + Math.round((Math.sin(this.anim.piston * 2) + 1) * 2.5);
        g.fillStyle = col('metal-1');
        g.fillRect(pp[0] - 1, pp[1] - h - 2, 3, 2);
        g.fillStyle = col('metal-3');
        g.fillRect(pp[0], pp[1] - h, 1, h);
      }
    }
    if (s.kind === 'wrapping') {
      const p = this.at(s, sp.anchors.roll);
      if (p) {
        for (let i = 0; i < 9; i++) {
          const stripe = (i + Math.floor(this.anim.roll * 3)) % 3;
          g.fillStyle = col(stripe === 0 ? 'lava' : stripe === 1 ? 'gold' : 'white', 0.9);
          g.fillRect(p[0] - 4 + i, p[1] - 3 + Math.floor(i / 2), 1, 5);
        }
      }
    }
    if (s.kind === 'generator' && snap) {
      const idx = Number(s.id.slice(1)) - 1;
      const gen = snap.energy.generators[idx];
      const fan = this.at(s, sp.anchors.fan);
      if (fan) {
        const a = this.anim.fans[idx] ?? 0;
        for (let b = 0; b < 3; b++) {
          const ang = a + (b * Math.PI * 2) / 3;
          line(g, fan[0], fan[1], fan[0] + Math.cos(ang) * 6, fan[1] + Math.sin(ang) * 3, col('metal-1'));
        }
      }
      const lamp = this.at(s, sp.anchors.lamp);
      if (lamp && gen) {
        const c: PaletteName = gen.status === 'online' ? 'status-ok' : gen.status === 'overloaded' || gen.status === 'starting' ? 'status-warn' : 'status-bad';
        const on = gen.status === 'online' || (gen.status === 'overloaded' ? blink(0.3) : blink(0.8));
        g.fillStyle = col(c, on ? 1.2 : 0.5);
        g.fillRect(lamp[0], lamp[1], 2, 2);
      }
    }
    if (s.kind === 'backup-gen' && snap) {
      const gen = snap.energy.generators[3];
      const lamp = this.at(s, sp.anchors.lamp);
      if (lamp && gen) {
        const c: PaletteName = gen.status === 'online' ? 'status-ok' : gen.status === 'starting' ? 'status-warn' : 'stone-3';
        g.fillStyle = col(c, gen.status === 'starting' && blink(0.5) ? 0.5 : 1);
        g.fillRect(lamp[0], lamp[1], 2, 2);
      }
    }
    if (s.kind === 'battery' && snap) {
      const b = snap.energy.battery;
      const frac = b.charge / b.capacity;
      for (let i = 0; i < 4; i++) {
        const p = this.at(s, sp.anchors[`cell${i}`]);
        if (!p) continue;
        const h = Math.round(9 * frac);
        g.fillStyle = col('black');
        g.fillRect(p[0] - 1, p[1] - 11, 3, 11);
        for (let j = 0; j < h; j++) {
          const flow = b.active && (Math.floor(this.time * 10) + j) % 4 === 0;
          g.fillStyle = col(frac < 0.2 ? 'status-bad' : flow ? 'win-hot' : 'status-ok', b.active ? 1.1 : 0.85);
          g.fillRect(p[0], p[1] - 2 - j, 1, 1);
        }
      }
    }
    if (s.kind === 'turbine') {
      const p = this.at(s, sp.anchors.hub);
      const idx = Number(s.id.slice(1)) - 1;
      if (p) {
        const a = this.anim.turbine[idx] ?? 0;
        for (let b = 0; b < 3; b++) {
          const ang = a + (b * Math.PI * 2) / 3;
          const ex = p[0] + Math.cos(ang) * 16;
          const ey = p[1] + Math.sin(ang) * 16;
          line(g, p[0], p[1], ex, ey, col('metal-1'));
          line(g, p[0] + 1, p[1], ex + 1, ey, col('metal-2'));
        }
        g.fillStyle = col('white');
        g.fillRect(p[0] - 1, p[1] - 1, 3, 3);
        if (blink(1.6, 0.25, idx * 0.4)) {
          g.fillStyle = col('status-bad');
          g.fillRect(p[0], p[1] - 4, 1, 1);
        }
      }
    }
    if (s.kind === 'terminal' && snap) this.drawBoard(s, sp, snap);
    if (s.kind === 'tower') {
      const p = this.at(s, sp.anchors.beacon);
      if (p && this.light.terminal > 0.2 && blink(1.2, 0.4)) {
        g.fillStyle = col('status-bad', 1.2);
        g.fillRect(p[0], p[1], 2, 2);
      }
    }
    if (s.kind === 'warehouse' && snap) {
      const p = this.at(s, sp.anchors.beacon);
      const busy = snap.facilities.warehouse.activity > 0.3;
      if (p && busy && blink(0.7, 0.5)) {
        g.fillStyle = col('status-warn');
        g.fillRect(p[0] - 1, p[1], 2, 2);
      }
    }
    // string lights on the eaves, powered by the decorations circuit
    if (sp.lights.length && this.light.decor > 0.25 && s.kind !== 'giant-tree') {
      const colors: PaletteName[] = ['red', 'gold', 'green', 'blue'];
      sp.lights.forEach((lp, i) => {
        const p = this.at(s, lp);
        if (!p) return;
        const on = Math.floor(this.time * 2 + i * 0.5) % 3 !== 0;
        g.fillStyle = col(colors[i % 4] ?? 'gold', on ? 1.25 : 0.5, this.light.decor);
        g.fillRect(p[0], p[1], 1, 1);
      });
    }
    if (s.kind === 'giant-tree') {
      const colors: PaletteName[] = ['red', 'gold', 'blue', 'white', 'green'];
      const l = this.light.decor;
      sp.lights.forEach((lp, i) => {
        const p = this.at(s, lp);
        if (!p) return;
        const on = l > 0.25 && Math.sin(this.time * 2.2 + i * 1.7) > -0.3;
        g.fillStyle = on ? col(colors[i % 5] ?? 'gold', 1.25) : col('pine-4', 1.4);
        g.fillRect(p[0], p[1], 1, 1);
      });
    }
  }

  private drawBoard(s: Structure, sp: StructureSprite, snap: SimSnapshot) {
    const p = this.at(s, sp.anchors.board);
    if (!p) return;
    const g = this.bg;
    const remaining = Math.max(0, snap.deadlineMinute - simStore.simNow());
    const late = (snap.projectedDelay ?? 0) > 0.5;
    const text = snap.phase === 'departed' ? 'BYE' : snap.phase === 'ready' ? 'READY' : `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(Math.floor(remaining % 60)).padStart(2, '0')}`;
    const w = pixelTextWidth(text) + 4;
    g.fillStyle = col('black');
    g.fillRect(p[0] - Math.floor(w / 2), p[1] - 3, w, 9);
    g.fillStyle = col('stone-4');
    g.fillRect(p[0] - Math.floor(w / 2), p[1] + 6, w, 1);
    if (this.light.terminal > 0.15) pixelText(g, text, p[0] - Math.floor(w / 2) + 2, p[1] - 1, col(late ? 'status-bad' : snap.phase === 'ready' ? 'status-ok' : 'gold', 1.1));
  }

  // ---------- raised terrain ----------
  private collectTerrain(items: Drawable[]) {
    const g = this.bg;
    for (const st of this.terrain.strips) {
      const x = st.x - this.bx0;
      const y = st.y - this.by0;
      if (x > this.buf.width || y > this.buf.height || x + st.canvas.width < 0 || y + st.canvas.height < 0) continue;
      items.push({ key: st.key, draw: () => g.drawImage(st.canvas, x, y) });
    }
  }

  // ---------- static props ----------
  private collectStatic(items: Drawable[]) {
    const g = this.bg;
    const visible = (x: number, y: number) => x > -60 && y > -60 && x < this.buf.width + 60 && y < this.buf.height + 80;
    for (const t of this.trees) {
      const [wx, wy] = W(t.x, t.y);
      const x = Math.round(wx - this.bx0);
      const y = Math.round(wy - this.by0);
      if (!visible(x, y)) continue;
      items.push({
        key: t.key,
        draw: () => {
          g.drawImage(t.sprite.c, x - t.sprite.ax, y - t.sprite.ay);
          if (t.lights.length && this.light.decor > 0.25) {
            const colors: PaletteName[] = ['gold', 'red', 'blue', 'green'];
            t.lights.forEach(([dx, dy], i) => {
              if (Math.sin(this.time * 3 + i + t.seed) < -0.2) return;
              g.fillStyle = col(colors[(i + t.seed) % 4] ?? 'gold', 1.2, this.light.decor);
              g.fillRect(x + dx, y + dy, 1, 1);
            });
          }
        },
      });
    }
    for (const l of LAMPS) {
      const [wx, wy] = W(l.x, l.y);
      const x = Math.round(wx - this.bx0);
      const y = Math.round(wy - this.by0);
      if (!visible(x, y)) continue;
      const lamp = this.small.lamp;
      const lit = this.small.lampLit;
      if (!lamp || !lit) continue;
      items.push({
        key: this.pointKey(l.x, l.y),
        draw: () => {
          g.drawImage(lamp.c, x - lamp.ax, y - lamp.ay);
          const lv = this.light[l.zone];
          if (lv > 0.05) {
            g.globalAlpha = lv;
            g.drawImage(lit.c, x - lit.ax, y - lit.ay);
            g.globalAlpha = 1;
          }
        },
      });
    }
    for (const pr of PROPS) {
      const [wx, wy] = W(pr.x, pr.y);
      const x = Math.round(wx - this.bx0);
      const y = Math.round(wy - this.by0);
      if (!visible(x, y)) continue;
      const sp = pr.kind === 'presents' ? this.small[`presents${Math.round(pr.x) % 2}`] : pr.kind === 'fence' ? undefined : this.small[pr.kind];
      if (!sp) continue;
      items.push({ key: this.pointKey(pr.x, pr.y), draw: () => g.drawImage(sp.c, x - sp.ax, y - sp.ay) });
    }
    // power poles
    const poles = new Map<string, Pt>();
    for (const pl of POWER_LINES) for (const p of pl.pts) poles.set(`${p[0]},${p[1]}`, p);
    for (const p of poles.values()) {
      const [wx, wy] = W(p[0], p[1]);
      const x = Math.round(wx - this.bx0);
      const y = Math.round(wy - this.by0);
      if (!visible(x, y)) continue;
      items.push({
        key: this.pointKey(p[0], p[1]),
        draw: () => {
          g.fillStyle = col('wood-3');
          g.fillRect(x, y - 22, 1, 22);
          g.fillStyle = col('wood-2');
          g.fillRect(x + 1, y - 22, 1, 22);
          g.fillStyle = col('wood-3');
          g.fillRect(x - 3, y - 21, 8, 1);
          g.fillStyle = col('snow-hi');
          g.fillRect(x - 3, y - 22, 8, 1);
        },
      });
    }
  }

  private drawPowerLines(g: CanvasRenderingContext2D, snap: SimSnapshot | null) {
    const avail = snap?.energy.availability ?? 1;
    POWER_LINES.forEach((pl, li) => {
      const l = this.light[pl.zone];
      for (let i = 0; i < pl.pts.length - 1; i++) {
        const a = pl.pts[i];
        const b = pl.pts[i + 1];
        if (!a || !b) continue;
        const [ax, ay] = W(a[0], a[1], 21);
        const [bx, by] = W(b[0], b[1], 21);
        const x0 = ax - this.bx0 + 0.5;
        const y0 = ay - this.by0;
        const x1 = bx - this.bx0 + 0.5;
        const y1 = by - this.by0;
        const mx = (x0 + x1) / 2;
        const my = (y0 + y1) / 2 + 3;
        const wire = l > 0.3 ? lerpCol('stone-4', 'power', 0.25 * l) : col('stone-4');
        line(g, x0, y0, mx, my, wire);
        line(g, mx, my, x1, y1, wire);
        // energy pulses flow outward from the Energy Center
        if (l > 0.3) {
          const flicker = avail < 0.98 && Math.random() < 0.25;
          if (flicker) continue;
          const n = 2;
          for (let k = 0; k < n; k++) {
            const t = ((this.time * 0.8 + k / n + li * 0.13 + i * 0.31) % 1 + 1) % 1;
            const q = t < 0.5 ? t * 2 : (t - 0.5) * 2;
            const px = t < 0.5 ? x0 + (mx - x0) * q : mx + (x1 - mx) * q;
            const py = t < 0.5 ? y0 + (my - y0) * q : my + (y1 - my) * q;
            g.fillStyle = col('power', 1.2, l);
            g.fillRect(Math.round(px), Math.round(py), 1, 1);
          }
        }
      }
    });
  }

  // ---------- conveyors ----------
  private collectBelts(items: Drawable[], snap: SimSnapshot, simNow: number) {
    const g = this.bg;
    snap.belts.forEach((b, bi) => {
      const def = BELTS[b.id];
      const [fx, fy] = def.from;
      const [tx] = def.to;
      const len = tx - fx;
      const segs = Math.round(len * 2);
      const phase = this.anim.belt[bi] ?? 0;
      for (let s = 0; s < segs; s++) {
        const X = fx + (s + 0.5) / 2;
        const Y = fy;
        const [wx, wy] = W(X, Y, def.z);
        const x = Math.round(wx - this.bx0);
        const y = Math.round(wy - this.by0);
        items.push({
          key: this.pointKey(X, Y),
          draw: () => {
            // belt segment: 8 px along X (2:1 slope) with a 3 px thick body
            for (let i = -8; i < 8; i++) {
              const yy = y + Math.floor(i / 2);
              const stripe = ((i + Math.floor(phase * 4) + 400) % 4) < 2;
              g.fillStyle = col(stripe ? 'metal-4' : 'stone-4');
              g.fillRect(x + i, yy - 2, 1, 2);
              g.fillStyle = col('metal-3');
              g.fillRect(x + i, yy, 1, 1);
              g.fillStyle = col('gold-dark', 0.9);
              g.fillRect(x + i, yy + 1, 1, 1);
            }
            if (s % 2 === 0) {
              g.fillStyle = col('metal-4');
              g.fillRect(x - 1, y + 1, 1, def.z - 1);
              g.fillStyle = col('metal-3');
              g.fillRect(x, y + 1, 1, def.z - 1);
            }
          },
        });
      }
      // gifts riding on the belt: one sprite per transit slot, positioned by simulated time
      const n = b.slots.length;
      const sub = snap.speed > 4 ? 0.5 : b.moving ? (simNow / 0.25) % 1 : 0;
      b.slots.forEach((count, i) => {
        if (count < 4) return;
        const t = (i + sub) / n;
        const X = fx + t * len;
        const [wx, wy] = W(X, fy, def.z + 2);
        const x = Math.round(wx - this.bx0);
        const y = Math.round(wy - this.by0);
        const sp = this.gifts[(i + Math.floor(simNow / 0.25)) % this.gifts.length];
        if (!sp) return;
        items.push({
          key: this.pointKey(X, fy) + 0.001,
          draw: () => {
            g.drawImage(sp.c, x - sp.ax, y - sp.ay);
            if (count > 30) {
              const sp2 = this.gifts[(i + 3) % this.gifts.length];
              if (sp2) g.drawImage(sp2.c, x - sp2.ax, y - sp2.ay - 6);
            }
          },
        });
      });
    });
  }

  // ---------- piles (queues and inventory) ----------
  private pileCount(id: keyof typeof PILES, snap: SimSnapshot): number {
    const f = snap.facilities;
    switch (id) {
      case 'factoryOut': return f.factory.outputQueue;
      case 'wrapIn': return f.wrapping.inputQueue;
      case 'wrapOut': return f.wrapping.outputQueue;
      case 'storage': return f.warehouse.inputQueue;
      case 'staging': return snap.dockStaging;
      case 'ramp': return f.terminal.inputQueue;
    }
    return 0;
  }

  private collectPiles(items: Drawable[], snap: SimSnapshot) {
    const g = this.bg;
    for (const id of PILE_IDS) {
      const def: PileDef = PILES[id];
      const q = this.pileCount(id, snap);
      const boxes = Math.min(def.cols * def.rows * def.maxHeight, Math.ceil(q / def.unit));
      if (boxes <= 0) continue;
      const cells = def.cols * def.rows;
      const cx = def.x + (def.cols * 0.4) / 2;
      const cy = def.y + (def.rows * 0.4) / 2;
      items.push({
        key: this.pointKey(cx, cy),
        draw: () => {
          // fill the floor first, then stack upward, drawn back to front
          const order: Array<[number, number]> = [];
          for (let r = 0; r < def.rows; r++) for (let c = 0; c < def.cols; c++) order.push([c, r]);
          order.sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
          for (let lvl = 0; lvl < def.maxHeight; lvl++) {
            for (let k = 0; k < order.length; k++) {
              const idx = lvl * cells + k;
              if (idx >= boxes) break;
              const cell = order[k];
              if (!cell) continue;
              const X = def.x + cell[0] * 0.4;
              const Y = def.y + cell[1] * 0.4;
              const [wx, wy] = W(X, Y, lvl * 6);
              const sp = this.gifts[Math.floor(hash(cell[0], cell[1], lvl) * this.gifts.length)];
              if (sp) g.drawImage(sp.c, Math.round(wx - this.bx0 - sp.ax), Math.round(wy - this.by0 - sp.ay));
            }
          }
        },
      });
    }
  }

  // ---------- cargo sleds ----------
  private sledPos(s: SledSnapshot, rank: number, prog: number): { p: Pt; dir: 'x' | 'y' } {
    const along = (path: Pt[], t: number): { p: Pt; dir: 'x' | 'y' } => {
      let total = 0;
      const seg: number[] = [];
      for (let i = 0; i < path.length - 1; i++) {
        const a = path[i];
        const b = path[i + 1];
        if (!a || !b) continue;
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        seg.push(d);
        total += d;
      }
      let dist = clamp(t, 0, 1) * total;
      for (let i = 0; i < seg.length; i++) {
        const d = seg[i] ?? 0;
        const a = path[i];
        const b = path[i + 1];
        if (!a || !b) continue;
        if (dist <= d || i === seg.length - 1) {
          const k = d > 0 ? dist / d : 0;
          return { p: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k], dir: Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? 'x' : 'y' };
        }
        dist -= d;
      }
      return { p: path[0] ?? [0, 0], dir: 'x' };
    };
    const bay = SLED.dockBays[rank % 2] ?? [33, 28.5];
    switch (s.state) {
      case 'queued': return { p: SLED.dockQueue[Math.min(rank, SLED.dockQueue.length - 1)] ?? [30, 29.4], dir: 'x' };
      case 'loading': return { p: bay, dir: 'x' };
      case 'outbound': return along([SLED.dockBays[1] ?? bay, ...SLED.outbound], prog);
      case 'unloadQueue': return { p: SLED.termQueue[Math.min(rank, SLED.termQueue.length - 1)] ?? [41, 27.4], dir: 'y' };
      case 'unloading': return { p: SLED.termBays[rank % 2] ?? [43.6, 26.3], dir: 'x' };
      case 'returning': return along(SLED.returning, prog);
      case 'parked': return { p: SLED.depot[Math.min(rank, SLED.depot.length - 1)] ?? [27, 31.4], dir: 'x' };
    }
    return { p: [30, 30], dir: 'x' };
  }

  private collectSleds(items: Drawable[], snap: SimSnapshot, dt: number) {
    const g = this.bg;
    const ranks: Record<string, number> = {};
    const travel = 2.6;
    for (const s of snap.sleds) {
      const rank = ranks[s.state] ?? 0;
      ranks[s.state] = rank + 1;
      // extrapolate progress between server updates
      const st = this.sledProgress.get(s.id);
      let prog = s.progress;
      if (s.state === 'outbound' || s.state === 'returning') {
        const local = st && st.state === s.state ? st.p + (snap.paused ? 0 : (dt * snap.speed) / 60 / travel) : s.progress;
        prog = Math.abs(local - s.progress) > 0.25 ? s.progress : local + (s.progress - local) * 0.15;
      }
      this.sledProgress.set(s.id, { p: prog, state: s.state });
      const { p, dir } = this.sledPos(s, rank, prog);
      const loadLvl = s.load <= 0 ? 0 : Math.min(3, Math.ceil((s.load / snap.sledCapacity) * 3));
      const sp = this.sledSprites[`${dir}${loadLvl}`];
      if (!sp) continue;
      const [wx, wy] = W(p[0], p[1]);
      const x = Math.round(wx - this.bx0);
      const y = Math.round(wy - this.by0);
      const moving = s.state === 'outbound' || s.state === 'returning';
      const bob = moving ? Math.round(Math.sin(this.time * 12 + s.id) * 0.5) : 0;
      items.push({ key: this.pointKey(p[0], p[1]), draw: () => g.drawImage(sp.c, x - sp.ax, y - sp.ay + bob) });
    }
  }

  // ---------- elves ----------
  private collectElves(items: Drawable[], snap: SimSnapshot, dt: number, simRate: number) {
    const g = this.bg;
    const activity = (z: Zone): number => {
      if (z === 'factory' || z === 'wrapping' || z === 'warehouse' || z === 'terminal') {
        const f = snap.facilities[z];
        return clamp(f.activity, 0, 1.3) * clamp(f.workers / f.nominalWorkers, 0, 1.5);
      }
      if (z === 'energy') return snap.energy.workers > 20 ? 1.2 : 0.6;
      return (this.light.decor * 0.6 + 0.4) * (snap.energy.availability > 0.6 ? 1 : 0.4);
    };
    for (const e of this.elves) {
      const wk = WALKS[e.walk];
      if (!wk) continue;
      const act = activity(wk.zone);
      const n = wk.zone === 'decor' ? 6 : 4;
      if (e.rank >= Math.round(n * Math.min(1, act + 0.15))) continue;
      const pts = wk.pts;
      let total = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (a && b) total += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      const v = (0.7 * e.speed * (0.4 + Math.min(1, act) * 0.6) * Math.max(0.3, simRate)) / Math.max(1, total);
      e.t += e.dir * v * dt;
      if (e.t > 1) {
        e.t = 1;
        e.dir = -1;
      } else if (e.t < 0) {
        e.t = 0;
        e.dir = 1;
      }
      let dist = e.t * total;
      let pos: Pt = pts[0] ?? [0, 0];
      let dxs = 1;
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        if (!a || !b) continue;
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (dist <= d || i === pts.length - 2) {
          const k = d > 0 ? Math.min(1, dist / d) : 0;
          pos = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
          dxs = isoX(b[0] - a[0], b[1] - a[1]) * e.dir;
          break;
        }
        dist -= d;
      }
      const [wx, wy] = W(pos[0], pos[1]);
      const x = Math.round(wx - this.bx0);
      const y = Math.round(wy - this.by0);
      const fr = this.elfF[Math.floor(this.time * 6 * e.speed) % 2];
      const gift = this.gifts[(e.walk + e.rank) % this.gifts.length];
      if (!fr) continue;
      items.push({
        key: this.pointKey(pos[0], pos[1]),
        draw: () => {
          if (dxs < 0) {
            g.save();
            g.translate(x * 2, 0);
            g.scale(-1, 1);
            g.drawImage(fr.c, x - fr.ax, y - fr.ay);
            g.restore();
          } else g.drawImage(fr.c, x - fr.ax, y - fr.ay);
          if (e.carry && gift && act > 0.3) g.drawImage(gift.c, x - gift.ax, y - gift.ay - 8);
        },
      });
    }
  }

  // ---------- Santa's sleigh ----------
  private sleighPos(): { X: number; Y: number; Z: number } {
    const [hx, hy] = SLEIGH_HOME;
    const d = this.departure;
    if (d.stage === 'idle') return { X: hx, Y: hy, Z: 0 };
    const t = d.t;
    if (t < 1.2) return { X: hx, Y: hy, Z: 0 };
    const tt = t - 1.2;
    const X = hx + tt * tt * 1.1 + tt * 0.6;
    const Z = tt > 2.2 ? (tt - 2.2) ** 2 * 28 + (tt - 2.2) * 20 : 0;
    return { X, Y: hy - Math.max(0, tt - 2.2) * 2.4, Z };
  }

  private collectSleigh(items: Drawable[], snap: SimSnapshot) {
    const g = this.bg;
    const sleigh = this.small.sleigh;
    if (!sleigh || this.departure.stage === 'gone') return;
    const { X, Y, Z } = this.sleighPos();
    const [wx, wy] = W(X, Y, Z);
    const x = Math.round(wx - this.bx0);
    const y = Math.round(wy - this.by0);
    const flying = this.departure.stage !== 'idle';
    const frac = snap.phase === 'departed' ? 1 : clamp(snap.loaded / snap.requiredGifts, 0, 1);
    const key = Z > 6 ? 999 : this.pointKey(X, Y);
    items.push({
      key,
      draw: () => {
        // shadow on the runway while grounded
        if (Z < 60) {
          const [sx, sy] = W(X, Y, 0);
          g.fillStyle = col('night', 1, 0.35 * (1 - Z / 60));
          g.fillRect(Math.round(sx - this.bx0) - 12, Math.round(sy - this.by0) - 1, 26, 2);
        }
        // reindeer team ahead along +X
        const gallop = flying ? 12 : 2.5;
        for (let i = 0; i < 5; i++) {
          const pair = i;
          const lead = i === 4;
          const dX = 1.2 + pair * 0.75;
          for (const side of lead ? [0] : [-0.22, 0.22]) {
            const [rx, ry] = W(X + dX, Y + side, Z + (flying ? Math.sin(this.time * 6 + i) * 2 : 0));
            const frames = lead ? this.rudolfF : this.deerF;
            const fr = frames[Math.floor(this.time * gallop + i + (side > 0 ? 1 : 0)) % 2];
            if (fr) g.drawImage(fr.c, Math.round(rx - this.bx0) - fr.ax, Math.round(ry - this.by0) - fr.ay);
          }
        }
        // harness
        const [h0x, h0y] = W(X + 0.5, Y, Z + 6);
        const [h1x, h1y] = W(X + 4.2, Y, Z + 5);
        line(g, h0x - this.bx0, h0y - this.by0, h1x - this.bx0, h1y - this.by0, col('gold-dark'));
        g.drawImage(sleigh.c, x - sleigh.ax, y - sleigh.ay);
        // presents loaded on the sleigh, proportional to gifts loaded
        const slots = 28;
        const n = Math.round(frac * slots);
        for (let i = 0; i < n; i++) {
          const row = i < 10 ? 0 : i < 18 ? 1 : i < 24 ? 2 : 3;
          const inRow = row === 0 ? i : row === 1 ? i - 10 : row === 2 ? i - 18 : i - 24;
          const width = [10, 8, 6, 4][row] ?? 4;
          const gx = x - 9 + inRow * 2 + (10 - width) + (row % 2);
          const gy = y - 11 - row * 3;
          const c: PaletteName = GIFT_COLORS[(i * 3) % GIFT_COLORS.length] ?? 'gold';
          g.fillStyle = col(c);
          g.fillRect(gx, gy, 3, 3);
          g.fillStyle = col(c, 0.7);
          g.fillRect(gx + 2, gy + 1, 1, 2);
          g.fillStyle = col('gold', 1.1);
          g.fillRect(gx + 1, gy, 1, 1);
        }
      },
    });
  }

  private updateDeparture(snap: SimSnapshot | null, dt: number) {
    const d = this.departure;
    if (!snap) return;
    if (snap.runId !== d.runId) {
      d.runId = snap.runId;
      d.stage = 'idle';
      d.t = 0;
      this.follow = null;
      this.onDeparture?.('idle');
    }
    if (snap.phase === 'departed' && d.stage === 'idle') {
      d.stage = 'takeoff';
      d.t = 0;
      this.onDeparture?.('takeoff');
      this.target.zoom = Math.max(this.minZoom, 2);
      this.anchor = null;
      this.follow = () => {
        const { X, Y, Z } = this.sleighPos();
        const [wx, wy] = W(X + 2, Y, Z);
        return [wx, wy - 30];
      };
    }
    if (d.stage === 'takeoff' || d.stage === 'flying') {
      d.t += dt;
      if (d.t > 3.4 && d.stage === 'takeoff') {
        d.stage = 'flying';
        this.onDeparture?.('flying');
      }
      // sparkle trail
      const { X, Y, Z } = this.sleighPos();
      if (d.t > 1.2) {
        for (let i = 0; i < 6; i++) {
          const [wx, wy] = W(X - 0.3 + Math.random() * 0.4, Y + (Math.random() - 0.5) * 0.4, Z + 3 + Math.random() * 6);
          this.particles.emit({ x: wx, y: wy, vx: (Math.random() - 0.5) * 10, vy: Math.random() * 10, max: 1.5 + Math.random() * 2, size: Math.random() < 0.3 ? 2 : 1, kind: 'sparkle', hue: Math.floor(Math.random() * 4) });
        }
      }
      if (d.t > 9.5) {
        d.stage = 'gone';
        this.follow = null;
        this.onDeparture?.('gone');
        // a final shower of stars across the sky
        for (let i = 0; i < 80; i++) {
          const [wx, wy] = W(X, Y, Z);
          this.particles.emit({ x: wx + (Math.random() - 0.5) * 80, y: wy + (Math.random() - 0.5) * 40, vx: (Math.random() - 0.5) * 40, vy: Math.random() * 20, max: 2 + Math.random() * 2, size: 2, kind: 'sparkle', hue: i });
        }
      }
    }
  }

  // ---------- particles ----------
  private emitAt(s: string, anchor: string, kind: 'smoke' | 'dark-smoke' | 'steam', rate: number, dt: number, size = 2) {
    const st = STRUCTURES.find((x) => x.id === s);
    const sp = this.sprites.get(s);
    const a = sp?.anchors[anchor];
    if (!st || !a) return;
    if (Math.random() > rate * dt) return;
    const [wx, wy] = W0(st.x + a[0], st.y + a[1], a[2] + this.sg(st));
    this.particles.emit({ x: wx + (Math.random() - 0.5) * 2, y: wy, vx: (Math.random() - 0.5) * 3, vy: -6 - Math.random() * 6, max: 2.5 + Math.random() * 2.5, size, kind, hue: 0 });
  }

  private emitParticles(snap: SimSnapshot | null, dt: number, simRate: number) {
    if (!snap || dt === 0) return;
    const act = (id: ProcessId) => clamp(snap.facilities[id].activity, 0, 1.5);
    const f = act('factory');
    this.emitAt('factory', 'smoke1', 'smoke', f * 9 * Math.max(0.5, simRate), dt, 3);
    this.emitAt('factory', 'smoke2', 'smoke', f * 7 * Math.max(0.5, simRate), dt, 3);
    if (snap.facilities.factory.status === 'broken') this.emitAt('factory', 'smoke1', 'dark-smoke', 6, dt, 3);
    for (let i = 1; i <= 5; i++) this.emitAt(`cottage-${i}`, 'smoke', 'smoke', 2.5, dt, 2);
    this.emitAt('canteen', 'smoke', 'smoke', 4 * this.light.canteen, dt, 2);
    snap.energy.generators.forEach((gen, i) => {
      const id = gen.kind === 'backup' ? 'G4' : `G${i + 1}`;
      if (gen.status === 'online') this.emitAt(id, 'smoke', 'smoke', 4 * (gen.output / gen.rated), dt, 2);
      if (gen.status === 'overloaded') this.emitAt(id, 'smoke', 'dark-smoke', 9, dt, 3);
      if (gen.status === 'failed' || gen.status === 'tripped') this.emitAt(id, 'smoke', 'dark-smoke', 3, dt, 2);
      if (gen.status === 'overloaded' || gen.status === 'failed') {
        const st = STRUCTURES.find((x) => x.id === id);
        if (st && Math.random() < dt * (gen.status === 'failed' ? 6 : 10)) {
          const [wx, wy] = W(st.x + 0.8, st.y + 1.5, 10);
          for (let k = 0; k < 4; k++) this.particles.emit({ x: wx, y: wy, vx: (Math.random() - 0.5) * 40, vy: -20 - Math.random() * 20, max: 0.5, size: 1, kind: 'spark', hue: 0 });
        }
      }
    });
    const anyOver = snap.energy.generators.some((x) => x.status === 'overloaded');
    if (anyOver || snap.energy.availability < 0.9) {
      const st = STRUCTURES.find((x) => x.id === 'transformer');
      if (st && Math.random() < dt * 5) {
        const [wx, wy] = W(st.x + 0.7, st.y + 0.7, 22);
        for (let k = 0; k < 5; k++) this.particles.emit({ x: wx, y: wy, vx: (Math.random() - 0.5) * 50, vy: -10 - Math.random() * 30, max: 0.4, size: 1, kind: 'spark', hue: 0 });
      }
    }
    // road snow-melt steam vents
    const melt = snap.energy.consumers.find((c) => c.id === 'snowmelt');
    if (melt && melt.supplied > melt.demand * 0.5 && Math.random() < dt * 3) {
      const X = 26 + Math.random() * 14;
      const [wx, wy] = W(X, 28.5 + Math.random() * 1.3, 0);
      this.particles.emit({ x: wx, y: wy, vx: 0, vy: -4, max: 2, size: 2, kind: 'steam', hue: 0 });
    }
  }

  // ---------- glows ----------
  private drawGlows(g: CanvasRenderingContext2D, snap: SimSnapshot | null) {
    const put = (c: HTMLCanvasElement | undefined, wx: number, wy: number, a: number) => {
      if (!c || a <= 0.02) return;
      g.globalAlpha = Math.min(1, a);
      g.drawImage(c, Math.round(wx - this.bx0 - c.width / 2), Math.round(wy - this.by0 - c.height / 2));
    };
    for (const s of STRUCTURES) {
      const sp = this.sprites.get(s.id);
      if (!sp) continue;
      const l = this.light[s.zone];
      for (const gl of sp.glows) {
        const [wx, wy] = W0(s.x + gl[0], s.y + gl[1], gl[2] + this.sg(s));
        put(this.glows.win, wx, wy, l * 0.55);
      }
      if (s.kind === 'giant-tree') {
        const a = sp.anchors.star;
        if (a) {
          const [wx, wy] = W0(s.x + a[0], s.y + a[1], a[2] + this.sg(s));
          put(this.glows.gold, wx, wy, this.light.decor * (0.7 + Math.sin(this.time * 3) * 0.2));
        }
      }
    }
    for (const lp of LAMPS) {
      const [wx, wy] = W(lp.x, lp.y, 0);
      put(this.glows.lampBig, wx, wy + 2, this.light[lp.zone] * 0.35);
      const [hx, hy] = W(lp.x, lp.y, 19);
      put(this.glows.tiny, hx, hy, this.light[lp.zone]);
    }
    if (snap) {
      // generator status beacons
      snap.energy.generators.forEach((gen, i) => {
        const st = STRUCTURES.find((x) => x.id === (gen.kind === 'backup' ? 'G4' : `G${i + 1}`));
        if (!st) return;
        const [wx, wy] = W(st.x + st.w, st.y + st.d / 2, 12);
        const bad = gen.status === 'failed' || gen.status === 'tripped';
        if (bad) put(this.glows.red, wx, wy, Math.sin(this.time * 6) > 0 ? 0.9 : 0.2);
        else if (gen.status === 'overloaded') put(this.glows.amber, wx, wy, Math.sin(this.time * 14) > 0 ? 0.9 : 0.3);
        else if (gen.status === 'online') put(this.glows.green, wx, wy, 0.5);
      });
      if (snap.energy.battery.active) {
        const st = STRUCTURES.find((x) => x.id === 'battery');
        if (st) {
          const [wx, wy] = W(st.x + st.w / 2, st.y + st.d, 8);
          put(this.glows.green, wx, wy, 0.7 + Math.sin(this.time * 5) * 0.3);
        }
      }
      // runway glow and Rudolph's nose
      const lt = this.light.terminal;
      for (let x = RUNWAY.x0; x <= RUNWAY.x1; x += 2) {
        const [wx, wy] = W(x, (RUNWAY.y0 + RUNWAY.y1) / 2);
        put(this.glows.lamp, wx, wy, lt * (snap.phase === 'ready' ? 0.35 : 0.12));
      }
      if (this.departure.stage !== 'gone') {
        const { X, Y, Z } = this.sleighPos();
        const [nx, ny] = W(X + 4.4, Y, Z + 4);
        put(this.glows.red, nx + 4, ny, Math.sin(this.time * 4) > -0.2 ? 0.9 : 0.4);
      }
      // sled headlights
      g.globalAlpha = 1;
    }
    g.globalAlpha = 1;
  }

  // ---------- in-world overlays ----------
  private drawOverlays(g: CanvasRenderingContext2D, snap: SimSnapshot | null, simNow: number) {
    if (!snap) return;
    void simNow;
    // energy distribution: small bolt markers over shed zones
    const shed = (z: ProcessId) => snap.facilities[z].status === 'dark';
    for (const id of PROCESS_IDS) {
      if (!shed(id) || Math.sin(this.time * 5) < 0) continue;
      const s = STRUCTURES.find((x) => x.id === id);
      const sp = this.sprites.get(id);
      const a = sp?.anchors.tag;
      if (!s || !a) continue;
      const [wx, wy] = W(s.x + a[0], s.y + a[1], a[2] - 14);
      const x = Math.round(wx - this.bx0);
      const y = Math.round(wy - this.by0);
      const bolt = ['  RR', ' RR ', 'RRRR', ' RR ', 'RR  '];
      bolt.forEach((row, j) => {
        for (let i = 0; i < row.length; i++) {
          if (row[i] !== 'R') continue;
          g.fillStyle = col('status-bad', 1.1);
          g.fillRect(x - 2 + i, y + j, 1, 1);
        }
      });
    }
  }

  private updateTags() {
    for (const s of STRUCTURES) {
      if (!s.facility || !MAIN_STRUCTURES.has(s.kind)) continue;
      const sp = this.sprites.get(s.id);
      const a = sp?.anchors.tag;
      if (!a) continue;
      const [wx, wy] = W0(s.x + a[0], s.y + a[1], a[2] + this.sg(s));
      const [x, y] = this.toScreen(wx, wy);
      this.tags[s.facility] = { x, y, visible: x > -80 && y > -40 && x < this.cssW + 80 && y < this.cssH + 40 };
    }
  }
}
