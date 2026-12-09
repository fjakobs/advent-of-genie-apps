import { z } from 'zod';
import { fetchJson } from './fetch-or-throw';

const aiMeta = z.object({ model: z.string(), latencyMs: z.number(), totalTokens: z.number().nullable() }).nullable().optional();

export const extractionSchema = z.object({
  summary: z.string(),
  product_names: z.array(z.string()),
  brands: z.array(z.string()),
  manufacturers: z.array(z.string()),
  model_numbers: z.array(z.string()),
  identifiers: z.array(z.string()),
  product_type: z.string(),
  hazard_mechanism: z.string(),
  distinguishing_features: z.array(z.string()),
  search_terms: z.array(z.string()),
  meta: aiMeta,
});
export type Extraction = z.infer<typeof extractionSchema>;

export const verdict = z.enum(['confirmed', 'potential', 'unaffected']);
export type Verdict = z.infer<typeof verdict>;

export const matchedSchema = z.object({
  product_id: z.string(),
  product_name: z.string(),
  category: z.string(),
  subcategory: z.string(),
  manufacturer: z.string(),
  brand: z.string(),
  model_number: z.string(),
  description: z.string(),
  verdict,
  confidence: z.number(),
  evidence: z.array(z.object({ signal: z.string(), catalog: z.string(), recall: z.string(), supports: z.boolean() })),
  reasoning: z.string(),
});
export type Matched = z.infer<typeof matchedSchema>;

export const matchesSchema = z.object({
  products: z.array(matchedSchema),
  candidatesSearched: z.number(),
  terms: z.array(z.string()),
  sqlMs: z.number(),
  meta: aiMeta,
});
export type Matches = z.infer<typeof matchesSchema>;

export const impactSchema = z.object({
  products: z.array(
    z.object({
      product_id: z.string(),
      product_name: z.string(),
      verdict,
      on_hand: z.number(),
      warehouses: z.number(),
      in_transit_units: z.number(),
      in_transit_shipments: z.number(),
      pending_units: z.number(),
      delivered_units: z.number(),
    }),
  ),
  warehouses: z.array(
    z.object({
      warehouse_id: z.string(),
      warehouse_name: z.string(),
      region: z.string(),
      specialization: z.string(),
      confirmed_on_hand: z.number(),
      potential_on_hand: z.number(),
      in_transit_units: z.number(),
      in_transit_shipments: z.number(),
      pending_units: z.number(),
      pending_shipments: z.number(),
      delivered_units: z.number(),
      lots: z.array(z.string()),
    }),
  ),
  inTransit: z.array(
    z.object({
      shipment_id: z.string(),
      tracking_number: z.string(),
      product_id: z.string(),
      product_name: z.string(),
      warehouse_id: z.string(),
      quantity: z.number(),
      destination_region: z.string(),
      delivery_method: z.string(),
      ship_date: z.string(),
    }),
  ),
  totals: z.object({
    confirmed_products: z.number(),
    potential_products: z.number(),
    confirmed_on_hand: z.number(),
    potential_on_hand: z.number(),
    in_transit_units: z.number(),
    in_transit_shipments: z.number(),
    pending_units: z.number(),
    delivered_units: z.number(),
    warehouses_affected: z.number(),
  }),
  sqlMs: z.number().optional(),
});
export type Impact = z.infer<typeof impactSchema>;

export const actionSchema = z.object({
  id: z.string(),
  seq: z.number(),
  priority: z.string(),
  kind: z.string(),
  title: z.string(),
  detail: z.string(),
  rationale: z.string().nullable(),
  quantity: z.number(),
  status: z.string(),
  approved_by: z.string().nullable(),
  approved_at: z.string().nullable(),
  completed_at: z.string().nullable(),
  result: z.unknown(),
});
export type Action = z.infer<typeof actionSchema>;

export const slackResultSchema = z.object({
  ok: z.boolean(),
  error: z.string().optional(),
  channel: z.string().optional(),
  connection: z.string().optional(),
  toolName: z.string().optional(),
  responseText: z.string().optional(),
  permalink: z.string().nullable().optional(),
  steps: z.array(z.string()).optional(),
  message: z.string().optional(),
});

export const incidentSchema = z.object({
  recallId: z.number(),
  phase: z.string(),
  extraction: extractionSchema.nullable().catch(null),
  matches: matchesSchema.nullable().catch(null),
  impact: impactSchema.nullable().catch(null),
  plan: z.object({ headline: z.string(), summary: z.string(), meta: aiMeta }).nullable().catch(null),
  updatedAt: z.string().nullable(),
  actions: z.array(actionSchema),
  events: z.array(z.object({ id: z.number(), at: z.string(), kind: z.string(), actor: z.string().nullable(), message: z.string() })),
});
export type Incident = z.infer<typeof incidentSchema>;

const base = (id: number) => `/api/recall/incidents/${id}`;
const post = (body?: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body ?? {}),
});
const fail = (what: string) => (r: Response) => `${what} failed (HTTP ${r.status}).`;

export const api = {
  config: () =>
    fetchJson(
      '/api/recall/config',
      undefined,
      z.object({ slackConnection: z.string().nullable(), slackChannel: z.string().nullable(), model: z.string().nullable(), user: z.string().nullable() }),
      fail('Loading settings'),
    ),
  incident: (id: number) => fetchJson(base(id), undefined, incidentSchema, fail('Loading incident')),
  extract: (id: number) => fetchJson(`${base(id)}/extract`, post(), extractionSchema, fail('AI extraction')),
  match: (id: number) => fetchJson(`${base(id)}/match`, post(), matchesSchema, fail('Catalog match')),
  impact: (id: number) => fetchJson(`${base(id)}/impact`, post(), impactSchema, fail('Impact trace')),
  plan: (id: number) => fetchJson(`${base(id)}/plan`, post(), incidentSchema, fail('Response plan')),
  approve: (id: number, actionIds: string[]) => fetchJson(`${base(id)}/approve`, post({ actionIds }), incidentSchema, fail('Approval')),
  execute: (id: number) => fetchJson(`${base(id)}/execute`, post(), incidentSchema, fail('Carrying out actions')),
  slack: (id: number) => fetchJson(`${base(id)}/slack`, post(), incidentSchema, fail('Slack publish')),
  reset: (id: number) => fetchJson(`${base(id)}/reset`, post(), incidentSchema, fail('Reset')),
};
