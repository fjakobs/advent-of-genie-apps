import { StudioBanner } from '@/components/StudioBanner';
import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Heart,
  Loader2,
  MoreVertical,
  Music,
  Pencil,
  Play,
  Plus,
  Search,
  Star,
  Trash2,
  User,
  Waves,
} from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Slider,
  Switch,
} from '@databricks/appkit-ui/react';
import { cn } from '@/lib/utils';
import { useMediaQuery } from '@/lib/useMediaQuery';
import type { CarolokeEngine } from '@/music/audio/engine';
import { SEAT_NAMES, SEAT_SWAPS, type Seat } from '@/music/arrangement/arrange';
import { loopLines } from '@/music/playback/programs';
import { STYLES } from '../../../../shared/compose/styles';
import type { ComposeApi } from './useCompose';
import {
  adjustableSeats,
  applyLevels,
  BUILT_INS,
  newPresetId,
  presetFromTake,
  presetStore,
  SEAT_LIST,
  SLEEVES,
  sleeveSrc,
  styleOfTake,
  usePresets,
  type Preset,
} from './presets';

type Filter = 'all' | 'favorites' | 'builtin' | 'mine';
type Sort = 'recent' | 'name';
const FILTERS: { id: Filter; label: string; icon: typeof Music }[] = [
  { id: 'all', label: 'All', icon: Music },
  { id: 'favorites', label: 'Favorites', icon: Heart },
  { id: 'builtin', label: 'Built-in', icon: Star },
  { id: 'mine', label: 'Mine', icon: User },
];

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
const styleName = (p: Preset) => STYLES[p.style].label.split(' · ')[0] ?? STYLES[p.style].label;
const pct = (v: number) => `${Math.round(v * 100)}%`;

interface Props {
  c: ComposeApi;
  engine: CarolokeEngine;
  title: string;
  lineIndex: number;
  /** Open straight into "Save preset" from the current take. */
  startSaving?: boolean;
  onExit: () => void;
}

