/*
 * Draws a design of the library as SVG into `out/drawings`, to look at the drawing code without the app.
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> plan [scale] [colour|ink|blueprint]
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> elevation <front|rear|left|right|all> [scale] [colour]
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> section <a|b|all> [scale] [colour]
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> walls <room type> [scale] [colour]
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> sheets [A3] [ink|colour|blueprint] [first letters of the sheet id]
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> pdf [A3] [ink|colour|blueprint] [first letters of the sheet id]
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> dxf [A3] [ink] [first letters of the sheet id]
 * `node scripts/look/shot.mjs out.png 1600 file.svg …` turns the result into a PNG.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import { type Design, makeDesign } from '@/design/generate';
import { LOOKS } from '@/drawings/canvas';
import { autoDimensions } from '@/drawings/dims';
import { sheetDxf } from '@/drawings/dxf';
import { drawElevation, elevationViews } from '@/drawings/elevation';
import { openingMarks } from '@/drawings/marks';
import { pdfFile } from '@/drawings/pdf';
import { drawPlan, planBox } from '@/drawings/plan';
import { drawSection, drawWall, sectionViews, wallViews } from '@/drawings/section';
import { drawSheet, sheetSet } from '@/drawings/sheets';
import { sheetSvg, toSvg } from '@/drawings/svg';
import { levelGeom } from '@/geometry/level';

const [id = 'd010', what = 'plan', ...rest] = process.argv.slice(2);
const project = makeDesign((JSON.parse(readFileSync('src/data/designs.json', 'utf8')) as Design[]).find((d) => d.id === id)!)!;
mkdirSync('out/drawings', { recursive: true });
const save = (name: string, svg: string): void => {
  writeFileSync(`out/drawings/${name}.svg`, svg);
  console.log(`out/drawings/${name}.svg`);
};

if (what === 'plan') {
  const mm = Number(rest[0] ?? 100) / 1000;
  const look = (rest[1] ?? 'colour') as 'colour' | 'ink' | 'blueprint';
  project.levels.forEach((l, i) => {
    const parts = drawPlan(project, l.id, {
      rooms: look === 'colour' ? 'finish' : 'none', walls: 'solid', furniture: true, ceiling: false, dimensions: true, labels: true, services: false, columns: true, beams: false, footings: false, roof: true, site: i === 0, below: false, units: 'metric', mm,
    });
    const b = planBox(project, l.id);
    const dims = autoDimensions(levelGeom(project, l.id), 'metric', mm);
    save(`${id}-plan-${i}`, toSvg([...parts, { prims: dims }], { box: { minX: b.minX - 4, minY: b.minY - 4, maxX: b.maxX + 4, maxY: b.maxY + 4 }, mm, look: LOOKS[look] }));
  });
} else if (what === 'elevation') {
  const built = new HouseBuilder(buildItem, buildSite).build(project);
  const mm = Number(rest[1] ?? 100) / 1000;
  const colour = rest[2] === 'colour';
  for (const v of elevationViews(project)) {
    if (rest[0] && rest[0] !== 'all' && v.id !== rest[0]) continue;
    const start = performance.now();
    const d = drawElevation(built, v, { units: 'metric', mm, colour, shadows: false, patterns: true, heights: true, finishes: true, plants: colour, boundary: false, marks: openingMarks(built.ctx) });
    console.log(v.name, v.compass, Math.round(performance.now() - start), 'ms', d.prims.length, d.finishes.map((f) => `${f.number} ${f.name}`).join('; '));
    save(`${id}-elevation-${v.id}`, toSvg([d], { box: { minX: d.box.minX - 0.5, maxX: d.box.maxX + 0.5, minY: d.box.minY - 0.3, maxY: d.box.maxY + 0.3 }, mm, look: LOOKS[colour ? 'colour' : 'ink'] }));
  }
} else if (what === 'sheets' || what === 'dxf') {
  // Every sheet, or only those whose id starts with the given word.
  const [size = 'A3', style = 'ink', only = ''] = rest;
  project.sheets = { ...project.sheets, size: size as 'A3', style: style as 'ink' };
  const set = sheetSet(new HouseBuilder(buildItem, buildSite).build(project));
  for (const s of set.list) {
    if (!s.id.startsWith(only)) continue;
    const start = performance.now();
    const sheet = drawSheet(set, s.id);
    console.log(s.number, s.title, sheet.scale, Math.round(performance.now() - start), 'ms');
    if (what === 'dxf') writeFileSync(`out/drawings/${id}-${s.number}.dxf`, sheetDxf(sheet, project.settings.units));
    else save(`${id}-${s.number}`, sheetSvg(sheet, LOOKS[style as 'ink']));
  }
} else if (what === 'pdf') {
  const [size = 'A3', style = 'ink', only = ''] = rest;
  project.sheets = { ...project.sheets, size: size as 'A3', style: style as 'ink' };
  const set = sheetSet(new HouseBuilder(buildItem, buildSite).build(project));
  const font = (name: string): Uint8Array => readFileSync(`src/assets/fonts/IBMPlexSansCondensed-${name}.ttf`);
  const file = await pdfFile(LOOKS[style as 'ink'], { regular: font('Regular'), medium: font('Medium') }, { title: project.name });
  for (const s of set.list) if (s.id.startsWith(only)) file.add(drawSheet(set, s.id));
  const start = performance.now();
  const bytes = await file.save();
  writeFileSync(`out/drawings/${id}.pdf`, bytes);
  console.log(`out/drawings/${id}.pdf`, Math.round(bytes.length / 1024), 'kB, saved in', Math.round(performance.now() - start), 'ms');
} else if (what === 'section') {
  const built = new HouseBuilder(buildItem, buildSite).build(project);
  const mm = Number(rest[1] ?? 50) / 1000;
  const colour = rest[2] === 'colour';
  for (const v of sectionViews(built.ctx)) {
    if (rest[0] && rest[0] !== 'all' && v.label.toLowerCase() !== rest[0]) continue;
    const start = performance.now();
    const d = drawSection(built, v, { units: 'metric', mm, colour, cut: colour ? 'solid' : 'hatch', furniture: true, heights: true, rooms: true });
    console.log(v.name, JSON.stringify(v.ahead), Math.round(performance.now() - start), 'ms', d.prims.length);
    save(`${id}-section-${v.label.toLowerCase()}`, toSvg([d], { box: { minX: d.box.minX - 0.3, maxX: d.box.maxX + 0.3, minY: d.box.minY - 0.3, maxY: d.box.maxY + 0.3 }, mm, look: LOOKS[colour ? 'colour' : 'ink'] }));
  }
} else {
  const built = new HouseBuilder(buildItem, buildSite).build(project);
  const mm = Number(rest[1] ?? 25) / 1000;
  const colour = rest[2] === 'colour';
  const g = built.ctx.geoms.find((q) => q.rooms.some((r) => r.room?.roomType === (rest[0] ?? 'kitchen')))!;
  const room = g.rooms.find((r) => r.room?.roomType === (rest[0] ?? 'kitchen'))!;
  for (const v of wallViews(project, room)) {
    const d = drawWall(built, room, g.level.id, v, { units: 'metric', mm, colour, furniture: true, heights: true });
    save(`${id}-wall-${v.id}`, toSvg([d], { box: { minX: d.box.minX - 0.1, maxX: d.box.maxX + 0.1, minY: d.box.minY - 0.1, maxY: d.box.maxY + 0.1 }, mm, look: LOOKS[colour ? 'colour' : 'ink'] }));
  }
}
