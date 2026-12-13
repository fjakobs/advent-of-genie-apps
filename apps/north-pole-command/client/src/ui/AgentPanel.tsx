import { Button } from '@databricks/appkit-ui/react';
import { Bot, Check, Loader2, Sparkles, X, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AgentPlan, RecoveryAction, SimSnapshot } from '../../../shared/sim-types';
import { api, clockLabel } from '../sim/store';
import { duration } from './format';

type State =
  | { kind: 'idle' }
  | { kind: 'thinking'; startedAt: number }
  | { kind: 'plan'; plan: AgentPlan; delayAtPlan: number | null }
  | { kind: 'applying'; plan: AgentPlan; delayAtPlan: number | null }
  | { kind: 'applied'; plan: AgentPlan; applied: number; rejected: number; delayAtPlan: number | null }
  | { kind: 'error'; message: string };

const FACILITY: Record<string, string> = { factory: 'Toy Factory', wrapping: 'Wrapping Center', warehouse: 'Warehouse', terminal: 'Sleigh Terminal', energy: 'Energy crew', standby: 'standby' };
const CONSUMER: Record<string, string> = { snowmelt: 'road snow-melt heaters', canteen: 'cocoa canteen', decor: 'campus decorations' };

export function describeAction(a: RecoveryAction): string {
  switch (a.type) {
    case 'activate_battery': return 'Discharge battery storage';
    case 'start_backup_generator': return 'Start backup generator G4';
    case 'shutdown_consumer': return `Switch off ${CONSUMER[a.consumerId] ?? a.consumerId}`;
    case 'restore_consumer': return `Restore ${CONSUMER[a.consumerId] ?? a.consumerId}`;
    case 'set_power_cap': return a.capKw === null ? `Remove power cap on ${FACILITY[a.facilityId]}` : `Cap ${FACILITY[a.facilityId]} at ${a.capKw} kW`;
    case 'set_power_priority': return `Power priority: ${a.order.map((x) => FACILITY[x]).join(' → ')}`;
    case 'reallocate_workers': return `Move ${a.count} elves: ${FACILITY[a.from]} → ${FACILITY[a.to]}`;
    case 'activate_reserve_line': return `Start reserve line at ${FACILITY[a.facilityId]}`;
    case 'set_active_sleds': return `Run ${a.count} cargo sleds`;
  }
  return 'Action';
}

function delayText(d: number | null) {
  if (d === null) return 'unknown';
  return d < 0.5 ? 'on time' : `${duration(d)} late`;
}

