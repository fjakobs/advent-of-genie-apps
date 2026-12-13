// Live simulation feed. The backend is authoritative; the client keeps the latest snapshot and the
// moment it arrived so the renderer can extrapolate smoothly between 5 Hz updates.
import { useSyncExternalStore } from 'react';
import { z } from 'zod';
import type { AgentPlan, IncidentType, RecoveryAction, SimSnapshot } from '../../../shared/sim-types';

type Listener = () => void;

class SimStore {
  snap: SimSnapshot | null = null;
  receivedAt = 0;
  connected = false;
  private listeners = new Set<Listener>();
  private es: EventSource | null = null;
  private retry = 0;

  connect() {
    if (this.es) return;
    const es = new EventSource('/api/sim/stream');
    this.es = es;
    es.onmessage = (ev) => {
      try {
        const next: unknown = JSON.parse(String(ev.data));
        if (!isSnapshot(next)) return;
        this.snap = next;
        this.receivedAt = performance.now();
        this.connected = true;
        this.retry = 0;
        this.emit();
      } catch {
        // ignore malformed frame
      }
    };
    es.onerror = () => {
      this.connected = false;
      this.emit();
      es.close();
      this.es = null;
      this.retry = Math.min(this.retry + 1, 6);
      setTimeout(() => this.connect(), 500 * this.retry);
    };
  }

  /** Simulated minute extrapolated to now. */
  simNow(): number {
    const s = this.snap;
    if (!s) return 0;
    if (s.paused || s.phase === 'departed') return s.simMinute;
    const dt = Math.min(0.6, (performance.now() - this.receivedAt) / 1000);
    return s.simMinute + dt * s.speed;
  }

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
  private emit() {
    for (const l of this.listeners) l();
  }
  getSnapshot = () => this.snap;
}

export const simStore = new SimStore();

export function useSim(): SimSnapshot | null {
  return useSyncExternalStore(simStore.subscribe, simStore.getSnapshot);
}

function isSnapshot(v: unknown): v is SimSnapshot {
  return !!v && typeof v === 'object' && 'facilities' in v && 'energy' in v && 'simMinute' in v && 'sleds' in v;
}

function isPlan(v: unknown): v is AgentPlan {
  return !!v && typeof v === 'object' && 'interventionId' in v && 'actions' in v && Array.isArray(v.actions);
}

const ApplyResult = z.object({ applied: z.number(), results: z.array(z.object({ valid: z.boolean(), reason: z.string() }).loose()) });

async function post(url: string, body: unknown): Promise<unknown> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string' ? data.error : `Request failed (${res.status})`;
    throw new Error(msg);
  }
  return data;
}

export const api = {
  control: (command: 'pause' | 'resume' | 'reset' | 'launch') => post('/api/sim/control', { command }),
  speed: (speed: 1 | 4 | 16 | 60) => post('/api/sim/control', { command: 'speed', speed }),
  incident: (type: IncidentType) => post('/api/sim/incident', { type }),
  action: (action: RecoveryAction) => post('/api/sim/action', { action }),
  apply: async (interventionId: number) => ApplyResult.parse(await post('/api/agent/apply', { interventionId })),
  async diagnose(): Promise<AgentPlan> {
    const res = await fetch('/api/agent/diagnose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    const text = await res.text();
    const last = text.trim().split('\n').pop() ?? '';
    let parsed: unknown;
    try {
      parsed = JSON.parse(last);
    } catch {
      throw new Error(`Unexpected response (${res.status})`);
    }
    if (parsed && typeof parsed === 'object' && 'plan' in parsed && isPlan(parsed.plan)) return parsed.plan;
    const err = parsed && typeof parsed === 'object' && 'error' in parsed && typeof parsed.error === 'string' ? parsed.error : 'The agent returned no plan.';
    throw new Error(err);
  },
};

export function clockLabel(snap: SimSnapshot, minute: number) {
  const t = (((snap.startClock + Math.floor(minute)) % 1440) + 1440) % 1440;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
