import * as THREE from 'three';
import { uni, uObj } from '../engine/uniforms';
import { createSky, createSnow, createWorldFog } from '../engine/atmosphere';
import { mulberry32 } from '../engine/noise';
import { SnowGlobe } from '../engine/portals/SnowGlobe';
import { brassRoughness, panorama, stoneTextures, woodTextures } from '../engine/textures';
import { DEFAULT_WORLD_PARAMS, type World, type WorldFactoryContext, type WorldParams } from '../engine/types';
import { createWorkshopDetails, RUG_RED, rugTexture } from './workshop/details';
import { createChristmasTree } from './alpine/christmasTree';
import { disposeTree, garland, instance, merge, twinkleBulbs } from './shared';
import { createWallRelief } from './workshop/walls';

/** Clockwork Workshop: Santa's toymaker's room of brass gears, fire and toys. */

export const WORKSHOP_GLOBE = { center: new THREE.Vector3(1.2, 1.376, -1.0), radius: 0.3, yaw: -0.25 };
const ROOM = { hx: 12, hz: 10, h: 7.5 };
const BENCH_TOP = 0.95;

function gearGeometry(teeth: number, radius: number, depth: number, holeR: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  const ri = radius * (1 - 1.6 / teeth - 0.04);
  for (let i = 0; i <= teeth * 4; i++) {
    const a = (i / (teeth * 4)) * Math.PI * 2;
    const r = i % 4 === 1 || i % 4 === 2 ? radius : ri;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const hole = new THREE.Path();
  hole.absarc(0, 0, holeR, 0, Math.PI * 2, true);
  s.holes.push(hole);
  // spokes as cut-outs
  const spokes = teeth > 18 ? 5 : 0;
  for (let k = 0; k < spokes; k++) {
    const a0 = (k / spokes) * Math.PI * 2 + 0.2;
    const a1 = a0 + (Math.PI * 2) / spokes - 0.4;
    const p = new THREE.Path();
    p.absarc(0, 0, ri * 0.78, a0, a1, false);
    p.absarc(0, 0, holeR * 1.9, a1, a0, true);
    s.holes.push(p);
  }
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelSize: depth * 0.15, bevelThickness: depth * 0.15, curveSegments: 6 });
}