export function AgentPanel({ snap, onClose }: { snap: SimSnapshot; onClose: () => void }) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    if (state.kind !== 'thinking') return;
    const t = setInterval(() => setElapsed(Math.round((performance.now() - state.startedAt) / 1000)), 500);
    return () => clearInterval(t);
  }, [state]);

  const diagnose = async () => {
    setElapsed(0);
    setState({ kind: 'thinking', startedAt: performance.now() });
    try {
      const plan = await api.diagnose();
      setState({ kind: 'plan', plan, delayAtPlan: snap.projectedDelay });
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : 'The agent could not produce a plan.' });
    }
  };

  const apply = async (plan: AgentPlan, delayAtPlan: number | null) => {
    setState({ kind: 'applying', plan, delayAtPlan });
    try {
      const r = await api.apply(plan.interventionId);
      const rejected = r.results.filter((x) => !x.valid).length;
      setState({ kind: 'applied', plan, applied: r.applied, rejected, delayAtPlan });
    } catch (e) {
      setState({ kind: 'error', message: e instanceof Error ? e.message : 'Applying the plan failed.' });
    }
  };

  const plan = state.kind === 'plan' || state.kind === 'applying' || state.kind === 'applied' ? state.plan : null;
  const delayAtPlan = state.kind === 'plan' || state.kind === 'applying' || state.kind === 'applied' ? state.delayAtPlan : null;
  const validCount = plan?.actions.filter((a) => a.valid).length ?? 0;

  return (
    <aside className="pixel-panel pointer-events-auto flex max-h-full w-[380px] flex-col text-oat" aria-label="AI operations agent">
      <div className="flex items-center gap-2 border-b border-border px-4 py-3">
        <Bot className="size-5 text-gold" aria-hidden />
        <h2 className="flex-1 text-base font-semibold">Operations agent</h2>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="Close operations agent">
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3" aria-live="polite">
        {state.kind === 'idle' && (
          <div className="flex flex-col gap-3">
            {snap.needsIntervention ? (
              <p className="text-sm">
                <span className="font-semibold text-warning">Intervention needed.</span> At the current pace Santa departs{' '}
                <span className="font-mono tabular">{delayText(snap.projectedDelay)}</span>.
              </p>
            ) : (
              <p className="text-sm text-header-muted">Operations are on track. The agent can still review the live telemetry and suggest improvements.</p>
            )}
            <p className="text-sm text-header-muted">The agent reads live telemetry from every facility, finds the root cause and proposes recovery actions. Each action is checked against the simulation before you apply it.</p>
            <Button onClick={() => void diagnose()} className="gap-2 self-start">
              <Sparkles />
              Diagnose operations
            </Button>
          </div>
        )}
        {state.kind === 'thinking' && (
          <div className="flex items-start gap-3 py-2">
            <Loader2 className="mt-0.5 size-5 shrink-0 animate-spin text-gold" aria-hidden />
            <div>
              <p className="text-sm font-medium">Analyzing telemetry…</p>
              <p className="text-sm text-header-muted">Reviewing energy, throughput and queues across the campus. This can take up to a minute. ({elapsed}s)</p>
            </div>
          </div>
        )}
        {state.kind === 'error' && (
          <div className="flex flex-col gap-3">
            <p className="flex items-start gap-2 text-sm text-destructive" role="alert">
              <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {state.message}
            </p>
            <Button variant="outline" size="sm" className="self-start" onClick={() => void diagnose()}>
              Try again
            </Button>
          </div>
        )}
        {plan && (
          <div className="flex flex-col gap-3">
            <section>
              <h3 className="text-xs font-semibold tracking-wide text-header-muted uppercase">Diagnosis · {clockLabel(snap, plan.simMinute)}</h3>
              <p className="mt-1 text-sm">{plan.diagnosis}</p>
            </section>
            <section>
              <h3 className="text-xs font-semibold tracking-wide text-header-muted uppercase">Root cause</h3>
              <p className="mt-1 text-sm">{plan.rootCause}</p>
              {plan.bottlenecks.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {plan.bottlenecks.map((b) => (
                    <span key={b} className="rounded-[2px] bg-warning/15 px-1.5 py-0.5 text-xs text-warning">{b}</span>
                  ))}
                </div>
              )}
            </section>
            <section>
              <h3 className="text-xs font-semibold tracking-wide text-header-muted uppercase">Recovery plan</h3>
              <ol className="mt-1 flex flex-col gap-2">
                {plan.actions.map((a, i) => (
                  <li key={i} className="flex gap-2">
                    {a.valid ? <Check className="mt-0.5 size-4 shrink-0 text-success" aria-label="Valid" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="Rejected" />}
                    <span className="min-w-0">
                      <span className={`block text-sm font-medium ${a.valid ? '' : 'text-header-muted line-through'}`}>{describeAction(a.action)}</span>
                      <span className="block text-xs text-header-muted">{a.valid ? a.rationale : `Rejected: ${a.reason}`}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </section>
            <section>
              <h3 className="text-xs font-semibold tracking-wide text-header-muted uppercase">Expected outcome</h3>
              <p className="mt-1 text-sm">{plan.expectedOutcome}</p>
              {plan.risk && <p className="mt-1 text-xs text-header-muted">Risk: {plan.risk}</p>}
            </section>
            {state.kind === 'applied' ? (
              <div className="rounded-[3px] border border-success/40 bg-success/10 p-3 text-sm">
                <p className="font-medium text-success">
                  Applied {state.applied} action{state.applied === 1 ? '' : 's'}
                  {state.rejected ? `, ${state.rejected} rejected` : ''}.
                </p>
                <p className="mt-1 text-header-muted">
                  Projected departure: <span className="font-mono text-oat tabular">{delayText(state.delayAtPlan)}</span> before →{' '}
                  <span className="font-mono text-oat tabular">{delayText(snap.projectedDelay)}</span> now.
                </p>
                <Button variant="outline" size="sm" className="mt-2" onClick={() => void diagnose()}>
                  Diagnose again
                </Button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Button disabled={state.kind === 'applying' || validCount === 0} onClick={() => void apply(plan, delayAtPlan)} className="gap-2">
                  {state.kind === 'applying' ? <Loader2 className="animate-spin" /> : <Check />}
                  Apply {validCount} action{validCount === 1 ? '' : 's'}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setState({ kind: 'idle' })}>
                  Dismiss
                </Button>
              </div>
            )}
            <p className="text-xs text-header-muted">Plan by {plan.model} · saved to the operations log</p>
          </div>
        )}
      </div>
    </aside>
  );
}
