import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  FileMusic,
  GraduationCap,
  Music2,
  Pause,
  Play,
  Printer,
  Repeat,
  RotateCcw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  Slider,
  Toggle,
} from '@databricks/appkit-ui/react';
import { AdventHeader } from '@/components/AdventHeader';
import { cn } from '@/lib/utils';
import { APP_SUBTITLE, APP_TITLE } from '@/config';
import { loadPracticeSong, loadSong, type LoadedSong } from '@/music/load';
import { applyPerformance } from '@/music/performance/defaults';
import { fromLine, fromLyric, loopLines, teachLine, wholeSong } from '@/music/playback/programs';
import { Band } from './Band';
import { Garland } from './Garland';
import { ImprovePlayback } from './ImprovePlayback';
import { LyricStage } from './LyricStage';
import { lineIndexAt, useEngine, useFrame, useReducedMotion, type PracticeMode } from './useCaroloke';
import { getCurrentSong, getStageMeta, setCurrentSong } from './songStore';
import { SEAT_SWAPS } from '@/music/arrangement/arrange';
import { api } from '@/lib/api';
import { bandFeatures } from '@/lib/accept';
import { ComposePanel } from './ComposePanel';
import { useCompose } from './useCompose';

const SPEEDS = [0.5, 0.75, 0.9, 1];

/** Keep an opened file's MusicXML so Compose can save the song with its versions. */
function rememberSource(name: string, bytes: Uint8Array) {
  const meta = getStageMeta();
  if (meta && !name.toLowerCase().endsWith('.mxl')) meta.sourceXml = new TextDecoder().decode(bytes);
}

