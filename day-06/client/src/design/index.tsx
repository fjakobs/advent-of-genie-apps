import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from "@databricks/appkit-ui/react";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Gavel,
  Hand,
  History,
  MessageCircleQuestion,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

import {
  activeDilemmaId,
  anotherRoundLines,
  collection,
  daysUntilChristmas,
  dilemmas,
  elfAnswers,
  elves,
  interruptReplies,
  newInfoOptions,
  phases,
  recommendation,
  santaActions,
  sessions,
  transcript,
  votes,
} from "./mock";
import type {
  Dilemma,
  Elf,
  ElfColor,
  ElfId,
  Phase,
  SantaActionId,
  Session,
  Speaker,
  TranscriptLine,
} from "./mock";

const cn = (...parts: (string | false | null | undefined)[]) =>
  parts.filter(Boolean).join(" ");

const hatClass: Record<ElfColor, string> = {
  "chart-1": "bg-chart-1",
  "chart-2": "bg-chart-2",
  "chart-3": "bg-chart-3",
  "chart-4": "bg-chart-4",
  "chart-5": "bg-chart-5",
};

const elfIds: readonly ElfId[] = ["penny", "sparky", "holly", "dash", "jingles"];

const findElf = (id: ElfId): Elf => {
  const found = elves.find((e) => e.id === id);
  if (!found) throw new Error(`Missing elf: ${id}`);
  return found;
};

const elfMap: Record<ElfId, Elf> = {
  penny: findElf("penny"),
  sparky: findElf("sparky"),
  holly: findElf("holly"),
  dash: findElf("dash"),
  jingles: findElf("jingles"),
};
const isElfId = (v: string): v is ElfId => elfIds.some((id) => id === v);

const seatOffset = [
  "mt-16 sm:mt-24",
  "mt-6 sm:mt-10",
  "mt-0",
  "mt-6 sm:mt-10",
  "mt-16 sm:mt-24",
];

const actionIcons: Record<SantaActionId, typeof Hand> = {
  interrupt: Hand,
  ask: MessageCircleQuestion,
  "add-info": FilePlus2,
  "another-round": RefreshCw,
  decide: Gavel,
};

const snowflakes = Array.from({ length: 18 }, (_, i) => ({
  id: `flake-${i}`,
  left: (i * 37) % 100,
  delay: (i * 0.73) % 6,
  duration: 5 + ((i * 1.3) % 4),
  size: 2 + (i % 3),
}));

function speakerName(s: Speaker): string {
  if (s === "santa") return "Santa";
  return elfMap[s]?.name ?? "—";
}

function fmtDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function fmtCount(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return String(n);
}

function ElfPortrait({
  elf,
  size,
  active,
}: {
  elf: Elf;
  size: "sm" | "lg";
  active?: boolean;
}) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative shrink-0 overflow-hidden rounded-full bg-gradient-to-b from-secondary to-accent-foreground transition-all duration-500 motion-reduce:transition-none",
        size === "lg" ? "size-16 sm:size-24" : "size-12",
        active
          ? "scale-110 ring-4 ring-accent shadow-[0_0_44px_var(--accent)]"
          : "ring-2 ring-accent/60",
      )}
    >
      <div
        className={cn("absolute left-[22%] top-[6%] h-[40%] w-[56%]", hatClass[elf.color])}
        style={{ clipPath: "polygon(55% 0, 100% 100%, 0 100%)" }}
      />
      <div className="absolute left-[46%] top-[1%] size-[13%] rounded-full bg-secondary-foreground" />
      <div className="absolute left-[16%] top-[42%] h-[9%] w-[68%] rounded-full bg-secondary-foreground/90" />
      <div
        className="absolute left-[10%] top-[54%] h-[16%] w-[18%] bg-accent"
        style={{ clipPath: "polygon(0 0, 100% 40%, 100% 100%)" }}
      />
      <div
        className="absolute right-[10%] top-[54%] h-[16%] w-[18%] bg-accent"
        style={{ clipPath: "polygon(100% 0, 0 40%, 0 100%)" }}
      />
      <div className="absolute left-[25%] top-[48%] h-[44%] w-[50%] rounded-full bg-accent" />
      <div className="absolute left-[37%] top-[62%] size-[7%] rounded-full bg-accent-foreground" />
      <div className="absolute right-[37%] top-[62%] size-[7%] rounded-full bg-accent-foreground" />
      <div className="absolute left-[30%] top-[71%] size-[9%] rounded-full bg-primary/50" />
      <div className="absolute right-[30%] top-[71%] size-[9%] rounded-full bg-primary/50" />
      <div className="absolute left-[42%] top-[74%] h-[6%] w-[16%] rounded-b-full border-b-2 border-accent-foreground" />
    </div>
  );
}

