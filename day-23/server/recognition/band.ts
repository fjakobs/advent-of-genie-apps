/**
 * band.select: one call on the first accepted import that needs a new ensemble. Only score
 * features, ranges, part roles and playable instrument IDs are sent. Any failure → null, and
 * the client keeps its deterministic band (the immediate default and offline fallback).
 */
import { z } from 'zod';
import { RouteError, type Router } from '../routing/router';

export const PLAYABLE: Record<'guide' | 'piano' | 'bass' | 'glock' | 'drum', readonly string[]> = {
  guide: ['guideFlute', 'musicBox'],
  piano: ['piano', 'celesta'],
  bass: ['bass', 'cello'],
  glock: ['glockenspiel', 'tubularBells'],
  drum: ['frameDrum', 'sleighBells'],
};

export const BandFeatures = z.strictObject({
  melodyLow: z.number().int().min(0).max(127),
  melodyHigh: z.number().int().min(0).max(127),
  parts: z.array(z.strictObject({ role: z.enum(['melody', 'harmony', 'bass', 'chords', 'other']), low: z.number().int().min(0).max(127), high: z.number().int().min(0).max(127) })).max(12),
  meter: z.string().regex(/^\d{1,2}\/\d{1,2}$/),
  qpm: z.number().min(20).max(320),
  melodyOnly: z.boolean(),
  modeMinor: z.boolean(),
  seats: z.array(z.enum(['guide', 'piano', 'bass', 'glock', 'drum'])).min(1).max(5),
});
export type BandFeatures = z.infer<typeof BandFeatures>;

const Out = z.strictObject({
  seats: z.array(z.strictObject({ seat: z.enum(['guide', 'piano', 'bass', 'glock', 'drum']), instrument: z.string() })),
});

const OUT_SCHEMA = {
  name: 'band_selection',
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['seats'],
    properties: {
      seats: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['seat', 'instrument'],
          properties: {
            seat: { type: 'string', enum: ['guide', 'piano', 'bass', 'glock', 'drum'] },
            instrument: { type: 'string', enum: Object.values(PLAYABLE).flat() },
          },
        },
      },
    },
  },
};

const SYSTEM = `You choose a small, warm band to accompany a singer. Pick exactly one instrument id for each requested seat from the allowed ids for that seat. The guide doubles the sung melody softly; nothing else should cover the melody range harshly. Reply with JSON only.`;

export type BandChoice = { seat: string; instrument: string }[];

export async function selectBand(router: Router, features: BandFeatures, signal?: AbortSignal): Promise<{ choice: BandChoice; model: string } | null> {
  const allowed = Object.fromEntries(features.seats.map((s) => [s, PLAYABLE[s]]));
  try {
    const r = await router.run({
      task: 'band.select',
      reason: 'band.first_import',
      system: SYSTEM,
      parts: [{ type: 'text', text: JSON.stringify({ features: { ...features, seats: undefined }, allowed }) }],
      schema: Out,
      jsonSchema: OUT_SCHEMA,
      signal,
    });
    const choice = r.value.seats.filter((s) => features.seats.includes(s.seat) && PLAYABLE[s.seat].includes(s.instrument));
    const seen = new Set(choice.map((c) => c.seat));
    if (choice.length !== features.seats.length || seen.size !== choice.length) return null;
    return { choice, model: r.model };
  } catch (e) {
    if (e instanceof RouteError) return null;
    throw e;
  }
}
