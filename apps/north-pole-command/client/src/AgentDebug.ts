// Development-only debug surface for automated checks (window.agentDebug).
import type { FacilityId, IncidentType } from '../../shared/sim-types';
import { api, simStore } from './sim/store';
import type { World } from './world/renderer';

/** Compact view of the live state. Times are simulated minutes since 21:00; light levels are 0..1. */
export interface AppSnapshot {
  connected: boolean;
  simMinute: number;
  speed: number;
  paused: boolean;
  phase: string;
  loaded: number;
  required: number;
  availability: number;
  projectedDelay: number | null;
  generators: Record<string, string>;
  facilities: Record<string, { status: string; throughput: number; power: number; inQ: number; outQ: number }>;
  lights: Record<string, number>;
  camera: { x: number; y: number; zoom: number };
  selected: FacilityId | null;
}

export interface AppDebug {
  state(): AppSnapshot;
  setSpeed(speed: 1 | 4 | 16 | 60): Promise<unknown>;
  inject(type: IncidentType): Promise<unknown>;
  reset(): Promise<unknown>;
  focus(id: FacilityId): void;
  overview(): void;
  /** Freeze the canvas animation so screenshots are stable. */
  freeze(on: boolean): void;
}

export interface AgentDebug {
  main: AppDebug;
}

declare global {
  interface Window {
    agentDebug?: AgentDebug;
  }
}

export function publishDebug(world: World) {
  if (!import.meta.env.DEV) return;
  window.agentDebug = {
    main: {
      state() {
        const s = simStore.snap;
        return {
          connected: simStore.connected,
          simMinute: s?.simMinute ?? 0,
          speed: s?.speed ?? 0,
          paused: s?.paused ?? false,
          phase: s?.phase ?? 'unknown',
          loaded: s?.loaded ?? 0,
          required: s?.requiredGifts ?? 0,
          availability: s?.energy.availability ?? 0,
          projectedDelay: s?.projectedDelay ?? null,
          generators: Object.fromEntries((s?.energy.generators ?? []).map((g) => [g.id, g.status])),
          facilities: Object.fromEntries(
            Object.values(s?.facilities ?? {}).map((f) => [f.id, { status: f.status, throughput: f.throughput, power: f.powerRatio, inQ: f.inputQueue, outQ: f.outputQueue }]),
          ),
          lights: { ...world.light },
          camera: { ...world.cam },
          selected: world.selected,
        };
      },
      setSpeed: (speed) => api.speed(speed),
      inject: (type) => api.incident(type),
      reset: () => api.control('reset'),
      focus: (id) => world.focus(id),
      overview: () => world.fitView(),
      freeze: (on) => {
        world.freeze = on;
      },
    },
  };
}
