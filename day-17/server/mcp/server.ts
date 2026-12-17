import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Application, NextFunction, Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import {
  NotFoundError,
  deleteTask,
  insertTask,
  listTasks,
  mutate,
  setSubtaskDone,
  taskIdsOwned,
  undoLast,
  updateTask,
} from '../todo/db';
import { categorySchema, isoDateSchema, prioritySchema, statusSchema, type PgPool, type TaskPatch } from '../todo/types';
import {
  filterTasks,
  loadBoard,
  statsText,
  tasksText,
  utcToday,
  type Board,
  type TaskFilter,
} from './view';

/**
 * MCP server for Genie One (and any MCP client), mounted at /mcp on the same app.
 * Every tool acts on the signed-in user's own list (x-forwarded-user, set by Databricks Apps),
 * through the same Lakebase tables and undo history as the standalone app.
 */

const VIEWS = {
  list: { uri: 'ui://xmas-todo/task-list.html', name: 'Christmas task list' },
  board: { uri: 'ui://xmas-todo/task-board.html', name: 'Christmas task board' },
  progress: { uri: 'ui://xmas-todo/progress.html', name: 'Christmas progress overview' },
} as const;
type ViewName = keyof typeof VIEWS;

const HTML_PATH = path.resolve(process.cwd(), 'client/dist-mcp/mcp-app.html');

/** JSON for an inline <script>, with "<" escaped so a value can't close the tag. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/** Address of the standalone app, for the views' "Open full app" link. */
function appUrlFor(req: Request): string | null {
  const fromEnv = process.env.DATABRICKS_APP_URL?.trim();
  // In production use the app's own URL: MCP calls may arrive through a gateway with a different host.
  if (process.env.NODE_ENV === 'production' && fromEnv?.startsWith('https://')) return fromEnv.replace(/\/+$/, '');
  const host = hostnameOf(req.header('x-forwarded-host')) ?? hostnameOf(req.header('host'));
  if (host && host !== 'localhost' && host !== '127.0.0.1') return `https://${host}`;
  return fromEnv?.startsWith('https://') ? fromEnv.replace(/\/+$/, '') : null;
}

async function viewHtml(view: ViewName, appUrl: string | null): Promise<string> {
  let html: string;
  try {
    html = await readFile(HTML_PATH, 'utf-8');
  } catch {
    console.error('[mcp] MCP App bundle missing at', HTML_PATH, '- run the build');
    return '<!doctype html><html><body><p>This view is not available right now.</p></body></html>';
  }
  return html.replace(
    '<head>',
    `<head><script>window.__XMAS_VIEW__=${scriptJson(view)};window.__XMAS_APP_URL__=${scriptJson(appUrl)};</script>`,
  );
}

// ---------- Input schemas ----------

const todayInput = isoDateSchema
  .optional()
  .describe("The user's local date as YYYY-MM-DD. Pass it when you know it; defaults to today's UTC date.");

const filterInput = {
  status: z
    .union([z.literal('open'), z.array(statusSchema)])
    .optional()
    .describe('"open" for everything not done, or a list of statuses: todo, in_progress, done.'),
  category: z.array(categorySchema).optional().describe('Only these categories.'),
  priority: z.array(prioritySchema).optional().describe('Only these priorities.'),
  due: z
    .enum(['today', 'overdue', 'today_or_overdue', 'this_week', 'no_date', 'any'])
    .optional()
    .describe('Due-date shortcut. "today_or_overdue" is the best fit for "what do I need to do today".'),
  dueFrom: isoDateSchema.optional().describe('Due on or after this date (YYYY-MM-DD).'),
  dueTo: isoDateSchema.optional().describe('Due on or before this date (YYYY-MM-DD).'),
  query: z.string().max(200).optional().describe('Case-insensitive text to find in the title or notes.'),
  today: todayInput,
};

const newTaskInput = z.object({
  title: z.string().trim().min(1).max(200),
  category: categorySchema.default('Other').describe('Gifts, Food, Decorations, Travel, Family or Other.'),
  priority: prioritySchema.default('medium'),
  dueDate: isoDateSchema.nullable().default(null).describe('Deadline as YYYY-MM-DD, or null.'),
  estimateMinutes: z.number().int().min(0).max(1440).default(30),
  subtasks: z.array(z.string().trim().min(1).max(200)).max(12).default([]).describe('Optional checklist steps.'),
});