function ControlPanel({ children }: { children: ReactNode }) {
  return (
    <div className="mt-4 rounded-xl border border-border bg-muted/40 p-4">
      {children}
    </div>
  );
}

export default function DraftPage() {
  const [dilemmaList, setDilemmaList] = useState<Dilemma[]>(dilemmas);
  const [dilemmaId, setDilemmaId] = useState<string>(activeDilemmaId);
  const [lines, setLines] = useState<TranscriptLine[]>(transcript);
  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<"talk" | "vote" | "recommendation">("talk");
  const [revealed, setRevealed] = useState(0);
  const [tool, setTool] = useState<"ask" | "add-info" | null>(null);
  const [askElf, setAskElf] = useState<ElfId>("penny");
  const [question, setQuestion] = useState("");
  const [questionError, setQuestionError] = useState("");
  const [askCount, setAskCount] = useState<Record<ElfId, number>>({
    penny: 0,
    sparky: 0,
    holly: 0,
    dash: 0,
    jingles: 0,
  });
  const [infoId, setInfoId] = useState<string>(newInfoOptions[0]?.id ?? "");
  const [usedInfo, setUsedInfo] = useState<string[]>([]);
  const [ownText, setOwnText] = useState("");
  const [ownError, setOwnError] = useState("");
  const [sessionList, setSessionList] = useState<Session[]>(sessions);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [decision, setDecision] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const idRef = useRef(0);

  const current: TranscriptLine | undefined = lines[Math.min(idx, lines.length - 1)];
  const dilemma = dilemmaList.find((d) => d.id === dilemmaId) ?? dilemmaList[0];
  const phase: Phase =
    mode === "vote"
      ? "vote"
      : mode === "recommendation"
        ? "recommendation"
        : current?.phase === "opening"
          ? "opening"
          : "debate";
  const phaseIndex = phases.findIndex((p) => p.id === phase);
  const activeElf: ElfId | null =
    mode === "talk" && current && current.speaker !== "santa"
      ? current.speaker
      : null;
  const maxRound = lines.reduce((m, l) => Math.max(m, l.round), 1);
  const shownVotes = votes.slice(0, revealed);
  const forCount = shownVotes.filter((v) => v.vote === "for").length;
  const againstCount = shownVotes.filter((v) => v.vote === "against").length;

  useEffect(() => {
    if (mode !== "vote" || revealed >= votes.length) return;
    const t = window.setTimeout(
      () => setRevealed((r) => r + 1),
      revealed === 0 ? 400 : 1000,
    );
    return () => window.clearTimeout(t);
  }, [mode, revealed]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDrawerOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);

  const nextId = () => {
    idRef.current += 1;
    return `local-${idRef.current}`;
  };

  const insertAfterCurrent = (
    items: { speaker: Speaker; text: string; repliesTo: string | null }[],
    roundArg?: number,
  ) => {
    const round = roundArg ?? (current ? current.round : 1);
    const made: TranscriptLine[] = [];
    items.forEach((item) => {
      const prev = made[made.length - 1];
      made.push({
        id: nextId(),
        round,
        phase: "debate",
        speaker: item.speaker,
        repliesTo: item.repliesTo ?? prev?.id ?? null,
        text: item.text,
      });
    });
    setLines((prev) => [
      ...prev.slice(0, idx + 1),
      ...made,
      ...prev.slice(idx + 1),
    ]);
    setIdx((i) => i + 1);
  };

  const resetSession = (id: string, label: string) => {
    setDilemmaId(id);
    setLines(transcript);
    setIdx(0);
    setMode("talk");
    setRevealed(0);
    setTool(null);
    setUsedInfo([]);
    setDecision(null);
    setStatus(`The council is now discussing: ${label}`);
  };

  const runAction = (id: SantaActionId) => {
    if (id === "interrupt") {
      if (!current || current.speaker === "santa") return;
      const elfId: ElfId = current.speaker;
      const elfName = elfMap[elfId]?.name ?? "friend";
      const reply = interruptReplies[elfId] ?? "Of course, Santa.";
      insertAfterCurrent([
        {
          speaker: "santa",
          text: `Hold on a moment, ${elfName}. Say that again in plain words.`,
          repliesTo: current.id,
        },
        { speaker: elfId, text: reply, repliesTo: null },
      ]);
      setTool(null);
      setStatus(`You interrupted ${elfName}.`);
    } else if (id === "ask") {
      setTool(tool === "ask" ? null : "ask");
    } else if (id === "add-info") {
      setTool(tool === "add-info" ? null : "add-info");
    } else if (id === "another-round") {
      const round = maxRound + 1;
      const made: TranscriptLine[] = anotherRoundLines.map((l) => ({
        ...l,
        id: nextId(),
        round,
        phase: "debate",
      }));
      setLines((prev) => [...prev.slice(0, idx + 1), ...made, ...prev.slice(idx + 1)]);
      setIdx((i) => i + 1);
      setTool(null);
      setStatus(`Round ${round} has started.`);
    } else {
      setMode("vote");
      setRevealed(0);
      setTool(null);
      setStatus("The elves are casting their votes.");
    }
  };

  const submitQuestion = () => {
    const q = question.trim();
    if (q.length < 5) {
      setQuestionError("Write a question of at least 5 characters.");
      return;
    }
    const answers = elfAnswers[askElf] ?? [];
    const fallback = "I need a moment to think about that, Santa.";
    const answer: string = answers.length
      ? (answers[askCount[askElf] % answers.length] ?? fallback)
      : fallback;
    insertAfterCurrent([
      { speaker: "santa", text: q, repliesTo: null },
      { speaker: askElf, text: answer, repliesTo: null },
    ]);
    setAskCount((c) => ({ ...c, [askElf]: c[askElf] + 1 }));
    setQuestion("");
    setQuestionError("");
    setTool(null);
    setStatus(`You asked ${elfMap[askElf]?.name ?? "an elf"} a question.`);
  };

  const submitInfo = () => {
    const info = newInfoOptions.find((n) => n.id === infoId);
    if (!info) return;
    insertAfterCurrent([
      {
        speaker: "santa",
        text: `New information: ${info.label}. ${info.detail}`,
        repliesTo: null,
      },
      ...elves.map((e): { speaker: Speaker; text: string; repliesTo: string | null } => ({
        speaker: e.id,
        text: info.reactions[e.id] ?? "—",
        repliesTo: null,
      })),
    ]);
    setUsedInfo((u) => [...u, info.id]);
    const left = newInfoOptions.find((n) => n.id !== info.id && !usedInfo.includes(n.id));
    setInfoId(left?.id ?? "");
    setTool(null);
    setStatus(`You shared: ${info.label}`);
  };

  const submitOwnDilemma = () => {
    const text = ownText.trim();
    if (text.length < 12) {
      setOwnError("Describe the dilemma in at least 12 characters.");
      return;
    }
    const id = `own-${dilemmaList.length + 1}`;
    const title = text.length > 60 ? `${text.slice(0, 57)}…` : text;
    setDilemmaList((l) => [...l, { id, title, summary: text }]);
    setOwnText("");
    setOwnError("");
    resetSession(id, title);
  };

  const recordDecision = (choice: "majority" | "minority") => {
    const verdict =
      choice === "majority" ? "Followed the majority" : "Sided with the minority";
    const session: Session = {
      id: nextId(),
      dilemma: dilemma?.title ?? "—",
      date: new Date().toISOString().slice(0, 10),
      outcome: recommendation.headline,
      votesFor: votes.filter((v) => v.vote === "for").length,
      votesAgainst: votes.filter((v) => v.vote === "against").length,
      santaDecision: verdict,
    };
    setSessionList((s) => [session, ...s]);
    setDecision(verdict);
    setStatus(`Decision saved to past sessions: ${verdict.toLowerCase()}.`);
  };

  const atEnd = idx >= lines.length - 1;
  const repliedLine = current?.repliesTo
    ? lines.find((l) => l.id === current.repliesTo)
    : undefined;
  const dayPill = `DAY ${String(collection.day).padStart(2, "0")} / ${collection.totalDays}`;
  const availableInfo = newInfoOptions.filter((n) => !usedInfo.includes(n.id));

  return (
    <div className="min-h-screen bg-background text-foreground">
      <style>{`
        @keyframes elf-snow { from { transform: translateY(-12px); } to { transform: translateY(220px); } }
        .elf-snow { animation-name: elf-snow; animation-timing-function: linear; animation-iteration-count: infinite; }
        @media (prefers-reduced-motion: reduce) { .elf-snow { animation: none; } }
      `}</style>

      <header>
        <div className="flex h-[76px] items-center gap-3 border-t-[3px] border-primary bg-accent-foreground px-4 text-secondary-foreground sm:gap-4 sm:px-6">
          <svg
            viewBox="0 0 24 24"
            width={32}
            height={32}
            className="shrink-0 fill-primary"
            role="img"
            aria-label="Databricks"
          >
            <path d={collection.logoPath} />
          </svg>
          <span aria-hidden className="h-8 w-px shrink-0 bg-secondary-foreground/25" />
          <span className="hidden text-[15px] font-extrabold uppercase tracking-wide md:inline">
            {collection.name}
          </span>
          <span className="truncate text-[15px] font-semibold text-secondary-foreground/85">
            {collection.appTitle}
          </span>
          <span className="ml-auto shrink-0 rounded-full border border-accent/50 px-3 py-1 font-mono text-xs font-bold text-accent sm:text-sm">
            {dayPill}
          </span>
        </div>

        <div className="bg-accent-foreground text-secondary-foreground">
          <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-4 pb-8 pt-6 sm:px-6">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-3">
                <h1 className="text-4xl font-extrabold leading-tight tracking-tight sm:text-[56px] sm:leading-[1.05]">
                  The AI Elf <span className="text-accent">Council</span>
                </h1>
                <Badge
                  variant="outline"
                  className="border-secondary-foreground/30 text-secondary-foreground"
                >
                  Sample data
                </Badge>
              </div>
              <p className="max-w-2xl text-[15px] text-secondary-foreground/75">
                Bring your hardest Christmas calls to five elves. They debate,
                vote and give you a recommendation. {fmtCount(daysUntilChristmas)}{" "}
                days until Christmas.
              </p>
            </div>
            <Button
              variant="outline"
              className="border-accent/50 bg-transparent text-[15px] font-semibold text-secondary-foreground hover:bg-secondary-foreground/10 hover:text-secondary-foreground"
              onClick={() => setDrawerOpen(true)}
            >
              <History /> Past sessions ({sessionList.length})
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        {/* Phase stepper */}
        <nav aria-label="Council phases">
          <ol className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {phases.map((p, i) => {
              const done = i < phaseIndex;
              const now = i === phaseIndex;
              return (
                <li
                  key={p.id}
                  aria-current={now ? "step" : undefined}
                  className={cn(
                    "flex items-start gap-3 rounded-xl border p-3",
                    now ? "border-accent bg-accent/15" : "border-border bg-card",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                      done && "bg-secondary text-secondary-foreground",
                      now && "bg-accent text-accent-foreground",
                      !done && !now && "bg-muted text-muted-foreground",
                    )}
                  >
                    {done ? <Check className="size-4" /> : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold">{p.label}</span>
                    <span className="block text-[13px] text-muted-foreground">
                      {p.description}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* Chamber stage */}
        <section
          aria-label="Council chamber"
          className="relative rounded-3xl bg-accent-foreground px-3 pb-8 pt-6 text-secondary-foreground sm:px-8"
        >
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-3xl bg-gradient-to-b from-secondary/40 via-transparent to-primary/10"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 rounded-b-3xl bg-gradient-to-t from-accent/10 to-transparent"
          />

          <div className="relative">
            <p className="mb-3 text-center text-[13px] font-semibold text-secondary-foreground/70">
              Now discussing
            </p>
            <p className="mx-auto mb-5 max-w-xl text-center text-lg font-bold">
              {dilemma?.title ?? "—"}
            </p>

            {/* Arched window */}
            <div
              aria-hidden
              className="relative mx-auto h-32 w-24 overflow-hidden rounded-t-full border-4 border-accent/30 bg-gradient-to-b from-secondary/50 to-accent-foreground sm:h-40 sm:w-32"
            >
              <div className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 bg-accent/30" />
              <div className="absolute inset-x-0 top-1/2 h-1 bg-accent/30" />
              {snowflakes.map((s) => (
                <span
                  key={s.id}
                  className="elf-snow absolute top-0 rounded-full bg-secondary-foreground/80"
                  style={{
                    left: `${s.left}%`,
                    width: s.size,
                    height: s.size,
                    animationDelay: `${s.delay}s`,
                    animationDuration: `${s.duration}s`,
                  }}
                />
              ))}
            </div>

            {/* Seats */}
            <div className="mx-auto -mt-2 grid max-w-3xl grid-cols-5 gap-1 sm:gap-4">
              {elves.map((elf, i) => {
                const active = activeElf === elf.id;
                return (
                  <div
                    key={elf.id}
                    className={cn("flex flex-col items-center text-center", seatOffset[i])}
                  >
                    <button
                      type="button"
                      aria-label={`Ask ${elf.name} a question`}
                      disabled={mode !== "talk"}
                      onClick={() => {
                        setAskElf(elf.id);
                        setTool("ask");
                      }}
                      className="rounded-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring disabled:cursor-default"
                    >
                      <ElfPortrait elf={elf} size="lg" active={active} />
                    </button>
                    <span
                      className={cn(
                        "mt-3 text-sm font-bold sm:text-[18px]",
                        active && "text-accent",
                      )}
                    >
                      {elf.name}
                    </span>
                    <span className="hidden text-[13px] font-semibold text-secondary-foreground/70 sm:block">
                      {elf.title}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Round table: the speech surface */}
            <div className="mx-auto mt-6 max-w-2xl rounded-[2.5rem] border-[6px] border-accent/50 bg-secondary px-5 py-6 shadow-[0_0_80px_-12px_var(--accent)] sm:rounded-[999px] sm:px-16 sm:py-9">
              {mode === "talk" && current ? (
                <div aria-live="polite" className="space-y-3 text-center">
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    {current.speaker !== "santa" && (
                      <span
                        aria-hidden
                        className={cn(
                          "size-2.5 rounded-full",
                          hatClass[elfMap[current.speaker].color],
                        )}
                      />
                    )}
                    <span className="text-[18px] font-bold text-accent">
                      {speakerName(current.speaker)}
                    </span>
                    <span className="text-[13px] font-semibold text-secondary-foreground/70">
                      Round {current.round}
                      {repliedLine ? `, replying to ${speakerName(repliedLine.speaker)}` : ""}
                    </span>
                  </div>
                  <p className="text-[17px] leading-[26px]">{current.text}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={idx === 0}
                      onClick={() => setIdx((i) => Math.max(0, i - 1))}
                      className="text-secondary-foreground hover:bg-secondary-foreground/10 hover:text-secondary-foreground"
                    >
                      <ChevronLeft /> Back
                    </Button>
                    <span className="font-mono text-xs text-secondary-foreground/70">
                      {idx + 1} of {lines.length}
                    </span>
                    <Button
                      size="sm"
                      disabled={atEnd}
                      onClick={() => setIdx((i) => Math.min(lines.length - 1, i + 1))}
                    >
                      Next speaker <ChevronRight />
                    </Button>
                  </div>
                  {atEnd && (
                    <p className="text-[13px] text-secondary-foreground/75">
                      Everyone has spoken. Call another round or make your final decision.
                    </p>
                  )}
                </div>
              ) : mode === "vote" ? (
                <div aria-live="polite" className="space-y-2 text-center">
                  <p className="text-[18px] font-bold text-accent">The council is voting</p>
                  <div className="flex items-center justify-center gap-8">
                    <div>
                      <div className="font-mono text-[32px] font-bold">{fmtCount(forCount)}</div>
                      <div className="text-[13px] font-semibold text-secondary-foreground/70">For</div>
                    </div>
                    <div>
                      <div className="font-mono text-[32px] font-bold">{fmtCount(againstCount)}</div>
                      <div className="text-[13px] font-semibold text-secondary-foreground/70">Against</div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2 text-center">
                  <p className="text-[18px] font-bold text-accent">The council recommends</p>
                  <p className="text-[17px] leading-[26px]">{recommendation.headline}</p>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Santa's controls */}
        <Card>
          <CardHeader>
            <CardTitle>Santa&apos;s controls</CardTitle>
            <CardDescription>
              Steer the debate, then call the vote when you&apos;ve heard enough.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {santaActions.map((a) => {
                const Icon = actionIcons[a.id];
                const disabled =
                  mode !== "talk" ||
                  (a.id === "interrupt" && current?.speaker === "santa") ||
                  (a.id === "add-info" && availableInfo.length === 0);
                const pressed =
                  (a.id === "ask" && tool === "ask") ||
                  (a.id === "add-info" && tool === "add-info");
                return (
                  <Button
                    key={a.id}
                    title={a.hint}
                    variant={a.id === "decide" ? "default" : pressed ? "secondary" : "outline"}
                    aria-pressed={a.id === "ask" || a.id === "add-info" ? pressed : undefined}
                    disabled={disabled}
                    onClick={() => runAction(a.id)}
                    className="text-[15px] font-semibold"
                  >
                    <Icon /> {a.label}
                  </Button>
                );
              })}
              {mode !== "talk" && (
                <Button
                  variant="ghost"
                  className="text-[15px] font-semibold"
                  onClick={() => resetSession(dilemmaId, dilemma?.title ?? "—")}
                >
                  <RotateCcw /> Restart this session
                </Button>
              )}
            </div>

            {tool === "ask" && mode === "talk" && (
              <ControlPanel>
                <form
                  className="grid gap-3 sm:grid-cols-[200px_1fr_auto] sm:items-end"
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitQuestion();
                  }}
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="ask-elf">Elf</Label>
                    <Select value={askElf} onValueChange={(v) => {
                      if (isElfId(v)) setAskElf(v);
                    }}>
                      <SelectTrigger id="ask-elf" className="w-full">
                        <SelectValue placeholder="Choose an elf" />
                      </SelectTrigger>
                      <SelectContent>
                        {elves.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.name}, {e.focus}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="ask-question">Your question</Label>
                    <Input
                      id="ask-question"
                      value={question}
                      placeholder={`What worries you most, ${elfMap[askElf]?.name ?? "elf"}?`}
                      onChange={(e) => {
                        setQuestion(e.target.value);
                        if (questionError) setQuestionError("");
                      }}
                    />
                  </div>
                  <Button type="submit" className="text-[15px] font-semibold">
                    Ask {elfMap[askElf]?.name ?? "elf"}
                  </Button>
                  {questionError && (
                    <p className="text-sm text-destructive sm:col-span-3">{questionError}</p>
                  )}
                </form>
              </ControlPanel>
            )}

            {tool === "add-info" && mode === "talk" && (
              <ControlPanel>
                <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                  <div className="space-y-1.5">
                    <Label htmlFor="new-info">What&apos;s new</Label>
                    <Select value={infoId} onValueChange={setInfoId}>
                      <SelectTrigger id="new-info" className="w-full">
                        <SelectValue placeholder="Pick a piece of news" />
                      </SelectTrigger>
                      <SelectContent>
                        {availableInfo.map((n) => (
                          <SelectItem key={n.id} value={n.id}>
                            {n.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <Button
                    disabled={!infoId}
                    onClick={submitInfo}
                    className="text-[15px] font-semibold"
                  >
                    Share with the council
                  </Button>
                </div>
                <p className="mt-2 text-sm text-muted-foreground">
                  {newInfoOptions.find((n) => n.id === infoId)?.detail ?? ""}
                </p>
              </ControlPanel>
            )}

            <p aria-live="polite" className="mt-3 min-h-5 text-sm text-muted-foreground">
              {status}
            </p>
          </CardContent>
        </Card>

        {/* Votes */}
        {mode !== "talk" && (
          <Card>
            <CardHeader>
              <CardTitle>Council vote</CardTitle>
              <CardDescription>
                {revealed < votes.length
                  ? `Revealing vote ${revealed + 1} of ${votes.length}`
                  : `${forCount} for, ${againstCount} against`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {votes.map((v, i) => {
                  const elf = elfMap[v.elf];
                  const flipped = i < revealed;
                  return (
                    <div key={v.elf} className="[perspective:1000px]">
                      <div
                        className="grid transition-transform duration-700 [transform-style:preserve-3d] motion-reduce:transition-none"
                        style={{ transform: flipped ? "rotateY(180deg)" : "rotateY(0deg)" }}
                      >
                        <div
                          aria-hidden={flipped}
                          className="flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-accent/50 bg-accent-foreground p-4 text-secondary-foreground [backface-visibility:hidden] [grid-area:1/1]"
                        >
                          <ElfPortrait elf={elf} size="sm" />
                          <span className="text-[15px] font-semibold">{elf.name}</span>
                          <span className="text-[13px] text-secondary-foreground/70">Sealed vote</span>
                        </div>
                        <div
                          aria-hidden={!flipped}
                          className="flex flex-col gap-2 rounded-xl border bg-card p-4 [backface-visibility:hidden] [grid-area:1/1] [transform:rotateY(180deg)]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[18px] font-bold">{elf.name}</span>
                            <Badge variant={v.vote === "for" ? "default" : "destructive"}>
                              {v.vote === "for" ? "For" : "Against"}
                            </Badge>
                          </div>
                          <p className="text-sm">{v.reason}</p>
                          {v.changedMind && (
                            <Badge variant="outline" className="w-fit">
                              Changed mind
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {mode === "vote" && (
                <Button
                  disabled={revealed < votes.length}
                  onClick={() => {
                    setMode("recommendation");
                    setStatus("The council's recommendation is ready.");
                  }}
                  className="text-[15px] font-semibold"
                >
                  See the recommendation
                </Button>
              )}
            </CardContent>
          </Card>
        )}

        {/* Recommendation */}
        {mode === "recommendation" && (
          <Card className="border-accent">
            <CardHeader>
              <CardTitle className="text-xl">{recommendation.headline}</CardTitle>
              <CardDescription>For: {dilemma?.title ?? "—"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="rounded-xl bg-secondary p-4 text-secondary-foreground">
                  <p className="text-[15px] font-semibold">
                    Majority: {recommendation.majority.elves.map((e) => elfMap[e]?.name ?? "—").join(", ")}
                  </p>
                  <p className="mt-2 text-[15px] leading-6">{recommendation.majority.opinion}</p>
                </div>
                <div className="rounded-xl border border-border bg-muted/40 p-4">
                  <p className="text-[15px] font-semibold">
                    Minority: {recommendation.minority.elves.map((e) => elfMap[e]?.name ?? "—").join(", ")}
                  </p>
                  <p className="mt-2 text-[15px] leading-6">{recommendation.minority.opinion}</p>
                </div>
              </div>
              <div>
                <p className="text-[15px] font-semibold">If you go ahead</p>
                <ul className="mt-2 space-y-1.5">
                  {recommendation.conditions.map((c) => (
                    <li key={c} className="flex gap-2 text-sm">
                      <Check className="mt-0.5 size-4 shrink-0 text-success" />
                      {c}
                    </li>
                  ))}
                </ul>
              </div>
              {decision ? (
                <p className="flex items-center gap-2 text-[15px] font-semibold text-success">
                  <Check className="size-4" /> {decision}. Saved to past sessions.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => recordDecision("majority")} className="text-[15px] font-semibold">
                    Follow the majority
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => recordDecision("minority")}
                    className="text-[15px] font-semibold"
                  >
                    Side with the minority
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_380px]">
          {/* Minutes */}
          <Card>
            <CardHeader>
              <CardTitle>Council minutes</CardTitle>
              <CardDescription>Everything said so far in this session</CardDescription>
            </CardHeader>
            <CardContent>
              <ol className="max-h-96 space-y-3 overflow-y-auto pr-1">
                {lines.slice(0, idx + 1).map((l) => (
                  <li key={l.id} className="flex gap-3">
                    <span
                      aria-hidden
                      className={cn(
                        "mt-1.5 size-2.5 shrink-0 rounded-full",
                        l.speaker === "santa" ? "bg-primary" : hatClass[elfMap[l.speaker].color],
                      )}
                    />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">
                        {speakerName(l.speaker)}{" "}
                        <span className="font-normal text-muted-foreground">round {l.round}</span>
                      </p>
                      <p className="text-sm text-muted-foreground">{l.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          {/* Dilemma picker */}
          <Card>
            <CardHeader>
              <CardTitle>Choose a dilemma</CardTitle>
              <CardDescription>Picking one starts a fresh session</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {dilemmaList.map((d) => {
                const selected = d.id === dilemmaId;
                return (
                  <button
                    key={d.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => resetSession(d.id, d.title)}
                    className={cn(
                      "w-full rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      selected ? "border-accent bg-accent/15" : "border-border hover:bg-muted/50",
                    )}
                  >
                    <span className="block text-[15px] font-semibold">{d.title}</span>
                    <span className="mt-0.5 block text-[13px] text-muted-foreground">{d.summary}</span>
                  </button>
                );
              })}
              <form
                className="space-y-2 pt-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitOwnDilemma();
                }}
              >
                <Label htmlFor="own-dilemma">Your own dilemma</Label>
                <Textarea
                  id="own-dilemma"
                  rows={3}
                  value={ownText}
                  placeholder="Should the reindeer get a four-day week in January?"
                  onChange={(e) => {
                    setOwnText(e.target.value);
                    if (ownError) setOwnError("");
                  }}
                />
                {ownError && <p className="text-sm text-destructive">{ownError}</p>}
                <Button type="submit" variant="secondary" className="text-[15px] font-semibold">
                  Bring it to the council
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </main>

      {/* Past sessions drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Close past sessions"
            className="flex-1 bg-accent-foreground/60"
            onClick={() => setDrawerOpen(false)}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-labelledby="sessions-title"
            className="flex h-full w-full max-w-md flex-col border-l border-border bg-background"
          >
            <div className="flex items-center justify-between border-b border-border p-4">
              <h2 id="sessions-title" className="text-lg font-bold">
                Past sessions
              </h2>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close past sessions"
                onClick={() => setDrawerOpen(false)}
              >
                <X />
              </Button>
            </div>
            <ul className="flex-1 space-y-3 overflow-y-auto p-4">
              {sessionList.map((s) => (
                <li key={s.id} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-[15px] font-semibold">{s.dilemma}</p>
                    <span className="shrink-0 text-[13px] text-muted-foreground">{fmtDate(s.date)}</span>
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">{s.outcome}</p>
                  <div className="mt-3 flex flex-wrap items-center gap-3">
                    <span className="font-mono text-sm font-bold">
                      {fmtCount(s.votesFor)} for, {fmtCount(s.votesAgainst)} against
                    </span>
                    <Badge variant="secondary">{s.santaDecision}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          </aside>
        </div>
      )}
    </div>
  );
}
