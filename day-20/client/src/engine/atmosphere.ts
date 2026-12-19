import * as THREE from 'three';
import { uni, uObj } from './uniforms';
import { mulberry32 } from './noise';
import { softDot } from './textures';

/**
 * Fog is measured from the camera's near plane instead of the camera itself.
 * A portal camera sits far outside the miniature world and has its near plane
 * on the globe's glass, so fog in the miniature starts at the glass exactly as
 * it starts at the eye once the viewer is inside. `fog.near` carries that
 * offset and `fog.far` the fog length; the falloff is exponential-squared.
 */
let fogPatched = false;
export function patchFogChunks(): void {
  if (fogPatched) return;
  fogPatched = true;
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  float fogD = max( vFogDepth - fogNear, 0.0 ) / fogFar;
  float fogFactor = 1.0 - exp( - fogD * fogD );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif
`;
}

/** Linear-fog object whose near/far are re-purposed (see patchFogChunks). */
export function createWorldFog(color: THREE.ColorRepresentation, length: number): THREE.Fog {
  return new THREE.Fog(color, 0, length);
}

// ---------------------------------------------------------------------------
// Sky dome: a camera-centred background with gradient, glow, stars and aurora.

export interface SkyOptions {
  zenith: THREE.ColorRepresentation;
  horizon: THREE.ColorRepresentation;
  ground: THREE.ColorRepresentation;
  glowColor: THREE.ColorRepresentation;
  glowDir: THREE.Vector3;
  glowPower?: number;
  stars?: number;
  aurora?: number;
}

export function createSky(o: SkyOptions): THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    uniforms: {
      uZenith: { value: new THREE.Color(o.zenith) },
      uHorizon: { value: new THREE.Color(o.horizon) },
      uGround: { value: new THREE.Color(o.ground) },
      uGlow: { value: new THREE.Color(o.glowColor) },
      uGlowDir: { value: o.glowDir.clone().normalize() },
      uGlowPower: { value: o.glowPower ?? 6 },
      uStars: { value: o.stars ?? 0 },
      uAurora: { value: o.aurora ?? 0 },
      uTime: { value: 0 },
      uIntensity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize( (modelMatrix * vec4(position, 0.0)).xyz );
        gl_Position = projectionMatrix * viewMatrix * vec4( (modelMatrix * vec4(position, 1.0)).xyz, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith, uHorizon, uGround, uGlow, uGlowDir;
      uniform float uGlowPower, uStars, uAurora, uTime, uIntensity;
      varying vec3 vDir;
      float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float noise(vec2 p) {
        vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
        float a = hash(vec3(i, 1.0)), b = hash(vec3(i + vec2(1,0), 1.0));
        float c = hash(vec3(i + vec2(0,1), 1.0)), d = hash(vec3(i + vec2(1,1), 1.0));
        return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
      }
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0
          ? mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55))
          : mix(uHorizon, uGround, clamp(-h * 4.0, 0.0, 1.0));
        float g = max(dot(d, uGlowDir), 0.0);
        col += uGlow * (pow(g, uGlowPower) * 0.9 + pow(g, uGlowPower * 8.0) * 1.5) * smoothstep(-0.15, 0.05, h);
        if (uStars > 0.0 && h > 0.02) {
          vec3 cell = floor(d * 380.0);
          float s = hash(cell);
          float tw = 0.65 + 0.35 * sin(uTime * (1.0 + s * 3.0) + s * 40.0);
          col += vec3(0.85, 0.9, 1.0) * step(0.9965, s) * tw * uStars * smoothstep(0.02, 0.3, h);
        }
        if (uAurora > 0.0 && h > 0.0) {
          vec3 acc = vec3(0.0);
          for (int i = 0; i < 14; i++) {
            float layer = 1.0 + float(i) * 0.09;
            vec2 p = d.xz / max(d.y, 0.06) * layer;
            float curtain = sin(p.x * 0.9 + noise(p * 0.6 + uTime * 0.05) * 5.0 + uTime * 0.12);
            float band = exp(-pow((p.y + 1.6 + noise(vec2(p.x * 0.3, uTime * 0.03)) * 1.4) * 1.3, 2.0));
            float streak = 0.55 + 0.45 * noise(vec2(p.x * 9.0, uTime * 0.4));
            float a = smoothstep(0.1, 1.0, curtain * 0.5 + 0.5) * band * streak;
            vec3 tint = mix(vec3(0.15, 1.0, 0.55), vec3(0.65, 0.25, 1.0), float(i) / 14.0);
            acc += tint * a * (1.0 - float(i) / 16.0);
          }
          col += acc * 0.16 * uAurora * smoothstep(0.0, 0.25, h);
        }
        gl_FragColor = vec4(col * uIntensity, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.onBeforeRender = (_r, _s, camera) => {
    mesh.position.copy(camera.position);
    // Keep the dome between the near and far planes of whichever camera draws it.
    mesh.scale.setScalar(camera instanceof THREE.PerspectiveCamera ? (camera.near * 1.25 + 10) / 10 : 1);
    mesh.updateMatrixWorld();
  };
  return mesh;
}

// ---------------------------------------------------------------------------
// GPU snow. Positions are a pure function of time, so playback can seek.

export interface SnowOptions {
  count: number;
  /** Size of the wrapping volume. */
  box: THREE.Vector3;
  /** Fixed centre; when `followCamera` is true the box wraps around the camera. */
  center?: THREE.Vector3;
  followCamera?: boolean;
  fall: number;
  size: number;
  sway: number;
  color?: THREE.ColorRepresentation;
  opacity?: number;
  nearFade?: number;
  seed?: number;
  /** Additive sparkle (ice dust) instead of soft snow. */
  sparkle?: boolean;
}

export type ParticleField = THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial> & {
  setTime(t: number): void;
  setDensity(d: number): void;
};

const tmpViewport = new THREE.Vector4();
const noop = (_v: number): void => undefined;

export function createSnow(o: SnowOptions): ParticleField {
  const rnd = mulberry32(o.seed ?? 1);
  const pos = new Float32Array(o.count * 3);
  const rand = new Float32Array(o.count);
  for (let i = 0; i < o.count; i++) {
    pos[i * 3] = rnd();
    pos[i * 3 + 1] = rnd();
    pos[i * 3 + 2] = rnd();
    rand[i] = rnd();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: o.sparkle ? THREE.AdditiveBlending : THREE.NormalBlending,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uBox: { value: o.box.clone() },
        uCenter: { value: (o.center ?? new THREE.Vector3()).clone() },
        uFall: { value: o.fall },
        uSway: { value: o.sway },
        uSize: { value: o.size },
        uColor: { value: new THREE.Color(o.color ?? 0xffffff) },
        uOpacity: { value: o.opacity ?? 0.9 },
        uNearFade: { value: o.nearFade ?? 0.5 },
        uViewportH: { value: 1000 },
        uMap: { value: softDot() },
        uFollow: { value: o.followCamera ? 1 : 0 },
        uSparkle: { value: o.sparkle ? 1 : 0 },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute float aRand;
      uniform float uTime, uFall, uSway, uSize, uViewportH, uNearFade, uFollow;
      uniform vec3 uBox, uCenter;
      varying float vAlpha;
      varying float vTw;
      void main() {
        vec3 p = position * uBox;
        float sp = 0.6 + aRand * 0.8;
        p.y -= uTime * uFall * sp;
        p.x += sin(uTime * 0.6 + aRand * 40.0) * uSway + uTime * uFall * 0.12;
        p.z += cos(uTime * 0.45 + aRand * 23.0) * uSway;
        vec3 origin = uCenter - uBox * 0.5;
        p = mod(p - origin, uBox) + origin;
        vec3 rel = (p - uCenter) / (uBox * 0.5);
        float edge = 1.0 - smoothstep(0.75, 1.0, max(abs(rel.x), max(abs(rel.y), abs(rel.z))));
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        float depth = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;
        float px = uSize * (0.6 + aRand * 0.8) * uViewportH * projectionMatrix[1][1] * 0.5 / max(depth, 1e-4);
        gl_PointSize = clamp(px, 0.0, 48.0);
        vAlpha = edge * smoothstep(uNearFade * 0.25, uNearFade, depth) * smoothstep(0.3, 1.6, px + 0.6);
        vTw = aRand;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform vec3 uColor; uniform float uOpacity, uTime, uSparkle; uniform sampler2D uMap;
      varying float vAlpha; varying float vTw;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vAlpha * uOpacity;
        if (a < 0.004) discard;
        vec3 c = uColor;
        if (uSparkle > 0.5) c *= 0.6 + 2.4 * pow(0.5 + 0.5 * sin(uTime * 3.0 + vTw * 80.0), 6.0);
        gl_FragColor = vec4(c, a);
        #include <fog_fragment>
      }`,
  });
  const pts: ParticleField = Object.assign(new THREE.Points(geo, mat), { setTime: noop, setDensity: noop });
  pts.frustumCulled = false;
  pts.renderOrder = 5;
  pts.onBeforeRender = (renderer, _s, camera) => {
    renderer.getCurrentViewport(tmpViewport);
    uni(mat, 'uViewportH').value = tmpViewport.w;
    if (o.followCamera) uObj(mat, 'uCenter', THREE.Vector3).copy(camera.position);
  };
  pts.setTime = (t: number) => {
    uni(mat, 'uTime').value = t;
  };
  pts.setDensity = (d: number) => {
    geo.setDrawRange(0, Math.max(0, Math.floor(o.count * Math.min(1, Math.max(0, d)))));
  };
  return pts;
}

