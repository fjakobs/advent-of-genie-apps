import { z } from 'zod';

/* ------------------------------------------------------------------ */
/* Request / retrieval shapes                                          */
/* ------------------------------------------------------------------ */

export const AskRequest = z.object({
  question: z.string().trim().min(3).max(500),
  history: z
    .array(
      z.object({
        question: z.string().max(500),
        answer: z.string().max(6000),
      }),
    )
    .max(6)
    .default([]),
});
export type AskRequest = z.infer<typeof AskRequest>;

const num = z.union([z.number(), z.string()]).transform((v) => Number(v));
const optStr = z.string().nullish().transform((v) => v ?? null);

export const PassageRow = z.object({
  chunk_id: z.string(),
  document_id: z.string(),
  section_title: optStr,
  text: z.string(),
  chunk_url: optStr,
  search_score: num,
  title: optStr,
  author: optStr,
  source_type: optStr,
  source_url: optStr,
  license: optStr,
  attribution: optStr,
  publication_year: z.union([z.number(), z.string()]).nullish().transform((v) => (v == null ? null : Number(v))),
  // The warehouse result may arrive as a JSON string or already parsed.
  entities_json: z.union([z.string(), z.array(z.unknown())]).nullish(),
});

export const EntityHitRow = z.object({
  entity_id: z.string(),
  name: z.string(),
  short_description: optStr,
  detailed_description: optStr,
  search_score: num,
});

export type PassageRow = z.infer<typeof PassageRow>;
export type EntityHitRow = z.infer<typeof EntityHitRow>;

export interface RetrievedPassage {
  chunkId: string;
  documentId: string;
  section: string | null;
  text: string;
  url: string | null;
  score: number;
  title: string | null;
  author: string | null;
  sourceType: string | null;
  license: string | null;
  attribution: string | null;
  year: number | null;
  entityIds: string[];
  /** Names of the documented entities, used for the prompt only. */
  entityNames: { id: string; name: string }[];
}

export interface RetrievedEntity {
  id: string;
  score: number;
  /** "index": returned by the entities Vector Search index. "passage": documented in a retrieved passage. */
  via: 'index' | 'passage' | 'both';
  passageCount: number;
}

export function shapePassages(rows: Record<string, unknown>[]): RetrievedPassage[] {
  return rows.flatMap((raw) => {
    const r = PassageRow.safeParse(raw);
    if (!r.success) {
      console.warn('[ask] skipped passage row', r.error.issues[0]?.path.join('.'), r.error.issues[0]?.message);
      return [];
    }
    const p = r.data;
    let linked: { id: string; name: string }[] = [];
    try {
      const parsed = z.array(z.object({ id: z.string(), name: z.string() })).safeParse(
        typeof p.entities_json === 'string' ? JSON.parse(p.entities_json) : (p.entities_json ?? []),
      );
      linked = parsed.success ? parsed.data : [];
    } catch {
      linked = [];
    }
    return [
      {
        chunkId: p.chunk_id,
        documentId: p.document_id,
        section: p.section_title,
        text: p.text,
        url: p.chunk_url ?? p.source_url,
        score: p.search_score,
        title: p.title,
        author: p.author,
        sourceType: p.source_type,
        license: p.license,
        attribution: p.attribution,
        year: p.publication_year,
        entityIds: linked.map((l) => l.id),
        entityNames: linked,
      },
    ];
  });
}

export function shapeEntityHits(rows: Record<string, unknown>[]): EntityHitRow[] {
  return rows.flatMap((raw) => {
    const r = EntityHitRow.safeParse(raw);
    return r.success ? [r.data] : [];
  });
}

/** Merge index hits and passage-documented entities into one ranked set. */
export function mergeEntities(hits: EntityHitRow[], passages: RetrievedPassage[]): RetrievedEntity[] {
  const map = new Map<string, RetrievedEntity>();
  for (const h of hits) map.set(h.entity_id, { id: h.entity_id, score: h.search_score, via: 'index', passageCount: 0 });
  passages.forEach((p) => {
    for (const id of p.entityIds) {
      const cur = map.get(id);
      if (cur) {
        cur.passageCount += 1;
        if (cur.via === 'index') cur.via = 'both';
        cur.score = Math.max(cur.score, p.score * 0.9);
      } else {
        map.set(id, { id, score: p.score * 0.85, via: 'passage', passageCount: 1 });
      }
    }
  });
  return [...map.values()].sort((a, b) => b.score + b.passageCount * 0.01 - (a.score + a.passageCount * 0.01));
}

/* ------------------------------------------------------------------ */
/* Prompt + validation of the model's structured answer                */
/* ------------------------------------------------------------------ */

