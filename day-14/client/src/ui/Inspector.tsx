import { Button } from '@databricks/appkit-ui/react';
import { Minus, Plus, X } from 'lucide-react';
import { useState } from 'react';
import type { FacilityId, ProcessId, RecoveryAction, SimSnapshot } from '../../../shared/sim-types';
import { api } from '../sim/store';
import { duration, num, pct, STATUS_LABEL, STATUS_TONE, TONE_DOT, TONE_TEXT, type Tone } from './format';

const GEN_LABEL: Record<string, { label: string; tone: Tone }> = {
  online: { label: 'Online', tone: 'ok' },
  overloaded: { label: 'Overloaded', tone: 'warn' },
  tripped: { label: 'Tripped (cooling)', tone: 'bad' },
  failed: { label: 'Failed', tone: 'bad' },
  starting: { label: 'Starting', tone: 'warn' },
  standby: { label: 'Standby', tone: 'idle' },
};

function Row({ label, value, tone }: { label: string; value: React.ReactNode; tone?: Tone }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <dt className="text-sm text-header-muted">{label}</dt>
      <dd className={`text-right font-mono text-sm tabular ${tone ? TONE_TEXT[tone] : 'text-oat'}`}>{value}</dd>
    </div>
  );
}

function Meter({ value, tone }: { value: number; tone: Tone }) {
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-[1px] bg-background" aria-hidden>
      <div className={`h-full ${TONE_DOT[tone]}`} style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
    </div>
  );
}

export function Inspector({ id, snap, onClose }: { id: FacilityId; snap: SimSnapshot; onClose: () => void }) {
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const act = (a: RecoveryAction, label: string) => {
    setBusy(true);
    api
      .action(a)
      .then(
        () => setMsg({ text: label, ok: true }),
        (e: unknown) => setMsg({ text: e instanceof Error ? e.message : 'Action rejected', ok: false }),
      )
      .finally(() => setBusy(false));
  };

  const title = id === 'energy' ? 'Energy Center' : snap.facilities[id].name;
  return (
    <aside className="pixel-panel pointer-events-auto flex max-h-full w-[320px] flex-col text-oat" aria-label={`${title} details`}>
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="text-base font-semibold">{title}</h2>
        <Button size="icon-sm" variant="ghost" onClick={onClose} aria-label="Close details">
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        {id === 'energy' ? <EnergyBody snap={snap} act={act} busy={busy} /> : <FacilityBody id={id} snap={snap} act={act} busy={busy} />}
        {msg && (
          <p role="status" className={`mt-3 text-sm ${msg.ok ? 'text-success' : 'text-destructive'}`}>
            {msg.text}
          </p>
        )}
      </div>
    </aside>
  );
}

type Act = (a: RecoveryAction, label: string) => void;

function FacilityBody({ id, snap, act, busy }: { id: ProcessId; snap: SimSnapshot; act: Act; busy: boolean }) {
  const f = snap.facilities[id];
  const tone = STATUS_TONE[f.status];
  const util = f.nominalCapacity ? f.throughput / f.nominalCapacity : 0;
  const isBottleneck = snap.bottleneck === id;
  return (
    <>
      <div className="mb-3 flex items-center gap-2">
        <span className={`size-2.5 rounded-[1px] ${TONE_DOT[tone]}`} aria-hidden />
        <span className={`text-sm font-medium ${TONE_TEXT[tone]}`}>{STATUS_LABEL[f.status]}</span>
        {isBottleneck && <span className="ml-auto rounded-[2px] bg-warning/15 px-1.5 py-0.5 text-xs text-warning">Bottleneck</span>}
      </div>
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-sm text-header-muted">Throughput</span>
        <span className="font-mono text-sm tabular">
          {num(f.throughput)} <span className="text-header-muted">/ {num(f.nominalCapacity)} gifts/min</span>
        </span>
      </div>
      <Meter value={util} tone={tone} />
      <dl className="mt-3 divide-y divide-border/60">
        <Row label="Effective capacity" value={`${num(f.capacity)} /min`} />
        {f.inputCap > 0 && <Row label="Waiting to process" value={num(f.inputQueue)} tone={f.inputQueue > f.inputCap * 0.8 ? 'warn' : undefined} />}
        {f.outputCap > 0 && <Row label="Waiting to ship" value={`${num(f.outputQueue)} / ${num(f.outputCap)}`} tone={f.outputQueue >= f.outputCap * 0.95 ? 'warn' : undefined} />}
        <Row label="Processed tonight" value={num(f.processed)} />
        <Row label="Power" value={`${num(f.powerAllocated)} / ${num(f.powerDemand)} kW`} tone={f.powerRatio < 0.95 ? (f.powerRatio < 0.3 ? 'bad' : 'warn') : undefined} />
        <Row label="Power priority" value={`#${f.priority}`} />
        <Row label="Equipment health" value={pct(f.health)} tone={f.health < 0.7 ? 'bad' : undefined} />
        {id === 'terminal' && <Row label="Active cargo sleds" value={`${snap.activeSleds} / ${snap.totalSleds}`} />}
      </dl>
      <div className="mt-3 flex items-center justify-between gap-2">
        <span className="text-sm text-header-muted">
          Elves <span className="font-mono text-oat tabular">{num(f.workers)}</span>
          <span className="text-xs"> · {num(snap.workersStandby)} on standby</span>
        </span>
        <div className="flex gap-1">
          <Button size="icon-sm" variant="outline" disabled={busy || f.workers < 10} aria-label="Move 10 elves to standby" onClick={() => act({ type: 'reallocate_workers', from: id, to: 'standby', count: 10 }, 'Moved 10 elves to standby.')}>
            <Minus />
          </Button>
          <Button size="icon-sm" variant="outline" disabled={busy || snap.workersStandby < 10} aria-label="Add 10 elves from standby" onClick={() => act({ type: 'reallocate_workers', from: 'standby', to: id, count: 10 }, 'Added 10 elves from standby.')}>
            <Plus />
          </Button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {(id === 'factory' || id === 'wrapping') && f.reserveLine === 'off' && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ type: 'activate_reserve_line', facilityId: id }, 'Reserve line is spinning up.')}>
            Start reserve line
          </Button>
        )}
        {f.reserveLine === 'spinning' && <span className="text-sm text-warning">Reserve line spinning up…</span>}
        {f.reserveLine === 'on' && <span className="text-sm text-success">Reserve line running</span>}
        {f.priority !== 1 && (
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              const order = (['factory', 'wrapping', 'warehouse', 'terminal'] satisfies ProcessId[]).filter((x) => x !== id).sort((a, b) => snap.facilities[a].priority - snap.facilities[b].priority);
              return act({ type: 'set_power_priority', order: [id, ...order] }, 'Moved to top power priority.');
            }}
          >
            Give power priority
          </Button>
        )}
        {id === 'terminal' && snap.activeSleds < snap.totalSleds && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ type: 'set_active_sleds', count: snap.totalSleds }, 'All cargo sleds dispatched.')}>
            Dispatch all sleds
          </Button>
        )}
      </div>
      {snap.projectedDelay !== null && (
        <p className="mt-3 text-xs text-header-muted">
          Campus projection: {snap.projectedDelay < 0.5 ? 'on time' : `${duration(snap.projectedDelay)} late`}.
        </p>
      )}
    </>
  );
}

