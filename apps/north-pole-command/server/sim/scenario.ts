import type { ProcessId } from '../../shared/sim-types';

/** Static, reproducible configuration of the Christmas Eve demo scenario. */
export interface FacilityConfig {
  id: ProcessId;
  name: string;
  baseCapacity: number; // gifts/min at nominal workers, full power, full health
  nominalWorkers: number;
  idleKw: number;
  fullKw: number;
  inputCap: number;
  outputCap: number;
  priority: number; // power priority, 1 = last to be shed
  reserve: { capacityBoost: number; extraKw: number; spinUp: number } | null;
}

export const SCENARIO = {
  seed: 1224,
  startClock: 21 * 60, // 21:00 on Christmas Eve
  deadlineMinute: 180, // departure at 00:00
  requiredGifts: 40_000,
  initialLoaded: 17_400,
  dt: 0.25,
  facilities: [
    { id: 'factory', name: 'Toy Factory', baseCapacity: 150, nominalWorkers: 150, idleKw: 90, fullKw: 470, inputCap: 0, outputCap: 2400, priority: 4, reserve: { capacityBoost: 0.35, extraKw: 150, spinUp: 6 } },
    { id: 'wrapping', name: 'Wrapping Center', baseCapacity: 160, nominalWorkers: 110, idleKw: 60, fullKw: 290, inputCap: 3200, outputCap: 2200, priority: 3, reserve: { capacityBoost: 0.4, extraKw: 80, spinUp: 4 } },
    { id: 'warehouse', name: 'Distribution Warehouse', baseCapacity: 175, nominalWorkers: 70, idleKw: 50, fullKw: 210, inputCap: 9000, outputCap: 1400, priority: 2, reserve: null },
    { id: 'terminal', name: 'Sleigh Launch Terminal', baseCapacity: 170, nominalWorkers: 50, idleKw: 40, fullKw: 170, inputCap: 2200, outputCap: 0, priority: 1, reserve: null },
  ] satisfies FacilityConfig[],
  initialQueues: {
    factoryOut: 320,
    wrappingIn: 520,
    wrappingOut: 260,
    warehouseIn: 1900,
    warehouseOut: 380,
    terminalIn: 340,
    beltFill: 34, // gifts per belt slot
  },
  workers: { energy: 12, standby: 30 },
  generators: [
    { id: 'G1', name: 'Generator 1', kind: 'main' as const, rated: 440, thermal: 0.9 },
    { id: 'G2', name: 'Generator 2', kind: 'main' as const, rated: 440, thermal: 1.0 },
    { id: 'G3', name: 'Generator 3', kind: 'main' as const, rated: 440, thermal: 1.25 },
    { id: 'G4', name: 'Backup Generator', kind: 'backup' as const, rated: 320, thermal: 1.0 },
  ],
  overloadLimit: 1.15,
  wind: { capacity: 300 },
  battery: { capacity: 5200, maxRate: 420, initialCharge: 4600, chargeRate: 160 },
  consumers: [
    { id: 'snowmelt', name: 'Road snow-melt heaters', demand: 80, effect: 'Off: cargo sleds travel 35% slower' },
    { id: 'canteen', name: 'Cocoa canteen', demand: 60, effect: 'Off: elves work 4% slower' },
    { id: 'decor', name: 'Campus decorations', demand: 90, effect: 'Off: no operational impact' },
  ],
  consumerPriority: new Map<string, number>([['snowmelt', 5], ['canteen', 6], ['decor', 7]]),
  belts: { capacity: 230, slots: 12 },
  sleds: { total: 11, active: 8, capacity: 160, travel: 2.6, bays: 2, loadRate: 95, unloadRate: 130 },
  rawMaterials: 23_600,
};

/** Small deterministic PRNG so every reset replays the same night. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Synthetic wind speed (m/s) for every simulated minute, generated from the seed. */
export function windProfile(seed: number, minutes: number): number[] {
  const rnd = mulberry32(seed * 7 + 3);
  const out: number[] = [];
  let v = 9;
  for (let i = 0; i <= minutes; i++) {
    v += (rnd() - 0.5) * 0.9 + (9.5 - v) * 0.04;
    v = Math.max(6, Math.min(15, v));
    out.push(Math.round(v * 100) / 100);
  }
  return out;
}
