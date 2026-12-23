/**
 * Compose: the strict, versioned contracts shared by the browser and the server.
 *
 *  - ScoreDigest   what the arranger sees of a song: melody sound occurrences (ids distinct from
 *                  written-note ids, so repeats and verses survive a meter change), phrase ids,
 *                  chords, range and meter. Built in the browser from the compiled timeline.
 *  - ArrangementPlan (caroloke.arrangement/1)  the arranger's validated musical data. Code
 *                  (compile.ts) turns it into note events; the model never emits raw audio events.
 *  - SolTurn       the typed action the conversation model returns for one chat turn.
 *  - SettingsPatch a small reversible change to the active version's settings.
 */
import { z } from 'zod';

export const DIGEST_SCHEMA = 'caroloke.digest/1';
export const PLAN_SCHEMA = 'caroloke.arrangement/1';
export const CONFIG_SCHEMA = 'caroloke.arrangement-config/1';
/** Bumped when compile.ts would turn the same plan into different events. */
export const ENGINE_VERSION = 'compose-engine/2';
/** Bumped when the arranger or conversation prompt text changes. */
export const PROMPT_VERSIONS = { chatTurn: 'chat.turn/1', arrange: 'music.arrange/1', band: 'band.select/1' } as const;

export const SEATS = ['guide', 'piano', 'bass', 'glock', 'drum', 'lead', 'rhythm', 'hand'] as const;
export type SeatId = (typeof SEATS)[number];

/** Arranger roles and the seat each one plays on. */
export const ROLES = ['comp', 'bass', 'counter', 'perc', 'hook', 'rhythm', 'hand'] as const;
export type Role = (typeof ROLES)[number];
/** Roles that play drum tones (keys of the synthesized kit) rather than pitches. */
export const PERC_ROLES: readonly Role[] = ['perc', 'hand'];
export const ROLE_SEAT: Record<Role, SeatId> = { comp: 'piano', bass: 'bass', counter: 'glock', perc: 'drum', hook: 'lead', rhythm: 'rhythm', hand: 'hand' };
/** Roles added with the live-band styles: optional in a plan (null = the part is not used). */
export const OPTIONAL_ROLES = ['hook', 'rhythm', 'hand'] as const;

/** Playable instrument ids per seat — the only ids any model may choose. */
export const PLAYABLE: Record<SeatId, readonly string[]> = {
  guide: ['guideFlute', 'musicBox', 'celesta', 'chipFlute'],
  piano: ['piano', 'celesta', 'organ', 'guitar', 'sawPad', 'rhodes', 'organChapel', 'organCathedral', 'organGrand', 'accordion', 'harp', 'nylonGuitar', 'choirChamber', 'choirChurch', 'choirGrand', 'chipSquare', 'chipArp'],
  bass: ['bass', 'cello', 'danceBass', 'pizzBass', 'pizzCello', 'accordionBass', 'chipBass'],
  glock: ['glockenspiel', 'tubularBells', 'strings', 'celesta', 'harp', 'frenchHorn', 'hornSection', 'choirChamber', 'choirChurch', 'choirGrand', 'chipChime'],
  drum: ['frameDrum', 'sleighBells', 'kit', 'brushKit', 'chipDrums'],
  lead: ['glassPluck', 'steelpan', 'violins', 'frenchHorn', 'hornSection', 'accordion', 'celesta', 'rhodes', 'chipLead', 'chipChime'],
  rhythm: ['mutedGuitar', 'cleanGuitar', 'cavaquinho', 'violas', 'nylonGuitar', 'harp', 'pizzSection', 'pizzViolin', 'pizzViola', 'accordion', 'chipSquare', 'chipArp'],
  hand: ['handPerc'],
};