function EnergyBody({ snap, act, busy }: { snap: SimSnapshot; act: Act; busy: boolean }) {
  const e = snap.energy;
  const tone: Tone = e.availability < 0.7 ? 'bad' : e.availability < 0.97 ? 'warn' : 'ok';
  const backup = e.generators.find((g) => g.kind === 'backup');
  return (
    <>
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-sm text-header-muted">Supply / demand</span>
        <span className={`font-mono text-sm tabular ${TONE_TEXT[tone]}`}>
          {num(e.supply)} / {num(e.demand)} kW
        </span>
      </div>
      <Meter value={e.availability} tone={tone} />
      <h3 className="mt-4 mb-1 text-xs font-semibold tracking-wide text-header-muted uppercase">Generators</h3>
      <dl className="divide-y divide-border/60">
        {e.generators.map((g) => {
          const s = GEN_LABEL[g.status] ?? { label: g.status, tone: 'idle' };
          return (
            <div key={g.id} className="py-1.5">
              <div className="flex items-baseline justify-between gap-2">
                <dt className="text-sm">{g.name}</dt>
                <dd className={`font-mono text-sm tabular ${TONE_TEXT[s.tone]}`}>
                  {s.label} · {num(g.output)}/{num(g.rated)} kW
                </dd>
              </div>
              {g.heat > 0.05 && g.status !== 'standby' && (
                <div className="mt-1 flex items-center gap-2">
                  <span className="w-10 text-xs text-header-muted">Heat</span>
                  <Meter value={g.heat} tone={g.heat > 0.75 ? 'bad' : g.heat > 0.4 ? 'warn' : 'ok'} />
                </div>
              )}
            </div>
          );
        })}
        <Row label="Wind turbines" value={`${num(e.wind.output)} kW · ${num(e.wind.speed, 1)} m/s`} />
        <Row label="Battery" value={`${pct(e.battery.charge / e.battery.capacity)} ${e.battery.active ? `· ${num(e.battery.output)} kW out` : '· idle'}`} tone={e.battery.active ? 'ok' : undefined} />
        <Row label="Energy crew" value={`${num(e.workers)} elves`} />
      </dl>
      <div className="mt-3 flex flex-wrap gap-2">
        {!e.battery.active && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ type: 'activate_battery' }, 'Battery storage discharging.')}>
            Discharge battery
          </Button>
        )}
        {backup?.status === 'standby' && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => act({ type: 'start_backup_generator' }, 'Backup generator starting.')}>
            Start backup generator
          </Button>
        )}
      </div>
      <h3 className="mt-4 mb-1 text-xs font-semibold tracking-wide text-header-muted uppercase">Non-essential loads</h3>
      <ul className="divide-y divide-border/60">
        {e.consumers.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 py-1.5">
            <span className="min-w-0">
              <span className="block text-sm">{c.name}</span>
              <span className="block text-xs text-header-muted">{c.enabled ? `${num(c.demand)} kW` : c.effect}</span>
            </span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => act(c.enabled ? { type: 'shutdown_consumer', consumerId: c.id } : { type: 'restore_consumer', consumerId: c.id }, c.enabled ? `${c.name} switched off.` : `${c.name} restored.`)}
            >
              {c.enabled ? 'Switch off' : 'Restore'}
            </Button>
          </li>
        ))}
      </ul>
    </>
  );
}
