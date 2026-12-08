import type { Application, NextFunction, Request, Response } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  AiError,
  breakDown,
  fieldValue,
  focusToday,
  normalizeTitle,
  proposeChanges,
  suggest,
  tasksMentioned,
  type Invoke,
  type Suggestion,
} from './ai';
import {
  NotFoundError,
  addSubtasks,
  deleteTask,
  fieldUpdateToPatch,
  getLastChange,
  getPreferences,
  insertTask,
  listMilestones,
  listSubtasks,
  listTasks,
  mutate,
  setAvailableMinutes,
  setSubtaskDone,
  taskIdsOwned,
  undoLast,
  updateTask,
} from './db';
import {
  applySchema,
  isoDateSchema,
  newTaskSchema,
  taskPatchSchema,
  type AddSubtasks,
  type FieldUpdate,
  type NewTask,
  type PgPool,
} from './types';

type Deps = {
  pool: PgPool;
  /** Calls the chat model as the signed-in user. */
  invokeAsUser: (req: Request) => Invoke;
};

class BadRequest extends Error {}
class Unauthorized extends Error {}

function userIdOf(req: Request): string {
  const id = req.header('x-forwarded-user')?.trim();
  if (!id) throw new Unauthorized('missing x-forwarded-user');
  return id;
}

function hostnameOf(value: string | undefined): string | null {
  if (!value) return null;
  const first = value.split(',')[0]?.trim();
  if (!first) return null;
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** Rejects state-changing requests from another origin. */
function sameOrigin(req: Request, res: Response, next: NextFunction) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const origin = req.header('origin');
  if (!origin) return next();
  const expected = hostnameOf(req.header('x-forwarded-host')) ?? hostnameOf(req.header('host'));
  if (!expected || hostnameOf(origin) !== expected) {
    res.status(403).json({ error: 'Request blocked.' });
    return;
  }
  next();
}

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const r = schema.safeParse(value);
  if (!r.success) throw new BadRequest(r.error.message);
  return r.data;
}

type Handler = (req: Request, res: Response) => Promise<void>;

function handle(fn: Handler) {
  return (req: Request, res: Response) => {
    fn(req, res).catch((err: unknown) => {
      if (err instanceof Unauthorized) {
        res.status(401).json({ error: 'Please sign in again.' });
      } else if (err instanceof BadRequest) {
        console.warn('[todo] bad request', err.message);
        res.status(400).json({ error: 'That request was not valid.' });
      } else if (err instanceof NotFoundError) {
        res.status(404).json({ error: 'That task no longer exists.' });
      } else if (err instanceof AiError) {
        console.error('[todo] AI error', err.message);
        res.status(502).json({ error: "The elf couldn't answer just now. Please try again." });
      } else {
        console.error('[todo] error', err);
        res.status(500).json({ error: 'Something went wrong. Please try again.' });
      }
    });
  };
}

const todaySchema = z.object({ today: isoDateSchema });

