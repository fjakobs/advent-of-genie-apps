import { useMemo, useState } from 'react';
import { useAnalyticsQuery, Skeleton } from '@databricks/appkit-ui/react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { AdventHeader } from './components/AdventHeader';
import { Snowfall } from './components/Effects';
import { IntroScreen } from './components/IntroScreen';
import { RoundScreen } from './components/RoundScreen';
import { Scorecard } from './components/Scorecard';
import { ROUND_EVENTS, ROUND_ORDER } from './game/config';
import { buildBaselines, computeRound } from './game/engine';
import { parseBaselineRows } from './game/parse';
import type { BaselineRow, CategoryBaseline, PhaseId, RoundSummary } from './game/types';

type Screen = { kind: 'intro' } | { kind: 'round'; index: number } | { kind: 'scorecard' };
type DiscountState = Record<PhaseId, Record<string, number>>;

function seedDiscounts(baselinesByPhase: Record<PhaseId, CategoryBaseline[]>): DiscountState {
  const out = {} as DiscountState;
  for (const phase of ROUND_ORDER) {
    out[phase] = {};
    for (const b of baselinesByPhase[phase]) out[phase][b.category] = b.histDiscount;
  }
  return out;
}

function Game({ rows }: { rows: BaselineRow[] }) {
  const baselinesByPhase = useMemo(() => {
    const map = {} as Record<PhaseId, CategoryBaseline[]>;
    for (const phase of ROUND_ORDER) map[phase] = buildBaselines(rows, phase);
    return map;
  }, [rows]);

  const historical = useMemo(() => {
    let netProfit = 0;
    let revenue = 0;
    let units = 0;
    for (const r of rows) {
      netProfit += r.net_profit;
      revenue += r.revenue;
      units += r.units_sold;
    }
    return { netProfit, revenue, units };
  }, [rows]);

  const [screen, setScreen] = useState<Screen>({ kind: 'intro' });
  const [discounts, setDiscounts] = useState<DiscountState>(() => seedDiscounts(baselinesByPhase));
  const [summaries, setSummaries] = useState<Partial<Record<PhaseId, RoundSummary>>>({});

  const resetGame = () => {
    setDiscounts(seedDiscounts(baselinesByPhase));
    setSummaries({});
    setScreen({ kind: 'intro' });
  };

  const handleDiscountChange = (phase: PhaseId, category: string, value: number) => {
    setDiscounts((prev) => ({ ...prev, [phase]: { ...prev[phase], [category]: value } }));
  };

  const resetPhaseToElves = (phase: PhaseId) => {
    const base: Record<string, number> = {};
    for (const b of baselinesByPhase[phase]) base[b.category] = b.histDiscount;
    setDiscounts((prev) => ({ ...prev, [phase]: base }));
  };

  const advanceFromRound = (index: number) => {
    const phase = ROUND_ORDER[index];
    const event = ROUND_EVENTS[phase];
    const { summary } = computeRound(baselinesByPhase[phase], discounts[phase], event);
    setSummaries((prev) => ({ ...prev, [phase]: summary }));
    if (index < ROUND_ORDER.length - 1) {
      setScreen({ kind: 'round', index: index + 1 });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      setScreen({ kind: 'scorecard' });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <div className="wonder-stage">
      <Snowfall />
      <div
        className="relative px-4 py-8 sm:px-6 sm:py-10"
        style={{ zIndex: 1, maxWidth: 1264, margin: '0 auto' }}
      >
        {screen.kind === 'intro' && (
          <IntroScreen
            historicalNetProfit={historical.netProfit}
            historicalRevenue={historical.revenue}
            historicalUnits={historical.units}
            onStart={() => setScreen({ kind: 'round', index: 0 })}
          />
        )}

        {screen.kind === 'round' &&
          (() => {
            const phase = ROUND_ORDER[screen.index];
            return (
              <RoundScreen
                key={phase}
                event={ROUND_EVENTS[phase]}
                baselines={baselinesByPhase[phase]}
                discounts={discounts[phase]}
                onDiscountChange={(cat, v) => handleDiscountChange(phase, cat, v)}
                onResetToElves={() => resetPhaseToElves(phase)}
                onAdvance={() => advanceFromRound(screen.index)}
                isLastRound={screen.index === ROUND_ORDER.length - 1}
              />
            );
          })()}

        {screen.kind === 'scorecard' && (
          <Scorecard summaries={summaries as Record<PhaseId, RoundSummary>} onReplay={resetGame} />
        )}
      </div>
    </div>
  );
}

function StageMessage({ children }: { children: React.ReactNode }) {
  return (
    <div className="wonder-stage">
      <Snowfall count={18} />
      <div className="relative mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center px-6 py-16 text-center" style={{ zIndex: 1 }}>
        {children}
      </div>
    </div>
  );
}

export default function App() {
  const params = useMemo(() => ({}), []);
  const { data, loading, error } = useAnalyticsQuery('holiday_baseline', params);
  const rows = useMemo(() => parseBaselineRows(data), [data]);

  return (
    <>
      <AdventHeader day={10} total={24} />
      {loading && (
        <StageMessage>
          <Loader2 className="h-10 w-10 animate-spin" style={{ color: 'var(--color-gold-bright)' }} aria-hidden />
          <h2 className="mt-5 text-[22px] font-bold" style={{ color: 'var(--stage-text)' }}>
            Counting the elves&rsquo; candy-cane receipts…
          </h2>
          <p className="mt-2 text-[14px]" style={{ color: 'var(--stage-text-muted)' }}>
            Loading live December sales from the TPC-DS retail dataset.
          </p>
          <div className="mt-6 w-full max-w-sm space-y-3">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        </StageMessage>
      )}

      {error && (
        <StageMessage>
          <div className="flex h-14 w-14 items-center justify-center rounded-full" style={{ background: 'rgba(179,38,30,.18)', border: '1px solid rgba(179,38,30,.5)' }}>
            <AlertTriangle className="h-7 w-7" style={{ color: '#ff8a7a' }} aria-hidden />
          </div>
          <h2 className="mt-5 text-[22px] font-bold" style={{ color: 'var(--stage-text)' }}>
            The workshop ledger is jammed
          </h2>
          <p className="mt-2 text-[14px]" style={{ color: 'var(--stage-text-muted)' }}>
            Couldn&rsquo;t load the holiday sales baseline from Databricks SQL.
          </p>
          <code className="mt-4 max-w-full overflow-x-auto rounded-md px-3 py-2 text-left text-[12px]" style={{ background: 'rgba(0,0,0,.3)', color: '#ffb3a8' }}>
            {error}
          </code>
        </StageMessage>
      )}

      {!loading && !error && rows.length === 0 && (
        <StageMessage>
          <h2 className="text-[22px] font-bold" style={{ color: 'var(--stage-text)' }}>
            No holiday sales found
          </h2>
          <p className="mt-2 text-[14px]" style={{ color: 'var(--stage-text-muted)' }}>
            The December baseline query returned no rows.
          </p>
        </StageMessage>
      )}

      {!loading && !error && rows.length > 0 && <Game rows={rows} />}
    </>
  );
}
