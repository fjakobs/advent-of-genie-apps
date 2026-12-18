import { sql } from '@databricks/appkit';
import { z } from 'zod';
import { specChips } from '../shared/chips';
import {
  FEATURES,
  INTERESTS,
  accommodationEstimate,
  type Brochure,
  type SearchSpec,
  type TripDetails,
} from '../shared/travel';
import { chatJson, chatText } from './llm';
import { querySql, rowsOf, type RunQuery } from './search';

/* ------------------------------------------------------------------ */
/* Source data                                                         */
/* ------------------------------------------------------------------ */

const optStr = z.union([z.string(), z.number(), z.null(), z.undefined()]).transform((v) => (v == null || v === '' ? null : String(v)));
const optNum = z.union([z.string(), z.number(), z.null(), z.undefined()]).transform((v) => (v == null || v === '' ? null : Number(v)));
const jsonList = z.unknown().transform((v) => {
  let value = v;
  if (typeof v === 'string') {
    try { value = JSON.parse(v); } catch { return []; }
  }
  const p = z.array(z.unknown()).safeParse(value);
  return p.success ? p.data : [];
});

const DetailRow = z.object({
  property_id: z.coerce.number(), title: z.string(), property_type: z.string(), description: optStr,
  price: z.coerce.number(), max_guests: z.coerce.number(), bedrooms: z.coerce.number(), bathrooms: z.coerce.number(),
  destination: z.string(), country: z.string(), review_count: z.coerce.number(), avg_rating: optNum,
  amenities_json: jsonList, described_json: jsonList,
  marketing_description: optStr,
});
export type DetailRow = z.infer<typeof DetailRow>;

const FactRow = z.object({ fact_type: z.string(), name: z.string(), detail: optStr, evidence_quote: z.string() });
type FactRow = z.infer<typeof FactRow>;

const GuideRow = z.object({ guide_md: optStr });

export async function loadContext(run: RunQuery, propertyId: number) {
  const detail = rowsOf(await run(querySql('property_detail'), { property_id: sql.bigint(propertyId) })).map((r) => DetailRow.parse(r))[0];
  if (!detail) return null;
  const [factsRaw, guideRaw] = await Promise.all([
    run(querySql('destination_facts'), { destination: sql.string(detail.destination) }),
    run(querySql('destination_guide'), { destination: sql.string(detail.destination) }),
  ]);
  const facts = rowsOf(factsRaw).map((r) => FactRow.parse(r));
  const guide = rowsOf(guideRaw).map((r) => GuideRow.parse(r))[0]?.guide_md ?? '';
  return { detail, facts, guide };
}

const amenityNames = (d: DetailRow) =>
  d.amenities_json.flatMap((a) => {
    const p = z.object({ name: z.string() }).safeParse(a);
    return p.success ? [p.data.name] : [];
  });
const describedNames = (d: DetailRow) => d.described_json.flatMap((a) => (typeof a === 'string' ? [a] : []));

/** Verbatim sentences from the original guide, used when no verified facts exist. */
function guideSentences(md: string, spec: SearchSpec): string[] {
  const text = md.replace(/[#*_>`]/g, ' ').replace(/\s+/g, ' ');
  const sentences = text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 40 && s.length < 320);
  const terms = [...spec.interests.flatMap((k) => INTERESTS[k].terms), 'winter', 'december', 'january', 'christmas', 'beach', 'ski', 'museum', 'old town'];
  const scored = sentences.map((s, i) => ({ s, i, score: terms.filter((t) => s.toLowerCase().includes(t)).length }));
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 36).map((x) => x.s);
}

type Source = { ref: string; label: string; quote: string; kind: string };

function buildSources(facts: FactRow[], guide: string, spec: SearchSpec): Source[] {
  if (facts.length > 0) {
    return facts.slice(0, 60).map((f, i) => ({ ref: `F${i + 1}`, label: f.name, quote: f.evidence_quote, kind: f.fact_type }));
  }
  return guideSentences(guide, spec).map((s, i) => ({ ref: `G${i + 1}`, label: 'Destination guide', quote: s, kind: 'guide' }));
}

