import { memo } from 'react';
import { SlidersHorizontal, VolumeX } from 'lucide-react';
import {
  Button,
  Label,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
  Slider,
  Switch,
} from '@databricks/appkit-ui/react';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/lib/useMediaQuery';
import { SEAT_NAMES, SEAT_SWAPS, type Arrangement, type Seat } from '@/music/arrangement/arrange';
import type { CarolokeEngine } from '@/music/audio/engine';
import type { ScheduledNote } from '@/music/playback/scheduler';
import { artFor, stageSlots, STAGE_ORDER, type Accent, type ArtInfo, type Slot } from './stageArt';

/** Height of the room art as drawn: it covers the scene, anchored at the bottom centre. */
const ROOM_H = 'max(33.333cqw, 100cqh)';

interface SceneProps {
  engine: CarolokeEngine;
  arrangement: Arrangement;
  active: ScheduledNote[];
  mood: 'verse' | 'lift' | 'chorus' | null;
  reduced: boolean;
}

/** The winter listening room. Each instrument is a button: tap to mute or bring it back. */
export function StageScene({ engine, arrangement, active, mood, reduced }: SceneProps) {
  const narrow = useMediaQuery('(max-width: 639px)');
  const seats = STAGE_ORDER.filter((s) => arrangement.tracks.some((t) => t.seat === s));
  const slots = stageSlots(seats, narrow);
  return (
    <>
      <img
        src="/art/stage.webp"
        alt=""
        aria-hidden
        draggable={false}
        className="pointer-events-none absolute bottom-0 left-1/2 aspect-[3/1] max-w-none -translate-x-1/2 select-none"
        style={{ width: 'max(100cqw, 300cqh)' }}
      />
      {mood && <div className="stage-light" data-mood={mood} aria-hidden />}
      <ul aria-label="The band. Tap an instrument to mute it." className="absolute inset-0">
        {seats.map((seat) => {
          const mix = engine.mix.get(seat);
          const slot = slots.get(seat);
          if (!mix || !slot) return null;
          const notes = active
            .filter((n) => n.seat === seat)
            .map((n) => n.midi)
            .join(',');
          const swap = SEAT_SWAPS[seat].find((s) => s.kind === mix.kind);
          return (
            <Instrument
              key={seat}
              seat={seat}
              art={artFor(seat, mix.kind)}
              slot={slot}
              muted={mix.muted}
              audible={engine.isAudible(seat)}
              sound={swap?.label ?? ''}
              notes={notes}
              reduced={reduced}
              engine={engine}
            />
          );
        })}
      </ul>
    </>
  );
}

/** A still miniature of a take's band in the room, for Compare. */
export function MiniStage({ arrangement, dim = false }: { arrangement: Arrangement; dim?: boolean }) {
  const seats = STAGE_ORDER.filter((s) => arrangement.tracks.some((t) => t.seat === s));
  const slots = stageSlots(seats, false);
  return (
    <div className="absolute inset-0 overflow-hidden bg-navy [container-type:size]" aria-hidden>
      <img
        src="/art/stage.webp"
        alt=""
        draggable={false}
        className="pointer-events-none absolute bottom-0 left-1/2 aspect-[3/1] max-w-none -translate-x-1/2 select-none"
        style={{ width: 'max(100cqw, 300cqh)' }}
      />
      {seats.map((seat) => {
        const track = arrangement.tracks.find((t) => t.seat === seat);
        const slot = slots.get(seat);
        if (!track || !slot) return null;
        const art = artFor(seat, track.kind);
        const height = `min(calc(${ROOM_H} * ${(art.h / 905).toFixed(4)}), 74cqh)`;
        const width = `min(calc(${height} * ${(art.w / art.h).toFixed(4)}), ${slot.max}cqw)`;
        return (
          <div
            key={seat}
            className="absolute -translate-x-1/2"
            style={{ left: `${slot.x}%`, bottom: `calc(${ROOM_H} * 0.1)`, width, aspectRatio: `${art.w} / ${art.h}` }}
          >
            <span className="contact-shadow" />
            <img src={art.src} alt="" draggable={false} className="relative size-full select-none object-contain" />
          </div>
        );
      })}
      {dim && <div className="absolute inset-0 bg-navy/25" />}
    </div>
  );
}

