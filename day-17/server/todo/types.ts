import { z } from 'zod';

export const CATEGORIES = ['Gifts', 'Food', 'Decorations', 'Travel', 'Family', 'Other'] as const;
export const PRIORITIES = ['high', 'medium', 'low'] as const;
export const STATUSES = ['todo', 'in_progress', 'done'] as const;
export const CHANGE_FIELDS = ['title', 'dueDate', 'priority', 'category', 'estimateMinutes', 'status'] as const;

export const categorySchema = z.enum(CATEGORIES);
export const prioritySchema = z.enum(PRIORITIES);
export const statusSchema = z.enum(STATUSES);
export const changeFieldSchema = z.enum(CHANGE_FIELDS);
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export type Category = z.infer<typeof categorySchema>;
export type Priority = z.infer<typeof prioritySchema>;
export type TaskStatus = z.infer<typeof statusSchema>;
export type ChangeField = z.infer<typeof changeFieldSchema>;

export type Task = {
  id: string;
  title: string;
  category: Category;
  priority: Priority;
  dueDate: string | null;
  status: TaskStatus;
  estimateMinutes: number;
  notes: string;
};

export type Subtask = { id: string; taskId: string; title: string; done: boolean; position: number };

/** Minimal Postgres client surface used by this app (satisfied by pg's PoolClient). */
export type PgResult = { rows: unknown[] };
export interface PgClient {
  query(text: string, values?: unknown[]): Promise<PgResult>;
  release(): void;
}
export interface PgPool {
  connect(): Promise<PgClient>;
  query(text: string, values?: unknown[]): Promise<PgResult>;
}

export const newTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  category: categorySchema,
  priority: prioritySchema,
  dueDate: isoDateSchema.nullable(),
  estimateMinutes: z.number().int().min(0).max(24 * 60),
  subtasks: z.array(z.string().trim().min(1).max(200)).max(12).default([]),
});
export type NewTask = z.infer<typeof newTaskSchema>;

export const taskPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    category: categorySchema,
    priority: prioritySchema,
    dueDate: isoDateSchema.nullable(),
    estimateMinutes: z.number().int().min(0).max(24 * 60),
    status: statusSchema,
    notes: z.string().max(2000),
  })
  .partial();
export type TaskPatch = z.infer<typeof taskPatchSchema>;

export const fieldUpdateSchema = z.object({
  taskId: z.string().uuid(),
  field: changeFieldSchema,
  to: z.string().max(200),
});
export type FieldUpdate = z.infer<typeof fieldUpdateSchema>;

export const addSubtasksSchema = z.object({
  taskId: z.string().uuid(),
  subtasks: z.array(z.string().trim().min(1).max(200)).min(1).max(12),
});
export type AddSubtasks = z.infer<typeof addSubtasksSchema>;

export const applySchema = z.object({
  description: z.string().trim().min(1).max(300),
  creates: z.array(newTaskSchema).max(40).default([]),
  updates: z.array(fieldUpdateSchema).max(80).default([]),
  addSubtasks: z.array(addSubtasksSchema).max(40).default([]),
});
export type ApplyInput = z.infer<typeof applySchema>;
