import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  ChevronLeft,
  ChevronRight,
  Users,
  Play,
  Square,
  RotateCcw,
  QrCode,
  Sparkles,
  Flag,
} from 'lucide-react';
import { api } from '../lib/api';
import { usePresenterSocket } from '../lib/socket';
import { SLIDES, type Slide } from '../deck';
import { SlideBackdrop } from '../components/SlideBackdrop';
import { QRCodeImage } from '../components/QRCode';
import { PollVisualization } from '../components/PollResults';
import { winnerOf } from '../lib/pollUtils';
import { RaceSimulation } from '../components/RaceSimulation';
import { Confetti } from '../components/Confetti';
import { DeliveryChart } from '../components/DeliveryChart';

export function Presenter() {
  const navigate = useNavigate();
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showJoin, setShowJoin] = useState(true);
  const [raceRunning, setRaceRunning] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [confetti, setConfetti] = useState(false);

  const { state, status, send } = usePresenterSocket(code);

  // Create a session once on mount, then host it over the socket.
  useEffect(() => {
    let active = true;
    api
      .createSession()
      .then((r) => active && setCode(r.code))
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not start session'));
    return () => {
      active = false;
    };
  }, []);

  const slideIndex = state?.currentSlide ?? 0;
  const slide: Slide = SLIDES[slideIndex];
  const poll = slide.poll;
  const results = poll && state ? state.polls[poll.id] : undefined;

  const goSlide = useCallback(
    (n: number) => {
      const target = Math.max(0, Math.min(SLIDES.length - 1, n));
      setRaceRunning(false);
      setRevealed(false);
      setConfetti(false);
      send({ t: 'setSlide', slide: target });
    },
    [send]
  );

  const togglePoll = useCallback(() => {
    if (!poll || !results) return;
    send({ t: 'setPoll', pollId: poll.id, open: !results.open });
  }, [poll, results, send]);

  const resetAll = useCallback(() => {
    setRevealed(false);
    setRaceRunning(false);
    setConfetti(false);
    send({ t: 'reset' });
  }, [send]);

  // Keyboard navigation (arrows / page up-down).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') goSlide(slideIndex + 1);
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') goSlide(slideIndex - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goSlide, slideIndex]);

  if (error) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="glass-panel max-w-md rounded-2xl p-8 text-center">
          <p className="text-lg font-semibold text-white">Couldn&apos;t start the session</p>
          <p className="mt-2 text-sm text-white/70">{error}</p>
          <button
            onClick={() => void navigate('/')}
            className="mt-5 rounded-lg bg-white/10 px-5 py-2.5 font-semibold text-white hover:bg-white/20"
          >
            Back to start
          </button>
        </div>
      </div>
    );
  }

  const joinUrl = code ? `${window.location.origin}/j/${code}` : '';
  const decisionWinner = poll?.type === 'final' && results ? winnerOf(poll, results) : null;
  const racePredWinner =
    poll?.id === 'race' && results
      ? (results.counts['drones'] ?? 0) >= (results.counts['reindeer'] ?? 0)
        ? 'drones'
        : 'reindeer'
      : 'drones';
  const connecting = status !== 'open' && !state;

  return (
    <div className="relative flex-1 overflow-hidden">
      <SlideBackdrop image={slide.image} accent={slide.accent}>
        <Confetti fire={confetti} originColor={slide.accent} />

        <div className="mx-auto flex h-full max-w-[1200px] flex-col px-6 pb-28 pt-8 sm:px-10">
          <div className="flex flex-1 flex-col justify-center">
            <div className="grid flex-1 items-center gap-8 lg:grid-cols-2">
              {/* Left: narrative */}
              <div className="max-w-xl">
                <p
                  key={`eyebrow-${slideIndex}`}
                  className="animate-rise-in text-[12px] font-bold uppercase tracking-[0.14em]"
                  style={{ color: slide.accent }}
                >
                  {slide.eyebrow}
                </p>
                <h2
                  key={`title-${slideIndex}`}
                  className="animate-rise-in mt-3 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl md:text-6xl"
                  style={{ color: '#FFF8EB' }}
                >
                  {renderTitle(slide)}
                </h2>
                <p key={`sub-${slideIndex}`} className="animate-rise-in mt-5 text-base text-white/75 md:text-lg">
                  {slide.subtitle}
                </p>

                {slide.narrative && (
                  <ul className="mt-6 space-y-3">
                    {slide.narrative.map((line, i) => (
                      <li
                        key={line}
                        className="glass-panel animate-rise-in rounded-xl px-4 py-3 text-base text-white/90 md:text-lg"
                        style={{ animationDelay: `${i * 80}ms` }}
                      >
                        {line}
                      </li>
                    ))}
                  </ul>
                )}

                {slideIndex === 0 && (
                  <div className="mt-7 inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm text-white/80">
                    <QrCode className="h-4 w-4" /> Scan the code to take your seat on the board
                  </div>
                )}
              </div>

              {/* Right: interactive activity */}
              <div className="w-full">
                {slide.chart === 'deliveries' ? (
                  <DeliveryChart />
                ) : poll && results ? (
                  <div className="glass-panel animate-pop-in rounded-2xl p-6">
                    <div className="mb-4 flex items-center justify-between gap-3">
                      <h3 className="text-xl font-bold text-white">{poll.question}</h3>
                      <LiveBadge open={results.open} total={results.total} />
                    </div>

                    {poll.id === 'race' ? (
                      <div className="space-y-5">
                        <PollVisualization poll={poll} results={results} />
                        <div className="border-t border-white/10 pt-4">
                          <RaceSimulation
                            predictedWinner={racePredWinner}
                            running={raceRunning}
                            onFinish={() => setConfetti(true)}
                          />
                        </div>
                      </div>
                    ) : poll.id === 'decision' && revealed ? (
                      <FinaleReveal poll={poll} winnerId={decisionWinner} results={results} />
                    ) : (
                      <PollVisualization
                        poll={poll}
                        results={results}
                        winnerId={poll.id === 'decision' ? decisionWinner : null}
                      />
                    )}

                    {results.total === 0 && !results.open && (
                      <p className="mt-4 text-sm text-white/55">
                        Open the poll so the board can vote from their phones.
                      </p>
                    )}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>

        {/* Join panel */}
        {showJoin && code && (
          <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
            <div className="glass-panel w-[210px] rounded-2xl p-4 text-center">
              <div className="mb-1 flex items-center justify-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-white/60">
                <Users className="h-3.5 w-3.5" />
                {state?.participantCount ?? 0} joined
              </div>
              <div className="mx-auto my-2 flex justify-center">
                <QRCodeImage value={joinUrl} size={150} />
              </div>
              <p className="text-xs text-white/55">Scan, or go to this screen&apos;s address</p>
              <p className="mt-1 text-xs text-white/70">
                code{' '}
                <span className="font-mono-dm text-lg font-bold tracking-[0.2em] text-white">{code}</span>
              </p>
              {state && state.participants.length > 0 && (
                <div className="mt-3 flex flex-wrap justify-center gap-1.5 border-t border-white/10 pt-3">
                  {state.participants.slice(0, 10).map((p) => (
                    <span key={p.id} className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/80">
                      {p.username}
                    </span>
                  ))}
                  {state.participants.length > 10 && (
                    <span className="text-[11px] text-white/50">+{state.participants.length - 10}</span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {connecting && (
          <div className="absolute left-1/2 top-6 z-20 -translate-x-1/2 rounded-full bg-white/10 px-4 py-1.5 text-xs text-white/70">
            Connecting live session…
          </div>
        )}

        {/* Controls bar (unobtrusive) */}
        <div className="absolute bottom-5 left-1/2 z-20 -translate-x-1/2">
          <div className="glass-panel flex items-center gap-1.5 rounded-full px-2 py-2 shadow-lg">
            <CtrlButton onClick={() => goSlide(slideIndex - 1)} disabled={slideIndex === 0} label="Previous slide">
              <ChevronLeft className="h-5 w-5" />
            </CtrlButton>

            <div className="flex items-center gap-1.5 px-2">
              {SLIDES.map((s) => (
                <button
                  key={s.index}
                  onClick={() => goSlide(s.index)}
                  aria-label={`Go to slide ${s.index + 1}`}
                  className="h-2.5 rounded-full transition-all"
                  style={{
                    width: s.index === slideIndex ? 24 : 10,
                    background: s.index === slideIndex ? slide.accent : 'rgba(255,255,255,0.3)',
                  }}
                />
              ))}
            </div>

            <CtrlButton onClick={() => goSlide(slideIndex + 1)} disabled={slideIndex === SLIDES.length - 1} label="Next slide">
              <ChevronRight className="h-5 w-5" />
            </CtrlButton>

            <span className="mx-1 h-6 w-px bg-white/15" />

            {poll && results && (
              <button
                onClick={togglePoll}
                className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-colors"
                style={
                  results.open
                    ? { background: 'rgba(255,255,255,0.12)', color: '#FFF8EB' }
                    : { background: '#FF3621', color: '#0B2026' }
                }
              >
                {results.open ? <Square className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {results.open ? 'Close poll' : 'Open poll'}
              </button>
            )}

            {poll?.id === 'race' && (
              <button
                onClick={() => setRaceRunning((r) => !r)}
                className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold"
                style={{ background: 'rgba(90,167,216,0.9)', color: '#0B2026' }}
              >
                <Flag className="h-4 w-4" />
                {raceRunning ? 'Reset race' : 'Run the race'}
              </button>
            )}

            {poll?.id === 'decision' && (
              <button
                onClick={() => {
                  if (results?.open) send({ t: 'setPoll', pollId: 'decision', open: false });
                  setRevealed(true);
                  setConfetti(true);
                }}
                className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold"
                style={{ background: '#E8B85A', color: '#0B2026' }}
              >
                <Sparkles className="h-4 w-4" />
                Reveal decision
              </button>
            )}

            <span className="mx-1 h-6 w-px bg-white/15" />

            <CtrlButton onClick={() => setShowJoin((s) => !s)} label="Toggle join panel">
              <QrCode className="h-5 w-5" />
            </CtrlButton>
            <CtrlButton onClick={resetAll} label="Reset all polls">
              <RotateCcw className="h-5 w-5" />
            </CtrlButton>
          </div>
        </div>
      </SlideBackdrop>
    </div>
  );
}

function renderTitle(slide: Slide) {
  if (!slide.highlight) return slide.title;
  const parts = slide.title.split(slide.highlight);
  return (
    <>
      {parts[0]}
      <span style={{ color: slide.accent }}>{slide.highlight}</span>
      {parts[1]}
    </>
  );
}

function LiveBadge({ open, total }: { open: boolean; total: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide"
      style={
        open
          ? { background: 'rgba(46,158,123,0.2)', color: '#8EE3C2' }
          : { background: 'rgba(255,255,255,0.1)', color: 'rgba(255,255,255,0.6)' }
      }
    >
      <span className="h-2 w-2 rounded-full" style={{ background: open ? '#2E9E7B' : 'rgba(255,255,255,0.5)' }} />
      {open ? 'Live' : 'Closed'} · {total}
    </span>
  );
}

function FinaleReveal({
  poll,
  winnerId,
  results,
}: {
  poll: NonNullable<Slide['poll']>;
  winnerId: string | null;
  results: import('../lib/api').PollResults;
}) {
  const winner = poll.options.find((o) => o.id === winnerId);
  if (!winner) return <PollVisualization poll={poll} results={results} />;
  const share = results.total ? Math.round(((results.counts[winner.id] ?? 0) / results.total) * 100) : 0;
  return (
    <div className="text-center">
      <p className="text-sm font-semibold uppercase tracking-wide text-white/60">The board has decided</p>
      <div className="my-3 animate-pop-in text-7xl">{winner.emoji}</div>
      <div className="animate-pop-in text-3xl font-extrabold md:text-4xl" style={{ color: winner.color }}>
        {winner.label}
      </div>
      <p className="mt-2 text-white/70">
        {share}% of the board · {results.total} {results.total === 1 ? 'vote' : 'votes'}
      </p>
      <div className="mt-5">
        <PollVisualization poll={poll} results={results} winnerId={winner.id} compact />
      </div>
    </div>
  );
}

function CtrlButton({
  children,
  onClick,
  disabled,
  label,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      className="flex h-10 w-10 items-center justify-center rounded-full text-white transition-colors hover:bg-white/15 disabled:opacity-30"
    >
      {children}
    </button>
  );
}
