import type { TelemetryRecord } from './sim/engine';
import { SCENARIO } from './sim/scenario';

/** Minimal shape of the AppKit Lakebase handle used here. */
export interface Db {
  query: (text: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>> }>;
}


export class Persistence {
  ok = true;
  message = 'Connecting to Lakebase';
  private queue: Array<() => Promise<unknown>> = [];
  private draining = false;

  constructor(private db: Db) {}

  async init() {
    const { rows } = await this.db.query(
      `SELECT CASE WHEN EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'north_pole') THEN has_schema_privilege('north_pole', 'CREATE') ELSE true END AS can_ddl`,
    );
    if (rows[0]?.can_ddl) {
      await this.db.query(`
        CREATE SCHEMA IF NOT EXISTS north_pole;
        CREATE TABLE IF NOT EXISTS north_pole.sim_runs (
          run_id TEXT PRIMARY KEY,
          scenario_seed INT NOT NULL,
          started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          status TEXT NOT NULL DEFAULT 'active'
        );
        CREATE TABLE IF NOT EXISTS north_pole.facility_config (
          run_id TEXT NOT NULL REFERENCES north_pole.sim_runs(run_id) ON DELETE CASCADE,
          facility_id TEXT NOT NULL,
          config JSONB NOT NULL,
          PRIMARY KEY (run_id, facility_id)
        );
        CREATE TABLE IF NOT EXISTS north_pole.sim_state (
          run_id TEXT PRIMARY KEY REFERENCES north_pole.sim_runs(run_id) ON DELETE CASCADE,
          sim_minute DOUBLE PRECISION NOT NULL,
          state JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE TABLE IF NOT EXISTS north_pole.telemetry (
          run_id TEXT NOT NULL REFERENCES north_pole.sim_runs(run_id) ON DELETE CASCADE,
          sim_minute INT NOT NULL,
          availability DOUBLE PRECISION,
          supply_kw DOUBLE PRECISION,
          demand_kw DOUBLE PRECISION,
          loaded INT,
          projected_delay DOUBLE PRECISION,
          detail JSONB NOT NULL,
          recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (run_id, sim_minute)
        );
        CREATE TABLE IF NOT EXISTS north_pole.incidents (
          run_id TEXT NOT NULL REFERENCES north_pole.sim_runs(run_id) ON DELETE CASCADE,
          incident_id INT NOT NULL,
          incident_type TEXT NOT NULL,
          title TEXT NOT NULL,
          sim_minute DOUBLE PRECISION NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (run_id, incident_id)
        );
        CREATE TABLE IF NOT EXISTS north_pole.interventions (
          id SERIAL PRIMARY KEY,
          run_id TEXT NOT NULL REFERENCES north_pole.sim_runs(run_id) ON DELETE CASCADE,
          sim_minute DOUBLE PRECISION NOT NULL,
          source TEXT NOT NULL,
          model TEXT,
          telemetry JSONB,
          diagnosis JSONB,
          plan JSONB NOT NULL,
          validation JSONB,
          applied_at_minute DOUBLE PRECISION,
          applied_result JSONB,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
    }
    this.ok = true;
    this.message = 'Saved to Lakebase';
  }

  async latestActiveRun(): Promise<{ runId: string; state: unknown } | null> {
    const { rows } = await this.db.query(
      `SELECT r.run_id, s.state FROM north_pole.sim_runs r JOIN north_pole.sim_state s USING (run_id)
       WHERE r.status = 'active' ORDER BY s.updated_at DESC LIMIT 1`,
    );
    const row = rows[0];
    return row && typeof row.run_id === 'string' ? { runId: row.run_id, state: row.state } : null;
  }

  /** Writes the synthetic scenario configuration for a new run. */
  async createRun(runId: string) {
    await this.db.query(`UPDATE north_pole.sim_runs SET status = 'archived' WHERE status = 'active'`);
    await this.db.query(`INSERT INTO north_pole.sim_runs (run_id, scenario_seed) VALUES ($1, $2)`, [runId, SCENARIO.seed]);
    const configs: Array<[string, unknown]> = [
      ...SCENARIO.facilities.map((f): [string, unknown] => [f.id, f]),
      ['energy', { generators: SCENARIO.generators, wind: SCENARIO.wind, battery: SCENARIO.battery, consumers: SCENARIO.consumers, overloadLimit: SCENARIO.overloadLimit }],
      ['transport', { belts: SCENARIO.belts, sleds: SCENARIO.sleds }],
      ['scenario', { requiredGifts: SCENARIO.requiredGifts, initialLoaded: SCENARIO.initialLoaded, startClock: SCENARIO.startClock, deadlineMinute: SCENARIO.deadlineMinute, rawMaterials: SCENARIO.rawMaterials, workers: SCENARIO.workers }],
    ];
    for (const [id, cfg] of configs) {
      await this.db.query(`INSERT INTO north_pole.facility_config (run_id, facility_id, config) VALUES ($1, $2, $3)`, [runId, id, JSON.stringify(cfg)]);
    }
  }

  // ---------- fire-and-forget writes, serialized so the simulation loop never waits ----------
  private enqueue(job: () => Promise<unknown>) {
    if (this.queue.length > 200) this.queue.shift();
    this.queue.push(job);
    void this.drain();
  }

  private async drain() {
    if (this.draining) return;
    this.draining = true;
    while (this.queue.length) {
      const job = this.queue.shift();
      if (!job) break;
      try {
        await job();
        if (!this.ok) {
          this.ok = true;
          this.message = 'Saved to Lakebase';
        }
      } catch (err) {
        this.ok = false;
        this.message = 'Lakebase write failed; the simulation keeps running in memory';
        console.error('[persistence]', err instanceof Error ? err.message : err);
      }
    }
    this.draining = false;
  }

  saveState(runId: string, minute: number, state: unknown) {
    this.enqueue(() =>
      this.db.query(
        `INSERT INTO north_pole.sim_state (run_id, sim_minute, state, updated_at) VALUES ($1, $2, $3, NOW())
         ON CONFLICT (run_id) DO UPDATE SET sim_minute = EXCLUDED.sim_minute, state = EXCLUDED.state, updated_at = NOW()`,
        [runId, minute, JSON.stringify(state)],
      ),
    );
  }

  saveTelemetry(runId: string, t: TelemetryRecord) {
    this.enqueue(() =>
      this.db.query(
        `INSERT INTO north_pole.telemetry (run_id, sim_minute, availability, supply_kw, demand_kw, loaded, projected_delay, detail)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (run_id, sim_minute) DO NOTHING`,
        [runId, t.minute, t.availability, t.supplyKw, t.demandKw, t.loaded, t.projectedDelay, JSON.stringify({ facilities: t.facilities, generators: t.generators })],
      ),
    );
  }

  saveIncident(runId: string, i: { id: number; type: string; minute: number; title: string }) {
    this.enqueue(() =>
      this.db.query(
        `INSERT INTO north_pole.incidents (run_id, incident_id, incident_type, title, sim_minute) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
        [runId, i.id, i.type, i.title, i.minute],
      ),
    );
  }

