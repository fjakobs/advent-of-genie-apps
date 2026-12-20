import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32, valueNoise2 } from '../engine/noise';

/** Paints a uniform vertex colour onto a geometry (non-indexed or indexed). */
export function tint(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return geo;
}

/** Merges geometries after normalising them to non-indexed position/normal/uv/color. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const norm = parts.map((g) => {
    const x = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(x.attributes)) {
      if (!['position', 'normal', 'uv', 'color'].includes(name)) x.deleteAttribute(name);
    }
    if (!x.getAttribute('uv')) {
      x.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(x.getAttribute('position').count * 2), 2));
    }
    if (!x.getAttribute('color')) tint(x, 0xffffff);
    if (!x.getAttribute('normal')) x.computeVertexNormals();
    return x;
  });
  const merged = mergeGeometries(norm, false);
  if (!merged) throw new Error('Could not merge geometries');
  return merged;
}

/** A snow-laden pine (vertex coloured), 1 unit tall at scale 1, base at y=0. */
export function pineGeometry(snowy = true): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.03, 0.05, 0.25, 6);
  trunk.translate(0, 0.12, 0);
  parts.push(tint(trunk, 0x3b2616));
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const r = 0.34 - i * 0.07;
    const h = 0.42 - i * 0.06;
    const y = 0.18 + i * 0.19;
    const cone = new THREE.ConeGeometry(r, h, 9, 1);
    cone.translate(0, y + h / 2, 0);
    parts.push(tint(cone, i % 2 ? 0x173d29 : 0x1b4630));
    if (snowy) {
      const cap = new THREE.ConeGeometry(r * 0.86, h * 0.42, 9, 1);
      cap.translate(0, y + h * 0.79, 0);
      parts.push(tint(cap, 0xe9f1fb));
    }
  }
  return merge(parts);
}

/** Instanced mesh from a list of [position, scale, yaw] placements. */
export function instance(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  items: { p: THREE.Vector3; s: number | THREE.Vector3; yaw?: number; tilt?: number }[],
  opts: { castShadow?: boolean; receiveShadow?: boolean } = {},
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sc = new THREE.Vector3();
  items.forEach((it, i) => {
    e.set(it.tilt ?? 0, it.yaw ?? 0, 0);
    q.setFromEuler(e);
    if (typeof it.s === 'number') sc.setScalar(it.s);
    else sc.copy(it.s);
    m.compose(it.p, q, sc);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = opts.castShadow ?? false;
  mesh.receiveShadow = opts.receiveShadow ?? false;
  mesh.computeBoundingSphere();
  return mesh;
}

export interface TerrainOptions {
  size: number;
  segments: number;
  height: (x: number, z: number) => number;
  color: (x: number, y: number, z: number, slope: number) => THREE.Color;
}

/** Height-field terrain with vertex colours chosen from height and slope. */
export function terrain(o: TerrainOptions): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(o.size, o.size, o.segments, o.segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, o.height(pos.getX(i), pos.getZ(i)));
  }
  geo.computeVertexNormals();
  const nor = geo.getAttribute('normal');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const slope = 1 - nor.getY(i);
    const c = o.color(pos.getX(i), pos.getY(i), pos.getZ(i), slope);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/** Scatter points in an annulus with rejection, deterministic by seed. */
export function scatter(
  count: number,
  seed: number,
  rMin: number,
  rMax: number,
  accept: (x: number, z: number, rnd: () => number) => boolean = () => true,
): { x: number; z: number; r: number }[] {
  const rnd = mulberry32(seed);
  const out: { x: number; z: number; r: number }[] = [];
  let guard = 0;
  while (out.length < count && guard++ < count * 30) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rMin * rMin + rnd() * (rMax * rMax - rMin * rMin));
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (accept(x, z, rnd)) out.push({ x, z, r: rnd() });
  }
  return out;
}

function isDrawable(o: THREE.Object3D): o is THREE.Mesh | THREE.Points | THREE.Line {
  return o instanceof THREE.Mesh || o instanceof THREE.Points || o instanceof THREE.Line;
}

/** Collects disposables of everything under a root. */
export function disposeTree(root: THREE.Object3D): void {
  const seen = new Set<{ dispose(): void }>();
  root.traverse((o) => {
    if (!isDrawable(o)) return;
    seen.add(o.geometry);
    const mat: THREE.Material | THREE.Material[] = o.material;
    if (Array.isArray(mat)) mat.forEach((m) => seen.add(m));
    else if (mat) seen.add(mat);
  });
  seen.forEach((d) => d.dispose());
}

/** Twinkling bulb colours used for Christmas lights. */
export const BULB_COLORS = [0xffb347, 0xff4040, 0x58ff8c, 0x5ab0ff, 0xfff1c1, 0xff6ad5];

/**
 * Instanced emissive bulbs whose brightness twinkles in a vertex shader,
 * cheap enough for thousands of lights.
 */
