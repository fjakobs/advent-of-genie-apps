import { z } from 'zod';

/** Row shapes the archive routes (`server/archive.ts`) answer with; checked on both ends. */

export const LetterRow = z.object({
  letter_key: z.string(),
  publication_date: z.string().nullable(),
  letter_year: z.coerce.number(),
  letter_text: z.string(),
  newspaper_reference: z.string().nullable(),
  pdf_page: z.coerce.number().nullable(),
  source_url: z.string().nullable(),
});

export const ListedLetterRow = LetterRow.extend({ has_ai: z.boolean() });

export const ArchiveRows = {
  overview: z.object({
    total_letters: z.coerce.number(),
    first_date: z.string(),
    last_date: z.string(),
    year_count: z.coerce.number(),
    gift_kinds: z.coerce.number(),
    wish_mentions: z.coerce.number(),
    letters_beyond_gifts: z.coerce.number(),
    ai_letters: z.coerce.number(),
    reviewed_letters: z.coerce.number(),
  }),
  year_counts: z.object({ letter_year: z.coerce.number(), letters: z.coerce.number() }),
  yearly_mentions: z.object({ letter_year: z.coerce.number(), item_id: z.string(), letters: z.coerce.number() }),
  yearly_categories: z.object({ letter_year: z.coerce.number(), category: z.string(), letters: z.coerce.number() }),
  browse: ListedLetterRow.extend({ total_matches: z.coerce.number() }),
  by_keys: ListedLetterRow,
  detail: ListedLetterRow.extend({
    rights_basis: z.string().nullable(),
    rights_url: z.string().nullable(),
    is_reviewed_text: z.boolean(),
    ai_wishes_json: z.string().nullable(),
    ai_themes_json: z.string().nullable(),
    ai_references_json: z.string().nullable(),
    ai_origin: z.string().nullable(),
  }),
  related: LetterRow.extend({ shared_items: z.coerce.number() }),
};

export type ArchiveName = keyof typeof ArchiveRows;
export type ArchiveRow<K extends ArchiveName> = z.infer<(typeof ArchiveRows)[K]>;

export type ArchiveParams = {
  overview: Record<string, never>;
  year_counts: Record<string, never>;
  yearly_mentions: Record<string, never>;
  yearly_categories: Record<string, never>;
  browse: { search: string; year: number; item: string; category: string; only_keys: string; page_size: number; page_offset: number };
  by_keys: { keys: string };
  detail: { key: string };
  related: { key: string };
};
