// Client bridge to Databricks AI_DECIDE via the app's /api/ai-decide endpoint
// (backed by the AI Functions REST API). Calls are fast (~300ms) and the game
// fires them off asynchronously, keeping the previous decision until a fresh
// one lands so gameplay stays smooth.

export type Move = 'left' | 'right' | 'straight';

export interface AiDecision {
  move: Move;
  confidence: number;
  probabilities: Partial<Record<Move, number>>;
}

interface DecideResult {
  move?: string;
  confidence?: number;
  probabilities?: Record<string, number>;
}

/**
 * Ask AI_DECIDE for the next steering move given a natural-language snapshot
 * of the AI skier's situation. Resolves to null on error so the game loop can
 * simply keep the previous heading.
 */
export async function requestAiMove(state: string, signal?: AbortSignal): Promise<AiDecision | null> {
  try {
    const res = await fetch('/api/ai-decide', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state }),
      signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as DecideResult;
    const move = data.move;
    if (move === 'left' || move === 'right' || move === 'straight') {
      return {
        move,
        confidence: typeof data.confidence === 'number' ? data.confidence : 0,
        probabilities: (data.probabilities ?? {}) as Partial<Record<Move, number>>,
      };
    }
    return null;
  } catch {
    return null;
  }
}
