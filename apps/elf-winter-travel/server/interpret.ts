import { z } from 'zod';
import { diffSpecs } from '../shared/chips';
import {
  DESTINATIONS,
  EMPTY_SPEC,
  FEATURE_KEYS,
  FEATURES,
  HOLIDAY_STYLE_KEYS,
  INTEREST_KEYS,
  INTERESTS,
  PROPERTY_TYPES,
  REGIONS,
  normalizeSpec,
  type FeatureKey,
  type HolidayStyle,
  type InterestKey,
  type InterpretResponse,
  type PropertyType,
  type SearchSpec,
} from '../shared/travel';
import { chatJson } from './llm';

const pick = <T extends string>(allowed: readonly T[], xs: readonly string[] | undefined): T[] =>
  (xs ?? []).flatMap((x) => {
    const hit = allowed.find((a) => a === x);
    return hit ? [hit] : [];
  });

/** Lists may come back as null when empty. */
const list = z.array(z.string()).nullable().optional().transform((v) => v ?? []);

/** What the model may return; anything outside the vocabulary is dropped before validation. */
export const ModelSpec = z.object({
  summary: z.string().max(400).nullable().optional(),
  travellers: z.number().nullable().optional(),
  nights: z.number().nullable().optional(),
  maxNightlyPrice: z.number().nullable().optional(),
  totalBudget: z.number().nullable().optional(),
  minBedrooms: z.number().nullable().optional(),
  region: z.string().nullable().optional(),
  destinations: list,
  countries: list,
  continents: list,
  excludeDestinations: list,
  propertyTypes: list,
  excludePropertyTypes: list,
  requiredFeatures: z.array(z.array(z.string()).nullable()).nullable().optional().transform((v) => (v ?? []).map((g) => g ?? [])),
  preferredFeatures: list,
  excludedFeatures: list,
  climate: z.enum(['warm', 'snow']).nullable().optional().catch(null),
  climateRequired: z.boolean().nullable().optional(),
  festive: z.enum(['required', 'preferred']).nullable().optional().catch(null),
  interests: list,
  interestsRequired: z.boolean().nullable().optional(),
  styles: list,
  season: z.string().nullable().optional(),
  minRating: z.number().nullable().optional(),
});
type ModelSpec = z.infer<typeof ModelSpec>;

const intOrNull = (n: number | null | undefined, min: number, max: number) =>
  n == null || !Number.isFinite(n) ? null : Math.min(max, Math.max(min, Math.round(n)));
const moneyOrNull = (n: number | null | undefined) => (n == null || !Number.isFinite(n) || n <= 0 ? null : Math.min(n, 1_000_000));

export function toSpec(m: ModelSpec): SearchSpec {
  return normalizeSpec({
    ...EMPTY_SPEC,
    travellers: intOrNull(m.travellers, 1, 30),
    nights: intOrNull(m.nights, 1, 60),
    maxNightlyPrice: moneyOrNull(m.maxNightlyPrice),
    totalBudget: moneyOrNull(m.totalBudget),
    minBedrooms: intOrNull(m.minBedrooms, 1, 20),
    region: m.region ?? null,
    destinations: m.destinations ?? [],
    countries: m.countries ?? [],
    continents: m.continents ?? [],
    excludeDestinations: m.excludeDestinations ?? [],
    propertyTypes: pick<PropertyType>(PROPERTY_TYPES, m.propertyTypes),
    excludePropertyTypes: pick<PropertyType>(PROPERTY_TYPES, m.excludePropertyTypes),
    requiredFeatures: (m.requiredFeatures ?? []).map((g) => pick<FeatureKey>(FEATURE_KEYS, g)).filter((g) => g.length > 0).slice(0, 6),
    preferredFeatures: pick<FeatureKey>(FEATURE_KEYS, m.preferredFeatures),
    excludedFeatures: pick<FeatureKey>(FEATURE_KEYS, m.excludedFeatures),
    climate: m.climate ?? null,
    climateRequired: m.climateRequired ?? false,
    festive: m.festive ?? null,
    interests: pick<InterestKey>(INTEREST_KEYS, m.interests),
    interestsRequired: m.interestsRequired ?? false,
    styles: pick<HolidayStyle>(HOLIDAY_STYLE_KEYS, m.styles),
    season: m.season?.slice(0, 60) ?? null,
    minRating: m.minRating == null ? null : Math.min(5, Math.max(0, m.minRating)),
  });
}

