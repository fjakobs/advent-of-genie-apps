import { Slider } from '@databricks/appkit-ui/react';
import { AlertTriangle } from 'lucide-react';
import type { CategoryBaseline, RoundEvent, SimResult } from '../game/types';
import { CATEGORY_META, DEFAULT_META, MAX_DISCOUNT, MIN_DISCOUNT } from '../game/config';
import { count, money, price as fmtPrice, pct } from '../game/format';
import { CategoryIcon } from './CategoryIcon';

export function CategoryCard({
  base,
  sim,
  discount,
  event,
  onChange,
}: {
  base: CategoryBaseline;
  sim: SimResult;
  discount: number;
  event: RoundEvent;
  onChange: (value: number) => void;
}) {
  const meta = CATEGORY_META[base.category] ?? DEFAULT_META;
  const profitable = sim.profit >= 0;
  const unitDelta = sim.units / base.units - 1;
  const belowCost = sim.price < base.cost;

  return (
    <div className={`festive-card p-4 sm:p-5 ${profitable ? 'festive-card--profit' : 'festive-card--loss'}`}>
      {/* Header */}
      <div className="flex items-start gap-3">
        <div
          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl"
          style={{
            background: profitable ? 'rgba(23,107,83,.22)' : 'rgba(255,54,33,.16)',
            border: '1px solid rgba(255,255,255,.14)',
          }}
        >
          <CategoryIcon
            name={meta.icon}
            className="h-5 w-5"
          />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[18px] font-bold leading-tight" style={{ color: 'var(--stage-text)' }}>
            {base.category}
          </h3>
          <p className="truncate text-[12px]" style={{ color: 'var(--stage-text-muted)' }}>
            {meta.blurb}
          </p>
        </div>
        <div className="text-right">
          <div className="tnum font-mono text-[22px] font-bold leading-none" style={{ color: 'var(--color-gold-bright)' }}>
            {pct(discount)}
          </div>
          <div className="eyebrow mt-0.5" style={{ color: 'var(--stage-text-muted)', fontSize: 10 }}>
            off
          </div>
        </div>
      </div>

      {/* Slider */}
      <div className="mt-4">
        <Slider
          className="disc-slider"
          value={[discount]}
          min={MIN_DISCOUNT}
          max={MAX_DISCOUNT}
          step={0.01}
          onValueChange={(v) => onChange(v[0] ?? 0)}
          aria-label={`${base.category} discount`}
        />
        <div className="mt-1.5 flex items-center justify-between text-[11px]" style={{ color: 'var(--stage-text-muted)' }}>
          <span className="tnum">
            Price {fmtPrice(sim.price)}{' '}
            <span style={{ color: 'var(--stage-text-muted)' }}>/ cost {fmtPrice(base.cost)}</span>
          </span>
          <span className="tnum">
            Elves ran {pct(base.histDiscount)}
          </span>
        </div>
      </div>

      {/* Outputs */}
      <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-3" style={{ borderColor: 'rgba(255,255,255,.1)' }}>
        <Stat label="Units" value={count(sim.units)} sub={`${unitDelta >= 0 ? '+' : ''}${pct(unitDelta)}`} subGood={unitDelta >= 0} />
        <Stat label="Revenue" value={money(sim.revenue)} />
        <Stat
          label="Profit"
          value={money(sim.profit)}
          valueColor={profitable ? 'var(--color-gold-bright)' : '#ff8a7a'}
          sub={`${pct(sim.margin, 0)} margin`}
          subGood={profitable}
        />
      </div>

      {/* Warnings */}
      {(sim.stockout || belowCost) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {belowCost && (
            <Warn icon color="#ff8a7a" text="Selling below cost" />
          )}
          {sim.stockout && (
            <Warn icon color="var(--color-gold-bright)" text={`Stockout — ${count(sim.demandUncapped - sim.units)} shoppers turned away`} />
          )}
        </div>
      )}
      {event.competitorDiscount != null && discount < event.competitorDiscount && !belowCost && (
        <div className="mt-3">
          <Warn color="#ff8a7a" text={`Frostmart is cheaper (${pct(event.competitorDiscount)} off) — losing foot traffic`} />
        </div>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  subGood,
  valueColor = 'var(--stage-text)',
}: {
  label: string;
  value: string;
  sub?: string;
  subGood?: boolean;
  valueColor?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="eyebrow truncate" style={{ color: 'var(--stage-text-muted)', fontSize: 10 }}>
        {label}
      </div>
      <div className="tnum font-mono text-[15px] font-bold leading-tight" style={{ color: valueColor }}>
        {value}
      </div>
      {sub && (
        <div className="tnum text-[11px]" style={{ color: subGood ? 'var(--color-evergreen)' : 'var(--stage-text-muted)' }}>
          {sub}
        </div>
      )}
    </div>
  );
}

function Warn({ text, color, icon }: { text: string; color: string; icon?: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
      style={{ background: 'rgba(255,255,255,.06)', border: `1px solid ${color}`, color }}
    >
      {icon && <AlertTriangle className="h-3 w-3" aria-hidden />}
      {text}
    </span>
  );
}
