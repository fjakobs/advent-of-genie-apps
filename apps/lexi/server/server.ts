import { createApp, lakebase, server, serving } from '@databricks/appkit';
import { initSchema } from './db';
import { registerRoutes } from './routes';

// analytics() and files() from the scaffold stay out: no query or volume is used,
// so no sql-warehouse / december_dream_volume app resource is needed.
createApp({
  plugins: [lakebase(), server({ bodyLimit: '30mb' }), serving()],
  async onPluginsReady(appkit) {
    const query = (text: string, params?: unknown[]) => appkit.lakebase.query(text, params);
    await initSchema(query);
    appkit.server.extend((app) => {
      registerRoutes(app, query);
    });
  },
}).catch(console.error);