const ModelAnswer = z.object({
  confidence: z.enum(['well_supported', 'partial', 'insufficient']),
  caveat: z.string().nullish(),
  sections: z
    .array(
      z.object({
        heading: z.string().max(160),
        paragraphs: z.array(z.string().max(3000)).max(6),
      }),
    )
    .max(6),
  cited_passages: z.array(z.string()).max(40),
  relevant_entities: z.array(z.string()).max(40),
});

export type Segment =
  | { kind: 'text'; text: string }
  | { kind: 'cite'; chunkId: string; n: number }
  | { kind: 'entity'; entityId: string; text: string };

export interface AnswerPayload {
  confidence: 'well_supported' | 'partial' | 'insufficient';
  caveat: string | null;
  sections: { heading: string; paragraphs: Segment[][] }[];
  citedChunkIds: string[];
  entityIds: string[];
  plainText: string;
}

export interface PromptInput {
  question: string;
  history: AskRequest['history'];
  passages: RetrievedPassage[];
  entities: { id: string; name: string; description: string | null }[];
}

const SYSTEM = `You are the scholarly guide of the Christmas Folklore Explorer, a museum-style atlas of Christmas traditions, folklore figures and their historical origins.
Answer ONLY from the numbered evidence passages provided. Never use outside knowledge for factual claims and never invent sources.

Rules:
- Cite every factual sentence with passage markers like [P3] placed right after the claim. Use only markers that exist in the evidence list.
- When you mention one of the listed folklore entities, wrap it as [[E4|display name]] using its marker from the entity list. Only use listed entity markers.
- If the evidence is thin, off-topic or does not answer the question, say so plainly and set confidence to "insufficient" or "partial".
- If sources disagree or present competing theories (e.g. pagan vs. Christian origins), say so explicitly and attribute each view to its passage.
- Gutenberg books are 19th/early-20th century writers; their claims may be dated. Wikipedia passages are modern encyclopedia summaries. Note this when it matters.
- Be concise and evocative: 2–4 short sections, each with 1–2 paragraphs of 2–4 sentences. No bullet lists.
- This may be a follow-up question; earlier exchanges are given for context only. Their citations are not evidence now.

Respond with ONLY a JSON object, no prose and no code fences, of this shape:
{"confidence":"well_supported"|"partial"|"insufficient","caveat":string|null,"sections":[{"heading":string,"paragraphs":[string]}],"cited_passages":["P1"],"relevant_entities":["E2"]}
"caveat" briefly states missing evidence or disagreement between sources, or null.`;

export function buildMessages(input: PromptInput) {
  const evidence = input.passages
    .map((p, i) => {
      const src = [p.title, p.author, p.year ? String(p.year) : null, p.sourceType].filter(Boolean).join(' · ');
      const section = p.section ? ` — section: ${p.section.slice(0, 120)}` : '';
      return `[P${i + 1}] (${src}${section})\n${p.text.slice(0, 1800)}`;
    })
    .join('\n\n');
  const entities = input.entities
    .map((e, i) => `[E${i + 1}] ${e.name}${e.description ? ` — ${e.description.slice(0, 200)}` : ''}`)
    .join('\n');
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  for (const h of input.history) {
    messages.push({ role: 'user', content: h.question });
    messages.push({ role: 'assistant', content: h.answer.slice(0, 2500) });
  }
  messages.push({
    role: 'user',
    content: `${SYSTEM}\n\n---\n\nQuestion: ${input.question}\n\nEVIDENCE PASSAGES\n${evidence || '(none retrieved)'}\n\nFOLKLORE ENTITIES\n${entities || '(none retrieved)'}\n\nReturn the JSON object now.`,
  });
  return messages;
}

function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('No JSON object in model output');
  return JSON.parse(text.slice(start, end + 1));
}

