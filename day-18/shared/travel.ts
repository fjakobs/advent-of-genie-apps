import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Vocabulary                                                          */
/* ------------------------------------------------------------------ */

export const PROPERTY_TYPES = ['Ski Resort', 'Historical Place', 'Urban Year-Round', 'Summer Getaway'] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];

export const DESTINATIONS = [
  { name: 'Abu Dhabi', country: 'United Arab Emirates', continent: 'Asia' },
  { name: 'Agra', country: 'India', continent: 'Asia' },
  { name: 'Amalfi', country: 'Italy', continent: 'Europe' },
  { name: 'Aspen', country: 'United States', continent: 'North America' },
  { name: 'Banff', country: 'Canada', continent: 'North America' },
  { name: 'Barcelona', country: 'Spain', continent: 'Europe' },
  { name: 'Bath', country: 'United Kingdom', continent: 'Europe' },
  { name: 'Beijing', country: 'China', continent: 'Asia' },
  { name: 'Berlin', country: 'Germany', continent: 'Europe' },
  { name: 'Byron Bay', country: 'Australia', continent: 'Oceania' },
  { name: 'Cairo', country: 'Egypt', continent: 'Africa' },
  { name: 'Chamonix', country: 'France', continent: 'Europe' },
  { name: 'Courchevel', country: 'France', continent: 'Europe' },
  { name: 'Dubai', country: 'United Arab Emirates', continent: 'Asia' },
  { name: 'Florence', country: 'Italy', continent: 'Europe' },
  { name: 'Gold Coast', country: 'Australia', continent: 'Oceania' },
  { name: 'Ibiza', country: 'Spain', continent: 'Europe' },
  { name: 'Innsbruck', country: 'Austria', continent: 'Europe' },
  { name: 'Jaipur', country: 'India', continent: 'Asia' },
  { name: 'Kitzbühel', country: 'Austria', continent: 'Europe' },
  { name: 'Krabi', country: 'Thailand', continent: 'Asia' },
  { name: 'Lake Tahoe', country: 'United States', continent: 'North America' },
  { name: 'London', country: 'United Kingdom', continent: 'Europe' },
  { name: 'Luxor', country: 'Egypt', continent: 'Africa' },
  { name: 'Madrid', country: 'Spain', continent: 'Europe' },
  { name: 'Mallorca', country: 'Spain', continent: 'Europe' },
  { name: 'Munich', country: 'Germany', continent: 'Europe' },
  { name: 'Mykonos', country: 'Greece', continent: 'Europe' },
  { name: 'New York', country: 'United States', continent: 'North America' },
  { name: 'Osaka', country: 'Japan', continent: 'Asia' },
  { name: 'Paris', country: 'France', continent: 'Europe' },
  { name: 'Phuket', country: 'Thailand', continent: 'Asia' },
  { name: 'Rome', country: 'Italy', continent: 'Europe' },
  { name: 'San Francisco', country: 'United States', continent: 'North America' },
  { name: 'Santorini', country: 'Greece', continent: 'Europe' },
  { name: 'Sardinia', country: 'Italy', continent: 'Europe' },
  { name: 'Singapore', country: 'Singapore', continent: 'Asia' },
  { name: 'St. Moritz', country: 'Switzerland', continent: 'Europe' },
  { name: 'Tokyo', country: 'Japan', continent: 'Asia' },
  { name: 'Whistler', country: 'Canada', continent: 'North America' },
  { name: "Xi'an", country: 'China', continent: 'Asia' },
  { name: 'Zermatt', country: 'Switzerland', continent: 'Europe' },
] as const;

export const DESTINATION_NAMES: readonly string[] = DESTINATIONS.map((d) => d.name);
export const COUNTRIES: readonly string[] = [...new Set(DESTINATIONS.map((d) => d.country))];
export const CONTINENTS: readonly string[] = [...new Set(DESTINATIONS.map((d) => d.continent))];

