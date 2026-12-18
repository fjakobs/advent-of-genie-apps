import { Badge, Button, Slider, Tabs, TabsContent, TabsList, TabsTrigger } from '@databricks/appkit-ui/react';
import { Clock, Eye, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import { useReducer, useState } from 'react';
import type { Director, DirectorState } from '../cinematic/director';
import { clearBrowserSettings, saveSettings } from '../editor/settings-store';
import { WORLD_LABELS, WORLD_RING, type WorldId, type WorldParams } from '../engine/types';
import { formatPercent, formatSeconds } from '../lib/format';

interface EditorPanelProps {
  director: Director;
  state: DirectorState;
  onClose: () => void;
}

const PARAMS: { key: keyof WorldParams; label: string; max: number }[] = [
  { key: 'fog', label: 'Fog', max: 3 },
  { key: 'sun', label: 'Moon & sun light', max: 3 },
  { key: 'ambient', label: 'Sky light', max: 3 },
  { key: 'local', label: 'Lamps & fires', max: 3 },
  { key: 'particles', label: 'Snow & sparkles', max: 1 },
];

const SHORT: Record<WorldId, string> = { alpine: 'Village', frozen: 'Kingdom', workshop: 'Workshop' };

export function EditorPanel({ director, state, onClose }: EditorPanelProps) {
  const [, refresh] = useReducer((n: number) => n + 1, 0);
  const [world, setWorld] = useState<WorldId>(state.world);
  const [status, setStatus] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const free = state.mode === 'free';
  const keys = director.track.keys;

  const act = (fn: () => void): void => {
    fn();
    setStatus(null);
    refresh();
  };

  const save = async (): Promise<void> => {
    setSaving(true);
    const where = await saveSettings(director.settings());
    setSaving(false);
    setStatus(where === 'app' ? 'Saved for everyone who opens the app.' : "Saved in this browser only. The app couldn't be reached.");
  };

  const reset = (): void => {
    director.resetToDefault();
    clearBrowserSettings();
    setStatus('Back to the original flight. Save to keep it.');
    refresh();
  };

  const params = director.params[world];

  return (
    <aside className="glass-panel absolute inset-y-0 right-0 z-30 flex w-full max-w-sm flex-col shadow-2xl sm:inset-y-4 sm:right-4 sm:rounded-2xl" aria-label="Flight editor">
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div>
          <h2 className="text-base font-semibold">Edit the flight</h2>
          <p className="text-xs text-muted-foreground">Shape the camera path and the look of each world.</p>
        </div>
        <Button size="icon" variant="ghost" aria-label="Close editor" onClick={onClose}>
          <X />
        </Button>
      </div>

      <Tabs defaultValue="path" className="flex min-h-0 flex-1 flex-col">
        <TabsList className="mx-4 mt-3">
          <TabsTrigger value="path">Camera path</TabsTrigger>
          <TabsTrigger value="look">World look</TabsTrigger>
        </TabsList>

        <TabsContent value="path" className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-3">
          <div className="rounded-xl border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-medium">{free ? 'Flying freely' : 'Following the path'}</span>
              <Button size="sm" variant={free ? 'secondary' : 'default'} onClick={() => act(() => director.setMode(free ? 'cinematic' : 'free'))}>
                {free ? 'Back to path' : 'Fly freely'}
              </Button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
              {free
                ? 'Drag to look around. W A S D to move, Q and E for down and up, Shift to go faster. Fly into a globe to enter its world, or out past the sky to leave it.'
                : 'Fly freely to place the camera, then add a key at the playhead. The gold line shows the path.'}
            </p>
            <Button className="mt-3 w-full" size="sm" disabled={!free} onClick={() => act(() => director.addKeyHere())}>
              <Plus /> Add key at {formatSeconds(state.time)}
            </Button>
          </div>

          <div className="flex items-baseline justify-between">
            <h3 className="text-sm font-medium">Keys</h3>
            <span className="text-xs text-muted-foreground">{keys.length} on the path</span>
          </div>
          <ol className="-mx-1 min-h-0 flex-1 space-y-1 overflow-y-auto px-1">
            {keys.map((k, i) => (
              <li
                key={`${i}-${k.time}`}
                className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${i === state.activeKey ? 'bg-secondary' : ''}`}
              >
                <span className="w-14 tabular-nums text-right">{formatSeconds(k.time)}</span>
                <Badge variant="outline" className="shrink-0">
                  {SHORT[k.world]}
                </Badge>
                <span className="ml-auto flex shrink-0">
                  <Button size="icon-sm" variant="ghost" aria-label={`View key at ${formatSeconds(k.time)}`} onClick={() => act(() => director.viewKey(i))}>
                    <Eye />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Move key to ${formatSeconds(state.time)}`} title="Move to playhead" onClick={() => act(() => director.setKeyTime(i, state.time))}>
                    <Clock />
                  </Button>
                  <Button size="icon-sm" variant="ghost" aria-label={`Delete key at ${formatSeconds(k.time)}`} disabled={keys.length <= 2} onClick={() => act(() => director.removeKey(i))}>
                    <Trash2 />
                  </Button>
                </span>
              </li>
            ))}
          </ol>
        </TabsContent>

        <TabsContent value="look" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-3">
          <div className="grid grid-cols-3 gap-1 rounded-lg border border-border p-1" role="group" aria-label="World">
            {WORLD_RING.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={world === id}
                onClick={() => setWorld(id)}
                className={`rounded-md px-2 py-1.5 text-xs transition-colors ${world === id ? 'bg-secondary text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
              >
                {SHORT[id]}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{WORLD_LABELS[world]}</p>
          {PARAMS.map((p) => (
            <div key={p.key} className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>{p.label}</span>
                <span className="tabular-nums text-muted-foreground">{formatPercent(params[p.key])}</span>
              </div>
              <Slider
                aria-label={`${p.label}, ${WORLD_LABELS[world]}`}
                min={0}
                max={p.max}
                step={0.01}
                value={[params[p.key]]}
                onValueChange={(v) => act(() => director.setParams(world, { ...params, [p.key]: v[0] ?? 0 }))}
              />
            </div>
          ))}
        </TabsContent>
      </Tabs>

      <div className="space-y-2 border-t border-border px-4 py-3">
        <div className="flex gap-2">
          <Button className="flex-1" onClick={() => void save()} disabled={saving}>
            <Save /> {saving ? 'Saving…' : 'Save'}
          </Button>
          <Button variant="outline" onClick={reset}>
            <RotateCcw /> Original
          </Button>
        </div>
        {status && (
          <p role="status" className="text-xs text-muted-foreground">
            {status}
          </p>
        )}
      </div>
    </aside>
  );
}
