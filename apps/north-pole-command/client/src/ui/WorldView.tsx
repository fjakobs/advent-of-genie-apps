import { useEffect, useRef } from 'react';
import type { FacilityId, SimSnapshot } from '../../../shared/sim-types';
import { publishDebug } from '../AgentDebug';
import { World, type DepartureStage } from '../world/renderer';
import { num, pct, STATUS_TONE, TONE_DOT } from './format';

const TAGS: Array<{ id: FacilityId; label: string }> = [
  { id: 'factory', label: 'Toy Factory' },
  { id: 'wrapping', label: 'Wrapping' },
  { id: 'warehouse', label: 'Warehouse' },
  { id: 'terminal', label: 'Sleigh Terminal' },
  { id: 'energy', label: 'Energy' },
];

function tagInfo(id: FacilityId, snap: SimSnapshot | null): { tone: 'ok' | 'warn' | 'bad' | 'idle'; value: string } {
  if (!snap) return { tone: 'idle', value: '—' };
  if (id === 'energy') {
    const a = snap.energy.availability;
    const bad = snap.energy.generators.some((g) => g.status === 'failed' || g.status === 'tripped');
    return { tone: a < 0.7 ? 'bad' : a < 0.97 || bad ? 'warn' : 'ok', value: `${num(snap.energy.supply)} kW · ${pct(a)}` };
  }
  const f = snap.facilities[id];
  return { tone: STATUS_TONE[f.status], value: `${num(f.throughput)}/min` };
}

export function WorldView({
  snap,
  selected,
  onSelect,
  worldRef,
  onDeparture,
}: {
  snap: SimSnapshot | null;
  selected: FacilityId | null;
  onSelect: (id: FacilityId | null) => void;
  worldRef: React.RefObject<World | null>;
  onDeparture: (s: DepartureStage) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const tagRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const onSelectRef = useRef(onSelect);
  const onDepartureRef = useRef(onDeparture);
  useEffect(() => {
    onSelectRef.current = onSelect;
    onDepartureRef.current = onDeparture;
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const world = new World(canvas);
    worldRef.current = world;
    publishDebug(world);
    world.onDeparture = (s) => onDepartureRef.current(s);
    const resize = () => {
      const r = wrap.getBoundingClientRect();
      world.resize(r.width, r.height, Math.min(2, window.devicePixelRatio || 1));
    };
    resize();
    world.fitView(true);
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    world.start();

    // position building tags every frame, independent of React renders
    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      for (const t of TAGS) {
        const el = tagRefs.current[t.id];
        const p = world.tags[t.id];
        if (!el || !p) continue;
        el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
        el.style.visibility = p.visible ? 'visible' : 'hidden';
      }
    };
    raf = requestAnimationFrame(tick);

    // pan, zoom and click
    let drag: { x: number; y: number; moved: number; id: number } | null = null;
    const pos = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      const out: [number, number] = [e.clientX - r.left, e.clientY - r.top];
      return out;
    };
    const down = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY, moved: 0, id: e.pointerId };
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (drag) {
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag.moved += Math.abs(dx) + Math.abs(dy);
        drag.x = e.clientX;
        drag.y = e.clientY;
        if (drag.moved > 4) world.pan(dx, dy);
      } else {
        const [x, y] = pos(e);
        const hit = world.hitTest(x, y);
        world.hover = hit;
        canvas.style.cursor = hit ? 'pointer' : 'grab';
      }
    };
    const up = (e: PointerEvent) => {
      if (drag && drag.moved <= 4) {
        const [x, y] = pos(e);
        const hit = world.hitTest(x, y);
        onSelectRef.current(hit);
        if (hit) world.focus(hit);
      }
      drag = null;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const [x, y] = pos(e);
      world.zoomAt(Math.exp(-e.deltaY * 0.0015), x, y);
    };
    const key = (e: KeyboardEvent) => {
      const step = 40;
      if (e.key === 'ArrowLeft') world.pan(step, 0);
      else if (e.key === 'ArrowRight') world.pan(-step, 0);
      else if (e.key === 'ArrowUp') world.pan(0, step);
      else if (e.key === 'ArrowDown') world.pan(0, -step);
      else if (e.key === '+' || e.key === '=') world.zoomAt(1.25, canvas.clientWidth / 2, canvas.clientHeight / 2);
      else if (e.key === '-') world.zoomAt(0.8, canvas.clientWidth / 2, canvas.clientHeight / 2);
      else return;
      e.preventDefault();
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    canvas.addEventListener('keydown', key);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      world.stop();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('wheel', wheel);
      canvas.removeEventListener('keydown', key);
      worldRef.current = null;
    };
  }, [worldRef]);

  useEffect(() => {
    if (worldRef.current) worldRef.current.selected = selected;
  }, [selected, worldRef]);

  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden">
      <canvas
        ref={canvasRef}
        tabIndex={0}
        aria-label="Isometric view of the North Pole campus. Drag to pan, scroll to zoom, click a building to inspect it."
        className="pixel-render block h-full w-full cursor-grab touch-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {TAGS.map((t) => {
          const info = tagInfo(t.id, snap);
          const active = selected === t.id;
          return (
            <button
              key={t.id}
              type="button"
              ref={(el) => {
                tagRefs.current[t.id] = el;
              }}
              onClick={() => {
                onSelect(t.id);
                worldRef.current?.focus(t.id);
              }}
              className={`pixel-panel absolute top-0 left-0 flex items-center gap-1.5 px-2 py-0.5 text-xs whitespace-nowrap text-oat transition-colors hover:border-gold focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${active ? 'border-gold' : ''}`}
              style={{ visibility: 'hidden' }}
              aria-label={`${t.label}: ${info.value}. Inspect`}
            >
              <span className={`size-2 shrink-0 rounded-[1px] ${TONE_DOT[info.tone]} ${info.tone === 'bad' ? 'animate-pulse' : ''}`} aria-hidden />
              <span className="font-medium">{t.label}</span>
              <span className="font-mono text-header-muted tabular">{info.value}</span>
            </button>
          );
        })}
    </div>
  );
}
