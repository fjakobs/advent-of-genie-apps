import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Loader2,
  MoreHorizontal,
  Pencil,
  Play,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Library,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  Alert,
  AlertDescription,
  Button,
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
} from '@databricks/appkit-ui/react';
import { cn } from '@/lib/utils';
import { STYLES, type StyleId } from '../../../../shared/compose/styles';
import type { ComposeApi } from './useCompose';
import { styleOfTake } from './presets';

/** Illustrated shortcuts; the brief's four first, calypso scrolls in after them. */
const TILES: Record<StyleId, { label: string; art: string }> = {
  kpop: { label: 'K-Pop', art: '/art/styles/k-pop.webp' },
  reggae: { label: 'Reggae', art: '/art/styles/reggae.webp' },
  samba: { label: 'Samba', art: '/art/styles/samba.webp' },
  waltz: { label: 'Waltz', art: '/art/styles/waltz.webp' },
  calypso: { label: 'Calypso', art: '/art/covers/steel-and-snow.webp' },
  jazz: { label: 'Jazz', art: '/art/covers/midnight-jazz.webp' },
  chip: { label: '8-bit', art: '/art/covers/pixel-christmas.webp' },
  cathedral: { label: 'Cathedral', art: '/art/covers/chapel.webp' },
  brass: { label: 'Brass', art: '/art/covers/bells.webp' },
  harp: { label: 'Harp', art: '/art/covers/star.webp' },
  fireside: { label: 'Folk', art: '/art/covers/tree.webp' },
  shanty: { label: 'Shanty', art: '/art/covers/ships.webp' },
  pizzicato: { label: 'Pizzicato', art: '/art/covers/sugar-plum.webp' },
  candlelight: { label: 'Choir', art: '/art/covers/candlelight.webp' },
  lounge: { label: 'Bossa', art: '/art/covers/velvet-lounge.webp' },
};
const TILE_ORDER: StyleId[] = ['kpop', 'reggae', 'samba', 'waltz', 'calypso', 'jazz', 'chip', 'cathedral', 'brass', 'harp', 'fireside', 'shanty', 'pizzicato', 'candlelight', 'lounge'];

interface Props {
  c: ComposeApi;
  onClose: () => void;
  /** Play the current line in the take on the stage. */
  onHear?: () => void;
  /** e.g. "Hear line 3". */
  hearLabel?: string;
  /** Open Compare takes. */
  onCompare?: () => void;
  /** Open My presets. */
  onPresets?: () => void;
  /** Open My presets straight into saving this take as a preset. */
  onSavePreset?: () => void;
}

