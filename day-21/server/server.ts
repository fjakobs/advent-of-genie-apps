import { createApp, lakebase, server } from '@databricks/appkit';
import type { Request, Response } from 'express';
import { seedArchive } from './archiveSeed';
import { DearSantaBody, runDearSanta, sameOrigin, streamWriter } from './dearSanta';
import {
  BrowseQuery,
  KeysQuery,
  LetterKey,
  browse,
  byKeys,
  detail,
  lakebaseLetters,
  overview,
  related,
  yearCounts,
  yearlyCategories,
  yearlyMentions,
  type Pg,
} from './archive';

createApp({
  plugins: [server(), lakebase({ pool: { max: 10 } })],
  async onPluginsReady(appkit) {
    const pg: Pg = appkit.lakebase;
    // Load the archive from the committed snapshot on first start (and when the snapshot changes).
    try {
      console.log(`[archive] snapshot ${await seedArchive(pg)}`);
    } catch (err) {
      console.error('[archive] loading the snapshot failed', err instanceof Error ? err.message.slice(0, 300) : 'unknown');
    }

    /** Runs an archive read and answers with `{ data }`, or a generic error. */
    const answer = (label: string, read: (req: Request) => Promise<unknown> | null) => async (req: Request, res: Response) => {
      const pending = read(req);
      if (!pending) {
        res.status(400).json({ error: 'That request isn’t valid.' });
        return;
      }
      try {
        res.json({ data: await pending });
      } catch (err) {
        console.error(`[archive] ${label} failed`, err instanceof Error ? err.message.slice(0, 300) : 'unknown');
        res.status(503).json({ error: 'The archive couldn’t be read just now.' });
      }
    };

    appkit.server.extend((app) => {
      app.get('/api/archive/overview', answer('overview', () => overview(pg)));
      app.get('/api/archive/year-counts', answer('year counts', () => yearCounts(pg)));
      app.get('/api/archive/yearly-mentions', answer('yearly mentions', () => yearlyMentions(pg)));
      app.get('/api/archive/yearly-categories', answer('yearly categories', () => yearlyCategories(pg)));

      app.get('/api/letters', answer('browse', (req) => {
        const q = BrowseQuery.safeParse(req.query);
        return q.success ? browse(pg, q.data) : null;
      }));
      app.get('/api/letters/by-keys', answer('by keys', (req) => {
        const q = KeysQuery.safeParse(req.query);
        if (!q.success) return null;
        const keys = q.data.keys.split(',').filter(Boolean).slice(0, 100);
        return keys.every((k) => LetterKey.safeParse(k).success) ? byKeys(pg, keys) : null;
      }));
      app.get('/api/letters/:key', answer('detail', (req) => {
        const key = LetterKey.safeParse(req.params.key);
        return key.success ? detail(pg, key.data) : null;
      }));
      app.get('/api/letters/:key/related', answer('related', (req) => {
        const key = LetterKey.safeParse(req.params.key);
        return key.success ? related(pg, key.data) : null;
      }));

      app.post('/api/dear-santa', async (req, res) => {
        if (!sameOrigin(req)) {
          res.status(403).json({ error: 'Request not allowed.' });
          return;
        }
        const body = DearSantaBody.safeParse(req.body);
        if (!body.success) {
          res.status(400).json({ error: 'Write a letter between 15 and 2,000 characters.' });
          return;
        }
        let scoped;
        try {
          scoped = appkit.asUser(req);
        } catch (err) {
          console.error('[dear-santa] no caller identity', err instanceof Error ? err.message.slice(0, 300) : 'unknown');
          res.status(401).json({ error: 'Sign in again to send your letter.' });
          return;
        }
        const stream = streamWriter(res);
        try {
          // AI calls run as the signed-in user; letters come from the app's database.
          await scoped.run(() => runDearSanta(lakebaseLetters(pg), body.data.letter, stream.emit));
        } catch (err) {
          console.error('[dear-santa] failed', err instanceof Error ? err.message.slice(0, 300) : 'unknown');
          stream.emit({ type: 'error', message: 'The mailroom couldn’t answer your letter just now. Please try again.' });
        } finally {
          stream.end();
        }
      });
    });
  },
}).catch(console.error);
