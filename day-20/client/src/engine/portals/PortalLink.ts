import * as THREE from 'three';
import type { World } from '../types';

/**
 * Corresponding coordinate systems of a host world's globe and the
 * destination world shown inside it. `M` maps destination coordinates into
 * host coordinates: the destination's entry sphere (origin, radius, yaw)
 * lands exactly on the glass sphere (center, radius, yaw). It is a similarity
 * transform, so camera position, direction and velocity all carry over.
 */
export class PortalLink {
  readonly M = new THREE.Matrix4();
  readonly Minv = new THREE.Matrix4();
  /** Rotation part of M (destination → host). */
  readonly q = new THREE.Quaternion();
  readonly qInv = new THREE.Quaternion();
  /** Scale of M: host units per destination unit. */
  k = 1;

  readonly host: World;
  readonly dest: World;

  constructor(host: World, dest: World) {
    this.host = host;
    this.dest = dest;
    this.refresh();
  }

  refresh(): void {
    const g = this.host.globe;
    const e = this.dest.entry;
    this.k = g.radius / e.radius;
    const t1 = new THREE.Matrix4().makeTranslation(-e.origin.x, -e.origin.y, -e.origin.z);
    const r1 = new THREE.Matrix4().makeRotationY(-e.yaw);
    const s = new THREE.Matrix4().makeScale(this.k, this.k, this.k);
    const r2 = new THREE.Matrix4().makeRotationY(g.yaw);
    const t2 = new THREE.Matrix4().makeTranslation(g.center.x, g.center.y, g.center.z);
    this.M.copy(t2).multiply(r2).multiply(s).multiply(r1).multiply(t1);
    this.Minv.copy(this.M).invert();
    this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.yaw - e.yaw);
    this.qInv.copy(this.q).invert();
  }

  /** Copies a host-world camera pose into a destination-world camera. */
  hostCameraToDest(src: THREE.PerspectiveCamera, dst: THREE.PerspectiveCamera): void {
    dst.position.copy(src.position).applyMatrix4(this.Minv);
    dst.quaternion.copy(this.qInv).multiply(src.quaternion);
    dst.fov = src.fov;
    dst.aspect = src.aspect;
    dst.updateMatrixWorld(true);
  }

  /**
   * Signed distance from a host-space point to the glass, in units of the
   * globe radius (0 on the glass, negative inside).
   */
  hostGlassDistance(p: THREE.Vector3): number {
    return p.distanceTo(this.host.globe.center) / this.host.globe.radius - 1;
  }

  /** Same measure for a destination-space point, using the entry sphere. */
  destGlassDistance(p: THREE.Vector3): number {
    return p.distanceTo(this.dest.entry.origin) / this.dest.entry.radius - 1;
  }
}

/** Screen-space footprint of a sphere seen by a camera, in [0,1] UV (y up). */
export interface Footprint {
  visible: boolean;
  full: boolean;
  rect: THREE.Vector4; // x, y, w, h
}

const tmpV = new THREE.Vector3();

function bounds(c: number, cz: number, r: number, scale: number): [number, number] {
  const den = cz * cz - r * r;
  const disc = Math.sqrt(Math.max(0, r * r * (c * c + cz * cz - r * r)));
  const m1 = (c * cz - disc) / den;
  const m2 = (c * cz + disc) / den;
  return [m1 * scale, m2 * scale];
}

export function sphereFootprint(
  center: THREE.Vector3,
  radius: number,
  camera: THREE.PerspectiveCamera,
  out: Footprint,
): Footprint {
  tmpV.copy(center).applyMatrix4(camera.matrixWorldInverse);
  const cz = -tmpV.z;
  const dist = tmpV.length();
  out.visible = true;
  out.full = false;
  if (dist < radius * 1.0005) {
    out.full = true;
    out.rect.set(0, 0, 1, 1);
    return out;
  }
  if (cz < -radius) {
    out.visible = false;
    return out;
  }
  if (cz <= radius * 1.02) {
    // The sphere straddles the camera plane: conservatively take the screen.
    out.full = true;
    out.rect.set(0, 0, 1, 1);
    return out;
  }
  const ty = Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  const sy = 1 / ty;
  const sx = 1 / (ty * camera.aspect);
  const [x0, x1] = bounds(tmpV.x, cz, radius, sx);
  const [y0, y1] = bounds(tmpV.y, cz, radius, sy);
  const u0 = Math.max(0, x0 * 0.5 + 0.5);
  const u1 = Math.min(1, x1 * 0.5 + 0.5);
  const v0 = Math.max(0, y0 * 0.5 + 0.5);
  const v1 = Math.min(1, y1 * 0.5 + 0.5);
  if (u1 <= u0 || v1 <= v0) {
    out.visible = false;
    return out;
  }
  out.rect.set(u0, v0, u1 - u0, v1 - v0);
  out.full = out.rect.z > 0.999 && out.rect.w > 0.999;
  return out;
}
