import { Badge, Skeleton } from '@databricks/appkit-ui/react';
import { Crown } from 'lucide-react';
import type { GameEvent, Participant, StoredEvent } from '../../../shared/types/poker';
import { fmt } from '@/lib/format';
import { seatColor } from './PokerTable';

type Summary = Extract<GameEvent, { type: 'game_summary' }>;

/** Each AI player's end-of-game take, in seat order. */
export function summariesOf(events: StoredEvent[]): Summary[] {
  const out: Summary[] = [];
  for (const { event: e } of events) if (e.type === 'game_summary') out.push(e);
  return out;
}

export function GameSummaries({
  events,
  participants,
  stacks,
  waiting,
  onPick,
}: {
  events: StoredEvent[];
  participants: Participant[];
  /** Final chips by participant id. */
  stacks: Record<string, number>;
  /** True while the players are still writing (the game has ended but its after-game phase is running). */
  waiting: boolean;
  onPick: (participantId: string) => void;
}) {
  const summaries = summariesOf(events);
  const byId = new Map(summaries.map((s) => [s.participantId, s]));
  const players = participants.filter((p) => p.kind === 'llm' && (byId.has(p.id) || waiting));
  if (!players.length) return null;
  const name = (id: string | null) => participants.find((p) => p.id === id)?.name ?? null;

  // Votes for strongest player, most first.
  const votes = new Map<string, number>();
  for (const s of summaries) if (s.strongestId) votes.set(s.strongestId, (votes.get(s.strongestId) ?? 0) + 1);
  const tally = [...votes].sort((a, b) => b[1] - a[1]);
  const top = tally[0];
  const voters = summaries.filter((s) => s.strongestId).length;

  return (
    <section aria-labelledby="table-talk" className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="table-talk" className="text-lg font-bold">
          Table talk
        </h2>
        <p className="text-sm text-muted-foreground">
          {top
            ? `${name(top[0]) ?? top[0]} is rated strongest by ${fmt.count(top[1])} of ${fmt.count(voters)} player${voters === 1 ? '' : 's'}.`
            : waiting
              ? 'The players are writing up their game.'
              : 'How each player saw the game.'}
        </p>
      </div>
      <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
        {players.map((p) => {
          const s = byId.get(p.id);
          const pick = s?.strongestId ?? null;
          return (
            <li key={p.id} className="glass rounded-2xl p-4 space-y-2.5 min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="size-2.5 rounded-full shrink-0" style={{ background: seatColor(p.color) }} />
                <button type="button" onClick={() => onPick(p.id)} className="font-semibold truncate hover:underline underline-offset-2 cursor-pointer text-left">
                  {p.name}
                </button>
                <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs tabular text-muted-foreground">
                  <span className="inline-flex size-4 items-center justify-center">
                    {top && votes.get(p.id) === top[1] && <Crown className="size-4 text-[var(--color-gold)]" aria-label="Rated strongest" />}
                  </span>
                  {fmt.chips(stacks[p.id] ?? 0)} chips
                </span>
              </div>
              {!s ? (
                <div className="space-y-1.5" aria-label={`${p.name} is writing`}>
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-3.5 w-11/12" />
                  <Skeleton className="h-3.5 w-4/5" />
                </div>
              ) : s.strategy?.length || s.reads?.length ? (
                <div className="space-y-3 text-sm">
                  {!!s.strategy?.length && (
                    <div className="space-y-1">
                      <h3 className="text-xs font-semibold text-muted-foreground">Strategy</h3>
                      <ul className="list-disc space-y-1 pl-4 marker:text-muted-foreground">
                        {s.strategy.map((t, i) => (
                          <li key={i} className="leading-snug break-words">
                            {t}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {!!s.reads?.length && (
                    <div className="space-y-1">
                      <h3 className="text-xs font-semibold text-muted-foreground">Reads on the table</h3>
                      <ul className="space-y-1.5">
                        {s.reads.map((r, i) => {
                          const who = participants.find((x) => x.id === r.participantId);
                          return (
                            <li key={i} className="flex gap-2 leading-snug break-words">
                              <span className="mt-1.5 size-2 rounded-full shrink-0" style={{ background: who ? seatColor(who.color) : 'var(--muted-foreground)' }} aria-hidden />
                              <span className="min-w-0">
                                {who && <span className="font-semibold">{who.name}: </span>}
                                {r.text}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>
              ) : s.summary ? (
                <p className="text-sm leading-relaxed break-words">{s.summary}</p>
              ) : (
                <p className="text-sm text-muted-foreground">{s.error ?? 'No summary.'}</p>
              )}
              {s && pick && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <Crown className="size-3.5 text-[var(--color-gold)]" aria-hidden />
                  Strongest:
                  <Badge variant="outline" className="text-xs px-1.5 py-0">
                    {pick === p.id ? `${name(pick) ?? pick} (itself)` : (name(pick) ?? pick)}
                  </Badge>
                  {s.strongestWhy && <span className="basis-full pl-5 text-foreground/80 leading-snug break-words">{s.strongestWhy}</span>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
