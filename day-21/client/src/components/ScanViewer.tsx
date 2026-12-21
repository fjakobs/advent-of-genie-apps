import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Maximize2, Minimize2, Minus, Plus, ScanSearch, RotateCcw } from 'lucide-react';
import { Button } from '@databricks/appkit-ui/react';
import { NEWSPAPER_NAME, SCAN_ATTRIBUTION, type LetterScan } from '../../../shared/scans';
import { formatDate } from '../lib/format';
import { cn } from '../lib/utils';

interface View {
  z: number;
  x: number;
  y: number;
}

interface Size {
  w: number;
  h: number;
}

function clampView(v: View, size: Size, iw: number, ih: number, f: number): View {
  const sw = iw * f * v.z;
  const sh = ih * f * v.z;
  const x = sw <= size.w ? (size.w - sw) / 2 : Math.min(0, Math.max(size.w - sw, v.x));
  const y = sh <= size.h ? (size.h - sh) / 2 : Math.min(0, Math.max(size.h - sh, v.y));
  return { z: v.z, x, y };
}

/**
 * Zoomable, pannable view of an original newspaper page. Opens framed on the letter
 * when the archive gave its position on the page. The image is shown unaltered.
 */
export function ScanViewer({ scan, className }: { scan: LetterScan; className?: string }) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; view: View } | null>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  const [view, setView] = useState<View | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const iw = scan.page.width;
  const ih = scan.page.height;
  const f = size.w && size.h ? Math.min(size.w / iw, size.h / ih) : 0;
  const maxZ = f ? Math.max(4, 2.5 / f) : 4;

  const fitView: View = clampView({ z: 1, x: 0, y: 0 }, size, iw, ih, f);
  const focusView: View = (() => {
    const r = scan.region;
    if (!r || !f) return fitView;
    const z = Math.min(maxZ, Math.max(1, Math.min((size.w * 0.7) / (r.w * f), (size.h * 0.55) / (r.h * f))));
    return clampView({ z, x: size.w / 2 - (r.x + r.w / 2) * f * z, y: size.h / 2 - (r.y + r.h / 2) * f * z }, size, iw, ih, f);
  })();
  const v = view ?? focusView;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({ w: entry.contentRect.width, h: entry.contentRect.height });
      setView(null);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [expanded]);

  const zoomAt = (factor: number, px: number, py: number, from: View = v) => {
    const z = Math.min(maxZ, Math.max(1, from.z * factor));
    const ratio = z / from.z;
    setView(clampView({ z, x: px - (px - from.x) * ratio, y: py - (py - from.y) * ratio }, size, iw, ih, f));
  };

  // Ctrl/⌘ + wheel (and trackpad pinch) zooms; in full screen a plain wheel zooms too
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!expanded && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0025), e.clientX - rect.left, e.clientY - rect.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  // Escape leaves full screen; lock page scroll while it is open
  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setExpanded(false);
    };
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [expanded]);

  const local = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.set(e.pointerId, local(e));
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Capture is best-effort; dragging still works inside the viewer
    }
    const pts = [...pointers.current.values()];
    if (pts.length === 2 && pts[0] && pts[1]) {
      gesture.current = { dist: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), view: v };
    }
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const now = local(e);
    pointers.current.set(e.pointerId, now);
    const pts = [...pointers.current.values()];
    if (pts.length === 2 && pts[0] && pts[1] && gesture.current) {
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
      zoomAt(dist / gesture.current.dist, mid.x, mid.y, gesture.current.view);
    } else if (pts.length === 1) {
      setView(clampView({ z: v.z, x: v.x + now.x - prev.x, y: v.y + now.y - prev.y }, size, iw, ih, f));
    }
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = 60;
    const c = { x: size.w / 2, y: size.h / 2 };
    const moves: Record<string, () => void> = {
      '+': () => zoomAt(1.4, c.x, c.y),
      '=': () => zoomAt(1.4, c.x, c.y),
      '-': () => zoomAt(1 / 1.4, c.x, c.y),
      '0': () => setView(fitView),
      ArrowLeft: () => setView(clampView({ ...v, x: v.x + step }, size, iw, ih, f)),
      ArrowRight: () => setView(clampView({ ...v, x: v.x - step }, size, iw, ih, f)),
      ArrowUp: () => setView(clampView({ ...v, y: v.y + step }, size, iw, ih, f)),
      ArrowDown: () => setView(clampView({ ...v, y: v.y - step }, size, iw, ih, f)),
    };
    const fn = moves[e.key];
    if (fn) {
      e.preventDefault();
      fn();
    }
  };

  const zoomPct = f ? Math.round(f * v.z * 100) : 0;
  const caption = `${NEWSPAPER_NAME}, ${formatDate(scan.newspaperDate)}, page ${scan.newspaperPage}, column ${scan.newspaperColumn}`;

  const controls = (
    <div className="flex flex-wrap items-center gap-1">
      <Button type="button" size="icon" variant="ghost" aria-label="Zoom out" onClick={() => zoomAt(1 / 1.4, size.w / 2, size.h / 2)} disabled={v.z <= 1}>
        <Minus aria-hidden="true" />
      </Button>
      <span className="w-12 text-center font-mono text-xs tabular-nums" aria-live="polite">
        {zoomPct}%
      </span>
      <Button type="button" size="icon" variant="ghost" aria-label="Zoom in" onClick={() => zoomAt(1.4, size.w / 2, size.h / 2)} disabled={v.z >= maxZ}>
        <Plus aria-hidden="true" />
      </Button>
      {scan.region ? (
        <Button type="button" size="sm" variant="ghost" onClick={() => setView(focusView)}>
          <ScanSearch aria-hidden="true" />
          The letter
        </Button>
      ) : null}
      <Button type="button" size="sm" variant="ghost" onClick={() => setView(fitView)}>
        <RotateCcw aria-hidden="true" />
        Whole page
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={() => setExpanded((x) => !x)} aria-pressed={expanded}>
        {expanded ? <Minimize2 aria-hidden="true" /> : <Maximize2 aria-hidden="true" />}
        {expanded ? 'Exit full screen' : 'Full screen'}
      </Button>
    </div>
  );

  return (
    <figure
      className={cn(
        expanded ? 'fixed inset-0 z-[70] flex flex-col bg-background p-3 sm:p-5' : 'flex flex-col',
        className,
      )}
      role={expanded ? 'dialog' : undefined}
      aria-modal={expanded ? true : undefined}
      aria-label={expanded ? `Original newspaper page, ${caption}` : undefined}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <p className="font-sans text-xs uppercase tracking-[0.12em] text-muted-foreground">Original newspaper page</p>
        {controls}
      </div>
      <div
        ref={viewportRef}
        tabIndex={0}
        role="img"
        aria-label={`Scan of ${caption}. Drag to pan; use plus and minus to zoom.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          zoomAt(2, e.clientX - rect.left, e.clientY - rect.top);
        }}
        onKeyDown={onKeyDown}
        className={cn(
          'relative touch-none select-none overflow-hidden border border-border bg-card shadow-[0_10px_30px_-18px_rgba(43,33,24,0.55)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          v.z > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in',
          expanded ? 'min-h-0 flex-1' : 'h-[68vh] max-h-[760px] min-h-[360px]',
        )}
      >
        {f > 0 ? (
          <div
            className="absolute left-0 top-0 origin-top-left will-change-transform"
            style={{ width: iw * f, height: ih * f, transform: `translate(${v.x}px, ${v.y}px) scale(${v.z})` }}
          >
            <img
              src={scan.page.src}
              width={iw}
              height={ih}
              alt=""
              draggable={false}
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
              className="block h-full w-full"
              data-scan-key={scan.letterKey}
            />
            {scan.region && loaded ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute border-accent"
                style={{
                  left: scan.region.x * f - 4 / v.z,
                  top: scan.region.y * f - 4 / v.z,
                  width: scan.region.w * f + 8 / v.z,
                  height: scan.region.h * f + 8 / v.z,
                  borderWidth: 2 / v.z,
                }}
              />
            ) : null}
          </div>
        ) : null}
        {failed ? (
          <p className="absolute inset-0 flex items-center justify-center p-6 text-center text-sm text-muted-foreground">
            The scan couldn’t be displayed. The original is on the archive page linked below.
          </p>
        ) : null}
      </div>
      <figcaption className="mt-3 space-y-1 text-xs text-muted-foreground">
        {scan.contentNote ? <p className="text-foreground">Content note: {scan.contentNote}</p> : null}
        <p className="text-sm text-foreground">{caption}</p>
        <p>
          {scan.regionSource === 'archive'
            ? 'The outlined area is this letter, as the archive clipped it. '
            : scan.regionSource === 'review'
              ? 'The outlined area is this letter. The archive gives no clipping for it, so the outline was placed by matching the transcription to the printed page. '
              : `The archive gives no exact position for this letter; it is in column ${scan.newspaperColumn}, in the Santa Claus letters. `}
          Scan: {SCAN_ATTRIBUTION}.{' '}
          <a href={scan.archivePageUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-primary underline underline-offset-2">
            View on the Portal to Texas History
          </a>
        </p>
      </figcaption>
    </figure>
  );
}
