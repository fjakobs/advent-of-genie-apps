/** Santa's reaction bubble — mood driven by current round profit vs baseline. */
export function SantaFeedback({
  profit,
  baselineProfit,
  satisfaction,
}: {
  profit: number;
  baselineProfit: number;
  satisfaction: number;
}) {
  const beat = profit - baselineProfit;
  let face = '🎅';
  let mood: string;
  let ring = 'rgba(232,184,90,.5)';

  if (profit > 0 && satisfaction >= 65) {
    face = '🎅';
    mood = "Ho ho ho! Black ink AND happy shoppers — you're on the Nice List, kid.";
    ring = 'rgba(23,107,83,.6)';
  } else if (profit > 0) {
    face = '🎅';
    mood = 'Profitable! The elves are a touch grumpy about the skinny discounts, but the ledger looks merry.';
    ring = 'rgba(232,184,90,.6)';
  } else if (beat > 0) {
    face = '🤔';
    mood = 'Still losing coins, but less than the elves did. Pull those discounts back a little more...';
    ring = 'rgba(139,93,20,.6)';
  } else {
    face = '😰';
    mood = "Oh deer. We're selling below cost again — this is exactly how the disaster started. Ease off the discounts!";
    ring = 'rgba(179,38,30,.6)';
  }

  return (
    <div className="glass flex items-center gap-4 p-4" style={{ borderColor: ring }}>
      <div
        className="float-soft flex items-center justify-center rounded-full"
        style={{
          minWidth: 56,
          width: 56,
          height: 56,
          fontSize: 32,
          background: 'radial-gradient(circle at 50% 35%, rgba(255,54,33,.35), rgba(11,32,38,.2))',
          border: `2px solid ${ring}`,
        }}
      >
        {face}
      </div>
      <div className="min-w-0">
        <div className="eyebrow" style={{ color: 'var(--color-gold-bright)' }}>
          Santa says
        </div>
        <p className="mt-0.5 text-[15px] leading-snug" style={{ color: 'var(--stage-text)' }}>
          {mood}
        </p>
      </div>
    </div>
  );
}
