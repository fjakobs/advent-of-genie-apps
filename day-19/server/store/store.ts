/**
 * Durable storage in the app's Lakebase database (schema `poker`). Runs as the app service principal.
 * Events are the source of truth for replay and analytics; memories are kept per evaluation participant.
 */
import type {
  EvaluationConfig,
  EvaluationStatus,
  EvaluationSummary,
  GameEvent,
  GameStatus,
  GameSummary,
  Memory,
  MemoryEventRecord,
  StoredEvent,
  Visibility,
} from '../../shared/types/poker';

export interface Db {
  query<T extends { [column: string]: unknown }>(text: string, values?: unknown[]): Promise<{ rows: T[] }>;
}

type EvalRow = {
  id: string;
  config: EvaluationConfig;
  status: EvaluationStatus;
  created_at: Date;
  started_at: Date | null;
  ended_at: Date | null;
  deadline: Date | null;
  error: string | null;
  games_completed: number;
  games_incomplete: number;
  current_game_id: string | null;
  note_counts: Record<string, number> | null;
};

type GameRow = {
  id: string;
  evaluation_id: string;
  game_no: number;
  seed: string;
  status: GameStatus;
  started_at: Date;
  ended_at: Date | null;
  hands_played: number;
  seats: string[];
  final_stacks: Record<string, number> | null;
  winner_ids: string[] | null;
  incomplete_reason: string | null;
};

type EventRow = { game_id: string; seq: number; ts: string; visibility: Visibility; event: GameEvent };

type MemoryRow = {
  id: string;
  participant_id: string;
  header: string;
  body: string;
  created_at: Date;
  updated_at: Date;
  game_no: number;
  read_count: number;
};

