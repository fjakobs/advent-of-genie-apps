import {
  Badge,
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
  Textarea,
} from "@databricks/appkit-ui/react";
import {
  Bell,
  CalendarClock,
  Check,
  Clock,
  Gift,
  Lightbulb,
  ListTree,
  Pencil,
  Sparkles,
  Star,
  Trash2,
  Undo2,
  Wallet,
} from "lucide-react";
import { useEffect, useState } from "react";

import {
  CHRISTMAS_DATE,
  TODAY,
  categories,
  daysUntilChristmas,
  elfSuggestions,
  examplePrompts,
  fieldLabels,
  lastChange,
  priorities,
  priorityLabels,
  proposalSummary,
  proposedChanges,
  subtasks as initialSubtasks,
  tasks as initialTasks,
} from "./mock";
import type {
  Category,
  ChangeField,
  Priority,
  ProposedChange,
  Subtask,
  SuggestionKind,
  Task,
} from "./mock";

const mono = { fontFamily: "'DM Mono', ui-monospace, monospace" };

type ReviewRow = {
  id: string;
  taskTitle: string;
  fieldLabel: string;
  from: string;
  to: string;
  change?: ProposedChange;
  newTask?: Task;
};

type AppState = { tasks: Task[]; subtasks: Subtask[]; rows: ReviewRow[] };

const priorityRank: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

const kindIcons: Record<SuggestionKind, typeof Bell> = {
  schedule: CalendarClock,
  split: ListTree,
  reminder: Bell,
  budget: Wallet,
  idea: Lightbulb,
};

const subtaskTemplates: Record<Category, string[]> = {
  Gifts: ["Pick the gift", "Order or buy it", "Wrap and label it"],
  Food: ["Write the shopping list", "Buy the ingredients", "Prep the day before"],
  Decorations: ["Bring the boxes down", "Put everything up", "Test the lights"],
  Cards: ["Update the address list", "Write the cards", "Post them"],
  Travel: ["Book tickets", "Pack the bags", "Confirm plans with family"],
};

const categoryKeywords: { category: Category; words: string[] }[] = [
  { category: "Gifts", words: ["gift", "wrap", "present", "stocking"] },
  { category: "Food", words: ["dinner", "cook", "bake", "food", "grocer", "turkey", "cookie", "menu", "lunch"] },
  { category: "Decorations", words: ["tree", "light", "decor", "wreath", "ornament"] },
  { category: "Cards", words: ["card", "letter", "post"] },
  { category: "Travel", words: ["travel", "train", "flight", "drive", "pack", "trip", "hotel"] },
];

