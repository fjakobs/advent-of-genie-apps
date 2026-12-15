import type { PollDef } from '../deck';
import type { PollResults } from '../lib/api';
import { AnimatedNumber } from './AnimatedNumber';

function pct(count: number, total: number): number {
  return total > 0 ? (count / total) * 100 : 0;
}

/** Horizontal animated result bars for choice / prediction / final polls. */
export function ChoiceResults({
  poll,
  results,
  winnerId,
  compact = false,
}: {
  poll: PollDef;
  results: PollResults;
  winnerId?: string | null;
  compact?: boolean;
}) {
  const total = results.total;
  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-4'}>
      {poll.options.map((opt) => {
        const count = results.counts[opt.id] ?? 0;
        const share = pct(count, total);
        const isWinner = winnerId === opt.id;
        return (
          <div key={opt.id} className="animate-rise-in">
            <div className="mb-1 flex items-center justify-between gap-3">
              <span
                className={`flex items-center gap-2 font-semibold ${compact ? 'text-sm' : 'text-base md:text-lg'}`}
                style={{ color: '#FFF8EB' }}
              >
                <span aria-hidden className={compact ? 'text-lg' : 'text-2xl'}>
                  {opt.emoji}
                </span>
                {opt.label}
                {isWinner && (
                  <span
                    className="ml-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                    style={{ background: opt.color, color: '#0B2026' }}
                  >
                    Winner
                  </span>
                )}
              </span>
              <span className="font-mono-dm tabular-nums text-sm text-white/80">
                <AnimatedNumber value={Math.round(share)} />% ·{' '}
                <AnimatedNumber value={count} />
              </span>
            </div>
            <div
              className="relative overflow-hidden rounded-full"
              style={{ height: compact ? 12 : 20, background: 'rgba(255,255,255,0.1)' }}
            >
              <div
                className="h-full rounded-full transition-[width] duration-700 ease-out"
                style={{
                  width: `${share}%`,
                  background: opt.color,
                  boxShadow: isWinner ? `0 0 20px ${opt.color}` : undefined,
                }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Average gauge + distribution histogram for the budget slider poll. */
export function SliderResults({
  poll,
  results,
  compact = false,
}: {
  poll: PollDef;
  results: PollResults;
  compact?: boolean;
}) {
  const avg = results.sliderAverage;
  const histo = results.sliderHistogram ?? [];
  const maxBucket = Math.max(1, ...histo);
  return (
    <div className="space-y-4">
      <div className="flex items-end gap-3">
        <div
          className="font-mono-dm font-bold leading-none"
          style={{ color: '#FFCC73', fontSize: compact ? 40 : 64 }}
        >
          <AnimatedNumber value={Math.round(avg ?? 0)} />%
        </div>
        <div className="pb-1 text-sm text-white/70">
          average of <span className="font-semibold text-white">{results.total}</span>{' '}
          board {results.total === 1 ? 'vote' : 'votes'}
        </div>
      </div>

      {/* Histogram */}
      <div className="flex h-24 items-end gap-1.5" aria-hidden>
        {histo.map((v, i) => (
          <div
            key={i}
            className="flex-1 rounded-t-sm transition-[height] duration-700 ease-out"
            style={{
              height: `${(v / maxBucket) * 100}%`,
              minHeight: v > 0 ? 6 : 2,
              background: v > 0 ? '#5AA7D8' : 'rgba(255,255,255,0.08)',
            }}
          />
        ))}
      </div>
      <div className="flex justify-between text-xs text-white/55">
        <span>{poll.lowLabel ?? poll.min + '%'}</span>
        <span>{poll.highLabel ?? poll.max + '%'}</span>
      </div>
    </div>
  );
}

/** Dispatches to the right visualization for a poll's type. */
export function PollVisualization({
  poll,
  results,
  winnerId,
  compact,
}: {
  poll: PollDef;
  results: PollResults;
  winnerId?: string | null;
  compact?: boolean;
}) {
  if (poll.type === 'slider') return <SliderResults poll={poll} results={results} compact={compact} />;
  return <ChoiceResults poll={poll} results={results} winnerId={winnerId} compact={compact} />;
}


