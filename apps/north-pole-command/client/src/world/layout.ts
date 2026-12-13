// Campus map: tiles, structures, transport routes, power lines and walking paths, in tile coordinates.
import type { ProcessId } from '../../../shared/sim-types';
import { rng } from './iso';

export const MAP_W = 58;
export const MAP_H = 40;

export type TileKind = 'snow' | 'road' | 'plaza' | 'ice' | 'runway' | 'apron' | 'found' | 'yard';
/** Light zones: a facility, a nonessential consumer, or the energy center itself. */
export type Zone = ProcessId | 'energy' | 'decor' | 'canteen' | 'always';

export type StructureKind =
  | 'factory' | 'wrapping' | 'warehouse' | 'terminal' | 'energy-hall' | 'generator' | 'backup-gen' | 'battery'
  | 'transformer' | 'turbine' | 'cottage' | 'canteen' | 'giant-tree' | 'pole-marker' | 'tower';

export interface Structure {
  id: string;
  kind: StructureKind;
  x: number;
  y: number;
  w: number;
  d: number;
  zone: Zone;
  /** Facility the structure belongs to for clicks and inspection. */
  facility: ProcessId | 'energy' | null;
  variant?: number;
}

export const STRUCTURES: Structure[] = [
  { id: 'factory', kind: 'factory', x: 9, y: 22, w: 7, d: 6, zone: 'factory', facility: 'factory' },
  { id: 'wrapping', kind: 'wrapping', x: 22, y: 23, w: 5, d: 5, zone: 'wrapping', facility: 'wrapping' },
  { id: 'warehouse', kind: 'warehouse', x: 31, y: 22, w: 8, d: 5, zone: 'warehouse', facility: 'warehouse' },
  { id: 'terminal', kind: 'terminal', x: 42, y: 20, w: 6, d: 5, zone: 'terminal', facility: 'terminal' },
  { id: 'energy-hall', kind: 'energy-hall', x: 9, y: 6, w: 6, d: 4, zone: 'energy', facility: 'energy' },
  { id: 'G1', kind: 'generator', x: 16.4, y: 6.2, w: 1.6, d: 1.6, zone: 'energy', facility: 'energy' },
  { id: 'G2', kind: 'generator', x: 16.4, y: 8.4, w: 1.6, d: 1.6, zone: 'energy', facility: 'energy' },
  { id: 'G3', kind: 'generator', x: 16.4, y: 10.6, w: 1.6, d: 1.6, zone: 'energy', facility: 'energy' },
  { id: 'G4', kind: 'backup-gen', x: 9.2, y: 11.4, w: 2.4, d: 1.2, zone: 'energy', facility: 'energy' },
  { id: 'battery', kind: 'battery', x: 12.2, y: 11.4, w: 3.6, d: 1.1, zone: 'energy', facility: 'energy' },
  { id: 'transformer', kind: 'transformer', x: 21, y: 9, w: 1.4, d: 1.4, zone: 'energy', facility: 'energy' },
  { id: 'T1', kind: 'turbine', x: 3.2, y: 4.2, w: 0.6, d: 0.6, zone: 'always', facility: 'energy' },
  { id: 'T2', kind: 'turbine', x: 5.2, y: 9.2, w: 0.6, d: 0.6, zone: 'always', facility: 'energy' },
  { id: 'T3', kind: 'turbine', x: 2.6, y: 14.2, w: 0.6, d: 0.6, zone: 'always', facility: 'energy' },
  { id: 'tower', kind: 'tower', x: 48.6, y: 20.6, w: 1.3, d: 1.3, zone: 'terminal', facility: 'terminal' },
  { id: 'canteen', kind: 'canteen', x: 31, y: 10, w: 3, d: 2.2, zone: 'canteen', facility: null },
  { id: 'cottage-1', kind: 'cottage', x: 24, y: 8, w: 2, d: 2, zone: 'decor', facility: null, variant: 0 },
  { id: 'cottage-2', kind: 'cottage', x: 27.5, y: 7.6, w: 2, d: 2, zone: 'decor', facility: null, variant: 1 },
  { id: 'cottage-3', kind: 'cottage', x: 35.5, y: 9.5, w: 2, d: 2, zone: 'decor', facility: null, variant: 2 },
  { id: 'cottage-4', kind: 'cottage', x: 36, y: 13.5, w: 2, d: 2, zone: 'decor', facility: null, variant: 0 },
  { id: 'cottage-5', kind: 'cottage', x: 39.5, y: 11, w: 2, d: 2, zone: 'decor', facility: null, variant: 1 },
  { id: 'giant-tree', kind: 'giant-tree', x: 27.2, y: 12.6, w: 1.6, d: 1.6, zone: 'decor', facility: null },
  { id: 'pole-marker', kind: 'pole-marker', x: 30.4, y: 15.4, w: 0.4, d: 0.4, zone: 'decor', facility: null },
];

