// GLSL for the Earth, clouds, scattering atmosphere, procedural aurora and starfield.
// The aurora is illustrative: its oval size, brightness and width are driven only by Kp
// around an approximate geomagnetic dipole axis. It is not measured intensity or a forecast.

const noise = /* glsl */ `
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0; float a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * vnoise(p); p *= 2.03; a *= 0.5; }
  return v;
}
`;

// Oval geometry (magnetic latitude, degrees) as a function of Kp. Illustrative:
// centre ≈ 71° at Kp 0 expanding equatorward to ≈ 56° at Kp 9, wider and brighter with Kp.
const auroraCommon = /* glsl */ `
uniform float uKp;
uniform float uTime;
uniform vec3 uPole;
uniform vec3 uRef;
uniform vec3 uSunDir;
float ovalCenterDeg(float kp, float dayness) { return 71.0 - 1.7 * kp + 3.5 * dayness; }
float ovalWidthDeg(float kp) { return 2.2 + 0.85 * kp; }
float brightness(float kp) { return 0.3 + 1.0 * (kp / 9.0); }
// Returns (band intensity 0..1, signed offset in widths, magnetic longitude).
vec3 auroraBand(vec3 d) {
  float sinLat = dot(d, uPole);
  float hemi = sinLat >= 0.0 ? 1.0 : -1.0;
  float mlat = degrees(asin(clamp(abs(sinLat), 0.0, 1.0)));
  vec3 perp = normalize(d - sinLat * uPole + 1e-5);
  vec3 ref2 = cross(uPole, uRef);
  float mlon = atan(dot(perp, ref2), dot(perp, uRef));
  vec3 sunPerp = uSunDir - dot(uSunDir, uPole) * uPole;
  float dayness = dot(perp, normalize(sunPerp + 1e-5));
  float c = ovalCenterDeg(uKp, dayness);
  float w = ovalWidthDeg(uKp);
  float wobble = (fbm(vec2(mlon * 3.0 + hemi * 7.0, uTime * 0.08)) - 0.5) * (2.0 + 0.3 * uKp)
               + sin(mlon * 9.0 + uTime * 0.25) * 0.6;
  float x = (mlat - c - wobble) / w;
  // Northern oval only: the southern aurora is left out on purpose (it distracted from the view).
  float north = smoothstep(0.0, 0.2, sinLat);
  return vec3(exp(-x * x * 2.2) * north, x, mlon);
}
`;