/** Named regions the interpreter may use; each expands to real destinations. */
export const REGIONS: Record<string, readonly string[]> = {
  'European Alps': ['Innsbruck', 'Kitzbühel', 'St. Moritz', 'Zermatt', 'Chamonix', 'Courchevel'],
  'Austrian Alps': ['Innsbruck', 'Kitzbühel'],
  'Swiss Alps': ['St. Moritz', 'Zermatt'],
  'French Alps': ['Chamonix', 'Courchevel'],
  'Canadian Rockies': ['Banff', 'Whistler'],
  'North American mountains': ['Aspen', 'Banff', 'Lake Tahoe', 'Whistler'],
  Mediterranean: ['Amalfi', 'Barcelona', 'Ibiza', 'Mallorca', 'Mykonos', 'Santorini', 'Sardinia'],
  'Greek islands': ['Mykonos', 'Santorini'],
  'Southeast Asia': ['Krabi', 'Phuket', 'Singapore'],
  'Middle East': ['Abu Dhabi', 'Dubai'],
  Australia: ['Byron Bay', 'Gold Coast'],
};

/**
 * Canonical features. Each expands to labels found either in the structured amenities
 * (listed) or in the property description (described). A requirement is met by any label.
 */
export const FEATURES = {
  fireplace: { label: 'Fireplace', listed: [], described: ['Fireplace'] },
  hot_tub: { label: 'Hot tub', listed: ['Hot Tub'], described: ['Hot Tub'] },
  heated_pool: { label: 'Heated pool', listed: [], described: ['Heated Pool'] },
  pool: { label: 'Pool', listed: ['Swimming Pool'], described: ['Heated Pool', 'Infinity Pool'] },
  infinity_pool: { label: 'Infinity pool', listed: [], described: ['Infinity Pool'] },
  ski_in_out: { label: 'Ski-in/ski-out', listed: [], described: ['Ski-in/Ski-out'] },
  spa: { label: 'Spa', listed: ['Spa', 'In-Room Massage'], described: [] },
  private_beach: { label: 'Private beach', listed: [], described: ['Private Beach'] },
  hammock: { label: 'Hammock', listed: ['Hammock'], described: ['Hammock'] },
  wifi: { label: 'Wi-Fi', listed: ['Wi-Fi'], described: ['High-Speed Wi-Fi'] },
  gym: { label: 'Gym', listed: ['Fitness Center'], described: ['Gym'] },
  kitchen: { label: 'Kitchen', listed: ['Kitchen'], described: [] },
  parking: { label: 'Free parking', listed: ['Free Parking'], described: [] },
  air_conditioning: { label: 'Air conditioning', listed: ['Air Conditioning'], described: [] },
  heating: { label: 'Heating', listed: ['Heating'], described: [] },
  outdoor_space: { label: 'Balcony or terrace', listed: ['Balcony', 'Terrace', 'Patio'], described: [] },
  garden: { label: 'Garden', listed: ['Garden'], described: ['Garden'] },
  bbq: { label: 'Barbecue', listed: ['Outdoor Grill'], described: ['Outdoor Barbecue'] },
  fire_pit: { label: 'Fire pit', listed: ['Fire Pit'], described: [] },
  home_theater: { label: 'Home theatre', listed: ['Home Theater'], described: [] },
  game_room: { label: 'Game room', listed: ['Game Room'], described: [] },
  wine_cellar: { label: 'Wine cellar', listed: ['Wine Cellar'], described: [] },
  private_chef: { label: 'Private chef', listed: ['Private Chef'], described: [] },
  washer: { label: 'Washer', listed: ['Washer'], described: [] },
  playground: { label: 'Playground', listed: ['Playground'], described: [] },
  bicycles: { label: 'Bicycle rental', listed: ['Bicycle Rental'], described: [] },
  concierge: { label: 'Concierge', listed: [], described: ['Concierge'] },
  guided_tours: { label: 'Guided tours', listed: [], described: ['Guided Tours'] },
} as const satisfies Record<string, { label: string; listed: readonly string[]; described: readonly string[] }>;

export type FeatureKey = keyof typeof FEATURES;
export const FEATURE_KEYS = [
  'fireplace', 'hot_tub', 'heated_pool', 'pool', 'infinity_pool', 'ski_in_out', 'spa', 'private_beach', 'hammock',
  'wifi', 'gym', 'kitchen', 'parking', 'air_conditioning', 'heating', 'outdoor_space', 'garden', 'bbq', 'fire_pit',
  'home_theater', 'game_room', 'wine_cellar', 'private_chef', 'washer', 'playground', 'bicycles', 'concierge', 'guided_tours',
] as const satisfies readonly FeatureKey[];