interface InstrumentProps {
  seat: Seat;
  art: ArtInfo;
  slot: Slot;
  muted: boolean;
  audible: boolean;
  sound: string;
  /** MIDI numbers sounding right now, comma-joined (stable string so the memo holds between notes). */
  notes: string;
  reduced: boolean;
  engine: CarolokeEngine;
}

const Instrument = memo(function Instrument({ seat, art, slot, muted, audible, sound, notes, reduced, engine }: InstrumentProps) {
  const height = `min(calc(${ROOM_H} * ${(art.h / 905).toFixed(4)}), 74cqh)`;
  const width = `min(calc(${height} * ${(art.w / art.h).toFixed(4)}), ${slot.max}cqw)`;
  const name = SEAT_NAMES[seat];
  const midis = notes ? notes.split(',').map(Number) : [];
  return (
    <li
      className="absolute -translate-x-1/2"
      style={{ left: `${slot.x}%`, bottom: `calc(${ROOM_H} * 0.1)`, width, aspectRatio: `${art.w} / ${art.h}` }}
    >
      <span className="contact-shadow" aria-hidden />
      <button
        type="button"
        onClick={() => engine.setSeat(seat, { muted: !muted })}
        aria-pressed={!muted}
        aria-label={`${name}${sound ? `, ${sound}` : ''}: ${muted ? 'muted, tap to bring back' : 'playing, tap to mute'}`}
        className="group relative block size-full min-h-11 min-w-11 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-2 focus-visible:ring-offset-navy"
      >
        <img
          src={art.src}
          alt=""
          draggable={false}
          className={cn(
            'size-full select-none object-contain transition-[opacity,filter] duration-200',
            !audible && 'opacity-40 grayscale'
          )}
        />
        {audible && midis.length > 0 && <Glints art={art} midis={midis} reduced={reduced} />}
        <span
          className={cn(
            'pointer-events-none absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-navy/90 px-2 py-1 text-xs font-medium text-snow opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100',
            muted && 'opacity-100'
          )}
        >
          <span className="inline-flex items-center gap-1">
            {muted && <VolumeX className="size-3.5" aria-hidden />}
            {muted ? `${name} muted` : `${name}${sound ? ` · ${sound}` : ''}`}
          </span>
        </span>
      </button>
    </li>
  );
});

const fold = (m: number, lo: number, span: number) => ((((m - lo) % span) + span) % span) / span;

/** Lightweight vector accents over the static art, driven by the scheduled notes. */
function Glints({ art, midis, reduced }: { art: ArtInfo; midis: number[]; reduced: boolean }) {
  const a: Accent = art.accent;
  return (
    <svg
      viewBox={`0 0 ${art.w} ${art.h}`}
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      aria-hidden
    >
      {a.type === 'keys' &&
        midis.map((m) => (
          <rect
            key={m}
            x={a.x0 + fold(m, 36, 48) * (a.x1 - a.x0) - 4}
            y={a.y}
            width={8}
            height={a.h}
            rx={1.5}
            className="fill-gold-bright"
            opacity={0.95}
          />
        ))}
      {a.type === 'bars' &&
        midis.map((m) => {
          const w = (a.x1 - a.x0) / a.count;
          const i = Math.floor(fold(m, 60, a.count) * a.count);
          return <rect key={m} x={a.x0 + i * w + 1} y={a.y} width={w - 2} height={a.h} rx={2} className="fill-snow" opacity={0.75} />;
        })}
      {a.type === 'strings' && (
        <line
          x1={a.from[0]}
          y1={a.from[1]}
          x2={a.to[0]}
          y2={a.to[1]}
          strokeWidth={5}
          strokeLinecap="round"
          className={cn('stroke-gold-bright', !reduced && 'string-on')}
          opacity={0.9}
        />
      )}
      {a.type === 'cymbal' && (
        <>
          <ellipse cx={a.cx} cy={a.cy} rx={a.rx} ry={a.ry} className="fill-snow" opacity={0.35} />
          <circle cx={a.head[0]} cy={a.head[1]} r={a.head[2]} className="fill-gold-bright" opacity={0.25} />
        </>
      )}
      {a.type === 'glow' && (
        <ellipse cx={art.w / 2} cy={art.h / 2} rx={art.w * 0.42} ry={art.h * 0.42} className="fill-gold-bright" opacity={0.16} />
      )}
    </svg>
  );
}

