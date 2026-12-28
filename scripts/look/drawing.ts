/*
 * Draws a design of the library as SVG into `out/drawings`, to look at the drawing code without the app.
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> plan [scale] [colour|ink|blueprint]
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> elevation <n|s|e|w> [scale]
 *   npx tsx --tsconfig tsconfig.json scripts/look/drawing.ts <design> section <n|s|e|w> <stair|living|x,y> [scale]
 * The letter is the way the viewer looks. `node scripts/look/shot.mjs out.png 1600 file.svg …` turns the result into a PNG.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import { type Design, makeDesign } from '@/design/generate';
import { LOOKS } from '@/drawings/canvas';
import { CUT_HATCH, cutHouse, sliceMeshes } from '@/drawings/cut';
import { autoDimensions } from '@/drawings/dims';
import { extent, gather } from '@/drawings/gather';
import { type ViewFrame, lookAt, rightOf } from '@/drawings/hidden';
import { drawPlan, planBox } from '@/drawings/plan';
import type { Prim } from '@/drawings/prims';
import { toSvg } from '@/drawings/svg';
import { levelGeom } from '@/geometry/level';
import type { Vec2 } from '@/model/types';

const [id = 'd010', what = 'plan', ...rest] = process.argv.slice(2);
const project = makeDesign((JSON.parse(readFileSync('src/data/designs.json', 'utf8')) as Design[]).find((d) => d.id === id)!)!;
mkdirSync('out/drawings', { recursive: true });
const LOOKING: Record<string, Vec2> = { n: { x: 0, y: 1 }, s: { x: 0, y: -1 }, e: { x: 1, y: 0 }, w: { x: -1, y: 0 } };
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
} else {
  const { chunks, ctx } = new HouseBuilder(buildItem, buildSite).build(project);
  const ahead = LOOKING[rest[0] ?? 'n']!;
  const section = what === 'section';
  const mm = Number(rest[section ? 2 : 1] ?? (section ? 50 : 100)) / 1000;
  let at: Vec2 = { x: 0, y: 0 };
  if (section) {
    const where = rest[1] ?? 'stair';
    const [x, y] = where.split(',').map(Number);
    at = where === 'stair' ? (ctx.byKind.stair[0]?.position ?? at) : y !== undefined && Number.isFinite(y) ? { x: x!, y } : (ctx.geoms[0]!.rooms.find((r) => r.room?.roomType === where)?.center ?? at);
  }
  const origin = { x: at.x * Math.abs(ahead.x), y: at.y * Math.abs(ahead.y) };
  const frame: ViewFrame = { origin, ahead, box: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, near: section ? 0 : -Infinity, far: Infinity, step: mm * 0.08 };
  const g = gather(ctx, chunks, { view: section ? 'section' : 'outside', furniture: section, plants: section, boundary: false, frame });
  const b = extent(g.solids, origin, ahead);
  frame.box = { minX: b.minX - 0.5, maxX: b.maxX + 0.5, minY: 0, maxY: b.maxY + 0.5 };
  const line = { origin, right: rightOf(ahead) };
  const cut = section ? cutHouse(ctx, line).pieces : [];
  const v = lookAt(g.solids, frame, cut.map((c) => c.region));
  const weight = section ? [0, 0.1, 0.18, 0.25, 0.35] : [0, 0.13, 0.25, 0.35, 0.5];
  const prims: Prim[] = v.strokes.map((s) => ({ k: 'path', pts: s.pts, pen: { layer: 'view', weight: weight[s.cls]!, color: section ? 'soft' : 'ink' } }));
  for (const c of cut) prims.push({ k: 'path', pts: c.region.outer, holes: c.region.holes, closed: true, fill: { color: 'paper' } }, { k: 'path', pts: c.region.outer, holes: c.region.holes, closed: true, pen: { layer: 'cut', weight: c.kind === 'finish' || c.kind === 'fill' ? 0.18 : 0.45 }, fill: CUT_HATCH[c.kind] });
  if (section) for (const s of sliceMeshes(ctx, chunks, line)) prims.push({ k: 'path', pts: s.pts, closed: s.closed, pen: { layer: 'cut', weight: 0.25 }, fill: s.closed ? { color: 'paper' } : undefined });
  save(`${id}-${what}-${rest[0] ?? 'n'}`, toSvg([{ prims }], { box: { minX: frame.box.minX - 1, maxX: frame.box.maxX + 1, minY: section ? -1.5 : -0.5, maxY: frame.box.maxY }, mm, look: LOOKS.ink }));
}
