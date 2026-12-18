import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams, Link } from 'react-router';
import { Badge, Button, Empty, EmptyDescription, EmptyHeader, EmptyTitle, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Skeleton } from '@databricks/appkit-ui/react';
import { PanelRightClose, PanelRightOpen, Pause, Play, RotateCcw, Square } from 'lucide-react';
import type { EvaluationStatus, StoredEvent } from '../../../shared/types/poker';
import { api, ApiError, usePolling, useGameEvents } from '@/lib/api';
import { buildTable, latestThoughts } from '@/lib/gameState';
import { setLastEvaluation } from '@/lib/lastEvaluation';
import { fmt } from '@/lib/format';
import { sfx } from '@/lib/sound';
import { PokerTable, seatColor } from '@/components/PokerTable';
import { MindPanel } from '@/components/MindPanel';
import { PlayerNotes, carriedIds } from '@/components/PlayerNotes';
import { GameSummaries } from '@/components/GameSummaries';

const STATUS: Record<EvaluationStatus, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline' }> = {
  pending: { label: 'Starting', variant: 'secondary' },
  running: { label: 'Live', variant: 'default' },
  paused: { label: 'Paused', variant: 'secondary' },
  stopping: { label: 'Stopping', variant: 'secondary' },
  completed: { label: 'Finished', variant: 'outline' },
  stopped: { label: 'Stopped', variant: 'outline' },
  interrupted: { label: 'Interrupted', variant: 'destructive' },
  failed: { label: 'Failed', variant: 'destructive' },
};

function useSounds(events: StoredEvent[], live: boolean) {
  const seen = useRef(0);
  useEffect(() => {
    const fresh = events.slice(seen.current);
    seen.current = events.length;
    if (!live || fresh.length > 30) return;
    for (const { event: e } of fresh) {
      if (e.type === 'hole_cards') sfx.deal();
      else if (e.type === 'street') sfx.flip();
      else if (e.type === 'action') {
        if (e.action === 'fold') sfx.fold();
        else if (e.action === 'check') sfx.check();
        else sfx.chips(3);
      } else if (e.type === 'pot_awarded') sfx.chips(6);
      else if (e.type === 'memory_op' && e.op !== 'read') sfx.memory();
      else if (e.type === 'game_end') sfx.win();
    }
  }, [events, live]);
}

const PANEL_KEY = 'poker.playerPanelOpen';