/** Holiday interests; each maps to plain substrings searched in verified guide facts. */
export const INTERESTS = {
  skiing: { label: 'Skiing & snow sports', terms: ['ski', 'snowboard', 'slope', 'piste', 'ice skating'] },
  wellness: { label: 'Relaxation & wellness', terms: ['spa', 'thermal', 'wellness', 'sauna', 'massage', 'hot spring', 'relax'] },
  christmas: { label: 'Christmas markets', terms: ['christmas', 'advent', 'glühwein', 'mulled wine'] },
  culture: { label: 'Culture & history', terms: ['museum', 'cathedral', 'palace', 'historic', 'gallery', 'temple', 'castle', 'opera', 'architecture', 'ancient'] },
  beach: { label: 'Beaches & sea', terms: ['beach', 'snorkel', 'diving', 'island', 'surf', 'swim'] },
  food: { label: 'Food & drink', terms: ['cuisine', 'restaurant', 'food', 'wine', 'café', 'cafe', 'market'] },
  scenic: { label: 'Scenery & nature', terms: ['view', 'scenery', 'hike', 'hiking', 'lake', 'national park', 'garden', 'panoram'] },
  adventure: { label: 'Adventure', terms: ['adventure', 'safari', 'paraglid', 'rafting', 'climb', 'zip'] },
  nightlife: { label: 'Nightlife', terms: ['nightlife', 'bar ', 'club', 'live music'] },
  shopping: { label: 'Shopping', terms: ['shopping', 'boutique', 'mall', 'bazaar', 'souk'] },
  sport_events: { label: 'Sporting events', terms: ['football', 'stadium', 'match', 'championship', 'tennis', 'golf'] },
} as const;

export type InterestKey = keyof typeof INTERESTS;
export const INTEREST_KEYS = [
  'skiing', 'wellness', 'christmas', 'culture', 'beach', 'food', 'scenic', 'adventure', 'nightlife', 'shopping', 'sport_events',
] as const satisfies readonly InterestKey[];

export const HOLIDAY_STYLES = {
  romantic: { label: 'Romantic', suitability: 'romantic getaway' },
  family: { label: 'Family', suitability: 'family holiday' },
  relaxing: { label: 'Relaxing', suitability: 'relaxing retreat' },
  adventure: { label: 'Adventure', suitability: 'ski and adventure trip' },
  group: { label: 'Friends & groups', suitability: 'group trip with friends' },
} as const;
export type HolidayStyle = keyof typeof HOLIDAY_STYLES;
export const HOLIDAY_STYLE_KEYS = ['romantic', 'family', 'relaxing', 'adventure', 'group'] as const satisfies readonly HolidayStyle[];

export const SORTS = ['best', 'price_asc', 'price_desc', 'rating'] as const;
export type SortKey = (typeof SORTS)[number];

/* ------------------------------------------------------------------ */
/* Search specification                                                */
/* ------------------------------------------------------------------ */

const nullableInt = (min: number, max: number) => z.number().int().min(min).max(max).nullable();
const nullableMoney = z.number().positive().max(1_000_000).nullable();

export const SearchSpecSchema = z.object({
  travellers: nullableInt(1, 30),
  nights: nullableInt(1, 60),
  maxNightlyPrice: nullableMoney,
  totalBudget: nullableMoney,
  minBedrooms: nullableInt(1, 20),
  region: z.string().max(60).nullable(),
  destinations: z.array(z.string()).max(42),
  countries: z.array(z.string()).max(20),
  continents: z.array(z.string()).max(7),
  excludeDestinations: z.array(z.string()).max(42),
  propertyTypes: z.array(z.enum(PROPERTY_TYPES)).max(4),
  excludePropertyTypes: z.array(z.enum(PROPERTY_TYPES)).max(4),
  /** AND of OR-groups: every group must be met by at least one feature in it. */
  requiredFeatures: z.array(z.array(z.enum(FEATURE_KEYS)).min(1).max(6)).max(6),
  preferredFeatures: z.array(z.enum(FEATURE_KEYS)).max(10),
  excludedFeatures: z.array(z.enum(FEATURE_KEYS)).max(10),
  climate: z.enum(['warm', 'snow']).nullable(),
  climateRequired: z.boolean(),
  festive: z.enum(['required', 'preferred']).nullable(),
  interests: z.array(z.enum(INTEREST_KEYS)).max(8),
  interestsRequired: z.boolean(),
  styles: z.array(z.enum(HOLIDAY_STYLE_KEYS)).max(5),
  season: z.string().max(60).nullable(),
  minRating: z.number().min(0).max(5).nullable(),
});
export type SearchSpec = z.infer<typeof SearchSpecSchema>;

