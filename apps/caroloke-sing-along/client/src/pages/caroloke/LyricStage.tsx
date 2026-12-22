import { Star } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { ballAt } from './karaokeBall';
import type { LyricOccurrence, Phrase, PerformanceTimeline, SoundEvent } from '@/music/performance/timeline';

const TRACK = 60; // px height of the pitch lane
const HEAD = 20; // px above the highest dot, where the star lands
const DOT = 10;
const LIFT = 15; // the star sits this far above a dot's centre

interface Props {
  tl: PerformanceTimeline;
  lineIndex: number;
  /** Song seconds at the audible playhead, or null when stopped. */
  songT: number | null;
  /** Count-in beat (1-based) while counting in, else null. */
  countBeat: number | null;
  reduced: boolean;
  onTapLyric: (lyricId: string) => void;
  onTapLine: (index: number) => void;
}

interface Cell {
  ly: LyricOccurrence;
  notes: SoundEvent[];
  index: number;
}

function lineCells(tl: PerformanceTimeline, phrase: Phrase | undefined): Cell[] {
  if (!phrase) return [];
  const byLyric = new Map(tl.lyrics.map((l) => [l.id, l]));
  const byEvent = new Map(tl.events.map((e) => [e.id, e]));
  return phrase.lyricIds.flatMap((id) => {
    const ly = byLyric.get(id);
    if (!ly) return [];
    const notes = ly.soundEventIds.map((e) => byEvent.get(e)).filter((e): e is SoundEvent => !!e);
    return [{ ly, notes, index: 0 }];
  }).map((c, index) => ({ ...c, index }));
}

/** Syllables grouped into whole words, so a line only ever wraps between words. */
function words(cells: Cell[]): Cell[][] {
  const out: Cell[][] = [];
  let cur: Cell[] = [];
  for (const c of cells) {
    cur.push(c);
    if (c.ly.syllabic !== 'begin' && c.ly.syllabic !== 'middle') {
      out.push(cur);
      cur = [];
    }
  }
  if (cur.length) out.push(cur);
  return out;
}

