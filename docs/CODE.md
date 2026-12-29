# How the code hangs together

## Conventions

- Metres. Plan is x right, y up (north). The road and the front are normally in the south (small y). 3D is `X = x, Y = height, Z = -y`.
- Angles in entity fields are degrees, counter-clockwise. `level.elevation` is the finished floor; its slab hangs below it.
- Everything lives in `project.entities[id]`, told apart by `kind`. The project is plain JSON (`src/model/types.ts`). A `.house` file is a zip of
  `project.json` and `preview.jpg`.
- Rooms are the holes in the union of wall outlines (`levelGeom`). A room record only has a seed point, name, type and finishes.
- Material reference: library id (`oak-plank`), paint (`paint:#e8e2d6:matt|eggshell|satin|gloss`), custom id, or `facade:wall|accent|plinth|trim|frame|door|glass`
  (resolved by `resolveRef`). Walls take `finishLeft` and `finishRight`, seen walking from `a` to `b`. UVs are metres, except for `UNIT_PATTERNS` (art, rug, screen).
- Items: the front faces −y before rotation, +x is the right side. Ceiling items measure `z` down from the ceiling and `size[2]` is the whole drop.
  `ItemDef.front` is the free space needed in front.
- `itemHeight` (`src/build/items.ts`): ceiling items hang from the clear height; everything else stands on `supportHeight` + `z`. `supportHeight` is the floor inside the
  house, and outside the highest slab there, or 0. On a flat roof: top level with `z = level.height + 0.005`; plans leave these out unless `PlanOptions.roof`.
- `Opening.t` is the distance in metres along the wall to the opening's middle. A leaf swings to the right of a→b with its hinge at the `a` end;
  `flipSide` and `flipHand` change that. Free space is on the right of `p0→p1` in a `WallFace`.
- Slabs: ground uses (`GROUND_USES`) measure `top` from the ground, all others from the floor. Railing `use`: railing, fence, boundary, hedge.
- Roofs: `roofShape(roof, base)` gives planes in absolute heights of the underside. For `shed` the `direction` is the way it climbs, for `gable` and `butterfly` the
  ridge. Right-angled gable outlines with six or more corners go through `src/geometry/wings.ts`, others through a straight skeleton. Pitched roofs cannot have holes,
  so houses with an open court have flat roofs.
- Floors: the plate is the union of the footprints below and above; what no room covers becomes a terrace or the roof. Stairs cut `stairLayout(...).void`.
  Rooms with `open: 'sky'` cut every slab above, rooms with `open: 'below'` cut their own floor.

## Main entry points

| Area | Where | Use |
|---|---|---|
| Make a project | `src/model/defaults.ts`, `src/model/draft.ts` | `createProject`, `makeLevels`, `Draft` with `wall`, `ring`, `opening`, `room`, `item`, `slab`, `roof`, `stair`, `column`, `railing` |
| Edit | `src/model/edit.ts`, `src/store/actions.ts`, `src/store/store.ts` | `edit(label, fn, {select, key})`, `begin/drag/end/abort`, `undo/redo`, `openProject`, `openDialog`, `toast`, `setPrefs` |
| Geometry | `src/geometry/level.ts`, `polygon.ts`, `roof.ts` | `levelGeom(project, levelId)`, region helpers |
| 3D model | `src/build/house.ts` | `new HouseBuilder(buildItem, buildSite).build(project)` gives `{ chunks, ctx }` |
| Catalogue | `src/catalog/*` | `material(ref, project)`, `itemDef`, `itemMesh`, `itemSymbol`, `VARIANTS`, `OPENING_STYLES`, `ASSEMBLIES`, `uValue`, `INTERIOR_STYLES`, `FACADE_STYLES`, `facadeVariant` |
| Design library | `src/design/*`, `src/data/designs.json` | `makeDesign(design, choice)`, `furnishRoom`, `applyInterior`, `applyFacade`, `findDesigns` |
| Path tracer | `native/*.h` (C), built to `src/render/kernel.wasm` by `scripts/build-kernel.mjs` | `packScene`, `packCamera`, `Tracer`, `makeSky`, `autoExposure`, `develop`, `autoLook(inside)` |
| Live 3D | `src/view3d/live.ts` | `liveView()`: `setProject`, `setOptions`, `cut`, `mark`, `still`, `snapshot`, `borrow`; `navigator3d()` |
| Drawings | `src/drawings/*` | see below |
| Structure | `src/structure/*` | `setOut(project)` and `applySetOut`, `analyse(houseContext(project))`, `houseBars`, `memberMarks`; see below |
| Wiring and water | `src/services/*` | `setOutPoints(houseContext(project))` and `applyPoints`, `shareOut(ctx)` (circuits), `layPipes(ctx)`; see below |
| UI | `src/ui/kit.tsx` | Button, IconButton, Seg, Row, Section, Num, Slider, Toggle, Select, Text, Dialog, Menu |

