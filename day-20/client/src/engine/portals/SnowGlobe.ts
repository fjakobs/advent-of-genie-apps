import * as THREE from 'three';
import { uni, uObj } from '../uniforms';
import { brassRoughness, iceTextures, woodTextures } from '../textures';
import { createGlassMaterial } from './glassMaterial';
import type { GlobeAnchor } from '../types';

export type GlobeStyle = 'wood' | 'ice' | 'brass';

export interface SnowGlobeOptions {
  anchor: GlobeAnchor;
  style: GlobeStyle;
  env: THREE.Texture;
  /** Colour shown inside the glass when the destination isn't rendered. */
  fallback: THREE.Color;
  lightDir: THREE.Vector3;
  lightColor: THREE.Color;
  tint?: THREE.Color;
}

/** Height of the sphere centre above the top of the base, as a fraction of R. */
export const GLOBE_SEAT = 0.8;

/**
 * A snow globe: a glass sphere that shows the next world, sitting on a
 * hand-turned base styled for the world it stands in.
 */
export class SnowGlobe {
  readonly group = new THREE.Group();
  readonly center: THREE.Vector3;
  readonly radius: number;
  readonly yaw: number;
  readonly material: THREE.ShaderMaterial;
  readonly sphere: THREE.Mesh;
  private readonly spinning: THREE.Object3D[] = [];
  private readonly disposables: { dispose(): void }[] = [];

  constructor(o: SnowGlobeOptions) {
    this.center = o.anchor.center.clone();
    this.radius = o.anchor.radius;
    this.yaw = o.anchor.yaw;
    this.group.position.copy(this.center);
    this.group.rotation.y = this.yaw;

    this.material = createGlassMaterial(o.env, o.fallback);
    uObj(this.material, 'uLightDir', THREE.Vector3).copy(o.lightDir).normalize();
    uObj(this.material, 'uLightColor', THREE.Color).copy(o.lightColor);
    uni(this.material, 'uRadius').value = this.radius;
    if (o.tint) uObj(this.material, 'uTint', THREE.Color).copy(o.tint);

    const sphereGeo = new THREE.SphereGeometry(this.radius, 128, 96);
    this.sphere = new THREE.Mesh(sphereGeo, this.material);
    this.sphere.renderOrder = 2;
    this.group.add(this.sphere);
    this.disposables.push(sphereGeo, this.material);

    const base = this.buildBase(o.style);
    base.position.y = -this.radius * GLOBE_SEAT;
    this.group.add(base);
    this.group.updateMatrixWorld(true);
  }

  /** Mapping of the drawing surface the globe is rendered into. */
  setParent(rect: THREE.Vector4, px: THREE.Vector2): void {
    uObj(this.material, 'uParentRect', THREE.Vector4).copy(rect);
    uObj(this.material, 'uParentPx', THREE.Vector2).copy(px);
  }

  setPortal(tex: THREE.Texture | null, rect?: THREE.Vector4, scale?: THREE.Vector2): void {
    uni(this.material, 'uPortal').value = tex;
    uni(this.material, 'uHasPortal').value = tex ? 1 : 0;
    if (rect) uObj(this.material, 'uChildRect', THREE.Vector4).copy(rect);
    if (scale) uObj(this.material, 'uChildScale', THREE.Vector2).copy(scale);
  }

  /** `glass` fades reflections and tint; `refract` scales refraction. */
  setGlass(glass: number, refract: number): void {
    uni(this.material, 'uGlass').value = glass;
    uni(this.material, 'uRefract').value = refract;
  }

