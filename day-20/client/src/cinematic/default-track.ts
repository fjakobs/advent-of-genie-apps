import * as THREE from 'three';
import { ALPINE_GLOBE } from '../scenes/alpineVillage';
import { WORKSHOP_GLOBE } from '../scenes/clockworkWorkshop';
import { FROZEN_GLOBE } from '../scenes/frozenKingdom';
import type { Track, TrackKey } from './track';
import type { WorldId } from '../engine/types';

/** The 90-second loop: Workshop → Alpine Village → Frozen Kingdom → Workshop. */
export const LOOP_SECONDS = 90;

const ENTRY: Record<WorldId, { origin: THREE.Vector3; yaw: number }> = {
  alpine: { origin: new THREE.Vector3(0, 180, 0), yaw: 0 },
  frozen: { origin: new THREE.Vector3(0, 230, 0), yaw: 0 },
  workshop: { origin: new THREE.Vector3(0, 3.4, 0), yaw: 0 },
};

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

function key(world: WorldId, time: number, position: THREE.Vector3, target: THREE.Vector3, fov = 45, roll = 0): TrackKey {
  return { world, time, position, target, fov, roll };
}

/**
 * First key after a dive: continues the approach line into the next world,
 * `dist` from its entry origin, so the dive is a straight line in log space.
 */
function afterDive(
  world: WorldId,
  time: number,
  approach: THREE.Vector3,
  globe: { center: THREE.Vector3; yaw: number },
  dist: number,
  lookAhead: number,
  drop: number,
  fov: number,
): TrackKey {
  const e = ENTRY[world];
  const dir = approach.clone().sub(globe.center).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), e.yaw - globe.yaw);
  const position = e.origin.clone().addScaledVector(dir, dist);
  const target = position.clone().addScaledVector(dir, -lookAhead);
  target.y -= drop;
  return key(world, time, position, target, fov);
}

export function defaultTrack(): Track {
  const wApproach = v(0.9, 1.55, 0.05);
  // Straight in over the front of the market stall the globe sits on.
  const aApproach = v(6.43, 1.62, -0.83);
  const fApproach = v(-2.5, 2.4, 33.5);
  const keys: TrackKey[] = [
    // Clockwork Workshop: drift around the workbench and its brass globe.
    key('workshop', 0, v(3.6, 2.2, 2.6), WORKSHOP_GLOBE.center.clone(), 46),
    key('workshop', 2.8, v(0.2, 1.95, 1.8), WORKSHOP_GLOBE.center.clone(), 42),
    key('workshop', 5.2, wApproach, WORKSHOP_GLOBE.center.clone(), 40),
    // Dive → Alpine Village, high above the valley.
    afterDive('alpine', 9.5, wApproach, WORKSHOP_GLOBE, 200, 200, 120, 52),
    key('alpine', 15, v(70, 60, 120), v(0, 8, 0), 50),
    key('alpine', 20, v(42, 14, 38), v(-9, 8, 8), 48),
    key('alpine', 25, v(-4, 9, 24), v(-9, 6, 8), 46),
    key('alpine', 29, v(8.06, 2.4, 3.63), ALPINE_GLOBE.center.clone(), 44),
    key('alpine', 31.5, aApproach, ALPINE_GLOBE.center.clone(), 40),
    // Dive → Frozen Kingdom, under the aurora.
    afterDive('frozen', 36, aApproach, ALPINE_GLOBE, 270, 250, 160, 55),
    key('frozen', 42, v(120, 90, 140), v(0, 40, -45), 52),
    key('frozen', 48, v(60, 28, 22), v(0, 50, -45), 50),
    key('frozen', 53, v(-30, 12, -2), v(0, 22, -45), 48),
    key('frozen', 58, v(-12, 4.2, 42), FROZEN_GLOBE.center.clone(), 44),
    key('frozen', 61.5, fApproach, FROZEN_GLOBE.center.clone(), 40),
    // Dive → Clockwork Workshop, through the ice globe.
    afterDive('workshop', 66, fApproach, FROZEN_GLOBE, 7.2, 5, 0.6, 50),
    // Rise over the bench lamp rather than skimming its shade.
    key('workshop', 68.6, v(1.5, 4.2, -1.0), v(-6, 1.8, 6), 50),
    key('workshop', 71, v(-2, 3.6, 3.2), v(-7, 1.6, 6.5), 50),
    key('workshop', 76, v(-6.5, 2.3, 1.2), v(-11, 1.0, -1.5), 48),
    key('workshop', 81, v(-3, 3.4, -4.6), v(-0.6, 4.4, -9.75), 48),
    key('workshop', 86, v(4.2, 2.5, -3.2), WORKSHOP_GLOBE.center.clone(), 46),
  ];
  return { duration: LOOP_SECONDS, keys };
}
