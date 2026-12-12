import { DIMENSIONAL_PLUNGE, FINALE_PULLBACK, SNOW_APPROACH, UNIVERSE_ORBIT, routeSlice } from '../camera/library';
import type { Journey } from '../timeline/journey';

/**
 * The default 90-second film. Works with no AI at all. Act boundaries sit on bar lines at 96 BPM
 * (one bar = 2.5 s): 7.5 | 25 | 45 | 55 | 80 | 90.
 */
export const DEFAULT_JOURNEY: Journey = {
  version: 1,
  name: 'A Christmas Beyond Infinity',
  bpm: 96,
  titles: [
    { text: 'FRACTALBRICKS', at: 12.5, duration: 6.5, kind: 'title' },
    { text: 'A Christmas Beyond Infinity', at: 83.5, duration: 6.5, kind: 'subtitle' },
  ],
  acts: [
    {
      id: 'crystal',
      name: 'Crystal in the dark',
      preset: 'snowflake',
      overrides: {},
      duration: 7.5,
      transitionIn: 0,
      transitionStyle: 'unfold',
      camera: SNOW_APPROACH,
      music: { intensity: 0.15, instruments: ['bells', 'pads'] },
    },
    {
      id: 'cathedral',
      name: 'Frozen Cathedral',
      preset: 'frozen-cathedral',
      overrides: {},
      duration: 17.5,
      transitionIn: 4.5,
      transitionStyle: 'unfold',
      // Born inside the nave as the snowflake unfolds around the lens; gaze up the vaults.
      camera: { kind: 'spline', fov: 76, roll: 0.12, keys: routeSlice(0, 4 / 9) },
      music: { intensity: 0.35, instruments: ['bells', 'pads', 'choir', 'bass'] },
    },
    {
      id: 'clockwork',
      name: 'Golden Clockwork',
      preset: 'golden-clockwork',
      overrides: {},
      duration: 20,
      transitionIn: 14,
      transitionStyle: 'melt',
      // The same corridor, now ticking gearwork; out through the portal onto the facade.
      camera: { kind: 'spline', fov: 74, roll: -0.15, keys: routeSlice(4 / 9, 1) },
      music: { intensity: 0.6, instruments: ['bells', 'pads', 'percussion', 'arp', 'bass'] },
    },
    {
      id: 'dive',
      name: 'Dimensional dive',
      preset: 'living-universe',
      overrides: {},
      duration: 10,
      transitionIn: 10,
      transitionStyle: 'dive',
      camera: DIMENSIONAL_PLUNGE,
      music: { intensity: 0.7, instruments: ['pads', 'arp', 'bass', 'lead'] },
    },
    {
      id: 'universe',
      name: 'Living Universe',
      preset: 'living-universe',
      overrides: { bulbPulse: 0.7, emissive: 3.2, glow: 1.3, exposure: 1.15 },
      duration: 25,
      transitionIn: 22,
      transitionStyle: 'melt',
      // Circles the bulb at a distance with the gaze on its heart: the fractal sits centre frame.
      camera: UNIVERSE_ORBIT,
      music: { intensity: 1, instruments: ['bells', 'pads', 'percussion', 'arp', 'bass', 'lead', 'choir'] },
    },
    {
      id: 'finale',
      name: 'The universe in a snowflake',
      preset: 'snowflake-universe',
      overrides: {},
      duration: 10,
      transitionIn: 3,
      transitionStyle: 'pullback',
      camera: FINALE_PULLBACK,
      music: { intensity: 0.2, instruments: ['bells', 'pads', 'choir'] },
    },
  ],
};
