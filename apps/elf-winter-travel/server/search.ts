import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sql } from '@databricks/appkit';
import type { SQLTypeMarker } from '@databricks/appkit-ui/js';
import { z } from 'zod';
import { specChips } from '../shared/chips';
import {
  FEATURES,
  HOLIDAY_STYLES,
  INTERESTS,
  effectiveNightlyCap,
  type Alternative,
  type ConstraintKey,
  type MatchReason,
  type PropertyResult,
  type SearchResponse,
  type SearchSpec,
  type SortKey,
} from '../shared/travel';

/** Runs parameterized SQL in the caller's execution context. */
export type RunQuery = (statement: string, params: Record<string, SQLTypeMarker>) => Promise<unknown>;

const QUERY_DIR = path.join(process.cwd(), 'config', 'queries');
const queryCache = new Map<string, string>();
export function querySql(name: string): string {
  let text = queryCache.get(name);
  if (!text) {
    text = readFileSync(path.join(QUERY_DIR, `${name}.obo.sql`), 'utf8');
    queryCache.set(name, text);
  }
  return text;
}

/* ------------------------------------------------------------------ */
/* Spec -> bound parameters                                            */
/* ------------------------------------------------------------------ */

const join = (xs: readonly string[]) => xs.join('|');

export function featureLabels(keys: readonly (keyof typeof FEATURES)[]): string[] {
  return [...new Set(keys.flatMap((k) => [...FEATURES[k].listed, ...FEATURES[k].described]))];
}

export function specParams(spec: SearchSpec) {
  const cap = effectiveNightlyCap(spec);
  const interestTerms = [...new Set(spec.interests.flatMap((k) => INTERESTS[k].terms))];
  return {
    min_guests: sql.int(spec.travellers ?? 0),
    max_price: sql.double(cap ?? 0),
    min_bedrooms: sql.int(spec.minBedrooms ?? 0),
    destinations: sql.string(join(spec.destinations)),
    exclude_destinations: sql.string(join(spec.excludeDestinations)),
    countries: sql.string(join(spec.countries)),
    continents: sql.string(join(spec.continents)),
    property_types: sql.string(join(spec.propertyTypes)),
    exclude_types: sql.string(join(spec.excludePropertyTypes)),
    required_groups: sql.string(spec.requiredFeatures.map((g) => join(featureLabels(g))).join(';')),
    excluded_features: sql.string(join(featureLabels(spec.excludedFeatures))),
    preferred_features: sql.string(join(featureLabels(spec.preferredFeatures))),
    climate: sql.string(spec.climate ?? ''),
    climate_required: sql.boolean(spec.climateRequired && spec.climate !== null),
    festive_required: sql.boolean(spec.festive === 'required'),
    festive_preferred: sql.boolean(spec.festive === 'preferred'),
    interest_terms: sql.string(join(interestTerms)),
    interests_required: sql.boolean(spec.interestsRequired && interestTerms.length > 0),
    suitability: sql.string(join(spec.styles.map((s) => HOLIDAY_STYLES[s].suitability))),
    min_rating: sql.double(spec.minRating ?? 0),
  };
}

/* ------------------------------------------------------------------ */
/* Row parsing                                                         */
/* ------------------------------------------------------------------ */

const str = z.union([z.string(), z.number()]).transform(String);
const optStr = z.union([z.string(), z.number(), z.null(), z.undefined()]).transform((v) => (v == null || v === '' ? null : String(v)));
const num = z.coerce.number();
const optNum = z.union([z.string(), z.number(), z.null(), z.undefined()]).transform((v) => (v == null || v === '' ? null : Number(v)));
const bool = z.union([z.boolean(), z.string()]).transform((v) => v === true || v === 'true');
/** JSON array columns arrive already parsed (AppKit parses JSON-looking strings) or as raw text. */
const jsonList = z.unknown().transform((v) => {
  let value = v;
  if (typeof v === 'string') {
    try { value = JSON.parse(v); } catch { return []; }
  }
  const parsed = z.array(z.string()).safeParse(value);
  return parsed.success ? parsed.data : [];
});

const SearchRow = z.object({
  property_id: num, title: str, property_type: str, destination: str, country: str, continent: str,
  price: num, max_guests: num, bedrooms: num, bathrooms: num, review_count: num, avg_rating: optNum,
  listed_json: jsonList, described_json: jsonList, enriched: bool,
  marketing_description: optStr, holiday_suitability: optStr, guest_fit: optStr,
  is_warm: bool, warm_quote: optStr, is_snow: bool, snow_quote: optStr,
  is_festive: bool, festive_name: optStr, festive_quote: optStr,
  interest_hits: num, interest_name: optStr, interest_quote: optStr,
  pref_hits: num, total: num,
});
type SearchRow = z.infer<typeof SearchRow>;

export function rowsOf(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  const wrapped = z.object({ data: z.array(z.unknown()) }).safeParse(result);
  return wrapped.success ? wrapped.data.data : [];
}

const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ------------------------------------------------------------------ */
/* Explanations: factual, derived only from the row and the spec       */
/* ------------------------------------------------------------------ */

