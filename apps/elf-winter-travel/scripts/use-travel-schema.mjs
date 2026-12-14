// Point AppKit query type generation and runtime queries at the bundle's schema.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const target = process.env.TRAVEL_DATA_SCHEMA?.trim() || 'main.aogc_elf_winter_travel';
if (!/^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(target)) {
  throw new Error('TRAVEL_DATA_SCHEMA must be <catalog>.<schema>');
}
const dir = path.resolve('config/queries');
const pattern = /\b[A-Za-z0-9_]+\.[A-Za-z0-9_]+\.(elf_property_catalogue|elf_property_enriched|elf_destination_guides|elf_destination_facts)\b/g;
for (const name of await readdir(dir)) {
  if (!name.endsWith('.sql')) continue;
  const file = path.join(dir, name);
  const sql = await readFile(file, 'utf8');
  const next = sql.replace(pattern, (_match, table) => `${target}.${table}`);
  if (next !== sql) await writeFile(file, next);
}
console.log(`Travel data queries read from ${target}`);