function windowScene(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 320;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createLinearGradient(0, 0, 0, 320);
    g.addColorStop(0, '#071330');
    g.addColorStop(0.65, '#2a4a7c');
    g.addColorStop(1, '#c9d8ee');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 320);
    const rnd = mulberry32(2);
    for (let i = 0; i < 90; i++) {
      ctx.fillStyle = `rgba(255,255,255,${0.4 + rnd() * 0.6})`;
      ctx.fillRect(rnd() * 256, rnd() * 170, 1.5, 1.5);
    }
    ctx.fillStyle = '#dfe8f6';
    ctx.beginPath();
    ctx.moveTo(0, 250);
    ctx.quadraticCurveTo(80, 200, 140, 240);
    ctx.quadraticCurveTo(200, 270, 256, 230);
    ctx.lineTo(256, 320);
    ctx.lineTo(0, 320);
    ctx.fill();
    ctx.fillStyle = '#16301f';
    for (let i = 0; i < 9; i++) {
      const x = 10 + i * 30 + rnd() * 10;
      const y = 245 + rnd() * 18;
      ctx.beginPath();
      ctx.moveTo(x, y - 40 - rnd() * 20);
      ctx.lineTo(x - 12, y);
      ctx.lineTo(x + 12, y);
      ctx.fill();
    }
    // frame mullions
    ctx.fillStyle = '#2b170b';
    ctx.fillRect(0, 0, 256, 10);
    ctx.fillRect(0, 310, 256, 10);
    ctx.fillRect(0, 0, 10, 320);
    ctx.fillRect(246, 0, 10, 320);
    ctx.fillRect(123, 0, 10, 320);
    ctx.fillRect(0, 155, 256, 10);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createClockworkWorkshop(ctx: WorldFactoryContext): World {
  const scene = new THREE.Scene();
  const fogLength = 70;
  const fog = createWorldFog(0x1e140d, fogLength);
  scene.fog = fog;

  const pano = panorama({
    key: 'workshop',
    zenith: '#2a1a10',
    horizon: '#6b4024',
    ground: '#2a160b',
    glow: [
      { hex: 0xff963c, alpha: 0.95, azimuth: 3.3, elevation: 0.0, size: 150 },
      { hex: 0xffdca0, alpha: 0.8, azimuth: 1.6, elevation: 0.9, size: 90 },
      { hex: 0x6e96e6, alpha: 0.6, azimuth: 4.7, elevation: 0.2, size: 70 },
    ],
  });
  const env = ctx.pmrem.fromEquirectangular(pano).texture;
  scene.environment = env;
  scene.environmentIntensity = 0.7;

  // Night sky outside (seen only from inside other globes looking through the room).
  const sky = createSky({
    zenith: 0x060b1c,
    horizon: 0x1c2846,
    ground: 0x0c0a0a,
    glowColor: 0xffb070,
    glowDir: new THREE.Vector3(0, -0.2, 1),
    glowPower: 2,
    stars: 1,
  });
  scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xffcf9a, 0x2a1408, 0.55);
  scene.add(hemi);

  // --- Room shell (inward-facing, so the room reads open from outside the globe)
  const floorWood = woodTextures({ base: 0x6a3e22, dark: 0x24110a, planks: 8, seed: 44 });
  floorWood.map.repeat.set(4, 1.6);
  floorWood.bump.repeat.set(4, 1.6);
  floorWood.map.rotation = Math.PI / 2;
  const floorMat = new THREE.MeshStandardMaterial({ map: floorWood.map, bumpMap: floorWood.bump, bumpScale: 0.8, roughness: 0.55 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.hx * 2, ROOM.hz * 2), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  // Rug
  const rug = new THREE.Mesh(
    new THREE.CircleGeometry(3.2, 48),
    new THREE.MeshStandardMaterial({ map: rugTexture(RUG_RED, true), roughness: 0.95 }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(-4.5, 0.01, 3.5);
  rug.receiveShadow = true;
  scene.add(rug);

  const stone = stoneTextures(12);
  stone.map.repeat.set(3, 0.9);
  stone.bump.repeat.set(3, 0.9);
  const stoneMat = new THREE.MeshStandardMaterial({ map: stone.map, bumpMap: stone.bump, bumpScale: 1, roughness: 0.9, color: 0xd8b8a0 });
  const panelWood = woodTextures({ base: 0x5a2f18, dark: 0x1e0d06, planks: 10, seed: 7 });
  panelWood.map.repeat.set(2, 1);
  const panelMat = new THREE.MeshStandardMaterial({ map: panelWood.map, bumpMap: panelWood.bump, roughness: 0.6 });
  const mortarMat = new THREE.MeshStandardMaterial({ color: 0x2e221c, roughness: 1 });
  const walls: [THREE.Vector3, number, number][] = [
    [new THREE.Vector3(0, 0, -ROOM.hz), 0, ROOM.hx * 2],
    [new THREE.Vector3(0, 0, ROOM.hz), Math.PI, ROOM.hx * 2],
    [new THREE.Vector3(-ROOM.hx, 0, 0), Math.PI / 2, ROOM.hz * 2],
    [new THREE.Vector3(ROOM.hx, 0, 0), -Math.PI / 2, ROOM.hz * 2],
  ];
  for (const [p, yaw, w] of walls) {
    const lower = new THREE.Mesh(new THREE.PlaneGeometry(w, 2.6), panelMat);
    // Set back behind the panelling and stones so their faces never fight it for depth.
    const back = p.clone().normalize().multiplyScalar(0.05);
    lower.position.set(p.x + back.x, 1.3, p.z + back.z);
    lower.rotation.y = yaw;
    lower.receiveShadow = true;
    scene.add(lower);
    const upper = new THREE.Mesh(new THREE.PlaneGeometry(w, ROOM.h - 2.6), mortarMat);
    upper.position.set(p.x + back.x, 2.6 + (ROOM.h - 2.6) / 2, p.z + back.z);
    upper.rotation.y = yaw;
    upper.receiveShadow = true;
    scene.add(upper);
  }
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.hx * 2, ROOM.hz * 2), panelMat);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM.h;
  scene.add(ceiling);
  const beamMat = new THREE.MeshStandardMaterial({ map: panelWood.map, roughness: 0.7, color: 0x8a6a50 });
  const beamParts: THREE.BufferGeometry[] = [];
  for (let i = -4; i <= 4; i++) {
    const b = new THREE.BoxGeometry(0.4, 0.5, ROOM.hz * 2);
    b.translate(i * 2.7, ROOM.h - 0.25, 0);
    beamParts.push(b);
  }
  // Knee braces under each beam end.
  for (let i = -4; i <= 4; i++) {
    for (const z of [-ROOM.hz, ROOM.hz]) {
      const k = new THREE.BoxGeometry(0.22, 0.22, 1.5);
      k.rotateX(Math.sign(z) * -0.75);
      k.translate(i * 2.7, ROOM.h - 0.95, z - Math.sign(z) * 0.5);
      beamParts.push(k);
    }
  }
  const beams = new THREE.Mesh(merge(beamParts), beamMat);
  beams.castShadow = true;
  scene.add(beams);

  // Window with the snowy night outside.
  const winTex = windowScene();
  const winMat = new THREE.MeshBasicMaterial({ map: winTex, color: new THREE.Color(1.3, 1.3, 1.5) });
  for (const x of [-6.5, 6.5]) {
    const w = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.0), winMat);
    w.position.set(x, 3.9, -ROOM.hz + 0.02);
    scene.add(w);
  }
  scene.add(
    createWallRelief({
      room: ROOM,
      wood: panelMat,
      stone: stoneMat,
      windows: [-6.5, 6.5].map((x) => ({ x, y: 3.9, w: 2.4, h: 3.0 })),
      clear: [
        { wall: 2, u0: 1.5 - 2.3, u1: 1.5 + 2.3, v0: 0, v1: ROOM.h },
        { wall: 2, u0: -5.9, u1: -2.1, v0: 0, v1: 3.4 },
      ],
    }),
  );
  const moonFill = new THREE.PointLight(0x7f9fff, 8, 10, 1.6);
  moonFill.position.set(6.5, 3.8, -ROOM.hz + 1.5);
  scene.add(moonFill);

  // --- Fireplace ------------------------------------------------------------
  const fpX = -ROOM.hx + 0.9;
  const fpZ = -1.5;
  const fpParts: THREE.BufferGeometry[] = [];
  const addBox = (arr: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number): void => {
    const b = new THREE.BoxGeometry(w, h, d);
    b.translate(x, y, z);
    arr.push(b);
  };
  addBox(fpParts, 1.6, 2.6, 0.7, fpX, 1.3, fpZ - 1.55);
  addBox(fpParts, 1.6, 2.6, 0.7, fpX, 1.3, fpZ + 1.55);
  addBox(fpParts, 1.7, 1.0, 3.9, fpX, 2.9, fpZ);
  addBox(fpParts, 1.2, ROOM.h - 3.4, 2.6, fpX - 0.2, 3.4 + (ROOM.h - 3.4) / 2, fpZ);
  addBox(fpParts, 2.0, 0.2, 4.4, fpX + 0.1, 3.45, fpZ);
  const fireplace = new THREE.Mesh(merge(fpParts), stoneMat);
  fireplace.castShadow = true;
  fireplace.receiveShadow = true;
  scene.add(fireplace);
  const hearthBack = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ color: 0x0a0604 }));
  hearthBack.position.set(fpX - 0.3, 1.2, fpZ);
  hearthBack.rotation.y = Math.PI / 2;
  scene.add(hearthBack);
  const flameMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 2.4, 0.6), transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  const flames: THREE.Mesh[] = [];
  for (let i = 0; i < 7; i++) {
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.9, 8, 1, true), flameMat);
    f.position.set(fpX + 0.1, 0.55, fpZ - 0.75 + i * 0.25);
    scene.add(f);
    flames.push(f);
  }
  const logMat = new THREE.MeshStandardMaterial({ color: 0x2a140a, roughness: 0.9, emissive: 0x401000 });
  for (let i = 0; i < 3; i++) {
    const log = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.8, 8), logMat);
    log.rotation.x = Math.PI / 2;
    log.rotation.z = (i - 1) * 0.25;
    log.position.set(fpX + 0.1, 0.18 + (i === 1 ? 0.18 : 0), fpZ);
    scene.add(log);
  }
  const fireLight = new THREE.PointLight(0xff7a2a, 60, 22, 1.5);
  fireLight.position.set(fpX + 1.2, 1.0, fpZ);
  scene.add(fireLight);
  const embers = createSnow({
    count: 400,
    box: new THREE.Vector3(0.9, 3, 2.0),
    center: new THREE.Vector3(fpX + 0.1, 1.6, fpZ),
    fall: -0.6,
    size: 0.025,
    sway: 0.15,
    color: 0xff9040,
    nearFade: 0.1,
    sparkle: true,
    seed: 70,
  });
  scene.add(embers);

  // --- Workbench ----------------------------------------------------------
  const benchWood = woodTextures({ base: 0x8a5530, dark: 0x2b150a, planks: 5, seed: 90 });
  const benchMat = new THREE.MeshStandardMaterial({ map: benchWood.map, bumpMap: benchWood.bump, bumpScale: 0.5, roughness: 0.5 });
  const bench = new THREE.Group();
  bench.position.set(WORKSHOP_GLOBE.center.x - 0.2, 0, WORKSHOP_GLOBE.center.z - 0.1);
  bench.rotation.y = -0.25;
  const top = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.12, 1.3), benchMat);
  top.position.y = BENCH_TOP - 0.06;
  top.castShadow = top.receiveShadow = true;
  bench.add(top);
  for (const lx of [-1.45, 1.45]) {
    for (const lz of [-0.5, 0.5]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, BENCH_TOP - 0.12, 0.12), benchMat);
      leg.position.set(lx, (BENCH_TOP - 0.12) / 2, lz);
      leg.castShadow = true;
      bench.add(leg);
    }
  }
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.05, 1.1), benchMat);
  shelf.position.y = 0.25;
  bench.add(shelf);
  scene.add(bench);

  const brassRough = brassRoughness();
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9a441, metalness: 1, roughness: 0.32, roughnessMap: brassRough });
  const copper = new THREE.MeshStandardMaterial({ color: 0xc0703f, metalness: 1, roughness: 0.38, roughnessMap: brassRough });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 1, roughness: 0.4 });

  // Tools and parts on the bench.
  const benchItems = new THREE.Group();
  benchItems.position.copy(bench.position);
  benchItems.rotation.y = bench.rotation.y;
  const smallGear = gearGeometry(14, 0.09, 0.02, 0.02);
  smallGear.rotateX(-Math.PI / 2);
  const rndB = mulberry32(5);
  for (let i = 0; i < 9; i++) {
    const g = new THREE.Mesh(smallGear, i % 2 ? brass : copper);
    g.position.set(-1.3 + rndB() * 0.9, BENCH_TOP + 0.002, -0.4 + rndB() * 0.8);
    g.rotation.y = rndB() * 6;
    g.scale.setScalar(0.6 + rndB());
    g.castShadow = true;
    benchItems.add(g);
  }
  const hammerHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.34, 8), benchMat);
  hammerHandle.rotation.z = Math.PI / 2;
  hammerHandle.position.set(0.95, BENCH_TOP + 0.022, 0.35);
  hammerHandle.castShadow = true;
  const hammerHead = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.13), steel);
  hammerHead.position.set(1.12, BENCH_TOP + 0.025, 0.35);
  benchItems.add(hammerHandle, hammerHead);
  // Unfinished wooden toy soldier.
  const soldier = new THREE.Group();
  const redPaint = new THREE.MeshStandardMaterial({ color: 0xa51520, roughness: 0.4 });
  const bluePaint = new THREE.MeshStandardMaterial({ color: 0x1b2f6e, roughness: 0.4 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xf0c8a0, roughness: 0.5 });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.14, 12), redPaint);
  body.position.y = 0.17;
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 12), bluePaint);
  legs.position.y = 0.05;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), skin);
  head.position.y = 0.28;
  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.08, 12), bluePaint);
  hat.position.y = 0.34;
  soldier.add(body, legs, head, hat);
  soldier.position.set(-0.6, BENCH_TOP, 0.35);
  soldier.traverse((o) => (o.castShadow = true));
  benchItems.add(soldier);
  scene.add(benchItems);

  // Bench lamp — the shadow-casting key light.
  const lampArm = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.2, 8), brass);
  lampArm.position.set(WORKSHOP_GLOBE.center.x - 1.4, BENCH_TOP + 0.6, WORKSHOP_GLOBE.center.z - 0.45);
  scene.add(lampArm);
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.25, 20, 1, true), new THREE.MeshStandardMaterial({ color: 0x0f3b26, side: THREE.DoubleSide, roughness: 0.5 }));
  shade.position.set(WORKSHOP_GLOBE.center.x - 1.15, BENCH_TOP + 1.2, WORKSHOP_GLOBE.center.z - 0.3);
  shade.rotation.z = -0.6;
  scene.add(shade);
  const bulbGlow = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 6, 3.5) }));
  bulbGlow.position.copy(shade.position).add(new THREE.Vector3(0.03, -0.08, 0));
  scene.add(bulbGlow);
  const key = new THREE.SpotLight(0xffd29a, 45, 14, 0.95, 0.55, 1.4);
  key.position.copy(bulbGlow.position);
  key.target.position.set(WORKSHOP_GLOBE.center.x + 0.2, 0, WORKSHOP_GLOBE.center.z);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.camera.near = 0.1;
  key.shadow.camera.far = 14;
  scene.add(key, key.target);
  const overhead = new THREE.PointLight(0xffc27a, 25, 20, 1.6);
  overhead.position.set(0, ROOM.h - 1.4, 2);
  scene.add(overhead);

  // --- Wall of clockwork gears ----------------------------------------------
  const wallZ = -ROOM.hz + 0.25;
  const gearDefs = [
    { teeth: 40, r: 1.6, x: -2.2, y: 4.6, mat: brass },
    { teeth: 20, r: 0.82, x: 0.24, y: 4.6, mat: copper },
    { teeth: 30, r: 1.22, x: 1.9, y: 3.2, mat: brass },
    { teeth: 16, r: 0.66, x: 3.55, y: 4.1, mat: copper },
    { teeth: 24, r: 0.98, x: -3.6, y: 2.2, mat: copper },
    { teeth: 36, r: 1.45, x: 0.9, y: 6.1, mat: brass },
  ];
  const gears: { mesh: THREE.Mesh; speed: number; phase: number }[] = [];
  const baseSpeed = 0.35;
  gearDefs.forEach((gd, i) => {
    const geo = gearGeometry(gd.teeth, gd.r, 0.12, 0.12);
    const mesh = new THREE.Mesh(geo, gd.mat);
    mesh.position.set(gd.x, gd.y, wallZ + (i % 2) * 0.16);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    const dir = i % 2 ? -1 : 1;
    gears.push({ mesh, speed: (dir * baseSpeed * 40) / gd.teeth, phase: i % 2 ? Math.PI / gd.teeth : 0 });
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.3, 16), steel);
    hub.rotation.x = Math.PI / 2;
    hub.position.set(gd.x, gd.y, wallZ + 0.1);
    scene.add(hub);
  });

  // Grandfather clock with a swinging pendulum.
  const clockCase = new THREE.Group();
  clockCase.position.set(ROOM.hx - 0.6, 0, -5.5);
  clockCase.rotation.y = -Math.PI / 2;
  const caseMat = new THREE.MeshStandardMaterial({ map: panelWood.map, roughness: 0.35, color: 0xb07050 });
  const caseBody = new THREE.Mesh(new THREE.BoxGeometry(0.9, 3.2, 0.5), caseMat);
  caseBody.position.y = 1.6;
  caseBody.castShadow = true;
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.32, 32), new THREE.MeshStandardMaterial({ color: 0xf5ecd6, roughness: 0.3, emissive: 0x3a2a10 }));
  face.position.set(0, 2.75, 0.26);
  const handH = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.18, 0.01), steel);
  const handM = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.26, 0.01), steel);
  handH.position.set(0, 2.75, 0.27);
  handM.position.set(0, 2.75, 0.275);
  handH.geometry.translate(0, 0.08, 0);
  handM.geometry.translate(0, 0.12, 0);
  const pendulum = new THREE.Group();
  pendulum.position.set(0, 2.35, 0.27);
  const rod = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1.3, 0.01), brass);
  rod.position.y = -0.65;
  const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.03, 24), brass);
  bob.rotation.x = Math.PI / 2;
  bob.position.y = -1.3;
  pendulum.add(rod, bob);
  clockCase.add(caseBody, face, handH, handM, pendulum);
  scene.add(clockCase);

  // --- Shelves of toys -------------------------------------------------------
  const shelfParts: THREE.BufferGeometry[] = [];
  const giftItems: { p: THREE.Vector3; s: THREE.Vector3; yaw: number }[] = [];
  const giftColors: number[] = [];
  const rndS = mulberry32(33);
  const palette = [0xb3121f, 0x0f5a33, 0xd9a441, 0x1d3f8a, 0xf2efe6, 0x7a1f6e];
  for (let row = 0; row < 4; row++) {
    const y = 0.9 + row * 1.15;
    addBox(shelfParts, 0.5, 0.06, 7.5, ROOM.hx - 0.3, y, 3.5);
    let z = 0;
    while (z < 7.2) {
      const w = 0.25 + rndS() * 0.35;
      const h = 0.2 + rndS() * 0.5;
      giftItems.push({ p: new THREE.Vector3(ROOM.hx - 0.32, y + 0.03 + h / 2, 3.5 - 3.6 + z + w / 2), s: new THREE.Vector3(0.35, h, w), yaw: (rndS() - 0.5) * 0.3 });
      giftColors.push(palette[Math.floor(rndS() * palette.length)] ?? 0xffffff);
      z += w + 0.05 + rndS() * 0.1;
    }
  }
  const shelves = new THREE.Mesh(merge(shelfParts), benchMat);
  shelves.castShadow = true;
  shelves.receiveShadow = true;
  scene.add(shelves);
  // Gift piles under the tree as well.
  const treePos = new THREE.Vector3(-ROOM.hx + 2.4, 0, ROOM.hz - 2.4);
  for (let i = 0; i < 16; i++) {
    const a = rndS() * Math.PI * 2;
    const r = 0.8 + rndS() * 1.2;
    const s = 0.3 + rndS() * 0.4;
    giftItems.push({ p: new THREE.Vector3(treePos.x + Math.cos(a) * r, s / 2, treePos.z + Math.sin(a) * r), s: new THREE.Vector3(s, s * (0.7 + rndS() * 0.5), s), yaw: rndS() * 3 });
    giftColors.push(palette[Math.floor(rndS() * palette.length)] ?? 0xffffff);
  }
  const giftGeo = new THREE.BoxGeometry(1, 1, 1);
  const giftMat = new THREE.MeshStandardMaterial({ roughness: 0.45 });
  const gifts = instance(giftGeo, giftMat, giftItems.map((g) => ({ p: g.p, s: g.s, yaw: g.yaw })), { castShadow: true, receiveShadow: true });
  const gc = new THREE.Color();
  giftColors.forEach((c, i) => gifts.setColorAt(i, gc.set(c)));
  if (gifts.instanceColor) gifts.instanceColor.needsUpdate = true;
  scene.add(gifts);
  // Ribbons
  const ribbonGeo = new THREE.BoxGeometry(1.02, 1.02, 0.14);
  const ribbons = instance(ribbonGeo, new THREE.MeshStandardMaterial({ color: 0xf2d27a, metalness: 0.6, roughness: 0.3 }), giftItems.map((g) => ({ p: g.p, s: g.s, yaw: g.yaw })));
  scene.add(ribbons);

  // Christmas tree in the corner: the village tree's hand-built boughs, indoors.
  const xmasTree = createChristmasTree(treePos, benchMat, { indoor: true, scale: 0.3 });
  xmasTree.group.rotation.y = 0.8;
  scene.add(xmasTree.group);
  const bulbPts: THREE.Vector3[] = [];
  // Garlands along the beams.
  for (let i = -3; i <= 3; i += 2) {
    bulbPts.push(...garland(new THREE.Vector3(i * 2.7, ROOM.h - 0.55, -ROOM.hz + 0.5), new THREE.Vector3(i * 2.7, ROOM.h - 0.55, ROOM.hz - 0.5), 0.9, 60));
  }
  const bulbs = twinkleBulbs(bulbPts, 0.035, 12);
  scene.add(bulbs.mesh);
  const treeLight = new THREE.PointLight(0xffb060, 12, 8, 1.6);
  treeLight.position.copy(treePos).add(new THREE.Vector3(0.8, 2.5, -0.8));
  scene.add(treeLight);

  // --- Toy train circling the room ----------------------------------------
  const trackR = 4.6;
  const trackCenter = new THREE.Vector3(1.0, 0, 1.5);
  const railGeo = new THREE.TorusGeometry(trackR, 0.02, 6, 160);
  railGeo.rotateX(Math.PI / 2);
  const railIn = railGeo.clone().scale((trackR - 0.09) / trackR, 1, (trackR - 0.09) / trackR);
  const railOut = railGeo.clone().scale((trackR + 0.09) / trackR, 1, (trackR + 0.09) / trackR);
  const rails = new THREE.Mesh(merge([railIn, railOut]), steel);
  rails.position.copy(trackCenter).setY(0.06);
  scene.add(rails);
  const tieGeo = new THREE.BoxGeometry(0.06, 0.03, 0.32);
  const ties: { p: THREE.Vector3; s: number; yaw: number }[] = [];
  for (let i = 0; i < 140; i++) {
    const a = (i / 140) * Math.PI * 2;
    ties.push({ p: new THREE.Vector3(trackCenter.x + Math.cos(a) * trackR, 0.025, trackCenter.z + Math.sin(a) * trackR), s: 1, yaw: -a });
  }
  scene.add(instance(tieGeo, benchMat, ties, { receiveShadow: true }));
  const train: THREE.Group[] = [];
  const carColors = [0xa51520, 0x0f5a33, 0x1d3f8a, 0xd9a441];
  for (let c = 0; c < 4; c++) {
    const car = new THREE.Group();
    const paint = new THREE.MeshStandardMaterial({ color: carColors[c] ?? 0xffffff, roughness: 0.3, metalness: 0.2 });
    if (c === 0) {
      const boiler = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.5, 16), paint);
      boiler.rotation.z = Math.PI / 2;
      boiler.position.set(0.05, 0.26, 0);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.3), paint);
      cab.position.set(-0.22, 0.3, 0);
      const stack = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.16, 10), brass);
      stack.position.set(0.22, 0.44, 0);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5, 3) }));
      lamp.position.set(0.31, 0.27, 0);
      car.add(boiler, cab, stack, lamp);
    } else {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.2, 0.28), paint);
      box.position.y = 0.22;
      const load = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.2), giftMat);
      load.position.y = 0.4;
      car.add(box, load);
    }
    for (const wx of [-0.15, 0.15]) {
      for (const wz of [-0.13, 0.13]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.03, 12), steel);
        wheel.rotation.x = Math.PI / 2;
        wheel.position.set(wx, 0.1, wz);
        car.add(wheel);
      }
    }
    car.traverse((o) => (o.castShadow = true));
    scene.add(car);
    train.push(car);
  }

  // Dust motes floating in the lamp light.
  const dust = createSnow({ count: 2500, box: new THREE.Vector3(16, 6.5, 14), center: new THREE.Vector3(0, 3.3, 0), fall: 0.03, size: 0.008, sway: 0.25, color: 0xffe0b0, opacity: 0.6, nearFade: 0.05, sparkle: true, seed: 41 });
  scene.add(dust);

  // --- Globe (holds the Alpine Village) ------------------------------------
  const globe = new SnowGlobe({
    anchor: WORKSHOP_GLOBE,
    style: 'brass',
    env: pano,
    fallback: new THREE.Color(0.35, 0.5, 0.95),
    lightDir: new THREE.Vector3().subVectors(bulbGlow.position, WORKSHOP_GLOBE.center).normalize(),
    lightColor: new THREE.Color(1.6, 1.3, 0.9),
    tint: new THREE.Color(0.95, 0.88, 0.75),
  });
  uObj(globe.material, 'uLight2Dir', THREE.Vector3).set(-1, 0.1, -0.1).normalize();
  uObj(globe.material, 'uLight2Color', THREE.Color).set(1.8, 0.8, 0.3);
  uni(globe.material, 'uEnvIntensity').value = 1.2;
  globe.group.traverse((o) => {
    if (o instanceof THREE.Mesh && o !== globe.sphere) o.castShadow = true;
  });
  scene.add(globe.group);

  let params: WorldParams = { ...DEFAULT_WORLD_PARAMS };
  const applyParams = (): void => {
    fog.far = fogLength / Math.max(0.05, params.fog);
    key.intensity = 45 * params.sun;
    hemi.intensity = 0.55 * params.ambient;
    scene.environmentIntensity = 0.7 * params.ambient;
    embers.setDensity(params.particles);
    dust.setDensity(params.particles);
  };
  applyParams();

  // --- Clutter: rugs, lanterns, bookcase, tool wall, pipes, stockings, toys --
  const details = createWorkshopDetails({
    room: ROOM,
    benchTop: BENCH_TOP,
    bench: { x: bench.position.x, z: bench.position.z, yaw: bench.rotation.y },
    fireplace: { x: fpX, z: fpZ },
    track: { x: trackCenter.x, z: trackCenter.z, r: trackR },
    tree: treePos,
    mats: { brass, copper, steel, wood: benchMat },
  });
  scene.add(details.group);

  return {
    id: 'workshop',
    scene,
    entry: { origin: new THREE.Vector3(0, 3.4, 0), radius: 8.5, yaw: 0 },
    globe,
    near: 0.01,
    far: 400,
    exposure: 1.05,
    fogLength,
    shadowsDirty: true,
    update(t: number) {
      uni(sky.material, 'uTime').value = t;
      embers.setTime(t);
      dust.setTime(t);
      uni(bulbs.material, 'uTime').value = t;
      uni(bulbs.material, 'uGain').value = params.local;
      details.update(t, params.local);
      const flick = 1 + Math.sin(t * 11) * 0.12 + Math.sin(t * 17.3) * 0.08 + Math.sin(t * 5.1) * 0.1;
      fireLight.intensity = 60 * flick * params.local;
      flames.forEach((f, i) => {
        const s = 0.75 + 0.35 * Math.abs(Math.sin(t * (6 + i) + i * 2));
        f.scale.set(1, s, 1);
        f.position.y = 0.3 + 0.45 * s * 0.9;
      });
      flameMat.color.setRGB(6 * params.local, 2.4 * params.local, 0.6 * params.local);
      treeLight.intensity = 12 * params.local;
      overhead.intensity = 25 * params.local;
      gears.forEach((g) => {
        g.mesh.rotation.z = g.phase + t * g.speed;
      });
      pendulum.rotation.z = Math.sin(t * Math.PI) * 0.22;
      handM.rotation.z = -t * 0.1;
      handH.rotation.z = -t * 0.1 / 12 - 1.2;
      const trainSpeed = 0.32;
      train.forEach((car, i) => {
        const a = t * trainSpeed - i * 0.13;
        car.position.set(trackCenter.x + Math.cos(a) * trackR, 0.04, trackCenter.z + Math.sin(a) * trackR);
        car.rotation.y = -a - Math.PI / 2;
      });
      xmasTree.update(t, params.local);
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
