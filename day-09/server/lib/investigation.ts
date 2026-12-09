import { z } from 'zod';
import { chatJson, type AiCallMeta } from './ai';
import type { WsPost } from './security';
import type { CatalogCandidate, RecallProductRow, RecallRow, getImpact } from './warehouse';

const strList = z.array(z.string()).default([]);

export const extractionSchema = z.object({
  summary: z.string(),
  product_names: strList,
  brands: strList,
  manufacturers: strList,
  model_numbers: strList,
  identifiers: strList,
  product_type: z.string().default(''),
  hazard_mechanism: z.string().default(''),
  distinguishing_features: strList,
  search_terms: strList,
});
export type Extraction = z.infer<typeof extractionSchema>;

function recallBrief(recall: RecallRow, products: RecallProductRow[]) {
  return JSON.stringify(
    {
      recall_number: recall.recall_number,
      title: recall.title,
      description: recall.description.slice(0, 2500),
      hazards: recall.hazards.slice(0, 1200),
      manufacturers: recall.manufacturers,
      importers: recall.importers,
      retailers: recall.retailers.slice(0, 600),
      product_upcs: recall.product_upcs,
      products: products.map((p) => ({ name: p.product_name, type: p.product_type, model: p.product_model, units: p.number_of_units })),
    },
    null,
    1,
  );
}

export async function extractIdentifiers(post: WsPost, recall: RecallRow, products: RecallProductRow[]) {
  const system =
    'You are a product-safety analyst. Extract the identifiers that let a retailer find a recalled product in its own catalog. ' +
    'Use only facts stated in the official recall text. Reply with one JSON object and nothing else.';
  const user = `Official CPSC recall:\n${recallBrief(recall, products)}\n\nReturn JSON with keys:
summary (one plain sentence: what product, what hazard),
product_names (names as written in the recall),
brands, manufacturers (include firm names, "dba" names and obvious spelling variants such as "CHE-US" / "CHE US"),
model_numbers, identifiers (UPCs, date codes, ASINs, lot or batch codes printed on product),
product_type (short noun phrase),
hazard_mechanism (the physical feature that causes the hazard, short),
distinguishing_features (2-5 short visual or construction details),
search_terms (6-10 short lowercase words or phrases to keyword-search a toy catalog: brand variants, distinctive product nouns, hazard component words; no generic words like "toy" or "kids").`;
  return chatJson(post, extractionSchema, system, user, 1200);
}

export const verdictSchema = z.enum(['confirmed', 'potential', 'unaffected']);
export const matchSchema = z.object({
  results: z.array(
    z.object({
      product_id: z.string(),
      verdict: verdictSchema,
      confidence: z.number().min(0).max(100),
      evidence: z
        .array(
          z.object({
            signal: z.string(),
            catalog: z.string(),
            recall: z.string(),
            supports: z.boolean(),
          }),
        )
        .default([]),
      reasoning: z.string(),
    }),
  ),
});

export interface MatchedProduct extends CatalogCandidate {
  verdict: z.infer<typeof verdictSchema>;
  confidence: number;
  evidence: { signal: string; catalog: string; recall: string; supports: boolean }[];
  reasoning: string;
}

export async function classifyCandidates(post: WsPost, extraction: Extraction, recall: RecallRow, candidates: CatalogCandidate[]) {
  const system =
    "You match an official product recall against a toy distributor's internal catalog, whose descriptions are often reworded, abbreviated or incomplete. " +
    'Be careful and conservative: a wrong "unaffected" lets a dangerous toy reach a child. Reply with one JSON object and nothing else.';
  const catalog = candidates.map((c) => ({
    product_id: c.product_id,
    name: c.product_name,
    manufacturer: c.manufacturer,
    brand: c.brand,
    model_number: c.model_number || null,
    category: `${c.category} / ${c.subcategory}`,
    material: c.material,
    description: c.description,
  }));
  const user = `Recall ${recall.recall_number}: ${recall.title}
Extracted identifiers: ${JSON.stringify(extraction)}

Catalog candidates:
${JSON.stringify(catalog, null, 1)}

Classify EVERY candidate:
- "confirmed": same brand/manufacturer (allowing reformatted names, abbreviations, legal-entity suffixes) AND same product line and hazard component.
- "potential": the hazard mechanism or product design is similar but brand, model or line cannot be confirmed from the catalog data; needs human review.
- "unaffected": a different product line, or the record states the hazardous feature is absent.
Return {"results":[{"product_id","verdict","confidence" (0-100),"evidence":[2-4 items {"signal" (e.g. "Brand","Manufacturer","Product line","Hazard component","Model"),"catalog" (value in catalog),"recall" (value in recall),"supports" (true if it supports this product being the recalled one)}],"reasoning" (one short sentence)}]}`;
  const { data, meta } = await chatJson(post, matchSchema, system, user, 4000);
  const byId = new Map(data.results.map((r) => [r.product_id, r]));
  const matched: MatchedProduct[] = candidates.map((c) => {
    const r = byId.get(c.product_id);
    return {
      ...c,
      verdict: r?.verdict ?? 'potential',
      confidence: r?.confidence ?? 0,
      evidence: r?.evidence ?? [],
      reasoning: r?.reasoning ?? 'The model returned no verdict for this product; review it manually.',
    };
  });
  const order = { confirmed: 0, potential: 1, unaffected: 2 };
  matched.sort((a, b) => order[a.verdict] - order[b.verdict] || b.confidence - a.confidence);
  return { matched, meta };
}

