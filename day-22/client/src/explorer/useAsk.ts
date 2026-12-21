import { useRef, useState } from 'react';
import type { Answer, Passage, RetrievedEntity } from '../lib/types';

export type AskStage = 'idle' | 'retrieving' | 'illuminating' | 'composing' | 'done' | 'error';

export interface Exchange {
  id: number;
  question: string;
  stage: AskStage;
  passages: Passage[];
  entities: RetrievedEntity[];
  answer: Answer | null;
  error: string | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}
// The server validates every payload with zod before streaming it; these guards check the shape on arrival.
function isPassage(v: unknown): v is Passage {
  return isRecord(v) && typeof v.chunkId === 'string' && typeof v.text === 'string';
}
function isRetrievedEntity(v: unknown): v is RetrievedEntity {
  return isRecord(v) && typeof v.id === 'string' && typeof v.score === 'number';
}
function isAnswer(v: unknown): v is Answer {
  return isRecord(v) && Array.isArray(v.sections) && Array.isArray(v.entityIds) && Array.isArray(v.citedChunkIds);
}

type Patch = (patch: Partial<Exchange>, onlyIf?: AskStage) => void;

/** POST the question and apply each streamed ndjson event to the exchange. */
async function streamAnswer(question: string, history: { question: string; answer: string }[], signal: AbortSignal, patch: Patch) {
  let res: Response;
  try {
    res = await fetch('/api/ask', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, history }),
      signal,
    });
  } catch (err) {
    if (!signal.aborted) {
      console.error(err);
      patch({ stage: 'error', error: 'Could not reach the explorer. Check your connection and try again.' });
    }
    return;
  }
  if (!res.ok || !res.body) {
    patch({
      stage: 'error',
      error: res.status === 400 ? 'Please ask a question between 3 and 500 characters.' : 'The universe could not answer this time. Please try again.',
    });
    return;
  }

  const handle = (ev: unknown): boolean => {
    if (!isRecord(ev)) return false;
    if (ev.type === 'retrieval') {
      patch({
        stage: 'illuminating',
        passages: Array.isArray(ev.passages) ? ev.passages.filter(isPassage) : [],
        entities: Array.isArray(ev.entities) ? ev.entities.filter(isRetrievedEntity) : [],
      });
    } else if (ev.type === 'status' && ev.stage === 'composing') {
      // Let the illumination breathe a moment before the status line changes.
      setTimeout(() => patch({ stage: 'composing' }, 'illuminating'), 900);
    } else if (ev.type === 'answer' && isAnswer(ev.answer)) {
      patch({ stage: 'done', answer: ev.answer });
      return true;
    } else if (ev.type === 'error') {
      patch({ stage: 'error', error: typeof ev.message === 'string' ? ev.message : 'Something went wrong.' });
      return true;
    }
    return false;
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let finished = false;
  try {
    let chunk = await reader.read();
    while (!chunk.done) {
      buf += decoder.decode(chunk.value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() ?? '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          if (handle(JSON.parse(line))) finished = true;
        } catch {
          // Ignore a malformed line; the stream continues.
        }
      }
      chunk = await reader.read();
    }
  } catch (err) {
    if (signal.aborted) return;
    console.error(err);
  }
  if (!finished && !signal.aborted) patch({ stage: 'error', error: 'The answer was interrupted. Please try again.' });
}

export function useAsk() {
  const [thread, setThread] = useState<Exchange[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);

  const ask = (question: string) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const id = nextId.current++;
    const history = thread
      .filter((x) => x.answer)
      .slice(-4)
      .map((x) => ({ question: x.question, answer: x.answer?.plainText ?? '' }));
    setThread((t) => [...t, { id, question, stage: 'retrieving', passages: [], entities: [], answer: null, error: null }]);
    const patch: Patch = (p, onlyIf) =>
      setThread((t) => t.map((x) => (x.id === id && (!onlyIf || x.stage === onlyIf) ? { ...x, ...p } : x)));
    void streamAnswer(question, history, controller.signal, patch);
  };

  const clear = () => {
    abortRef.current?.abort();
    setThread([]);
  };

  return { thread, ask, clear, current: thread.length ? thread[thread.length - 1] : null };
}