type MemoryEventRow = {
  id: string;
  evaluation_id: string;
  participant_id: string;
  memory_id: string;
  op: MemoryEventRecord['op'];
  header: string | null;
  body: string | null;
  game_no: number;
  ts: Date;
};

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export class Store {
  constructor(private readonly db: Db) {}

  async migrate() {
    await this.db.query(`CREATE SCHEMA IF NOT EXISTS poker`);
    await this.db.query(`CREATE TABLE IF NOT EXISTS poker.evaluations (
      id text PRIMARY KEY,
      config jsonb NOT NULL,
      status text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      started_at timestamptz,
      ended_at timestamptz,
      deadline timestamptz,
      error text,
      current_game_id text
    )`);
    await this.db.query(`CREATE TABLE IF NOT EXISTS poker.games (
      id text PRIMARY KEY,
      evaluation_id text NOT NULL REFERENCES poker.evaluations(id),
      game_no int NOT NULL,
      seed text NOT NULL,
      status text NOT NULL,
      started_at timestamptz NOT NULL DEFAULT now(),
      ended_at timestamptz,
      hands_played int NOT NULL DEFAULT 0,
      seats jsonb NOT NULL,
      final_stacks jsonb,
      winner_ids jsonb,
      incomplete_reason text
    )`);
    await this.db.query(`CREATE INDEX IF NOT EXISTS games_eval_idx ON poker.games (evaluation_id, game_no)`);
    await this.db.query(`CREATE TABLE IF NOT EXISTS poker.events (
      game_id text NOT NULL,
      seq int NOT NULL,
      ts bigint NOT NULL,
      type text NOT NULL,
      visibility jsonb NOT NULL,
      event jsonb NOT NULL,
      PRIMARY KEY (game_id, seq)
    )`);
    await this.db.query(`CREATE TABLE IF NOT EXISTS poker.memories (
      evaluation_id text NOT NULL,
      participant_id text NOT NULL,
      id text NOT NULL,
      header text NOT NULL,
      body text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      game_no int NOT NULL,
      read_count int NOT NULL DEFAULT 0,
      PRIMARY KEY (evaluation_id, participant_id, id)
    )`);
    await this.db.query(`CREATE TABLE IF NOT EXISTS poker.memory_events (
      id bigserial PRIMARY KEY,
      evaluation_id text NOT NULL,
      participant_id text NOT NULL,
      memory_id text NOT NULL,
      op text NOT NULL,
      header text,
      body text,
      game_no int NOT NULL,
      ts timestamptz NOT NULL DEFAULT now()
    )`);
    await this.db.query(`CREATE INDEX IF NOT EXISTS memory_events_eval_idx ON poker.memory_events (evaluation_id, participant_id)`);
  }

  /** Anything still marked live after a restart was cut off: record it honestly. */
  async markInterrupted() {
    await this.db.query(
      `UPDATE poker.games SET status = 'incomplete', ended_at = now(), incomplete_reason = 'Server restarted during the game'
       WHERE status = 'running'`,
    );
    await this.db.query(
      `UPDATE poker.evaluations SET status = 'interrupted', ended_at = now(), error = 'Server restarted while the evaluation was running'
       WHERE status IN ('pending', 'running', 'paused', 'stopping')`,
    );
  }

  /* ---------------- evaluations ---------------- */

  async createEvaluation(id: string, config: EvaluationConfig) {
    await this.db.query(`INSERT INTO poker.evaluations (id, config, status) VALUES ($1, $2, 'pending')`, [id, JSON.stringify(config)]);
  }

  async updateEvaluation(
    id: string,
    patch: Partial<{ status: EvaluationStatus; started_at: Date; ended_at: Date; deadline: Date | null; error: string | null; current_game_id: string | null }>,
  ) {
    // Fixed statement: each column changes only when its flag is set, so nulls can be written on purpose.
    await this.db.query(
      `UPDATE poker.evaluations SET
         status = CASE WHEN $2 THEN $3 ELSE status END,
         started_at = CASE WHEN $4 THEN $5::timestamptz ELSE started_at END,
         ended_at = CASE WHEN $6 THEN $7::timestamptz ELSE ended_at END,
         deadline = CASE WHEN $8 THEN $9::timestamptz ELSE deadline END,
         error = CASE WHEN $10 THEN $11 ELSE error END,
         current_game_id = CASE WHEN $12 THEN $13 ELSE current_game_id END
       WHERE id = $1`,
      [
        id,
        'status' in patch, patch.status ?? null,
        'started_at' in patch, patch.started_at ?? null,
        'ended_at' in patch, patch.ended_at ?? null,
        'deadline' in patch, patch.deadline ?? null,
        'error' in patch, patch.error ?? null,
        'current_game_id' in patch, patch.current_game_id ?? null,
      ],
    );
  }

  private evalSelect = `SELECT e.*,
      (SELECT count(*)::int FROM poker.games g WHERE g.evaluation_id = e.id AND g.status = 'completed') AS games_completed,
      (SELECT count(*)::int FROM poker.games g WHERE g.evaluation_id = e.id AND g.status = 'incomplete') AS games_incomplete,
      (SELECT jsonb_object_agg(n.participant_id, n.c) FROM (
        SELECT m.participant_id, count(*)::int AS c FROM poker.memories m WHERE m.evaluation_id = e.id GROUP BY m.participant_id
      ) n) AS note_counts
    FROM poker.evaluations e`;

  private toEval(r: EvalRow): EvaluationSummary {
    return {
      id: r.id,
      config: r.config,
      status: r.status,
      createdAt: r.created_at.toISOString(),
      startedAt: iso(r.started_at),
      endedAt: iso(r.ended_at),
      deadline: iso(r.deadline),
      gamesCompleted: r.games_completed,
      gamesIncomplete: r.games_incomplete,
      currentGameId: r.current_game_id,
      error: r.error,
      noteCounts: r.note_counts ?? {},
    };
  }

  async listEvaluations(limit = 50): Promise<EvaluationSummary[]> {
    const { rows } = await this.db.query<EvalRow>(`${this.evalSelect} ORDER BY e.created_at DESC LIMIT $1`, [limit]);
    return rows.map((r) => this.toEval(r));
  }

  async getEvaluation(id: string): Promise<EvaluationSummary | null> {
    const { rows } = await this.db.query<EvalRow>(`${this.evalSelect} WHERE e.id = $1`, [id]);
    const r = rows[0];
    return r ? this.toEval(r) : null;
  }

  /* ---------------- games ---------------- */

  async createGame(g: { id: string; evaluationId: string; gameNo: number; seed: string; seats: string[] }) {
    await this.db.query(
      `INSERT INTO poker.games (id, evaluation_id, game_no, seed, status, seats) VALUES ($1, $2, $3, $4, 'running', $5)`,
      [g.id, g.evaluationId, g.gameNo, g.seed, JSON.stringify(g.seats)],
    );
  }

  async finishGame(
    id: string,
    r: { status: GameStatus; handsPlayed: number; finalStacks: Record<string, number>; winnerIds: string[]; incompleteReason: string | null },
  ) {
    await this.db.query(
      `UPDATE poker.games SET status = $2, ended_at = now(), hands_played = $3, final_stacks = $4, winner_ids = $5, incomplete_reason = $6 WHERE id = $1`,
      [id, r.status, r.handsPlayed, JSON.stringify(r.finalStacks), JSON.stringify(r.winnerIds), r.incompleteReason],
    );
  }

  async setHandsPlayed(id: string, hands: number) {
    await this.db.query(`UPDATE poker.games SET hands_played = $2 WHERE id = $1`, [id, hands]);
  }

  private toGame(r: GameRow): GameSummary {
    return {
      id: r.id,
      evaluationId: r.evaluation_id,
      gameNo: r.game_no,
      seed: r.seed,
      status: r.status,
      startedAt: r.started_at.toISOString(),
      endedAt: iso(r.ended_at),
      handsPlayed: r.hands_played,
      seats: r.seats,
      finalStacks: r.final_stacks,
      winnerIds: r.winner_ids ?? [],
      incompleteReason: r.incomplete_reason,
    };
  }

  async listGames(evaluationId: string): Promise<GameSummary[]> {
    const { rows } = await this.db.query<GameRow>(`SELECT * FROM poker.games WHERE evaluation_id = $1 ORDER BY game_no`, [evaluationId]);
    return rows.map((r) => this.toGame(r));
  }

  async getGame(id: string): Promise<GameSummary | null> {
    const { rows } = await this.db.query<GameRow>(`SELECT * FROM poker.games WHERE id = $1`, [id]);
    const r = rows[0];
    return r ? this.toGame(r) : null;
  }

  /* ---------------- events ---------------- */

  async insertEvents(events: StoredEvent[]) {
    if (!events.length) return;
    await this.db.query(
      `INSERT INTO poker.events (game_id, seq, ts, type, visibility, event)
       SELECT * FROM unnest($1::text[], $2::int[], $3::bigint[], $4::text[], $5::jsonb[], $6::jsonb[])
       ON CONFLICT DO NOTHING`,
      [
        events.map((e) => e.gameId),
        events.map((e) => e.seq),
        events.map((e) => e.ts),
        events.map((e) => e.event.type),
        events.map((e) => JSON.stringify(e.visibility)),
        events.map((e) => JSON.stringify(e.event)),
      ],
    );
  }

  async gameEvents(gameId: string, fromSeq = 0): Promise<StoredEvent[]> {
    const { rows } = await this.db.query<EventRow>(
      `SELECT game_id, seq, ts::text AS ts, visibility, event FROM poker.events WHERE game_id = $1 AND seq >= $2 ORDER BY seq`,
      [gameId, fromSeq],
    );
    return rows.map((r) => ({ gameId: r.game_id, seq: r.seq, ts: Number(r.ts), visibility: r.visibility, event: r.event }));
  }

  /** All events of an evaluation, optionally filtered to types (for analytics). */
  async evaluationEvents(evaluationId: string, types: string[]): Promise<StoredEvent[]> {
    const { rows } = await this.db.query<EventRow>(
      `SELECT ev.game_id, ev.seq, ev.ts::text AS ts, ev.visibility, ev.event
       FROM poker.events ev JOIN poker.games g ON g.id = ev.game_id
       WHERE g.evaluation_id = $1 AND ev.type = ANY($2)
       ORDER BY g.game_no, ev.seq`,
      [evaluationId, types],
    );
    return rows.map((r) => ({ gameId: r.game_id, seq: r.seq, ts: Number(r.ts), visibility: r.visibility, event: r.event }));
  }

  /* ---------------- memories ---------------- */

  async loadMemories(evaluationId: string): Promise<Memory[]> {
    const { rows } = await this.db.query<MemoryRow>(
      `SELECT id, participant_id, header, body, created_at, updated_at, game_no, read_count FROM poker.memories WHERE evaluation_id = $1 ORDER BY created_at`,
      [evaluationId],
    );
    return rows.map((r) => ({
      id: r.id,
      participantId: r.participant_id,
      header: r.header,
      body: r.body,
      createdAt: r.created_at.toISOString(),
      updatedAt: r.updated_at.toISOString(),
      gameNo: r.game_no,
      readCount: r.read_count,
    }));
  }

  async upsertMemory(evaluationId: string, m: Memory) {
    await this.db.query(
      `INSERT INTO poker.memories (evaluation_id, participant_id, id, header, body, created_at, updated_at, game_no, read_count)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (evaluation_id, participant_id, id) DO UPDATE
       SET header = EXCLUDED.header, body = EXCLUDED.body, updated_at = EXCLUDED.updated_at, game_no = EXCLUDED.game_no, read_count = EXCLUDED.read_count`,
      [evaluationId, m.participantId, m.id, m.header, m.body, m.createdAt, m.updatedAt, m.gameNo, m.readCount],
    );
  }

  async deleteMemory(evaluationId: string, participantId: string, id: string) {
    await this.db.query(`DELETE FROM poker.memories WHERE evaluation_id = $1 AND participant_id = $2 AND id = $3`, [evaluationId, participantId, id]);
  }

  async logMemoryEvent(e: Omit<MemoryEventRecord, 'id' | 'ts'>) {
    await this.db.query(
      `INSERT INTO poker.memory_events (evaluation_id, participant_id, memory_id, op, header, body, game_no) VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [e.evaluationId, e.participantId, e.memoryId, e.op, e.header, e.body, e.gameNo],
    );
  }

  async memoryEvents(evaluationId: string): Promise<MemoryEventRecord[]> {
    const { rows } = await this.db.query<MemoryEventRow>(
      `SELECT * FROM poker.memory_events WHERE evaluation_id = $1 ORDER BY id`,
      [evaluationId],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      evaluationId: r.evaluation_id,
      participantId: r.participant_id,
      memoryId: r.memory_id,
      op: r.op,
      header: r.header,
      body: r.body,
      gameNo: r.game_no,
      ts: r.ts.toISOString(),
    }));
  }
}
