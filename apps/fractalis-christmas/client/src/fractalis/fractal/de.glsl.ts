/**
 * GLSL distance estimators. Mirrored exactly (minus the warp) by `de.ts` on the CPU, which the
 * camera choreography uses to validate paths and keep the lens out of the geometry.
 */
export const DE_GLSL = /* glsl */ `
uniform float uTime;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uMorph;
uniform vec4 uBox;    // scale, minR, fixedR, foldLimit
uniform vec4 uBox2;   // twist (incl. ticks), iterations
uniform vec4 uBulb;   // power, iterations, pulse, phase
uniform vec4 uJulia;  // c.xyz, mix
uniform vec4 uSnow;   // amount, thickness, spin angle, scale
uniform vec4 uNest;   // amount, outer scale, hole radius
uniform vec4 uWarp;   // amount, beat pulse
const int MAX_BOX_IT = 16;
const int MAX_BULB_IT = 12;
const float PI = 3.14159265359;

float deBoxRaw(vec3 p, inout vec4 trap) {
  vec3 z = p;
  float dr = 1.0;
  float s = uBox.x;
  float mr2 = uBox.y * uBox.y;
  float fr2 = uBox.z * uBox.z;
  float fl = uBox.w;
  vec3 c = mix(p, uJulia.xyz, uJulia.w);
  float cs = cos(uBox2.x), sn = sin(uBox2.x);
  mat2 rot = mat2(cs, sn, -sn, cs);
  int n = int(floor(uBox2.y));
  float fr = uBox2.y - float(n);
  float dPrev = length(z);
  float dOut = dPrev;
  for (int i = 0; i < MAX_BOX_IT; i++) {
    z = clamp(z, -fl, fl) * 2.0 - z;
    float r2 = dot(z, z);
    float k = clamp(fr2 / max(r2, 1e-9), 1.0, fr2 / mr2);
    z *= k; dr *= k;
    z.xz = rot * z.xz;
    z = z * s + c;
    dr = dr * abs(s) + 1.0;
    if (i >= 1) trap = min(trap, vec4(abs(z), r2));
    if (i == n - 1) dPrev = length(z) / abs(dr);
    if (i >= n) { dOut = length(z) / abs(dr); break; }
  }
  return mix(dPrev, dOut, fr);
}

vec3 snowFold(vec3 p, float spin) {
  float a = atan(p.y, p.x) + spin;
  float r = length(p.xy);
  const float SECTOR = PI / 3.0;
  a = mod(a + SECTOR * 0.5, SECTOR) - SECTOR * 0.5;
  a = abs(a);
  return vec3(r * cos(a), r * sin(a), p.z);
}

float sdSeg2(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

// 2D dendrite silhouette in the folded sector (x along the arm): arm + 60° side branches + core.
float snowMask(vec2 q) {
  const float R = 2.4;
  float d = sdSeg2(q, vec2(0.0), vec2(R, 0.0)) - mix(0.16, 0.05, clamp(q.x / R, 0.0, 1.0));
  const vec2 BR = vec2(0.5, 0.8660254);
  for (int i = 0; i < 4; i++) {
    float x0 = 0.55 + float(i) * 0.45;
    float L = 0.85 - float(i) * 0.17;
    d = min(d, sdSeg2(q, vec2(x0, 0.0), vec2(x0, 0.0) + BR * L) - 0.045);
  }
  d = min(d, length(q) - 0.5);
  return d;
}

// Mandelbox, optionally folded into a hexagonal snowflake slab.
float deBoxScene(vec3 p, inout vec4 trap) {
  float sc = uSnow.w;
  vec3 q = p / sc;
  vec3 f = q;
  if (uSnow.x > 0.001) {
    f = snowFold(q, uSnow.z);
    q = mix(q, f, uSnow.x);
  }
  float d = deBoxRaw(q, trap);
  if (uSnow.x > 0.001) {
    d = max(d, abs(q.z) - uSnow.y);
    d = max(d, snowMask(f.xy) - (1.0 - uSnow.x) * 12.0);
  }
  return d * sc;
}

float deBulb(vec3 p, inout vec4 trap) {
  vec3 z = p;
  float dr = 1.0;
  float r = length(z);
  float power = uBulb.x + uBulb.z * sin(uTime * 0.7) + uWarp.y * uBulb.z * 0.35;
  vec3 c = mix(p, uJulia.xyz, uJulia.w);
  int n = int(uBulb.y + 0.5);
  for (int i = 0; i < MAX_BULB_IT; i++) {
    if (i >= n) break;
    r = length(z);
    if (r > 2.0) break;
    float theta = acos(clamp(z.y / max(r, 1e-6), -1.0, 1.0)) + uBulb.w;
    float phi = atan(z.z, z.x);
    dr = pow(r, power - 1.0) * power * dr + 1.0;
    float zr = pow(r, power);
    theta *= power;
    phi *= power;
    z = zr * vec3(sin(theta) * cos(phi), cos(theta), sin(theta) * sin(phi)) + c;
    if (i >= 1) trap = min(trap, vec4(abs(z), r * r));
    r = length(z);
  }
  return 0.5 * log(max(r, 1e-6)) * r / dr;
}

// Full scene. mat: 0 = primary world, 1 = the enclosing finale snowflake.
float sceneDE(vec3 p, out vec4 trap, out float mat) {
  trap = vec4(1e10);
  mat = 0.0;
  float lip = 1.0;
  if (uWarp.x > 0.001) {
    // Dimensional vortex: space twists around the view axis, more strongly with depth.
    vec3 rel = p - uCamPos;
    vec3 f = uCamRot[2];
    float along = dot(rel, f);
    float rate = uWarp.x * 1.6;
    float ang = rate * along;
    float ca = cos(ang), sa = sin(ang);
    rel = rel * ca + cross(f, rel) * sa + f * dot(f, rel) * (1.0 - ca);
    p = uCamPos + rel;
    lip = 1.0 + rate * length(rel - f * dot(rel, f));
  }
  float d;
  float m = uMorph;
  if (m < 0.001) {
    d = deBoxScene(p, trap);
  } else if (m > 0.999) {
    d = deBulb(p, trap);
  } else {
    vec4 t1 = vec4(1e10);
    vec4 t2 = vec4(1e10);
    float d1 = deBoxScene(p, t1);
    float d2 = deBulb(p, t2);
    float k = smoothstep(0.0, 1.0, m);
    d = mix(d1, d2, k);
    trap = mix(t1, t2, k);
  }
  if (uNest.x > 0.001) {
    float S = uNest.y;
    vec4 tt = vec4(1e10);
    vec3 q = snowFold(p / S, uSnow.z);
    float ds = max(max(deBoxRaw(q, tt), abs(q.z) - uSnow.y), snowMask(q.xy)) * S;
    ds = max(ds, uNest.z - length(p));
    ds += (1.0 - uNest.x) * S * 3.0;
    if (ds < d) { d = ds; trap = tt; mat = 1.0; }
  }
  return d / lip;
}

float mapD(vec3 p) {
  vec4 t; float m;
  return sceneDE(p, t, m);
}
`;
