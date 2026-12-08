// Debug contract for Alpine Showdown. Types + global augmentation only.
// The implementation lives in client/src/game/debug.ts and is published on
// window.agentDebug in development builds only.

export interface RoundResult {
  /** 'human' | 'ai' | 'tie' | null (null only if the round didn't finish). */
  winner: 'human' | 'ai' | 'tie' | null;
  /** Metres the human reached (crash distance, or survival distance). */
  humanDist: number;
  /** Metres the AI reached. */
  aiDist: number;
  /** How many AI_DECIDE decisions were applied during the round. */
  decisions: number;
  /** The sequence of steering moves AI_DECIDE chose (first ~20). */
  moves: string[];
  /** Gates the AI successfully passed through. */
  aiGatesPassed: number;
  /** Gates the human successfully passed through. */
  humanGatesPassed: number;
  /** How the losing skier crashed ('gate' | 'tree' | 'rock' | null). */
  humanCrash: string | null;
  aiCrash: string | null;
}

export interface GameDebug {
  /**
   * Run a full headless round, independent of the render loop. The AI is driven
   * by real AI_DECIDE calls to /api/ai-decide. With `human: 'straight'` the
   * human skis straight ahead (and misses the first offset gate); with
   * `human: 'autopilot'` the human auto-weaves so the round runs long enough to
   * watch the AI thread many gates.
   */
  playRound(opts?: { human?: 'straight' | 'autopilot'; maxSteps?: number }): Promise<RoundResult>;
}

/** The current values of every control in the /design HUD. */
export interface DesignControls {
  /** Low-poly sampling step in px (smaller = more angular facets). */
  lowPoly: number;
  /** Slope curve amount (how sharply the run winds left/right). */
  curve: number;
  /** Each lane's width as a fraction of canvas width. */
  lane: number;
  /** Whole-scene tilt in degrees (positive leans right). */
  rotation: number;
  /** Slope-edge jitter amplitude as a fraction of canvas width. */
  edgeJitter: number;
  /** Keep trees and flags upright instead of tilting with the scene. */
  uprightProps: boolean;
  /** Angle of the rock cast-shadows in degrees (0 = straight down). */
  shadowAngle: number;
  /** Fictional sun direction in degrees (0 = straight up, negative = left). */
  sunAngle: number;
  /** Camera distance down the slope, in metres. */
  dist: number;
  /** Whether the camera is auto-drifting (animation playing). */
  drift: boolean;
  /** The base colour picks keyed by surface. */
  colors: Record<'sky' | 'snow' | 'tree' | 'rock' | 'human' | 'ai', string>;
}

/** Snapshot of the /design playground, as read by the agent. */
export interface DesignSnapshot {
  /** True while the /design page is mounted. */
  mounted: boolean;
  /** HUD control values, or null when the page is not mounted. */
  controls: DesignControls | null;
  /** The resolved render config currently driving the canvas. */
  renderConfig: {
    seg: number;
    slopeWindFactor: number;
    laneWidthFactor: number;
    rotationDeg: number;
    edgeJitter: number;
    uprightProps: boolean;
    shadowAngleDeg: number;
    sunAngleDeg: number;
  };
  /** The full resolved colour palette currently in effect. */
  palette: Record<string, string>;
  /** Elapsed ms of each in-flight gate-pass animation (empty when none). */
  activeGateEffects: number[];
}

export interface DesignDebug {
  /** READ: current HUD + resolved render config/palette. */
  state(): DesignSnapshot;
}

export interface AgentDebug {
  main?: GameDebug;
  design?: DesignDebug;
}

declare global {
  interface Window {
    agentDebug?: AgentDebug;
  }
}