const patchInput = z.object({
  taskId: z.string().uuid(),
  title: z.string().trim().min(1).max(200).optional(),
  category: categorySchema.optional(),
  priority: prioritySchema.optional(),
  dueDate: isoDateSchema.nullable().optional().describe('New deadline (YYYY-MM-DD), or null to clear it.'),
  estimateMinutes: z.number().int().min(0).max(1440).optional(),
  status: statusSchema.optional(),
  notes: z.string().max(2000).optional(),
});

const taskIdsInput = z.array(z.string().uuid()).min(1).max(100);

// ---------- Helpers ----------

function result(board: Board, text: string, extra: Record<string, unknown> = {}): CallToolResult {
  return { content: [{ type: 'text', text }], structuredContent: { ...board, ...extra } };
}

function failure(text: string): CallToolResult {
  return { content: [{ type: 'text', text }], isError: true };
}

function guarded<A>(fn: (args: A) => Promise<CallToolResult>): (args: A) => Promise<CallToolResult> {
  return async (args) => {
    try {
      return await fn(args);
    } catch (err) {
      if (err instanceof NotFoundError) {
        return failure('One or more of those tasks no longer exist. Call search_tasks to get current task ids.');
      }
      console.error('[mcp] tool failed', err);
      return failure('Something went wrong while saving. Please try again.');
    }
  };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

// ---------- Server ----------

function buildServer(pool: PgPool, userId: string, appUrl: string | null): McpServer {
  const server = new McpServer(
    { name: 'christmas-todo', title: 'AI Christmas To-Do Manager', version: '1.0.0' },
    {
      instructions:
        "Manages the signed-in user's personal Christmas to-do list (the same list as the AI Christmas To-Do Manager app). " +
        'Use search_tasks to find tasks and their ids before changing them. Use show_task_list, show_task_board or ' +
        'show_progress when the user wants to see the list, the board or how ready they are; these render interactive views. ' +
        'Write tools save immediately and each call is one undoable change (undo_last_change).',
    },
  );

  const board = (today?: string) => loadBoard(pool, userId, today ?? utcToday());

  // ----- Interactive views (MCP Apps) -----

  const viewList: ViewName[] = ['list', 'board', 'progress'];
  for (const view of viewList) {
    const v = VIEWS[view];
    registerAppResource(server, v.name, v.uri, { description: `Interactive ${v.name.toLowerCase()}.` }, async () => ({
      contents: [{ uri: v.uri, mimeType: RESOURCE_MIME_TYPE, text: await viewHtml(view, appUrl) }],
    }));
  }

  registerAppTool(
    server,
    'show_task_list',
    {
      title: 'Show task list',
      description:
        "Shows the user's Christmas tasks as an interactive, filterable checklist they can tick off and edit inline " +
        '(priority, deadline, category). Use for "show me my tasks", "what do I need to do today" (due: today_or_overdue, status: open), ' +
        'or any request to see a filtered list. The text result also lists the matching tasks with ids.',
      inputSchema: filterInput,
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: VIEWS.list.uri } },
    },
    guarded(async (args) => {
      const { today, ...filter } = args;
      const b = await board(today);
      const shown = filterTasks(b.tasks, filter satisfies TaskFilter, b.today);
      return result(b, tasksText(shown, `Showing ${plural(shown.length, 'task')} in an interactive list:`), {
        view: 'list',
        filter,
      });
    }),
  );

  registerAppTool(
    server,
    'show_task_board',
    {
      title: 'Show task board',
      description:
        'Shows an interactive board with To do, In progress and Done columns. The user can move tasks between columns, ' +
        'change priorities and deadlines. Use for "show me my task board" or when the user wants to organize their tasks.',
      inputSchema: { category: filterInput.category, today: todayInput },
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: VIEWS.board.uri } },
    },
    guarded(async ({ category, today }) => {
      const b = await board(today);
      const counts = b.stats;
      return result(
        b,
        `Showing the task board: ${counts.todo} to do, ${counts.inProgress} in progress, ${counts.done} done.`,
        { view: 'board', filter: { category } },
      );
    }),
  );

  registerAppTool(
    server,
    'show_progress',
    {
      title: 'Show Christmas progress',
      description:
        'Shows a visual overview of Christmas preparation progress: percent done, days until Christmas, progress per ' +
        'category, overdue and upcoming deadlines, and outstanding high-priority tasks. Use for "how ready am I for Christmas?". ' +
        'The text result contains the same statistics.',
      inputSchema: { today: todayInput },
      annotations: { readOnlyHint: true },
      _meta: { ui: { resourceUri: VIEWS.progress.uri } },
    },
    guarded(async ({ today }) => {
      const b = await board(today);
      return result(b, statsText(b.stats), { view: 'progress' });
    }),
  );

  // ----- Data tools -----

  server.registerTool(
    'search_tasks',
    {
      title: 'Search tasks',
      description:
        "Finds tasks on the user's Christmas list by status, category, priority, due date or text, and returns them with " +
        'their ids, without showing a view. Call it before changing tasks the user names in their own words.',
      inputSchema: filterInput,
      annotations: { readOnlyHint: true },
    },
    guarded(async (args) => {
      const { today, ...filter } = args;
      const b = await board(today);
      const found = filterTasks(b.tasks, filter, b.today);
      return {
        content: [{ type: 'text', text: tasksText(found, `Found ${plural(found.length, 'task')} (today is ${b.today}):`) }],
        structuredContent: { today: b.today, tasks: found },
      };
    }),
  );

  server.registerTool(
    'get_task_stats',
    {
      title: 'Get progress statistics',
      description:
        'Returns Christmas preparation statistics as text and data: totals by status, percent done, overdue and upcoming ' +
        'deadlines, open work in hours, and progress per category. Use when you need the numbers for reasoning; use show_progress to show them.',
      inputSchema: { today: todayInput },
      annotations: { readOnlyHint: true },
    },
    guarded(async ({ today }) => {
      const b = await board(today);
      return { content: [{ type: 'text', text: statsText(b.stats) }], structuredContent: b.stats };
    }),
  );

  server.registerTool(
    'create_tasks',
    {
      title: 'Create tasks',
      description:
        'Adds one or more tasks to the Christmas list in one undoable change. Pick a fitting category ' +
        '(Gifts, Food, Decorations, Travel, Family, Other) and priority for each, and a deadline when the user gives one. ' +
        'Skip tasks that are already on the list (check with search_tasks).',
      inputSchema: { tasks: z.array(newTaskInput).min(1).max(40), today: todayInput },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    guarded(async ({ tasks, today }) => {
      const description = tasks.length === 1 ? `Added "${tasks[0]?.title}"` : `Added ${tasks.length} tasks`;
      const { result: ids } = await mutate(pool, userId, description, async (ops) => {
        const created: string[] = [];
        for (const t of tasks) created.push(await insertTask(ops, userId, t));
        return created;
      });
      const b = await board(today);
      const added = b.tasks.filter((t) => ids.includes(t.id));
      return result(b, tasksText(added, `${description}:`), { createdIds: ids });
    }),
  );

  server.registerTool(
    'update_tasks',
    {
      title: 'Update tasks',
      description:
        'Changes one or more tasks in one undoable change: title, category, priority, deadline (dueDate, null clears it), ' +
        'estimate, status (todo, in_progress, done) or notes. Only the fields you pass change. ' +
        'Use it for bulk edits such as "move all non-urgent tasks to next week".',
      inputSchema: {
        updates: z.array(patchInput).min(1).max(100),
        description: z.string().trim().min(1).max(200).optional().describe('Short summary shown in the undo history.'),
        today: todayInput,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    guarded(async ({ updates, description, today }) => {
      const owned = await taskIdsOwned(pool, userId, updates.map((u) => u.taskId));
      if (updates.some((u) => !owned.has(u.taskId))) throw new NotFoundError('task not found');
      const label = description ?? (updates.length === 1 ? 'Updated a task' : `Updated ${updates.length} tasks`);
      await mutate(pool, userId, label, async (ops) => {
        for (const { taskId, ...patch } of updates) await updateTask(ops, userId, taskId, patch satisfies TaskPatch);
      });
      const b = await board(today);
      const changed = b.tasks.filter((t) => owned.has(t.id));
      return result(b, tasksText(changed, `${label}. Now:`));
    }),
  );

  const setStatus = (name: string, title: string, status: 'done' | 'todo', verb: string, help: string) =>
    server.registerTool(
      name,
      {
        title,
        description: help,
        inputSchema: { taskIds: taskIdsInput, today: todayInput },
        annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      },
      guarded(async ({ taskIds, today }) => {
        const tasks = await listTasks(pool, userId);
        const hit = tasks.filter((t) => taskIds.includes(t.id));
        if (hit.length !== new Set(taskIds).size) throw new NotFoundError('task not found');
        const label = hit.length === 1 ? `${verb} "${hit[0]?.title}"` : `${verb} ${hit.length} tasks`;
        await mutate(pool, userId, label, async (ops) => {
          for (const t of hit) await updateTask(ops, userId, t.id, { status });
        });
        const b = await board(today);
        return result(b, `${label}. ${b.stats.done} of ${b.stats.total} tasks are now done (${b.stats.percentDone}%).`);
      }),
    );

  setStatus(
    'complete_tasks',
    'Complete tasks',
    'done',
    'Completed',
    'Marks tasks as done, for example when the user says "I\'ve finished organizing the reindeer training". Find the ids with search_tasks first.',
  );
  setStatus('reopen_tasks', 'Reopen tasks', 'todo', 'Reopened', 'Moves done tasks back to "to do".');

  server.registerTool(
    'delete_tasks',
    {
      title: 'Delete tasks',
      description:
        'Permanently removes tasks and their checklists from the list (one undoable change). Only delete when the user clearly asks to.',
      inputSchema: { taskIds: taskIdsInput, today: todayInput },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    guarded(async ({ taskIds, today }) => {
      const tasks = await listTasks(pool, userId);
      const hit = tasks.filter((t) => taskIds.includes(t.id));
      if (hit.length !== new Set(taskIds).size) throw new NotFoundError('task not found');
      const label = hit.length === 1 ? `Deleted "${hit[0]?.title}"` : `Deleted ${hit.length} tasks`;
      await mutate(pool, userId, label, async (ops) => {
        for (const t of hit) await deleteTask(ops, userId, t.id);
      });
      return result(await board(today), `${label}. This can be undone with undo_last_change.`);
    }),
  );

  server.registerTool(
    'set_subtask_done',
    {
      title: 'Check off a checklist step',
      description: "Checks or unchecks one step in a task's checklist (subtask ids come from search_tasks).",
      inputSchema: { subtaskId: z.string().uuid(), done: z.boolean(), today: todayInput },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    guarded(async ({ subtaskId, done, today }) => {
      let title = '';
      await mutate(pool, userId, done ? 'Checked off a subtask' : 'Reopened a subtask', async (ops) => {
        title = await setSubtaskDone(ops, userId, subtaskId, done);
      });
      return result(await board(today), done ? `Checked off "${title}".` : `Unchecked "${title}".`);
    }),
  );

  server.registerTool(
    'undo_last_change',
    {
      title: 'Undo last change',
      description: 'Reverts the most recent change to the list, whether it was made here or in the standalone app.',
      inputSchema: { today: todayInput },
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    guarded(async ({ today }) => {
      const undone = await undoLast(pool, userId);
      return result(await board(today), undone ? `Undone: ${undone}` : 'Nothing to undo.');
    }),
  );

  // ----- Used only by the interactive views -----

  registerAppTool(
    server,
    'app_get_board',
    {
      title: 'Refresh view',
      description: 'Returns the full task list and statistics for the interactive views.',
      inputSchema: { today: todayInput },
      annotations: { readOnlyHint: true },
      _meta: { ui: { visibility: ['app'] } },
    },
    guarded(async ({ today }) => result(await board(today), 'Refreshed.')),
  );

  return server;
}

// ---------- HTTP mounting ----------

function hostnameOf(value: string | undefined): string | null {
  const first = value?.split(',')[0]?.trim();
  if (!first) return null;
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

function sameOrigin(req: Request, res: Response, next: NextFunction) {
  const origin = req.header('origin');
  if (!origin) return next();
  const expected = hostnameOf(req.header('x-forwarded-host')) ?? hostnameOf(req.header('host'));
  if (!expected || hostnameOf(origin) !== expected) {
    res.status(403).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Request blocked.' }, id: null });
    return;
  }
  next();
}

export function registerMcp(app: Application, { pool }: { pool: PgPool }) {
  app.post('/mcp', sameOrigin, async (req: Request, res: Response) => {
    const userId = req.header('x-forwarded-user')?.trim();
    if (!userId) {
      res.status(401).json({ jsonrpc: '2.0', error: { code: -32001, message: 'Please sign in.' }, id: null });
      return;
    }
    // Stateless: a fresh server and transport per request, scoped to this user.
    const server = buildServer(pool, userId, appUrlFor(req));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[mcp] request failed', err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error.' }, id: null });
      }
    }
  });

  const notAllowed = (_req: Request, res: Response) => {
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  };
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
}