export function ComposePanel({ c, onClose, onHear, hearLabel = 'Hear it', onCompare, onPresets, onSavePreset }: Props) {
  const [text, setText] = useState('');
  const [naming, setNaming] = useState<null | 'save' | 'rename'>(null);
  const [name, setName] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  const active = c.active;
  const busy = !!c.pending;

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [c.messages.length, c.pending, c.failure, active?.key, active?.plan?.summary, c.canUndo]);

  const submit = () => {
    if (!text.trim() || busy) return;
    c.ctl.send(text);
    setText('');
  };

  const confirmName = () => {
    const n = name.trim();
    if (!n || !active) return setNaming(null);
    if (naming === 'save') void c.ctl.save(n);
    else void c.ctl.rename(active, n);
    setNaming(null);
  };

  const startSave = () => {
    if (!active) return;
    setName(active.key === 'original' ? 'My mix' : active.name);
    setNaming('save');
  };

  return (
    <section aria-label="Remix" className="no-print flex h-full min-h-0 flex-col gap-3">
      <header className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-bold text-navy">
          <Sparkles className="size-5 text-cta" aria-hidden /> Remix
        </h2>
        <div className="flex items-center gap-1">
          {onPresets && (
            <Button variant="outline" className="h-11 gap-1.5 bg-snow px-3" onClick={onPresets}>
              <Library className="size-4" aria-hidden /> Presets
            </Button>
          )}
          <Button variant="ghost" size="icon" className="size-11 shrink-0" aria-label="Close Remix" onClick={onClose}>
            <X className="size-5" aria-hidden />
          </Button>
        </div>
      </header>

      {/* Style shortcuts */}
      <div role="group" aria-label="Try a style" className="-mx-1 flex shrink-0 snap-x gap-2 overflow-x-auto px-1 pb-1">
        {TILE_ORDER.map((id) => {
          const on = active?.name === STYLES[id].label;
          return (
            <button
              key={id}
              type="button"
              disabled={busy}
              aria-pressed={on}
              onClick={() => c.ctl.style(id)}
              title={STYLES[id].label}
              className={cn(
                'flex w-[5.5rem] shrink-0 snap-start flex-col overflow-hidden rounded-lg border-2 bg-snow text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60',
                on ? 'border-cta' : 'border-line hover:border-navy'
              )}
            >
              <img src={TILES[id].art} alt="" className="aspect-[2/1] w-full object-cover" draggable={false} />
              <span className="px-2 py-1 text-center text-sm font-semibold text-navy">{TILES[id].label}</span>
            </button>
          );
        })}
      </div>

      {/* Conversation: older ideas scroll, the latest stays in view. */}
      <ol
        ref={listRef}
        aria-label="Conversation"
        aria-live="polite"
        className="flex min-h-[7.5rem] flex-1 flex-col gap-2.5 overflow-y-auto pr-1"
      >
        {c.messages.length === 0 && !busy && !active?.plan && (
          <li className="my-auto text-center text-sm text-ink-muted">
            Pick a style or ask for a change. Your melody and words stay the same.
          </li>
        )}
        {c.messages.map((m) => (
          <li key={m.id} className={cn('flex flex-col gap-1.5', m.role === 'user' ? 'items-end' : 'items-start')}>
            <p
              className={cn(
                'max-w-[88%] rounded-lg px-3 py-2 text-sm',
                m.role === 'user' ? 'bg-cta text-snow' : 'border border-line bg-snow text-ink'
              )}
            >
              {m.text}
            </p>
            {m.options && (
              <span className="flex flex-wrap gap-1.5">
                {m.options.map((o) => (
                  <Button key={o} size="sm" variant="outline" className="h-9 rounded-full text-xs" disabled={busy} onClick={() => c.ctl.send(o)}>
                    {o}
                  </Button>
                ))}
              </span>
            )}
          </li>
        ))}
        {active?.plan && (
          <li className="flex flex-col items-start gap-1.5">
            <p className="max-w-[88%] rounded-lg border border-line bg-snow px-3 py-2 text-sm text-ink">
              <span className="font-semibold text-navy">{active.name}: </span>
              {active.plan.summary}
            </p>
            <span className="flex flex-wrap gap-1.5">
              {onHear && (
                <Button size="sm" variant="outline" className="h-9 gap-1.5" onClick={onHear}>
                  <Play className="size-3.5 fill-cta text-cta" aria-hidden /> {hearLabel}
                </Button>
              )}
              <Button size="sm" variant="outline" className="h-9 gap-1.5" onClick={onCompare ?? (c.compare ? c.ctl.stopCompare : c.ctl.startCompare)}>
                <ArrowLeftRight className="size-3.5" aria-hidden /> {c.compare ? 'Stop comparing' : 'Compare'}
              </Button>
              {c.canUndo && (
                <Button size="sm" variant="ghost" className="h-9 gap-1.5" onClick={c.ctl.undo}>
                  <Undo2 className="size-3.5" aria-hidden /> Undo
                </Button>
              )}
            </span>
          </li>
        )}
        {c.pending && (
          <li className="flex items-center gap-2 self-start rounded-lg bg-evergreen-soft px-3 py-2 text-sm text-evergreen-dark" role="status">
            <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />
            <span>
              <span className="font-semibold">{c.pending.progress}</span>
              <span className="block text-xs">The band keeps playing the current take meanwhile.</span>
            </span>
          </li>
        )}
        {c.failure && (
          <li>
            <Alert className="border-line bg-gold-soft">
              <AlertDescription className="flex flex-col gap-2 text-ink">
                <span>{c.failure.message}</span>
                {c.failure.details.length > 0 && (
                  <details className="text-xs text-ink-muted">
                    <summary className="cursor-pointer">What didn’t fit</summary>
                    <ul className="mt-1 list-disc pl-4">
                      {c.failure.details.slice(0, 6).map((d) => (
                        <li key={d}>{d}</li>
                      ))}
                    </ul>
                  </details>
                )}
                <span className="flex gap-2">
                  <Button size="sm" variant="outline" className="h-9 gap-1.5 bg-snow" onClick={c.failure.retry}>
                    <RotateCcw className="size-4" aria-hidden /> Retry
                  </Button>
                  <Button size="sm" variant="ghost" className="h-9" onClick={c.ctl.dismissFailure}>
                    Dismiss
                  </Button>
                </span>
              </AlertDescription>
            </Alert>
          </li>
        )}
        {c.notice && <li className="text-sm text-ink-muted">{c.notice}</li>}
      </ol>

      {/* Current take */}
      {active && (
        <div className="flex shrink-0 items-center gap-2 border-t border-line pt-2.5">
          {naming ? (
            <form
              className="flex flex-1 gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                confirmName();
              }}
            >
              <Input
                autoFocus
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setNaming(null)}
                aria-label={naming === 'save' ? 'Name for this version' : 'New name'}
                className="h-11 bg-snow"
              />
              <Button type="submit" className="h-11 gap-1.5 bg-cta text-snow hover:bg-cta-hover">
                <Check className="size-4" aria-hidden /> {naming === 'save' ? 'Save' : 'Rename'}
              </Button>
            </form>
          ) : (
            <>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-navy">
                  <span className="sr-only">Current take: </span>
                  {active.name}
                </p>
                <p className="truncate text-xs tabular-nums text-ink-muted">
                  {active.plan
                    ? `${active.plan.meter.beats}/${active.plan.meter.beatType} · ${Math.round(active.plan.qpm)} bpm`
                    : `${active.song.timeline.beatsPerBar} beats · ${Math.round(active.song.timeline.tempo[0]?.qpm ?? 0)} bpm`}
                  {' · '}
                  {active.key === 'original' ? 'as written' : active.savedId ? 'saved' : 'not saved yet'}
                  {c.compare && ` · now playing ${c.compare.showing}`}
                </p>
              </div>
              {!active.savedId && active.key !== 'original' && (
                <Button variant="outline" className="h-11 gap-1.5" disabled={c.saving} onClick={startSave}>
                  <Save className="size-4" aria-hidden /> {c.saving ? 'Saving…' : 'Save'}
                </Button>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-11" aria-label="Take options">
                    <MoreHorizontal className="size-5" aria-hidden />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {!active.savedId && (
                    <DropdownMenuItem onSelect={startSave} disabled={c.saving}>
                      <Save className="size-4" aria-hidden /> Save version
                    </DropdownMenuItem>
                  )}
                  {active.key !== 'original' && (
                    <>
                      <DropdownMenuItem onSelect={onCompare ?? (c.compare ? c.ctl.stopCompare : c.ctl.startCompare)}>
                        <ArrowLeftRight className="size-4" aria-hidden /> Compare takes
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => {
                          setName(active.name);
                          setNaming('rename');
                        }}
                      >
                        <Pencil className="size-4" aria-hidden /> Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void c.ctl.duplicate(active)}>
                        <Copy className="size-4" aria-hidden /> Duplicate
                      </DropdownMenuItem>
                      {onSavePreset && styleOfTake(active) && (
                        <DropdownMenuItem onSelect={onSavePreset}>
                          <Library className="size-4" aria-hidden /> Save as preset
                        </DropdownMenuItem>
                      )}
                    </>
                  )}
                  {active.plan && (
                    <DropdownMenuCheckboxItem
                      checked={active.settings.keepSingingRhythm}
                      onCheckedChange={(v) => c.ctl.setKeepRhythm(v === true)}
                    >
                      Keep my singing rhythm
                    </DropdownMenuCheckboxItem>
                  )}
                  {active.key !== 'original' && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        className="text-destructive"
                        onSelect={() => {
                          if (window.confirm(`Delete “${active.name}”? This can’t be undone.`)) void c.ctl.remove(active);
                        }}
                      >
                        <Trash2 className="size-4" aria-hidden /> Delete
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          )}
        </div>
      )}
      {(active?.olderScore || active?.drift) && (
        <p className="shrink-0 text-xs text-ink-muted">
          {active.olderScore
            ? 'Made for an earlier version of this score; it plays that version.'
            : 'Replayed with small timing differences from when it was saved.'}
        </p>
      )}

      <form
        className="flex shrink-0 gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Input
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          placeholder="Try another idea…"
          aria-label="Ask for a change"
          className="h-11 bg-snow"
        />
        <Button type="submit" size="icon" className="size-11 shrink-0 bg-cta text-snow hover:bg-cta-hover" disabled={busy || !text.trim()} aria-label="Send">
          <Send className="size-4" aria-hidden />
        </Button>
      </form>
    </section>
  );
}
