import * as THREE from 'three';

/**
 * The snow globe's glass. It shows the live render of the destination world
 * (sampled in screen space, so the miniature has true perspective and
 * parallax), refracts it near the rim, tints it through the thicker edge of
 * the glass, and layers Fresnel reflections of the host world's environment,
 * a sharp key-light highlight and faint surface imperfections on top.
 *
 * Near the crossing the glass layer, refraction and tint fade to zero so the
 * picture through the glass equals the full-scale render of the destination.
 */
export function createGlassMaterial(env: THREE.Texture, fallback: THREE.Color): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    fog: true,
    toneMapped: false,
    uniforms: THREE.UniformsUtils.merge([
      THREE.UniformsLib.fog,
      {
        uPortal: { value: null },
        uHasPortal: { value: 0 },
        uParentRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uParentPx: { value: new THREE.Vector2(1, 1) },
        uChildRect: { value: new THREE.Vector4(0, 0, 1, 1) },
        uChildScale: { value: new THREE.Vector2(1, 1) },
        uEnv: { value: env },
        uEnvIntensity: { value: 1 },
        uGlass: { value: 1 },
        uRefract: { value: 1 },
        uLightDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
        uLightColor: { value: new THREE.Color(1, 0.95, 0.85) },
        uLight2Dir: { value: new THREE.Vector3(-0.6, 0.3, 0.5).normalize() },
        uLight2Color: { value: new THREE.Color(0.4, 0.5, 0.8) },
        uTint: { value: new THREE.Color(0.75, 0.9, 0.95) },
        uFallback: { value: fallback.clone() },
        uTime: { value: 0 },
        uRadius: { value: 1 },
        uExposure: { value: 1 },
      },
    ]),
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      varying vec3 vNormalV;
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vNormalV = normalize(normalMatrix * normal);
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform sampler2D uPortal; uniform float uHasPortal;
      uniform vec4 uParentRect; uniform vec2 uParentPx;
      uniform vec4 uChildRect; uniform vec2 uChildScale;
      uniform sampler2D uEnv; uniform float uEnvIntensity;
      uniform float uGlass, uRefract, uTime, uRadius, uExposure;
      uniform vec3 uLightDir, uLightColor, uLight2Dir, uLight2Color, uTint, uFallback;
      varying vec3 vWorldPos, vNormalW, vNormalV, vLocal;

      float h3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float n3(vec3 x) {
        vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      vec2 equirect(vec3 d) {
        return vec2(atan(d.z, d.x) * 0.15915494 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5);
      }
      vec3 portalAt(vec2 s) {
        vec2 uv = (s - uChildRect.xy) / uChildRect.zw;
        uv = clamp(uv, vec2(0.001), vec2(0.999)) * uChildScale;
        return texture2D(uPortal, uv).rgb;
      }
      void main() {
        vec3 lp = vLocal / uRadius;
        // Subtle imperfections: slow waviness in the blown glass.
        vec3 wob = vec3(n3(lp * 3.1 + 1.7), n3(lp * 3.3 + 9.1), n3(lp * 2.9 + 4.3)) - 0.5;
        vec3 N = normalize(vNormalW + wob * 0.035);
        vec3 V = normalize(cameraPosition - vWorldPos);
        float ndv = clamp(dot(N, V), 0.0, 1.0);
        float rim = 1.0 - ndv;
        float F = 0.035 + 0.965 * pow(rim, 5.0);

        vec2 screen = uParentRect.xy + (gl_FragCoord.xy / uParentPx) * uParentRect.zw;
        vec2 refr = (vNormalV.xy + wob.xy * 0.25) * uRefract * (0.004 + 0.05 * rim * rim);
        vec3 content;
        if (uHasPortal > 0.5) {
          content.r = portalAt(screen - refr * 0.97).r;
          content.g = portalAt(screen - refr).g;
          content.b = portalAt(screen - refr * 1.04).b;
          content *= uExposure;
        } else {
          float g = 0.5 + 0.5 * N.y;
          content = uFallback * (0.35 + 0.65 * g) + uFallback * pow(ndv, 4.0) * 0.6;
        }
        // Thicker glass towards the rim tints and darkens the view slightly.
        content *= mix(vec3(1.0), uTint * 0.85, clamp(rim * rim * 0.9, 0.0, 1.0) * uGlass);

        vec3 R = reflect(-V, N);
        vec3 env = texture2D(uEnv, equirect(R)).rgb * uEnvIntensity;
        float smudge = smoothstep(0.55, 0.8, n3(lp * 7.0 + 3.0)) * 0.35;
        float spec1 = pow(max(dot(R, normalize(uLightDir)), 0.0), 900.0) * 6.0 + pow(max(dot(R, normalize(uLightDir)), 0.0), 60.0) * 0.12;
        float spec2 = pow(max(dot(R, normalize(uLight2Dir)), 0.0), 500.0) * 3.0;
        vec3 spec = uLightColor * spec1 + uLight2Color * spec2;
        vec3 glass = env * F * (1.0 - smudge) + spec * (1.0 - smudge * 0.5) + vec3(0.8, 0.9, 1.0) * smudge * F * 0.2;
        // Bright thin rim where the glass is seen edge-on.
        glass += uTint * pow(rim, 9.0) * 0.35;

        vec3 col = content * (1.0 - F * uGlass) + glass * uGlass;
        gl_FragColor = vec4(col, 1.0);
        #include <fog_fragment>
      }`,
  });
}