  update(t: number): void {
    uni(this.material, 'uTime').value = t;
    for (const s of this.spinning) s.rotation.y = t * 0.25;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  // -------------------------------------------------------------------------

  private track<T extends { dispose(): void }>(x: T): T {
    this.disposables.push(x);
    return x;
  }

  private lathe(profile: [number, number][], segments = 96): THREE.LatheGeometry {
    const R = this.radius;
    const pts = profile.map(([r, y]) => new THREE.Vector2(r * R, y * R));
    return this.track(new THREE.LatheGeometry(pts, segments));
  }

  private buildBase(style: GlobeStyle): THREE.Group {
    if (style === 'wood') return this.woodBase();
    if (style === 'ice') return this.iceBase();
    return this.brassBase();
  }

  /** Base top sits at y = 0 of the returned group; it extends downwards. */
  private woodBase(): THREE.Group {
    const g = new THREE.Group();
    const R = this.radius;
    const wood = woodTextures({ base: 0x6b3a1f, dark: 0x2a130a, planks: 1, seed: 12 });
    const woodMat = this.track(
      new THREE.MeshPhysicalMaterial({
        map: wood.map,
        bumpMap: wood.bump,
        bumpScale: 0.6,
        roughness: 0.32,
        clearcoat: 0.8,
        clearcoatRoughness: 0.18,
        color: 0xffffff,
      }),
    );
    const brass = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd7a44a, metalness: 1, roughness: 0.28, roughnessMap: brassRoughness() }),
    );
    const body = new THREE.Mesh(
      this.lathe([
        [0.0, -0.55],
        [0.98, -0.55],
        [1.02, -0.52],
        [1.02, -0.47],
        [0.95, -0.44],
        [0.9, -0.36],
        [0.86, -0.22],
        [0.8, -0.12],
        [0.74, -0.06],
        [0.66, -0.02],
        [0.6, 0.0],
        [0.0, 0.0],
      ]),
      woodMat,
    );
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const band = new THREE.Mesh(this.track(new THREE.TorusGeometry(R * 0.885, R * 0.022, 12, 96)), brass);
    band.rotation.x = Math.PI / 2;
    band.position.y = -0.28 * R;
    g.add(band);
    const collar = new THREE.Mesh(this.track(new THREE.TorusGeometry(R * 0.62, R * 0.018, 12, 96)), brass);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -0.005 * R;
    g.add(collar);
    // Holly sprigs with berries around the base.
    const leafMat = this.track(new THREE.MeshStandardMaterial({ color: 0x1f5a2a, roughness: 0.45 }));
    const berryMat = this.track(
      new THREE.MeshStandardMaterial({ color: 0xb01020, roughness: 0.25, emissive: 0x300000 }),
    );
    const leafGeo = this.track(new THREE.SphereGeometry(R * 0.07, 8, 6));
    leafGeo.scale(1, 0.25, 0.45);
    const berryGeo = this.track(new THREE.SphereGeometry(R * 0.028, 10, 8));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      const sprig = new THREE.Group();
      sprig.position.set(Math.cos(a) * R * 0.84, -0.18 * R, Math.sin(a) * R * 0.84);
      sprig.rotation.y = -a;
      for (let l = 0; l < 3; l++) {
        const leaf = new THREE.Mesh(leafGeo, leafMat);
        leaf.rotation.set(0.3, (l - 1) * 0.9, 0.5 * (l - 1));
        leaf.position.set(0.02 * R, 0, (l - 1) * R * 0.05);
        sprig.add(leaf);
      }
      for (let b = 0; b < 3; b++) {
        const berry = new THREE.Mesh(berryGeo, berryMat);
        berry.position.set(R * 0.05, R * 0.02, (b - 1) * R * 0.03);
        sprig.add(berry);
      }
      g.add(sprig);
    }
    // Small brass plaque facing the viewer (+z).
    const plaque = new THREE.Mesh(this.track(new THREE.BoxGeometry(R * 0.36, R * 0.11, R * 0.02)), brass);
    plaque.position.set(0, -0.3 * R, R * 0.885);
    plaque.rotation.x = -0.08;
    g.add(plaque);
    return g;
  }

  private iceBase(): THREE.Group {
    const g = new THREE.Group();
    const R = this.radius;
    const ice = iceTextures();
    const iceMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: 0xbfe8ff,
        map: ice.map,
        bumpMap: ice.bump,
        bumpScale: 1.2,
        roughness: 0.08,
        metalness: 0,
        clearcoat: 1,
        clearcoatRoughness: 0.05,
        emissive: 0x1d5f8a,
        emissiveIntensity: 0.55,
        flatShading: true,
      }),
    );
    const silver = this.track(new THREE.MeshStandardMaterial({ color: 0xdfe9f5, metalness: 1, roughness: 0.15 }));
    const body = new THREE.Mesh(
      this.lathe(
        [
          [0, -0.6],
          [1.08, -0.6],
          [1.1, -0.5],
          [0.9, -0.42],
          [0.82, -0.2],
          [0.74, -0.08],
          [0.62, 0],
          [0, 0],
        ],
        12,
      ),
      iceMat,
    );
    body.castShadow = true;
    g.add(body);
    const ring = new THREE.Mesh(this.track(new THREE.TorusGeometry(R * 0.63, R * 0.02, 10, 96)), silver);
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    // Crown of crystal shards around the base.
    const shardGeo = this.track(new THREE.ConeGeometry(R * 0.07, R * 0.42, 5, 1));
    shardGeo.translate(0, R * 0.21, 0);
    const glow = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd8f6ff, emissive: 0x7fd8ff, emissiveIntensity: 1.6, roughness: 0.1 }),
    );
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const s = new THREE.Mesh(shardGeo, i % 2 ? iceMat : glow);
      const rr = R * (0.95 + (i % 3) * 0.04);
      s.position.set(Math.cos(a) * rr, -0.5 * R, Math.sin(a) * rr);
      s.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
      s.scale.setScalar(0.6 + ((i * 7) % 5) * 0.12);
      g.add(s);
    }
    return g;
  }

  private brassBase(): THREE.Group {
    const g = new THREE.Group();
    const R = this.radius;
    const rough = brassRoughness();
    const brass = this.track(
      new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.3, roughnessMap: rough }),
    );
    const copper = this.track(
      new THREE.MeshStandardMaterial({ color: 0xb8673a, metalness: 1, roughness: 0.35, roughnessMap: rough }),
    );
    const wood = woodTextures({ base: 0x4a2412, dark: 0x1c0c05, planks: 1, seed: 31 });
    const woodMat = this.track(
      new THREE.MeshPhysicalMaterial({ map: wood.map, bumpMap: wood.bump, roughness: 0.35, clearcoat: 0.7 }),
    );
    const plinth = new THREE.Mesh(
      this.lathe([
        [0, -0.62],
        [1.05, -0.62],
        [1.05, -0.5],
        [0.98, -0.46],
        [0, -0.46],
      ]),
      woodMat,
    );
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    g.add(plinth);
    const body = new THREE.Mesh(
      this.lathe([
        [0, -0.46],
        [0.9, -0.46],
        [0.92, -0.4],
        [0.82, -0.3],
        [0.78, -0.12],
        [0.7, -0.05],
        [0.61, 0],
        [0, 0],
      ]),
      brass,
    );
    body.castShadow = true;
    g.add(body);
    // Turning gear ring.
    const gearShape = new THREE.Shape();
    const teeth = 36;
    const ro = R * 0.99;
    const ri = R * 0.93;
    for (let i = 0; i <= teeth * 4; i++) {
      const a = (i / (teeth * 4)) * Math.PI * 2;
      const r = i % 4 === 1 || i % 4 === 2 ? ro : ri;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) gearShape.moveTo(x, y);
      else gearShape.lineTo(x, y);
    }
    const hole = new THREE.Path();
    hole.absarc(0, 0, R * 0.84, 0, Math.PI * 2, true);
    gearShape.holes.push(hole);
    const gearGeo = this.track(
      new THREE.ExtrudeGeometry(gearShape, { depth: R * 0.06, bevelEnabled: true, bevelSize: R * 0.008, bevelThickness: R * 0.008, curveSegments: 4 }),
    );
    gearGeo.rotateX(-Math.PI / 2);
    const gear = new THREE.Mesh(gearGeo, copper);
    gear.position.y = -0.27 * R;
    gear.castShadow = true;
    g.add(gear);
    this.spinning.push(gear);
    // Rivets.
    const rivetGeo = this.track(new THREE.SphereGeometry(R * 0.022, 8, 6));
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const rv = new THREE.Mesh(rivetGeo, brass);
      rv.position.set(Math.cos(a) * R * 0.86, -0.42 * R, Math.sin(a) * R * 0.86);
      g.add(rv);
    }
    const collar = new THREE.Mesh(this.track(new THREE.TorusGeometry(R * 0.62, R * 0.022, 12, 96)), copper);
    collar.rotation.x = Math.PI / 2;
    g.add(collar);
    return g;
  }
}
