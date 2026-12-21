/**
 * Listening tasks: critique (ears first, no score), performance patch proposal (text-only, Astra
 * high effort, validated), and blind A/B judgment on loudness-matched, neutrally labelled clips.
 */
import { z } from 'zod';
import { GATEWAY_PATHS, GatewayCallError, LISTENER_MODELS, type GatewayClient } from './gateway';
import { listenVia, type RouteId } from './listeners';
import { PerformancePatch } from '../../shared/audio/performance';
import { jsonSchemaOf } from '../../shared/compose/plan';
import { field, isRecord } from '../../shared/audio/json';

export const PROMPT_VERSION = { critique: 'critique/1', propose: 'propose/1', judge: 'judge/1' } as const;

const INSTRUMENTS = ['guide melody', 'piano', 'bass', 'glockenspiel', 'drum', 'whole mix'] as const;

export const Critique = z.strictObject({
  overall: z.strictObject({
    naturalness: z.number().int().min(1).max(10),
    singability: z.number().int().min(1).max(10),
    summary: z.string().max(400),
  }),
  aspects: z.strictObject({
    phraseShape: z.string().max(200),
    attacksAndReleases: z.string().max(200),
    repeatedNotes: z.string().max(200),
    pulse: z.string().max(200),
    guideAudibility: z.string().max(200),
    balance: z.string().max(200),
    harshness: z.string().max(200),
    room: z.string().max(200),
  }),
  findings: z
    .array(
      z.strictObject({
        start: z.number().min(0).max(120),
        end: z.number().min(0).max(120),
        symptom: z.string().max(240),
        instrument: z.enum(INSTRUMENTS),
        severity: z.enum(['low', 'medium', 'high']),
        confidence: z.number().min(0).max(1),
        intervention: z.string().max(240),
      })
    )
    .max(3),
});
export type Critique = z.infer<typeof Critique>;

const critiqueSchema = () => jsonSchemaOf('band_critique', Critique).schema;

export async function critique(gw: GatewayClient, route: RouteId, wav: Uint8Array, instruments: string[]): Promise<Critique> {
  const r = await listenVia(gw, route, [{ label: 'Recording', wav }], {
    system:
      'You are an experienced music director and recording engineer. You judge only what you hear. Be concrete and honest; do not invent problems.',
    prompt: [
      'This recording is the accompaniment a learner sings along to: a small acoustic Christmas band with a soft flute-like guide that plays the tune for the singer.',
      `Instruments you may hear: ${instruments.join(', ')}.`,
      'Listen to the whole recording first. Judge it as music for a singer: phrase shape, attacks and releases, how repeated notes sound, pulse, whether the guide melody is easy to follow, balance, harshness, and the room sound.',
      'Then name at most three concrete problems, each with start and end time in seconds from the start of the recording, the symptom, the instrument, severity, your confidence, and one specific change to the performance (how it is played, not which notes).',
      'If something sounds good, say so in the aspects; list fewer problems rather than weak ones.',
    ].join('\n'),
    schemaName: 'band_critique',
    schema: critiqueSchema(),
    effort: 'medium',
    maxOutputTokens: 6000,
    timeoutMs: 240_000,
  });
  const parsed = Critique.safeParse(r.json);
  if (!parsed.success) throw new GatewayCallError('error', 'The listener returned an invalid critique', 200);
  return parsed.data;
}

export const Proposal = z.strictObject({
  patch: PerformancePatch,
  explanation: z.string().max(220).describe('One plain sentence for the singer: what will sound different.'),
  changes: z.array(z.strictObject({ finding: z.number().int().min(0).max(2), change: z.string().max(200) })).max(6),
});
export type Proposal = z.infer<typeof Proposal>;

const proposalSchema = () => jsonSchemaOf('performance_proposal', Proposal).schema;

export interface ProposalContext {
  critique: unknown;
  events: unknown;
  phrases: unknown;
  current: PerformancePatch;
  faults: unknown;
  measures: unknown;
  attempt: number;
  avoid: unknown;
}

