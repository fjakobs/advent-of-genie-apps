import { createApp, lakebase, server, serving } from '@databricks/appkit';
import { initSchema, type Query } from './db';
import { registerRoutes } from './routes';
import { backfillStudio } from './studio';

await createApp({
  plugins: [server({ bodyLimit: '25mb' }), serving(), lakebase({ pool: { max: 20 } })],
  async onPluginsReady(appkit) {
    const query: Query = (sql, params) => appkit.lakebase.query(sql, params);
    await initSchema(query);
    appkit.server.extend((app) => {
      registerRoutes(app, query);
    });
    backfillStudio(query).catch((err: unknown) => console.error('[fitting-room] backfill failed', err));
  },
});
