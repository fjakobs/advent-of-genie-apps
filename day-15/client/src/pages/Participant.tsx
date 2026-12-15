import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { CheckCircle2, Users, Loader2 } from 'lucide-react';
import type { PollResults } from '../lib/api';
import { getParticipantId, getUsername, setUsername } from '../lib/identity';
import { useParticipantSocket } from '../lib/socket';
import { SLIDES, type PollDef, type Slide } from '../deck';
import { SlideBackdrop } from '../components/SlideBackdrop';
import { PollVisualization } from '../components/PollResults';

export function Participant() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const upper = code.toUpperCase();
  const [pid] = useState(() => getParticipantId());
  const [username, setName] = useState<string | null>(getUsername());

  const { state, status, send } = useParticipantSocket(upper, pid, username);

  if (!username) {
    return <NameGate code={upper} onDone={(n) => setName(n)} onCancel={() => void navigate('/')} />;
  }

  if (status === 'notfound') {
    return (
      <div className="relative flex-1">
        <SlideBackdrop accent="#FF5A43">
          <div className="mx-auto flex h-full max-w-md flex-col items-center justify-center px-6 text-center">
            <div className="text-5xl">🎅</div>
            <h1 className="mt-4 text-2xl font-extrabold text-white">Session not found</h1>
            <p className="mt-2 text-white/70">
              Code <span className="font-mono-dm font-bold">{upper}</span> isn&apos;t live. Check the
              screen and try again.
            </p>
            <button
              onClick={() => void navigate('/join')}
              className="mt-6 rounded-xl px-6 py-3 font-semibold"
              style={{ background: '#FF3621', color: '#0B2026' }}
            >
              Enter a different code
            </button>
          </div>
        </SlideBackdrop>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="relative flex-1">
        <SlideBackdrop accent="#5AA7D8">
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-white/70" />
            <p className="text-sm text-white/60">Connecting live…</p>
          </div>
        </SlideBackdrop>
      </div>
    );
  }

  const slideIndex = state.currentSlide;
  const slide = SLIDES[slideIndex];
  const poll = slide?.poll;
  const results: PollResults | undefined = poll ? state.polls[poll.id] : undefined;
  const myVote = poll ? state.myVotes[poll.id] : undefined;

  return (
    <div className="relative flex-1">
      <SlideBackdrop image={slide.image} accent={slide.accent} showSnow={false}>
        <div className="mx-auto flex h-full max-w-md flex-col px-5 py-6">
          {/* status bar */}
          <div className="flex items-center justify-between text-xs text-white/60">
            <span className="truncate">
              <span className="font-mono-dm font-bold tracking-[0.2em] text-white/80">{upper}</span>
              <span className="mx-2 opacity-40">·</span>
              <span className="text-white/70">{username}</span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-1.5">
              <Users className="h-3.5 w-3.5" />
              {state.participantCount} on the board
            </span>
          </div>

          {/* current slide context */}
          <div className="mt-6">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: slide.accent }}>
              {slide.eyebrow}
            </p>
            <h1 key={slideIndex} className="animate-rise-in mt-1 text-3xl font-extrabold leading-tight text-white">
              {slide.title}
            </h1>
          </div>

          {/* activity */}
          <div className="mt-6 flex-1">
            {!poll ? (
              <WatchScreen slide={slide} />
            ) : myVote !== undefined ? (
              <VotedCard poll={poll} myVote={myVote} results={results} />
            ) : results?.open ? (
              <VoteCard poll={poll} onVote={(answer) => send({ t: 'vote', pollId: poll.id, answer })} />
            ) : (
              <ClosedCard />
            )}
          </div>

          <button
            onClick={() => void navigate('/')}
            className="mt-6 self-center text-xs text-white/40 underline underline-offset-4"
          >
            Leave session
          </button>
        </div>
      </SlideBackdrop>
    </div>
  );
}

