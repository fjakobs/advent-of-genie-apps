import * as L from 'leaflet';
import { ZIP_CENTROIDS } from '../data/zipCentroids';

export type RawTrip = { t: number; dur: number; pz: string; dz: string; dist: number };
export type VizMode = 'deliveries' | 'heatmap' | 'trails';

export type Stats = {
  simTime: number; // epoch ms
  tMin: number;
  tMax: number;
  dispatched: number;
  inFlight: number;
  distanceMiles: number;
  busiestHood: string;
  busiestCount: number;
  hour: number;
  totalTrips: number;
};

type PreparedTrip = {
  t: number; // pickup epoch ms
  lo0: number;
  la0: number;
  lo1: number;
  la1: number;
  loc: number; // bezier control (lng)
  lac: number; // bezier control (lat)
  dist: number;
  hood: number;
  color: number;
};

// Dark, cinematic, keyless basemap: Esri "Dark Gray Canvas" raster tiles, rendered
// by Leaflet (plain <img> tiles — no WebGL/worker, reliable everywhere, CORS-enabled).
const BASEMAP_TILES =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}';
const BASEMAP_LABELS =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}';
const BASEMAP_ATTRIBUTION = 'Tiles © Esri — Esri, HERE, Garmin, © OpenStreetMap contributors';
const INITIAL_CENTER: [number, number] = [40.754, -73.968]; // [lat, lng]
const INITIAL_ZOOM = 11;
const ET_OFFSET_MS = -5 * 3600 * 1000; // Eastern Standard Time (data is Jan–Feb)
const KX = Math.cos((40.75 * Math.PI) / 180); // lng compression at NYC latitude