`src/dev.ts` puts `window.hds = { store, press, panes, live, nav }` on the page for tests in Chrome.

## Light

The live view (three.js, WebGL 2) takes its indirect light from grids of light probes that the path tracer works out in WebAssembly workers, room by room. When the
camera rests, a path-traced photo fades in over it. `autoLook` develops outside views `punchy` +0.6 stops and inside views `natural` +0.2; `settings.look` can fix one look.
After a jump the old picture is held until the new one has been metered, and the light of another project is dropped (`MaterialShop.forget`).
Until then the house is drawn once and no more: frames that never reach the screen pile up without a graphics card, and the window stood still for ten seconds. `npm run test:view` counts them.
A room without light of its own borrows a little of the sky without its blue (`lend` in `materials.ts`).
A part takes the light of the room in `space` (`'outside'` for the open air). A builder that knows the room must say it; otherwise `nearRoom` guesses from the middle of the part, which for a garden wall
is indoors. `tests/unit/facing.test.ts` checks this. `roomKeyAt` with a height knows that a tank on the roof is above every room.
When only the hour changes, `Tracer.relight` and `GpuTracer.relight` exchange sun and sky and keep the house, which saves films about a second a frame.
In `materials.ts` textures, light grids and room boxes are switched by uniforms (`textured`, `gridded`, `boxed`). As defines they made 48 shaders for a house instead of 26, in the middle of the work.
What shines in a room mirrors a picture of its surroundings (`bakeReflection`). Without a graphics card one takes a third of a second in which nothing moves, so there only the room around the camera gets
its own after a change (`due`), and once those open to it (`openPlan`). None is kept from another hour or, in the view from above, from the closed house: at night they would glow.
Outdoors, glass and metal mirror land, road and neighbours (`mirror` in `live.ts`). Scenery farther away than `SUN_REACH` (80 m) does not hide the sun, in all three renderers.

## Pictures

- `src/render/studio.ts`: `Studio.paint(project, shot, setup, hooks)` makes one finished picture (photo, all round, or a floor from above). It asks for the graphics card first
  and falls back to the processor. Large pictures are traced in strips and cleaned in pieces that share `MARGIN` rows, as far as the filter reaches, so there is no seam.
- Noise: `native/filter.h` is the app's own filter (first seconds of the 3D view, and wherever Intel's denoiser is missing); `src/render/cleaner.ts` calls Intel's, which works through files, so the
  3D view uses it only after 64 and 320 light paths a pixel. `tests/unit/noise.test.ts` guards against dark blotches in rooms. After a change in `native`: `node scripts/build-kernel.mjs`.
- `src/render/gpu/kernel.wgsl` is the C kernel (`native/trace.h`, `shade.h`) once more in WGSL, and `gputracer.ts` drives it. Change one, change the other.
  `npm run test:pictures` compares the two and the strips in a real browser (`--soft` without a card, `--only=strips` or `--only=card` for one half).
- `lens.ts`: `straighten()` levels a tilted camera and slides the picture, so that walls stay upright. The live view does the same (`setPicture`).
- A picture's light is kept while the app runs (`engine.ts`, up to 800 MB), so its look (`Grade`) can change without tracing again. `develop.worker.ts` turns light into colours and files.
  Finished pictures are PNG files with a note in the app's own folder, `pictures/<house>/`; in the browser they are in IndexedDB.
