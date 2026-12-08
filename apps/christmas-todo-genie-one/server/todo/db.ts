import { z } from 'zod';
import {
  categorySchema,
  prioritySchema,
  statusSchema,
  type AddSubtasks,
  type Category,
  type FieldUpdate,
  type NewTask,
  type PgClient,
  type PgPool,
  type Subtask,
  type Task,
  type TaskPatch,
} from './types';

export async function ensureSchema(pool: PgPool): Promise<void> {
  await pool.query(`CREATE SCHEMA IF NOT EXISTS xmas_todo`);
  await pool.query(`CREATE TABLE IF NOT EXISTS xmas_todo.tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    priority TEXT NOT NULL,
    due_date DATE,
    estimate_minutes INT NOT NULL DEFAULT 30,
    status TEXT NOT NULL DEFAULT 'todo',
    notes TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS tasks_user_idx ON xmas_todo.tasks (user_id)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS xmas_todo.subtasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES xmas_todo.tasks(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    done BOOLEAN NOT NULL DEFAULT false,
    position INT NOT NULL DEFAULT 0
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS subtasks_user_idx ON xmas_todo.subtasks (user_id)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS xmas_todo.user_preferences (
    user_id TEXT PRIMARY KEY,
    available_minutes_default INT NOT NULL DEFAULT 60,
    settings JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS xmas_todo.change_history (
    id BIGSERIAL PRIMARY KEY,
    user_id TEXT NOT NULL,
    batch_id UUID NOT NULL,
    description TEXT NOT NULL,
    task_id UUID NOT NULL,
    before JSONB,
    after JSONB,
    undone BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`);
  await pool.query(`CREATE INDEX IF NOT EXISTS history_user_idx ON xmas_todo.change_history (user_id, id DESC)`);
  await pool.query(`CREATE TABLE IF NOT EXISTS xmas_todo.milestones (
    user_id TEXT NOT NULL,
    milestone_key TEXT NOT NULL,
    achieved_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, milestone_key)
  )`);
}

// ---------- Row mapping ----------

const taskRowSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: z.string(),
  priority: z.string(),
  due_date: z.string().nullable(),
  status: z.string(),
  estimate_minutes: z.coerce.number(),
  notes: z.string().nullable(),
});

const subtaskRowSchema = z.object({
  id: z.string(),
  task_id: z.string(),
  title: z.string(),
  done: z.boolean(),
  position: z.coerce.number(),
});

function toTask(row: unknown): Task {
  const r = taskRowSchema.parse(row);
  const cat = categorySchema.safeParse(r.category);
  const pri = prioritySchema.safeParse(r.priority);
  const st = statusSchema.safeParse(r.status);
  return {
    id: r.id,
    title: r.title,
    category: cat.success ? cat.data : 'Other',
    priority: pri.success ? pri.data : 'medium',
    dueDate: r.due_date,
    status: st.success ? st.data : 'todo',
    estimateMinutes: Number.isFinite(r.estimate_minutes) ? r.estimate_minutes : 0,
    notes: r.notes ?? '',
  };
}

function toSubtask(row: unknown): Subtask {
  const r = subtaskRowSchema.parse(row);
  return { id: r.id, taskId: r.task_id, title: r.title, done: r.done, position: r.position };
}


type Queryable = Pick<PgClient, 'query'>;

export async function listTasks(db: Queryable, userId: string): Promise<Task[]> {
  const r = await db.query(
    `SELECT id::text AS id, title, category, priority, to_char(due_date, 'YYYY-MM-DD') AS due_date, status, estimate_minutes, notes FROM xmas_todo.tasks WHERE user_id = $1 ORDER BY due_date NULLS LAST, created_at`,
    [userId],
  );
  return r.rows.map(toTask);
}

export async function listSubtasks(db: Queryable, userId: string): Promise<Subtask[]> {
  const r = await db.query(
    `SELECT id::text AS id, task_id::text AS task_id, title, done, position FROM xmas_todo.subtasks WHERE user_id = $1 ORDER BY task_id, position`,
    [userId],
  );
  return r.rows.map(toSubtask);
}

