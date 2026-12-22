import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowLeftRight, Check, ChevronLeft, ChevronRight, Pause, Play, Repeat } from 'lucide-react';
import { Button, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Label } from '@databricks/appkit-ui/react';
import { cn } from '@/lib/utils';
import type { CarolokeEngine } from '@/music/audio/engine';
import { loopLines } from '@/music/playback/programs';
import { MiniStage } from './Band';
import type { ComposeApi, ComposeVersion } from './useCompose';

type Side = 'a' | 'b';
const other = (s: Side): Side => (s === 'a' ? 'b' : 'a');

interface Props {
  c: ComposeApi;
  engine: CarolokeEngine;
  /** Engine state, passed so this re-renders and reacts when a line ends. */
  engineState: string;
  title: string;
  /** The stage's line when Compare opened. */
  startLine: number;
  /** Leave Compare; the stage already plays what should stay. */
  onExit: () => void;
}

function describe(v: ComposeVersion): string {
  if (v.key === 'original') return 'As written';
  if (v.plan) return `${v.plan.meter.beats}/${v.plan.meter.beatType} · ${Math.round(v.plan.qpm)} bpm`;
  return 'Your mix';
}

/** Two takes of this score side by side, one transport, the same line in each. */
export function CompareTakes({ c, engine, engineState, title, startLine, onExit }: Props) {
  const versions = c.versions;
  const entryKey = useRef(c.activeKey);
  const [keys, setKeys] = useState<Record<Side, string>>(() => {
    const b = c.activeKey !== 'original' ? c.activeKey : (versions.find((v) => v.key !== 'original')?.key ?? 'original');
    return { a: 'original', b };
  });
  const [phraseId, setPhraseId] = useState<string | null>(() => c.active?.song.timeline.phrases[startLine]?.id ?? null);
  const [sounding, setSounding] = useState<Side | null>(null);
  const [queued, setQueued] = useState<Side | null>(null);
  const [alternate, setAlternate] = useState(false);

  const take = (s: Side) => versions.find((v) => v.key === keys[s]) ?? versions[0];
  const a = take('a');
  const b = take('b');
  const ref = a ?? b;
  const phrases = ref?.song.timeline.phrases ?? [];
  const lineIdx = Math.max(0, phrases.findIndex((p) => p.id === phraseId));
  const playing = engineState === 'playing';

  const playSide = (s: Side, id = phraseId) => {
    const v = take(s);
    if (!v) return;
    c.ctl.switchTo(v, { keepSettings: true });
    const tl = v.song.timeline;
    const i = Math.max(0, tl.phrases.findIndex((p) => p.id === id));
    engine.play(loopLines(tl, i, i, 1));
    setSounding(s);
    setQueued(null);
  };

  // Each pass plays one line; at its end the next pass starts with the queued or alternate take.
  const latest = useRef({ playSide, sounding, queued, alternate });
  useEffect(() => {
    latest.current = { playSide, sounding, queued, alternate };
  });
  useEffect(() => {
    if (engineState !== 'ended') return;
    const l = latest.current;
    if (!l.sounding) return;
    l.playSide(l.queued ?? (l.alternate ? other(l.sounding) : l.sounding));
  }, [engineState]);

  /** Tap a take: hear this line in it now, or pause it if it's the one playing. */
  const tapPlay = (s: Side) => {
    if (sounding === s && playing) return engine.pause();
    if (sounding === s && engineState === 'paused') return engine.resume();
    playSide(s);
  };

  /** A/B switch: while playing, change at the end of the line; otherwise start now. */
  const choose = (s: Side) => {
    if (playing && sounding && sounding !== s) setQueued(s);
    else if (playing && sounding === s) setQueued(null);
    else playSide(s);
  };

  const goLine = (d: number) => {
    const next = phrases[Math.max(0, Math.min(phrases.length - 1, lineIdx + d))];
    if (!next) return;
    setPhraseId(next.id);
    if (sounding && (playing || engineState === 'paused')) playSide(sounding, next.id);
  };

  const swap = () => {
    setKeys((k) => ({ a: k.b, b: k.a }));
    setSounding((s) => (s ? other(s) : s));
    setQueued((q) => (q ? other(q) : q));
  };

  const keep = (s: Side) => {
    const v = take(s);
    engine.stop();
    if (v) c.ctl.switchTo(v, { keepSettings: true });
    onExit();
  };

  const back = () => {
    engine.stop();
    const v = versions.find((x) => x.key === entryKey.current);
    if (v) c.ctl.switchTo(v, { keepSettings: true });
    onExit();
  };

  // A and B keys pick a take; Space plays or pauses. Not while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el?.closest('input, textarea, select, [contenteditable="true"], [role="combobox"], [role="listbox"]')) return;
      const k = e.key.toLowerCase();
      if (k === 'a' || k === 'b') {
        e.preventDefault();
        latest.current.playSide(k);
      } else if (e.code === 'Space' && !el?.closest('button')) {
        e.preventDefault();
        e.stopImmediatePropagation();
        const s = latest.current.sounding ?? 'b';
        if (engine.state === 'playing') engine.pause();
        else if (engine.state === 'paused') engine.resume();
        else latest.current.playSide(s);
      } else if (e.key === 'Escape') back();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const selected = queued ?? sounding ?? 'b';
  const statusText = !sounding
    ? 'Tap a take to hear this line.'
    : `${playing ? 'Playing' : 'Paused on'} ${sounding.toUpperCase()}${queued ? `, switching to ${queued.toUpperCase()} when the line ends` : alternate && playing ? `, then ${other(sounding).toUpperCase()}` : ''}.`;

  return (
    <section aria-labelledby="compare-title" className="no-print flex w-full flex-col gap-3 bg-oat px-3 py-3 sm:gap-4 sm:px-6 sm:py-4">
      <header className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
        <Button variant="outline" className="h-11 gap-1.5 px-3" onClick={back}>
          <ArrowLeft className="size-4" aria-hidden /> <span className="hidden sm:inline">Remix</span>
          <span className="sr-only sm:hidden">Back to Remix</span>
        </Button>
        <div className="min-w-0 text-center">
          <h2 id="compare-title" className="text-xl font-bold text-navy sm:text-3xl">
            Compare takes
          </h2>
          <p className="truncate text-sm text-ink-muted">{title}</p>
        </div>
        <div className="flex items-center gap-2">
          <Switch id="cmp-alt" checked={alternate} onCheckedChange={setAlternate} />
          <Label htmlFor="cmp-alt" className="text-sm text-ink">
            <span className="hidden sm:inline">Alternate A then B</span>
            <span className="sm:hidden">Alternate</span>
          </Label>
        </div>
      </header>

      <div className="mx-auto grid w-full max-w-4xl grid-cols-2 gap-3 sm:gap-5">
        {(['a', 'b'] satisfies Side[]).map((s) => {
          const v = take(s);
          if (!v) return null;
          const on = sounding === s;
          return (
            <div
              key={s}
              className={cn(
                'flex min-w-0 flex-col overflow-hidden rounded-lg border-2 bg-snow transition-colors',
                on ? 'border-cta shadow-md' : 'border-line'
              )}
            >
              <div className="relative aspect-[2.2/1]">
                <MiniStage arrangement={v.song.arrangement} dim={!!sounding && !on} />
                <span
                  className={cn(
                    'absolute left-2 top-2 grid size-8 place-items-center rounded-full text-base font-bold sm:size-10 sm:text-lg',
                    on ? 'bg-cta text-snow' : 'bg-snow text-navy'
                  )}
                  aria-hidden
                >
                  {s.toUpperCase()}
                </span>
              </div>
              <div className="flex items-center gap-2 p-2 sm:p-3">
                <div className="min-w-0 flex-1">
                  <Select value={v.key} onValueChange={(k) => setKeys((cur) => ({ ...cur, [s]: k }))}>
                    <SelectTrigger
                      aria-label={`Take ${s.toUpperCase()}`}
                      className="h-9 w-full border-transparent px-1 text-left text-base font-bold text-navy shadow-none hover:border-line sm:text-lg"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {versions.map((x) => (
                        <SelectItem key={x.key} value={x.key} disabled={x.key === keys[other(s)]}>
                          {x.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="truncate px-1 text-xs tabular-nums text-ink-muted sm:text-sm">{describe(v)}</p>
                </div>
                <Button
                  size="icon"
                  variant={on ? 'default' : 'outline'}
                  className={cn('size-11 shrink-0', on && 'bg-cta text-snow hover:bg-cta-hover')}
                  aria-label={on && playing ? `Pause ${s.toUpperCase()}` : `Play this line in ${s.toUpperCase()}`}
                  onClick={() => tapPlay(s)}
                >
                  {on && playing ? <Pause className="size-5 fill-current" aria-hidden /> : <Play className="size-5 fill-current" aria-hidden />}
                </Button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-col items-center gap-1">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" className="size-11" aria-label="Previous line" disabled={lineIdx <= 0} onClick={() => goLine(-1)}>
            <ChevronLeft className="size-4" aria-hidden />
          </Button>
          <span className="flex h-11 items-center gap-1.5 rounded-md border border-line bg-snow px-3 text-sm font-medium tabular-nums text-navy">
            <Repeat className="size-4" aria-hidden /> Loop line {lineIdx + 1} of {phrases.length}
          </span>
          <Button
            variant="outline"
            size="icon"
            className="size-11"
            aria-label="Next line"
            disabled={lineIdx >= phrases.length - 1}
            onClick={() => goLine(1)}
          >
            <ChevronRight className="size-4" aria-hidden />
          </Button>
        </div>
        <p className="text-sm text-ink-muted" aria-live="polite">
          {statusText}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
        <Button variant="outline" className="h-11 gap-1.5" onClick={swap}>
          <ArrowLeftRight className="size-4" aria-hidden /> Swap<span className="hidden sm:inline"> takes</span>
        </Button>
        <div role="radiogroup" aria-label="Take to hear" className="flex rounded-md border border-line bg-snow p-0.5">
          {(['a', 'b'] satisfies Side[]).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={selected === s}
              onClick={() => choose(s)}
              className="h-10 w-14 rounded text-base font-bold text-navy outline-none focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-cta aria-checked:text-snow"
            >
              {s.toUpperCase()}
            </button>
          ))}
        </div>
        <Button className="h-11 gap-1.5 bg-cta text-snow hover:bg-cta-hover" onClick={() => keep(selected)}>
          <Check className="size-4" aria-hidden /> Keep {selected.toUpperCase()}
        </Button>
      </div>
    </section>
  );
}
