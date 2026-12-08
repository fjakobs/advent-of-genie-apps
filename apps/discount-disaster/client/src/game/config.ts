import type { PhaseId, RoundEvent } from './types';

export const ROUND_ORDER: PhaseId[] = ['black_friday', 'christmas_rush', 'last_minute'];

export const ROUND_EVENTS: Record<PhaseId, RoundEvent> = {
  black_friday: {
    id: 'black_friday',
    round: 1,
    name: 'Black Friday',
    tagline: 'Doorbusters & elbows',
    story:
      'The season opens with a stampede. Shoppers are hunting for the deepest deals and comparing every price tag against the mega-store down the road.',
    twistTitle: 'Competing Holiday Promotion',
    twistBody:
      "Frostmart just announced 45% off everything. Under-cut it to win foot traffic — but discount too hard and you'll sell below cost all over again.",
    elasticity: 3.0,
    demandMult: 1.15,
    competitorDiscount: 0.45,
    inventoryCapFactor: null,
    accent: 'lava',
  },
  christmas_rush: {
    id: 'christmas_rush',
    round: 2,
    name: 'Christmas Rush',
    tagline: 'Peak gifting frenzy',
    story:
      'Two weeks to go. The shop is packed and shoppers are in full gift-buying mode — they want the present, not the bargain.',
    twistTitle: 'Unexpected Demand Surge',
    twistBody:
      'A viral toy sends crowds flooding in — demand jumps +60%. Hold your nerve on price and this is where the shop claws its way back into the black.',
    elasticity: 2.2,
    demandMult: 1.6,
    competitorDiscount: null,
    inventoryCapFactor: null,
    accent: 'gold',
  },
  last_minute: {
    id: 'last_minute',
    round: 3,
    name: 'Last-Minute Shopping',
    tagline: 'Panic & empty shelves',
    story:
      "Christmas Eve approaches. Desperate shoppers will pay almost anything — but the warehouse is nearly empty and the elves can't restock in time.",
    twistTitle: 'Inventory Shortage',
    twistBody:
      'Only ~55% of your usual stock is left. Shoppers are price-insensitive now, so steep discounts just cause stockouts and furious customers. Protect your shelves.',
    elasticity: 1.5,
    demandMult: 1.25,
    competitorDiscount: null,
    inventoryCapFactor: 0.55,
    accent: 'berry',
  },
};

export interface CategoryMeta {
  icon: string; // lucide icon name
  blurb: string;
}

/** Festive flavor + icon per TPC-DS product category. */
export const CATEGORY_META: Record<string, CategoryMeta> = {
  Men: { icon: 'Shirt', blurb: "Dad's sweaters & gadgets" },
  Women: { icon: 'ShoppingBag', blurb: 'Scarves, bags & treats' },
  Children: { icon: 'Baby', blurb: 'Toys & stocking fillers' },
  Books: { icon: 'BookOpen', blurb: 'Cozy fireside reads' },
  Home: { icon: 'House', blurb: 'Decor & warm blankets' },
  Electronics: { icon: 'Cpu', blurb: 'The hot-ticket gadgets' },
  Shoes: { icon: 'Footprints', blurb: 'Boots for the snow' },
  Music: { icon: 'Music', blurb: 'Carols & vinyl' },
  Sports: { icon: 'Dumbbell', blurb: 'New-year resolutions' },
  Jewelry: { icon: 'Gem', blurb: 'The sparkly splurge' },
};

export const DEFAULT_META: CategoryMeta = { icon: 'Gift', blurb: 'Holiday gifts' };

/** Allowed discount range the player can set on a category. */
export const MIN_DISCOUNT = 0;
export const MAX_DISCOUNT = 0.7;
export const DISCOUNT_STEP = 0.01;
