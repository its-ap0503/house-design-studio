// Bundles the main process and the preload script.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

export const buildElectron = () =>
  build({
    absWorkingDir: root,
    entryPoints: { main: 'electron/main.ts', preload: 'electron/preload.ts' },
    outdir: 'dist-electron',
    outExtension: { '.js': '.cjs' },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron'],
    sourcemap: false,
    minify: process.env.NODE_ENV === 'production',
    logLevel: 'info',
  });

if (process.argv[1] === fileURLToPath(import.meta.url)) await buildElectron();
