import { PlayCircle, Database, TrendingDown, Snowflake } from 'lucide-react';
import { ROUND_EVENTS, ROUND_ORDER } from '../game/config';
import { count, money } from '../game/format';

export function IntroScreen({
  historicalNetProfit,
  historicalRevenue,
  historicalUnits,
  onStart,
}: {
  historicalNetProfit: number;
  historicalRevenue: number;
  historicalUnits: number;
  onStart: () => void;
}) {
  return (
    <div className="mx-auto w-full" style={{ maxWidth: 1100 }}>
      {/* Hero */}
      <div className="rise-in text-center">
        <div className="eyebrow inline-flex items-center gap-2" style={{ color: 'var(--color-gold-bright)' }}>
          <Snowflake className="h-4 w-4" aria-hidden />
          North Pole Gift Shop · Pricing Command
        </div>
        <h1
          className="mx-auto mt-3 max-w-[22ch] pb-1 text-[38px] font-extrabold leading-[1.08] sm:text-[54px]"
          style={{ color: 'var(--stage-text)', letterSpacing: '-0.035em' }}
        >
          The Holiday <span className="shimmer-gold">Discount&nbsp;Disaster</span>
        </h1>
        <p className="mx-auto mt-6 max-w-[56ch] text-[17px] leading-relaxed" style={{ color: 'var(--stage-text-muted)' }}>
          Santa&rsquo;s elves got a little too generous with the holiday markdowns. The shop is moving
          millions of gifts — and losing a fortune on every single one. You&rsquo;re the new pricing
          manager. Rescue profitability before Christmas without turning every shopper into a Grinch.
        </p>
      </div>

      {/* The damage, from real data */}
      <div className="rise-in mt-8 grid gap-4 sm:grid-cols-3">
        <DamageTile
          icon={<TrendingDown className="h-5 w-5" />}
          label="On the books this December"
          value={money(historicalNetProfit)}
          note="net profit — deep in the red"
          danger
        />
        <DamageTile
          icon={<Database className="h-5 w-5" />}
          label="Holiday revenue"
          value={money(historicalRevenue)}
          note="selling below cost all season"
        />
        <DamageTile
          icon={<Snowflake className="h-5 w-5" />}
          label="Gifts sold"
          value={count(historicalUnits)}
          note="units across 10 categories"
        />
      </div>

      {/* Briefing + rounds */}
      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1.1fr]">
        <div className="glass glass-xl p-6">
          <div className="eyebrow" style={{ color: 'var(--color-gold-bright)' }}>
            Your mission
          </div>
          <ol className="mt-3 space-y-3 text-[15px]" style={{ color: 'var(--stage-text)' }}>
            <li className="flex gap-3">
              <Step n={1} />
              <span>Adjust the discount on each product category with the sliders.</span>
            </li>
            <li className="flex gap-3">
              <Step n={2} />
              <span>Watch simulated sales, revenue, profit &amp; margin react instantly — compared to what the elves actually did.</span>
            </li>
            <li className="flex gap-3">
              <Step n={3} />
              <span>Survive three rounds of holiday chaos and <strong style={{ color: 'var(--color-gold-bright)' }}>maximize total profit</strong> while keeping shoppers happy.</span>
            </li>
          </ol>
          <p className="mt-4 text-[12px] leading-snug" style={{ color: 'var(--stage-text-muted)' }}>
            Every baseline is live from the real TPC-DS retail dataset
            (<span className="font-mono">samples.tpcds_sf1</span>) — December store sales, prices,
            costs and demand. Simulated outcomes are modeled with price elasticity and clearly
            marked against those historical facts.
          </p>
        </div>

        <div className="space-y-3">
          {ROUND_ORDER.map((id) => {
            const e = ROUND_EVENTS[id];
            return (
              <div key={id} className="festive-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <span
                      className="flex h-9 w-9 items-center justify-center rounded-lg font-mono text-[15px] font-bold"
                      style={{ background: 'rgba(232,184,90,.14)', color: 'var(--color-gold-bright)', border: '1px solid rgba(232,184,90,.4)' }}
                    >
                      {e.round}
                    </span>
                    <div>
                      <div className="text-[16px] font-bold" style={{ color: 'var(--stage-text)' }}>
                        {e.name}
                      </div>
                      <div className="text-[12px]" style={{ color: 'var(--stage-text-muted)' }}>
                        {e.tagline}
                      </div>
                    </div>
                  </div>
                  <span
                    className="rounded-full px-2.5 py-1 text-[11px] font-semibold"
                    style={{ background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.18)', color: 'var(--stage-text)' }}
                  >
                    {e.twistTitle}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-8 flex justify-center">
        <button className="btn-magic" onClick={onStart} style={{ paddingInline: 40 }}>
          <PlayCircle className="h-5 w-5" aria-hidden />
          Start the rescue
        </button>
      </div>
    </div>
  );
}

function DamageTile({
  icon,
  label,
  value,
  note,
  danger,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  note: string;
  danger?: boolean;
}) {
  return (
    <div className="glass p-5" style={danger ? { borderColor: 'rgba(179,38,30,.5)' } : undefined}>
      <div className="flex items-center gap-2" style={{ color: danger ? '#ff8a7a' : 'var(--color-gold-bright)' }}>
        {icon}
        <span className="eyebrow">{label}</span>
      </div>
      <div
        className="tnum mt-2 font-mono text-[32px] font-bold leading-none"
        style={{ color: danger ? '#ff8a7a' : 'var(--stage-text)' }}
      >
        {value}
      </div>
      <div className="mt-1 text-[12px]" style={{ color: 'var(--stage-text-muted)' }}>
        {note}
      </div>
    </div>
  );
}

function Step({ n }: { n: number }) {
  return (
    <span
      className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full font-mono text-[12px] font-bold"
      style={{ background: 'var(--color-lava)', color: 'var(--color-navy)' }}
    >
      {n}
    </span>
  );
}