export const EMPTY_SPEC: SearchSpec = {
  travellers: null,
  nights: null,
  maxNightlyPrice: null,
  totalBudget: null,
  minBedrooms: null,
  region: null,
  destinations: [],
  countries: [],
  continents: [],
  excludeDestinations: [],
  propertyTypes: [],
  excludePropertyTypes: [],
  requiredFeatures: [],
  preferredFeatures: [],
  excludedFeatures: [],
  climate: null,
  climateRequired: false,
  festive: null,
  interests: [],
  interestsRequired: false,
  styles: [],
  season: null,
  minRating: null,
};

/** Drops values outside the known vocabulary so the query only ever sees real catalogue values. */
export function normalizeSpec(spec: SearchSpec): SearchSpec {
  const uniq = <T,>(xs: readonly T[]) => [...new Set(xs)];
  let destinations = uniq(spec.destinations.filter((d) => DESTINATION_NAMES.includes(d)));
  const known = spec.region ? REGIONS[spec.region] : undefined;
  if (known && destinations.length === 0) destinations = [...known];
  // A region label is only kept when it is backed by concrete destinations.
  const region = spec.region && destinations.length > 0 ? spec.region : null;
  return {
    ...spec,
    region,
    destinations,
    countries: uniq(spec.countries.filter((c) => COUNTRIES.includes(c))),
    continents: uniq(spec.continents.filter((c) => CONTINENTS.includes(c))),
    excludeDestinations: uniq(spec.excludeDestinations.filter((d) => DESTINATION_NAMES.includes(d))),
    propertyTypes: uniq(spec.propertyTypes),
    excludePropertyTypes: uniq(spec.excludePropertyTypes),
    requiredFeatures: spec.requiredFeatures.map((g) => uniq(g)).filter((g) => g.length > 0),
    preferredFeatures: uniq(spec.preferredFeatures),
    excludedFeatures: uniq(spec.excludedFeatures),
    interests: uniq(spec.interests),
    styles: uniq(spec.styles),
    climateRequired: spec.climate ? spec.climateRequired : false,
    interestsRequired: spec.interests.length > 0 ? spec.interestsRequired : false,
  };
}

/** The strictest nightly cap implied by the spec (explicit cap, or total budget ÷ nights). */
export function effectiveNightlyCap(spec: SearchSpec): number | null {
  const caps: number[] = [];
  if (spec.maxNightlyPrice) caps.push(spec.maxNightlyPrice);
  if (spec.totalBudget && spec.nights) caps.push(spec.totalBudget / spec.nights);
  return caps.length ? Math.min(...caps) : null;
}

/* ------------------------------------------------------------------ */
/* API payloads                                                        */
/* ------------------------------------------------------------------ */

export const SpecChangeSchema = z.object({
  key: z.string(),
  label: z.string(),
  kind: z.enum(['added', 'changed', 'removed']),
  value: z.string(),
});
export type SpecChange = z.infer<typeof SpecChangeSchema>;

export const InterpretResponseSchema = z.object({
  spec: SearchSpecSchema,
  summary: z.string(),
  changes: z.array(SpecChangeSchema),
  interpretedBy: z.enum(['ai', 'keywords']),
  notice: z.string().nullable(),
});
export type InterpretResponse = z.infer<typeof InterpretResponseSchema>;

export const ConstraintKeySchema = z.enum([
  'guests', 'price', 'bedrooms', 'place', 'type', 'features', 'exclusions', 'climate', 'festive', 'interests', 'rating',
]);
export type ConstraintKey = z.infer<typeof ConstraintKeySchema>;

export const MatchReasonSchema = z.object({
  kind: z.enum(['requirement', 'preference', 'evidence']),
  text: z.string(),
  source: z.enum(['listing', 'amenities', 'description', 'ai_description', 'guide', 'reviews']),
});
export type MatchReason = z.infer<typeof MatchReasonSchema>;

