import { inPage } from './page.mjs';

/* Checks that the 3D view does no needless work. `npm run test:view`, with `-- --soft` as on a PC without a graphics card. */

const soft = process.argv.includes('--soft');

await inPage(async (page, check) => {
  const got = await page.evaluate(async () => {
    const load = (p) => import(/* @vite-ignore */ `/src/${p}`);
    const [{ makeDesign }, designs, cameras] = await Promise.all([load('design/generate.ts'), load('data/designs.json'), load('design/cameras.ts')]);
    const { store, live, nav } = window.hds;
    store.openProject(makeDesign(designs.default.find((d) => d.id === 'm020')), null);
    const { project } = store.getState();
    store.setState({ workspace: 'design', viewMode: '3d' });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let i = 0; !live()?.settled && i < 600; i++) await wait(100);
    await wait(1000);
    const view = live();
    const [room, other] = cameras.showRooms(project);
    const inside = (r) => cameras.roomCamera(project, r.levelId, r.id);
    const jumps = [];
    for (const v of [inside(room), cameras.houseCamera(project, 'corner', view.camera.aspect), cameras.houseCamera(project, 'back', view.camera.aspect)]) {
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

    // What shines in a room mirrors a picture of its surroundings, and outdoors one of land, road and neighbours.
    store.setView({ refine: false });
    const made = { rooms: 0, outdoors: 0 };
    const { fromEquirectangular, fromCubemap } = view.pmrem;
    view.pmrem.fromEquirectangular = (...a) => { made.rooms++; return fromEquirectangular.apply(view.pmrem, a); };
    view.pmrem.fromCubemap = (...a) => { made.outdoors++; return fromCubemap.apply(view.pmrem, a); };
    const during = async (f) => {
      const was = { ...made };
      await f();
      // The light engine starts once nothing has happened for a moment, and once more when the sky of another hour is there.
      do {
        await wait(1000);
        await view.working;
      } while (!view.skyThere || view.lightStale);
      return { rooms: made.rooms - was.rooms, outdoors: made.outdoors - was.outdoors };
    };
    const mirrored = () => new Set([...view.materials.rooms].filter(([k, r]) => k && r.env).map(([, r]) => r.env));
    const stand = (r) => during(() => { nav().set(inside(r)); view.cut(); });
    const push = () => store.edit('Move', (p) => { Object.values(p.entities).find((e) => e.kind === 'item').position.x += 0.05; });
    await stand(room);
    const all = view.built.ctx.geoms.flatMap((g) => g.rooms).length;
    const work = { all, pushed: await during(push), next: await stand(other), back: await stand(room) };
    work.disturbed = await during(async () => {
      const was = made.rooms;
      push();
      for (let i = 0; made.rooms < was + all - 2 && i < 1000; i++) await wait(2);
      view.moved();
    });
    /** How far the brightness of the view is from what its last picture needs, once nothing moves any more. */
    const wrong = async () => {
      do await wait(200); while (view.reading || view.raf);
      return Math.abs(view.exposure - (await view.brightness()));
    };
    const day = mirrored();
    await during(() => store.edit('Night', (p) => { p.settings.sun.hour = 22; }));
    const old = [...mirrored()].filter((e) => day.has(e)).length;
    const off = [await wrong()];
    await during(() => store.setView({ mode: 'floor' }));
    off.push(await wrong());
    return { jumps, work, old, off, closed: mirrored().size, software: view.software, card: view.gpuName };
  });
  console.log(`       drawn by ${got.card}`);
  for (const [i, j] of got.jumps.entries()) {
    check(`jump ${i + 1} is shown without drawing the house over and over`, j.shown > 0 && j.shown <= 3, `drawn ${j.shown} times, ${j.ms} ms`);
    check(`jump ${i + 1} has its brightness from the start`, j.off < 0.25, `${j.off.toFixed(2)} stops off at first`);
  }
  const { all, pushed, next, back, disturbed } = got.work;
  check('furniture changes nothing about what is mirrored outdoors', pushed.outdoors + next.outdoors + back.outdoors === 0, `${pushed.outdoors} new pictures after a push`);
  // Without a graphics card one takes a third of a second, in which nothing moves.
  const want = got.software ? [1, 1, 0] : [all, 0, 0];
  const is = [pushed, next, back].map((x) => x.rooms);
  check(got.software ? 'only the room around the camera gets its reflections' : 'every room gets its reflections, once', `${is}` === `${want}`, `${is[0]} of ${all} after a push, ${is[1]} in the next room, ${is[2]} on the way back`);
  if (!got.software) check('somebody who moves does not make the light start over', disturbed.rooms <= all + 1, `${disturbed.rooms} pictures for ${all} rooms`);
  check('no room mirrors the day at night', got.old === 0, `${got.old} do`);
  check('no room seen from above mirrors its ceiling', got.closed === 0, `${got.closed} do`);
  check('the brightness follows new light', Math.max(...got.off) < 0.25, `${got.off.map((x) => x.toFixed(2)).join(' and ')} stops off, at night and from above`);
}, soft ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : []);