/* ------------------------------------------------------------------ */
/* AI brochure                                                         */
/* ------------------------------------------------------------------ */

const CATEGORIES = ['snow', 'wellness', 'christmas', 'culture', 'scenic', 'beach', 'food', 'adventure', 'city'] as const;
const DAY_CATEGORIES = ['arrival', ...CATEGORIES, 'departure'] as const;

const ModelBrochure = z.object({
  title: z.string().min(3).max(80),
  subtitle: z.string().min(3).max(160),
  homeIntro: z.string().min(10).max(700),
  homeReasons: z.array(z.string().max(200)).min(1).max(5),
  destinationIntro: z.string().min(10).max(900),
  highlights: z.array(z.object({ text: z.string().max(300), ref: z.string().nullable().optional() })).min(1).max(5),
  experiences: z.array(z.object({
    title: z.string().max(80),
    category: z.string(),
    description: z.string().max(400),
    ref: z.string().nullable().optional(),
  })).min(2).max(6),
  itinerary: z.array(z.object({
    day: z.number(),
    title: z.string().max(80),
    plan: z.string().max(500),
    category: z.string(),
    ref: z.string().nullable().optional(),
  })).min(1).max(10),
  closing: z.string().max(300),
});

const asCategory = (c: string) => CATEGORIES.find((x) => x === c) ?? 'scenic';
const asDayCategory = (c: string) => DAY_CATEGORIES.find((x) => x === c) ?? 'scenic';

function propertyFacts(d: DetailRow, trip: TripDetails) {
  const est = accommodationEstimate(d.price, trip.nights, trip.travellers);
  return {
    title: d.title,
    type: d.property_type,
    location: `${d.destination}, ${d.country}`,
    pricePerNight: d.price,
    sleeps: d.max_guests,
    bedrooms: d.bedrooms,
    bathrooms: d.bathrooms,
    listedAmenities: amenityNames(d),
    featuresFoundInDescription: describedNames(d),
    reviews: d.review_count > 0 ? `${d.avg_rating?.toFixed(2)} average from ${d.review_count} reviews` : 'no reviews yet',
    marketingDescription: d.marketing_description,
    accommodationTotal: est.total,
  };
}

