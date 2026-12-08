import { getExecutionContext } from '@databricks/appkit';

// Databricks AI Functions REST API — drives the computer-controlled ski racer.
// Called directly (no SQL warehouse), so decisions are fast (~300ms) with no
// cold-start. Runs as the app service principal: this is the app's own game
// logic and touches no user data, so no OBO/user token is required.

const QUESTIONS = {
  move: {
    type: 'choice',
    instructions:
      'You are steering a downhill ski racer. The track runs from -1.0 (far left) to 1.0 (far right). ' +
      'Choose the single steering action most likely to avoid crashing into the nearest obstacles while ' +
      'heading toward the clearest open path. Prefer the direction with the most open space ahead. ' +
      'Only continue straight when the lane directly ahead is clear.',
    criteria: {
      left: 'Steer left (toward -1.0) because the clearest escape path is to the left, or an obstacle is directly ahead or to the right.',
      right: 'Steer right (toward 1.0) because the clearest escape path is to the right, or an obstacle is directly ahead or to the left.',
      straight: 'Keep going straight because the lane directly ahead is clear of obstacles.',
    },
  },
};

export type Move = 'left' | 'right' | 'straight';

export interface AiMove {
  move: Move;
  confidence: number;
  probabilities: Record<string, number>;
}

interface AiDecideResponse {
  response?: {
    answers?: {
      move?: { choice?: string; confidence?: number; probabilities?: Record<string, number> };
    };
  };
}

/** Ask AI_DECIDE for the next steering move via the AI Functions REST API. */
export async function decideMove(state: string): Promise<AiMove> {
  const { config } = getExecutionContext().client;
  await config.ensureResolved();
  const headers = new Headers({ 'Content-Type': 'application/json' });
  await config.authenticate(headers);

  const url = new URL('/api/2.0/ai-functions/ai-decide', await config.getHost()).toString();
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ state, questions: QUESTIONS, options: { version: '1.0' } }),
    signal: AbortSignal.timeout(15_000),
  });

  const text = await res.text();
  if (!res.ok) throw new Error(`ai-decide failed (${res.status}): ${text.slice(0, 300)}`);

  const body = JSON.parse(text) as AiDecideResponse;
  const answer = body.response?.answers?.move;
  const choice = answer?.choice;
  if (choice !== 'left' && choice !== 'right' && choice !== 'straight') {
    throw new Error('ai-decide returned no steering choice');
  }
  return {
    move: choice,
    confidence: typeof answer?.confidence === 'number' ? answer.confidence : 0,
    probabilities: answer?.probabilities ?? {},
  };
}
