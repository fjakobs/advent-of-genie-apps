import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Check, Copy, Loader2, Pencil, RotateCcw, Send, Trash2, Undo2, X } from 'lucide-react';
import { Alert, AlertDescription, Button, Input, Toggle } from '@databricks/appkit-ui/react';
import { cn } from '@/lib/utils';
import { STYLE_IDS, STYLES } from '../../../../shared/compose/styles';
import type { ComposeApi, ComposeVersion } from './useCompose';

const STYLE_META: Record<(typeof STYLE_IDS)[number], string> = {
  reggae: '4/4 · 82 bpm · one-drop',
  samba: '2/4 · 104 bpm · surdo & shaker',
  waltz: '3/4 · 144 bpm · strings answer',
};

export function ComposePanel({ c, onClose }: { c: ComposeApi; onClose: () => void }) {
  const [text, setText] = useState('');
  const [naming, setNaming] = useState<null | 'save' | 'rename'>(null);
  const [name, setName] = useState('');
  const listRef = useRef<HTMLOListElement>(null);
  const active = c.active;
  const busy = !!c.pending;

  useEffect(() => {
    listRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest' });
  }, [c.messages.length]);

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

  return (
    <section aria-label="Compose" className="no-print flex flex-col gap-4 rounded-[24px] border border-line bg-snow p-4 sm:p-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-extrabold leading-tight text-navy">Compose</h2>
          <p className="mt-0.5 text-sm text-ink-muted">Restyle the band. Your melody and words stay.</p>
        </div>
        <Button variant="ghost" size="icon" className="size-9 shrink-0" aria-label="Close Compose" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </header>

      {/* Versions */}
      <div>
        <div className="mb-2 flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wide text-ink-muted">Versions</h3>
          {c.loadingSaved && <span className="text-xs text-ink-muted">Opening saved versions…</span>}
        </div>
        <div role="radiogroup" aria-label="Version on the stage" className="flex flex-wrap gap-1.5">
          {c.versions.map((v) => (
            <VersionChip key={v.key} v={v} active={v.key === c.activeKey} onPick={() => c.ctl.switchTo(v, { keepSettings: true })} />
          ))}
        </div>
      </div>

      {active && (
        <div className="flex flex-col gap-3 rounded-2xl bg-oat/60 p-3">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="font-bold text-navy">{active.name}</span>
            <span className="font-mono text-xs tabular-nums text-ink-muted">
              {active.plan
                ? `${active.plan.meter.beats}/${active.plan.meter.beatType} · ${Math.round(active.plan.qpm)} bpm`
                : `${active.song.timeline.beatsPerBar} beats · ${Math.round(active.song.timeline.tempo[0]?.qpm ?? 0)} bpm`}
            </span>
            <span className={cn('text-xs', active.savedId ? 'text-evergreen-dark' : 'text-ink-muted')}>
              {active.key === 'original' ? 'as written' : active.savedId ? 'Saved' : 'Not saved yet'}
            </span>
          </div>
          {active.plan && <p className="line-clamp-3 text-sm text-ink">{active.plan.summary}</p>}
          {active.olderScore && <p className="text-xs text-ink-muted">Made for an earlier version of this score; it plays that version.</p>}
          {active.drift && <p className="text-xs text-ink-muted">Replayed with small timing differences from when it was saved.</p>}

          {naming ? (
            <form
              className="flex gap-2"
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
                className="h-9 bg-snow"
              />
              <Button type="submit" size="sm" className="h-9 bg-cta text-snow hover:bg-cta-hover">
                <Check className="size-4" /> {naming === 'save' ? 'Save' : 'Rename'}
              </Button>
            </form>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {!active.savedId && (
                <Button
                  size="sm"
                  className="h-9 bg-cta text-snow hover:bg-cta-hover"
                  disabled={c.saving}
                  onClick={() => {
                    setName(active.key === 'original' ? 'My mix' : active.name);
                    setNaming('save');
                  }}
                >
                  {c.saving ? 'Saving…' : 'Save version'}
                </Button>
              )}
              {active.key !== 'original' && (
                <Button variant="outline" size="sm" className="h-9" onClick={c.compare ? c.ctl.stopCompare : c.ctl.startCompare}>
                  <ArrowLeftRight className="size-4" /> {c.compare ? 'Stop comparing' : 'Compare with original'}
                </Button>
              )}
              {active.key !== 'original' && (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9"
                    onClick={() => {
                      setName(active.name);
                      setNaming('rename');
                    }}
                  >
                    <Pencil className="size-4" /> Rename
                  </Button>
                  <Button variant="ghost" size="sm" className="h-9" onClick={() => void c.ctl.duplicate(active)}>
                    <Copy className="size-4" /> Duplicate
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-9 text-ink-muted hover:text-lava"
                    onClick={() => {
                      if (window.confirm(`Delete “${active.name}”? This can’t be undone.`)) void c.ctl.remove(active);
                    }}
                  >
                    <Trash2 className="size-4" /> Delete
                  </Button>
                </>
              )}
            </div>
          )}

          {c.compare && (
            <p className="text-sm font-semibold text-evergreen-dark" aria-live="polite">
              Now playing: {c.compare.showing}
            </p>
          )}

          {active.plan && (
            <Toggle
              pressed={active.settings.keepSingingRhythm}
              onPressedChange={c.ctl.setKeepRhythm}
              variant="outline"
              size="sm"
              className="h-9 self-start rounded-full px-3 data-[state=on]:border-evergreen data-[state=on]:bg-evergreen-soft data-[state=on]:text-evergreen-dark"
            >
              Keep my singing rhythm
            </Toggle>
          )}
        </div>
      )}

      {/* Suggestions */}
      <div>
        <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-ink-muted">Try a style</h3>
        <div className="grid gap-1.5">
          {STYLE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              disabled={busy}
              onClick={() => c.ctl.style(id)}
              className="flex items-baseline justify-between gap-3 rounded-xl border border-line bg-snow px-3 py-2.5 text-left transition-colors hover:border-evergreen hover:bg-evergreen-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evergreen disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="font-bold text-navy">{STYLES[id].label}</span>
              <span className="font-mono text-xs text-ink-muted">{STYLE_META[id]}</span>
            </button>
          ))}
        </div>
      </div>

      {c.pending && (
        <div className="flex items-center gap-2 rounded-xl bg-evergreen-soft px-3 py-2.5 text-sm text-evergreen-dark" role="status">
          <Loader2 className="size-4 shrink-0 motion-safe:animate-spin" aria-hidden />
          <span>
            <span className="font-semibold">{c.pending.progress}</span>
            {c.pending.kind === 'style' && <span className="block text-xs">The band keeps playing your current version meanwhile.</span>}
          </span>
        </div>
      )}

      {c.failure && (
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
              <Button size="sm" variant="outline" className="h-8 bg-snow" onClick={c.failure.retry}>
                <RotateCcw className="size-4" /> Retry
              </Button>
              <Button size="sm" variant="ghost" className="h-8" onClick={c.ctl.dismissFailure}>
                Dismiss
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      )}

      {c.notice && (
        <p className="text-sm text-ink-muted" aria-live="polite">
          {c.notice}
        </p>
      )}

      {/* Conversation */}
      {c.messages.length > 0 && (
        <ol ref={listRef} className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-1" aria-label="Conversation" aria-live="polite">
          {c.messages.map((m) => (
            <li key={m.id} className={cn('flex flex-col gap-1', m.role === 'user' ? 'items-end' : 'items-start')}>
              <p
                className={cn(
                  'max-w-[90%] rounded-2xl px-3 py-2 text-sm',
                  m.role === 'user' ? 'bg-navy text-snow' : 'bg-oat text-ink'
                )}
              >
                {m.text}
              </p>
              {m.options && (
                <span className="flex flex-wrap gap-1">
                  {m.options.map((o) => (
                    <Button key={o} size="sm" variant="outline" className="h-7 rounded-full text-xs" disabled={busy} onClick={() => c.ctl.send(o)}>
                      {o}
                    </Button>
                  ))}
                </span>
              )}
              {m.undo && c.canUndo && (
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={c.ctl.undo}>
                  <Undo2 className="size-3.5" /> Undo
                </Button>
              )}
            </li>
          ))}
        </ol>
      )}

      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <Input
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          placeholder="“Make it calmer”, “drop the drums”…"
          aria-label="Ask for a change"
          className="h-10 bg-snow"
        />
        <Button type="submit" size="icon" className="size-10 shrink-0 bg-cta text-snow hover:bg-cta-hover" disabled={busy || !text.trim()} aria-label="Send">
          <Send className="size-4" />
        </Button>
      </form>
    </section>
  );
}

function VersionChip({ v, active, onPick }: { v: ComposeVersion; active: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onPick}
      className={cn(
        'max-w-full truncate rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-evergreen',
        active ? 'border-navy bg-navy text-snow' : 'border-line bg-snow text-navy hover:border-navy'
      )}
    >
      {v.name}
      {!v.savedId && v.key !== 'original' && <span className={cn('ml-1 font-normal', active ? 'text-snow' : 'text-ink-muted')}>· new</span>}
    </button>
  );
}
