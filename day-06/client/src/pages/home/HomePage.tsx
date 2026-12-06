import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@databricks/appkit-ui/react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Gavel,
  Hand,
  History,
  Loader2,
  Pause,
  Play,
  MessageCircleQuestion,
  RefreshCw,
  Vote as VoteIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { collection, ELF_IDS, elves, useHomeData } from './data';
import type { Elf, ElfColor, ElfId, Message, SessionDetail, Speaker } from './data';
import { useVoice } from './voice';

const cn = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ');

const hatClass: Record<ElfColor, string> = {
  'chart-1': 'bg-chart-1',
  'chart-2': 'bg-chart-2',
  'chart-3': 'bg-chart-3',
  'chart-4': 'bg-chart-4',
  'chart-5': 'bg-chart-5',
};

const findElf = (id: ElfId): Elf => {
  const found = elves.find((e) => e.id === id);
  if (!found) throw new Error(`Missing elf: ${id}`);
  return found;
};

const elfMap: Record<ElfId, Elf> = {
  penny: findElf('penny'),
  sparky: findElf('sparky'),
  holly: findElf('holly'),
  dash: findElf('dash'),
  jingles: findElf('jingles'),
};
const isElfId = (v: string): v is ElfId => ELF_IDS.some((id) => id === v);

const seatOffset = ['mt-16 sm:mt-24', 'mt-6 sm:mt-10', 'mt-0', 'mt-6 sm:mt-10', 'mt-16 sm:mt-24'];

const phases = [
  { id: 'opening', label: 'Opening', description: 'Each elf states a first view' },
  { id: 'debate', label: 'Debate', description: 'The elves answer each other' },
  { id: 'vote', label: 'Vote', description: 'Each elf casts a vote' },
  { id: 'recommendation', label: 'Recommendation', description: "The council's advice to Santa" },
] as const;

const snowflakes = Array.from({ length: 18 }, (_, i) => ({
  id: `flake-${i}`,
  left: (i * 37) % 100,
  delay: (i * 0.73) % 6,
  duration: 5 + ((i * 1.3) % 4),
  size: 2 + (i % 3),
}));

const stanceLabel = { for: 'Leaning for', against: 'Leaning against', cautious: 'Weighing it' } as const;

const kindLabel: Record<Message['kind'], string> = {
  opening: 'opening statement',
  debate: 'debate',
  question: 'question',
  answer: 'answer',
  interrupt: 'interruption',
  info: 'new information',
  reaction: 'reaction',
};

