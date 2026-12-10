import type { GameEngine, Skier } from './engine';
import { slopeWind, type Obstacle, type ObstacleKind } from './world';

// --- Palette (low-poly alpine, pastel teal) ---
export const C = {
  skyTop: '#9fd8cb',
  skyMid: '#6fc0b4',
  skyLow: '#4ba093',
  sun: 'rgba(255,246,205,0.9)',
  mtnFar: '#79c3b6',
  mtnMid: '#5aa99c',
  mtnNear: '#3f8d81',
  fog: 'rgba(226,244,239,0.55)',
  snowHi: '#f6f9f9',
  snowLo: '#d4e4e6',
  snowShadow: 'rgba(120,150,165,0.35)',
  rock: '#2b3a41',
  rockHi: '#3c4f57',
  rockLo: '#1b272c',
  rockFacet: '#334249',
  treeDark: '#17543f',
  tree: '#1f7257',
  treeHi: '#2c8c6c',
  rockObj: '#3a474d',
  rockObjHi: '#4d5d64',
  flag: '#f07a35',
  flagHi: '#ff9a4d',
  shadow: 'rgba(20,40,45,0.22)',
  human: '#15b7a4',
  humanDark: '#0c7d70',
  ai: '#ff7d63',
  aiDark: '#c9533d',
};

// Live-tweakable rendering parameters. Mutated by the /design playground;
// left at these defaults for the actual game.
export const designConfig = {
  seg: 43, // vertical sampling step -> smaller = more angular low-poly facets
  slopeWindFactor: 0.115, // how sharply the slope curves left/right
  laneWidthFactor: 0.3, // each lane width as a fraction of canvas width
  rotationDeg: 18, // whole-scene tilt in degrees; positive leans to the right
  edgeJitter: 0.024, // slope-edge noise amplitude as a fraction of canvas width
  uprightProps: true, // keep trees & flags vertical (counter-rotate) when tilted
  shadowAngleDeg: 25, // rock-face rake angle (0 = straight down the slope)
  sunAngleDeg: 2, // fictional sun direction (deg from straight up; negative = upper-left)
};
const SKIER_Y_FRAC = 0.27;
const ROCK_AMBIENT = 0.3; // base rock lighting floor so unlit faces never go fully black

// Active gate-pass animations: `${gateId}:${lane}` -> start time (ms, perf clock).
export const gateEffects = new Map<string, number>();
const GATE_EFFECT_MS = 520;
/** Fire the little "passed through a gate" animation for one gate + lane. */
export function triggerGateEffect(key: string, nowMs: number = performance.now()): void {
  gateEffects.set(key, nowMs);
}

interface Geom {
  humanLeft: number;
  humanRight: number;
  aiLeft: number;
  aiRight: number;
  laneW: number;
}

function hash(n: number): number {
  const s = Math.sin(n * 12.9898) * 43758.5453;
  return s - Math.floor(s);
}

export class Renderer {
  private cameraD = 0;

