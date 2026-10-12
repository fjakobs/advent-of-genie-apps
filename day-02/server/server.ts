import { createApp, analytics, genie, server } from '@databricks/appkit';

createApp({
  plugins: [
    analytics(),
    genie(),
    server(),
  ],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      // Surfaces the signed-in caller for the "Ask Santa's Analyst" page.
      // Databricks injects these identity headers on every request.
      app.get('/api/whoami', (req, res) => {
        res.json({
          email: req.header('x-forwarded-email') ?? null,
          user: req.header('x-forwarded-user') ?? null,
        });
      });
    });
  },
}).catch(console.error);
