/**
 * Debug surface for automated checks (dev builds only). Times are timeline seconds.
 */
export interface FractalisSnapshot {
  time: number;
  state: string;
  actIndex: number;
  actName: string;
  fps: number;
  renderScale: number;
  camera: { pos: number[]; target: number[]; fov: number } | null;
  bakedSeconds: number;
  studioOpen: boolean;
  uiHidden: boolean;
}

export interface FractalisDebug {
  state(): FractalisSnapshot;
  /** Freezes the loop and renders one frame at time t. */
  still(t: number): string;
  /** Renders a 2×2 contact sheet of four times into an overlay image. */
  sheet(times: number[]): string;
  clearSheet(): void;
  unfreeze(): void;
  /** Path validation: minimum clearance of the baked flight. */
  validate(): { seconds: number; minClearance: number };
}

export interface AgentDebug {
  main: FractalisDebug;
}

declare global {
  interface Window {
    agentDebug?: AgentDebug;
  }
}
