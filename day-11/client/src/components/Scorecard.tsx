import { BarChart } from '@databricks/appkit-ui/react';
import { RotateCcw, Trophy, Sparkles, Star as StarIcon } from 'lucide-react';
import type { PhaseId, RoundSummary } from '../game/types';
import { ROUND_EVENTS, ROUND_ORDER } from '../game/config';
import { verdict } from '../game/engine';
import { money, pct } from '../game/format';
import { MetricTile } from './Metrics';
import { Confetti } from './Effects';

export function Scorecard({
  summaries,
  onReplay,
}: {
  summaries: Record<PhaseId, RoundSummary>;
  onReplay: () => void;
}) {
  const rounds = ROUND_ORDER.map((id) => summaries[id]).filter((r): r is RoundSummary => Boolean(r));

  const totalPlayerProfit = rounds.reduce((s, r) => s + r.playerProfit, 0);
  const totalBaselineProfit = rounds.reduce((s, r) => s + r.baselineProfit, 0);
  const totalPlayerRevenue = rounds.reduce((s, r) => s + r.playerRevenue, 0);
  const totalUnits = rounds.reduce((s, r) => s + r.units, 0);
  const avgSatisfaction =
    totalUnits > 0 ? rounds.reduce((s, r) => s + r.satisfaction * r.units, 0) / totalUnits : 0;
  const swing = totalPlayerProfit - totalBaselineProfit;

  const v = verdict(totalPlayerProfit, totalBaselineProfit, avgSatisfaction);

  const chartData = rounds.map((r) => ({
    round: ROUND_EVENTS[r.phase].name,
    'Your plan': +(r.playerProfit / 1_000_000).toFixed(2),
    Historical: +(r.baselineProfit / 1_000_000).toFixed(2),
  }));

  return (
    <div className="mx-auto w-full" style={{ maxWidth: 1100 }}>
      {v.tone === 'win' && <Confetti />}
      {/* Verdict hero */}
      <div className="pop-in glass glass-xl p-6 text-center sm:p-10">
        <div className="eyebrow inline-flex items-center gap-2" style={{ color: 'var(--color-gold-bright)' }}>
          <Trophy className="h-4 w-4" aria-hidden />
          Santa&rsquo;s Final Verdict
        </div>
        <h1
          className="mx-auto mt-3 max-w-[20ch] text-[34px] font-extrabold leading-tight sm:text-[48px]"
          style={{ color: 'var(--stage-text)', letterSpacing: '-0.03em' }}
        >
          {v.title}
        </h1>
        <div className="mt-4 flex justify-center gap-1.5" aria-label={`${v.stars} out of 5 stars`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <StarIcon
              key={n}
              className="h-7 w-7"
              aria-hidden
              fill={n <= v.stars ? '#FFCC73' : 'transparent'}
              style={{ color: n <= v.stars ? '#FFCC73' : 'rgba(255,255,255,.25)' }}
            />
          ))}
        </div>
        <div className="mx-auto mt-5 flex max-w-[60ch] items-center gap-4 rounded-2xl p-4" style={{ background: 'rgba(255,54,33,.1)', border: '1px solid rgba(255,255,255,.12)' }}>
          <span className="text-[40px] leading-none">{v.tone === 'win' ? '🎅' : v.tone === 'fail' ? '😰' : '🤔'}</span>
          <p className="text-left text-[15px] leading-snug" style={{ color: 'var(--stage-text)' }}>
            {v.quip}
          </p>
        </div>
      </div>

      {/* Totals */}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricTile
          label="Total gross profit"
          value={money(totalPlayerProfit)}
          delta={swing}
          deltaLabel={`${money(swing, { sign: true })} vs elves`}
          big
        />
        <MetricTile label="Total revenue" value={money(totalPlayerRevenue)} big />
        <MetricTile
          label="Avg satisfaction"
          value={`${Math.round(avgSatisfaction)}`}
          delta={avgSatisfaction - 60}
          deltaLabel={avgSatisfaction >= 60 ? 'shoppers merry' : 'shoppers grumbling'}
          big
        />
        <MetricTile
          label="Elves' historical plan"
          value={money(totalBaselineProfit)}
          delta={-1}
          deltaLabel="the disaster baseline"
          goodWhenUp={false}
          big
        />
      </div>

      {/* Chart: profit by round */}
      <div className="mt-6 rounded-2xl p-5" style={{ background: 'var(--color-oat)', border: '1px solid var(--color-border)' }}>
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4" style={{ color: 'var(--color-gold-dark)' }} aria-hidden />
          <h2 className="text-[18px] font-bold" style={{ color: 'var(--color-navy)' }}>
            Gross profit by round — your plan vs the elves
          </h2>
        </div>
        <p className="mt-1 text-[12px]" style={{ color: 'var(--color-text-muted)' }}>
          Millions of dollars. Historical bars are modeled from actual TPC-DS December sales.
        </p>
        <div className="mt-3">
          <BarChart
            data={chartData}
            xKey="round"
            yKey={['Your plan', 'Historical']}
            colors={['#176B53', '#8B5D14']}
            showLegend
            height={300}
            ariaLabel="Gross profit by round, your plan versus historical"
          />
        </div>
      </div>

      {/* Per-round breakdown */}
      <div className="mt-6 grid gap-4 sm:grid-cols-3">
        {rounds.map((r) => {
          const e = ROUND_EVENTS[r.phase];
          const beat = r.playerProfit - r.baselineProfit;
          return (
            <div key={r.phase} className="glass p-4">
              <div className="flex items-center justify-between">
                <span className="text-[15px] font-bold" style={{ color: 'var(--stage-text)' }}>{e.name}</span>
                <span className="font-mono text-[12px]" style={{ color: 'var(--stage-text-muted)' }}>R{e.round}</span>
              </div>
              <div className="tnum mt-2 font-mono text-[24px] font-bold" style={{ color: r.playerProfit >= 0 ? 'var(--color-gold-bright)' : '#ff8a7a' }}>
                {money(r.playerProfit)}
              </div>
              <div className="mt-1 text-[12px]" style={{ color: 'var(--stage-text-muted)' }}>
                {money(beat, { sign: true })} vs elves · {pct(r.playerMargin, 0)} margin · 😊 {Math.round(r.satisfaction)}
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-8 flex justify-center">
        <button className="btn-magic btn-gold" onClick={onReplay} style={{ paddingInline: 40 }}>
          <RotateCcw className="h-5 w-5" aria-hidden />
          Play again
        </button>
      </div>
    </div>
  );
}
