import type { Request } from 'express';
import { z } from 'zod';

// Calls the space's chat model on behalf of the signed-in user (model-serving scope).

export class AiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** Which configured model to call: the main model (photo reading, sentences) or the low-cost grader. */
export type ModelSlot = 'DATABRICKS_SERVING_ENDPOINT_NAME' | 'GRADER_ENDPOINT_NAME';

function config(req: Request, slot: ModelSlot = 'DATABRICKS_SERVING_ENDPOINT_NAME') {
  const host = process.env.DATABRICKS_HOST?.trim();
  const endpoint = process.env[slot]?.trim();
  if (!host) throw new AiError('DATABRICKS_HOST is not configured', 500);
  if (!endpoint) throw new AiError(`${slot} is not configured`, 500);
  const token = req.header('x-forwarded-access-token')?.trim();
  if (!token) throw new AiError('No user token was forwarded', 401);
  const base = (host.startsWith('http') ? host : `https://${host}`).replace(/\/$/, '');
  return { url: `${base}/serving-endpoints/${encodeURIComponent(endpoint)}/invocations`, token };
}

export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };
export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

// Reasoning models return content as a list of parts (reasoning + text); keep only the text.
const PartSchema = z.object({ type: z.string(), text: z.string().optional() });
const CompletionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.union([z.string(), z.array(PartSchema), z.null()]).optional() }) })),
});
const textOf = (c: string | z.infer<typeof PartSchema>[] | null | undefined): string =>
  typeof c === 'string' ? c : (c ?? []).filter((p) => p.type === 'text').map((p) => p.text ?? '').join('');

export async function complete(req: Request, messages: ChatMessage[], maxTokens: number, slot?: ModelSlot): Promise<string> {
  const { url, token } = config(req, slot);
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    // Newer models (e.g. Claude Opus 5.5) reject `temperature`; only the grader gets it, for steadier verdicts.
    body: JSON.stringify({ messages, max_tokens: maxTokens, ...(slot === 'GRADER_ENDPOINT_NAME' ? { temperature: 0 } : {}) }),
    signal: AbortSignal.timeout(55_000),
  });
  if (!res.ok) {
    console.error('model call failed', res.status, (await res.text()).slice(0, 500));
    throw new AiError('The AI model could not be reached', res.status === 403 ? 403 : 502);
  }
  const parsed = CompletionSchema.safeParse(await res.json());
  if (!parsed.success) throw new AiError('Unexpected AI response', 502);
  return textOf(parsed.data.choices[0]?.message.content);
}

const ChunkSchema = z.object({
  choices: z.array(z.object({ delta: z.object({ content: z.union([z.string(), z.null()]).optional() }).optional() })).optional(),
});

const ReadSchema = z.object({ done: z.boolean().optional(), value: z.instanceof(Uint8Array).optional() });

/** Streams a completion, calling `onDelta` with each text fragment; returns the full text. */
export async function streamComplete(
  req: Request,
  messages: ChatMessage[],
  maxTokens: number,
  onDelta: (text: string) => void,
): Promise<string> {
  const { url, token } = config(req);
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, max_tokens: maxTokens, stream: true }),
    signal: AbortSignal.timeout(280_000),
  });
  if (!res.ok || !res.body) {
    console.error('model stream failed', res.status, (await res.text()).slice(0, 500));
    throw new AiError('The AI model could not be reached', res.status === 403 ? 403 : 502);
  }
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  const reader = res.body.getReader();
  for (;;) {
    const step = ReadSchema.parse(await reader.read());
    if (step.done) break;
    if (step.value) buffer += decoder.decode(step.value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') continue;
      try {
        const chunk = ChunkSchema.safeParse(JSON.parse(data));
        const text = chunk.success ? chunk.data.choices?.[0]?.delta?.content : undefined;
        if (text) {
          full += text;
          onDelta(text);
        }
      } catch {
        // partial or non-JSON keepalive line
      }
    }
  }
  return full;
}

