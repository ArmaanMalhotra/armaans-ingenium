import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const apiPort = process.env.API_PORT ?? '3000';
const demo = process.env.VITE_DEMO === '1';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  root: '.',
  // GitHub Pages serves the demo from /<repo>/; set BASE_PATH when building it.
  base: process.env.BASE_PATH ?? '/',
  build: { outDir: demo ? 'dist/demo' : 'dist/web', emptyOutDir: true, chunkSizeWarningLimit: 4000, target: 'es2022' },
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  worker: { format: 'es' },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': { target: `http://localhost:${apiPort}`, changeOrigin: false },
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 30000,
    hookTimeout: 60000,
  },
} as any);
