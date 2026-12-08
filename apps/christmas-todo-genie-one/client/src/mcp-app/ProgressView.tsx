import { Checkbox, Label, Progress } from '@databricks/appkit-ui/react';
import { byUrgency, fmtHours, type BoardData } from './model';
import { categoryIcons } from './icons';
import { CategoryTag, DueLabel, PriorityBadge } from './parts';
import type { TodoActions } from './useTodoBridge';

export function ProgressView({ board, actions }: { board: BoardData; actions: TodoActions }) {
  const s = board.stats;
  const open = board.tasks.filter((t) => t.status !== 'done').sort(byUrgency);
  const overdue = open.filter((t) => t.dueDate !== null && t.dueDate < board.today);
  const upcoming = open.filter((t) => t.dueDate !== null && t.dueDate >= board.today).slice(0, 5);
  const outstandingHigh = open.filter((t) => t.priority === 'high' && !overdue.includes(t) && !upcoming.includes(t)).slice(0, 5);

  const kpis = [
    { label: 'Days to Christmas', value: String(s.daysToChristmas) },
    { label: 'Open tasks', value: String(s.open), sub: `${fmtHours(s.openMinutes)} of work` },
    { label: 'Overdue', value: String(s.overdue), alert: s.overdue > 0 },
    { label: 'Due in 7 days', value: String(s.dueNext7Days), sub: `${s.dueToday} today` },
  ];

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border border-t-4 border-t-primary bg-card p-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-sm text-muted-foreground">Christmas readiness</p>
            <p className="text-4xl font-bold tracking-tight">{s.percentDone}%</p>
          </div>
          <p className="text-sm text-muted-foreground">
            {s.done} of {s.total} tasks done
          </p>
        </div>
        <Progress value={s.percentDone} className="mt-3 h-3" aria-label={`${s.percentDone}% of tasks done`} />
        <p className="mt-2 text-sm">{s.readiness}</p>
      </section>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-xl border border-border bg-card p-3">
            <p className="text-xs text-muted-foreground">{k.label}</p>
            <p className={`text-2xl font-bold ${k.alert ? 'text-destructive' : ''}`}>{k.value}</p>
            {k.sub && <p className="text-xs text-muted-foreground">{k.sub}</p>}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-bold">Progress by category</h2>
          {s.byCategory.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No tasks yet.</p>
          ) : (
            <ul className="mt-3 space-y-3">
              {s.byCategory.map((c) => {
                const Icon = categoryIcons[c.category];
                const pct = c.total ? Math.round((c.done / c.total) * 100) : 0;
                return (
                  <li key={c.category}>
                    <div className="flex items-center justify-between text-sm">
                      <span className="inline-flex items-center gap-1.5">
                        <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                        {c.category}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {c.done}/{c.total}
                      </span>
                    </div>
                    <Progress value={pct} className="mt-1 h-2" aria-label={`${c.category}: ${pct}% done`} />
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-bold">Needs attention</h2>
          <TaskChecklist title="Overdue" tasks={overdue} board={board} actions={actions} empty="Nothing overdue." />
          <TaskChecklist title="Coming up" tasks={upcoming} board={board} actions={actions} empty="No upcoming deadlines." />
          {outstandingHigh.length > 0 && (
            <TaskChecklist title="High priority, no deadline soon" tasks={outstandingHigh} board={board} actions={actions} empty="" />
          )}
        </section>
      </div>

    </div>
  );
}

function TaskChecklist({
  title,
  tasks,
  board,
  actions,
  empty,
}: {
  title: string;
  tasks: BoardData['tasks'];
  board: BoardData;
  actions: TodoActions;
  empty: string;
}) {
  return (
    <div className="mt-3">
      <h3 className="text-xs font-semibold text-muted-foreground">{title}</h3>
      {tasks.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-1 space-y-2">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-start gap-2">
              <Checkbox
                id={`p-${title}-${t.id}`}
                checked={t.status === 'done'}
                onCheckedChange={(v: boolean | 'indeterminate') => void actions.setDone(t.id, v === true)}
                className="mt-0.5"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Label htmlFor={`p-${title}-${t.id}`} className="cursor-pointer text-sm font-semibold">
                    {t.title}
                  </Label>
                  <PriorityBadge priority={t.priority} />
                </div>
                <div className="mt-0.5 flex flex-wrap gap-x-3">
                  <DueLabel task={t} today={board.today} />
                  <CategoryTag category={t.category} />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
