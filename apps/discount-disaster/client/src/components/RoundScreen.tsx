import { Sparkles, RotateCcw, ArrowRight, Zap } from 'lucide-react';
import type { CategoryBaseline, RoundEvent } from '../game/types';
import { computeRound } from '../game/engine';
import { count, money, pct } from '../game/format';
import { CategoryCard } from './CategoryCard';
import { MetricTile, SatisfactionMeter } from './Metrics';
import { SantaFeedback } from './SantaFeedback';

export function RoundScreen({
  event,
  baselines,
  discounts,
  onDiscountChange,
  onResetToElves,
  onAdvance,
  isLastRound,
}: {
  event: RoundEvent;
  baselines: CategoryBaseline[];
  discounts: Record<string, number>;
  onDiscountChange: (category: string, value: number) => void;
  onResetToElves: () => void;
  onAdvance: () => void;
  isLastRound: boolean;
}) {
  const { perCategory, summary } = computeRound(baselines, discounts, event);
  const profitDelta = summary.playerProfit - summary.baselineProfit;
  const revDelta = summary.playerRevenue - summary.baselineRevenue;
  const baselineMargin = summary.baselineRevenue > 0 ? summary.baselineProfit / summary.baselineRevenue : 0;

  const maxAbs = Math.max(
    ...perCategory.map((c) => Math.max(Math.abs(c.sim.profit), Math.abs(c.baseline.profit))),
    1
  );

  return (
    <div className="mx-auto w-full" style={{ maxWidth: 1200 }}>
      {/* Round header */}
      <div className="rise-in flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="eyebrow flex flex-wrap items-center gap-x-2 gap-y-1" style={{ color: 'var(--color-gold-bright)' }}>
            <span className="whitespace-nowrap">Round {event.round} of 3</span>
            <span style={{ opacity: 0.5 }}>•</span>
            <span className="whitespace-nowrap">{event.tagline}</span>
          </div>
          <h1
            className="mt-1 text-[32px] font-extrabold leading-tight sm:text-[40px]"
            style={{ color: 'var(--stage-text)', letterSpacing: '-0.025em' }}
          >
            {event.name}
          </h1>
        </div>
        <RoundPips current={event.round} />
      </div>

      {/* Twist banner */}
      <div
        className="rise-in glass mt-4 flex items-start gap-3 p-4"
        style={{ borderColor: 'rgba(232,184,90,.5)', background: 'linear-gradient(180deg, rgba(232,184,90,.14), rgba(18,46,52,.85))' }}
      >
        <Zap className="mt-0.5 h-5 w-5 flex-shrink-0" style={{ color: 'var(--color-gold-bright)' }} aria-hidden />
        <div>
          <div className="text-[15px] font-bold" style={{ color: 'var(--color-gold-bright)' }}>
            Surprise Challenge · {event.twistTitle}
          </div>
          <p className="mt-0.5 text-[14px] leading-snug" style={{ color: 'var(--stage-text)' }}>
            {event.twistBody}
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
        {/* Left: product cards */}
        <div className="order-2 lg:order-1">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[20px] font-bold" style={{ color: 'var(--stage-text)' }}>
              Set your holiday prices
            </h2>
            <button className="btn-ghost-ice" style={{ minHeight: 38 }} onClick={onResetToElves}>
              <RotateCcw className="h-4 w-4" aria-hidden />
              Reset to elf prices
            </button>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {perCategory.map(({ base, sim }) => (
              <CategoryCard
                key={base.category}
                base={base}
                sim={sim}
                event={event}
                discount={discounts[base.category] ?? base.histDiscount}
                onChange={(v) => onDiscountChange(base.category, v)}
              />
            ))}
          </div>
        </div>

        {/* Right: live dashboard (sticky on desktop) */}
        <div className="order-1 lg:order-2">
          <div className="lg:sticky lg:top-4 space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <MetricTile
                label="Gross profit"
                value={money(summary.playerProfit)}
                delta={profitDelta}
                deltaLabel={`${money(profitDelta, { sign: true })} vs elves`}
                big
              />
              <MetricTile
                label="Revenue"
                value={money(summary.playerRevenue)}
                delta={revDelta}
                deltaLabel={`${money(revDelta, { sign: true })}`}
                big
              />
              <MetricTile label="Profit margin" value={pct(summary.playerMargin, 0)} delta={summary.playerMargin - baselineMargin} deltaLabel={`vs ${pct(baselineMargin, 0)} historical`} />
              <MetricTile
                label="Units sold"
                value={count(summary.units)}
                delta={summary.units - summary.baselineUnits}
                deltaLabel={`${summary.units >= summary.baselineUnits ? '+' : '-'}${count(Math.abs(summary.units - summary.baselineUnits))} vs base`}
              />
            </div>

            <SatisfactionMeter value={summary.satisfaction} />

            <SantaFeedback
              profit={summary.playerProfit}
              baselineProfit={summary.baselineProfit}
              satisfaction={summary.satisfaction}
            />

            {/* Profit comparison bars */}
            <div className="glass p-4">
              <div className="eyebrow mb-3" style={{ color: 'var(--stage-text-muted)' }}>
                Gross profit by category
              </div>
              <div className="flex items-center gap-4 text-[11px]" style={{ color: 'var(--stage-text-muted)' }}>
                <LegendDot color="var(--color-gold-bright)" label="Your plan" />
                <LegendDot color="#7b8f90" label="Historical" />
              </div>
              <div className="thin-scroll mt-3 max-h-[220px] space-y-2.5 overflow-y-auto pr-1">
                {perCategory.map(({ base, sim, baseline }) => (
                  <CompareRow
                    key={base.category}
                    label={base.category}
                    plan={sim.profit}
                    hist={baseline.profit}
                    maxAbs={maxAbs}
                  />
                ))}
              </div>
            </div>

            <button className="btn-magic w-full" onClick={onAdvance}>
              {isLastRound ? (
                <>
                  <Sparkles className="h-5 w-5" aria-hidden />
                  Lock in & see scorecard
                </>
              ) : (
                <>
                  Lock in prices & advance
                  <ArrowRight className="h-5 w-5" aria-hidden />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function RoundPips({ current }: { current: number }) {
  return (
    <div className="flex items-center gap-2">
      {[1, 2, 3].map((n) => (
        <span
          key={n}
          className="h-2.5 rounded-full transition-all"
          style={{
            width: n === current ? 28 : 10,
            background: n <= current ? 'var(--color-gold-bright)' : 'rgba(255,255,255,.2)',
          }}
        />
      ))}
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
}

/** A mirrored comparison bar: plan (gold) over historical (grey). */
function CompareRow({
  label,
  plan,
  hist,
  maxAbs,
}: {
  label: string;
  plan: number;
  hist: number;
  maxAbs: number;
}) {
  const bar = (v: number, color: string) => {
    const w = (Math.abs(v) / maxAbs) * 100;
    const neg = v < 0;
    return (
      <div className="relative h-3.5 w-full overflow-hidden rounded" style={{ background: 'rgba(255,255,255,.06)' }}>
        {/* center line */}
        <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,.18)' }} />
        <div
          className="absolute top-0 h-full"
          style={{
            width: `${w / 2}%`,
            background: neg ? '#ff8a7a' : color,
            left: neg ? undefined : '50%',
            right: neg ? '50%' : undefined,
            transition: 'width 360ms cubic-bezier(.2,0,0,1)',
            borderRadius: 2,
          }}
        />
      </div>
    );
  };
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--stage-text-muted)' }}>
        <span className="font-semibold" style={{ color: 'var(--stage-text)' }}>{label}</span>
        <span className="tnum font-mono" style={{ color: plan >= 0 ? 'var(--color-gold-bright)' : '#ff8a7a' }}>
          {money(plan)}
        </span>
      </div>
      <div className="space-y-1">
        {bar(plan, 'var(--color-gold-bright)')}
        {bar(hist, '#7b8f90')}
      </div>
    </div>
  );
}
