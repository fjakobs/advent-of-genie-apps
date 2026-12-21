import { createApp, analytics, server, serving, sql } from '@databricks/appkit';
import express from 'express';
import {
  AskRequest,
  buildMessages,
  completionText,
  mergeEntities,
  originAllowed,
  embeddingOf,
  SemanticRequest,
  shapeSemanticHits,
  shapeEntityHits,
  shapePassages,
  validateAnswer,
  type PromptInput,
} from './ask';

createApp({
  plugins: [
    analytics(),
    server(),
    serving({
      endpoints: {
        default: { env: 'DATABRICKS_SERVING_ENDPOINT_NAME' },
        // Same model that produced entities.embedding, so query vectors are comparable.
        embed: { env: 'DATABRICKS_EMBEDDING_ENDPOINT' },
      },
    }),
  ],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      app.post('/api/semantic', express.json({ limit: '8kb' }), async (req, res) => {
        if (!originAllowed(req.headers)) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const parsed = SemanticRequest.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Describe what you are looking for in 2 to 200 characters.' });
          return;
        }
        try {
          const user = appkit.asUser(req);
          const vec = embeddingOf(await user.serving('embed').invoke({ input: [parsed.data.query] }));
          const rows = await user.analytics.runQuery('semantic_entities', { vec: sql.string(JSON.stringify(vec)) });
          res.json({ results: shapeSemanticHits(rows) });
        } catch (error) {
          console.error('[semantic] failed', error instanceof Error ? error.message : error);
          res.status(502).json({ error: 'Meaning search is unavailable right now.' });
        }
      });

      app.post('/api/ask', express.json({ limit: '64kb' }), async (req, res) => {
        if (!originAllowed(req.headers)) {
          res.status(403).json({ error: 'Forbidden' });
          return;
        }
        const parsed = AskRequest.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: 'Please ask a question between 3 and 500 characters.' });
          return;
        }
        const { question, history } = parsed.data;

        res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders();
        const send = (event: Record<string, unknown>) => res.write(`${JSON.stringify(event)}\n`);
        const heartbeat = setInterval(() => send({ type: 'heartbeat' }), 10_000);
        let closed = false;
        res.on('close', () => {
          closed = true;
          clearInterval(heartbeat);
        });

        try {
          // Follow-ups retrieve with the previous question for context ("what about in Germany?").
          const lastQuestion = history[history.length - 1]?.question ?? '';
          const searchText = lastQuestion ? `${lastQuestion} — follow-up: ${question}` : question;

          send({ type: 'status', stage: 'retrieving' });
          const user = appkit.asUser(req);
          const vec = sql.string(JSON.stringify(embeddingOf(await user.serving('embed').invoke({ input: [searchText] }))));
          const [passageRows, entityRows] = await Promise.all([
            user.analytics.runQuery('rag_passages', { question: sql.string(searchText), vec }),
            user.analytics.runQuery('rag_entities', { vec }),
          ]);
          const passages = shapePassages(passageRows);
          const hits = shapeEntityHits(entityRows);
          const entities = mergeEntities(hits, passages).slice(0, 28);
          send({
            type: 'retrieval',
            passages: passages.map(({ entityNames: _names, ...rest }) => rest),
            entities,
          });
          if (closed) return;

          send({ type: 'status', stage: 'composing' });
          const hitById = new Map(hits.map((h) => [h.entity_id, h]));
          const nameById = new Map(passages.flatMap((p) => p.entityNames.map((n) => [n.id, n.name] as const)));
          const promptInput: PromptInput = {
            question,
            history,
            passages,
            entities: entities.map((e) => ({
              id: e.id,
              name: hitById.get(e.id)?.name ?? nameById.get(e.id) ?? '',
              description: hitById.get(e.id)?.short_description ?? null,
            })),
          };
          const nameable = promptInput.entities.filter((e) => e.name);
          const input: PromptInput = { ...promptInput, entities: nameable };

          const endpoint = user.serving('default');
          const body = { messages: buildMessages(input), max_tokens: 1800 };
          let answer;
          try {
            answer = validateAnswer(completionText(await endpoint.invoke(body)), input);
          } catch (firstError) {
            console.warn('[ask] first answer failed validation, retrying', firstError instanceof Error ? firstError.message : firstError);
            answer = validateAnswer(completionText(await endpoint.invoke(body)), input);
          }
          send({ type: 'answer', answer });
        } catch (error) {
          console.error('[ask] failed', error instanceof Error ? error.message : error);
          send({ type: 'error', message: 'The universe could not answer this time. Please try again.' });
        } finally {
          clearInterval(heartbeat);
          res.end();
        }
      });
    });
  },
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
