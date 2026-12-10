import { ObstacleField, speedAt, type Obstacle, type Gate } from './world';
import type { AiDecision, Move } from './aiDecide';

export type Side = 'human' | 'ai';

export interface TrailPoint {
  d: number;
  x: number;
}

export interface Particle {
  // Stored in screen space, short-lived snow spray.
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  size: number;
}

const SKIER_R = 0.05; // collision half-width in normalised lane units
const BOUND = 0.9; // skiers can reach a bit past the obstacle band
const HUMAN_STEER = 2.4; // normalised units / second
const AI_STEER = 3.2; // AI steers faster than the human — play to win
const STEER_ACCEL = 14;

export class Skier {
  x = 0;
  vx = 0;
  distance = 0;
  speed = 0;
  alive = true;
  finalDistance = 0;
  crashT = 0;
  crashX = 0; // screen x captured at crash for the tumble animation
  crashKind: string | null = null;
  lean = 0;
  trail: TrailPoint[] = [];
  particles: Particle[] = [];
  targetX = 0;
  cursor = 0;
  gateCursor = 0;
  readonly side: Side;

  constructor(side: Side) {
    this.side = side;
  }

  reset() {
    this.x = 0;
    this.vx = 0;
    this.distance = 0;
    this.speed = speedAt(0);
    this.alive = true;
    this.finalDistance = 0;
    this.crashT = 0;
    this.crashKind = null;
    this.lean = 0;
    this.trail = [];
    this.particles = [];
    this.targetX = 0;
    this.cursor = 0;
    this.gateCursor = 0;
  }
}

export interface Snapshot {
  human: { distance: number; speed: number; alive: boolean };
  ai: { distance: number; speed: number; alive: boolean };
  over: boolean;
  winner: Side | 'tie' | null;
  lastDecision: { move: Move; confidence: number } | null;
}

export class GameEngine {
  field: ObstacleField;
  human = new Skier('human');
  ai = new Skier('ai');
  humanSteer = 0; // -1 | 0 | 1
  elapsed = 0;
  lastDecision: { move: Move; confidence: number } | null = null;
  decisionAgeMs = 1e9;
  seed: number;

  constructor(seed: number) {
    this.seed = seed;
    this.field = new ObstacleField(seed);
    this.resetSkiers();
  }

  reset(seed: number) {
    this.seed = seed;
    this.field = new ObstacleField(seed);
    this.elapsed = 0;
    this.lastDecision = null;
    this.decisionAgeMs = 1e9;
    this.resetSkiers();
  }

  private resetSkiers() {
    this.human.reset();
    this.ai.reset();
    this.humanSteer = 0;
  }

  get over(): boolean {
    // Sudden death: the race ends the instant either skier crashes.
    return !this.human.alive || !this.ai.alive;
  }

  get winner(): Side | 'tie' | null {
    if (!this.over) return null;
    if (!this.human.alive && !this.ai.alive) return 'tie';
    return this.human.alive ? 'human' : 'ai';
  }

  snapshot(): Snapshot {
    return {
      human: { distance: this.human.distance, speed: this.human.speed, alive: this.human.alive },
      ai: { distance: this.ai.distance, speed: this.ai.speed, alive: this.ai.alive },
      over: this.over,
      winner: this.winner,
      lastDecision: this.lastDecision,
    };
  }

  update(dt: number) {
    if (this.over) return;
    this.elapsed += dt;
    this.decisionAgeMs += dt * 1000;
    this.field.ensureUpTo(Math.max(this.human.distance, this.ai.distance) + 300);

    this.stepSkier(this.human, dt, this.humanTargetVx());
    this.stepSkier(this.ai, dt, this.aiTargetVx());

    // On sudden death, lock in the survivor's distance for the result screen.
    if (this.over) {
      if (this.human.alive && this.human.finalDistance === 0) this.human.finalDistance = this.human.distance;
      if (this.ai.alive && this.ai.finalDistance === 0) this.ai.finalDistance = this.ai.distance;
    }
  }

  private humanTargetVx(): number {
    return this.humanSteer * HUMAN_STEER;
  }

  private aiTargetVx(): number {
    if (!this.ai.alive) return 0;
    const diff = this.ai.targetX - this.ai.x;
    const dead = 0.02;
    if (Math.abs(diff) < dead) return 0;
    return Math.sign(diff) * AI_STEER;
  }

