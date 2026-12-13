import { createApp, lakebase, server } from '@databricks/appkit';
import { Persistence } from './persistence';
import { SimRuntime } from './runtime';

await createApp({
  plugins: [server(), lakebase({ pool: { max: 10 } })],
  async onPluginsReady(appkit) {
    const runtime = new SimRuntime(new Persistence(appkit.lakebase));
    await runtime.start();
    appkit.server.extend((app) => runtime.routes(app));
  },
});
