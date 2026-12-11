import type {
  BaselineRow,
  CategoryBaseline,
  PhaseId,
  RoundEvent,
  RoundSummary,
  SimResult,
} from './types';
import { toNum } from './format';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Build per-category baselines for a phase from raw query rows. */
export function buildBaselines(rows: BaselineRow[], phase: PhaseId): CategoryBaseline[] {
  return rows
    .filter((r) => r.phase === phase)
    .map((r) => {
      const units = toNum(r.units_sold);
      const listPrice = toNum(r.list_price);
      const cost = toNum(r.unit_cost);
      const revenue = toNum(r.revenue);
      const realizedPrice = units > 0 ? revenue / units : toNum(r.avg_sale_price);
      const histDiscount = listPrice > 0 ? clamp(1 - realizedPrice / listPrice, 0, 0.95) : 0;
      return {
        category: r.category,
        units,
        listPrice,
        cost,
        realizedPrice,
        histDiscount,
        revenue,
        netProfit: toNum(r.net_profit),
      };
    })
    .sort((a, b) => b.revenue - a.revenue);
}

/**
 * Core price-elasticity simulation for one category at a chosen discount,
 * under a round's event modifiers. Anchored so that at the historical
 * discount with no event twists it reproduces the historical units & revenue.
 */
export function simulate(
  base: CategoryBaseline,
  discount: number,
  event: RoundEvent
): SimResult {
  const price = Math.max(0.01, base.listPrice * (1 - discount));
  const anchor = Math.max(0.01, base.realizedPrice);

  // Demand responds to price relative to the historical realized price.
  const priceFactor = Math.pow(anchor / price, event.elasticity);

  // Competing promotion: under-cutting steals foot traffic, matching keeps it.
  let competitorFactor = 1;
  if (event.competitorDiscount != null) {
    const gap = event.competitorDiscount - discount;
    competitorFactor =
      gap > 0
        ? clamp(1 - 1.4 * gap, 0.3, 1) // we are pricier than the rival -> lose shoppers
        : clamp(1 + 0.3 * -gap, 1, 1.2); // we beat the rival -> small boost
  }

  const demandUncapped = base.units * event.demandMult * priceFactor * competitorFactor;

  // Inventory shortage: hard cap on how much we can actually sell.
  const cap =
    event.inventoryCapFactor != null ? base.units * event.inventoryCapFactor : Infinity;
  const units = Math.min(demandUncapped, cap);
  const stockout = demandUncapped > cap + 1;

  const revenue = units * price;
  const profit = units * (price - base.cost);
  const margin = revenue > 0 ? profit / revenue : 0;

  // Customer satisfaction: deeper discounts delight; stockouts and losing to a
  // rival on price make shoppers grumpy.
  let satisfaction = 40 + 90 * discount;
  if (stockout) {
    const unmet = (demandUncapped - units) / demandUncapped;
    satisfaction -= unmet * 55;
  }
  if (event.competitorDiscount != null && discount < event.competitorDiscount) {
    satisfaction -= (event.competitorDiscount - discount) * 60;
  }
  satisfaction = clamp(satisfaction, 0, 100);

  return { units, price, revenue, profit, margin, satisfaction, stockout, demandUncapped };
}

/** The "do nothing" baseline: keep selling exactly as the elves historically did. */
export function baselineSim(base: CategoryBaseline, event: RoundEvent): SimResult {
  // Historical behaviour with NO event twists (the shop's own past performance).
  const flat: RoundEvent = {
    ...event,
    demandMult: 1,
    competitorDiscount: null,
    inventoryCapFactor: null,
  };
  return simulate(base, base.histDiscount, flat);
}

export interface RoundComputation {
  perCategory: Array<{ base: CategoryBaseline; sim: SimResult; baseline: SimResult }>;
  summary: RoundSummary;
}

/** Compute a whole round given the player's discount per category. */
export function computeRound(
  baselines: CategoryBaseline[],
  discounts: Record<string, number>,
  event: RoundEvent
): RoundComputation {
  const perCategory = baselines.map((base) => {
    const d = discounts[base.category] ?? base.histDiscount;
    return { base, sim: simulate(base, d, event), baseline: baselineSim(base, event) };
  });

  let playerRevenue = 0;
  let playerProfit = 0;
  let baselineRevenue = 0;
  let baselineProfit = 0;
  let units = 0;
  let baselineUnits = 0;
  let satWeighted = 0;

  for (const { sim, baseline } of perCategory) {
    playerRevenue += sim.revenue;
    playerProfit += sim.profit;
    baselineRevenue += baseline.revenue;
    baselineProfit += baseline.profit;
    units += sim.units;
    baselineUnits += baseline.units;
    satWeighted += sim.satisfaction * sim.units;
  }

  const summary: RoundSummary = {
    phase: event.id,
    playerRevenue,
    playerProfit,
    playerMargin: playerRevenue > 0 ? playerProfit / playerRevenue : 0,
    satisfaction: units > 0 ? satWeighted / units : 0,
    baselineRevenue,
    baselineProfit,
    units,
    baselineUnits,
  };

  return { perCategory, summary };
}

export interface FinalVerdict {
  title: string;
  quip: string;
  stars: number; // 1..5
  tone: 'win' | 'ok' | 'meh' | 'fail';
}

export function verdict(
  totalPlayerProfit: number,
  totalBaselineProfit: number,
  avgSatisfaction: number
): FinalVerdict {
  const beatBaseline = totalPlayerProfit - totalBaselineProfit;
  if (totalPlayerProfit > 0 && avgSatisfaction >= 70) {
    return {
      title: 'CHRISTMAS SAVED! 🎄',
      quip: "Ho ho ho! Profitable AND the elves are singing. Santa's naming a reindeer after you.",
      stars: 5,
      tone: 'win',
    };
  }
  if (totalPlayerProfit > 0 && avgSatisfaction >= 50) {
    return {
      title: 'The Books Are Black',
      quip: 'You turned a profit, though a few elves are muttering about the thin discounts. Still — well done, Pricing Manager.',
      stars: 4,
      tone: 'win',
    };
  }
  if (totalPlayerProfit > 0) {
    return {
      title: 'Profit Over People',
      quip: 'You saved the ledger but broke some hearts. The Naughty List has a new honorary member, and it rhymes with "shoe."',
      stars: 3,
      tone: 'ok',
    };
  }
  if (beatBaseline > 0) {
    return {
      title: 'Less Red Ink',
      quip: "Still a loss — but a smaller one than the elves managed. Santa appreciates the effort and the smaller fire in the accounting department.",
      stars: 2,
      tone: 'meh',
    };
  }
  return {
    title: 'The Reindeer Are Updating Their Résumés',
    quip: "You out-disastered the elves. The North Pole gift shop is now a tax write-off. Santa is... not saying anything, which is worse.",
    stars: 1,
    tone: 'fail',
  };
}
