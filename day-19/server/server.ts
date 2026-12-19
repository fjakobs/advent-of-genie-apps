import { createApp, server, lakebase } from '@databricks/appkit';
import { registerRoutes } from './routes';
import { Store } from './store/store';
import { listModels } from './agents/models';

createApp({
  plugins: [server(), lakebase()],
  async onPluginsReady(appkit) {
    const store = new Store(appkit.lakebase);
    await store.migrate();
    await store.markInterrupted();
    appkit.server.extend((app) => registerRoutes(app, store));
    // Warm the model list and its availability check so the lobby opens with usable models only.
    void listModels().catch((err: unknown) => console.error('[poker] model list warm-up failed', err));
  },
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