export async function getPreferences(db: Queryable, userId: string): Promise<{ availableMinutes: number }> {
  const r = await db.query(
    `SELECT available_minutes_default FROM xmas_todo.user_preferences WHERE user_id = $1`,
    [userId],
  );
  const row = z.object({ available_minutes_default: z.coerce.number() }).safeParse(r.rows[0]);
  return { availableMinutes: row.success ? row.data.available_minutes_default : 60 };
}

export async function setAvailableMinutes(db: Queryable, userId: string, minutes: number): Promise<void> {
  await db.query(
    `INSERT INTO xmas_todo.user_preferences (user_id, available_minutes_default) VALUES ($1, $2)
     ON CONFLICT (user_id) DO UPDATE SET available_minutes_default = EXCLUDED.available_minutes_default, updated_at = now()`,
    [userId, minutes],
  );
}

export type LastChange = { description: string; at: string; undoable: boolean } | null;

export async function getLastChange(db: Queryable, userId: string): Promise<LastChange> {
  const r = await db.query(
    `SELECT description, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at
     FROM xmas_todo.change_history WHERE user_id = $1 AND NOT undone ORDER BY id DESC LIMIT 1`,
    [userId],
  );
  const row = z.object({ description: z.string(), at: z.string() }).safeParse(r.rows[0]);
  return row.success ? { ...row.data, undoable: true } : null;
}

export async function listMilestones(db: Queryable, userId: string): Promise<string[]> {
  const r = await db.query(`SELECT milestone_key FROM xmas_todo.milestones WHERE user_id = $1`, [userId]);
  return r.rows.map((row) => z.object({ milestone_key: z.string() }).parse(row).milestone_key);
}

// ---------- Snapshots for undo ----------

type Snapshot = { task: Task; subtasks: Subtask[] } | null;

async function snapshot(db: Queryable, userId: string, taskId: string): Promise<Snapshot> {
  const t = await db.query(`SELECT id::text AS id, title, category, priority, to_char(due_date, 'YYYY-MM-DD') AS due_date, status, estimate_minutes, notes FROM xmas_todo.tasks WHERE user_id = $1 AND id = $2`, [
    userId,
    taskId,
  ]);
  if (t.rows.length === 0) return null;
  const s = await db.query(
    `SELECT id::text AS id, task_id::text AS task_id, title, done, position FROM xmas_todo.subtasks WHERE user_id = $1 AND task_id = $2 ORDER BY position`,
    [userId, taskId],
  );
  return { task: toTask(t.rows[0]), subtasks: s.rows.map(toSubtask) };
}

const snapshotSchema = z
  .object({
    task: z.object({
      id: z.string(),
      title: z.string(),
      category: categorySchema,
      priority: prioritySchema,
      dueDate: z.string().nullable(),
      status: statusSchema,
      estimateMinutes: z.number(),
      notes: z.string(),
    }),
    subtasks: z.array(
      z.object({ id: z.string(), taskId: z.string(), title: z.string(), done: z.boolean(), position: z.number() }),
    ),
  })
  .nullable();

