import * as THREE from 'three';
import type { TrackSampler } from '../cinematic/track';
import { discDot } from '../engine/textures';
import { WORLD_RING, type WorldId, type World } from '../engine/types';

/**
 * Draws the camera path and its keys inside every world, so the editor can
 * see where the cinematic flies while roaming freely.
 */
export class SplineView {
  private readonly groups: Record<WorldId, THREE.Group>;
  private readonly lineMat = new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0.85, fog: false, depthTest: true });
  private readonly keyMat = new THREE.PointsMaterial({ color: 0xffffff, size: 10, sizeAttenuation: false, fog: false, map: discDot(), transparent: true, alphaTest: 0.35, depthWrite: false });
  private readonly activeMat = new THREE.PointsMaterial({ color: 0xff7a59, size: 15, sizeAttenuation: false, fog: false, map: discDot(), transparent: true, alphaTest: 0.35, depthWrite: false });
  private readonly marker: Record<WorldId, THREE.Points>;
  private visible = false;
  private geoms: Record<WorldId, THREE.BufferGeometry[]> = { alpine: [], frozen: [], workshop: [] };

  constructor(worlds: Record<WorldId, World>) {
    const make = (id: WorldId): THREE.Group => {
      const g = new THREE.Group();
      g.visible = false;
      g.renderOrder = 50;
      worlds[id].scene.add(g);
      return g;
    };
    this.groups = { alpine: make('alpine'), frozen: make('frozen'), workshop: make('workshop') };
    const mk = (id: WorldId): THREE.Points => {
      const p = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0], 3)), this.activeMat);
      p.frustumCulled = false;
      this.groups[id].add(p);
      return p;
    };
    this.marker = { alpine: mk('alpine'), frozen: mk('frozen'), workshop: mk('workshop') };
  }

  setVisible(v: boolean): void {
    this.visible = v;
    for (const id of WORLD_RING) this.groups[id].visible = v;
  }

  rebuild(sampler: TrackSampler): void {
    const track = sampler.track;
    const per: Record<WorldId, number[][]> = { alpine: [], frozen: [], workshop: [] };
    let run: number[] = [];
    let runWorld: WorldId | null = null;
    const steps = Math.ceil(track.duration / 0.04);
    for (let i = 0; i <= steps; i++) {
      const s = sampler.sample((i / steps) * track.duration);
      if (s.world !== runWorld) {
        if (runWorld && run.length >= 6) per[runWorld].push(run);
        run = [];
        runWorld = s.world;
      }
      run.push(s.position.x, s.position.y, s.position.z);
    }
    if (runWorld && run.length >= 6) per[runWorld].push(run);

    for (const id of WORLD_RING) {
      const g = this.groups[id];
      for (const child of [...g.children]) {
        if (child === this.marker[id]) continue;
        g.remove(child);
      }
      this.geoms[id].forEach((geo) => geo.dispose());
      this.geoms[id] = [];
      for (const r of per[id]) {
        const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(r, 3));
        this.geoms[id].push(geo);
        const line = new THREE.Line(geo, this.lineMat);
        line.frustumCulled = false;
        g.add(line);
      }
      const pts = track.keys.filter((k) => k.world === id).flatMap((k) => [k.position.x, k.position.y, k.position.z]);
      if (pts.length) {
        const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
        this.geoms[id].push(geo);
        const p = new THREE.Points(geo, this.keyMat);
        p.frustumCulled = false;
        g.add(p);
      }
    }
  }

  /** Marks where the cinematic camera is at the playhead. */
  setPlayhead(world: WorldId, p: THREE.Vector3): void {
    if (!this.visible) return;
    for (const id of WORLD_RING) this.marker[id].visible = id === world;
    const attr = this.marker[world].geometry.getAttribute('position');
    attr.setXYZ(0, p.x, p.y, p.z);
    attr.needsUpdate = true;
  }

  dispose(): void {
    for (const id of WORLD_RING) {
      this.groups[id].removeFromParent();
      this.geoms[id].forEach((geo) => geo.dispose());
      this.marker[id].geometry.dispose();
    }
    this.lineMat.dispose();
    this.keyMat.dispose();
    this.activeMat.dispose();
  }
}