function speakerName(s: Speaker): string {
  return s === 'santa' ? 'Santa' : elfMap[s].name;
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function fmtCount(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return String(n);
}

/** How long a line stays on the table when it isn't read aloud: about 170 words a minute, 4 to 35 seconds. */
function readingMs(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(35_000, Math.max(4_000, words * 350 + 1_500));
}

function latestStances(messages: Message[]): Partial<Record<ElfId, Message['stance']>> {
  const out: Partial<Record<ElfId, Message['stance']>> = {};
  for (const m of messages) if (m.speaker !== 'santa' && m.stance) out[m.speaker] = m.stance;
  return out;
}

function ElfPortrait({ elf, size, active, image }: { elf: Elf; size: 'sm' | 'lg'; active?: boolean; image?: boolean }) {
  return (
    <div
      aria-hidden
      className={cn(
        'relative shrink-0 overflow-hidden rounded-full bg-gradient-to-b from-secondary to-accent-foreground transition-all duration-500 motion-reduce:transition-none',
        size === 'lg' ? 'size-16 sm:size-24' : 'size-12',
        active ? 'scale-110 ring-4 ring-accent shadow-[0_0_44px_var(--accent)]' : 'ring-2 ring-accent/60',
      )}
    >
      {image ? (
        <img src={`/api/council/images/${elf.id}`} alt="" className="absolute inset-0 size-full object-cover" />
      ) : (
        <>
          <div
            className={cn('absolute left-[22%] top-[6%] h-[40%] w-[56%]', hatClass[elf.color])}
            style={{ clipPath: 'polygon(55% 0, 100% 100%, 0 100%)' }}
          />
          <div className="absolute left-[46%] top-[1%] size-[13%] rounded-full bg-secondary-foreground" />
          <div className="absolute left-[16%] top-[42%] h-[9%] w-[68%] rounded-full bg-secondary-foreground/90" />
          <div
            className="absolute left-[10%] top-[54%] h-[16%] w-[18%] bg-accent"
            style={{ clipPath: 'polygon(0 0, 100% 40%, 100% 100%)' }}
          />
          <div
            className="absolute right-[10%] top-[54%] h-[16%] w-[18%] bg-accent"
            style={{ clipPath: 'polygon(100% 0, 0 40%, 0 100%)' }}
          />
          <div className="absolute left-[25%] top-[48%] h-[44%] w-[50%] rounded-full bg-accent" />
          <div className="absolute left-[37%] top-[62%] size-[7%] rounded-full bg-accent-foreground" />
          <div className="absolute right-[37%] top-[62%] size-[7%] rounded-full bg-accent-foreground" />
          <div className="absolute left-[30%] top-[71%] size-[9%] rounded-full bg-primary/50" />
          <div className="absolute right-[30%] top-[71%] size-[9%] rounded-full bg-primary/50" />
          <div className="absolute left-[42%] top-[74%] h-[6%] w-[16%] rounded-b-full border-b-2 border-accent-foreground" />
        </>
      )}
    </div>
  );
}

function ControlPanel({ children }: { children: ReactNode }) {
  return <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4">{children}</div>;
}

function ThinkingDots() {
  return (
    <span aria-hidden className="inline-flex gap-1">
      <span className="elf-dot size-1.5 rounded-full bg-current" />
      <span className="elf-dot size-1.5 rounded-full bg-current [animation-delay:150ms]" />
      <span className="elf-dot size-1.5 rounded-full bg-current [animation-delay:300ms]" />
    </span>
  );
}

type Tool = 'interrupt' | 'ask' | 'info' | null;

export default function HomePage() {
  const { dilemmas, configError, sessions, sessionsLoading, sessionsError, images, session, speaking, busy, error, actions } =
    useHomeData();

  const [pinned, setPinned] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(0);
  const [tool, setTool] = useState<Tool>(null);
  const [askElf, setAskElf] = useState<ElfId>('penny');
  const [question, setQuestion] = useState('');
  const [interruptText, setInterruptText] = useState('');
  const [interruptElf, setInterruptElf] = useState<ElfId | 'last'>('last');
  const [infoText, setInfoText] = useState('');
  const [ownText, setOwnText] = useState('');
  const [ownError, setOwnError] = useState('');
  const [ruling, setRuling] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [status, setStatus] = useState('');
  // Pacing: lines are released to the table one at a time, each held until it has been read (or spoken).
  const [released, setReleased] = useState(0);
  const [doneId, setDoneId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [playKey, setPlayKey] = useState(0);
  const [voteDone, setVoteDone] = useState(0);
  const minutesRef = useRef<HTMLOListElement>(null);
  const voice = useVoice();
  const startedRef = useRef('');
  const holdTokenRef = useRef(0);
  const quietRef = useRef<string | null>(null);
  const lastRevealedRef = useRef(0);

  const messages = session?.messages ?? [];
  const votes = session?.votes ?? [];
  const shown = Math.min(released, messages.length);
  const visible = messages.slice(0, shown);
  const waiting = messages.length - shown;
  const releasedLine: Message | undefined = shown > 0 ? messages[shown - 1] : undefined;
  const shownIdx = pinned !== null ? Math.min(pinned, shown - 1) : shown - 1;
  const current: Message | undefined = visible[shownIdx];
  const repliedLine = current?.replyTo ? visible.find((m) => m.id === current.replyTo) : undefined;
  const atEnd = shownIdx >= shown - 1;
  const caughtUp = waiting === 0;
  const streaming = busy === 'start' || busy === 'debate' || busy === 'info' || busy === 'question' || busy === 'interrupt';
  const voiceSpeaker = voice.current?.speaker;
  const activeElf: ElfId | null =
    voiceSpeaker && voiceSpeaker !== 'santa'
      ? voiceSpeaker
      : caughtUp && speaking && speaking !== 'santa'
        ? speaking
        : current && current.speaker !== 'santa'
          ? current.speaker
          : null;
  const stances = latestStances(visible);
  const allRevealed = votes.length > 0 && revealed >= votes.length;
  const showVotes = (votes.length > 0 || busy === 'vote') && caughtUp;
  const showRecommendation = Boolean(session?.recommendation) && allRevealed && caughtUp;
  const phase =
    showRecommendation ? 'recommendation' : showVotes ? 'vote' : visible.some((m) => m.kind === 'debate') ? 'debate' : 'opening';
  const phaseIndex = session ? phases.findIndex((p) => p.id === phase) : -1;
  const canAct = Boolean(session) && session?.status === 'open' && !busy;
  const shownVotes = [...votes].sort((a, b) => a.order - b.order);
  const revealedVotes = shownVotes.slice(0, revealed);
  const forCount = revealedVotes.filter((v) => v.position === 'for').length;
  const againstCount = revealedVotes.filter((v) => v.position === 'against').length;
  const hasChamber = images.includes('chamber');
  const spoken = current && voice.progress?.id === current.id ? voice.progress.end : null;
  const readingBar = Boolean(current) && !voice.enabled && !paused && pinned === null && doneId !== current?.id;

  // Play the newest released line: read it aloud, or hold it on screen for reading time. Then mark it done.
  useEffect(() => {
    if (!releasedLine || paused) return;
    const line = releasedLine;
    const key = `${line.id}:${playKey}:${voice.enabled ? 'voice' : 'text'}`;
    if (startedRef.current === key) return;
    startedRef.current = key;
    holdTokenRef.current += 1;
    const token = holdTokenRef.current;
    // Already-shown lines (an opened session, or after catching up) stay silent; they were marked done there.
    if (quietRef.current === line.id) return;
    if (voice.enabled) {
      voice.speak({ id: line.id, speaker: line.speaker, text: line.content }, () => setDoneId(line.id));
    } else {
      window.setTimeout(() => {
        if (holdTokenRef.current === token) setDoneId(line.id);
      }, readingMs(line.content));
    }
  }, [releasedLine, paused, playKey, voice]);

  // Release the next line once the current one is done.
  useEffect(() => {
    if (paused || waiting === 0) return;
    if (shown > 0 && doneId !== releasedLine?.id) return;
    const t = window.setTimeout(() => setReleased(shown + 1), shown === 0 ? 200 : 700);
    return () => window.clearTimeout(t);
  }, [paused, waiting, shown, doneId, releasedLine]);

  // Reveal the votes one by one, each after the previous one has been read.
  useEffect(() => {
    if (!caughtUp || paused || revealed >= votes.length) return;
    if (voice.enabled && revealed > 0 && voteDone < revealed) return;
    const prevVote = revealed > 0 ? shownVotes[revealed - 1] : undefined;
    const delay = revealed === 0 ? 500 : voice.enabled ? 500 : readingMs(prevVote?.rationale ?? '');
    const t = window.setTimeout(() => setRevealed(revealed + 1), delay);
    return () => window.clearTimeout(t);
  }, [caughtUp, paused, revealed, votes.length, voice.enabled, voteDone, shownVotes]);

  // Announce each vote as its card flips, then the recommendation.
  useEffect(() => {
    const prev = lastRevealedRef.current;
    lastRevealedRef.current = revealed;
    if (!voice.enabled || !session || revealed !== prev + 1) return;
    const v = [...session.votes].sort((a, b) => a.order - b.order)[revealed - 1];
    const n = revealed;
    if (v) {
      voice.speak(
        { id: `vote-${session.id}-${v.elf}`, speaker: v.elf, text: `${elfMap[v.elf].name} votes ${v.position}. ${v.rationale}` },
        () => setVoteDone(n),
      );
    }
    if (revealed === session.votes.length && session.recommendation) {
      voice.speak({
        id: `rec-${session.id}`,
        speaker: 'santa',
        text: `The council recommends: ${session.recommendation.headline}`,
      });
    }
  }, [revealed, voice, session]);

  /** Shows every line received so far at once, silently. */
  const catchUp = () => {
    voice.stop();
    holdTokenRef.current += 1;
    const last = messages[messages.length - 1];
    quietRef.current = last?.id ?? null;
    setReleased(messages.length);
    setDoneId(last?.id ?? null);
    setPinned(null);
    setPaused(false);
  };

  const togglePause = () => {
    if (paused) {
      setPaused(false);
      setPlayKey((k) => k + 1);
    } else {
      setPaused(true);
      voice.stop();
      holdTokenRef.current += 1;
    }
  };

  /** Next: browse forward through earlier lines, or skip the rest of the line being read. */
  const goNext = () => {
    if (pinned !== null) {
      setPinned(shownIdx + 1 >= shown - 1 ? null : shownIdx + 1);
      return;
    }
    if (releasedLine && waiting > 0) {
      voice.stop();
      holdTokenRef.current += 1;
      setDoneId(releasedLine.id);
    }
  };

  // Keep the minutes scrolled to the newest line.
  useEffect(() => {
    const el = minutesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [shown]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const resetView = () => {
    setPinned(null);
    setTool(null);
    setRuling('');
  };

  const startSession = (input: { dilemmaId: string } | { custom: string }, label: string) => {
    resetView();
    voice.stop();
    holdTokenRef.current += 1;
    quietRef.current = null;
    setReleased(0);
    setDoneId(null);
    setPaused(false);
    setRevealed(0);
    setVoteDone(0);
    setStatus(`The council is convening on: ${label}`);
    void actions.start(input);
  };

  const submitOwnDilemma = () => {
    const text = ownText.trim();
    if (text.length < 10) {
      setOwnError('Describe your dilemma in at least 10 characters.');
      return;
    }
    setOwnText('');
    startSession({ custom: text }, text);
  };

  const openSession = (id: string) => {
    setDrawerOpen(false);
    resetView();
    voice.stop();
    void actions.open(id).then((s) => {
      if (s) {
        const last = s.messages[s.messages.length - 1];
        quietRef.current = last?.id ?? null;
        holdTokenRef.current += 1;
        setReleased(s.messages.length);
        setDoneId(last?.id ?? null);
        setPaused(false);
        lastRevealedRef.current = s.votes.length;
        setRevealed(s.votes.length);
        setVoteDone(s.votes.length);
        setStatus(`Opened the session on: ${s.title}`);
      }
    });
  };

  const withSession = (fn: (s: SessionDetail) => void) => {
    if (session) fn(session);
  };

  const onInterrupt = () => {
    catchUp();
    if (streaming) {
      actions.halt();
      setStatus('You raised your hand. The council falls silent.');
    }
    setPinned(null);
    setTool(tool === 'interrupt' && !streaming ? null : 'interrupt');
  };

  const submitInterrupt = () =>
    withSession((s) => {
      const text = interruptText.trim();
      if (text.length < 3) return;
      setInterruptText('');
      setTool(null);
      setPinned(null);
      setStatus('You took the floor.');
      void actions.interrupt(s.id, text, interruptElf === 'last' ? null : interruptElf);
    });

  const submitQuestion = () =>
    withSession((s) => {
      const q = question.trim();
      if (q.length < 3) return;
      setQuestion('');
      setTool(null);
      setPinned(null);
      setStatus(`You asked ${elfMap[askElf].name} a question.`);
      void actions.ask(s.id, askElf, q);
    });

  const submitInfo = () =>
    withSession((s) => {
      const text = infoText.trim();
      if (text.length < 5) return;
      setInfoText('');
      setTool(null);
      setPinned(null);
      setStatus('You shared new information with the council.');
      void actions.info(s.id, text);
    });

  const anotherRound = () =>
    withSession((s) => {
      setTool(null);
      setPinned(null);
      setRevealed(0);
      setVoteDone(0);
      setStatus('Another round of debate begins.');
      void actions.debate(s.id);
    });

  const callVote = () =>
    withSession((s) => {
      catchUp();
      setTool(null);
      setRevealed(0);
      setVoteDone(0);
      setStatus('You called the vote.');
      void actions.vote(s.id);
    });

  const decide = (choice: 'majority' | 'minority' | 'custom') =>
    withSession((s) => {
      const rec = s.recommendation;
      const rationale =
        choice === 'custom' ? ruling.trim() : choice === 'majority' ? (rec?.majoritySummary ?? '') : (rec?.minoritySummary ?? '');
      void actions.decide(s.id, choice, rationale).then((ok) => {
        if (ok) setStatus('Your final decision is recorded in past sessions.');
      });
    });

  const thinkingName = speaking ? speakerName(speaking) : null;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header>
        <div className="sticky top-0 z-50 h-16 border-t-[3px] border-t-primary bg-accent-foreground text-secondary-foreground sm:h-[76px]">
          <div className="mx-auto flex h-full max-w-[1200px] items-center gap-2 px-4 sm:gap-4 sm:px-8">
            <svg viewBox="0 0 24 24" className="size-[27px] shrink-0 fill-primary sm:size-8" role="img" aria-label="Databricks">
              <title>Databricks</title>
              <path d={collection.logoPath} />
            </svg>
            <span aria-hidden className="mx-2 h-6 w-px shrink-0 bg-secondary-foreground/25 sm:mx-4" />
            <span className="whitespace-nowrap text-xs font-extrabold uppercase tracking-[0.06em] sm:text-[15px]">
              {collection.name}
            </span>
            <span className="hidden min-w-0 flex-1 truncate text-sm font-medium text-secondary-foreground/85 sm:block">
              · {collection.appTitle}
            </span>
            <span className="ml-auto shrink-0 whitespace-nowrap rounded-full border border-accent/65 bg-accent/10 px-2 py-2 font-mono text-[11px] font-bold text-accent sm:px-3 sm:text-xs">
              {collection.dayLabel}
            </span>
          </div>
        </div>

        <div className="bg-accent-foreground text-secondary-foreground">
          <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-4 pb-8 pt-6 sm:px-6">
            <div className="space-y-2">
              <h1 className="text-4xl font-extrabold leading-tight tracking-tight sm:text-[56px] sm:leading-[1.05]">
                The AI Elf <span className="text-accent">Council</span>
              </h1>
              <p className="max-w-2xl text-[15px] text-secondary-foreground/75">
                You are Santa. Bring your hardest Christmas calls to five elves: they argue, change their minds, vote and
                advise you. The final word is yours.
              </p>
            </div>
            <Button
              variant="outline"
              className="border-accent/50 bg-transparent text-[15px] font-semibold text-secondary-foreground hover:bg-secondary-foreground/10 hover:text-secondary-foreground"
              onClick={() => setDrawerOpen(true)}
            >
              <History /> Past sessions ({sessionsLoading ? '…' : sessions.length})
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Phase stepper */}
        <nav aria-label="Council phases">
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {phases.map((p, i) => {
              const done = i < phaseIndex;
              const now = i === phaseIndex;
              return (
                <li
                  key={p.id}
                  aria-current={now ? 'step' : undefined}
                  className={cn(
                    'flex items-start gap-3 rounded-xl border p-3',
                    now ? 'border-accent bg-accent/15' : 'border-border bg-card',
                  )}
                >
                  <span
                    className={cn(
                      'flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold',
                      done && 'bg-secondary text-secondary-foreground',
                      now && 'bg-accent text-accent-foreground',
                      !done && !now && 'bg-muted text-muted-foreground',
                    )}
                  >
                    {done ? <Check className="size-4" /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{p.label}</span>
                    <span className="block text-[13px] text-muted-foreground">{p.description}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Chamber stage */}
        <section
          aria-label="Council chamber"
          className="relative overflow-hidden rounded-3xl bg-accent-foreground px-3 pb-8 pt-6 text-secondary-foreground sm:px-8"
        >
          {hasChamber && (
            <img
              src="/api/council/images/chamber"
              alt=""
              aria-hidden
              className="pointer-events-none absolute inset-0 size-full object-cover opacity-45"
            />
          )}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-accent-foreground/40 via-accent-foreground/30 to-accent-foreground/80"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-secondary/40 via-transparent to-primary/10"
          />

          <div className="relative">
            {voice.supported && (
              <div className="mb-3 flex justify-center sm:absolute sm:right-0 sm:top-0 sm:mb-0">
                <Button
                  aria-pressed={voice.enabled}
                  onClick={() => {
                    voice.toggle(!current);
                    setPlayKey((k) => k + 1);
                  }}
                  className={cn(
                    'text-[15px] font-semibold',
                    voice.enabled
                      ? 'bg-accent text-accent-foreground hover:bg-accent/90'
                      : 'border border-accent/70 bg-accent-foreground/70 text-secondary-foreground hover:bg-accent-foreground',
                  )}
                  title="Hear each elf speak in their own voice"
                >
                  {voice.enabled ? <Volume2 /> : <VolumeX />} {voice.enabled ? 'Voices on' : 'Turn on voices'}
                </Button>
              </div>
            )}
            <p className="mb-3 text-center text-[13px] font-semibold text-secondary-foreground/70">
              {session ? 'Now discussing' : 'The chamber awaits'}
            </p>
            <p className="mx-auto mb-5 max-w-xl text-center text-lg font-bold">
              {session?.title ?? 'Choose a dilemma below to convene the council'}
            </p>

            {!hasChamber && (
              <div
                aria-hidden
                className="relative mx-auto h-32 w-24 overflow-hidden rounded-t-full border-4 border-accent/30 bg-gradient-to-b from-secondary/50 to-accent-foreground sm:h-40 sm:w-32"
              >
                <div className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 bg-accent/30" />
                <div className="absolute inset-x-0 top-1/2 h-1 bg-accent/30" />
                {snowflakes.map((s) => (
                  <span
                    key={s.id}
                    className="elf-snow absolute top-0 rounded-full bg-secondary-foreground/80"
                    style={{
                      left: `${s.left}%`,
                      width: s.size,
                      height: s.size,
                      animationDelay: `${s.delay}s`,
                      animationDuration: `${s.duration}s`,
                    }}
                  />
                ))}
              </div>
            )}

            {/* Seats */}
            <div className={cn('mx-auto grid max-w-3xl grid-cols-5 gap-1 sm:gap-4', hasChamber ? 'mt-4' : '-mt-2')}>
              {elves.map((elf, i) => {
                const active = activeElf === elf.id;
                const thinking = speaking === elf.id;
                const stance = stances[elf.id];
                return (
                  <div key={elf.id} className={cn('flex flex-col items-center text-center', seatOffset[i])}>
                    <button
                      type="button"
                      aria-label={`Ask ${elf.name} a question`}
                      disabled={!canAct}
                      onClick={() => {
                        setAskElf(elf.id);
                        setTool('ask');
                      }}
                      className={cn(
                        'rounded-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:cursor-default',
                        thinking && 'elf-bob',
                      )}
                    >
                      <ElfPortrait elf={elf} size="lg" active={active} image={images.includes(elf.id)} />
                    </button>
                    <span className={cn('mt-3 text-sm font-bold sm:text-[18px]', active && 'text-accent')}>{elf.name}</span>
                    <span className="hidden text-[13px] font-semibold text-secondary-foreground/70 sm:block">{elf.title}</span>
                    {stance && (
                      <span className="mt-1 hidden whitespace-nowrap rounded-full border border-secondary-foreground/25 bg-accent-foreground/60 px-2 py-0.5 text-xs font-semibold sm:inline-block">
                        {stanceLabel[stance]}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Round table: the speech surface */}
            <div className="mx-auto mt-6 max-w-2xl rounded-[2.5rem] border-[6px] border-accent/50 bg-secondary px-5 py-6 shadow-[0_0_80px_-12px_var(--accent)] sm:rounded-[999px] sm:px-16 sm:py-9">
              {showVotes && !showRecommendation ? (
                <div aria-live="polite" className="space-y-2 text-center">
                  <p className="text-[18px] font-bold text-accent">
                    {votes.length === 0 ? 'The elves are casting their votes' : 'The council is voting'}
                  </p>
                  {votes.length === 0 ? (
                    <p className="flex items-center justify-center gap-2 text-[15px]">
                      Sealing the ballots <ThinkingDots />
                    </p>
                  ) : (
                    <div className="flex items-center justify-center gap-8">
                      <div>
                        <div className="font-mono text-[32px] font-bold tabular-nums">{fmtCount(forCount)}</div>
                        <div className="text-[13px] font-semibold text-secondary-foreground/70">For</div>
                      </div>
                      <div>
                        <div className="font-mono text-[32px] font-bold tabular-nums">{fmtCount(againstCount)}</div>
                        <div className="text-[13px] font-semibold text-secondary-foreground/70">Against</div>
                      </div>
                    </div>
                  )}
                </div>
              ) : showRecommendation && session?.recommendation ? (
                <div className="space-y-2 text-center">
                  <p className="text-[18px] font-bold text-accent">The council recommends</p>
                  <p className="text-[17px] leading-[26px]">{session.recommendation.headline}</p>
                  {session.decision && (
                    <p className="text-[13px] font-semibold text-secondary-foreground/80">Santa has made the final decision.</p>
                  )}
                </div>
              ) : current ? (
                <div aria-live="polite" className="space-y-3 text-center">
                  <div key={current.id} className="elf-say space-y-3">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {current.speaker !== 'santa' && (
                        <span aria-hidden className={cn('size-2.5 rounded-full', hatClass[elfMap[current.speaker].color])} />
                      )}
                      <span className="text-[18px] font-bold text-accent">{speakerName(current.speaker)}</span>
                      <span className="text-[13px] font-semibold text-secondary-foreground/70">
                        {kindLabel[current.kind]}, round {current.round}
                        {repliedLine ? `, replying to ${speakerName(repliedLine.speaker)}` : ''}
                      </span>
                      {current.changedMind && (
                        <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-accent-foreground">
                          Changed mind
                        </span>
                      )}
                    </div>
                    {spoken !== null ? (
                      <p className="text-[17px] leading-[26px]">
                        <span className="text-secondary-foreground">{current.content.slice(0, spoken)}</span>
                        <span className="text-secondary-foreground/45">{current.content.slice(spoken)}</span>
                      </p>
                    ) : (
                      <p className="text-[17px] leading-[26px]">{current.content}</p>
                    )}
                    {readingBar && (
                      <div aria-hidden className="mx-auto h-1 w-40 overflow-hidden rounded-full bg-secondary-foreground/15 motion-reduce:hidden">
                        <div
                          className="elf-read h-full rounded-full bg-accent"
                          style={{ animationDuration: `${readingMs(current.content)}ms` }}
                        />
                      </div>
                    )}
                  </div>
                  {caughtUp && streaming && thinkingName && (
                    <p className="flex items-center justify-center gap-2 text-[13px] font-semibold text-secondary-foreground/80">
                      {thinkingName} is gathering their thoughts <ThinkingDots />
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={shownIdx <= 0}
                      onClick={() => setPinned(Math.max(0, shownIdx - 1))}
                      className="text-secondary-foreground hover:bg-secondary-foreground/10 hover:text-secondary-foreground"
                    >
                      <ChevronLeft /> Back
                    </Button>
                    <span className="whitespace-nowrap font-mono text-xs text-secondary-foreground/70">
                      {shownIdx + 1} of {shown}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={atEnd && waiting === 0}
                      onClick={goNext}
                      className="border-secondary-foreground/40 bg-transparent text-secondary-foreground hover:bg-secondary-foreground/10 hover:text-secondary-foreground"
                    >
                      Next <ChevronRight />
                    </Button>
                    {pinned === null && (!caughtUp || doneId !== current.id || paused) && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={togglePause}
                        aria-pressed={paused}
                        className="text-secondary-foreground hover:bg-secondary-foreground/10 hover:text-secondary-foreground"
                      >
                        {paused ? <Play /> : <Pause />} {paused ? 'Resume' : 'Pause'}
                      </Button>
                    )}
                    {voice.enabled && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const line = current;
                          voice.stop();
                          voice.speak({ id: line.id, speaker: line.speaker, text: line.content }, () => setDoneId(line.id));
                        }}
                        className="text-secondary-foreground hover:bg-secondary-foreground/10 hover:text-secondary-foreground"
                      >
                        <Volume2 /> Hear again
                      </Button>
                    )}
                  </div>
                  {waiting > 0 && (
                    <p className="flex flex-wrap items-center justify-center gap-2 text-[13px] text-secondary-foreground/80">
                      {waiting === 1 ? '1 more line is waiting.' : `${waiting} more lines are waiting.`}
                      <Button
                        size="sm"
                        variant="link"
                        onClick={catchUp}
                        className="h-auto p-0 text-[13px] text-accent"
                      >
                        Show them all now
                      </Button>
                    </p>
                  )}
                  {atEnd && caughtUp && !busy && session?.status === 'open' && (
                    <p className="text-[13px] text-secondary-foreground/75">
                      Your move, Santa: question an elf, share news, call another round or call the vote.
                    </p>
                  )}
                </div>
              ) : busy === 'start' || busy === 'load' || waiting > 0 ? (
                <p aria-live="polite" className="flex items-center justify-center gap-2 text-center text-[17px]">
                  {busy === 'load'
                    ? 'Opening the minutes'
                    : thinkingName
                      ? `${thinkingName} is preparing an opening statement`
                      : 'The council is gathering'}{' '}
                  <ThinkingDots />
                </p>
              ) : (
                <p className="text-center text-[17px] leading-[26px]">
                  The candles are lit and five elves are waiting. Pick a dilemma or bring your own.
                </p>
              )}
            </div>
          </div>
        </section>

        {/* Santa's controls */}
        <Card>
          <CardHeader>
            <CardTitle>Santa&apos;s controls</CardTitle>
            <CardDescription>
              Steer the debate, then call the vote when you&apos;ve heard enough. You can interrupt at any moment.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              <Button
                variant={tool === 'interrupt' ? 'secondary' : 'outline'}
                aria-pressed={tool === 'interrupt'}
                disabled={!session || session.status !== 'open' || (Boolean(busy) && !streaming)}
                onClick={onInterrupt}
                className="text-[15px] font-semibold"
                title="Stop the council and take the floor"
              >
                <Hand /> Interrupt
              </Button>
              <Button
                variant={tool === 'ask' ? 'secondary' : 'outline'}
                aria-pressed={tool === 'ask'}
                disabled={!canAct}
                onClick={() => setTool(tool === 'ask' ? null : 'ask')}
                className="text-[15px] font-semibold"
                title="Put a direct question to one elf"
              >
                <MessageCircleQuestion /> Ask an elf
              </Button>
              <Button
                variant={tool === 'info' ? 'secondary' : 'outline'}
                aria-pressed={tool === 'info'}
                disabled={!canAct}
                onClick={() => setTool(tool === 'info' ? null : 'info')}
                className="text-[15px] font-semibold"
                title="Share a fact the council hasn't heard"
              >
                <FilePlus2 /> Add new info
              </Button>
              <Button
                variant="outline"
                disabled={!session || session.status === 'decided' || Boolean(busy)}
                onClick={anotherRound}
                className="text-[15px] font-semibold"
                title="Let the elves debate once more"
              >
                {busy === 'debate' ? <Loader2 className="animate-spin" /> : <RefreshCw />} Another round
              </Button>
              <Button
                disabled={!canAct || messages.length === 0}
                onClick={callVote}
                className="text-[15px] font-semibold"
                title="Each elf casts a vote, then the council advises you"
              >
                {busy === 'vote' ? <Loader2 className="animate-spin" /> : <VoteIcon />} Call the vote
              </Button>
            </div>

            {tool === 'interrupt' && session?.status === 'open' && (
              <ControlPanel>
                <form
                  className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitInterrupt();
                  }}
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="interrupt-elf">Who should answer</Label>
                    <Select
                      value={interruptElf}
                      onValueChange={(v) => {
                        if (v === 'last' || isElfId(v)) setInterruptElf(v);
                      }}
                    >
                      <SelectTrigger id="interrupt-elf" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="last">Whoever spoke last</SelectItem>
                        {elves.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="interrupt-text">What you say</Label>
                    <Input
                      id="interrupt-text"
                      value={interruptText}
                      maxLength={500}
                      placeholder="Hold on! What happens to the reindeer?"
                      onChange={(e) => setInterruptText(e.target.value)}
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={interruptText.trim().length < 3 || Boolean(busy)}
                    className="text-[15px] font-semibold"
                  >
                    Take the floor
                  </Button>
                </form>
              </ControlPanel>
            )}

            {tool === 'ask' && canAct && (
              <ControlPanel>
                <form
                  className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitQuestion();
                  }}
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="ask-elf">Elf</Label>
                    <Select
                      value={askElf}
                      onValueChange={(v) => {
                        if (isElfId(v)) setAskElf(v);
                      }}
                    >
                      <SelectTrigger id="ask-elf" className="w-full">
                        <SelectValue placeholder="Choose an elf" />
                      </SelectTrigger>
                      <SelectContent>
                        {elves.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.name}, {e.focus}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ask-question">Your question</Label>
                    <Input
                      id="ask-question"
                      value={question}
                      maxLength={500}
                      placeholder={`What worries you most, ${elfMap[askElf].name}?`}
                      onChange={(e) => setQuestion(e.target.value)}
                    />
                  </div>
                  <Button type="submit" disabled={question.trim().length < 3} className="text-[15px] font-semibold">
                    Ask {elfMap[askElf].name}
                  </Button>
                </form>
              </ControlPanel>
            )}

            {tool === 'info' && canAct && (
              <ControlPanel>
                <form
                  className="space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitInfo();
                  }}
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="new-info">What&apos;s new</Label>
                    <Textarea
                      id="new-info"
                      rows={3}
                      maxLength={800}
                      value={infoText}
                      placeholder="The drone supplier just offered a free one-year trial."
                      onChange={(e) => setInfoText(e.target.value)}
                    />
                  </div>
                  <Button type="submit" disabled={infoText.trim().length < 5} className="text-[15px] font-semibold">
                    Share with the council
                  </Button>
                </form>
              </ControlPanel>
            )}

            <p aria-live="polite" className="mt-3 min-h-5 text-sm text-muted-foreground">
              {status}
            </p>
            {error && (
              <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 text-sm font-semibold text-destructive">
                {error}
                <Button variant="ghost" size="sm" onClick={actions.clearError}>
                  Dismiss
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Votes */}
        {showVotes && (
          <Card>
            <CardHeader>
              <CardTitle>Council vote</CardTitle>
              <CardDescription>
                {votes.length === 0
                  ? 'The elves are deciding…'
                  : revealed < votes.length
                    ? `Revealing vote ${revealed + 1} of ${votes.length}`
                    : `${forCount} for, ${againstCount} against`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {(votes.length > 0 ? shownVotes : []).map((v, i) => {
                  const elf = elfMap[v.elf];
                  const flipped = i < revealed;
                  return (
                    <div key={v.elf} className="[perspective:1000px]">
                      <div
                        className="grid transition-transform duration-700 [transform-style:preserve-3d] motion-reduce:transition-none"
                        style={{ transform: flipped ? 'rotateY(180deg)' : 'rotateY(0deg)' }}
                      >
                        <div
                          aria-hidden={flipped}
                          className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-accent/50 bg-accent-foreground p-4 text-secondary-foreground [backface-visibility:hidden] [grid-area:1/1]"
                        >
                          <ElfPortrait elf={elf} size="sm" image={images.includes(elf.id)} />
                          <span className="text-[15px] font-semibold">{elf.name}</span>
                          <span className="text-[13px] text-secondary-foreground/70">Sealed vote</span>
                        </div>
                        <div
                          aria-hidden={!flipped}
                          className="flex flex-col gap-2 rounded-xl border bg-card p-4 [backface-visibility:hidden] [grid-area:1/1] [transform:rotateY(180deg)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[18px] font-bold">{elf.name}</span>
                            <Badge variant={v.position === 'for' ? 'default' : 'destructive'}>
                              {v.position === 'for' ? 'For' : 'Against'}
                            </Badge>
                          </div>
                          <p className="text-sm">{v.rationale}</p>
                          {v.changedMind && (
                            <Badge variant="outline" className="w-fit">
                              Changed mind
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
                {votes.length === 0 &&
                  elves.map((elf) => (
                    <div
                      key={elf.id}
                      className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-accent/50 bg-accent-foreground p-4 text-secondary-foreground"
                    >
                      <ElfPortrait elf={elf} size="sm" image={images.includes(elf.id)} />
                      <span className="text-[15px] font-semibold">{elf.name}</span>
                      <span className="flex items-center gap-2 text-[13px] text-secondary-foreground/70">
                        Thinking <ThinkingDots />
                      </span>
                    </div>
                  ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Recommendation and Santa's decision */}
        {showRecommendation && session?.recommendation && (
          <Card className="border-accent">
            <CardHeader>
              <CardTitle className="text-xl">{session.recommendation.headline}</CardTitle>
              <CardDescription>For: {session.title}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl bg-secondary p-4 text-secondary-foreground">
                  <p className="text-[15px] font-semibold">
                    Majority ({session.recommendation.majorityPosition === 'tie' ? 'tied' : session.recommendation.majorityPosition}
                    ):{' '}
                    {votes
                      .filter((v) => v.position === session.recommendation?.majorityPosition)
                      .map((v) => elfMap[v.elf].name)
                      .join(', ') || '—'}
                  </p>
                  <p className="mt-2 text-[15px] leading-6">{session.recommendation.majoritySummary}</p>
                </div>
                <div className="rounded-xl border border-border bg-muted/40 p-4">
                  <p className="text-[15px] font-semibold">
                    Minority:{' '}
                    {votes
                      .filter((v) => v.position !== session.recommendation?.majorityPosition)
                      .map((v) => elfMap[v.elf].name)
                      .join(', ') || 'none, the vote was unanimous'}
                  </p>
                  <p className="mt-2 text-[15px] leading-6">{session.recommendation.minoritySummary}</p>
                </div>
              </div>
              {session.recommendation.conditions.length > 0 && (
                <div>
                  <p className="text-[15px] font-semibold">Conditions the council raised</p>
                  <ul className="mt-2 space-y-1.5">
                    {session.recommendation.conditions.map((c) => (
                      <li key={c} className="flex gap-2 text-sm">
                        <Check className="mt-0.5 size-4 shrink-0 text-success" />
                        {c}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {session.decision ? (
                <div className="rounded-xl border-2 border-accent bg-accent/10 p-4">
                  <p className="flex items-center gap-2 text-[15px] font-bold">
                    <Gavel className="size-4" />
                    Santa&apos;s final decision:{' '}
                    {session.decision.decision === 'majority'
                      ? 'followed the majority'
                      : session.decision.decision === 'minority'
                        ? 'sided with the minority'
                        : 'made his own ruling'}
                  </p>
                  {session.decision.decision === 'custom' && (
                    <p className="mt-2 text-[15px] leading-6">{session.decision.rationale}</p>
                  )}
                  <p className="mt-1 text-[13px] text-muted-foreground">Decided {fmtDate(session.decision.decidedAt)}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-[15px] font-semibold">Your final decision, Santa</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      onClick={() => decide('majority')}
                      disabled={Boolean(busy) || session.recommendation.majorityPosition === 'tie'}
                      className="text-[15px] font-semibold"
                    >
                      <Gavel /> Follow the majority
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => decide('minority')}
                      disabled={
                        Boolean(busy) ||
                        votes.every((v) => v.position === session.recommendation?.majorityPosition)
                      }
                      className="text-[15px] font-semibold"
                    >
                      Side with the minority
                    </Button>
                    <Button variant="ghost" onClick={anotherRound} disabled={Boolean(busy)} className="text-[15px] font-semibold">
                      <RefreshCw /> Not yet: another round
                    </Button>
                  </div>
                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      decide('custom');
                    }}
                  >
                    <Label htmlFor="own-ruling">Or write your own ruling</Label>
                    <Textarea
                      id="own-ruling"
                      rows={2}
                      maxLength={800}
                      value={ruling}
                      placeholder="We'll pilot it on one route next year, with the reindeer on standby."
                      onChange={(e) => setRuling(e.target.value)}
                    />
                    <Button
                      type="submit"
                      variant="secondary"
                      disabled={ruling.trim().length < 3 || Boolean(busy)}
                      className="text-[15px] font-semibold"
                    >
                      Announce my ruling
                    </Button>
                  </form>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
          {/* Minutes */}
          <Card className="min-w-0">
            <CardHeader>
              <CardTitle>Council minutes</CardTitle>
              <CardDescription>Everything said in this session, saved as it happens</CardDescription>
            </CardHeader>
            <CardContent>
              {visible.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {session || busy === 'start' ? 'Waiting for the first opening statement…' : 'No session yet.'}
                </p>
              ) : (
                <ol ref={minutesRef} className="max-h-[28rem] space-y-3 overflow-y-auto pr-1">
                  {visible.map((m, i) => {
                    const reply = m.replyTo ? visible.find((x) => x.id === m.replyTo) : undefined;
                    return (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => setPinned(i >= shown - 1 ? null : i)}
                          className={cn(
                            'flex w-full gap-3 rounded-lg p-2 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            i === shownIdx && 'bg-muted/60',
                          )}
                        >
                          <span
                            aria-hidden
                            className={cn(
                              'mt-1.5 size-2.5 shrink-0 rounded-full',
                              m.speaker === 'santa' ? 'bg-primary' : hatClass[elfMap[m.speaker].color],
                            )}
                          />
                          <span className="min-w-0">
                            <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                              {speakerName(m.speaker)}
                              <span className="font-normal text-muted-foreground">
                                {kindLabel[m.kind]}, round {m.round}
                                {reply ? `, to ${speakerName(reply.speaker)}` : ''}
                              </span>
                              {m.changedMind && (
                                <Badge variant="outline" className="h-5">
                                  Changed mind
                                </Badge>
                              )}
                            </span>
                            <span className="block text-sm text-muted-foreground">{m.content}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </CardContent>
          </Card>

          {/* Dilemma picker */}
          <Card>
            <CardHeader>
              <CardTitle>Choose a dilemma</CardTitle>
              <CardDescription>Picking one starts a fresh session. Earlier ones stay in past sessions.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {configError && <p className="text-sm text-destructive">{configError}</p>}
              {dilemmas.length === 0 && !configError && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Loading dilemmas…
                </p>
              )}
              {dilemmas.map((d) => {
                const selected = session?.dilemmaKey === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={selected}
                    disabled={Boolean(busy)}
                    onClick={() => startSession({ dilemmaId: d.id }, d.title)}
                    className={cn(
                      'w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60',
                      selected ? 'border-accent bg-accent/15' : 'border-border hover:bg-muted/50',
                    )}
                  >
                    <span className="block text-[15px] font-semibold">{d.title}</span>
                    <span className="mt-0.5 block text-[13px] text-muted-foreground">{d.summary}</span>
                  </button>
                );
              })}
              <form
                className="space-y-2 pt-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitOwnDilemma();
                }}
              >
                <Label htmlFor="own-dilemma">Your own dilemma</Label>
                <Textarea
                  id="own-dilemma"
                  rows={3}
                  maxLength={1000}
                  value={ownText}
                  placeholder="Should the reindeer get a four-day week in January?"
                  aria-invalid={Boolean(ownError)}
                  onChange={(e) => {
                    setOwnText(e.target.value);
                    if (ownError) setOwnError('');
                  }}
                />
                {ownError && <p className="text-sm text-destructive">{ownError}</p>}
                <Button type="submit" variant="secondary" disabled={Boolean(busy)} className="text-[15px] font-semibold">
                  Bring it to the council
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </main>

      <footer className="mx-auto max-w-6xl px-4 pb-8 text-[13px] text-muted-foreground sm:px-6">
        Advent of Genie Apps · Built with Databricks. The elves&apos; words are written live by an AI model.
      </footer>

      {/* Past sessions drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Close past sessions"
            className="flex-1 bg-accent-foreground/60"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="sessions-title"
            className="flex h-full w-full max-w-md flex-col border-l border-border bg-background"
          >
            <div className="flex items-center justify-between border-b border-border p-4">
              <h2 id="sessions-title" className="text-lg font-bold">
                Past sessions
              </h2>
              <Button variant="ghost" size="icon" aria-label="Close past sessions" onClick={() => setDrawerOpen(false)}>
                <X />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto p-4">
              {sessionsError && <p className="text-sm text-destructive">{sessionsError}</p>}
              {sessionsLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
              {!sessionsLoading && !sessionsError && sessions.length === 0 && (
                <p className="text-sm text-muted-foreground">
                  No sessions yet. Every council you convene is saved here with its debate, votes and your decision.
                </p>
              )}
              <ul className="space-y-3">
                {sessions.map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => openSession(s.id)}
                      disabled={Boolean(busy)}
                      className={cn(
                        'w-full rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        session?.id === s.id && 'border-accent',
                      )}
                    >
                      <span className="flex items-start justify-between gap-3">
                        <span className="text-[15px] font-semibold">{s.title}</span>
                        <span className="shrink-0 text-[13px] text-muted-foreground">{fmtDate(s.createdAt)}</span>
                      </span>
                      {s.headline && <span className="mt-1 block text-sm text-muted-foreground">{s.headline}</span>}
                      <span className="mt-3 flex flex-wrap items-center gap-3">
                        {s.votesFor !== null && (
                          <span className="font-mono text-sm font-bold tabular-nums">
                            {fmtCount(s.votesFor)} for, {fmtCount(s.votesAgainst)} against
                          </span>
                        )}
                        <Badge variant={s.decision ? 'secondary' : 'outline'}>
                          {s.decision
                            ? s.decision.decision === 'majority'
                              ? 'Followed the majority'
                              : s.decision.decision === 'minority'
                                ? 'Sided with the minority'
                                : 'Own ruling'
                            : s.status === 'voted'
                              ? 'Awaiting decision'
                              : 'In debate'}
                        </Badge>
                        {s.isCustom && <Badge variant="outline">Your dilemma</Badge>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
