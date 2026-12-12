import type { DirectorAct, DirectorPlan } from '../../../../shared/director';
import { DIMENSIONAL_PLUNGE, FINALE_PULLBACK, RETURN_PLUNGE, SNOW_APPROACH, TOUR_LENGTH, TOUR_SPEED, bulbOrbit, tourWalk } from '../camera/library';
import type { FractalParams, Vec3 } from '../fractal/params';
import { PRESETS, type PresetKey } from '../scenes/presets';
import type { ActConfig, Instrument, Journey, TransitionStyle } from '../timeline/journey';

/**
 * Compiles a validated DirectorPlan into a Journey. Every knob maps onto a curated range of real
 * fractal parameters; camera styles map onto tested paths. The opening crystal and the finale
 * pullback are always kept, so any instruction still yields a coherent film.
 */
const isBox = (s: PresetKey) => s !== 'living-universe';

function geometryOverrides(act: DirectorAct): Partial<FractalParams> {
  const g = act.geometry;
  const o: Partial<FractalParams> = {};
  if (act.scene === 'living-universe') {
    if (g.complexity !== undefined) o.bulbIter = Math.round(5 + 5 * g.complexity);
    if (g.power !== undefined) o.bulbPower = 5 + 6 * g.power;
    if (g.pulse !== undefined) o.bulbPulse = 1.0 * g.pulse;
    if (g.twist !== undefined) o.bulbPhase = (g.twist - 0.5) * 1.0;
    if (g.julia !== undefined && g.julia > 0.02) {
      o.julia = 0.35 * g.julia;
      o.juliaC = [0.3, -0.4, 0.2];
    }
  } else {
    if (g.complexity !== undefined) o.boxIter = 9 + 5 * g.complexity;
    if (g.twist !== undefined) o.boxTwist = 0.3 * g.twist;
    if (g.density !== undefined) o.boxMinR = 0.58 - 0.2 * g.density;
    if (g.pulse !== undefined) o.boxTick = 0.05 * g.pulse;
  }
  return o;
}

function paletteOverrides(act: DirectorAct, preset: FractalParams): Partial<FractalParams> {
  const p = act.palette;
  const o: Partial<FractalParams> = {};
  if (p.hueShift !== undefined) {
    const h = p.hueShift * 0.3;
    o.palD = [preset.palD[0] + h, preset.palD[1] + h, preset.palD[2] + h];
  }
  if (p.warmth !== undefined) {
    const w = p.warmth * 0.35;
    const tint = (c: Vec3): Vec3 => [c[0] * (1 + w), c[1], c[2] * (1 - w)];
    o.lightCol = tint(preset.lightCol);
    o.emissiveCol = tint(preset.emissiveCol);
    o.glowCol = tint(preset.glowCol);
  }
  if (p.glow !== undefined) {
    o.emissive = preset.emissive * (0.5 + 1.4 * p.glow);
    o.glow = preset.glow * (0.6 + p.glow);
  }
  if (p.brightness !== undefined) o.exposure = preset.exposure * (0.75 + 0.6 * p.brightness);
  return o;
}