export const INTERPRET_SYSTEM = `You turn a traveller's holiday request into a JSON search specification for a travel catalogue.
Reply with one JSON object only. Never write SQL.

Catalogue vocabulary (use these exact strings, nothing else):
- destinations: ${DESTINATIONS.map((d) => `${d.name} (${d.country}, ${d.continent})`).join('; ')}
- regions (name -> destinations): ${Object.entries(REGIONS).map(([k, v]) => `${k} -> ${v.join(', ')}`).join('; ')}
- propertyTypes: ${PROPERTY_TYPES.join(', ')}. "Ski Resort" = mountain lodges, chalets, cabins; "Summer Getaway" = beach houses, bungalows, villas; "Urban Year-Round" = city hotels and apartments; "Historical Place" = stays in historic cities.
- feature keys: ${FEATURE_KEYS.map((k) => `${k} (${FEATURES[k].label})`).join(', ')}
- interest keys: ${INTEREST_KEYS.map((k) => `${k} (${INTERESTS[k].label})`).join(', ')}
- styles: ${HOLIDAY_STYLE_KEYS.join(', ')}

Fields:
travellers (int|null), nights (int|null; "a week" = 7), maxNightlyPrice (number|null, per night), totalBudget (number|null, whole stay),
minBedrooms, region (one region name or null), destinations, countries, continents, excludeDestinations,
propertyTypes, excludePropertyTypes,
requiredFeatures (array of OR-groups; all groups must be met; "fireplace or hot tub" = [["fireplace","hot_tub"]]; "a pool and wifi" = [["pool"],["wifi"]]),
preferredFeatures (nice-to-haves), excludedFeatures,
climate ("warm" | "snow" | null), climateRequired (true when the traveller clearly wants that weather),
festive ("required" when they ask for Christmas markets/festivities, "preferred" when festive is a mild wish, else null),
interests (interest keys), interestsRequired (true only if they insist), styles, season (short phrase like "after Christmas" or "January", else null), minRating, summary (one warm sentence restating the request).

Rules:
- Hard requirements: explicit numbers (guests, budget, bedrooms), places, features stated as needs ("with a fireplace", "must have"). Soft: "ideally", "would be nice", "preferably".
- Never invent constraints the traveller did not state. Do not set propertyTypes unless they name a kind of stay (lodge/chalet/cabin -> Ski Resort; beach house/bungalow/villa -> Summer Getaway; city hotel/apartment -> Urban Year-Round). For "festive city" requests do not set propertyTypes.
- "cozy winter lodge" implies climate "snow" and propertyTypes ["Ski Resort"]. "Somewhere warm/sunny/beach" implies climate "warm", climateRequired true.
- "Christmas markets" implies festive "required" and interests ["christmas"].
- A named region sets region and its destinations.
- When a PREVIOUS specification is given, the new message refines it: keep every previous constraint unless the message replaces, contradicts or removes it, then return the COMPLETE updated specification. A new place replaces the old place; a new price replaces the old price; "forget the fireplace" removes it.`;

export async function interpretWithAi(query: string, previous: SearchSpec | null): Promise<{ spec: SearchSpec; summary: string }> {
  const user = previous
    ? `PREVIOUS specification:\n${JSON.stringify(previous)}\n\nRefinement message: ${query}`
    : `Request: ${query}`;
  const m = await chatJson({ system: INTERPRET_SYSTEM, user, schema: ModelSpec, maxTokens: 900, timeoutMs: 25_000 });
  return { spec: toSpec(m), summary: m.summary?.trim() || query };
}

/* ------------------------------------------------------------------ */
/* Keyword fallback, used only when the model is unavailable           */
/* ------------------------------------------------------------------ */

const WORD_NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const num = (s: string) => WORD_NUMBERS[s.toLowerCase()] ?? Number(s);

