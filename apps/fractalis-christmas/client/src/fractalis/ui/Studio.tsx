import {
  Button,
  Slider,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@databricks/appkit-ui/react';
import { Copy, Download, RotateCcw, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { add, cross, len, norm, scale, sub } from '../camera/camera';
import { sceneDE } from '../fractal/de';
import { SCALAR_RANGES, type ScalarKey, type Vec3 } from '../fractal/params';
import { QUALITY_TIERS } from '../render/Renderer';
import { engine } from '../engine';
import { DEFAULT_JOURNEY } from '../scenes/defaultJourney';
import { PRESETS, type PresetKey } from '../scenes/presets';
import { actParams, locate } from '../timeline/evaluate';
import { actStarts, journeySchema, type ActConfig } from '../timeline/journey';
import { formatTime, useEngine } from './useEngine';

/**
 * Studio mode: the film's working bench. Scrub the timeline, jump to acts and transitions, edit
 * the fractal of the act under the playhead, fly a free camera to find new shots, and move whole
 * journeys in and out as JSON.
 */
const GROUPS: { title: string; geometry: boolean; keys: ScalarKey[] }[] = [
  {
    title: 'Geometry',
    geometry: true,
    keys: ['morph', 'boxScale', 'boxMinR', 'boxFixedR', 'boxTwist', 'boxTick', 'boxIter', 'bulbPower', 'bulbIter', 'bulbPulse', 'julia', 'snow', 'snowSpin', 'nest'],
  },
  {
    title: 'Material',
    geometry: false,
    keys: ['trapScale', 'trapOffset', 'metal', 'rough', 'emissive', 'emissiveThresh', 'reflect'],
  },
  {
    title: 'Light & atmosphere',
    geometry: false,
    keys: ['lightAz', 'lightEl', 'fogDensity', 'glow', 'exposure', 'bloom', 'stars'],
  },
];

const GEOMETRY_KEYS = new Set<string>(GROUPS[0]?.keys ?? []);

const LABELS: Partial<Record<ScalarKey, string>> = {
  morph: 'Box ↔ bulb',
  boxScale: 'Box scale',
  boxMinR: 'Inner radius',
  boxFixedR: 'Outer radius',
  boxTwist: 'Gear twist',
  boxTick: 'Gear tick',
  boxIter: 'Box iterations',
  bulbPower: 'Bulb power',
  bulbIter: 'Bulb iterations',
  bulbPulse: 'Breathing',
  julia: 'Julia distortion',
  snow: 'Snowflake',
  snowSpin: 'Snowflake spin',
  nest: 'Nested universe',
  trapScale: 'Colour bands',
  trapOffset: 'Colour phase',
  metal: 'Metallic',
  rough: 'Roughness',
  emissive: 'Inner light',
  emissiveThresh: 'Vein width',
  reflect: 'Reflection',
  lightAz: 'Sun azimuth',
  lightEl: 'Sun elevation',
  fogDensity: 'Fog',
  glow: 'Glow',
  exposure: 'Exposure',
  bloom: 'Bloom',
  stars: 'Stars',
};

const INTEGER_KEYS = new Set<ScalarKey>(['boxIter', 'bulbIter']);

function fmt(v: number) {
  return Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(3);
}

export function Studio({ onClose }: { onClose: () => void }) {
  const snap = useEngine();
  const j = engine.journey;
  const loc = locate(j, snap.time);
  const act = loc.act;
  const starts = actStarts(j);

  return (
    <aside
      aria-label="Studio"
      className="absolute top-0 right-0 bottom-0 flex w-full max-w-sm flex-col border-l border-border bg-background/80 text-foreground backdrop-blur-xl"
    >
      <header className="flex items-center justify-between border-b border-border py-3 pr-20 pl-4">
        <div>
          <h2 className="text-sm font-medium tracking-wide">Studio</h2>
          <p className="text-xs text-muted-foreground">
            {formatTime(snap.time)} · {act.name}
          </p>
        </div>
        <Button variant="ghost" size="icon-sm" aria-label="Close studio" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </header>
      <Tabs defaultValue="timeline" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-4 mt-3 grid grid-cols-4">
          <TabsTrigger value="timeline">Timeline</TabsTrigger>
          <TabsTrigger value="scene">Scene</TabsTrigger>
          <TabsTrigger value="camera">Camera</TabsTrigger>
          <TabsTrigger value="journey">Journey</TabsTrigger>
        </TabsList>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <TabsContent value="timeline" className="space-y-5">
            <TimelinePanel time={snap.time} duration={snap.duration} acts={j.acts} starts={starts} activeIndex={loc.index} />
          </TabsContent>
          <TabsContent value="scene" className="space-y-6">
            <ScenePanel act={act} actIndex={loc.index} revision={snap.revision} />
          </TabsContent>
          <TabsContent value="camera" className="space-y-5">
            <CameraPanel />
          </TabsContent>
          <TabsContent value="journey" className="space-y-5">
            <JourneyPanel fps={snap.fps} scale={snap.renderScale} />
          </TabsContent>
        </div>
      </Tabs>
    </aside>
  );
}

function TimelinePanel({
  time,
  duration,
  acts,
  starts,
  activeIndex,
}: {
  time: number;
  duration: number;
  acts: ActConfig[];
  starts: number[];
  activeIndex: number;
}) {
  return (
    <>
      <section className="space-y-2">
        <div className="flex justify-between text-xs text-muted-foreground">
          <span>Playhead</span>
          <span className="tabular-nums">
            {time.toFixed(1)} s / {duration.toFixed(0)} s
          </span>
        </div>
        <Slider
          aria-label="Playhead"
          min={0}
          max={duration}
          step={0.1}
          value={[time]}
          onValueChange={(v) => void engine.seek(v[0] ?? 0)}
        />
      </section>
      <section className="space-y-1.5">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Acts</h3>
        <ol className="space-y-1">
          {acts.map((a, i) => {
            const st = starts[i] ?? 0;
            return (
              <li
                key={a.id}
                className={`rounded-md border px-3 py-2 ${i === activeIndex ? 'border-primary/60 bg-primary/10' : 'border-border'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    className="text-left text-sm hover:text-primary"
                    onClick={() => void engine.seek(st + Math.min(a.transitionIn, a.duration * 0.5))}
                  >
                    {a.name}
                  </button>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {formatTime(st)}–{formatTime(st + a.duration)}
                  </span>
                </div>
                {i > 0 && (
                  <button
                    type="button"
                    className="mt-1 text-xs text-muted-foreground hover:text-primary"
                    onClick={() => {
                      void engine.seek(Math.max(0, st - 1.5)).then(() => engine.play());
                    }}
                  >
                    ▸ Preview {a.transitionStyle} transition ({a.transitionIn.toFixed(1)} s)
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}

function ScenePanel({ act, actIndex, revision }: { act: ActConfig; actIndex: number; revision: number }) {
  const params = actParams(act);
  const presetKeys = Object.keys(PRESETS).filter((k): k is PresetKey => k in PRESETS);
  const set = (key: ScalarKey, v: number) =>
    engine.editActParam(actIndex, key, INTEGER_KEYS.has(key) ? Math.round(v) : v, GEOMETRY_KEYS.has(key));
  const reset = () => engine.resetAct(actIndex);
  return (
    <>
      <section className="space-y-2" data-revision={revision}>
        <label htmlFor="act-preset" className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          Preset for “{act.name}”
        </label>
        <div className="flex gap-2">
          <select
            id="act-preset"
            value={act.preset}
            onChange={(e) => {
              const k = presetKeys.find((p) => p === e.target.value);
              if (k) engine.setActPreset(actIndex, k);
            }}
            className="h-9 flex-1 rounded-md border border-input bg-background px-2 text-sm"
          >
            {presetKeys.map((k) => (
              <option key={k} value={k}>
                {k.replace(/-/g, ' ')}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={reset}>
            <RotateCcw className="size-3.5" /> Reset
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Edits apply to the act under the playhead. Geometry edits re-plan the camera flight.</p>
      </section>
      {GROUPS.map((g) => (
        <section key={g.title} className="space-y-3">
          <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{g.title}</h3>
          {g.keys.map((k) => {
            const r = SCALAR_RANGES[k];
            const v = params[k];
            const edited = k in act.overrides;
            return (
              <div key={k} className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className={edited ? 'text-primary' : 'text-foreground/90'}>{LABELS[k] ?? k}</span>
                  <span className="tabular-nums text-muted-foreground">{fmt(v)}</span>
                </div>
                <Slider
                  aria-label={LABELS[k] ?? k}
                  min={r.min}
                  max={r.max}
                  step={INTEGER_KEYS.has(k) ? 1 : r.step ?? (r.max - r.min) / 400}
                  value={[v]}
                  onValueChange={(x) => set(k, x[0] ?? v)}
                />
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}

function yawPitch(pos: Vec3, target: Vec3): [number, number] {
  const d = norm(sub(target, pos));
  return [Math.atan2(d[0], d[2]), Math.asin(Math.max(-1, Math.min(1, d[1])))];
}

function fromYawPitch(pos: Vec3, yaw: number, pitch: number): Vec3 {
  const d: Vec3 = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
  return add(pos, d);
}

function CameraPanel() {
  const snap = useEngine();
  const [copied, setCopied] = useState(false);
  const free = engine.cameraOverride !== null;
  const cam = engine.cameraOverride ?? engine.lastFrame?.camera ?? null;
  const frame = engine.lastFrame;
  const clearance =
    cam && frame ? sceneDE(cam.pos, { params: frame.params, time: frame.time, tick: frame.tick, beat: frame.beat }) : null;
  const held = useRef(new Set<string>());

  useEffect(() => {
    if (!free) return;
    const keys = held.current;
    const down = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement) return;
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'q', 'e', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(k)) {
        keys.add(k);
        e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const c = engine.cameraOverride;
      const f = engine.lastFrame;
      if (!c || !f || keys.size === 0) return;
      const d = Math.max(0.002, sceneDE(c.pos, { params: f.params, time: f.time, tick: f.tick, beat: f.beat }));
      const speed = d * 1.5 * dt;
      const fwd = norm(sub(c.target, c.pos));
      const right = norm(cross(fwd, [0, 1, 0]));
      const upv = cross(right, fwd);
      let move: Vec3 = [0, 0, 0];
      if (keys.has('w')) move = add(move, fwd);
      if (keys.has('s')) move = sub(move, fwd);
      if (keys.has('d')) move = add(move, right);
      if (keys.has('a')) move = sub(move, right);
      if (keys.has('e')) move = add(move, upv);
      if (keys.has('q')) move = sub(move, upv);
      let [yaw, pitch] = yawPitch(c.pos, c.target);
      if (keys.has('arrowleft')) yaw -= dt * 0.9;
      if (keys.has('arrowright')) yaw += dt * 0.9;
      if (keys.has('arrowup')) pitch = Math.min(1.5, pitch + dt * 0.9);
      if (keys.has('arrowdown')) pitch = Math.max(-1.5, pitch - dt * 0.9);
      const pos = len(move) > 0 ? add(c.pos, scale(norm(move), speed)) : c.pos;
      engine.setCamera({ ...c, pos, target: fromYawPitch(pos, yaw, pitch) });
    };
    raf = requestAnimationFrame(step);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      cancelAnimationFrame(raf);
      keys.clear();
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [free]);

  const setFree = (on: boolean) => {
    const c = engine.lastFrame?.camera;
    engine.setCamera(on && c ? { ...c, pos: [c.pos[0], c.pos[1], c.pos[2]], target: [c.target[0], c.target[1], c.target[2]] } : null);
  };

  const setAxis = (i: number, v: number) => {
    const c = engine.cameraOverride;
    if (!c) return;
    const [yaw, pitch] = yawPitch(c.pos, c.target);
    const pos: Vec3 = [c.pos[0], c.pos[1], c.pos[2]];
    pos[i] = v;
    engine.setCamera({ ...c, pos, target: fromYawPitch(pos, yaw, pitch) });
  };

  const setAngles = (yaw: number, pitch: number) => {
    const c = engine.cameraOverride;
    if (!c) return;
    engine.setCamera({ ...c, target: fromYawPitch(c.pos, yaw, pitch) });
  };

  const copyKey = async () => {
    if (!cam) return;
    const r = (v: Vec3): Vec3 => [+v[0].toFixed(4), +v[1].toFixed(4), +v[2].toFixed(4)];
    const key = { at: 0, pos: r(cam.pos), look: r(add(cam.pos, scale(norm(sub(cam.target, cam.pos)), 0.6))) };
    try {
      await navigator.clipboard.writeText(JSON.stringify(key));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const [yaw, pitch] = cam ? yawPitch(cam.pos, cam.target) : [0, 0];
  const report = engine.track.report();

  return (
    <>
      <section className="flex items-center justify-between" data-time={snap.time}>
        <div>
          <p className="text-sm">Free camera</p>
          <p className="text-xs text-muted-foreground">W A S D to fly, Q E down/up, arrows to look</p>
        </div>
        <Switch checked={free} onCheckedChange={setFree} aria-label="Free camera" />
      </section>
      {cam && (
        <section className="space-y-3">
          {(['X', 'Y', 'Z'] as const).map((axis, i) => (
            <div key={axis} className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span>Position {axis}</span>
                <span className="tabular-nums text-muted-foreground">{cam.pos[i]?.toFixed(3)}</span>
              </div>
              <Slider
                aria-label={`Camera position ${axis}`}
                disabled={!free}
                min={-3}
                max={3}
                step={0.001}
                value={[cam.pos[i] ?? 0]}
                onValueChange={(v) => setAxis(i, v[0] ?? 0)}
              />
            </div>
          ))}
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span>Heading</span>
              <span className="tabular-nums text-muted-foreground">{((yaw * 180) / Math.PI).toFixed(0)}°</span>
            </div>
            <Slider aria-label="Camera heading" disabled={!free} min={-Math.PI} max={Math.PI} step={0.005} value={[yaw]} onValueChange={(v) => setAngles(v[0] ?? 0, pitch)} />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span>Pitch</span>
              <span className="tabular-nums text-muted-foreground">{((pitch * 180) / Math.PI).toFixed(0)}°</span>
            </div>
            <Slider aria-label="Camera pitch" disabled={!free} min={-1.5} max={1.5} step={0.005} value={[pitch]} onValueChange={(v) => setAngles(yaw, v[0] ?? 0)} />
          </div>
          <div className="space-y-1.5">
            <div className="flex justify-between text-xs">
              <span>Field of view</span>
              <span className="tabular-nums text-muted-foreground">{cam.fov.toFixed(0)}°</span>
            </div>
            <Slider
              aria-label="Field of view"
              disabled={!free}
              min={20}
              max={110}
              step={1}
              value={[cam.fov]}
              onValueChange={(v) => {
                const c = engine.cameraOverride;
                if (c) engine.setCamera({ ...c, fov: v[0] ?? c.fov });
              }}
            />
          </div>
        </section>
      )}
      <section className="space-y-2 rounded-md border border-border p-3 text-xs">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Clearance to surface</span>
          <span className="tabular-nums">{clearance === null ? '—' : clearance.toFixed(4)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Flight planned</span>
          <span className="tabular-nums">{report.seconds.toFixed(0)} s</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Closest pass so far</span>
          <span className="tabular-nums">{Number.isFinite(report.minClearance) ? report.minClearance.toFixed(4) : '—'}</span>
        </div>
        <Button variant="outline" size="sm" className="w-full" onClick={() => void copyKey()} disabled={!cam}>
          <Copy className="size-3.5" /> {copied ? 'Copied' : 'Copy shot as spline key'}
        </Button>
      </section>
    </>
  );
}

function JourneyPanel({ fps, scale: renderScale }: { fps: number; scale: number }) {
  const [message, setMessage] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const r = engine.renderer;

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(engine.journey, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${engine.journey.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'journey'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 512_000) {
      setMessage('That file is too large to be a journey.');
      return;
    }
    try {
      const parsed = journeySchema.safeParse(JSON.parse(await file.text()));
      if (!parsed.success) {
        setMessage('That file is not a valid Fractalbricks journey.');
        return;
      }
      engine.setJourney(parsed.data);
      setMessage(`Loaded “${parsed.data.name}”.`);
    } catch {
      setMessage('Could not read that file as JSON.');
    }
  };

  return (
    <>
      <section className="space-y-2">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Journey</h3>
        <p className="text-sm">{engine.journey.name}</p>
        <p className="text-xs text-muted-foreground">
          {engine.journey.acts.length} acts · {engine.journey.bpm} BPM
        </p>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" onClick={exportJson}>
            <Download className="size-3.5" /> Export
          </Button>
          <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
            <Upload className="size-3.5" /> Import
          </Button>
        </div>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => void importJson(e)} />
        <Button
          variant="ghost"
          size="sm"
          className="w-full"
          onClick={() => {
            engine.setJourney(structuredClone(DEFAULT_JOURNEY));
            setMessage('Restored the original journey.');
          }}
        >
          <RotateCcw className="size-3.5" /> Restore the original journey
        </Button>
        {message && (
          <p role="status" className="text-xs text-muted-foreground">
            {message}
          </p>
        )}
      </section>
      <section className="space-y-3">
        <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Performance</h3>
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Frame rate</span>
          <span className="tabular-nums">{fps <= 0 ? 'measuring…' : `${fps < 10 ? fps.toFixed(1) : fps.toFixed(0)} fps`}</span>
        </div>
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Render resolution</span>
          <span className="tabular-nums">{Math.round(renderScale * 100)}%</span>
        </div>
        <div className="flex justify-between text-xs">
          <span className="text-muted-foreground">Quality level</span>
          <span>{r?.adaptive === false ? 'Manual' : (QUALITY_TIERS[r?.tier ?? 0]?.name ?? '—')}</span>
        </div>
        {r && (
          <>
            <div className="flex items-center justify-between">
              <span className="text-sm">Adaptive resolution</span>
              <Switch
                checked={r.adaptive}
                aria-label="Adaptive resolution"
                onCheckedChange={(on) => engine.setRenderOptions({ adaptive: on })}
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs">
                <span>Ray-march detail {r.adaptive ? '(set automatically)' : ''}</span>
                <span className="tabular-nums text-muted-foreground">{r.maxSteps} steps</span>
              </div>
              <Slider
                aria-label="Ray-march detail"
                disabled={r.adaptive}
                min={60}
                max={300}
                step={10}
                value={[r.maxSteps]}
                onValueChange={(v) => engine.setRenderOptions({ maxSteps: v[0] ?? r.maxSteps })}
              />
            </div>
          </>
        )}
      </section>
    </>
  );
}
