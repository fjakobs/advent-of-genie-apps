import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { uni, uObj } from '../engine/uniforms';
import { createSky, createSmoke, createSnow, createWorldFog } from '../engine/atmosphere';
import { fbm2, mulberry32, smoothstep } from '../engine/noise';
import { SnowGlobe } from '../engine/portals/SnowGlobe';
import { panorama, snowBump, stoneTextures, woodTextures } from '../engine/textures';
import { DEFAULT_WORLD_PARAMS, type World, type WorldFactoryContext, type WorldParams } from '../engine/types';
import { boxUV, disposeTree, garland, merge, terrain, tint, twinkleBulbs } from './shared';
import { createAlpineDetails, STALLS } from './alpine/details';
import { addDoorTrim, addLogWalls, addRoofTrim, addWindowTrim, buildHouseKit, createHouseKit, LOG_FACE, shutterColor } from './alpine/houseKit';
import { CHURCH, HOUSES, POND, coarseRiverSink, groundHeight } from './alpine/layout';
import { createChristmasTree } from './alpine/christmasTree';
import { createForest } from './alpine/forest';
import { createAlpineRiver } from './alpine/river';

/** Alpine Village: a snowy mountain village at night, lit by windows and a market. */

export const ALPINE_GLOBE = { center: new THREE.Vector3(6, 1.42, -2), radius: 0.3, yaw: 0.35 };

function windowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 40, 4, 32, 36, 44);
    g.addColorStop(0, '#fff1c8');
    g.addColorStop(0.6, '#ffb35c');
    g.addColorStop(1, '#a8471c');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    ctx.fillStyle = '#2a160b';
    ctx.fillRect(0, 0, 64, 5);
    ctx.fillRect(0, 59, 64, 5);
    ctx.fillRect(0, 0, 5, 64);
    ctx.fillRect(59, 0, 5, 64);
    ctx.fillRect(30, 0, 4, 64);
    ctx.fillRect(0, 30, 64, 4);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function stripeTexture(a: string, b: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 16;
  const ctx = c.getContext('2d');
  if (ctx) {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? a : b;
      ctx.fillRect(i * 16, 0, 16, 16);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

function prism(w: number, h: number, d: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.lineTo(-w / 2, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return g;
}

export function createAlpineVillage(ctx: WorldFactoryContext): World {
  const scene = new THREE.Scene();
  const fogLength = 1700;
  const fog = createWorldFog(0x26345a, fogLength);
  scene.fog = fog;

  const pano = panorama({
    key: 'alpine',
    zenith: '#050b1d',
    horizon: '#34466e',
    ground: '#c9d4e6',
    stars: true,
    glow: [
      { hex: 0xaabeff, alpha: 0.9, azimuth: 3.7, elevation: 0.7, size: 40 },
      { hex: 0xffaa5a, alpha: 0.7, azimuth: 0.5, elevation: -0.05, size: 140 },
    ],
  });
  const env = ctx.pmrem.fromEquirectangular(pano).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.45;

  const moonDir = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();
  const sky = createSky({
    zenith: 0x040a1c,
    horizon: 0x2a3a62,
    ground: 0x141c30,
    glowColor: 0x9fb6ff,
    glowDir: moonDir,
    glowPower: 10,
    stars: 1.2,
    aurora: 0.15,
  });
  scene.add(sky);
  // The moon itself.
  const moon = new THREE.Mesh(
    new THREE.SphereGeometry(60, 24, 16),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 2.5, 2.9), fog: false }),
  );
  moon.position.copy(moonDir).multiplyScalar(6000);
  scene.add(moon);

  const hemi = new THREE.HemisphereLight(0x5068a8, 0x1a1f30, 0.9);
  scene.add(hemi);
  const moonLight = new THREE.DirectionalLight(0xaec0ff, 1.1);
  moonLight.position.copy(moonDir).multiplyScalar(300);
  moonLight.castShadow = true;
  moonLight.shadow.mapSize.set(2048, 2048);
  const sc = moonLight.shadow.camera;
  sc.left = -140;
  sc.right = 140;
  sc.top = 140;
  sc.bottom = -140;
  sc.near = 10;
  sc.far = 800;
  moonLight.shadow.bias = -0.0006;
  moonLight.shadow.normalBias = 0.04;
  scene.add(moonLight);
  scene.add(moonLight.target);

  // --- Terrain ------------------------------------------------------------
  const snowCol = new THREE.Color(0xdfe7f4);
  const rockCol = new THREE.Color(0x3b404d);
  const pathCol = new THREE.Color(0xbfc4cf);
  const terrGeo = terrain({
    size: 12000,
    segments: 320,
    // Sunk slightly under the fine village ground so the coarse mesh never pokes through it.
    height: (x, z) =>
      groundHeight(x, z) -
      0.7 * (1 - smoothstep(196, 218, Math.hypot(x, z))) -
      coarseRiverSink(x, z) -
      2 * (1 - smoothstep(POND.r + 4, POND.r + 10, Math.hypot(x - POND.x, z - POND.z))),
    color: (x, y, z, slope) => {
      const c = snowCol.clone();
      const r = Math.hypot(x, z);
      if (r < 40) c.lerp(pathCol, 0.35 * (1 - r / 40));
      const rock = smoothstep(0.32, 0.55, slope + (fbm2(x * 0.01, z * 0.01, 3, 4) - 0.5) * 0.2);
      c.lerp(rockCol, rock * smoothstep(60, 300, y + 200));
      return c;
    },
  });
  const snowB = snowBump().clone();
  snowB.repeat.set(900, 900);
  const terrMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0,
    bumpMap: snowB,
    bumpScale: 0.4,
  });
  const ground = new THREE.Mesh(terrGeo, terrMat);
  ground.receiveShadow = true;
  scene.add(ground);

  // --- Forest -------------------------------------------------------------
  const pineMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  scene.add(createForest(pineMat));

  // --- Houses -------------------------------------------------------------
  const rnd = mulberry32(404);
  const wallParts: THREE.BufferGeometry[] = [];
  const roofParts: THREE.BufferGeometry[] = [];
  const fasciaParts: THREE.BufferGeometry[] = [];
  const stoneParts: THREE.BufferGeometry[] = [];
  const windowParts: THREE.BufferGeometry[] = [];
  const doorParts: THREE.BufferGeometry[] = [];
  const chimneys: THREE.Vector3[] = [];
  const m = new THREE.Matrix4();

  const kit = createHouseKit();
  const addHouse = (x: number, z: number, yaw: number, w: number, d: number, h: number, floors: number): void => {
    const y = groundHeight(x, z);
    // Houses near the square get log walls, framed windows and roof trim.
    const near = Math.hypot(x, z) < 85;
    const houseM = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    const face = near ? LOG_FACE : 0.02;
    const shutters = shutterColor(kit);
    const place = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      m.makeRotationY(yaw).setPosition(x, y, z);
      return g.applyMatrix4(m);
    };
    const base = new THREE.BoxGeometry(w + 0.2, 0.9, d + 0.2);
    base.translate(0, 0.25, 0);
    stoneParts.push(boxUV(place(base), 0.4));
    const walls = new THREE.BoxGeometry(w, h, d);
    walls.translate(0, h / 2 + 0.7, 0);
    wallParts.push(boxUV(place(tint(walls, new THREE.Color().setHSL(0.07, 0.35, 0.5 + rnd() * 0.25))), 0.6));
    if (near) addLogWalls(kit, houseM, yaw, w, d, h, 0.7);
    const roofH = w * (0.42 + rnd() * 0.18);
    const fascia = prism(w + 1.2, roofH + 0.25, d + 1.2);
    fascia.translate(0, h + 0.55, 0);
    fasciaParts.push(place(fascia));
    const roof = prism(w + 1.35, roofH + 0.45, d + 1.0);
    roof.translate(0, h + 0.72, 0);
    roofParts.push(place(roof));
    if (near) addRoofTrim(kit, houseM, w + 1.35, roofH + 0.45, d + 1.0, h + 0.72);
    // Chimney
    const cx = (rnd() - 0.5) * w * 0.4;
    const cz = (rnd() - 0.5) * d * 0.5;
    const ch = new THREE.BoxGeometry(0.8, roofH + 1.6, 0.8);
    ch.translate(cx, h + 0.7 + (roofH + 1.6) / 2, cz);
    stoneParts.push(boxUV(place(ch), 0.4));
    const top = new THREE.Vector3(cx, h + 0.7 + roofH + 1.7, cz).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    chimneys.push(top.add(new THREE.Vector3(x, y, z)));
    // Windows on all four sides
    for (let f = 0; f < floors; f++) {
      const wy = 0.7 + h * ((f + 0.55) / floors);
      const nSide = Math.max(1, Math.round(d / 3));
      for (let i = 0; i < nSide; i++) {
        const zz = -d / 2 + (d * (i + 0.5)) / nSide;
        for (const side of [-1, 1]) {
          if (rnd() < 0.18) continue;
          const win = new THREE.PlaneGeometry(1.0, 1.25);
          win.rotateY((side * Math.PI) / 2);
          win.translate(side * (w / 2 + face), wy, zz);
          windowParts.push(place(tint(win, new THREE.Color().setScalar(0.6 + rnd() * 0.8))));
          if (near) addWindowTrim(kit, houseM, side * (w / 2 + face), wy, zz, (side * Math.PI) / 2, shutters);
        }
      }
      const nFront = Math.max(1, Math.round(w / 3));
      for (let i = 0; i < nFront; i++) {
        const xx = -w / 2 + (w * (i + 0.5)) / nFront;
        for (const side of [-1, 1]) {
          if (f === 0 && side === 1 && i === Math.floor(nFront / 2)) continue;
          if (rnd() < 0.18) continue;
          const win = new THREE.PlaneGeometry(1.0, 1.25);
          if (side === -1) win.rotateY(Math.PI);
          win.translate(xx, wy, side * (d / 2 + face));
          windowParts.push(place(tint(win, new THREE.Color().setScalar(0.6 + rnd() * 0.8))));
          if (near) addWindowTrim(kit, houseM, xx, wy, side * (d / 2 + face), side === 1 ? 0 : Math.PI, shutters);
        }
      }
    }
    const door = new THREE.BoxGeometry(1.2, 2.1, 0.2);
    door.translate(0, 1.75, d / 2 + (near ? LOG_FACE - 0.05 : 0.05));
    doorParts.push(place(door));
    if (near) addDoorTrim(kit, houseM, d / 2 + LOG_FACE - 0.04, 0);
    // gable window glow on front
    const gw = new THREE.CircleGeometry(0.45, 16);
    gw.translate(0, h + 0.7 + roofH * 0.42, d / 2 + 0.62);
    windowParts.push(place(tint(gw, new THREE.Color().setScalar(1.2))));
  };

  // Chalets, barns and cabins along the winding lanes (see alpine/layout).
  for (const h of HOUSES) addHouse(h.x, h.z, h.yaw, h.w, h.d, h.h, h.floors);

  // Church with steeple up the lane.
  {
    const cx = CHURCH.x;
    const cz = CHURCH.z;
    const y = groundHeight(cx, cz);
    const yaw = CHURCH.yaw;
    const place = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.applyMatrix4(new THREE.Matrix4().makeRotationY(yaw).setPosition(cx, y, cz));
    const nave = new THREE.BoxGeometry(10, 9, 20);
    nave.translate(0, 4.5, 0);
    stoneParts.push(boxUV(place(nave), 0.4));
    const roof = prism(11.5, 6, 21);
    roof.translate(0, 9, 0);
    roofParts.push(place(roof));
    const tower = new THREE.BoxGeometry(5, 22, 5);
    tower.translate(0, 11, -11);
    stoneParts.push(boxUV(place(tower), 0.4));
    const spire = new THREE.ConeGeometry(3.9, 14, 4);
    spire.rotateY(Math.PI / 4);
    spire.translate(0, 29, -11);
    fasciaParts.push(place(spire));
    for (let i = 0; i < 4; i++) {
      const win = new THREE.PlaneGeometry(1.6, 4.2);
      win.rotateY(Math.PI / 2);
      win.translate(5.03, 4.5, -6 + i * 4);
      windowParts.push(place(tint(win, new THREE.Color(1.4, 1.1, 0.9))));
      const win2 = new THREE.PlaneGeometry(1.6, 4.2);
      win2.rotateY(-Math.PI / 2);
      win2.translate(-5.03, 4.5, -6 + i * 4);
      windowParts.push(place(tint(win2, new THREE.Color(1.4, 1.1, 0.9))));
    }
    const clock = new THREE.CircleGeometry(1.4, 24);
    clock.translate(0, 17, -8.47);
    windowParts.push(place(tint(clock, new THREE.Color(1.8, 1.6, 1.2))));
  }

  const wood = woodTextures({ base: 0x7a4a2a, dark: 0x2b170b, planks: 6, seed: 3, weathered: true });
  const wallMat = new THREE.MeshStandardMaterial({
    map: wood.map,
    bumpMap: wood.bump,
    bumpScale: 1.6,
    vertexColors: true,
    roughness: 0.85,
  });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xf1f5fc, roughness: 0.7, bumpMap: snowB, bumpScale: 0.3 });
  const fasciaMat = new THREE.MeshStandardMaterial({ color: 0x3a2214, roughness: 0.8 });
  const stone = stoneTextures(5);
  const stoneMat = new THREE.MeshStandardMaterial({ map: stone.map, bumpMap: stone.bump, bumpScale: 2, roughness: 0.9 });
  const winMat = new THREE.MeshBasicMaterial({ map: windowTexture(), vertexColors: true, color: new THREE.Color(2.6, 1.9, 1.3) });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x4a2412, roughness: 0.6 });

  const addMerged = (parts: THREE.BufferGeometry[], mat: THREE.Material, shadow = true): THREE.Mesh => {
    const mesh = new THREE.Mesh(merge(parts), mat);
    mesh.castShadow = shadow;
    mesh.receiveShadow = shadow;
    scene.add(mesh);
    return mesh;
  };
  addMerged(wallParts, wallMat);
  addMerged(roofParts, roofMat);
  addMerged(fasciaParts, fasciaMat);
  addMerged(stoneParts, stoneMat);
  const windows = addMerged(windowParts, winMat, false);
  addMerged(doorParts, doorMat);
  const logWood = woodTextures({ base: 0x80502c, dark: 0x2b170b, planks: 3, seed: 61, weathered: true });
  const logMap = logWood.map.clone();
  logMap.repeat.set(0.5, 2.5);
  const logBump = logWood.bump.clone();
  logBump.repeat.set(0.5, 2.5);
  const trimWood = woodTextures({ base: 0x7a4a2a, dark: 0x2b170b, planks: 4, seed: 62 });
  scene.add(
    buildHouseKit(kit, {
      log: new THREE.MeshStandardMaterial({ map: logMap, bumpMap: logBump, bumpScale: 2.5, roughness: 0.85 }),
      trim: new THREE.MeshStandardMaterial({ vertexColors: true, bumpMap: trimWood.bump, bumpScale: 1.5, roughness: 0.75 }),
      snow: roofMat,
    }),
  );

  // --- Market square -----------------------------------------------------
  const stallWood = woodTextures({ base: 0x8a5a33, dark: 0x3a1f0e, planks: 4, seed: 18 });
  const stallMat = new THREE.MeshStandardMaterial({ map: stallWood.map, bumpMap: stallWood.bump, bumpScale: 3, roughness: 0.7 });
  const canopyRed = new THREE.MeshStandardMaterial({ map: stripeTexture('#b3121f', '#f4efe6'), roughness: 0.75, side: THREE.DoubleSide });
  const canopyGreen = new THREE.MeshStandardMaterial({ map: stripeTexture('#0f5a33', '#f4efe6'), roughness: 0.75, side: THREE.DoubleSide });
  const bulbPts: THREE.Vector3[] = [];
  const canopies = [canopyRed, canopyGreen, canopyGreen, canopyRed, canopyRed, canopyRed];
  const stallDefs = STALLS.map((st, i) => ({ ...st, canopy: canopies[i] ?? canopyRed }));

  for (const st of stallDefs) {
    const g = new THREE.Group();
    g.position.set(st.x, groundHeight(st.x, st.z), st.z);
    g.rotation.y = st.yaw;
    const counter = new THREE.Mesh(boxUV(new RoundedBoxGeometry(3.2, 1.0, 1.1, 2, 0.035), 0.8), stallMat);
    counter.position.set(0, 0.5, 0.15);
    counter.castShadow = counter.receiveShadow = true;
    g.add(counter);
    const back = new THREE.Mesh(boxUV(new RoundedBoxGeometry(3.2, 2.4, 0.12, 2, 0.025), 0.8), stallMat);
    back.position.set(0, 1.2, -0.9);
    back.castShadow = true;
    g.add(back);
    for (const px of [-1.55, 1.55]) {
      for (const pz of [0.65, -0.9]) {
        const post = new THREE.Mesh(boxUV(new RoundedBoxGeometry(0.12, 2.6, 0.12, 2, 0.025), 0.8), stallMat);
        post.position.set(px, 1.3, pz);
        g.add(post);
      }
    }
    const canopy = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.0, 1, 1), st.canopy);
    canopy.rotation.x = -Math.PI / 2 + 0.35;
    canopy.position.set(0, 2.75, -0.1);
    canopy.castShadow = true;
    g.add(canopy);
    const snowCap = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 2.0), roofMat);
    snowCap.rotation.x = 0.35;
    snowCap.position.set(0, 2.8, -0.1);
    g.add(snowCap);
    g.updateMatrixWorld(true);
    // string lights along the canopy front edge
    const a = new THREE.Vector3(-1.7, 2.45, 0.85).applyMatrix4(g.matrixWorld);
    const b = new THREE.Vector3(1.7, 2.45, 0.85).applyMatrix4(g.matrixWorld);
    bulbPts.push(...garland(a, b, 0.25, 14));
    scene.add(g);
    const warm = new THREE.PointLight(0xffb060, 6, 9, 1.8);
    warm.position.copy(new THREE.Vector3(0, 2.1, 0.6).applyMatrix4(g.matrixWorld));
    scene.add(warm);
  }
  // goods on the globe stall (gingerbread, candles) for scale
  const goodsMat = new THREE.MeshStandardMaterial({ color: 0x9a5a2a, roughness: 0.6 });
  for (let i = 0; i < 6; i++) {
    const cookie = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.025, 16), goodsMat);
    const lp = new THREE.Vector3(-1.2 + i * 0.18, 1.013, 0.35 + (i % 2) * 0.12);
    cookie.position.copy(lp.applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.35).add(new THREE.Vector3(6, 0, -2.6)));
    scene.add(cookie);
  }

  // Great Christmas tree.
  const treePos = new THREE.Vector3(-9, groundHeight(-9, 8), 8);
  const bigTree = createChristmasTree(treePos, roofMat);
  scene.add(bigTree.group);
  const treeLight = new THREE.PointLight(0xffc070, 30, 30, 1.6);
  treeLight.position.copy(treePos).add(new THREE.Vector3(0, 8, 0));
  scene.add(treeLight);

  const bulbs = twinkleBulbs(bulbPts, 0.06, 9);
  scene.add(bulbs.mesh);

  // Props, lanterns, fences, drifts, icicles and garlands.
  const details = createAlpineDetails({ snow: roofMat, stone: stoneMat, wood: stallMat });
  scene.add(details.group);
  const river = createAlpineRiver({ wood: stallMat, snow: roofMat, stone: stoneMat, steel: new THREE.MeshStandardMaterial({ color: 0x3a3d44, metalness: 0.8, roughness: 0.4 }) });
  scene.add(river.group);

  // --- Atmosphere -----------------------------------------------------------
  const nearSnow = createSnow({
    count: 7000,
    box: new THREE.Vector3(40, 24, 40),
    followCamera: true,
    fall: 1.1,
    size: 0.035,
    sway: 0.6,
    nearFade: 0.4,
    seed: 3,
  });
  const farSnow = createSnow({
    count: 22000,
    box: new THREE.Vector3(420, 220, 420),
    center: new THREE.Vector3(0, 100, 0),
    fall: 2.2,
    size: 0.28,
    sway: 2,
    opacity: 0.8,
    nearFade: 6,
    seed: 5,
  });
  scene.add(nearSnow, farSnow);
  const smoke = createSmoke({
    emitters: chimneys,
    perEmitter: 14,
    rise: 1.1,
    life: 9,
    size: 1.8,
    spread: 2.4,
    color: 0x8792ad,
    opacity: 0.22,
  });
  scene.add(smoke);

  // --- Globe (holds the Frozen Kingdom) -----------------------------------
  const globe = new SnowGlobe({
    anchor: ALPINE_GLOBE,
    style: 'wood',
    env: pano,
    fallback: new THREE.Color(0.3, 0.55, 0.9),
    lightDir: moonDir,
    lightColor: new THREE.Color(0.8, 0.88, 1.2),
    tint: new THREE.Color(0.78, 0.88, 1.0),
  });
  uObj(globe.material, 'uLight2Dir', THREE.Vector3).set(-0.3, 0.4, 0.9).normalize();
  uObj(globe.material, 'uLight2Color', THREE.Color).set(1.6, 1.0, 0.5);
  globe.group.traverse((o) => {
    if (o instanceof THREE.Mesh && o !== globe.sphere) o.castShadow = true;
  });
  scene.add(globe.group);
  const globeKey = new THREE.PointLight(0xffc890, 2.5, 4, 2);
  globeKey.position.set(6.6, 2.4, -1.2);
  scene.add(globeKey);

  let params: WorldParams = { ...DEFAULT_WORLD_PARAMS };
  const applyParams = (): void => {
    fog.far = fogLength / Math.max(0.05, params.fog);
    moonLight.intensity = 1.1 * params.sun;
    hemi.intensity = 0.9 * params.ambient;
    scene.environmentIntensity = 0.45 * params.ambient;
    winMat.color.setRGB(2.6 * params.local, 1.9 * params.local, 1.3 * params.local);
    nearSnow.setDensity(params.particles);
    farSnow.setDensity(params.particles);
    smoke.setDensity(params.particles);
  };
  applyParams();

  const world: World = {
    id: 'alpine',
    scene,
    entry: { origin: new THREE.Vector3(0, 180, 0), radius: 240, yaw: 0 },
    globe,
    near: 0.15,
    far: 14000,
    exposure: 1.15,
    fogLength,
    shadowsDirty: true,
    update(t: number) {
      uni(sky.material, 'uTime').value = t;
      nearSnow.setTime(t);
      farSnow.setTime(t);
      smoke.setTime(t);
      uni(bulbs.material, 'uTime').value = t;
      uni(bulbs.material, 'uGain').value = params.local;
      bigTree.update(t, params.local);
      treeLight.intensity = (28 + Math.sin(t * 2.3) * 4) * params.local;
      details.update(t, params.local);
      river.update(t, params.local);
      globeKey.intensity = 2.5 * params.local;
      windows.visible = true;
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
  return world;
}