- `src/ui/render/`: `Render.tsx` is the page, `views.ts` what can be photographed, `engine.ts` the queue, `Viewport.tsx` framing, `PictureStage.tsx` and `RoundView.tsx` looking at pictures.
- Films: `Project.film` lists scenes, each a view with a movement, seconds and perhaps an hour at which it ends (`FilmScene`). `src/render/film.ts` turns them into camera and light for
  any moment (`poseAt`, `lightOf`, `Script`), keeps the camera off walls and furniture (`roomToMove`) and writes the ready tours. `ui/render/films.ts` edits them and plays the preview.
  `filmmaker.ts` draws the frames, either with `FilmView`, a second live view that draws only what it is asked for, or with `Studio.still`; `recorder.ts` compresses them (WebCodecs) and
  `mp4.ts` writes the file. Where time passes, the light is worked out for a couple of dozen hours (`keysOf`) and mixed in between, while sun and sky are new in every frame.
- `render/glb.ts` writes the house as a GLB file from the same chunks as the live view; `view3d/export3d.ts` turns the app's textures into the ones other programs expect.
- `ui/pdf.ts` opens PDF files with pdf.js, loaded only when needed. `vite.config.ts` puts its helpers for scans, colours and fonts in `pdf/`.
- `CameraView.proposed` marks views that came with a library design. Lists leave them out, because the app proposes the same ones.

## Drawings

- A drawing is a list of `Prim` (line, path, arc, text, image) in model metres. Pens are in paper millimetres; `mm` is the size of one paper millimetre in model metres (0.1 at 1:100).
  Colours are tones (`ink soft faint paper poche accent`) or hex; `LOOKS` turns tones into colour, ink, dark or blueprint.
- `drawPlan(project, levelId, options)` serves the editor and the printed sheets alike; `autoDimensions` adds the chains; `Painter` draws on a canvas, `toSvg` writes SVG.
- `textwidth.ts` has exact letter widths of the drawing font (IBM Plex Sans Condensed): `textWidth`, `wrapText`, `clipText`. Sizes are cap heights.
- `hidden.ts` makes elevations and sections: `lookAt(solids, frame, cuts)` paints the geometry into a fine depth picture, then walks along every edge and keeps the
  stretches that can be seen and where the surfaces on both sides differ. Result: strokes of four classes (1 thin, 2 step, 3 big step, 4 outline), pens 0.13, 0.25, 0.35, 0.5 mm.
- `gather.ts` picks what a view shows (`outside`, `section`, `room`); `extent` measures it.
- `cut.ts` works out what a vertical plane cuts through, by material (`cutHouse`), and slices thin things such as window frames (`sliceMeshes`). `CUT_HATCH` has the hatches.
- `elevation.ts`, `section.ts` (also room walls) and `upright.ts` (heights, ground, surface patterns, colours with shadows, finish tags) return `{ prims, box, house, finishes }`.
  They take `Built`, which is what `HouseBuilder.build` gives. `marks.ts` numbers doors and windows (D1, W1).
- `sheets.ts`: `sheetSet(built)` lists the sheets without drawing them; `drawSheet(set, id)` draws one. A `Sheet` has `parts`, each with prims, `mm` (metres per paper millimetre,
  1 for things drawn in millimetres) and the place of its zero on the paper. A sheet is added with `add(id, number, title, group, () => body)`; `body` has `views` (scale and place are
  chosen) or `free` (places itself), plus `keys` for the strip on the right (a line may have a small `symbol`). All floor plans share one scale. Ids: `plan-<level id>`,
  `walls-<room id>`, `elevations-1`. `paper.ts` has paper sizes, scales, view titles and how views are laid out.
