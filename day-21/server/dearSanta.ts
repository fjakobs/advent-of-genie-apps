import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { getExecutionContext, sql } from '@databricks/appkit';
import { LEXICON, LEXICON_BY_ID, matchLexicon } from '../shared/lexicon';
import { noiseRatio, readableText } from '../shared/letterText';

/**
 * Dear Santa: reads a visitor's letter with AI, then finds the three historical
 * letters whose wishes are closest — by shared wishes and by meaning (embeddings).
 * Every Databricks call runs as the signed-in user (the caller of `asUser(req)`).
 */

const EXTRACT_MODEL = 'system.ai.claude-haiku-4-5';
const EXPLAIN_MODEL = 'system.ai.claude-sonnet-5-5';
const EMBED_MODEL = 'system.ai.gte-large-en';

const CANDIDATE_SQL = readFileSync(path.resolve(process.cwd(), 'config/queries/santa_candidates.obo.sql'), 'utf8');

export const DearSantaBody = z.object({
  letter: z.string().trim().min(15).max(2000),
});

type Stage = 'reading' | 'searching' | 'comparing' | 'writing';
type Emit = (event: Record<string, unknown>) => void;

// ---------- AI Gateway ----------

async function gateway(route: 'chat/completions' | 'embeddings', body: unknown): Promise<unknown> {
  const { client } = getExecutionContext();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const res = await client.request({
    method: 'POST',
    path: `/ai-gateway/mlflow/v1/${route}`,
    headers,
    body: JSON.stringify(body),
  });
  return res.json();
}

const ChatResponse = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.union([z.string(), z.array(z.object({ text: z.string().optional() }))]) }) })).min(1),
});

