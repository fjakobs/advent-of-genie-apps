import { createApp, server, lakebase, serving } from '@databricks/appkit';
import { design } from '@databricks/appkit/beta';
import { ensureSchema } from './todo/db';
import { registerTodoRoutes } from './todo/routes';

createApp({
  plugins: [
    serving(),
    lakebase(),
    design(),
    server(),
  ],
  async onPluginsReady(appkit) {
    // Task data lives in the app's own Lakebase database, accessed as the app; every row is keyed by the signed-in user.
    await ensureSchema(appkit.lakebase.pool);
    appkit.server.extend((app) => {
      registerTodoRoutes(app, {
        pool: appkit.lakebase.pool,
        // The chat model is called on behalf of the signed-in user.
        invokeAsUser: (req) => (body) => appkit.serving().asUser(req).invoke(body),
      });
    });
  },
}).catch(console.error);
