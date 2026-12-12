/**
 * Databricks logo as real Three.js geometry: square-section bars outlining stacked square layers.
 *
 * Local frame (before rotation): layers lie in the XZ plane, centred on the origin, Y up. After the
 * fixed 45° Y rotation the square reads as a diamond whose corners point at the viewer (front),
 * away (back), left and right:
 *   front = (-h, +h)   right = (+h, +h)   back = (+h, -h)   left = (-h, -h)    (x, z), h = size / 2
 *
 * Only the edges the logo silhouette needs are kept:
 * - top layer: the full square, except that the back-right edge stops `topOpening * squareSize`
 *   short of the right corner, leaving the opening at the top right of the mark;
 * - every lower layer: just the front chevron (left → front → right);
 * - vertical connectors between consecutive layers, alternating right, left, right, … from the top.
 *
 * This module is pure (no DOM, no clock) so it can be unit tested.
 */
import * as THREE from 'three';
import { z } from 'zod';

export const logoParamsSchema = z.object({
  layers: z.number().int().min(1),
  squareSize: z.number().positive(),
  rotationX: z.number(),
  rotationY: z.number(),
  rotationZ: z.number(),
  barThickness: z.number().positive(),
  layerSpacing: z.number().positive(),
  topOpening: z.number().min(0).max(1),
  animationAmplitude: z.number(),
  animationPeriod: z.number().positive(),
  color: z.string(),
});

export type LogoParams = z.infer<typeof logoParamsSchema>;

/** A straight bar between two points, with a square cross-section of side `t`. */
export interface Bar {
  from: THREE.Vector3;
  to: THREE.Vector3;
}

/** Y of layer `i`, counted from the top (0 = top layer), with the stack centred on the origin. */
export function layerY(p: LogoParams, i: number): number {
  return ((p.layers - 1) / 2 - i) * p.layerSpacing;
}

/** Bar centre-lines for the logo. Bars are extended by half a thickness at open ends by the mesher. */
export function logoBars(p: LogoParams): Bar[] {
  const h = p.squareSize / 2;
  const v = (x: number, y: number, zz: number) => new THREE.Vector3(x, y, zz);
  const bars: Bar[] = [];

  for (let i = 0; i < p.layers; i++) {
    const y = layerY(p, i);
    const front = v(-h, y, h);
    const right = v(h, y, h);
    const left = v(-h, y, -h);
    // Front chevron, present on every layer.
    bars.push({ from: left, to: front }, { from: front, to: right });

    if (i === 0) {
      // Back edges of the top layer. The back-left edge is whole; the back-right edge runs from the
      // back corner towards the right corner and stops short of it, leaving the opening at the
      // top right of the mark (where the first connector drops down).
      const back = v(h, y, -h);
      const cut = Math.min(p.topOpening * p.squareSize, p.squareSize);
      bars.push({ from: left, to: back });
      if (cut < p.squareSize) bars.push({ from: back, to: v(h, y, h - cut) });
    }
  }

  // Vertical connectors: right, left, right, …
  for (let i = 0; i < p.layers - 1; i++) {
    const onRight = i % 2 === 0;
    const x = onRight ? h : -h;
    const zz = onRight ? h : -h;
    bars.push({ from: v(x, layerY(p, i), zz), to: v(x, layerY(p, i + 1), zz) });
  }
  return bars;
}

/** Builds one merged-free group of box meshes sharing `material`. Caller owns disposal. */
export function buildLogo(p: LogoParams, material: THREE.Material): { group: THREE.Group; geometries: THREE.BufferGeometry[] } {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const t = p.barThickness;
  const yAxis = new THREE.Vector3(0, 1, 0);

  for (const bar of logoBars(p)) {
    const dir = new THREE.Vector3().subVectors(bar.to, bar.from);
    const length = dir.length();
    if (length === 0) continue;
    // Extend by the thickness so bars overlap cleanly at corners (square, mitre-free joints).
    const geometry = new THREE.BoxGeometry(t, length + t, t);
    geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.addVectors(bar.from, bar.to).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(yAxis, dir.normalize());
    group.add(mesh);
  }
  return { group, geometries };
}

const DEG = Math.PI / 180;

/** The calm architectural tilt: X oscillates sinusoidally, Y and Z stay fixed. Returns radians. */
export function logoRotation(p: LogoParams, elapsedSeconds: number): { x: number; y: number; z: number } {
  const xDeg = p.rotationX + p.animationAmplitude * Math.sin((2 * Math.PI * elapsedSeconds) / p.animationPeriod);
  return { x: xDeg * DEG, y: p.rotationY * DEG, z: p.rotationZ * DEG };
}
