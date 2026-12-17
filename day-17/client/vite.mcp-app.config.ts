import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import path from 'node:path';

// Builds the MCP App views (task list, board, progress) into one self-contained HTML file
// that the /mcp server returns as its ui:// resources for Genie One.
export default defineConfig({
  root: __dirname,
  plugins: [react({ babel: { plugins: ['babel-plugin-react-compiler'] } }), tailwindcss(), viteSingleFile()],
  publicDir: false,
  build: {
    outDir: path.resolve(__dirname, './dist-mcp'),
    emptyOutDir: true,
    rollupOptions: { input: path.resolve(__dirname, 'mcp-app.html') },
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