// ---------------------------------------------------------------------------
// Rising smoke / mist puffs from fixed emitters.

export interface SmokeOptions {
  emitters: THREE.Vector3[];
  perEmitter: number;
  rise: number;
  life: number;
  size: number;
  spread: number;
  color: THREE.ColorRepresentation;
  opacity: number;
  wind?: THREE.Vector3;
}

export function createSmoke(o: SmokeOptions): ParticleField {
  const n = o.emitters.length * o.perEmitter;
  const pos = new Float32Array(n * 3);
  const rand = new Float32Array(n);
  const rnd = mulberry32(77);
  let k = 0;
  for (const e of o.emitters) {
    for (let j = 0; j < o.perEmitter; j++) {
      pos[k * 3] = e.x;
      pos[k * 3 + 1] = e.y;
      pos[k * 3 + 2] = e.z;
      rand[k] = (j + rnd() * 0.5) / o.perEmitter;
      k++;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aRand', new THREE.BufferAttribute(rand, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    fog: true,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uTime: { value: 0 },
        uRise: { value: o.rise },
        uLife: { value: o.life },
        uSize: { value: o.size },
        uSpread: { value: o.spread },
        uWind: { value: (o.wind ?? new THREE.Vector3(0.6, 0, 0.2)).clone() },
        uColor: { value: new THREE.Color(o.color) },
        uOpacity: { value: o.opacity },
        uViewportH: { value: 1000 },
        uMap: { value: softDot() },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      attribute float aRand;
      uniform float uTime, uRise, uLife, uSize, uSpread, uViewportH;
      uniform vec3 uWind;
      varying float vAlpha;
      void main() {
        float age = fract(uTime / uLife + aRand + position.x * 0.013);
        vec3 p = position;
        float s = aRand * 91.0 + position.z * 0.37;
        p += vec3(sin(s), 0.0, cos(s * 1.3)) * uSpread * age;
        p.y += age * uRise * uLife;
        p += uWind * age * age * uLife;
        vec4 mvPosition = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float size = uSize * (0.4 + age * 1.8);
        gl_PointSize = clamp(size * uViewportH * projectionMatrix[1][1] * 0.5 / max(-mvPosition.z, 1e-4), 0.0, 256.0);
        vAlpha = smoothstep(0.0, 0.12, age) * (1.0 - smoothstep(0.55, 1.0, age));
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform vec3 uColor; uniform float uOpacity; uniform sampler2D uMap;
      varying float vAlpha;
      void main() {
        float a = texture2D(uMap, gl_PointCoord).a * vAlpha * uOpacity;
        if (a < 0.003) discard;
        gl_FragColor = vec4(uColor, a);
        #include <fog_fragment>
      }`,
  });
  const pts: ParticleField = Object.assign(new THREE.Points(geo, mat), { setTime: noop, setDensity: noop });
  pts.frustumCulled = false;
  pts.renderOrder = 4;
  pts.onBeforeRender = (renderer) => {
    renderer.getCurrentViewport(tmpViewport);
    uni(mat, 'uViewportH').value = tmpViewport.w;
  };
  pts.setTime = (t: number) => {
    uni(mat, 'uTime').value = t;
  };
  pts.setDensity = (d: number) => {
    geo.setDrawRange(0, Math.floor(n * Math.min(1, Math.max(0.2, d))));
  };
  return pts;
}
