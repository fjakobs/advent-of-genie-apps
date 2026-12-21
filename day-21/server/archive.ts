import { z } from 'zod';
import { ArchiveRows } from '../shared/archive';
import { CandidateRow, type Candidate, type LetterSource } from './letterSource';

/**
 * The letter archive, read from the app's Lakebase database.
 *
 * Both tables are snapshot copies of Unity Catalog views defined in data/mailroom_views.sql:
 * - santa_letters_history.mailroom_letters_synced: one row per letter
 * - santa_letters_history.mailroom_mentions_synced: one row per letter and wish or theme it mentions
 */

export type Pg = {
  query: (text: string, values?: unknown[]) => Promise<{ rows: unknown[] }>;
};

async function rows<T>(pg: Pg, label: string, text: string, values: unknown[], schema: z.ZodType<T>): Promise<T[]> {
  const result = await pg.query(text, values);
  const parsed = z.array(schema).safeParse(result.rows);
  if (!parsed.success) {
    console.error(`[archive] ${label} rows`, parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join(' | '));
    throw new Error(`Unexpected ${label} rows`);
  }
  return parsed.data;
}

// ---------- Overview & trends ----------

export function overview(pg: Pg) {
  return rows(pg, 'overview', `
    SELECT
      (SELECT count(*) FROM santa_letters_history.mailroom_letters_synced)::int AS total_letters,
      (SELECT to_char(min(publication_date), 'YYYY-MM-DD') FROM santa_letters_history.mailroom_letters_synced) AS first_date,
      (SELECT to_char(max(publication_date), 'YYYY-MM-DD') FROM santa_letters_history.mailroom_letters_synced) AS last_date,
      (SELECT count(DISTINCT letter_year) FROM santa_letters_history.mailroom_letters_synced)::int AS year_count,
      (SELECT count(DISTINCT item_id) FROM santa_letters_history.mailroom_mentions_synced WHERE kind = 'gift')::int AS gift_kinds,
      (SELECT count(*) FROM santa_letters_history.mailroom_mentions_synced WHERE kind = 'gift')::int AS wish_mentions,
      (SELECT count(DISTINCT letter_key) FROM santa_letters_history.mailroom_mentions_synced WHERE kind = 'theme')::int AS letters_beyond_gifts,
      (SELECT count(*) FROM santa_letters_history.mailroom_letters_synced WHERE has_ai)::int AS ai_letters,
      (SELECT count(*) FROM santa_letters_history.mailroom_letters_synced WHERE is_reviewed_text)::int AS reviewed_letters`,
    [], ArchiveRows.overview);
}

export function yearCounts(pg: Pg) {
  return rows(pg, 'year counts', `
    SELECT letter_year, count(*)::int AS letters
    FROM santa_letters_history.mailroom_letters_synced
    GROUP BY letter_year ORDER BY letter_year`, [], ArchiveRows.year_counts);
}

export function yearlyMentions(pg: Pg) {
  return rows(pg, 'yearly mentions', `
    SELECT letter_year, item_id, count(DISTINCT letter_key)::int AS letters
    FROM santa_letters_history.mailroom_mentions_synced
    GROUP BY letter_year, item_id ORDER BY letter_year, item_id`, [], ArchiveRows.yearly_mentions);
}

export function yearlyCategories(pg: Pg) {
  return rows(pg, 'yearly categories', `
    SELECT letter_year, category, count(DISTINCT letter_key)::int AS letters
    FROM santa_letters_history.mailroom_mentions_synced
    GROUP BY letter_year, category ORDER BY letter_year, category`, [], ArchiveRows.yearly_categories);
}

// ---------- Letters ----------

export const BrowseQuery = z.object({
  search: z.string().trim().max(200).default(''),
  year: z.coerce.number().int().min(0).max(3000).default(0),
  item: z.string().max(60).default(''),
  category: z.string().max(80).default(''),
  only_keys: z.string().max(4000).default(''),
  page_size: z.coerce.number().int().min(1).max(100).default(24),
  page_offset: z.coerce.number().int().min(0).max(100_000).default(0),
});

