// Promoted from client/src/design/index.tsx
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Label,
  Progress,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Textarea,
} from '@databricks/appkit-ui/react';
import {
  AlarmClock,
  Bell,
  CalendarClock,
  Check,
  Clock,
  Gift,
  Lightbulb,
  ListTree,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Star,
  Trash2,
  TriangleAlert,
  Undo2,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  categories,
  changeFields,
  daysBetween,
  examplePrompts,
  fieldLabels,
  milestoneLabel,
  nextChristmas,
  priorities,
  priorityLabels,
  statusLabels,
  statuses,
  useHomeData,
} from './data';
import type {
  ActionResult,
  Category,
  ChangeField,
  Focus,
  NewTask,
  Priority,
  ProposalRow,
  Subtask,
  SuggestionKind,
  Task,
  TaskPatch,
} from './data';

const mono = { fontFamily: "'DM Mono', ui-monospace, monospace" };

type ReviewRow = {
  id: string;
  taskTitle: string;
  fieldLabel: string;
  from: string;
  to: string;
  source: ProposalRow;
};

const priorityRank: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

const kindIcons: Record<SuggestionKind, typeof Bell> = {
  schedule: CalendarClock,
  split: ListTree,
  reminder: Bell,
  forgotten: Lightbulb,
  conflict: AlarmClock,
  idea: Sparkles,
};

const timeOptions: { minutes: number; label: string }[] = [
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 h' },
  { minutes: 120, label: '2 h' },
  { minutes: 240, label: 'Half day' },
];

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function fmtWhen(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function fmtMinutes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function asPriority(v: string): Priority | undefined {
  const lower = v.toLowerCase();
  return priorities.find((p) => p === lower);
}

function asCategory(v: string): Category | undefined {
  return categories.find((c) => c.toLowerCase() === v.toLowerCase());
}

function asField(v: string | null): ChangeField | undefined {
  return changeFields.find((f) => f === v);
}

function fmtChangeValue(field: ChangeField, v: string): string {
  if (!v) return '—';
  if (field === 'dueDate') return fmtDate(v);
  if (field === 'priority') {
    const p = asPriority(v);
    return p ? priorityLabels[p] : v;
  }
  if (field === 'status') {
    const s = statuses.find((x) => x === v);
    return s ? statusLabels[s] : v;
  }
  if (field === 'estimateMinutes') return fmtMinutes(Number(v));
  return v;
}

function toReviewRow(r: ProposalRow): ReviewRow {
  if (r.kind === 'create' && r.create) {
    const c = r.create;
    const subs = c.subtasks.length > 0 ? ` · ${c.subtasks.length} subtasks` : '';
    return {
      id: r.id,
      taskTitle: r.taskTitle,
      fieldLabel: 'New task',
      from: '—',
      to: `${c.category}, ${priorityLabels[c.priority].toLowerCase()}, due ${fmtDate(c.dueDate)}${subs}`,
      source: r,
    };
  }
  if (r.kind === 'addSubtasks' && r.addSubtasks) {
    return {
      id: r.id,
      taskTitle: r.taskTitle,
      fieldLabel: 'New subtasks',
      from: '—',
      to: r.addSubtasks.subtasks.join(', '),
      source: r,
    };
  }
  const field = asField(r.field) ?? 'title';
  return {
    id: r.id,
    taskTitle: r.taskTitle,
    fieldLabel: fieldLabels[field],
    from: fmtChangeValue(field, r.from),
    to: fmtChangeValue(field, r.to),
    source: r,
  };
}

function priorityClass(p: Priority): string {
  if (p === 'high') return 'border-primary/30 bg-primary/10 text-primary';
  if (p === 'medium') return 'border-transparent bg-accent text-accent-foreground';
  return 'border-border bg-muted text-muted-foreground';
}

function DatabricksMark() {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true" className="advent-header__mark">
      <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
    </svg>
  );
}

type Draft = { title: string; category: Category; priority: Priority; dueDate: string; estimate: string };

function emptyDraft(today: string): Draft {
  return { title: '', category: 'Gifts', priority: 'medium', dueDate: today, estimate: '30' };
}

