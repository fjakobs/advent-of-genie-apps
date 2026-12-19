import * as THREE from 'three';
import type { WorldId } from '../engine/types';
import type { Director } from './director';

/**
 * Development check: samples the flight through one world and lists the
 * moments the camera comes closer than `pad` to any object's bounding box.
 * Large surfaces (terrain, ground, sky) are measured as height above them.
 */
export interface ClearanceHit {
  time: number;
  camera: [number, number, number];
  object: string;
  center: [number, number, number];
  size: [number, number, number];
  distance: number;
}

const r2 = (v: THREE.Vector3): [number, number, number] => [Math.round(v.x * 100) / 100, Math.round(v.y * 100) / 100, Math.round(v.z * 100) / 100];

export function clearanceReport(director: Director, world: WorldId, pad = 0.6, step = 0.04): ClearanceHit[] {
  const scene = director.engine.worlds[world].scene;
  scene.updateMatrixWorld(true);
  const boxes: { box: THREE.Box3; name: string }[] = [];
  const surfaces: THREE.Object3D[] = [];
  const m = new THREE.Matrix4();
  const size = new THREE.Vector3();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || !o.visible) return;
    const geo: unknown = o.geometry;
    if (!(geo instanceof THREE.BufferGeometry)) return;
    if (!geo.boundingBox) geo.computeBoundingBox();
    const local = geo.boundingBox;
    if (!local) return;
    const name = `${o.name || o.type}:${geo.type}`;
    if (o instanceof THREE.InstancedMesh) {
      for (let i = 0; i < o.count; i++) {
        o.getMatrixAt(i, m);
        m.premultiply(o.matrixWorld);
        const b = local.clone().applyMatrix4(m);
        boxes.push({ box: b, name: `${name}#${i}` });
      }
    } else {
      const b = local.clone().applyMatrix4(o.matrixWorld);
      b.getSize(size);
      if (Math.max(size.x, size.z) > 80) {
        // Terrain and ground: checked by height. The sky dome is skipped.
        if (size.y < 3000) surfaces.push(o);
        return;
      }
      boxes.push({ box: b, name });
    }
  });
  const hits = new Map<string, ClearanceHit>();
  const d = director.sampler.track.duration;
  const p = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  let lowest: ClearanceHit | null = null;
  for (let t = 0; t < d; t += step) {
    const s = director.sampler.sample(t);
    if (s.world !== world || s.dive >= 0) continue;
    p.copy(s.position);
    ray.set(new THREE.Vector3(p.x, p.y + 2000, p.z), down);
    const top = ray.intersectObjects(surfaces, false)[0];
    if (top) {
      const above = p.y - top.point.y;
      if (above < pad && (!lowest || above < lowest.distance)) {
        lowest = { time: Math.round(t * 100) / 100, camera: r2(p), object: `ground:${top.object.type}`, center: r2(top.point), size: [0, 0, 0], distance: Math.round(above * 100) / 100 };
      }
    }
    for (const { box, name } of boxes) {
      const dist = box.distanceToPoint(p);
      if (dist >= pad) continue;
      const prev = hits.get(name);
      if (!prev || dist < prev.distance) {
        const c = new THREE.Vector3();
        box.getCenter(c);
        box.getSize(size);
        hits.set(name, { time: Math.round(t * 100) / 100, camera: r2(p), object: name, center: r2(c), size: r2(size), distance: Math.round(dist * 100) / 100 });
      }
    }
  }
  if (lowest) hits.set('ground', lowest);
  return [...hits.values()].sort((a, b) => a.time - b.time);
}
