import { useEffect, useState } from "react";
import { z } from "zod";

// ---------- Types & constants ----------

export const categories = ["Gifts", "Food", "Decorations", "Travel", "Family", "Other"] as const;
export type Category = (typeof categories)[number];
export const priorities = ["high", "medium", "low"] as const;
export type Priority = (typeof priorities)[number];
export const statuses = ["todo", "in_progress", "done"] as const;
export type TaskStatus = (typeof statuses)[number];
export const changeFields = ["title", "dueDate", "priority", "category", "estimateMinutes", "status"] as const;
export type ChangeField = (typeof changeFields)[number];
export const suggestionKinds = ["schedule", "split", "reminder", "forgotten", "conflict", "idea"] as const;
export type SuggestionKind = (typeof suggestionKinds)[number];

export const priorityLabels: Record<Priority, string> = { high: "High", medium: "Medium", low: "Low" };
export const statusLabels: Record<TaskStatus, string> = { todo: "To do", in_progress: "In progress", done: "Done" };
export const fieldLabels: Record<ChangeField, string> = {
  title: "Title",
  dueDate: "Due date",
  priority: "Priority",
  category: "Category",
  estimateMinutes: "Estimate",
  status: "Status",
};

export const examplePrompts: string[] = [
  "Plan Christmas dinner for 8",
  "Move gift wrapping to the weekend",
  "I have 2 hours today — what first?",
];

export const milestoneLabels: Record<string, string> = {
  "first-done": "First task done! The workshop is open.",
  quarter: "A quarter of your list is done!",
  half: "Halfway there. The elves are impressed!",
  "three-quarters": "Three quarters done. Christmas is in sight!",
  "all-done": "Every task is done. Merry Christmas!",
};

export function milestoneLabel(key: string): string {
  if (key.startsWith("category:")) return `Every ${key.slice(9)} task is done!`;
  return milestoneLabels[key] ?? "Milestone reached!";
}

const taskSchema = z.object({
  id: z.string(),
  title: z.string(),
  category: z.enum(categories),
  priority: z.enum(priorities),
  dueDate: z.string().nullable(),
  status: z.enum(statuses),
  estimateMinutes: z.number(),
  notes: z.string(),
});
const subtaskSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  title: z.string(),
  done: z.boolean(),
  position: z.number(),
});
const stateSchema = z.object({
  tasks: z.array(taskSchema),
  subtasks: z.array(subtaskSchema),
  lastChange: z.object({ description: z.string(), at: z.string(), undoable: z.boolean() }).nullable(),
  preferences: z.object({ availableMinutes: z.number() }),
  milestones: z.array(z.string()),
});
const mutationSchema = z.object({
  state: stateSchema,
  message: z.string(),
  newMilestones: z.array(z.string()),
});

const newTaskSchema = z.object({
  title: z.string(),
  category: z.enum(categories),
  priority: z.enum(priorities),
  dueDate: z.string().nullable(),
  estimateMinutes: z.number(),
  subtasks: z.array(z.string()),
});
const fieldUpdateSchema = z.object({ taskId: z.string(), field: z.enum(changeFields), to: z.string() });
const addSubtasksSchema = z.object({ taskId: z.string(), subtasks: z.array(z.string()) });

const proposalRowSchema = z.object({
  id: z.string(),
  kind: z.enum(["create", "update", "addSubtasks"]),
  taskTitle: z.string(),
  field: z.enum(changeFields).nullable(),
  from: z.string(),
  to: z.string(),
  create: newTaskSchema.optional(),
  update: fieldUpdateSchema.optional(),
  addSubtasks: addSubtasksSchema.optional(),
});
const focusSchema = z.object({ message: z.string(), taskIds: z.array(z.string()) });
const proposalSchema = z.object({
  prompt: z.string(),
  summary: z.string(),
  rows: z.array(proposalRowSchema),
  duplicatesSkipped: z.number(),
  duplicateTaskIds: z.array(z.string()).default([]),
  duplicateNote: z.string(),
  focus: focusSchema.nullable(),
});
const suggestionSchema = z.object({
  id: z.string(),
  kind: z.enum(suggestionKinds),
  message: z.string(),
  actionLabel: z.string(),
  actionPrompt: z.string(),
});

export type Subtask = z.infer<typeof subtaskSchema>;
export type Task = z.infer<typeof taskSchema> & { subtasksDone: number; subtasksTotal: number };
export type NewTask = z.infer<typeof newTaskSchema>;
export type TaskPatch = Partial<Omit<z.infer<typeof taskSchema>, "id">>;
export type ProposalRow = z.infer<typeof proposalRowSchema>;
export type Proposal = z.infer<typeof proposalSchema>;
export type Focus = z.infer<typeof focusSchema>;
export type ElfSuggestion = z.infer<typeof suggestionSchema>;
export type LastChange = z.infer<typeof stateSchema>["lastChange"];
export type ApplyInput = {
  description: string;
  creates: NewTask[];
  updates: z.infer<typeof fieldUpdateSchema>[];
  addSubtasks: z.infer<typeof addSubtasksSchema>[];
};
export type ActionResult =
  | { ok: true; message: string; newMilestones: string[]; newTaskIds: string[] }
  | { ok: false; error: string };