  draw(ctx: CanvasRenderingContext2D, engine: GameEngine, w: number, h: number, t: number) {
    const rad = (designConfig.rotationDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    // Overscan the drawn area to the bounding box of the rotated viewport, so
    // the tilted scene still covers every corner of the real canvas (no blank
    // wedges). All drawing below works in this inflated W×H space.
    const W = w * cos + h * sin;
    const H = w * sin + h * cos;

    const skierY = H * SKIER_Y_FRAC;
    const px = (H - skierY) / 58; // pixels per metre
    this.cameraD = Math.max(engine.human.distance, engine.ai.distance);

    const geomAt = (d: number): Geom => {
      const ridgeHalf = 0.05 * W;
      const laneW = designConfig.laneWidthFactor * W;
      const shift = slopeWind(d) * designConfig.slopeWindFactor * W;
      const centerX = W / 2 + shift;
      const humanRight = centerX - ridgeHalf;
      const humanLeft = humanRight - laneW;
      const aiLeft = centerX + ridgeHalf;
      const aiRight = aiLeft + laneW;
      return { humanLeft, humanRight, aiLeft, aiRight, laneW };
    };
    const dAtY = (y: number) => this.cameraD + (y - skierY) / px;
    const yAtD = (d: number) => skierY + (d - this.cameraD) * px;

    ctx.save();
    // Rotate the whole scene about the real canvas centre, then draw into the
    // overscanned W×H area centred on that same point.
    ctx.translate(w / 2, h / 2);
    ctx.rotate(rad);
    ctx.translate(-W / 2, -H / 2);

    this.drawSlope(ctx, W, H, geomAt, dAtY, yAtD, px);

    // Obstacles: both lanes share the identical sequence. Draw far-to-near.
    const visible = engine.field.obstacles
      .filter((o) => {
        const y = yAtD(o.d);
        return y > -60 && y < H + 60;
      })
      .sort((a, b) => a.d - b.d);
    for (const o of visible) {
      const g = geomAt(o.d);
      const y = yAtD(o.d);
      const scale = Math.max(0.6, 0.78 + (y / H) * 0.5);
      this.drawObstacle(ctx, o, g.humanLeft + ((o.x + 1) / 2) * g.laneW, y, scale);
      this.drawObstacle(ctx, o, g.aiLeft + ((o.x + 1) / 2) * g.laneW, y, scale);
    }

    // Expire finished gate-pass animations.
    for (const [key, start] of gateEffects) if (t - start > GATE_EFFECT_MS) gateEffects.delete(key);

    // Mandatory gates — the racers must pass through the opening.
    for (const gate of engine.field.gates) {
      const y = yAtD(gate.d);
      if (y < -70 || y > H + 70) continue;
      const geo = geomAt(gate.d);
      const scale = Math.max(0.6, 0.78 + (y / H) * 0.5);
      const lx = (left: number, lane: number) => left + ((gate.x + lane * gate.half + 1) / 2) * geo.laneW;
      this.drawGate(ctx, lx(geo.humanLeft, -1), lx(geo.humanLeft, 1), y, scale, `${gate.id}:human`, t);
      this.drawGate(ctx, lx(geo.aiLeft, -1), lx(geo.aiLeft, 1), y, scale, `${gate.id}:ai`, t);
    }

    // Skiers (trail, body, particles).
    this.drawSkier(ctx, engine.human, geomAt, yAtD, true, t);
    this.drawSkier(ctx, engine.ai, geomAt, yAtD, false, t);

    this.drawVignette(ctx, W, H);
    ctx.restore();
  }

  /**
   * Paint the distant alpine backdrop — teal sky, soft sun glow, layered misty
   * mountain ranges — clipped to one region (here, the open left side between the
   * screen edge and the piste). This is what used to be the dark left cliff.
   */
  private drawBackdrop(
    ctx: CanvasRenderingContext2D,
    left: Array<{ x: number; y: number }>,
    right: Array<{ x: number; y: number }>,
    w: number,
    h: number,
  ) {
    ctx.save();
    this.fillRegion(ctx, left, right);
    ctx.clip();

    // Sky gradient (brighter/mistier toward the base).
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, C.skyTop);
    sky.addColorStop(0.5, C.skyMid);
    sky.addColorStop(1, C.skyLow);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);

    // Soft sun glow, upper-left — like the reference.
    const sx = w * 0.08;
    const sy = h * 0.12;
    const sun = ctx.createRadialGradient(sx, sy, 0, sx, sy, w * 0.5);
    sun.addColorStop(0, C.sun);
    sun.addColorStop(0.35, 'rgba(255,246,205,0.28)');
    sun.addColorStop(1, 'rgba(255,246,205,0)');
    ctx.fillStyle = sun;
    ctx.fillRect(0, 0, w, h);

