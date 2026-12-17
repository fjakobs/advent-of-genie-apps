import { Button } from '@databricks/appkit-ui/react';
import { ArrowLeft, ArrowRight, Pencil } from 'lucide-react';
import { useState } from 'react';
import { statusLabels, statuses, type TaskStatus } from '../pages/home/data';
import { byUrgency, fmtHours, type BoardData, type BoardTask } from './model';
import { CategoryTag, DueLabel, PriorityBadge, QuickEdit } from './parts';
import type { TodoActions } from './useTodoBridge';

const columnAccent: Record<TaskStatus, string> = {
  todo: 'border-t-primary',
  in_progress: 'border-t-warning',
  done: 'border-t-secondary',
};

export function TaskBoardView({ board, actions }: { board: BoardData; actions: TodoActions }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<TaskStatus | null>(null);
  const categoryFilter = board.filter?.category;
  const tasks = board.tasks.filter((t) => !categoryFilter?.length || categoryFilter.includes(t.category));

  function move(t: BoardTask, to: TaskStatus) {
    if (t.status === to) return;
    void actions.update(t.id, { status: to }, `moved to ${statusLabels[to]}:`);
  }

  return (
    <div className="space-y-3">
      {categoryFilter?.length ? (
        <p className="text-xs text-muted-foreground">Showing {categoryFilter.join(', ')} tasks.</p>
      ) : null}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {statuses.map((status, i) => {
          const col = tasks.filter((t) => t.status === status).sort(byUrgency);
          return (
            <section
              key={status}
              aria-label={statusLabels[status]}
              className={`rounded-xl border border-border border-t-4 ${columnAccent[status]} bg-muted/40 p-2 ${
                dragOver === status ? 'ring-2 ring-ring' : ''
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(status);
              }}
              onDragLeave={() => setDragOver(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(null);
                const t = tasks.find((x) => x.id === e.dataTransfer.getData('text/plain'));
                if (t) move(t, status);
              }}
            >
              <header className="flex items-baseline justify-between px-1 pb-2">
                <h2 className="text-sm font-bold">{statusLabels[status]}</h2>
                <span className="text-xs text-muted-foreground">
                  {col.length} · {fmtHours(col.reduce((s, t) => s + t.estimateMinutes, 0))}
                </span>
              </header>
              <ul className="space-y-2">
                {col.length === 0 && (
                  <li className="rounded-lg border border-dashed border-border px-3 py-4 text-center text-xs text-muted-foreground">
                    Drop tasks here
                  </li>
                )}
                {col.map((t) => (
                  <li
                    key={t.id}
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData('text/plain', t.id)}
                    className="cursor-grab rounded-lg border border-border bg-card p-2.5 shadow-sm active:cursor-grabbing"
                  >
                    <div className="flex items-start gap-2">
                      <p className={`min-w-0 flex-1 text-sm font-semibold ${status === 'done' ? 'text-muted-foreground line-through' : ''}`}>
                        {t.title}
                      </p>
                      <PriorityBadge priority={t.priority} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <DueLabel task={t} today={board.today} />
                      <CategoryTag category={t.category} />
                      {t.subtasks.length > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {t.subtasks.filter((s) => s.done).length}/{t.subtasks.length} steps
                        </span>
                      )}
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-1">
                      <div className="flex gap-1">
                        {i > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            onClick={() => move(t, statuses[i - 1] ?? status)}
                            aria-label={`Move ${t.title} to ${statusLabels[statuses[i - 1] ?? status]}`}
                          >
                            <ArrowLeft className="size-3.5" /> {statusLabels[statuses[i - 1] ?? status]}
                          </Button>
                        )}
                        {i < statuses.length - 1 && (
                          <Button
                            size="sm"
                            variant={statuses[i + 1] === 'done' ? 'default' : 'outline'}
                            className="h-7 px-2 text-xs"
                            onClick={() => move(t, statuses[i + 1] ?? status)}
                            aria-label={`Move ${t.title} to ${statusLabels[statuses[i + 1] ?? status]}`}
                          >
                            {statusLabels[statuses[i + 1] ?? status]} <ArrowRight className="size-3.5" />
                          </Button>
                        )}
                      </div>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-7"
                        aria-label={`Edit ${t.title}`}
                        onClick={() => setEditing(editing === t.id ? null : t.id)}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                    </div>
                    {editing === t.id && (
                      <div className="mt-2">
                        <QuickEdit task={t} today={board.today} actions={actions} onClose={() => setEditing(null)} />
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
