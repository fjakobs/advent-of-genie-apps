// Points the analytics queries at the space-weather tables' schema before typegen and the build.
// The queries in config/queries/ name the default, main.aogc_day_07. The bundle sets
// SPACE_WEATHER_SCHEMA (<catalog>.<schema>) from its `catalog` and `schema` variables.
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT = 'main.aogc_day_07';
const target = process.env.SPACE_WEATHER_SCHEMA?.trim() || DEFAULT;
if (!/^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(target)) {
  console.error(`SPACE_WEATHER_SCHEMA must look like <catalog>.<schema>, got "${target}"`);
  process.exit(1);
}

const dir = path.resolve('config/queries');
const pattern = /\b[A-Za-z0-9_]+\.[A-Za-z0-9_]+\.(space_weather_scales|planetary_kp)\b/g;
for (const name of await readdir(dir)) {
  if (!name.endsWith('.sql')) continue;
  const file = path.join(dir, name);
  const sql = await readFile(file, 'utf8');
  const next = sql.replace(pattern, (_m, table) => `${target}.${table}`);
  if (next !== sql) await writeFile(file, next);
}
console.log(`Space-weather queries read from ${target}`);
