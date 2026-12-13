import { getExecutionContext } from '@databricks/appkit';
import { z } from 'zod';
import { PROCESS_IDS, WORKER_POOLS, type RecoveryAction } from '../shared/sim-types';
import type { Simulation } from './sim/engine';
import { SCENARIO } from './sim/scenario';

const processId = z.enum(PROCESS_IDS);
const pool = z.enum(WORKER_POOLS);

export const ActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('activate_battery') }),
  z.object({ type: z.literal('start_backup_generator') }),
  z.object({ type: z.literal('shutdown_consumer'), consumerId: z.string().max(40) }),
  z.object({ type: z.literal('restore_consumer'), consumerId: z.string().max(40) }),
  z.object({ type: z.literal('set_power_cap'), facilityId: processId, capKw: z.number().nullable() }),
  z.object({ type: z.literal('set_power_priority'), order: z.array(processId).max(4) }),
  z.object({ type: z.literal('reallocate_workers'), from: pool, to: pool, count: z.number() }),
  z.object({ type: z.literal('activate_reserve_line'), facilityId: z.enum(['factory', 'wrapping']) }),
  z.object({ type: z.literal('set_active_sleds'), count: z.number() }),
]);

const PlanSchema = z.object({
  diagnosis: z.string().max(800),
  rootCause: z.string().max(400),
  bottlenecks: z.array(z.string().max(200)).max(6),
  actions: z
    .array(z.object({ action: z.unknown(), rationale: z.string().max(300).default('') }))
    .max(10),
  expectedOutcome: z.string().max(500),
  risk: z.string().max(400).default(''),
});

export type ParsedPlan = {
  diagnosis: string;
  rootCause: string;
  bottlenecks: string[];
  expectedOutcome: string;
  risk: string;
  actions: Array<{ action: RecoveryAction | null; raw: unknown; rationale: string }>;
};

const SYSTEM_PROMPT = `You are the operations agent for the North Pole digital twin on Christmas Eve.
You receive live telemetry from a discrete-time simulation. Diagnose the root cause of problems, identify bottlenecks
and propose a concrete recovery plan using ONLY the supported actions. Actions are validated against simulation
constraints before execution and invalid ones are rejected, so respect the limits you are given. Nothing is guaranteed:
be honest about risk.

Production chain: Toy Factory (raw materials -> toys) -> conveyor -> Wrapping Center -> conveyor -> Distribution Warehouse
(storage -> dock staging) -> cargo sleds -> Sleigh Launch Terminal (ramp -> sleigh). The Energy Center powers everything.
Power dispatch: wind first, then online generators up to rated output, then the battery (only if activated), then generators
are pushed to 115% overload. Overloaded generators heat up and trip; tripped ones cool down and auto-restart, and will trip
again if still overloaded. When supply is short, loads are shed from the lowest priority (highest number) upward:
nonessential consumers first (priority 5-7), then facilities by their power priority (1 = shed last). A facility with
less than 30% of its demanded power stops completely. Capacity scales with workers (diminishing returns, max +23% at 135%),
health and power. Failed generators are repaired by the energy-center crew (more elves = faster repair).

Supported actions (JSON objects):
- {"type":"activate_battery"}
- {"type":"start_backup_generator"}  (5 min start-up)
- {"type":"shutdown_consumer","consumerId":"snowmelt"|"canteen"|"decor"}
- {"type":"restore_consumer","consumerId":"snowmelt"|"canteen"|"decor"}
- {"type":"set_power_cap","facilityId":"factory"|"wrapping"|"warehouse"|"terminal","capKw":number|null}
- {"type":"set_power_priority","order":["terminal","warehouse","wrapping","factory"]}  (all four, most important first)
- {"type":"reallocate_workers","from":pool,"to":pool,"count":integer}  pools: factory, wrapping, warehouse, terminal, energy, standby
- {"type":"activate_reserve_line","facilityId":"factory"|"wrapping"}
- {"type":"set_active_sleds","count":integer}

Respond with ONE JSON object and nothing else:
{"diagnosis": "2-3 sentences", "rootCause": "1 sentence", "bottlenecks": ["..."],
 "actions": [{"action": {...}, "rationale": "short"}], "expectedOutcome": "1-2 sentences with numbers", "risk": "1 sentence"}
Use 2-7 actions. Keep text concise and specific (cite kW, gifts/min, minutes).`;

