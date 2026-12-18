import * as THREE from 'three';
import { mulberry32, smoothstep, valueNoise2 } from '../../engine/noise';

/**
 * A thick blanket of snow for a gable roof whose eaves sit at y=0,
 * x=±W/2 and ridge at (0, H), running z=±D/2.
 *
 * The cross-section is a closed ring: the lumpy top surface from the left
 * cornice tip, over the ridge, to the right cornice tip, then back along the
 * roof plane underneath. The cornices curl over the eaves, the blanket thins
 * toward the wind-scoured ridge and rounds off over the gable ends.
 */
export function snowSlab(W: number, H: number, D: number, seed: number, depth = 0.42): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const ox = rnd() * 100;
  const half = W / 2;
  const slopeLen = Math.hypot(half, H);
  // Unit vectors for the left slope: down-slope (towards the eave) and outward normal.
  const down = new THREE.Vector2(-half, -H).divideScalar(slopeLen);
  const nrm = new THREE.Vector2(-H, half).divideScalar(slopeLen);

  interface Sample {
    base: THREE.Vector2;
    n: THREE.Vector2;
    t: number;
    s: number; // arc parameter for noise
  }
  const leftTop: Sample[] = [];
  // Cornice: curls out and down past the eave.
  const lipN = 5;
  const over = 0.38 + rnd() * 0.18;
  for (let k = lipN; k >= 1; k--) {
    const f = k / lipN;
    const base = new THREE.Vector2(-half, 0).addScaledVector(down, over * f);
    base.y -= 0.3 * f * f;
    const n = nrm.clone().rotateAround(new THREE.Vector2(), f * 0.9).normalize();
    leftTop.push({ base, n, t: depth * (1 - 0.78 * Math.pow(f, 1.3)), s: -f * over });
  }
  const slopeN = 10;
  for (let k = 0; k <= slopeN; k++) {
    const u = k / slopeN;
    const base = new THREE.Vector2(-half, 0).lerp(new THREE.Vector2(0, H), u);
    // Thickest just above the eave, thinner where the wind scours the ridge.
    const t = depth * (1.05 - 0.25 * u - 0.25 * Math.pow(u, 6));
    leftTop.push({ base, n: nrm.clone(), t, s: u * slopeLen });
  }
  const mirror = (p: Sample): Sample => ({
    base: new THREE.Vector2(-p.base.x, p.base.y),
    n: new THREE.Vector2(-p.n.x, p.n.y),
    t: p.t,
    s: p.s + 1000,
  });
  // Ridge sample shared; average its normal to straight up.
  const ridge = leftTop[leftTop.length - 1];
  const top: Sample[] = [...leftTop.slice(0, -1)];
  if (ridge) top.push({ base: ridge.base, n: new THREE.Vector2(0, 1), t: ridge.t * 1.05, s: ridge.s });
  for (let i = leftTop.length - 2; i >= 0; i--) {
    const p = leftTop[i];
    if (p) top.push(mirror(p));
  }
  const ringN = top.length * 2;

  const zN = Math.max(6, Math.round(D / 0.5));
  const z0 = -D / 2 - 0.12;
  const z1 = D / 2 + 0.12;
  const pos: number[] = [];
  const rings: THREE.Vector2[][] = [];
  for (let j = 0; j <= zN; j++) {
    const v = j / zN;
    const z = z0 + (z1 - z0) * v;
    // Round the blanket over the gable ends.
    const end = smoothstep(0, 0.55, Math.min(z - z0, z1 - z));
    const ring: THREE.Vector2[] = [];
    for (const p of top) {
      const lump = 0.78 + 0.5 * valueNoise2(p.s * 0.9 + ox, z * 0.8, seed) + 0.18 * valueNoise2(p.s * 3.1, z * 3.3 + ox, seed + 1);
      const t = Math.max(0.02, p.t * lump * (0.35 + 0.65 * end));
      const q = p.base.clone().addScaledVector(p.n, t);
      // At the gable ends the top pulls in and down a touch.
      q.y -= (1 - end) * 0.08;
      ring.push(q);
    }
    for (let i = top.length - 1; i >= 0; i--) {
      const p = top[i];
      if (!p) continue;
      // Underside follows the roof plane (and the curl of the cornice).
      ring.push(p.base.clone().addScaledVector(p.n, -0.03));
    }
    rings.push(ring);
    for (const q of ring) pos.push(q.x, q.y, z);
  }
  const idx: number[] = [];
  for (let j = 0; j < zN; j++) {
    for (let i = 0; i < ringN; i++) {
      const a = j * ringN + i;
      const b = j * ringN + ((i + 1) % ringN);
      const c = a + ringN;
      const d = b + ringN;
      idx.push(a, c, b, b, c, d);
    }
  }
  // End caps.
  for (const j of [0, zN]) {
    const flip = j === 0;
    const ring = rings[j];
    if (!ring) continue;
    const tris = THREE.ShapeUtils.triangulateShape(ring, []);
    const off = j * ringN;
    for (const t of tris) {
      const [a, b, c] = t;
      if (a === undefined || b === undefined || c === undefined) continue;
      if (flip) idx.push(off + a, off + b, off + c);
      else idx.push(off + a, off + c, off + b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const ni = g.toNonIndexed();
  ni.computeVertexNormals();
  return smoothNormals(ni);
}

/** Welds normals of coincident vertices so the blanket shades softly. */
function smoothNormals(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute('position');
  const n = g.getAttribute('normal');
  const acc = new Map<string, THREE.Vector3>();
  const keyOf = (i: number): string => `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
  for (let i = 0; i < p.count; i++) {
    const k = keyOf(i);
    const v = acc.get(k) ?? new THREE.Vector3();
    v.x += n.getX(i);
    v.y += n.getY(i);
    v.z += n.getZ(i);
    acc.set(k, v);
  }
  for (let i = 0; i < p.count; i++) {
    const v = acc.get(keyOf(i));
    if (!v) continue;
    const u = v.clone().normalize();
    // Keep hard edges where the cap meets the sides.
    const d = u.x * n.getX(i) + u.y * n.getY(i) + u.z * n.getZ(i);
    if (d > 0.55) n.setXYZ(i, u.x, u.y, u.z);
  }
  n.needsUpdate = true;
  return g;
}

/**
 * Icicles hanging from both cornice tips of a roof built with `snowSlab`
 * (same W, H, D), as unit-cone instance matrices in the roof's space.
 */
export function eaveIcicles(W: number, H: number, D: number, seed: number, out: THREE.Matrix4[], toWorld: THREE.Matrix4, density = 1): void {
  const rnd = mulberry32(seed + 9);
  const half = W / 2;
  const slopeLen = Math.hypot(half, H);
  const tipX = half + (0.4 * half) / slopeLen;
  const tipY = -(0.4 * H) / slopeLen - 0.28;
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const m = new THREE.Matrix4();
  for (const side of [-1, 1]) {
    for (let z = -D / 2 + 0.15; z < D / 2 - 0.1; z += 0.16 + rnd() * 0.22) {
      if (rnd() > 0.62 * density) continue;
      // Longer icicles in runs, short stubs between.
      const run = valueNoise2(z * 0.7, side * 10, seed);
      const len = 0.12 + Math.pow(rnd(), 2) * 0.55 + run * 0.45;
      const r = 0.025 + len * 0.05;
      p.set(side * (tipX - 0.03), tipY + 0.06, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), (rnd() - 0.5) * 0.12);
      s.set(r, len, r);
      m.compose(p, q, s);
      out.push(new THREE.Matrix4().multiplyMatrices(toWorld, m));
    }
  }
}

/** Unit icicle: tip at y=-1, base at y=0, slightly faceted. */
export function icicleGeometry(): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(1, 1, 6, 3);
  g.rotateX(Math.PI);
  g.translate(0, -0.5, 0);
  const pos = g.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    // Knobbly rings of refrozen drips.
    const k = 1 + 0.18 * Math.sin(y * 19);
    pos.setX(i, pos.getX(i) * k);
    pos.setZ(i, pos.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

export function icicleMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0xd9ecff,
    roughness: 0.08,
    metalness: 0.1,
    transparent: true,
    opacity: 0.82,
    emissive: 0x1b2a44,
    envMapIntensity: 1.6,
  });
}

/** Builds one instanced mesh from collected icicle matrices. */
export function icicleMesh(mats: THREE.Matrix4[]): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(icicleGeometry(), icicleMaterial(), Math.max(1, mats.length));
  mats.forEach((m, i) => mesh.setMatrixAt(i, m));
  mesh.count = mats.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.castShadow = false;
  mesh.computeBoundingSphere();
  return mesh;
}
