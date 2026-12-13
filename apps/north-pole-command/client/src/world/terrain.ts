// Pre-rendered ground: a floating snowy island with roads, plazas, ice, runway and terraced hills.
// Level-0 ground is one static canvas. Raised tiles are cut into diagonal strips (one per x+y) so the
// renderer can depth-sort them with trees, elves and buildings.
import { col, type PaletteName } from './palette';
import { hash, isoX, isoY, line, Px } from './iso';
import { LEVEL, MAP_H, MAP_W, MAX_LEVEL, RUNWAY, type TileKind } from './layout';

export const CLIFF = 44;

export interface TerrainStrip {
  canvas: HTMLCanvasElement;
  /** W-space position of canvas pixel (0,0). */
  x: number;
  y: number;
  /** Depth key: tile x + y + 1. */
  key: number;
}

export interface Terrain {
  canvas: HTMLCanvasElement;
  x0: number;
  y0: number;
  strips: TerrainStrip[];
}

type Shader = (u: number, v: number, w: number, h: number) => string | null;

/** Snow-capped rock face. Strata follow absolute height so neighbouring terraces line up. */
function rock(z0: number, f: number, uoff: number): Shader {
  return (u, v, _w, hh) => {
    const gu = u + uoff;
    const fromTop = hh - 1 - v;
    const z = z0 + v;
    const lip = 2 + (hash(gu, 0, 5) < 0.45 ? 1 : 0) + (hash(gu >> 1, 1, 6) < 0.18 ? 2 : 0);
    if (fromTop < lip) return col(fromTop === 0 ? 'snow-hi' : 'snow-1', f);
    if (fromTop < lip + 4 && hash(gu, 3, 9) < 0.14 && fromTop - lip < 1 + (gu % 3)) return col('ice-1', f);
    const m = ((Math.floor(z / 3) % 3) + 3) % 3;
    const strata: PaletteName = m === 0 ? 'cliff-2' : m === 1 ? 'cliff-1' : 'cliff-3';
    const fade = z < 0 ? 0.55 + 0.45 * Math.max(0, 1 + z / CLIFF) : 1;
    const ledge = z > 0 && ((z % LEVEL) + LEVEL) % LEVEL === LEVEL - 1 && hash(gu >> 2, z, 4) < 0.5;
    if (ledge) return col('snow-2', f);
    return col(hash(gu >> 2, z >> 2, 2) < 0.03 ? 'snow-3' : strata, f * fade);
  };
}

/** Dressed-stone retaining wall, with a staircase where `stairs` is set. */
function terraceWall(f: number, uoff: number, stairs: boolean): Shader {
  return (u, v, w, hh) => {
    const gu = u + uoff;
    const fromTop = hh - 1 - v;
    if (fromTop === 0) return col('snow-hi', f);
    if (stairs && Math.abs(u - w / 2) < 7) return col(v % 2 === 1 ? 'snow-1' : 'plaza-2', f * (0.85 + Math.floor(v / 2) * 0.04));
    if (v % 4 === 0 || (gu + (Math.floor(v / 4) % 2) * 3) % 6 === 0) return col('stone-4', f);
    return col('stone-2', f);
  };
}

