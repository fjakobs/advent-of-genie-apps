import { DE_GLSL } from '../fractal/de.glsl';

export const FULLSCREEN_VS = /* glsl */ `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

/** The ray marcher: primary march, soft shadows, AO, orbit-trap material, one reflection bounce. */
export const MARCH_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform vec2 uRes;
uniform float uFovT;
uniform float uRoll;
uniform vec3 uPalA, uPalB, uPalC, uPalD;
uniform vec4 uMat;       // metal, rough, emissive, emissiveThresh
uniform vec3 uEmissive;
uniform vec3 uLightDir, uLightCol, uAmbCol, uRimCol, uFogCol, uGlowCol;
uniform vec4 uLantern;   // rgb, falloff
uniform vec4 uFog;       // density, glow, trapScale, trapOffset
uniform vec4 uFx;        // beat pulse, reflect, stars, flash
uniform vec4 uQual;      // maxSteps, shadowSteps, reflSteps, detail
uniform float uMaxDist;
uniform vec2 uJitter;
${DE_GLSL}

vec3 pal(float t) {
  return uPalA + uPalB * cos(6.28318 * (uPalC * t + uPalD));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 calcNormal(vec3 p, float h) {
  const vec2 k = vec2(1.0, -1.0);
  return normalize(k.xyy * mapD(p + k.xyy * h) + k.yyx * mapD(p + k.yyx * h) +
                   k.yxy * mapD(p + k.yxy * h) + k.xxx * mapD(p + k.xxx * h));
}

float calcAO(vec3 p, vec3 n, float radius) {
  float occ = 0.0;
  float sca = 1.0;
  for (int i = 0; i < 5; i++) {
    float h = radius * (0.05 + 0.95 * float(i) / 4.0);
    float d = mapD(p + h * n);
    occ += (h - d) * sca;
    sca *= 0.8;
  }
  return clamp(1.0 - 1.6 * occ / radius, 0.0, 1.0);
}

float softShadow(vec3 ro, vec3 rd, float mint, float maxt, float k) {
  float res = 1.0;
  float t = mint;
  int n = int(uQual.y);
  for (int i = 0; i < 48; i++) {
    if (i >= n) break;
    float h = mapD(ro + rd * t);
    res = min(res, k * h / t);
    t += clamp(h, mint * 0.5, maxt * 0.08);
    if (res < 0.003 || t > maxt) break;
  }
  return clamp(res, 0.0, 1.0);
}

vec3 envColor(vec3 rd) {
  float sun = max(dot(rd, uLightDir), 0.0);
  vec3 col = uFogCol * (0.6 + 0.4 * rd.y);
  col += uLightCol * (pow(sun, 8.0) * 0.06 + pow(sun, 64.0) * 0.3) * clamp(uFog.x * 3.0, 0.0, 1.0);
  return col;
}

vec3 starField(vec3 rd) {
  vec3 acc = vec3(0.0);
  for (int l = 0; l < 2; l++) {
    float sc = l == 0 ? 180.0 : 420.0;
    vec3 q = rd * sc;
    vec3 id = floor(q);
    vec3 f = fract(q) - 0.5;
    float h = hash12(id.xy + id.z * 17.31 + float(l) * 3.7);
    if (h > 0.985) {
      float tw = 0.6 + 0.4 * sin(uTime * (1.0 + h * 6.0) + h * 40.0);
      acc += vec3(0.75, 0.85, 1.0) * smoothstep(0.22, 0.0, length(f)) * tw * (h - 0.985) * 60.0;
    }
  }
  return acc;
}

struct Hit { float t; float steps; bool hit; };

Hit march(vec3 ro, vec3 rd, int maxSteps, float pixA, float tMax) {
  Hit h;
  h.t = 0.0; h.steps = 0.0; h.hit = false;
  float t = 0.0;
  for (int i = 0; i < 300; i++) {
    if (i >= maxSteps) break;
    float d = mapD(ro + rd * t);
    float eps = max(t * pixA * uQual.w, 2e-6);
    if (d < eps) { h.hit = true; break; }
    t += d * 0.92;
    h.steps += 1.0;
    if (t > tMax) break;
  }
  h.t = t;
  return h;
}

vec3 surfaceColor(vec3 p, vec3 n, vec3 rd, float t, vec4 trap, float mat, float pixA, bool full,
                  out vec3 albedoOut, out float metalOut) {
  float tv = uFog.z * log(trap.w + 1e-4) * 0.25 + trap.x * 0.35 + uFog.w + mat * 0.35;
  vec3 albedo = clamp(pal(tv), 0.0, 1.0);
  albedo *= 0.55 + 0.45 * smoothstep(0.0, 0.5, trap.z);
  float metal = uMat.x;
  float rough = uMat.y;
  vec3 L = uLightDir;
  float eps = max(t * pixA, 1e-5);
  float sh = 1.0;
  float ao = 1.0;
  float dif = clamp(dot(n, L), 0.0, 1.0);
  float scale = max(t, 0.02);
  if (full) {
    ao = calcAO(p, n, clamp(scale * 0.03, 0.0002, 0.2));
    if (dif > 0.0) sh = softShadow(p + n * eps * 3.0, L, max(eps * 4.0, scale * 0.002), scale * 4.0, 10.0);
  } else {
    ao = clamp(0.5 + 0.5 * n.y, 0.0, 1.0);
  }
  vec3 H = normalize(L - rd);
  float shin = mix(800.0, 10.0, rough);
  float spe = pow(clamp(dot(n, H), 0.0, 1.0), shin) * (shin + 8.0) / 25.0;
  float fre = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 5.0);
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  vec3 F = F0 + (1.0 - F0) * fre;
  vec3 col = vec3(0.0);
  col += albedo * (1.0 - metal) * uLightCol * dif * sh;
  col += albedo * mix(0.35, 1.0, 1.0 - metal) * uAmbCol * ao * (0.55 + 0.45 * n.y);
  col += uLightCol * spe * F * dif * sh;
  // Lantern: soft light carried with the camera — deep falloff gives depth and scale.
  float lan = clamp(dot(n, -rd), 0.0, 1.0);
  float fall = 1.0 / (1.0 + uLantern.w * t * t);
  col += (albedo * (1.0 - metal * 0.6) + F * 0.5) * uLantern.rgb * lan * fall * ao;
  col += uRimCol * fre * ao * 0.9;
  // Emissive veins from the orbit trap: thin lines glow, swelling slowly (uFx.x is a slow breath).
  float vein = 1.0 - smoothstep(0.0, uMat.w, trap.w);
  col += uEmissive * uMat.z * vein * vein * (0.7 + 0.9 * uFx.x) * mix(1.0, ao, 0.5);
  albedoOut = albedo;
  metalOut = metal;
  return col * mix(1.0, ao, 0.65);
}

void main() {
  vec2 frag = gl_FragCoord.xy + uJitter;
  vec2 uv = (2.0 * frag - uRes) / uRes.y;
  float cr = cos(uRoll), sr = sin(uRoll);
  uv = mat2(cr, sr, -sr, cr) * uv;
  vec3 rd = normalize(uCamRot * vec3(uv * uFovT, 1.0));
  vec3 ro = uCamPos;
  float pixA = 2.0 * uFovT / uRes.y;

  Hit h = march(ro, rd, int(uQual.x), pixA, uMaxDist);
  vec3 col;
  float fogAmt;
  if (h.hit) {
    vec3 p = ro + rd * h.t;
    vec4 trap; float mat;
    sceneDE(p, trap, mat);
    vec3 n = calcNormal(p, max(h.t * pixA * 0.5, 1e-6));
    vec3 albedo; float metal;
    col = surfaceColor(p, n, rd, h.t, trap, mat, pixA, true, albedo, metal);
    // One reflection bounce for metal and ice.
    float refl = uFx.y;
    if (refl > 0.01 && uQual.z > 0.5) {
      vec3 rr = reflect(rd, n);
      float fre = pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 3.0);
      vec3 F = mix(vec3(0.04), albedo, metal) + (1.0 - mix(vec3(0.04), albedo, metal)) * fre;
      float eps = max(h.t * pixA, 1e-5);
      vec3 ro2 = p + n * eps * 4.0;
      Hit h2 = march(ro2, rr, int(uQual.z), pixA * 2.0, h.t * 3.0 + 0.5);
      vec3 rc;
      if (h2.hit) {
        vec3 p2 = ro2 + rr * h2.t;
        vec4 tr2; float m2;
        sceneDE(p2, tr2, m2);
        vec3 n2 = calcNormal(p2, max((h.t + h2.t) * pixA, 1e-5));
        vec3 a2; float me2;
        rc = surfaceColor(p2, n2, rr, h.t + h2.t, tr2, m2, pixA, false, a2, me2);
        rc = mix(rc, uFogCol, 1.0 - exp(-h2.t * uFog.x * 1.2));
      } else {
        rc = envColor(rr);
      }
      col += rc * F * refl * (1.0 - uMat.y * 0.7);
    }
    fogAmt = 1.0 - exp(-h.t * uFog.x);
  } else {
    col = vec3(0.0);
    fogAmt = 1.0;
  }
  vec3 fogC = envColor(rd);
  if (!h.hit && uFx.z > 0.0) fogC += starField(rd) * uFx.z;
  col = mix(col, fogC, fogAmt);
  // Near-miss glow: step count approximates how much fractal dust the ray grazed.
  float g = h.steps / max(uQual.x, 1.0);
  col += uGlowCol * uFog.y * g * g * (1.0 + uFx.x * 0.8);
  fragColor = vec4(max(col, 0.0), h.t);
}
`;

