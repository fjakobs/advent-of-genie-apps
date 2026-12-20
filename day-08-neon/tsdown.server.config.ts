import { defineConfig } from 'tsdown';

export default defineConfig({ entry: ['server/server.ts'], outDir: 'dist', format: 'esm', clean: true });