export function twinkleBulbs(
  points: THREE.Vector3[],
  size: number,
  seed: number,
  palette: number[] = BULB_COLORS,
): { mesh: THREE.InstancedMesh; material: THREE.ShaderMaterial } {
  const rnd = mulberry32(seed);
  const geo = new THREE.IcosahedronGeometry(size, 1);
  const material = new THREE.ShaderMaterial({
    fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uGain: { value: 1 } }]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute vec3 aColor; attribute float aPhase;
      uniform float uTime;
      varying vec3 vColor; varying float vGlow;
      void main() {
        vColor = aColor;
        vGlow = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(uTime * (1.2 + aPhase * 2.0) + aPhase * 30.0), 3.0);
        vec4 mvPosition = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uGain;
      varying vec3 vColor; varying float vGlow;
      void main() {
        gl_FragColor = vec4(vColor * (1.0 + vGlow * 6.0) * uGain, 1.0);
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.InstancedMesh(geo, material, points.length);
  const col = new Float32Array(points.length * 3);
  const ph = new Float32Array(points.length);
  const m = new THREE.Matrix4();
  const c = new THREE.Color();
  points.forEach((p, i) => {
    m.makeTranslation(p.x, p.y, p.z);
    mesh.setMatrixAt(i, m);
    c.set(palette[Math.floor(rnd() * palette.length)] ?? 0xffffff).convertSRGBToLinear();
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
    ph[i] = rnd();
  });
  geo.setAttribute('aColor', new THREE.InstancedBufferAttribute(col, 3));
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(ph, 1));
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  return { mesh, material };
}

/** Points along a catenary-like garland between two anchors. */
export function garland(a: THREE.Vector3, b: THREE.Vector3, sag: number, n: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    p.y -= Math.sin(t * Math.PI) * sag;
    out.push(p);
  }
  return out;
}

/** Points spiralling around a cone (for a decorated tree). */
export function spiralOnCone(base: THREE.Vector3, height: number, radius: number, turns: number, n: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const a = t * turns * Math.PI * 2;
    const r = radius * (1 - t) + 0.05;
    out.push(new THREE.Vector3(base.x + Math.cos(a) * r, base.y + t * height, base.z + Math.sin(a) * r));
  }
  return out;
}

/**
 * World-space box-projected UVs: each face takes the two axes it is most
 * aligned with, so textures keep their real-world size on any box or wall.
 * Call after the geometry is placed.
 */
export function boxUV(geo: THREE.BufferGeometry, scale: number): THREE.BufferGeometry {
  const p = geo.getAttribute('position');
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const n = geo.getAttribute('normal');
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i));
    const ay = Math.abs(n.getY(i));
    const az = Math.abs(n.getZ(i));
    let u: number;
    let v: number;
    if (ax >= ay && ax >= az) {
      u = p.getZ(i);
      v = p.getY(i);
    } else if (ay >= az) {
      u = p.getX(i);
      v = p.getZ(i);
    } else {
      u = p.getX(i);
      v = p.getY(i);
    }
    uv[i * 2] = u * scale;
    uv[i * 2 + 1] = v * scale;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

/**
 * A close-up pine with the same silhouette as `pineGeometry`: dense tiers
 * with scalloped, drooping branch tips and snow that follows the branches.
 */
export function heroPineGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.025, 0.05, 0.3, 16, 4);
  trunk.translate(0, 0.15, 0);
  parts.push(tint(trunk, 0x3b2616));
  const tiers = 7;
  const c = new THREE.Color();
  const shape = (g: THREE.BufferGeometry, h: number, base: number, k: number, phase: number, snow: boolean): THREE.BufferGeometry => {
    const p = g.getAttribute('position');
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const z = p.getZ(i);
      const y = p.getY(i);
      const a = Math.atan2(z, x);
      const f = (y - base) / h;
      const lobe = Math.pow(0.5 + 0.5 * Math.sin(a * k + phase), 1.6);
      const n = valueNoise2(a * 3 + phase, f * 4, k) - 0.5;
      const rad = 1 + (0.16 * lobe + 0.08 * n) * (1 - f * 0.8);
      const droop = (1 - Math.min(1, f / 0.25)) * (0.05 + 0.05 * lobe) * h;
      p.setXYZ(i, x * rad, y - droop + n * 0.01, z * rad);
      if (snow) c.setRGB(0.9 + n * 0.05, 0.94 + n * 0.04, 1);
      else c.setHex(0x2a6a44).multiplyScalar((0.75 + 0.6 * lobe + n * 0.4) * (0.75 + 0.35 * f));
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  };
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const r = 0.36 - t * 0.27;
    const h = 0.36 - t * 0.15;
    const y = 0.2 + t * 0.62;
    const k = 11 + ((i * 3) % 5);
    const phase = i * 1.7;
    const cone = new THREE.ConeGeometry(r, h, 64, 6);
    cone.translate(0, y + h / 2, 0);
    parts.push(shape(cone, h, y, k, phase, false));
    const sh = h * 0.38;
    const cap = new THREE.ConeGeometry(r * 0.9, sh, 64, 4);
    cap.translate(0, y + h - sh / 2 + 0.012, 0);
    parts.push(shape(cap, sh, y + h - sh + 0.012, k, phase, true));
  }
  return merge(parts);
}