export const BRIGHT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
void main() {
  vec3 a = texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  vec3 b = texture(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  vec3 c = texture(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  vec3 d = texture(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  // Karis average suppresses fireflies.
  float wa = 1.0 / (1.0 + max(a.r, max(a.g, a.b)));
  float wb = 1.0 / (1.0 + max(b.r, max(b.g, b.b)));
  float wc = 1.0 / (1.0 + max(c.r, max(c.g, c.b)));
  float wd = 1.0 / (1.0 + max(d.r, max(d.g, d.b)));
  vec3 col = (a * wa + b * wb + c * wc + d * wd) / (wa + wb + wc + wd);
  float br = max(col.r, max(col.g, col.b));
  float soft = clamp(br - 0.55, 0.0, 0.9);
  soft = soft * soft / 3.6;
  float contrib = max(soft, br - 1.0) / max(br, 1e-4);
  fragColor = vec4(col * contrib, 1.0);
}
`;

export const DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
void main() {
  vec3 c = texture(uSrc, vUv).rgb * 4.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  fragColor = vec4(c / 8.0, 1.0);
}
`;

export const UP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uSrc;
uniform sampler2D uBase;
uniform vec2 uTexel;
void main() {
  vec3 c = vec3(0.0);
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(0.0, -1.0)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, 0.0)).rgb * 2.0;
  c += texture(uSrc, vUv).rgb * 4.0;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, 0.0)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture(uSrc, vUv + uTexel * vec2(0.0, 1.0)).rgb * 2.0;
  c += texture(uSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  fragColor = vec4(c / 16.0 + texture(uBase, vUv).rgb, 1.0);
}
`;

/** Final composite: bloom, chromatic aberration, ACES tone mapping, vignette, grain, flashes. */
export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform vec4 uPost;   // exposure, bloom, vignette, grain
uniform vec4 uPost2;  // chroma, flash, time, fade (0 = black)
uniform vec2 uOutRes;

vec3 aces(vec3 x) {
  const mat3 m1 = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 m2 = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  vec3 v = m1 * x;
  vec3 a = v * (v + 0.0245786) - 0.000090537;
  vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
  return clamp(m2 * (a / b), 0.0, 1.0);
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}

void main() {
  vec2 uv = vUv;
  vec2 dir = uv - 0.5;
  float ca = uPost2.x;
  vec3 col;
  col.r = texture(uScene, uv - dir * ca).r;
  col.g = texture(uScene, uv).g;
  col.b = texture(uScene, uv + dir * ca).b;
  vec3 bloom = texture(uBloom, uv).rgb;
  col += bloom * uPost.y;
  col += vec3(0.9, 0.95, 1.0) * uPost2.y;
  col *= uPost.x;
  col = aces(col);
  // Filmic S-curve for deep blacks and punchy highlights.
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.45);
  float vig = 1.0 - uPost.z * pow(length(dir * vec2(1.0, 0.85)) * 1.25, 2.6);
  col *= clamp(vig, 0.0, 1.0);
  col = pow(col, vec3(1.0 / 2.2));
  float gr = hash(uv * uOutRes + fract(uPost2.z * 7.13) * 100.0) - 0.5;
  col += gr * uPost.w;
  col *= uPost2.w;
  fragColor = vec4(col, 1.0);
}
`;
