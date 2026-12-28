/*
 * Renders every picture that ships with the app, several at a time, and packs them. Pictures that are there already are
 * left alone, so it can be stopped at any time and started again. Needs `node scripts/tools.mjs` first.
 *   node scripts/pictures-all.mjs [how many at once]
 */
import { spawn, spawnSync } from 'node:child_process';
import { cpus } from 'node:os';

const cores = cpus().length;
const parts = Number(process.argv[2]) || Math.max(1, Math.floor(cores / 4));
const env = { ...process.env, HDS_THREADS: process.env.HDS_THREADS ?? String(Math.max(2, Math.floor((cores - 2) / parts))) };
const run = (args) => new Promise((done, fail) => spawn(process.execPath, args, { stdio: 'inherit', env }).on('exit', (c) => (c ? fail(new Error(`${args.join(' ')} ended with ${c}`)) : done())));

const started = Date.now();
await Promise.all(Array.from({ length: parts }, async (_, i) => {
  for (const kind of ['interiors', 'openings', 'items', 'designs']) await run(['node_modules/tsx/dist/cli.mjs', '--tsconfig', 'tsconfig.json', 'scripts/pictures.ts', kind, `${i + 1}/${parts}`]);
}));
spawnSync(process.execPath, ['scripts/webp.mjs'], { stdio: 'inherit' });
console.log('All pictures are there after', Math.round((Date.now() - started) / 60000), 'minutes');
