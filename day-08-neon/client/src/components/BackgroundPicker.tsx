import { useState } from 'react';
import { Button, Spinner } from '@databricks/appkit-ui/react';
import { Check, Palette, Wand2 } from 'lucide-react';
import { api, attempt, BACKGROUNDS, backgroundLabel } from '../lib/api';
import { useStore } from '../lib/store-context';
import { cn } from '../lib/utils';
import { StatusLine } from './bits';

/** Picks the studio background used when photos are cleaned up, and can re-apply it to existing photos. */
export function BackgroundPicker({ target, compact }: { target: 'items' | 'photos' | 'all'; compact?: boolean }) {
  const { profile, setProfile, refresh } = useStore();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ msg: string; tone: 'muted' | 'error' | 'success' } | null>(null);
  const current = profile.background;
  const isCustom = current.startsWith('#');

  async function choose(bg: string) {
    if (bg === current) return;
    setStatus(null);
    const r = await attempt(api.updateSettings({ background: bg }));
    if (!r.ok) {
      setStatus({ msg: r.error, tone: 'error' });
      return;
    }
    setProfile(r.value);
  }

  async function applyAll() {
    setBusy(true);
    setStatus(null);
    const r = await attempt(api.restyleAll(target));
    setBusy(false);
    if (!r.ok) {
      setStatus({ msg: r.error, tone: 'error' });
      return;
    }
    await refresh(['items', 'profile']);
    setStatus({
      msg: r.value.queued ? `Restyling ${r.value.queued} photo${r.value.queued === 1 ? '' : 's'} — they update as they finish.` : 'Everything already uses this background.',
      tone: 'success',
    });
  }

  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Background <span className="font-semibold text-foreground">· {backgroundLabel(current)}</span>
        </p>
      </div>
      <div role="radiogroup" aria-label="Photo background" className={cn('mt-2 flex flex-wrap', compact ? 'gap-1.5' : 'gap-2')}>
        {BACKGROUNDS.map((b) => {
          const active = current === b.key;
          return (
            <button
              key={b.key}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={b.label}
              title={b.label}
              onClick={() => void choose(b.key)}
              className={cn(
                'relative grid size-10 place-items-center border transition-shadow',
                `swatch-${b.key}`,
                active ? 'border-foreground ring-2 ring-foreground ring-offset-2 ring-offset-background' : 'border-border hover:border-input',
              )}
            >
              {active && <Check className="size-4 text-foreground mix-blend-difference" aria-hidden="true" />}
            </button>
          );
        })}
        <label
          title="Custom color"
          className={cn(
            'relative grid size-10 cursor-pointer place-items-center border bg-card focus-within:ring-2 focus-within:ring-ring',
            isCustom ? 'border-foreground ring-2 ring-foreground ring-offset-2 ring-offset-background' : 'border-border hover:border-input',
          )}
          style={isCustom ? { background: current } : undefined}
        >
          <Palette className="size-4" aria-hidden="true" />
          <span className="sr-only">Custom color</span>
          <input
            type="color"
            className="absolute inset-0 cursor-pointer opacity-0"
            value={isCustom ? current : '#ffffff'}
            onChange={(e) => void choose(e.target.value.toUpperCase())}
          />
        </label>
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        {current === 'original' ? 'New photos are kept exactly as uploaded.' : 'New photos are cleaned up automatically on this background.'}
      </p>
      <Button variant="outline" className="mt-3 h-10" disabled={busy} onClick={() => void applyAll()}>
        {busy ? <Spinner /> : <Wand2 className="size-4" />}
        Apply to existing photos
      </Button>
      <StatusLine message={status?.msg ?? null} tone={status?.tone} />
    </div>
  );
}
