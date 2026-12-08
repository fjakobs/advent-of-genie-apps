import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { GameEngine } from './game/engine';
import { Renderer, C, designConfig, triggerGateEffect } from './game/renderer';
import { clearDesignControls, setDesignControls } from './game/designDebug';

// Snapshot the pristine defaults at import time (before the playground mutates
// the shared render config) so leaving /design restores the real game look.
const DEFAULT_COLORS = { ...C };
const DEFAULT_CFG = { ...designConfig };

const SEED = 20241211;

type ColorKey = 'sky' | 'snow' | 'tree' | 'rock' | 'human' | 'ai';

const DEFAULT_PICKS: Record<ColorKey, string> = {
  sky: '#6fc0b4',
  snow: '#f6f9f9',
  tree: '#1f7257',
  rock: '#3a474d',
  human: '#15b7a4',
  ai: '#ff7d63',
};

// --- tiny hex colour helpers to derive the darker/lighter facets from a base ---
function hexToRgb(h: string): [number, number, number] {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
/** f > 0 lightens toward white, f < 0 darkens toward black. */
function shade(hex: string, f: number): string {
  const [r, g, b] = hexToRgb(hex);
  const target = f < 0 ? 0 : 255;
  const t = Math.abs(f);
  return rgbToHex(r + (target - r) * t, g + (target - g) * t, b + (target - b) * t);
}

function applyColor(key: ColorKey, hex: string) {
  switch (key) {
    case 'sky':
      C.skyTop = shade(hex, 0.28);
      C.skyMid = hex;
      C.skyLow = shade(hex, -0.22);
      break;
    case 'snow':
      C.snowHi = shade(hex, 0.12);
      C.snowLo = shade(hex, -0.14);
      break;
    case 'tree':
      C.tree = hex;
      C.treeDark = shade(hex, -0.32);
      C.treeHi = shade(hex, 0.22);
      break;
    case 'rock':
      C.rock = shade(hex, -0.4);
      C.rockFacet = shade(hex, -0.1);
      C.rockHi = shade(hex, 0.14);
      C.rockObj = hex;
      C.rockObjHi = shade(hex, 0.2);
      break;
    case 'human':
      C.human = hex;
      C.humanDark = shade(hex, -0.35);
      break;
    case 'ai':
      C.ai = hex;
      C.aiDark = shade(hex, -0.35);
      break;
  }
}

export function DesignPage() {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<GameEngine>(new GameEngine(SEED));
  const rendererRef = useRef<Renderer>(new Renderer());
  const distRef = useRef(140);
  const driftRef = useRef(true);

  // Controls (also mirrored into the shared render config on change).
  const [lowPoly, setLowPoly] = useState(DEFAULT_CFG.seg);
  const [curve, setCurve] = useState(DEFAULT_CFG.slopeWindFactor);
  const [lane, setLane] = useState(DEFAULT_CFG.laneWidthFactor);
  const [rotation, setRotation] = useState(DEFAULT_CFG.rotationDeg);
  const [edgeJitter, setEdgeJitter] = useState(DEFAULT_CFG.edgeJitter);
  const [uprightProps, setUprightProps] = useState(DEFAULT_CFG.uprightProps);
  const [shadowAngle, setShadowAngle] = useState(DEFAULT_CFG.shadowAngleDeg);
  const [sunAngle, setSunAngle] = useState(DEFAULT_CFG.sunAngleDeg);
  const [dist, setDist] = useState(140);
  const [drift, setDrift] = useState(false);
  const [colors, setColors] = useState<Record<ColorKey, string>>(DEFAULT_PICKS);

  driftRef.current = drift;

  // Keep the shared render config in sync with the sliders.
  useEffect(() => {
    designConfig.seg = lowPoly;
  }, [lowPoly]);
  useEffect(() => {
    designConfig.slopeWindFactor = curve;
  }, [curve]);
  useEffect(() => {
    designConfig.laneWidthFactor = lane;
  }, [lane]);
  useEffect(() => {
    designConfig.rotationDeg = rotation;
  }, [rotation]);
  useEffect(() => {
    designConfig.edgeJitter = edgeJitter;
  }, [edgeJitter]);
  useEffect(() => {
    designConfig.uprightProps = uprightProps;
  }, [uprightProps]);
  useEffect(() => {
    designConfig.shadowAngleDeg = shadowAngle;
  }, [shadowAngle]);
  useEffect(() => {
    designConfig.sunAngleDeg = sunAngle;
  }, [sunAngle]);
  useEffect(() => {
    (Object.keys(colors) as ColorKey[]).forEach((k) => applyColor(k, colors[k]));
  }, [colors]);

  // Mirror the HUD into the agent debug API so the current design can be read
  // via window.agentDebug.design.state().
  useEffect(() => {
    setDesignControls({ lowPoly, curve, lane, rotation, edgeJitter, uprightProps, shadowAngle, sunAngle, dist, drift, colors });
  }, [lowPoly, curve, lane, rotation, edgeJitter, uprightProps, shadowAngle, sunAngle, dist, drift, colors]);

  // Restore pristine config when leaving the playground.
  useEffect(() => {
    return () => {
      Object.assign(C, DEFAULT_COLORS);
      Object.assign(designConfig, DEFAULT_CFG);
      clearDesignControls();
    };
  }, []);

  // Canvas sizing (DPR-aware), mirrored from the game stage.
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const resize = () => {
      const rect = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(stage);
    return () => ro.disconnect();
  }, []);

  // Static render loop — no gameplay, just drives the camera down the slope.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let last = performance.now();
    let uiTick = 0;

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      if (driftRef.current) {
        distRef.current += 24 * dt;
        uiTick += dt;
        if (uiTick > 0.1) {
          uiTick = 0;
          setDist(distRef.current);
        }
      }

      const engine = engineRef.current;
      const d = distRef.current;
      engine.field.ensureUpTo(d + 400);
      engine.human.alive = true;
      engine.ai.alive = true;
      engine.human.distance = d;
      engine.ai.distance = d;

      const rect = canvas.getBoundingClientRect();
      rendererRef.current.draw(ctx, engine, rect.width, rect.height, now);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const resetAll = () => {
    setLowPoly(DEFAULT_CFG.seg);
    setCurve(DEFAULT_CFG.slopeWindFactor);
    setLane(DEFAULT_CFG.laneWidthFactor);
    setRotation(DEFAULT_CFG.rotationDeg);
    setEdgeJitter(DEFAULT_CFG.edgeJitter);
    setUprightProps(DEFAULT_CFG.uprightProps);
    setShadowAngle(DEFAULT_CFG.shadowAngleDeg);
    setSunAngle(DEFAULT_CFG.sunAngleDeg);
    setColors(DEFAULT_PICKS);
  };

  // Fire the gate-pass animation on whichever gate is nearest the camera.
  const triggerGate = () => {
    const engine = engineRef.current;
    const camD = distRef.current;
    engine.field.ensureUpTo(camD + 400);
    let bestId: number | null = null;
    let bestDist = Infinity;
    for (const g of engine.field.gates) {
      const dd = Math.abs(g.d - camD);
      if (dd < bestDist) {
        bestDist = dd;
        bestId = g.id;
      }
    }
    if (bestId !== null) {
      const now = performance.now();
      triggerGateEffect(`${bestId}:human`, now);
      triggerGateEffect(`${bestId}:ai`, now);
    }
  };

  return (
    <div className="app-root">
      <div className="design-stage" ref={stageRef}>
        <canvas ref={canvasRef} className="game-canvas" />

        {/* HUD */}
        <div className="design-hud">
          <div className="design-hud-head">
            <span className="design-eyebrow">RENDER PLAYGROUND</span>
            <Link to="/" className="design-back">
              ← Game
            </Link>
          </div>

          <Group label="Scene">
            <Slider label="Low-poly angle" value={lowPoly} min={14} max={72} step={1} display={`${lowPoly}px`} onChange={setLowPoly} />
            <Slider label="Slope curve" value={curve} min={0} max={0.22} step={0.005} display={curve.toFixed(3)} onChange={setCurve} />
            <Slider label="Lane width" value={lane} min={0.18} max={0.42} step={0.005} display={lane.toFixed(2)} onChange={setLane} />
            <Slider label="Rotation" value={rotation} min={-45} max={45} step={1} display={`${rotation}°`} onChange={setRotation} />
            <Slider label="Edge jitter" value={edgeJitter} min={0} max={0.06} step={0.002} display={edgeJitter.toFixed(3)} onChange={setEdgeJitter} />
            <label className="design-check">
              <input type="checkbox" checked={uprightProps} onChange={(e) => setUprightProps(e.target.checked)} />
              Keep trees &amp; flags upright
            </label>
            <Slider label="Shadow angle" value={shadowAngle} min={-60} max={60} step={1} display={`${shadowAngle}°`} onChange={setShadowAngle} />
            <Slider label="Sun angle" value={sunAngle} min={-90} max={90} step={1} display={`${sunAngle}°`} onChange={setSunAngle} />
          </Group>

          <Group label="Colours">
            <div className="design-swatches">
              <ColorField label="Sky" value={colors.sky} onChange={(v) => setColors((c) => ({ ...c, sky: v }))} />
              <ColorField label="Snow" value={colors.snow} onChange={(v) => setColors((c) => ({ ...c, snow: v }))} />
              <ColorField label="Trees" value={colors.tree} onChange={(v) => setColors((c) => ({ ...c, tree: v }))} />
              <ColorField label="Rock" value={colors.rock} onChange={(v) => setColors((c) => ({ ...c, rock: v }))} />
              <ColorField label="Human" value={colors.human} onChange={(v) => setColors((c) => ({ ...c, human: v }))} />
              <ColorField label="AI" value={colors.ai} onChange={(v) => setColors((c) => ({ ...c, ai: v }))} />
            </div>
          </Group>

          <Group label="Camera">
            <Slider
              label="Distance"
              value={dist}
              min={0}
              max={1400}
              step={1}
              display={`${Math.round(dist)}m`}
              onChange={(v) => {
                distRef.current = v;
                setDist(v);
              }}
            />
            <button className="design-playpause" onClick={() => setDrift((d) => !d)} aria-pressed={drift}>
              {drift ? '❚❚ Pause drift' : '▶ Play drift'}
            </button>
          </Group>

          <button className="design-playpause" onClick={triggerGate}>
            ⛳ Trigger gate pass
          </button>
          <button className="design-reset" onClick={resetAll}>
            Reset to defaults
          </button>
        </div>
      </div>
    </div>
  );
}

function Group({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="design-group">
      <div className="design-group-label">{label}</div>
      {children}
    </div>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (v: number) => void;
}) {
  return (
    <label className="design-slider">
      <span className="design-slider-top">
        <span>{label}</span>
        <span className="design-slider-val">{display}</span>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="design-color">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      <span>{label}</span>
    </label>
  );
}
