import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowLeftRight,
  BookOpen,
  Camera,
  ChevronLeft,
  FileMusic,
  GraduationCap,
  Music2,
  Pause,
  Play,
  Printer,
  Repeat,
  RotateCcw,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Volume2,
  Wand2,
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Slider,
  Toggle,
} from '@databricks/appkit-ui/react';
import { AdventHeader } from '@/components/AdventHeader';
import { cn } from '@/lib/utils';
import { formatTime } from '@/lib/format';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { loadPracticeSong, loadSong, type LoadedSong } from '@/music/load';
import type { Phrase } from '@/music/performance/timeline';
import { applyPerformance } from '@/music/performance/defaults';
import { usePerformStyle } from './usePerformStyle';
import { PERFORM_STYLES, PERFORM_STYLE_INFO } from '../../../../shared/perform/plan';
import { fromLine, fromLyric, loopLines, teachLine, wholeSong } from '@/music/playback/programs';
import { BandSheet, StageScene } from './Band';
import { ImprovePlayback } from './ImprovePlayback';
import { LyricStage } from './LyricStage';
import { lineIndexAt, useEngine, useFrame, useReducedMotion, type PracticeMode } from './useCaroloke';
import { getCurrentSong, getStageMeta, setCurrentSong, type StageMeta } from './songStore';
import { extractMxl } from '@/music/core/mxl';
import { DownloadMenu } from './DownloadMenu';
import { SEAT_SWAPS } from '@/music/arrangement/arrange';
import { api } from '@/lib/api';
import { bandFeatures } from '@/lib/accept';
import { ComposePanel } from './ComposePanel';
import { CompareTakes } from './CompareTakes';
import { PresetsScreen } from './PresetsScreen';
import { useCompose } from './useCompose';

const SPEEDS = [0.5, 0.75, 0.9, 1];

type ChatView = 'band' | 'chat';
const CHAT_VIEWS: ChatView[] = ['band', 'chat'];

/** Keep an opened file's MusicXML so Compose can save the song with its versions. */
/** The uncompressed MusicXML of an opened file (.mxl is unzipped), or null. */
async function sourceXmlOf(name: string, bytes: Uint8Array): Promise<string | null> {
  try {
    return name.toLowerCase().endsWith('.mxl') ? (await extractMxl(bytes)).xml : new TextDecoder().decode(bytes);
  } catch {
    return null;
  }
}

function importedMeta(savedId: string | null, xml: string | null): StageMeta {
  const meta: StageMeta = { source: 'import', savedId, band: null, needsReview: 0, tempoSuggested: false };
  if (xml) meta.sourceXml = xml;
  return meta;
}