async function chatJson<T>(model: string, system: string, user: string, schema: z.ZodType<T>, maxTokens: number): Promise<T> {
  const raw = await gateway('chat/completions', {
    model,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
  const parsed = ChatResponse.parse(raw);
  const content = parsed.choices[0]?.message.content;
  const text = typeof content === 'string' ? content : (content ?? []).map((c) => c.text ?? '').join('');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model reply had no JSON object');
  return schema.parse(JSON.parse(text.slice(start, end + 1)));
}

const EmbedResponse = z.object({ data: z.array(z.object({ embedding: z.array(z.number()), index: z.number().optional() })) });

async function embed(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += 16) {
    const batch = texts.slice(i, i + 16).map((t) => t.slice(0, 2000));
    const parsed = EmbedResponse.parse(await gateway('embeddings', { model: EMBED_MODEL, input: batch }));
    const ordered = [...parsed.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    for (const d of ordered) out.push(d.embedding);
  }
  return out;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// ---------- Step 1: read the visitor's letter ----------

const Extraction = z.object({
  wishes: z
    .array(
      z.object({
        phrase: z.string(),
        gift: z.string(),
        ids: z.array(z.string()).default([]),
      }),
    )
    .max(12)
    .default([]),
  themes: z.array(z.string()).default([]),
  search_terms: z.array(z.string()).max(12).default([]),
});

const LEXICON_PROMPT = LEXICON.map((e) => `${e.id}: ${e.label} (${e.category})`).join('\n');

async function readVisitorLetter(letter: string) {
  const system = `You read a modern child's letter to Santa and map it to an archive of letters from 1909–1923.
Return only JSON: {"wishes":[{"phrase":"exact words copied from the letter","gift":"short plain name","ids":["archive ids that are the closest 1909–1923 equivalent"]}],"themes":["archive theme ids"],"search_terms":["lowercase words a child in 1915 might have used for the same wishes"]}
Rules: "phrase" must be copied verbatim from the letter. Map modern things to period equivalents (video game console -> mechanical_toy; drone -> airplane; scooter -> bicycle or wagon; Barbie -> doll; phone -> watch only if nothing better; dad deployed -> war). Use only ids from this list:
${LEXICON_PROMPT}
Include non-gift wishes (family, health, other children, being good, war or soldiers) as themes when the letter expresses them. Give 3–8 search_terms using old-fashioned words. No commentary.`;
  const out = await chatJson(EXTRACT_MODEL, system, letter, Extraction, 900);
  const lower = letter.toLowerCase();
  const wishes = out.wishes
    .map((w) => ({ ...w, ids: w.ids.filter((id) => id in LEXICON_BY_ID) }))
    .filter((w) => w.phrase.trim().length > 0);
  const themes = out.themes.filter((id) => LEXICON_BY_ID[id]?.kind === 'theme');
  const terms = out.search_terms
    .map((t) => t.toLowerCase().replace(/[^a-z' -]/g, '').trim())
    .filter((t) => t.length >= 3 && t.length <= 30);
  // Words the visitor used that the lexicon already recognises
  const direct = matchLexicon(letter);
  const ids = [...new Set([...wishes.flatMap((w) => w.ids), ...themes, ...direct])];
  const highlightPhrases = wishes.map((w) => w.phrase.trim()).filter((p) => p.length > 1 && lower.includes(p.toLowerCase()));
  return { wishes, themes, terms: [...new Set(terms)], ids, highlightPhrases };
}

// ---------- Step 2: candidates from the archive ----------

const CandidateRow = z.object({
  letter_key: z.string(),
  publication_date: z.string().nullable(),
  letter_year: z.coerce.number().nullable(),
  letter_text: z.string(),
  newspaper_reference: z.string().nullable().optional(),
  pdf_page: z.coerce.number().nullable().optional(),
  source_url: z.string().nullable().optional(),
});
type Candidate = z.infer<typeof CandidateRow>;

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

type Analytics = {
  query: (q: string, p?: Record<string, ReturnType<typeof sql.string>>, format?: Record<string, string>) => Promise<unknown>;
};

const StatementResult = z.object({
  columnNames: z.array(z.string()).optional(),
  data: z.array(z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())])).optional(),
});

/** Turns a statement result (column names + row arrays) into row objects. */
function toRows(result: unknown): unknown[] {
  if (Array.isArray(result)) return result;
  const parsed = StatementResult.safeParse(result);
  if (!parsed.success) return [];
  const cols = parsed.data.columnNames ?? [];
  return (parsed.data.data ?? []).map((r) => (Array.isArray(r) ? Object.fromEntries(cols.map((c, i) => [c, r[i] ?? null])) : r));
}

async function findCandidates(analytics: Analytics, ids: string[], terms: string[]): Promise<Candidate[]> {
  const patterns = [
    ...ids.map((id) => LEXICON_BY_ID[id]?.pattern).filter((p): p is string => !!p),
    ...terms.map((t) => `\\b${escapeRegex(t)}`),
  ];
  const pattern = patterns.length ? patterns.join('|') : '\\bplease\\b';
  const result = await analytics.query(CANDIDATE_SQL, { pattern: sql.string(pattern) }, { disposition: 'INLINE', format: 'JSON_ARRAY' });
  const rows = toRows(result);
  const parsed = z.array(CandidateRow).safeParse(rows);
  if (!parsed.success) {
    const first: unknown = Array.isArray(rows) ? rows[0] : rows;
    const shape = first && typeof first === 'object' ? Object.keys(first).join(',') : typeof first;
    console.error('[dear-santa] candidate shape', shape, parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join(' | '));
    throw new Error('Unexpected candidate rows');
  }
  return parsed.data;
}

// ---------- Step 4: explain the matches ----------

const Explanation = z.object({
  connection: z.string(),
  matches: z.array(z.object({ key: z.string(), shared: z.array(z.string()).max(5).default([]), note: z.string() })),
});

// ---------- The whole journey ----------

export async function runDearSanta(analytics: Analytics, letter: string, emit: Emit) {
  const stage = (s: Stage) => emit({ type: 'stage', stage: s });

  stage('reading');
  const visitor = await readVisitorLetter(letter);

  stage('searching');
  const candidates = await findCandidates(analytics, visitor.ids, visitor.terms);
  const wanted = new Set(visitor.ids);
  const scored = candidates
    .filter((c) => noiseRatio(c.letter_text) <= 0.2)
    .map((c) => {
      const text = c.letter_text.toLowerCase();
      const matched = matchLexicon(c.letter_text);
      const shared = matched.filter((id) => wanted.has(id));
      const termHits = visitor.terms.filter((t) => text.includes(t)).length;
      // Shared feelings (family, war, other children) weigh more than shared toys
      const weight = shared.reduce((acc, id) => acc + (LEXICON_BY_ID[id]?.kind === 'theme' ? 1.75 : 1), 0);
      return { c, shared, overlap: weight + 0.5 * termHits };
    })
    .sort((a, b) => b.overlap - a.overlap || a.c.letter_text.length - b.c.letter_text.length);
  const seen = new Set<string>();
  const pool = scored
    .filter(({ c }) => {
      const sig = readableText(c.letter_text).toLowerCase().replace(/\W+/g, ' ').slice(0, 120);
      if (seen.has(sig)) return false;
      seen.add(sig);
      return true;
    })
    .slice(0, 40);

  stage('comparing');
  const vectors = await embed([letter, ...pool.map(({ c }) => readableText(c.letter_text))]);
  const visitorVec = vectors[0] ?? [];
  const withSim = pool.map((p, i) => ({ ...p, sim: cosine(visitorVec, vectors[i + 1] ?? []) }));
  const sims = withSim.map((p) => p.sim);
  const overlaps = withSim.map((p) => p.overlap);
  const norm = (v: number, arr: number[]) => {
    const lo = Math.min(...arr);
    const hi = Math.max(...arr);
    return hi > lo ? (v - lo) / (hi - lo) : 1;
  };
  const ranked = withSim
    .map((p) => ({ ...p, score: 0.5 * norm(p.sim, sims) + 0.5 * norm(p.overlap, overlaps) }))
    .sort((a, b) => b.score - a.score);
  // Prefer three different Christmases
  const picks: typeof ranked = [];
  for (const r of ranked) {
    if (picks.length >= 3) break;
    if (picks.some((p) => p.c.letter_year === r.c.letter_year)) continue;
    picks.push(r);
  }
  for (const r of ranked) {
    if (picks.length >= 3) break;
    if (!picks.includes(r)) picks.push(r);
  }
  if (picks.length === 0) {
    emit({ type: 'result', visitor, matches: [], connection: null, searched: candidates.length });
    return;
  }

  stage('writing');
  const explainSystem = `You are the archivist of Santa's Mailroom, a collection of children's letters to Santa printed in a newspaper between 1909 and 1923.
Compare a modern letter with historical letters. Return only JSON:
{"connection":"2–3 warm sentences on what the modern child shares with these children across time","matches":[{"key":"letter key","shared":["up to 4 short phrases naming wishes or feelings both letters share"],"note":"one sentence on this letter, grounded only in its words"}]}
Never invent names, places or facts not in the letters. Quote sparingly. Plain language, no exclamation marks.`;
  const explainUser = [
    `MODERN LETTER:\n${letter}`,
    ...picks.map((p) => `HISTORICAL LETTER key=${p.c.letter_key} published ${p.c.publication_date ?? 'unknown'}:\n${readableText(p.c.letter_text).slice(0, 1200)}`),
  ].join('\n\n');
  let explanation: z.infer<typeof Explanation> | null = null;
  try {
    explanation = await chatJson(EXPLAIN_MODEL, explainSystem, explainUser, Explanation, 900);
  } catch (err) {
    console.error('[dear-santa] explanation failed', err instanceof Error ? err.message.slice(0, 300) : 'unknown');
  }

  emit({
    type: 'result',
    visitor: { wishes: visitor.wishes, ids: visitor.ids, highlightPhrases: visitor.highlightPhrases },
    connection: explanation?.connection ?? null,
    searched: candidates.length,
    matches: picks.map((p) => {
      const ex = explanation?.matches.find((m) => m.key === p.c.letter_key);
      return {
        letter_key: p.c.letter_key,
        publication_date: p.c.publication_date,
        letter_year: p.c.letter_year,
        letter_text: p.c.letter_text,
        newspaper_reference: p.c.newspaper_reference ?? null,
        pdf_page: p.c.pdf_page ?? null,
        source_url: p.c.source_url ?? null,
        shared_ids: p.shared,
        shared: ex?.shared ?? p.shared.map((id) => LEXICON_BY_ID[id]?.label ?? id),
        note: ex?.note ?? null,
        similarity: Math.round(p.sim * 100) / 100,
      };
    }),
  });
}

// ---------- HTTP plumbing ----------

function hostnameOf(value: string | undefined): string | null {
  if (!value) return null;
  try {
    return new URL(value.includes('://') ? value : `http://${value}`).hostname;
  } catch {
    return null;
  }
}

/** State-changing requests must come from this app's own origin. */
export function sameOrigin(req: Request): boolean {
  const origin = req.get('origin');
  if (!origin) return true;
  const forwarded = req.get('x-forwarded-host')?.split(',')[0]?.trim();
  const expected = hostnameOf(forwarded) ?? hostnameOf(req.get('host'));
  return !!expected && hostnameOf(origin) === expected;
}

export function streamWriter(res: Response) {
  res.status(200);
  res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  const heartbeat = setInterval(() => res.write(`${JSON.stringify({ type: 'ping' })}\n`), 10_000);
  return {
    emit: (event: Record<string, unknown>) => res.write(`${JSON.stringify(event)}\n`),
    end: () => {
      clearInterval(heartbeat);
      res.end();
    },
  };
}