/** Pulls the first JSON object or array out of a model reply. */
export function extractJson(text: string): unknown {
  const cleaned = text.replace(/```(?:json)?/g, '');
  const start = cleaned.search(/[[{]/);
  if (start < 0) throw new AiError('The AI reply contained no data', 502);
  const open = cleaned[start];
  const close = open === '{' ? '}' : ']';
  const end = cleaned.lastIndexOf(close);
  if (end <= start) throw new AiError('The AI reply was incomplete', 502);
  try {
    const value: unknown = JSON.parse(cleaned.slice(start, end + 1));
    return value;
  } catch {
    throw new AiError('The AI reply could not be read', 502);
  }
}

const UI_LANG_NAMES: Record<string, string> = { en: 'English', nl: 'Dutch', de: 'German' };
export const uiLangName = (code: string) => UI_LANG_NAMES[code] ?? 'English';

export const EXTRACT_SYSTEM = `You extract vocabulary lists from photos of language textbook pages.
Rules:
- Copy every vocabulary entry EXACTLY as printed: same spelling, accents, diacritics, breathings, macrons, capitalization, articles, punctuation, abbreviations and parenthetical notes. Never normalize, modernize, correct or translate yourself.
- "term" is the word in the language being learned (the foreign language column). Include the article if printed with it (e.g. "der Hund", "la maison").
- "translation" is the printed meaning in the learner's language, verbatim. Keep multiple meanings exactly as printed (e.g. "to carry, to bring").
- Put printed grammatical information (genitive endings, gender, principal parts, plural forms, stem forms, case government) into "grammar" verbatim, e.g. "-ae, f." or "portāre, portāvī, portātum". Do not invent grammar that is not printed.
- "pos": part of speech if printed or unambiguous from the printed grammar: noun, verb, adjective, adverb, pronoun, preposition, conjunction, numeral, phrase, other.
- "gender": m, f, n, c (common) or null.
- "example": a printed example sentence or phrase for that entry, else null.
- Skip headings, page numbers, exercise instructions and anything that is not a vocabulary entry.
- Preserve the order on the page. Merge entries split across images only if clearly the same entry.
Return ONLY JSON: {"sourceLang": ISO code of the learned language (use "la" for Latin, "grc" for Ancient Greek), "targetLang": ISO code of the meaning language, "title": short suggested module title from page headings (or null), "entries": [{"term","translation","grammar","pos","gender","example"}]}`;

export const EVAL_SYSTEM = `You grade a vocabulary answer typed by a language student. The textbook answer is authoritative.
Classify the student answer into exactly one verdict:
- "correct": matches the textbook answer (or one of its listed meanings); trivial differences only (case, whitespace, optional parenthetical parts, an English "to" before verbs).
- "alternative": a genuinely valid translation with the same meaning, but not the textbook wording.
- "accent": the intended word is right but accents, diacritics, breathings or macrons are missing or wrong.
- "spelling": the intended word is right but misspelled (typos, letter swaps, missing/extra letters).
- "grammar": right word but wrong grammatical form: wrong or missing article/gender, wrong inflection, number, case, tense, or missing required grammatical part.
- "partial": contains a real part of the meaning (e.g. one of two required words, or a close but imprecise meaning). It must include an actual content word of the answer.
- "incorrect": wrong meaning, unrelated or empty.
Accent rule for this student: {ACCENTS}
An answer that is only an article ("la", "der", "the"), only "to", only a pronoun or other function word, only the gender, or only grammar information is "incorrect", never "partial" or "grammar".
Be fair but strict about meaning. Do not accept a word with a different meaning as "alternative".
Reply ONLY with JSON: {"verdict": "...", "feedback": "max 12 words, in {UI_LANG}, addressed to the student, no quotes of the answer needed"}`;

export const CONTEXT_SYSTEM = `You write short fill-in-the-blank practice sentences for language learners.
For each item, write ONE natural, simple sentence in the learned language that uses the given term, replacing that word with "___".
"answer" must be the exact word form that fills the blank. Prefer the dictionary form exactly as given (without article if the article stays in the sentence). For Latin and Ancient Greek, use simple classical sentences.
"hint" is a translation of the whole sentence into the learner's language.
Reply ONLY with JSON array: [{"id": "...", "sentence": "...", "answer": "...", "hint": "..."}]`;

export const MNEMONIC_SYSTEM = `You invent memory aids (Eselsbrücken) for language students.
Write ONE short, vivid memory trick in {UI_LANG} that links how the learned word sounds or looks to its meaning: a sound-alike word in {UI_LANG}, a funny image or a mini story. If a gender or article must be learned, weave it in.
Keep the learned word exactly as given. Max 2 short sentences, plain text without markdown. No preamble.
Reply ONLY with JSON: {"mnemonic": "..."}`;