/** Volume, solo and sound for every part. */
export function BandSheet({ engine, arrangement }: { engine: CarolokeEngine; arrangement: Arrangement }) {
  const narrow = useMediaQuery('(max-width: 639px)');
  const seats = STAGE_ORDER.filter((s) => arrangement.tracks.some((t) => t.seat === s));
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-11 gap-2 border-snow/30 bg-navy/70 px-3 text-snow backdrop-blur hover:bg-navy hover:text-snow"
        >
          <SlidersHorizontal className="size-4" aria-hidden /> <span className="sr-only sm:not-sr-only">Band</span>
        </Button>
      </SheetTrigger>
      <SheetContent side={narrow ? 'bottom' : 'right'} className="max-h-[85dvh] overflow-y-auto bg-background sm:max-w-sm">
        <SheetHeader>
          <SheetTitle>Band</SheetTitle>
          <SheetDescription>Turn parts up or down, play one alone, or change its sound.</SheetDescription>
        </SheetHeader>
        <ul className="flex flex-col divide-y divide-line px-4 pb-6">
          {seats.map((seat) => {
            const track = arrangement.tracks.find((t) => t.seat === seat);
            const mix = engine.mix.get(seat);
            if (!track || !mix) return null;
            const level = seat === 'guide' ? engine.guideLevel : mix.level;
            return (
              <li key={seat} className="flex flex-col gap-3 py-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-navy">{SEAT_NAMES[seat]}</p>
                    <p className="text-xs text-ink-muted">
                      {seat === 'guide'
                        ? 'Plays the tune you sing'
                        : track.generated
                          ? 'Added backing, not on the page'
                          : `From the score: ${track.name}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor={`on-${seat}`} className="text-sm">
                      {mix.muted ? 'Muted' : 'On'}
                    </Label>
                    <Switch
                      id={`on-${seat}`}
                      checked={!mix.muted}
                      onCheckedChange={(v) => engine.setSeat(seat, { muted: !v })}
                    />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Label htmlFor={`vol-${seat}`} className="w-14 shrink-0 text-sm">
                    Volume
                  </Label>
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
                  <Label htmlFor={`solo-${seat}`} className="text-sm">
                    Play this alone
                  </Label>
                  <Switch id={`solo-${seat}`} checked={mix.solo} onCheckedChange={(v) => engine.setSeat(seat, { solo: v })} />
                </div>
                {SEAT_SWAPS[seat].length > 1 && (
                  <div role="group" aria-label={`${SEAT_NAMES[seat]} sound`} className="flex flex-wrap gap-1.5">
                    {SEAT_SWAPS[seat].map((s) => (
                      <Button
                        key={s.kind}
                        size="sm"
                        variant={s.kind === mix.kind ? 'default' : 'outline'}
                        aria-pressed={s.kind === mix.kind}
                        className="min-h-11"
                        onClick={() => {
                          engine.setSeat(seat, { kind: s.kind });
                          if (engine.state !== 'playing') engine.playNote(seat === 'bass' ? 41 : 65, 0.8, s.kind);
                        }}
                      >
                        {s.label}
                      </Button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