export function CarolokePage() {
  const engine = useEngine();
  const frame = useFrame(engine);
  const reduced = useReducedMotion();
  /** What the stage plays (the original or a composed version). */
  const [song, setSong] = useState<LoadedSong | null>(() => getCurrentSong());
  /** The score as opened; Compose versions are built from it. */
  const [original, setOriginal] = useState<LoadedSong | null>(() => getCurrentSong());
  const [composeOpen, setComposeOpen] = useState(() => localStorage.getItem('caroloke.compose.open') === '1');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState(0);
  const [mode, setMode] = useState<PracticeMode>('song');
  const [loopOn, setLoopOn] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const adopt = (s: LoadedSong) => {
    engine.load(s.arrangement);
    setSong(s);
    setOriginal(s);
    setCurrentSong(s);
    setSelected(0);
    setMode('song');
    setLoopOn(false);
  };

  // Automatic instruments: one band.select call per new score revision; the deterministic band
  // is already playing meanwhile, and a seat the singer changed is never overridden.
  const applyBand = (s: LoadedSong) => {
    const meta = getStageMeta();
    if (!meta || meta.source === 'practice') return;
    const defaults = new Map(s.arrangement.tracks.map((t) => [t.seat, t.kind]));
    const apply = (choice: { seat: string; instrument: string }[]) => {
      for (const c of choice) {
        const seat = s.arrangement.tracks.find((t) => t.seat === c.seat)?.seat;
        const kind = seat && SEAT_SWAPS[seat].find((k) => k.kind === c.instrument)?.kind;
        if (seat && kind && engine.mix.get(seat)?.kind === defaults.get(seat)) engine.setSeat(seat, { kind });
      }
    };
    if (meta.band) return apply(meta.band);
    meta.band = [];
    void api
      .band(bandFeatures(s))
      .then((r) => {
        if (!r.choice || getCurrentSong() !== s) return;
        meta.band = r.choice;
        apply(r.choice);
        if (meta.savedId) void api.patchSong(meta.savedId, { band: r.choice }).catch(() => undefined);
      })
      .catch(() => undefined);
  };

  useEffect(() => {
    let alive = true;
    const handed = getCurrentSong();
    if (handed) {
      engine.load(handed.arrangement);
      applyBand(handed);
      return;
    }
    loadPracticeSong()
      .then((s) => {
        if (!alive) return;
        engine.load(s.arrangement);
        setSong(s);
        setOriginal(s);
        setCurrentSong(s);
      })
      .catch(
        (e: unknown) =>
          alive && setLoadError(e instanceof Error ? e.message : 'The practice song could not be prepared.')
      );
    return () => {
      alive = false;
    };
  }, [engine]);

  useEffect(() => () => engine.stop(), [engine]);

  // The song's active performance (evaluated default, or the singer's kept suggestion).
  useEffect(() => {
    if (song) applyPerformance(engine, song);
  }, [engine, song]);

  const tl = song?.timeline;
  const playing = engine.state === 'playing';
  const paused = engine.state === 'paused';
  const pos = frame.pos;
  const lineIndex = tl && pos && (playing || paused) ? lineIndexAt(tl, pos.songT) : selected;
  const lineCount = tl?.phrases.length ?? 0;

  /** Put a version on the stage; if it was playing, carry on from the same line. */
  const show = (next: LoadedSong, phraseId: string | null) => {
    const wasPlaying = engine.state === 'playing';
    engine.load(next.arrangement);
    setSong(next);
    const i = Math.max(0, next.timeline.phrases.findIndex((p) => p.id === phraseId));
    setSelected(i);
    if (wasPlaying) engine.play(i > 0 ? fromLine(next.timeline, i) : wholeSong(next.timeline));
  };

  const compose = useCompose(engine, {
    original,
    title: original?.score.title || 'Untitled song',
    lineIndex,
    show,
    onPlayback: (command, line) => {
      const at = line !== null ? Math.max(0, Math.min(lineCount - 1, line - 1)) : lineIndex;
      if (command === 'pause') engine.pause();
      else if (command === 'resume') engine.resume();
      else if (command === 'stop') engine.stop();
      else if (command === 'fromTop') start('song', 0);
      else if (command === 'loopLine') start('loop', at);
      else if (command === 'teachLine') start('teach', at);
      else start('song', at);
    },
  });

  const toggleCompose = () => {
    setComposeOpen((o) => {
      localStorage.setItem('caroloke.compose.open', o ? '0' : '1');
      return !o;
    });
  };

  const start = (m: PracticeMode, line = lineIndex, lyricId?: string) => {
    if (!tl) return;
    setMode(m);
    if (m === 'teach') engine.play(teachLine(tl, line));
    else if (m === 'loop') engine.play(loopLines(tl, line, line));
    else if (m === 'from' && lyricId) engine.play(fromLyric(tl, lyricId));
    else if (line > 0) engine.play(fromLine(tl, line));
    else engine.play(wholeSong(tl));
  };

  const togglePlay = () => {
    if (playing) engine.pause();
    else if (paused) engine.resume();
    else start(loopOn ? 'loop' : 'song');
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (e.code !== 'Space' || el?.closest('input, textarea, select, button, [role="slider"]')) return;
      e.preventDefault();
      togglePlay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    const wake = () => {
      if (engine.blocked) engine.unlock();
    };
    window.addEventListener('pointerdown', wake);
    return () => window.removeEventListener('pointerdown', wake);
  }, [engine]);

  const openFile = async (file: File) => {
    setBusy(true);
    setLoadError(null);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const loaded = await loadSong(bytes, file.name);
      adopt(loaded);
      rememberSource(file.name, bytes);
      applyBand(loaded);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'That file could not be opened.');
    }
    setBusy(false);
  };

  const goLine = (i: number) => {
    const next = Math.max(0, Math.min(lineCount - 1, i));
    setSelected(next);
    if (playing || paused) start(loopOn ? 'loop' : 'song', next);
  };

  const phrase = tl?.phrases[lineIndex];
  const status = (() => {
    if (!pos || !playing)
      return paused
        ? 'Paused'
        : engine.state === 'ended'
          ? 'That’s the song — sing it again?'
          : 'Press play: two clicks count you in, then sing.';
    if (pos.inCountIn) return mode === 'teach' && pos.pass === 1 ? 'Your turn — get ready…' : 'Get ready…';
    if (mode === 'teach') return pos.pass === 0 ? 'Listen to the guide' : 'Your turn — the guide is resting';
    if (mode === 'loop') return `Looping line ${lineIndex + 1} · time ${pos.pass + 1}`;
    return 'Sing along!';
  })();

  return (
    <div className="min-h-screen bg-oat">
      <AdventHeader />
      <main className="mx-auto flex max-w-[1200px] flex-col gap-6 px-4 pb-10 pt-6 sm:px-6 lg:px-8">
        <section className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-[clamp(2.25rem,5vw,3.5rem)] font-extrabold leading-none tracking-tight text-navy">
              {APP_TITLE} <span className="text-cta">{APP_SUBTITLE}</span>
            </h1>
            <p className="mt-2 text-base text-ink-muted">
              {song ? (
                <>
                  <span className="font-semibold text-navy">{song.score.title || 'Untitled song'}</span>
                  {song.score.edition ? ` · ${song.score.edition}` : ''}
                  {song.arrangement.melodyOnly ? ' · with added backing' : ''}
                </>
              ) : (
                'Getting the band ready…'
              )}
            </p>
          </div>
          <div className="no-print flex flex-wrap items-center gap-1">
            <input
              ref={fileRef}
              type="file"
              accept=".musicxml,.xml,.mxl,application/vnd.recordare.musicxml+xml,application/vnd.recordare.musicxml"
              className="sr-only"
              tabIndex={-1}
              aria-hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void openFile(f);
              }}
            />
            <Button
              variant="ghost"
              size="sm"
              className="text-ink-muted hover:text-navy"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            >
              <FileMusic className="size-4" /> {busy ? 'Opening…' : 'Open MusicXML'}
            </Button>
            {song && !song.isPractice && (
              <Button
                variant="ghost"
                size="sm"
                className="text-ink-muted hover:text-navy"
                onClick={() => void loadPracticeSong().then(adopt)}
              >
                <Music2 className="size-4" /> Play practice edition
              </Button>
            )}
            <Button variant="ghost" size="sm" asChild className="text-ink-muted hover:text-navy">
              <Link to="/">
                <Camera className="size-4" /> Read sheet music
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild className="text-ink-muted hover:text-navy">
              <Link to="/sheet">
                <Printer className="size-4" /> Printable sheet
              </Link>
            </Button>
          </div>
        </section>

        {loadError && (
          <Alert variant="destructive" className="bg-snow">
            <AlertTitle>That song couldn’t be opened</AlertTitle>
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        )}

        <div className={cn('grid items-start gap-6', composeOpen && 'lg:grid-cols-[minmax(0,1fr)_360px]')}>
        <section
          aria-label="Concert stage"
          className="paper relative overflow-hidden rounded-[28px] border border-line shadow-[0_18px_50px_-30px_rgb(11_32_38/0.45)]"
        >
          <Garland playing={playing} reduced={reduced} />
          <div className="px-3 pt-2 sm:px-8">
            {song ? (
              <Band engine={engine} arrangement={song.arrangement} active={frame.active} />
            ) : (
              <Skeleton className="h-32 w-full rounded-2xl" />
            )}
          </div>
          <div
            className="mx-4 mt-3 h-px bg-gradient-to-r from-transparent via-gold to-transparent sm:mx-8"
            aria-hidden
          />

          <div className="px-4 pb-6 pt-5 sm:px-10 sm:pb-8">
            <div className="mb-4 flex min-h-8 flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-3 text-sm font-semibold text-evergreen-dark" aria-live="polite">
                {status}
                {pos?.inCountIn && !engine.blocked && (pos.countBeat ?? 0) >= 1 && (
                  <span
                    key={`${pos.pass}-${pos.countBeat}`}
                    className="beat-pop inline-flex size-8 items-center justify-center rounded-full bg-lava font-mono text-base font-bold text-snow"
                  >
                    {pos.countBeat}
                  </span>
                )}
              </p>
              <div className="flex items-center gap-1 text-sm text-ink-muted">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label="Previous line"
                  disabled={lineIndex <= 0}
                  onClick={() => goLine(lineIndex - 1)}
                >
                  <ChevronLeft className="size-5" />
                </Button>
                <span className="min-w-[6.5rem] text-center font-mono text-xs tabular-nums">
                  Line {lineIndex + 1} of {Math.max(1, lineCount)}
                </span>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-9"
                  aria-label="Next line"
                  disabled={lineIndex >= lineCount - 1}
                  onClick={() => goLine(lineIndex + 1)}
                >
                  <ChevronRight className="size-5" />
                </Button>
              </div>
            </div>
            <div className="min-h-[13rem]">
              {tl ? (
                <LyricStage
                  tl={tl}
                  lineIndex={lineIndex}
                  songT={pos && (playing || paused) ? pos.songT : null}
                  reduced={reduced}
                  onTapLyric={(id) => start('from', lineIndex, id)}
                  onTapLine={(i) => {
                    setSelected(i);
                    if (playing || paused) start(loopOn ? 'loop' : 'song', i);
                  }}
                />
              ) : (
                <div className="space-y-4">
                  <Skeleton className="h-24 w-3/4" />
                  <Skeleton className="h-7 w-1/2" />
                </div>
              )}
            </div>
          </div>

          <div className="no-print flex flex-wrap items-center gap-2 border-t border-line bg-snow/75 px-4 py-3 backdrop-blur sm:px-8">
            <Button
              size="lg"
              onClick={togglePlay}
              disabled={!tl}
              className="h-12 min-w-36 rounded-full bg-cta px-6 text-base font-bold text-snow hover:bg-cta-hover"
            >
              {playing ? <Pause className="size-5" /> : <Play className="size-5 fill-current" />}
              {playing ? 'Pause' : paused ? 'Resume' : 'Sing along'}
            </Button>
            <Button
              variant="outline"
              size="lg"
              className="h-12 rounded-full"
              disabled={!phrase}
              onClick={() => phrase && engine.playNote(phrase.firstMidi, 1.4)}
            >
              <Music2 className="size-4" /> Hear my first note
            </Button>
            <Button
              variant="outline"
              size="lg"
              className={cn(
                'h-12 rounded-full',
                mode === 'teach' && playing && 'border-evergreen bg-evergreen-soft text-evergreen-dark'
              )}
              disabled={!tl}
              onClick={() => start('teach')}
            >
              <GraduationCap className="size-4" /> Teach me this line
            </Button>
            <Toggle
              pressed={loopOn}
              onPressedChange={(on) => {
                setLoopOn(on);
                if (playing) start(on ? 'loop' : 'song');
              }}
              variant="outline"
              size="lg"
              disabled={!tl}
              aria-label="Loop this line"
              className="h-12 rounded-full px-4 data-[state=on]:border-evergreen data-[state=on]:bg-evergreen-soft data-[state=on]:text-evergreen-dark"
            >
              <Repeat className="size-4" /> Loop this line
            </Toggle>
            <div className="flex-1" />
            {(playing || paused || engine.state === 'ended') && (
              <Button
                variant="ghost"
                size="lg"
                className="h-12 rounded-full text-ink-muted"
                onClick={() => {
                  setSelected(0);
                  setLoopOn(false);
                  start('song', 0);
                }}
              >
                <RotateCcw className="size-4" /> From the top
              </Button>
            )}
            <Toggle
              pressed={composeOpen}
              onPressedChange={toggleCompose}
              variant="outline"
              size="lg"
              disabled={!tl}
              className="h-12 rounded-full px-4 data-[state=on]:border-navy data-[state=on]:bg-navy data-[state=on]:text-snow"
            >
              <SlidersHorizontal className="size-4" /> Compose
            </Toggle>
            <PracticeOptions song={song} />
          </div>
        </section>
        {composeOpen && (
          <div className="lg:sticky lg:top-4">
            <ComposePanel c={compose} onClose={toggleCompose} />
          </div>
        )}
        </div>

        <footer className="no-print pt-2 text-center text-xs text-ink-muted">
          Advent of Genie Apps · Built with Databricks
        </footer>
      </main>
    </div>
  );
}