function guessCategory(text: string): Category {
  const lower = text.toLowerCase();
  const hit = categoryKeywords.find((k) => k.words.some((w) => lower.includes(w)));
  return hit ? hit.category : (categories[0] ?? "Gifts");
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length <= 10 ? `${iso}T00:00:00` : iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function fmtWhen(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

function fmtMinutes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n < 60) return `${n} min`;
  const h = Math.floor(n / 60);
  const m = n % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

function fmtChangeValue(field: ChangeField, v: string): string {
  if (!v) return "—";
  if (field === "dueDate") return fmtDate(v);
  if (field === "priority") {
    const p = asPriority(v);
    return p ? priorityLabels[p] : v;
  }
  if (field === "estimateMinutes") return fmtMinutes(Number(v));
  return v;
}

function asPriority(v: string): Priority | undefined {
  const lower = v.toLowerCase();
  return priorities.find((p) => p === lower);
}

function applyChange(t: Task, c: ProposedChange): Task {
  switch (c.field) {
    case "title":
      return { ...t, title: c.to };
    case "dueDate":
      return { ...t, dueDate: c.to };
    case "priority": {
      const p = asPriority(c.to);
      return p ? { ...t, priority: p } : t;
    }
    case "category": {
      const cat = categories.find((x) => x.toLowerCase() === c.to.toLowerCase());
      return cat ? { ...t, category: cat } : t;
    }
    case "estimateMinutes": {
      const n = Number(c.to);
      return Number.isFinite(n) ? { ...t, estimateMinutes: n } : t;
    }
  }
}

function changeToRow(c: ProposedChange): ReviewRow {
  return {
    id: c.id,
    taskTitle: c.taskTitle,
    fieldLabel: fieldLabels[c.field],
    from: fmtChangeValue(c.field, c.from),
    to: fmtChangeValue(c.field, c.to),
    change: c,
  };
}

function priorityClass(p: Priority): string {
  if (p === "high") return "border-primary/30 bg-primary/10 text-primary";
  if (p === "medium") return "border-transparent bg-accent text-accent-foreground";
  return "border-border bg-muted text-muted-foreground";
}

function DatabricksMark() {
  return (
    <svg width="32" height="32" viewBox="0 0 24 24" aria-hidden="true" className="advent-header__mark">
      <path d="M.95 14.184L12 20.403l9.919-5.55v2.21L12 22.662l-10.484-5.96-.565.308v.77L12 24l11.05-6.218v-4.317l-.515-.309L12 19.118l-9.867-5.653v-2.21L12 16.805l11.05-6.218V6.32l-.515-.308L12 11.974 2.647 6.681 12 1.388l7.76 4.368.668-.411v-.566L12 0 .95 6.27v.72L12 13.207l9.919-5.55v2.26L12 15.52 1.516 9.56l-.565.308Z" />
    </svg>
  );
}

export default function DraftPage() {
  const [tasks, setTasks] = useState<Task[]>(initialTasks);
  const [subs, setSubs] = useState<Subtask[]>(initialSubtasks);
  const [rows, setRows] = useState<ReviewRow[]>(proposedChanges.map(changeToRow));
  const [selected, setSelected] = useState<Set<string>>(new Set(proposedChanges.map((c) => c.id)));
  const [history, setHistory] = useState<{ state: AppState; description: string }[]>([]);
  const [status, setStatus] = useState(
    `Last change: ${lastChange.description} (${fmtWhen(lastChange.at)})`,
  );
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState("");
  const [promptShown, setPromptShown] = useState(proposalSummary.prompt);
  const [dupNote, setDupNote] = useState(
    proposalSummary.duplicatesSkipped > 0 ? proposalSummary.duplicateNote : "",
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [sparkleId, setSparkleId] = useState<string | null>(null);
  const [doneSuggestions, setDoneSuggestions] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!sparkleId) return;
    const t = window.setTimeout(() => setSparkleId(null), 1100);
    return () => window.clearTimeout(t);
  }, [sparkleId]);

  function commit(patch: Partial<AppState>, description: string) {
    setHistory((h) => [...h, { state: { tasks, subtasks: subs, rows }, description }]);
    if (patch.tasks) setTasks(patch.tasks);
    if (patch.subtasks) setSubs(patch.subtasks);
    if (patch.rows) setRows(patch.rows);
    setStatus(description);
  }

  function undo() {
    const last = history[history.length - 1];
    if (!last) return;
    setTasks(last.state.tasks);
    setSubs(last.state.subtasks);
    setRows(last.state.rows);
    setHistory(history.slice(0, -1));
    setStatus(`Undone: ${last.description}`);
  }

  function turnIntoTasks() {
    const parts = note
      .split(/[\n.;]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 2);
    if (parts.length === 0) {
      setNoteError("Write at least one thing you need to do.");
      return;
    }
    setNoteError("");
    const known = new Set([
      ...tasks.map((t) => t.title.toLowerCase()),
      ...rows.flatMap((r) => (r.newTask ? [r.newTask.title.toLowerCase()] : [])),
    ]);
    let dupes = 0;
    const stamp = Date.now();
    const fresh: ReviewRow[] = [];
    parts.forEach((p, i) => {
      const title = p.charAt(0).toUpperCase() + p.slice(1);
      if (known.has(title.toLowerCase())) {
        dupes += 1;
        return;
      }
      known.add(title.toLowerCase());
      const category = guessCategory(title);
      const task: Task = {
        id: `new-${stamp}-${i}`,
        title,
        category,
        priority: "medium",
        dueDate: TODAY,
        status: "todo",
        estimateMinutes: 30,
        subtasksDone: 0,
        subtasksTotal: 0,
      };
      fresh.push({
        id: task.id,
        taskTitle: title,
        fieldLabel: "New task",
        from: "—",
        to: `${category}, due ${fmtDate(TODAY)}`,
        newTask: task,
      });
    });
    setRows((prev) => [...fresh, ...prev]);
    setSelected((prev) => new Set([...prev, ...fresh.map((r) => r.id)]));
    setDupNote(
      dupes > 0
        ? `${dupes} item${dupes === 1 ? " is" : "s are"} already on your list, so the elf skipped ${dupes === 1 ? "it" : "them"}.`
        : "",
    );
    setPromptShown(note.trim());
    setNote("");
    setStatus(
      fresh.length > 0
        ? `The elf drafted ${fresh.length} new task${fresh.length === 1 ? "" : "s"}. Review them below.`
        : "Everything you wrote is already on your list.",
    );
  }

  const chosen = rows.filter((r) => selected.has(r.id));

  function applySelected() {
    if (chosen.length === 0) return;
    const updated = tasks.map((t) =>
      chosen.reduce((acc, r) => (r.change && r.change.taskId === t.id ? applyChange(acc, r.change) : acc), t),
    );
    const added = chosen.flatMap((r) => (r.newTask ? [r.newTask] : []));
    const n = chosen.length;
    commit(
      { tasks: [...updated, ...added], rows: rows.filter((r) => !selected.has(r.id)) },
      `Applied ${n} change${n === 1 ? "" : "s"} from the elf`,
    );
    setSelected(new Set());
  }

  function discard() {
    commit({ rows: [] }, "Discarded the elf's proposed changes");
    setSelected(new Set());
    setDupNote("");
  }

  function toggleRow(id: string, on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function toggleTask(t: Task) {
    const nowDone = t.status !== "done";
    commit(
      { tasks: tasks.map((x) => (x.id === t.id ? { ...x, status: nowDone ? "done" : "todo" } : x)) },
      nowDone ? `Completed "${t.title}"` : `Reopened "${t.title}"`,
    );
    if (nowDone) setSparkleId(t.id);
  }

  function saveEdit(t: Task) {
    const title = editText.trim();
    if (!title) return;
    commit({ tasks: tasks.map((x) => (x.id === t.id ? { ...x, title } : x)) }, `Renamed task to "${title}"`);
    setEditingId(null);
  }

  function removeTask(t: Task) {
    commit(
      { tasks: tasks.filter((x) => x.id !== t.id), subtasks: subs.filter((s) => s.taskId !== t.id) },
      `Deleted "${t.title}"`,
    );
  }

  function breakIntoSubtasks(t: Task) {
    const gen: Subtask[] = subtaskTemplates[t.category].map((title, i) => ({
      id: `${t.id}-gen-${i}`,
      taskId: t.id,
      title,
      done: false,
    }));
    commit({ subtasks: [...subs, ...gen] }, `Split "${t.title}" into ${gen.length} subtasks`);
    setExpandedId(t.id);
  }

  function toggleSubtask(s: Subtask) {
    commit(
      { subtasks: subs.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)) },
      s.done ? `Reopened subtask "${s.title}"` : `Checked off "${s.title}"`,
    );
  }

  const doneCount = tasks.filter((t) => t.status === "done").length;
  const percent = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;
  const perCategory = categories.map((c) => {
    const inCat = tasks.filter((t) => t.category === c);
    return { category: c, done: inCat.filter((t) => t.status === "done").length, total: inCat.length };
  });
  const topThree = tasks
    .filter((t) => t.status !== "done")
    .sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority] || a.dueDate.localeCompare(b.dueDate))
    .slice(0, 3);

  const cardClass = "rounded-2xl border border-border shadow-sm";

  return (
    <div className="min-h-screen bg-background text-foreground" style={{ fontFamily: "'DM Sans', system-ui, sans-serif" }}>
      <header>
        <div
          className="advent-header h-16 w-full sm:h-[76px]"
        >
          <div className="mx-auto flex h-full max-w-[1200px] items-center gap-4 px-8">
            <div className="flex shrink-0 items-center gap-4">
              <DatabricksMark />
              <span aria-hidden="true" className="advent-header__divider h-6 w-px" />
              <span className="advent-header__collection text-[15px] font-extrabold">
                ADVENT OF GENIE APPS
              </span>
            </div>
            <span className="advent-header__app-title hidden min-w-0 flex-1 truncate text-sm sm:block">
              AI Christmas To-Do Manager
            </span>
            <span
              className="advent-header__day ml-auto shrink-0 rounded-full border px-3 py-1 text-xs font-bold"
              style={mono}
            >
              DAY 16 / 24
            </span>
          </div>
        </div>

        <div className="mx-auto mt-10 max-w-[1200px] px-4 sm:px-8">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[30px] font-bold leading-tight tracking-[-0.025em] sm:text-4xl sm:leading-[44px]">
              AI Christmas To-Do Manager
            </h1>
            <Badge variant="outline">Sample data</Badge>
          </div>
          <p className="mt-2 text-base text-muted-foreground">
            Tell the elf what&apos;s on your plate and it turns it into a plan you can check off before Dec 25.
          </p>
        </div>
      </header>

      <main className="mx-auto max-w-[1200px] space-y-6 px-4 py-8 sm:px-8">
        {/* AI composer */}
        <Card className={`${cardClass} border-t-4 border-t-primary`}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-xl font-bold">
              <Star className="size-5 fill-current text-warning" aria-hidden="true" />
              Ask the elf
            </CardTitle>
            <CardDescription className="text-sm">
              Write it however it comes out. The elf drafts tasks and changes, and nothing is saved until you apply it.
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
                  if (noteError) setNoteError("");
                }}
                className="text-base"
              />
              {noteError && <p className="text-sm text-destructive">{noteError}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm text-muted-foreground">Try:</span>
              {examplePrompts.map((p) => (
                <Button
                  key={p}
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => setNote((n) => (n.trim() ? `${n.trim()}\n${p}` : p))}
                >
                  {p}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap justify-end">
              <Button onClick={turnIntoTasks}>
                <Sparkles /> Turn into tasks
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Review panel */}
        <Card className={cardClass}>
          <CardHeader>
            <CardTitle className="text-xl font-bold">Review the elf&apos;s changes</CardTitle>
            <CardDescription className="text-sm">
              {promptShown ? `From your note: "${promptShown}"` : "Nothing drafted yet."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {rows.length === 0 ? (
              <p className="rounded-xl bg-muted px-4 py-6 text-center text-sm text-muted-foreground">
                No changes waiting. Write a note above and the elf will draft some.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <ul className="min-w-[520px] divide-y divide-border rounded-xl border border-border">
                  {rows.map((r) => (
                    <li key={r.id} className="flex items-start gap-3 px-4 py-3">
                      <Checkbox
                        id={`row-${r.id}`}
                        checked={selected.has(r.id)}
                        onCheckedChange={(v: boolean | "indeterminate") => toggleRow(r.id, v === true)}
                        className="mt-1"
                      />
                      <Label htmlFor={`row-${r.id}`} className="grid flex-1 cursor-pointer gap-1 font-normal sm:grid-cols-[1.4fr_0.8fr_1.6fr] sm:items-center sm:gap-4">
                        <span className="text-sm font-semibold">{r.taskTitle}</span>
                        <span className="text-xs text-muted-foreground">{r.fieldLabel}</span>
                        <span className="text-sm">
                          <span className="text-muted-foreground line-through">{r.from}</span>
                          <span className="px-2 text-muted-foreground" aria-label="changes to">→</span>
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
              <Button variant="ghost" onClick={discard} disabled={rows.length === 0}>
                Discard
              </Button>
              <Button onClick={applySelected} disabled={chosen.length === 0}>
                <Check /> Apply {chosen.length} change{chosen.length === 1 ? "" : "s"}
              </Button>
            </div>
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-accent px-4 py-3 text-accent-foreground">
          <p className="text-sm" aria-live="polite">
            {status}
          </p>
          <Button variant="link" size="sm" className="h-auto p-0 text-accent-foreground" onClick={undo} disabled={history.length === 0}>
            <Undo2 /> Undo last change
          </Button>
        </div>

        {/* 3-up row */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <Card className={cardClass}>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-xl font-bold">
                Christmas countdown
                <Gift className="size-5 text-primary" aria-hidden="true" />
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-6xl font-bold tabular-nums text-primary" style={mono}>
                {Number.isFinite(daysUntilChristmas) ? daysUntilChristmas : "—"}
              </div>
              <p className="mt-2 text-sm text-muted-foreground">
                {daysUntilChristmas === 1 ? "day" : "days"} until Christmas, <span style={mono}>{fmtDate(CHRISTMAS_DATE)}</span>
              </p>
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
            </CardContent>
          </Card>

          <Card className={cardClass}>
            <CardHeader>
              <CardTitle className="text-xl font-bold">Today&apos;s priorities</CardTitle>
              <CardDescription className="text-sm">The three to tackle first</CardDescription>
            </CardHeader>
            <CardContent>
              {topThree.length === 0 ? (
                <p className="text-sm text-muted-foreground">All caught up. Time for a mince pie.</p>
              ) : (
                <ol className="space-y-3">
                  {topThree.map((t, i) => (
                    <li key={t.id} className="flex items-start gap-3">
                      <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground" style={mono}>
                        {i + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold">{t.title}</p>
                        <p className="flex items-center gap-1 text-xs text-muted-foreground">
                          <Clock className="size-3" aria-hidden="true" /> {fmtMinutes(t.estimateMinutes)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Main two columns */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <section className="space-y-4 lg:col-span-8" aria-labelledby="tasks-heading">
            <h2 id="tasks-heading" className="text-[28px] font-bold leading-9">
              Your tasks
            </h2>
            {categories.map((cat) => {
              const inCat = tasks.filter((t) => t.category === cat);
              return (
                <Card key={cat} className={cardClass}>
                  <CardHeader>
                    <CardTitle className="flex items-center justify-between text-xl font-bold">
                      {cat}
                      <span className="text-xs font-normal text-muted-foreground" style={mono}>
                        {inCat.filter((t) => t.status === "done").length}/{inCat.length}
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    {inCat.length === 0 ? (
                      <p className="text-sm text-muted-foreground">Nothing here yet.</p>
                    ) : (
                      <ul className="divide-y divide-border">
                        {inCat.map((t) => {
                          const taskSubs = subs.filter((s) => s.taskId === t.id);
                          const hasList = taskSubs.length > 0;
                          const sDone = hasList ? taskSubs.filter((s) => s.done).length : t.subtasksDone;
                          const sTotal = hasList ? taskSubs.length : t.subtasksTotal;
                          const done = t.status === "done";
                          const editing = editingId === t.id;
                          return (
                            <li key={t.id} className="py-3">
                              <div className="flex items-start gap-3">
                                <div className="relative mt-1">
                                  <Checkbox
                                    id={`task-${t.id}`}
                                    checked={done}
                                    onCheckedChange={() => toggleTask(t)}
                                    aria-label={`Mark "${t.title}" ${done ? "not done" : "done"}`}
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
                                      className="flex flex-wrap items-center gap-2"
                                      onSubmit={(e: React.FormEvent<HTMLFormElement>) => {
                                        e.preventDefault();
                                        saveEdit(t);
                                      }}
                                    >
                                      <Label htmlFor={`edit-${t.id}`} className="sr-only">
                                        Task name
                                      </Label>
                                      <Input
                                        id={`edit-${t.id}`}
                                        value={editText}
                                        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditText(e.target.value)}
                                        className="min-w-0 flex-1"
                                      />
                                      <Button type="submit" size="sm" disabled={!editText.trim()}>
                                        Save
                                      </Button>
                                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                                        Cancel
                                      </Button>
                                    </form>
                                  ) : (
                                    <Label
                                      htmlFor={`task-${t.id}`}
                                      className={`cursor-pointer text-base font-medium ${done ? "text-muted-foreground line-through" : ""}`}
                                    >
                                      {t.title}
                                    </Label>
                                  )}
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                                    <Badge variant="outline" className={priorityClass(t.priority)}>
                                      {priorityLabels[t.priority]}
                                    </Badge>
                                    <span className="flex items-center gap-1">
                                      <CalendarClock className="size-3" aria-hidden="true" />
                                      <span style={mono}>{fmtDate(t.dueDate)}</span>
                                    </span>
                                    <span>{fmtMinutes(t.estimateMinutes)}</span>
                                    {sTotal > 0 && (
                                      <span>
                                        <span style={mono}>
                                          {sDone}/{sTotal}
                                        </span>{" "}
                                        subtasks
                                      </span>
                                    )}
                                  </div>
                                  <div className="pt-1">
                                    {hasList ? (
                                      <Button
                                        variant="link"
                                        size="sm"
                                        className="h-auto p-0"
                                        onClick={() => setExpandedId(expandedId === t.id ? null : t.id)}
                                      >
                                        <ListTree /> {expandedId === t.id ? "Hide subtasks" : "Show subtasks"}
                                      </Button>
                                    ) : (
                                      <Button variant="link" size="sm" className="h-auto p-0" onClick={() => breakIntoSubtasks(t)}>
                                        <Sparkles /> Break into subtasks
                                      </Button>
                                    )}
                                  </div>
                                  {hasList && expandedId === t.id && (
                                    <ul className="mt-2 space-y-2 rounded-xl bg-muted p-3">
                                      {taskSubs.map((s) => (
                                        <li key={s.id} className="flex items-center gap-2">
                                          <Checkbox
                                            id={`sub-${s.id}`}
                                            checked={s.done}
                                            onCheckedChange={() => toggleSubtask(s)}
                                          />
                                          <Label
                                            htmlFor={`sub-${s.id}`}
                                            className={`cursor-pointer text-sm font-normal ${s.done ? "text-muted-foreground line-through" : ""}`}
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
                                      onClick={() => {
                                        setEditingId(t.id);
                                        setEditText(t.title);
                                      }}
                                    >
                                      <Pencil />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      aria-label={`Delete "${t.title}"`}
                                      onClick={() => removeTask(t)}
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
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </section>

          <aside className="lg:col-span-4" aria-labelledby="elf-heading">
            <Card className={`${cardClass} lg:sticky lg:top-6`}>
              <CardHeader>
                <CardTitle id="elf-heading" className="flex items-center gap-2 text-xl font-bold">
                  <Sparkles className="size-5 text-secondary" aria-hidden="true" />
                  Elf&apos;s recommendations
                </CardTitle>
                <CardDescription className="text-sm">Small nudges based on your list</CardDescription>
              </CardHeader>
              <CardContent>
                <ul className="space-y-4">
                  {elfSuggestions.map((s) => {
                    const Icon = kindIcons[s.kind];
                    const isDone = doneSuggestions.has(s.id);
                    return (
                      <li key={s.id} className="flex gap-3">
                        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
                          <Icon className="size-4" aria-hidden="true" />
                        </span>
                        <div className="min-w-0 flex-1 space-y-2">
                          <p className="text-sm">{s.message}</p>
                          <Button
                            variant={isDone ? "ghost" : "secondary"}
                            size="sm"
                            disabled={isDone}
                            onClick={() => {
                              setDoneSuggestions((prev) => new Set([...prev, s.id]));
                              setStatus(`${s.actionLabel}: done`);
                            }}
                          >
                            {isDone ? (
                              <>
                                <Check /> Done
                              </>
                            ) : (
                              s.actionLabel
                            )}
                          </Button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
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