  private stepSkier(s: Skier, dt: number, targetVx: number) {
    if (!s.alive) {
      s.crashT += dt;
      this.stepParticles(s, dt);
      return;
    }

    // Horizontal steering with smoothing.
    s.vx += (targetVx - s.vx) * Math.min(1, STEER_ACCEL * dt);
    s.x += s.vx * dt;
    if (s.x < -BOUND) {
      s.x = -BOUND;
      s.vx = 0;
    }
    if (s.x > BOUND) {
      s.x = BOUND;
      s.vx = 0;
    }
    s.lean += (s.vx - s.lean) * Math.min(1, 10 * dt);

    // Downhill progress.
    const prevD = s.distance;
    s.speed = speedAt(s.distance);
    s.distance += s.speed * dt;

    // Ski-track breadcrumbs.
    const lastT = s.trail[s.trail.length - 1];
    if (!lastT || s.distance - lastT.d > 1.6) {
      s.trail.push({ d: s.distance, x: s.x });
      if (s.trail.length > 22) s.trail.shift();
    }

    // Snow spray when carving.
    if (Math.abs(s.vx) > 0.6 && Math.random() < 0.6) {
      s.particles.push({
        x: 0,
        y: 0,
        vx: -s.vx * 20 + (Math.random() - 0.5) * 30,
        vy: 20 + Math.random() * 30,
        life: 0,
        max: 0.4 + Math.random() * 0.3,
        size: 1.5 + Math.random() * 2.5,
      });
    }
    this.stepParticles(s, dt);

    this.checkCollision(s, prevD);
    if (s.alive) this.checkGates(s);
  }

  private stepParticles(s: Skier, dt: number) {
    for (const p of s.particles) {
      p.life += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    s.particles = s.particles.filter((p) => p.life < p.max);
  }

  private checkCollision(s: Skier, prevD: number) {
    const obs = this.field.obstacles;
    // Advance the cursor past hazards well behind the skier.
    while (s.cursor < obs.length && obs[s.cursor].d < prevD - 12) s.cursor++;
    for (let i = s.cursor; i < obs.length; i++) {
      const o = obs[i];
      if (o.d > s.distance + 2) break;
      if (!o.deadly) continue;
      // Did we sweep across this hazard's row this frame?
      if (o.d >= prevD - 0.6 && o.d <= s.distance + 0.6) {
        if (Math.abs(o.x - s.x) < o.r + SKIER_R) {
          this.crash(s, o.kind);
          return;
        }
      }
    }
  }

  /** Gates are mandatory: miss the opening and the run is over. */
  private checkGates(s: Skier) {
    const gates = this.field.gates;
    while (s.gateCursor < gates.length) {
      const g = gates[s.gateCursor];
      if (g.d > s.distance) break; // not reached yet
      // Crossing the gate line this frame — must be inside the opening.
      if (Math.abs(s.x - g.x) > g.half) {
        this.crash(s, 'gate');
        return;
      }
      s.gateCursor++;
    }
  }

  private crash(s: Skier, kind: string) {
    s.alive = false;
    s.finalDistance = s.distance;
    s.crashT = 0;
    s.crashKind = kind;
    // Burst of snow on impact.
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 40 + Math.random() * 160;
      s.particles.push({
        x: 0,
        y: 0,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 30,
        life: 0,
        max: 0.6 + Math.random() * 0.6,
        size: 2 + Math.random() * 3.5,
      });
    }
  }

  // ----- AI (Databricks AI_DECIDE) -----

  /** How far ahead the AI "sensor" looks, in metres. */
  private aiHorizon(): number {
    return Math.max(80, this.ai.speed * 6 + 24);
  }

  /** The next gate the AI still has to pass, or null. */
  private nextGate(): Gate | null {
    for (const g of this.field.gates) {
      if (g.d - this.ai.distance > 0.5) return g;
    }
    return null;
  }

  /** Deadly hazards ahead of the AI, nearest first. */
  private aiHazards(): Obstacle[] {
    const horizon = this.aiHorizon();
    const out: Obstacle[] = [];
    for (const o of this.field.obstacles) {
      if (!o.deadly) continue;
      const ahead = o.d - this.ai.distance;
      if (ahead > 2 && ahead < horizon) out.push(o);
    }
    out.sort((a, b) => a.d - b.d);
    return out;
  }

