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

## In progress

1. **Pictures** (`npm run tools`, `npm run pictures`): 26 interiors (21 there), 43 doors and windows (17 there), 347 pieces (5 there), 1,060 designs. Finished ones are in `public/pictures`. Look at a
   contact sheet of each kind before committing them. Then check that gallery cards, style cards, the library panel and the search dialog show them.
2. **Checks still open in the gallery and design view**: plan tabs and choices in the design sheet, "Open this design", return of the camera, starred list, dark theme,
   the furnish dialog, the held picture after a jump, light after switching between two designs.
3. **Blueprints**: `src/drawings/hidden.ts`, `gather.ts` and `cut.ts` are written and work: a front elevation and a section through the stairs of `d010` look right.
   They take about 1 and 2 seconds. Look at more houses (pitched roofs, courts, pools, round and arched windows) with
   `npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts d010 section e stair` and `node scripts/look/shot.mjs out/look.png 1600 out/drawings/d010-section-e.svg`.
   Still bare: no ground line, levels, hatches, notes or titles yet. Curtains draw too many lines in sections.

## Next: blueprints

Build in this order, each piece pure TypeScript with a unit test, and look at the result as a picture:

- `elevation.ts`: four elevations named after the road side and the compass (front looks from the road). Strokes to prims; ground line 0.7 mm with an earth band; level marks
  with heights at one side (ground ±0.00, plinth, each floor, roof, ridge); height chain at the other; hatches for brick, stone, cladding, roof tiles and seams taken from the
  cells of the depth picture; two or three short diagonal strokes on glass; notes with leader lines for the main materials; optional 45° shadows; for the colour look a tinted
  picture (material colour, sun and shadow) under the lines. Add an `image` prim for that.
- `section.ts`: two sections by default, one through the stairs and one through the living room, or along section lines the user draws. Cut pieces with their hatch and a 0.5 mm
  outline, sliced frames, what lies beyond from `lookAt` (cut pieces hide what is behind them), room names, clear heights, levels, foundation.
- Interior elevations of kitchen, bathrooms and living room (`view: 'room'`), four walls in a row.
- Door and window marks (D1, W1 …) by equal style, size and finish, shown on plans and elevations; schedule with a small drawing of each type.
- Schedules: rooms (area, floor, walls, ceiling), doors, windows, furniture, finishes, areas.
- `sheets.ts`: default set G-00 cover with picture and sheet list, A-01 site plan, A-1x floor plans, A-2x furniture plans, A-3x ceiling and electrical, roof plan, elevations, sections,
  interior elevations, schedules, S-xx structure. Paper A4 to A0 and ARCH B to D, scale chosen from the usual list, title block (project, client, address, sheet, scale, date,
  revision, drawn by, north). `SheetSettings` in `types.ts` already has size, style, excluded and revision; add per-sheet overrides (scale, options, position of views).
- `pdf.ts` (pdf-lib, fonts embedded, true vector, real scale), `dxf.ts` (R12 or 2000, layers from `Pen.layer`, metres or millimetres), SVG and PNG.
- `Blueprints` workspace: sheet list with thumbnails, the sheet with zoom and pan, options on the right, export and print. Generate in a worker with its own `HouseBuilder`.

## Then: structure

Workspace `structure`. Automatic column grid from wall corners and spans, beams, slabs (one-way or two-way), stairs, footings (pad, combined, strip, raft). Loads from materials,
use, wind (IS 875-3) and earthquake (IS 1893, equivalent static). 3D frame solver, checks and bars by IS 456 and IS 13920, with ACI 318 and Eurocode 2 as choices. Utilisation colours in 3D,
bar schedules, quantities, rebar in 3D, structural sheets. Everything marked as preliminary, to be checked by an engineer. Test the solver against hand calculations.

## Then: insights

Areas (carpet, built-up, FAR, coverage, setbacks), daylight factor and lux with the path tracer, U-values and cooling load, ventilation, acoustics, clearances, stairs and
accessibility, vastu, solar and rainwater, cost with editable rates (`Project.rates`), embodied carbon. Each finding says how to fix it and can jump to the place.

## Then: pictures and graphics card

- Render workspace: stills up to 8K, saved cameras, sun, sky, exposure, looks, depth of field, 360° panorama, walk-through video, before and after, orthographic view.
- WebGPU backend of the path tracer with the same scene format, picked automatically, with the CPU as fallback. Test on the RTX 4050 and without a card.
- Denoiser: Intel Open Image Denoise from `vendor/oidn` bundled as an extra resource; the built-in filter is the fallback.

## Then: finish

Autosave timer (`autosaveMinutes` exists), recent files, import of plan pictures and PDFs to trace, export of GLB, CSV and pictures, app icon, electron-builder configuration (installer and
portable), first-run tour, user guide, third-party licences, end-to-end tests of the packaged app, installer copied to the owner's PC.

## Small things noted

- `itemFinishes` checks the catalogue default instead of the item's option for moulded wall panels.
- The road is too light on the dark plan. The walk view without photo quality looks a little dim and green.
- A change of window glass seen from indoors has never been looked at in photo quality.
- The bar with views in the design sheet wraps to two rows for big houses.
- Terraces on top of a house could get a stair head room.
