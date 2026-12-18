import { createApp, analytics, server } from '@databricks/appkit';
import { DearSantaBody, runDearSanta, sameOrigin, streamWriter } from './dearSanta';

createApp({
  plugins: [analytics(), server()],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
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
          await scoped.run((kit) => runDearSanta(kit.analytics, body.data.letter, stream.emit));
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
