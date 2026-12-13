import { Button } from '@databricks/appkit-ui/react';
import { Loader2, RotateCcw, Sparkles, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FacilityId } from '../../shared/sim-types';
import { api, clockLabel, simStore, useSim } from './sim/store';
import { AgentPanel } from './ui/AgentPanel';
import { Controls } from './ui/Controls';
import { Header } from './ui/Header';
import { Inspector } from './ui/Inspector';
import { WorldView } from './ui/WorldView';
import { duration } from './ui/format';
import type { DepartureStage, World } from './world/renderer';

function useTicker(ms: number) {
  const [, set] = useState(0);
  useEffect(() => {
    const t = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(t);
  }, [ms]);
}

export default function App() {
  const snap = useSim();
  const worldRef = useRef<World | null>(null);
  const [selected, setSelected] = useState<FacilityId | null>(null);
  const [agentOpen, setAgentOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [departure, setDeparture] = useState<DepartureStage>('idle');
  const [bannerClosed, setBannerClosed] = useState(false);
  useTicker(500);

  useEffect(() => {
    simStore.connect();
  }, []);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(null), 5000);
    return () => clearTimeout(t);
  }, [error]);

  const onDeparture = (s: DepartureStage) => {
    setDeparture(s);
    if (s === 'idle') setBannerClosed(false);
  };

  const late = snap?.launchMinute !== null && snap?.launchMinute !== undefined ? Math.max(0, snap.launchMinute - snap.deadlineMinute) : 0;
  const showBanner = snap?.phase === 'departed' && (departure === 'flying' || departure === 'gone') && !bannerClosed;

  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <Header snap={snap} />
      <main className="relative min-h-0 flex-1">
        <WorldView snap={snap} selected={selected} onSelect={setSelected} worldRef={worldRef} onDeparture={onDeparture} />

        {!snap && (
          <div className="absolute inset-0 grid place-items-center bg-background/70">
            <div className="pixel-panel flex items-center gap-3 px-5 py-4 text-oat" role="status">
              <Loader2 className="size-5 animate-spin text-gold" aria-hidden />
              Connecting to the North Pole…
            </div>
          </div>
        )}

        {snap && !simStore.connected && (
          <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2">
            <div className="pixel-panel px-3 py-1.5 text-sm text-warning" role="status">Connection lost. Reconnecting…</div>
          </div>
        )}

        {snap?.needsIntervention && !agentOpen && snap.phase === 'operating' && (
          <div className="pointer-events-none absolute top-3 left-3">
            <div className="pixel-panel pointer-events-auto flex items-center gap-3 border-warning px-3 py-2 text-sm text-oat" role="alert">
              <span className="size-2 animate-pulse rounded-[1px] bg-warning" aria-hidden />
              <span>
                Santa is projected to leave{' '}
                <span className="font-mono font-medium text-warning tabular">{duration(snap.projectedDelay)} late</span>.
              </span>
              <Button size="sm" className="gap-1.5" onClick={() => setAgentOpen(true)}>
                <Sparkles />
                Ask the ops agent
              </Button>
            </div>
          </div>
        )}

        {showBanner && snap && (
          <div className="pointer-events-none absolute top-6 left-1/2 -translate-x-1/2">
            <div className="pixel-panel pointer-events-auto flex flex-col items-center gap-2 px-6 py-4 text-center text-oat">
              <Button size="icon-sm" variant="ghost" className="absolute top-1 right-1" onClick={() => setBannerClosed(true)} aria-label="Close">
                <X />
              </Button>
              <p className="text-xl font-semibold text-gold-text">Santa is on his way!</p>
              <p className="text-sm text-header-muted">
                Departed at <span className="font-mono text-oat tabular">{clockLabel(snap, snap.launchMinute ?? 0)}</span> with{' '}
                <span className="font-mono text-oat tabular">{snap.loaded.toLocaleString('en-US')}</span> gifts —{' '}
                <span className={late > 0.5 ? 'text-destructive' : 'text-success'}>{late > 0.5 ? `${Math.round(late)} min late` : 'right on time'}</span>.
              </p>
              <Button size="sm" variant="outline" className="mt-1 gap-1.5" onClick={() => {
                  api.control('reset').catch(() => setError('Could not restart the night.'));
                }}>
                <RotateCcw />
                Run Christmas Eve again
              </Button>
            </div>
          </div>
        )}

        <div className="pointer-events-none absolute top-3 right-3 bottom-24 flex flex-col items-end gap-3">
          {agentOpen && snap && <AgentPanel key={snap.runId} snap={snap} onClose={() => setAgentOpen(false)} />}
          {selected && snap && !agentOpen && (
            <Inspector
              key={selected}
              id={selected}
              snap={snap}
              onClose={() => {
                setSelected(null);
                worldRef.current?.fitView();
              }}
            />
          )}
        </div>

        <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-col items-center gap-2">
          {error && (
            <div className="pixel-panel pointer-events-auto px-3 py-1.5 text-sm text-destructive" role="alert">
              {error}
            </div>
          )}
          <Controls
            snap={snap}
            onError={setError}
            agentOpen={agentOpen}
            onToggleAgent={() => setAgentOpen((o) => !o)}
            onOverview={() => {
              setSelected(null);
              worldRef.current?.fitView();
            }}
          />
        </div>

        {snap && (
          <p className="pointer-events-none absolute bottom-3 left-3 hidden text-xs text-header-muted xl:block">
            Drag to pan · scroll to zoom · click a building
            <span className="mx-2">·</span>
            <span className={snap.persistence.ok ? 'text-success' : 'text-warning'}>●</span> {snap.persistence.ok ? 'Saving to Lakebase' : 'Lakebase unavailable'}
          </p>
        )}
      </main>
    </div>
  );
}
