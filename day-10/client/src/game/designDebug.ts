import type { DesignControls, DesignSnapshot } from '../AgentDebug';
import { C, designConfig, gateEffects } from './renderer';

// Module-level mirror of the /design HUD, kept outside React so the debug
// global survives hot reloads. DesignPage pushes its control values here on
// every change via setDesignControls(), and clears them on unmount.
const designState: { controls: DesignControls | null } = { controls: null };

export function setDesignControls(controls: DesignControls): void {
  designState.controls = controls;
}

export function clearDesignControls(): void {
  designState.controls = null;
}

export function getDesignState(): DesignSnapshot {
  return {
    mounted: designState.controls !== null,
    controls: designState.controls ? { ...designState.controls } : null,
    renderConfig: {
      seg: designConfig.seg,
      slopeWindFactor: designConfig.slopeWindFactor,
      laneWidthFactor: designConfig.laneWidthFactor,
      rotationDeg: designConfig.rotationDeg,
      edgeJitter: designConfig.edgeJitter,
      uprightProps: designConfig.uprightProps,
      shadowAngleDeg: designConfig.shadowAngleDeg,
      sunAngleDeg: designConfig.sunAngleDeg,
    },
    palette: { ...C },
    activeGateEffects: [...gateEffects.values()].map((start) => Math.round(performance.now() - start)),
  };
}

if (import.meta.env.DEV) {
  window.agentDebug = { ...(window.agentDebug ?? {}), design: { state: getDesignState } };
}
