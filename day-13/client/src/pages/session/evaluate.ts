import { z } from 'zod';
import { api, type Item } from '@/lib/api';
import { localEvaluate, onlyArticles, VERDICTS, type Verdict } from '@/lib/answer';
import type { UiLang } from '@/lib/i18n';

export interface Evaluation {
  verdict: Verdict;
  feedback: string;
  expected: string;
  closest: string;
}

const EvalSchema = z.object({ verdict: z.enum(VERDICTS), feedback: z.string() });

export function expectedFor(item: Item): string {
  return item.exercise === 'context' && item.context ? item.context.answer : item.expected;
}

/** Every typed answer is rated by the low-cost AI grader; local matching is only the fallback when it can't be reached. */
export async function evaluateAnswer(item: Item, answer: string, uiLang: UiLang, strictAccents: boolean): Promise<Evaluation> {
  const expected = expectedFor(item);
  const local = localEvaluate(answer, expected, item.answerLang, strictAccents);
  // An empty answer, or just an article such as "la", is never partly right.
  if (!answer.trim() || onlyArticles(answer, item.answerLang)) return { verdict: 'incorrect', feedback: '', expected, closest: local.closest };
  try {
    const ai = await Promise.race([
      api.send(
        'POST',
        '/api/evaluate',
        {
          prompt: item.prompt,
          expected,
          answer,
          answerLang: item.answerLang,
          promptLang: item.promptLang,
          grammar: item.grammar,
          uiLang,
          sentence: item.exercise === 'context' ? item.context?.sentence : null,
          strictAccents,
        },
        EvalSchema,
      ),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 8_000)),
    ]);
    return { verdict: ai.verdict, feedback: ai.feedback, expected, closest: local.closest };
  } catch {
    return { verdict: local.verdict, feedback: '', expected, closest: local.closest };
  }
}

const ReviewResSchema = z.object({ reviewId: z.string().optional(), mastery: z.number() });

export async function recordReview(
  item: Item,
  verdict: Verdict,
  answer: string,
  mode: 'typed' | 'flashcard' | 'context' | 'test',
  ms: number,
  hinted: boolean,
  selfRating?: number,
): Promise<string | null> {
  try {
    const res = await api.send('POST', '/api/reviews', { cardId: item.cardId, verdict, answer, mode, ms: Math.round(ms), hinted, selfRating }, ReviewResSchema);
    return res.reviewId ?? null;
  } catch {
    return null;
  }
}