async function restore(db: Queryable, userId: string, taskId: string, snap: Snapshot): Promise<void> {
  await db.query(`DELETE FROM xmas_todo.tasks WHERE user_id = $1 AND id = $2`, [userId, taskId]);
  if (!snap) return;
  const t = snap.task;
  await db.query(
    `INSERT INTO xmas_todo.tasks (id, user_id, title, category, priority, due_date, estimate_minutes, status, notes)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [t.id, userId, t.title, t.category, t.priority, t.dueDate, t.estimateMinutes, t.status, t.notes],
  );
  for (const s of snap.subtasks) {
    await db.query(
      `INSERT INTO xmas_todo.subtasks (id, task_id, user_id, title, done, position) VALUES ($1, $2, $3, $4, $5, $6)`,
      [s.id, t.id, userId, s.title, s.done, s.position],
    );
  }
}

// ---------- Mutations (each runs as one undoable batch) ----------

export class NotFoundError extends Error {}

type Ops = {
  db: Queryable;
  /** Call before changing an existing task so its prior state is kept for undo. */
  touch: (taskId: string) => Promise<void>;
  /** Call after creating a task so undo removes it. */
  created: (taskId: string) => void;
};

export async function mutate<T>(
  pool: PgPool,
  userId: string,
  description: string,
  fn: (ops: Ops) => Promise<T>,
): Promise<{ result: T; newMilestones: string[] }> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const before = new Map<string, Snapshot>();
    const ops: Ops = {
      db: client,
      touch: async (taskId) => {
        if (before.has(taskId)) return;
        const snap = await snapshot(client, userId, taskId);
        if (!snap) throw new NotFoundError('task not found');
        before.set(taskId, snap);
      },
      created: (taskId) => {
        if (!before.has(taskId)) before.set(taskId, null);
      },
    };
    const result = await fn(ops);
    if (before.size > 0) {
      const batch = await client.query(`SELECT gen_random_uuid()::text AS id`);
      const batchId = z.object({ id: z.string() }).parse(batch.rows[0]).id;
      for (const [taskId, snap] of before) {
        const after = await snapshot(client, userId, taskId);
        await client.query(
          `INSERT INTO xmas_todo.change_history (user_id, batch_id, description, task_id, before, after)
           VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
          [userId, batchId, description, taskId, JSON.stringify(snap), JSON.stringify(after)],
        );
      }
    }
    const newMilestones = await awardMilestones(client, userId);
    await client.query('COMMIT');
    return { result, newMilestones };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function undoLast(pool: PgPool, userId: string): Promise<string | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const last = await client.query(
      `SELECT batch_id::text AS batch_id, description FROM xmas_todo.change_history
       WHERE user_id = $1 AND NOT undone ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [userId],
    );
    const head = z.object({ batch_id: z.string(), description: z.string() }).safeParse(last.rows[0]);
    if (!head.success) {
      await client.query('ROLLBACK');
      return null;
    }
    const rows = await client.query(
      `SELECT task_id::text AS task_id, before FROM xmas_todo.change_history
       WHERE user_id = $1 AND batch_id = $2 ORDER BY id DESC`,
      [userId, head.data.batch_id],
    );
    for (const row of rows.rows) {
      const r = z.object({ task_id: z.string(), before: z.unknown() }).parse(row);
      await restore(client, userId, r.task_id, snapshotSchema.parse(r.before ?? null));
    }
    await client.query(`UPDATE xmas_todo.change_history SET undone = true WHERE user_id = $1 AND batch_id = $2`, [
      userId,
      head.data.batch_id,
    ]);
    await client.query('COMMIT');
    return head.data.description;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function insertTask(ops: Ops, userId: string, t: NewTask): Promise<string> {
  const r = await ops.db.query(
    `INSERT INTO xmas_todo.tasks (user_id, title, category, priority, due_date, estimate_minutes)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text AS id`,
    [userId, t.title, t.category, t.priority, t.dueDate, t.estimateMinutes],
  );
  const id = z.object({ id: z.string() }).parse(r.rows[0]).id;
  ops.created(id);
  await insertSubtasks(ops, userId, id, t.subtasks, 0);
  return id;
}

async function insertSubtasks(ops: Ops, userId: string, taskId: string, titles: string[], start: number) {
  let pos = start;
  for (const title of titles) {
    await ops.db.query(
      `INSERT INTO xmas_todo.subtasks (task_id, user_id, title, position) VALUES ($1, $2, $3, $4)`,
      [taskId, userId, title, pos],
    );
    pos += 1;
  }
}

export async function addSubtasks(ops: Ops, userId: string, a: AddSubtasks): Promise<void> {
  await ops.touch(a.taskId);
  const r = await ops.db.query(
    `SELECT COALESCE(MAX(position) + 1, 0) AS next FROM xmas_todo.subtasks WHERE user_id = $1 AND task_id = $2`,
    [userId, a.taskId],
  );
  const next = z.object({ next: z.coerce.number() }).parse(r.rows[0]).next;
  await insertSubtasks(ops, userId, a.taskId, a.subtasks, next);
}

export async function updateTask(ops: Ops, userId: string, taskId: string, patch: TaskPatch): Promise<void> {
  await ops.touch(taskId);
  await ops.db.query(
    `UPDATE xmas_todo.tasks SET
       title = COALESCE($3, title),
       category = COALESCE($4, category),
       priority = COALESCE($5, priority),
       due_date = CASE WHEN $6 THEN $7::date ELSE due_date END,
       estimate_minutes = COALESCE($8, estimate_minutes),
       status = COALESCE($9, status),
       notes = COALESCE($10, notes),
       updated_at = now()
     WHERE user_id = $1 AND id = $2`,
    [
      userId,
      taskId,
      patch.title ?? null,
      patch.category ?? null,
      patch.priority ?? null,
      patch.dueDate !== undefined,
      patch.dueDate ?? null,
      patch.estimateMinutes ?? null,
      patch.status ?? null,
      patch.notes ?? null,
    ],
  );
}

/** Converts a reviewed field change (string value) into a typed patch; null when the value is invalid. */
export function fieldUpdateToPatch(u: FieldUpdate): TaskPatch | null {
  switch (u.field) {
    case 'title':
      return u.to.trim() ? { title: u.to.trim() } : null;
    case 'dueDate':
      return /^\d{4}-\d{2}-\d{2}$/.test(u.to) ? { dueDate: u.to } : u.to === '' ? { dueDate: null } : null;
    case 'priority': {
      const p = prioritySchema.safeParse(u.to.toLowerCase());
      return p.success ? { priority: p.data } : null;
    }
    case 'category': {
      const c = categorySchema.options.find((x: Category) => x.toLowerCase() === u.to.toLowerCase());
      return c ? { category: c } : null;
    }
    case 'estimateMinutes': {
      const n = Number(u.to);
      return Number.isInteger(n) && n >= 0 && n <= 1440 ? { estimateMinutes: n } : null;
    }
    case 'status': {
      const s = statusSchema.safeParse(u.to);
      return s.success ? { status: s.data } : null;
    }
  }
}

export async function deleteTask(ops: Ops, userId: string, taskId: string): Promise<void> {
  await ops.touch(taskId);
  await ops.db.query(`DELETE FROM xmas_todo.tasks WHERE user_id = $1 AND id = $2`, [userId, taskId]);
}

export async function setSubtaskDone(ops: Ops, userId: string, subtaskId: string, done: boolean): Promise<string> {
  const r = await ops.db.query(
    `SELECT task_id::text AS task_id, title FROM xmas_todo.subtasks WHERE user_id = $1 AND id = $2`,
    [userId, subtaskId],
  );
  const row = z.object({ task_id: z.string(), title: z.string() }).safeParse(r.rows[0]);
  if (!row.success) throw new NotFoundError('subtask not found');
  await ops.touch(row.data.task_id);
  await ops.db.query(`UPDATE xmas_todo.subtasks SET done = $3 WHERE user_id = $1 AND id = $2`, [
    userId,
    subtaskId,
    done,
  ]);
  return row.data.title;
}

export async function taskIdsOwned(db: Queryable, userId: string, ids: string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const r = await db.query(`SELECT id::text AS id FROM xmas_todo.tasks WHERE user_id = $1 AND id = ANY($2::uuid[])`, [
    userId,
    ids,
  ]);
  return new Set(r.rows.map((row) => z.object({ id: z.string() }).parse(row).id));
}

// ---------- Milestones ----------

async function awardMilestones(db: Queryable, userId: string): Promise<string[]> {
  const tasks = await listTasks(db, userId);
  const total = tasks.length;
  const done = tasks.filter((t) => t.status === 'done').length;
  const keys: string[] = [];
  if (done >= 1) keys.push('first-done');
  if (total >= 4) {
    const pct = done / total;
    if (pct >= 0.25) keys.push('quarter');
    if (pct >= 0.5) keys.push('half');
    if (pct >= 0.75) keys.push('three-quarters');
    if (pct >= 1) keys.push('all-done');
  }
  for (const cat of categorySchema.options) {
    const inCat = tasks.filter((t) => t.category === cat);
    if (inCat.length >= 2 && inCat.every((t) => t.status === 'done')) keys.push(`category:${cat}`);
  }
  const fresh: string[] = [];
  for (const key of keys) {
    const r = await db.query(
      `INSERT INTO xmas_todo.milestones (user_id, milestone_key) VALUES ($1, $2)
       ON CONFLICT DO NOTHING RETURNING milestone_key`,
      [userId, key],
    );
    if (r.rows.length > 0) fresh.push(key);
  }
  return fresh;
}