// ---------- transport ----------
export type Pt = [number, number];

export const BELTS: Record<'factory-wrapping' | 'wrapping-warehouse', { from: Pt; to: Pt; z: number }> = {
  'factory-wrapping': { from: [16, 26.2], to: [22, 26.2], z: 12 },
  'wrapping-warehouse': { from: [27, 25.6], to: [31, 25.6], z: 12 },
};

export const SLED: Record<'dockBays' | 'dockQueue' | 'outbound' | 'termBays' | 'termQueue' | 'returning' | 'depot', Pt[]> = {
  dockBays: [[33.6, 28.5], [36.6, 28.5]],
  dockQueue: [[31.6, 29.4], [30.4, 29.4], [29.2, 29.4], [28.0, 29.4], [26.8, 29.4], [25.6, 29.4]],
  outbound: [[38.4, 28.5], [40.4, 28.5], [41.6, 26.6], [43.4, 26.4]],
  termBays: [[43.6, 26.3], [45.6, 26.3]],
  termQueue: [[41.4, 27.4], [40.6, 28.0]],
  returning: [[44.6, 27.2], [41.6, 27.4], [40.2, 29.4], [32.8, 29.4]],
  depot: [[26.2, 31.4], [27.6, 31.4], [29.0, 31.4], [30.4, 31.4], [31.8, 31.4], [33.2, 31.4]],
};

export const SLEIGH_HOME: Pt = [44.8, 29.1];
export const RUNWAY = { x0: 42, x1: 57.5, y0: 27.9, y1: 30.4 };

// ---------- queues shown as gift piles ----------
export interface PileDef {
  id: string;
  x: number;
  y: number;
  cols: number;
  rows: number;
  /** gifts per box drawn */
  unit: number;
  maxHeight: number;
}
export const PILES: Record<'factoryOut' | 'wrapIn' | 'wrapOut' | 'storage' | 'staging' | 'ramp', PileDef> = {
  factoryOut: { id: 'factoryOut', x: 16.4, y: 26.9, cols: 4, rows: 3, unit: 60, maxHeight: 4 },
  wrapIn: { id: 'wrapIn', x: 20.4, y: 26.9, cols: 3, rows: 3, unit: 90, maxHeight: 5 },
  wrapOut: { id: 'wrapOut', x: 27.4, y: 26.4, cols: 4, rows: 3, unit: 60, maxHeight: 4 },
  storage: { id: 'storage', x: 39.6, y: 22.2, cols: 4, rows: 6, unit: 110, maxHeight: 4 },
  staging: { id: 'staging', x: 31.4, y: 27.25, cols: 12, rows: 1, unit: 40, maxHeight: 3 },
  ramp: { id: 'ramp', x: 46.6, y: 25.8, cols: 4, rows: 2, unit: 60, maxHeight: 4 },
};