const FEATURE_WORDS: [RegExp, FeatureKey][] = [
  [/fireplace|log fire/, 'fireplace'], [/hot tub|jacuzzi/, 'hot_tub'], [/heated pool/, 'heated_pool'],
  [/infinity pool/, 'infinity_pool'], [/\bpool\b/, 'pool'], [/ski[- ]in/, 'ski_in_out'], [/\bspa\b/, 'spa'],
  [/private beach/, 'private_beach'], [/wi-?fi|internet/, 'wifi'], [/\bgym\b|fitness/, 'gym'], [/kitchen/, 'kitchen'],
  [/parking/, 'parking'], [/air con/, 'air_conditioning'], [/balcony|terrace/, 'outdoor_space'], [/barbecue|bbq|grill/, 'bbq'],
];

export function interpretWithKeywords(query: string, previous: SearchSpec | null): SearchSpec {
  const q = query.toLowerCase();
  const spec: SearchSpec = { ...(previous ?? EMPTY_SPEC) };
  const guests = q.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(?:exhausted\s+|tired\s+|of us|)?(?:elves|people|guests|travell?ers|adults|friends|of us)/);
  if (guests?.[1]) spec.travellers = num(guests[1]);
  const price = q.match(/(?:under|below|less than|max(?:imum)?|up to)\s*\$?\s*(\d{2,5})/) ?? q.match(/\$\s*(\d{2,5})\s*(?:per|a|\/)\s*night/);
  if (price?.[1]) spec.maxNightlyPrice = Number(price[1]);
  const nights = q.match(/(\d+|one|two|three|four|five|six|seven|ten)\s+nights?/);
  if (nights?.[1]) spec.nights = num(nights[1]);
  else if (/\ba week\b|seven days/.test(q)) spec.nights = 7;
  const region = Object.keys(REGIONS).find((r) => q.includes(r.toLowerCase()));
  const dests = DESTINATIONS.filter((d) => q.includes(d.name.toLowerCase())).map((d) => d.name);
  if (region) { spec.region = region; spec.destinations = [...(REGIONS[region] ?? [])]; }
  else if (dests.length) { spec.region = null; spec.destinations = dests; }
  else if (/\balps\b/.test(q)) { spec.region = 'European Alps'; spec.destinations = [...(REGIONS['European Alps'] ?? [])]; }
  const feats = FEATURE_WORDS.filter(([re]) => re.test(q)).map(([, k]) => k);
  if (feats.length) spec.requiredFeatures = / or /.test(q) ? [feats] : feats.map((f) => [f]);
  if (/warm|sun|beach|tropical|freezing|cold all year/.test(q)) { spec.climate = 'warm'; spec.climateRequired = true; }
  else if (/snow|ski|winter lodge|chalet|mountain/.test(q)) { spec.climate = 'snow'; }
  if (/lodge|chalet|cabin/.test(q)) spec.propertyTypes = ['Ski Resort'];
  if (/christmas|festive|market/.test(q)) { spec.festive = 'required'; spec.interests = [...new Set<InterestKey>([...spec.interests, 'christmas'])]; }
  if (/cultur|museum|histor/.test(q)) spec.interests = [...new Set<InterestKey>([...spec.interests, 'culture'])];
  if (/relax|spa|unwind/.test(q)) spec.interests = [...new Set<InterestKey>([...spec.interests, 'wellness'])];
  return normalizeSpec(spec);
}

export async function interpret(query: string, previous: SearchSpec | null): Promise<InterpretResponse> {
  try {
    const { spec, summary } = await interpretWithAi(query, previous);
    return { spec, summary, changes: diffSpecs(previous, spec), interpretedBy: 'ai', notice: null };
  } catch (err) {
    console.warn('AI interpretation failed, using keyword fallback:', err instanceof Error ? err.message : String(err));
    const spec = interpretWithKeywords(query, previous);
    return {
      spec,
      summary: query,
      changes: diffSpecs(previous, spec),
      interpretedBy: 'keywords',
      notice: 'Our AI concierge is unavailable right now, so this request was read with simple keyword matching. Check the requirements below.',
    };
  }
}