    // Layered mountain ranges, far (light, misty, tall) to near (darker, shorter).
    const baseY = h * 0.64;
    const layers = [
      { col: C.mtnFar, amp: h * 0.5, step: w / 5, salt: 3, dip: 0.28 },
      { col: C.mtnMid, amp: h * 0.36, step: w / 4, salt: 11, dip: 0.34 },
      { col: C.mtnNear, amp: h * 0.24, step: w / 3, salt: 23, dip: 0.4 },
    ];
    for (const L of layers) {
      ctx.fillStyle = L.col;
      ctx.beginPath();
      ctx.moveTo(-L.step, h);
      let i = 0;
      for (let x = -L.step; x <= w + L.step; x += L.step, i++) {
        const peak = baseY - (0.35 + 0.65 * hash(i + L.salt)) * L.amp;
        const valley = baseY - hash(i + L.salt + 0.5) * L.amp * L.dip;
        ctx.lineTo(x, peak);
        ctx.lineTo(x + L.step / 2, valley);
      }
      ctx.lineTo(w + L.step, h);
      ctx.closePath();
      ctx.fill();
    }

    // Misty haze over the mountain bases.
    const haze = ctx.createLinearGradient(0, baseY - h * 0.18, 0, h);
    haze.addColorStop(0, 'rgba(226,244,239,0)');
    haze.addColorStop(0.55, C.fog);
    haze.addColorStop(1, 'rgba(226,244,239,0.15)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, baseY - h * 0.18, w, h);

    ctx.restore();
  }

  private fillRegion(
    ctx: CanvasRenderingContext2D,
    left: Array<{ x: number; y: number }>,
    right: Array<{ x: number; y: number }>,
  ) {
    ctx.beginPath();
    ctx.moveTo(left[0].x, left[0].y);
    for (const p of left) ctx.lineTo(p.x, p.y);
    for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
    ctx.closePath();
  }

  private drawSlope(
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    geomAt: (d: number) => Geom,
    dAtY: (y: number) => number,
    yAtD: (d: number) => number,
    px: number,
  ) {
    const amp = w * designConfig.edgeJitter;
    const scrLeft = () => -designConfig.seg;

    // Build one shared set of sample rows anchored to WORLD distance — a fixed
    // lattice of points every `strideD` metres — rather than to fixed screen
    // rows. Projecting those world points through yAtD each frame makes the
    // whole jagged edge translate smoothly downhill as the camera scrolls,
    // instead of vertices snapping between noise buckets while pinned in place.
    const strideD = designConfig.seg / px;
    // Sample extra rows above the screen so the rock-face facets, which rake
    // down from the slope-facing edge by the shadow angle, still have enough
    // edge vertices overhead to cover the top of each mass (otherwise the lit
    // faces vanish into a dark band at the top as the slope scrolls up).
    const rakeTan = Math.abs(Math.tan((designConfig.shadowAngleDeg * Math.PI) / 180));
    const extraTopRows = Math.min(90, Math.ceil((w * rakeTan) / designConfig.seg) + 1);
    const kStart = Math.floor(dAtY(-designConfig.seg) / strideD) - 1 - extraTopRows;
    const kEnd = Math.ceil(dAtY(h + designConfig.seg) / strideD) + 1;
    const rows: Array<{ k: number; d: number; y: number }> = [];
    for (let k = kStart; k <= kEnd; k++) {
      const d = k * strideD;
      rows.push({ k, d, y: yAtD(d) });
    }

    // Jagged cliff edge: each world vertex keeps a stable jitter (keyed by its
    // lattice index), so the noise travels with the terrain as it scrolls.
    const edge = (sel: keyof Geom, salt: number) =>
      rows.map(({ k, d, y }) => ({ x: geomAt(d)[sel] + (hash(k + salt) - 0.5) * amp, y, k }));

    // Straight vertical edge sharing the exact same rows, so the rock facets
    // align row-by-row with the ridge facets.
    const screenEdge = (xv: number): Array<{ x: number; y: number }> =>
      rows.map(({ y }) => ({ x: xv, y }));

    const humanLeft = edge('humanLeft', 1);
    const humanRight = edge('humanRight', 2);
    const aiLeft = edge('aiLeft', 3);
    const aiRight = edge('aiRight', 4);

    // Painter order, left to right: each rock mass is filled with per-row bands
    // lit by its slope-facing edge (so the wall is shaded by the sun according
    // to the edge angle), with the snow lanes drawn between the masses. The
    // shading stays on the rock — it never rakes across the snow.

    // Left side — distant green mountain backdrop beyond the piste (not rock).
    this.drawBackdrop(ctx, screenEdge(scrLeft()), humanLeft, w, h);
    this.drawLaneSnow(ctx, humanLeft, humanRight, h);
    // Central ridge — lit by its left edge (faces the human lane; wall faces left).
    this.drawLitRock(ctx, humanRight, aiLeft, humanRight, -1, h);
    this.drawLaneSnow(ctx, aiLeft, aiRight, h);
    // Right cliff — lit by its left edge (faces the AI lane; wall faces left).
    this.drawLitRock(ctx, aiRight, screenEdge(w + designConfig.seg), aiRight, -1, h);
  }

