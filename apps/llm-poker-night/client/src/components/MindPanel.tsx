import type { ReactNode } from 'react';
import { useState } from 'react';
import { Badge, Button, Checkbox, Empty, EmptyDescription, EmptyHeader, EmptyTitle, Tabs, TabsContent, TabsList, TabsTrigger, Textarea } from '@databricks/appkit-ui/react';
import { AlertTriangle, BookOpen, Brain, Database, Eye, MessageCircleQuestion, NotebookPen, Send, Zap } from 'lucide-react';
import type { StoredEvent } from '../../../shared/types/poker';
import type { SeatState } from '@/lib/gameState';
import { buildMind, type MindItem, type MindTurn, type NoteInfluence } from '@/lib/gameState';
import { api } from '@/lib/api';
import { fmt } from '@/lib/format';
import { seatColor } from './PokerTable';

const STREET_NAME: Record<string, string> = { preflop: 'Pre-flop', flop: 'Flop', turn: 'Turn', river: 'River' };

function turnTitle(t: MindTurn) {
  if (t.phase === 'game_start') return 'Sitting down';
  if (t.phase === 'reflection') return 'After the game · writing memories';
  return `Hand ${t.handNo} · ${STREET_NAME[t.street ?? 'preflop']}`;
}

function Item({ item, showRaw }: { item: MindItem; showRaw: boolean }) {
  switch (item.kind) {
    case 'saw':
      if (!showRaw) return null;
      return (
        <details className="group rounded-lg bg-background/50 px-3 py-2">
          <summary className="cursor-pointer text-xs text-muted-foreground flex items-center gap-1.5">
            <Eye className="size-3.5" aria-hidden /> What it was shown
          </summary>
          <pre className="mt-2 whitespace-pre-wrap break-words text-xs leading-relaxed font-mono text-muted-foreground max-h-72 overflow-auto">{item.content}</pre>
        </details>
      );
    case 'thought':
      return (
        <div className="flex gap-2">
          <Brain className="size-4 mt-0.5 shrink-0 text-accent" aria-hidden />
          <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${item.source === 'text' ? 'text-muted-foreground' : ''}`}>{item.text}</p>
        </div>
      );
    case 'call':
      // The failure itself is shown as its own line, so call details only appear with the raw view on.
      if (!showRaw) return null;
      return (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground tabular">
          <Zap className="size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            Call {item.callNo} · {fmt.ms(item.latencyMs)} · {fmt.tokens(item.inputTokens)} in / {fmt.tokens(item.outputTokens)} out
            {item.tools.length > 0 && ` · ${item.tools.join(', ')}`}
          </span>
          {item.error && <span className="w-full text-destructive truncate" title={item.error}>{readableError(item.error)}</span>}
        </div>
      );
    case 'tool':
      return (
        <div className="flex gap-2 text-xs">
          <Database className={`size-3.5 mt-0.5 shrink-0 ${item.ok ? 'text-muted-foreground' : 'text-destructive'}`} aria-hidden />
          <div className="min-w-0">
            <span className="font-mono">{item.tool}</span>
            {showRaw && <span className="text-muted-foreground break-all"> {item.args}</span>}
            {(!item.ok || showRaw) && <div className={`break-words ${item.ok ? 'text-muted-foreground' : 'text-destructive'}`}>{item.result.slice(0, 400)}</div>}
          </div>
        </div>
      );
    case 'memory':
      return (
        <div className="flex gap-2 text-xs">
          <Database className="size-3.5 mt-0.5 shrink-0 text-accent" aria-hidden />
          <span>
            <span className="font-semibold capitalize">{item.op}</span> memory
            {item.header ? <span className="text-muted-foreground"> “{item.header}”</span> : null}
            {!item.ok && <span className="text-destructive"> (failed)</span>}
          </span>
        </div>
      );
    case 'acted':
      return (
        <div className="flex items-center gap-2">
          <Badge variant={item.fallback ? 'destructive' : 'secondary'} className="font-mono">
            {item.label}
          </Badge>
          {item.fallback && <span className="text-xs text-muted-foreground">Auto-played: {item.fallback}</span>}
        </div>
      );
    case 'problem':
      return (
        <div className="flex gap-2 text-xs text-destructive">
          <AlertTriangle className="size-3.5 mt-0.5 shrink-0" aria-hidden />
          <span className="break-words line-clamp-2" title={item.detail}>
            <span className="font-semibold capitalize">{item.failure.replace('_', ' ')}:</span> {readableError(item.detail)}
          </span>
        </div>
      );
    default:
      return null;
  }
}

/** The notes that shaped one move, with how we know: observed re-read vs. the player's own claim. */
function Influences({ notes }: { notes: NoteInfluence[] }) {
  return (
    <div className="rounded-lg border-l-2 border-[var(--color-gold)] bg-[color-mix(in_oklab,var(--color-gold)_10%,transparent)] px-3 py-2 space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--color-gold)]">
        <BookOpen className="size-3.5" aria-hidden />
        Notes behind this move
      </div>
      <ul className="space-y-1">
        {notes.map((n) => (
          <li key={n.id} className="text-xs leading-snug">
            <span className="break-words">“{n.header}”</span>
            <span className="ml-1.5 inline-flex gap-1 align-middle">
              {n.read && (
                <Badge variant="outline" className="text-xs px-1.5 py-0" title="It opened this note during the turn">
                  re-read
                </Badge>
              )}
              {n.cited && (
                <Badge variant="outline" className="text-xs px-1.5 py-0" title="It named this note as a reason for the move">
                  cited
                </Badge>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Thoughts({ turns, isHouse }: { turns: MindTurn[]; isHouse: boolean }) {
  const [showRaw, setShowRaw] = useState(false);
  const ordered = turns.slice().reverse();
  if (!turns.length)
    return (
      <Empty className="py-10">
        <EmptyHeader>
          <EmptyTitle>No thoughts yet</EmptyTitle>
          <EmptyDescription>Reasoning appears here once this player acts.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <div className="space-y-3">
      {!isHouse && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
          <Checkbox checked={showRaw} onCheckedChange={(v) => setShowRaw(v === true)} />
          Show prompts and model calls
        </label>
      )}
      <ol className="space-y-3">
        {ordered.map((t, i) => (
          <li
            key={t.key}
            className={`rounded-xl border p-3 space-y-2 ${t.influences.length ? 'border-[color-mix(in_oklab,var(--color-gold)_45%,transparent)]' : 'border-border'} ${i === 0 ? 'anim-fade-up bg-secondary/40' : ''}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs font-semibold text-muted-foreground">{turnTitle(t)}</h4>
              {t.elapsedMs !== null && (
                <span className="text-xs tabular text-muted-foreground">
                  {fmt.ms(t.elapsedMs)}
                  {t.calls > 0 && ` · ${t.calls} call${t.calls === 1 ? '' : 's'}`}
                </span>
              )}
            </div>
            {t.items.map((item) => (
              <Item key={item.seq} item={item} showRaw={showRaw} />
            ))}
            {t.influences.length > 0 && <Influences notes={t.influences} />}
          </li>
        ))}
      </ol>
    </div>
  );
}

