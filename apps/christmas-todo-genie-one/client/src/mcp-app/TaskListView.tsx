import {
  Button,
  Checkbox,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@databricks/appkit-ui/react';
import { ChevronDown, ChevronUp, Pencil, Search } from 'lucide-react';
import { useState } from 'react';
import { categories, priorities, priorityLabels, statusLabels, statuses } from '../pages/home/data';
import { byUrgency, fmtHours, matchesFilter, type BoardData, type BoardFilter, type DueFilter } from './model';
import { CategoryTag, DueLabel, PriorityBadge, QuickEdit } from './parts';
import type { TodoActions } from './useTodoBridge';

const dueOptions: { value: DueFilter; label: string }[] = [
  { value: 'any', label: 'Any date' },
  { value: 'today_or_overdue', label: 'Today & overdue' },
  { value: 'today', label: 'Due today' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'this_week', label: 'Next 7 days' },
  { value: 'no_date', label: 'No date' },
];

type StatusChoice = 'open' | 'all' | (typeof statuses)[number];

function statusChoiceOf(f: BoardFilter): StatusChoice {
  if (f.status === 'open') return 'open';
  if (Array.isArray(f.status) && f.status.length === 1 && f.status[0]) return f.status[0];
  return 'all';
}

export function TaskListView({ board, actions }: { board: BoardData; actions: TodoActions }) {
  const initial = board.filter ?? {};
  const [query, setQuery] = useState(initial.query ?? '');
  const [statusChoice, setStatusChoice] = useState<StatusChoice>(statusChoiceOf(initial));
  const [due, setDue] = useState<DueFilter>(initial.due ?? 'any');
  const [category, setCategory] = useState<string>(initial.category?.length === 1 ? (initial.category[0] ?? 'all') : 'all');
  const [priority, setPriority] = useState<string>(initial.priority?.length === 1 ? (initial.priority[0] ?? 'all') : 'all');
  const [editing, setEditing] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  // Tasks changed in this view stay visible (e.g. a just-completed task under "Not done") until the filters change.
  const [kept, setKept] = useState<Set<string>>(new Set());
  const keep = (id: string) => setKept((prev) => new Set(prev).add(id));
  const refilter = <T,>(set: (v: T) => void) => (v: T) => {
    setKept(new Set());
    set(v);
  };

  const filter: BoardFilter = {
    query,
    due,
    dueFrom: initial.dueFrom,
    dueTo: initial.dueTo,
    status: statusChoice === 'all' ? undefined : statusChoice === 'open' ? 'open' : [statusChoice],
    category: category === 'all' ? undefined : categories.filter((c) => c === category),
    priority: priority === 'all' ? undefined : priorities.filter((p) => p === priority),
  };
  const shown = board.tasks.filter((t) => kept.has(t.id) || matchesFilter(t, filter, board.today)).sort(byUrgency);
  const openMinutes = shown.filter((t) => t.status !== 'done').reduce((s, t) => s + t.estimateMinutes, 0);

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-[1.6fr_repeat(4,1fr)]">
        <div className="relative col-span-2 sm:col-span-1">
          <Label htmlFor="list-search" className="sr-only">
            Search tasks
          </Label>
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
          <Input
            id="list-search"
            placeholder="Search tasks"
            value={query}
            onChange={(e) => refilter(setQuery)(e.target.value)}
            className="h-9 pl-8"
          />
        </div>
        <FilterSelect
          id="list-status"
          label="Status"
          value={statusChoice}
          onChange={(v) => refilter(setStatusChoice)(v === 'open' || v === 'all' ? v : (statuses.find((s) => s === v) ?? 'all'))}
          options={[
            { value: 'open', label: 'Not done' },
            { value: 'all', label: 'All statuses' },
            ...statuses.map((s) => ({ value: s, label: statusLabels[s] })),
          ]}
        />
        <FilterSelect
          id="list-due"
          label="Deadline"
          value={due}
          onChange={(v) => refilter(setDue)(dueOptions.find((o) => o.value === v)?.value ?? 'any')}
          options={dueOptions}
        />
        <FilterSelect
          id="list-category"
          label="Category"
          value={category}
          onChange={refilter(setCategory)}
          options={[{ value: 'all', label: 'All categories' }, ...categories.map((c) => ({ value: c, label: c }))]}
        />
        <FilterSelect
          id="list-priority"
          label="Priority"
          value={priority}
          onChange={refilter(setPriority)}
          options={[{ value: 'all', label: 'All priorities' }, ...priorities.map((p) => ({ value: p, label: priorityLabels[p] }))]}
        />
      </div>

      <p className="text-xs text-muted-foreground" aria-live="polite">
        {shown.length} task{shown.length === 1 ? '' : 's'} · {fmtHours(openMinutes)} of open work
      </p>

      {shown.length === 0 ? (
        <p className="rounded-xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">
          {board.tasks.length === 0 ? 'Your list is empty. Ask in the chat to add tasks.' : 'No tasks match these filters.'}
        </p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border bg-card">
          {shown.map((t) => {
            const done = t.status === 'done';
            const stepsDone = t.subtasks.filter((s) => s.done).length;
            const isOpen = expanded.has(t.id);
            return (
              <li key={t.id} className="px-3 py-2.5">
                <div className="flex items-start gap-3">
                  <Checkbox
                    id={`done-${t.id}`}
                    checked={done}
                    onCheckedChange={(v: boolean | 'indeterminate') => {
                      keep(t.id);
                      void actions.setDone(t.id, v === true);
                    }}
                    className="mt-0.5"
                    aria-label={done ? `Reopen ${t.title}` : `Complete ${t.title}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Label
                        htmlFor={`done-${t.id}`}
                        className={`cursor-pointer text-sm font-semibold ${done ? 'text-muted-foreground line-through' : ''}`}
                      >
                        {t.title}
                      </Label>
                      <PriorityBadge priority={t.priority} />
                      {t.status === 'in_progress' && <span className="text-xs font-medium text-secondary">In progress</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                      <DueLabel task={t} today={board.today} />
                      <CategoryTag category={t.category} />
                      {t.subtasks.length > 0 && (
                        <Button
                          variant="link"
                          size="sm"
                          className="h-auto p-0 text-xs text-muted-foreground"
                          onClick={() => toggleExpanded(t.id)}
                          aria-expanded={isOpen}
                        >
                          {stepsDone}/{t.subtasks.length} steps
                          {isOpen ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                        </Button>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0"
                    aria-label={`Edit ${t.title}`}
                    onClick={() => {
                      keep(t.id);
                      setEditing(editing === t.id ? null : t.id);
                    }}
                  >
                    <Pencil className="size-4" />
                  </Button>
                </div>
                {isOpen && (
                  <ul className="ml-7 mt-2 space-y-1.5">
                    {t.subtasks.map((s) => (
                      <li key={s.id} className="flex items-center gap-2">
                        <Checkbox
                          id={`step-${s.id}`}
                          checked={s.done}
                          onCheckedChange={(v: boolean | 'indeterminate') => void actions.setSubtask(s.id, v === true, s.title)}
                        />
                        <Label
                          htmlFor={`step-${s.id}`}
                          className={`cursor-pointer text-sm font-normal ${s.done ? 'text-muted-foreground line-through' : ''}`}
                        >
                          {s.title}
                        </Label>
                      </li>
                    ))}
                  </ul>
                )}
                {editing === t.id && (
                  <div className="ml-7 mt-2">
                    <QuickEdit task={t} today={board.today} actions={actions} onClose={() => setEditing(null)} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FilterSelect({
  id,
  label,
  value,
  onChange,
  options,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div>
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-9 w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
