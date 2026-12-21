import type { ComponentType } from 'react';
import { SlidersHorizontal, VolumeX } from 'lucide-react';
import {
  Badge,
  Button,
  Label,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Slider,
  Switch,
} from '@databricks/appkit-ui/react';
import { cn } from '@/lib/utils';
import { SEAT_NAMES, SEAT_SWAPS, type Arrangement, type Seat } from '@/music/arrangement/arrange';
import type { CarolokeEngine } from '@/music/audio/engine';
import type { ScheduledNote } from '@/music/playback/scheduler';
import { BassArt, BellsArt, DrumArt, GuideArt, PianoArt } from './Instruments';

const ART: Record<Seat, ComponentType<{ midis: number[]; hit: boolean }>> = {
  guide: GuideArt,
  piano: PianoArt,
  bass: BassArt,
  glock: BellsArt,
  drum: DrumArt,
};
const ORDER: Seat[] = ['guide', 'piano', 'bass', 'glock', 'drum'];

interface Props {
  engine: CarolokeEngine;
  arrangement: Arrangement;
  active: ScheduledNote[];
}

export function Band({ engine, arrangement, active }: Props) {
  const seats = ORDER.filter((s) => arrangement.tracks.some((t) => t.seat === s));
  return (
    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5 sm:gap-3" aria-label="The band — tap an instrument to mute it">
      {seats.map((seat) => {
        const track = arrangement.tracks.find((t) => t.seat === seat);
        const mix = engine.mix.get(seat);
        if (!track || !mix) return null;
        const audible = engine.isAudible(seat);
        const mine = active.filter((n) => n.seat === seat);
        const Art = ART[seat];
        const swap = SEAT_SWAPS[seat].find((s) => s.kind === mix.kind);
        const level = seat === 'guide' ? engine.guideLevel : mix.level;
        return (
          <li key={seat} className="relative">
            <button
              type="button"
              aria-pressed={!mix.muted}
              aria-label={`${SEAT_NAMES[seat]}: ${mix.muted ? 'muted, tap to unmute' : 'playing, tap to mute'}`}
              onClick={() => engine.setSeat(seat, { muted: !mix.muted })}
              className={cn(
                'flex w-full flex-col items-center rounded-2xl border border-transparent px-1 pb-2 pt-1 outline-none transition-[background-color,opacity,border-color] duration-[120ms] hover:border-line hover:bg-snow/60 focus-visible:ring-2 focus-visible:ring-evergreen',
                !audible && 'opacity-45 grayscale'
              )}
            >
              <span className="block h-20 w-full sm:h-24">
                <Art midis={mine.map((n) => n.midi)} hit={mine.length > 0} />
              </span>
              <span className="mt-1 flex items-center gap-1 text-sm font-bold text-navy">
                {mix.muted && <VolumeX className="size-3.5 text-berry" aria-hidden />}
                {SEAT_NAMES[seat]}
              </span>
              <span className="text-xs text-ink-muted">
                {mix.muted ? 'Muted' : mix.solo ? 'Solo' : (swap?.label ?? '')}
              </span>
            </button>
            {track.generated && (
              <Badge
                variant="outline"
                className="pointer-events-none absolute left-1 top-1 border-gold/70 bg-gold-soft px-1.5 py-0 text-[10px] font-semibold text-gold-dark"
              >
                Added
              </Badge>
            )}
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  className="absolute right-0.5 top-0.5 size-8 rounded-full text-ink-muted hover:bg-snow hover:text-navy"
                  aria-label={`${SEAT_NAMES[seat]} settings`}
                >
                  <SlidersHorizontal className="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-64 space-y-4" align="end">
                <div>
                  <p className="font-bold text-navy">{SEAT_NAMES[seat]}</p>
                  <p className="text-xs text-ink-muted">
                    {seat === 'guide'
                      ? 'Plays the tune you sing.'
                      : track.generated
                        ? 'Added backing — not on the page.'
                        : `From the score: ${track.name}`}
                  </p>
                </div>
                <div className="space-y-2">
                  <Label htmlFor={`vol-${seat}`}>Volume</Label>
                  <Slider
                    id={`vol-${seat}`}
                    min={0}
                    max={1}
                    step={0.05}
                    value={[level]}
                    onValueChange={([v]) =>
                      seat === 'guide' ? engine.setGuideLevel(v ?? 0) : engine.setSeat(seat, { level: v ?? 0 })
                    }
                    aria-label={`${SEAT_NAMES[seat]} volume`}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <Label htmlFor={`solo-${seat}`}>Play this alone</Label>
                  <Switch
                    id={`solo-${seat}`}
                    checked={mix.solo}
                    onCheckedChange={(v) => engine.setSeat(seat, { solo: v })}
                  />
                </div>
                <div className="space-y-2">
                  <p className="text-sm font-medium">Sound</p>
                  <div className="grid grid-cols-2 gap-2">
                    {SEAT_SWAPS[seat].map((s) => (
                      <Button
                        key={s.kind}
                        size="sm"
                        variant={s.kind === mix.kind ? 'default' : 'outline'}
                        aria-pressed={s.kind === mix.kind}
                        onClick={() => {
                          engine.setSeat(seat, { kind: s.kind });
                          if (engine.state !== 'playing') engine.playNote(seat === 'bass' ? 41 : 65, 0.8, s.kind);
                        }}
                      >
                        {s.label}
                      </Button>
                    ))}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
          </li>
        );
      })}
    </ul>
  );
}