function featureSource(r: SearchRow, key: keyof typeof FEATURES): { text: string; source: MatchReason['source'] } | null {
  const f = FEATURES[key];
  const listed = f.listed.find((l) => r.listed_json.includes(l));
  const described = f.described.find((d) => r.described_json.includes(d));
  if (described && !listed) {
    return {
      text: `${described.replace('Ski-in/Ski-out', 'Ski-in/ski-out')} discovered in the property description`,
      source: r.enriched ? 'ai_description' : 'description',
    };
  }
  if (listed) return { text: `${listed} listed in the amenities`, source: 'amenities' };
  return null;
}

function explain(r: SearchRow, spec: SearchSpec): { reasons: MatchReason[]; evidence: PropertyResult['evidence'] } {
  const reasons: MatchReason[] = [];
  const cap = effectiveNightlyCap(spec);
  if (spec.travellers) reasons.push({ kind: 'requirement', text: `Sleeps ${r.max_guests}, room for your party of ${spec.travellers}`, source: 'listing' });
  if (cap) reasons.push({ kind: 'requirement', text: `${money(r.price)} a night, within your ${money(cap)} limit`, source: 'listing' });
  if (spec.minBedrooms) reasons.push({ kind: 'requirement', text: `${r.bedrooms} bedrooms`, source: 'listing' });
  if (spec.destinations.length || spec.countries.length || spec.continents.length) {
    reasons.push({ kind: 'requirement', text: `In ${r.destination}, ${r.country}${spec.region ? ` (${spec.region})` : ''}`, source: 'listing' });
  }
  for (const group of spec.requiredFeatures) {
    const hit = group.map((k) => featureSource(r, k)).find((x) => x !== null);
    if (hit) reasons.push({ kind: 'requirement', ...hit });
  }
  for (const k of spec.preferredFeatures) {
    const hit = featureSource(r, k);
    if (hit) reasons.push({ kind: 'preference', ...hit });
  }
  const evidence: PropertyResult['evidence'] = [];
  if (spec.climate === 'warm' && r.is_warm && r.warm_quote) {
    reasons.push({ kind: spec.climateRequired ? 'requirement' : 'preference', text: `${r.destination}'s guide describes warm winter weather`, source: 'guide' });
    evidence.push({ label: `${r.destination} travel guide`, quote: r.warm_quote });
  }
  if (spec.climate === 'snow' && r.is_snow && r.snow_quote) {
    reasons.push({ kind: spec.climateRequired ? 'requirement' : 'preference', text: `${r.destination}'s guide describes snowy winters`, source: 'guide' });
    evidence.push({ label: `${r.destination} travel guide`, quote: r.snow_quote });
  }
  if (spec.festive && r.is_festive && r.festive_quote) {
    const december = /december/i.test(r.festive_quote) ? ' (a December tradition)' : '';
    reasons.push({ kind: spec.festive === 'required' ? 'requirement' : 'preference', text: `${r.festive_name ?? 'Christmas festivities'} in the ${r.destination} guide${december}`, source: 'guide' });
    evidence.push({ label: r.festive_name ?? `${r.destination} travel guide`, quote: r.festive_quote });
  }
  if (spec.interests.length && r.interest_hits > 0) {
    reasons.push({
      kind: spec.interestsRequired ? 'requirement' : 'preference',
      text: r.interest_name
        ? r.interest_hits > 1
          ? `${r.interest_name} and ${r.interest_hits - 1} more ${r.interest_hits === 2 ? 'highlight' : 'highlights'} for your interests`
          : `${r.interest_name}, a guide highlight for your interests`
        : `The ${r.destination} guide mentions your interests`,
      source: 'guide',
    });
    if (r.interest_quote && r.interest_name) evidence.push({ label: r.interest_name, quote: r.interest_quote });
  }
  if (spec.styles.length && r.holiday_suitability && spec.styles.some((s) => HOLIDAY_STYLES[s].suitability === r.holiday_suitability)) {
    reasons.push({ kind: 'preference', text: `Suited to a ${r.holiday_suitability} (AI classification of the listing)`, source: 'ai_description' });
  }
  return { reasons, evidence };
}

function toResult(r: SearchRow, spec: SearchSpec): PropertyResult {
  const { reasons, evidence } = explain(r, spec);
  return {
    propertyId: r.property_id,
    title: r.title,
    propertyType: r.property_type,
    destination: r.destination,
    country: r.country,
    continent: r.continent,
    price: r.price,
    maxGuests: r.max_guests,
    bedrooms: r.bedrooms,
    bathrooms: r.bathrooms,
    reviewCount: r.review_count,
    avgRating: r.review_count > 0 ? r.avg_rating : null,
    listed: r.listed_json,
    described: r.described_json,
    enriched: r.enriched,
    marketingDescription: r.marketing_description,
    holidaySuitability: r.holiday_suitability,
    reasons,
    evidence,
  };
}

/* ------------------------------------------------------------------ */
/* No-result alternatives                                              */
/* ------------------------------------------------------------------ */

