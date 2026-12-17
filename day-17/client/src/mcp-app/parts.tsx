import {
  Badge,
  Button,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@databricks/appkit-ui/react';
import { CalendarDays } from 'lucide-react';
import { categoryIcons } from './icons';
import { useState } from 'react';
import { categories, priorities, priorityLabels, type Category, type Priority } from '../pages/home/data';
import { addDays, dueTone, fmtDate, type BoardTask, type TaskEdit } from './model';
import type { TodoActions } from './useTodoBridge';

export function CategoryTag({ category }: { category: Category }) {
  const Icon = categoryIcons[category];
  return (
    <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
      <Icon className="size-3.5" aria-hidden="true" />
      {category}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: Priority }) {
  const variant = priority === 'high' ? 'destructive' : priority === 'medium' ? 'secondary' : 'outline';
  return (
    <Badge variant={variant} className="shrink-0 text-[11px]">
      {priorityLabels[priority]}
    </Badge>
  );
}

const toneClass = {
  overdue: 'text-destructive font-semibold',
  today: 'text-primary font-semibold',
  soon: 'text-foreground',
  later: 'text-muted-foreground',
  none: 'text-muted-foreground',
} as const;

export function DueLabel({ task, today }: { task: BoardTask; today: string }) {
  const tone = dueTone(task, today);
  const prefix = tone === 'overdue' ? 'Overdue · ' : tone === 'today' ? 'Today · ' : '';
  return (
    <span className={`inline-flex items-center gap-1 text-xs ${toneClass[tone]}`}>
      <CalendarDays className="size-3.5" aria-hidden="true" />
      {prefix}
      {fmtDate(task.dueDate)}
    </span>
  );
}

function asPriority(v: string): Priority | undefined {
  return priorities.find((p) => p === v);
}
function asCategory(v: string): Category | undefined {
  return categories.find((c) => c === v);
}

/** Inline editor for the fields Santa changes most: priority, deadline, category. Saves on Save. */
export function QuickEdit({
  task,
  today,
  actions,
  onClose,
}: {
  task: BoardTask;
  today: string;
  actions: TodoActions;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(task.title);
  const [priority, setPriority] = useState<Priority>(task.priority);
  const [category, setCategory] = useState<Category>(task.category);
  const [dueDate, setDueDate] = useState(task.dueDate ?? '');
  const [saving, setSaving] = useState(false);
  const id = `edit-${task.id}`;

  async function save() {
    const edit: TaskEdit = {};
    const changed: string[] = [];
    if (title.trim() && title.trim() !== task.title) {
      edit.title = title.trim();
      changed.push('renamed');
    }
    if (priority !== task.priority) {
      edit.priority = priority;
      changed.push(`set priority to ${priority} on`);
    }
    if (category !== task.category) {
      edit.category = category;
      changed.push(`moved to ${category}`);
    }
    const nextDue = dueDate || null;
    if (nextDue !== task.dueDate) {
      edit.dueDate = nextDue;
      changed.push(nextDue ? `set the deadline to ${nextDue} on` : 'cleared the deadline on');
    }
    if (changed.length === 0) return onClose();
    setSaving(true);
    const ok = await actions.update(task.id, edit, changed.join(', '));
    setSaving(false);
    if (ok) onClose();
  }

  return (
    <div className="grid gap-3 rounded-xl border border-border bg-muted/50 p-3 sm:grid-cols-2">
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${id}-title`} className="text-xs">
          Task
        </Label>
        <Input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} className="h-9" />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-priority`} className="text-xs">
          Priority
        </Label>
        <Select value={priority} onValueChange={(v: string) => setPriority(asPriority(v) ?? priority)}>
          <SelectTrigger id={`${id}-priority`} className="h-9 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {priorities.map((p) => (
              <SelectItem key={p} value={p}>
                {priorityLabels[p]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-category`} className="text-xs">
          Category
        </Label>
        <Select value={category} onValueChange={(v: string) => setCategory(asCategory(v) ?? category)}>
          <SelectTrigger id={`${id}-category`} className="h-9 w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label htmlFor={`${id}-due`} className="text-xs">
          Deadline
        </Label>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            id={`${id}-due`}
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            className="h-9 w-auto"
          />
          <Button type="button" size="sm" variant="outline" onClick={() => setDueDate(today)}>
            Today
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setDueDate(addDays(dueDate || today, 7))}>
            +1 week
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setDueDate('')}>
            No date
          </Button>
        </div>
      </div>
      <div className="flex flex-wrap justify-between gap-2 sm:col-span-2">
        <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => void actions.remove(task.id)}>
          Delete task
        </Button>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="button" size="sm" onClick={() => void save()} disabled={saving}>
            Save changes
          </Button>
        </div>
      </div>
    </div>
  );
}