export function buildTerrain(tiles: TileKind[][], heights: number[][]): Terrain {
  const left = MAP_H * 16 + 4;
  const w = (MAP_W + MAP_H) * 16 + 8;
  const h = (MAP_W + MAP_H) * 8 + CLIFF + 8;
  const p = new Px(w, h, left, 4);
  const kindAt = (x: number, y: number): TileKind | null => (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? null : (tiles[x]?.[y] ?? 'snow'));
  const hAt = (x: number, y: number) => heights[x]?.[y] ?? 0;

  for (let x = 0; x < MAP_W; x++) {
    for (let y = 0; y < MAP_H; y++) {
      const k = kindAt(x, y) ?? 'snow';
      // the village terrace is flat, so its paving goes in the static layer (only its walls are sorted)
      const lv = k === 'plaza' ? hAt(x, y) : 0;
      if (hAt(x, y) > 0 && k !== 'plaza') continue;
      const seed = x * 131 + y * 17;
      p.top(x, x + 1, y, y + 1, lv * LEVEL, (u, v) => tileColor(k, u + x * 32, v + y * 16, seed, 0));
    }
  }
  // snowbanks along road edges
  for (let x = 0; x < MAP_W; x++) {
    for (let y = 0; y < MAP_H; y++) {
      const k = kindAt(x, y);
      if (k !== 'road' && k !== 'runway' && k !== 'apron') continue;
      const bank = (nx: number, ny: number) => {
        const n = kindAt(nx, ny);
        return (n === 'snow' || n === 'yard') && hAt(nx, ny) === 0;
      };
      const c = col('snow-hi');
      const c2 = col('snow-1');
      if (bank(x, y - 1)) {
        line(p.g, p.sx(x, y), p.sy(x, y), p.sx(x + 1, y) - 1, p.sy(x + 1, y), c);
        line(p.g, p.sx(x, y) + 1, p.sy(x, y) + 1, p.sx(x + 1, y) - 2, p.sy(x + 1, y) + 1, c2);
      }
      if (bank(x - 1, y)) {
        line(p.g, p.sx(x, y), p.sy(x, y), p.sx(x, y + 1) + 1, p.sy(x, y + 1), c);
        line(p.g, p.sx(x, y) - 1, p.sy(x, y) + 1, p.sx(x, y + 1) + 2, p.sy(x, y + 1) + 1, c2);
      }
      if (bank(x, y + 1)) line(p.g, p.sx(x, y + 1), p.sy(x, y + 1) - 1, p.sx(x + 1, y + 1) - 1, p.sy(x + 1, y + 1) - 1, c2);
      if (bank(x + 1, y)) line(p.g, p.sx(x + 1, y), p.sy(x + 1, y) - 1, p.sx(x + 1, y + 1) + 1, p.sy(x + 1, y + 1) - 1, c2);
    }
  }
  for (let x = Math.ceil(RUNWAY.x0); x < MAP_W; x += 1) {
    const yc = (RUNWAY.y0 + RUNWAY.y1) / 2;
    line(p.g, p.sx(x + 0.15, yc), p.sy(x + 0.15, yc), p.sx(x + 0.6, yc), p.sy(x + 0.6, yc), col('white', 0.9));
  }
  // island cliffs under level-0 rim tiles (raised rim tiles carry their own, taller cliff)
  for (let x = 0; x < MAP_W; x++) if (hAt(x, MAP_H - 1) === 0) p.faceY(MAP_H, x, x + 1, -CLIFF, 0, rock(-CLIFF, 0.95, x * 16));
  for (let y = 0; y < MAP_H; y++) if (hAt(MAP_W - 1, y) === 0) p.faceX(MAP_W, y, y + 1, -CLIFF, 0, rock(-CLIFF, 0.72, (MAP_H - y) * 16));

  return { canvas: p.c, x0: -left, y0: -4, strips: buildStrips(tiles, heights) };
}

