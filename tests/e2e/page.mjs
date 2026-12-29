import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

/* Opens the app in a real browser for checks that look inside it (`window.hds`). `HDS_BROWSER` names a browser to use instead of Edge. */

const at = 'http://127.0.0.1:5183/';
const up = () => fetch(at).then((r) => r.ok, () => false);

/** Runs `job` with an open page and a way to tell results, then ends the program: with 1 when something failed. */
export async function inPage(job, args = []) {
  // Vite runs only once for a project, so one that is already there is used.
  const server = (await up()) ? null : spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1'], { stdio: 'ignore' });
  let failed = 0;
  const check = (name, ok, more) => {
    if (!ok) failed++;
    console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}: ${more}`);
  };
  try {
    for (let i = 0; ; i++) {
      if (await up()) break;
      if (i > 120) throw new Error('The app did not start');
      await new Promise((r) => setTimeout(r, 250));
    }
    const own = process.env.HDS_BROWSER;
    const browser = await chromium.launch({ ...(own ? { executablePath: own } : { channel: 'msedge' }), args: ['--enable-unsafe-webgpu', ...args] });
    try {
      const page = await browser.newPage();
      page.on('pageerror', (e) => check('no errors in the page', false, e.message));
      await page.goto(at);
      await page.waitForFunction(() => window.hds);
      await job(page, check);
    } finally {
      await browser.close();
    }
  } catch (e) {
    check('the check itself', false, e instanceof Error ? e.message : String(e));
  } finally {
    server?.kill();
  }
  process.exit(failed ? 1 : 0);
}
