import { createApp, lakebase, server } from '@databricks/appkit';
import { registerCarolokeRoutes } from './caroloke';
import { registerAudioEvalRoutes } from './audioEval/routes';
import { SongStore } from './storage/songs';
import { ArrangementStore } from './storage/arrangements';
import { LibraryStore } from './storage/library';

createApp({
  plugins: [server({ bodyLimit: '12mb' }), lakebase({ pool: { max: 10 } })],
  onPluginsReady(appkit) {
    let songs: SongStore | null = null;
    let arrangements: ArrangementStore | null = null;
    let library: LibraryStore | null = null;
    try {
      songs = new SongStore((sql, params) => appkit.lakebase.query(sql, params));
      songs.init().catch((e: unknown) => console.error('[caroloke] storage init failed', e instanceof Error ? e.message : 'unknown'));
      const s = songs;
      arrangements = new ArrangementStore((sql, params) => appkit.lakebase.query(sql, params), () => s.init());
      arrangements.init().catch((e: unknown) => console.error('[caroloke] arrangements init failed', e instanceof Error ? e.message : 'unknown'));
      library = new LibraryStore((sql, params) => appkit.lakebase.query(sql, params), () => s.init());
      library.init().catch((e: unknown) => console.error('[caroloke] library init failed', e instanceof Error ? e.message : 'unknown'));
    } catch {
      songs = null;
    }
    appkit.server.extend((app) => {
      registerCarolokeRoutes(app, { songs, arrangements, library });
      registerAudioEvalRoutes(app);
    });
  },
}).catch((error) => {
  console.error(error);
  process.exit(1);
});
