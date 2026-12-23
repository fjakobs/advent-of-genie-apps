import { Star } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { cn } from '@/lib/utils';
import { ballAt, HOP_SEC } from './karaokeBall';
import type { LyricOccurrence, Phrase, PerformanceTimeline, SoundEvent } from '@/music/performance/timeline';

const TRACK = 60; // px height of the pitch lane
const HEAD = 20; // px above the highest dot, where the star lands
const BAR = 10; // px thickness of a note bar
const LIFT = 15; // the star sits this far above a bar's centre line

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
  const bars = useRef(new Map<string, HTMLSpanElement>());

  // The star lives above the whole line, so it can hop between syllables and across wrapped rows.
  // It rides along the bar of the note being held, then hops to land on the start of the next bar.
  useLayoutEffect(() => {
    const star = starRef.current;
    const box = boxRef.current;
    if (!star || !box) return;
    const origin = box.getBoundingClientRect();
    const byId = new Map(lineNotes.map((n) => [n.id, n]));
    const at = (id: string, frac: number) => {
      const r = bars.current.get(id)?.getBoundingClientRect();
      if (!r) return null;
      const inset = Math.min(r.width / 2, BAR / 2);
      return { x: r.left - origin.left + inset + (r.width - 2 * inset) * frac, y: r.top - origin.top + r.height / 2 };
    };
    let held = 0;
    const from = ball ? byId.get(ball.from) : undefined;
    const to = ball ? byId.get(ball.to) : undefined;
    if (ball && from && !reduced) {
      // Stop gliding when the hop starts, so the jump leaves from where the star is.
      const hopStart = to && to !== from ? to.startSec - Math.min(HOP_SEC, 0.6 * (to.startSec - from.startSec)) : Infinity;
      const len = from.endSec - from.startSec;
      held = Math.max(0, Math.min(1, (Math.min(t, hopStart) - from.startSec) / (len || 1)));
    }
    const a = ball ? at(ball.from, held) : null;
    const b = ball ? at(ball.to, 0) ?? a : null;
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
  const y = (m: number) => HEAD + ((hi - m) / (hi - lo)) * (TRACK - HEAD - BAR);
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
                      const width = ((n.endSec - n.startSec) / (span || 1)) * 100;
                      const len = n.endSec - n.startSec;
                      const sung = t >= n.endSec - 1e-6;
                      const sounding = !sung && t >= n.startSec - 1e-6;
                      const fill = sounding ? Math.max(0, Math.min(1, (t - n.startSec) / (len || 1))) : 0;
                      const here = n.id === landedId;
                      return (
                        <span
                          key={n.id}
                          ref={(el) => {
                            if (el) bars.current.set(n.id, el);
                            else bars.current.delete(n.id);
                          }}
                          className={cn(
                            'absolute overflow-hidden rounded-full transition-[background-color,box-shadow] duration-150',
                            sung ? 'bg-gold' : sounding ? 'bg-gold/35 ring-2 ring-cta' : here ? 'bg-gold' : 'bg-snow ring-2 ring-navy/35'
                          )}
                          style={{
                            left: `calc(${left}% + 2px)`,
                            width: `max(${BAR}px, calc(${width}% - 4px))`,
                            top: y(n.midi),
                            height: BAR,
                          }}
                        >
                          {sounding && <span className="absolute inset-y-0 left-0 bg-cta" style={{ width: `${(reduced ? 1 : fill) * 100}%` }} />}
                        </span>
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
