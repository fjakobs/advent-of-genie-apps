// Points the analytics queries at the recall-data tables' schema before typegen and the build.
// The queries in config/queries/ name the default, main.aogc_recall_emergency. The bundle sets
// RECALL_DATA_SCHEMA (<catalog>.<schema>) from its `catalog` and `schema` variables.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT = 'main.aogc_recall_emergency';
const target = process.env.RECALL_DATA_SCHEMA?.trim() || DEFAULT;
if (!/^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(target)) {
  console.error(`RECALL_DATA_SCHEMA must look like <catalog>.<schema>, got "${target}"`);
  process.exit(1);
}

const dir = path.resolve('config/queries');
const pattern = /\b[A-Za-z0-9_]+\.[A-Za-z0-9_]+\.(santa_toy_catalog|santa_inventory|santa_shipments|santa_warehouses|cpsc_recalls|cpsc_recall_products)\b/g;
for (const name of await readdir(dir)) {
  if (!name.endsWith('.sql')) continue;
  const file = path.join(dir, name);
  const sql = await readFile(file, 'utf8');
  const next = sql.replace(pattern, (_m, table) => `${target}.${table}`);
  if (next !== sql) await writeFile(file, next);
}
console.log(`Recall-data queries read from ${target}`);
