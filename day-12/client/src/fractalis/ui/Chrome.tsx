import { Button, Input } from '@databricks/appkit-ui/react';
import {
  EyeOff,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { direct } from '../director/client';
import { engine } from '../engine';
import { FpsMeter } from './FpsMeter';
import { formatTime, useEngine } from './useEngine';

const EXAMPLES = [
  'Melt this frozen cathedral into a golden clockwork universe',
  'Take me somewhere where mathematics comes alive',
  'Make it more alien, slower and more emotional',
];

/** One-click winter and Christmas directions. Each is a full prompt for the AI director. */
const PRESET_PROMPTS: { label: string; prompt: string }[] = [
  {
    label: 'Silent Night',
    prompt:
      'Silent night, holy night: a slow, reverent drift through a frozen ice cathedral lit like candles, very gentle and emotional, only bells, pads and choir, no drums.',
  },
  {
    label: "Santa's Workshop",
    prompt:
      "Santa's workshop at midnight: warm golden clockwork full of ticking toy-like gears, cheerful bells, arpeggios and percussion, building to a joyful festive climax.",
  },
  {
    label: 'Northern Lights',
    prompt:
      'Northern lights over a polar night: cold blue ice vaults shifting into shimmering green and violet, then a slow breathing living universe, dreamy pads and bells.',
  },
  {
    label: 'Blizzard',
    prompt:
      'A howling blizzard: fast camera through dense, dim, icy cathedral halls, cold colors, pounding drums and bass, then breaking into a calm, glowing stillness.',
  },
  {
    label: 'Christmas Eve by the Fire',
    prompt:
      'Christmas Eve by the fire: very warm amber and gold, soft glow, slow gentle camera through golden clockwork, cosy bells and choir, intimate and nostalgic.',
  },
  {
    label: 'Christmas on Another Planet',
    prompt:
      'Christmas on another planet: frozen cathedral melting into a strange, pulsing, violet alien universe hung with glowing golden lights, wonderful and otherworldly, huge musical climax.',
  },
];

type DirectorStatus = { kind: 'idle' } | { kind: 'busy' } | { kind: 'done'; name: string } | { kind: 'error'; message: string };

interface ChromeProps {
  studioOpen: boolean;
  onToggleStudio: () => void;
}

/**
 * Everything drawn over the film: the opening card, the director prompt and the transport. It
 * fades away while the film plays and the pointer rests; `H` hides it completely.
 */
export function Chrome({ studioOpen, onToggleStudio }: ChromeProps) {
  const snap = useEngine();
  const [awake, setAwake] = useState(true);
  const [presenting, setPresenting] = useState(false);
  const [hint, setHint] = useState(false);
  const [prompt, setPrompt] = useState('');
  const [status, setStatus] = useState<DirectorStatus>({ kind: 'idle' });
  const [fullscreen, setFullscreen] = useState(false);
  const [showFps, setShowFps] = useState(readFpsPref);

  const toggleFps = () => {
    setShowFps((on) => {
      writeFpsPref(!on);
      return !on;
    });
  };
  const sleepTimer = useRef(0);
  const abort = useRef<AbortController | null>(null);
  const promptFocused = useRef(false);

  const wake = () => {
    setAwake(true);
    window.clearTimeout(sleepTimer.current);
    sleepTimer.current = window.setTimeout(() => {
      if (!promptFocused.current) setAwake(false);
    }, 2600);
  };

  const togglePresenting = () => {
    setPresenting((p) => {
      if (!p) {
        setHint(true);
        window.setTimeout(() => setHint(false), 1800);
      }
      return !p;
    });
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };

  useEffect(() => {
    const onFs = () => setFullscreen(document.fullscreenElement !== null);
    document.addEventListener('fullscreenchange', onFs);
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') togglePresenting();
      else if (e.key === 'Escape') setPresenting(false);
      else if (e.key === ' ') {
        e.preventDefault();
        if (engine.state === 'playing') engine.pause();
        else void engine.play();
      } else if (e.key === 'f' || e.key === 'F') toggleFps();
      else if (e.key === 'm' || e.key === 'M') void engine.setMuted(!engine.muted);
      else if (e.key === '`') onToggleStudio();
      wake();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('keydown', onKey);
    };
  }, [onToggleStudio, toggleFps, togglePresenting, wake]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(prompt.trim());
  };

  const run = async (text: string) => {
    if (text.length < 3 || status.kind === 'busy') return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setStatus({ kind: 'busy' });
    try {
      const journey = await direct(text, ctrl.signal);
      engine.setJourney(journey);
      await engine.play();
      setStatus({ kind: 'done', name: journey.name });
      setPrompt('');
    } catch (err) {
      if (ctrl.signal.aborted) return;
      setStatus({ kind: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' });
    }
  };

  const idle = snap.state === 'idle';
  const playing = snap.state === 'playing';
  const visible = !presenting && (awake || !playing || studioOpen || status.kind === 'busy');
  const studioPad = studioOpen ? 'sm:pr-[24rem]' : '';
  const progress = snap.duration > 0 ? snap.time / snap.duration : 0;

  return (
    <div
      className={`absolute inset-0 ${presenting ? 'cursor-none' : ''}`}
      onPointerMove={wake}
      onPointerDown={wake}
    >
      {snap.error && (
        <div className="absolute inset-0 flex items-center justify-center p-8">
          <div className="max-w-md text-center">
            <p className="text-lg font-light tracking-wide text-foreground">This film needs WebGL2</p>
            <p className="mt-2 text-sm text-muted-foreground">{snap.error} Try a recent Chrome, Edge, Firefox or Safari.</p>
          </div>
        </div>
      )}

      {idle && !snap.error && !presenting && (
        <div className={`fx-chrome absolute inset-0 flex flex-col items-center justify-center ${studioPad}`}>
        <div className="flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(ellipse_55%_45%_at_center,color-mix(in_oklch,var(--background)_70%,transparent)_0%,transparent_100%)] px-6 text-center">
          <h1 className="fx-glow pl-[0.3em] text-3xl font-extralight tracking-[0.3em] text-foreground sm:text-6xl lg:text-7xl">
            FRACTALBRICKS
          </h1>
          <p className="mt-4 pl-[0.3em] text-sm font-light uppercase tracking-[0.3em] text-muted-foreground sm:text-base">
            A Christmas Beyond Infinity
          </p>
          <Button
            size="lg"
            variant="outline"
            className="mt-12 rounded-full border-foreground/30 bg-background/20 px-8 tracking-[0.2em] uppercase backdrop-blur-md hover:bg-foreground/10"
            onClick={() => void engine.play()}
          >
            <Play className="size-4" aria-hidden />
            Begin the journey
          </Button>
          <p className="mt-4 text-xs text-muted-foreground">90 seconds · sound on · press H to hide controls</p>
        </div>
        </div>
      )}

      {snap.preparing !== null && (
        <div
          className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-background px-6 text-center"
          role="status"
          aria-live="polite"
        >
          <p className="pl-[0.3em] text-sm font-light uppercase tracking-[0.3em] text-foreground">Preparing your journey</p>
          <p className="mt-2 text-xs text-muted-foreground">
            {snap.preparing < 0.5 ? 'Planning the camera flight…' : 'Tuning image quality to your device…'}
          </p>
          <div className="mt-5 h-0.5 w-56 overflow-hidden rounded-full bg-foreground/15">
            <div className="h-full rounded-full bg-primary transition-[width] duration-200" style={{ width: `${Math.round(snap.preparing * 100)}%` }} />
          </div>
        </div>
      )}

      {showFps && <FpsMeter />}

      {hint && (
        <p className="pointer-events-none absolute top-6 left-1/2 -translate-x-1/2 rounded-full bg-background/40 px-4 py-1.5 text-xs text-muted-foreground backdrop-blur-md">
          Press H or Esc to show controls
        </p>
      )}

      <div
        className={`fx-chrome absolute inset-x-0 bottom-0 px-4 pb-4 sm:px-8 sm:pb-6 ${studioPad} ${
          visible ? 'opacity-100' : 'pointer-events-none translate-y-2 opacity-0'
        }`}
      >
        <div className="mx-auto flex max-w-4xl flex-col gap-3">
          <StatusLine status={status} actName={idle ? null : snap.actName} />
          <div
            role="group"
            aria-label="Winter journeys"
            className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:justify-center sm:overflow-visible sm:px-0"
          >
            {PRESET_PROMPTS.map((p) => (
              <button
                key={p.label}
                type="button"
                title={p.prompt}
                disabled={status.kind === 'busy'}
                onClick={() => {
                  // Fill the box for review or editing; nothing is sent until Direct is pressed.
                  setPrompt(p.prompt);
                  const input = document.getElementById('direction');
                  if (input instanceof HTMLInputElement) {
                    input.focus();
                    requestAnimationFrame(() => input.setSelectionRange(input.value.length, input.value.length));
                  }
                  wake();
                }}
                className="shrink-0 rounded-full border border-foreground/15 bg-background/35 px-3.5 py-1.5 text-xs text-foreground/90 backdrop-blur-md transition-colors hover:border-primary/60 hover:bg-primary/15 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:cursor-wait disabled:opacity-50"
              >
                <Snowflake className="mr-1.5 inline size-3 text-primary" aria-hidden />
                {p.label}
              </button>
            ))}
          </div>
          <form onSubmit={submit} className="flex items-center gap-2">
            <div className="relative flex-1">
              <Sparkles className="pointer-events-none absolute top-1/2 left-3.5 z-10 size-4 -translate-y-1/2 text-accent" aria-hidden />
              <label htmlFor="direction" className="sr-only">
                Direct the journey
              </label>
              <Input
                id="direction"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onFocus={() => {
                  promptFocused.current = true;
                  wake();
                }}
                onBlur={() => {
                  promptFocused.current = false;
                  wake();
                }}
                maxLength={600}
                placeholder={EXAMPLES[Math.floor(snap.revision % EXAMPLES.length)]}
                className="h-11 rounded-full border-foreground/15 bg-background/35 pl-10 text-sm backdrop-blur-md placeholder:text-muted-foreground/80"
              />
            </div>
            <Button
              type="submit"
              disabled={status.kind === 'busy' || prompt.trim().length < 3}
              className="h-11 rounded-full px-5"
            >
              {status.kind === 'busy' ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
              Direct
            </Button>
          </form>

          <div className="flex items-center gap-1 rounded-full bg-background/35 px-2 py-1 backdrop-blur-md">
            <IconButton label={playing ? 'Pause' : 'Play'} onClick={() => (playing ? engine.pause() : void engine.play())}>
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </IconButton>
            <IconButton label="Replay from the beginning" onClick={() => void engine.replay()}>
              <RotateCcw className="size-4" />
            </IconButton>
            <span className="ml-1 w-10 text-xs tabular-nums text-muted-foreground">{formatTime(snap.time)}</span>
            <div
              className="relative mx-2 h-1 flex-1 overflow-hidden rounded-full bg-foreground/15"
              role="progressbar"
              aria-label="Journey progress"
              aria-valuemin={0}
              aria-valuemax={Math.round(snap.duration)}
              aria-valuenow={Math.round(snap.time)}
            >
              <div className="absolute inset-y-0 left-0 rounded-full bg-primary" style={{ width: `${progress * 100}%` }} />
            </div>
            <span className="mr-1 w-10 text-right text-xs tabular-nums text-muted-foreground">{formatTime(snap.duration)}</span>
            <IconButton label={snap.muted ? 'Unmute' : 'Mute'} onClick={() => void engine.setMuted(!snap.muted)}>
              {snap.muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
            </IconButton>
            <IconButton label={studioOpen ? 'Close studio' : 'Open studio'} onClick={onToggleStudio} pressed={studioOpen}>
              <SlidersHorizontal className="size-4" />
            </IconButton>
            <IconButton label="Hide controls (H)" onClick={togglePresenting}>
              <EyeOff className="size-4" />
            </IconButton>
            <IconButton label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleFullscreen}>
              {fullscreen ? <Minimize className="size-4" /> : <Maximize className="size-4" />}
            </IconButton>
          </div>
        </div>
      </div>
    </div>
  );
}

const FPS_KEY = 'fractalbricks.fps';

function readFpsPref(): boolean {
  try {
    return window.localStorage.getItem(FPS_KEY) === '1';
  } catch {
    return false;
  }
}

/** Remembers the meter between visits; storage can be unavailable (private mode), which is fine. */
function writeFpsPref(on: boolean) {
  const value = on ? '1' : '0';
  try {
    window.localStorage.setItem(FPS_KEY, value);
  } catch {
    // The toggle still works for this visit.
  }
}

function StatusLine({ status, actName }: { status: DirectorStatus; actName: string | null }) {
  let text: string | null = actName;
  let tone = 'text-muted-foreground';
  if (status.kind === 'busy') text = 'The director is composing your journey…';
  else if (status.kind === 'done') text = `Now playing: ${status.name}${actName ? ` · ${actName}` : ''}`;
  else if (status.kind === 'error') {
    text = status.message;
    tone = 'text-accent';
  }
  return (
    <p role="status" aria-live="polite" className={`min-h-4 px-4 text-xs tracking-wide ${tone}`}>
      {text}
    </p>
  );
}

function IconButton({
  label,
  onClick,
  children,
  pressed,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  pressed?: boolean;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={`rounded-full text-foreground/85 hover:bg-foreground/10 hover:text-foreground ${pressed ? 'bg-foreground/15' : ''}`}
    >
      {children}
    </Button>
  );
}
