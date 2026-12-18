import * as THREE from 'three';
import { fbm2, mulberry32 } from '../../engine/noise';
import { instance, merge, pineGeometry, scatter, tint } from '../shared';
import { groundHeight, laneDistance, nearHouse, nearWater, riverInfo } from './layout';

/** Narrow, dark Norway-spruce silhouette: many short tiers and a spire. */
/** Low-poly stand-in used for the thousands of trees far from the camera. */
function farGeometry(tiers: number, narrow: number, colA: number, colB: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const r = (0.34 - f * 0.26) * narrow;
    const h = 0.42 - f * 0.16;
    const y = 0.15 + f * 0.78;
    const cone = new THREE.ConeGeometry(r, h, 6, 1, true);
    cone.translate(0, y + h / 2, 0);
    parts.push(tint(cone, i % 2 ? colA : colB));
    const cap = new THREE.ConeGeometry(r * 0.84, h * 0.4, 6, 1, true);
    cap.translate(0, y + h * 0.8, 0);
    parts.push(tint(cap, 0xe9f1fb));
  }
  return merge(parts);
}

function spruceGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.022, 0.04, 0.2, 6);
  trunk.translate(0, 0.1, 0);
  parts.push(tint(trunk, 0x33210f));
  const tiers = 6;
  for (let i = 0; i < tiers; i++) {
    const r = 0.23 - i * 0.031;
    const h = 0.3 - i * 0.022;
    const y = 0.12 + i * 0.135;
    const cone = new THREE.ConeGeometry(r, h, 8, 1);
    cone.translate(0, y + h / 2, 0);
    parts.push(tint(cone, i % 2 ? 0x0f2f20 : 0x133826));
    const cap = new THREE.ConeGeometry(r * 0.8, h * 0.34, 8, 1);
    cap.translate(0, y + h * 0.83, 0);
    parts.push(tint(cap, 0xe9f1fb));
  }
  const spire = new THREE.ConeGeometry(0.03, 0.2, 5, 1);
  spire.translate(0, 0.12 + tiers * 0.135 + 0.1, 0);
  parts.push(tint(spire, 0x0f2f20));
  return merge(parts);
}

type Spot = { x: number; z: number; r: number };

/**
 * The forest around the village: clumped groves on the hills, a dense dark
 * belt ringing the meadow and spruce lining the river valley. Near trees cast
 * shadows; the thousands further out do not.
 */
export function createForest(pineMat: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const clear = (x: number, z: number, pad: number): boolean => {
    if (groundHeight(x, z) > 900) return false;
    const r = Math.hypot(x, z);
    if (r < 300 && (laneDistance(x, z) < 6 || nearHouse(x, z, 3))) return false;
    return !nearWater(x, z, pad);
  };
  const dens = (x: number, z: number): number =>
    fbm2(x * 0.003, z * 0.003, 3, 77) + (fbm2(x * 0.02, z * 0.02, 2, 78) - 0.5) * 0.25;

  // Groves out across the hills.
  const hills = scatter(3200, 21, 70, 3400, (x, z, rnd) => {
    if (!clear(x, z, 3)) return false;
    const r = Math.hypot(x, z);
    if (r < 125 && rnd() > 0.3) return false;
    return dens(x, z) > 0.4 || rnd() < 0.06;
  });
  // A dense belt closing the meadow in, with a few gaps for the lanes.
  const belt = scatter(1700, 33, 120, 300, (x, z, rnd) => {
    if (!clear(x, z, 3)) return false;
    return dens(x * 2.2, z * 2.2) > 0.36 || rnd() < 0.15;
  });
  // Spruce down both sides of the river valley.
  const riverside = scatter(2200, 47, 90, 1500, (x, z, rnd) => {
    const rv = riverInfo(x, z);
    if (rv.fade < 0.3) return false;
    const off = rv.d - rv.half;
    if (off < 6 || off > 50) return false;
    if (!clear(x, z, 4)) return false;
    // Thicker at the water's edge, thinning up the slope.
    return rnd() < 0.85 - off * 0.012 && fbm2(x * 0.01, z * 0.01, 2, 88) > 0.3;
  });

  const tr = mulberry32(99);
  const place = (spots: Spot[], min: number, range: number, wide: number) =>
    spots.map((s) => {
      const k = min + Math.pow(tr(), 0.7) * range;
      return {
        p: new THREE.Vector3(s.x, groundHeight(s.x, s.z) - 0.3, s.z),
        s: new THREE.Vector3(k * (wide + tr() * 0.4), k * (0.85 + tr() * 0.5), k * (wide + tr() * 0.4)),
        yaw: s.r * 20,
        tilt: (tr() - 0.5) * 0.06,
      };
    });
  const near = (s: Spot): boolean => Math.hypot(s.x, s.z) < 200;
  const pines = [...hills, ...belt.filter((_, i) => i % 3 !== 0)];
  const spruces = [...riverside, ...belt.filter((_, i) => i % 3 === 0)];
  const pine = pineGeometry(true);
  const spruce = spruceGeometry();
  const add = (geo: THREE.BufferGeometry, lod: THREE.BufferGeometry, spots: Spot[], min: number, range: number, wide: number): void => {
    const nearSpots = spots.filter(near);
    const farSpots = spots.filter((s) => !near(s));
    if (nearSpots.length) group.add(instance(geo, pineMat, place(nearSpots, min, range, wide), { castShadow: true, receiveShadow: true }));
    if (farSpots.length) group.add(instance(lod, pineMat, place(farSpots, min, range, wide), { receiveShadow: true }));
  };
  add(pine, farGeometry(3, 1, 0x173d29, 0x1b4630), pines, 4, 13, 0.75);
  add(spruce, farGeometry(4, 0.7, 0x0f2f20, 0x133826), spruces, 6, 15, 0.7);
  return group;
}