export async function generateBrochure(input: {
  query: string;
  spec: SearchSpec;
  trip: TripDetails;
  detail: DetailRow;
  facts: FactRow[];
  guide: string;
}, complete?: (system: string, user: string) => Promise<unknown>): Promise<{ brochure: Brochure; sources: Source[] }> {
  const { query, spec, trip, detail, facts, guide } = input;
  const sources = buildSources(facts, guide, spec);
  const days = Math.min(trip.nights + 1, 8);
  const system = `You are the senior editor of a luxury boutique travel agency writing a personalised holiday brochure for Santa's elves, who are finally on holiday after Christmas.
Write warm, elegant, concise magazine prose (British-leaning, no emoji, no exclamation marks in titles).
Grounding rules — these are strict:
- Property claims may only use the PROPERTY facts given. Never add amenities, views, distances, or services not listed.
- Destination claims must come from the numbered SOURCES. Every highlight, experience or day that names a place, event, landmark or activity MUST set "ref" to that source's ref (e.g. "F3"). Use null only for generic suggestions with no named place (e.g. "a slow breakfast"). Never write refs inside the prose.
- Prefer the source's own name for places and events so travellers can find it in the guide.
- Never invent businesses, restaurant names, opening hours, event dates, prices, transport or weather forecasts.
- Respect the season: the stay is ${trip.season}. Skip sources that only apply to another season (for example summer hiking in a ski town). A December festivity must be described as a December tradition, not something guaranteed after Christmas.
- Itinerary: exactly ${days} days, day 1 is arrival${days > 1 ? ` and day ${days} is departure` : ''}. Itinerary entries are suggestions, phrased as ideas ("Spend the afternoon…"), not bookings.
- category values: experiences use one of ${CATEGORIES.join(', ')}; itinerary days use one of ${DAY_CATEGORIES.join(', ')}.
Reply with one JSON object with keys: title (max 6 words, e.g. "Seven Days in the Snow"), subtitle (one line), homeIntro, homeReasons (2-4 short reasons tied to the traveller's request), destinationIntro, highlights (3-4 of {text, ref}), experiences (3-5 of {title, category, description, ref}), itinerary (${days} of {day, title, plan, category, ref}), closing (one sentence).`;
  const user = JSON.stringify({
    travellerRequest: query,
    requirements: specChips(spec).map((c) => `${c.label}${c.hard ? '' : ' (preference)'}`),
    wantedFeatures: spec.requiredFeatures.flat().concat(spec.preferredFeatures).map((k) => FEATURES[k].label),
    interests: spec.interests.map((k) => INTERESTS[k].label),
    trip: { travellers: trip.travellers, nights: trip.nights, season: trip.season },
    property: propertyFacts(detail, trip),
    sources: sources.map((s) => ({ ref: s.ref, type: s.kind, name: s.label, quote: s.quote })),
  });

  const m = complete ? ModelBrochure.parse(await complete(system, user)) : await chatJson({ system, user, schema: ModelBrochure, maxTokens: 3000, timeoutMs: 70_000 });
  // Prefer the cited source; otherwise link a source whose name the text mentions.
  const named = sources.filter((src) => src.label.length >= 5 && src.label !== 'Destination guide');
  const quoteOf = (ref: string | null | undefined, ...texts: string[]) => {
    const cited = ref ? sources.find((src) => src.ref === ref.replace(/[^FG0-9]/gi, '').toUpperCase()) : undefined;
    if (cited) return cited.quote;
    const hay = texts.join(' ').toLowerCase();
    return named.find((src) => hay.includes(src.label.toLowerCase()))?.quote ?? null;
  };
  const clean = (t: string) => t.replace(/\s*\(?\b(?:ref|source)s?:?\s*[FG]\d+(?:\s*,\s*[FG]\d+)*\)?/gi, '').replace(/\s*\[[FG]\d+\]/g, '').trim();
  const brochure: Brochure = {
    title: clean(m.title),
    subtitle: clean(m.subtitle),
    home: { intro: clean(m.homeIntro), reasons: m.homeReasons.map(clean) },
    destination: { intro: clean(m.destinationIntro), highlights: m.highlights.map((h) => ({ text: clean(h.text), quote: quoteOf(h.ref, h.text) })) },
    experiences: m.experiences.map((e) => ({ title: clean(e.title), category: asCategory(e.category), description: clean(e.description), quote: quoteOf(e.ref, e.title, e.description) })),
    itinerary: m.itinerary
      .slice(0, days)
      .map((d, i) => ({ day: i + 1, title: clean(d.title), plan: clean(d.plan), category: asDayCategory(d.category), quote: quoteOf(d.ref, d.title, d.plan) })),
    closing: clean(m.closing),
    generatedBy: 'ai',
  };
  return { brochure, sources };
}

/* ------------------------------------------------------------------ */
/* Template brochure (no AI): used when the model is unavailable        */
/* ------------------------------------------------------------------ */

const NUMBER_WORDS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