function buildTelemetry(sim: Simulation) {
  const snap = sim.snapshot({ ok: true, message: '' });
  const clock = (m: number) => {
    const t = (SCENARIO.startClock + Math.round(m)) % 1440;
    return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
  };
  const facilities = Object.values(snap.facilities).map((f) => ({
    id: f.id,
    status: f.status,
    throughputPerMin: f.throughput,
    capacityPerMin: f.capacity,
    nominalCapacityPerMin: f.nominalCapacity,
    inputQueue: f.inputQueue,
    inputCap: f.inputCap,
    outputQueue: f.outputQueue,
    outputCap: f.outputCap,
    health: f.health,
    workers: f.workers,
    nominalWorkers: f.nominalWorkers,
    powerDemandKw: f.powerDemand,
    powerAllocatedKw: f.powerAllocated,
    powerPriority: f.priority,
    powerCapKw: f.powerCap,
    reserveLine: f.reserveLine,
  }));
  const trend = sim.history.filter((_, i, a) => (a.length - 1 - i) % 3 === 0).slice(-10).map((h) => ({
    time: clock(h.minute),
    availability: h.availability,
    supplyKw: h.supplyKw,
    demandKw: h.demandKw,
    loaded: h.loaded,
    generators: h.generators,
    throughput: Object.fromEntries(Object.entries(h.facilities).map(([k, v]) => [k, v.thr])),
  }));
  const candidates: RecoveryAction[] = [
    { type: 'activate_battery' },
    { type: 'start_backup_generator' },
    { type: 'activate_reserve_line', facilityId: 'factory' },
    { type: 'activate_reserve_line', facilityId: 'wrapping' },
  ];
  return {
    now: clock(snap.simMinute),
    departureDeadline: clock(snap.deadlineMinute),
    minutesToDeadline: Math.round(snap.deadlineMinute - snap.simMinute),
    giftsRequired: snap.requiredGifts,
    giftsLoaded: snap.loaded,
    projectedDelayMinutes: snap.projectedDelay,
    projectedBottleneck: snap.bottleneck,
    rawMaterials: snap.rawMaterials,
    facilities,
    conveyors: snap.belts.map((b) => ({ id: b.id, moving: b.moving, ratePerMin: b.rate, capacityPerMin: b.capacity })),
    transport: {
      activeSleds: snap.activeSleds,
      totalSleds: snap.totalSleds,
      sledCapacity: snap.sledCapacity,
      dockStaging: snap.dockStaging,
      sledStates: snap.sleds.reduce<Record<string, number>>((acc, s) => ((acc[s.state] = (acc[s.state] ?? 0) + 1), acc), {}),
    },
    energy: {
      supplyKw: snap.energy.supply,
      demandKw: snap.energy.demand,
      availability: snap.energy.availability,
      shedKw: snap.energy.shedKw,
      wind: snap.energy.wind,
      battery: snap.energy.battery,
      generators: snap.energy.generators,
      consumers: snap.energy.consumers,
      repairCrew: snap.energy.workers,
    },
    workers: {
      standby: snap.workersStandby,
      factory: snap.facilities.factory.workers,
      wrapping: snap.facilities.wrapping.workers,
      warehouse: snap.facilities.warehouse.workers,
      terminal: snap.facilities.terminal.workers,
      energy: snap.energy.workers,
      limits: 'facility pools max 150% of nominal, energy max 60',
    },
    activeIncidents: snap.incidents.filter((i) => i.active).map((i) => ({ title: i.title, since: clock(i.startedMinute) })),
    recentEvents: sim.events.slice(-14).map((e) => `${clock(e.minute)} ${e.text}`),
    trend,
    actionAvailability: candidates.map((a) => ({ action: a.type + ('facilityId' in a ? `:${a.facilityId}` : ''), ...pick(sim.validate(a)) })),
  };
}

function pick(v: { valid: boolean; reason: string }) {
  return { available: v.valid, note: v.reason };
}

class ServingError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function callModel(endpoint: string, messages: Array<{ role: string; content: string }>): Promise<string> {
  const { client } = getExecutionContext();
  let res: Response;
  try {
    res = await client.request({
      method: 'POST',
      path: `/serving-endpoints/${encodeURIComponent(endpoint)}/invocations`,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ messages, max_tokens: 4000 }),
      signal: AbortSignal.timeout(170_000),
    });
  } catch (e) {
    const status = e && typeof e === 'object' && 'statusCode' in e && typeof e.statusCode === 'number' ? e.statusCode : 502;
    throw new ServingError(`Model call failed (${status}): ${e instanceof Error ? e.message.slice(0, 300) : 'unknown error'}`, status);
  }
  const text = await res.text();
  const body = z
    .object({
      choices: z.array(
        z.object({
          finish_reason: z.string().nullish(),
          message: z.object({ content: z.union([z.string(), z.null(), z.array(z.object({ type: z.string(), text: z.string().optional() }).loose())]) }),
        }),
      ),
    })
    .parse(JSON.parse(text));
  const choice = body.choices[0];
  const content = choice?.message.content;
  const out = typeof content === 'string' ? content : (content ?? []).map((c) => (c.type === 'text' ? (c.text ?? '') : '')).join('');
  if (!out.trim()) console.error(`[agent] empty model reply (finish_reason=${choice?.finish_reason ?? 'unknown'})`);
  else if (choice?.finish_reason === 'length') console.error('[agent] model reply was cut off at the token limit');
  return out;
}

function extractJson(text: string): unknown {
  // Accept a bare object or one wrapped in a ```json fence or surrounding prose.
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const body = fenced?.[1] ?? text;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) {
    console.error(`[agent] reply had no JSON object (${text.length} chars): ${text.slice(0, 200).replace(/\s+/g, ' ')}`);
    throw new Error('The agent did not return a JSON plan.');
  }
  return JSON.parse(body.slice(start, end + 1));
}

export function modelEndpoint(): string {
  const name = process.env.DATABRICKS_SERVING_ENDPOINT_NAME?.trim();
  if (!name) throw new Error('DATABRICKS_SERVING_ENDPOINT_NAME is not configured');
  return name;
}

export async function diagnose(sim: Simulation): Promise<{ plan: ParsedPlan; telemetry: unknown; model: string }> {
  const telemetry = buildTelemetry(sim);
  const model = modelEndpoint();
  const raw = await callModel(model, [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: `Live telemetry:\n${JSON.stringify(telemetry)}` },
  ]);
  const parsed = PlanSchema.parse(extractJson(raw));
  return {
    model,
    telemetry,
    plan: {
      diagnosis: parsed.diagnosis,
      rootCause: parsed.rootCause,
      bottlenecks: parsed.bottlenecks,
      expectedOutcome: parsed.expectedOutcome,
      risk: parsed.risk,
      actions: parsed.actions.map((a) => {
        const r = ActionSchema.safeParse(a.action);
        return { action: r.success ? r.data : null, raw: a.action, rationale: a.rationale };
      }),
    },
  };
}
