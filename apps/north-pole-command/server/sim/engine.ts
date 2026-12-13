import type {
  ActionValidation,
  BeltSnapshot,
  FacilitySnapshot,
  FacilityStatus,
  GeneratorStatus,
  IncidentSnapshot,
  IncidentType,
  ProcessId,
  RecoveryAction,
  SimPhase,
  SimSnapshot,
  SledState,
  WorkerPool,
} from '../../shared/sim-types';
import { PROCESS_IDS } from '../../shared/sim-types';
import { SCENARIO, windProfile, type FacilityConfig } from './scenario';

interface Fac {
  cfg: FacilityConfig;
  workers: number;
  health: number;
  repairScale: number;
  powerCap: number | null;
  priority: number;
  reserve: 'off' | 'spinning' | 'on' | 'none';
  reserveTimer: number;
  inQ: number;
  outQ: number;
  processed: number;
  thrEma: number;
  capEma: number;
  demand: number;
  request: number;
  alloc: number;
  ratio: number;
  powerFactor: number;
  wantUtil: number;
  activity: number;
  capacity: number;
  status: FacilityStatus;
}

interface Gen {
  id: string;
  name: string;
  kind: 'main' | 'backup';
  rated: number;
  thermal: number;
  status: GeneratorStatus;
  heat: number;
  repair: number;
  startIn: number;
  output: number;
}

interface Consumer {
  id: string;
  name: string;
  demand: number;
  enabled: boolean;
  supplied: number;
  effect: string;
}

interface Belt {
  id: BeltSnapshot['id'];
  from: ProcessId;
  to: ProcessId;
  slots: number[];
  moving: boolean;
  rate: number;
}

interface Sled {
  id: number;
  state: SledState;
  progress: number;
  load: number;
  wait: number;
}

interface Incident {
  id: number;
  type: IncidentType;
  title: string;
  startedMinute: number;
  active: boolean;
}

export interface TelemetryRecord {
  minute: number;
  availability: number;
  supplyKw: number;
  demandKw: number;
  loaded: number;
  facilities: Record<ProcessId, { thr: number; cap: number; inQ: number; outQ: number; power: number; health: number; workers: number; status: FacilityStatus }>;
  generators: Record<string, string>;
  projectedDelay: number | null;
}

export interface SimEvents {
  onTelemetry?: (t: TelemetryRecord) => void;
  onIncident?: (i: { id: number; type: IncidentType; minute: number; title: string }) => void;
  onEvent?: (minute: number, text: string) => void;
}

const INCIDENT_TITLES: Record<IncidentType, string> = {
  energy_crisis: 'Energy crisis: Generator 2 failure',
  factory_breakdown: 'Factory breakdown: assembly line damage',
  wrapping_bottleneck: 'Wrapping bottleneck: ribbon machines jammed',
};

