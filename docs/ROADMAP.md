# Where the work stands

Last updated: 29 December 2026.

## What the owner asked for

Super interiors, exteriors, structure and blueprints with many parameters, very easy to use, on Windows, using the graphics card fully or working without one,
high-quality pictures, the highest professional standard. At least 1,000 built-in design ideas (100 modest, 500 medium, 400+ high-end) that come with furniture, paint,
shine, textures and roof heights, and open as normal, fully editable projects.

## Done

- Drawing core: walls, rooms, openings, slabs, roofs (also crossing gables), stairs, railings, 250+ materials, 141 kinds of furniture in 347 variants, neighbourhood.
- Path tracer (C to WebAssembly, and a command line build), denoiser, sky and sun, picture development.
- Live 3D with baked room light, photo quality at rest, walk mode, placing and moving things.
- App window: plan and 3D side by side, tools, panels, search, dialogs, files, themes.
- Design library: 1,060 designs in `src/data/designs.json`, gallery with search and filters, preview sheet with choices, furnishing in one step, colour schemes.
- Coloured plans with tinted furniture, room labels that dodge the furniture, exact text widths.
- Blueprints: cover, site plan, floor, furniture, ceiling and roof plans, elevations, sections, room walls, doors and windows, rooms, furniture; ink, colour and blueprint look; A4 to A0
  and Arch B to D; PDF, DXF, SVG, PNG and printing; Blueprints screen with list, sheet and options.
- Structure: one press sets out columns, beams, slabs and footings along the walls and makes each strong enough (IS, ACI or Eurocode, concrete or steel frame, 3D frame
  solver, earthquake and wind). Structure screen with strength colours, bending, movement, bars in 3D, every check in words, settings and quantities.
  Checked on 28 December: all 1,060 designs hold everywhere as concrete frames, and no beam is longer than 9 m between supports. As steel frames all hold but h295, where one beam
  reaches 1.08 and one column 1.01 with the largest sections; the app says so.
- Wiring and water: one press sets out switches, sockets, lamps, taps and drains; circuits with breakers and wires, load and supply, pipes, drains to the road; plans, tables and a
  one-line diagram among the blueprints; every point can be moved, changed or added, and a switch told what it turns on. The cost estimate counts the points.
- Structural sheets in the blueprints: notes, columns and footings, framing and slab bars of every floor with grid lines, schedules, typical details, bars to cut and bend with weights.
- Insights: cost with rates that can be changed and a table for Excel, areas and plot limits, daylight, sun, warmth and air, sound, ease of use, vastu, electricity and sun
  power, water, carbon. Colours on the plan, findings in plain words, and changes made with one click that can be taken back.
- Picture studio (Render): photos up to 8K, 360° pictures and floors from above; every room, side and floor proposed as a view, saved views, light of its own for each view,
  lens, camera height, upright walls, soft background, clay model; several views or times of day in one go; look, brightness, contrast, colour, warmth, glow and corners changed
  after rendering; zoom, compare, save as PNG or JPEG, copy. Pictures stay with the house in the app's own folder.
- Films (Render, Film): a tour of the house or a day from sunrise to dusk in one click, or scene by scene; six camera movements, light of its own for each scene, a timeline with
  preview, cross-fades and title; 720 lines to 4K, wide, square or upright, 24 to 60 frames a second; drawn like the live view or traced frame by frame; MP4 (H.264).
- Tracing: a PDF (page chosen by its picture, first guess 1:100) or a scan under the plan, true to size after two clicks. The whole house saved as a GLB model for Blender, SketchUp
  and others, with furniture, floors as groups and surfaces as textures (checked with the Khronos validator: no errors).
- Files: designs that have a file are saved to it every few minutes (Settings), all others are kept as a recovery copy; recent files on the start page and in the menu.
- First visit: six cards point at the parts of the drawing board. Guide (F1) with twelve topics and a search, in `src/ui/topics.ts`. App and file icons (`npm run icons`), licences of all
  open source parts (`npm run licences`, shown under About).
- Installer and portable version (`npm run dist`, `electron-builder.mjs`): for one person, no administrator needed, opens `.house` files, denoiser included, not signed. The app cannot look up
  any name on the internet. `tests/e2e/app.mjs` uses the real app from start to end.
- WebGPU version of the path tracer; where Windows only imitates a card (`imitated`) the processor works instead. Compared with the processor on a software card only; not tried on the RTX 4050 yet.
- Design library drawn anew on 28 December: every home has a living room, no cramped bedrooms, doors wide enough for a bed, large halls with more than one use. The app's own report finds
  nothing wrong with them but a little sun in some: rooms as large as the code asks, light kitchens, quiet theatres, safe windows, walls and roofs that keep the heat out.

- Pictures of everything in the library: 26 interiors, 36 doors and windows, 347 pieces of furniture and all 1,060 homes (`npm run pictures` renders what is missing, about 4 s a home on
  four cores). After a change to a home delete its PNG in `out/pictures/designs` and its file in `public/pictures/designs`.
- An open plot is staked out with a lime line and corner stones until something fences it (`stakeOut` in `src/build/site.ts`).
- The 3D view turns into a photo at rest: own noise filter first, Intel's denoiser after 64 light paths a pixel.
- Open source under Apache 2.0: `LICENSE`, `NOTICE`, `CONTRIBUTING.md`; what was checked is in `docs/LICENSING.md`. The first installer with all licence texts will be the one after 1.2.0.

## Releases

Versions 1.0.0 (28 December), 1.1.0, 1.1.1 and 1.2.0 (29 December) are on the Releases page. A run of *Windows* on GitHub with `release` tests, packs, installs, uses, starts the portable version, removes
the app again and puts the files on the page. Raise the version in `package.json` first, and say what is new in `docs/RELEASE.md`. The download link in the README
names version 1.2.0. From the next release on, the run also adds `House-Design-Studio-Setup.exe`, a copy without the version in its name: once that release is out, change the README, once, to
`releases/latest/download/House-Design-Studio-Setup.exe`, which always gives the newest version. Not tried on a real graphics card yet.

## Now: pictures and graphics card

- Films have only been made without a graphics card so far. Try 1080 and 4K, quick and photo, on the RTX 4050, and note how long they take.
- Try the graphics card version on the RTX 4050 (`npm run test:pictures`), and see how large a strip it takes.

## Then

Try the released app on the owner's PC.

## Small things noted

- The denoiser needs three files of Microsoft's C++ runtime. The installers made on GitHub carry them; one packed on Linux does not, and then the app uses its own filter and says so once.
- Blueprints: PDF shows flat colours where the screen shows textures; furniture in DXF files does not hide the lines under it (no wipeouts);
  no way yet to move a view on its sheet.
- Structure: columns can stand a hand's breadth out of line with each other; evening that out would make building easier. Beams in one line differ by one step of depth at most.
- `itemFinishes` checks the catalogue default instead of the item's option for moulded wall panels.
- The bar with views in the design sheet wraps to two rows for big houses.
- Terraces on top of a house could get a stair head room.
- Structure, later: load-bearing brick houses, stairs as members of the frame, retaining walls, piles.
- The National Building Code 2016 was replaced on 30 April 2026 by SP 7:2026, now called National Building Construction Standards and meant as advice, not law. Our room sizes and slopes
  are the 2016 figures. The new part on room sizes was not to be found in the open on 29 December 2026; compare when it is. Local bye-laws decide in any case.
- Wiring and water: terraces that are only a surface get no points.
- Insights: about one home in twelve has a narrow spot, mostly between a bed and a desk. Small homes come out dear for each square metre, as two baths and a wide entrance weigh more in them.
