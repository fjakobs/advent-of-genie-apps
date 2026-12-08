import { z } from 'zod';
import {
  CATEGORIES,
  categorySchema,
  changeFieldSchema,
  prioritySchema,
  type ChangeField,
  type Subtask,
  type Task,
} from './types';

export type ChatMessage = { role: 'system' | 'user'; content: string };
export type Invoke = (body: Record<string, unknown>) => Promise<unknown>;

export class AiError extends Error {}

const chatResponseSchema = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.union([
            z.string(),
            z.array(z.object({ type: z.string().optional(), text: z.string().optional() })),
          ]),
        }),
      }),
    )
    .min(1),
});

const executionResultSchema = z.object({ ok: z.boolean(), data: z.unknown().optional() });

function extractText(raw: unknown): string {
  // The serving plugin wraps responses as { ok, data }.
  const wrapped = executionResultSchema.safeParse(raw);
  if (wrapped.success && !wrapped.data.ok) {
    console.error('[todo] model call returned an error', JSON.stringify(raw).slice(0, 500));
    throw new AiError('model call failed');
  }
  const parsed = chatResponseSchema.safeParse(wrapped.success ? wrapped.data.data : raw);
  if (!parsed.success) {
    console.error('[todo] unexpected model response', JSON.stringify(raw).slice(0, 500));
    throw new AiError('unexpected model response shape');
  }
  const content = parsed.data.choices[0]?.message.content ?? '';
  return typeof content === 'string' ? content : content.map((c) => c.text ?? '').join('');
}

function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new AiError('model did not return JSON');
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    throw new AiError('model returned invalid JSON');
  }
}

async function askJson<T>(invoke: Invoke, system: string, user: string, schema: z.ZodType<T>, maxTokens = 2500) {
  const raw = await invoke({
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    max_tokens: maxTokens,
    temperature: 0.2,
  });
  const parsed = schema.safeParse(extractJson(extractText(raw)));
  if (!parsed.success) throw new AiError(`model JSON failed validation: ${parsed.error.message}`);
  return parsed.data;
}

const BASE = `You are "the elf", a warm, concise Christmas-preparation assistant inside a personal to-do app.
Categories are exactly: ${CATEGORIES.join(', ')}. Priorities: high, medium, low. Statuses: todo, in_progress, done.
Dates are ISO YYYY-MM-DD. Christmas is December 25. Estimates are whole minutes.
Reply with ONLY one JSON object, no prose and no markdown fences.`;

function taskContext(tasks: Task[], subtasks: Subtask[]): string {
  return JSON.stringify(
    tasks.map((t) => ({
      id: t.id,
      title: t.title,
      category: t.category,
      priority: t.priority,
      dueDate: t.dueDate,
      status: t.status,
      estimateMinutes: t.estimateMinutes,
      subtasks: subtasks.filter((s) => s.taskId === t.id).map((s) => ({ title: s.title, done: s.done })),
    })),
  );
}

// ---------- Brain dump / bulk update proposal ----------

const lenientCategory = z
  .string()
  .transform((v) => categorySchema.options.find((c) => c.toLowerCase() === v.toLowerCase()) ?? 'Other');
const lenientPriority = z
  .string()
  .transform((v) => prioritySchema.options.find((p) => p === v.toLowerCase()) ?? 'medium');
const lenientDate = z
  .string()
  .nullable()
  .optional()
  .transform((v) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null));

const proposalSchema = z.object({
  summary: z.string().default(''),
  creates: z
    .array(
      z.object({
        title: z.string().min(1).max(200),
        category: lenientCategory,
        priority: lenientPriority,
        dueDate: lenientDate,
        estimateMinutes: z.coerce.number().int().min(0).max(1440).catch(30),
        subtasks: z.array(z.string().min(1).max(200)).max(12).default([]),
      }),
    )
    .default([]),
  updates: z
    .array(z.object({ taskId: z.string(), field: changeFieldSchema, to: z.coerce.string() }))
    .default([]),
  addSubtasks: z
    .array(z.object({ taskId: z.string(), subtasks: z.array(z.string().min(1).max(200)).min(1).max(12) }))
    .default([]),
  duplicates: z.array(z.object({ title: z.string(), existingTaskId: z.string().nullable().optional() })).default([]),
  focus: z
    .object({
      minutes: z.coerce.number().nullable().optional(),
      message: z.string(),
      taskIds: z.array(z.string()).default([]),
    })
    .nullable()
    .optional(),
});
export type Proposal = z.infer<typeof proposalSchema>;

export async function proposeChanges(
  invoke: Invoke,
  args: { note: string; today: string; tasks: Task[]; subtasks: Subtask[] },
): Promise<Proposal> {
  const system = `${BASE}
The user writes free text. Turn it into a reviewable proposal:
- "creates": new tasks the user mentions (infer category, priority, a sensible dueDate before Christmas, estimateMinutes, and 0-6 short actionable subtasks for complex tasks).
- NEVER create a task that duplicates an existing one (same intent, even if worded differently). List those in "duplicates" with the existing task id instead. If the user asks to plan an existing task that has no subtasks, propose its steps in "addSubtasks". Whenever the note refers to an existing task and you propose no change for it, still list it in "duplicates".
- "updates": changes to EXISTING tasks the user asks for (reschedule, reprioritize, rename, recategorize, re-estimate, mark done). Use the existing task "id" as taskId. "field" is one of title, dueDate, priority, category, estimateMinutes, status; "to" is the new value as a string. Resolve relative dates ("the weekend", "tomorrow") against today.
- "addSubtasks": subtasks to add to EXISTING tasks when asked to break one down.
- "focus": only when the user asks what to do today/now: pick open task ids that fit the available minutes (sum of estimates <= minutes when given), most urgent first, with a one-or-two sentence friendly "message". Otherwise null.
- "summary": one short sentence describing the proposal.
Shape: {"summary":"","creates":[{"title":"","category":"","priority":"","dueDate":"YYYY-MM-DD","estimateMinutes":30,"subtasks":[""]}],"updates":[{"taskId":"","field":"","to":""}],"addSubtasks":[{"taskId":"","subtasks":[""]}],"duplicates":[{"title":"","existingTaskId":""}],"focus":null}`;
  const user = `Today is ${describeDay(args.today)}.
Existing tasks: ${taskContext(args.tasks, args.subtasks)}
User note: """${args.note}"""`;
  return askJson(invoke, system, user, proposalSchema, 3000);
}

