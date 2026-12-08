import type { App } from '@modelcontextprotocol/ext-apps';
import { useApp, useHostStyleVariables } from '@modelcontextprotocol/ext-apps/react';
import { useEffect, useRef, useState } from 'react';
import { localToday } from '../pages/home/data';
import { parseBoard, type BoardData, type TaskEdit } from './model';

type Status = { kind: 'idle' | 'saving' | 'saved' | 'error'; text: string };

function textOf(result: { content?: { type: string; text?: string }[] }): string {
  return (result.content ?? [])
    .map((c) => (c.type === 'text' ? (c.text ?? '') : ''))
    .join(' ')
    .trim();
}

type CallOutcome = { ok: true; board: BoardData | null } | { ok: false; message: string };

/** Calls one of the app's MCP tools through the host. */
async function callTool(app: App, name: string, args: Record<string, unknown>): Promise<CallOutcome> {
  try {
    const r = await app.callServerTool({ name, arguments: args });
    if (r.isError) return { ok: false, message: textOf(r) || "That change couldn't be saved." };
    return { ok: true, board: parseBoard(r.structuredContent) };
  } catch {
    return { ok: false, message: "That change couldn't be saved. Please try again." };
  }
}

function applyTheme(theme: string | undefined) {
  if (theme !== 'light' && theme !== 'dark') return;
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  document.documentElement.style.colorScheme = theme;
}

/**
 * Connects the view to its MCP host (Genie One): receives the tool result that opened it,
 * calls the app's MCP tools to save changes, and tells the conversation what the user changed.
 */
export function useTodoBridge() {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [status, setStatus] = useState<Status>({ kind: 'idle', text: '' });
  const [loadError, setLoadError] = useState('');
  const today = localToday();
  const gotResult = useRef(false);

  const { app, isConnected, error } = useApp({
    appInfo: { name: 'christmas-todo-view', version: '1.0.0' },
    capabilities: {},
    onAppCreated: (created: App) => {
      created.addEventListener('toolresult', (params) => {
        const parsed = parseBoard(params.structuredContent);
        if (parsed) {
          gotResult.current = true;
          setBoard(parsed);
        }
      });
      created.addEventListener('hostcontextchanged', (ctx) => applyTheme(ctx.theme));
    },
  });
  useHostStyleVariables(app, app?.getHostContext());

  useEffect(() => {
    if (!app || !isConnected) return;
    applyTheme(app.getHostContext()?.theme);
    // The host normally sends the tool result that opened this view; fetch it ourselves if it doesn't.
    const timer = window.setTimeout(() => {
      if (gotResult.current) return;
      app
        .callServerTool({ name: 'app_get_board', arguments: { today } })
        .then((r) => {
          const parsed = parseBoard(r.structuredContent);
          if (parsed) setBoard(parsed);
          else setLoadError("Your list couldn't be loaded.");
        })
        .catch(() => setLoadError("Your list couldn't be loaded."));
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [app, isConnected, today]);

  /** Runs a write tool, refreshes the view from its result, and shares the change with the conversation. */
  async function run(name: string, args: Record<string, unknown>, contextNote: string): Promise<boolean> {
    if (!app) return false;
    setStatus({ kind: 'saving', text: 'Saving…' });
    const outcome = await callTool(app, name, { ...args, today });
    if (!outcome.ok) {
      setStatus({ kind: 'error', text: outcome.message });
      return false;
    }
    const parsed = outcome.board;
    if (parsed) setBoard((prev) => ({ ...parsed, view: prev?.view ?? parsed.view, filter: prev?.filter }));
    setStatus({ kind: 'saved', text: `Saved: ${contextNote}` });
    const progress = parsed
      ? `${parsed.stats.done} of ${parsed.stats.total} tasks are done (${parsed.stats.percentDone}%).`
      : '';
    app
      .updateModelContext({
        content: [{ type: 'text', text: `In the Christmas to-do view, the user just: ${contextNote}. ${progress}` }],
      })
      .catch(() => undefined);
    return true;
  }

  const titleOf = (id: string) => board?.tasks.find((t) => t.id === id)?.title ?? 'a task';

  const actions = {
    setDone: (id: string, done: boolean) =>
      run(done ? 'complete_tasks' : 'reopen_tasks', { taskIds: [id] }, `${done ? 'completed' : 'reopened'} "${titleOf(id)}"`),
    update: (id: string, edit: TaskEdit, what: string) =>
      run('update_tasks', { updates: [{ taskId: id, ...edit }], description: `Updated "${titleOf(id)}"` }, `${what} "${titleOf(id)}"`),
    remove: (id: string) => run('delete_tasks', { taskIds: [id] }, `deleted "${titleOf(id)}"`),
    setSubtask: (subtaskId: string, done: boolean, title: string) =>
      run('set_subtask_done', { subtaskId, done }, `${done ? 'checked off' : 'unchecked'} the step "${title}"`),
    undo: () => run('undo_last_change', {}, 'undid the last change'),
    /** Opens the standalone app in a new tab, through the host when it supports opening links. */
    openFullApp: async (url: string) => {
      const viaHost = app ? await app.openLink({ url }).catch(() => null) : null;
      if (!viaHost || viaHost.isError) window.open(url, '_blank', 'noopener');
    },
    refresh: async () => {
      if (!app) return;
      const outcome = await callTool(app, 'app_get_board', { today });
      const parsed = outcome.ok ? outcome.board : null;
      if (parsed) setBoard((prev) => ({ ...parsed, view: prev?.view ?? parsed.view, filter: prev?.filter }));
    },
  };

  return {
    board,
    status,
    today,
    connected: isConnected,
    error: error ? 'The view could not connect to the chat.' : loadError,
    actions,
  };
}

export type TodoActions = ReturnType<typeof useTodoBridge>['actions'];
