export type PhaseId = 'black_friday' | 'christmas_rush' | 'last_minute';

/** Normalized row from config/queries/holiday_baseline.obo.sql (parsed via Zod,
 *  so numeric columns are already coerced to numbers). */
export interface BaselineRow {
  category: string;
  phase: PhaseId;
  units_sold: number;
  list_price: number;
  unit_cost: number;
  avg_sale_price: number;
  revenue: number;
  net_profit: number;
  promos_run: number;
}

/** A single product category's historical actuals for one shopping phase. */
export interface CategoryBaseline {
  category: string;
  units: number; // historical units sold (fact)
  listPrice: number; // avg list / ticket price (fact)
  cost: number; // avg wholesale unit cost (fact)
  realizedPrice: number; // revenue / units = realized avg price (fact)
  histDiscount: number; // 1 - realizedPrice/listPrice (implied historical discount)
  revenue: number; // historical ext sales revenue (fact)
  netProfit: number; // historical net profit on the books (fact, deeply negative)
}

/** Outcome of simulating one category at a chosen discount under a round's event. */
export interface SimResult {
  units: number;
  price: number;
  revenue: number;
  profit: number; // modeled gross profit (price - cost) * units
  margin: number; // profit / revenue
  satisfaction: number; // 0-100
  stockout: boolean;
  demandUncapped: number;
}

export interface RoundEvent {
  id: PhaseId;
  round: number; // 1..3
  name: string;
  tagline: string;
  story: string;
  twistTitle: string;
  twistBody: string;
  elasticity: number;
  demandMult: number;
  competitorDiscount: number | null; // if set, under-cutting it loses foot traffic
  inventoryCapFactor: number | null; // if set, units are capped at factor * baseline units
  accent: 'lava' | 'gold' | 'evergreen' | 'berry';
}

export interface RoundSummary {
  phase: PhaseId;
  playerRevenue: number;
  playerProfit: number;
  playerMargin: number;
  satisfaction: number;
  baselineRevenue: number;
  baselineProfit: number;
  units: number;
  baselineUnits: number;
}