export const PropertyResultSchema = z.object({
  propertyId: z.number(),
  title: z.string(),
  propertyType: z.string(),
  destination: z.string(),
  country: z.string(),
  continent: z.string(),
  price: z.number(),
  maxGuests: z.number(),
  bedrooms: z.number(),
  bathrooms: z.number(),
  reviewCount: z.number(),
  avgRating: z.number().nullable(),
  listed: z.array(z.string()),
  described: z.array(z.string()),
  enriched: z.boolean(),
  marketingDescription: z.string().nullable(),
  holidaySuitability: z.string().nullable(),
  reasons: z.array(MatchReasonSchema),
  evidence: z.array(z.object({ label: z.string(), quote: z.string() })),
});
export type PropertyResult = z.infer<typeof PropertyResultSchema>;

export const AlternativeSchema = z.object({
  constraint: ConstraintKeySchema,
  label: z.string(),
  count: z.number(),
  detail: z.string(),
});
export type Alternative = z.infer<typeof AlternativeSchema>;

export const SearchResponseSchema = z.object({
  total: z.number(),
  results: z.array(PropertyResultSchema),
  alternatives: z.array(AlternativeSchema),
  limitingConstraints: z.array(z.string()),
});
export type SearchResponse = z.infer<typeof SearchResponseSchema>;

/* ------------------------------------------------------------------ */
/* Brochure                                                            */
/* ------------------------------------------------------------------ */

export const BrochureSchema = z.object({
  title: z.string(),
  subtitle: z.string(),
  home: z.object({ intro: z.string(), reasons: z.array(z.string()) }),
  destination: z.object({
    intro: z.string(),
    highlights: z.array(z.object({ text: z.string(), quote: z.string().nullable() })),
  }),
  experiences: z.array(
    z.object({
      title: z.string(),
      category: z.enum(['snow', 'wellness', 'christmas', 'culture', 'scenic', 'beach', 'food', 'adventure', 'city']),
      description: z.string(),
      quote: z.string().nullable(),
    }),
  ),
  itinerary: z.array(
    z.object({
      day: z.number(),
      title: z.string(),
      plan: z.string(),
      category: z.enum(['arrival', 'snow', 'wellness', 'christmas', 'culture', 'scenic', 'beach', 'food', 'adventure', 'city', 'departure']),
      quote: z.string().nullable(),
    }),
  ),
  closing: z.string(),
  generatedBy: z.enum(['ai', 'template']),
});
export type Brochure = z.infer<typeof BrochureSchema>;

export const TripDetailsSchema = z.object({
  travellers: z.number().int().min(1).max(30),
  nights: z.number().int().min(1).max(60),
  season: z.string().max(60),
});
export type TripDetails = z.infer<typeof TripDetailsSchema>;

export const PropertySnapshotSchema = z.object({
  propertyId: z.number(),
  title: z.string(),
  destination: z.string(),
  country: z.string(),
  propertyType: z.string(),
  price: z.number(),
  maxGuests: z.number(),
  bedrooms: z.number(),
});
export type PropertySnapshot = z.infer<typeof PropertySnapshotSchema>;

export const PlanSchema = z.object({
  id: z.string(),
  title: z.string(),
  query: z.string(),
  spec: SearchSpecSchema,
  property: PropertySnapshotSchema,
  trip: TripDetailsSchema,
  brochure: BrochureSchema.nullable(),
  reservationRef: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Plan = z.infer<typeof PlanSchema>;

export const ReservationSchema = z.object({
  ref: z.string(),
  planId: z.string(),
  property: PropertySnapshotSchema,
  trip: TripDetailsSchema,
  holidayTitle: z.string(),
  estimatedCost: z.number(),
  createdAt: z.string(),
  travellerName: z.string(),
});
export type Reservation = z.infer<typeof ReservationSchema>;

/** Accommodation-only arithmetic from the catalogue's listed base price. */
export function accommodationEstimate(price: number, nights: number, travellers: number) {
  const total = Math.round(price * nights * 100) / 100;
  return { nightly: price, total, perTraveller: Math.round((total / Math.max(1, travellers)) * 100) / 100 };
}