export async function propose(gw: GatewayClient, c: ProposalContext): Promise<Proposal> {
  const input = [
    {
      role: 'user',
      content: [
        {
          type: 'input_text',
          text: [
            'You adjust the PERFORMANCE layer of a synthesized accompaniment for a learner singing "O Tannenbaum" (3/4, 96 QPM, 1-beat pickup, form A B A, 22.5 s).',
            'You may change only the parameters in the patch schema, within their ranges. You can never change notes, pitches, rhythm, tempo, count-in, lyrics, style or arrangement; guide attacks never move.',
            'Goal: fix the verified problems a listener heard, so the band sounds like players and stays easy to sing with. Make the smallest set of changes that addresses them; do not overdo dynamics (the guide must stay clear and steady).',
            'Consider: dynamic arc over phrases, lighter unstressed syllables, connected guide notes with a breath before repeated notes, gentle bass releases, natural piano decay, softer return of the opening phrase.',
            c.attempt > 1 ? 'An earlier candidate did not win a blind comparison; try a clearly different, more conservative balance of changes.' : '',
            '',
            `Verified critique (heard before any score was shown):\n${JSON.stringify(c.critique)}`,
            `Measured events per instrument:\n${JSON.stringify(c.events)}`,
            `Phrase boundaries (seconds):\n${JSON.stringify(c.phrases)}`,
            `Implementation checks:\n${JSON.stringify(c.faults)}`,
            `Measured mix:\n${JSON.stringify(c.measures)}`,
            `Current patch:\n${JSON.stringify(c.current)}`,
            c.avoid ? `Candidates already tried (do not repeat):\n${JSON.stringify(c.avoid)}` : '',
          ]
            .filter(Boolean)
            .join('\n'),
        },
      ],
    },
  ];
  const resp = await gw.post(
    GATEWAY_PATHS.openaiResponses,
    {
      model: LISTENER_MODELS.astra,
      reasoning: { effort: 'high' },
      max_output_tokens: 16000,
      instructions: 'You are a meticulous arranger and performer. Output only the requested JSON.',
      input,
      text: { format: { type: 'json_schema', name: 'performance_proposal', strict: true, schema: proposalSchema() } },
    },
    300_000
  );
  const text = textOf(resp);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new GatewayCallError('error', 'The model returned unreadable JSON', 200);
  }
  const parsed = Proposal.safeParse(json);
  if (!parsed.success) throw new GatewayCallError('error', 'The model proposed an invalid patch', 200);
  return parsed.data;
}

function textOf(resp: unknown): string {
  if (!isRecord(resp)) return '';
  if (typeof resp.output_text === 'string') return resp.output_text;
  let s = '';
  if (Array.isArray(resp.output))
    for (const it of resp.output)
      if (isRecord(it) && it.type === 'message' && Array.isArray(it.content))
        for (const c of it.content) {
          const t = field(c, 'text');
          if (typeof t === 'string') s += t;
        }
  return s;
}

export const Judgment = z.strictObject({
  preferred: z.enum(['Clip 1', 'Clip 2', 'no preference']),
  confidence: z.number().min(0).max(1),
  reasons: z.string().max(500),
  regressions: z
    .array(z.strictObject({ clip: z.enum(['Clip 1', 'Clip 2']), start: z.number().min(0).max(120), end: z.number().min(0).max(120), issue: z.string().max(200), severity: z.enum(['low', 'medium', 'high']) }))
    .max(4),
});
export type Judgment = z.infer<typeof Judgment>;

const judgeSchema = () => jsonSchemaOf('blind_judgment', Judgment).schema;

/** One fresh, blind judgment. Clips are loudness-matched and labelled only "Clip 1" / "Clip 2". */
export async function judge(gw: GatewayClient, route: RouteId, clip1: Uint8Array, clip2: Uint8Array): Promise<Judgment> {
  const r = await listenVia(gw, route, [{ label: 'Clip 1', wav: clip1 }, { label: 'Clip 2', wav: clip2 }], {
    system: 'You are a blind listening judge. You know nothing about how the clips were made. Judge only what you hear.',
    prompt: [
      'Two recordings of the same accompaniment for a learner singing a Christmas carol: a small acoustic band with a soft guide melody. They have the same notes and are level-matched.',
      'Which one would you rather sing along with, as music played by real players: natural phrasing, attacks and releases, repeated notes, steady pulse, a guide melody that is easy to follow, good balance, no harshness?',
      'Answer "no preference" if you cannot hear a meaningful difference. List any place where a clip is clearly worse (a regression) with times in seconds.',
    ].join('\n'),
    schemaName: 'blind_judgment',
    schema: judgeSchema(),
    effort: 'medium',
    maxOutputTokens: 5000,
    timeoutMs: 240_000,
  });
  const parsed = Judgment.safeParse(r.json);
  if (!parsed.success) throw new GatewayCallError('error', 'The judge returned an invalid answer', 200);
  return parsed.data;
}