const SUGGESTIONS = ['Why did you make your last move?', 'What is your read on each opponent?', 'How strong do you think your hand is right now?', 'What do you remember from earlier games?'];

interface Exchange {
  key: string;
  question: string;
  answer: string | null;
  error: string | null;
  latencyMs: number | null;
}

function Ask({ evaluationId, player, history, canAsk }: { evaluationId: string; player: SeatState; history: Exchange[]; canAsk: boolean }) {
  const [draft, setDraft] = useState('');
  const [local, setLocal] = useState<Exchange[]>([]);
  const [pending, setPending] = useState<string | null>(null);
  const isHouse = player.kind === 'baseline';

  const seen = new Set(local.map((l) => `${l.question}|${l.latencyMs}`));
  const all = [...history.filter((h) => !seen.has(`${h.question}|${h.latencyMs}`)), ...local];

  const send = async (q: string) => {
    const question = q.trim();
    if (!question || pending) return;
    setPending(question);
    setDraft('');
    const entry: Exchange = await api.ask(evaluationId, player.id, question).then(
      (r) => ({ key: `l-${Date.now()}`, question, answer: r.answer, error: r.error, latencyMs: r.latencyMs }),
      (err: unknown) => ({ key: `l-${Date.now()}`, question, answer: null, error: err instanceof Error ? err.message : 'Could not reach the player', latencyMs: null }),
    );
    setLocal((l) => [...l, entry]);
    setPending(null);
  };

  if (isHouse)
    return (
      <Empty className="py-10">
        <EmptyHeader>
          <EmptyTitle>The house player doesn’t talk</EmptyTitle>
          <EmptyDescription>It follows fixed rules, which you can read under Thoughts. Pick an AI player to ask questions.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {player.name} answers with what it knows, including its own cards. Private: the other players never see it.
      </p>
      {all.length === 0 && !pending && (
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              disabled={!canAsk}
              onClick={() => void send(s)}
              className="text-xs rounded-full border border-border px-3 py-1.5 hover:bg-secondary disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              {s}
            </button>
          ))}
        </div>
      )}
      <ol className="space-y-3" aria-live="polite">
        {all.map((x) => (
          <li key={x.key} className="space-y-1.5">
            <div className="ml-8 rounded-xl rounded-br-sm bg-secondary px-3 py-2 text-sm">{x.question}</div>
            <div className="mr-4 rounded-xl rounded-bl-sm border border-border border-l-4 px-3 py-2 text-sm" style={{ borderLeftColor: seatColor(player.color) }}>
              {x.answer ? <p className="whitespace-pre-wrap break-words leading-relaxed">{x.answer.replace(/\*\*/g, '')}</p> : <p className="text-destructive">{x.error ?? 'No answer.'}</p>}
              {x.latencyMs !== null && <div className="mt-1 text-xs tabular text-muted-foreground">{fmt.ms(x.latencyMs)}</div>}
            </div>
          </li>
        ))}
        {pending && (
          <li className="space-y-1.5">
            <div className="ml-8 rounded-xl rounded-br-sm bg-secondary px-3 py-2 text-sm">{pending}</div>
            <div className="mr-4 rounded-xl border border-border px-3 py-2 text-sm text-muted-foreground">
              {player.name} is thinking <span className="think-dot">•</span>
              <span className="think-dot" style={{ animationDelay: '0.15s' }}>
                •
              </span>
              <span className="think-dot" style={{ animationDelay: '0.3s' }}>
                •
              </span>
            </div>
          </li>
        )}
      </ol>
      <form
        className="flex gap-2 items-end"
        onSubmit={(e) => {
          e.preventDefault();
          void send(draft);
        }}
      >
        <Textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value.slice(0, 500))}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void send(draft);
            }
          }}
          placeholder={canAsk ? `Ask ${player.name} anything…` : 'Questions open once this player has sat down'}
          aria-label={`Question for ${player.name}`}
          disabled={!canAsk || pending !== null}
          rows={2}
          className="min-h-0 resize-none"
        />
        <Button type="submit" size="icon" disabled={!canAsk || pending !== null || !draft.trim()} aria-label="Send question">
          <Send className="size-4" />
        </Button>
      </form>
    </div>
  );
}

