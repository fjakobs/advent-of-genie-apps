import { useRef } from 'react';
import type { Box } from '@/lib/api';

interface Props {
  url: string;
  width: number;
  height: number;
  crop: Box | null;
  onChange: (b: Box | null) => void;
  /** Highlight (e.g. a passage) in page coordinates. */
  highlight?: Box | null;
}

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se';
const MIN = 0.06;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Adjustable crop rectangle over the page. Drag the box or its corners; arrow keys nudge it. */
export function CropEditor({ url, width, height, crop, onChange, highlight }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ h: Handle; x: number; y: number; b: Box } | null>(null);
  const b = crop ?? { x: 0, y: 0, w: 1, h: 1 };

  const begin = (h: Handle) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { h, x: e.clientX, y: e.clientY, b };
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    const el = ref.current;
    if (!d || !el) return;
    const r = el.getBoundingClientRect();
    const dx = (e.clientX - d.x) / r.width;
    const dy = (e.clientY - d.y) / r.height;
    let { x, y, w, h } = d.b;
    if (d.h === 'move') {
      x = clamp(x + dx, 0, 1 - w);
      y = clamp(y + dy, 0, 1 - h);
    } else {
      const right = x + w;
      const bottom = y + h;
      if (d.h === 'nw' || d.h === 'sw') x = clamp(x + dx, 0, right - MIN);
      if (d.h === 'nw' || d.h === 'ne') y = clamp(y + dy, 0, bottom - MIN);
      const nr = d.h === 'ne' || d.h === 'se' ? clamp(right + dx, x + MIN, 1) : right;
      const nb = d.h === 'sw' || d.h === 'se' ? clamp(bottom + dy, y + MIN, 1) : bottom;
      w = nr - x;
      h = nb - y;
    }
    onChange({ x, y, w, h });
  };
  const end = () => {
    drag.current = null;
  };
  const key = (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 0.05 : 0.01;
    const m: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const v = m[e.key];
    if (!v) return;
    e.preventDefault();
    onChange({ ...b, x: clamp(b.x + v[0], 0, 1 - b.w), y: clamp(b.y + v[1], 0, 1 - b.h) });
  };
  const pct = (v: number) => `${(v * 100).toFixed(2)}%`;

  return (
    <div ref={ref} className="relative w-full touch-none select-none overflow-hidden rounded-md border border-line bg-snow shadow-sm" style={{ aspectRatio: `${width} / ${height}` }} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <img src={url} alt="Page preview" className="absolute inset-0 size-full object-contain" draggable={false} />
      {crop && (
        <>
          {/* Dim what is outside the crop. */}
          <div className="pointer-events-none absolute inset-0 bg-navy/45" style={{ clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${pct(b.x)} ${pct(b.y)},${pct(b.x)} ${pct(b.y + b.h)},${pct(b.x + b.w)} ${pct(b.y + b.h)},${pct(b.x + b.w)} ${pct(b.y)},${pct(b.x)} ${pct(b.y)})` }} />
          <div
            role="slider"
            tabIndex={0}
            aria-label="Area to read. Drag to move, or use the arrow keys."
            aria-valuetext={`From ${Math.round(b.y * 100)}% to ${Math.round((b.y + b.h) * 100)}% of the page height`}
            aria-valuenow={Math.round(b.y * 100)}
            className="absolute cursor-move border-2 border-gold outline-none focus-visible:ring-4 focus-visible:ring-gold/50"
            style={{ left: pct(b.x), top: pct(b.y), width: pct(b.w), height: pct(b.h) }}
            onPointerDown={begin('move')}
            onKeyDown={key}
          >
            {(['nw', 'ne', 'sw', 'se'] as const).map((h) => (
              <span
                key={h}
                aria-hidden
                onPointerDown={begin(h)}
                className="absolute size-6 rounded-full border-2 border-snow bg-gold shadow"
                style={{ left: h.endsWith('w') ? -12 : undefined, right: h.endsWith('e') ? -12 : undefined, top: h.startsWith('n') ? -12 : undefined, bottom: h.startsWith('s') ? -12 : undefined, cursor: `${h}-resize` }}
              />
            ))}
          </div>
        </>
      )}
      {highlight && (
        <div className="pointer-events-none absolute rounded border-[3px] border-lava bg-lava/10" style={{ left: pct(highlight.x), top: pct(highlight.y), width: pct(highlight.w), height: pct(highlight.h) }} />
      )}
    </div>
  );
}
