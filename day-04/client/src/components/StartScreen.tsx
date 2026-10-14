import { useEffect, useState } from 'react';
import { Portrait } from './Portrait';
import { GButton, Pill } from './ui';

const CAST_IDS = ['jingles', 'mrs_claus', 'comet', 'frost', 'tinsel'];

const LOADING_MESSAGES = [
  'Dusting the cooling rack for crumbs…',
  'The storyteller elf is spinning a fresh mystery…',
  'Hiding clues around the workshop…',
  'Briefing five very suspicious characters…',
  'Planting a red herring (or two)…',
  'Locking in tonight’s culprit…',
];

export function StartScreen({
  onStart,
  loading,
  error,
}: {
  onStart: () => void;
  loading: boolean;
  error: string | null;
}) {
  const [msgIdx, setMsgIdx] = useState(0);

  useEffect(() => {
    if (!loading) return;
    const t = setInterval(() => setMsgIdx((i) => (i + 1) % LOADING_MESSAGES.length), 2200);
    return () => clearInterval(t);
  }, [loading]);

  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-10 sm:px-8 sm:py-16">
      <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
        {/* Copy + CTA */}
        <div className="anim-rise text-center lg:text-left">
          <div className="mb-4 flex justify-center lg:justify-start">
            <Pill tone="gold">🍪 A North Pole Whodunit</Pill>
          </div>
          <h1 className="text-[40px] font-extrabold leading-[1.05] tracking-[-0.03em] text-[#FFF8EB] sm:text-[56px]">
            Who Stole <br className="hidden sm:block" />
            <span className="shimmer-gold">Santa&apos;s Cookies?</span>
          </h1>
          <p className="mx-auto mt-4 max-w-md text-[16px] leading-relaxed text-[#c7d2d2] lg:mx-0">
            Three dozen cookies vanished from the workshop cooling rack. You&apos;re the detective. Search the scene,
            grill five quirky suspects, and crack a brand-new AI-spun mystery every single time.
          </p>

          <div className="mt-7 flex flex-col items-center gap-3 sm:flex-row lg:items-start">
            {!loading ? (
              <GButton variant="gold" onClick={onStart} className="h-14 whitespace-nowrap px-7 text-[16px]">
                🔍 Begin the investigation
              </GButton>
            ) : (
              <div className="flex items-center gap-3 rounded-[12px] border border-white/15 bg-white/5 px-5 py-4">
                <Spinner />
                <span className="text-[14px] text-[#d8e4e4]">{LOADING_MESSAGES[msgIdx]}</span>
              </div>
            )}
          </div>

          {error && (
            <div className="mt-4 max-w-md rounded-[10px] border border-[rgba(255,114,95,0.4)] bg-[rgba(255,114,95,0.12)] p-3 text-[13px] text-[#ffb3a8]">
              {error}
            </div>
          )}

          <div className="mt-6 flex flex-wrap justify-center gap-4 text-[12px] text-[#8ba0a0] lg:justify-start">
            <span className="flex items-center gap-1.5">🗺️ Searchable crime scene</span>
            <span className="flex items-center gap-1.5">💬 Free-form interrogations</span>
            <span className="flex items-center gap-1.5">🔁 New mystery each game</span>
          </div>
        </div>

        {/* Suspect lineup teaser */}
        <div className="anim-rise glass p-6" style={{ animationDelay: '0.1s' }}>
          <p className="mb-4 text-center text-[12px] font-semibold uppercase tracking-[0.12em] text-[#7f9393]">
            Tonight&apos;s suspects
          </p>
          <div className="flex flex-wrap items-end justify-center gap-4">
            {CAST_IDS.map((id, i) => (
              <div
                key={id}
                className="anim-pop flex flex-col items-center"
                style={{ animationDelay: `${0.15 + i * 0.08}s` }}
              >
                <div style={{ filter: 'drop-shadow(0 6px 14px rgba(0,0,0,0.4))' }}>
                  <Portrait id={id} size={i === 2 ? 92 : 76} />
                </div>
              </div>
            ))}
          </div>
          <div className="gold-divider my-5" />
          <p className="text-center text-[13px] italic text-[#9fb3b3]">
            One of them has cookie crumbs to hide. The rest are just… suspicious.
          </p>
        </div>
      </div>
    </div>
  );
}

function Spinner() {
  return (
    <svg className="h-5 w-5 animate-spin text-[#FFD27F]" viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" opacity="0.25" />
      <path d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}
