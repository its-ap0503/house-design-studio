// Starts the app from source: Vite serves the pages, Electron shows them.
import { spawn } from 'node:child_process';
import electron from 'electron';
import { createServer } from 'vite';
import { buildElectron } from './build-electron.mjs';

const server = await createServer();
await server.listen();
await buildElectron();
const child = spawn(String(electron), ['.'], { stdio: 'inherit', env: { ...process.env, HDS_DEV_URL: server.resolvedUrls.local[0] } });
child.on('exit', async (code) => {
  await server.close();
  process.exit(code ?? 0);
});
