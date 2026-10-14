import type { AccusationResult } from '../lib/game';
import { Portrait } from './Portrait';
import { Markdown } from './Markdown';
import { GButton, Pill } from './ui';

// Precomputed at module load so component render stays pure.
const CONFETTI = Array.from({ length: 60 }, (_, i) => ({
  i,
  left: Math.random() * 100,
  delay: -Math.random() * 6,
  dur: 4 + Math.random() * 4,
  color: ['#FFD27F', '#FF5A4A', '#4FD49A', '#78C6E8', '#E8617A'][i % 5],
  size: 5 + Math.random() * 6,
}));

export function Reveal({
  result,
  onPlayAgain,
  onReview,
}: {
  result: AccusationResult;
  onPlayAgain: () => void;
  onReview: () => void;
}) {
  const confetti = result.correct ? CONFETTI : [];

  return (
    <div className="relative mx-auto w-full max-w-3xl px-4 py-8 sm:py-12">
      {/* Confetti for a correct solve */}
      {confetti.length > 0 && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
          {confetti.map((c) => (
            <span
              key={c.i}
              style={{
                position: 'absolute',
                top: '-6%',
                left: `${c.left}%`,
                width: c.size,
                height: c.size * 1.6,
                background: c.color,
                borderRadius: 1,
                animation: `snowfall ${c.dur}s linear ${c.delay}s infinite`,
              }}
            />
          ))}
        </div>
      )}

      <div className="glass-strong anim-pop relative overflow-hidden">
        {/* Verdict banner */}
        <div
          className="px-6 py-6 text-center"
          style={{
            background: result.correct
              ? 'linear-gradient(135deg, rgba(23,107,83,0.5), rgba(47,174,122,0.2))'
              : 'linear-gradient(135deg, rgba(166,60,80,0.5), rgba(201,44,27,0.2))',
          }}
        >
          <Pill tone={result.correct ? 'green' : 'coral'}>
            {result.correct ? 'Case solved' : 'Case closed'}
          </Pill>
          <h2 className="mt-3 text-[30px] font-extrabold leading-tight text-[#FFF8EB] sm:text-[40px]">
            {result.correct ? (
              <span className="shimmer-gold">{result.verdict}</span>
            ) : (
              result.verdict
            )}
          </h2>
          <p className="mt-2 text-[14px] text-[#d8e4e4]">
            {result.correct
              ? `You correctly fingered ${result.culpritName}!`
              : `You accused ${result.accusedName}, but the real thief was ${result.culpritName}.`}
          </p>
        </div>

        <div className="p-6">
          {/* Culprit spotlight + score */}
          <div className="mb-5 flex flex-col items-center gap-4 sm:flex-row sm:items-start">
            <div className="relative shrink-0 text-center">
              <div style={{ filter: 'drop-shadow(0 0 24px rgba(232,184,90,0.45))' }}>
                <Portrait id={result.culpritId} size={110} />
              </div>
              <div className="mt-2 text-[15px] font-bold text-[#FFE3A2]">{result.culpritName}</div>
              <div className="text-[11px] uppercase tracking-wide text-[#9fb3b3]">The culprit</div>
            </div>
            <div className="flex-1">
              <div className="mb-2 flex items-center gap-2">
                <span className="text-[12px] font-semibold uppercase tracking-wide text-[#7f9393]">
                  Detective rating
                </span>
                <span className="font-mono text-[15px] font-bold text-[#FFE3A2]">{result.score}/100</span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${result.score}%`,
                    background: 'linear-gradient(90deg,#E8B85A,#FFD27F)',
                  }}
                />
              </div>
              {result.feedback && (
                <Markdown className="mt-3 text-[14px] leading-relaxed text-[#e7eeee]" text={result.feedback} />
              )}
            </div>
          </div>

          {/* Grand reveal */}
          <div className="rounded-[14px] border border-[rgba(232,184,90,0.3)] bg-[rgba(232,184,90,0.08)] p-5">
            <h3 className="mb-2 flex items-center gap-2 text-[16px] font-bold text-[#FFE3A2]">
              <span>🎬</span> The grand reveal
            </h3>
            <Markdown className="text-[15px] leading-relaxed text-[#f3efe4]" text={result.reveal} />
          </div>

          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <GButton variant="gold" onClick={onPlayAgain}>
              🎄 Play a new mystery
            </GButton>
            <GButton variant="ghost" onClick={onReview}>
              Review the case file
            </GButton>
          </div>
        </div>
      </div>
    </div>
  );
}
