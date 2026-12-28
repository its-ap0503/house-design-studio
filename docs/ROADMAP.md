# Where the work stands

Last updated: 28 December 2026.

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
  Checked on 28 December: all 1,060 designs hold everywhere as concrete frames, and no beam is longer than 9 m between supports. Of 45 tried as steel frames two went over
  (h316, h244); not tried again since the larger steel beam and the main beams under long dividing beams were added.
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
- First visit: six cards point at the parts of the drawing board. Guide (F1) with eleven topics and a search, in `src/ui/topics.ts`. App and file icons (`npm run icons`), licences of all
  open source parts (`npm run licences`, shown under About).
- Installer and portable version (`npm run dist`, `electron-builder.mjs`): for one person, no administrator needed, opens `.house` files, denoiser included, not signed. The app cannot look up
  any name on the internet. `tests/e2e/app.mjs` uses the real app from start to end.
- WebGPU version of the path tracer. Compared with the processor on a software card only; not tried on the RTX 4050 yet.
- Design library drawn anew on 28 December: every home has a living room, no cramped bedrooms, doors wide enough for a bed, large halls with more than one use.

## In progress

1. **Pictures** (`npm run tools`, `npm run pictures`): 26 interiors (21 there), 43 doors and windows (17 there), 347 pieces (5 there), 1,060 designs (**all to be rendered again**, since the
   library was drawn anew). Finished ones are in `public/pictures`. Look at a
   contact sheet of each kind before committing them. Then check that gallery cards, style cards, the library panel and the search dialog show them.
2. **Checks still open in the gallery and design view**: plan tabs and choices in the design sheet, "Open this design", return of the camera, starred list, dark theme,
   the furnish dialog, the held picture after a jump, light after switching between two designs.
3. **Interiors with the grey tile floor** were rendered before 28 December 17:30 UTC with roof tiles instead of the porcelain tile (`tile-grey`, styles in lines 102, 111 and 138 of
   `src/catalog/styles.ts`). Render those pictures again.

## Now: pictures and graphics card

- Films have only been made without a graphics card so far. Try 1080 and 4K, quick and photo, on the RTX 4050, and note how long they take.
- Traced films in which time passes load the whole house again for every frame. Exchanging only sky and lamps would save a second or more each.
- Try the graphics card version on the RTX 4050 (`npm run test:pictures`), and see how large a strip it takes.

## Then: finish

Try the installer on Windows (GitHub Actions, *Windows*), then copy it to the owner's PC.

## Small things noted

- The denoiser needs Microsoft's Visual C++ runtime. Most PCs have it; without it the app falls back to its own filter and does not say so yet.
- Blueprints: PDF shows flat colours where the screen shows textures; furniture in DXF files does not hide the lines under it (no wipeouts);
  no way yet to move a view on its sheet.
- Structure: beams in one line may still have different depths, and columns can stand a hand's breadth out of line with each other; evening both out would make building easier.
- `itemFinishes` checks the catalogue default instead of the item's option for moulded wall panels.
- The road is too light on the dark plan. The walk view without photo quality looks a little dim and green.
- A change of window glass seen from indoors has never been looked at in photo quality.
- The bar with views in the design sheet wraps to two rows for big houses.
- Terraces on top of a house could get a stair head room.
- Structure, later: load-bearing brick houses, stairs as members of the frame, retaining walls, piles.
- Insights: about one home in twelve has a narrow spot, mostly between a bed and a desk. Small homes come out dear for each square metre, as two baths and a wide entrance weigh more in them.
