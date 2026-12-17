const SUIT: Record<string, { glyph: string; red: boolean; name: string }> = {
  s: { glyph: '♠', red: false, name: 'spades' },
  h: { glyph: '♥', red: true, name: 'hearts' },
  d: { glyph: '♦', red: true, name: 'diamonds' },
  c: { glyph: '♣', red: false, name: 'clubs' },
};
const RANK_NAME: Record<string, string> = { T: '10', J: 'J', Q: 'Q', K: 'K', A: 'A' };

export function cardLabel(card: string) {
  const s = SUIT[card.slice(1)];
  return `${RANK_NAME[card[0] ?? ''] ?? card[0]} of ${s?.name ?? ''}`;
}

/** A card face drawn in CSS; `card` null draws the back. */
/**
 * `highlight` marks a card in the winning five at showdown (gold glow, lifted);
 * `muted` marks a revealed card that didn't count.
 */
export function PlayingCard({
  card,
  size = 'md',
  dim = false,
  highlight = false,
  muted = false,
}: {
  card: string | null;
  size?: 'sm' | 'md' | 'lg';
  dim?: boolean;
  highlight?: boolean;
  muted?: boolean;
}) {
  const dims = size === 'sm' ? 'w-8 h-11 text-xs' : size === 'lg' ? 'w-14 h-20 text-lg' : 'w-10 h-14 text-sm';
  if (!card) return <div aria-label="Face-down card" className={`card-back rounded-md shadow-md ${dims}`} />;
  const suit = SUIT[card.slice(1)] ?? { glyph: '?', red: false, name: '' };
  const rank = RANK_NAME[card[0] ?? ''] ?? card[0];
  return (
    <div
      role="img"
      aria-label={highlight ? `${cardLabel(card)}, part of the winning hand` : cardLabel(card)}
      className={`card-face anim-flip rounded-md shadow-md flex flex-col items-center justify-center font-bold leading-none ${dims} ${
        suit.red ? 'text-card-red' : 'text-card-black'
      } ${dim ? 'opacity-40' : ''} ${highlight ? 'card-win' : muted ? 'card-muted' : ''}`}
    >
      <span>{rank}</span>
      <span className="text-[1.15em]">{suit.glyph}</span>
    </div>
  );
}
