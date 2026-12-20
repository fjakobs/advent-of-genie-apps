import type * as THREE from 'three';
import type { SnowGlobe } from './portals/SnowGlobe';

export type WorldId = 'alpine' | 'frozen' | 'workshop';

/** The ring of worlds: each world hides the next one inside its snow globe. */
export const WORLD_RING: readonly WorldId[] = ['alpine', 'frozen', 'workshop'];

export function nextWorld(id: WorldId): WorldId {
  const i = WORLD_RING.indexOf(id);
  return WORLD_RING[(i + 1) % WORLD_RING.length] ?? 'alpine';
}

export function prevWorld(id: WorldId): WorldId {
  const i = WORLD_RING.indexOf(id);
  return WORLD_RING[(i + WORLD_RING.length - 1) % WORLD_RING.length] ?? 'alpine';
}

export const WORLD_LABELS: Record<WorldId, string> = {
  alpine: 'The Alpine Village',
  frozen: 'The Frozen Kingdom',
  workshop: 'The Clockwork Workshop',
};

/**
 * Where a world sits when it is shown inside a globe: the sphere of
 * `radius` (world units) around `origin`, turned by `yaw`, maps onto the
 * host globe's glass sphere.
 */
export interface EntryFrame {
  origin: THREE.Vector3;
  yaw: number;
  radius: number;
}

/** Placement of a world's own snow globe (which holds the next world). */
export interface GlobeAnchor {
  center: THREE.Vector3;
  radius: number;
  yaw: number;
}

/** Tunable look settings, editable in authoring mode. */
export interface WorldParams {
  fog: number; // fog density multiplier, 0..3
  sun: number; // key light multiplier, 0..3
  ambient: number; // sky / ambient multiplier, 0..3
  local: number; // practical lights (windows, lamps, gears) multiplier, 0..3
  particles: number; // snow / sparkle density, 0..1
}

export const DEFAULT_WORLD_PARAMS: WorldParams = {
  fog: 1,
  sun: 1,
  ambient: 1,
  local: 1,
  particles: 1,
};

/** Consistent interface every scene module implements. */
export interface World {
  readonly id: WorldId;
  readonly scene: THREE.Scene;
  readonly entry: EntryFrame;
  readonly globe: SnowGlobe;
  /** Near and far planes for a camera inside this world at full scale. */
  readonly near: number;
  readonly far: number;
  /** Tone-mapping exposure that suits this world. */
  readonly exposure: number;
  /** Fog colour and base fog length (metres to ~63% fog). */
  readonly fogLength: number;
  /** Static shadow maps are re-rendered only when this is true. */
  shadowsDirty: boolean;
  /** Seekable, deterministic animation update for cinematic time `t` (seconds). */
  update(t: number): void;
  setParams(p: WorldParams): void;
  dispose(): void;
}

export interface WorldFactoryContext {
  renderer: THREE.WebGLRenderer;
  pmrem: THREE.PMREMGenerator;
}