/** Model errors arrive as nested JSON; show the innermost human message (full text stays in the tooltip). */
function readableError(detail: string): string {
  const found = [...detail.replace(/\\+"/g, '"').matchAll(/"message"\s*:\s*"([^"]{8,})/g)].map((m) => m[1] ?? '');
  const msg = found.at(-1)?.replace(/\\n/g, ' ').trim();
  return msg || detail;
}

export function MindPanel({
  evaluationId,
  events,
  player,
  canAsk,
  action,
  notes,
  notesCount,
}: {
  evaluationId: string;
  events: StoredEvent[];
  player: SeatState | null;
  canAsk: boolean;
  /** Shown at the right of the header (the hide-panel button). */
  action?: ReactNode;
  /** The player's notebook (Notes tab). */
  notes?: ReactNode;
  /** Notes it holds, shown on the tab. */
  notesCount?: number;
}) {
  const mind = player ? buildMind(events, player.id) : null;
  const [tab, setTab] = useState('thoughts');
  if (!player || !mind)
    return (
      <>
        {action && <div className="flex justify-end">{action}</div>}
      <Empty className="py-16">
        <EmptyHeader>
          <EmptyTitle>Pick a player</EmptyTitle>
          <EmptyDescription>Click any seat at the table to look into that player’s head.</EmptyDescription>
        </EmptyHeader>
      </Empty>
      </>
    );
  const history: Exchange[] = mind.questions.map((q) => ({ key: `e-${q.seq}`, question: q.question, answer: q.answer, error: q.error, latencyMs: q.latencyMs }));
  return (
    <Tabs value={tab} onValueChange={setTab}>
      {/* Stays pinned while the thoughts scroll underneath. */}
      <div className="panel-header sticky top-0 z-10 -mx-4 -mt-4 px-4 pt-4 pb-3 lg:-mx-5 lg:mt-0 lg:px-5 lg:pt-5 space-y-3">
        <div className="flex items-center gap-3">
          <span className="size-3 rounded-full shrink-0" style={{ background: seatColor(player.color) }} />
          <div className="min-w-0 flex-1">
            <h3 className="font-bold leading-tight truncate">{player.name}</h3>
            <p className="text-xs text-muted-foreground truncate" title={player.kind === 'baseline' ? undefined : player.model}>{player.kind === 'baseline' ? 'House player · fixed rules' : 'AI player'}</p>
          </div>
          {action}
        </div>
        <TabsList className="w-full">
          <TabsTrigger value="thoughts" className="flex-1 gap-1.5">
            <Brain className="size-4" aria-hidden /> Thoughts
          </TabsTrigger>
          <TabsTrigger value="ask" className="flex-1 gap-1.5">
            <MessageCircleQuestion className="size-4" aria-hidden /> Ask
            {history.length > 0 && <span className="font-mono text-xs text-muted-foreground">{history.length}</span>}
          </TabsTrigger>
          {notes && (
            <TabsTrigger value="notes" className="flex-1 gap-1.5" aria-label={notesCount ? `Notes, ${notesCount}` : 'Notes'}>
              <NotebookPen className="size-4" aria-hidden /> Notes
              {notesCount ? <span className="font-mono text-xs text-muted-foreground">{notesCount}</span> : null}
            </TabsTrigger>
          )}
        </TabsList>
      </div>
        <TabsContent value="thoughts" className="mt-3">
          <Thoughts turns={mind.turns} isHouse={player.kind === 'baseline'} />
        </TabsContent>
        <TabsContent value="ask" className="mt-3">
          <Ask key={player.id} evaluationId={evaluationId} player={player} history={history} canAsk={canAsk} />
        </TabsContent>
        {notes && (
          <TabsContent value="notes" className="mt-3">
            {notes}
          </TabsContent>
        )}
    </Tabs>
  );
}
