import { createApp, server } from '@databricks/appkit';
import { z } from 'zod';
import { decideMove } from './aiDecide';

const DecideRequest = z.object({ state: z.string().min(1).max(4000) });

createApp({
  plugins: [server()],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      // AI opponent steering, powered by the Databricks AI Functions REST API.
      app.post('/api/ai-decide', (req, res) => {
        const parsed = DecideRequest.safeParse(req.body);
        if (!parsed.success) {
          res.status(400).json({ error: parsed.error.message });
          return;
        }
        decideMove(parsed.data.state)
          .then((move) => res.json(move))
          .catch((err) => res.status(502).json({ error: err instanceof Error ? err.message : String(err) }));
      });
    });
  },
}).catch(console.error);
