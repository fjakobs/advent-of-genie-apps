import { z } from 'zod';
import { categories, priorities, statuses } from '../pages/home/data';

// The data the MCP tools return as structuredContent (see server/mcp/view.ts).

const subtaskSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  title: z.string(),
  done: z.boolean(),
  position: z.number(),
});

const taskSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: z.enum(categories),
  priority: z.enum(priorities),
  dueDate: z.string().nullable(),
  status: z.enum(statuses),
  estimateMinutes: z.number(),
  notes: z.string(),
  subtasks: z.array(subtaskSchema),
});

const statsSchema = z.object({
  today: z.string(),
  christmas: z.string(),
  daysToChristmas: z.number(),
  total: z.number(),
  done: z.number(),
  inProgress: z.number(),
  todo: z.number(),
  open: z.number(),
  percentDone: z.number(),
  overdue: z.number(),
  dueToday: z.number(),
  dueNext7Days: z.number(),
  openHighPriority: z.number(),
  openMinutes: z.number(),
  byCategory: z.array(z.object({ category: z.enum(categories), total: z.number(), done: z.number() })),
  byPriority: z.array(z.object({ priority: z.enum(priorities), open: z.number() })),
  readiness: z.string(),
});

export const viewNames = ['list', 'board', 'progress'] as const;
export type ViewName = (typeof viewNames)[number];

const filterSchema = z
  .object({
    status: z.union([z.literal('open'), z.array(z.enum(statuses))]).optional(),
    category: z.array(z.enum(categories)).optional(),
    priority: z.array(z.enum(priorities)).optional(),
    due: z.enum(['today', 'overdue', 'today_or_overdue', 'this_week', 'no_date', 'any']).optional(),
    dueFrom: z.string().optional(),
    dueTo: z.string().optional(),
    query: z.string().optional(),
  })
  .partial();

export const boardSchema = z.object({
  today: z.string(),
  tasks: z.array(taskSchema),
  stats: statsSchema,
  lastChange: z.object({ description: z.string(), at: z.string() }).nullable(),
  view: z.enum(viewNames).optional(),
  filter: filterSchema.optional(),
});

export type BoardData = z.infer<typeof boardSchema>;
export type BoardTask = z.infer<typeof taskSchema>;
export type BoardFilter = z.infer<typeof filterSchema>;
export type DueFilter = NonNullable<BoardFilter['due']>;

export function parseBoard(value: unknown): BoardData | null {
  const r = boardSchema.safeParse(value);
  return r.success ? r.data : null;
}

/** Fields the views may change on a task (passed to the update_tasks tool). */
export type TaskEdit = Partial<Pick<BoardTask, 'title' | 'category' | 'priority' | 'dueDate' | 'status' | 'estimateMinutes'>>;

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return 'No date';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function fmtHours(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) return '—';
  if (minutes < 60) return `${minutes} min`;
  const h = Math.round(minutes / 6) / 10;
  return `${h} h`;
}

export type DueTone = 'overdue' | 'today' | 'soon' | 'later' | 'none';

export function dueTone(t: Pick<BoardTask, 'dueDate' | 'status'>, today: string): DueTone {
  if (!t.dueDate) return 'none';
  if (t.status !== 'done' && t.dueDate < today) return 'overdue';
  if (t.dueDate === today) return 'today';
  if (t.dueDate <= addDays(today, 7)) return 'soon';
  return 'later';
}

const priorityRank = { high: 0, medium: 1, low: 2 } as const;

export function byUrgency(a: BoardTask, b: BoardTask): number {
  const da = a.dueDate ?? '9999-12-31';
  const db = b.dueDate ?? '9999-12-31';
  if (da !== db) return da.localeCompare(db);
  return priorityRank[a.priority] - priorityRank[b.priority];
}

export function matchesFilter(t: BoardTask, f: BoardFilter, today: string): boolean {
  if (f.status === 'open' && t.status === 'done') return false;
  if (Array.isArray(f.status) && f.status.length > 0 && !f.status.includes(t.status)) return false;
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
      if (d === null || d > today || (d < today && t.status === 'done')) return false;
      break;
    case 'this_week':
      if (d === null || d < today || d > addDays(today, 7)) return false;
      break;
    case 'no_date':
      if (d !== null) return false;
      break;
    case 'any':
      break;
  }
  if (f.dueFrom && (d === null || d < f.dueFrom)) return false;
  if (f.dueTo && (d === null || d > f.dueTo)) return false;
  const q = f.query?.trim().toLowerCase();
  if (q && !`${t.title} ${t.notes}`.toLowerCase().includes(q)) return false;
  return true;
}