const RelaxRow = z.object({
  n_all: num, n_without_guests: num, max_guests_available: optNum, n_without_price: num, min_price_available: optNum,
  n_without_bedrooms: num, n_without_place: num, n_without_type: num, n_without_features: num,
  n_without_exclusions: num, n_without_climate: num, n_without_festive: num, n_without_interests: num, n_without_rating: num,
});

function alternatives(row: z.infer<typeof RelaxRow>, spec: SearchSpec): Alternative[] {
  const chips = specChips(spec);
  const chipLabel = (prefix: string) => chips.filter((c) => c.key.startsWith(prefix)).map((c) => c.label).join(' + ');
  const cap = effectiveNightlyCap(spec);
  const out: Alternative[] = [];
  const add = (constraint: ConstraintKey, active: boolean, count: number, label: string, detail: string) => {
    if (active && count > 0) out.push({ constraint, count, label, detail });
  };
  add('guests', !!spec.travellers, row.n_without_guests, `Fewer than ${spec.travellers ?? ''} guests`,
    `${row.n_without_guests} ${row.n_without_guests === 1 ? 'stay' : 'stays'} meet everything else, but the largest sleeps ${row.max_guests_available ?? '—'}.`);
  add('price', !!cap, row.n_without_price, `Above ${cap ? money(cap) : ''} a night`,
    `${row.n_without_price} ${row.n_without_price === 1 ? 'stay' : 'stays'} meet everything else, from ${row.min_price_available ? money(row.min_price_available) : '—'} a night.`);
  add('features', spec.requiredFeatures.length > 0, row.n_without_features, `Without ${chipLabel('requiredFeatures')}`,
    `${row.n_without_features} ${row.n_without_features === 1 ? 'stay meets' : 'stays meet'} everything else.`);
  add('place', spec.destinations.length + spec.countries.length + spec.continents.length + spec.excludeDestinations.length > 0, row.n_without_place,
    `Outside ${spec.region ?? (chipLabel('destinations') || chipLabel('countries') || chipLabel('continents') || 'the chosen places')}`,
    `${row.n_without_place} ${row.n_without_place === 1 ? 'stay' : 'stays'} elsewhere meet everything else.`);
  add('type', spec.propertyTypes.length + spec.excludePropertyTypes.length > 0, row.n_without_type, `Other kinds of stay than ${chipLabel('propertyTypes') || 'the chosen type'}`,
    `${row.n_without_type} ${row.n_without_type === 1 ? 'stay' : 'stays'} of other kinds meet everything else.`);
  add('bedrooms', !!spec.minBedrooms, row.n_without_bedrooms, 'Fewer bedrooms', `${row.n_without_bedrooms} stays with fewer bedrooms meet everything else.`);
  add('climate', spec.climateRequired, row.n_without_climate, spec.climate === 'warm' ? 'Not guaranteed warm' : 'Not guaranteed snowy',
    `${row.n_without_climate} stays meet everything else in places whose guides don't confirm that weather.`);
  add('festive', spec.festive === 'required', row.n_without_festive, 'Without Christmas festivities', `${row.n_without_festive} stays meet everything else.`);
  add('interests', spec.interestsRequired, row.n_without_interests, 'Without the requested activities', `${row.n_without_interests} stays meet everything else.`);
  add('exclusions', spec.excludedFeatures.length > 0, row.n_without_exclusions, 'Allow excluded features', `${row.n_without_exclusions} stays meet everything else.`);
  add('rating', !!spec.minRating, row.n_without_rating, 'Lower rating', `${row.n_without_rating} stays meet everything else.`);
  return out.sort((a, b) => b.count - a.count);
}

/* ------------------------------------------------------------------ */
/* Entry point                                                         */
/* ------------------------------------------------------------------ */

const cache = new Map<string, { at: number; value: SearchResponse }>();
const TTL_MS = 10 * 60 * 1000;

export async function searchProperties(
  run: RunQuery,
  principal: string,
  spec: SearchSpec,
  sort: SortKey,
  page: number,
  pageSize: number,
): Promise<SearchResponse> {
  const key = JSON.stringify([principal, spec, sort, page, pageSize]);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  const params = specParams(spec);
  const raw = await run(querySql('search_properties'), {
    ...params,
    sort: sql.string(sort),
    lim: sql.int(pageSize),
    off: sql.int(page * pageSize),
  });
  const rows = rowsOf(raw).map((r) => SearchRow.parse(r));
  const total = rows[0]?.total ?? 0;
  let alts: Alternative[] = [];
  let limiting: string[] = [];
  if (total === 0 && page === 0) {
    const relax = rowsOf(await run(querySql('search_relaxations'), params)).map((r) => RelaxRow.parse(r))[0];
    if (relax) {
      alts = alternatives(relax, spec);
      limiting = alts.map((a) => a.constraint);
    }
  }
  const value: SearchResponse = { total, results: rows.map((r) => toResult(r, spec)), alternatives: alts, limitingConstraints: limiting };
  cache.set(key, { at: Date.now(), value });
  if (cache.size > 300) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return value;
}