export function LyricStage({ tl, lineIndex, songT, countBeat, reduced, onTapLyric, onTapLine }: Props) {
  const phrase = tl.phrases[lineIndex];
  const next = tl.phrases[lineIndex + 1];
  const cells = lineCells(tl, phrase);
  const lineNotes = cells.flatMap((c) => c.notes).sort((a, b) => a.startSec - b.startSec);
  const t = songT ?? -Infinity;
  const ball = songT === null ? null : ballAt(lineNotes, t, reduced);

  const boxRef = useRef<HTMLDivElement>(null);
  const starRef = useRef<HTMLSpanElement>(null);
  const dots = useRef(new Map<string, HTMLSpanElement>());

  // The star lives above the whole line, so it can hop between syllables and across wrapped rows.
  useLayoutEffect(() => {
    const star = starRef.current;
    const box = boxRef.current;
    if (!star || !box) return;
    const origin = box.getBoundingClientRect();
    const at = (id: string) => {
      const r = dots.current.get(id)?.getBoundingClientRect();
      return r ? { x: r.left - origin.left + r.width / 2, y: r.top - origin.top + r.height / 2 } : null;
    };
    const a = ball ? at(ball.from) : null;
    const b = ball ? at(ball.to) ?? a : null;
    if (!ball || !a || !b) {
      star.style.opacity = '0';
      return;
    }
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const height = ball.from === ball.to ? 0 : Math.max(16, Math.min(44, dist * 0.4));
    const x = a.x + (b.x - a.x) * ball.p;
    const y = a.y + (b.y - a.y) * ball.p - 4 * height * ball.p * (1 - ball.p) - LIFT;
    star.style.opacity = '1';
    star.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  });

  if (!phrase) return null;
  const lo = Math.min(phrase.minMidi, phrase.maxMidi - 4);
  const hi = Math.max(phrase.maxMidi, lo + 4);
  const y = (m: number) => HEAD + ((hi - m) / (hi - lo)) * (TRACK - HEAD - DOT);
  const landedId = ball && ball.landed >= 0 ? lineNotes[ball.landed]?.id : undefined;

  return (
    <div className="flex min-w-0 flex-col items-center gap-3 text-center">
      <div
        role="group"
        aria-label={`Current line: ${phrase.text}`}
        ref={boxRef}
        className="relative flex max-w-full flex-wrap items-end justify-center gap-x-[0.32em] gap-y-1 text-[clamp(1.6rem,min(3.7vw,6.4vh),3.25rem)] font-bold leading-tight tracking-tight"
      >
        {words(cells).map((word) => (
          <span key={word[0]?.ly.id} className="inline-flex whitespace-nowrap">
            {word.map((c) => {
              const span = c.ly.endSec - c.ly.startSec;
              const state = t >= c.ly.endSec - 1e-6 ? 'past' : t >= c.ly.startSec - 1e-6 ? 'now' : 'future';
              const fill = state === 'now' ? Math.max(0, Math.min(1, (t - c.ly.startSec) / (span || 1))) : 0;
              return (
                <button
                  key={c.ly.id}
                  type="button"
                  onClick={() => onTapLyric(c.ly.id)}
                  aria-label={`Sing from “${c.ly.text}”`}
                  className="flex flex-col items-stretch rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="relative block" style={{ height: TRACK }} aria-hidden>
                    {c.index === 0 && countBeat !== null && (
                      <span
                        key={countBeat}
                        className="beat-pop absolute -left-9 top-1/2 inline-flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-cta text-sm font-bold tabular-nums text-snow"
                      >
                        {countBeat}
                      </span>
                    )}
                    {c.notes.map((n) => {
                      const left = ((n.startSec - c.ly.startSec) / (span || 1)) * 100;
                      const done = t >= n.startSec - 1e-6;
                      const here = n.id === landedId;
                      return (
                        <span
                          key={n.id}
                          ref={(el) => {
                            if (el) dots.current.set(n.id, el);
                            else dots.current.delete(n.id);
                          }}
                          className={cn(
                            'absolute rounded-full transition-[background-color,transform] duration-150',
                            here ? 'scale-125 bg-cta' : done ? 'bg-gold' : 'bg-snow ring-2 ring-navy/35'
                          )}
                          style={{ left: `calc(${left}% + 4px)`, top: y(n.midi), width: DOT, height: DOT }}
                        />
                      );
                    })}
                  </span>
                  <span
                    className={cn(
                      'block',
                      state === 'past' && 'text-cta',
                      state === 'future' && 'text-navy',
                      state === 'now' && (reduced ? 'text-cta' : 'bg-clip-text text-transparent')
                    )}
                    style={
                      state === 'now' && !reduced
                        ? {
                            backgroundImage: `linear-gradient(90deg, var(--color-cta) ${fill * 100}%, var(--color-navy) ${fill * 100}%)`,
                          }
                        : undefined
                    }
                  >
                    {c.ly.text}
                  </span>
                </button>
              );
            })}
          </span>
        ))}
        <span
          ref={starRef}
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 opacity-0 transition-opacity duration-150"
        >
          <span key={ball?.landed ?? -1} className={cn('block', !reduced && 'star-land')}>
            <Star className="size-7 fill-gold stroke-gold-dark drop-shadow-sm" strokeWidth={1.5} />
          </span>
        </span>
      </div>
      {next ? (
        <button
          type="button"
          onClick={() => onTapLine(lineIndex + 1)}
          className="max-w-full rounded-md px-2 text-[clamp(1.05rem,min(2vw,3.4vh),1.6rem)] font-semibold text-ink-muted outline-none transition-colors duration-150 hover:text-navy focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="sr-only">Next line: </span>
          {next.text}
        </button>
      ) : (
        <p className="text-[clamp(1.05rem,min(2vw,3.4vh),1.6rem)] font-semibold text-ink-muted">Last line</p>
      )}
    </div>
  );
}