export function PresetsScreen({ c, engine, title, lineIndex, startSaving = false, onExit }: Props) {
  const { mine, favorites } = usePresets();
  const wide = useMediaQuery('(min-width: 1024px)');
  const entryKey = useRef(c.activeKey);
  const all: Preset[] = [...mine, ...BUILT_INS];

  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  const takeStyle = styleOfTake(c.active);
  const [selectedId, setSelectedId] = useState<string>(
    () => BUILT_INS.find((p) => p.style === takeStyle)?.id ?? BUILT_INS[0]?.id ?? ''
  );
  const [detailsOpen, setDetailsOpen] = useState(false);
  const stored = all.find((p) => p.id === selectedId) ?? BUILT_INS[0];
  const [draft, setDraft] = useState<Preset | undefined>(stored);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [saving, setSaving] = useState<Preset | null>(() => (startSaving ? presetFromTake(c.active, engine) : null));
  const [deleted, setDeleted] = useState<{ p: Preset; fav: boolean } | null>(null);
  const [waiting, setWaiting] = useState<null | 'play' | 'use'>(null);
  const [error, setError] = useState<string | null>(null);

  const select = (p: Preset) => {
    setSelectedId(p.id);
    setDraft(p);
    setRenaming(null);
    setError(null);
    if (!wide) setDetailsOpen(true);
  };

  const shown = (() => {
    const q = fold(query.trim());
    const list = all.filter((p) => {
      if (filter === 'favorites' && !favorites.includes(p.id)) return false;
      if (filter === 'builtin' && !p.builtIn) return false;
      if (filter === 'mine' && p.builtIn) return false;
      return !q || fold(`${p.name} ${STYLES[p.style].label}`).includes(q);
    });
    return sort === 'name' ? [...list].sort((a, b) => a.name.localeCompare(b.name)) : list;
  })();

  // ── Trying a preset on this song ──
  const live = !!draft && !c.pending && styleOfTake(c.active) === draft.style;
  const seats: Seat[] =
    live && c.active ? adjustableSeats(c.active.song.arrangement) : SEAT_LIST.filter((s) => draft?.levels[s] !== undefined);
  const dirty = !!draft && !!stored && JSON.stringify({ ...draft, updatedAt: 0 }) !== JSON.stringify({ ...stored, updatedAt: 0 });

  const playLine = () => {
    const tl = c.active?.song.timeline;
    if (!tl) return;
    const i = Math.min(lineIndex, tl.phrases.length - 1);
    engine.play(loopLines(tl, i, i));
  };
  const adopt = (p: Preset) => {
    applyLevels(engine, p.levels);
    if (c.active && c.active.settings.keepSingingRhythm !== p.keepRhythm) c.ctl.setKeepRhythm(p.keepRhythm);
  };

  const begin = (then: 'play' | 'use') => {
    if (!draft) return;
    setError(null);
    if (live) {
      adopt(draft);
      if (then === 'play') playLine();
      else onExit();
      return;
    }
    engine.stop();
    waitingRef.current = then;
    setWaiting(then);
    c.ctl.style(draft.style);
  };

  // When the arranger finishes, adopt the preset's settings on the new take, then play or go back.
  const latest = useRef({ draft, adopt, playLine, onExit });
  const waitingRef = useRef<null | 'play' | 'use'>(null);
  useEffect(() => {
    latest.current = { draft, adopt, playLine, onExit };
  });
  const ctl = c.ctl;
  useEffect(
    () =>
      ctl.subscribe(() => {
        const l = latest.current;
        const then = waitingRef.current;
        const d = l.draft;
        if (!then || !d) return;
        const s = ctl.getSnapshot();
        if (s.failure) {
          waitingRef.current = null;
          setWaiting(null);
          setError(s.failure.message);
          return;
        }
        const act = s.versions.find((v) => v.key === s.activeKey);
        if (s.pending || styleOfTake(act) !== d.style) return;
        waitingRef.current = null;
        setWaiting(null);
        // Let the page show the new take first, then apply levels and play.
        queueMicrotask(() => {
          l.adopt(d);
          if (then === 'play') l.playLine();
          else l.onExit();
        });
      }),
    [ctl]
  );

  const setLevel = (seat: Seat, v: number) => {
    setDraft((d) => (d ? { ...d, levels: { ...d.levels, [seat]: v } } : d));
    if (live) engine.setSeat(seat, { level: v });
  };
  const setKeep = (on: boolean) => {
    setDraft((d) => (d ? { ...d, keepRhythm: on } : d));
    if (live) c.ctl.setKeepRhythm(on);
  };

  const back = () => {
    engine.stop();
    if (c.activeKey !== entryKey.current) {
      const v = c.versions.find((x) => x.key === entryKey.current);
      if (v) c.ctl.switchTo(v, { keepSettings: true });
    }
    onExit();
  };

  // ── Library actions ──
  const fromTake = () => presetFromTake(c.active, engine);
  const copyOf = (p: Preset): Preset => ({ ...p, id: newPresetId(), name: `${p.name} copy`, builtIn: undefined, updatedAt: Date.now() });

  const remove = (p: Preset) => {
    setDeleted({ p, fav: favorites.includes(p.id) });
    presetStore.remove(p.id);
    if (p.id === selectedId) {
      const next = BUILT_INS[0];
      if (next) select(next);
      setDetailsOpen(false);
    }
  };

  const commitRename = () => {
    if (!draft || renaming === null) return;
    const name = renaming.trim();
    if (name && !draft.builtIn) {
      const next = { ...draft, name };
      setDraft(next);
      presetStore.put(next);
    }
    setRenaming(null);
  };

  const details = draft && (
    <PresetDetails
      p={draft}
      title={title}
      live={live}
      seats={seats}
      level={(s) => draft.levels[s] ?? engine.mix.get(s)?.level ?? 0.8}
      seatLabel={(s) => {
        const kind = live ? engine.mix.get(s)?.kind : undefined;
        const sound = kind ? SEAT_SWAPS[s].find((x) => x.kind === kind)?.label : undefined;
        return sound ?? SEAT_NAMES[s];
      }}
      dirty={dirty}
      waiting={waiting}
      progress={c.pending?.progress ?? null}
      error={error}
      renaming={renaming}
      onRenameStart={() => setRenaming(draft.name)}
      onRenameChange={setRenaming}
      onRenameCommit={commitRename}
      onRenameCancel={() => setRenaming(null)}
      onLevel={setLevel}
      onKeep={setKeep}
      onPreview={() => begin('play')}
      onUse={() => begin('use')}
      onUpdate={() => {
        presetStore.put(draft);
      }}
      onSaveCopy={() => setSaving(copyOf(draft))}
      onRevert={() => stored && setDraft(stored)}
    />
  );

  return (
    <div className="no-print flex min-h-0 flex-1 flex-col bg-oat">
      <StudioBanner title="My presets" back={{ label: 'Remix', onClick: back }} />

      <div className={cn('flex min-h-0 flex-1', wide && 'divide-x divide-line')}>
        <section aria-label="Preset library" className="flex min-w-0 flex-1 flex-col gap-3 p-3 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <div role="radiogroup" aria-label="Show" className="-mx-1 flex w-full gap-1.5 overflow-x-auto px-1 sm:mx-0 sm:w-auto sm:px-0">
              {FILTERS.map((f) => {
                const Icon = f.icon;
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={filter === f.id}
                    onClick={() => setFilter(f.id)}
                    className="flex h-11 shrink-0 items-center gap-1.5 rounded-md border border-line bg-snow px-3 text-sm font-semibold text-navy outline-none focus-visible:ring-2 focus-visible:ring-ring aria-checked:border-cta aria-checked:bg-cta aria-checked:text-snow"
                  >
                    <Icon className="size-4" aria-hidden /> {f.label}
                  </button>
                );
              })}
            </div>
            <div className="relative min-w-[10rem] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-muted" aria-hidden />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a preset"
                aria-label="Find a preset"
                className="h-11 bg-snow pl-9"
              />
            </div>
            <Select value={sort} onValueChange={(v) => setSort(v === 'name' ? 'name' : 'recent')}>
              <SelectTrigger aria-label="Sort" className="h-11 w-[8.5rem] bg-snow">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recent">Recent</SelectItem>
                <SelectItem value="name">Name</SelectItem>
              </SelectContent>
            </Select>
            <Button
              className="h-11 gap-1.5 bg-cta text-snow hover:bg-cta-hover"
              onClick={() => setSaving(fromTake() ?? (draft ? copyOf(draft) : null))}
            >
              <Plus className="size-4" aria-hidden /> New preset
            </Button>
          </div>

          {deleted && (
            <div role="status" className="flex items-center justify-between gap-3 rounded-md border border-line bg-snow px-3 py-2 text-sm text-ink">
              Deleted “{deleted.p.name}”.
              <Button
                variant="ghost"
                className="h-9"
                onClick={() => {
                  presetStore.restore(deleted.p, deleted.fav);
                  setDeleted(null);
                }}
              >
                Undo
              </Button>
            </div>
          )}

          {shown.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 py-10 text-center text-ink-muted">
              <p className="font-semibold text-navy">
                {filter === 'mine' ? 'No presets of your own yet' : filter === 'favorites' ? 'No favorites yet' : 'No presets match'}
              </p>
              <p className="max-w-sm text-sm">
                {filter === 'mine'
                  ? 'Remix a song with a style, then choose New preset to keep the sound for other songs.'
                  : filter === 'favorites'
                    ? 'Tap the heart on a cover to keep it here.'
                    : 'Try another word.'}
              </p>
            </div>
          ) : (
            <ul className="grid grid-cols-2 content-start gap-3 overflow-y-auto pb-2 sm:grid-cols-[repeat(auto-fill,minmax(12.5rem,1fr))] sm:gap-4">
              {shown.map((p) => (
                <SleeveCard
                  key={p.id}
                  p={p}
                  selected={p.id === selectedId}
                  favorite={favorites.includes(p.id)}
                  onSelect={() => select(p)}
                  onFavorite={() => presetStore.toggleFavorite(p.id)}
                  onDuplicate={() => setSaving(copyOf(p))}
                  onRename={
                    p.builtIn
                      ? undefined
                      : () => {
                          select(p);
                          setRenaming(p.name);
                        }
                  }
                  onDelete={p.builtIn ? undefined : () => remove(p)}
                />
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-muted">Your presets are kept in this browser.</p>
        </section>

        {wide && <aside className="flex w-[min(40%,26rem)] shrink-0 flex-col overflow-y-auto p-5">{details}</aside>}
      </div>

      {!wide && (
        <Sheet open={detailsOpen} onOpenChange={setDetailsOpen}>
          <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto rounded-t-xl bg-oat p-4">
            <SheetHeader className="sr-only">
              <SheetTitle>{draft?.name ?? 'Preset'}</SheetTitle>
              <SheetDescription>Preset details</SheetDescription>
            </SheetHeader>
            {details}
          </SheetContent>
        </Sheet>
      )}

      <SavePresetSheet
        draft={saving}
        taken={(name, id) => all.find((p) => p.id !== id && fold(p.name) === fold(name)) ?? null}
        onClose={() => setSaving(null)}
        onSave={(p) => {
          presetStore.put(p);
          setSaving(null);
          setFilter((f) => (f === 'builtin' ? 'all' : f));
          setSelectedId(p.id);
          setDraft(p);
        }}
      />
    </div>
  );
}

// ── Library card ──

interface CardProps {
  p: Preset;
  selected: boolean;
  favorite: boolean;
  onSelect: () => void;
  onFavorite: () => void;
  onDuplicate: () => void;
  onRename?: () => void;
  onDelete?: () => void;
}

function SleeveCard({ p, selected, favorite, onSelect, onFavorite, onDuplicate, onRename, onDelete }: CardProps) {
  return (
    <li className="flex min-w-0 flex-col gap-1">
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`${p.name}, ${STYLES[p.style].label}`}
        className={cn(
          'relative aspect-square overflow-hidden rounded-lg border-[3px] bg-snow outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          selected ? 'border-cta' : 'border-transparent hover:border-line'
        )}
      >
        <img src={sleeveSrc(p.art)} alt="" className="size-full object-cover" draggable={false} />
        {selected && (
          <span className="absolute left-2 top-2 grid size-8 place-items-center rounded-full bg-cta text-snow" aria-hidden>
            <Check className="size-5" />
          </span>
        )}
      </button>
      <div className="flex items-center gap-0.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-navy sm:text-base">{p.name}</p>
          <p className="truncate text-xs text-ink-muted">{p.builtIn ? styleName(p) : `Mine · ${styleName(p)}`}</p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 shrink-0"
          aria-pressed={favorite}
          aria-label={favorite ? `Remove ${p.name} from favorites` : `Add ${p.name} to favorites`}
          onClick={onFavorite}
        >
          <Heart className={cn('size-4', favorite && 'fill-cta text-cta')} aria-hidden />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="-mr-2 size-11 shrink-0" aria-label={`More for ${p.name}`}>
              <MoreVertical className="size-4" aria-hidden />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onDuplicate}>
              <Copy className="size-4" aria-hidden /> {p.builtIn ? 'Copy to Mine' : 'Duplicate'}
            </DropdownMenuItem>
            {onRename && (
              <DropdownMenuItem onSelect={onRename}>
                <Pencil className="size-4" aria-hidden /> Rename
              </DropdownMenuItem>
            )}
            {onDelete && (
              <DropdownMenuItem onSelect={onDelete} className="text-destructive">
                <Trash2 className="size-4" aria-hidden /> Delete
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}

// ── Details ──

interface DetailsProps {
  p: Preset;
  title: string;
  live: boolean;
  seats: Seat[];
  level: (s: Seat) => number;
  seatLabel: (s: Seat) => string;
  dirty: boolean;
  waiting: null | 'play' | 'use';
  progress: string | null;
  error: string | null;
  renaming: string | null;
  onRenameStart: () => void;
  onRenameChange: (v: string) => void;
  onRenameCommit: () => void;
  onRenameCancel: () => void;
  onLevel: (s: Seat, v: number) => void;
  onKeep: (on: boolean) => void;
  onPreview: () => void;
  onUse: () => void;
  onUpdate: () => void;
  onSaveCopy: () => void;
  onRevert: () => void;
}

function PresetDetails(d: DetailsProps) {
  const { p } = d;
  const st = STYLES[p.style];
  const busy = d.waiting !== null;
  return (
    <div className="flex flex-col gap-4">
      <div>
        {d.renaming !== null ? (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              d.onRenameCommit();
            }}
          >
            <Input
              autoFocus
              aria-label="Preset name"
              value={d.renaming}
              maxLength={60}
              onChange={(e) => d.onRenameChange(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && d.onRenameCancel()}
              className="h-11 bg-snow text-lg font-bold"
            />
            <Button type="submit" className="h-11">
              Done
            </Button>
          </form>
        ) : (
          <div className="flex items-center gap-1">
            <h2 className="min-w-0 truncate text-2xl font-bold text-navy sm:text-3xl">{p.name}</h2>
            {!p.builtIn && (
              <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label={`Rename ${p.name}`} onClick={d.onRenameStart}>
                <Pencil className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        )}
        <p className="text-sm text-ink-muted">
          {styleName(p)} · {st.detail} · {p.builtIn ? 'Built-in' : 'Mine'}
        </p>
      </div>

      <div className="flex flex-col gap-3">
        {d.seats.length === 0 ? (
          <p className="rounded-md border border-dashed border-line bg-snow/60 p-3 text-sm text-ink-muted">
            Preview to set the band’s parts for this song.
          </p>
        ) : (
          d.seats.map((s) => {
            const v = d.level(s);
            return (
              <div key={s} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2.75rem] items-center gap-3">
                <Label htmlFor={`lvl-${s}`} className="truncate text-sm font-semibold text-navy">
                  {d.seatLabel(s)}
                </Label>
                <Slider
                  id={`lvl-${s}`}
                  min={0}
                  max={1}
                  step={0.05}
                  value={[v]}
                  disabled={!d.live}
                  aria-label={`${d.seatLabel(s)} level`}
                  onValueChange={([x]) => d.onLevel(s, x ?? v)}
                />
                <span className="text-right text-sm tabular-nums text-ink-muted">{pct(v)}</span>
              </div>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-y border-line py-3">
        <Label htmlFor="keep-rhythm" className="flex items-center gap-2 text-sm font-semibold text-navy">
          <Waves className="size-4" aria-hidden /> Keep my singing rhythm
        </Label>
        <Switch id="keep-rhythm" checked={p.keepRhythm} onCheckedChange={d.onKeep} />
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-lg font-bold text-navy">Try on {d.title}</h3>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-12 gap-2 bg-snow text-base" disabled={busy} onClick={d.onPreview}>
            {d.waiting === 'play' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Play className="size-4 fill-cta text-cta" aria-hidden />}
            Preview
          </Button>
          <Button className="h-12 bg-cta text-base text-snow hover:bg-cta-hover" disabled={busy} onClick={d.onUse}>
            {d.waiting === 'use' && <Loader2 className="size-4 animate-spin" aria-hidden />} Use preset
          </Button>
        </div>
        <p className="min-h-5 text-sm text-ink-muted" aria-live="polite">
          {d.error ? (
            <span className="text-destructive">{d.error}</span>
          ) : busy ? (
            `${d.progress ?? 'Arranging'} for ${d.title}…`
          ) : d.live ? (
            'On the stage now. Your words and melody stay the same.'
          ) : (
            'Choosing a cover never changes the song. Preview arranges it once.'
          )}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        {d.dirty && (
          <span className="text-sm font-medium text-gold-dark" role="status">
            Unsaved changes
          </span>
        )}
        {d.dirty && !p.builtIn && (
          <Button variant="link" className="h-11 text-navy" onClick={d.onUpdate}>
            Update preset
          </Button>
        )}
        <Button variant="link" className="h-11 text-navy underline" onClick={d.onSaveCopy}>
          Save as copy
        </Button>
        {d.dirty && (
          <Button variant="link" className="h-11 text-ink-muted" onClick={d.onRevert}>
            Revert
          </Button>
        )}
      </div>
    </div>
  );
}

// ── Save preset sheet ──

interface SaveProps {
  draft: Preset | null;
  taken: (name: string, id: string) => Preset | null;
  onClose: () => void;
  onSave: (p: Preset) => void;
}

function SavePresetSheet({ draft, taken, onClose, onSave }: SaveProps) {
  const [name, setName] = useState('');
  const [art, setArt] = useState<string>('star');
  const [confirm, setConfirm] = useState(false);
  const [seed, setSeed] = useState<string | null>(null);
  if (draft && seed !== draft.id) {
    setSeed(draft.id);
    setName(draft.name);
    setArt(draft.art);
    setConfirm(false);
  }
  if (!draft) return null;
  const clash = taken(name.trim(), draft.id);
  const st = STYLES[draft.style];
  const levels = SEAT_LIST.flatMap((s) => {
    const v = draft.levels[s];
    return v === undefined ? [] : [{ s, v }];
  });
  const save = () => {
    const n = name.trim();
    if (!n) return;
    if (clash && !confirm) return setConfirm(true);
    if (clash?.builtIn) return;
    onSave({ ...draft, id: clash && !clash.builtIn ? clash.id : draft.id, name: n, art });
  };
  return (
    <Sheet open onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-4 overflow-y-auto bg-oat p-5 sm:max-w-md">
        <SheetHeader className="p-0">
          <SheetTitle className="text-xl text-navy">Save preset</SheetTitle>
          <SheetDescription>Keep this sound to try on other songs.</SheetDescription>
        </SheetHeader>
        <form
          id="save-preset"
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="preset-name">Name</Label>
            <Input
              id="preset-name"
              value={name}
              maxLength={60}
              onChange={(e) => {
                setName(e.target.value);
                setConfirm(false);
              }}
              className="h-11 bg-snow"
            />
            {clash && (
              <p className="text-sm text-gold-dark" role="status">
                {clash.builtIn ? 'A built-in preset has this name. Pick another.' : `You already have “${clash.name}”. Saving replaces it.`}
              </p>
            )}
          </div>
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-sm font-medium">Cover</legend>
            <div role="radiogroup" aria-label="Cover" className="grid grid-cols-5 gap-2">
              {SLEEVES.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={art === s}
                  aria-label={s.replace(/-/g, ' ')}
                  onClick={() => setArt(s)}
                  className={cn(
                    'aspect-square min-h-11 overflow-hidden rounded-md border-[3px] outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    art === s ? 'border-cta' : 'border-transparent'
                  )}
                >
                  <img src={sleeveSrc(s)} alt="" className="size-full object-cover" draggable={false} />
                </button>
              ))}
            </div>
          </fieldset>
          <div className="rounded-md border border-line bg-snow p-3 text-sm">
            <p className="font-semibold text-navy">Carries over</p>
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink">
              <li>
                {st.label} style · {st.detail}
              </li>
              {levels.length > 0 && <li>{levels.map(({ s, v }) => `${SEAT_NAMES[s]} ${pct(v)}`).join(', ')}</li>}
              <li>Keep my singing rhythm: {draft.keepRhythm ? 'on' : 'off'}</li>
            </ul>
            <p className="mt-2 text-ink-muted">Each song keeps its own words, melody, chords and key.</p>
          </div>
        </form>
        <SheetFooter className="mt-auto flex-row justify-end gap-2 p-0">
          <Button variant="outline" className="h-11" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="save-preset"
            className="h-11 bg-cta text-snow hover:bg-cta-hover"
            disabled={!name.trim() || !!clash?.builtIn}
          >
            {clash && confirm ? 'Replace' : 'Save preset'}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
