/*
 * Starts the portable version, which unpacks itself and runs the app from there, with a file to open, and looks at its window.
 *   node tests/e2e/portable.mjs "release/House-Design-Studio-1.1.0-portable.exe" out/samples [more arguments]
 * The folder holds .house files; the first of them is opened.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const [exe, folder, ...more] = process.argv.slice(2);
const name = readdirSync(folder).filter((f) => f.endsWith('.house')).sort()[0].replace(/\.house$/, '');
const file = join(folder, `${name}.house`);
const PORT = 9337;
const began = Date.now();
const say = (s) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)} s  ${s}`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const user = mkdtempSync(join(tmpdir(), 'hds-portable-'));
const child = spawn(resolve(exe), [...more, `--user-data-dir=${user}`, `--remote-debugging-port=${PORT}`, resolve(file)], { stdio: 'ignore' });
child.on('error', (e) => { console.error(e.message); process.exit(1); });

let browser = null;
// Unpacking takes a while the first time.
for (let i = 0; i < 240 && !browser; i++) {
  await wait(500);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`).catch(() => null);
}
if (!browser) { console.error('The app did not start'); child.kill(); process.exit(1); }
say('the app runs');
let seen = false;
let page = null;
for (let i = 0; i < 120 && !seen; i++) {
  page = browser.contexts()[0]?.pages()[0] ?? null;
  seen = page ? await page.evaluate((n) => document.title.includes(n) || document.body.innerText.includes(n), name).catch(() => false) : false;
  if (!seen) await wait(500);
}
mkdirSync('test-results/app', { recursive: true });
await wait(4000);
if (page) await page.screenshot({ path: 'test-results/app/portable.png' }).catch((e) => say(e.message));
say(seen ? `ok    ${name} is open` : `FAIL  ${name} is not open`);
await browser.newBrowserCDPSession().then((s) => s.send('Browser.close')).catch(() => undefined);
await wait(3000);
child.kill();
process.exit(seen ? 0 : 1);