function buildStrips(tiles: TileKind[][], heights: number[][]): TerrainStrip[] {
  const hAt = (x: number, y: number) => (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H ? -1 : (heights[x]?.[y] ?? 0));
  const strips: TerrainStrip[] = [];
  for (let s = 0; s <= MAP_W + MAP_H - 2; s++) {
    const raised: Array<[number, number]> = [];
    for (let x = Math.max(0, s - MAP_H + 1); x <= Math.min(MAP_W - 1, s); x++) {
      const y = s - x;
      if (hAt(x, y) > 0) raised.push([x, y]);
    }
    // contiguous segments keep each strip canvas small
    const segments: Array<Array<[number, number]>> = [];
    for (const t of raised) {
      const last = segments[segments.length - 1];
      const prev = last?.[last.length - 1];
      if (last && prev && t[0] - prev[0] <= 2) last.push(t);
      else segments.push([t]);
    }
    for (const seg of segments) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [x, y] of seg) {
        const hz = hAt(x, y) * LEVEL;
        const rim = x === MAP_W - 1 || y === MAP_H - 1;
        minX = Math.min(minX, isoX(x, y + 1));
        maxX = Math.max(maxX, isoX(x + 1, y));
        minY = Math.min(minY, isoY(x, y, hz));
        maxY = Math.max(maxY, isoY(x + 1, y + 1, rim ? -CLIFF : 0));
      }
      const ox = Math.floor(minX) - 1;
      const oy = Math.floor(minY) - 1;
      const p = new Px(Math.ceil(maxX - ox) + 2, Math.ceil(maxY - oy) + 2, -ox, -oy);
      for (const [x, y] of seg) {
        const lv = hAt(x, y);
        const hz = lv * LEVEL;
        const k = tiles[x]?.[y] ?? 'snow';
        const plaza = k === 'plaza';
        if (!plaza) p.top(x, x + 1, y, y + 1, hz, (u, v) => tileColor(k, u + x * 32, v + y * 16, x * 131 + y * 17, lv));
        // front faces down to the neighbour, or down the island cliff at the rim
        const ny = hAt(x, y + 1);
        const nx = hAt(x + 1, y);
        const lowY = ny < 0 ? -CLIFF : ny * LEVEL;
        const lowX = nx < 0 ? -CLIFF : nx * LEVEL;
        if (lowY < hz) {
          const wall = plaza && ny >= 0 && tiles[x]?.[y + 1] !== 'plaza';
          p.faceY(y + 1, x, x + 1, lowY, hz, wall ? terraceWall(0.95, x * 16, x === 27) : rock(lowY, 0.95, x * 16));
        }
        if (lowX < hz) {
          const wall = plaza && nx >= 0 && tiles[x + 1]?.[y] !== 'plaza';
          p.faceX(x + 1, y, y + 1, lowX, hz, wall ? terraceWall(0.72, (MAP_H - y) * 16, y === 14) : rock(lowX, 0.72, (MAP_H - y) * 16));
        }
      }
      strips.push({ canvas: p.c, x: ox, y: oy, key: s + 1 });
    }
  }
  return strips;
}

function tileColor(k: TileKind, gx: number, gy: number, seed: number, level: number): string {
  const lift = 1 + Math.min(MAX_LEVEL, level) * 0.012;
  switch (k) {
    case 'snow': {
      // soft wind-blown drifts: smooth bands with a 2x2 ordered-dither edge, no random speckle
      const wave = Math.sin(gx * 0.03 + Math.sin(gy * 0.06) * 2) + Math.sin(gy * 0.05 - gx * 0.015);
      const th = ((gx & 1) + (gy & 1) * 2) * 0.08;
      const base: PaletteName = wave > 1.0 + th - level * 0.12 ? 'snow-1' : wave < -1.1 - th ? 'snow-3' : 'snow-2';
      return col(base, lift);
    }
    case 'yard':
      return col('snow-2', 0.97);
    case 'road': {
      const tracks = (gx + gy * 2) % 11 < 1 || (gx - gy * 2 + 400) % 13 < 1;
      return col(tracks ? 'road-3' : 'road-1');
    }
    case 'plaza': {
      const brick = ((gx >> 2) + (gy >> 1)) % 2 === 0;
      return col(brick ? 'plaza-1' : 'plaza-2');
    }
    case 'ice': {
      const streak = (gx * 3 + gy * 5 + seed) % 37 < 2;
      return col(streak ? 'ice-1' : (gx + gy * 2) % 40 < 20 ? 'ice-2' : 'ice-3');
    }
    case 'runway':
      return col('stone-4', 0.85);
    case 'apron':
      return col('stone-3', 0.92);
    case 'found':
      return col('snow-3', 0.95);
  }
  return col('snow-2');
}