// ---------- power lines ----------
export interface PowerLine {
  zone: Zone;
  pts: Pt[];
}
const TRUNK: Pt[] = [[21.7, 9.7], [21.3, 14.5], [21.3, 20.4]];
export const POWER_LINES: PowerLine[] = [
  { zone: 'factory', pts: [...TRUNK, [16.5, 20.6], [12.5, 20.6]] },
  { zone: 'wrapping', pts: [...TRUNK, [24.5, 21.4]] },
  { zone: 'warehouse', pts: [...TRUNK, [27, 20.6], [31, 20.6], [35, 20.6]] },
  { zone: 'terminal', pts: [...TRUNK, [27, 20.6], [31, 20.6], [35, 20.6], [39.5, 19.4], [43.5, 19.0]] },
  { zone: 'canteen', pts: [[21.7, 9.7], [24.2, 11.6], [28.6, 11.4], [31.4, 11.2]] },
  { zone: 'decor', pts: [[21.3, 14.5], [25, 15.6], [29.5, 16.5], [34.5, 16.2], [38.5, 14.6]] },
];

// ---------- walking routes for elves ----------
export const WALKS: Array<{ zone: Zone; pts: Pt[] }> = [
  { zone: 'decor', pts: [[7, 18.5], [52, 18.5]] },
  { zone: 'decor', pts: [[19.5, 6], [19.5, 33]] },
  { zone: 'decor', pts: [[25.5, 12], [30, 12], [30, 16.5], [25.5, 16.5], [25.5, 12]] },
  { zone: 'canteen', pts: [[31.4, 12.6], [33.6, 12.6], [33.6, 17.4]] },
  { zone: 'factory', pts: [[9.2, 29.6], [16.2, 29.6], [16.6, 24.5]] },
  { zone: 'factory', pts: [[8.2, 22.4], [8.2, 29.4], [12, 29.6]] },
  { zone: 'wrapping', pts: [[21.6, 28.8], [27.4, 28.8], [27.4, 24.5]] },
  { zone: 'warehouse', pts: [[31.2, 28.0], [39.2, 28.0]] },
  { zone: 'warehouse', pts: [[39.4, 21.6], [43, 21.6]] },
  { zone: 'terminal', pts: [[46.5, 26.6], [45.6, 28.2], [46.8, 26.4]] },
  { zone: 'terminal', pts: [[41.6, 25.8], [48.4, 25.8]] },
  { zone: 'energy', pts: [[8.6, 10.6], [15.6, 10.6], [15.8, 6.2]] },
  { zone: 'energy', pts: [[19, 6.4], [19, 12.6], [16, 13.2]] },
];

const decorLamp = (x: number, y: number): { x: number; y: number; zone: Zone } => ({ x, y, zone: 'decor' });
export const LAMPS: Array<{ x: number; y: number; zone: Zone }> = [
  ...[8, 13, 18, 23, 28, 33, 38, 43, 48].map((x) => decorLamp(x, 18.95)),
  ...[9, 14].map((y) => decorLamp(18.6, y)),
  ...[24, 29, 32].map((y) => decorLamp(20.6, y)),
  { x: 8.4, y: 30.4, zone: 'factory' },
  { x: 16.6, y: 30.4, zone: 'factory' },
  { x: 21.4, y: 29.6, zone: 'wrapping' },
  { x: 28.2, y: 29.0, zone: 'wrapping' },
  { x: 31, y: 30.4, zone: 'warehouse' },
  { x: 36, y: 30.4, zone: 'warehouse' },
  { x: 40.6, y: 30.4, zone: 'warehouse' },
  { x: 42.4, y: 25.6, zone: 'terminal' },
  { x: 8.4, y: 12.4, zone: 'energy' },
];