type ImpactData = Awaited<ReturnType<typeof getImpact>>;

export function summarizeImpact(data: ImpactData, matched: MatchedProduct[]) {
  const verdictOf = new Map(matched.map((m) => [m.product_id, m.verdict]));
  const nameOf = new Map(matched.map((m) => [m.product_id, m.product_name]));
  const flagged = matched.filter((m) => m.verdict !== 'unaffected');

  const products = flagged.map((m) => {
    const inv = data.inventory.filter((i) => i.product_id === m.product_id);
    const sh = data.shipments.filter((s) => s.product_id === m.product_id);
    const sum = (st: string[]) => sh.filter((s) => st.includes(s.status)).reduce((a, s) => a + s.units, 0);
    return {
      product_id: m.product_id,
      product_name: m.product_name,
      verdict: m.verdict,
      on_hand: inv.reduce((a, i) => a + i.on_hand, 0),
      warehouses: new Set(inv.filter((i) => i.on_hand > 0).map((i) => i.warehouse_id)).size,
      in_transit_units: sum(['in_transit']),
      in_transit_shipments: sh.filter((s) => s.status === 'in_transit').reduce((a, s) => a + s.shipments, 0),
      pending_units: sum(['preparing', 'at_warehouse']),
      delivered_units: sum(['delivered']),
    };
  });

  const warehouses = data.warehouses
    .map((w) => {
      const inv = data.inventory.filter((i) => i.warehouse_id === w.warehouse_id);
      const sh = data.shipments.filter((s) => s.warehouse_id === w.warehouse_id && verdictOf.get(s.product_id) === 'confirmed');
      const units = (st: string[]) => sh.filter((s) => st.includes(s.status)).reduce((a, s) => a + s.units, 0);
      const count = (st: string[]) => sh.filter((s) => st.includes(s.status)).reduce((a, s) => a + s.shipments, 0);
      return {
        ...w,
        confirmed_on_hand: inv.filter((i) => verdictOf.get(i.product_id) === 'confirmed').reduce((a, i) => a + i.on_hand, 0),
        potential_on_hand: inv.filter((i) => verdictOf.get(i.product_id) === 'potential').reduce((a, i) => a + i.on_hand, 0),
        in_transit_units: units(['in_transit']),
        in_transit_shipments: count(['in_transit']),
        pending_units: units(['preparing', 'at_warehouse']),
        pending_shipments: count(['preparing', 'at_warehouse']),
        delivered_units: units(['delivered']),
        lots: [...new Set(inv.filter((i) => verdictOf.get(i.product_id) === 'confirmed').flatMap((i) => i.lots.split(', ').filter(Boolean)))],
      };
    })
    .filter((w) => w.confirmed_on_hand + w.potential_on_hand + w.in_transit_units + w.pending_units + w.delivered_units > 0)
    .sort((a, b) => b.confirmed_on_hand + b.in_transit_units - (a.confirmed_on_hand + a.in_transit_units));

  const inTransit = data.inTransit
    .filter((s) => verdictOf.get(s.product_id) === 'confirmed')
    .map((s) => ({ ...s, product_name: nameOf.get(s.product_id) ?? s.product_id }));

  const confirmed = products.filter((p) => p.verdict === 'confirmed');
  const totals = {
    confirmed_products: confirmed.length,
    potential_products: products.length - confirmed.length,
    confirmed_on_hand: confirmed.reduce((a, p) => a + p.on_hand, 0),
    potential_on_hand: products.filter((p) => p.verdict === 'potential').reduce((a, p) => a + p.on_hand, 0),
    in_transit_units: confirmed.reduce((a, p) => a + p.in_transit_units, 0),
    in_transit_shipments: confirmed.reduce((a, p) => a + p.in_transit_shipments, 0),
    pending_units: confirmed.reduce((a, p) => a + p.pending_units, 0),
    delivered_units: confirmed.reduce((a, p) => a + p.delivered_units, 0),
    warehouses_affected: warehouses.filter((w) => w.confirmed_on_hand + w.in_transit_units + w.pending_units > 0).length,
  };
  return { products, warehouses, inTransit, totals };
}
export type Impact = ReturnType<typeof summarizeImpact>;

export interface ActionDraft {
  id: string;
  kind: 'quarantine' | 'intercept' | 'hold_dispatch' | 'review_hold' | 'household_notice' | 'notify_slack';
  title: string;
  detail: string;
  warehouse_id: string | null;
  quantity: number;
}

const fmt = (n: number) => n.toLocaleString('en-US');

