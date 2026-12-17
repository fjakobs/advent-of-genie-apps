import { createApp, server, lakebase } from '@databricks/appkit';
import { registerRoutes } from './routes';
import { Store } from './store/store';

createApp({
  plugins: [server(), lakebase()],
  async onPluginsReady(appkit) {
    const store = new Store(appkit.lakebase);
    await store.migrate();
    await store.markInterrupted();
    appkit.server.extend((app) => registerRoutes(app, store));
  },
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
