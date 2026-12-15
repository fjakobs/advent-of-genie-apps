// Points the analytics queries at the pipeline's schema before typegen and the build.
// The queries in config/queries/ name the dogfood pipeline's default,
// main.santa_letters_history. The bundle sets LETTERS_SCHEMA (<catalog>.<schema>)
// from its `catalog` and `schema` variables; the pipeline job (jobs in
// databricks.yml) creates the tables there.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT = 'main.aogc_santa_letters_archive';
const target = process.env.LETTERS_SCHEMA?.trim() || DEFAULT;
if (!/^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(target)) {
  console.error(`LETTERS_SCHEMA must look like <catalog>.<schema>, got "${target}"`);
  process.exit(1);
}

const dir = path.resolve('config/queries');
const pattern = /\b[A-Za-z0-9_]+\.[A-Za-z0-9_]+\.(letters_raw|letters_clean|letters_enriched|letter_provenance|source_documents)\b/g;
for (const name of await readdir(dir)) {
  if (!name.endsWith('.sql')) continue;
  const file = path.join(dir, name);
  const sql = await readFile(file, 'utf8');
  const next = sql.replace(pattern, (_m, table) => `${target}.${table}`);
  if (next !== sql) await writeFile(file, next);
}
console.log(`Letters queries read from ${target}`);