export const earthVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  vUv = uv;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const earthFragment = /* glsl */ `
${noise}
${auroraCommon}
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform sampler2D waterMap;
uniform sampler2D topoMap;
uniform sampler2D cloudMap;
uniform float uCityBoost;
uniform float uCloudOffset;
uniform float uBump;
uniform float uCloudShadow;
uniform float uGlint;
uniform float uGroundGlow;
uniform float uReveal;
uniform float uCityWarmth;
uniform float uCityDusk;
uniform float uCityDay;
uniform float uNightLand;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;

vec2 dirToUv(vec3 q) {
  float lat = asin(clamp(q.y, -1.0, 1.0));
  float phi = atan(q.z, -q.x);
  return vec2(fract(phi / 6.28318530718), 0.5 + lat / 3.14159265359);
}

void main() {
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vPosW);
  float ndl = dot(n, uSunDir);
  float day = smoothstep(-0.08, 0.16, ndl);
  vec3 dayCol = texture2D(dayMap, vUv).rgb;
  vec3 nightCol = texture2D(nightMap, vUv).rgb;
  float water = texture2D(waterMap, vUv).r;

  // Tangent frame (east, north) for terrain relief and ocean waves.
  vec3 east = cross(vec3(0.0, 1.0, 0.0), n);
  float el = length(east);
  east = el > 1e-4 ? east / el : vec3(1.0, 0.0, 0.0);
  vec3 north = cross(n, east);

  // Terrain relief from the elevation map (land only): mountains catch the low sun.
  vec2 tx = vec2(1.0 / 2048.0, 1.0 / 1024.0);
  float hL = texture2D(topoMap, vUv - vec2(tx.x, 0.0)).r;
  float hR = texture2D(topoMap, vUv + vec2(tx.x, 0.0)).r;
  float hD = texture2D(topoMap, vUv - vec2(0.0, tx.y)).r;
  float hU = texture2D(topoMap, vUv + vec2(0.0, tx.y)).r;
  vec3 nb = normalize(n - uBump * ((hR - hL) * east + (hU - hD) * north) * (1.0 - water));
  float ndlB = dot(nb, uSunDir);

  // Cloud shadows: sample the cloud layer toward the sun.
  vec2 cuv = dirToUv(normalize(n + uSunDir * 0.012));
  // No fract(): the cloud map repeats horizontally. Gradients come from the continuous mesh UVs,
  // because the atan() seam at the date line would otherwise pick the blurriest mip level there.
  cuv.x += uCloudOffset;
  float cloudShadow = 1.0 - uCloudShadow * textureGrad(cloudMap, cuv, dFdx(vUv), dFdy(vUv)).a * day;

  vec3 lit = dayCol * (max(ndlB, 0.0) * 1.3 + 0.01) * cloudShadow;

  // Ocean: rippled sun glint plus soft sheen.
  vec2 wuv = vUv * vec2(1600.0, 800.0);
  vec2 w = vec2(vnoise(wuv + uTime * 0.6), vnoise(wuv * 1.31 - uTime * 0.5)) - 0.5;
  vec3 nw = normalize(n + (w.x * east + w.y * north) * 0.07);
  vec3 h = normalize(uSunDir + v);
  float glint = pow(max(dot(nw, h), 0.0), 900.0) * uGlint + pow(max(dot(n, h), 0.0), 60.0) * 0.015;
  lit += vec3(1.0, 0.9, 0.75) * glint * water * smoothstep(0.0, 0.15, ndl) * cloudShadow;

  // Night side: Black Marble city lights switch on gradually as each place passes into dusk,
  // in warm sodium gold that whitens toward the brightest city cores.
  float lights = max(nightCol.r, max(nightCol.g, nightCol.b));
  // Lights fade out gradually into early/late daylight (sun low above the horizon), not at sunset.
  float cityLo = -0.16 * uCityDusk;
  float cityOn = 1.0 - smoothstep(cityLo, max(uCityDay, cityLo + 0.01), ndl);
  vec3 hue = mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.88, 0.72), smoothstep(0.45, 1.0, lights));
  hue = mix(vec3(1.0, 0.96, 0.9), hue, uCityWarmth);
  vec3 city = hue * pow(lights, 2.0) * uCityBoost * cityOn;
  vec3 nightBase = dayCol * uNightLand + vec3(0.001, 0.002, 0.006);
  vec3 ab = auroraBand(n);
  float snow = smoothstep(0.35, 0.9, dot(dayCol, vec3(0.333)));
  vec3 glow = vec3(0.12, 0.85, 0.42) * ab.x * brightness(uKp) * (0.05 + 0.35 * snow) * uGroundGlow;
  vec3 col = mix(nightBase + glow, lit, day) + city;
  // Subtle warm twilight band along the terminator (sunset light grazing the surface).
  float twilight = exp(-pow((ndl - 0.01) / 0.07, 2.0));
  col += vec3(0.85, 0.42, 0.2) * twilight * 0.035 * (0.4 + 0.6 * dot(dayCol, vec3(0.333)));
  col *= uReveal;

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const cloudFragment = /* glsl */ `
uniform sampler2D cloudMap;
uniform float uCloudOffset;
uniform float uCloudOpacity;
uniform vec3 uSunDir;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPosW;
void main() {
  // The cloud map repeats horizontally; wrapping with fract() here would leave a visible seam.
  vec2 uv = vec2(vUv.x + uCloudOffset, vUv.y);
  float a = texture2D(cloudMap, uv).a;
  vec3 n = normalize(vNormalW);
  vec3 v = normalize(cameraPosition - vPosW);
  float ndl = dot(n, uSunDir);
  float day = smoothstep(-0.14, 0.22, ndl);
  vec3 sunCol = mix(vec3(1.0, 0.5, 0.28), vec3(1.0, 0.98, 0.95), smoothstep(0.0, 0.35, ndl));
  vec3 col = sunCol * (0.06 + 1.15 * max(ndl, 0.0)) * day + vec3(0.003, 0.005, 0.01);
  a *= mix(1.0, 0.55, pow(1.0 - max(dot(n, v), 0.0), 2.0));
  gl_FragColor = vec4(col, a * uCloudOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const atmosphereVertex = /* glsl */ `
varying vec3 vPosW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Single-scattering Rayleigh + Mie, ray-marched. Atmosphere thickness is exaggerated ~5x for visibility.
export const atmosphereFragment = /* glsl */ `
uniform vec3 uSunDir;
uniform float uTop;
uniform float uSunI;
varying vec3 vPosW;
const float RE = 1.0;
const float HR = 0.008;
const float HM = 0.0024;
const vec3 BR = vec3(5.8, 13.5, 33.1);
const float BM = 10.5;
vec2 raySphere(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vPosW - cameraPosition);
  vec2 a = raySphere(ro, rd, uTop);
  if (a.x > a.y || a.y < 0.0) discard;
  vec2 e = raySphere(ro, rd, RE);
  float t0 = max(a.x, 0.0);
  float t1 = a.y;
  if (e.x < e.y && e.x > 0.0) t1 = min(t1, e.x);
  const int N = 16;
  float ds = (t1 - t0) / float(N);
  vec3 sumR = vec3(0.0);
  vec3 sumM = vec3(0.0);
  float odR = 0.0;
  float odM = 0.0;
  for (int i = 0; i < N; i++) {
    vec3 p = ro + rd * (t0 + ds * (float(i) + 0.5));
    float hgt = length(p) - RE;
    float dR = exp(-hgt / HR) * ds;
    float dM = exp(-hgt / HM) * ds;
    odR += dR;
    odM += dM;
    vec2 le = raySphere(p, uSunDir, RE);
    if (le.x < le.y && le.x > 0.0) continue; // in Earth's shadow
    vec2 l = raySphere(p, uSunDir, uTop);
    float ls = l.y / 4.0;
    float lR = 0.0;
    float lM = 0.0;
    for (int j = 0; j < 4; j++) {
      vec3 q = p + uSunDir * ls * (float(j) + 0.5);
      float hq = length(q) - RE;
      lR += exp(-hq / HR) * ls;
      lM += exp(-hq / HM) * ls;
    }
    vec3 tau = BR * (odR + lR) + BM * 1.1 * (odM + lM);
    vec3 att = exp(-tau);
    sumR += dR * att;
    sumM += dM * att;
  }
  float mu = dot(rd, uSunDir);
  float pR = 3.0 / (16.0 * 3.14159265) * (1.0 + mu * mu);
  float g = 0.76;
  float pM = 3.0 / (8.0 * 3.14159265) * ((1.0 - g * g) * (1.0 + mu * mu)) / ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));
  vec3 col = uSunI * (sumR * BR * pR + sumM * BM * pM);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const auroraShellVertex = /* glsl */ `
varying vec3 vDir;
varying vec3 vPosW;
varying vec3 vNormalW;
void main() {
  vDir = normalize(position);
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const auroraShellFragment = /* glsl */ `
${noise}
${auroraCommon}
varying vec3 vDir;
varying vec3 vPosW;
varying vec3 vNormalW;
void main() {
  vec3 ab = auroraBand(normalize(vDir));
  float x = ab.y;
  float mlon = ab.z;
  float t = uTime;
  float rays = 0.35 + 0.65 * pow(fbm(vec2(mlon * 70.0 + t * 0.4, t * 0.12)), 2.0) * 2.2;
  float pulse = 0.75 + 0.25 * sin(t * 0.7 + mlon * 3.0 + fbm(vec2(mlon * 5.0, t * 0.1)) * 6.0);
  float dz = (x + 1.6) / 2.5;
  float diffuse = exp(-dz * dz) * 0.05;
  float night = mix(1.0, 0.25, smoothstep(-0.2, 0.5, dot(normalize(vNormalW), uSunDir)));
  float a = clamp((ab.x * rays * pulse + diffuse) * brightness(uKp) * night, 0.0, 1.5);
  vec3 green = vec3(0.18, 1.0, 0.55);
  vec3 violet = vec3(0.62, 0.30, 1.0);
  vec3 pink = vec3(0.95, 0.35, 0.65);
  vec3 col = mix(green, violet, smoothstep(-0.4, 1.4, -x));
  col = mix(col, pink, smoothstep(0.6, 1.4, x) * 0.6);
  vec3 v = normalize(cameraPosition - vPosW);
  float facing = smoothstep(0.0, 0.25, dot(normalize(vNormalW), v));
  gl_FragColor = vec4(col * a * facing, a * facing);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Vertical curtains: ribbons (u = magnetic longitude, v = height) standing on the oval.
export const auroraCurtainVertex = /* glsl */ `
${noise}
${auroraCommon}
uniform float uHemi;
uniform float uLayer;
varying vec2 vUv2;
varying float vNight;
varying float vFacing;
void main() {
  float phi = uv.x * 6.28318530718;
  vec3 e1 = uRef;
  vec3 e2 = cross(uPole, uRef);
  vec3 horiz = cos(phi) * e1 + sin(phi) * e2;
  vec3 sunPerp = uSunDir - dot(uSunDir, uPole) * uPole;
  float dayness = dot(horiz, normalize(sunPerp + 1e-5));
  float w = ovalWidthDeg(uKp);
  float wobble = (fbm(vec2(phi * 3.0 + uHemi * 7.0, uTime * 0.08)) - 0.5) * (2.0 + 0.3 * uKp)
               + sin(phi * 9.0 + uTime * 0.25) * 0.6;
  float fold = sin(phi * 23.0 + uLayer * 2.1 + uTime * 0.4) * 0.35 * (0.6 + 0.1 * uKp)
             + (fbm(vec2(phi * 18.0 + uLayer * 5.0, uTime * 0.15)) - 0.5) * 1.2;
  float latDeg = ovalCenterDeg(uKp, dayness) + wobble + (uLayer - 1.0) * w * 0.45 + fold;
  float lat = radians(latDeg);
  vec3 dir = normalize(cos(lat) * horiz + sin(lat) * uPole * uHemi);
  float height = (0.022 + 0.006 * uKp) * (1.0 - 0.18 * abs(uLayer - 1.0));
  vec3 p = dir * (1.011 + uv.y * height);
  vUv2 = uv;
  vNight = mix(1.0, 0.15, smoothstep(-0.2, 0.5, dot(dir, uSunDir)));
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vFacing = smoothstep(-0.15, 0.2, dot(dir, normalize(cameraPosition - wp.xyz)));
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const auroraCurtainFragment = /* glsl */ `
${noise}
${auroraCommon}
uniform float uLayer;
varying vec2 vUv2;
varying float vNight;
varying float vFacing;
void main() {
  float u = vUv2.x;
  float h = vUv2.y;
  float rays = pow(fbm(vec2(u * 640.0 + uTime * 0.8 + uLayer * 13.0, uTime * 0.2)), 2.5) * 3.2;
  float fold = 0.55 + 0.45 * sin(u * 140.0 + uTime * 1.1 + fbm(vec2(u * 40.0, uTime * 0.25)) * 7.0);
  float pulse = 0.7 + 0.3 * sin(uTime * 1.7 + u * 30.0 + uLayer * 2.0);
  float vertical = smoothstep(0.0, 0.035, h) * exp(-h * 2.4);
  // Altitude colours: thin pink lower fringe, bright green core, red and violet tops.
  vec3 pink = vec3(0.95, 0.35, 0.65);
  vec3 green = vec3(0.25, 1.0, 0.55);
  vec3 red = vec3(0.95, 0.22, 0.32);
  vec3 violet = vec3(0.55, 0.3, 1.0);
  vec3 top = mix(red, violet, smoothstep(0.65, 1.0, h));
  vec3 col = mix(pink, green, smoothstep(0.0, 0.07, h));
  col = mix(col, top, smoothstep(0.3, 0.8, h));
  float layerGain = abs(uLayer - 1.0) < 0.5 ? 1.0 : 0.6;
  float a = rays * fold * pulse * vertical * brightness(uKp) * vNight * vFacing * 0.85 * layerGain;
  gl_FragColor = vec4(col * a, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Volumetric aurora: ray-marched emission between ~75 km and ~480 km (heights exaggerated
// slightly for visibility). Green oxygen layer low and bright, diffuse red glow above,
// vertical rays and folded sheets. Seen at the limb it brightens like the view from orbit.
export const auroraVolumeVertex = /* glsl */ `
varying vec3 vPosW;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vPosW = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const auroraVolumeFragment = /* glsl */ `
${noise}
${auroraCommon}
uniform float uInner;
uniform float uOuter;
uniform float uGain;
uniform float uRed;
uniform float uPink;
varying vec3 vPosW;
vec2 raySphereA(vec3 ro, vec3 rd, float r) {
  float b = dot(ro, rd);
  float c = dot(ro, ro) - r * r;
  float h = b * b - c;
  if (h < 0.0) return vec2(1e9, -1e9);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}
void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vPosW - cameraPosition);
  vec2 o = raySphereA(ro, rd, uOuter);
  if (o.x > o.y || o.y < 0.0) discard;
  vec2 e = raySphereA(ro, rd, 1.0);
  float t0 = max(o.x, 0.0);
  float t1 = o.y;
  if (e.x < e.y && e.x > 0.0) t1 = min(t1, e.x);
  const int N = 56;
  float ds = (t1 - t0) / float(N);
  float t = t0 + ds * hash(gl_FragCoord.xy + fract(uTime));
  float thick = uOuter - uInner;
  float bright = brightness(uKp);
  float minLat = ovalCenterDeg(uKp, 1.0) - 3.5 * ovalWidthDeg(uKp) - 4.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < N; i++) {
    vec3 p = ro + rd * t;
    t += ds;
    float r = length(p);
    float h = (r - uInner) / thick;
    if (h < 0.0 || h > 1.0) continue;
    vec3 d = p / r;
    float mlatQuick = degrees(asin(clamp(abs(dot(d, uPole)), 0.0, 1.0)));
    if (mlatQuick < minLat) continue;
    if (dot(d, uPole) < 0.0) continue;  // northern oval only
    vec3 ab = auroraBand(d);
    if (ab.x < 0.02) continue;
    float mlon = ab.z;
    // Vertical rays: noise varies along the oval and only slowly with height.
    float rays = pow(fbm(vec2(mlon * 110.0 + uTime * 0.35, h * 0.8 + uTime * 0.08)), 2.2) * 2.6;
    // Folded sheets across the band.
    float sheet = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(ab.y * 7.0 + sin(mlon * 14.0 + uTime * 0.3) * 2.0 + uTime * 0.4), 3.0);
    float pulse = 0.8 + 0.2 * sin(uTime * 1.3 + mlon * 4.0);
    float night = mix(1.0, 0.18, smoothstep(-0.15, 0.4, dot(d, uSunDir)));
    float base = ab.x * night * bright * pulse;
    // Vertical emission profile.
    float green = smoothstep(0.0, 0.05, h) * exp(-h * 6.5);
    float pinkEdge = smoothstep(0.0, 0.015, h) * (1.0 - smoothstep(0.015, 0.05, h));
    float red = smoothstep(0.08, 0.35, h) * exp(-(h - 0.45) * (h - 0.45) * 5.0);
    vec3 em = vec3(0.06, 1.0, 0.28) * green * rays * sheet * 1.6
            + vec3(0.95, 0.3, 0.7) * pinkEdge * rays * 0.35 * uPink
            + vec3(0.85, 0.1, 0.18) * red * (0.35 + 0.65 * sqrt(rays)) * (0.03 + 0.012 * uKp) * uRed
            + vec3(0.5, 0.25, 1.0) * smoothstep(0.55, 1.0, h) * rays * 0.06;
    acc += em * base * ds;
  }
  vec3 col = acc * uGain;
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export const starVertex = /* glsl */ `
attribute float aSize;
attribute float aSeed;
uniform float uTime;
uniform float uPixelRatio;
varying float vTw;
void main() {
  vTw = 0.65 + 0.35 * sin(uTime * (0.6 + aSeed * 1.8) + aSeed * 40.0);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPixelRatio;
  gl_Position = projectionMatrix * mv;
}
`;

export const starFragment = /* glsl */ `
varying float vTw;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c);
  float a = smoothstep(0.5, 0.0, d) * vTw;
  gl_FragColor = vec4(vec3(0.86, 0.9, 1.0) * a, a);
}
`;

// City-light particles: one GPU point per weighted Black Marble sample (BufferGeometry + Points).
// Positions are lat/lon on the same equirectangular grid as the textures, lifted a few km so they
// parallax slightly against the surface. They assemble from space in the intro (uIntro), switch on
// with the night side, and fade at the limb; the Earth's depth buffer occludes the far side.
export const cityVertex = /* glsl */ `
attribute vec2 aLL;    // normalized lon, lat (0..1)
attribute vec2 aData;  // normalized intensity, random seed
uniform vec3 uSunDir;
uniform float uPixelRatio;
uniform float uIntro;    // 0..1 assembly progress
uniform float uSurface;  // 0..1 photoreal surface reveal
uniform float uSize;
uniform float uGain;
uniform float uLift;
uniform float uWarmth;
uniform float uDusk;
uniform float uDay;
uniform float uMinPx;
uniform float uContrast;
uniform float uTime;
uniform float uFlicker;
uniform float uFlickerSpeed;
varying vec3 vCol;
varying float vA;

vec3 llToVec(float lonDeg, float latDeg) {
  float lat = radians(latDeg);
  float phi = radians(lonDeg + 180.0);
  return vec3(-cos(lat) * cos(phi), sin(lat), cos(lat) * sin(phi));
}

void main() {
  vec3 n = llToVec(aLL.x * 360.0 - 180.0, aLL.y * 180.0 - 90.0);
  float inten = aData.x;
  float seed = aData.y;
  float r = 1.0009 + uLift * inten * inten;

  // Intro: each light streams in from a scattered shell, staggered by its seed.
  float t = smoothstep(0.0, 1.0, clamp((uIntro - seed * 0.5) / 0.5, 0.0, 1.0));
  vec3 jitter = fract(sin(vec3(dot(aLL, vec2(127.1, 311.7)), dot(aLL, vec2(269.5, 183.3)), dot(aLL, vec2(419.2, 371.9)))) * 43758.5453) - 0.5;
  vec3 start = normalize(n * 0.6 + jitter) * (1.7 + 1.3 * fract(seed * 7.13));
  vec3 p = mix(start, n * r, t);

  float ndl = dot(n, uSunDir);
  float lo = -0.14 * uDusk;
  float night = 1.0 - smoothstep(lo, max(uDay, lo + 0.01), ndl);
  float vis = mix(1.0, night, uSurface);
  vec3 toCam = normalize(cameraPosition - p);
  float facing = mix(1.0, smoothstep(0.0, 0.22, dot(n, toCam)), t);

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  // Gentle perspective: lights grow when zooming in, but stay pin-sharp rather than becoming discs.
  float size = (0.6 + 1.5 * inten * inten) * uSize * uPixelRatio * clamp(2.4 / -mv.z, 0.4, 2.0);
  // Below ~1.4px, shrink brightness instead of size: avoids shimmering sub-pixel sprites.
  float minPx = uMinPx * uPixelRatio;
  float cover = clamp(size / minPx, 0.0, 1.0);
  gl_PointSize = clamp(size, minPx, 6.0 * uPixelRatio);
  // Dense cities stack many samples, so each point is faint; brightness builds up organically.
  vA = vis * facing * cover * (0.08 + 0.92 * pow(inten, uContrast)) * uGain * 0.32 * (0.35 + 0.65 * t);
  // Optional atmospheric shimmer: each light drifts in brightness at its own rate and phase.
  float ph = seed * 6.2831 + fract(aLL.x * 913.7) * 6.2831;
  float w = 0.5 + 0.5 * sin(uTime * uFlickerSpeed * (0.6 + 1.4 * fract(seed * 3.7)) + ph);
  w *= 0.5 + 0.5 * sin(uTime * uFlickerSpeed * 2.3 * (0.5 + fract(seed * 5.1)) + ph * 1.7);
  vA *= 1.0 - uFlicker * w;
  vCol = mix(vec3(1.0, 0.6, 0.26), vec3(1.0, 0.9, 0.74), smoothstep(0.55, 1.0, inten));
  vCol = mix(vec3(1.0, 0.96, 0.9), vCol, uWarmth);
}
`;

export const cityFragment = /* glsl */ `
varying vec3 vCol;
varying float vA;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = exp(-dot(d, d) * 14.0);
  if (a * vA < 0.002) discard;
  gl_FragColor = vec4(vCol * a * vA, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// Magnetic field lines: illustrative dipole loops r = L·cos²(λ) around the geomagnetic axis
// (uPole), drawn as screen-space ribbons. Always faintly present; with Kp they brighten and swell,
// compressed on the dayside and stretched on the nightside. Not a magnetosphere model.
export const fieldVertex = /* glsl */ `
attribute vec3 aLine;  // magnetic longitude (rad), base L-shell, seed
attribute vec2 aT;     // position along the loop 0..1, side -1..1
uniform vec3 uPole;
uniform vec3 uRef;
uniform vec3 uSunDir;
uniform float uKp;
uniform float uSurface;
uniform float uGain;
uniform float uSize;
uniform float uWidth;
uniform float uPixelRatio;
uniform vec2 uResolution;
uniform float uTime;
uniform float uSpeed;
varying float vA;
varying float vSide;
varying float vT;
varying float vSeed;
varying float vL;

// Stylised dipole loop: rooted at the auroral ovals (±lf magnetic latitude), bulging to rMax
// at the magnetic equator.
vec3 fieldPoint(float t, float rMax, float lf, vec3 eq) {
  float lam = mix(-lf, lf, t);
  float r = 1.0 + (rMax - 1.0) * pow(cos(1.5707963 * lam / lf), 1.4);
  return (cos(lam) * eq + sin(lam) * uPole) * r;
}

void main() {
  float kpN = clamp(uKp / 9.0, 0.0, 1.0);
  // Slow drift: the whole family turns gently around the magnetic axis (about 7 min per turn).
  float phi = aLine.x + uTime * 0.015 * uSpeed;
  vec3 eq = cos(phi) * uRef + sin(phi) * cross(uPole, uRef);
  vec3 sunEq = uSunDir - dot(uSunDir, uPole) * uPole;
  float dayness = dot(eq, normalize(sunEq + 1e-5));
  // Loops grow with Kp; solar-wind pressure squeezes the dayside and stretches the nightside.
  float L = 1.0 + (aLine.y - 1.0) * uSize * (0.8 + 0.6 * kpN) * (1.0 - dayness * (0.12 + 0.18 * kpN));
  // Each loop breathes slowly in and out at its own pace.
  L *= 1.0 + 0.04 * sin(uTime * (0.08 + 0.06 * fract(aLine.z * 5.3)) * uSpeed + aLine.z * 6.2831);
  L = max(L, 1.15);
  float lf = radians(71.0 - 1.4 * uKp + (fract(aLine.z * 3.7) - 0.5) * 6.0);  // roots in the oval
  float t = aT.x;
  vec3 p = fieldPoint(t, L, lf, eq);
  float dt = t < 0.995 ? 0.004 : -0.004;
  vec3 q = fieldPoint(t + dt, L, lf, eq);
  vec4 c0 = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  vec4 c1 = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
  vec2 s0 = c0.xy / c0.w * uResolution;
  vec2 s1 = c1.xy / c1.w * uResolution;
  vec2 dir = normalize((s1 - s0) * sign(dt) + 1e-6);
  vec2 nrm = vec2(-dir.y, dir.x);
  float halfW = uWidth * uPixelRatio * (4.2 + 2.0 * kpN);  // core + wide glow halo  // includes the soft glow halo
  c0.xy += nrm * aT.y * halfW * 2.0 / uResolution * c0.w;
  gl_Position = c0;

  float r = length(p);
  float foot = smoothstep(1.0, 1.12, r);                   // dissolve into the atmosphere at the roots
  float lineVar = 0.4 + 0.6 * fract(aLine.z * 7.31);        // not every loop equally bright
  // Keep the globe readable: loops fade where they pass in front of the Earth's disc and shine
  // where they arc out beyond the limb.
  vec3 camDir = normalize(cameraPosition);
  float offAxis = length(p - dot(p, camDir) * camDir);
  float frontness = step(0.0, dot(p, camDir));
  float clear = mix(1.0, mix(0.12, 1.0, smoothstep(0.9, 1.35, offAxis)), frontness);
  // Favour loops seen side-on (they fan out beyond the limb, left and right of the globe).
  vec3 camEq = camDir - dot(camDir, uPole) * uPole;
  float sideOn = 1.0 - abs(dot(eq, normalize(camEq + 1e-5)));
  float fan = mix(0.12, 1.0, sideOn * sideOn);
  // Fade out with distance from the Earth: bright near the roots, dissolving at the loop tops.
  float away = pow(1.0 - smoothstep(1.05, 3.0, r), 1.4);
  vA = away * foot * clear * fan * uSurface * uGain * lineVar * (0.1 + 0.5 * pow(kpN, 1.3));
  vSide = aT.y;
  vT = t;
  vSeed = aLine.z;
  vL = L;
}
`;

export const fieldFragment = /* glsl */ `
uniform float uTime;
uniform float uSpeed;
uniform float uKp;
varying float vA;
varying float vSide;
varying float vT;
varying float vSeed;
varying float vL;
void main() {
  float core = exp(-vSide * vSide * 22.0);         // bright, slightly thicker filament
  float halo = exp(-vSide * vSide * 3.2) * 0.32;   // soft glow around it
  float haze = exp(-abs(vSide) * 2.2) * 0.08;      // faint wide bloom-like falloff
  // Slow pulses of light flowing from pole to pole along each loop.
  float ph = vT * (2.0 + vL * 0.6) - uTime * uSpeed * 0.05 + vSeed * 7.0;
  float pulse = pow(0.5 + 0.5 * sin(ph * 6.2831), 6.0);
  float flow = 0.6 + 0.4 * pulse * (0.4 + 0.6 * clamp(uKp / 9.0, 0.0, 1.0));
  vec3 glowCol = vec3(0.3, 0.55, 1.0);
  vec3 coreCol = vec3(0.88, 0.95, 1.0);
  vec3 c = (coreCol * core * 1.3 + glowCol * (halo + haze)) * vA * flow;
  if (max(c.r, max(c.g, c.b)) < 0.0015) discard;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
