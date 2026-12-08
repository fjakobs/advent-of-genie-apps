import { listSubtasks, listTasks, getLastChange } from '../todo/db';
import type { Category, PgPool, Priority, Subtask, Task, TaskStatus } from '../todo/types';
import { CATEGORIES, PRIORITIES } from '../todo/types';

/** A task with its checklist, as the MCP tools and the MCP App views see it. */
export type TaskView = Task & { subtasks: Subtask[] };

export type Stats = {
  today: string;
  christmas: string;
  daysToChristmas: number;
  total: number;
  done: number;
  inProgress: number;
  todo: number;
  open: number;
  percentDone: number;
  overdue: number;
  dueToday: number;
  dueNext7Days: number;
  openHighPriority: number;
  openMinutes: number;
  byCategory: { category: Category; total: number; done: number }[];
  byPriority: { priority: Priority; open: number }[];
  readiness: string;
};

export type Board = {
  today: string;
  tasks: TaskView[];
  stats: Stats;
  lastChange: { description: string; at: string } | null;
};

export function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function christmasFor(today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-12-25`;
  return today <= thisYear ? thisYear : `${year + 1}-12-25`;
}

function readinessLabel(pct: number, overdue: number, total: number): string {
  if (total === 0) return 'No tasks yet: the list is empty.';
  if (pct >= 100) return 'Fully ready: every task is done.';
  const behind = overdue > 0 ? ` ${overdue} task${overdue === 1 ? ' is' : 's are'} overdue.` : '';
  if (pct >= 75) return `Nearly ready: ${pct}% done.${behind}`;
  if (pct >= 50) return `Over halfway: ${pct}% done.${behind}`;
  if (pct >= 25) return `Getting there: ${pct}% done.${behind}`;
  return `Just getting started: ${pct}% done.${behind}`;
}

export function computeStats(tasks: Task[], today: string): Stats {
  const open = tasks.filter((t) => t.status !== 'done');
  const done = tasks.length - open.length;
  const percentDone = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const weekEnd = addDays(today, 7);
  const overdue = open.filter((t) => t.dueDate !== null && t.dueDate < today).length;
  const christmas = christmasFor(today);
  return {
    today,
    christmas,
    daysToChristmas: daysBetween(today, christmas),
    total: tasks.length,
    done,
    inProgress: tasks.filter((t) => t.status === 'in_progress').length,
    todo: tasks.filter((t) => t.status === 'todo').length,
    open: open.length,
    percentDone,
    overdue,
    dueToday: open.filter((t) => t.dueDate === today).length,
    dueNext7Days: open.filter((t) => t.dueDate !== null && t.dueDate >= today && t.dueDate <= weekEnd).length,
    openHighPriority: open.filter((t) => t.priority === 'high').length,
    openMinutes: open.reduce((s, t) => s + t.estimateMinutes, 0),
    byCategory: CATEGORIES.map((category) => {
      const inCat = tasks.filter((t) => t.category === category);
      return { category, total: inCat.length, done: inCat.filter((t) => t.status === 'done').length };
    }).filter((c) => c.total > 0),
    byPriority: PRIORITIES.map((priority) => ({ priority, open: open.filter((t) => t.priority === priority).length })),
    readiness: readinessLabel(percentDone, overdue, tasks.length),
  };
}

export async function loadBoard(pool: PgPool, userId: string, today: string): Promise<Board> {
  const [tasks, subtasks, lastChange] = await Promise.all([
    listTasks(pool, userId),
    listSubtasks(pool, userId),
    getLastChange(pool, userId),
  ]);
  const byTask = new Map<string, Subtask[]>();
  for (const s of subtasks) byTask.set(s.taskId, [...(byTask.get(s.taskId) ?? []), s]);
  return {
    today,
    tasks: tasks.map((t) => ({ ...t, subtasks: byTask.get(t.id) ?? [] })),
    stats: computeStats(tasks, today),
    lastChange: lastChange ? { description: lastChange.description, at: lastChange.at } : null,
  };
}

// ---------- Filtering ----------

export type DueFilter = 'today' | 'overdue' | 'today_or_overdue' | 'this_week' | 'no_date' | 'any';

export type TaskFilter = {
  status?: TaskStatus[] | 'open';
  category?: Category[];
  priority?: Priority[];
  due?: DueFilter;
  dueFrom?: string;
  dueTo?: string;
  query?: string;
};

export function filterTasks<T extends Task>(tasks: T[], f: TaskFilter, today: string): T[] {
  const q = f.query?.trim().toLowerCase();
  const weekEnd = addDays(today, 7);
  return tasks.filter((t) => {
    if (f.status === 'open' && t.status === 'done') return false;
    if (Array.isArray(f.status) && f.status.length && !f.status.includes(t.status)) return false;
    if (f.category?.length && !f.category.includes(t.category)) return false;
    if (f.priority?.length && !f.priority.includes(t.priority)) return false;
    const d = t.dueDate;
    switch (f.due ?? 'any') {
      case 'today':
        if (d !== today) return false;
        break;
      case 'overdue':
        if (d === null || d >= today || t.status === 'done') return false;
        break;
      case 'today_or_overdue':
        if (d === null || d > today) return false;
        if (d < today && t.status === 'done') return false;
        break;
      case 'this_week':
        if (d === null || d < today || d > weekEnd) return false;
        break;
      case 'no_date':
        if (d !== null) return false;
        break;
      case 'any':
        break;
    }
    if (f.dueFrom && (d === null || d < f.dueFrom)) return false;
    if (f.dueTo && (d === null || d > f.dueTo)) return false;
    if (q && !`${t.title} ${t.notes}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

// ---------- Text for the model ----------

const statusText: Record<TaskStatus, string> = { todo: 'to do', in_progress: 'in progress', done: 'done' };

export function taskLine(t: TaskView): string {
  const subs = t.subtasks.length ? `, ${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length} steps` : '';
  return `- ${t.title} [id: ${t.id}] — ${statusText[t.status]}, ${t.priority} priority, ${t.category}, due ${
    t.dueDate ?? 'no date'
  }, ~${t.estimateMinutes} min${subs}`;
}

export function tasksText(tasks: TaskView[], heading: string): string {
  if (tasks.length === 0) return `${heading}\n(no matching tasks)`;
  return `${heading}\n${tasks.map(taskLine).join('\n')}`;
}

export function statsText(s: Stats): string {
  return [
    `Christmas readiness: ${s.readiness}`,
    `Today ${s.today}; ${s.daysToChristmas} day(s) until Christmas (${s.christmas}).`,
    `${s.done} of ${s.total} tasks done (${s.percentDone}%), ${s.inProgress} in progress, ${s.todo} to do.`,
    `Open: ${s.open} task(s), about ${Math.round(s.openMinutes / 6) / 10} h of work; ${s.openHighPriority} high priority.`,
    `Deadlines: ${s.overdue} overdue, ${s.dueToday} due today, ${s.dueNext7Days} due in the next 7 days.`,
    `By category: ${s.byCategory.map((c) => `${c.category} ${c.done}/${c.total}`).join(', ') || 'none'}.`,
  ].join('\n');
}
