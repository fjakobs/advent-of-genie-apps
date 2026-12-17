import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  LineChart,
  Checkbox,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
} from '@databricks/appkit-ui/react';
import { BookOpen, ChevronDown, ChevronRight } from 'lucide-react';
import { MEMORY_LIMITS, type EvaluationSummary, type Memory, type MemoryEventRecord, type MemoryInfluenceRecord, type Participant } from '../../../shared/types/poker';
import { api, usePolling } from '@/lib/api';
import { useLastEvaluation } from '@/lib/lastEvaluation';
import { fmt } from '@/lib/format';
import { seatColor } from '@/components/PokerTable';

type Op = MemoryEventRecord['op'];
const OP: Record<Op, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  create: { label: 'Wrote', variant: 'default' },
  update: { label: 'Revised', variant: 'secondary' },
  delete: { label: 'Forgot', variant: 'destructive' },
  read: { label: 'Recalled', variant: 'outline' },
  seed: { label: 'Carried over', variant: 'outline' },
};

/** Live memory count per player at the end of each game, replayed from the event log. */
function evolution(events: MemoryEventRecord[], players: Participant[]) {
  const games = [...new Set(events.map((e) => e.gameNo))].sort((a, b) => a - b);
  const live = new Map<string, Set<string>>(players.map((p) => [p.id, new Set<string>()]));
  const rows: Record<string, string | number>[] = [];
  let i = 0;
  const sorted = events.slice().sort((a, b) => a.id - b.id);
  for (const g of games) {
    while (i < sorted.length && (sorted[i]?.gameNo ?? Infinity) <= g) {
      const e = sorted[i];
      i++;
      if (!e) continue;
      const set = live.get(e.participantId);
      if (!set) continue;
      if (e.op === 'create' || e.op === 'seed' || e.op === 'update') set.add(e.memoryId);
      if (e.op === 'delete') set.delete(e.memoryId);
    }
    const row: Record<string, string | number> = { game: g === 0 ? 'Carried over' : `Game ${g}` };
    for (const p of players) row[p.name] = live.get(p.id)?.size ?? 0;
    rows.push(row);
  }
  return rows;
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="glass rounded-2xl p-4">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="text-3xl font-bold font-mono tabular mt-1">{value}</div>
      {note && <div className="text-xs text-muted-foreground mt-1">{note}</div>}
    </div>
  );
}

const STREET: Record<string, string> = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown' };
const ACTION: Record<string, string> = { fold: 'Fold', check: 'Check', call: 'Call', bet: 'Bet', raise: 'Raise', all_in: 'All-in' };

