import { Star } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { LyricOccurrence, Phrase, PerformanceTimeline, SoundEvent } from '@/music/performance/timeline';

const TRACK = 60; // px height of the pitch-mark lane
const BAR = 10;

interface Props {
  tl: PerformanceTimeline;
  lineIndex: number;
  /** Song seconds at the audible playhead, or null when stopped. */
  songT: number | null;
  reduced: boolean;
  onTapLyric: (lyricId: string) => void;
  onTapLine: (index: number) => void;
}

interface Cell {
  ly: LyricOccurrence;
  notes: SoundEvent[];
}

function lineCells(tl: PerformanceTimeline, phrase: Phrase | undefined): Cell[] {
  if (!phrase) return [];
  const byLyric = new Map(tl.lyrics.map((l) => [l.id, l]));
  const byEvent = new Map(tl.events.map((e) => [e.id, e]));
  return phrase.lyricIds.flatMap((id) => {
    const ly = byLyric.get(id);
    if (!ly) return [];
    const notes = ly.soundEventIds.map((e) => byEvent.get(e)).filter((e): e is SoundEvent => !!e);
    return [{ ly, notes }];
  });
}

export function LyricStage({ tl, lineIndex, songT, reduced, onTapLyric, onTapLine }: Props) {
  const phrase = tl.phrases[lineIndex];
  const next = tl.phrases[lineIndex + 1];
  const cells = lineCells(tl, phrase);
  if (!phrase) return null;
  const lo = Math.min(phrase.minMidi, phrase.maxMidi - 4);
  const hi = Math.max(phrase.maxMidi, lo + 4);
  const y = (m: number) => ((hi - m) / (hi - lo)) * (TRACK - BAR);
  const t = songT ?? -Infinity;

  // Where the star sits: inside the sounding syllable, or resting after the last sung one.
  let starCell = -1;
  let starFrac = 0;
  let starMidi = cells[0]?.notes[0]?.midi ?? phrase.firstMidi;
  cells.forEach((c, i) => {
    if (t >= c.ly.startSec - 1e-6) {
      starCell = i;
      const span = c.ly.endSec - c.ly.startSec;
      starFrac = Math.min(1, (t - c.ly.startSec) / (span || 1));
      const sounding = c.notes.find((n) => t >= n.startSec && t < n.endSec) ?? c.notes[c.notes.length - 1];
      if (sounding) starMidi = sounding.midi;
    }
  });
  if (starCell === -1) {
    starCell = 0;
    starFrac = 0;
  }
  if (reduced) starFrac = 0;

  return (
    <div className="flex flex-col gap-5">
      <div role="group" aria-label={`Current line: ${phrase.text}`} className="flex flex-wrap items-end gap-y-4">
        {cells.map((c, i) => {
          const span = c.ly.endSec - c.ly.startSec;
          const state = t >= c.ly.endSec - 1e-6 ? 'past' : t >= c.ly.startSec - 1e-6 ? 'now' : 'future';
          const joinsNext = c.ly.syllabic === 'begin' || c.ly.syllabic === 'middle';
          return (
            <button
              key={c.ly.id}
              type="button"
              onClick={() => onTapLyric(c.ly.id)}
              aria-label={`Sing from “${c.ly.text}”`}
              className={cn(
                'group flex flex-col items-stretch rounded-lg text-left outline-none transition-colors duration-[120ms] focus-visible:ring-2 focus-visible:ring-evergreen',
                joinsNext ? 'mr-0' : 'mr-[0.45em]'
              )}
              style={{ minWidth: `${Math.max(1.4, span * 3.2)}rem` }}
            >
              <span className="relative block" style={{ height: TRACK }} aria-hidden>
                {c.notes.map((n) => {
                  const left = ((n.startSec - c.ly.startSec) / (span || 1)) * 100;
                  const width = ((n.endSec - n.startSec) / (span || 1)) * 100;
                  const fill =
                    state === 'now' ? Math.max(0, Math.min(1, (t - n.startSec) / (n.endSec - n.startSec || 1))) : 0;
                  return (
                    <span
                      key={n.id}
                      className={cn(
                        'absolute overflow-hidden rounded-full',
                        state === 'past'
                          ? 'bg-navy/80'
                          : state === 'now'
                            ? 'bg-gold-soft ring-1 ring-gold'
                            : 'bg-line-strong/70'
                      )}
                      style={{
                        left: `calc(${left}% + 2px)`,
                        width: `calc(${width}% - 4px)`,
                        top: y(n.midi),
                        height: BAR,
                      }}
                    >
                      {state === 'now' && (
                        <span className="absolute inset-y-0 left-0 bg-lava" style={{ width: `${fill * 100}%` }} />
                      )}
                    </span>
                  );
                })}
                {i === starCell && (
                  <Star
                    className="absolute size-7 -translate-x-1/2 -translate-y-1/2 fill-gold stroke-gold-dark drop-shadow-sm"
                    strokeWidth={1.5}
                    style={{ left: `${starFrac * 100}%`, top: y(starMidi) + BAR / 2 }}
                  />
                )}
              </span>
              <span className="flex items-baseline">
                <span
                  className={cn(
                    'whitespace-nowrap text-[clamp(1.75rem,4.2vw,3rem)] font-extrabold leading-tight tracking-tight transition-colors duration-[120ms]',
                    state === 'past' && 'text-navy',
                    state === 'now' && 'text-cta',
                    state === 'future' && 'text-navy/45 group-hover:text-navy/70'
                  )}
                >
                  {c.ly.text}
                </span>
                {joinsNext && (
                  <span className="flex min-w-0 flex-1 self-center overflow-hidden" aria-hidden>
                    <span className="mx-1 h-0.5 w-full shrink-0 rounded bg-line-strong" />
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
      {next ? (
        <button
          type="button"
          onClick={() => onTapLine(lineIndex + 1)}
          className="self-start rounded-md text-left text-[clamp(1.1rem,2.2vw,1.5rem)] font-semibold text-ink-muted outline-none transition-colors duration-[120ms] hover:text-navy focus-visible:ring-2 focus-visible:ring-evergreen"
        >
          <span className="sr-only">Next line: </span>
          {next.text}
        </button>
      ) : (
        <p className="text-[clamp(1.1rem,2.2vw,1.5rem)] font-semibold text-ink-muted/70">Last line — hold it out!</p>
      )}
    </div>
  );
}
