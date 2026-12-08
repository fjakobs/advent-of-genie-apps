// Deterministic course generation shared by both skiers so the human and the
// AI face an identical sequence of gates and obstacles. Everything derives
// from a single seed, so the same seed replays the same mountain.

export type ObstacleKind = 'tree' | 'rock' | 'flag';

export interface Obstacle {
  id: number;
  d: number; // distance down the slope, in metres
  x: number; // lane position, normalised to [-1, 1]
  r: number; // collision radius in normalised lane units
  kind: ObstacleKind;
  deadly: boolean;
  seed: number; // stable per-obstacle art jitter
}

export interface Gate {
  id: number;
  d: number; // distance down the slope, in metres
  x: number; // centre of the opening, normalised [-1, 1]
  half: number; // half-width of the opening in normalised units
}

// Mulberry32 — tiny, fast, deterministic PRNG.
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const LANE_MIN = -1;
export const LANE_MAX = 1;
export const PLAYABLE = 0.82;

export const GATE_HALF = 0.24; // opening half-width (must be inside to pass)
const GATE_BUFFER = 15; // metres kept clear of obstacles before & after a gate

const RADIUS: Record<ObstacleKind, number> = {
  tree: 0.075,
  rock: 0.085,
  flag: 0.0,
};

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Lazily grows a deterministic course of mandatory gates with scattered
 * hazards in between. Call `ensureUpTo`, then read `gates` and `obstacles`.
 */
export class ObstacleField {
  readonly obstacles: Obstacle[] = [];
  readonly gates: Gate[] = [];
  private rng: () => number;
  private nextGateD = 70; // first gate, offset so skiing straight misses it
  private lastGateD = 0;
  private gateIndex = 0;
  private nextId = 0;
  readonly seed: number;

  constructor(seed: number) {
    this.seed = seed;
    this.rng = mulberry32(seed);
  }

  ensureUpTo(maxD: number): void {
    while (this.nextGateD < maxD + 120) this.placeCycle();
  }

  private placeCycle(): void {
    const d = this.nextGateD;
    // Scatter a few hazards in the clear span between the previous gate and
    // this one, keeping a buffer so nothing sits right before/after a gate.
    this.scatterObstacles(this.lastGateD + GATE_BUFFER, d - GATE_BUFFER);

    // Place the gate, alternating sides so the racers must weave.
    const side = this.gateIndex % 2 === 0 ? 1 : -1;
    const flip = this.rng() < 0.18 ? -1 : 1; // occasionally repeat a side
    const mag = 0.26 + this.rng() * 0.34; // 0.26 .. 0.60 from centre
    this.gates.push({
      id: this.nextId++,
      d,
      x: clamp(side * flip * mag, -0.62, 0.62),
      half: GATE_HALF,
    });
    this.gateIndex++;
    this.lastGateD = d;

    // Gates tighten up (closer together) as the run goes on.
    const spacing = Math.max(44, 64 - d * 0.012);
    this.nextGateD = d + spacing * (0.85 + this.rng() * 0.3);
  }

  private scatterObstacles(from: number, to: number): void {
    if (to <= from) return;
    const span = to - from;
    // Progressive density: hazards get more frequent the deeper you go — from
    // ~1 per 23 m near the top down to ~1 per 11 m far down the mountain.
    // Each sits at its own distance, so they're faced one-at-a-time (always
    // passable); the challenge is the rising frequency plus the rising speed.
    const spacing = Math.max(11, 23 - from * 0.013);
    const count = Math.floor(span / spacing);
    for (let i = 0; i < count; i++) {
      const d = from + ((i + 0.5) / count) * span + (this.rng() - 0.5) * 6;
      if (d < from || d > to) continue;
      const kindRoll = this.rng();
      const kind: ObstacleKind = kindRoll < 0.6 ? 'tree' : 'rock';
      this.obstacles.push({
        id: this.nextId++,
        d,
        x: (this.rng() * 2 - 1) * PLAYABLE,
        r: RADIUS[kind],
        kind,
        deadly: true,
        seed: (this.rng() * 1e9) | 0,
      });
    }
  }
}

// Gentle, deterministic winding of the whole slope — purely visual.
export function slopeWind(d: number): number {
  return Math.sin(d * 0.0065) * 0.26 + Math.sin(d * 0.0019 + 1.3) * 0.14;
}

// Speed ramps up steadily with distance travelled (metres per second), so the
// run keeps getting faster the longer a skier survives.
export function speedAt(distance: number): number {
  return Math.min(56, 17 + distance * 0.028);
}
