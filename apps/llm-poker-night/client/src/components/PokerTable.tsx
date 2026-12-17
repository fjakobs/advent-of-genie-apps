import { useState } from 'react';
import type { SeatState, TableState } from '@/lib/gameState';
import { fmt } from '@/lib/format';
import { PlayingCard } from './PlayingCard';
import { ChipStack } from './ChipStack';

/** Seat anchor points around the oval (percent of the table box), seat 0 at the bottom. */
function seatPosition(index: number, count: number, rx = 44, ry = 37) {
  const angle = Math.PI / 2 + (index / count) * Math.PI * 2;
  return { left: 50 + Math.cos(angle) * rx, top: 50 + Math.sin(angle) * ry };
}

export function seatColor(color: number) {
  return `var(--seat-${Math.min(Math.max(color, 1), 5)})`;
}

function Seat({
  s,
  isButton,
  acting,
  thought,
  selected,
  onSelect,
  winner,
  winCards,
}: {
  s: SeatState;
  isButton: boolean;
  acting: boolean;
  thought: string | undefined;
  selected: boolean;
  onSelect: () => void;
  winner: boolean;
  /** The winning five cards when the hand went to showdown, else null. */
  winCards: Set<string> | null;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="relative flex flex-col items-center gap-1 w-[120px] sm:w-[150px] md:w-[170px]">
      {thought && !s.folded && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          aria-label={`${s.name} is thinking: ${thought}`}
          className={`speech-bubble group absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-[220px] md:w-[250px] text-left anim-pop glass rounded-xl px-3 py-2 text-xs leading-snug text-foreground shadow-lg cursor-pointer hover:z-40 focus-visible:z-40 ${expanded ? 'z-40' : 'z-20'}`}
        >
          <span className={`block ${expanded ? '' : 'line-clamp-5 group-hover:line-clamp-none group-focus-visible:line-clamp-none'}`}>{thought}</span>
        </button>
      )}
      <div className="flex items-end gap-1 -mb-3 relative z-0">
        {!s.out && <ChipStack amount={s.stack} size={18} className="mr-1.5 mb-3" />}
        {s.hole.length ? s.hole.map((c) => <PlayingCard key={c} card={c} size="md" dim={s.folded} highlight={winner && !!winCards?.has(c)} muted={!!winCards && !s.folded && !(winner && winCards.has(c))} />) : !s.out && [0, 1].map((i) => <PlayingCard key={i} card={null} size="md" />)}
      </div>
      <button
        type="button"
        onClick={onSelect}
        aria-pressed={selected}
        aria-label={`Look into ${s.name}'s head`}
        className={`relative z-10 w-full rounded-xl px-3 py-2 text-left bg-card/95 border-2 transition-all cursor-pointer hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          selected ? 'shadow-xl' : 'border-transparent'
        } ${acting ? 'seat-active' : ''} ${s.out ? 'opacity-40' : ''}`}
        style={{ borderColor: selected ? seatColor(s.color) : undefined }}
      >
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full shrink-0" style={{ background: seatColor(s.color) }} />
          <span className="font-semibold text-sm truncate">{s.name}</span>
          {isButton && (
            <span className="ml-auto shrink-0 size-5 rounded-full text-xs font-bold grid place-items-center" style={{ background: 'var(--color-ivory)', color: 'var(--color-navy)' }} title="Dealer button">
              D
            </span>
          )}
        </div>
        <div className="flex items-center justify-between mt-0.5 text-xs">
          <span className="font-mono tabular text-accent">{fmt.chips(s.stack)}</span>
          <span className="text-muted-foreground truncate ml-2">
            {acting ? (
              <span className="inline-flex gap-0.5" aria-label="Thinking">
                <span className="think-dot">•</span>
                <span className="think-dot" style={{ animationDelay: '0.15s' }}>
                  •
                </span>
                <span className="think-dot" style={{ animationDelay: '0.3s' }}>
                  •
                </span>
              </span>
            ) : s.out ? (
              'Out'
            ) : s.folded ? (
              'Folded'
            ) : winner ? (
              <span className="text-accent font-semibold">Wins {fmt.chips(s.won)}</span>
            ) : (
              (s.handName ?? s.lastAction ?? '')
            )}
          </span>
        </div>
      </button>
    </div>
  );
}

