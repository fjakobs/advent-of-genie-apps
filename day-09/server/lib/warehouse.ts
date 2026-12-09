import { readFileSync } from 'node:fs';
import path from 'node:path';
import { sql } from '@databricks/appkit';
import { z } from 'zod';

type SqlParam = ReturnType<typeof sql.string>;
/** Runs a read-only statement on the SQL warehouse as the signed-in principal. */
export type RunSql = (statement: string, params?: Record<string, SqlParam>) => Promise<unknown>;

const QUERY_DIR = path.resolve(process.cwd(), 'config/queries');
const cache = new Map<string, string>();
/** Loads config/queries/<name>.obo.sql, the same files the client queries use. */
function querySql(name: string): string {
  const hit = cache.get(name);
  if (hit) return hit;
  const text = readFileSync(path.join(QUERY_DIR, `${name}.obo.sql`), 'utf8');
  cache.set(name, text);
  return text;
}

const num = z.union([z.number(), z.string(), z.null()]).transform((v) => (v == null || v === '' ? 0 : Number(v)));
const str = z.union([z.string(), z.number(), z.null()]).transform((v) => (v == null ? '' : String(v)));

function rowsOf<S extends z.ZodTypeAny>(result: unknown, schema: S): z.infer<S>[] {
  const data = z.object({ data: z.array(z.unknown()) }).safeParse(result);
  const rows = data.success ? data.data.data : Array.isArray(result) ? result : [];
  return z.array(schema).parse(rows);
}

const recallRow = z.object({
  recall_id: num,
  recall_number: str,
  recall_date: str,
  title: str,
  description: str,
  url: str,
  hazards: str,
  injuries: str,
  remedies: str,
  manufacturers: str,
  retailers: str,
  importers: str,
  product_upcs: str,
  consumer_contact: str,
});
export type RecallRow = z.infer<typeof recallRow>;

const recallProductRow = z.object({
  product_name: str,
  product_type: str,
  product_model: str,
  number_of_units: str,
  manufacturers: str,
});
export type RecallProductRow = z.infer<typeof recallProductRow>;

export async function getRecall(run: RunSql, recallId: number) {
  const params = { recall_id: sql.string(String(recallId)) };
  const [r, p] = await Promise.all([run(querySql('recall_detail'), params), run(querySql('recall_products'), params)]);
  const recall = rowsOf(r, recallRow)[0];
  return recall ? { recall, products: rowsOf(p, recallProductRow) } : null;
}

const catalogRow = z.object({
  product_id: str,
  product_name: str,
  category: str,
  subcategory: str,
  manufacturer: str,
  brand: str,
  model_number: str,
  age_range: str,
  material: str,
  description: str,
  score: num,
});
export type CatalogCandidate = z.infer<typeof catalogRow>;

const SEARCH_SLOTS = 10;

/** Keyword search over Santa's catalog for AI-extracted identifiers. */
export async function searchCatalog(run: RunSql, terms: string[]) {
  const clean = [...new Set(terms.map((t) => t.trim().toLowerCase()).filter((t) => t.length >= 3))].slice(0, SEARCH_SLOTS);
  if (clean.length === 0) return [];
  const params: Record<string, SqlParam> = {};
  for (let i = 0; i < SEARCH_SLOTS; i++) params['t' + String(i)] = sql.string(clean[i] ?? '');
  return rowsOf(await run(querySql('catalog_search'), params), catalogRow);
}

const invRow = z.object({
  product_id: str,
  warehouse_id: str,
  warehouse_name: str,
  region: str,
  on_hand: num,
  batches: num,
  lots: str,
});
const shipAggRow = z.object({ product_id: str, warehouse_id: str, status: str, shipments: num, units: num });
const transitRow = z.object({
  shipment_id: str,
  tracking_number: str,
  product_id: str,
  warehouse_id: str,
  quantity: num,
  destination_region: str,
  delivery_method: str,
  ship_date: str,
  special_handling: str,
});
const whRow = z.object({ warehouse_id: str, warehouse_name: str, region: str, specialization: str });

export async function getImpact(run: RunSql, productIds: string[]) {
  const params = { ids: sql.string(productIds.join(',')) };
  const [inv, agg, transit, wh] = await Promise.all([
    run(querySql('impact_inventory'), params),
    run(querySql('impact_shipments'), params),
    run(querySql('impact_in_transit'), params),
    run(querySql('warehouses')),
  ]);
  return {
    inventory: rowsOf(inv, invRow),
    shipments: rowsOf(agg, shipAggRow),
    inTransit: rowsOf(transit, transitRow),
    warehouses: rowsOf(wh, whRow),
  };
}