// ---------- Dates ----------

export function localToday(): string {
  const d = new Date();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${m}-${day}`;
}

export function nextChristmas(today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-12-25`;
  return today <= thisYear ? thisYear : `${year + 1}-12-25`;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
}

// ---------- HTTP ----------

const errorSchema = z.object({ error: z.string() });

async function call<T>(schema: z.ZodType<T>, url: string, init?: { method: string; body?: unknown }): Promise<T> {
  const res = await fetch(url, {
    method: init?.method ?? "GET",
    headers: init?.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const json: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const e = errorSchema.safeParse(json);
    throw new Error(e.success ? e.data.error : "Something went wrong. Please try again.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new Error("The app received an unexpected answer. Please reload.");
  return parsed.data;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong. Please try again.";
}

type State = z.infer<typeof stateSchema>;

function withCounts(state: State): Task[] {
  return state.tasks.map((t) => {
    const subs = state.subtasks.filter((s) => s.taskId === t.id);
    return { ...t, subtasksDone: subs.filter((s) => s.done).length, subtasksTotal: subs.length };
  });
}

function knownIds(state: State | null): Set<string> {
  return new Set(state ? state.tasks.map((t) => t.id) : []);
}

// ---------- Hook ----------

export function useHomeData() {
  const [state, setState] = useState<State | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<ElfSuggestion[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState<string | null>(null);
  const [suggestionsVersion, setSuggestionsVersion] = useState(0);
  const today = localToday();

  function fetchState() {
    return call(stateSchema, "/api/todo/state")
      .then((next) => {
        setState(next);
        setError(null);
      })
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setLoading(false));
  }

  function load() {
    setLoading(true);
    setError(null);
    void fetchState();
  }

  useEffect(() => {
    call(stateSchema, "/api/todo/state")
      .then((next) => setState(next))
      .catch((err: unknown) => setError(errorText(err)))
      .finally(() => setLoading(false));
  }, []);

  // Refresh the elf's nudges when the list changes (the server caches unchanged lists).
  const listKey = state ? JSON.stringify([state.tasks, state.subtasks]) : null;
  useEffect(() => {
    if (listKey === null) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSuggestionsLoading(true);
      setSuggestionsError(null);
      call(z.object({ suggestions: z.array(suggestionSchema) }), `/api/todo/ai/suggestions${suggestionsVersion > 0 ? "?refresh=1" : ""}`, {
        method: "POST",
        body: { today },
      })
        .then((r) => {
          if (!cancelled) setSuggestions(r.suggestions);
        })
        .catch((err: unknown) => {
          if (!cancelled) setSuggestionsError(errorText(err));
        })
        .finally(() => {
          if (!cancelled) setSuggestionsLoading(false);
        });
    }, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [listKey, suggestionsVersion, today]);

  async function mutation(url: string, method: string, body?: unknown): Promise<ActionResult> {
    const before = knownIds(state);
    try {
      const r = await call(mutationSchema, url, { method, body });
      setState(r.state);
      const newTaskIds = r.state.tasks.filter((t) => !before.has(t.id)).map((t) => t.id);
      return { ok: true, message: r.message, newMilestones: r.newMilestones, newTaskIds };
    } catch (err) {
      return { ok: false, error: errorText(err) };
    }
  }

  return {
    today,
    loading,
    error,
    reload: load,
    tasks: state ? withCounts(state) : [],
    subtasks: state?.subtasks ?? [],
    lastChange: state?.lastChange ?? null,
    availableMinutes: state?.preferences.availableMinutes ?? 60,
    milestones: state?.milestones ?? [],
    suggestions,
    suggestionsLoading,
    suggestionsError,
    refreshSuggestions: () => setSuggestionsVersion((v) => v + 1),

    createTask: (t: NewTask) => mutation("/api/todo/tasks", "POST", t),
    updateTask: (id: string, patch: TaskPatch) => mutation(`/api/todo/tasks/${id}`, "PATCH", patch),
    deleteTask: (id: string) => mutation(`/api/todo/tasks/${id}`, "DELETE"),
    setSubtaskDone: (id: string, done: boolean) => mutation(`/api/todo/subtasks/${id}`, "PATCH", { done }),
    undo: () => mutation("/api/todo/undo", "POST"),
    apply: (input: ApplyInput) => mutation("/api/todo/apply", "POST", input),
    breakDown: (taskId: string) => mutation("/api/todo/ai/breakdown", "POST", { taskId, today }),

    propose: async (note: string): Promise<{ ok: true; proposal: Proposal } | { ok: false; error: string }> => {
      try {
        return { ok: true, proposal: await call(proposalSchema, "/api/todo/ai/propose", { method: "POST", body: { note, today } }) };
      } catch (err) {
        return { ok: false, error: errorText(err) };
      }
    },
    focus: async (minutes: number): Promise<{ ok: true; focus: Focus } | { ok: false; error: string }> => {
      try {
        const f = await call(focusSchema, "/api/todo/ai/focus", { method: "POST", body: { minutes, today } });
        setState((s) => (s ? { ...s, preferences: { availableMinutes: minutes } } : s));
        return { ok: true, focus: f };
      } catch (err) {
        return { ok: false, error: errorText(err) };
      }
    },
  };
}