export function PokerTable({
  table,
  thoughts,
  selectedId,
  onSelect,
}: {
  table: TableState;
  thoughts: Map<string, string>;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  // The pot total includes bets still in front of players; only the collected part is drawn in the middle.
  const collected = table.pot - table.seats.reduce((sum, s) => sum + Math.max(0, s.bet), 0);
  const winners = new Set(table.seats.filter((s) => s.won > 0).map((s) => s.id));
  // At showdown, the five cards that won (all winners' cards on a split pot).
  const shownWinners = table.seats.filter((s) => s.won > 0 && s.best.length > 0);
  const winCards = shownWinners.length > 0 ? new Set(shownWinners.flatMap((s) => s.best)) : null;
  const winLine =
    shownWinners.length === 1
      ? `${shownWinners[0]?.name ?? ''} wins with ${(shownWinners[0]?.handName ?? '').toLowerCase()}`
      : shownWinners.length > 1
        ? `Split pot · ${(shownWinners[0]?.handName ?? '').toLowerCase()}`
        : null;
  // Pot slides that finished; the rest keep playing even after the next hand has started.
  const [landed, setLanded] = useState<Set<string>>(() => new Set());
  return (
    <div className="relative w-full aspect-[16/10] mt-6 mb-16">
      {/* AI-generated photo of the table (client/public/art/table.webp), cut out from its background.
          Its felt spans x 11.8–88.2% and y 32.7–67.3% of this box, centred on 50% / 50%. */}
      <div className="table-floor-shadow" aria-hidden />
      <img src="/art/table.webp" alt="" aria-hidden draggable={false} className="table-photo" />
      <div className="absolute inset-x-[12%] inset-y-[30%] flex flex-col items-center justify-center gap-2.5 pointer-events-none">
        <div className="text-xs uppercase tracking-[0.2em] text-ivory/80 text-shadow-soft">
          Hand {table.handNo || '—'} of {table.handsPerGame} · {table.street}
        </div>
        <div className="flex gap-1.5 min-h-20 board-cards" aria-label="Board">
          {table.board.map((c) => (
            <PlayingCard key={c} card={c} size="lg" highlight={!!winCards?.has(c)} muted={!!winCards && !winCards.has(c)} />
          ))}
          {Array.from({ length: 5 - table.board.length }, (_, i) => (
            <div key={i} className="w-14 h-20 rounded-md border border-dashed border-ivory/25" />
          ))}
        </div>
        <div className="flex items-end gap-2 min-h-12">
          {collected > 0 && <ChipStack key={collected} amount={collected} size={26} className="anim-chip chip-shadow" />}
          {winLine ? (
            <div key={winLine} className="anim-pop win-caption rounded-full px-4 py-1.5 text-sm font-semibold" role="status">
              {winLine}
            </div>
          ) : (
            table.pot > 0 && <div className="font-mono tabular text-sm rounded-full px-3 py-1 bg-background/70">Pot {fmt.chips(table.pot)}</div>
          )}
        </div>
      </div>
      {/* Each pot won this hand slides from the middle of the felt to its winner, one after another. */}
      {table.awards.map((a) => {
        // Only this hand's pots, plus the previous hand's if the next one began before they landed.
        if (landed.has(a.key) || a.handNo < table.handNo - 1) return null;
        const idx = table.seats.findIndex((s) => s.id === a.participantId);
        if (idx < 0) return null;
        const pos = seatPosition(idx, table.seats.length, 40, 27);
        return (
          <div
            key={a.key}
            className="pot-fly absolute z-[6] chip-shadow"
            style={{ left: `${pos.left}%`, top: `${pos.top}%`, animationDelay: `${a.order * 380}ms` }}
            onAnimationEnd={() => setLanded((prev) => new Set(prev).add(a.key))}
            aria-hidden
          >
            <ChipStack amount={a.amount} size={26} />
          </div>
        );
      })}
      {table.seats.map((s, i) => {
        if (s.bet <= 0 || s.out) return null;
        const pos = seatPosition(i, table.seats.length, 29, 12.5);
        return (
          <div
            key={`bet-${s.id}-${table.handNo}-${table.street}`}
            className="absolute -translate-x-1/2 -translate-y-1/2 z-[5] flex flex-col items-center gap-0.5 anim-chip"
            style={{ left: `${pos.left}%`, top: `${pos.top}%` }}
          >
            <ChipStack amount={s.bet} size={20} className="chip-shadow" />
            <span className="text-xs font-mono tabular rounded-full px-1.5 bg-background/70">{fmt.chips(s.bet)}</span>
          </div>
        );
      })}
      {table.seats.map((s, i) => {
        const raw = seatPosition(i, table.seats.length, 45, 30);
        const pos = { left: Math.min(88, Math.max(12, raw.left)), top: raw.top };
        return (
          <div key={s.id} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${pos.left}%`, top: `${pos.top}%` }}>
            <Seat
              s={s}
              isButton={s.seat === table.buttonSeat}
              acting={table.toAct === s.id}
              thought={thoughts.get(s.id)}
              selected={selectedId === s.id}
              onSelect={() => onSelect(s.id)}
              winner={winners.has(s.id)}
              winCards={winCards}
            />
          </div>
        );
      })}
    </div>
  );
}