const round = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class Simulation {
  runId: string;
  seq = 0;
  simMinute = 0;
  speed = 1;
  paused = false;
  phase: SimPhase = 'operating';
  launchMinute: number | null = null;
  loaded = SCENARIO.initialLoaded;
  raw = SCENARIO.rawMaterials;
  facs: Record<ProcessId, Fac>;
  gens: Gen[];
  consumers: Consumer[];
  battery = { charge: SCENARIO.battery.initialCharge, active: false, output: 0 };
  windSpeed = 9;
  windOut = 0;
  supply = 0;
  demandTotal = 0;
  availability = 1;
  shedKw = 0;
  energyWorkers = SCENARIO.workers.energy;
  standby = SCENARIO.workers.standby;
  belts: Belt[];
  sleds: Sled[];
  activeSleds = SCENARIO.sleds.active;
  incidents: Incident[] = [];
  incidentSeq = 0;
  projectedFinish: number | null = null;
  projectedDelay: number | null = null;
  bottleneck: SimSnapshot['bottleneck'] = null;
  expectedTotal: number;
  history: TelemetryRecord[] = [];
  events: Array<{ minute: number; text: string }> = [];
  lastIntervention: SimSnapshot['lastIntervention'] = null;
  private wind: number[];
  private nextTelemetry = 0;
  private sim: SimEvents;

  constructor(runId: string, events: SimEvents = {}) {
    this.runId = runId;
    this.sim = events;
    this.wind = windProfile(SCENARIO.seed, 24 * 60);
    const q = SCENARIO.initialQueues;
    const mk = (cfg: FacilityConfig): Fac => ({
      cfg,
      workers: cfg.nominalWorkers,
      health: 1,
      repairScale: 1,
      powerCap: null,
      priority: cfg.priority,
      reserve: cfg.reserve ? 'off' : 'none',
      reserveTimer: 0,
      inQ: 0,
      outQ: 0,
      processed: 0,
      thrEma: cfg.baseCapacity * 0.95,
      capEma: cfg.baseCapacity,
      demand: cfg.fullKw,
      request: cfg.fullKw,
      alloc: cfg.fullKw,
      ratio: 1,
      powerFactor: 1,
      wantUtil: 1,
      activity: 0.95,
      capacity: cfg.baseCapacity,
      status: 'running',
    });
    const [f, w, h, t] = SCENARIO.facilities.map(mk);
    if (!f || !w || !h || !t) throw new Error('Scenario facilities missing');
    this.facs = { factory: f, wrapping: w, warehouse: h, terminal: t };
    f.outQ = q.factoryOut;
    w.inQ = q.wrappingIn;
    w.outQ = q.wrappingOut;
    h.inQ = q.warehouseIn;
    h.outQ = q.warehouseOut;
    t.inQ = q.terminalIn;
    this.gens = SCENARIO.generators.map((g) => ({
      ...g,
      status: g.kind === 'backup' ? 'standby' : 'online',
      heat: 0,
      repair: 1,
      startIn: 0,
      output: 0,
    }));
    this.consumers = SCENARIO.consumers.map((c) => ({ ...c, enabled: true, supplied: c.demand }));
    const slots = () => Array.from({ length: SCENARIO.belts.slots }, () => q.beltFill);
    this.belts = [
      { id: 'factory-wrapping', from: 'factory', to: 'wrapping', slots: slots(), moving: true, rate: 140 },
      { id: 'wrapping-warehouse', from: 'wrapping', to: 'warehouse', slots: slots(), moving: true, rate: 140 },
    ];
    // Stagger the sled fleet around its loop so the campus starts mid-shift.
    const states: Array<[SledState, number, number]> = [
      ['loading', 0.3, 60], ['outbound', 0.2, 160], ['outbound', 0.75, 160], ['unloading', 0, 90],
      ['returning', 0.35, 0], ['returning', 0.8, 0], ['queued', 0, 0], ['outbound', 0.5, 160],
    ];
    this.sleds = Array.from({ length: SCENARIO.sleds.total }, (_, i) => {
      const s = states[i];
      return s ? { id: i, state: s[0], progress: s[1], load: s[2], wait: 0 } : { id: i, state: 'parked' satisfies SledState, progress: 0, load: 0, wait: 0 };
    });
    this.expectedTotal = this.totalGifts();
    this.updateWind();
  }

  // ---------- accounting ----------
  beltTotal(id: BeltSnapshot['id']) {
    return this.belts.find((b) => b.id === id)?.slots.reduce((a, b) => a + b, 0) ?? 0;
  }
  sledLoads() {
    return this.sleds.reduce((a, s) => a + s.load, 0);
  }
  totalGifts() {
    const f = this.facs;
    return (
      this.raw + f.factory.outQ + this.beltTotal('factory-wrapping') + f.wrapping.inQ + f.wrapping.outQ +
      this.beltTotal('wrapping-warehouse') + f.warehouse.inQ + f.warehouse.outQ + this.sledLoads() + f.terminal.inQ + this.loaded
    );
  }

  private log(text: string) {
    this.events.push({ minute: round(this.simMinute, 1), text });
    if (this.events.length > 40) this.events.shift();
    this.sim.onEvent?.(this.simMinute, text);
  }

  private updateWind() {
    const m = this.simMinute;
    const i = Math.floor(m);
    const a = this.wind[i] ?? 9;
    const b = this.wind[i + 1] ?? a;
    this.windSpeed = a + (b - a) * (m - i);
    this.windOut = SCENARIO.wind.capacity * clamp((this.windSpeed - 3) / 9, 0, 1) ** 2;
  }

  // ---------- main step ----------
  step(dt: number) {
    if (this.phase === 'departed') return;
    this.simMinute += dt;
    this.updateWind();
    this.stepGenerators(dt);
    this.computeDemand();
    this.dispatchPower(dt);
    this.stepFacilities(dt);
    this.stepBelts(dt);
    this.stepSleds(dt);
    this.updateIncidents();
    this.project();
    if (this.phase === 'operating' && this.loaded >= SCENARIO.requiredGifts - 0.5) {
      this.loaded = SCENARIO.requiredGifts;
      this.phase = 'ready';
      this.log('All gifts are loaded. The sleigh is ready for departure.');
    }
    if (this.phase === 'ready' && this.simMinute >= SCENARIO.deadlineMinute) this.launch();
    if (this.simMinute >= this.nextTelemetry) {
      this.nextTelemetry = Math.floor(this.simMinute) + 1;
      const rec = this.telemetry();
      this.history.push(rec);
      if (this.history.length > 90) this.history.shift();
      this.sim.onTelemetry?.(rec);
    }
  }

  private stepGenerators(dt: number) {
    for (const g of this.gens) {
      if (g.status === 'failed') {
        g.repair = Math.min(1, g.repair + dt * 0.0011 * this.energyWorkers);
        if (g.repair >= 1) {
          g.status = 'starting';
          g.startIn = 3;
          this.log(`${g.name} repaired, restarting`);
        }
      } else if (g.status === 'tripped') {
        g.heat = Math.max(0, g.heat - 0.05 * dt);
        if (g.heat < 0.35) {
          g.status = 'starting';
          g.startIn = 3;
          this.log(`${g.name} cooled down, automatic restart`);
        }
      } else if (g.status === 'starting') {
        g.startIn -= dt;
        if (g.startIn <= 0) {
          g.status = 'online';
          g.startIn = 0;
          this.log(`${g.name} back online`);
        }
      }
    }
  }

  private workerFactor(f: Fac) {
    const r = f.workers / f.cfg.nominalWorkers;
    if (r <= 0) return 0;
    return Math.min(1.35, r) ** 0.7;
  }

  private rawCapacity(f: Fac) {
    const boost = f.reserve === 'on' && f.cfg.reserve ? 1 + f.cfg.reserve.capacityBoost : 1;
    const canteen = this.consumers.find((c) => c.id === 'canteen');
    const morale = canteen && canteen.supplied < canteen.demand * 0.5 ? 0.96 : 1;
    return f.cfg.baseCapacity * this.workerFactor(f) * f.health * boost * morale;
  }

  private inputOf(id: ProcessId) {
    return id === 'factory' ? this.raw : this.facs[id].inQ;
  }
  private outSpaceOf(id: ProcessId) {
    const f = this.facs[id];
    if (id === 'terminal') return Math.max(0, SCENARIO.requiredGifts - this.loaded);
    return Math.max(0, f.cfg.outputCap - f.outQ);
  }

  private computeDemand() {
    for (const id of PROCESS_IDS) {
      const f = this.facs[id];
      const cap = Math.max(0.01, this.rawCapacity(f));
      // Machines run when there is work to do and space to put it.
      const work = Math.min(this.inputOf(id) / Math.max(1, cap * 0.5), this.outSpaceOf(id) / Math.max(1, cap * 0.5), 1);
      f.wantUtil = f.wantUtil + (clamp(work, 0, 1) - f.wantUtil) * 0.2;
      const extra = f.reserve === 'on' || f.reserve === 'spinning' ? (f.cfg.reserve?.extraKw ?? 0) : 0;
      f.demand = f.cfg.idleKw + (f.cfg.fullKw - f.cfg.idleKw + extra) * f.wantUtil;
      f.request = f.powerCap === null ? f.demand : Math.min(f.demand, f.powerCap);
    }
  }

  private dispatchPower(dt: number) {
    const online = this.gens.filter((g) => g.status === 'online' || g.status === 'overloaded');
    const rated = online.reduce((a, g) => a + g.rated, 0);
    const loads: Array<{ prio: number; req: number; set: (kw: number) => void }> = [];
    for (const id of PROCESS_IDS) {
      const f = this.facs[id];
      loads.push({ prio: f.priority, req: f.request, set: (kw) => (f.alloc = kw) });
    }
    for (const c of this.consumers) {
      const req = c.enabled ? c.demand : 0;
      loads.push({ prio: SCENARIO.consumerPriority.get(c.id) ?? 9, req, set: (kw) => (c.supplied = kw) });
    }
    const totalReq = loads.reduce((a, l) => a + l.req, 0);
    let rem = totalReq;
    const windUse = Math.min(this.windOut, rem);
    rem -= windUse;
    const genUse = Math.min(rated, rem);
    rem -= genUse;
    const battAvail = this.battery.active ? Math.min(SCENARIO.battery.maxRate, (this.battery.charge * 60) / dt) : 0;
    const battUse = Math.min(battAvail, rem);
    rem -= battUse;
    const overUse = Math.min(rated * (SCENARIO.overloadLimit - 1), rem);
    rem -= overUse;
    this.supply = windUse + genUse + battUse + overUse;
    this.demandTotal = totalReq;
    this.shedKw = Math.max(0, rem);
    this.availability = totalReq > 0 ? this.supply / totalReq : 1;
    this.battery.output = battUse;
    this.battery.charge = Math.max(0, this.battery.charge - (battUse * dt) / 60);
    if (this.battery.active && this.battery.charge <= 1) {
      this.battery.active = false;
      this.log('Backup battery depleted');
    }
    // Recharge from spare wind and generator headroom.
    const spare = this.windOut - windUse + (rated - genUse);
    if (!this.battery.active && spare > 5 && this.battery.charge < SCENARIO.battery.capacity) {
      this.battery.charge = Math.min(SCENARIO.battery.capacity, this.battery.charge + (Math.min(SCENARIO.battery.chargeRate, spare) * dt) / 60);
    }
    // Priority allocation: lowest priority loads are shed first.
    let left = this.supply + 0.0001;
    for (const l of [...loads].sort((a, b) => a.prio - b.prio)) {
      const kw = Math.min(l.req, left);
      l.set(kw);
      left -= kw;
    }
    // Generator loading and thermal protection.
    const genOut = genUse + overUse;
    for (const g of this.gens) {
      if (g.status !== 'online' && g.status !== 'overloaded') {
        g.output = 0;
        continue;
      }
      g.output = rated > 0 ? (genOut * g.rated) / rated : 0;
      const r = g.output / g.rated;
      if (r > 1.005) {
        g.heat += (r - 1) * g.thermal * 0.9 * dt;
        if (g.status !== 'overloaded') this.log(`${g.name} running above rated output`);
        g.status = 'overloaded';
      } else {
        g.heat = Math.max(0, g.heat - 0.05 * dt);
        g.status = 'online';
      }
      if (g.heat >= 1) {
        g.status = 'tripped';
        g.output = 0;
        this.log(`${g.name} tripped on thermal overload`);
      }
    }
  }

  private stepFacilities(dt: number) {
    const order: ProcessId[] = ['terminal', 'warehouse', 'wrapping', 'factory'];
    for (const id of order) {
      const f = this.facs[id];
      f.ratio = f.demand > 0 ? clamp(f.alloc / f.demand, 0, 1) : 1;
      f.powerFactor = f.ratio < 0.3 ? 0 : f.ratio;
      if (f.reserve === 'spinning') {
        f.reserveTimer -= dt * f.powerFactor;
        if (f.reserveTimer <= 0) {
          f.reserve = 'on';
          this.log(`${f.cfg.name} reserve capacity is online`);
        }
      }
      const cap = this.rawCapacity(f) * f.powerFactor;
      f.capacity = cap;
      f.capEma += (cap - f.capEma) * Math.min(1, dt / 4);
      const amt = Math.max(0, Math.min(cap * dt, this.inputOf(id), this.outSpaceOf(id)));
      if (id === 'factory') this.raw -= amt;
      else f.inQ -= amt;
      if (id === 'terminal') this.loaded += amt;
      else f.outQ += amt;
      f.processed += amt;
      const rate = amt / dt;
      f.thrEma += (rate - f.thrEma) * Math.min(1, dt / 2);
      f.activity = rate / f.cfg.baseCapacity;
      if (f.health < 1) {
        const crew = Math.min(1.6, f.workers / f.cfg.nominalWorkers);
        f.health = Math.min(1, f.health + dt * 0.006 * crew * f.repairScale * Math.max(0.3, f.powerFactor));
      }
      let status: FacilityStatus = 'running';
      if (id === 'terminal' && this.loaded >= SCENARIO.requiredGifts) status = 'idle';
      else if (f.powerFactor === 0) status = 'dark';
      else if (f.health < 0.7) status = 'broken';
      else if (f.ratio < 0.95) status = 'brownout';
      else if (this.inputOf(id) < 1) status = 'starved';
      else if (this.outSpaceOf(id) < 1) status = 'blocked';
      f.status = status;
    }
  }

  private stepBelts(dt: number) {
    for (const b of this.belts) {
      const src = this.facs[b.from];
      const dst = this.facs[b.to];
      if (src.powerFactor === 0) {
        b.moving = false;
        b.rate *= 0.9;
        continue;
      }
      const n = b.slots.length;
      const last = b.slots[n - 1] ?? 0;
      const deliver = Math.min(last, Math.max(0, dst.cfg.inputCap - dst.inQ));
      dst.inQ += deliver;
      const carry = last - deliver;
      if (carry > 0.5) {
        b.slots[n - 1] = carry;
        b.moving = false;
        b.rate *= 0.9;
        continue;
      }
      for (let i = n - 1; i > 0; i--) b.slots[i] = b.slots[i - 1] ?? 0;
      b.slots[n - 1] = (b.slots[n - 1] ?? 0) + carry;
      const load = Math.min(src.outQ, SCENARIO.belts.capacity * dt * src.powerFactor);
      src.outQ -= load;
      b.slots[0] = load;
      b.moving = true;
      b.rate += (load / dt - b.rate) * Math.min(1, dt / 2);
    }
  }

  private travelTime() {
    const melt = this.consumers.find((c) => c.id === 'snowmelt');
    const slow = melt && melt.supplied < melt.demand * 0.5 ? 1.35 : 1;
    return SCENARIO.sleds.travel * slow;
  }

  private stepSleds(dt: number) {
    const S = SCENARIO.sleds;
    const wh = this.facs.warehouse;
    const term = this.facs.terminal;
    const travel = this.travelTime();
    const count = (st: SledState) => this.sleds.filter((s) => s.state === st).length;
    for (const s of this.sleds) {
      switch (s.state) {
        case 'parked':
          if (s.id < this.activeSleds) s.state = 'queued';
          break;
        case 'queued':
          if (s.id >= this.activeSleds && s.load === 0) s.state = 'parked';
          else if (count('loading') < S.bays) {
            s.state = 'loading';
            s.wait = 0;
          }
          break;
        case 'loading': {
          const amt = Math.min(S.loadRate * wh.powerFactor * dt, wh.outQ, S.capacity - s.load);
          s.load += amt;
          wh.outQ -= amt;
          if (wh.outQ < 1) s.wait += dt;
          if (s.load >= S.capacity - 0.01 || (s.load >= 40 && s.wait > 0.75)) {
            s.state = 'outbound';
            s.progress = 0;
          }
          break;
        }
        case 'outbound':
          s.progress += dt / travel;
          if (s.progress >= 1) {
            s.progress = 1;
            s.state = 'unloadQueue';
          }
          break;
        case 'unloadQueue':
          if (count('unloading') < S.bays) s.state = 'unloading';
          break;
        case 'unloading': {
          const amt = Math.min(S.unloadRate * Math.max(term.powerFactor, 0.15) * dt, s.load, Math.max(0, term.cfg.inputCap - term.inQ));
          s.load -= amt;
          term.inQ += amt;
          if (s.load <= 0.001) {
            term.inQ += s.load;
            s.load = 0;
            s.state = 'returning';
            s.progress = 0;
          }
          break;
        }
        case 'returning':
          s.progress += dt / travel;
          if (s.progress >= 1) {
            s.progress = 0;
            s.state = s.id >= this.activeSleds ? 'parked' : 'queued';
          }
          break;
      }
    }
  }

  private updateIncidents() {
    for (const inc of this.incidents) {
      if (!inc.active) continue;
      let resolved = false;
      if (inc.type === 'energy_crisis') resolved = this.gens.find((g) => g.id === 'G2')?.status === 'online';
      if (inc.type === 'factory_breakdown') resolved = this.facs.factory.health >= 0.97;
      if (inc.type === 'wrapping_bottleneck') resolved = this.facs.wrapping.health >= 0.97;
      if (resolved) {
        inc.active = false;
        this.log(`Resolved: ${inc.title}`);
      }
    }
  }

  private transportCapacity() {
    const S = SCENARIO.sleds;
    const cycle = 2 * this.travelTime() + S.capacity / S.loadRate + S.capacity / S.unloadRate;
    return ((this.activeSleds * S.capacity) / cycle) * Math.max(0.05, this.facs.warehouse.powerFactor);
  }

  private project() {
    const R = SCENARIO.requiredGifts;
    const f = this.facs;
    const total = this.totalGifts();
    const pastTerminalRamp = this.loaded + f.terminal.inQ;
    const inSleds = this.sledLoads();
    const pastWarehouse = pastTerminalRamp + inSleds + f.warehouse.outQ;
    const pastWrapping = pastWarehouse + f.warehouse.inQ + this.beltTotal('wrapping-warehouse') + f.wrapping.outQ;
    const pastFactory = total - this.raw;
    const stages: Array<[ProcessId | 'transport', number, number]> = [
      ['factory', R - pastFactory, f.factory.capEma],
      ['wrapping', R - pastWrapping, f.wrapping.capEma],
      ['warehouse', R - pastWarehouse, f.warehouse.capEma],
      ['transport', R - pastTerminalRamp, this.transportCapacity()],
      ['terminal', R - this.loaded, f.terminal.capEma],
    ];
    let worst = 0;
    let worstId: ProcessId | 'transport' | null = null;
    for (const [id, need, cap] of stages) {
      if (need <= 0.5) continue;
      const t = need / Math.max(cap, 0.5);
      if (t > worst) {
        worst = t;
        worstId = id;
      }
    }
    if (worstId === null) {
      this.projectedFinish = this.simMinute;
      this.bottleneck = null;
    } else {
      const lag = R - this.loaded > 200 ? 6 : 1;
      this.projectedFinish = this.simMinute + worst + lag;
      const energyLimited = worstId !== 'transport' ? f[worstId].ratio < 0.95 : f.warehouse.ratio < 0.95;
      this.bottleneck = energyLimited || this.availability < 0.97 ? 'energy' : worstId;
    }
    this.projectedDelay = this.projectedFinish === null ? null : Math.max(0, this.projectedFinish - SCENARIO.deadlineMinute);
  }

  // ---------- control ----------
  launch(): ActionValidation['valid'] {
    if (this.phase !== 'ready') return false;
    this.phase = 'departed';
    this.launchMinute = this.simMinute;
    const late = Math.max(0, this.simMinute - SCENARIO.deadlineMinute);
    this.log(late > 0 ? `Santa departed ${Math.round(late)} min late` : 'Santa departed on time');
    return true;
  }

  inject(type: IncidentType): { ok: boolean; reason: string; id?: number } {
    if (this.phase !== 'operating') return { ok: false, reason: 'The sleigh has already finished loading.' };
    if (this.incidents.some((i) => i.active && i.type === type)) return { ok: false, reason: 'This incident is already active.' };
    if (type === 'energy_crisis') {
      const g2 = this.gens.find((g) => g.id === 'G2');
      if (!g2) return { ok: false, reason: 'Generator missing' };
      g2.status = 'failed';
      g2.repair = 0;
      g2.output = 0;
      // Cold night: the wind dies down as the generator fails.
      for (let i = Math.floor(this.simMinute); i < Math.floor(this.simMinute) + 40 && i < this.wind.length; i++) {
        this.wind[i] = Math.min(this.wind[i] ?? 9, 6.5);
      }
    } else if (type === 'factory_breakdown') {
      this.facs.factory.health = 0.32;
      this.facs.factory.repairScale = 0.6;
    } else {
      this.facs.wrapping.health = 0.4;
      this.facs.wrapping.repairScale = 0.45;
    }
    const inc: Incident = { id: ++this.incidentSeq, type, title: INCIDENT_TITLES[type], startedMinute: this.simMinute, active: true };
    this.incidents.push(inc);
    this.log(`Incident: ${inc.title}`);
    this.sim.onIncident?.({ id: inc.id, type, minute: this.simMinute, title: inc.title });
    return { ok: true, reason: 'Injected', id: inc.id };
  }

  private poolCount(p: WorkerPool) {
    if (p === 'energy') return this.energyWorkers;
    if (p === 'standby') return this.standby;
    return this.facs[p].workers;
  }
  private poolMax(p: WorkerPool) {
    if (p === 'energy') return 60;
    if (p === 'standby') return 1000;
    return Math.round(this.facs[p].cfg.nominalWorkers * 1.5);
  }
  private setPool(p: WorkerPool, v: number) {
    if (p === 'energy') this.energyWorkers = v;
    else if (p === 'standby') this.standby = v;
    else this.facs[p].workers = v;
  }

  validate(a: RecoveryAction): ActionValidation {
    const ok = (reason: string): ActionValidation => ({ action: a, valid: true, reason });
    const no = (reason: string): ActionValidation => ({ action: a, valid: false, reason });
    if (this.phase === 'departed') return no('Santa has already departed.');
    switch (a.type) {
      case 'activate_battery':
        if (this.battery.active) return no('Battery reserve is already discharging.');
        if (this.battery.charge < SCENARIO.battery.capacity * 0.05) return no('Battery charge is below 5%.');
        return ok(`Battery holds ${Math.round(this.battery.charge)} kWh, up to ${SCENARIO.battery.maxRate} kW.`);
      case 'start_backup_generator': {
        const g4 = this.gens.find((g) => g.kind === 'backup');
        if (!g4 || g4.status !== 'standby') return no('Backup generator is not on standby.');
        return ok(`Adds ${g4.rated} kW after a 5 minute start-up.`);
      }
      case 'shutdown_consumer':
      case 'restore_consumer': {
        const c = this.consumers.find((x) => x.id === a.consumerId);
        if (!c) return no(`Unknown consumer "${a.consumerId}".`);
        if (a.type === 'shutdown_consumer' && !c.enabled) return no(`${c.name} is already off.`);
        if (a.type === 'restore_consumer' && c.enabled) return no(`${c.name} is already on.`);
        return ok(a.type === 'shutdown_consumer' ? `Frees ${c.demand} kW. ${c.effect}.` : `Uses ${c.demand} kW.`);
      }
      case 'set_power_cap': {
        const f = this.facs[a.facilityId];
        if (!f) return no('Unknown facility.');
        if (a.capKw === null) return ok(`Removes the power cap on ${f.cfg.name}.`);
        const max = f.cfg.fullKw + (f.cfg.reserve?.extraKw ?? 0);
        if (!Number.isFinite(a.capKw) || a.capKw < f.cfg.idleKw || a.capKw > max) return no(`Cap must be between ${f.cfg.idleKw} and ${max} kW.`);
        return ok(`${f.cfg.name} limited to ${Math.round(a.capKw)} kW (${Math.round((a.capKw / f.cfg.fullKw) * 100)}% of full draw).`);
      }
      case 'set_power_priority': {
        const set = new Set(a.order);
        if (a.order.length !== 4 || set.size !== 4 || !PROCESS_IDS.every((id) => set.has(id))) return no('Order must list each facility exactly once.');
        return ok(`Power is shed in reverse order: ${[...a.order].reverse().join(' → ')}.`);
      }
      case 'reallocate_workers': {
        if (a.from === a.to) return no('Source and target are the same.');
        if (!Number.isInteger(a.count) || a.count < 1) return no('Count must be a positive whole number.');
        const have = this.poolCount(a.from);
        if (a.count > have) return no(`Only ${have} elves available in ${a.from}.`);
        const room = this.poolMax(a.to) - this.poolCount(a.to);
        if (a.count > room) return no(`${a.to} can take at most ${room} more elves.`);
        return ok(`Moves ${a.count} elves from ${a.from} to ${a.to}.`);
      }
      case 'activate_reserve_line': {
        const f = this.facs[a.facilityId];
        if (!f?.cfg.reserve) return no('No reserve capacity at this facility.');
        if (f.reserve !== 'off') return no('Reserve capacity is already active.');
        return ok(`+${Math.round(f.cfg.reserve.capacityBoost * 100)}% capacity after ${f.cfg.reserve.spinUp} min, +${f.cfg.reserve.extraKw} kW demand.`);
      }
      case 'set_active_sleds':
        if (!Number.isInteger(a.count) || a.count < 1 || a.count > SCENARIO.sleds.total) return no(`Active sleds must be 1-${SCENARIO.sleds.total}.`);
        if (a.count === this.activeSleds) return no(`${a.count} sleds are already active.`);
        return ok(`Fleet set to ${a.count} of ${SCENARIO.sleds.total} cargo sleds.`);
    }
    return no('Unsupported action.');
  }

  apply(a: RecoveryAction): ActionValidation {
    const v = this.validate(a);
    if (!v.valid) return v;
    switch (a.type) {
      case 'activate_battery':
        this.battery.active = true;
        this.log('Battery reserve discharging');
        break;
      case 'start_backup_generator': {
        const g4 = this.gens.find((g) => g.kind === 'backup');
        if (g4) {
          g4.status = 'starting';
          g4.startIn = 5;
        }
        this.log('Backup generator starting');
        break;
      }
      case 'shutdown_consumer':
      case 'restore_consumer': {
        const c = this.consumers.find((x) => x.id === a.consumerId);
        if (c) c.enabled = a.type === 'restore_consumer';
        if (c) this.log(`${c.name} ${c.enabled ? 'restored' : 'shut down'}`);
        break;
      }
      case 'set_power_cap':
        this.facs[a.facilityId].powerCap = a.capKw;
        break;
      case 'set_power_priority':
        a.order.forEach((id, i) => (this.facs[id].priority = i + 1));
        this.log(`Power priority: ${a.order.join(' > ')}`);
        break;
      case 'reallocate_workers':
        this.setPool(a.from, this.poolCount(a.from) - a.count);
        this.setPool(a.to, this.poolCount(a.to) + a.count);
        this.log(`${a.count} elves moved from ${a.from} to ${a.to}`);
        break;
      case 'activate_reserve_line': {
        const f = this.facs[a.facilityId];
        f.reserve = 'spinning';
        f.reserveTimer = f.cfg.reserve?.spinUp ?? 5;
        this.log(`${f.cfg.name} reserve capacity spinning up`);
        break;
      }
      case 'set_active_sleds':
        this.activeSleds = a.count;
        this.log(`Cargo fleet set to ${a.count} sleds`);
        break;
    }
    return v;
  }

  // ---------- views ----------
  private facSnap(id: ProcessId): FacilitySnapshot {
    const f = this.facs[id];
    return {
      id,
      name: f.cfg.name,
      capacity: round(f.capacity),
      nominalCapacity: f.cfg.baseCapacity,
      throughput: round(f.thrEma),
      inputQueue: Math.round(id === 'factory' ? this.raw : f.inQ),
      inputCap: id === 'factory' ? SCENARIO.rawMaterials : f.cfg.inputCap,
      outputQueue: Math.round(id === 'terminal' ? this.loaded : f.outQ),
      outputCap: id === 'terminal' ? SCENARIO.requiredGifts : f.cfg.outputCap,
      processed: Math.round(f.processed),
      workers: f.workers,
      nominalWorkers: f.cfg.nominalWorkers,
      health: round(f.health, 3),
      powerDemand: round(f.demand),
      powerAllocated: round(f.alloc),
      powerRatio: round(f.ratio, 3),
      powerCap: f.powerCap,
      priority: f.priority,
      reserveLine: f.reserve,
      status: f.status,
      activity: round(f.activity, 3),
    };
  }

  snapshot(persistence: SimSnapshot['persistence']): SimSnapshot {
    this.seq++;
    const total = this.totalGifts();
    return {
      runId: this.runId,
      seq: this.seq,
      simMinute: round(this.simMinute, 3),
      startClock: SCENARIO.startClock,
      deadlineMinute: SCENARIO.deadlineMinute,
      speed: this.speed,
      paused: this.paused,
      phase: this.phase,
      launchMinute: this.launchMinute,
      requiredGifts: SCENARIO.requiredGifts,
      loaded: Math.round(this.loaded),
      rawMaterials: Math.round(this.raw),
      facilities: {
        factory: this.facSnap('factory'),
        wrapping: this.facSnap('wrapping'),
        warehouse: this.facSnap('warehouse'),
        terminal: this.facSnap('terminal'),
      },
      belts: this.belts.map((b) => ({ id: b.id, capacity: SCENARIO.belts.capacity, rate: round(b.rate), slots: b.slots.map((s) => Math.round(s)), moving: b.moving })),
      sleds: this.sleds.map((s) => ({ id: s.id, state: s.state, progress: round(s.progress, 3), load: Math.round(s.load) })),
      activeSleds: this.activeSleds,
      totalSleds: SCENARIO.sleds.total,
      sledCapacity: SCENARIO.sleds.capacity,
      dockStaging: Math.round(this.facs.warehouse.outQ),
      energy: {
        generators: this.gens.map((g) => ({ id: g.id, name: g.name, kind: g.kind, rated: g.rated, output: round(g.output), status: g.status, heat: round(g.heat, 3), repair: round(g.repair, 3), startIn: round(g.startIn, 2) })),
        wind: { output: round(this.windOut), capacity: SCENARIO.wind.capacity, speed: round(this.windSpeed, 2) },
        battery: { charge: round(this.battery.charge), capacity: SCENARIO.battery.capacity, maxRate: SCENARIO.battery.maxRate, active: this.battery.active, output: round(this.battery.output) },
        supply: round(this.supply),
        demand: round(this.demandTotal),
        availability: round(this.availability, 3),
        shedKw: round(this.shedKw),
        consumers: this.consumers.map((c) => ({ ...c, supplied: round(c.supplied) })),
        workers: this.energyWorkers,
      },
      incidents: this.incidents.map((i): IncidentSnapshot => ({ ...i })),
      projectedFinishMinute: this.projectedFinish === null ? null : round(this.projectedFinish, 1),
      projectedDelay: this.projectedDelay === null ? null : round(this.projectedDelay, 1),
      bottleneck: this.bottleneck,
      needsIntervention:
        this.phase === 'operating' &&
        ((this.projectedDelay ?? 0) > 0.5 || this.incidents.some((i) => i.active) || this.availability < 0.97),
      workersStandby: this.standby,
      conservation: { total: Math.round(total), expected: Math.round(this.expectedTotal) },
      persistence,
      lastIntervention: this.lastIntervention,
    };
  }

  telemetry(): TelemetryRecord {
    const fac = (id: ProcessId): TelemetryRecord['facilities'][ProcessId] => {
      const f = this.facs[id];
      return {
        thr: round(f.thrEma),
        cap: round(f.capacity),
        inQ: Math.round(id === 'factory' ? this.raw : f.inQ),
        outQ: Math.round(id === 'terminal' ? this.loaded : f.outQ),
        power: round(f.ratio, 2),
        health: round(f.health, 2),
        workers: f.workers,
        status: f.status,
      };
    };
    const facilities: TelemetryRecord['facilities'] = { factory: fac('factory'), wrapping: fac('wrapping'), warehouse: fac('warehouse'), terminal: fac('terminal') };
    return {
      minute: Math.floor(this.simMinute),
      availability: round(this.availability, 3),
      supplyKw: round(this.supply),
      demandKw: round(this.demandTotal),
      loaded: Math.round(this.loaded),
      facilities,
      generators: Object.fromEntries(this.gens.map((g) => [g.id, g.status])),
      projectedDelay: this.projectedDelay === null ? null : round(this.projectedDelay, 1),
    };
  }

  /** Serializable full state for persistence. */
  serialize() {
    return {
      simMinute: this.simMinute,
      speed: this.speed,
      phase: this.phase,
      launchMinute: this.launchMinute,
      loaded: this.loaded,
      raw: this.raw,
      facs: Object.fromEntries(PROCESS_IDS.map((id) => {
        const { cfg: _cfg, ...rest } = this.facs[id];
        return [id, rest];
      })),
      gens: this.gens,
      consumers: this.consumers,
      battery: this.battery,
      energyWorkers: this.energyWorkers,
      standby: this.standby,
      belts: this.belts,
      sleds: this.sleds,
      activeSleds: this.activeSleds,
      incidents: this.incidents,
      incidentSeq: this.incidentSeq,
      wind: this.wind.slice(Math.floor(this.simMinute), Math.floor(this.simMinute) + 60),
      events: this.events,
    };
  }

  /** Restores state written by serialize(); unknown or malformed parts keep the scenario defaults. */
  restore(data: unknown) {
    if (!data || typeof data !== 'object') return;
    const d: Record<string, unknown> = { ...data };
    const num = (v: unknown, fb: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
    this.simMinute = num(d.simMinute, 0);
    this.speed = num(d.speed, 1);
    this.loaded = num(d.loaded, this.loaded);
    this.raw = num(d.raw, this.raw);
    if (d.phase === 'operating' || d.phase === 'ready' || d.phase === 'departed') this.phase = d.phase;
    this.launchMinute = typeof d.launchMinute === 'number' ? d.launchMinute : null;
    this.energyWorkers = num(d.energyWorkers, this.energyWorkers);
    this.standby = num(d.standby, this.standby);
    this.activeSleds = num(d.activeSleds, this.activeSleds);
    this.incidentSeq = num(d.incidentSeq, 0);
    const isObj = (v: unknown): v is object => !!v && typeof v === 'object';
    /** Merge saved fields into each existing element so the shapes stay those of the scenario defaults. */
    const mergeAll = (target: object[], src: unknown) => {
      if (!Array.isArray(src) || src.length !== target.length) return;
      target.forEach((t, i) => {
        const v: unknown = src[i];
        if (isObj(v)) Object.assign(t, v);
      });
    };
    const facs = d.facs;
    if (isObj(facs)) {
      for (const id of PROCESS_IDS) {
        const v: unknown = Reflect.get(facs, id);
        if (isObj(v)) Object.assign(this.facs[id], v, { cfg: this.facs[id].cfg });
      }
    }
    mergeAll(this.gens, d.gens);
    mergeAll(this.consumers, d.consumers);
    if (isObj(d.battery)) Object.assign(this.battery, d.battery);
    mergeAll(this.belts, d.belts);
    mergeAll(this.sleds, d.sleds);
    if (Array.isArray(d.incidents)) {
      this.incidents = d.incidents.filter(isObj).map((v) => {
        const inc: Incident = { id: 0, type: 'energy_crisis', title: '', startedMinute: 0, active: false };
        return Object.assign(inc, v);
      });
    }
    if (Array.isArray(d.events)) {
      this.events = d.events.filter(isObj).map((v) => {
        const ev: { minute: number; text: string } = { minute: 0, text: '' };
        return Object.assign(ev, v);
      });
    }
    if (Array.isArray(d.wind)) {
      d.wind.forEach((w: unknown, i) => {
        if (typeof w === 'number') this.wind[Math.floor(this.simMinute) + i] = w;
      });
    }
    this.nextTelemetry = Math.floor(this.simMinute) + 1;
    this.updateWind();
    this.project();
  }
}
