/**
 * Typed contracts for what vision models may return. Every model answer is validated against
 * these on the server before any code uses it. Strict objects + nullable (never optional)
 * fields so the same schema works as strict structured output.
 */
import { z } from 'zod';

export const Box = z.strictObject({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().min(0).max(1),
  h: z.number().min(0).max(1),
});
export type Box = z.infer<typeof Box>;

export const Overview = z.strictObject({
  usable: z.boolean(),
  problem: z.enum(['blank', 'blurry', 'not_music', 'too_dark', 'cut_off', 'none']),
  problemDetail: z.string().nullable(),
  /** The song's title as written on the page (heading or caption), verbatim; null when none is legible. */
  heading: z.string().max(160).nullable(),
  /** Verses printed as plain text outside the music (e.g. "3. No more let sin…" below it), verbatim. */
  stanzas: z.array(
    z.strictObject({
      /** The printed verse number; null when the block has none. */
      number: z.number().int().min(1).max(12).nullable(),
      /** The verse's words exactly as printed, one printed line per line. */
      text: z.string().max(2000),
    })
  ),
  systems: z.array(
    z.strictObject({
      box: Box,
      notation: z.enum(['printed', 'handwritten']),
      staffCount: z.number().int().min(1).max(12),
      hasLyrics: z.boolean(),
      cutOffEdge: z.enum(['none', 'top', 'bottom', 'left', 'right']),
      blurred: z.boolean(),
    })
  ),
});
export type Overview = z.infer<typeof Overview>;

export const NOTE_TYPES = ['whole', 'half', 'quarter', 'eighth', '16th', '32nd'] as const;

export const ReadEvent = z.strictObject({
  rest: z.boolean(),
  /** Scientific pitch, e.g. "F4", "Bb4", "C#5", "Fn4" (natural sign printed). Empty for rests. */
  pitches: z.array(z.string()),
  type: z.enum(NOTE_TYPES),
  dots: z.number().int().min(0).max(2),
  tuplet: z.strictObject({ actual: z.number().int().min(2).max(9), normal: z.number().int().min(1).max(8) }).nullable(),
  grace: z.boolean(),
  tieStart: z.boolean(),
  tieStop: z.boolean(),
  fermata: z.boolean(),
  dynamic: z.string().nullable(),
  lyrics: z.array(
    z.strictObject({
      verse: z.number().int().min(1).max(12),
      text: z.string(),
      syllabic: z.enum(['single', 'begin', 'middle', 'end']),
      extend: z.boolean(),
    })
  ),
  uncertain: z.boolean(),
});
export type ReadEvent = z.infer<typeof ReadEvent>;

export const ReadMeasure = z.strictObject({
  /** Left/right barline position as a fraction of the image width. */
  x0: z.number().min(0).max(1),
  x1: z.number().min(0).max(1),
  pickup: z.boolean(),
  keyFifths: z.number().int().min(-7).max(7).nullable(),
  time: z.strictObject({ beats: z.number().int().min(1).max(16), beatType: z.number().int().min(1).max(32) }).nullable(),
  tempoText: z.string().nullable(),
  /** Only a number actually printed on the page. */
  tempoPrinted: z.strictObject({ beatUnit: z.enum(['half', 'quarter', 'eighth']), dotted: z.boolean(), perMinute: z.number().min(20).max(320) }).nullable(),
  repeatStart: z.boolean(),
  repeatEnd: z.boolean(),
  endingNumber: z.number().int().min(1).max(4).nullable(),
  ritardando: z.boolean(),
  aTempo: z.boolean(),
  finalBarline: z.boolean(),
  voices: z.array(
    z.strictObject({
      staff: z.number().int().min(1).max(12),
      voice: z.number().int().min(1).max(4),
      events: z.array(ReadEvent),
    })
  ),
});
export type ReadMeasure = z.infer<typeof ReadMeasure>;

export const SystemReading = z.strictObject({
  staves: z.array(z.strictObject({ staff: z.number().int().min(1).max(12), clef: z.enum(['treble', 'bass', 'alto', 'tenor', 'treble8vb', 'other']) })),
  keyFifths: z.number().int().min(-7).max(7),
  time: z.strictObject({ beats: z.number().int().min(1).max(16), beatType: z.number().int().min(1).max(32) }).nullable(),
  measures: z.array(ReadMeasure),
  issues: z.array(z.string()),
});
export type SystemReading = z.infer<typeof SystemReading>;

export const BandSelection = z.strictObject({
  seats: z.array(z.strictObject({ seat: z.enum(['guide', 'piano', 'bass', 'glock', 'drum']), instrument: z.string() })),
});
export type BandSelection = z.infer<typeof BandSelection>;

const json = (s: z.ZodType): Record<string, unknown> => {
  const out = z.toJSONSchema(s, { target: 'draft-7', io: 'output' });
  delete out.$schema;
  return out;
};

/** Further verses split into sung syllables, one per note slot of the tune. */
export const StanzaFit = z.strictObject({
  verses: z.array(
    z.strictObject({
      syllables: z.array(z.strictObject({ text: z.string().max(40), syllabic: z.enum(['single', 'begin', 'middle', 'end']) })),
    })
  ),
});
export type StanzaFit = z.infer<typeof StanzaFit>;

export const OVERVIEW_SCHEMA = { name: 'overview', schema: json(Overview) };
export const SYSTEM_SCHEMA = { name: 'system_reading', schema: json(SystemReading) };
export const STANZA_SCHEMA = { name: 'stanza_fit', schema: json(StanzaFit) };
export const BAND_SCHEMA = { name: 'band_selection', schema: json(BandSelection) };