function Shaped({ moves, evaluationId }: { moves: MemoryInfluenceRecord[]; evaluationId: string }) {
  return (
    <div className="rounded-lg border-l-2 border-[var(--color-gold)] bg-[color-mix(in_oklab,var(--color-gold)_10%,transparent)] px-3 py-2 space-y-1.5">
      <h4 className="text-xs font-semibold text-[var(--color-gold)]">Moves this note shaped</h4>
      <ol className="space-y-1">
        {moves.map((m) => (
          <li key={`${m.gameId}-${m.seq}`} className="text-xs flex flex-wrap items-center gap-x-2 gap-y-1">
            <Link to={`/eval/${evaluationId}?game=${m.gameId}`} className="underline-offset-2 hover:underline font-mono tabular">
              Game {m.gameNo} · Hand {m.handNo} · {STREET[m.street] ?? m.street}
            </Link>
            <Badge variant="secondary" className="text-xs px-1.5 py-0 font-mono">
              {ACTION[m.action] ?? m.action}
            </Badge>
            <span className="text-muted-foreground">
              {[m.read.length ? 're-read' : null, m.cited.length ? 'cited' : null].filter(Boolean).join(' · ')}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function MemoryCard({ memory, history, moves, evaluationId }: { memory: Memory; history: MemoryEventRecord[]; moves: MemoryInfluenceRecord[]; evaluationId: string }) {
  const [open, setOpen] = useState(false);
  const versions = history.filter((h) => h.op === 'create' || h.op === 'update' || h.op === 'seed');
  const reads = history.filter((h) => h.op === 'read').length;
  return (
    <li className="rounded-xl border border-border bg-background/40">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="w-full text-left p-3 cursor-pointer flex gap-2 hover:bg-secondary/30 rounded-xl">
        {open ? <ChevronDown className="size-4 mt-0.5 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronRight className="size-4 mt-0.5 shrink-0 text-muted-foreground" aria-hidden />}
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <div className="font-semibold text-sm leading-snug break-words flex-1">{memory.header}</div>
            {moves.length > 0 && (
              <span className="shrink-0 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold text-[var(--color-gold)] bg-[color-mix(in_oklab,var(--color-gold)_14%,transparent)]">
                <BookOpen className="size-3" aria-hidden />
                {fmt.count(moves.length)} move{moves.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
          {!open && <p className="text-xs text-muted-foreground mt-1 line-clamp-2 break-words">{memory.body}</p>}
          <div className="text-xs text-muted-foreground mt-1.5 font-mono tabular">
            Game {memory.gameNo} · {versions.length > 1 ? `${versions.length - 1} revision${versions.length > 2 ? 's' : ''} · ` : ''}recalled {fmt.count(Math.max(reads, memory.readCount))}×
          </div>
        </div>
      </button>
      {open && (
        <div className="px-3 pb-3 pl-9 space-y-3">
          <p className="text-sm whitespace-pre-wrap break-words leading-relaxed">{memory.body}</p>
          {moves.length > 0 ? (
            <Shaped moves={moves} evaluationId={evaluationId} />
          ) : (
            <p className="text-xs text-muted-foreground">Not linked to any move yet.</p>
          )}
          {versions.length > 1 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-muted-foreground">Earlier versions</h4>
              <ol className="space-y-2">
                {versions
                  .slice(0, -1)
                  .reverse()
                  .map((v) => (
                    <li key={v.id} className="rounded-lg border border-dashed border-border p-2">
                      <div className="text-xs text-muted-foreground font-mono">
                        {OP[v.op].label} in game {v.gameNo} · {fmt.time(v.ts)}
                      </div>
                      {v.header && v.header !== memory.header && <div className="text-xs font-semibold mt-1">{v.header}</div>}
                      <p className="text-xs text-muted-foreground whitespace-pre-wrap break-words mt-1">{v.body}</p>
                    </li>
                  ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </li>
  );
}

function Notebook({ player, memories, events, influences, evaluationId }: { player: Participant; memories: Memory[]; events: MemoryEventRecord[]; influences: MemoryInfluenceRecord[]; evaluationId: string }) {
  const forgotten = events.filter((e) => e.op === 'delete');
  const used = memories.length / MEMORY_LIMITS.maxMemories;
  return (
    <section className="glass rounded-2xl p-4 space-y-3 min-w-0" aria-label={`${player.name}'s notebook`}>
      <header className="space-y-2">
        <div className="flex items-center gap-2">
          <span className="size-3 rounded-full shrink-0" style={{ background: seatColor(player.color) }} />
          <h3 className="font-bold truncate">{player.name}</h3>
          <span className="ml-auto text-xs font-mono tabular text-muted-foreground">
            {memories.length} / {MEMORY_LIMITS.maxMemories}
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-muted overflow-hidden" role="meter" aria-valuemin={0} aria-valuemax={MEMORY_LIMITS.maxMemories} aria-valuenow={memories.length} aria-label="Notebook space used">
          <div className="h-full rounded-full" style={{ width: `${Math.min(100, used * 100)}%`, background: seatColor(player.color) }} />
        </div>
      </header>
      {memories.length === 0 ? (
        <p className="text-sm text-muted-foreground py-4">No notes yet. Players write them after each game.</p>
      ) : (
        <ul className="space-y-2">
          {memories.map((m) => (
            <MemoryCard
              key={m.id}
              memory={m}
              history={events.filter((e) => e.memoryId === m.id)}
              moves={influences.filter((x) => x.read.some((n) => n.id === m.id) || x.cited.some((n) => n.id === m.id))}
              evaluationId={evaluationId}
            />
          ))}
        </ul>
      )}
      {forgotten.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">
            {forgotten.length} forgotten note{forgotten.length === 1 ? '' : 's'}
          </summary>
          <ul className="mt-2 space-y-1">
            {forgotten.map((f) => {
              const last = events.filter((e) => e.memoryId === f.memoryId && e.header && e.id < f.id).pop();
              return (
                <li key={f.id} className="text-muted-foreground line-through break-words">
                  {last?.header ?? f.memoryId} <span className="no-underline">(game {f.gameNo})</span>
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </section>
  );
}

function Activity({ events, players }: { events: MemoryEventRecord[]; players: Participant[] }) {
  const [who, setWho] = useState('all');
  const [showReads, setShowReads] = useState(false);
  const byId = new Map(players.map((p) => [p.id, p]));
  const rows = events
    .filter((e) => (who === 'all' || e.participantId === who) && (showReads || e.op !== 'read'))
    .slice()
    .sort((a, b) => b.id - a.id)
    .slice(0, 200);
  return (
    <section className="glass rounded-2xl p-4 md:p-5 space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div>
          <h2 className="text-lg font-bold">Every memory operation</h2>
                  </div>
        <div className="ml-auto flex items-center gap-3">
          <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
            <Checkbox checked={showReads} onCheckedChange={(v) => setShowReads(v === true)} />
            Include recalls
          </label>
          <Select value={who} onValueChange={setWho}>
            <SelectTrigger className="w-44" aria-label="Player">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All players</SelectItem>
              {players.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No operations match this filter.</p>
      ) : (
        <ol className="divide-y divide-border">
          {rows.map((e) => {
            const p = byId.get(e.participantId);
            return (
              <li key={e.id} className="py-2.5 flex items-start gap-3 text-sm">
                <span className="text-xs font-mono tabular text-muted-foreground w-20 shrink-0 pt-0.5">{fmt.time(e.ts)}</span>
                <span className="size-2.5 rounded-full shrink-0 mt-1.5" style={{ background: seatColor(p?.color ?? 1) }} />
                <span className="w-28 shrink-0 truncate font-semibold">{p?.name ?? e.participantId}</span>
                <Badge variant={OP[e.op].variant} className="shrink-0">
                  {OP[e.op].label}
                </Badge>
                <span className="min-w-0 flex-1 break-words text-muted-foreground">{e.header ?? e.memoryId}</span>
                <span className="text-xs text-muted-foreground shrink-0 hidden sm:inline">Game {e.gameNo}</span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function pickEvaluation(list: EvaluationSummary[], wanted: string | null, last: string | null) {
  const withMemory = list.filter((e) => e.config.memoryEnabled);
  return withMemory.find((e) => e.id === wanted) ?? withMemory.find((e) => e.id === last) ?? withMemory[0] ?? null;
}

export function MemoryPage() {
  const [params, setParams] = useSearchParams();
  const last = useLastEvaluation();
  const list = usePolling(api.evaluations, null, 'evaluations');
  const chosen = list.data ? pickEvaluation(list.data, params.get('eval'), last) : null;
  const live = chosen?.status === 'running' || chosen?.status === 'paused';
  const mem = usePolling(chosen ? () => api.memories(chosen.id) : null, live ? 4000 : null, chosen?.id ?? 'none');

  if (list.loading)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-80" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    );
  if (list.error) return <p className="text-destructive">{list.error}</p>;
  if (!chosen)
    return (
      <Empty className="glass rounded-2xl py-16">
        <EmptyHeader>
          <EmptyTitle>No memories to look at yet</EmptyTitle>
          <EmptyDescription>Start a game with long-term memory on, and the players’ notebooks appear here after the first game.</EmptyDescription>
        </EmptyHeader>
        <Button asChild>
          <Link to="/">Go to the lobby</Link>
        </Button>
      </Empty>
    );

  const players = chosen.config.participants.filter((p) => p.kind === 'llm');
  const memories = mem.data?.memories ?? [];
  const events = mem.data?.events ?? [];
  const writes = events.filter((e) => e.op === 'create' || e.op === 'update').length;
  const deletes = events.filter((e) => e.op === 'delete').length;
  const influences = mem.data?.influences ?? [];
  const chartRows = evolution(events, players);
  const evaluations = (list.data ?? []).filter((e) => e.config.memoryEnabled);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl md:text-3xl font-bold">Memory observatory</h1>
            {live && <Badge className="anim-pulse-ring">Live</Badge>}
          </div>
          <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
            What each player remembers between games, and what it forgets.
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Select value={chosen.id} onValueChange={(v) => setParams({ eval: v })}>
            <SelectTrigger className="w-72" aria-label="Evaluation">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {evaluations.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {fmt.dateTime(e.createdAt)} · {e.config.participants.length} players
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button variant="secondary" asChild>
            <Link to={`/eval/${chosen.id}`}>Open table</Link>
          </Button>
        </div>
      </header>

      {mem.loading && !mem.data ? (
        <Skeleton className="h-96 rounded-2xl" />
      ) : mem.error ? (
        <p className="text-destructive">Couldn’t load the memories: {mem.error}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Kpi label="Notes kept" value={fmt.count(memories.length)} note={`Across ${players.length} player${players.length === 1 ? '' : 's'}`} />
            <Kpi label="Notes written or revised" value={fmt.count(writes)} note={chosen.gamesCompleted > 0 ? `Over ${fmt.count(chosen.gamesCompleted)} finished game${chosen.gamesCompleted === 1 ? '' : 's'}` : undefined} />
            <Kpi label="Notes forgotten" value={fmt.count(deletes)} note={`Deleted to stay under the ${MEMORY_LIMITS.maxMemories}-note limit`} />
            <Kpi label="Moves shaped by notes" value={fmt.count(influences.length)} note={influences.some((x) => x.read.length > 0) ? `${fmt.count(influences.filter((x) => x.read.length > 0).length)} confirmed by a mid-hand re-read` : undefined} />
          </div>

          {players.length === 0 ? (
            <p className="text-muted-foreground">Only house players were seated, and they don’t keep notes.</p>
          ) : (
            <div className="grid gap-4" style={{ gridTemplateColumns: `repeat(auto-fit, minmax(280px, 1fr))` }}>
              {players.map((p) => (
                <Notebook
                  key={p.id}
                  player={p}
                  memories={memories.filter((m) => m.participantId === p.id)}
                  events={events.filter((e) => e.participantId === p.id)}
                  influences={influences.filter((x) => x.participantId === p.id)}
                  evaluationId={chosen.id}
                />
              ))}
            </div>
          )}

          {chartRows.length > 1 && players.length > 0 && (
            <section className="glass rounded-2xl p-4 md:p-5 space-y-2">
              <h2 className="text-lg font-bold">Notebook size after each game</h2>
              <p className="text-sm text-muted-foreground">Number of notes each player kept. The limit is {MEMORY_LIMITS.maxMemories} per player.</p>
              <LineChart
                data={chartRows}
                xKey="game"
                xType="category"
                yKey={players.map((p) => p.name)}
                smooth={false}
                showSymbol={chartRows.length <= 12}
                height={300}
                valueFormatter={(v) => fmt.count(Number(v))}
                showLegend
                ariaLabel={`Notes kept per player after each of ${chartRows.length} games`}
              />
            </section>
          )}

          <Activity events={events} players={players} />
        </>
      )}
    </div>
  );
}
