import { useAnalyticsQuery } from '@databricks/appkit-ui/react';
import { Loader2, TriangleAlert } from 'lucide-react';
import { AnimatedNumber } from './AnimatedNumber';

interface HourRow {
  delivery_hour: number;
  deliveries: number;
  avg_distance: number;
  avg_fare: number;
}

const BLUE = '#5AA7D8';
const GOLD = '#E8B85A';

/**
 * Live "reindeer delivery telemetry" — the samples.nyctaxi.trips dataset
 * reframed as Santa's historical gift-delivery runs. Each taxi trip = one run.
 * Queried on behalf of the viewer via the analytics plugin.
 */
export function DeliveryChart() {
  const { data, loading, error } = useAnalyticsQuery<HourRow>('reindeer_deliveries');

  if (loading && !data) {
    return (
      <div className="glass-panel flex h-[320px] flex-col items-center justify-center rounded-2xl p-6">
        <Loader2 className="h-7 w-7 animate-spin text-white/70" />
        <p className="mt-3 text-sm text-white/60">Pulling live delivery telemetry from the Lakehouse…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="glass-panel flex h-[320px] flex-col items-center justify-center rounded-2xl p-6 text-center">
        <TriangleAlert className="h-7 w-7" style={{ color: '#FF9A8C' }} />
        <p className="mt-3 font-semibold text-white">Couldn&apos;t load the delivery data</p>
        <p className="mt-1 max-w-sm text-sm text-white/60">{error}</p>
      </div>
    );
  }

  // Analytics rows arrive as strings over SSE — coerce to numbers up front.
  const rows = (data ?? [])
    .map((r) => ({
      delivery_hour: Number(r.delivery_hour),
      deliveries: Number(r.deliveries),
      avg_distance: Number(r.avg_distance),
      avg_fare: Number(r.avg_fare),
    }))
    .filter((r) => Number.isFinite(r.delivery_hour) && r.delivery_hour >= 0 && r.delivery_hour <= 23);
  if (rows.length === 0) {
    return (
      <div className="glass-panel flex h-[320px] flex-col items-center justify-center rounded-2xl p-6 text-center">
        <div className="text-4xl">📭</div>
        <p className="mt-3 font-semibold text-white">No delivery runs on record yet</p>
      </div>
    );
  }

  const byHour = [...rows].sort((a, b) => a.delivery_hour - b.delivery_hour);
  const total = byHour.reduce((s, r) => s + r.deliveries, 0);
  const maxDeliveries = Math.max(...byHour.map((r) => r.deliveries));
  const peak = byHour.reduce((a, b) => (b.deliveries > a.deliveries ? b : a));
  const quiet = byHour.reduce((a, b) => (b.deliveries < a.deliveries ? b : a));
  const weightedDistance = byHour.reduce((s, r) => s + r.avg_distance * r.deliveries, 0) / total;
  const weightedFare = byHour.reduce((s, r) => s + r.avg_fare * r.deliveries, 0) / total;

  return (
    <div className="glass-panel animate-pop-in rounded-2xl p-5 sm:p-6">
      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Delivery runs" value={<AnimatedNumber value={total} />} tint={GOLD} />
        <Kpi label="Busiest hour" value={`${fmtHour(peak.delivery_hour)}`} tint={BLUE} />
        <Kpi label="Avg hop" value={`${weightedDistance.toFixed(1)} mi`} tint="#2E9E7B" />
        <Kpi label="Avg sleigh fuel" value={`$${weightedFare.toFixed(2)}`} tint="#D86B82" />
      </div>

      {/* Bar chart */}
      <div className="mt-6">
        <div className="mb-2 flex items-baseline justify-between">
          <p className="text-sm font-semibold text-white/80">Delivery runs by hour of the night</p>
          <span className="text-xs text-white/45">live · samples.nyctaxi.trips</span>
        </div>
        <div className="flex h-44 items-end gap-[3px]" role="img" aria-label="Delivery runs by hour">
          {byHour.map((r) => {
            const h = (r.deliveries / maxDeliveries) * 100;
            const isPeak = r.delivery_hour === peak.delivery_hour;
            return (
              <div key={r.delivery_hour} className="group relative flex flex-1 items-end">
                <div
                  className="w-full rounded-t-[3px] transition-[height] duration-700 ease-out"
                  style={{
                    height: `${h}%`,
                    minHeight: 3,
                    background: isPeak ? GOLD : BLUE,
                    boxShadow: isPeak ? '0 0 16px rgba(232,184,90,0.5)' : undefined,
                    opacity: isPeak ? 1 : 0.82,
                  }}
                />
                {/* hover tooltip */}
                <div className="pointer-events-none absolute -top-9 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-white px-2 py-1 text-[11px] font-semibold text-[#0B2026] opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                  {fmtHour(r.delivery_hour)} · {r.deliveries.toLocaleString()} runs
                </div>
              </div>
            );
          })}
        </div>
        {/* x-axis ticks */}
        <div className="mt-1.5 flex justify-between font-mono-dm text-[10px] text-white/40">
          {['12am', '6am', '12pm', '6pm', '11pm'].map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      </div>

      {/* Data-driven conclusion */}
      <p className="mt-5 rounded-xl bg-white/5 px-4 py-3 text-sm text-white/80">
        <span aria-hidden>🦌 </span>
        The fleet runs hardest around{' '}
        <span className="font-semibold" style={{ color: GOLD }}>
          {fmtHour(peak.delivery_hour)}
        </span>{' '}
        ({peak.deliveries.toLocaleString()} runs) and rests near{' '}
        <span className="font-semibold" style={{ color: BLUE }}>
          {fmtHour(quiet.delivery_hour)}
        </span>
        . Most hops are short — just {weightedDistance.toFixed(1)} miles — exactly where nimble drones
        could lighten the sleigh.
      </p>
    </div>
  );
}

function Kpi({ label, value, tint }: { label: string; value: React.ReactNode; tint: string }) {
  return (
    <div className="rounded-xl bg-white/5 px-3 py-3">
      <div className="font-mono-dm text-2xl font-bold leading-none tabular-nums" style={{ color: tint }}>
        {value}
      </div>
      <div className="mt-1.5 text-[11px] font-semibold uppercase tracking-wide text-white/50">{label}</div>
    </div>
  );
}

function fmtHour(h: number): string {
  const period = h < 12 ? 'am' : 'pm';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}${period}`;
}
