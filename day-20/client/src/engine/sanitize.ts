import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Zero-length or invalid vertex normals (from degenerate triangles in procedural geometry) turn
 * into NaN once the shader normalizes them. One NaN pixel is then smeared into black blocks by the
 * bloom mip chain. This replaces any such normal with straight up. Returns how many were fixed.
 */
function isMesh(o: THREE.Object3D): o is THREE.Mesh<THREE.BufferGeometry> {
  return o instanceof THREE.Mesh;
}

export function repairNormals(root: THREE.Object3D): number {
  let fixed = 0;
  root.traverse((o) => {
    if (!isMesh(o)) return;
    const n = o.geometry.getAttribute('normal');
    if (!(n instanceof THREE.BufferAttribute)) return;
    let changed = false;
    for (let i = 0; i < n.count; i++) {
      const x = n.getX(i);
      const y = n.getY(i);
      const z = n.getZ(i);
      const l = x * x + y * y + z * z;
      if (Number.isFinite(l) && l > 1e-8) continue;
      n.setXYZ(i, 0, 1, 0);
      changed = true;
      fixed++;
    }
    if (changed) n.needsUpdate = true;
  });
  return fixed;
}

/**
 * Safety net before bloom: any NaN, infinite or negative value in the HDR frame becomes black for
 * that one pixel instead of spreading through the blur into rectangles.
 */
export function createSanitizePass(): ShaderPass {
  return new ShaderPass({
    name: 'SanitizeShader',
    uniforms: { tDiffuse: { value: null } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    // isnan()/isinf() can be compiled away under fast-math GPU drivers (Metal on macOS), so the
    // checks read the raw float bits instead: an all-ones exponent means NaN or infinity.
    fragmentShader: /* glsl */ `
      uniform sampler2D tDiffuse;
      varying vec2 vUv;
      bool badBits(float x) {
        return (floatBitsToUint(x) & 0x7f800000u) == 0x7f800000u;
      }
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        if (badBits(c.r) || badBits(c.g) || badBits(c.b) || badBits(c.a)) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
        }
        vec3 rgb = clamp(c.rgb, vec3(0.0), vec3(60000.0));
        // Soft cap: extreme highlights keep their hue but cannot overload the coarsest bloom level.
        float peak = max(rgb.r, max(rgb.g, rgb.b));
        if (peak > 12.0) rgb *= (12.0 + log(1.0 + peak - 12.0)) / peak;
        gl_FragColor = vec4(rgb, clamp(c.a, 0.0, 1.0));
      }
    `,
  });
}