export const PITCH_TONES = ['chord', 'upper', 'root', 'third', 'fifth', 'seventh', 'sixth', 'ninth', 'octave', 'approach'] as const;
export const PERC_TONES = [
  'kick',
  'rim',
  'snare',
  'hat',
  'shaker',
  'tamborim',
  'surdoLow',
  'surdoHigh',
  'clap',
  'openHat',
  'snap',
  'rise',
  'pandeiroHeel',
  'pandeiroSlap',
  'pandeiroJingle',
  'ganza',
  'agogoHigh',
  'agogoLow',
  'congaHigh',
  'congaLow',
  'congaSlap',
  'cowbell',
  'brushSweep',
  'brushAccent',
  'ride',
  'pedalHat',
] as const;
export const TONES = [...PITCH_TONES, ...PERC_TONES] as const;
/** General-MIDI-style keys the 'kit' voice understands. */
export const PERC_KEY: Record<(typeof PERC_TONES)[number], number> = {
  kick: 36,
  rim: 37,
  snare: 38,
  clap: 39,
  surdoLow: 41,
  hat: 42,
  surdoHigh: 45,
  shaker: 70,
  tamborim: 76,
  openHat: 46,
  snap: 32,
  rise: 52,
  pandeiroHeel: 58,
  pandeiroSlap: 55,
  pandeiroJingle: 54,
  ganza: 82,
  agogoHigh: 67,
  agogoLow: 68,
  congaHigh: 62,
  congaLow: 64,
  congaSlap: 63,
  cowbell: 56,
  brushSweep: 71,
  brushAccent: 40,
  ride: 51,
  pedalHat: 44,
};

/**
 * Playing technique of one hit (null = the instrument's normal stroke).
 *  up/down  strum direction (guitar, cavaquinho)    mute     palm-muted / choked strings
 *  arco     bowed, connected  slur  bowed, no new bow change  spicc  short detached bow
 *  pizz     plucked strings    roll   steelpan / tremolo roll  damp  hand-damped drum (abafado)
 *  ghost    very light stroke  echo   tempo-synced stereo echo on this note (lead only)
 *  open     pad filter opens over the note (synth chords)
 */
export const TECHS = ['up', 'down', 'mute', 'arco', 'slur', 'spicc', 'pizz', 'roll', 'damp', 'ghost', 'echo', 'open'] as const;
export type Tech = (typeof TECHS)[number];

/* ───────────────────────── Digest ───────────────────────── */

export const DigestNote = z.strictObject({
  /** Sound occurrence id (e.g. "ev:n12@4"); unique across repeats and verses. */
  id: z.string().min(1).max(80),
  /** Written note id, shared by every repeat of the same printed note. */
  noteId: z.string().min(1).max(80),
  q: z.number().min(0),
  dur: z.number().positive(),
  midi: z.number().int().min(0).max(127),
  /** Syllable starting on this note, or null. */
  syl: z.string().max(40).nullable(),
  /** Continues the previous syllable (melisma or tie): it must stay attached. */
  cont: z.boolean(),
  phrase: z.string().max(40).nullable(),
  /** On a downbeat in the source (a stressed position). */
  down: z.boolean(),
});
export type DigestNote = z.infer<typeof DigestNote>;

export const ScoreDigest = z.strictObject({
  schema: z.literal(DIGEST_SCHEMA),
  title: z.string().max(160),
  meter: z.strictObject({ beats: z.number().int().min(1).max(16), beatType: z.number().int().min(1).max(16) }),
  qpm: z.number().min(20).max(320),
  keyFifths: z.number().int().min(-7).max(7),
  pickupQ: z.number().min(0).max(16),
  totalQ: z.number().positive(),
  melody: z.array(DigestNote).min(1).max(800),
  phrases: z.array(z.strictObject({ id: z.string().max(40), text: z.string().max(400), q: z.number(), endQ: z.number() })).max(200),
  chords: z.array(z.strictObject({ q: z.number(), symbol: z.string().max(16) })).max(800),
  range: z.strictObject({ low: z.number().int(), high: z.number().int() }),
});
export type ScoreDigest = z.infer<typeof ScoreDigest>;

/* ───────────────────────── Plan ───────────────────────── */

export const Hit = z.strictObject({
  /** Quarter notes from the start of the bar. */
  at: z.number().min(0).max(16),
  dur: z.number().min(0.05).max(16),
  tone: z.enum(TONES),
  vel: z.number().int().min(1).max(127),
  art: z.enum(['short', 'normal', 'long']),
  tech: z.enum(TECHS).nullable().default(null),
  /** Octave shift for melodic roles (counter, hook), −2…2. */
  oct: z.number().int().min(-2).max(2).nullable().default(null),
});
export type Hit = z.infer<typeof Hit>;

