import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

// https://vite.dev/config/
export default defineConfig({
  root: import.meta.dirname,
  // Read VITE_* from the app folder's .env (VITE_NEON_AUTH_URL), not from client/.
  envDir: path.resolve(import.meta.dirname, ".."),
  plugins: [
    react({ compiler: true }),
    tailwindcss(),
  ],
  server: {
    middlewareMode: true,
    hmr: {
      overlay: false,
    },
  },
  build: {
    outDir: path.resolve(import.meta.dirname, './dist'),
    emptyOutDir: true,
    sourcemap: process.env.NODE_ENV === 'development',
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react/jsx-dev-runtime',
      'react/jsx-runtime',
      'lucide-react',
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
});
