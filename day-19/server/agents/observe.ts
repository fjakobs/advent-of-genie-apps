import type { StoredEvent } from '../../shared/types/poker';

/** Plain-language rendering of events an agent is allowed to see. Uses display names, never internal ids. */
export function narrate(events: StoredEvent[], names: Map<string, string>, me: string): string[] {
  const n = (id: string) => (id === me ? `You (${names.get(id) ?? id})` : (names.get(id) ?? id));
  const lines: string[] = [];
  for (const { event: e } of events) {
    switch (e.type) {
      case 'game_start':
        lines.push(
          `Game ${e.gameNo} starts. Seats: ${e.seats.map((s) => `${s.seat + 1}. ${n(s.participantId)} (${s.stack})`).join(', ')}. Blinds ${e.smallBlind}/${e.bigBlind}. Up to ${e.handsPerGame} hands.`,
        );
        break;
      case 'hand_start':
        lines.push(`--- Hand ${e.handNo} --- Dealer: seat ${e.buttonSeat + 1}.`);
        break;
      case 'hole_cards':
        lines.push(`Your hole cards: ${e.cards.join(' ')}`);
        break;
      case 'blind':
        lines.push(`${n(e.participantId)} posts the ${e.blind} blind ${e.amount}${e.allIn ? ' (all-in)' : ''}.`);
        break;
      case 'action': {
        const verb =
          e.action === 'fold'
            ? 'folds'
            : e.action === 'check'
              ? 'checks'
              : e.action === 'call'
                ? `calls ${e.chipsAdded}`
                : e.action === 'bet'
                  ? `bets ${e.roundTotal}`
                  : e.action === 'raise'
                    ? `raises to ${e.roundTotal}`
                    : `goes all-in for ${e.roundTotal}`;
        lines.push(`${n(e.participantId)} ${verb}${e.allIn && e.action !== 'all_in' ? ' (all-in)' : ''}. Pot ${e.potAfter}.`);
        break;
      }
      case 'street':
        lines.push(`${e.street.toUpperCase()}: ${e.newCards.join(' ')} → board ${e.board.join(' ')}. Pot ${e.pot}.`);
        break;
      case 'uncalled_return':
        lines.push(`${e.amount} uncalled chips return to ${n(e.participantId)}.`);
        break;
      case 'showdown':
        for (const r of e.reveals) lines.push(`Showdown: ${n(r.participantId)} shows ${r.cards.join(' ')} — ${r.handName}.`);
        break;
      case 'pot_awarded':
        lines.push(
          `${e.potIndex === 0 ? 'Main pot' : `Side pot ${e.potIndex}`} (${e.amount}) → ${e.winners
            .map((w) => `${n(w.participantId)} wins ${w.amount}${w.handName ? ` with ${w.handName}` : ''}`)
            .join('; ')}${e.uncontested ? ' (uncontested)' : ''}.`,
        );
        break;
      case 'eliminated':
        lines.push(`${n(e.participantId)} is eliminated (place ${e.place}).`);
        break;
      case 'hand_end':
        lines.push(`Stacks: ${Object.entries(e.stacks).map(([id, s]) => `${n(id)} ${s}`).join(', ')}.`);
        break;
      case 'game_end':
        lines.push(
          `Game ${e.gameNo} over after ${e.handsPlayed} hands${e.incompleteReason ? ` (${e.incompleteReason})` : ''}. Final stacks: ${Object.entries(e.stacks)
            .map(([id, s]) => `${n(id)} ${s}`)
            .join(', ')}.`,
        );
        break;
      default:
        break;
    }
  }
  return lines;
}