export const Pattern = z.strictObject({
  id: z.string().min(1).max(32),
  role: z.enum(ROLES),
  hits: z.array(Hit).max(48),
});
export type Pattern = z.infer<typeof Pattern>;

export const Section = z.strictObject({
  name: z.string().max(40),
  /** First and last full bar (1-based, inclusive). Bar 0 is the pickup. */
  fromBar: z.number().int().min(0).max(800),
  toBar: z.number().int().min(0).max(800),
  comp: z.string().max(32).nullable(),
  bass: z.string().max(32).nullable(),
  counter: z.string().max(32).nullable(),
  perc: z.string().max(32).nullable(),
  hook: z.string().max(32).nullable().default(null),
  rhythm: z.string().max(32).nullable().default(null),
  hand: z.string().max(32).nullable().default(null),
  dynamic: z.enum(['pp', 'p', 'mp', 'mf', 'f']),
  /** Dynamic shape across the section's bars: swell (up then down), build (rising), fade (falling). */
  shape: z.enum(['flat', 'swell', 'build', 'fade']).nullable().default(null),
});
export type Section = z.infer<typeof Section>;

export const MelodyPlacement = z.strictObject({
  id: z.string().min(1).max(80),
  q: z.number().min(0),
  dur: z.number().positive(),
});
export type MelodyPlacement = z.infer<typeof MelodyPlacement>;

export const ArrangementPlan = z.strictObject({
  schema: z.literal(PLAN_SCHEMA),
  name: z.string().min(1).max(40),
  summary: z.string().max(200),
  meter: z.strictObject({ beats: z.number().int().min(2).max(12), beatType: z.union([z.literal(4), z.literal(8), z.literal(2)]) }),
  qpm: z.number().min(40).max(240),
  /** Length of the pickup bar in quarters (0 = none). */
  pickupQ: z.number().min(0).max(12),
  /** Number of bars after the pickup, including the final bar. */
  bars: z.number().int().min(1).max(800),
  /** Length of the final bar in quarters; null = a full bar. */
  finalBarQ: z.number().min(0.25).max(12).nullable(),
  /** Chord changes, absolute quarters from the start of the arrangement. */
  harmony: z.array(z.strictObject({ q: z.number().min(0), symbol: z.string().min(1).max(16) })).min(1).max(800),
  patterns: z.array(Pattern).min(1).max(40),
  sections: z.array(Section).min(1).max(60),
  /** One-bar substitutions (fills, breaks) of a role's pattern. */
  fills: z.array(z.strictObject({ bar: z.number().int().min(0).max(800), pattern: z.string().max(32) })).max(80),
  instruments: z.strictObject({
    comp: z.string().max(24),
    bass: z.string().max(24),
    counter: z.string().max(24),
    perc: z.string().max(24),
    hook: z.string().max(24).nullable().default(null),
    rhythm: z.string().max(24).nullable().default(null),
    hand: z.string().max(24).nullable().default(null),
  }),
  voicing: z.strictObject({ register: z.enum(['low', 'mid', 'high']), spread: z.enum(['close', 'open']) }),
  /** Where each original sung note goes, by sound-occurrence id. Pitches never change here. */
  melody: z.array(MelodyPlacement).min(1).max(800),
  /**
   * Backing breaks (absolute quarters): every backing part is silent from `at` to `until` while
   * the guide keeps singing; the parts fade over `fadeQ` quarters before `at` and end
   * click-free by `at`.
   */
  breaks: z.array(z.strictObject({ at: z.number().min(0), until: z.number().min(0), fadeQ: z.number().min(0).max(8) })).max(16).default([]),
  /** Live feel: seeded per-occurrence velocity variation (0 = none) and kick side-chain ducking. */
  feel: z.strictObject({ seed: z.number().int().min(0).max(2147483647), humanize: z.number().min(0).max(12), duck: z.boolean() }).nullable().default(null),
});
export type ArrangementPlan = z.infer<typeof ArrangementPlan>;