export const PROPS: Array<{ kind: 'snowman' | 'candy' | 'bench' | 'fence' | 'crate' | 'presents'; x: number; y: number; r?: number }> = [
  { kind: 'snowman', x: 24.4, y: 15.8 },
  { kind: 'snowman', x: 6.8, y: 31.4 },
  { kind: 'snowman', x: 37.6, y: 16.8 },
  { kind: 'presents', x: 28.9, y: 14.6 },
  { kind: 'presents', x: 26.6, y: 14.2 },
  ...[22, 26, 30, 34, 38, 42, 46].map((x) => ({ kind: 'candy' as const, x, y: 19.4 })),
  ...[8, 12].map((y) => ({ kind: 'candy' as const, x: 21.4, y })),
  { kind: 'bench', x: 25.6, y: 16.9 },
  { kind: 'bench', x: 30.4, y: 12.4 },
  { kind: 'crate', x: 40, y: 26.0 },
  { kind: 'crate', x: 8.0, y: 26.5 },
  { kind: 'crate', x: 8.2, y: 24.6 },
];

// ---------- tiles ----------
export function buildTiles(): TileKind[][] {
  const t: TileKind[][] = Array.from({ length: MAP_W }, () => Array.from({ length: MAP_H }, (): TileKind => 'snow'));
  const fill = (x0: number, y0: number, x1: number, y1: number, k: TileKind) => {
    for (let x = Math.max(0, x0); x < Math.min(MAP_W, x1); x++) for (let y = Math.max(0, y0); y < Math.min(MAP_H, y1); y++) { const col = t[x]; if (col) col[y] = k; }
  };
  fill(8, 5, 22, 14, 'yard'); // energy compound
  fill(8, 21, 17, 29, 'found');
  fill(21, 22, 28, 29, 'found');
  fill(30, 21, 43, 28, 'found');
  fill(41, 19, 51, 25, 'found');
  fill(6, 18, 53, 19, 'road'); // main avenue
  fill(19, 5, 20, 34, 'road'); // north-south avenue
  fill(7, 30, 41, 31, 'road'); // south road
  fill(25, 28, 41, 30, 'road'); // sled lanes
  fill(40, 26, 42, 30, 'road');
  fill(23, 11, 31, 18, 'plaza'); // village square
  fill(41, 25, 49, 28, 'apron');
  fill(Math.floor(RUNWAY.x0), 28, MAP_W, 30, 'runway');
  fill(25, 31, 35, 32, 'apron'); // sled depot
  fill(44, 2, 53, 8, 'ice'); // frozen pond
  fill(45, 8, 51, 10, 'ice');
  return t;
}

/** Random pine forest on free snow tiles, denser toward the island rim. */
export function buildTrees(tiles: TileKind[][]): Array<{ x: number; y: number; size: number; lights: boolean }> {
  const r = rng(4242);
  const out: Array<{ x: number; y: number; size: number; lights: boolean }> = [];
  const blocked = (x: number, y: number) => {
    for (const s of STRUCTURES) if (x > s.x - 1.2 && x < s.x + s.w + 0.6 && y > s.y - 1.2 && y < s.y + s.d + 0.6) return true;
    for (const [, p] of Object.entries(PILES)) if (x > p.x - 1 && x < p.x + p.cols * 0.6 + 1 && y > p.y - 1 && y < p.y + p.rows * 0.6 + 1) return true;
    return false;
  };
  for (let x = 0; x < MAP_W; x++) {
    for (let y = 0; y < MAP_H; y++) {
      if (tiles[x]?.[y] !== 'snow') continue;
      const edge = Math.min(x, y, MAP_W - 1 - x, MAP_H - 1 - y);
      const near = (dx: number, dy: number) => tiles[x + dx]?.[y + dy] && tiles[x + dx]?.[y + dy] !== 'snow';
      if (near(1, 0) || near(-1, 0) || near(0, 1) || near(0, -1)) continue;
      const p = edge < 2 ? 0.55 : edge < 4 ? 0.3 : 0.09;
      if (r() > p) continue;
      const tx = x + 0.2 + r() * 0.6;
      const ty = y + 0.2 + r() * 0.6;
      if (blocked(tx, ty)) continue;
      out.push({ x: tx, y: ty, size: r() < 0.25 ? 2 : r() < 0.6 ? 1 : 0, lights: edge > 3 && r() < 0.18 });
    }
  }
  return out;
}

