import { useRef, useState } from 'react';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Drag = { mode: 'move' | 'nw' | 'ne' | 'sw' | 'se'; startX: number; startY: number; rect: Rect } | null;

const MIN = 0.08;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Crop selection over an image; rect values are fractions of the image size. */
export function Cropper({ src, rect, onChange, alt }: { src: string; rect: Rect; onChange: (r: Rect) => void; alt: string }) {
  const box = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<Drag>(null);

  const start = (mode: NonNullable<Drag>['mode']) => (e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ mode, startX: e.clientX, startY: e.clientY, rect });
  };

  const move = (e: React.PointerEvent) => {
    if (!drag || !box.current) return;
    const b = box.current.getBoundingClientRect();
    const dx = (e.clientX - drag.startX) / b.width;
    const dy = (e.clientY - drag.startY) / b.height;
    const r = drag.rect;
    let next: Rect;
    if (drag.mode === 'move') {
      next = { ...r, x: clamp(r.x + dx, 0, 1 - r.w), y: clamp(r.y + dy, 0, 1 - r.h) };
    } else {
      let { x, y, w, h } = r;
      if (drag.mode.includes('w')) {
        const nx = clamp(x + dx, 0, x + w - MIN);
        w = w + (x - nx);
        x = nx;
      }
      if (drag.mode.includes('e')) w = clamp(w + dx, MIN, 1 - x);
      if (drag.mode.includes('n')) {
        const ny = clamp(y + dy, 0, y + h - MIN);
        h = h + (y - ny);
        y = ny;
      }
      if (drag.mode.includes('s')) h = clamp(h + dy, MIN, 1 - y);
      next = { x, y, w, h };
    }
    onChange(next);
  };

  const end = () => setDrag(null);
  const handle = 'absolute h-11 w-11 touch-none';
  const knob = 'absolute h-5 w-5 rounded-full border-[3px] border-on-dark bg-lava shadow-card';

  return (
    <div ref={box} className="relative w-full touch-none select-none overflow-hidden rounded-2xl bg-navy" onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <img src={src} alt={alt} draggable={false} className="block h-auto w-full" />
      {/* Dim outside the selection */}
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        <div className="absolute inset-x-0 top-0 bg-navy/55" style={{ height: `${rect.y * 100}%` }} />
        <div className="absolute inset-x-0 bottom-0 bg-navy/55" style={{ height: `${(1 - rect.y - rect.h) * 100}%` }} />
        <div className="absolute left-0 bg-navy/55" style={{ top: `${rect.y * 100}%`, height: `${rect.h * 100}%`, width: `${rect.x * 100}%` }} />
        <div className="absolute right-0 bg-navy/55" style={{ top: `${rect.y * 100}%`, height: `${rect.h * 100}%`, width: `${(1 - rect.x - rect.w) * 100}%` }} />
      </div>
      <div
        className="absolute cursor-move touch-none border-2 border-on-dark shadow-card"
        style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }}
        onPointerDown={start('move')}
      >
        <span className={`${handle} -top-5 -left-5 cursor-nwse-resize`} onPointerDown={start('nw')}>
          <span className={`${knob} top-3 left-3`} />
        </span>
        <span className={`${handle} -top-5 -right-5 cursor-nesw-resize`} onPointerDown={start('ne')}>
          <span className={`${knob} top-3 right-3`} />
        </span>
        <span className={`${handle} -bottom-5 -left-5 cursor-nesw-resize`} onPointerDown={start('sw')}>
          <span className={`${knob} bottom-3 left-3`} />
        </span>
        <span className={`${handle} -right-5 -bottom-5 cursor-nwse-resize`} onPointerDown={start('se')}>
          <span className={`${knob} right-3 bottom-3`} />
        </span>
      </div>
    </div>
  );
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = src;
  });
}

/** Crops and downsizes to a JPEG data URL (max 2000 px on the long side). */
export async function cropToDataUrl(src: string, rect: Rect, maxSide = 2000): Promise<string> {
  const img = await loadImage(src);
  const sx = Math.round(rect.x * img.naturalWidth);
  const sy = Math.round(rect.y * img.naturalHeight);
  const sw = Math.max(1, Math.round(rect.w * img.naturalWidth));
  const sh = Math.max(1, Math.round(rect.h * img.naturalHeight));
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas unavailable');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.86);
}
