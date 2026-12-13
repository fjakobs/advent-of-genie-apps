// Shared between the authoritative backend simulation and the frontend renderer.
// Units: gifts are individual presents, time is simulated minutes, power is kW.

export const PROCESS_IDS = ['factory', 'wrapping', 'warehouse', 'terminal'] as const;
export type ProcessId = (typeof PROCESS_IDS)[number];
export type FacilityId = ProcessId | 'energy';
export const WORKER_POOLS = ['factory', 'wrapping', 'warehouse', 'terminal', 'energy', 'standby'] as const;
export type WorkerPool = (typeof WORKER_POOLS)[number];

export type FacilityStatus = 'running' | 'starved' | 'blocked' | 'brownout' | 'dark' | 'broken' | 'idle';

export interface FacilitySnapshot {
  id: ProcessId;
  name: string;
  /** Effective processing capacity right now, gifts/min. */
  capacity: number;
  nominalCapacity: number;
  /** Actual processed gifts/min (smoothed). */
  throughput: number;
  inputQueue: number;
  inputCap: number;
  outputQueue: number;
  outputCap: number;
  processed: number;
  workers: number;
  nominalWorkers: number;
  health: number;
  powerDemand: number;
  powerAllocated: number;
  powerRatio: number;
  powerCap: number | null;
  priority: number;
  reserveLine: 'off' | 'spinning' | 'on' | 'none';
  status: FacilityStatus;
  /** 0..1.4 animation drive: actual throughput / nominal capacity. */
  activity: number;
}

export type GeneratorStatus = 'online' | 'overloaded' | 'tripped' | 'failed' | 'starting' | 'standby';

export interface GeneratorSnapshot {
  id: string;
  name: string;
  kind: 'main' | 'backup';
  rated: number;
  output: number;
  status: GeneratorStatus;
  heat: number;
  repair: number;
  startIn: number;
}

export interface ConsumerSnapshot {
  id: string;
  name: string;
  demand: number;
  enabled: boolean;
  supplied: number;
  effect: string;
}

export interface EnergySnapshot {
  generators: GeneratorSnapshot[];
  wind: { output: number; capacity: number; speed: number };
  battery: { charge: number; capacity: number; maxRate: number; active: boolean; output: number };
  supply: number;
  demand: number;
  /** supplied / demanded, 0..1 */
  availability: number;
  shedKw: number;
  consumers: ConsumerSnapshot[];
  workers: number;
}

export type SledState = 'queued' | 'loading' | 'outbound' | 'unloadQueue' | 'unloading' | 'returning' | 'parked';

export interface SledSnapshot {
  id: number;
  state: SledState;
  progress: number;
  load: number;
}

export interface BeltSnapshot {
  id: 'factory-wrapping' | 'wrapping-warehouse';
  capacity: number;
  rate: number;
  /** Gifts per transit slot, index 0 = just loaded at the source. */
  slots: number[];
  moving: boolean;
}

export type IncidentType = 'energy_crisis' | 'factory_breakdown' | 'wrapping_bottleneck';

export interface IncidentSnapshot {
  id: number;
  type: IncidentType;
  title: string;
  startedMinute: number;
  active: boolean;
}

export type SimPhase = 'operating' | 'ready' | 'launching' | 'departed';

export interface SimSnapshot {
  runId: string;
  seq: number;
  simMinute: number;
  /** Clock minute of simMinute 0 (21:00 = 1260). */
  startClock: number;
  deadlineMinute: number;
  speed: number;
  paused: boolean;
  phase: SimPhase;
  launchMinute: number | null;
  requiredGifts: number;
  loaded: number;
  rawMaterials: number;
  facilities: Record<ProcessId, FacilitySnapshot>;
  belts: BeltSnapshot[];
  sleds: SledSnapshot[];
  activeSleds: number;
  totalSleds: number;
  sledCapacity: number;
  dockStaging: number;
  energy: EnergySnapshot;
  incidents: IncidentSnapshot[];
  projectedFinishMinute: number | null;
  projectedDelay: number | null;
  bottleneck: ProcessId | 'transport' | 'energy' | null;
  needsIntervention: boolean;
  workersStandby: number;
  conservation: { total: number; expected: number };
  persistence: { ok: boolean; message: string };
  lastIntervention: { id: number; minute: number; applied: number; rejected: number } | null;
}

// Recovery actions shared by the AI agent and the inspection panel.
export type RecoveryAction =
  | { type: 'activate_battery' }
  | { type: 'start_backup_generator' }
  | { type: 'shutdown_consumer'; consumerId: string }
  | { type: 'restore_consumer'; consumerId: string }
  | { type: 'set_power_cap'; facilityId: ProcessId; capKw: number | null }
  | { type: 'set_power_priority'; order: ProcessId[] }
  | { type: 'reallocate_workers'; from: WorkerPool; to: WorkerPool; count: number }
  | { type: 'activate_reserve_line'; facilityId: 'factory' | 'wrapping' }
  | { type: 'set_active_sleds'; count: number };

export interface ActionValidation {
  action: RecoveryAction;
  valid: boolean;
  reason: string;
}

export interface AgentPlan {
  interventionId: number;
  simMinute: number;
  diagnosis: string;
  rootCause: string;
  bottlenecks: string[];
  expectedOutcome: string;
  risk: string;
  actions: Array<ActionValidation & { rationale: string }>;
  model: string;
}