export function draftActions(recallId: number, impact: Impact): ActionDraft[] {
  const out: ActionDraft[] = [];
  const id = (s: string) => `${recallId}-${s}`;
  const list = (rows: { warehouse_name: string; v: number }[]) =>
    rows
      .filter((r) => r.v > 0)
      .sort((a, b) => b.v - a.v)
      .map((r) => `${r.warehouse_name} ${fmt(r.v)}`)
      .join(' · ');
  const ws = impact.warehouses;
  const transitCenters = ws.filter((w) => w.in_transit_units > 0);
  if (impact.totals.in_transit_units > 0)
    out.push({
      id: id('intercept'),
      kind: 'intercept',
      title: `Intercept ${impact.totals.in_transit_shipments} dispatched shipments (${fmt(impact.totals.in_transit_units)} units)`,
      detail: `Recall sleighs to origin before delivery. ${list(transitCenters.map((w) => ({ warehouse_name: w.warehouse_name, v: w.in_transit_units })))}`,
      warehouse_id: null,
      quantity: impact.totals.in_transit_units,
    });
  const pendingCenters = ws.filter((w) => w.pending_units > 0);
  if (impact.totals.pending_units > 0)
    out.push({
      id: id('hold'),
      kind: 'hold_dispatch',
      title: `Stop ${pendingCenters.reduce((a, w) => a + w.pending_shipments, 0)} queued shipments (${fmt(impact.totals.pending_units)} units)`,
      detail: `Being prepared or staged at the dock. ${list(pendingCenters.map((w) => ({ warehouse_name: w.warehouse_name, v: w.pending_units })))}`,
      warehouse_id: null,
      quantity: impact.totals.pending_units,
    });
  const stockCenters = ws.filter((w) => w.confirmed_on_hand > 0);
  if (impact.totals.confirmed_on_hand > 0)
    out.push({
      id: id('quarantine'),
      kind: 'quarantine',
      title: `Quarantine ${fmt(impact.totals.confirmed_on_hand)} units in ${stockCenters.length} distribution centers`,
      detail: `Lock confirmed stock out of picking. ${list(stockCenters.map((w) => ({ warehouse_name: w.warehouse_name, v: w.confirmed_on_hand })))}`,
      warehouse_id: null,
      quantity: impact.totals.confirmed_on_hand,
    });
  const potential = impact.products.filter((p) => p.verdict === 'potential');
  if (potential.length)
    out.push({
      id: id('review'),
      kind: 'review_hold',
      title: `Precautionary hold on ${potential.length} look-alike product${potential.length > 1 ? 's' : ''} pending review`,
      detail: `${potential.map((p) => p.product_name).join('; ')}. ${fmt(impact.totals.potential_on_hand)} units on hand.`,
      warehouse_id: null,
      quantity: impact.totals.potential_on_hand,
    });
  if (impact.totals.delivered_units > 0)
    out.push({
      id: id('households'),
      kind: 'household_notice',
      title: `Prepare household notices for ${fmt(impact.totals.delivered_units)} delivered units`,
      detail: 'Share the official CPSC remedy with households that already received the toy.',
      warehouse_id: null,
      quantity: impact.totals.delivered_units,
    });
  const managers = ws.filter((w) => w.confirmed_on_hand + w.in_transit_units + w.pending_units > 0).length;
  out.push({
    id: id('slack'),
    kind: 'notify_slack',
    title: `Notify ${managers} warehouse manager${managers === 1 ? '' : 's'} in Slack`,
    detail: 'Publish the incident notice with the CPSC source, affected quantities and required actions to the test channel.',
    warehouse_id: null,
    quantity: impact.totals.confirmed_on_hand + impact.totals.in_transit_units + impact.totals.pending_units,
  });
  return out;
}

export const planSchema = z.object({
  headline: z.string(),
  summary: z.string(),
  actions: z.array(
    z.object({
      id: z.string(),
      priority: z.enum(['P1', 'P2', 'P3']),
      order: z.number(),
      rationale: z.string(),
    }),
  ),
});

export async function prioritizePlan(post: WsPost, recall: RecallRow, extraction: Extraction, impact: Impact, drafts: ActionDraft[]) {
  const system =
    "You are the incident commander for a toy distributor's product-recall response. Prioritize containment actions by risk to children " +
    'and urgency (dispatched stock first, then stock about to ship, then stored stock, then communications). Reply with one JSON object and nothing else.';
  const user = `Recall ${recall.recall_number}: ${recall.title}
Hazard: ${extraction.hazard_mechanism || recall.hazards.slice(0, 300)}
Totals: ${JSON.stringify(impact.totals)}
Candidate actions (ids are fixed, do not invent new ones):
${JSON.stringify(drafts.map((d) => ({ id: d.id, kind: d.kind, title: d.title, quantity: d.quantity })), null, 1)}

Return {"headline" (max 12 words, the situation in plain words),"summary" (2 sentences: what is at risk and the containment approach),"actions":[{"id","priority" ("P1" immediate, "P2" today, "P3" follow-up),"order" (1 = first),"rationale" (one short sentence)}]} covering every id.`;
  return chatJson(post, planSchema, system, user, 1200);
}

export type { AiCallMeta };