function NameGate({
  code,
  onDone,
  onCancel,
}: {
  code: string;
  onDone: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState('');
  const submit = () => {
    const clean = value.trim();
    if (clean.length < 1) return;
    setUsername(clean);
    onDone(clean);
  };
  return (
    <div className="relative flex-1">
      <SlideBackdrop image={SLIDES[0].image} accent="#E8B85A">
        <div className="mx-auto flex h-full max-w-md flex-col justify-center px-6 py-10">
          <p className="text-[12px] font-bold uppercase tracking-[0.14em]" style={{ color: '#FFCC73' }}>
            Joining session {code}
          </p>
          <h1 className="mt-3 text-4xl font-extrabold leading-tight" style={{ color: '#FFF8EB' }}>
            What should we call you?
          </h1>
          <p className="mt-3 text-white/70">
            Your name shows up on Santa&apos;s board of directors for this session.
          </p>
          <div className="glass-panel mt-8 rounded-2xl p-6">
            <label htmlFor="pname" className="text-sm font-semibold text-white/80">
              Your name
            </label>
            <input
              id="pname"
              value={value}
              onChange={(e) => setValue(e.target.value.slice(0, 24))}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              autoFocus
              autoComplete="off"
              placeholder="e.g. Jingle the Elf"
              className="mt-2 w-full rounded-xl border bg-white/10 px-4 py-3 text-lg text-white placeholder:text-white/30 focus:outline-none"
              style={{ borderColor: 'rgba(255,255,255,0.2)' }}
            />
            <button
              onClick={submit}
              className="mt-5 h-12 w-full rounded-xl text-base font-semibold"
              style={{ background: '#FF3621', color: '#0B2026' }}
            >
              Enter the keynote
            </button>
          </div>
          <button
            onClick={onCancel}
            className="mt-6 text-sm text-white/60 underline underline-offset-4 hover:text-white"
          >
            ← Back to start
          </button>
        </div>
      </SlideBackdrop>
    </div>
  );
}

function WatchScreen({ slide }: { slide: Slide }) {
  const { msg, icon } =
    slide.index === 0
      ? { msg: "You're in! Keep an eye on the big screen — your first vote is coming up.", icon: '🎄' }
      : slide.chart === 'deliveries'
        ? { msg: "Santa's live delivery data is up on the big screen 📊", icon: '📊' }
        : slide.narrative
          ? { msg: 'Sit back and watch the contenders face off on the main screen.', icon: '🦌' }
          : { msg: 'Eyes on the big screen ✨ — the next decision is on its way.', icon: '🎄' };
  return (
    <div className="glass-panel flex h-full flex-col items-center justify-center rounded-2xl p-8 text-center">
      <div className="animate-float text-5xl">{icon}</div>
      <p className="mt-4 text-lg font-semibold text-white">{msg}</p>
    </div>
  );
}

function ClosedCard() {
  return (
    <div className="glass-panel flex h-full flex-col items-center justify-center rounded-2xl p-8 text-center">
      <div className="text-4xl">⏳</div>
      <p className="mt-3 text-lg font-semibold text-white">Voting is closed</p>
      <p className="mt-1 text-sm text-white/60">Hang tight for the presenter to open it.</p>
    </div>
  );
}

function VoteCard({ poll, onVote }: { poll: PollDef; onVote: (answer: string | number) => void }) {
  const [slider, setSlider] = useState(50);
  const [submitted, setSubmitted] = useState(false);
  const fire = (answer: string | number) => {
    setSubmitted(true);
    onVote(answer);
  };
  return (
    <div className="glass-panel animate-pop-in rounded-2xl p-5">
      <h2 className="text-xl font-bold text-white">{poll.question}</h2>

      {poll.type === 'slider' ? (
        <div className="mt-6">
          <div className="text-center">
            <span className="font-mono-dm text-5xl font-bold" style={{ color: '#FFCC73' }}>
              {slider}%
            </span>
          </div>
          <input
            type="range"
            min={poll.min ?? 0}
            max={poll.max ?? 100}
            value={slider}
            onChange={(e) => setSlider(Number(e.target.value))}
            className="wonder-range mt-5 w-full"
            aria-label={poll.question}
          />
          <div className="mt-2 flex justify-between text-xs text-white/55">
            <span>{poll.lowLabel}</span>
            <span>{poll.highLabel}</span>
          </div>
          <button
            onClick={() => fire(slider)}
            disabled={submitted}
            className="mt-6 h-12 w-full rounded-xl text-base font-semibold disabled:opacity-60"
            style={{ background: '#E8B85A', color: '#0B2026' }}
          >
            {submitted ? 'Submitting…' : 'Lock in my budget'}
          </button>
        </div>
      ) : (
        <div className="mt-5 space-y-3">
          {poll.options.map((opt) => (
            <button
              key={opt.id}
              onClick={() => fire(opt.id)}
              disabled={submitted}
              className="flex w-full items-center gap-3 rounded-xl border px-4 py-4 text-left text-lg font-semibold text-white transition-transform hover:scale-[1.01] active:scale-100 disabled:opacity-60"
              style={{ borderColor: 'rgba(255,255,255,0.18)', background: 'rgba(255,255,255,0.06)' }}
            >
              <span
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-2xl"
                style={{ background: opt.color + '33' }}
              >
                {opt.emoji}
              </span>
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function VotedCard({
  poll,
  myVote,
  results,
}: {
  poll: PollDef;
  myVote: string | number;
  results?: PollResults;
}) {
  const chosen = poll.options.find((o) => o.id === myVote);
  return (
    <div className="glass-panel animate-pop-in rounded-2xl p-6 text-center">
      <CheckCircle2 className="mx-auto h-12 w-12" style={{ color: '#8EE3C2' }} />
      <p className="mt-3 text-xl font-bold text-white">Vote submitted!</p>
      {poll.type === 'slider' ? (
        <p className="mt-1 text-white/70">
          You backed a{' '}
          <span className="font-bold" style={{ color: '#FFCC73' }}>
            {myVote}%
          </span>{' '}
          drone investment.
        </p>
      ) : chosen ? (
        <p className="mt-1 text-white/70">
          You chose{' '}
          <span className="font-bold" style={{ color: chosen.color }}>
            {chosen.emoji} {chosen.label}
          </span>
        </p>
      ) : null}

      {results && (
        <div className="mt-5 border-t border-white/10 pt-5 text-left">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-white/50">Live results</p>
          <PollVisualization poll={poll} results={results} compact />
        </div>
      )}
      <p className="mt-4 text-xs text-white/45">Follow the big screen for what&apos;s next.</p>
    </div>
  );
}