/** Every opened file goes to the singer's library right away; saving is best-effort. */
async function saveOpened(song: LoadedSong, xml: string | null): Promise<string | null> {
  if (!xml) return null;
  try {
    const r = await api.saveSong({
      title: song.score.title || 'Untitled song',
      kind: 'import',
      jobId: null,
      musicxml: xml,
      corrections: [],
      passages: [],
      selectedGuide: `${song.timeline.melody.partId}:${song.timeline.melody.voice}`,
      band: null,
      tempo: null,
      needsReview: 0,
    });
    return r.id;
  } catch {
    return null;
  }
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

  const adopt = (s: LoadedSong, meta?: StageMeta) => {
    engine.load(s.arrangement);
    setSong(s);
    setOriginal(s);
    setCurrentSong(s, meta);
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
  // K-pop stage light: icy blue in the verses and pre-chorus, pink and gold in the chorus.
  const stageMood = song?.arrangement.style?.startsWith('K-Pop')
    ? moodAt(song.arrangement.sections ?? [], pos && (playing || paused) ? pos.songT : null)
    : null;
  const lineCount = tl?.phrases.length ?? 0;

  /** Put a version on the stage; if it was playing, carry on from the same line. */
  const show = (next: LoadedSong, phraseId: string | null) => {
    const wasPlaying = engine.state === 'playing';
    engine.load(next.arrangement);
    setSong(next);
    const i = Math.max(
      0,
      next.timeline.phrases.findIndex((p) => p.id === phraseId)
    );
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

  // How a melody-only song is played (solo piano by default). The original version follows it.
  const perform = usePerformStyle(engine, original, (next) => {
    setOriginal(next);
    setCurrentSong(next);
    if (compose.activeKey === 'original' || compose.versions.length <= 1)
      show(next, tl?.phrases[lineIndex]?.id ?? null);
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
      const xml = await sourceXmlOf(file.name, bytes);
      const savedId = await saveOpened(loaded, xml);
      adopt(loaded, importedMeta(savedId, xml));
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
  const ended = engine.state === 'ended';
  const wide = useMediaQuery('(min-width: 1024px)');
  const [scrub, setScrub] = useState<number | null>(null);
  const duration = tl?.durationSec ?? 0;
  const now = pos && (playing || paused) ? Math.max(0, pos.songT) : ended ? duration : (phrase?.startSec ?? 0);
  const guideMix = song?.arrangement.tracks.some((t) => t.seat === 'guide') ? engine.mix.get('guide') : undefined;
  const countBeat =
    pos?.inCountIn && (playing || paused) && !engine.blocked && (pos.countBeat ?? 0) >= 1
      ? (pos.countBeat ?? null)
      : null;

  /** Jump to the line holding song second t. */
  const seek = (t: number) => {
    if (!tl) return;
    let i = 0;
    tl.phrases.forEach((p: Phrase, k) => {
      if (p.startSec <= t + 1e-6) i = k;
    });
    setSelected(i);
    if (playing || paused || ended) start(loopOn ? 'loop' : 'song', i);
  };

  const status = (() => {
    if (!pos || !playing) return paused ? 'Paused' : '';
    if (pos.inCountIn) return mode === 'teach' && pos.pass === 1 ? 'Your turn, get ready' : 'Get ready';
    if (mode === 'teach') return pos.pass === 0 ? 'Listen to the guide' : 'Your turn, the guide is resting';
    if (mode === 'loop') return `Looping this line · time ${pos.pass + 1}`;
    return '';
  })();

  const versions = compose.versions;
  const title = original?.score.title || song?.score.title || 'Untitled song';

  const [chatView, setChatView] = useState<ChatView>('chat');
  const [comparing, setComparing] = useState<number | null>(null);
  const [presets, setPresets] = useState<null | 'browse' | 'save'>(null);
  const openCompare = () => {
    if (versions.length < 2) return;
    if (compose.compare) compose.ctl.stopCompare();
    engine.stop();
    setComparing(lineIndex);
  };
  const chatInPlace = composeOpen && !wide && chatView === 'chat';
  const remix = (
    <ComposePanel
      c={compose}
      onClose={toggleCompose}
      onHear={() => start(loopOn ? 'loop' : 'song', lineIndex)}
      hearLabel={`Hear line ${lineIndex + 1}`}
      onCompare={openCompare}
      onPresets={() => setPresets('browse')}
      onSavePreset={() => setPresets('save')}
    />
  );
  const takeIsRemix = !!compose.active && compose.active.key !== 'original';

  return (
    <div className="flex min-h-dvh flex-col bg-oat">
      <AdventHeader />
      <main className="flex min-h-[560px] flex-1 flex-col">
        {presets !== null && (
          <PresetsScreen
            c={compose}
            engine={engine}
            title={title}
            lineIndex={lineIndex}
            startSaving={presets === 'save'}
            onExit={() => setPresets(null)}
          />
        )}
        {/* Upper half: the concert room, with the band as the mixer. */}
        <section
          aria-label="Concert stage"
          className={cn(
            'relative flex min-h-[220px] grow basis-0 bg-navy',
            presets !== null && 'hidden',
            comparing !== null ? 'bg-oat' : composeOpen ? 'min-h-[360px]' : 'max-h-[max(33.333vw,300px)]'
          )}
        >
          {comparing !== null && (
            <CompareTakes
              c={compose}
              engine={engine}
              engineState={engine.state}
              title={title}
              startLine={comparing}
              onExit={() => setComparing(null)}
            />
          )}
          <div
            className={cn(
              'relative min-w-0 flex-1 overflow-hidden [container-type:size]',
              (chatInPlace || comparing !== null) && 'hidden'
            )}
          >
            {song ? (
              <StageScene
                engine={engine}
                arrangement={song.arrangement}
                active={frame.active}
                mood={stageMood}
                reduced={reduced}
              />
            ) : (
              <Skeleton className="absolute inset-0 rounded-none bg-navy/80" />
            )}
            <div className="absolute inset-x-0 top-0 grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 p-3 sm:p-4">
              <Button asChild variant="ghost" className="h-11 gap-1.5 px-3 text-snow hover:bg-snow/10 hover:text-snow">
                <Link to="/">
                  <ChevronLeft className="size-4" aria-hidden />
                  <span className="hidden sm:inline">Songbook</span>
                  <span className="sr-only sm:hidden">Songbook</span>
                </Link>
              </Button>
              <div className="flex min-w-0 flex-col items-center gap-1.5 text-center">
                <h1 className="max-w-full truncate text-lg font-bold text-snow sm:text-2xl">
                  {song ? title : 'Opening the song…'}
                </h1>
                <div className="flex max-w-full flex-wrap items-center justify-center gap-1.5">
                  {versions.length > 1 ? (
                    <Select
                      value={compose.activeKey}
                      onValueChange={(k) => {
                        const v = versions.find((x) => x.key === k);
                        if (v) compose.ctl.switchTo(v, { keepSettings: true });
                      }}
                    >
                      <SelectTrigger
                        aria-label="Version"
                        className="h-9 min-w-40 max-w-[16rem] border-snow/30 bg-navy/60 text-sm text-snow backdrop-blur"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {versions.map((v) => (
                          <SelectItem key={v.key} value={v.key}>
                            {v.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    song &&
                    !perform.style && (
                      <span className="rounded-md border border-snow/25 px-2.5 py-1 text-sm text-snow/85">
                        {compose.active?.name ?? 'Original'}
                      </span>
                    )
                  )}
                  {perform.style && (compose.activeKey === 'original' || versions.length <= 1) && (
                    <Select
                      value={perform.style}
                      onValueChange={(v) => {
                        const st = PERFORM_STYLES.find((x) => x === v);
                        if (st) perform.setStyle(st);
                      }}
                    >
                      <SelectTrigger
                        aria-label="How it's played"
                        title={perform.character ?? undefined}
                        className="h-9 min-w-36 max-w-[14rem] border-snow/30 bg-navy/60 text-sm text-snow backdrop-blur"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PERFORM_STYLES.map((st) => (
                          <SelectItem key={st} value={st} title={PERFORM_STYLE_INFO[st].blurb}>
                            {PERFORM_STYLE_INFO[st].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
              </div>
              <Toggle
                pressed={composeOpen}
                onPressedChange={toggleCompose}
                disabled={!tl}
                aria-label="Remix"
                className="h-11 gap-1.5 rounded-md border border-snow/30 bg-navy/60 px-3 text-snow backdrop-blur hover:bg-navy hover:text-snow data-[state=on]:border-gold data-[state=on]:bg-gold data-[state=on]:text-navy"
              >
                <Wand2 className="size-4" aria-hidden /> <span className="hidden sm:inline">Remix</span>
              </Toggle>
            </div>
            {song && composeOpen && wide && compose.active && (
              <div className="absolute bottom-3 left-1/2 flex max-w-[calc(100%-8rem)] -translate-x-1/2 items-center rounded-md border border-line bg-oat shadow-sm sm:bottom-4">
                <Button
                  variant="ghost"
                  className="h-11 min-w-0 gap-2 rounded-r-none px-3 text-navy"
                  onClick={togglePlay}
                  aria-label={`${playing ? 'Pause' : 'Play'} ${compose.active.name}`}
                >
                  {playing ? (
                    <Pause className="size-4 shrink-0 fill-cta text-cta" aria-hidden />
                  ) : (
                    <Play className="size-4 shrink-0 fill-cta text-cta" aria-hidden />
                  )}
                  <span className="truncate font-semibold">{compose.active.name}</span>
                </Button>
                {takeIsRemix && (
                  <Button
                    variant="ghost"
                    className="h-11 shrink-0 gap-1.5 rounded-l-none border-l border-line px-3 text-navy"
                    onClick={openCompare}
                  >
                    <ArrowLeftRight className="size-4" aria-hidden /> Compare
                  </Button>
                )}
              </div>
            )}
            {song && (
              <div className="absolute bottom-3 right-3 sm:bottom-4 sm:right-4">
                <BandSheet engine={engine} arrangement={song.arrangement} />
              </div>
            )}
          </div>
          {composeOpen && comparing === null && (
            <aside
              aria-label="Remix"
              className={cn(
                'no-print flex min-h-0 min-w-0 flex-col bg-oat p-3 sm:p-4',
                wide ? 'w-[min(44%,30rem)] shrink-0 border-l border-line' : chatInPlace ? 'flex-1' : 'hidden'
              )}
            >
              {remix}
            </aside>
          )}
          {composeOpen && !wide && comparing === null && (
            <div
              role="group"
              aria-label="Show"
              className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 rounded-md border border-line bg-snow p-0.5 shadow-sm data-[chat=false]:top-auto data-[chat=false]:bottom-3"
              data-chat={chatInPlace}
            >
              {CHAT_VIEWS.map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={chatView === v}
                  onClick={() => setChatView(v)}
                  className="h-9 rounded px-3 text-sm font-semibold text-navy outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-navy aria-pressed:text-snow"
                >
                  {v === 'band' ? 'Band' : 'Chat'}
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Lower half: quiet paper with the pitch path, lyrics, timeline and transport. */}
        <section
          aria-label="Lyrics and playback"
          className={cn(
            'flex grow-[0.001] flex-col justify-center gap-4 border-t border-line px-4 py-5 sm:px-8',
            presets !== null && 'hidden'
          )}
        >
          {loadError && (
            <Alert variant="destructive" className="mx-auto max-w-2xl bg-snow">
              <AlertTitle>That song couldn’t be opened</AlertTitle>
              <AlertDescription>{loadError}</AlertDescription>
            </Alert>
          )}
          <p className="sr-only" aria-live="polite">
            {countBeat ? `Count in ${countBeat}` : status || (ended ? 'That’s the song.' : '')}
          </p>
          <div className="mx-auto flex min-h-[9.5rem] w-full max-w-5xl flex-col justify-center">
            {!tl ? (
              <div className="flex flex-col items-center gap-3">
                <Skeleton className="h-20 w-3/4" />
                <Skeleton className="h-6 w-1/2" />
              </div>
            ) : ended && comparing === null ? (
              <div className="flex flex-col items-center gap-4 text-center">
                <p className="text-[clamp(1.5rem,3vw,2.25rem)] font-bold text-navy">That’s the song.</p>
                <div className="flex flex-wrap justify-center gap-2">
                  <Button
                    className="h-11 gap-2 bg-cta px-5 text-snow hover:bg-cta-hover"
                    onClick={() => {
                      setSelected(0);
                      setLoopOn(false);
                      start('song', 0);
                    }}
                  >
                    <RotateCcw className="size-4" aria-hidden /> Replay
                  </Button>
                  <Button asChild variant="outline" className="h-11 gap-2 px-5">
                    <Link to="/">
                      <BookOpen className="size-4" aria-hidden /> Pick the next song
                    </Link>
                  </Button>
                </div>
              </div>
            ) : (
              <>
                <p
                  className={cn('mb-1 min-h-5 text-center text-sm font-medium text-evergreen', !status && 'invisible')}
                  aria-hidden
                >
                  {status || '·'}
                </p>
                <LyricStage
                  tl={tl}
                  lineIndex={lineIndex}
                  songT={pos && (playing || paused) ? pos.songT : null}
                  countBeat={countBeat}
                  reduced={reduced}
                  onTapLyric={(id) => comparing === null && start('from', lineIndex, id)}
                  onTapLine={(i) => {
                    if (comparing !== null) return;
                    setSelected(i);
                    if (playing || paused) start(loopOn ? 'loop' : 'song', i);
                  }}
                />
              </>
            )}
          </div>

          <div className={cn('no-print mx-auto flex w-full max-w-4xl flex-col gap-3', comparing !== null && 'hidden')}>
            <div className="flex items-center gap-3 text-sm tabular-nums text-ink-muted">
              <span className="w-10 text-right">{formatTime(scrub ?? now)}</span>
              <Slider
                min={0}
                max={Math.max(1, duration)}
                step={0.5}
                value={[scrub ?? Math.min(now, duration)]}
                disabled={!tl}
                onValueChange={([v]) => setScrub(v ?? 0)}
                onValueCommit={([v]) => {
                  setScrub(null);
                  seek(v ?? 0);
                }}
                aria-label="Song position, jumps to the start of a line"
                className="flex-1"
              />
              <span className="w-10">{formatTime(duration)}</span>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="flex items-center gap-1.5">
                <Toggle
                  pressed={loopOn}
                  onPressedChange={(on) => {
                    setLoopOn(on);
                    if (playing) start(on ? 'loop' : 'song');
                  }}
                  disabled={!tl}
                  aria-label="Loop this line"
                  className="h-11 gap-1.5 rounded-md px-3 data-[state=on]:bg-evergreen data-[state=on]:text-snow"
                >
                  <Repeat className="size-4" aria-hidden /> <span className="hidden md:inline">Loop</span>
                </Toggle>
                {guideMix && (
                  <Toggle
                    pressed={!guideMix.muted}
                    onPressedChange={(on) => engine.setSeat('guide', { muted: !on })}
                    aria-label="Guide melody"
                    className="h-11 gap-1.5 rounded-md px-3 data-[state=on]:bg-evergreen data-[state=on]:text-snow"
                  >
                    <Volume2 className="size-4" aria-hidden /> <span className="hidden md:inline">Guide</span>
                  </Toggle>
                )}
              </div>
              <div className="flex items-center gap-1.5 sm:gap-3">
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  aria-label="Previous line"
                  disabled={!tl || lineIndex <= 0}
                  onClick={() => goLine(lineIndex - 1)}
                >
                  <SkipBack className="size-5" aria-hidden />
                </Button>
                <Button
                  onClick={togglePlay}
                  disabled={!tl}
                  aria-label={playing ? 'Pause' : paused ? 'Resume' : 'Play'}
                  className="size-16 rounded-full bg-cta p-0 text-snow shadow-md hover:bg-cta-hover"
                >
                  {playing ? (
                    <Pause className="size-7 fill-current" aria-hidden />
                  ) : (
                    <Play className="ml-1 size-7 fill-current" aria-hidden />
                  )}
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  aria-label="Next line"
                  disabled={!tl || lineIndex >= lineCount - 1}
                  onClick={() => goLine(lineIndex + 1)}
                >
                  <SkipForward className="size-5" aria-hidden />
                </Button>
              </div>
              <div className="flex justify-end gap-2">
                <DownloadMenu
                  song={song}
                  title={[song?.score.title ?? 'MerryMix song', takeIsRemix ? compose.active?.name : null].filter(Boolean).join(' - ')}
                  disabled={busy}
                />
                <Practice
                  song={song}
                  phrase={phrase}
                  teaching={mode === 'teach' && playing}
                  onTeach={() => start('teach')}
                  busy={busy}
                  onOpenFile={() => fileRef.current?.click()}
                  onPracticeEdition={() => void loadPracticeSong().then(adopt)}
                />
                <input
                  ref={fileRef}
                  type="file"
                  accept=".musicxml,.xml,.mxl"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) void openFile(f);
                  }}
                />
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

interface PracticeProps {
  song: LoadedSong | null;
  phrase: Phrase | undefined;
  teaching: boolean;
  onTeach: () => void;
  busy: boolean;
  onOpenFile: () => void;
  onPracticeEdition: () => void;
}

/** Practice tools kept one tap away: first note, teach, key, speed, guide level and the song's source. */
function Practice({ song, phrase, teaching, onTeach, busy, onOpenFile, onPracticeEdition }: PracticeProps) {
  const engine = useEngine();
  const { speed, transpose } = engine.controls;
  const [improveOpen, setImproveOpen] = useState(false);
  const changed = speed !== 1 || transpose !== 0;
  return (
    <>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="h-11 gap-1.5 px-3">
            <SlidersHorizontal className="size-4" aria-hidden /> <span className="hidden sm:inline">Practice</span>
            <span className="sr-only sm:hidden">Practice</span>
            {changed && <span className="size-2 rounded-full bg-cta" aria-label="Speed or key changed" />}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" side="top" className="max-h-[70dvh] w-80 space-y-4 overflow-y-auto">
          <div className="grid grid-cols-2 gap-2">
            <Button
              variant="outline"
              className="h-11 gap-1.5"
              disabled={!phrase}
              onClick={() => phrase && engine.playNote(phrase.firstMidi, 1.4)}
            >
              <Music2 className="size-4" aria-hidden /> First note
            </Button>
            <Button
              variant="outline"
              className={cn('h-11 gap-1.5', teaching && 'border-evergreen text-evergreen')}
              disabled={!phrase}
              onClick={onTeach}
            >
              <GraduationCap className="size-4" aria-hidden /> Teach me this line
            </Button>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-navy">Key</p>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                className="h-11"
                disabled={transpose <= -6}
                onClick={() => engine.setControls({ transpose: transpose - 1 })}
              >
                Lower
              </Button>
              <span className="flex-1 text-center text-sm tabular-nums" aria-live="polite">
                {transpose === 0
                  ? 'Original key'
                  : `${transpose > 0 ? '+' : '−'}${Math.abs(transpose)} step${Math.abs(transpose) === 1 ? '' : 's'}`}
              </span>
              <Button
                size="sm"
                variant="outline"
                className="h-11"
                disabled={transpose >= 6}
                onClick={() => engine.setControls({ transpose: transpose + 1 })}
              >
                Higher
              </Button>
            </div>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-semibold text-navy">Speed</p>
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Speed">
              {SPEEDS.map((s) => (
                <Button
                  key={s}
                  size="sm"
                  className="h-11 tabular-nums"
                  variant={speed === s ? 'default' : 'outline'}
                  aria-pressed={speed === s}
                  onClick={() => engine.setControls({ speed: s })}
                >
                  {Math.round(s * 100)}%
                </Button>
              ))}
            </div>
            <p className="text-xs text-ink-muted">
              Slower keeps the same notes. Every start counts you in with two clicks.
            </p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="guide-level" className="text-sm font-semibold text-navy">
              Guide volume
            </Label>
            <Slider
              id="guide-level"
              min={0}
              max={1}
              step={0.05}
              value={[engine.guideLevel]}
              onValueChange={([v]) => engine.setGuideLevel(v ?? 0)}
              aria-label="Guide volume"
            />
          </div>
          {changed && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full"
              onClick={() => engine.setControls({ speed: 1, transpose: 0 })}
            >
              Reset speed and key
            </Button>
          )}
          <div className="space-y-1 border-t border-line pt-3">
            <p className="text-sm font-semibold text-navy">Song source</p>
            <Button variant="ghost" size="sm" asChild className="h-11 w-full justify-start gap-2">
              <Link to="/sheet">
                <Printer className="size-4" aria-hidden /> Printable sheet
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild className="h-11 w-full justify-start gap-2">
              <Link to="/">
                <Camera className="size-4" aria-hidden /> Read sheet music
              </Link>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-11 w-full justify-start gap-2"
              disabled={busy}
              onClick={onOpenFile}
            >
              <FileMusic className="size-4" aria-hidden /> {busy ? 'Opening…' : 'Open a MusicXML file'}
            </Button>
            {song && !song.isPractice && (
              <Button variant="ghost" size="sm" className="h-11 w-full justify-start gap-2" onClick={onPracticeEdition}>
                <Music2 className="size-4" aria-hidden /> Play the practice edition
              </Button>
            )}
            {song?.isPractice && (
              <Button
                variant="ghost"
                size="sm"
                className="h-11 w-full justify-start gap-2"
                onClick={() => setImproveOpen(true)}
              >
                <Sparkles className="size-4" aria-hidden /> Improve playback
              </Button>
            )}
          </div>
        </PopoverContent>
      </Popover>
      {song?.isPractice && <ImprovePlayback song={song} open={improveOpen} onOpenChange={setImproveOpen} />}
    </>
  );
}

function moodAt(
  sections: { name: string; start: number; end: number }[],
  t: number | null
): 'verse' | 'lift' | 'chorus' {
  if (t === null) return 'verse';
  const sec = sections.find((s) => t >= s.start - 1e-6 && t < s.end) ?? sections[sections.length - 1];
  const name = sec?.name.toLowerCase() ?? '';
  if (name.includes('pre')) return 'lift';
  return name.includes('chorus') ? 'chorus' : 'verse';
}
