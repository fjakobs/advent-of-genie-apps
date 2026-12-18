import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import {
  Badge,
  Button,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Switch,
} from '@databricks/appkit-ui/react';
import { Plus, X } from 'lucide-react';
import type { EvaluationConfig, EvaluationStatus, EvaluationSummary, ModelOption, Participant } from '../../../shared/types/poker';
import { noteHandover } from '../../../shared/types/poker';
import { api, usePolling } from '@/lib/api';
import { fmt } from '@/lib/format';
import { seatColor } from '@/components/PokerTable';

/** Same words the table page uses for each run state. */
const STATUS_LABEL: Record<EvaluationStatus, string> = {
  pending: 'Starting',
  running: 'Live',
  paused: 'Paused',
  stopping: 'Stopping',
  completed: 'Finished',
  stopped: 'Stopped',
  interrupted: 'Interrupted',
  failed: 'Failed',
};

const HOUSE = '__house__';
const FRESH = '__fresh__';
const ACTIVE: EvaluationStatus[] = ['pending', 'running', 'paused', 'stopping'];

const totalNotes = (e: EvaluationSummary) => Object.values(e.noteCounts).reduce((a, b) => a + b, 0);

/** Finished tables whose players left notes behind, newest first. */
function notesSources(rows: EvaluationSummary[]): EvaluationSummary[] {
  return rows.filter((e) => e.config.memoryEnabled && !ACTIVE.includes(e.status) && totalNotes(e) > 0).slice(0, 15);
}