/* ---- Glow sprites ---- */
const SPRITE_COLORS = ['#fff1cf', '#ffb067', '#ff5a36', '#aee6ff']; // ivory, gold, lava, ice
function makeGlow(color: string): HTMLCanvasElement {
  const s = 64;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  grad.addColorStop(0, color);
  grad.addColorStop(0.25, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
  return c;
}

/* ---- Time-of-day atmosphere wash (tints the whole scene with the clock) ---- */
type Sky = { tint: [number, number, number]; alpha: number };
const SKY_KEYS: { h: number; sky: Sky }[] = [
  { h: 0, sky: { tint: [8, 18, 44], alpha: 0.34 } }, // deep night
  { h: 5, sky: { tint: [34, 26, 60], alpha: 0.3 } }, // pre-dawn
  { h: 7, sky: { tint: [120, 68, 60], alpha: 0.22 } }, // dawn ember
  { h: 10, sky: { tint: [120, 150, 175], alpha: 0.08 } }, // day (cool)
  { h: 16, sky: { tint: [120, 150, 175], alpha: 0.08 } }, // afternoon
  { h: 18, sky: { tint: [132, 60, 52], alpha: 0.24 } }, // dusk ember
  { h: 20, sky: { tint: [16, 22, 50], alpha: 0.3 } }, // evening
  { h: 24, sky: { tint: [8, 18, 44], alpha: 0.34 } },
];
function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function skyAt(hourFloat: number): Sky {
  let i = 0;
  while (i < SKY_KEYS.length - 1 && SKY_KEYS[i + 1].h <= hourFloat) i++;
  const a = SKY_KEYS[i];
  const b = SKY_KEYS[Math.min(i + 1, SKY_KEYS.length - 1)];
  const span = b.h - a.h || 1;
  const t = Math.min(1, Math.max(0, (hourFloat - a.h) / span));
  return {
    tint: [
      lerp(a.sky.tint[0], b.sky.tint[0], t),
      lerp(a.sky.tint[1], b.sky.tint[1], t),
      lerp(a.sky.tint[2], b.sky.tint[2], t),
    ],
    alpha: lerp(a.sky.alpha, b.sky.alpha, t),
  };
}

export const SPEED_PRESETS = [
  { label: '15 min/s', value: 15 * 60 * 1000 },
  { label: '1 hr/s', value: 60 * 60 * 1000 },
  { label: '3 hr/s', value: 3 * 60 * 60 * 1000 },
  { label: '6 hr/s', value: 6 * 60 * 60 * 1000 },
  { label: '12 hr/s', value: 12 * 60 * 60 * 1000 },
];
const FLIGHT_SECONDS = 2.6;

function lowerBound(arr: Float64Array, value: number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class DeliveryMap {
  private map: L.Map;
  private mapReady = false;
  private overlay: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private fx: HTMLCanvasElement;
  private fxCtx: CanvasRenderingContext2D;
  private sprites: HTMLCanvasElement[];

  private trips: PreparedTrip[] = [];
  private times = new Float64Array(0);
  private cumDist = new Float64Array(0);
  private hoodNames: string[] = [];

  private tMin = 0;
  private tMax = 1;
  private simTime = 0;
  private speed = SPEED_PRESETS[2].value;
  private playing = false;
  private mode: VizMode = 'deliveries';
  private loop = true;

  private dpr = 1;
  private W = 0;
  private H = 0;

  private raf = 0;
  private lastTs = 0;
  private statsAccum = 0;
  private onStats: (s: Stats) => void = () => {};
  private ro: ResizeObserver | null = null;

  reducedMotion = false;

  constructor(container: HTMLDivElement, overlay: HTMLCanvasElement) {
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d')!;
    this.fx = document.createElement('canvas');
    this.fxCtx = this.fx.getContext('2d')!;
    this.sprites = SPRITE_COLORS.map(makeGlow);
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    this.map = L.map(container, {
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      minZoom: 9,
      maxZoom: 16,
      zoomControl: false,
      attributionControl: true,
      zoomSnap: 0.25,
      wheelPxPerZoomLevel: 90,
      preferCanvas: false,
      worldCopyJump: false,
    });
    L.tileLayer(BASEMAP_TILES, {
      maxZoom: 16,
      crossOrigin: true,
      attribution: BASEMAP_ATTRIBUTION,
      className: 'tm-basemap',
    }).addTo(this.map);
    L.tileLayer(BASEMAP_LABELS, {
      maxZoom: 16,
      crossOrigin: true,
      className: 'tm-labels',
    }).addTo(this.map);
    this.mapReady = true;

    // trails/heatmap persistence is screen-space; reset it when the camera moves
    this.map.on('move zoom zoomstart movestart', () => this.clearFx());

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);
    this.resize();
  }

  setStatsCallback(cb: (s: Stats) => void) {
    this.onStats = cb;
  }

  setTrips(raw: RawTrip[]) {
    const hoodIndex = new Map<string, number>();
    const prepared: PreparedTrip[] = [];
    for (let i = 0; i < raw.length; i++) {
      const r = raw[i];
      const pz = String(r.pz);
      const dz = String(r.dz);
      const rt = Number(r.t);
      const rdist = Number(r.dist) || 0;
      const a = ZIP_CENTROIDS[pz];
      const b = ZIP_CENTROIDS[dz];
      if (!a || !b || !Number.isFinite(rt)) continue;

      // perpendicular bezier control point (computed in locally-scaled space)
      const ax = a.lng * KX;
      const bx = b.lng * KX;
      const dx = bx - ax;
      const dy = b.lat - a.lat;
      const len = Math.hypot(dx, dy) || 1e-9;
      const bow = (i % 2 === 0 ? 1 : -1) * len * 0.16;
      const mcx = (ax + bx) / 2 + (-dy / len) * bow;
      const mcy = (a.lat + b.lat) / 2 + (dx / len) * bow;

      let hood = hoodIndex.get(a.n);
      if (hood === undefined) {
        hood = this.hoodNames.length;
        hoodIndex.set(a.n, hood);
        this.hoodNames.push(a.n);
      }
      let color: number;
      if (rdist < 1.5) color = i % 7 === 0 ? 3 : 0;
      else if (rdist < 4) color = 1;
      else color = 2;

      prepared.push({
        t: rt * 1000,
        lo0: a.lng,
        la0: a.lat,
        lo1: b.lng,
        la1: b.lat,
        loc: mcx / KX,
        lac: mcy,
        dist: rdist,
        hood,
        color,
      });
    }
    prepared.sort((p, q) => p.t - q.t);
    this.trips = prepared;
    this.times = new Float64Array(prepared.length);
    this.cumDist = new Float64Array(prepared.length);
    let acc = 0;
    for (let i = 0; i < prepared.length; i++) {
      this.times[i] = prepared[i].t;
      acc += prepared[i].dist;
      this.cumDist[i] = acc;
    }
    this.tMin = prepared.length ? prepared[0].t : 0;
    this.tMax = prepared.length ? prepared[prepared.length - 1].t : 1;
    this.simTime = this.tMin;
    this.clearFx();
    this.emitStats();
  }

  /* ---- controls ---- */
  setMode(m: VizMode) {
    if (m === this.mode) return;
    this.mode = m;
    this.clearFx();
  }
  setSpeed(v: number) {
    this.speed = v;
  }
  setPlaying(p: boolean) {
    this.playing = p;
  }
  isPlaying() {
    return this.playing;
  }
  getMode() {
    return this.mode;
  }
  setSimTime(ms: number) {
    this.simTime = Math.min(this.tMax, Math.max(this.tMin, ms));
    this.clearFx();
    this.emitStats();
  }
  skip(deltaMs: number) {
    this.setSimTime(this.simTime + deltaMs);
  }
  resetView() {
    this.map.flyTo(INITIAL_CENTER, INITIAL_ZOOM, { duration: 0.7 });
  }
  zoomBy(factor: number) {
    this.map.setZoom(this.map.getZoom() + (factor > 1 ? 0.8 : -0.8));
  }

  /* ---- lifecycle ---- */
  start() {
    if (this.raf) return;
    this.lastTs = performance.now();
    const tick = (ts: number) => {
      const dt = Math.min(0.05, (ts - this.lastTs) / 1000);
      this.lastTs = ts;
      if (this.playing && this.trips.length) {
        this.simTime += dt * this.speed;
        if (this.simTime >= this.tMax) {
          if (this.loop) {
            this.simTime = this.tMin;
            this.clearFx();
          } else {
            this.simTime = this.tMax;
            this.playing = false;
          }
        }
      }
      this.render();
      this.statsAccum += dt;
      if (this.statsAccum >= 0.2) {
        this.statsAccum = 0;
        this.emitStats();
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  destroy() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.ro?.disconnect();
    this.map.remove();
  }

  // Render a single frame on demand (used to validate when the tab is backgrounded
  // and requestAnimationFrame is throttled; harmless in normal operation).
  renderFrame() {
    this.render();
  }

  private resize() {
    const rect = this.overlay.getBoundingClientRect();
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = Math.max(1, Math.round(rect.width * this.dpr));
    this.H = Math.max(1, Math.round(rect.height * this.dpr));
    this.overlay.width = this.W;
    this.overlay.height = this.H;
    this.fx.width = this.W;
    this.fx.height = this.H;
    this.clearFx();
    this.map.invalidateSize(false);
  }

  private clearFx() {
    this.fxCtx.clearRect(0, 0, this.W, this.H);
  }

  private localHourFloat() {
    const d = new Date(this.simTime + ET_OFFSET_MS);
    return d.getUTCHours() + d.getUTCMinutes() / 60;
  }

  // Project a lng/lat to overlay (device-pixel) coordinates via the live map camera.
  private projX = 0;
  private projY = 0;
  private project(lng: number, lat: number) {
    const p = this.map.latLngToContainerPoint([lat, lng]);
    this.projX = p.x * this.dpr;
    this.projY = p.y * this.dpr;
  }
  private bezier(p: PreparedTrip, t: number) {
    const u = 1 - t;
    const lng = u * u * p.lo0 + 2 * u * t * p.loc + t * t * p.lo1;
    const lat = u * u * p.la0 + 2 * u * t * p.lac + t * t * p.la1;
    this.project(lng, lat);
  }

  private render() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.W, this.H);

    // time-of-day atmosphere wash over the basemap
    const sky = skyAt(this.localHourFloat());
    ctx.fillStyle = `rgba(${sky.tint[0] | 0},${sky.tint[1] | 0},${sky.tint[2] | 0},${sky.alpha})`;
    ctx.fillRect(0, 0, this.W, this.H);

    if (!this.mapReady || !this.trips.length) return;

    const flightSim = FLIGHT_SECONDS * this.speed;
    const lo = lowerBound(this.times, this.simTime - flightSim);
    const hi = lowerBound(this.times, this.simTime + 1);
    const activeCount = hi - lo;
    const MAX = 4200;
    const stride = activeCount > MAX ? Math.ceil(activeCount / MAX) : 1;
    const dpr = this.dpr;

    if (this.mode === 'deliveries') {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = lo; i < hi; i += stride) {
        const p = this.trips[i];
        const prog = (this.simTime - p.t) / flightSim;
        if (prog < 0 || prog > 1) continue;
        const spr = this.sprites[p.color];
        for (let k = 0; k < 4; k++) {
          const tt = prog - k * 0.045;
          if (tt < 0) break;
          this.bezier(p, tt);
          const fade = 1 - k / 4;
          const size = (3.2 + 2.6 * fade) * dpr;
          ctx.globalAlpha = 0.5 * fade;
          ctx.drawImage(spr, this.projX - size, this.projY - size, size * 2, size * 2);
        }
        this.bezier(p, prog);
        const hs = 3 * dpr;
        ctx.globalAlpha = 0.95;
        ctx.drawImage(this.sprites[0], this.projX - hs, this.projY - hs, hs * 2, hs * 2);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    } else if (this.mode === 'trails') {
      this.fxCtx.globalCompositeOperation = 'destination-out';
      this.fxCtx.fillStyle = 'rgba(0,0,0,0.012)';
      this.fxCtx.fillRect(0, 0, this.W, this.H);
      this.fxCtx.globalCompositeOperation = 'lighter';
      for (let i = lo; i < hi; i += stride) {
        const p = this.trips[i];
        const prog = (this.simTime - p.t) / flightSim;
        if (prog < 0 || prog > 1) continue;
        this.bezier(p, prog);
        const size = 2.4 * dpr;
        this.fxCtx.globalAlpha = 0.5;
        this.fxCtx.drawImage(this.sprites[p.color], this.projX - size, this.projY - size, size * 2, size * 2);
      }
      this.fxCtx.globalAlpha = 1;
      this.fxCtx.globalCompositeOperation = 'source-over';
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(this.fx, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    } else {
      this.fxCtx.globalCompositeOperation = 'destination-out';
      this.fxCtx.fillStyle = 'rgba(0,0,0,0.03)';
      this.fxCtx.fillRect(0, 0, this.W, this.H);
      this.fxCtx.globalCompositeOperation = 'lighter';
      for (let i = lo; i < hi; i += stride) {
        const p = this.trips[i];
        const prog = (this.simTime - p.t) / flightSim;
        if (prog < 0 || prog > 1) continue;
        const size = 15 * dpr;
        this.fxCtx.globalAlpha = 0.12;
        this.project(p.lo0, p.la0);
        this.fxCtx.drawImage(this.sprites[1], this.projX - size, this.projY - size, size * 2, size * 2);
        this.project(p.lo1, p.la1);
        this.fxCtx.drawImage(this.sprites[1], this.projX - size, this.projY - size, size * 2, size * 2);
      }
      this.fxCtx.globalAlpha = 1;
      this.fxCtx.globalCompositeOperation = 'source-over';
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(this.fx, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  private emitStats() {
    const idx = lowerBound(this.times, this.simTime + 1);
    const dispatched = idx;
    const distanceMiles = idx > 0 ? this.cumDist[idx - 1] : 0;
    const flightSim = FLIGHT_SECONDS * this.speed;
    const lo = lowerBound(this.times, this.simTime - flightSim);
    const inFlight = Math.max(0, idx - lo);

    const windowMs = Math.max(flightSim * 3, 90 * 60 * 1000);
    const rollLo = lowerBound(this.times, this.simTime - windowMs);
    const counts = new Map<number, number>();
    const scanStride = idx - rollLo > 6000 ? Math.ceil((idx - rollLo) / 6000) : 1;
    for (let i = rollLo; i < idx; i += scanStride) {
      const h = this.trips[i].hood;
      counts.set(h, (counts.get(h) ?? 0) + scanStride);
    }
    let busiest = -1;
    let best = 0;
    counts.forEach((v, k) => {
      if (v > best) {
        best = v;
        busiest = k;
      }
    });

    const d = new Date(this.simTime + ET_OFFSET_MS);
    this.onStats({
      simTime: this.simTime,
      tMin: this.tMin,
      tMax: this.tMax,
      dispatched,
      inFlight,
      distanceMiles,
      busiestHood: busiest >= 0 ? this.hoodNames[busiest] : '—',
      busiestCount: best,
      hour: d.getUTCHours(),
      totalTrips: this.trips.length,
    });
  }
}