/* ───────────────────────── Settings & Sol actions ───────────────────────── */

export const SeatPatch = z.strictObject({
  seat: z.enum(SEATS),
  muted: z.boolean().nullable(),
  /** Multiplies the current level (0.7 = "a bit quieter"). */
  levelScale: z.number().min(0).max(3).nullable(),
  kind: z.string().max(24).nullable(),
});

export const SettingsPatch = z.strictObject({
  /** Semitones relative to the current key. */
  transposeBy: z.number().int().min(-12).max(12).nullable(),
  /** Absolute semitones from the written key (0 = original key). */
  transposeTo: z.number().int().min(-12).max(12).nullable(),
  speed: z.number().min(0.5).max(1.25).nullable(),
  guideLevel: z.number().min(0).max(1).nullable(),
  seats: z.array(SeatPatch).max(8),
  keepSingingRhythm: z.boolean().nullable(),
  /** Switch to a version by name ("Original" or a saved/new version name). */
  version: z.string().max(60).nullable(),
});
export type SettingsPatch = z.infer<typeof SettingsPatch>;

export const SolAction = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('answer') }),
  z.strictObject({ type: z.literal('clarify'), options: z.array(z.string().max(40)).max(3) }),
  z.strictObject({
    type: z.literal('playback'),
    command: z.enum(['play', 'pause', 'resume', 'fromTop', 'loopLine', 'teachLine', 'stop']),
    line: z.number().int().min(1).max(500).nullable(),
  }),
  z.strictObject({ type: z.literal('patchSettings'), patch: SettingsPatch }),
  z.strictObject({ type: z.literal('chooseBand'), brief: z.string().max(200), keep: z.array(z.enum(SEATS)).max(8) }),
  z.strictObject({
    type: z.literal('arrange'),
    /** The complete musical request for the arranger, in English. */
    request: z.string().min(1).max(600),
    /** Short progress line in musical terms, in the user's language. */
    progress: z.string().max(80),
    patch: SettingsPatch.nullable(),
  }),
]);
export type SolAction = z.infer<typeof SolAction>;

export const SolTurn = z.strictObject({
  /** At most two short sentences, in the user's language. */
  reply: z.string().max(300),
  action: SolAction,
});
export type SolTurn = z.infer<typeof SolTurn>;

/* ───────────────────────── Shared settings model ───────────────────────── */

export const SeatSettings = z.strictObject({
  muted: z.boolean(),
  level: z.number().min(0).max(1.5),
  kind: z.string().max(40),
});
export type SeatSettings = z.infer<typeof SeatSettings>;

/** Playback settings saved with a version: key, speed, guide and each seat's instrument and level. */
export const VersionSettings = z.strictObject({
  transpose: z.number().int().min(-12).max(12),
  speed: z.number().min(0.25).max(2),
  guideLevel: z.number().min(0).max(1.5),
  seats: z.partialRecord(z.enum(SEATS), SeatSettings),
  keepSingingRhythm: z.boolean(),
});
export type VersionSettings = z.infer<typeof VersionSettings>;

/** JSON Schema for a strict structured-output call. */
export function jsonSchemaOf(name: string, schema: z.ZodType): { name: string; schema: Record<string, unknown> } {
  const js = strictCompatible(z.toJSONSchema(schema, { target: 'draft-7' }));
  const out: Record<string, unknown> = isRecord(js) ? { ...js } : {};
  delete out.$schema;
  return { name, schema: out };
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Strict structured outputs accept anyOf (not oneOf) and inclusive bounds only. */
function strictCompatible(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(strictCompatible);
  if (!isRecord(v)) return v;
  const o: Record<string, unknown> = {};
  for (const [k, x] of Object.entries(v)) {
    if (k === 'oneOf') o.anyOf = strictCompatible(x);
    else if (k === 'exclusiveMinimum') o.minimum = x;
    else if (k === 'exclusiveMaximum') o.maximum = x;
    else if (k === 'default') continue;
    else o[k] = strictCompatible(x);
  }
  return o;
}
