import * as THREE from 'three';
import { uni, uObj } from '../engine/uniforms';
import { createSky, createSnow, createWorldFog } from '../engine/atmosphere';
import { fbm2, mulberry32, ridged2, smoothstep } from '../engine/noise';
import { SnowGlobe } from '../engine/portals/SnowGlobe';
import { iceTextures, panorama, snowBump } from '../engine/textures';
import { DEFAULT_WORLD_PARAMS, type World, type WorldFactoryContext, type WorldParams } from '../engine/types';
import { disposeTree, instance, merge, scatter, terrain, tint, twinkleBulbs } from './shared';
import { createFrozenDetails } from './frozen/details';

/** Frozen Kingdom: an ice palace on a frozen lake under the aurora. */

export const FROZEN_GLOBE = { center: new THREE.Vector3(0, 2.6, 30), radius: 1.2, yaw: Math.PI };
const PALACE = new THREE.Vector3(0, 0, -45);

function iceHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const shore = smoothstep(420, 700, r);
  const ridges = ridged2(x * 0.0007 + 7, z * 0.0007, 6, 3) * 1300 * smoothstep(800, 2600, r);
  return -0.6 + shore * (20 + fbm2(x * 0.004, z * 0.004, 4, 2) * 60) + ridges;
}

export function createFrozenKingdom(ctx: WorldFactoryContext): World {
  const scene = new THREE.Scene();
  const fogLength = 2200;
  const fog = createWorldFog(0x1b3150, fogLength);
  scene.fog = fog;

  const pano = panorama({
    key: 'frozen',
    zenith: '#03081a',
    horizon: '#1d3f66',
    ground: '#7fb4d8',
    stars: true,
    aurora: true,
    glow: [{ hex: 0x5affbe, alpha: 0.5, azimuth: 1.4, elevation: 0.35, size: 200 }],
  });
  const env = ctx.pmrem.fromEquirectangular(pano).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.8;

  const keyDir = new THREE.Vector3(0.35, 0.55, -0.75).normalize();
  const sky = createSky({
    zenith: 0x020617,
    horizon: 0x16365c,
    ground: 0x0b1a30,
    glowColor: 0x3fdcae,
    glowDir: new THREE.Vector3(0.2, 0.35, -1),
    glowPower: 3,
    stars: 1.4,
    aurora: 1.6,
  });
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0x5f8fd0, 0x0e2036, 1.0);
  scene.add(hemi);
  const key = new THREE.DirectionalLight(0xb6e0ff, 1.3);
  key.position.copy(keyDir).multiplyScalar(400);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -160, right: 160, top: 160, bottom: -160, near: 10, far: 1000 });
  key.shadow.bias = -0.0005;
  key.shadow.normalBias = 0.05;
  scene.add(key, key.target);

  // --- Frozen lake and icy mountains ------------------------------------
  const iceBase = iceTextures();
  const ice = { map: iceBase.map.clone(), bump: iceBase.bump.clone() };
  ice.map.repeat.set(60, 60);
  ice.bump.repeat.set(60, 60);
  const lakeMat = new THREE.MeshPhysicalMaterial({
    color: 0x6ea2c6,
    map: ice.map,
    bumpMap: ice.bump,
    bumpScale: 0.15,
    roughness: 0.06,
    metalness: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.4,
    vertexColors: true,
  });
  // Broad patches of dark clear ice and milky frosted ice break up the tiling.
  const lakeGeo = new THREE.RingGeometry(0, 900, 160, 72);
  {
    const p = lakeGeo.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    const deep = new THREE.Color(0x5d7fae);
    const milky = new THREE.Color(0xe8f4ff);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const n = fbm2(x * 0.006, y * 0.006, 4, 41);
      const m = fbm2(x * 0.03, y * 0.03, 2, 42);
      c.setRGB(1, 1, 1).lerp(deep, smoothstep(0.5, 0.25, n) * 0.8).lerp(milky, smoothstep(0.55, 0.8, n + (m - 0.5) * 0.3) * 0.6);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    lakeGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const lake = new THREE.Mesh(lakeGeo, lakeMat);
  lake.rotation.x = -Math.PI / 2;
  lake.receiveShadow = true;
  scene.add(lake);

  const snowB = snowBump().clone();
  snowB.repeat.set(600, 600);
  const shoreGeo = terrain({
    size: 11000,
    segments: 280,
    height: iceHeight,
    color: (x, y, _z, slope) => {
      const c = new THREE.Color(0xe4f1ff);
      c.lerp(new THREE.Color(0x5a8fbf), smoothstep(0.3, 0.6, slope + (fbm2(x * 0.01, y * 0.01, 3, 1) - 0.5) * 0.3));
      return c;
    },
  });
  const shore = new THREE.Mesh(
    shoreGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, bumpMap: snowB, bumpScale: 0.4, envMapIntensity: 1.2 }),
  );
  shore.receiveShadow = true;
  scene.add(shore);

  // --- Ice palace ---------------------------------------------------------
  const palaceMat = new THREE.MeshPhysicalMaterial({
    color: 0xcdeeff,
    roughness: 0.12,
    metalness: 0.05,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    emissive: 0x1e5e95,
    emissiveIntensity: 0.6,
    iridescence: 0.4,
    iridescenceIOR: 1.3,
    flatShading: true,
    vertexColors: true,
    envMapIntensity: 1.6,
  });
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 2.6, 3.4), vertexColors: true });
  const shell: THREE.BufferGeometry[] = [];
  const glow: THREE.BufferGeometry[] = [];
  const rnd = mulberry32(55);
  const towers: { x: number; z: number; h: number; r: number }[] = [
    { x: 0, z: 0, h: 92, r: 9 },
    { x: -22, z: 6, h: 64, r: 6.5 },
    { x: 22, z: 6, h: 64, r: 6.5 },
    { x: -38, z: 18, h: 40, r: 5 },
    { x: 38, z: 18, h: 40, r: 5 },
    { x: -12, z: -24, h: 70, r: 6 },
    { x: 12, z: -24, h: 70, r: 6 },
    { x: 0, z: 20, h: 30, r: 7.5 },
    { x: -30, z: -16, h: 48, r: 4.5 },
    { x: 30, z: -16, h: 48, r: 4.5 },
  ];
  for (const tw of towers) {
    const x = PALACE.x + tw.x;
    const z = PALACE.z + tw.z;
    const shaft = new THREE.CylinderGeometry(tw.r * 0.86, tw.r, tw.h, 6, 4);
    shaft.translate(x, tw.h / 2, z);
    shell.push(tint(shaft, new THREE.Color().setHSL(0.55, 0.4, 0.82 + rnd() * 0.12)));
    const roof = new THREE.ConeGeometry(tw.r * 1.18, tw.h * 0.42, 6, 1);
    roof.translate(x, tw.h + tw.h * 0.21, z);
    shell.push(tint(roof, 0xf2fbff));
    const ringG = new THREE.CylinderGeometry(tw.r * 1.05, tw.r * 1.05, 1.2, 6);
    ringG.translate(x, tw.h * 0.98, z);
    shell.push(tint(ringG, 0xa8d8ff));
    // Glowing window slits.
    const rows = Math.floor(tw.h / 9);
    for (let rI = 1; rI < rows; rI++) {
      for (let s = 0; s < 6; s++) {
        if (rnd() < 0.35) continue;
        const a = (s / 6) * Math.PI * 2 + Math.PI / 6;
        const slit = new THREE.PlaneGeometry(tw.r * 0.32, 3.2);
        slit.rotateY(-a + Math.PI / 2);
        const rr = tw.r * (0.86 + (1 - 0.86) * (1 - (rI * 9) / tw.h)) * Math.cos(Math.PI / 6) + 0.08;
        slit.translate(x + Math.cos(a) * rr, rI * 9, z + Math.sin(a) * rr);
        glow.push(tint(slit, new THREE.Color().setScalar(0.6 + rnd() * 0.6)));
      }
    }
    const spireTip = new THREE.OctahedronGeometry(tw.r * 0.25, 0);
    spireTip.scale(1, 3, 1);
    spireTip.translate(x, tw.h * 1.42 + tw.r * 0.6, z);
    glow.push(tint(spireTip, 0xffffff));
  }
  // Walls between outer towers.
  const wallLines: [THREE.Vector2, THREE.Vector2][] = [];
  const bridgeCurves: THREE.Vector3[][] = [];
  const wallPairs: [number, number][] = [
    [1, 3],
    [2, 4],
    [1, 8],
    [2, 9],
    [8, 5],
    [9, 6],
    [5, 6],
  ];
  for (const [a, b] of wallPairs) {
    const ta = towers[a];
    const tb = towers[b];
    if (!ta || !tb) continue;
    const ax = PALACE.x + ta.x;
    const az = PALACE.z + ta.z;
    const bx = PALACE.x + tb.x;
    const bz = PALACE.z + tb.z;
    const len = Math.hypot(bx - ax, bz - az);
    wallLines.push([new THREE.Vector2(ax, az), new THREE.Vector2(bx, bz)]);
    const wall = new THREE.BoxGeometry(len, 16, 2.4);
    wall.rotateY(-Math.atan2(bz - az, bx - ax));
    wall.translate((ax + bx) / 2, 8, (az + bz) / 2);
    shell.push(tint(wall, 0xbfe2f8));
    // crenellations
    for (let i = 0; i < Math.floor(len / 3); i++) {
      const t = (i + 0.5) / Math.floor(len / 3);
      const c = new THREE.BoxGeometry(1.4, 1.6, 2.6);
      c.rotateY(-Math.atan2(bz - az, bx - ax));
      c.translate(ax + (bx - ax) * t, 16.8, az + (bz - az) * t);
      shell.push(tint(c, 0xe0f4ff));
    }
  }
  // Ice bridges (arches) between the tall towers.
  const arch = (a: THREE.Vector3, b: THREE.Vector3, rise: number): void => {
    const mid = a.clone().add(b).multiplyScalar(0.5);
    mid.y += rise;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    bridgeCurves.push(curve.getPoints(36));
    const g = new THREE.TubeGeometry(curve, 40, 1.1, 6, false);
    shell.push(tint(g, 0xd9f1ff));
    const pts = curve.getPoints(18);
    pts.forEach((p) => {
      const o = new THREE.OctahedronGeometry(0.35, 0);
      o.translate(p.x, p.y + 1.3, p.z);
      glow.push(tint(o, 0xffffff));
    });
  };
  arch(new THREE.Vector3(PALACE.x - 22, 50, PALACE.z + 6), new THREE.Vector3(PALACE.x, 70, PALACE.z), 8);
  arch(new THREE.Vector3(PALACE.x + 22, 50, PALACE.z + 6), new THREE.Vector3(PALACE.x, 70, PALACE.z), 8);
  arch(new THREE.Vector3(PALACE.x - 12, 55, PALACE.z - 24), new THREE.Vector3(PALACE.x + 12, 55, PALACE.z - 24), 10);
  // Gate
  const gate = new THREE.TorusGeometry(6, 1.2, 6, 24, Math.PI);
  gate.translate(PALACE.x, 0, PALACE.z + 27);
  shell.push(tint(gate, 0xe9f8ff));
  const gateGlow = new THREE.PlaneGeometry(9, 6);
  gateGlow.translate(PALACE.x, 3, PALACE.z + 26.2);
  glow.push(tint(gateGlow, new THREE.Color(1.3, 1.3, 1.3)));

  const palace = new THREE.Mesh(merge(shell), palaceMat);
  palace.castShadow = true;
  palace.receiveShadow = true;
  scene.add(palace);
  const palaceGlow = new THREE.Mesh(merge(glow), glowMat);
  scene.add(palaceGlow);

  // --- Crystal fields -----------------------------------------------------
  const crystalGeo = new THREE.OctahedronGeometry(1, 0);
  crystalGeo.scale(1, 4, 1);
  crystalGeo.translate(0, 2.2, 0);
  const crystalMat = new THREE.MeshPhysicalMaterial({
    color: 0xa9e4ff,
    emissive: 0x2b8cff,
    emissiveIntensity: 0.9,
    roughness: 0.05,
    clearcoat: 1,
    flatShading: true,
    iridescence: 0.8,
    envMapIntensity: 2,
  });
  // Clusters of shards splaying out from a shared root, not an even scatter.
  const clusterRoots = scatter(110, 13, 60, 620, (x, z) => Math.hypot(x - PALACE.x, z - PALACE.z) > 58 && Math.hypot(x, z - 30) > 24 && Math.hypot(x + 30, z + 2) > 16 && Math.hypot(x - 60, z - 22) > 16);
  const cr = mulberry32(14);
  const shardItems: { p: THREE.Vector3; s: THREE.Vector3; yaw: number; tilt: number }[] = [];
  for (const root of clusterRoots) {
    const n = 2 + Math.floor(cr() * 7);
    const big = 0.5 + Math.pow(cr(), 2) * 2.2;
    for (let i = 0; i < n; i++) {
      const a = cr() * Math.PI * 2;
      const d = i === 0 ? 0 : 0.6 + cr() * 2.2 * big;
      const k = i === 0 ? big : big * (0.3 + cr() * 0.6);
      shardItems.push({
        p: new THREE.Vector3(root.x + Math.cos(a) * d, -0.6, root.z + Math.sin(a) * d),
        s: new THREE.Vector3(0.5 * k + 0.2, (0.6 + cr() * 1.4) * k, 0.5 * k + 0.2),
        yaw: a,
        tilt: i === 0 ? (cr() - 0.5) * 0.2 : 0.25 + cr() * 0.6,
      });
    }
  }
  const crystals = instance(crystalGeo, crystalMat, shardItems, { castShadow: true });
  scene.add(crystals);
  // Giant spires on the horizon ring.
  const giantSpots = scatter(36, 31, 260, 520);
  const giants = instance(
    crystalGeo,
    crystalMat,
    giantSpots.map((s) => ({
      p: new THREE.Vector3(s.x, -1, s.z),
      s: new THREE.Vector3(4 + s.r * 5, 6 + s.r * 10, 4 + s.r * 5),
      yaw: s.r * 7,
      tilt: (s.r - 0.5) * 0.3,
    })),
    { castShadow: true },
  );
  scene.add(giants);

  // --- Globe dais --------------------------------------------------------
  const daisMat = new THREE.MeshPhysicalMaterial({ color: 0xd8f0ff, roughness: 0.1, clearcoat: 1, emissive: 0x15456e, emissiveIntensity: 0.6, flatShading: true });
  const dais = new THREE.Mesh(new THREE.CylinderGeometry(7, 8, 0.8, 12), daisMat);
  dais.position.set(FROZEN_GLOBE.center.x, 0.0, FROZEN_GLOBE.center.z);
  dais.receiveShadow = true;
  scene.add(dais);
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 1.0, 0.9, 12), daisMat);
  column.position.set(FROZEN_GLOBE.center.x, 0.4 + 0.07, FROZEN_GLOBE.center.z);
  column.castShadow = true;
  scene.add(column);
  const ringPts: THREE.Vector3[] = [];
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ringPts.push(new THREE.Vector3(FROZEN_GLOBE.center.x + Math.cos(a) * 6.6, 0.55, FROZEN_GLOBE.center.z + Math.sin(a) * 6.6));
  }
  const ringLights = twinkleBulbs(ringPts, 0.12, 4, [0x9fe8ff, 0xd6c2ff, 0xffffff]);
  scene.add(ringLights.mesh);
  const globeLight = new THREE.PointLight(0x9fe0ff, 30, 18, 1.8);
  globeLight.position.set(FROZEN_GLOBE.center.x + 2, 5, FROZEN_GLOBE.center.z + 3);
  scene.add(globeLight);
  const palaceLight = new THREE.PointLight(0x6fd6ff, 400, 160, 1.6);
  palaceLight.position.set(PALACE.x, 30, PALACE.z + 30);
  scene.add(palaceLight);

  // Floating wisps of light drifting around the palace.
  const wispPts: THREE.Vector3[] = [];
  const wr = mulberry32(8);
  for (let i = 0; i < 160; i++) {
    const a = wr() * Math.PI * 2;
    const r = 15 + wr() * 110;
    wispPts.push(new THREE.Vector3(Math.cos(a) * r, 3 + wr() * 40, PALACE.z + 20 + Math.sin(a) * r));
  }
  const wisps = twinkleBulbs(wispPts, 0.22, 2, [0x8ffff0, 0xc8a8ff, 0xffffff]);
  scene.add(wisps.mesh);
  const wispBase = wispPts.map((p) => p.clone());

  // --- Cracks, drifts, ridges, cliff and waterfalls, icicles, obelisks -------
  const details = createFrozenDetails({
    palace: PALACE,
    globe: FROZEN_GLOBE.center,
    height: iceHeight,
    towers: towers.map((tw) => ({ x: PALACE.x + tw.x, z: PALACE.z + tw.z, r: tw.r, h: tw.h })),
    walls: wallLines,
    bridges: bridgeCurves,
    shardMat: crystalMat,
  });
  scene.add(details.group);

  // --- Particles ----------------------------------------------------------
  const nearSnow = createSnow({ count: 5000, box: new THREE.Vector3(40, 24, 40), followCamera: true, fall: 0.6, size: 0.03, sway: 1.0, nearFade: 0.4, seed: 8 });
  const farSnow = createSnow({ count: 18000, box: new THREE.Vector3(520, 260, 520), center: new THREE.Vector3(0, 120, 0), fall: 1.2, size: 0.3, sway: 3, opacity: 0.7, nearFade: 6, seed: 9 });
  const sparkle = createSnow({
    count: 6000,
    box: new THREE.Vector3(180, 50, 180),
    center: new THREE.Vector3(0, 22, -10),
    fall: -0.25,
    size: 0.16,
    sway: 1.6,
    color: 0xbff4ff,
    opacity: 1,
    nearFade: 2,
    sparkle: true,
    seed: 10,
  });
  scene.add(nearSnow, farSnow, sparkle);

  // --- Globe (holds the Clockwork Workshop) --------------------------------
  const globe = new SnowGlobe({
    anchor: FROZEN_GLOBE,
    style: 'ice',
    env: pano,
    fallback: new THREE.Color(1.0, 0.6, 0.25),
    lightDir: new THREE.Vector3(0.2, 0.5, -1),
    lightColor: new THREE.Color(0.6, 1.4, 1.1),
    tint: new THREE.Color(0.72, 0.92, 1.0),
  });
  uObj(globe.material, 'uLight2Dir', THREE.Vector3).set(0.6, 0.3, 0.7).normalize();
  uObj(globe.material, 'uLight2Color', THREE.Color).set(0.7, 0.8, 1.6);
  uni(globe.material, 'uEnvIntensity').value = 1.3;
  scene.add(globe.group);

  let params: WorldParams = { ...DEFAULT_WORLD_PARAMS };
  const applyParams = (): void => {
    fog.far = fogLength / Math.max(0.05, params.fog);
    key.intensity = 1.3 * params.sun;
    hemi.intensity = 1.0 * params.ambient;
    scene.environmentIntensity = 0.8 * params.ambient;
    uni(sky.material, 'uAurora').value = 1.6 * Math.max(0.2, params.ambient);
    glowMat.color.setRGB(0.8 * params.local, 2.6 * params.local, 3.4 * params.local);
    nearSnow.setDensity(params.particles);
    farSnow.setDensity(params.particles);
    sparkle.setDensity(params.particles);
  };
  applyParams();

  const m = new THREE.Matrix4();
  return {
    id: 'frozen',
    scene,
    entry: { origin: new THREE.Vector3(0, 230, 0), radius: 300, yaw: 0 },
    globe,
    near: 0.15,
    far: 14000,
    exposure: 1.0,
    fogLength,
    shadowsDirty: true,
    update(t: number) {
      uni(sky.material, 'uTime').value = t;
      nearSnow.setTime(t);
      farSnow.setTime(t);
      sparkle.setTime(t);
      uni(ringLights.material, 'uTime').value = t;
      uni(ringLights.material, 'uGain').value = params.local;
      uni(wisps.material, 'uTime').value = t;
      uni(wisps.material, 'uGain').value = params.local * 0.6;
      wispBase.forEach((p, i) => {
        m.makeTranslation(p.x + Math.sin(t * 0.21 + i) * 3, p.y + Math.sin(t * 0.5 + i * 1.7) * 1.5, p.z + Math.cos(t * 0.17 + i) * 3);
        wisps.mesh.setMatrixAt(i, m);
      });
      wisps.mesh.instanceMatrix.needsUpdate = true;
      palaceMat.emissiveIntensity = 0.55 + Math.sin(t * 0.7) * 0.08;
      crystalMat.emissiveIntensity = (0.9 + Math.sin(t * 1.3) * 0.25) * params.local;
      globeLight.intensity = 30 * params.local;
      palaceLight.intensity = 400 * params.local;
      details.update(t, params.local);
    },
    setParams(p: WorldParams) {
      params = { ...p };
      applyParams();
    },
    dispose() {
      disposeTree(scene);
      env.dispose();
    },
  };
}