export function browse(pg: Pg, q: z.infer<typeof BrowseQuery>) {
  const keys = q.only_keys ? q.only_keys.split(',').filter(Boolean) : [];
  return rows(pg, 'browse', `
    SELECT l.letter_key, to_char(l.publication_date, 'YYYY-MM-DD') AS publication_date, l.letter_year, l.letter_text,
           l.newspaper_reference, l.pdf_page, l.source_url, l.has_ai, count(*) OVER ()::int AS total_matches
    FROM santa_letters_history.mailroom_letters_synced l
    WHERE ($1::text = '' OR strpos(lower(l.letter_text), lower($1::text)) > 0)
      AND ($2::int = 0 OR l.letter_year = $2::int)
      AND (($3::text = '' AND $4::text = '') OR EXISTS (
        SELECT 1 FROM santa_letters_history.mailroom_mentions_synced m
        WHERE m.letter_key = l.letter_key AND ($3::text = '' OR m.item_id = $3::text) AND ($4::text = '' OR m.category = $4::text)))
      AND (cardinality($5::text[]) = 0 OR l.letter_key = ANY($5::text[]))
    ORDER BY l.publication_date, l.letter_key
    LIMIT $6 OFFSET $7`,
    [q.search, q.year, q.item, q.category, keys, q.page_size, q.page_offset], ArchiveRows.browse);
}

export const KeysQuery = z.object({ keys: z.string().min(1).max(4000) });

export function byKeys(pg: Pg, keys: string[]) {
  return rows(pg, 'by keys', `
    SELECT l.letter_key, to_char(l.publication_date, 'YYYY-MM-DD') AS publication_date, l.letter_year, l.letter_text,
           l.newspaper_reference, l.pdf_page, l.source_url, l.has_ai
    FROM santa_letters_history.mailroom_letters_synced l
    WHERE l.letter_key = ANY($1::text[])
    ORDER BY l.publication_date`, [keys], ArchiveRows.by_keys);
}

export const LetterKey = z.string().min(1).max(120);

export function detail(pg: Pg, key: string) {
  return rows(pg, 'detail', `
    SELECT l.letter_key, to_char(l.publication_date, 'YYYY-MM-DD') AS publication_date, l.letter_year, l.letter_text,
           l.newspaper_reference, l.pdf_page, l.source_url, l.has_ai, l.rights_basis, l.rights_url, l.is_reviewed_text,
           l.ai_wishes_json, l.ai_themes_json, l.ai_references_json, l.ai_origin
    FROM santa_letters_history.mailroom_letters_synced l
    WHERE l.letter_key = $1`, [key], ArchiveRows.detail);
}

export function related(pg: Pg, key: string) {
  return rows(pg, 'related', `
    WITH target AS (
      SELECT letter_key, letter_year, letter_text FROM santa_letters_history.mailroom_letters_synced WHERE letter_key = $1
    ),
    shared AS (
      SELECT m.letter_key, count(*)::int AS shared_items
      FROM santa_letters_history.mailroom_mentions_synced m
      JOIN santa_letters_history.mailroom_mentions_synced tm ON tm.item_id = m.item_id AND tm.letter_key = $1
      WHERE m.letter_key <> $1
      GROUP BY m.letter_key
    )
    SELECT l.letter_key, to_char(l.publication_date, 'YYYY-MM-DD') AS publication_date, l.letter_year, l.letter_text,
           l.newspaper_reference, l.pdf_page, l.source_url, s.shared_items
    FROM shared s
    JOIN santa_letters_history.mailroom_letters_synced l ON l.letter_key = s.letter_key
    CROSS JOIN target tg
    WHERE l.letter_text <> tg.letter_text
    ORDER BY s.shared_items DESC, abs(l.letter_year - tg.letter_year) DESC, l.letter_key
    LIMIT 6`, [key], ArchiveRows.related);
}

// ---------- Dear Santa ----------

/** The lexicon patterns use `\b` for word boundaries; Postgres spells that `\y`. */
function toPostgresRegex(pattern: string): string {
  return pattern.replace(/\\b/g, '\\y');
}

export function lakebaseLetters(pg: Pg): LetterSource {
  return {
    candidates: (pattern: string): Promise<Candidate[]> =>
      rows(pg, 'candidate', `
        SELECT l.letter_key, to_char(l.publication_date, 'YYYY-MM-DD') AS publication_date, l.letter_year, l.letter_text,
               l.newspaper_reference, l.pdf_page, l.source_url
        FROM santa_letters_history.mailroom_letters_synced l
        WHERE l.letter_text ~* $1 AND length(l.letter_text) BETWEEN 60 AND 900
        LIMIT 600`, [toPostgresRegex(pattern)], CandidateRow),
  };
}