function PracticeOptions({ song }: { song: LoadedSong | null }) {
  const engine = useEngine();
  const { speed, transpose } = engine.controls;
  const [improveOpen, setImproveOpen] = useState(false);
  return (
    <>
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="lg" className="h-12 rounded-full text-ink-muted hover:text-navy">
          <Settings2 className="size-4" /> Practice options
          {(speed !== 1 || transpose !== 0) && <span className="size-2 rounded-full bg-lava" aria-label="changed" />}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-5">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-navy">Speed</p>
          <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Speed">
            {SPEEDS.map((s) => (
              <Button
                key={s}
                size="sm"
                variant={speed === s ? 'default' : 'outline'}
                aria-pressed={speed === s}
                onClick={() => engine.setControls({ speed: s })}
              >
                {Math.round(s * 100)}%
              </Button>
            ))}
          </div>
          <p className="text-xs text-ink-muted">Slower keeps the same notes.</p>
        </div>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-navy">Key</p>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              aria-label="Lower"
              disabled={transpose <= -6}
              onClick={() => engine.setControls({ transpose: transpose - 1 })}
            >
              Lower
            </Button>
            <span className="flex-1 text-center font-mono text-sm tabular-nums" aria-live="polite">
              {transpose === 0
                ? 'Original'
                : `${transpose > 0 ? '+' : '−'}${Math.abs(transpose)} step${Math.abs(transpose) === 1 ? '' : 's'}`}
            </span>
            <Button
              size="sm"
              variant="outline"
              aria-label="Higher"
              disabled={transpose >= 6}
              onClick={() => engine.setControls({ transpose: transpose + 1 })}
            >
              Higher
            </Button>
          </div>
          <p className="text-xs text-ink-muted">Move the whole band to suit your voice.</p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="guide-level" className="text-sm font-semibold text-navy">
            Guide voice
          </Label>
          <Slider
            id="guide-level"
            min={0}
            max={1}
            step={0.05}
            value={[engine.guideLevel]}
            onValueChange={([v]) => engine.setGuideLevel(v ?? 0)}
            aria-label="Guide voice level"
          />
          <div className="flex justify-between text-xs text-ink-muted">
            <span>Off</span>
            <span>Soft</span>
            <span>Strong</span>
          </div>
        </div>
        {(speed !== 1 || transpose !== 0) && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full"
            onClick={() => engine.setControls({ speed: 1, transpose: 0 })}
          >
            Reset speed and key
          </Button>
        )}
        {song?.isPractice && (
          <div className="border-t border-line pt-3">
            <Button variant="ghost" size="sm" className="w-full justify-start text-ink-muted hover:text-navy" onClick={() => setImproveOpen(true)}>
              <Sparkles className="size-4" /> Improve playback
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
    {song?.isPractice && <ImprovePlayback song={song} open={improveOpen} onOpenChange={setImproveOpen} />}
    </>
  );
}
