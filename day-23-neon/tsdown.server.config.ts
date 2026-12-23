import { defineConfig } from 'tsdown';

// dist/app.mjs is the Express app (imported by api/index.ts on Vercel); dist/server.mjs serves it locally.
export default defineConfig({ entry: ['server/app.ts', 'server/server.ts'], outDir: 'dist', format: 'esm', clean: true });
