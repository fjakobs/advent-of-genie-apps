import { createApp, server, serving } from '@databricks/appkit';
import type { Response } from 'express';
import { z } from 'zod';
import {
  CAST,
  MysterySchema,
  buildGenerationMessages,
  buildInterrogationMessages,
  buildAccusationMessages,
  publicizeMystery,
  extractContent,
  parseJsonObject,
  type Mystery,
} from './game.js';

// ---------------------------------------------------------------------------
// In-memory store of active mysteries. The full secret truth never leaves the
// server; the browser only receives the public payload from publicizeMystery.
// ---------------------------------------------------------------------------
interface GameRecord {
  mystery: Mystery;
  createdAt: number;
}
const games = new Map<string, GameRecord>();
const MAX_GAMES = 300;

function pruneGames() {
  if (games.size <= MAX_GAMES) return;
  const sorted = [...games.entries()].sort((a, b) => a[1].createdAt - b[1].createdAt);
  for (const [id] of sorted.slice(0, games.size - MAX_GAMES)) games.delete(id);
}

/** Force internal consistency: exactly one guilty suspect == culpritId. */
function normalizeMystery(m: Mystery): Mystery {
  return {
    ...m,
    suspects: m.suspects.map((s) => ({ ...s, isGuilty: s.id === m.culpritId })),
  };
}

/**
 * Streams an ndjson response: flush headers immediately, emit a newline
 * heartbeat every 10s while the long LLM call runs, then send the final JSON.
 * This keeps the browser connection alive past the Apps proxy's ~60s cap on
 * plain responses. Errors are delivered in-band as `{ error }`.
 */
function streamJson(res: Response, work: () => Promise<unknown>) {
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.flushHeaders();
  const heartbeat = setInterval(() => {
    try {
      res.write('\n');
    } catch {
      /* connection closed */
    }
  }, 10_000);
  void work()
    .then((result) => res.end(JSON.stringify(result) + '\n'))
    .catch((err: unknown) =>
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }) + '\n'),
    )
    .finally(() => clearInterval(heartbeat));
}

const InterrogateBody = z.object({
  suspectId: z.string(),
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(2000),
      }),
    )
    .max(40),
});

const AccuseBody = z.object({
  suspectId: z.string(),
  reasoning: z.string().max(4000),
});

createApp({
  plugins: [
    serving({
      endpoints: {
        llm: { env: 'DATABRICKS_SERVING_ENDPOINT_NAME' },
      },
      timeout: 120000,
    }),
    server(),
  ],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      // --- Start a new mystery -------------------------------------------
      app.post('/api/game/new', (req, res) => {
        streamJson(res, async () => {
          const messages = buildGenerationMessages();
          let mystery: Mystery | null = null;
          let lastErr: unknown = null;

          for (let attempt = 0; attempt < 2 && !mystery; attempt++) {
            try {
              const result = await appkit
                .serving('llm')
                .asUser(req)
                .invoke({ messages, temperature: 0.95, max_tokens: 3000 });
              mystery = normalizeMystery(MysterySchema.parse(parseJsonObject(extractContent(result))));
            } catch (err) {
              lastErr = err;
            }
          }

          if (!mystery) {
            console.error('[game/new] generation failed:', lastErr);
            throw new Error('The storyteller elf is stumped. Please try starting a new case again.');
          }

          const gameId = globalThis.crypto.randomUUID();
          games.set(gameId, { mystery, createdAt: Date.now() });
          pruneGames();
          return publicizeMystery(gameId, mystery);
        });
      });

      // --- Interrogate a suspect -----------------------------------------
      app.post('/api/game/:gameId/interrogate', async (req, res) => {
        const record = games.get(req.params.gameId);
        if (!record) {
          res.status(404).json({ error: 'This case has gone cold. Start a new investigation.' });
          return;
        }
        const parsed = InterrogateBody.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid interrogation request.' });
          return;
        }
        const { suspectId, messages } = parsed.data;
        if (!CAST.some((c) => c.id === suspectId)) {
          res.status(400).json({ error: 'Unknown suspect.' });
          return;
        }
        try {
          const result = await appkit
            .serving('llm')
            .asUser(req)
            .invoke({
              messages: buildInterrogationMessages(record.mystery, suspectId, messages),
              temperature: 0.9,
              max_tokens: 300,
            });
          const reply = extractContent(result).trim();
          res.json({ reply: reply || '…(the suspect just glares at you suspiciously)' });
        } catch (err) {
          console.error('[game/interrogate] error:', err);
          res.status(502).json({ error: 'The suspect refuses to answer right now. Try again.' });
        }
      });

      // --- Make an accusation --------------------------------------------
      app.post('/api/game/:gameId/accuse', (req, res) => {
        const record = games.get(req.params.gameId);
        if (!record) {
          res.status(404).json({ error: 'This case has gone cold. Start a new investigation.' });
          return;
        }
        const parsed = AccuseBody.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Invalid accusation request.' });
          return;
        }
        const { suspectId, reasoning } = parsed.data;
        const accused = CAST.find((c) => c.id === suspectId);
        if (!accused) {
          res.status(400).json({ error: 'Unknown suspect.' });
          return;
        }
        const culprit = CAST.find((c) => c.id === record.mystery.culpritId);
        const isCorrect = suspectId === record.mystery.culpritId;

        streamJson(res, async () => {
          const messages = buildAccusationMessages(record.mystery, suspectId, reasoning);
          const result = await appkit
            .serving('llm')
            .asUser(req)
            .invoke({ messages, temperature: 0.8, max_tokens: 800 });
          const content = extractContent(result);

          let verdict = {
            correct: isCorrect,
            score: isCorrect ? 80 : 40,
            verdict: isCorrect ? 'Case closed!' : 'The wrong collar!',
            feedback: '',
            reveal: record.mystery.solution.revealNarrative,
          };
          try {
            const j = parseJsonObject(content) as Partial<typeof verdict>;
            verdict = {
              correct: typeof j.correct === 'boolean' ? j.correct : verdict.correct,
              score: typeof j.score === 'number' ? Math.max(0, Math.min(100, j.score)) : verdict.score,
              verdict: typeof j.verdict === 'string' && j.verdict ? j.verdict : verdict.verdict,
              feedback: typeof j.feedback === 'string' ? j.feedback : verdict.feedback,
              reveal: typeof j.reveal === 'string' && j.reveal ? j.reveal : verdict.reveal,
            };
          } catch {
            // keep the deterministic fallback verdict
          }
          // Trust the server about who really did it.
          verdict.correct = isCorrect;

          return {
            ...verdict,
            accusedId: suspectId,
            accusedName: accused.name,
            culpritId: record.mystery.culpritId,
            culpritName: culprit?.name ?? 'Unknown',
          };
        });
      });
    });
  },
}).catch(console.error);
