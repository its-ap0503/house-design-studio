import { readFileSync, readdirSync } from 'node:fs';
import { type Plugin, defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('./src', import.meta.url));

// The two isolation headers let the renderer share memory between its worker threads.
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
};

/** Helpers that the PDF reader fetches by name: for scans (JBIG2, JPEG 2000), print colours and fonts that a file leaves out. */
function pdfHelpers(): Plugin {
  const from = fileURLToPath(new URL('./node_modules/pdfjs-dist/', import.meta.url));
  const files = [...['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm'].map((f) => `wasm/${f}`), ...readdirSync(`${from}standard_fonts`).filter((f) => /\.(pfb|ttf)$/.test(f)).map((f) => `standard_fonts/${f}`)];
  return {
    name: 'pdf-helpers',
    configureServer: (server) => {
      server.middlewares.use('/pdf/', (req, res, next) => {
        const file = files.find((f) => `/${f}` === req.url?.split('?')[0]);
        if (!file) return next();
        res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : 'application/octet-stream');
        res.end(readFileSync(from + file));
      });
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `pdf/${f}`, source: readFileSync(from + f) });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), pdfHelpers()],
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