/** Parse the model's text into validated segments. Every id is checked against the retrieved data. */
export function validateAnswer(text: string, input: PromptInput): AnswerPayload {
  const parsed = ModelAnswer.parse(extractJson(text));
  const passageByRef = new Map(input.passages.map((p, i) => [`P${i + 1}`, p.chunkId]));
  const entityByRef = new Map(input.entities.map((e, i) => [`E${i + 1}`, e.id]));
  const citeOrder = new Map<string, number>();
  const mentioned = new Set<string>();

  const tokenRe = /\[\[(E\d+)\|([^\]]+)\]\]|\[(P\d+(?:\s*,\s*P\d+)*)\]/g;
  const toSegments = (para: string): Segment[] => {
    const out: Segment[] = [];
    let last = 0;
    for (const m of para.matchAll(tokenRe)) {
      const idx = m.index ?? 0;
      if (idx > last) out.push({ kind: 'text', text: para.slice(last, idx) });
      if (m[1]) {
        const entityId = entityByRef.get(m[1]);
        if (entityId) {
          mentioned.add(entityId);
          out.push({ kind: 'entity', entityId, text: m[2] ?? '' });
        } else out.push({ kind: 'text', text: m[2] ?? '' });
      } else if (m[3]) {
        for (const ref of m[3].split(',').map((s) => s.trim())) {
          const chunkId = passageByRef.get(ref);
          if (!chunkId) continue; // invented citation: dropped
          if (!citeOrder.has(chunkId)) citeOrder.set(chunkId, citeOrder.size + 1);
          out.push({ kind: 'cite', chunkId, n: citeOrder.get(chunkId) ?? 0 });
        }
      }
      last = idx + m[0].length;
    }
    if (last < para.length) out.push({ kind: 'text', text: para.slice(last) });
    // Tidy spaces left before punctuation by dropped markers.
    return out;
  };

  const sections = parsed.sections.map((s) => ({
    heading: s.heading,
    paragraphs: s.paragraphs.map(toSegments),
  }));
  for (const ref of parsed.cited_passages) {
    const id = passageByRef.get(ref);
    if (id && !citeOrder.has(id)) citeOrder.set(id, citeOrder.size + 1);
  }
  for (const ref of parsed.relevant_entities) {
    const id = entityByRef.get(ref);
    if (id) mentioned.add(id);
  }
  const plainText = sections
    .map((s) => `${s.heading}\n${s.paragraphs.map((p) => p.map((seg) => (seg.kind === 'cite' ? '' : seg.text)).join('')).join('\n')}`)
    .join('\n\n');

  return {
    confidence: citeOrder.size === 0 && parsed.confidence === 'well_supported' ? 'partial' : parsed.confidence,
    caveat: parsed.caveat ?? (citeOrder.size === 0 ? 'No retrieved passage could be cited for this answer.' : null),
    sections,
    citedChunkIds: [...citeOrder.keys()],
    entityIds: [...mentioned],
    plainText,
  };
}

const ChatCompletion = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.union([
            z.string(),
            z.array(z.object({ type: z.string(), text: z.string().optional() }).loose()),
          ]),
        }).loose(),
      }).loose(),
    )
    .min(1),
});

export function completionText(raw: unknown): string {
  // The serving proxy may wrap the endpoint's JSON in a { data: ... } envelope.
  const direct = ChatCompletion.safeParse(raw);
  const body = direct.success ? direct.data : z.object({ data: ChatCompletion }).parse(raw).data;
  const first = body.choices[0];
  if (!first) throw new Error('Model returned no choices');
  const c = first.message.content;
  return typeof c === 'string' ? c : c.map((p) => p.text ?? '').join('');
}

/* ------------------------------------------------------------------ */
/* Origin check for state-changing routes                              */
/* ------------------------------------------------------------------ */

function hostnameOf(value: string | undefined): string | null {
  if (!value) return null;
  const first = (value.split(',')[0] ?? '').trim();
  try {
    return new URL(first.includes('://') ? first : `http://${first}`).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function originAllowed(headers: Record<string, string | string[] | undefined>): boolean {
  const origin = headers['origin'];
  if (typeof origin !== 'string' || origin === '') return true;
  const fwd = headers['x-forwarded-host'];
  const host = typeof fwd === 'string' && fwd ? fwd : typeof headers['host'] === 'string' ? headers['host'] : undefined;
  const expected = hostnameOf(host);
  const actual = hostnameOf(origin);
  return expected !== null && actual === expected;
}


/* ---------------- embeddings / meaning search ---------------- */

export const SemanticRequest = z.object({ query: z.string().trim().min(2).max(200) });

const EmbeddingResponse = z.object({
  data: z.array(z.object({ embedding: z.array(z.number()).min(1) })).min(1),
});

/** First embedding vector from an embeddings endpoint response. */
export function embeddingOf(response: unknown): number[] {
  // The serving proxy may wrap the endpoint's JSON in a { data: ... } envelope.
  const direct = EmbeddingResponse.safeParse(response);
  const parsed = direct.success ? direct.data : z.object({ data: EmbeddingResponse }).parse(response).data;
  const first = parsed.data[0];
  if (!first) throw new Error('Embedding response had no vectors');
  return first.embedding;
}

const SemanticRow = z.object({ entity_id: z.string(), search_score: z.coerce.number() });

export function shapeSemanticHits(rows: unknown): { id: string; score: number }[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((r) => {
    const p = SemanticRow.safeParse(r);
    return p.success ? [{ id: p.data.entity_id, score: p.data.search_score }] : [];
  });
}
