/*
 * Uses the finished app as a person would: opens a home, saves it, makes blueprints, a photo and a film, and opens the
 * saved file again. Every step leaves a picture in test-results/app.
 *   node tests/e2e/app.mjs                     the build in dist and dist-electron
 *   node tests/e2e/app.mjs "C:\…\House Design Studio.exe"    an installed app
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron } from 'playwright-core';

const exe = process.argv[2];
const out = resolve('test-results/app');
const files = mkdtempSync(join(tmpdir(), 'hds-files-'));
const user = mkdtempSync(join(tmpdir(), 'hds-user-'));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
// Small and quick pictures: this looks at whether they are made, not at how good they are.
writeFileSync(join(user, 'prefs.json'), JSON.stringify({ render: { shape: '16:9', width: 320, height: 180, samples: 8, film: { lines: 180, fps: 5 } } }));

const began = Date.now();
const problems = [];
const unseen = new Set();
const say = (s) => console.log(`${((Date.now() - began) / 1000).toFixed(0).padStart(4)} s  ${s}`);
const must = (ok, what) => {
  say(`${ok ? 'ok  ' : 'FAIL'}  ${what}`);
  if (!ok) problems.push(what);
};

async function start(...more) {
  const flags = [`--user-data-dir=${user}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])];
  const app = await _electron.launch({ ...(exe ? { executablePath: exe } : {}), args: [...(exe ? [] : ['.']), ...flags, ...more], env: { ...process.env, HDS_USER_DATA: user }, timeout: 90_000 });
  const page = await app.firstWindow({ timeout: 90_000 });
  page.on('pageerror', (e) => must(false, `error in the page: ${(e.stack ?? e.message).slice(0, 900)}`));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && must(false, `error on the console: ${m.text().slice(0, 400)}`));
  page.on('response', (r) => {
    if (r.status() < 400) return;
    // The app copes with pictures that have not been rendered yet, so those are only counted.
    if (/\/pictures\//.test(r.url())) unseen.add(r.url());
    else must(false, `missing: ${r.url()}`);
  });
  page.setDefaultTimeout(60_000);
  // Windows' own dialogs cannot be clicked from here, so each answers with a file in the test's folder.
  await app.evaluate(({ dialog }, dir) => {
    dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: `${dir}/${o.defaultPath.split(/[\\/]/).at(-1)}` });
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
  }, files.replaceAll('\\', '/'));
  return { app, page };
}

const made = (ext) => readdirSync(files).filter((f) => f.endsWith(ext));
async function until(what, ok, seconds = 60) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (await ok()) return must(true, what);
    await new Promise((r) => setTimeout(r, 250));
  }
  must(false, what);
}

let n = 0;
let page;
const shot = (name) => page.screenshot({ path: join(out, `${String(++n).padStart(2, '0')}-${name}.png`) });
const text = (t) => page.getByText(t, { exact: true }).first();

const first = await start();
page = first.page;
try {
  await page.waitForSelector('.start');
  must((await page.title()).includes('House Design Studio'), 'the window opens');
  must(await page.evaluate(() => crossOriginIsolated), 'threads may share memory');
  const by = await page.evaluate(() => {
    const g = document.createElement('canvas').getContext('webgl2');
    const info = g?.getExtension('WEBGL_debug_renderer_info');
    return info ? String(g.getParameter(info.UNMASKED_RENDERER_WEBGL)) : 'nothing';
  });
  // Windows draws 3D without a card about five times as fast as the browser's own stand-in.
  if (process.platform === 'win32') must(!/swiftshader|nothing/i.test(by), `3D is drawn by the card or by Windows: ${by.slice(0, 70)}`);
  await page.waitForTimeout(1500);
  await shot('start');

  // 1536 is what a window has on the most common laptop: 1920 dots at 125 %.
  const lens = await page.context().newCDPSession(page);
  for (const width of [1040, 1280, 1536, 1920]) {
    await lens.send('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.waitForTimeout(200);
    const bar = await page.evaluate(() => {
      const middle = (e) => { const b = e.getBoundingClientRect(); return Math.round(b.top + b.height / 2); };
      const all = [...document.querySelectorAll('.find-line.wraps select')];
      return { apart: Math.abs(middle(document.querySelector('.order svg')) - middle(all.at(-1))), lines: new Set(all.map(middle)).size };
    });
    must(bar.apart < 3 && bar.lines <= (width < 1500 ? 2 : 1), `the filters sit well in a window ${width} wide, on ${bar.lines === 1 ? 'one line' : `${bar.lines} lines`}`);
  }
  await lens.send('Emulation.clearDeviceMetricsOverride');
  await lens.detach();

  await page.fill('input[aria-label="Search designs"]', '2 bed');
  await page.waitForTimeout(800);
  await page.locator('.card').first().click();
  await page.waitForTimeout(3000);
  await shot('design');
  await page.getByRole('button', { name: 'Open this design' }).click();
  await page.waitForSelector('.tour');
  await shot('tour');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(6000);
  await shot('board');

  const gpu = await page.evaluate(() => window.desktop.gpu());
  say(`graphics: ${gpu.name || 'unknown'}${gpu.software ? ', software' : ''}${gpu.webgpu ? ', WebGPU' : ''}`);

  await page.keyboard.press('Control+s');
  await until('the design is saved', () => made('.house').length === 1);
  must(statSync(join(files, made('.house')[0])).size > 5000, 'the file has a house in it');

  await page.keyboard.press('Control+k');
  await page.keyboard.type('3D model');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await until('the 3D model is saved', () => made('.glb').length === 1, 90);
  must(readFileSync(join(files, made('.glb')[0])).subarray(0, 4).toString() === 'glTF', 'the 3D model is one');

  await page.keyboard.press('Control+2');
  await page.waitForTimeout(8000);
  await shot('structure');
  await page.keyboard.press('Control+5');
  await page.waitForTimeout(5000);
  await shot('insights');

  await page.keyboard.press('Control+3');
  await page.waitForTimeout(6000);
  await shot('blueprints');
  await page.getByRole('button', { name: 'Set out wiring and water' }).click();
  await until('sheets for wiring and water are added', () => page.locator('.set-row', { hasText: 'Circuits' }).count(), 40);
  await page.locator('.set-row button', { hasText: 'Ground floor wiring' }).click();
  await page.waitForTimeout(3000);
  await shot('wiring');
  await page.getByRole('button', { name: 'Save as PDF' }).click();
  await until('the blueprints are saved as PDF', () => made('.pdf').length === 1, 120);
  must(readFileSync(join(files, made('.pdf')[0])).subarray(0, 5).toString() === '%PDF-', 'the PDF is one');

  // Back from another page, in a window of another size: the plan was once left black there.
  await page.keyboard.press('Control+1');
  await page.waitForTimeout(2500);
  for (const [width, height] of [[1040, 700], [1440, 900]]) {
    await first.app.evaluate(({ BrowserWindow }, size) => { const w = BrowserWindow.getAllWindows()[0]; w.unmaximize(); w.setSize(...size); }, [width, height]);
    await page.waitForTimeout(2000);
    must(await page.evaluate(() => {
      const t = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }).getContext('2d');
      t.drawImage(document.querySelector('.pane canvas'), 0, 0, 8, 8);
      return t.getImageData(0, 0, 8, 8).data.some((v, i) => i % 4 < 3 && v > 60);
    }), `the plan is drawn in a window ${width} wide`);
    await shot(`window-${width}`);
  }

  await first.app.evaluate(({ dialog }, pdf) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [pdf] }); }, join(files, made('.pdf')[0]));
  await page.keyboard.press('Control+k');
  await page.keyboard.type('trace');
  await page.waitForTimeout(400);
  await page.keyboard.press('Enter');
  await page.locator('.drop').click();
  await page.locator('.pdf-page img').nth(2).waitFor();
  await page.waitForTimeout(1000);
  await shot('pages');
  await page.locator('.pdf-page').nth(2).click();
  await until('a page of the PDF lies under the plan', async () => (await page.locator('.status, .statusbar, footer').allTextContents()).join().includes('Click two points'), 30);
  await page.waitForTimeout(1000);
  await shot('traced');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');

  await page.keyboard.press('Control+4');
  await page.waitForSelector('.framing-host canvas');
  await page.waitForTimeout(4000);
  await shot('render');
  const kept = (ext) => existsSync(join(user, 'pictures')) && readdirSync(join(user, 'pictures'), { recursive: true }).some((f) => String(f).endsWith(ext));
  await page.getByRole('button', { name: 'Make picture', exact: true }).click();
  await until('a photo is made and kept', () => kept('.png'), 120);
  await page.waitForTimeout(1500);
  await shot('photo');
  // Windows imitates a card where there is none, which is far slower than the app's own work on the processor.
  if (gpu.software) must((await page.locator('body').innerText()).includes('Processor, '), 'the photo is made on the processor where there is no card');

  await page.getByText('Film', { exact: true }).first().click();
  await page.waitForTimeout(1500);
  await page.getByText('Tour of the house').first().click();
  await page.waitForTimeout(3000);
  while ((await page.locator('.scenes .shot-row').count()) > 1) {
    await page.locator('.scenes .shot-row .name').last().focus();
    await page.keyboard.press('Delete');
    await page.waitForTimeout(150);
  }
  await page.getByRole('button', { name: 'Make film', exact: true }).click();
  await until('a film is made and kept', () => kept('.mp4'), 180);
  // Without a graphics card the player takes its time.
  await until('the film plays', () => page.evaluate(() => { const v = document.querySelector('video'); return Boolean(v && v.duration > 1 && v.videoWidth === 320 && !v.error); }), 30);
  await shot('film');
  // The film belongs to the design, so closing would ask about saving it.
  await page.keyboard.press('Control+s');
  await until('the design is saved again without asking', async () => (await page.locator('.doc').textContent())?.includes('Saved'), 20);
} catch (err) {
  must(false, String(err).slice(0, 600));
  await shot('stopped').catch(() => undefined);
}
await first.app.close().catch(() => undefined);

// On Windows `open.ps1` does this without anything attached: a second start under this test's control hangs there.
if (process.platform !== 'win32') {
  const again = await start(join(files, made('.house')[0] ?? 'none'));
  page = again.page;
  try {
    await page.waitForSelector('.bench');
    must(true, 'a design opens with the app');
    must(!(await page.locator('.tour').count()), 'the tour comes once');
    await page.waitForTimeout(5000);
    await shot('again');
  } catch (err) {
    must(false, String(err).slice(0, 600));
    await shot('stopped-again').catch(() => undefined);
  }
  await again.app.close().catch(() => undefined);
}
rmSync(user, { recursive: true, force: true, maxRetries: 5 });
rmSync(files, { recursive: true, force: true, maxRetries: 5 });
if (unseen.size) say(`${unseen.size} pictures are not there yet`);
say(problems.length ? `${problems.length} problems` : 'all well');
process.exit(problems.length ? 1 : 0);