  /** Build the natural-language situation handed to AI_DECIDE. */
  buildAiState(): string | null {
    if (!this.ai.alive) return null;
    const s = this.ai;
    const hazards = this.aiHazards().slice(0, 3);
    const speedNorm = ((s.speed - 17) / 27).toFixed(2);
    const parts: string[] = [];
    parts.push(
      `The AI ski racer is at track position X=${s.x.toFixed(2)} (track spans -1.00 far left to 1.00 far right).`,
    );
    parts.push(`Current speed is ${speedNorm} where 0 is slow and 1 is very fast.`);

    const gate = this.nextGate();
    if (gate) {
      const gt = ((gate.d - s.distance) / s.speed).toFixed(1);
      const where =
        gate.x < s.x - 0.05 ? 'to your left' : gate.x > s.x + 0.05 ? 'to your right' : 'straight ahead';
      parts.push(
        `There is a MANDATORY gate ahead (reached in ${gt}s): you MUST pass through its opening centred at X=${gate.x.toFixed(2)} (be within ${gate.half.toFixed(2)} of it). The gate is ${where}. Missing it ends the race, so steer toward it.`,
      );
    }

    if (hazards.length === 0) {
      parts.push('No obstacles are within sensor range ahead.');
    } else {
      const list = hazards
        .map((o) => {
          const t = ((o.d - s.distance) / s.speed).toFixed(1);
          const sideWord = o.x < s.x - 0.08 ? 'to the left' : o.x > s.x + 0.08 ? 'to the right' : 'directly ahead';
          return `a ${o.kind} at X=${o.x.toFixed(2)} (${sideWord}, reached in ${t}s)`;
        })
        .join('; ');
      parts.push(`Obstacles to avoid on the way: ${list}.`);
    }
    return parts.join(' ');
  }

  /** Apply a steering decision from AI_DECIDE. */
  applyAiDecision(decision: AiDecision) {
    this.lastDecision = { move: decision.move, confidence: decision.confidence };
    this.decisionAgeMs = 0;
    if (!this.ai.alive) return;
    const dir = decision.move === 'left' ? -1 : decision.move === 'right' ? 1 : 0;
    this.ai.targetX = this.computeTarget(dir);
  }

  /**
   * Decide where the AI steers. AI_DECIDE picks the heading; a mandatory gate
   * ahead sets the goal position (the AI must line up with its opening) while
   * the chosen line still dodges obstacles on the way.
   */
  private computeTarget(dir: number): number {
    const s = this.ai;
    const horizon = this.aiHorizon();
    const hazards = this.field.obstacles.filter((o) => {
      if (!o.deadly) return false;
      const ahead = o.d - s.distance;
      return ahead > 1 && ahead < horizon;
    });
    // Clear distance ahead if the AI held column x (capped at the horizon).
    const safety = (x: number): number => {
      let min = horizon;
      for (const o of hazards) {
        if (Math.abs(o.x - x) < o.r + SKIER_R + 0.03) min = Math.min(min, o.d - s.distance);
      }
      return min;
    };

    // A gate within reach dominates the goal; otherwise follow the heading.
    const gate = this.nextGate();
    let goalX: number;
    let pull: number;
    if (gate && gate.d - s.distance < horizon) {
      goalX = gate.x;
      pull = 60;
    } else {
      goalX = clamp(s.x + dir * 0.5, -0.85, 0.85);
      pull = 24;
    }

    // Detour around an imminent obstacle sitting on the line to the goal — the
    // AI steers in a straight line, so an obstacle mid-path must be stepped
    // around first (the next decision re-aims at the gate once it's cleared).
    const onPath = this.field.obstacles
      .filter((o) => o.deadly && o.d - s.distance > 1 && o.d - s.distance < 26)
      .sort((a, b) => a.d - b.d)[0];
    if (onPath) {
      const margin = onPath.r + SKIER_R + 0.06;
      const lo = Math.min(s.x, goalX) - margin;
      const hi = Math.max(s.x, goalX) + margin;
      if (onPath.x > lo && onPath.x < hi) {
        const left = clamp(onPath.x - margin, -0.85, 0.85);
        const right = clamp(onPath.x + margin, -0.85, 0.85);
        goalX = Math.abs(left - goalX) <= Math.abs(right - goalX) ? left : right;
        pull = 80;
      }
    }

    let best = goalX;
    let bestScore = -Infinity;
    for (let x = -0.85; x <= 0.851; x += 0.03) {
      const score = safety(x) - Math.abs(x - goalX) * pull - Math.abs(x - s.x) * 1.5;
      if (score > bestScore) {
        bestScore = score;
        best = x;
      }
    }
    return clamp(best, -0.85, 0.85);
  }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}