- `structure/` makes the S sheets when the house has a frame (`structureSheets`). `structureFacts(house)` in `facts.ts` checks the structure, names members and lays the grid; it keeps
  the last answer until something that carries or weighs changes. `plans.ts` footings, framing and slab bars; `schedules.ts` columns, beams, slabs, footings and the bar list
  (`schedule-table.ts` breaks long tables over columns and sheets); `details.ts` typical details drawn from real members; `notes.ts` the notes. Texts on plans look for a free place.
- Files: `pdf.ts` (`pdfFile`, sheets added one by one, layers, page labels, no shrinking when printed), `dxf.ts` (`sheetDxf`, AutoCAD 2000, real size in mm or inches), `svg.ts`
  (`sheetSvg`), `src/ui/blueprints/view.ts` (`sheetPng`). `layers.ts` names every `Pen.layer`; a new layer needs a line there. Check DXF files with ezdxf's `audit()`.
- `press.worker.ts` draws the sheets for the Blueprints screen; `src/ui/blueprints/press.ts` talks to it and sends only the top-level parts of the project that changed.
- Glyphs the drawing font lacks: ⌀ ⊥ ∠ □ △ ● ■. The icon set has no stairs icon; `StairIcon` is in `Rail.tsx`.

## Structure

- Frame axes are plan x, plan y and z up. Forces in kN and kNm, stresses in MPa. Load cases in this order: dead, live, quakeX, quakeY, turnX, turnY, windX, windY.
- Floor 0 is the plinth, floor f the slab above level f−1. A beam with `position: 'top'` on level i carries floor i+1, `'plinth'` floor i. The slab of floor f is as thick as
  `levels[f].slab`, the top one as the last level's.
- `setout.ts` draws a frame (`layout.ts`), then lets slabs, beams, columns and footings grow until every check holds. What it makes has `auto: true` and is replaced the next
  time; what a person changes or moves loses `auto` and stays. `houseMark` tells whether the house or the settings have changed since.
  Beams and columns grow in steps of 10 cm (`structure.sizes` 'few', also when left out) or 5 cm ('exact'). Over 40 homes: a third fewer beam sizes, a fifth fewer column sizes, 1.8 % more concrete.
- `area.ts` (`framed`) adds terraces and porch roofs on posts to the floors. Posts wider than 0.2 m mark the places for real columns; decorative columns carry nothing.
- `model.ts` makes the frame, `loads.ts` brings the weights down to it, `lateral.ts` has earthquake and wind, `solve.ts` solves it with every floor stiff in its own plane.
  `beams`, `columns`, `slabs`, `footings`, `steel` design the parts by the rules in `codes.ts`; each gives `use` and `checks` in plain words.
- `rebar.ts` puts every bar into space, for the 3D view and the bar schedule. `bends.ts` gives the bent lines.
- Bars are kept alike so that they are easy to build: beams of one size in one line share their bars and the extra ones over the column between them, and a column takes the
  pattern of the storey above if that costs little. Where earthquakes matter, column bars lap only in the middle half of a storey.
- `structure.worker.ts` does the work; `src/ui/structure/engine.ts` talks to it and keeps the last result in `useFrame`. `src/view3d/frame.ts` (`frameView()`) draws it: one
  mesh for all members, which the shader moves by three attributes (`moveA` everyday load, `moveB` and `moveC` earthquake).

## Wiring and water

- `points.ts` sets out switches, sockets, lamps, taps and drains as `ServicePoint`s from rooms, doors and furniture; `walls.ts` (`Walls`) finds the places on the walls: clear of
  windows, tall furniture and open doors. Points have `auto: true` until somebody moves or changes them. `applyPoints` keeps ids and what was changed by hand; `pointsMark` tells
  whether rooms or furniture have changed since (`Project.services.setOutFor`).
- `circuits.ts` shares the points out over boards and circuits: ten points and 800 W on a light circuit (six small lamps that go on together count as one point), two 16 A sockets on
  a power circuit, big machines alone. It also gives breakers, wires, load, likely demand, phases and the main switch. Diversity shares and the limit for three phases are our own guess.