// ---------- Break a task into subtasks ----------

const breakdownSchema = z.object({ subtasks: z.array(z.string().min(1).max(200)).min(1).max(8) });

export async function breakDown(
  invoke: Invoke,
  args: { task: Task; existing: Subtask[]; today: string },
): Promise<string[]> {
  const system = `${BASE}
Break the given task into 3-6 short, concrete, actionable subtasks in the order they should be done. Do not repeat existing subtasks.
Shape: {"subtasks":["", ""]}`;
  const user = `Today is ${describeDay(args.today)}. Task: ${JSON.stringify({ ...args.task, existingSubtasks: args.existing.map((s) => s.title) })}`;
  const r = await askJson(invoke, system, user, breakdownSchema, 800);
  return r.subtasks;
}

// ---------- Focus for today ----------

const focusSchema = z.object({ message: z.string(), taskIds: z.array(z.string()).default([]) });

export async function focusToday(
  invoke: Invoke,
  args: { minutes: number; today: string; tasks: Task[]; subtasks: Subtask[] },
): Promise<{ message: string; taskIds: string[] }> {
  const system = `${BASE}
Pick what the user should focus on today. Choose open (not done) task ids whose estimates fit in the available minutes (total <= minutes), prioritising overdue and soon-due, high-priority tasks and things with lead time (shipping, bookings). Order them in the sequence to do them.
"message": one or two friendly sentences explaining the plan.
Shape: {"message":"","taskIds":[""]}`;
  const user = `Today is ${describeDay(args.today)}. Available time: ${args.minutes} minutes.
Tasks: ${taskContext(args.tasks, args.subtasks)}`;
  return askJson(invoke, system, user, focusSchema, 800);
}

// ---------- Proactive elf suggestions ----------

export const SUGGESTION_KINDS = ['schedule', 'split', 'reminder', 'forgotten', 'conflict', 'idea'] as const;

const suggestionsSchema = z.object({
  suggestions: z
    .array(
      z.object({
        kind: z
          .string()
          .transform((k) => SUGGESTION_KINDS.find((x) => x === k.toLowerCase()) ?? 'idea'),
        message: z.string().min(1).max(300),
        actionLabel: z.string().min(1).max(40),
        actionPrompt: z.string().min(1).max(400),
      }),
    )
    .max(6),
});
export type Suggestion = z.infer<typeof suggestionsSchema>['suggestions'][number];

export async function suggest(
  invoke: Invoke,
  args: { today: string; tasks: Task[]; subtasks: Subtask[] },
): Promise<Suggestion[]> {
  const system = `${BASE}
Give 3-5 proactive, specific nudges about the user's Christmas preparations:
- "forgotten": commonly forgotten prep missing from the list (e.g. stamps, batteries, gift receipts, wrapping paper, booking travel, dietary needs of guests).
- "schedule": approaching or overdue deadlines.
- "conflict": too much work due on the same day, or ordering problems (e.g. wrapping before buying).
- "split": a big task with no subtasks worth breaking down.
- "reminder"/"idea": other useful tips.
Each has a short "message" (one sentence, mention task titles), a short button "actionLabel" (2-4 words, sentence case), and an "actionPrompt": the instruction the user would give the to-do assistant to act on it (e.g. "Add a task to buy stamps for the holiday cards, due Dec 10").
If the list is empty, suggest starter tasks for each category.
Shape: {"suggestions":[{"kind":"","message":"","actionLabel":"","actionPrompt":""}]}`;
  const user = `Today is ${describeDay(args.today)}. Tasks: ${taskContext(args.tasks, args.subtasks)}`;
  const r = await askJson(invoke, system, user, suggestionsSchema, 1200);
  return r.suggestions;
}

// ---------- Helpers ----------

/** e.g. "Wednesday 2026-12-02" so the model can resolve "next Friday" or "the weekend". */
function describeDay(iso: string): string {
  const d = new Date(`${iso}T12:00:00Z`);
  const weekday = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
  return `${weekday} ${iso}`.trim();
}

export function normalizeTitle(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(the|a|an|for|to|my|our|some)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Existing tasks whose title words nearly all appear in the note (a fallback duplicate match). */
export function tasksMentioned(note: string, tasks: Task[]): Task[] {
  const words = new Set(normalizeTitle(note).split(' ').filter((w) => w.length > 2));
  return tasks.filter((t) => {
    const tw = normalizeTitle(t.title)
      .split(' ')
      .filter((w) => w.length > 2);
    if (tw.length === 0) return false;
    const hits = tw.filter((w) => words.has(w)).length;
    return hits / tw.length >= 0.6;
  });
}

export function fieldValue(t: Task, field: ChangeField): string {
  switch (field) {
    case 'title':
      return t.title;
    case 'dueDate':
      return t.dueDate ?? '';
    case 'priority':
      return t.priority;
    case 'category':
      return t.category;
    case 'estimateMinutes':
      return String(t.estimateMinutes);
    case 'status':
      return t.status;
  }
}
