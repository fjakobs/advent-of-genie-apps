import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@databricks/appkit-ui/react';
import { AlertTriangle, Bot, Factory, Gift, Maximize2, Pause, Play, Rocket, RotateCcw, Zap } from 'lucide-react';
import type { IncidentType, SimSnapshot } from '../../../shared/sim-types';
import { api, clockLabel, simStore } from '../sim/store';

const SPEEDS = [1, 4, 16, 60] as const;

const INCIDENTS: Array<{ type: IncidentType; title: string; detail: string; icon: typeof Zap }> = [
  { type: 'energy_crisis', title: 'Energy crisis', detail: 'Generator G2 fails; the others overload', icon: Zap },
  { type: 'factory_breakdown', title: 'Toy Factory breakdown', detail: 'Main assembly line loses most capacity', icon: Factory },
  { type: 'wrapping_bottleneck', title: 'Wrapping bottleneck', detail: 'Ribbon machine jams; wrapping slows down', icon: Gift },
];

export function Controls({
  snap,
  onError,
  agentOpen,
  onToggleAgent,
  onOverview,
}: {
  snap: SimSnapshot | null;
  onError: (msg: string) => void;
  agentOpen: boolean;
  onToggleAgent: () => void;
  onOverview: () => void;
}) {
  const run = (p: Promise<unknown>) => {
    p.catch((e: unknown) => onError(e instanceof Error ? e.message : 'Request failed'));
  };
  const disabled = !snap;
  const active = new Set(snap?.incidents.filter((i) => i.active).map((i) => i.type) ?? []);
  const departed = snap?.phase === 'departed';

  return (
    <div className="pixel-panel pointer-events-auto flex flex-wrap items-center gap-1 p-1.5 text-oat">
      <div className="flex min-w-[92px] flex-col items-center px-2 leading-tight" aria-live="off">
        <span className="font-mono text-lg font-medium tabular text-gold-text">{snap ? clockLabel(snap, simStore.simNow()) : '--:--'}</span>
        <span className="text-xs text-header-muted">{snap?.paused ? 'Paused' : departed ? 'Departed' : 'Christmas Eve'}</span>
      </div>
      <span className="mx-1 h-8 w-px bg-border" aria-hidden />
      <Button
        size="icon"
        variant="ghost"
        disabled={disabled || departed}
        onClick={() => run(api.control(snap?.paused ? 'resume' : 'pause'))}
        aria-label={snap?.paused ? 'Resume simulation' : 'Pause simulation'}
        title={snap?.paused ? 'Resume' : 'Pause'}
      >
        {snap?.paused ? <Play /> : <Pause />}
      </Button>
      <div className="flex rounded-[3px] bg-background/60 p-0.5" role="group" aria-label="Simulation speed">
        {SPEEDS.map((s) => (
          <Button
            key={s}
            size="sm"
            variant={snap?.speed === s ? 'secondary' : 'ghost'}
            className="h-7 px-2 font-mono text-xs"
            disabled={disabled || departed}
            aria-pressed={snap?.speed === s}
            onClick={() => run(api.speed(s))}
          >
            {s}×
          </Button>
        ))}
      </div>
      <span className="mx-1 h-8 w-px bg-border" aria-hidden />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" disabled={disabled || departed} className="gap-1.5">
            <AlertTriangle className="text-warning" />
            Trigger incident
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="center" className="w-72">
          <DropdownMenuLabel>Inject an operational incident</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {INCIDENTS.map((i) => (
            <DropdownMenuItem key={i.type} disabled={active.has(i.type)} onSelect={() => run(api.incident(i.type))} className="items-start gap-2 py-2">
              <i.icon className="mt-0.5 text-warning" />
              <span className="flex flex-col">
                <span className="font-medium">{i.title}{active.has(i.type) ? ' (active)' : ''}</span>
                <span className="text-xs text-muted-foreground">{i.detail}</span>
              </span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        variant={snap?.needsIntervention && !agentOpen ? 'default' : 'ghost'}
        size="sm"
        className={`gap-1.5 ${snap?.needsIntervention && !agentOpen ? 'animate-pulse' : ''}`}
        onClick={onToggleAgent}
        aria-pressed={agentOpen}
        disabled={disabled}
      >
        <Bot />
        Ops agent
      </Button>
      {snap?.phase === 'ready' && (
        <Button size="sm" className="gap-1.5 bg-gold text-navy hover:bg-gold/90" onClick={() => run(api.control('launch'))}>
          <Rocket />
          Launch sleigh
        </Button>
      )}
      <span className="mx-1 h-8 w-px bg-border" aria-hidden />
      <Button size="icon" variant="ghost" onClick={onOverview} aria-label="Show whole campus" title="Show whole campus">
        <Maximize2 />
      </Button>
      <Button size="icon" variant="ghost" disabled={disabled} onClick={() => run(api.control('reset'))} aria-label="Restart Christmas Eve" title="Restart Christmas Eve">
        <RotateCcw />
      </Button>
    </div>
  );
}
