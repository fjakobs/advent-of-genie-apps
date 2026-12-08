import { TrendingDown, TrendingUp } from 'lucide-react';

/** A prominent simulated metric with a delta-vs-historical chip. */
export function MetricTile({
  label,
  value,
  delta,
  deltaLabel,
  goodWhenUp = true,
  big = false,
}: {
  label: string;
  value: string;
  delta?: number; // signed; drives up/down + color
  deltaLabel?: string;
  goodWhenUp?: boolean;
  big?: boolean;
}) {
  const good = delta == null ? null : goodWhenUp ? delta >= 0 : delta <= 0;
  const color =
    good == null ? 'var(--stage-text-muted)' : good ? 'var(--color-gold-bright)' : '#ff8a7a';
  return (
    <div className="glass flex flex-col justify-between p-4" style={{ minHeight: big ? 128 : 104 }}>
      <div className="eyebrow" style={{ color: 'var(--stage-text-muted)' }}>
        {label}
      </div>
      <div className="mt-1">
        <AnimatedValue value={value} className={big ? 'text-[34px]' : 'text-[26px]'} />
        {deltaLabel && (
          <div className="mt-1 flex items-center gap-1 text-[13px] font-semibold" style={{ color }}>
            {good != null &&
              (delta! >= 0 ? (
                <TrendingUp className="h-3.5 w-3.5" aria-hidden />
              ) : (
                <TrendingDown className="h-3.5 w-3.5" aria-hidden />
              ))}
            <span className="tnum">{deltaLabel}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Pulses when the displayed string changes. The `key` forces a remount on each
 *  new value so the one-shot CSS pulse replays — no effects or state needed. */
export function AnimatedValue({ value, className = '' }: { value: string; className?: string }) {
  return (
    <div
      key={value}
      className={`tnum value-pulse font-mono font-bold leading-none ${className}`}
      style={{ color: 'var(--stage-text)' }}
    >
      {value}
    </div>
  );
}

/** Horizontal customer-satisfaction meter (0-100). */
export function SatisfactionMeter({ value }: { value: number }) {
  const v = Math.round(value);
  const color = v >= 65 ? 'var(--color-evergreen)' : v >= 45 ? 'var(--color-gold)' : 'var(--color-berry)';
  const face = v >= 65 ? '😄' : v >= 45 ? '🙂' : v >= 25 ? '😕' : '😡';
  return (
    <div className="glass p-4">
      <div className="flex items-center justify-between">
        <div className="eyebrow" style={{ color: 'var(--stage-text-muted)' }}>
          Customer satisfaction
        </div>
        <span className="tnum font-mono text-[18px] font-bold" style={{ color: 'var(--stage-text)' }}>
          {face} {v}
        </span>
      </div>
      <div
        className="mt-2 h-2.5 w-full overflow-hidden rounded-full"
        style={{ background: 'rgba(255,255,255,.14)' }}
        role="progressbar"
        aria-valuenow={v}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className="h-full rounded-full"
          style={{ width: `${v}%`, background: color, transition: 'width 320ms cubic-bezier(.2,0,0,1)' }}
        />
      </div>
    </div>
  );
}