- `pipes.ts` finds places for pipes on the outer walls (`outsideAt` weighs distance, windows, the front, other rooms and balconies), then lays waste, water and the drains to the road. Flat roofs get a rain pipe for every 50 m² (`Stack.roof`).
  The pipes of a pitched roof come from `gutterPipes` in `src/build/gutters.ts`, which the 3D house uses too: every gutter has one, clear of windows and rooms, ending on a lower roof if one is in the way (`Stack.ends`).
  Ground floor waste goes straight out under the floor.
- `src/drawings/service-plans.ts` draws the sheets E-1x, E-2x, E-31, P-1x, P-21 and P-31. `Texts` finds free places for small texts. Plan tools: `service` places a point, `link`
  chooses what a switch turns on. `src/build/plates.ts` puts switches, sockets, boards and alarms on the walls in 3D. `src/ui/points.ts` has the command and the hint that points are out of date.

## Insights

- `src/analysis/insights.ts`: `look(project)` measures the house, its light and its warmth once; `insights(looked, frame?)` works out the rest and the findings. Without a
  designed frame `guessFrame()` (cost.ts) stands in for its concrete and steel.
- `measure.ts` is what all others count from: rooms, openings, outside walls and finishes with areas. `cost.ts` has the rates (`RATES`, own ones in `Project.rates`),
  `light.ts` daylight and sun by rays through `rays.ts`, then `comfort.ts` (cooling, energy code), `sound.ts`, `ease.ts` (ways through, doors, kitchen), `vastu.ts`,
  `green.ts` (electricity, sun power, water, carbon), `permit.ts` (plot limits), `ideas.ts` (what saves money). Climate and glass figures: `src/catalog/climate.ts`, `glass.ts`.
- A `Finding` has a topic, a tone (`bad`, `warn`, `info`, `good`), words, the members it is about and often a `Fix`: plain properties to set, made by `applyFix()`. The tests
  follow every fix that is offered and expect the finding to go away, so a new one is tested by itself.
- `insights.worker.ts` tells everything but the frame first, then again with the real frame. `src/ui/insights/engine.ts` talks to it and keeps the last answer in
  `useInsights`. `Insights.tsx` is the screen, `Pages.tsx` its middle, `PlanMap.tsx` the plan with colours, `topics.ts` the list on the left.
- Colours for amounts are in `colours.ts`: one hue from weak to strong, and more light is always brighter, in both themes.

## Homes of the library

- `npm run designs` (about 7 minutes) tries recipes for every home until one works: `faults` in `design/check.ts` looks at the plan, `warnings` asks the app's own report. Only a little too
  much sun is let through; `cool: true` in a recipe means that glass against the sun helps. Homes that already pass keep their recipe, so only changed ones need new pictures.
- `makeDesign` builds outside walls of aerated block and insulates flat roofs. New walls drawn by hand are brick (`WALL_DEFAULTS`).
- Large fixed panes with `opens` are shut up to 1 m and have casements above (`opensFrom`, `openShare` in `catalog/openings.ts`).

## Pitfalls met so far

- `Rng.weighted` takes pairs `[value, weight]`. `sunHours(lat, day)` in that order. `Room` has `roomType`, not `type`.
- After a change in `native/` the pictures of the library need the new renderer as well: `node scripts/tools.mjs` builds it, `npm run pictures` alone uses the old one.
- Windows headers define `near` and `far` as macros; `native/main.c` undefines them.
- Two materials with one id: the second silently won, and kitchens got roof tiles on the floor. `materials.ts` now throws.
- Rounded furniture options must exist in the catalogue (`tests/unit/library.test.ts` checks them).
- Vite keeps a time mark on files changed while it runs, so a script that imports such a module in the page gets a second copy of it with its own state. Start `npm run dev` anew first.
- Without a usable graphics card Windows draws 3D itself (WARP), about five times as fast as Chromium's stand-in SwiftShader. Chromium picks it unless `enable-unsafe-swiftshader` is set,
  and Playwright sets that, so `electron/main.ts` takes it out again on Windows. `HDS_NO_GPU=1` starts the app that way.
- Some packages name a licence without its text. `scripts/licences/<package>.txt` holds it, and `npm run licences` puts it into `public/licences.txt`.
