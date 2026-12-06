import { createApp, server, serving, lakebase } from '@databricks/appkit';
import { design } from '@databricks/appkit/beta';
import { ensureImages } from './council/images';
import { registerCouncilRoutes } from './council/routes';
import { migrate, type Db } from './council/store';

createApp({
  plugins: [
    lakebase(),
    serving(),
    design(),
    server(),
  ],
  async onPluginsReady(appkit) {
    const db: Db = { query: (text, params) => appkit.lakebase.query(text, params) };
    await migrate(db);
    appkit.server.extend((app) => {
      registerCouncilRoutes(app, db);
    });
    // Draw any missing elf and chamber illustrations in the background.
    void ensureImages(db);
  },
}).catch(console.error);
