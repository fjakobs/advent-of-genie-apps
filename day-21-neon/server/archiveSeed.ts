import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { z } from 'zod';

/**
 * Loads the letter archive into Postgres from the snapshot committed with the app
 * (data/archive-snapshot.json.gz), so a fresh deployment has the full archive without running
 * the data pipeline. The snapshot holds the two Unity Catalog views in data/mailroom_views.sql,
 * exported from the builder's workspace.
 *
 * Creates `santa_letters_history.mailroom_letters_synced` and `mailroom_mentions_synced` (the
 * names the queries in archive.ts use) and reloads them when the snapshot's version changes.
 */

type Pg = { query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }> };

const SCHEMA = 'santa_letters_history';
const BATCH = 500;

const Column = z.object({ name: z.string(), type: z.string() });
const Table = z.object({ columns: z.array(Column), rows: z.array(z.array(z.string().nullable())) });
const Snapshot = z.object({ version: z.string(), tables: z.object({ letters: Table, mentions: Table }) });

const DDL = `
CREATE SCHEMA IF NOT EXISTS ${SCHEMA};
CREATE TABLE IF NOT EXISTS ${SCHEMA}.archive_snapshot (id int PRIMARY KEY, version text NOT NULL, loaded_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS ${SCHEMA}.mailroom_letters_synced (
  letter_key text PRIMARY KEY,
  publication_date date,
  letter_year int,
  newspaper_reference text,
  pdf_page int,
  source_url text,
  rights_basis text,
  rights_url text,
  letter_text text,
  is_reviewed_text boolean,
  has_ai boolean,
  ai_wishes_json text,
  ai_themes_json text,
  ai_references_json text,
  ai_origin text
);
CREATE TABLE IF NOT EXISTS ${SCHEMA}.mailroom_mentions_synced (
  letter_key text NOT NULL,
  item_id text,
  kind text,
  category text,
  letter_year int
);
CREATE INDEX IF NOT EXISTS mailroom_letters_year_idx ON ${SCHEMA}.mailroom_letters_synced (letter_year);
CREATE INDEX IF NOT EXISTS mailroom_mentions_letter_idx ON ${SCHEMA}.mailroom_mentions_synced (letter_key);
CREATE INDEX IF NOT EXISTS mailroom_mentions_kind_item_idx ON ${SCHEMA}.mailroom_mentions_synced (kind, item_id);`;

const SNAPSHOT = path.join('data', 'archive-snapshot.json.gz');

/**
 * Finds the snapshot next to the code (the bundle in dist/, or server/ when run from source) or in
 * the working directory. On Vercel the function's files keep the project's folder layout, which
 * isn't the working directory when the project has a Root Directory.
 */
export function snapshotPath(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [path.join(here, '..', SNAPSHOT), path.join(process.cwd(), SNAPSHOT)];
  return candidates.find((c) => existsSync(c)) ?? candidates[0]!;
}

function readSnapshot(file: string) {
  return Snapshot.parse(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')));
}

async function insertRows(pg: Pg, table: string, data: z.infer<typeof Table>): Promise<void> {
  const names = data.columns.map((c) => c.name);
  for (let i = 0; i < data.rows.length; i += BATCH) {
    const records = data.rows.slice(i, i + BATCH).map((row) => Object.fromEntries(names.map((n, j) => [n, row[j] ?? null])));
    await pg.query(
      `INSERT INTO ${SCHEMA}.${table} (${names.join(', ')})
       SELECT ${names.join(', ')} FROM json_populate_recordset(NULL::${SCHEMA}.${table}, $1::json)`,
      [JSON.stringify(records)],
    );
  }
}

/** Creates the archive tables and loads the snapshot unless this version is already loaded. */
export async function seedArchive(pg: Pg, file = snapshotPath()): Promise<'loaded' | 'current'> {
  const snapshot = readSnapshot(file);
  for (const statement of DDL.split(';').map((t) => t.trim()).filter(Boolean)) await pg.query(statement);
  const current = await pg.query(`SELECT version FROM ${SCHEMA}.archive_snapshot WHERE id = 1`);
  const loaded = z.array(z.object({ version: z.string() })).parse(current.rows)[0]?.version;
  if (loaded === snapshot.version) return 'current';

  await pg.query(`TRUNCATE ${SCHEMA}.mailroom_letters_synced, ${SCHEMA}.mailroom_mentions_synced`);
  await insertRows(pg, 'mailroom_letters_synced', snapshot.tables.letters);
  await insertRows(pg, 'mailroom_mentions_synced', snapshot.tables.mentions);
  await pg.query(
    `INSERT INTO ${SCHEMA}.archive_snapshot (id, version) VALUES (1, $1)
     ON CONFLICT (id) DO UPDATE SET version = EXCLUDED.version, loaded_at = now()`,
    [snapshot.version],
  );
  return 'loaded';
}
