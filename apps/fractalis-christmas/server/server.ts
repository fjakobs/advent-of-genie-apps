import { createApp, server, serving } from '@databricks/appkit';
import { registerDirector } from './director';

createApp({
  plugins: [server(), serving()],
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      // The AI artistic director: one model call per instruction, as the signed-in user.
      registerDirector(app, (req, body) => appkit.serving().asUser(req).invoke(body));
    });
  },
}).catch(console.error);