export function registerTodoRoutes(app: Application, { pool, invokeAsUser }: Deps) {
  const suggestionCache = new Map<string, { key: string; suggestions: Suggestion[] }>();

  async function loadState(userId: string) {
    const [tasks, subtasks, lastChange, preferences, milestones] = await Promise.all([
      listTasks(pool, userId),
      listSubtasks(pool, userId),
      getLastChange(pool, userId),
      getPreferences(pool, userId),
      listMilestones(pool, userId),
    ]);
    return { tasks, subtasks, lastChange, preferences, milestones };
  }

  async function respond(res: Response, userId: string, message: string, newMilestones: string[] = []) {
    res.json({ state: await loadState(userId), message, newMilestones });
  }

  /** Callers' model invocations: AI failures surface as AiError so the user sees a friendly retry message. */
  function aiFor(req: Request): Invoke {
    const invoke = invokeAsUser(req);
    return async (body) => {
      try {
        return await invoke(body);
      } catch (err) {
        console.error('[todo] model call failed', err);
        throw new AiError('model call failed');
      }
    };
  }

  app.use('/api/todo', sameOrigin);

  app.get(
    '/api/todo/state',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      res.json(await loadState(userId));
    }),
  );

  // ----- Manual CRUD -----

  app.post(
    '/api/todo/tasks',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const t = parse(newTaskSchema, req.body);
      const { newMilestones } = await mutate(pool, userId, `Added "${t.title}"`, (ops) => insertTask(ops, userId, t));
      await respond(res, userId, `Added "${t.title}"`, newMilestones);
    }),
  );

  app.patch(
    '/api/todo/tasks/:id',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const id = parse(z.string().uuid(), req.params.id);
      const patch = parse(taskPatchSchema, req.body);
      const tasks = await listTasks(pool, userId);
      const current = tasks.find((t) => t.id === id);
      if (!current) throw new NotFoundError('task not found');
      let description = `Updated "${patch.title ?? current.title}"`;
      if (patch.status === 'done' && current.status !== 'done') description = `Completed "${current.title}"`;
      else if (patch.status && patch.status !== 'done' && current.status === 'done')
        description = `Reopened "${current.title}"`;
      const { newMilestones } = await mutate(pool, userId, description, (ops) => updateTask(ops, userId, id, patch));
      await respond(res, userId, description, newMilestones);
    }),
  );

  app.delete(
    '/api/todo/tasks/:id',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const id = parse(z.string().uuid(), req.params.id);
      const current = (await listTasks(pool, userId)).find((t) => t.id === id);
      if (!current) throw new NotFoundError('task not found');
      const description = `Deleted "${current.title}"`;
      await mutate(pool, userId, description, (ops) => deleteTask(ops, userId, id));
      await respond(res, userId, description);
    }),
  );

  app.patch(
    '/api/todo/subtasks/:id',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const id = parse(z.string().uuid(), req.params.id);
      const { done } = parse(z.object({ done: z.boolean() }), req.body);
      let title = '';
      const { newMilestones } = await mutate(pool, userId, done ? 'Checked off a subtask' : 'Reopened a subtask', async (ops) => {
        title = await setSubtaskDone(ops, userId, id, done);
      });
      await respond(res, userId, done ? `Checked off "${title}"` : `Reopened "${title}"`, newMilestones);
    }),
  );

  app.post(
    '/api/todo/undo',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const undone = await undoLast(pool, userId);
      await respond(res, userId, undone ? `Undone: ${undone}` : 'Nothing to undo.');
    }),
  );

  app.put(
    '/api/todo/preferences',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const { availableMinutes } = parse(
        z.object({ availableMinutes: z.number().int().min(5).max(1440) }),
        req.body,
      );
      await setAvailableMinutes(pool, userId, availableMinutes);
      res.json({ preferences: await getPreferences(pool, userId) });
    }),
  );

  // ----- Apply reviewed changes (one undoable batch) -----

  app.post(
    '/api/todo/apply',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const input = parse(applySchema, req.body);
      const owned = await taskIdsOwned(pool, userId, [
        ...input.updates.map((u) => u.taskId),
        ...input.addSubtasks.map((a) => a.taskId),
      ]);
      const count = input.creates.length + input.updates.length + input.addSubtasks.length;
      if (count === 0) throw new BadRequest('nothing to apply');
      const { newMilestones } = await mutate(pool, userId, input.description, async (ops) => {
        for (const c of input.creates) await insertTask(ops, userId, c);
        for (const u of input.updates) {
          if (!owned.has(u.taskId)) throw new NotFoundError('task not found');
          const patch = fieldUpdateToPatch(u);
          if (patch) await updateTask(ops, userId, u.taskId, patch);
        }
        for (const a of input.addSubtasks) {
          if (!owned.has(a.taskId)) throw new NotFoundError('task not found');
          await addSubtasks(ops, userId, a);
        }
      });
      await respond(res, userId, input.description, newMilestones);
    }),
  );

  // ----- AI -----

  app.post(
    '/api/todo/ai/propose',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const { note, today } = parse(
        z.object({ note: z.string().trim().min(1).max(4000), today: isoDateSchema }),
        req.body,
      );
      const [tasks, subtasks] = await Promise.all([listTasks(pool, userId), listSubtasks(pool, userId)]);
      const p = await proposeChanges(aiFor(req), { note, today, tasks, subtasks });
      const byId = new Map(tasks.map((t) => [t.id, t]));

      // Server-side duplicate guard on top of the model's own check.
      const seen = new Map(tasks.map((t) => [normalizeTitle(t.title), t.title]));
      const seenIds = new Map(tasks.map((t) => [normalizeTitle(t.title), t.id]));
      const duplicateTaskIds: string[] = [];
      const skipped: string[] = p.duplicates.map((d) => {
        const existing = d.existingTaskId ? byId.get(d.existingTaskId) : undefined;
        if (existing) duplicateTaskIds.push(existing.id);
        return existing?.title ?? d.title;
      });
      const creates: NewTask[] = [];
      for (const c of p.creates) {
        const key = normalizeTitle(c.title);
        const existing = seen.get(key);
        if (existing) {
          skipped.push(existing);
          const existingId = seenIds.get(key);
          if (existingId) duplicateTaskIds.push(existingId);
          continue;
        }
        seen.set(key, c.title);
        creates.push({ ...c, subtasks: c.subtasks });
      }

      const rows: unknown[] = [];
      for (const c of creates) {
        rows.push({
          id: randomUUID(),
          kind: 'create',
          taskTitle: c.title,
          field: null,
          from: '',
          to: '',
          create: c,
        });
      }
      for (const u of p.updates) {
        const t = byId.get(u.taskId);
        if (!t) continue;
        const update: FieldUpdate = { taskId: u.taskId, field: u.field, to: u.to };
        if (!fieldUpdateToPatch(update)) continue;
        const from = fieldValue(t, u.field);
        if (from === u.to) continue;
        rows.push({ id: randomUUID(), kind: 'update', taskTitle: t.title, field: u.field, from, to: u.to, update });
      }
      for (const a of p.addSubtasks) {
        const t = byId.get(a.taskId);
        if (!t) continue;
        const add: AddSubtasks = { taskId: a.taskId, subtasks: a.subtasks };
        rows.push({ id: randomUUID(), kind: 'addSubtasks', taskTitle: t.title, field: null, from: '', to: '', addSubtasks: add });
      }

      const focus = p.focus
        ? {
            message: p.focus.message,
            minutes: p.focus.minutes ?? null,
            taskIds: p.focus.taskIds.filter((id) => {
              const t = byId.get(id);
              return t !== undefined && t.status !== 'done';
            }),
          }
        : null;

      // Nothing to change: point at the existing task(s) the note refers to, so the user can find them.
      if (rows.length === 0 && skipped.length === 0 && !focus) {
        for (const t of tasksMentioned(note, tasks)) {
          skipped.push(t.title);
          duplicateTaskIds.push(t.id);
        }
      }
      const uniqueSkipped = [...new Set(skipped)];
      res.json({
        prompt: note,
        summary: p.summary,
        rows,
        duplicatesSkipped: uniqueSkipped.length,
        duplicateTaskIds: [...new Set(duplicateTaskIds)],
        duplicateNote:
          uniqueSkipped.length > 0
            ? `Skipped ${uniqueSkipped.length} duplicate${uniqueSkipped.length === 1 ? '' : 's'}: ${uniqueSkipped
                .map((s) => `"${s}"`)
                .join(', ')} ${uniqueSkipped.length === 1 ? 'is' : 'are'} already on your list.`
            : '',
        focus,
      });
    }),
  );

  app.post(
    '/api/todo/ai/breakdown',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const { taskId, today } = parse(z.object({ taskId: z.string().uuid(), today: isoDateSchema }), req.body);
      const [tasks, subtasks] = await Promise.all([listTasks(pool, userId), listSubtasks(pool, userId)]);
      const task = tasks.find((t) => t.id === taskId);
      if (!task) throw new NotFoundError('task not found');
      const existing = subtasks.filter((s) => s.taskId === taskId);
      const known = new Set(existing.map((s) => normalizeTitle(s.title)));
      const titles = (await breakDown(aiFor(req), { task, existing, today })).filter(
        (s) => !known.has(normalizeTitle(s)),
      );
      if (titles.length === 0) {
        await respond(res, userId, `"${task.title}" already has all the steps it needs.`);
        return;
      }
      const description = `Split "${task.title}" into ${titles.length} subtasks`;
      await mutate(pool, userId, description, (ops) => addSubtasks(ops, userId, { taskId, subtasks: titles }));
      await respond(res, userId, description);
    }),
  );

  app.post(
    '/api/todo/ai/focus',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const { minutes, today } = parse(
        z.object({ minutes: z.number().int().min(5).max(1440), today: isoDateSchema }),
        req.body,
      );
      await setAvailableMinutes(pool, userId, minutes);
      const [tasks, subtasks] = await Promise.all([listTasks(pool, userId), listSubtasks(pool, userId)]);
      const open = tasks.filter((t) => t.status !== 'done');
      if (open.length === 0) {
        res.json({ message: 'Everything is done. Put your feet up and enjoy a mince pie.', taskIds: [], minutes });
        return;
      }
      const r = await focusToday(aiFor(req), { minutes, today, tasks, subtasks });
      const openIds = new Set(open.map((t) => t.id));
      res.json({ message: r.message, taskIds: r.taskIds.filter((id) => openIds.has(id)), minutes });
    }),
  );

  app.post(
    '/api/todo/ai/suggestions',
    handle(async (req, res) => {
      const userId = userIdOf(req);
      const { today } = parse(todaySchema, req.body);
      const refresh = req.query.refresh === '1';
      const [tasks, subtasks] = await Promise.all([listTasks(pool, userId), listSubtasks(pool, userId)]);
      const key = createHash('sha256')
        .update(today + JSON.stringify(tasks) + JSON.stringify(subtasks))
        .digest('hex');
      const cached = suggestionCache.get(userId);
      if (!refresh && cached && cached.key === key) {
        res.json({ suggestions: cached.suggestions });
        return;
      }
      const suggestions = (await suggest(aiFor(req), { today, tasks, subtasks })).map((s) => ({
        ...s,
        id: randomUUID(),
      }));
      suggestionCache.set(userId, { key, suggestions });
      res.json({ suggestions });
    }),
  );
}
