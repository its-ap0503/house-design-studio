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
  solver, earthquake and wind). Structure screen with strength colours, bending, movement, bars in 3D, every check in words, settings and quantities. Of the 1,060 designs
  1,056 hold everywhere; h111 and h312 have one beam at 101 to 102 %, h296 one slab that is too thin, and h078 sways a little too far.
- Structural sheets in the blueprints: notes, columns and footings, framing and slab bars of every floor with grid lines, schedules, typical details, bars to cut and bend with weights.

## In progress

1. **Pictures** (`npm run tools`, `npm run pictures`): 26 interiors (21 there), 43 doors and windows (17 there), 347 pieces (5 there), 1,060 designs. Finished ones are in `public/pictures`. Look at a
   contact sheet of each kind before committing them. Then check that gallery cards, style cards, the library panel and the search dialog show them.
2. **Checks still open in the gallery and design view**: plan tabs and choices in the design sheet, "Open this design", return of the camera, starred list, dark theme,
   the furnish dialog, the held picture after a jump, light after switching between two designs.
3. **Interiors with the grey tile floor** were rendered before 28 December 17:30 UTC with roof tiles instead of the porcelain tile (`tile-grey`, styles in lines 102, 111 and 138 of
   `src/catalog/styles.ts`). Render those pictures again.

## Now: insights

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

- Blueprints: PDF shows flat colours where the screen shows textures; furniture in DXF files does not hide the lines under it (no wipeouts);
  no way yet to move a view on its sheet.
- Structure: beams in one line may still have different depths, and columns can stand a hand's breadth out of line with each other; evening both out would make building easier.
- `itemFinishes` checks the catalogue default instead of the item's option for moulded wall panels.
- The road is too light on the dark plan. The walk view without photo quality looks a little dim and green.
- A change of window glass seen from indoors has never been looked at in photo quality.
- The bar with views in the design sheet wraps to two rows for big houses.
- Terraces on top of a house could get a stair head room.
- Structure, later: load-bearing brick houses, stairs as members of the frame, retaining walls, piles. Pictures of the 163 designs with rooms or terraces above an open
  terrace are out of date since these got posts (28 December).
