import { inPage } from './page.mjs';

/* Checks that the 3D view does no needless work. `npm run test:view`, with `-- --soft` as on a PC without a graphics card. */

const soft = process.argv.includes('--soft');

await inPage(async (page, check) => {
  const got = await page.evaluate(async () => {
    const load = (p) => import(/* @vite-ignore */ `/src/${p}`);
    const [{ makeDesign }, designs, cameras] = await Promise.all([load('design/generate.ts'), load('data/designs.json'), load('design/cameras.ts')]);
    const { store, live, nav } = window.hds;
    const project = makeDesign(designs.default.find((d) => d.id === 'm020'));
    store.openProject(project, null);
    store.setState({ workspace: 'design', viewMode: '3d' });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; !live()?.settled && i < 600; i++) await wait(100);
    await wait(1000);
    const view = live();
    const room = cameras.showRooms(project)[0];
    const jumps = [];
    for (const v of [cameras.roomCamera(project, room.levelId, room.id), cameras.houseCamera(project, 'corner', view.camera.aspect), cameras.houseCamera(project, 'back', view.camera.aspect)]) {
      let drawn = 0;
      let shown = 0;
      const { render } = view.renderer;
      // The house is the only thing with a sun in it.
      view.renderer.render = (scene, camera) => { if (camera === view.camera) drawn++; render.call(view.renderer, scene, camera); };
      const count = () => { shown ||= drawn; };
      view.after.add(count);
      nav().stopWalking();
      nav().set(v);
      view.cut();
      const from = performance.now();
      while (!shown && performance.now() - from < 20_000) await wait(5);
      const ms = Math.round(performance.now() - from);
      const first = view.exposure;
      await wait(1500);
      view.after.delete(count);
      view.renderer.render = render;
      jumps.push({ shown, ms, off: Math.abs(first - view.exposure) });
    }
    return { jumps, card: view.gpuName };
  });
  console.log(`       drawn by ${got.card}`);
  for (const [i, j] of got.jumps.entries()) {
    check(`jump ${i + 1} is shown without drawing the house over and over`, j.shown > 0 && j.shown <= 3, `drawn ${j.shown} times, ${j.ms} ms`);
    check(`jump ${i + 1} has its brightness from the start`, j.off < 0.25, `${j.off.toFixed(2)} stops off at first`);
  }
}, soft ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []);