function readPanelOpen(): boolean {
  try {
    return window.localStorage.getItem(PANEL_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function TablePage() {
  const { evalId = '' } = useParams();
  // Keyed so a rematch (a new evaluation id) starts with fresh page state.
  return <TableView key={evalId} evalId={evalId} />;
}

/** A fresh deck seed for a rematch, derived from the original so it stays readable. */
function rematchSeed(seed: string): string {
  const base = seed.replace(/-r[0-9a-z]+$/, '').slice(0, 60);
  return `${base}-r${Date.now().toString(36)}`;
}

function TableView({ evalId }: { evalId: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    if (evalId) setLastEvaluation(evalId);
  }, [evalId]);

  const detail = usePolling(() => api.evaluation(evalId), 2500, evalId);
  const d = detail.data;
  const [search] = useSearchParams();
  const [pickedGame, setPickedGame] = useState<string | null>(search.get('game'));
  const games = d?.games ?? [];
  const gameId = pickedGame ?? d?.evaluation.currentGameId ?? games[games.length - 1]?.id ?? null;
  const { events, status: streamStatus } = useGameEvents(gameId);
  const participants = d?.evaluation.config.participants ?? [];
  const table = buildTable(events, participants);
  const thoughts = latestThoughts(events, table?.handNo ?? 0);
  const names = new Map(participants.map((p) => [p.id, p.name]));
  const [selected, setSelected] = useState<string | null>(null);
  const [panelOpen, setPanelOpenState] = useState(readPanelOpen);
  const setPanelOpen = (open: boolean) => {
    setPanelOpenState(open);
    try {
      window.localStorage.setItem(PANEL_KEY, String(open));
    } catch {
      // Storage unavailable (private mode): the choice just isn't remembered.
    }
  };
  const selectSeat = (id: string) => {
    setSelected(id);
    setPanelOpen(true);
  };
  const selectedId = selected ?? participants.find((p) => p.kind === 'llm')?.id ?? null;
  const player = table?.seats.find((s) => s.id === selectedId) ?? null;
  const memoryOn = d?.evaluation.config.memoryEnabled ?? false;
  const notes = usePolling(memoryOn ? () => api.memories(evalId) : null, 5000, `notes-${evalId}-${String(memoryOn)}`);
  const sourceId = d?.evaluation.config.memorySnapshotFrom ?? null;
  const sourceEval = usePolling(sourceId ? () => api.evaluation(sourceId) : null, null, `notes-src-${sourceId ?? ''}`);
  const source = sourceId ? { id: sourceId, label: sourceEval.data ? fmt.dateTime(sourceEval.data.evaluation.createdAt) : 'earlier' } : null;
  const [busy, setBusy] = useState(false);
  const [rematchError, setRematchError] = useState<{ text: string; runningId: string | null } | null>(null);
  useSounds(events, streamStatus === 'live');

  if (detail.loading && !d)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-72" />
        <div className="grid lg:grid-cols-[1fr_400px] gap-6">
          <Skeleton className="h-[520px] w-full rounded-3xl" />
          <Skeleton className="h-[520px] w-full rounded-2xl" />
        </div>
      </div>
    );
  if (!d)
    return (
      <Empty className="glass rounded-2xl py-16">
        <EmptyHeader>
          <EmptyTitle>We couldn’t open this table</EmptyTitle>
          <EmptyDescription>{detail.error ?? 'The evaluation was not found.'}</EmptyDescription>
        </EmptyHeader>
        <Button asChild>
          <Link to="/">Back to the lobby</Link>
        </Button>
      </Empty>
    );

  const ev = d.evaluation;
  const st = STATUS[ev.status];
  const active = ev.status === 'running' || ev.status === 'paused' || ev.status === 'pending';
  const control = async (op: 'pause' | 'resume' | 'stop') => {
    setBusy(true);
    await api.control(ev.id, op).catch(() => null);
    setBusy(false);
  };
  // Same seats and rules, a new deal; with memory on, players carry over the notes they wrote here.
  const playAgain = () => {
    setBusy(true);
    setRematchError(null);
    api
      .create({ ...ev.config, seed: rematchSeed(ev.config.seed), memorySnapshotFrom: ev.config.memoryEnabled ? ev.id : null })
      .then(({ id }) => navigate(`/eval/${id}`))
      .catch((err: unknown) => {
        // Only one night runs at a time: point at the one that's playing instead of a vague failure.
        if (err instanceof ApiError && err.status === 409)
          setRematchError({ text: 'Another game is still playing. Only one can run at a time.', runningId: err.evaluationId });
        else setRematchError({ text: 'Couldn’t start a new game. Try again.', runningId: null });
        setBusy(false);
      });
  };
  const playAgainButton = (
    <Button disabled={busy} onClick={playAgain}>
      <RotateCcw className="size-4" /> Play again
    </Button>
  );

  return (
    // On large screens the player panel docks to the right edge of the window; the whole page makes room for it.
    <div className={`space-y-5 ${panelOpen ? 'lg:pr-[calc(var(--panel-w)_-_1.5rem)]' : 'lg:pr-10'}`}>
      <header className="flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="text-2xl md:text-3xl font-bold">{ev.config.mode === 'continuous' ? 'All night long' : 'Poker night'}</h1>
            <Badge variant={st.variant} className={ev.status === 'running' ? 'anim-pulse-ring' : ''}>
              {st.label}
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            {participants.map((p) => p.name).join(' · ')}
            {ev.gamesCompleted > 0 && ` · ${fmt.count(ev.gamesCompleted)} game${ev.gamesCompleted === 1 ? '' : 's'} finished`}
          </p>
          {source && (
            <p className="text-sm text-muted-foreground mt-1">
              Continues the notes from the{' '}
              <Link to={`/eval/${source.id}`} className="underline underline-offset-2 text-foreground">
                {source.label}
              </Link>{' '}
              table
              {notes.data && (() => {
                const n = participants.reduce((sum, p) => sum + carriedIds(notes.data, p.id).size, 0);
                return n > 0 ? ` · ${fmt.count(n)} note${n === 1 ? '' : 's'} carried over` : '';
              })()}
            </p>
          )}
          {ev.error && <p className="text-sm text-destructive mt-1">{ev.error}</p>}
          {rematchError && (
            <p className="text-sm text-destructive mt-1" role="alert">
              {rematchError.text}
              {rematchError.runningId && (
                <>
                  {' '}
                  <Link to={`/eval/${rematchError.runningId}`} className="underline underline-offset-2 text-foreground">
                    Watch it or stop it
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {games.length > 1 && (
            <Select value={gameId ?? undefined} onValueChange={(v) => setPickedGame(v === ev.currentGameId ? null : v)}>
              <SelectTrigger className="w-44" aria-label="Game">
                <SelectValue placeholder="Game" />
              </SelectTrigger>
              <SelectContent>
                {games.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    Game {g.gameNo}
                    {g.status === 'running' ? ' · live' : g.status === 'incomplete' ? ' · incomplete' : ''}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {active && ev.status !== 'paused' && (
            <Button variant="secondary" disabled={busy} onClick={() => void control('pause')}>
              <Pause className="size-4" /> Pause
            </Button>
          )}
          {ev.status === 'paused' && (
            <Button variant="secondary" disabled={busy} onClick={() => void control('resume')}>
              <Play className="size-4" /> Resume
            </Button>
          )}
          {active && (
            <Button variant="destructive" disabled={busy} onClick={() => void control('stop')}>
              <Square className="size-4" /> Stop
            </Button>
          )}
          {!active && ev.status !== 'stopping' && playAgainButton}
        </div>
      </header>

      <div className="grid gap-6 items-start">
        <section aria-label="Poker table" className="space-y-4 min-w-0">
          {table ? (
            <div className="mx-auto w-full lg:max-w-[calc((100vh_-_14rem)_*_1.6)]">
              <PokerTable table={table} thoughts={thoughts} selectedId={selectedId} onSelect={selectSeat} />
            </div>
          ) : gameId ? (
            <Skeleton className="w-full aspect-[16/10] rounded-[50%]" />
          ) : (
            <Empty className="glass rounded-3xl py-24">
              <EmptyHeader>
                <EmptyTitle>Shuffling up</EmptyTitle>
                <EmptyDescription>The first game starts in a moment.</EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
          {table?.ended && (
            <div className="glass rounded-2xl px-4 py-3 text-sm anim-pop flex flex-wrap items-center gap-x-1 gap-y-2">
              <span className="font-semibold gold-text">
                Game {table.gameNo} {table.ended.incompleteReason ? 'ended early' : 'finished'}
              </span>
              {table.ended.winnerIds.length > 0 && <> · Winner: {table.ended.winnerIds.map((w) => names.get(w) ?? w).join(', ')}</>}
              {table.ended.incompleteReason && <span className="text-muted-foreground"> · {table.ended.incompleteReason}</span>}
            </div>
          )}
          {table?.ended && (
            <GameSummaries
              events={events}
              participants={participants}
              stacks={Object.fromEntries(table.seats.map((s) => [s.id, s.stack]))}
              waiting={games.find((g) => g.id === gameId)?.status === 'running'}
              onPick={selectSeat}
            />
          )}
        </section>

        {panelOpen ? (
          <aside
            id="player-panel"
            aria-label="Player panel"
            className="glass rounded-2xl p-4 relative overflow-auto lg:pt-0 lg:fixed lg:z-40 lg:right-0 lg:top-[var(--header-h)] lg:bottom-0 lg:w-[var(--panel-w)] lg:rounded-none lg:rounded-tl-2xl lg:border-y-0 lg:border-r-0 lg:p-5 lg:shadow-2xl anim-slide-in"
          >
            <div>
              <MindPanel
                evaluationId={ev.id}
                events={events}
                player={player}
                canAsk={d.canAsk}
                notesCount={player ? (notes.data?.memories ?? []).filter((m) => m.participantId === player.id).length : 0}
                notes={
                  player && (
                    <PlayerNotes
                      key={player.id}
                      participantId={player.id}
                      isHouse={player.kind === 'baseline'}
                      memoryEnabled={ev.config.memoryEnabled}
                      data={notes.data}
                      loading={notes.loading}
                      source={source}
                    />
                  )
                }
                action={
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    aria-label="Hide player panel"
                    aria-expanded="true"
                    aria-controls="player-panel"
                    title="Hide player panel"
                    onClick={() => setPanelOpen(false)}
                  >
                    <PanelRightClose className="size-4" />
                  </Button>
                }
              />
            </div>
          </aside>
        ) : (
          <button
            type="button"
            onClick={() => setPanelOpen(true)}
            aria-expanded="false"
            title="Show player panel"
            aria-label={`Show player panel${player ? ` for ${player.name}` : ''}`}
            className="glass rounded-2xl w-full flex items-center gap-3 px-4 py-3 text-sm text-muted-foreground hover:text-foreground transition-colors lg:fixed lg:z-40 lg:right-0 lg:top-1/2 lg:-translate-y-1/2 lg:w-11 lg:flex-col lg:px-0 lg:py-4 lg:rounded-none lg:rounded-l-2xl lg:border-r-0"
          >
            <PanelRightOpen className="size-4 shrink-0" />
            {player && <span className="size-2.5 rounded-full shrink-0" style={{ background: seatColor(player.color) }} />}
            {player && <span className="lg:[writing-mode:vertical-rl] whitespace-nowrap font-medium">{player.name}</span>}
          </button>
        )}
      </div>
    </div>
  );
}
