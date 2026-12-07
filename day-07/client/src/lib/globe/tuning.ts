// Default look of the 3D globe. Tweak these live on the dev-only /design page,
// then copy the saved values back here (see CLAUDE.md, "Globe tuning flow").

export const DEFAULT_TUNING = {
  auroraGain: 31,
  auroraRed: 0.35,
  auroraPink: 0.8,
  auroraInner: 1.004,
  auroraOuter: 1.115,
  groundGlow: 1.4,
  atmosphereIntensity: 9,
  cloudOpacity: 0.95,
  cloudShadow: 0.5,
  cloudSpeed: 0.0006,
  cityLights: 2.4,
  terrainRelief: 7.5,
  oceanGlint: 1.15,
  cityParticles: 0.85,
  cityParticleSize: 1.4,
  cityParticleDensity: 0.5,
  cityParticleHeight: 0.0016,
  cityParticleMinPx: 1.4,
  cityContrast: 2,
  cityWarmth: 1,
  cityDusk: 1,
  cityDaylight: 0.16,
  cityFlicker: 0.55,
  cityFlickerSpeed: 0.5,
  nightLand: 0.023,
  fieldGain: 1,
  fieldSize: 1,
  fieldWidth: 1,
  fieldSpeed: 1,
  bloomStrength: 0.25,
  bloomRadius: 0.34,
  bloomThreshold: 0.65,
  exposure: 1.05,
  autoRotateSpeed: 0.25,
};

export type Tuning = typeof DEFAULT_TUNING;
export type TuningKey = keyof Tuning;

export interface TuningParam {
  key: TuningKey;
  label: string;
  group: 'Aurora' | 'Field lines' | 'City lights' | 'Atmosphere & clouds' | 'Earth' | 'Post & camera';
  min: number;
  max: number;
  step: number;
}

export const TUNING_PARAMS: TuningParam[] = [
  { key: 'auroraGain', label: 'Aurora brightness', group: 'Aurora', min: 0, max: 120, step: 1 },
  { key: 'auroraRed', label: 'Red upper glow', group: 'Aurora', min: 0, max: 4, step: 0.05 },
  { key: 'auroraPink', label: 'Pink lower edge', group: 'Aurora', min: 0, max: 4, step: 0.05 },
  { key: 'auroraInner', label: 'Aurora base radius', group: 'Aurora', min: 1.0, max: 1.05, step: 0.001 },
  { key: 'auroraOuter', label: 'Aurora top radius', group: 'Aurora', min: 1.03, max: 1.15, step: 0.001 },
  { key: 'groundGlow', label: 'Glow on snow and ice', group: 'Aurora', min: 0, max: 4, step: 0.05 },
  { key: 'fieldGain', label: 'Field-line brightness', group: 'Field lines', min: 0, max: 4, step: 0.05 },
  { key: 'fieldSize', label: 'Loop size', group: 'Field lines', min: 0.5, max: 1.8, step: 0.01 },
  { key: 'fieldWidth', label: 'Line width', group: 'Field lines', min: 0.3, max: 3, step: 0.05 },
  { key: 'fieldSpeed', label: 'Motion speed (drift, breathing, pulses)', group: 'Field lines', min: 0, max: 5, step: 0.05 },
  { key: 'cityLights', label: 'Texture glow (Black Marble)', group: 'City lights', min: 0, max: 8, step: 0.1 },
  { key: 'cityParticles', label: 'Particle brightness', group: 'City lights', min: 0, max: 4, step: 0.05 },
  { key: 'cityParticleSize', label: 'Particle size', group: 'City lights', min: 0.2, max: 3, step: 0.05 },
  { key: 'cityParticleDensity', label: 'Particle density (share drawn)', group: 'City lights', min: 0.05, max: 1, step: 0.01 },
  { key: 'cityParticleHeight', label: 'Particle height (parallax)', group: 'City lights', min: 0, max: 0.01, step: 0.0001 },
  { key: 'cityParticleMinPx', label: 'Minimum particle size (px)', group: 'City lights', min: 0.5, max: 3, step: 0.05 },
  { key: 'cityContrast', label: 'Bright vs dim contrast', group: 'City lights', min: 0.5, max: 4, step: 0.05 },
  { key: 'cityWarmth', label: 'Warmth (white → gold)', group: 'City lights', min: 0, max: 1, step: 0.01 },
  { key: 'cityDusk', label: 'Dusk switch-on width', group: 'City lights', min: 0.2, max: 3, step: 0.05 },
  { key: 'cityDaylight', label: 'Blend into early/late daylight', group: 'City lights', min: 0, max: 0.5, step: 0.01 },
  { key: 'cityFlicker', label: 'Flicker amount', group: 'City lights', min: 0, max: 1, step: 0.01 },
  { key: 'cityFlickerSpeed', label: 'Flicker speed', group: 'City lights', min: 0.1, max: 8, step: 0.1 },
  { key: 'nightLand', label: 'Night-side land visibility', group: 'City lights', min: 0, max: 0.05, step: 0.001 },
  { key: 'atmosphereIntensity', label: 'Atmosphere intensity', group: 'Atmosphere & clouds', min: 0, max: 30, step: 0.5 },
  { key: 'cloudOpacity', label: 'Cloud opacity', group: 'Atmosphere & clouds', min: 0, max: 1, step: 0.01 },
  { key: 'cloudShadow', label: 'Cloud shadows', group: 'Atmosphere & clouds', min: 0, max: 1, step: 0.01 },
  { key: 'cloudSpeed', label: 'Cloud drift speed', group: 'Atmosphere & clouds', min: 0, max: 0.005, step: 0.0001 },
  { key: 'terrainRelief', label: 'Terrain relief', group: 'Earth', min: 0, max: 8, step: 0.1 },
  { key: 'oceanGlint', label: 'Ocean glint', group: 'Earth', min: 0, max: 4, step: 0.05 },
  { key: 'bloomStrength', label: 'Bloom strength', group: 'Post & camera', min: 0, max: 2, step: 0.01 },
  { key: 'bloomRadius', label: 'Bloom radius', group: 'Post & camera', min: 0, max: 1, step: 0.01 },
  { key: 'bloomThreshold', label: 'Bloom threshold', group: 'Post & camera', min: 0, max: 1.5, step: 0.01 },
  { key: 'exposure', label: 'Exposure', group: 'Post & camera', min: 0.2, max: 3, step: 0.01 },
  { key: 'autoRotateSpeed', label: 'Auto-rotate speed', group: 'Post & camera', min: 0, max: 3, step: 0.05 },
];

/** Merge unknown input onto the defaults, keeping only known, finite, in-range numbers. */
export function sanitizeTuning(input: unknown): Tuning {
  const out: Tuning = { ...DEFAULT_TUNING };
  if (typeof input !== 'object' || input === null) return out;
  for (const p of TUNING_PARAMS) {
    const v: unknown = Reflect.get(input, p.key);
    if (typeof v === 'number' && Number.isFinite(v)) out[p.key] = Math.min(p.max, Math.max(p.min, v));
  }
  return out;
}
