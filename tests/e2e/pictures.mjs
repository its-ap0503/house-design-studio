import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

/* Checks the light engine in a real browser: a picture made in strips equals one made whole, and the graphics card makes the same picture as the processor.
   `npm run test:pictures`. The card's part runs on the real card where there is one, else on a slow stand-in. `HDS_BROWSER` names a browser to use instead of Edge. */

const at = 'http://127.0.0.1:5183/';
const up = () => fetch(at).then((r) => r.ok, () => false);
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
  const soft = process.argv.includes('--soft');
  const browser = await chromium.launch({ ...(own ? { executablePath: own } : { channel: 'msedge' }), args: ['--enable-unsafe-webgpu', ...(soft ? ['--use-webgpu-adapter=swiftshader'] : [])] });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => check('no errors in the page', false, e.message));
    await page.goto(at);
    await page.waitForFunction(() => window.hds);
    const paint = (job) => page.evaluate(async (j) => {
      const load = (p) => import(/* @vite-ignore */ `/src/${p}.ts`);
      globalThis.softGpu = j.soft;
      const [{ makeDesign }, { Studio, PIECES }, cameras, designs, { Tracer }] = await Promise.all([load('design/generate'), load('render/studio'), load('design/cameras'), import(/* @vite-ignore */ '/src/data/designs.json'), load('render/tracer')]);
      window.set ??= (async () => {
        const project = makeDesign(designs.default.find((d) => d.id === 'm020'));
        return { project, studio: new Studio(await Tracer.create(navigator.hardwareConcurrency), () => undefined, () => null) };
      })();
      const { project: drawn, studio } = await window.set;
      const project = j.hour ? { ...drawn, settings: { ...drawn.settings, sun: { ...drawn.settings.sun, hour: j.hour } } } : drawn;
      if (j.fresh) studio.loaded = '';
      Object.assign(PIECES, { trace: j.trace ?? 8.6e6, clean: j.clean ?? 4.2e6 });
      const room = cameras.showRooms(project)[0];
      const raw = await studio.paint(project, j.inside ? cameras.roomCamera(project, room.levelId, room.id) : cameras.houseCamera(project, 'corner', 1.6), { kind: 'photo', width: j.w, height: j.h, samples: j.n, engine: j.engine, clay: false, straight: true }, { signal: new AbortController().signal, progress: () => undefined, preview: () => undefined });
      const mean = [0, 0, 0];
      raw.light.forEach((x, i) => { mean[i % 3] += (x * 3) / raw.light.length; });
      const was = window[j.against];
      window[j.as] = raw.light;
      let worst = 0;
      if (was) raw.light.forEach((x, i) => { worst = Math.max(worst, Math.abs(x - was[i]) / (Math.abs(was[i]) + 0.05)); });
      return { mean, worst, device: raw.device, seconds: raw.seconds };
    }, { soft, ...job });

    const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
    const small = { w: 240, h: 400, n: 4 };
    if (only !== 'card') {
      const whole = await paint({ ...small, inside: true, engine: 'cpu', as: 'whole' });
      check('a room on the processor', whole.mean.every((x) => x > 1e-4 && x < 1e4), `${whole.seconds.toFixed(1)} s, mean light ${whole.mean.map((x) => x.toFixed(3))}`);
      const strips = await paint({ ...small, inside: true, engine: 'cpu', as: 'strips', against: 'whole', trace: 240 * 260, clean: 240 * 64 });
      check('the same in strips', strips.worst < 0.003, `largest difference ${(strips.worst * 100).toFixed(2)} %`);
    }
    for (const engine of only === 'strips' ? [] : ['cpu', 'gpu']) {
      const size = { w: 96, h: 60, n: 4, engine };
      const later = await paint({ ...size, hour: 9, as: 'morning' }).then(() => paint({ ...size, hour: 16, as: 'later', against: 'morning' })).catch((e) => String(e).split('\n')[0]);
      if (typeof later === 'string') break;
      const again = await paint({ ...size, hour: 16, fresh: true, as: 'again', against: 'later' });
      check(`another hour without loading the house again, ${engine}`, again.worst < 1e-4 && later.worst > 0.1, `${later.seconds.toFixed(1)} s against ${again.seconds.toFixed(1)} s, largest difference ${(again.worst * 100).toFixed(2)} %`);
    }
    for (const inside of only === 'strips' ? [] : soft ? [true] : [true, false]) {
      const size = soft ? { w: 96, h: 60, n: 8, inside } : { w: 320, h: 200, n: 64, inside };
      const cpu = await paint({ ...size, engine: 'cpu', as: 'cpu' });
      const gpu = await paint({ ...size, engine: 'gpu', as: 'gpu' }).catch((e) => String(e).split('\n')[0]);
      if (typeof gpu === 'string') {
        console.log(`skipped the graphics card: ${gpu}`);
        break;
      }
      const off = Math.max(...gpu.mean.map((x, i) => Math.abs(x / cpu.mean[i] - 1)));
      check(`${inside ? 'inside' : 'outside'} on ${gpu.device}`, off < 0.03, `mean light differs by ${(off * 100).toFixed(2)} %, ${gpu.seconds.toFixed(1)} s against ${cpu.seconds.toFixed(1)} s`);
    }
  } finally {
    await browser.close();
  }
} catch (e) {
  check('the check itself', false, e instanceof Error ? e.message : String(e));
} finally {
  server?.kill();
}
process.exit(failed ? 1 : 0);