  /** Awaited: the intervention id links the plan to its later application. */
  async createIntervention(row: { runId: string; minute: number; source: string; model: string | null; telemetry: unknown; diagnosis: unknown; plan: unknown; validation: unknown }): Promise<number> {
    const { rows } = await this.db.query(
      `INSERT INTO north_pole.interventions (run_id, sim_minute, source, model, telemetry, diagnosis, plan, validation)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [row.runId, row.minute, row.source, row.model, JSON.stringify(row.telemetry), JSON.stringify(row.diagnosis), JSON.stringify(row.plan), JSON.stringify(row.validation)],
    );
    const id = rows[0]?.id;
    if (typeof id !== 'number') throw new Error('Intervention insert returned no id');
    return id;
  }

  async getInterventionPlan(id: number, runId: string): Promise<unknown> {
    const { rows } = await this.db.query(`SELECT plan FROM north_pole.interventions WHERE id = $1 AND run_id = $2`, [id, runId]);
    return rows[0]?.plan ?? null;
  }

  markApplied(id: number, minute: number, result: unknown) {
    this.enqueue(() =>
      this.db.query(`UPDATE north_pole.interventions SET applied_at_minute = $2, applied_result = $3 WHERE id = $1`, [id, minute, JSON.stringify(result)]),
    );
  }
}