export function templateBrochure(input: { spec: SearchSpec; trip: TripDetails; detail: DetailRow; facts: FactRow[]; guide: string }): Brochure {
  const { spec, trip, detail, facts, guide } = input;
  const nightsWord = NUMBER_WORDS[trip.nights] ?? String(trip.nights);
  const features = [...describedNames(detail), ...amenityNames(detail)].slice(0, 4);
  const attractions = facts.filter((f) => f.fact_type === 'attraction').slice(0, 3);
  const activities = facts.filter((f) => f.fact_type === 'activity' && !/summer/i.test(f.evidence_quote)).slice(0, 4);
  const seasonal = facts.filter((f) => f.fact_type === 'seasonal' || f.fact_type === 'festive').slice(0, 2);
  const fallbackSentences = facts.length ? [] : guideSentences(guide, spec).slice(0, 4);
  const days = Math.min(trip.nights + 1, 8);
  const stops = [...activities, ...attractions];
  return {
    title: `${nightsWord} Nights in ${detail.destination}`,
    subtitle: `A well-deserved escape to ${detail.destination}, ${detail.country}.`,
    home: {
      intro: `${detail.title} sleeps ${detail.max_guests} across ${detail.bedrooms} ${detail.bedrooms === 1 ? 'bedroom' : 'bedrooms'}, at $${detail.price.toFixed(2)} a night.`,
      reasons: [
        ...(spec.travellers ? [`Room for all ${spec.travellers} travellers`] : []),
        ...(features.length ? [`Features include ${features.join(', ').toLowerCase()}`] : []),
        detail.review_count > 0 ? `Rated ${detail.avg_rating?.toFixed(2)} from ${detail.review_count} reviews` : 'A new listing without reviews yet',
      ],
    },
    destination: {
      intro: seasonal[0]?.evidence_quote ?? fallbackSentences[0] ?? `${detail.destination}, ${detail.country}.`,
      highlights: (attractions.length ? attractions : seasonal).map((f) => ({ text: f.name, quote: f.evidence_quote }))
        .concat(fallbackSentences.slice(1).map((s) => ({ text: 'From the destination guide', quote: s }))),
    },
    experiences: stops.slice(0, 4).map((f) => ({ title: f.name, category: 'scenic', description: f.detail ?? f.evidence_quote, quote: f.evidence_quote })),
    itinerary: Array.from({ length: days }, (_, i) => {
      if (i === 0) return { day: 1, title: 'Arrival', plan: `Settle into ${detail.title}.`, category: 'arrival', quote: null };
      if (i === days - 1 && days > 1) return { day: i + 1, title: 'Departure', plan: 'A slow last morning before heading home.', category: 'departure', quote: null };
      const stop = stops[(i - 1) % Math.max(1, stops.length)];
      return stop
        ? { day: i + 1, title: stop.name, plan: `An idea for the day: ${stop.name}.`, category: 'scenic', quote: stop.evidence_quote }
        : { day: i + 1, title: 'At leisure', plan: 'A free day to enjoy the stay.', category: 'scenic', quote: null };
    }),
    closing: 'Your escape awaits.',
    generatedBy: 'template',
  };
}

/* ------------------------------------------------------------------ */
/* Short narrative helpers                                             */
/* ------------------------------------------------------------------ */

export async function matchNarrative(query: string, spec: SearchSpec, detail: DetailRow): Promise<string | null> {
  const system = `You write two short sentences (max 55 words) telling a traveller why this accommodation fits their request.
Only use the facts provided. Do not invent amenities, views, ratings or prices. Mention features found in the description as such. No emoji.`;
  const user = JSON.stringify({
    request: query,
    requirements: specChips(spec).map((c) => c.label),
    property: propertyFacts(detail, { travellers: spec.travellers ?? 2, nights: spec.nights ?? 7, season: spec.season ?? 'after Christmas' }),
  });
  return chatText(system, user, 200);
}

export async function resultsIntro(query: string, summary: string, total: number, top: string[]): Promise<string | null> {
  const system = `You are a boutique travel agent welcoming one of Santa's elves to their personalised shortlist. Write one or two elegant sentences (max 40 words). Mention the number of stays found. Do not invent facts beyond what is given. No emoji, no exclamation marks.`;
  return chatText(system, JSON.stringify({ request: query, interpreted: summary, staysFound: total, topStays: top }), 120);
}