function TaskFields({ idPrefix, draft, onChange }: { idPrefix: string; draft: Draft; onChange: (d: Draft) => void }) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-category`} className="text-xs">
          Category
        </Label>
        <Select
          value={draft.category}
          onValueChange={(v: string) => onChange({ ...draft, category: asCategory(v) ?? draft.category })}
        >
          <SelectTrigger id={`${idPrefix}-category`} className="w-full">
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
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-priority`} className="text-xs">
          Priority
        </Label>
        <Select
          value={draft.priority}
          onValueChange={(v: string) => onChange({ ...draft, priority: asPriority(v) ?? draft.priority })}
        >
          <SelectTrigger id={`${idPrefix}-priority`} className="w-full">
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
        <Label htmlFor={`${idPrefix}-due`} className="text-xs">
          Due date
        </Label>
        <Input
          id={`${idPrefix}-due`}
          type="date"
          value={draft.dueDate}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...draft, dueDate: e.target.value })}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-estimate`} className="text-xs">
          Estimate (minutes)
        </Label>
        <Input
          id={`${idPrefix}-estimate`}
          type="number"
          min={0}
          max={1440}
          step={5}
          value={draft.estimate}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...draft, estimate: e.target.value })}
        />
      </div>
    </div>
  );
}

function estimateOf(d: Draft): number {
  const n = Math.round(Number(d.estimate));
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 1440) : 30;
}

function Celebration({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    const t = window.setTimeout(onDone, 4500);
    return () => window.clearTimeout(t);
  }, [message, onDone]);
  const stars = [0, 1, 2, 3, 4, 5, 6, 7];
  return (
    <div
      className="relative overflow-visible rounded-2xl border border-warning/40 bg-card px-4 py-4 shadow-sm"
      role="status"
    >
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        {stars.map((i) => (
          <Star
            key={i}
            className={`elf-burst elf-burst-${i} absolute left-1/2 top-1/2 size-4 fill-current text-warning`}
          />
        ))}
      </div>
      <p className="relative flex items-center justify-center gap-2 text-center text-base font-bold">
        <Star className="size-5 fill-current text-warning" aria-hidden="true" />
        {message}
        <Star className="size-5 fill-current text-warning" aria-hidden="true" />
      </p>
    </div>
  );
}

export default function DraftPage() {
  const data = useHomeData();
  const { tasks, subtasks: subs, today } = data;

  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [status, setStatus] = useState('');
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState('');
  const [promptShown, setPromptShown] = useState('');
  const [summary, setSummary] = useState('');
  const [dupNote, setDupNote] = useState('');
  const [proposing, setProposing] = useState(false);
  const [applying, setApplying] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [editDraft, setEditDraft] = useState<Draft>(emptyDraft(today));
  const [adding, setAdding] = useState(false);
  const [addDraft, setAddDraft] = useState<Draft>(emptyDraft(today));
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sparkleId, setSparkleId] = useState<string | null>(null);
  const [breakingId, setBreakingId] = useState<string | null>(null);
  const [focusMinutes, setFocusMinutes] = useState<number | null>(null);
  const [focus, setFocus] = useState<Focus | null>(null);
  const [focusing, setFocusing] = useState(false);
  const [focusError, setFocusError] = useState('');
  const [celebration, setCelebration] = useState<string | null>(null);
  const reviewRef = useRef<HTMLDivElement>(null);

  const minutes = focusMinutes ?? data.availableMinutes;
  const [revealId, setRevealId] = useState<string | null>(null);

  // Scroll to a task once it is on screen (it may arrive with the next state update) and highlight it briefly.
  useEffect(() => {
    if (!revealId) return;
    const el = document.getElementById(`task-row-${revealId}`);
    if (!el) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
    const t = window.setTimeout(() => setRevealId(null), 2500);
    return () => window.clearTimeout(t);
  }, [revealId, tasks]);

  function reveal(taskId: string | undefined) {
    if (!taskId) return;
    setExpandedId(taskId);
    setRevealId(taskId);
  }

  useEffect(() => {
    if (!sparkleId) return;
    const t = window.setTimeout(() => setSparkleId(null), 1100);
    return () => window.clearTimeout(t);
  }, [sparkleId]);

  function report(r: ActionResult) {
    if (!r.ok) {
      setStatus(r.error);
      return false;
    }
    setStatus(r.message);
    if (r.newMilestones.length > 0) setCelebration(milestoneLabel(r.newMilestones[r.newMilestones.length - 1] ?? ''));
    return true;
  }

  async function undo() {
    report(await data.undo());
  }

  async function askElf(text: string) {
    const trimmed = text.trim();
    if (!trimmed) {
      setNoteError('Write at least one thing you need to do.');
      return;
    }
    setNoteError('');
    setProposing(true);
    setStatus('The elf is reading your note…');
    const r = await data.propose(trimmed);
    setProposing(false);
    if (!r.ok) {
      setStatus(r.error);
      return;
    }
    const p = r.proposal;
    const fresh = p.rows.map(toReviewRow);
    setRows(fresh);
    setSelected(new Set(fresh.map((x) => x.id)));
    setPromptShown(p.prompt);
    setSummary(p.summary);
    setDupNote(p.duplicateNote);
    if (p.focus) {
      setFocus(p.focus);
      setFocusError('');
    }
    setNote('');
    if (fresh.length > 0) {
      setStatus(`The elf drafted ${fresh.length} change${fresh.length === 1 ? '' : 's'}. Review them below.`);
      window.requestAnimationFrame(() => reviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    } else if (p.focus) {
      setStatus("The elf picked your focus for today. See Today's priorities.");
    } else if (p.duplicatesSkipped > 0) {
      setStatus("That's already on your list. Here it is.");
      reveal(p.duplicateTaskIds[0]);
    } else {
      setStatus(p.summary || 'The elf found nothing to change.');
    }
  }

  const chosen = rows.filter((r) => selected.has(r.id));

  async function applySelected() {
    if (chosen.length === 0) return;
    setApplying(true);
    const n = chosen.length;
    const r = await data.apply({
      description: `Applied ${n} change${n === 1 ? '' : 's'} from the elf`,
      creates: chosen.flatMap((x) => (x.source.create ? [x.source.create] : [])),
      updates: chosen.flatMap((x) => (x.source.update ? [x.source.update] : [])),
      addSubtasks: chosen.flatMap((x) => (x.source.addSubtasks ? [x.source.addSubtasks] : [])),
    });
    setApplying(false);
    if (report(r)) {
      const firstExisting = chosen.map((x) => x.source.update?.taskId ?? x.source.addSubtasks?.taskId).find(Boolean);
      reveal(r.ok ? (r.newTaskIds[0] ?? firstExisting) : undefined);
      setRows(rows.filter((x) => !selected.has(x.id)));
      setSelected(new Set());
      setDupNote('');
    }
  }

  function discard() {
    setRows([]);
    setSelected(new Set());
    setDupNote('');
    setSummary('');
    setPromptShown('');
    if (rows.length > 0) setStatus("Discarded the elf's proposed changes. Nothing was saved.");
  }

  function toggleRow(id: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function toggleTask(t: Task) {
    const nowDone = t.status !== 'done';
    if (nowDone) setSparkleId(t.id);
    report(await data.updateTask(t.id, { status: nowDone ? 'done' : 'todo' }));
  }

  function startEdit(t: Task) {
    setEditingId(t.id);
    setEditText(t.title);
    setEditDraft({
      title: t.title,
      category: t.category,
      priority: t.priority,
      dueDate: t.dueDate ?? '',
      estimate: String(t.estimateMinutes),
    });
  }

  async function saveEdit(t: Task) {
    const title = editText.trim();
    if (!title) return;
    const patch: TaskPatch = {
      title,
      category: editDraft.category,
      priority: editDraft.priority,
      dueDate: editDraft.dueDate || null,
      estimateMinutes: estimateOf(editDraft),
    };
    if (report(await data.updateTask(t.id, patch))) setEditingId(null);
  }

  async function addTask() {
    const title = addDraft.title.trim();
    if (!title) return;
    const t: NewTask = {
      title,
      category: addDraft.category,
      priority: addDraft.priority,
      dueDate: addDraft.dueDate || null,
      estimateMinutes: estimateOf(addDraft),
      subtasks: [],
    };
    const r = await data.createTask(t);
    if (report(r)) {
      if (r.ok) reveal(r.newTaskIds[0]);
      setAddDraft({ ...emptyDraft(today), category: addDraft.category });
    }
  }

  async function removeTask(t: Task) {
    const r = await data.deleteTask(t.id);
    if (r.ok) setStatus(`${r.message}. Use Undo to bring it back.`);
    else setStatus(r.error);
  }

  async function breakIntoSubtasks(t: Task) {
    setBreakingId(t.id);
    setStatus(`The elf is splitting "${t.title}" into steps…`);
    const r = await data.breakDown(t.id);
    setBreakingId(null);
    if (report(r)) setExpandedId(t.id);
  }

  async function toggleSubtask(s: Subtask) {
    report(await data.setSubtaskDone(s.id, !s.done));
  }

  async function planDay(m: number) {
    setFocusMinutes(m);
    setFocusing(true);
    setFocusError('');
    const r = await data.focus(m);
    setFocusing(false);
    if (r.ok) setFocus(r.focus);
    else setFocusError(r.error);
  }

  const christmas = nextChristmas(today);
  const daysUntilChristmas = daysBetween(today, christmas);
  const doneCount = tasks.filter((t) => t.status === 'done').length;
  const percent = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;
  const shownCategories = categories.filter((c) => c !== 'Other' || tasks.some((t) => t.category === 'Other'));
  const perCategory = shownCategories
    .map((c) => {
      const inCat = tasks.filter((t) => t.category === c);
      return { category: c, done: inCat.filter((t) => t.status === 'done').length, total: inCat.length };
    })
    .filter((c) => c.total > 0);
  const openTasks = tasks.filter((t) => t.status !== 'done');
  const topThree = [...openTasks]
    .sort(
      (a, b) =>
        priorityRank[a.priority] - priorityRank[b.priority] || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999')
    )
    .slice(0, 3);
  const focusTasks = focus
    ? focus.taskIds.flatMap((id) => {
        const t = tasks.find((x) => x.id === id && x.status !== 'done');
        return t ? [t] : [];
      })
    : [];
  const priorityList = focus ? focusTasks : topThree;
  const upcoming = [...openTasks]
    .filter((t) => t.dueDate !== null)
    .sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? ''))
    .slice(0, 4);

  const cardClass = 'rounded-2xl border border-border shadow-sm';

  return (
    <div
      className="min-h-screen bg-background text-foreground"
      style={{ fontFamily: "'DM Sans', system-ui, sans-serif" }}
    >
      <header>
        <div className="advent-header h-16 w-full sm:h-[76px]">
          <div className="mx-auto flex h-full max-w-[1200px] items-center gap-4 px-4 sm:px-8">
            <div className="flex shrink-0 items-center gap-2 sm:gap-4">
              <DatabricksMark />
              <span aria-hidden="true" className="advent-header__divider h-6 w-px" />
              <span className="advent-header__collection text-[12px] font-extrabold sm:text-[15px]">
                ADVENT OF GENIE APPS
              </span>
            </div>
            <span className="advent-header__app-title hidden min-w-0 flex-1 truncate text-sm sm:block">
              AI Christmas To-Do Manager
            </span>
            <span
              className="advent-header__day ml-auto shrink-0 rounded-full border px-2 py-1 text-[11px] font-bold sm:px-3 sm:text-xs"
              style={mono}
            >
              DAY 21 / 24
            </span>
          </div>
        </div>

        <div className="mx-auto mt-6 max-w-[1200px] px-4 sm:mt-10 sm:px-8">
          <h1 className="text-[30px] font-bold leading-tight tracking-[-0.025em] sm:text-4xl sm:leading-[44px]">
            AI Christmas To-Do Manager
          </h1>
          <p className="mt-2 text-base text-muted-foreground">
            Tell the elf what&apos;s on your plate and it turns it into a plan you can check off before Dec 25. Your
            list is private to you.
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] space-y-6 px-4 py-8 sm:px-8">
        {data.error && (
          <Alert variant="destructive">
            <TriangleAlert />
            <AlertTitle>Your list couldn&apos;t be loaded</AlertTitle>
            <AlertDescription className="flex flex-wrap items-center gap-3">
              {data.error}
              <Button size="sm" variant="outline" onClick={data.reload}>
                Try again
              </Button>
            </AlertDescription>
          </Alert>
        )}

        {celebration && <Celebration message={celebration} onDone={() => setCelebration(null)} />}

        {/* AI composer */}
        <Card className={`${cardClass} border-t-4 border-t-primary`}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-xl font-bold">
              <Star className="size-5 fill-current text-warning" aria-hidden="true" />
              Ask the elf
            </CardTitle>
            <CardDescription className="text-sm">
              Brain-dump new to-dos, ask to move or reprioritize tasks, or ask what to do first. Nothing is saved until
              you apply it.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="elf-note" className="text-sm font-semibold">
                What&apos;s on your mind?
              </Label>
              <Textarea
                id="elf-note"
                rows={4}
                value={note}
                placeholder="Tell the elf everything on your mind…"
                onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
                  setNote(e.target.value);
                  if (noteError) setNoteError('');
                }}
                onKeyDown={(e: React.KeyboardEvent<HTMLTextAreaElement>) => {
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !proposing) void askElf(note);
                }}
                className="text-base"
                disabled={proposing}
              />
              {noteError && <p className="text-sm text-destructive">{noteError}</p>}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm text-muted-foreground">Try:</span>
                {examplePrompts.map((p) => (
                  <Button
                    key={p}
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    disabled={proposing}
                    onClick={() => setNote((n) => (n.trim() ? `${n.trim()}\n${p}` : p))}
                  >
                    {p}
                  </Button>
                ))}
              </div>
              <Button className="ml-auto" onClick={() => void askElf(note)} disabled={proposing || data.loading}>
                {proposing ? <Spinner /> : <Sparkles />} {proposing ? 'The elf is thinking…' : 'Turn into tasks'}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Review panel */}
        <div ref={reviewRef} className="scroll-mt-6">
          {(proposing || rows.length > 0 || dupNote) && (
            <Card className={cardClass}>
              <CardHeader>
                <CardTitle className="text-xl font-bold">Review the elf&apos;s changes</CardTitle>
                <CardDescription className="text-sm">
                  {promptShown ? `From your note: "${promptShown}"` : 'Nothing drafted yet.'}
                  {summary && rows.length > 0 ? ` ${summary}` : ''}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {proposing ? (
                  <div className="space-y-2" aria-hidden="true">
                    <Skeleton className="h-10 w-full" />
                    <Skeleton className="h-10 w-full" />
                  </div>
                ) : rows.length === 0 ? (
                  <p className="rounded-xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">
                    {dupNote
                      ? "Nothing new to add: it's already on your list, highlighted below. Ask the elf to break it into steps or move its date."
                      : 'No changes waiting. Write a note above and the elf will draft some.'}
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <ul className="min-w-[520px] divide-y divide-border rounded-xl border border-border">
                      {rows.map((r) => (
                        <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                          <Checkbox
                            id={`row-${r.id}`}
                            checked={selected.has(r.id)}
                            onCheckedChange={(v: boolean | 'indeterminate') => toggleRow(r.id, v === true)}
                            className="mt-1"
                          />
                          <Label
                            htmlFor={`row-${r.id}`}
                            className="grid flex-1 cursor-pointer gap-1 font-normal sm:grid-cols-[1.4fr_0.8fr_1.6fr] sm:items-center sm:gap-4"
                          >
                            <span className="text-sm font-semibold">{r.taskTitle}</span>
                            <span className="text-xs text-muted-foreground">{r.fieldLabel}</span>
                            <span className="text-sm">
                              <span className="text-muted-foreground line-through">{r.from}</span>
                              <span className="px-2 text-muted-foreground" aria-label="changes to">
                                →
                              </span>
                              <span className="font-semibold">{r.to}</span>
                            </span>
                          </Label>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {dupNote && <p className="text-xs text-muted-foreground">{dupNote}</p>}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <Button variant="ghost" onClick={discard} disabled={applying || proposing}>
                    {rows.length === 0 ? 'Dismiss' : 'Discard'}
                  </Button>
                  <Button onClick={() => void applySelected()} disabled={chosen.length === 0 || applying}>
                    {applying ? <Spinner /> : <Check />} Apply {chosen.length} change{chosen.length === 1 ? '' : 's'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent px-4 py-3 text-accent-foreground">
          <p className="text-sm" aria-live="polite">
            {status ||
              (data.lastChange
                ? `Last change: ${data.lastChange.description} (${fmtWhen(data.lastChange.at)})`
                : 'Your changes are saved as you go.')}
          </p>
          <Button
            variant="link"
            size="sm"
            className="h-auto p-0 text-accent-foreground"
            onClick={() => void undo()}
            disabled={!data.lastChange}
          >
            <Undo2 /> Undo last change
          </Button>
        </div>

        {/* 3-up row */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          <Card className={cardClass}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-xl font-bold">
                Christmas countdown
                <Gift className="size-5 text-primary" aria-hidden="true" />
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <div className="text-6xl font-bold tabular-nums text-primary" style={mono}>
                  {Number.isFinite(daysUntilChristmas) ? daysUntilChristmas : '—'}
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  {daysUntilChristmas === 0
                    ? "It's Christmas Day!"
                    : `${daysUntilChristmas === 1 ? 'day' : 'days'} until Christmas,`}{' '}
                  <span style={mono}>{fmtDate(christmas)}</span>
                </p>
              </div>
              <div>
                <h3 className="text-sm font-semibold">Upcoming deadlines</h3>
                {data.loading ? (
                  <Skeleton className="mt-2 h-16 w-full" />
                ) : upcoming.length === 0 ? (
                  <p className="mt-1 text-sm text-muted-foreground">No open tasks with a due date.</p>
                ) : (
                  <ul className="mt-2 space-y-1">
                    {upcoming.map((t) => {
                      const overdue = (t.dueDate ?? '') < today;
                      return (
                        <li key={t.id} className="flex items-baseline justify-between gap-3 text-sm">
                          <a
                            href={`#task-row-${t.id}`}
                            onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
                              e.preventDefault();
                              reveal(t.id);
                            }}
                            className="min-w-0 truncate rounded-sm underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {t.title}
                          </a>
                          <span
                            className={`shrink-0 text-xs tabular-nums ${overdue ? 'font-semibold text-destructive' : 'text-muted-foreground'}`}
                            style={mono}
                          >
                            {overdue ? 'Overdue · ' : ''}
                            {fmtDate(t.dueDate)}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className={cardClass}>
            <CardHeader>
              <CardTitle className="text-xl font-bold">Progress</CardTitle>
              <CardDescription className="text-sm">
                {doneCount} of {tasks.length} tasks done
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="text-[32px] font-bold leading-10 tabular-nums" style={mono}>
                {percent}%
              </div>
              {data.loading ? (
                <Skeleton className="h-20 w-full" />
              ) : perCategory.length === 0 ? (
                <p className="text-sm text-muted-foreground">Add a few tasks to see your progress by category.</p>
              ) : (
                <ul className="space-y-2">
                  {perCategory.map((c) => (
                    <li key={c.category} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="font-semibold">{c.category}</span>
                        <span className="tabular-nums text-muted-foreground" style={mono}>
                          {c.done}/{c.total}
                        </span>
                      </div>
                      <Progress value={c.total ? (c.done / c.total) * 100 : 0} aria-label={`${c.category} progress`} />
                    </li>
                  ))}
                </ul>
              )}
              {data.milestones.length > 0 && (
                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Star className="size-3 fill-current text-warning" aria-hidden="true" />
                  {data.milestones.length} milestone{data.milestones.length === 1 ? '' : 's'} reached
                </p>
              )}
            </CardContent>
          </Card>

          <Card className={`${cardClass} md:col-span-2 xl:col-span-1`}>
            <CardHeader>
              <CardTitle className="text-xl font-bold">Today&apos;s priorities</CardTitle>
              <CardDescription className="text-sm">
                {focus
                  ? "The elf's plan for the time you have"
                  : 'Most urgent first. Ask the elf to fit them to your time.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <p className="text-xs font-semibold" id="time-label">
                  Time I have today
                </p>
                <div
                  className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-2"
                  role="group"
                  aria-labelledby="time-label"
                >
                  {timeOptions.map((o) => (
                    <Button
                      key={o.minutes}
                      size="sm"
                      variant={minutes === o.minutes ? 'secondary' : 'outline'}
                      aria-pressed={minutes === o.minutes}
                      disabled={focusing || data.loading}
                      onClick={() => void planDay(o.minutes)}
                    >
                      {o.label}
                    </Button>
                  ))}
                </div>
              </div>
              {focusing ? (
                <div className="space-y-2" aria-live="polite">
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <Spinner /> The elf is planning your day…
                  </p>
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : (
                <>
                  {focusError && <p className="text-sm text-destructive">{focusError}</p>}
                  {focus && (
                    <p className="rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground">{focus.message}</p>
                  )}
                  {data.loading ? (
                    <Skeleton className="h-20 w-full" />
                  ) : priorityList.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {openTasks.length === 0 ? 'All caught up. Time for a mince pie.' : 'Nothing fits. Try more time.'}
                    </p>
                  ) : (
                    <ol className="space-y-3">
                      {priorityList.map((t, i) => (
                        <li key={t.id} className="flex items-start gap-3">
                          <span
                            className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground"
                            style={mono}
                          >
                            {i + 1}
                          </span>
                          <div className="min-w-0">
                            <a
                              href={`#task-row-${t.id}`}
                              onClick={(e: React.MouseEvent<HTMLAnchorElement>) => {
                                e.preventDefault();
                                reveal(t.id);
                              }}
                              className="rounded-sm text-sm font-semibold underline-offset-4 hover:text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                            >
                              {t.title}
                            </a>
                            <p className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Clock className="size-3" aria-hidden="true" /> {fmtMinutes(t.estimateMinutes)}
                              {t.dueDate && <span> · due {fmtDate(t.dueDate)}</span>}
                            </p>
                          </div>
                        </li>
                      ))}
                    </ol>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Main two columns */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 lg:col-span-8" aria-labelledby="tasks-heading">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="tasks-heading" className="text-[28px] font-bold leading-9">
                Your tasks
              </h2>
              <Button variant="outline" onClick={() => setAdding((a) => !a)} aria-expanded={adding}>
                <Plus /> Add a task
              </Button>
            </div>

            {adding && (
              <Card className={cardClass}>
                <CardContent>
                  <form
                    className="space-y-3"
                    onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
                      e.preventDefault();
                      void addTask();
                    }}
                  >
                    <div className="space-y-1">
                      <Label htmlFor="add-title" className="text-sm font-semibold">
                        Task
                      </Label>
                      <Input
                        id="add-title"
                        value={addDraft.title}
                        placeholder="e.g. Buy wrapping paper"
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setAddDraft({ ...addDraft, title: e.target.value })
                        }
                      />
                    </div>
                    <TaskFields idPrefix="add" draft={addDraft} onChange={setAddDraft} />
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button type="button" variant="ghost" onClick={() => setAdding(false)}>
                        Close
                      </Button>
                      <Button type="submit" disabled={!addDraft.title.trim()}>
                        <Plus /> Add task
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            )}

            {data.loading ? (
              <div className="space-y-4">
                <Skeleton className="h-40 w-full rounded-2xl" />
                <Skeleton className="h-40 w-full rounded-2xl" />
              </div>
            ) : tasks.length === 0 && !data.error ? (
              <Card className={cardClass}>
                <CardContent className="space-y-2 py-10 text-center">
                  <Gift className="mx-auto size-8 text-primary" aria-hidden="true" />
                  <p className="text-base font-semibold">Your list is empty</p>
                  <p className="text-sm text-muted-foreground">
                    Tell the elf everything you need to do for Christmas, or add a task yourself.
                  </p>
                </CardContent>
              </Card>
            ) : (
              shownCategories.map((cat) => {
                const inCat = tasks.filter((t) => t.category === cat);
                if (inCat.length === 0) return null;
                return (
                  <Card key={cat} className={`${cardClass} gap-3`}>
                    <CardHeader className="gap-2">
                      <CardTitle className="flex items-center justify-between gap-3 text-xl font-bold">
                        {cat}
                        <span className="text-xs font-normal text-muted-foreground" style={mono}>
                          {inCat.filter((t) => t.status === 'done').length}/{inCat.length} done
                        </span>
                      </CardTitle>
                      <Progress
                        value={(inCat.filter((t) => t.status === 'done').length / inCat.length) * 100}
                        aria-label={`${cat} progress`}
                        className="h-1"
                      />
                    </CardHeader>
                    <CardContent>
                      <ul className="divide-y divide-border">
                        {inCat.map((t) => {
                          const taskSubs = subs.filter((s) => s.taskId === t.id);
                          const hasList = taskSubs.length > 0;
                          const done = t.status === 'done';
                          const editing = editingId === t.id;
                          const overdue = !done && t.dueDate !== null && t.dueDate < today;
                          return (
                            <li
                              key={t.id}
                              id={`task-row-${t.id}`}
                              className={`scroll-mt-6 rounded-xl py-3 transition-colors duration-200 ${revealId === t.id ? 'bg-accent px-3 ring-2 ring-secondary' : ''}`}
                            >
                              <div className="flex items-start gap-3">
                                <div className="relative mt-1">
                                  <Checkbox
                                    id={`task-${t.id}`}
                                    checked={done}
                                    onCheckedChange={() => void toggleTask(t)}
                                    aria-label={`Mark "${t.title}" ${done ? 'not done' : 'done'}`}
                                  />
                                  {sparkleId === t.id && (
                                    <Star
                                      aria-hidden="true"
                                      className="pointer-events-none absolute -right-3 -top-3 size-4 fill-current text-warning motion-safe:animate-ping"
                                    />
                                  )}
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                  {editing ? (
                                    <form
                                      className="space-y-3"
                                      onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
                                        e.preventDefault();
                                        void saveEdit(t);
                                      }}
                                    >
                                      <Label htmlFor={`edit-${t.id}`} className="sr-only">
                                        Task name
                                      </Label>
                                      <Input
                                        id={`edit-${t.id}`}
                                        value={editText}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                                          setEditText(e.target.value)
                                        }
                                      />
                                      <TaskFields idPrefix={`edit-${t.id}`} draft={editDraft} onChange={setEditDraft} />
                                      <div className="flex flex-wrap gap-2">
                                        <Button type="submit" size="sm" disabled={!editText.trim()}>
                                          Save
                                        </Button>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="ghost"
                                          onClick={() => setEditingId(null)}
                                        >
                                          Cancel
                                        </Button>
                                      </div>
                                    </form>
                                  ) : (
                                    <Label
                                      htmlFor={`task-${t.id}`}
                                      className={`cursor-pointer text-base font-medium ${done ? 'text-muted-foreground line-through' : ''}`}
                                    >
                                      {t.title}
                                    </Label>
                                  )}
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                    <span
                                      className={`rounded-full border px-2 py-0.5 font-semibold ${priorityClass(t.priority)}`}
                                    >
                                      {priorityLabels[t.priority]}
                                    </span>
                                    <span
                                      className={`flex items-center gap-1 ${overdue ? 'font-semibold text-destructive' : ''}`}
                                    >
                                      <CalendarClock className="size-3" aria-hidden="true" />
                                      <span style={mono}>{fmtDate(t.dueDate)}</span>
                                      {overdue && <span>overdue</span>}
                                    </span>
                                    <span>{fmtMinutes(t.estimateMinutes)}</span>
                                    {t.subtasksTotal > 0 && (
                                      <span>
                                        <span style={mono}>
                                          {t.subtasksDone}/{t.subtasksTotal}
                                        </span>{' '}
                                        subtasks
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap gap-x-4 pt-1">
                                    {hasList && (
                                      <Button
                                        variant="link"
                                        size="sm"
                                        className="h-auto p-0"
                                        onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}
                                        aria-expanded={expandedId === t.id}
                                      >
                                        <ListTree /> {expandedId === t.id ? 'Hide subtasks' : 'Show subtasks'}
                                      </Button>
                                    )}
                                    {!done && (
                                      <Button
                                        variant="link"
                                        size="sm"
                                        className="h-auto p-0"
                                        disabled={breakingId !== null}
                                        onClick={() => void breakIntoSubtasks(t)}
                                      >
                                        {breakingId === t.id ? <Spinner /> : <Sparkles />}{' '}
                                        {breakingId === t.id
                                          ? 'Splitting…'
                                          : hasList
                                            ? 'Suggest more steps'
                                            : 'Break into subtasks'}
                                      </Button>
                                    )}
                                  </div>
                                  {hasList && expandedId === t.id && (
                                    <ul className="mt-2 space-y-2 border-l-2 border-border py-1 pl-3">
                                      {taskSubs.map((s) => (
                                        <li key={s.id} className="flex items-center gap-2">
                                          <Checkbox
                                            id={`sub-${s.id}`}
                                            checked={s.done}
                                            onCheckedChange={() => void toggleSubtask(s)}
                                          />
                                          <Label
                                            htmlFor={`sub-${s.id}`}
                                            className={`cursor-pointer text-sm font-normal ${s.done ? 'text-muted-foreground line-through' : ''}`}
                                          >
                                            {s.title}
                                          </Label>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                                {!editing && (
                                  <div className="flex shrink-0 gap-1">
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={`Edit "${t.title}"`}
                                      onClick={() => startEdit(t)}
                                    >
                                      <Pencil />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={`Delete "${t.title}"`}
                                      onClick={() => void removeTask(t)}
                                      className="text-destructive"
                                    >
                                      <Trash2 />
                                    </Button>
                                  </div>
                                )}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    </CardContent>
                  </Card>
                );
              })
            )}
          </section>

          <aside className="lg:col-span-4" aria-labelledby="elf-heading">
            <Card className={`${cardClass} lg:sticky lg:top-6`}>
              <CardHeader>
                <CardTitle id="elf-heading" className="flex items-center justify-between gap-2 text-xl font-bold">
                  <span className="flex items-center gap-2">
                    <Sparkles className="size-5 text-secondary" aria-hidden="true" />
                    Elf&apos;s recommendations
                  </span>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="Get new recommendations"
                    disabled={data.suggestionsLoading}
                    onClick={data.refreshSuggestions}
                  >
                    <RefreshCw />
                  </Button>
                </CardTitle>
                <CardDescription className="text-sm">
                  Forgotten tasks, close deadlines and clashes the elf spotted
                </CardDescription>
              </CardHeader>
              <CardContent>
                {data.suggestionsLoading ? (
                  <div className="space-y-3" aria-live="polite">
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Spinner /> The elf is checking your list…
                    </p>
                    <Skeleton className="h-14 w-full" />
                    <Skeleton className="h-14 w-full" />
                  </div>
                ) : data.suggestionsError ? (
                  <div className="space-y-2">
                    <p className="text-sm text-destructive">{data.suggestionsError}</p>
                    <Button size="sm" variant="outline" onClick={data.refreshSuggestions}>
                      Try again
                    </Button>
                  </div>
                ) : data.suggestions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No nudges right now.</p>
                ) : (
                  <ul className="space-y-4">
                    {data.suggestions.map((s) => {
                      const Icon = kindIcons[s.kind];
                      return (
                        <li key={s.id} className="flex gap-3">
                          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                            <Icon className="size-4" aria-hidden="true" />
                          </span>
                          <div className="min-w-0 flex-1 space-y-2">
                            <p className="text-sm">{s.message}</p>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={proposing}
                              onClick={() => void askElf(s.actionPrompt)}
                            >
                              {s.actionLabel}
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </CardContent>
            </Card>
          </aside>
        </div>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-[1200px] px-4 py-6 text-xs text-muted-foreground sm:px-8">
          Advent of Genie Apps · Built with Databricks
        </div>
      </footer>
    </div>
  );
}