export function compilePlan(plan: DirectorPlan): Journey {
  const acts: ActConfig[] = [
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
  ];
  // Consecutive Mandelbox acts share one continuous route through the architecture.
  const boxRuns: number[][] = [];
  plan.acts.forEach((a, i) => {
    if (!isBox(a.scene)) return;
    const last = boxRuns[boxRuns.length - 1];
    const prev = plan.acts[i - 1];
    if (last && prev && isBox(prev.scene)) last.push(i);
    else boxRuns.push([i]);
  });
  const routeSpan = new Map<number, [number, number]>();
  // Each run walks the tour at cruising speed, scaled gently by the act's speed knob (a "slow"
  // act still drifts at a visible pace). Runs longer than the tour turn around and keep going.
  for (const run of boxRuns) {
    const wanted = run.map((i) => {
      const a = plan.acts[i];
      return a ? a.seconds * TOUR_SPEED * (0.75 + 0.5 * a.camera.speed) : 0;
    });
    let acc = 0;
    run.forEach((i, k) => {
      const d = wanted[k] ?? 0;
      routeSpan.set(i, [acc, acc + d]);
      acc += d;
    });
  }

  let prevScene: PresetKey = 'snowflake';
  plan.acts.forEach((a, i) => {
    const preset = PRESETS[a.scene];
    const crossing = isBox(prevScene) !== isBox(a.scene) && prevScene !== 'snowflake';
    let style: TransitionStyle = 'melt';
    if (prevScene === 'snowflake') style = isBox(a.scene) ? 'unfold' : 'dive';
    else if (crossing) style = 'dive';
    let transitionIn = a.transitionSeconds;
    if (style === 'dive') transitionIn = Math.max(7, Math.min(a.seconds, transitionIn + 2));
    if (style === 'unfold') transitionIn = Math.min(Math.max(3.5, transitionIn), 6);
    transitionIn = Math.min(transitionIn, a.seconds);

    let camera: ActConfig['camera'];
    if (!isBox(a.scene)) {
      camera = style === 'dive' ? DIMENSIONAL_PLUNGE : bulbOrbit(a.camera.style, a.camera.speed);
    } else if (style === 'dive') {
      camera = RETURN_PLUNGE;
    } else {
      const [from, to] = routeSpan.get(i) ?? [0, TOUR_LENGTH];
      camera = { kind: 'spline', fov: a.camera.style === 'plunge' ? 82 : 75, roll: (i % 2 ? -1 : 1) * 0.14, keys: tourWalk(from, to) };
    }
    // A plunge into the bulb is its own act, then the orbit continues in the same world.
    if (!isBox(a.scene) && style === 'dive' && a.seconds > 14) {
      acts.push({
        id: `dive-${i}`,
        name: 'Dimensional dive',
        preset: a.scene,
        overrides: { ...geometryOverrides(a), ...paletteOverrides(a, preset) },
        duration: 9,
        transitionIn: 9,
        transitionStyle: 'dive',
        camera: DIMENSIONAL_PLUNGE,
        music: { intensity: Math.min(1, a.music.intensity * 0.85), instruments: withDefaults(a.music.instruments, a.scene) },
      });
      acts.push({
        id: `act-${i}`,
        name: a.name,
        preset: a.scene,
        overrides: { ...geometryOverrides(a), ...paletteOverrides(a, preset) },
        duration: Math.max(6, a.seconds - 9),
        transitionIn: 0,
        transitionStyle: 'melt',
        camera: bulbOrbit(a.camera.style, a.camera.speed),
        music: { intensity: a.music.intensity, instruments: withDefaults(a.music.instruments, a.scene) },
      });
    } else {
      acts.push({
        id: `act-${i}`,
        name: a.name,
        preset: a.scene,
        overrides: { ...geometryOverrides(a), ...paletteOverrides(a, preset) },
        duration: a.seconds,
        transitionIn,
        transitionStyle: style,
        camera,
        music: { intensity: a.music.intensity, instruments: withDefaults(a.music.instruments, a.scene) },
      });
    }
    prevScene = a.scene;
  });

  acts.push({
    id: 'finale',
    name: 'The universe in a snowflake',
    preset: 'snowflake-universe',
    overrides: {},
    duration: 10,
    transitionIn: 3,
    transitionStyle: 'pullback',
    camera: FINALE_PULLBACK,
    music: { intensity: 0.2, instruments: ['bells', 'pads', 'choir'] },
  });

  const total = acts.reduce((s, a) => s + a.duration, 0);
  return {
    version: 1,
    name: plan.title,
    bpm: 96,
    acts,
    titles: [
      { text: 'FRACTALBRICKS', at: 12.5, duration: 6.5, kind: 'title' },
      { text: 'A Christmas Beyond Infinity', at: total - 6.5, duration: 6.5, kind: 'subtitle' },
    ],
  };
}

function withDefaults(xs: Instrument[], scene: PresetKey): Instrument[] {
  if (xs.length > 0) return xs;
  if (scene === 'frozen-cathedral') return ['bells', 'pads', 'choir'];
  if (scene === 'golden-clockwork') return ['bells', 'pads', 'percussion', 'arp', 'bass'];
  return ['pads', 'percussion', 'arp', 'bass', 'lead'];
}