function NotesPicker({
  value,
  onChange,
  sources,
  participants,
  onUsePlayers,
}: {
  value: string;
  onChange: (v: string) => void;
  sources: EvaluationSummary[];
  participants: Participant[];
  onUsePlayers: (src: EvaluationSummary) => void;
}) {
  const src = sources.find((e) => e.id === value) ?? null;
  const handover = src ? noteHandover(participants, src.config.participants) : null;
  const receiving = src && handover
    ? [...handover].map(([from, to]) => ({ to: participants.find((p) => p.id === to)?.name ?? to, n: src.noteCounts[from] ?? 0 })).filter((r) => r.n > 0)
    : [];
  const sameLineup =
    src !== null &&
    src.config.participants.length === participants.length &&
    src.config.participants.every((p, i) => p.model === participants[i]?.model);
  return (
    <div className="space-y-2 border-t border-border pt-3">
      <Label htmlFor="notes-from">Players’ notes</Label>
      <Select value={value} onValueChange={onChange} disabled={!sources.length}>
        <SelectTrigger id="notes-from" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={FRESH}>Start fresh</SelectItem>
          {sources.map((e) => (
            <SelectItem key={e.id} value={e.id} textValue={`Continue ${fmt.dateTime(e.createdAt)}`}>
              Continue {fmt.dateTime(e.createdAt)} · {e.config.participants.filter((p) => p.kind === 'llm').map((p) => p.name).join(', ')} · {fmt.count(totalNotes(e))} notes
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {!sources.length && <p className="text-xs text-muted-foreground">No earlier table has notes yet. They’re written after each game.</p>}
      {src && (
        <div className="space-y-2 text-xs text-muted-foreground">
          {receiving.length ? (
            <p>
              {receiving.map((r, i) => (
                <span key={r.to}>
                  {i > 0 && (i === receiving.length - 1 ? ' and ' : ', ')}
                  <span className="text-foreground font-medium">{r.to}</span> ({fmt.count(r.n)})
                </span>
              ))}{' '}
              bring{receiving.length === 1 ? 's' : ''} their notes. Everyone else starts fresh.
            </p>
          ) : (
            <p className="text-destructive">No one seated here played at that table, so no notes carry over. Seat the same models.</p>
          )}
          {!sameLineup && (
            <Button variant="secondary" size="sm" onClick={() => onUsePlayers(src)}>
              Seat that table’s players
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
const PREFERRED = ['system.ai.claude-sonnet-4-5', 'system.ai.gpt-5-4-mini', 'system.ai.gemini-3-5-flash'];

function buildParticipants(seats: string[], models: ModelOption[]): Participant[] {
  const counts = new Map<string, number>();
  return seats.map((m, i) => {
    const opt = models.find((o) => o.model === m);
    const base = opt ? opt.shortName : 'House';
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    return {
      id: `p${i + 1}`,
      kind: opt ? 'llm' : 'baseline',
      model: opt?.model ?? '',
      route: opt?.route ?? 'none',
      name: n > 1 ? `${base} (${n})` : base,
      color: (i % 5) + 1,
    };
  });
}

function NumberField({ id, label, value, onChange, min, max, hint }: { id: string; label: string; value: number; onChange: (n: number) => void; min: number; max: number; hint?: string }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" inputMode="numeric" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="tabular" />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function SetupForm({ models }: { models: ModelOption[] }) {
  const navigate = useNavigate();
  const initial = [...PREFERRED.filter((m) => models.some((o) => o.model === m)), HOUSE];
  const [seats, setSeats] = useState<string[]>(initial.length >= 2 ? initial : [models[0]?.model ?? HOUSE, HOUSE]);
  const [mode, setMode] = useState<EvaluationConfig['mode']>('poker-night');
  const [hands, setHands] = useState(20);
  const [stack, setStack] = useState(1000);
  const [bigBlind, setBigBlind] = useState(20);
  const [minutes, setMinutes] = useState(30);
  const [memory, setMemory] = useState(true);
  const [notesFrom, setNotesFrom] = useState(FRESH);
  const history = usePolling(api.evaluations, 15000, 'evaluations-notes');
  const sources = notesSources(history.data ?? []);
  const [seed, setSeed] = useState('christmas-eve');
  const [timeout, setTimeoutS] = useState(60);
  const [budget, setBudget] = useState(4);
  const [reflect, setReflect] = useState(4);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const participants = buildParticipants(seats, models);
  const valid = seats.length >= 2 && bigBlind >= 2 && stack >= bigBlind * 10 && hands >= 1;

  const start = async () => {
    setSubmitting(true);
    setError(null);
    const config: EvaluationConfig = {
      mode,
      participants,
      startingStack: stack,
      smallBlind: Math.max(1, Math.floor(bigBlind / 2)),
      bigBlind,
      handsPerGame: hands,
      durationMinutes: minutes,
      graceSeconds: 120,
      memoryEnabled: memory,
      seed: seed.trim() || 'christmas-eve',
      decisionTimeoutSeconds: timeout,
      decisionBudget: budget,
      reflectionBudget: memory ? reflect : 0,
      maxOutputTokens: 800,
      contextTokenBudget: 150_000,
      memorySnapshotFrom: memory && notesFrom !== FRESH ? notesFrom : null,
    };
    try {
      const { id } = await api.create(config);
      void navigate(`/eval/${id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start the game');
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-lg font-bold">Who’s at the table</h2>
        </div>
        <ul className="space-y-2">
          {seats.map((m, i) => (
            <li key={i} className="flex items-center gap-2">
              <span className="size-3 rounded-full shrink-0" style={{ background: seatColor((i % 5) + 1) }} />
              <Select
                value={m}
                onValueChange={(v) => setSeats((s) => s.map((x, j) => (j === i ? v : x)))}
              >
                <SelectTrigger className="flex-1" aria-label={`Seat ${i + 1}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {models.map((o) => (
                    <SelectItem key={o.model} value={o.model} textValue={o.shortName}>
                      {o.shortName}
                    </SelectItem>
                  ))}
                  <SelectItem value={HOUSE}>House player</SelectItem>
                </SelectContent>
              </Select>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove seat ${i + 1}`}
                disabled={seats.length <= 2}
                onClick={() => setSeats((s) => s.filter((_, j) => j !== i))}
              >
                <X className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <Button variant="secondary" size="sm" disabled={seats.length >= 6} onClick={() => setSeats((s) => [...s, HOUSE])}>
          <Plus className="size-4" /> Add a seat
        </Button>
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-bold">House rules</h2>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Format">
          {(
            [
              ['poker-night', 'Poker night', 'One game of a fixed number of hands'],
              ['continuous', 'All night long', 'Back-to-back games until time runs out'],
            ] as const
          ).map(([v, title, desc]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={mode === v}
              onClick={() => setMode(v)}
              className={`text-left rounded-xl border-2 p-3 cursor-pointer transition-colors ${mode === v ? 'border-accent bg-secondary/60' : 'border-border hover:bg-secondary/30'}`}
            >
              <div className="font-semibold text-sm">{title}</div>
              <div className="text-xs text-muted-foreground">{desc}</div>
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <NumberField id="hands" label="Hands per game" value={hands} onChange={setHands} min={1} max={500} />
          {mode === 'continuous' ? (
            <NumberField id="minutes" label="Duration (min)" value={minutes} onChange={setMinutes} min={1} max={1440} />
          ) : (
            <NumberField id="stack" label="Starting chips" value={stack} onChange={setStack} min={100} max={1_000_000} />
          )}
          {mode === 'continuous' && <NumberField id="stack" label="Starting chips" value={stack} onChange={setStack} min={100} max={1_000_000} />}
          <NumberField id="bb" label="Big blind" value={bigBlind} onChange={setBigBlind} min={2} max={100_000} hint={`Small blind ${fmt.chips(Math.max(1, Math.floor(bigBlind / 2)))}`} />
        </div>
        <div className="rounded-xl border border-border p-3 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <div>
            <Label htmlFor="memory">Long-term memory</Label>
            <p className="text-xs text-muted-foreground">Players keep notes on opponents between games.</p>
          </div>
          <Switch id="memory" checked={memory} onCheckedChange={setMemory} />
        </div>
        {memory && (
          <NotesPicker
            value={sources.some((e) => e.id === notesFrom) ? notesFrom : FRESH}
            onChange={setNotesFrom}
            sources={sources}
            participants={participants}
            onUsePlayers={(src) => setSeats(src.config.participants.map((p) => (p.kind === 'llm' && models.some((o) => o.model === p.model) ? p.model : HOUSE)))}
          />
        )}
        </div>
        <details className="rounded-xl border border-border p-3">
          <summary className="cursor-pointer text-sm font-semibold">Advanced</summary>
          <div className="grid grid-cols-2 gap-4 mt-3">
            <NumberField id="timeout" label="Seconds per decision" value={timeout} onChange={setTimeoutS} min={0} max={600} hint="0 means no limit" />
            <NumberField id="budget" label="Model calls per decision" value={budget} onChange={setBudget} min={1} max={10} />
            <NumberField id="reflect" label="Calls per reflection" value={reflect} onChange={setReflect} min={0} max={12} />
            <div className="space-y-1.5">
              <Label htmlFor="seed">Deck seed</Label>
              <Input id="seed" value={seed} maxLength={80} onChange={(e) => setSeed(e.target.value)} className="font-mono" />
            </div>
          </div>
        </details>
      </section>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {!valid && <p className="text-sm text-muted-foreground">Starting chips must be at least 10 big blinds.</p>}
      <Button size="lg" className="w-full text-base" disabled={!valid || submitting} onClick={() => void start()}>
        {submitting ? 'Dealing…' : 'Deal the cards'}
      </Button>
    </div>
  );
}

function PastGames() {
  const list = usePolling(api.evaluations, 5000, 'evaluations');
  if (list.loading) return <Skeleton className="h-40 w-full rounded-xl" />;
  if (list.error) return <p className="text-sm text-destructive">{list.error}</p>;
  const rows = list.data ?? [];
  if (!rows.length)
    return (
      <Empty className="py-10">
        <EmptyHeader>
          <EmptyTitle>No games yet</EmptyTitle>
          <EmptyDescription>Seat some players and deal the first hand.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <ul className="space-y-2">
      {rows.slice(0, 12).map((e) => (
        <li key={e.id}>
          <Link to={`/eval/${e.id}`} className="block rounded-xl border border-border p-3 hover:bg-secondary/40 transition-colors">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold truncate">{e.config.participants.map((p) => p.name).join(' · ')}</span>
              <Badge variant={e.status === 'running' ? 'default' : e.status === 'failed' || e.status === 'interrupted' ? 'destructive' : 'outline'} className="ml-auto shrink-0">
                {STATUS_LABEL[e.status]}
              </Badge>
            </div>
            <div className="text-xs text-muted-foreground mt-0.5">
              {fmt.dateTime(e.createdAt)} · {fmt.count(e.gamesCompleted)} game{e.gamesCompleted === 1 ? '' : 's'} · {e.config.mode === 'continuous' ? 'all night' : `${e.config.handsPerGame} hands`}
              {totalNotes(e) > 0 && ` · ${fmt.count(totalNotes(e))} notes`}
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function LobbyPage() {
  const models = usePolling(api.models, null, 'models');
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-3xl md:text-4xl font-bold">
          The family is <span className="gold-text">gathering</span>
        </h1>
        <p className="text-muted-foreground max-w-2xl">
          Seat AI models for no-limit Texas Hold’em, then ask them what they’re thinking.
        </p>
      </header>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
        <div className="glass rounded-2xl p-5 md:p-6">
          {models.loading ? (
            <div className="space-y-3">
              {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : models.error ? (
            <p className="text-sm text-destructive">Couldn’t load the models: {models.error}</p>
          ) : (
            <SetupForm models={models.data ?? []} />
          )}
        </div>
        <aside className="glass rounded-2xl p-5 space-y-3">
          <h2 className="text-lg font-bold">Recent tables</h2>
          <PastGames />
        </aside>
      </div>
    </div>
  );
}
