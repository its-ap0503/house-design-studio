import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('./src', import.meta.url));

// The two isolation headers let the renderer share memory between its worker threads.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@': src } },
  server: { port: 5183, strictPort: true, headers: isolation },
  preview: { port: 5184, strictPort: true, headers: isolation },
  worker: { format: 'es' },
  build: {
    target: 'esnext',
    outDir: 'dist',
    chunkSizeWarningLimit: 4000,
    assetsInlineLimit: 0,
  },
});