// ---------- elevation ----------
/** Pixel height of one terrain level. */
export const LEVEL = 10;
export const MAX_LEVEL = 7;

/**
 * Terrain levels per tile. The working campus (roads, buildings, transport) stays at level 0 so the
 * simulation geometry is unchanged. Snowy terraced hills rise toward the island rim, and the village
 * square sits on a one-level stone terrace. Hills only rise one level per tile away from anything busy,
 * so they never hide campus activity behind them.
 */
export function buildHeights(tiles: TileKind[][]): number[][] {
  const busy: boolean[][] = Array.from({ length: MAP_W }, (_, x) => Array.from({ length: MAP_H }, (_, y) => tiles[x]?.[y] !== 'snow'));
  for (const st of STRUCTURES) {
    if (st.kind === 'turbine') continue;
    for (let x = Math.floor(st.x); x < Math.ceil(st.x + st.w); x++) {
      for (let y = Math.floor(st.y); y < Math.ceil(st.y + st.d); y++) {
        const c = busy[x];
        if (c && y >= 0 && y < MAP_H) c[y] = true;
      }
    }
  }
  for (const p of [...PROPS, ...LAMPS]) {
    const c = busy[Math.floor(p.x)];
    if (c) c[Math.floor(p.y)] = true;
  }
  // Chebyshev distance from anything busy
  const dist: number[][] = Array.from({ length: MAP_W }, () => Array.from({ length: MAP_H }, () => 99));
  for (let x = 0; x < MAP_W; x++) {
    for (let y = 0; y < MAP_H; y++) {
      if (!busy[x]?.[y]) continue;
      for (let dx = -8; dx <= 8; dx++) {
        for (let dy = -8; dy <= 8; dy++) {
          const c = dist[x + dx];
          const yy = y + dy;
          if (!c || yy < 0 || yy >= MAP_H) continue;
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          if (d < (c[yy] ?? 99)) c[yy] = d;
        }
      }
    }
  }
  const bumps: Array<[number, number, number, number]> = [
    [1, 2, 9, 7], [3, 12, 6, 3.6], [24, -2, 9, 5.5], [37, -1, 7, 4.5], [-1, 22, 7, 4.5],
    [3, 41, 10, 7], [19, 42, 9, 6], [34, 41, 7, 4.2], [50, 41, 9, 6], [59, 16, 7, 6], [59, 1, 6, 5],
  ];
  const h: number[][] = Array.from({ length: MAP_W }, () => Array.from({ length: MAP_H }, () => 0));
  for (let x = 0; x < MAP_W; x++) {
    for (let y = 0; y < MAP_H; y++) {
      const col = h[x];
      if (!col) continue;
      const k = tiles[x]?.[y];
      if (k === 'plaza') {
        col[y] = 1;
        continue;
      }
      if (k !== 'snow') continue;
      let e = 0;
      for (const [bx, by, r, a] of bumps) {
        const d2 = ((x + 0.5 - bx) ** 2 + (y + 0.5 - by) ** 2) / (r * r);
        e += a * Math.exp(-d2 * 1.4);
      }
      e += Math.sin(x * 0.7 + y * 0.3) * 0.35 + Math.sin(y * 0.9 - x * 0.4) * 0.3;
      const d = dist[x]?.[y] ?? 99;
      // terrain strips are depth-sorted, so hills may climb two levels per tile away from the campus
      col[y] = Math.max(0, Math.min(MAX_LEVEL, Math.floor(e), d * 2 - 2));
    }
  }
  return h;
}
