import { z } from 'zod';

/**
 * What the server needs from the letter archive, independent of where the letters are stored.
 * The warehouse implementation lives in `warehouse.ts`.
 */

export const CandidateRow = z.object({
  letter_key: z.string(),
  publication_date: z.string().nullable(),
  letter_year: z.coerce.number().nullable(),
  letter_text: z.string(),
  newspaper_reference: z.string().nullable().optional(),
  pdf_page: z.coerce.number().nullable().optional(),
  source_url: z.string().nullable().optional(),
});
export type Candidate = z.infer<typeof CandidateRow>;

export interface LetterSource {
  /** Letters whose text matches a case-insensitive regular expression. */
  candidates(pattern: string): Promise<Candidate[]>;
}
