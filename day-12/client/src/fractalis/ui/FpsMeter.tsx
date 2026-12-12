import { QUALITY_TIERS, TARGET_MS } from '../render/Renderer';
import { useEngine } from './useEngine';

const GRAPH_W = 132;
const GRAPH_H = 28;
/** Frame times above this are drawn clipped (10 fps). */
const GRAPH_MAX_MS = 100;

/**
 * On-screen performance meter (toggle with F). Frame rate, frame time, render resolution and
 * quality level, plus a bar graph of recent frames against the 30 fps target line.
 */
export function FpsMeter() {
  const snap = useEngine();
  const times = snap.frameTimes;
  const avg = times.length ? times.reduce((a, b) => a + b, 0) / times.length : 0;
  const worst = times.length ? Math.max(...times) : 0;
  const fps = avg > 0 ? 1000 / avg : 0;
  const tone = fps >= 28 ? 'text-primary' : fps >= 20 ? 'text-accent' : 'text-destructive';
  const barW = GRAPH_W / 90;
  const targetY = GRAPH_H - (TARGET_MS / GRAPH_MAX_MS) * GRAPH_H;
  const tier = QUALITY_TIERS[snap.qualityTier]?.name ?? '—';

  return (
    <div
      role="status"
      aria-label="Performance meter"
      className="pointer-events-none absolute top-4 left-4 z-20 rounded-md border border-foreground/10 bg-background/60 px-3 py-2 font-mono text-[11px] leading-tight text-muted-foreground backdrop-blur-md"
    >
      <div className="flex items-baseline gap-2">
        <span className={`text-lg font-semibold tabular-nums ${tone}`}>
          {fps <= 0 ? '—' : fps < 10 ? fps.toFixed(1) : fps.toFixed(0)}
        </span>
        <span>fps</span>
        <span className="ml-auto tabular-nums">{avg > 0 ? `${avg.toFixed(1)} ms` : 'measuring…'}</span>
      </div>
      <svg width={GRAPH_W} height={GRAPH_H} className="mt-1 block" aria-hidden>
        {times.map((ms, i) => {
          const h = Math.max(1, (Math.min(ms, GRAPH_MAX_MS) / GRAPH_MAX_MS) * GRAPH_H);
          const ok = ms <= TARGET_MS * 1.15;
          return (
            <rect
              key={i}
              x={GRAPH_W - (times.length - i) * barW}
              y={GRAPH_H - h}
              width={Math.max(0.5, barW - 0.3)}
              height={h}
              className={ok ? 'fill-primary/70' : 'fill-accent/80'}
            />
          );
        })}
        <line x1={0} x2={GRAPH_W} y1={targetY} y2={targetY} className="stroke-foreground/40" strokeDasharray="2 2" strokeWidth={1} />
      </svg>
      <div className="mt-1 flex justify-between gap-3 tabular-nums">
        <span>res {Math.round(snap.renderScale * 100)}%</span>
        <span>{tier}</span>
      </div>
      <div className="flex justify-between gap-3 tabular-nums">
        <span>worst {worst > 0 ? `${worst.toFixed(0)} ms` : '—'}</span>
        <span className="text-foreground/50">F to hide</span>
      </div>
    </div>
  );
}