  /** Interpolate between the fully-shadowed and fully-lit rock greys. t∈[0,1]. */
  private rockShade(t: number): string {
    const toRgb = (hex: string): [number, number, number] => {
      const n = parseInt(hex.slice(1), 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    };
    const [dR, dG, dB] = toRgb(C.rockLo);
    const [lR, lG, lB] = toRgb(C.rockHi);
    const c = Math.max(0, Math.min(1, t));
    return `rgb(${Math.round(dR + (lR - dR) * c)}, ${Math.round(dG + (lG - dG) * c)}, ${Math.round(dB + (lB - dB) * c)})`;
  }

  /**
   * Fill one rock mass (the band between its `left` and `right` edges) with
   * per-row quads, each shaded by how its slope-facing edge segment catches the
   * sun. `face` is whichever edge faces the open slope and `faceSign` is the
   * outward normal direction along x (+1 = the rock is to the left so the wall
   * faces right; -1 = the rock is to the right so the wall faces left). This
   * keeps the shading on the rock wall itself (never raking across the snow).
   */
  private drawLitRock(
    ctx: CanvasRenderingContext2D,
    left: Array<{ x: number; y: number }>,
    right: Array<{ x: number; y: number }>,
    face: Array<{ x: number; y: number }>,
    faceSign: number,
    h: number,
  ) {
    // Fictional sun as a unit vector pointing toward the light: 0° = straight
    // up (drawing-space -y), positive leans right.
    const sunRad = (designConfig.sunAngleDeg * Math.PI) / 180;
    const lx = Math.sin(sunRad);
    const ly = -Math.cos(sunRad);
    // Rock face angle: the lit facets are raked from the slope-facing edge by
    // this angle (0 = straight down the slope). The rake is a single screen
    // direction for every mass, so the shadow angle slants the rock faces the
    // same way on the left and right sides of the screen (not mirrored).
    const tan = Math.tan((designConfig.shadowAngleDeg * Math.PI) / 180);
    const footX = (p: { x: number; y: number }) => p.x + (h - p.y) * tan;

    ctx.save();
    this.fillRegion(ctx, left, right);
    ctx.clip(); // keep everything on the rock wall, never across the snow

    // Ambient base so the whole wall is covered wherever facets don't reach.
    ctx.fillStyle = this.rockShade(ROCK_AMBIENT);
    this.fillRegion(ctx, left, right);
    ctx.fill();

    // Lit facets, each shaded by how its edge segment faces the sun.
    for (let i = 0; i < face.length - 1; i++) {
      const a = face[i];
      const b = face[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const nl = Math.hypot(dx, dy) || 1;
      const diffuse = Math.max(0, ((faceSign * dy) / nl) * lx + ((-faceSign * dx) / nl) * ly);
      ctx.fillStyle = this.rockShade(ROCK_AMBIENT + (1 - ROCK_AMBIENT) * diffuse);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(footX(b), h);
      ctx.lineTo(footX(a), h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  private drawLaneSnow(
    ctx: CanvasRenderingContext2D,
    left: Array<{ x: number; y: number }>,
    right: Array<{ x: number; y: number }>,
    h: number,
  ) {
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, C.snowLo);
    g.addColorStop(0.4, C.snowHi);
    g.addColorStop(1, '#eaf2f3');
    this.fillRegion(ctx, left, right);
    ctx.fillStyle = g;
    ctx.fill();

    // Soft shadow where snow meets the rock on both sides.
    ctx.save();
    this.fillRegion(ctx, left, right);
    ctx.clip();
    // Edge shadows via stroked lines just inside each boundary.
    for (const [pts, dir] of [
      [left, 1],
      [right, -1],
    ] as const) {
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.lineWidth = 14;
      ctx.strokeStyle = C.snowShadow;
      ctx.globalAlpha = 0.5;
      ctx.setLineDash([]);
      ctx.lineCap = 'round';
      ctx.save();
      ctx.translate(dir * 7, 0);
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  /**
   * Draw a prop so it stays visually upright regardless of the scene tilt.
   * The whole scene is already rotated by `rotationDeg`; rotating the prop by
   * the opposite angle about its own base (x, y) cancels that out, so it keeps
   * its slope position but points straight up. No-op when the option is off or
   * there is no rotation.
   */
  private upright(ctx: CanvasRenderingContext2D, x: number, y: number, draw: () => void) {
    if (designConfig.uprightProps && designConfig.rotationDeg !== 0) {
      const rad = (designConfig.rotationDeg * Math.PI) / 180;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-rad);
      ctx.translate(-x, -y);
      draw();
      ctx.restore();
    } else {
      draw();
    }
  }

  private drawObstacle(ctx: CanvasRenderingContext2D, o: Obstacle, x: number, y: number, scale: number) {
    switch (o.kind) {
      case 'tree':
        this.upright(ctx, x, y, () => this.drawTree(ctx, x, y, scale * (0.9 + hash(o.seed) * 0.3)));
        break;
      case 'rock':
        this.drawRock(ctx, x, y, scale * (0.9 + hash(o.seed) * 0.3), o.seed);
        break;
      case 'flag':
        this.upright(ctx, x, y, () => this.drawFlag(ctx, x, y, scale));
        break;
    }
  }

  private drawTree(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
    const H = 34 * s;
    const Wd = 20 * s;
    // Shadow.
    ctx.fillStyle = C.shadow;
    ctx.beginPath();
    ctx.ellipse(x + 5 * s, y + 3 * s, Wd * 0.6, Wd * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    // Trunk.
    ctx.fillStyle = '#5a4631';
    ctx.fillRect(x - 1.5 * s, y - H * 0.1, 3 * s, H * 0.22);
    // Three stacked tiers.
    for (let i = 0; i < 3; i++) {
      const ty = y - H * 0.12 - i * H * 0.3;
      const tw = Wd * (1 - i * 0.22);
      const th = H * 0.42;
      // dark right half
      ctx.fillStyle = C.treeDark;
      ctx.beginPath();
      ctx.moveTo(x, ty - th);
      ctx.lineTo(x + tw / 2, ty);
      ctx.lineTo(x - tw / 2, ty);
      ctx.closePath();
      ctx.fill();
      // lit left facet
      ctx.fillStyle = C.tree;
      ctx.beginPath();
      ctx.moveTo(x, ty - th);
      ctx.lineTo(x, ty);
      ctx.lineTo(x - tw / 2, ty);
      ctx.closePath();
      ctx.fill();
    }
  }

  private drawRock(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, seed: number) {
    const R = 13 * s;
    // Shadow.
    ctx.fillStyle = C.shadow;
    ctx.beginPath();
    ctx.ellipse(x + 4 * s, y + 4 * s, R * 1.1, R * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // Angular body.
    const sides = 6;
    const pts: Array<[number, number]> = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + hash(seed + i) * 0.5;
      const rr = R * (0.7 + hash(seed + i * 3) * 0.5);
      pts.push([x + Math.cos(a) * rr, y - R * 0.3 + Math.sin(a) * rr * 0.8]);
    }
    ctx.fillStyle = C.rockObj;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts) ctx.lineTo(p[0], p[1]);
    ctx.closePath();
    ctx.fill();
    // Top-left highlight facet.
    ctx.fillStyle = C.rockObjHi;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    ctx.lineTo(pts[1][0], pts[1][1]);
    ctx.lineTo(x, y - R * 0.3);
    ctx.closePath();
    ctx.fill();
  }

  private drawFlag(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
    ctx.fillStyle = C.shadow;
    ctx.beginPath();
    ctx.ellipse(x + 2 * s, y + 2 * s, 7 * s, 3 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#9a9a9a';
    ctx.lineWidth = 1.6 * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y - 20 * s);
    ctx.stroke();
    ctx.fillStyle = C.flag;
    ctx.beginPath();
    ctx.moveTo(x, y - 20 * s);
    ctx.lineTo(x + 13 * s, y - 15 * s);
    ctx.lineTo(x, y - 10 * s);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = C.flagHi;
    ctx.beginPath();
    ctx.moveTo(x, y - 20 * s);
    ctx.lineTo(x + 7 * s, y - 17.5 * s);
    ctx.lineTo(x, y - 15 * s);
    ctx.closePath();
    ctx.fill();
  }

  private drawGate(
    ctx: CanvasRenderingContext2D,
    xL: number,
    xR: number,
    y: number,
    s: number,
    effectKey: string,
    t: number,
  ) {
    // A gate is just two flags; the skier passes through the gap between them.
    // While its pass animation is active the flags pop and a ring expands
    // through the opening and fades out.
    let pop = 0;
    let ring = -1;
    const start = gateEffects.get(effectKey);
    if (start !== undefined) {
      const e = (t - start) / GATE_EFFECT_MS;
      if (e >= 0 && e <= 1) {
        pop = Math.sin(e * Math.PI) * 0.45;
        ring = e;
      }
    }

    // Expanding ring through the opening, drawn behind the flags.
    if (ring >= 0) {
      const cx = (xL + xR) / 2;
      const cy = y - 7 * s;
      const rx = (Math.abs(xR - xL) / 2) * (0.5 + ring * 1.1);
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - ring);
      ctx.strokeStyle = C.flagHi;
      ctx.lineWidth = 3 * s;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, rx * 0.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    const fs = s * (1 + pop);
    this.upright(ctx, xL, y, () => this.drawGateFlag(ctx, xL, y, fs, 1));
    this.upright(ctx, xR, y, () => this.drawGateFlag(ctx, xR, y, fs, 1));
  }

  private drawGateFlag(ctx: CanvasRenderingContext2D, x: number, y: number, s: number, dir: number) {
    const poleH = 40 * s;
    // Base shadow.
    ctx.fillStyle = C.shadow;
    ctx.beginPath();
    ctx.ellipse(x + 2 * s, y + 3 * s, 6 * s, 2.6 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    // Pole.
    ctx.strokeStyle = '#eff1f1';
    ctx.lineWidth = 2.4 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y + 2 * s);
    ctx.lineTo(x, y - poleH);
    ctx.stroke();
    // Triangular pennant near the top, pointing inward toward the gap.
    const top = y - poleH;
    ctx.fillStyle = C.flag;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + dir * 18 * s, top + 7 * s);
    ctx.lineTo(x, top + 14 * s);
    ctx.closePath();
    ctx.fill();
    // Lit facet for a low-poly feel.
    ctx.fillStyle = C.flagHi;
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x + dir * 18 * s, top + 7 * s);
    ctx.lineTo(x, top + 7 * s);
    ctx.closePath();
    ctx.fill();
  }

  private drawSkier(
    ctx: CanvasRenderingContext2D,
    s: Skier,
    geomAt: (d: number) => Geom,
    yAtD: (d: number) => number,
    isHuman: boolean,
    t: number,
  ) {
    const laneX = (d: number, x: number) => {
      const g = geomAt(d);
      return isHuman ? g.humanLeft + ((x + 1) / 2) * g.laneW : g.aiLeft + ((x + 1) / 2) * g.laneW;
    };
    const jacket = isHuman ? C.human : C.ai;
    const jacketDark = isHuman ? C.humanDark : C.aiDark;

    // Ski tracks — two carved lines that fade out behind the skier.
    if (s.trail.length > 1) {
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.6;
      for (const off of [-4.5, 4.5]) {
        for (let i = 1; i < s.trail.length; i++) {
          const a = s.trail[i - 1];
          const b = s.trail[i];
          if (b.d > s.distance) continue;
          const age = s.distance - b.d;
          const alpha = Math.max(0, 1 - age / 34) * 0.45;
          if (alpha <= 0.01) continue;
          ctx.strokeStyle = `rgba(118,150,165,${alpha})`;
          ctx.beginPath();
          ctx.moveTo(laneX(a.d, a.x) + off, yAtD(a.d));
          ctx.lineTo(laneX(b.d, b.x) + off, yAtD(b.d));
          ctx.stroke();
        }
      }
    }

    const sx = laneX(s.distance, s.x);
    const sy = yAtD(s.distance);

    // Particles (behind body when alive, around when crashed).
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const p of s.particles) {
      const a = 1 - p.life / p.max;
      ctx.globalAlpha = a * 0.85;
      ctx.beginPath();
      ctx.arc(sx + p.x, sy + p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    ctx.save();
    ctx.translate(sx, sy);
    if (!s.alive) {
      // Tumble + fade spin after crash.
      ctx.rotate(s.crashT * 7);
      ctx.scale(1 + s.crashT * 0.1, 1 + s.crashT * 0.1);
      ctx.globalAlpha = Math.max(0, 1 - s.crashT * 1.2);
    } else {
      ctx.rotate(s.lean * 0.35);
    }

    const bob = s.alive ? Math.sin(t * 0.012) * 0.6 : 0;
    // Body shadow.
    ctx.fillStyle = C.shadow;
    ctx.beginPath();
    ctx.ellipse(2, 8 + bob, 9, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    // Skis.
    ctx.fillStyle = '#20303a';
    ctx.fillRect(-7, 6 + bob, 4, 16);
    ctx.fillRect(3, 6 + bob, 4, 16);
    // Torso.
    ctx.fillStyle = jacket;
    ctx.beginPath();
    ctx.roundRect(-6, -8 + bob, 12, 16, 4);
    ctx.fill();
    ctx.fillStyle = jacketDark;
    ctx.beginPath();
    ctx.roundRect(-6, 0 + bob, 12, 8, 3);
    ctx.fill();
    // Head.
    ctx.fillStyle = '#f0d2b4';
    ctx.beginPath();
    ctx.arc(0, -10 + bob, 4.2, 0, Math.PI * 2);
    ctx.fill();
    // Helmet.
    ctx.fillStyle = jacketDark;
    ctx.beginPath();
    ctx.arc(0, -11 + bob, 4.2, Math.PI, 0);
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  private drawVignette(ctx: CanvasRenderingContext2D, w: number, h: number) {
    const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.3, w / 2, h / 2, h * 0.8);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(10,25,30,0.18)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
}

export type { ObstacleKind };
