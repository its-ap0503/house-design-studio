import { type HouseAreas, houseAreas } from '@/analysis/areas';
import { type HouseContext, resolveRef, roofBase } from '@/build/house';
import { roofShape } from '@/build/roofs';
import { roadDirection } from '@/build/site';
import { GROUND_USES } from '@/build/support';
import { mixHex } from '@/catalog/colour';
import { itemDef } from '@/catalog/items';
import { material } from '@/catalog/materials';
import { openingMaterials, openingStyle } from '@/catalog/openings';
import { isBedroom } from '@/catalog/rooms';
import type { LevelGeom, RoomGeom } from '@/geometry/level';
import { type Box2, bounds, innerPoint, offsetRegions, pointInRegion, region, ringArea, subtract } from '@/geometry/polygon';
import { roofLines } from '@/geometry/roof';
import { dist, dot, fromAngle, mad, mid, mul, norm, perp, rad, sub } from '@/geometry/vec';
import type { Item, MaterialRef, Project, SheetSettings, Vec2 } from '@/model/types';
import { formatArea, formatLength } from '@/model/units';
import { autoDimensions, dimension } from './dims';
import { type Built, drawElevation, elevationViews, houseMiddle } from './elevation';
import { type OpeningKind, openingMarks } from './marks';
import { type Drawn, type PlanOptions, drawPlan, planBox } from './plan';
import { type Fill, type Pen, type Prim, primBounds } from './prims';
import { type SectionView, WALL_ROOMS, drawSection, drawWall, sectionViews, wallViews } from './section';
import { drawOpening } from './schedule';
import { type Column, table } from './table';
import { textWidth, wrapText } from './textwidth';
import { type Finish, heightMarks, heightText } from './upright';

/** Paper sizes in millimetres, lying on their long side. */
export const PAPER: Record<SheetSettings['size'], { w: number; h: number; label: string }> = {
  A4: { w: 297, h: 210, label: 'A4' }, A3: { w: 420, h: 297, label: 'A3' }, A2: { w: 594, h: 420, label: 'A2' }, A1: { w: 841, h: 594, label: 'A1' }, A0: { w: 1189, h: 841, label: 'A0' },
  'ARCH-B': { w: 457.2, h: 304.8, label: 'Arch B, 18 × 12 in' }, 'ARCH-C': { w: 609.6, h: 457.2, label: 'Arch C, 24 × 18 in' }, 'ARCH-D': { w: 914.4, h: 609.6, label: 'Arch D, 36 × 24 in' },
};

/** Drawings that share a scale and lie somewhere on the sheet. */
export interface Placed {
  prims: Prim[];
  /** Model metres per paper millimetre; 1 for things drawn in millimetres. */
  mm: number;
  /** Where the drawing's own zero lies on the paper, mm from the bottom left. */
  at: Vec2;
}

export type SheetGroup = 'General' | 'Plans' | 'Elevations' | 'Sections' | 'Rooms' | 'Schedules' | 'Structure';

export interface SheetInfo {
  id: string;
  /** A-11, S-02. */
  number: string;
  title: string;
  group: SheetGroup;
}

export interface Sheet extends SheetInfo {
  w: number;
  h: number;
  /** `1:100`, or empty when nothing on it is to scale. */
  scale: string;
  parts: Placed[];
}

/** Everything the sheets of one project share, worked out once. */
export interface SheetSet {
  built: Built;
  project: Project;
  settings: SheetSettings;
  list: SheetInfo[];
  makers: Map<string, () => Body>;
  areas: HouseAreas;
}

/** What a sheet shows inside its frame. */
interface Body {
  views?: View[];
  /** Free drawing in paper millimetres, given the area left of the title strip. */
  free?: (area: Box2) => { parts: Placed[]; scale?: string };
  /** Texts for the strip on the right. */
  keys?: () => Key[];
  north?: boolean;
  /** How many views may stand side by side. */
  columns?: number;
}

interface Key {
  title: string;
  lines: { tag?: string; text: string }[];
}

interface View {
  title: string;
  note?: string;
  /** Size on paper including heights and dimensions, mm, before anything is drawn. */
  guess: (mm: number) => [w: number, h: number];
  draw: (mm: number) => { prims: Prim[]; box: Box2 };
}

const METRIC = [5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000];
const IMPERIAL = [6, 12, 16, 24, 32, 48, 64, 96, 128, 192, 240, 360, 480, 720, 960];
const INCH: Record<number, string> = { 6: '2″ = 1′-0″', 12: '1″ = 1′-0″', 16: '¾″ = 1′-0″', 24: '½″ = 1′-0″', 32: '⅜″ = 1′-0″', 48: '¼″ = 1′-0″', 64: '3/16″ = 1′-0″', 96: '⅛″ = 1′-0″', 128: '3/32″ = 1′-0″', 192: '1/16″ = 1′-0″', 240: '1″ = 20′', 360: '1″ = 30′', 480: '1″ = 40′', 720: '1″ = 60′', 960: '1″ = 80′' };

export const scalesOf = (p: Project): readonly number[] => (p.settings.units === 'imperial' ? IMPERIAL : METRIC);
export const scaleText = (n: number, p: Project): string => (p.settings.units === 'imperial' ? (INCH[n] ?? `1:${n}`) : `1:${n}`);

const INK: Pen = { layer: 'sheet', weight: 0.2 };
const line = (x0: number, y0: number, x1: number, y1: number, weight = 0.2, color?: Pen['color']): Prim => ({ k: 'line', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, pen: { layer: 'sheet', weight, color } });
const text = (x: number, y: number, t: string, size: number, o: Partial<Extract<Prim, { k: 'text' }>> = {}): Prim => ({ k: 'text', at: { x, y }, text: t, size, pen: INK, base: 'bottom', ...o });

/** Bigger paper is read from further away. */
const grade = (s: SheetSettings['size']): { k: number; strip: number; edge: number } => {
  const { w } = PAPER[s];
  return w < 350 ? { k: 0.82, strip: 48, edge: 7 } : w < 500 ? { k: 1, strip: 62, edge: 10 } : w < 700 ? { k: 1.12, strip: 74, edge: 12 } : w < 1000 ? { k: 1.3, strip: 92, edge: 15 } : { k: 1.55, strip: 116, edge: 20 };
};

const TITLE_HIGH = 13;

/** Works out the drawings a project needs and how to make each of them. Nothing is drawn yet. */
export function sheetSet(built: Built): SheetSet {
  const { ctx } = built;
  const { project } = ctx;
  const settings = project.sheets;
  const list: SheetInfo[] = [];
  const makers = new Map<string, () => Body>();
  const areas = houseAreas(ctx);
  const add = (id: string, number: string, title: string, group: SheetGroup, make: () => Body): void => {
    list.push({ id, number, title, group });
    makers.set(id, make);
  };
  const colour = settings.style === 'colour';
  const units = project.settings.units;
  const { k } = grade(settings.size);
  const t = Math.min(1.2, Math.max(0.85, k));
  const views = sectionViews(ctx);
  const marks = openingMarks(ctx);
  const furniture = settings.furniture ?? true;
  const plants = settings.plants ?? colour;
  const { geoms } = ctx;
  const area = drawArea(settings.size);

  const boxes = geoms.map((g) => floorBox(ctx, g));
  const plate = [Math.max(...boxes.map((b) => b.maxX - b.minX)), Math.max(...boxes.map((b) => b.maxY - b.minY))] as const;

  const planOptions = (mm: number, o: Partial<PlanOptions>): PlanOptions => ({
    rooms: colour ? 'finish' : 'none', walls: colour || settings.solid ? 'solid' : 'hatch', furniture: true, ceiling: false, dimensions: true, labels: true, services: false, columns: true, beams: false, footings: false, roof: false, site: false, below: false, units, mm, text: t, ...o,
  });
  const keep = (g: LevelGeom, parts: Drawn[], items: (i: Item) => boolean): Drawn[] => parts.filter((d) => {
    const e = d.id ? project.entities[d.id] : undefined;
    if (e?.kind === 'slab') return !GROUND_USES.has(e.use);
    if (e?.kind === 'railing') return e.use === 'railing';
    if (e?.kind === 'section') return false;
    if (e?.kind === 'item') return onFloor(ctx, g, e) && items(e);
    return true;
  });
  const cutMarks = (g: LevelGeom, mm: number): Prim[] => {
    const b = floorBox(ctx, g);
    return views.flatMap((v) => sectionMark(v, b, mm, t));
  };
  const openingTexts = (g: LevelGeom, mm: number): Prim[] => [...g.walls.values()].flatMap((w) => w.openings.flatMap((o): Prim[] => {
    const mark = marks.of.get(o.id);
    if (!mark || o.type === 'void') return [];
    // On the side a door does not swing to, and outside of windows.
    const outside = w.wall.role === 'exterior' ? outwards(g, w.wall.a, w.dir, o.t, w.half) : o.flipSide ? -1 : 1;
    let at = mad(mad(w.wall.a, w.dir, o.t), w.normal, outside * (w.half + 2.1 * mm * t));
    for (const v of views) {
      // The circle at the end of a section line would sit right on top of it.
      const d = norm(sub(v.b, v.a));
      const off = dot(sub(at, v.a), perp(d));
      const need = 4.4 * mm * t;
      if (w.wall.role === 'exterior' && Math.abs(dot(w.dir, d)) < 0.1 && Math.abs(off) < need) at = mad(at, perp(d), (off < 0 ? -need : need) - off);
    }
    const up = Math.abs(w.dir.y) > 0.7;
    return [{ k: 'text', at, text: mark, size: 1.5 * t, bold: true, align: 'center', base: 'middle', angle: up ? Math.PI / 2 : 0, halo: true, pen: { layer: 'mark', weight: 0.15, color: colour ? 'accent' : 'ink' } }];
  }));
  const planView = (g: LevelGeom, title: string, dims: 'full' | 'overall', make: (mm: number) => Prim[]): View => {
    const b = floorBox(ctx, g);
    // Room for the section marks lies between the house and the first chain.
    const near = (dims === 'full' ? 28 : 10) * t;
    const far = (dims === 'full' ? 14 : 6) * t;
    return {
      title,
      // All floors share one scale, so that they can be laid over each other.
      guess: (mm) => [plate[0] / mm + near + far, plate[1] / mm + near + far],
      draw: (mm) => {
        const prims = make(mm);
        prims.push(...(dims === 'full'
          ? [...autoDimensions(g, units, mm, { sides: ['south', 'west'], clear: b, text: t, gap: 9.5 }), ...autoDimensions(g, units, mm, { sides: ['north', 'east'], tiers: ['openings'], clear: b, text: t, gap: 9.5 })]
          : autoDimensions(g, units, mm, { sides: ['south', 'west'], tiers: ['overall'], clear: b, text: t })));
        return { prims, box: { minX: b.minX - near * mm, minY: b.minY - near * mm, maxX: b.maxX + far * mm, maxY: b.maxY + far * mm } };
      },
    };
  };

  add('cover', 'G-00', 'Cover', 'General', () => ({ free: (a) => cover(set, a, t), keys: () => [{ title: 'About these drawings', lines: [{ text: 'Made for planning and for talking to your builder. An architect and a structural engineer have to check them before work starts.' }] }] }));

  add('site', 'A-01', 'Site plan', 'General', () => ({ north: true, views: [siteView(ctx, areas, colour, t)], keys: () => [areaKey(areas, project)] }));

  geoms.forEach((g, i) => add(`plan-${g.level.id}`, `A-1${i + 1}`, `${g.level.name} plan`, 'Plans', () => ({
    north: true,
    keys: () => [{ title: 'Doors and windows', lines: levelKinds(marks.kinds, g).map((q) => ({ tag: q.mark, text: `${openingStyle(q.sample.style).name}, ${formatLength(q.sample.width, units, { bare: true })} × ${formatLength(q.sample.height, units, { bare: true })}` })) }],
    views: [planView(g, `${g.level.name} plan`, 'full', (mm) => [
      ...overhead(ctx, i),
      ...keep(g, drawPlan(project, g.level.id, planOptions(mm, {})), (e) => colour || ['Bathroom', 'Kitchen'].includes(itemDef(e.type)?.group ?? '')).flatMap((d) => d.prims), ...openingTexts(g, mm), ...cutMarks(g, mm),
    ])],
  })));

  if (ctx.byKind.item.length) geoms.forEach((g, i) => {
    if (!ctx.byKind.item.some((e) => e.levelId === g.level.id && !e.hidden)) return;
    add(`furniture-${g.level.id}`, `A-2${i + 1}`, `${g.level.name} furniture`, 'Plans', () => ({
      north: true, views: [planView(g, `${g.level.name} furniture plan`, 'overall', (mm) => keep(g, drawPlan(project, g.level.id, planOptions(mm, { walls: 'solid', dimensions: false })), () => true).flatMap((d) => d.prims))],
    }));
  });

  geoms.forEach((g, i) => add(`ceiling-${g.level.id}`, `A-3${i + 1}`, `${g.level.name} ceiling and lights`, 'Plans', () => ({
    north: true, keys: () => [lampKey(ctx, g)],
    views: [planView(g, `${g.level.name} ceiling plan`, 'overall', (mm) => [
      ...keep(g, drawPlan(project, g.level.id, planOptions(mm, { rooms: 'none', furniture: true, ceiling: true, services: true, labels: false, dimensions: false })), (e) => overheadItem(e)).filter((d) => d.what !== 'stair' && d.what !== 'void').flatMap((d) => d.prims),
      ...ceilings(g, mm, t, units),
    ])],
  })));

  if (ctx.byKind.roof.some((r) => !r.hidden)) add('roof', 'A-41', 'Roof plan', 'Plans', () => ({ north: true, views: [roofView(ctx, colour, t)] }));

  const top = heightMarks(ctx);
  const high = top[top.length - 1]!.y;
  const eaves = Math.max(0.3, ...ctx.byKind.roof.filter((r) => !r.hidden).map((r) => r.overhang));
  const across = (ahead: Vec2): number => (Math.abs(ahead.x) > 0.5 ? areas.depth : areas.width) + eaves * 2;
  const faces = elevationViews(project).map((v): View & { tags: () => Finish[] } => {
    let finishes: Finish[] = [];
    return {
      title: v.name, note: `Faces ${v.compass}`, tags: () => finishes,
      guess: (mm) => [across(v.ahead) / mm + 45 * t + (plants ? 4.8 / mm : 0), (high + 0.4) / mm + 8 * t],
      draw: (mm) => {
        const d = drawElevation(built, v, { units, mm, text: t, colour, shadows: colour, patterns: true, heights: true, finishes: true, plants, boundary: false, marks });
        finishes = d.finishes;
        return d;
      },
    };
  });
  const groups = split(faces, area, scalesOf(project), 2);
  groups.forEach((g, i) => add(`elevations-${i + 1}`, `A-5${i + 1}`, groups.length === 1 ? 'Elevations' : g.length === 2 ? `${g[0]!.title.replace(' elevation', '')} and ${g[1]!.title.replace(/^./, (c) => c.toLowerCase()).replace(/ elevation$/, '')} elevations` : g[0]!.title, 'Elevations', () => ({
    views: g, keys: () => g.filter((f) => f.tags().length).map((f) => ({ title: g.length > 1 ? `Finishes, ${f.title.toLowerCase().replace(' elevation', '')}` : 'Finishes', lines: f.tags().map((q) => ({ tag: String(q.number), text: q.name })) })),
  })));

  const cuts = views.map((v): View => ({
    title: v.name, note: v.line ? undefined : 'As marked on the plans',
    guess: (mm) => [across(v.ahead) / mm + 55 * t + 1.6 / mm, (high + 1.6) / mm + 10 * t],
    draw: (mm) => drawSection(built, v, { units, mm, text: t, colour, cut: colour || settings.solid ? 'solid' : 'hatch', furniture, heights: true, rooms: true }),
  }));
  split(cuts, area, scalesOf(project), 1).forEach((g, i, all) => add(`sections-${i + 1}`, `A-6${i + 1}`, all.length === 1 && g.length > 1 ? 'Sections' : g.map((v) => v.title).join(', '), 'Sections', () => ({ views: g, keys: () => (colour ? [] : [cutKey()]) })));

  let room = 0;
  for (const g of geoms) for (const r of g.rooms) {
    if (!r.room || r.room.hidden || !WALL_ROOMS.includes(r.room.roomType) || r.area < 1.5 || room >= 9) continue;
    const rm = r.room;
    add(`walls-${rm.id}`, `A-7${++room}`, `${fullName(ctx, g, r)} walls`, 'Rooms', () => ({ views: wallsOf(built, g, r, colour, furniture, t, units), keys: () => [finishKey(project, r)] }));
  }

  if (marks.kinds.length) {
    add('openings', 'A-81', 'Doors and windows', 'Schedules', () => ({ free: (a) => openingSheet(built, marks.kinds, a, t) }));
  }
  if (geoms.some((g) => g.rooms.some((r) => r.room))) add('rooms', 'A-82', 'Rooms and finishes', 'Schedules', () => ({ free: (a) => roomSheet(set, a, t) }));
  if (ctx.byKind.item.length) {
    const rows = furnitureRows(ctx);
    const per = Math.max(20, Math.floor((area.maxY - area.minY - 16) / (4.4 * t)) - 1) * (area.maxX - area.minX > 300 * t ? 2 : 1);
    for (let i = 0; i * per < rows.length; i++) add(`items-${i + 1}`, `A-8${3 + i}`, rows.length > per ? `Furniture and fittings ${i + 1}` : 'Furniture and fittings', 'Schedules', () => ({ free: (a) => furnitureSheet(rows.slice(i * per, (i + 1) * per), a, t, per) }));
  }
  const set: SheetSet = { built, project, settings, list, makers, areas };
  return set;
}

/** Area for drawings, left of the title strip, mm. */
function drawArea(size: SheetSettings['size']): Box2 {
  const { w, h } = PAPER[size];
  const { strip, edge } = grade(size);
  return { minX: edge + 4, minY: edge + 4, maxX: w - edge - strip - 4, maxY: h - edge - 4 };
}

/** Puts views on as few sheets as possible without making them too small. */
function split<T extends View>(views: readonly T[], area: Box2, scales: readonly number[], per: number): T[][] {
  const best = (list: readonly T[]): number => scales.find((n) => fit(list.map((v) => v.guess(n / 1000)), area, 4)) ?? Infinity;
  if (!views.length) return [];
  const all = best(views);
  const parts: T[][] = [];
  for (let i = 0; i < views.length; i += per) parts.push(views.slice(i, i + per) as T[]);
  const apart = Math.max(...parts.map(best));
  return all <= 100 || all <= apart ? [views as T[]] : parts;
}

interface Grid {
  cols: number[];
  rows: number[];
}

const GAP = 8;

/** Finds rows and columns in which boxes of these sizes fit the area. */
function fit(sizes: readonly [number, number][], area: Box2, most: number): Grid | null {
  let best: Grid | null = null;
  let waste = Infinity;
  for (let n = 1; n <= Math.min(most, sizes.length); n++) {
    const cols = Array.from({ length: n }, (_, c) => Math.max(...sizes.filter((_s, i) => i % n === c).map((s) => s[0])));
    const rows = Array.from({ length: Math.ceil(sizes.length / n) }, (_, r) => Math.max(...sizes.filter((_s, i) => Math.floor(i / n) === r).map((s) => s[1])) + TITLE_HIGH);
    const w = cols.reduce((a, b) => a + b, 0) + GAP * (cols.length - 1);
    const h = rows.reduce((a, b) => a + b, 0) + GAP * 0.5 * (rows.length - 1);
    const [W, H] = [area.maxX - area.minX, area.maxY - area.minY];
    if (w > W || h > H) continue;
    const left = Math.abs(w / W - h / H);
    if (left < waste) [waste, best] = [left, { cols, rows }];
  }
  return best;
}

/** Draws one sheet with frame, title block and everything on it. */
export function drawSheet(set: SheetSet, id: string): Sheet {
  const info = set.list.find((s) => s.id === id)!;
  const { project, settings } = set;
  const { w, h } = PAPER[settings.size];
  const { k } = grade(settings.size);
  const t = Math.min(1.2, Math.max(0.85, k));
  const body = set.makers.get(id)!();
  const area = drawArea(settings.size);
  const parts: Placed[] = [];
  let scale = '';
  if (body.views?.length) {
    const views = body.views;
    const fixed = settings.scales?.[id];
    const list = fixed ? [fixed] : scalesOf(project);
    let n = list.find((q) => fit(views.map((v) => v.guess(q / 1000)), area, body.columns ?? 4)) ?? list[list.length - 1]!;
    let done: { prims: Prim[]; box: Box2 }[] = [];
    let grid: Grid | null = null;
    for (;;) {
      done = views.map((v) => v.draw(n / 1000));
      const sizes = done.map((d): [number, number] => [((d.box.maxX - d.box.minX) * 1000) / n, ((d.box.maxY - d.box.minY) * 1000) / n]);
      grid = fit(sizes, area, body.columns ?? 4);
      const next = scalesOf(project).find((q) => q > n);
      if (grid || fixed || !next) {
        grid ??= { cols: [Math.max(...sizes.map((s) => s[0]))], rows: sizes.map((s) => s[1] + TITLE_HIGH) };
        break;
      }
      n = next;
    }
    scale = scaleText(n, project);
    const mm = n / 1000;
    const { cols, rows } = grid;
    const gx = (area.maxX - area.minX - cols.reduce((a, b) => a + b, 0)) / (cols.length + 1);
    const gy = Math.max(0, area.maxY - area.minY - rows.reduce((a, b) => a + b, 0)) / (rows.length + 1);
    done.forEach((d, i) => {
      const c = i % cols.length;
      const r = Math.floor(i / cols.length);
      const x = area.minX + gx * (c + 1) + cols.slice(0, c).reduce((a, b) => a + b, 0);
      const foot = area.maxY - gy * (r + 1) - rows.slice(0, r + 1).reduce((a, b) => a + b, 0);
      const wide = (d.box.maxX - d.box.minX) / mm;
      const left = x + (cols[c]! - wide) / 2;
      parts.push({ prims: d.prims, mm, at: { x: left - d.box.minX / mm, y: foot + TITLE_HIGH - d.box.minY / mm } });
      parts.push({ prims: viewTitle(i + 1, views[i]!, scale, n, project, t), mm: 1, at: { x: left + Math.min(8, wide * 0.05), y: foot + 1 } });
    });
  }
  if (body.free) {
    const f = body.free(area);
    parts.push(...f.parts);
    scale = f.scale ?? '';
  }
  const notes: Key[] = [...(body.keys?.() ?? [])];
  parts.push({ prims: frame(set, info, scale, notes.filter((q) => q.lines.length), body.north ?? false), mm: 1, at: { x: 0, y: 0 } });
  return { ...info, w, h, scale, parts };
}

function viewTitle(n: number, v: View, scale: string, ratio: number, p: Project, t: number): Prim[] {
  const r = 3.2 * t;
  const name = textWidth(v.title, 2.4 * t, true);
  const sub = [scale, v.note].filter(Boolean).join('  ·  ');
  const wide = Math.max(name, textWidth(sub, 1.7 * t)) + r * 2 + 6;
  const out: Prim[] = [
    { k: 'arc', c: { x: r, y: r + 0.6 }, r, from: 0, to: Math.PI * 2, pen: { ...INK, weight: 0.35 } },
    text(r, r + 0.6, String(n), 2.4 * t, { align: 'center', base: 'middle', bold: true }),
    text(r * 2 + 2, r + 1.4, v.title, 2.4 * t, { bold: true }),
    line(r * 2, r + 0.6, wide, r + 0.6, 0.35),
    text(r * 2 + 2, r - 0.6, sub, 1.7 * t, { base: 'top', pen: { ...INK, color: 'soft' } }),
  ];
  // Bar to measure from, in case the sheet is printed at another size.
  const unit = p.settings.units === 'imperial' ? 0.3048 : 1;
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => (s * unit * 1000) / ratio > 9) ?? 50;
  const s = (step * unit * 1000) / ratio;
  const x = wide + 8;
  for (let i = 0; i < 4; i++) out.push({ k: 'path', closed: true, pts: [{ x: x + i * s, y: r }, { x: x + (i + 1) * s, y: r }, { x: x + (i + 1) * s, y: r + 1.2 }, { x: x + i * s, y: r + 1.2 }], pen: { ...INK, weight: 0.13 }, fill: { color: i % 2 ? 'paper' : 'ink' } });
  for (let i = 0; i <= 4; i += 2) out.push(text(x + i * s, r + 1.9, `${Number((i * step).toFixed(1))}${i === 4 ? (p.settings.units === 'imperial' ? ' ft' : ' m') : ''}`, 1.4 * t, { align: 'center', pen: { ...INK, color: 'soft' } }));
  return out;
}

const dateText = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : `${d.getDate()} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]} ${d.getFullYear()}`;
};

/** Frame of the sheet and the strip on its right: keys and notes above, the title block below. */
function frame(set: SheetSet, info: SheetInfo, scale: string, keys: Key[], north: boolean): Prim[] {
  const { project: p, settings: s } = set;
  const { w, h } = PAPER[s.size];
  const { k, strip, edge } = grade(s.size);
  const x0 = w - edge - strip;
  const x1 = w - edge;
  const [y0, y1] = [edge, h - edge];
  const pad = 3 * k;
  const inner = strip - pad * 2;
  const out: Prim[] = [{ k: 'path', closed: true, pts: [{ x: edge, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: edge, y: y1 }], pen: { ...INK, weight: 0.7 } }, line(x0, y0, x0, y1, 0.35)];
  const soft: Pen = { ...INK, color: 'soft' };
  // From the bottom up: number, small facts, title, project.
  let y = y0;
  const cellH = 15 * k;
  out.push(text(x0 + pad, y + cellH - 2 * k, 'Sheet', 1.4 * k, { base: 'top', pen: soft }), text(x0 + pad, y + 2.6 * k, info.number, 6.4 * k, { bold: true }));
  out.push(text(x1 - pad, y + cellH - 2 * k, 'Revision', 1.4 * k, { base: 'top', pen: soft, align: 'right' }), text(x1 - pad, y + 2.6 * k, s.revision || 'R0', 3.2 * k, { bold: true, align: 'right' }));
  y += cellH;
  out.push(line(x0, y, x1, y, 0.35));
  const facts: [string, string][] = [['Scale', scale || '–'], ['Date', dateText(p.meta.modifiedAt)], ['Drawn by', p.meta.designer || '–'], ['Paper', PAPER[s.size].label.split(',')[0]!]];
  if (p.meta.number) facts.push(['Project no.', p.meta.number]);
  const rowH = 7.4 * k;
  const rows = Math.ceil(facts.length / 2);
  facts.forEach(([a, b], i) => {
    const cx = x0 + (i % 2) * (strip / 2);
    const cy = y + (rows - 1 - Math.floor(i / 2)) * rowH;
    out.push(text(cx + pad, cy + rowH - 1.4 * k, a, 1.3 * k, { base: 'top', pen: soft }), text(cx + pad, cy + 1.3 * k, shrink(b, 1.9 * k, strip / 2 - pad * 1.5), Math.min(1.9 * k, 1.9 * k)));
    if (i % 2 === 0) out.push(line(x0, cy + rowH, x1, cy + rowH, 0.13));
  });
  out.push(line(x0 + strip / 2, y, x0 + strip / 2, y + rows * rowH, 0.13));
  y += rows * rowH;
  out.push(line(x0, y, x1, y, 0.35));
  const block = (label: string, value: string, size: number, bold: boolean): void => {
    if (!value) return;
    const lines = wrapText(value, size, inner, bold).slice(0, 4);
    const high = lines.length * size * 1.75 + 4.8 * k;
    lines.forEach((l, i) => out.push(text(x0 + pad, y + high - 3.9 * k - (i + 1) * size * 1.75 + size * 0.6, l, size, { bold })));
    out.push(text(x0 + pad, y + high - 1.5 * k, label, 1.3 * k, { base: 'top', pen: soft }));
    y += high;
    out.push(line(x0, y, x1, y, 0.13));
  };
  block('Drawing', info.title, 2.8 * k, true);
  block('Client', p.meta.client, 1.9 * k, false);
  block('Address', p.meta.address || p.settings.place.name, 1.9 * k, false);
  block('Project', p.name, 3.2 * k, true);
  out.push(line(x0, y, x1, y, 0.35));
  if (north) {
    const r = 7 * k;
    const c = { x: x0 + strip / 2, y: y + r + 5 * k };
    const n = fromAngle(Math.PI / 2 - rad(p.settings.north));
    const e = perp(n);
    out.push({ k: 'arc', c, r, from: 0, to: Math.PI * 2, pen: INK });
    out.push({ k: 'path', closed: true, pts: [mad(c, n, r), mad(mad(c, n, -r * 0.55), e, r * 0.42), mad(c, n, -r * 0.25)], pen: INK, fill: { color: 'ink' } });
    out.push({ k: 'path', closed: true, pts: [mad(c, n, r), mad(mad(c, n, -r * 0.55), e, -r * 0.42), mad(c, n, -r * 0.25)], pen: INK, fill: { color: 'paper' } });
    out.push({ ...text(0, 0, 'N', 2 * k, { bold: true, align: 'center', base: 'middle' }), at: mad(c, n, r + 2.2 * k) } as Prim);
    y += r * 2 + 11 * k;
    out.push(line(x0, y, x1, y, 0.13));
  }
  // Keys and notes hang from the top as far as they fit.
  let top = y1 - 2 * k;
  const size = 1.65 * k;
  const step = size * 1.75;
  const general: Key = { title: 'Notes', lines: [
    ...(s.notes ? s.notes.split('\n').filter(Boolean).map((q) => ({ text: q })) : []),
    { text: p.settings.units === 'imperial' ? 'Sizes are in feet and inches.' : 'Sizes are in metres.' }, { text: 'Heights count from the ground, ±0.000.' }, { text: 'Check all sizes on site before work starts.' },
  ] };
  for (const key of [...keys, general]) {
    if (top - step * 3 < y) break;
    top -= 2 * k;
    out.push(text(x0 + pad, top, key.title, 1.9 * k, { bold: true, base: 'top' }));
    top -= 1.9 * k + 2 * k;
    for (const l of key.lines) {
      const tag = l.tag ? Math.max(5.5 * k, textWidth(l.tag, size, true) + 2 * k) : 0;
      const lines = wrapText(l.text, size, inner - tag);
      if (top - lines.length * step < y + 1) {
        out.push(text(x0 + pad, top, '…', size, { base: 'top' }));
        top = y;
        break;
      }
      if (l.tag) out.push(text(x0 + pad, top, l.tag, size, { bold: true, base: 'top' }));
      lines.forEach((q, i) => out.push(text(x0 + pad + tag, top - i * step, q, size, { base: 'top' })));
      top -= lines.length * step + 0.5 * k;
    }
    top -= 2.4 * k;
  }
  return out;
}

const shrink = (s: string, size: number, width: number): string => {
  let q = s;
  while (q.length > 2 && textWidth(q, size) > width) q = `${q.slice(0, -2).trimEnd()}…`;
  return q;
};

/** Extent of a floor with its balconies and porches. */
function floorBox(ctx: HouseContext, g: LevelGeom): Box2 {
  const pts = g.footprint.flatMap((r) => r.outer);
  for (const s of ctx.byKind.slab) if (!s.hidden && s.levelId === g.level.id && !GROUND_USES.has(s.use) && s.use !== 'canopy') pts.push(...s.polygon);
  for (const c of ctx.byKind.column) if (!c.hidden && c.levelId === g.level.id) pts.push(c.position);
  return pts.length ? bounds(pts) : planBox(ctx.project, g.level.id);
}

/** Whether a piece stands in the house or on one of its terraces, and not in the garden. */
function onFloor(ctx: HouseContext, g: LevelGeom, i: Item): boolean {
  if (g.footprint.some((r) => pointInRegion(i.position, r))) return true;
  return ctx.byKind.slab.some((s) => !s.hidden && s.levelId === g.level.id && !GROUND_USES.has(s.use) && s.use !== 'canopy' && pointInRegion(i.position, region(s.polygon, s.holes)));
}

/** Side of a wall on which the outside lies: 1 along its normal, -1 against it. */
function outwards(g: LevelGeom, a: Vec2, dir: Vec2, t: number, half: number): 1 | -1 {
  const c = mad(mad(a, dir, t), perp(dir), half + 0.25);
  return g.footprint.some((r) => pointInRegion(c, r)) ? -1 : 1;
}

const levelKinds = (kinds: readonly OpeningKind[], g: LevelGeom): OpeningKind[] => {
  const here = new Set([...g.walls.values()].flatMap((w) => w.openings.map((o) => o.id)));
  return kinds.filter((k) => k.sample.type !== 'void' && k.ids.some((id) => here.has(id)));
};

/** Name of a room, with the bedroom it belongs to or its floor when several have the same. */
function fullName(ctx: HouseContext, g: LevelGeom, r: RoomGeom): string {
  const { name } = r.room!;
  const same = ctx.geoms.flatMap((q) => q.rooms.filter((x) => x.room && !x.room.hidden && x.room.name === name).map((x) => ({ q, x })));
  if (same.length < 2) return name;
  const beside = (q: LevelGeom, x: RoomGeom): string => {
    for (const w of q.walls.values()) for (const o of w.openings) {
      if (o.type === 'window') continue;
      const c = mad(w.wall.a, w.dir, o.t);
      const [p, s] = [1, -1].map((k) => q.rooms.find((y) => pointInRegion(mad(c, w.normal, k * (w.half + 0.15)), y.region)));
      const other = p === x ? s : s === x ? p : undefined;
      if (other?.room && isBedroom(other.room.roomType)) return other.room.name;
    }
    return q.level.name;
  };
  const mine = beside(g, r);
  const twins = same.filter(({ q, x }) => beside(q, x) === mine);
  return `${name}, ${mine.replace(/^./, (c) => (/ /.test(mine) && !/\d/.test(mine) ? c.toLowerCase() : c))}${twins.length > 1 ? ` ${twins.findIndex(({ x }) => x === r) + 1}` : ''}`;
}

/** What hangs from the ceiling or lights the wall. */
const overheadItem = (i: Item): boolean => {
  const def = itemDef(i.type);
  return def?.mount === 'ceiling' || (def?.mount === 'wall' && def.group === 'Lighting');
};

/** Edge of the floor above where it stands out over this one, dashed as usual for things over one's head. */
function overhead(ctx: HouseContext, i: number): Prim[] {
  const above = ctx.geoms[i + 1];
  if (!above) return [];
  const here = ctx.geoms[i]!.footprint;
  const slabs = ctx.byKind.slab.filter((s) => !s.hidden && s.levelId === above.level.id && s.use === 'balcony').map((s) => region(s.polygon, s.holes));
  return subtract([...above.footprint, ...slabs], here).filter((r) => ringArea(r.outer) > 0.5).map((r) => ({ k: 'path', pts: r.outer, closed: true, pen: { layer: 'ceiling', weight: 0.18, color: 'soft', dash: [2.4, 1.2] } }));
}

/** Ends of a section line with its letter, just outside of the plan. */
function sectionMark(v: SectionView, b: Box2, mm: number, t: number): Prim[] {
  const d = norm(sub(v.b, v.a));
  const pen: Pen = { layer: 'section', weight: 0.5, color: 'accent' };
  const out: Prim[] = [];
  const reach = (from: Vec2, dir: Vec2): number => {
    const tx = Math.abs(dir.x) < 1e-6 ? Infinity : ((dir.x > 0 ? b.maxX : b.minX) - from.x) / dir.x;
    const ty = Math.abs(dir.y) < 1e-6 ? Infinity : ((dir.y > 0 ? b.maxY : b.minY) - from.y) / dir.y;
    return Math.max(0, Math.min(tx, ty));
  };
  const c = { x: (v.a.x + v.b.x) / 2, y: (v.a.y + v.b.y) / 2 };
  for (const k of [-1, 1]) {
    const dir = mul(d, k);
    const e = v.line ? (k < 0 ? v.a : v.b) : mad(c, dir, reach(c, dir) + 1.2 * mm);
    const m = mad(e, dir, 2.9 * mm * t);
    const r = 2.5 * mm * t;
    out.push({ k: 'line', a: mad(e, dir, -4 * mm * t), b: e, pen });
    // The arrow ends at the circle instead of running under it, since CAD drawings have no paper to cover it with.
    const rim = Array.from({ length: 9 }, (_, i) => { const a = ((i - 4) / 4) * 0.92; return mad(mad(m, v.ahead, Math.cos(a) * r), d, Math.sin(a) * r); });
    out.push({ k: 'arc', c: m, r, from: 0, to: Math.PI * 2, pen: { ...pen, weight: 0.25 }, fill: { color: 'paper' } });
    out.push({ k: 'path', closed: true, pts: [mad(m, v.ahead, r * 1.7), ...rim], pen: { ...pen, weight: 0.18 }, fill: { color: 'accent' } });
    out.push({ k: 'text', at: m, text: v.label, size: 2 * t, bold: true, align: 'center', base: 'middle', pen });
  }
  return out;
}

/** Plot with the house as one shape, its distances to the boundary and everything around it. */
function siteView(ctx: HouseContext, areas: HouseAreas, colour: boolean, t: number): View {
  const { project } = ctx;
  const { site, settings } = project;
  const g = ctx.geoms[0]!;
  const b = bounds(site.boundary);
  const out = roadDirection(site.roadSide);
  const road = site.roadWidth + 2.2;
  const box: Box2 = { minX: b.minX + Math.min(0, out.x * road), minY: b.minY + Math.min(0, out.y * road), maxX: b.maxX + Math.max(0, out.x * road), maxY: b.maxY + Math.max(0, out.y * road) };
  const pad = 14 * t;
  return {
    title: 'Site plan',
    guess: (mm) => [(box.maxX - box.minX) / mm + pad * 2, (box.maxY - box.minY) / mm + pad * 2],
    draw: (mm) => {
      const o: PlanOptions = { rooms: colour ? 'finish' : 'none', walls: 'solid', furniture: true, ceiling: false, dimensions: false, labels: false, services: false, columns: false, beams: false, footings: false, roof: false, site: true, below: false, units: settings.units, mm, text: t };
      const prims = drawPlan(project, g.level.id, o).filter((d) => {
        const e = d.id ? project.entities[d.id] : undefined;
        if (d.what === 'site' || d.what === 'slab') return true;
        if (e?.kind === 'railing') return true;
        return e?.kind === 'item' && !g.footprint.some((r) => pointInRegion(e.position, r)) && itemDef(e.type)?.mount !== 'wall';
      }).flatMap((d) => d.prims);
      const wide: Fill = colour ? { color: '#efece6' } : { color: 'paper', hatch: 'diagonal', spacing: 2.4 };
      const foot = g.footprint;
      for (const r of foot) prims.push({ k: 'path', pts: r.outer, holes: r.holes, closed: true, fill: { color: 'paper' } }, { k: 'path', pts: r.outer, holes: r.holes, closed: true, pen: { layer: 'wall', weight: 0.6 }, fill: wide });
      for (const r of ctx.byKind.roof) if (!r.hidden) prims.push({ k: 'path', closed: true, pts: roofShape(r, roofBase(ctx, r)).outline, pen: { layer: 'roof', weight: 0.2, color: 'soft', dash: [3, 1.2] } });
      const m = houseMiddle(ctx);
      const size = 2.6 * t;
      const lines = [project.name, `${ctx.levels.length} ${ctx.levels.length === 1 ? 'floor' : 'floors'}, ${formatArea(areas.builtUp, settings.units, 0)}`, `Ground floor ${heightText(ctx.levels[0]!.elevation, settings.units)}`];
      lines.forEach((l, i) => prims.push({ k: 'text', at: { x: m.x, y: m.y + (1 - i) * 4.4 * t * mm }, text: l, size: i ? size * 0.75 : size, bold: !i, align: 'center', base: 'middle', halo: true, pen: { layer: 'text', weight: 0.2 } }));
      // Sizes of the plot along its edges, and how far the house stands from them.
      const ring = site.boundary;
      const turn = ringArea(ring) > 0 && signed(ring) > 0 ? -1 : 1;
      ring.forEach((p, i) => {
        const q = ring[(i + 1) % ring.length]!;
        if (dist(p, q) > 1) prims.push(...dimension(p, q, turn * 6 * mm * t, settings.units, mm, { size: 2 * t }));
      });
      const h = bounds(foot.flatMap((r) => r.outer));
      const free: [Vec2, Vec2][] = [
        [{ x: b.minX, y: h.minY + (h.maxY - h.minY) * 0.3 }, { x: h.minX, y: h.minY + (h.maxY - h.minY) * 0.3 }], [{ x: h.maxX, y: h.minY + (h.maxY - h.minY) * 0.3 }, { x: b.maxX, y: h.minY + (h.maxY - h.minY) * 0.3 }],
        [{ x: h.minX + (h.maxX - h.minX) * 0.3, y: b.minY }, { x: h.minX + (h.maxX - h.minX) * 0.3, y: h.minY }], [{ x: h.minX + (h.maxX - h.minX) * 0.3, y: h.maxY }, { x: h.minX + (h.maxX - h.minX) * 0.3, y: b.maxY }],
      ];
      for (const [p, q] of free) if (dist(p, q) > 0.3) prims.push(...dimension(p, q, 0, settings.units, mm, { size: 1.9 * t, feet: false }));
      return { prims, box: { minX: box.minX - pad * mm, minY: box.minY - pad * mm, maxX: box.maxX + pad * mm, maxY: box.maxY + pad * mm } };
    },
  };
}

const signed = (r: readonly Vec2[]): number => r.reduce((s, p, i) => s + p.x * r[(i + 1) % r.length]!.y - r[(i + 1) % r.length]!.x * p.y, 0);

/** Dropped borders, heights and finishes of the ceilings. */
function ceilings(g: LevelGeom, mm: number, t: number, units: Project['settings']['units']): Prim[] {
  const out: Prim[] = [];
  const NAME: Record<string, string> = { plain: 'Flat ceiling', tray: 'Tray ceiling', cove: 'Cove with strip light', coffer: 'Coffered ceiling', beams: 'Ceiling with beams', slats: 'Slatted ceiling', open: 'Open to the slab' };
  for (const r of g.rooms) {
    if (!r.room || r.room.open) continue;
    const c = r.room.ceilingDesign;
    if (c && c.style !== 'plain' && c.style !== 'open' && c.border > 0.05) for (const q of offsetRegions([r.region], -c.border)) out.push({ k: 'path', pts: q.outer, holes: q.holes, closed: true, pen: { layer: 'ceiling', weight: 0.2, color: 'soft', dash: c.style === 'cove' ? [2.4, 1] : undefined } });
    const lines = [r.room.name, NAME[c?.style ?? 'plain']!, `Clear height ${formatLength(g.clearHeight, units)}${c && c.drop > 0.01 && c.style !== 'plain' && c.style !== 'open' ? `, border ${formatLength(g.clearHeight - c.drop, units)}` : ''}`];
    const b = bounds(r.region.outer);
    const wide = (b.maxX - b.minX) / mm;
    const k = Math.min(1, (wide * 0.9) / Math.max(...lines.map((l, i) => textWidth(l, (i ? 1.5 : 1.9) * t, !i))));
    if (k < 0.55) {
      if ((wide * 0.92) / textWidth(lines[0]!, 1.9 * t, true) > 0.6) out.push({ k: 'text', at: r.center, text: lines[0]!, size: Math.min(1, (wide * 0.92) / textWidth(lines[0]!, 1.9 * t, true)) * 1.9 * t, bold: true, align: 'center', base: 'middle', halo: true, pen: { layer: 'label', weight: 0.2 } });
      continue;
    }
    // Lamps hang in the middle of most rooms, so the text goes a little below it.
    const step = 2.9 * mm * t * k;
    const y = Math.max(r.center.y - Math.min((b.maxY - b.minY) * 0.22, 9 * mm * t), Math.min(r.center.y + step, b.minY + step * (lines.length - 0.2)));
    lines.forEach((l, i) => out.push({ k: 'text', at: { x: r.center.x, y: y - i * step }, text: l, size: (i ? 1.5 : 1.9) * t * k, bold: !i, align: 'center', base: 'middle', halo: true, pen: { layer: 'label', weight: 0.18, color: i ? 'soft' : 'ink' } }));
  }
  return out;
}

function lampKey(ctx: HouseContext, g: LevelGeom): Key {
  const count = new Map<string, number>();
  for (const i of ctx.byKind.item) {
    const def = itemDef(i.type);
    if (i.hidden || i.levelId !== g.level.id || !def || (def.mount !== 'ceiling' && !(def.mount === 'wall' && def.group === 'Lighting'))) continue;
    const name = i.name ?? def.name;
    count.set(name, (count.get(name) ?? 0) + 1);
  }
  return { title: 'Lamps and fans', lines: [...count].sort((a, b) => b[1] - a[1]).map(([name, n]) => ({ tag: `${n} ×`, text: name })) };
}

/** All roofs from above, with ridges, valleys and the way the water runs. */
function roofView(ctx: HouseContext, colour: boolean, t: number): View {
  const { project } = ctx;
  const units = project.settings.units;
  const roofs = ctx.byKind.roof.filter((r) => !r.hidden).map((r) => ({ r, shape: roofShape(r, roofBase(ctx, r)) })).sort((a, b) => a.shape.base - b.shape.base);
  const lower = ctx.geoms.flatMap((g) => [...g.footprint, ...ctx.byKind.slab.filter((s) => !s.hidden && s.levelId === g.level.id && (s.use === 'balcony' || s.use === 'porch')).map((s) => region(s.polygon, s.holes))]);
  const all = [...roofs.flatMap((q) => q.shape.outline), ...lower.flatMap((r) => r.outer)];
  const b = bounds(all);
  const pad = 14 * t;
  return {
    title: 'Roof plan',
    guess: (mm) => [(b.maxX - b.minX) / mm + pad * 2, (b.maxY - b.minY) / mm + pad * 2],
    draw: (mm) => {
      // Floors and terraces further down show beside the roofs.
      const prims: Prim[] = lower
        .flatMap((r): Prim[] => [{ k: 'path', pts: r.outer, holes: r.holes, closed: true, pen: { layer: 'wall', weight: 0.2, color: 'soft' }, fill: { color: colour ? '#f4f2ed' : 'paper' } }]);
      for (const { r, shape } of roofs) {
        const ref = resolveRef(project, r.material);
        const m = material(ref, project);
        prims.push({ k: 'path', pts: shape.outline, closed: true, fill: { color: 'paper' } }, { k: 'path', pts: shape.outline, closed: true, pen: { layer: 'roof', weight: 0.5 }, fill: colour ? { color: mixHex(m.color, '#ffffff', 0.55) } : undefined });
        prims.push({ k: 'path', pts: shape.polygon, closed: true, pen: { layer: 'wall', weight: 0.18, color: 'soft', dash: [2.4, 1.2] } });
        if (r.style === 'flat' || r.pitch < 0.5) {
          for (const q of offsetRegions([region(shape.outline)], -Math.min(0.15, 0.04 + (r.parapet ?? 0) * 0.25))) prims.push({ k: 'path', pts: q.outer, closed: true, pen: { layer: 'roof', weight: 0.25 } });
          const { point, radius } = innerPoint(region(shape.outline));
          const words = [`Flat roof ${heightText(shape.base, units)}`, m.name];
          const reach = Math.min(1.6, radius * 0.7);
          if (radius > 7 * mm * t) for (const k of [-1, 1]) prims.push(...slopeArrow(mad(point, { x: 0, y: 1 }, k * (6 * mm * t + reach / 2)), { x: 0, y: k }, reach, 'Fall 1:100', mm, t));
          if (radius > 3 * mm * t) prims.push(...label(point, words, mm, t));
        } else {
          for (const l of roofLines(shape.planes, shape.outline)) {
            if (l.kind === 'eave' || l.kind === 'rake') continue;
            prims.push({ k: 'line', a: { x: l.a.x, y: l.a.y }, b: { x: l.b.x, y: l.b.y }, pen: { layer: 'roof', weight: 0.35, dash: l.kind === 'valley' ? [3, 1] : undefined } });
          }
          for (const p of shape.planes) {
            const pts = p.points.map((q) => ({ x: q.x, y: q.y }));
            if (ringArea(pts) < 2) continue;
            const pb = bounds(pts);
            const c = pts.reduce((s, q) => ({ x: s.x + q.x / pts.length, y: s.y + q.y / pts.length }), { x: 0, y: 0 });
            const reach = Math.min(1.5, Math.min(pb.maxX - pb.minX, pb.maxY - pb.minY) * 0.35);
            prims.push(...slopeArrow(c, mul(p.up, -1), reach, `${r.pitch}°`, mm, t));
          }
          const c = bounds(shape.outline);
          prims.push(...label({ x: (c.minX + c.maxX) / 2, y: c.minY + 4.5 * mm * t }, [`${m.name}, ridge ${heightText(Math.max(...shape.planes.flatMap((p) => p.points.map((q) => q.h))) + r.thickness, units)}`], mm, t));
        }
      }
      const top = ctx.geoms[ctx.geoms.length - 1];
      if (top) prims.push(...drawPlan(project, top.level.id, { rooms: colour ? 'finish' : 'none', walls: 'solid', furniture: true, ceiling: false, dimensions: false, labels: false, services: false, columns: false, beams: false, footings: false, roof: true, site: false, below: false, units, mm, text: t })
        .filter((d) => { const e = d.id ? project.entities[d.id] : undefined; return e?.kind === 'item' && e.z > top.level.height - 0.1; }).flatMap((d) => d.prims));
      prims.push(...dimension({ x: b.minX, y: b.minY }, { x: b.maxX, y: b.minY }, -6 * mm * t, units, mm, { size: 1.9 * t }), ...dimension({ x: b.minX, y: b.minY }, { x: b.minX, y: b.maxY }, 6 * mm * t, units, mm, { size: 1.9 * t }));
      return { prims, box: { minX: b.minX - pad * mm, minY: b.minY - pad * mm, maxX: b.maxX + pad * 0.4 * mm, maxY: b.maxY + pad * 0.4 * mm } };
    },
  };
}

function slopeArrow(c: Vec2, d: Vec2, reach: number, words: string, mm: number, t: number): Prim[] {
  const pen: Pen = { layer: 'roof', weight: 0.2, color: 'soft' };
  const [a, b] = [mad(c, d, -reach / 2), mad(c, d, reach / 2)];
  const n = perp(d);
  const s = 1.6 * mm * t;
  const angle = Math.atan2(d.y, d.x);
  const flat = angle > Math.PI / 2 + 1e-6 || angle <= -Math.PI / 2 + 1e-6 ? angle + Math.PI : angle;
  return [
    { k: 'line', a, b, pen }, { k: 'path', closed: true, pts: [b, mad(mad(b, d, -s * 1.5), n, s * 0.5), mad(mad(b, d, -s * 1.5), n, -s * 0.5)], pen, fill: { color: 'soft' } },
    { k: 'text', at: mad(mid(a, b), { x: -Math.sin(flat), y: Math.cos(flat) }, 0.8 * mm * t), text: words, size: 1.6 * t, angle: flat, align: 'center', base: 'bottom', halo: true, pen: { ...pen, color: 'ink' } },
  ];
}

const label = (c: Vec2, lines: string[], mm: number, t: number): Prim[] => lines.map((l, i): Prim => ({ k: 'text', at: { x: c.x, y: c.y + ((lines.length - 1) / 2 - i) * 3.2 * mm * t }, text: l, size: (i ? 1.6 : 2) * t, bold: !i, align: 'center', base: 'middle', halo: true, pen: { layer: 'label', weight: 0.2, color: i ? 'soft' : 'ink' } }));

function wallsOf(built: Built, g: LevelGeom, r: RoomGeom, colour: boolean, furniture: boolean, t: number, units: Project['settings']['units']): View[] {
  return wallViews(built.ctx.project, r).map((v) => {
    const d = perp(v.ahead);
    const us = r.region.outer.map((p) => p.x * d.x + p.y * d.y);
    const wide = Math.max(...us) - Math.min(...us);
    return {
      title: v.name, note: `Faces ${v.compass}`, guess: (mm) => [wide / mm + 9 * t, g.clearHeight / mm + 7 * t],
      draw: (mm) => drawWall(built, r, g.level.id, v, { units, mm, text: t, colour, furniture, heights: true }),
    };
  });
}

const nameOf = (p: Project, ref: MaterialRef | undefined): string => (ref ? material(resolveRef(p, ref), p).name : '');

function finishKey(p: Project, r: RoomGeom): Key {
  const m = r.room!;
  const lines: Key['lines'] = [{ tag: 'Floor', text: nameOf(p, m.floor) }, { tag: 'Walls', text: nameOf(p, m.wall) }];
  if (m.accent && m.accentWalls?.length) lines.push({ tag: 'Accent', text: nameOf(p, m.accent) });
  if (m.dado && m.dado > 0.05) lines.push({ tag: 'Tiles', text: `${nameOf(p, m.dadoMaterial ?? 'tile-white')} up to ${formatLength(m.dado, p.settings.units)}` });
  lines.push({ tag: 'Ceiling', text: nameOf(p, m.ceiling) });
  return { title: 'Finishes', lines };
}

const cutKey = (): Key => ({ title: 'Cut materials', lines: [{ tag: '/ / /', text: 'Brick masonry' }, { tag: '∴ ∴', text: 'Concrete' }, { tag: 'oo', text: 'Filling and stone' }] });

function areaKey(a: HouseAreas, p: Project): Key {
  const u = p.settings.units;
  return { title: 'Areas', lines: [
    { text: `Plot ${formatArea(a.plot, u)}` }, { text: `Built-up area ${formatArea(a.builtUp, u)}` }, { text: `Carpet area ${formatArea(a.carpet, u)}` }, { text: `Ground coverage ${Math.round(a.coverage * 100)} %` }, { text: `Floor area ratio ${a.far.toFixed(2)}` },
    { text: `Setback at the front ${formatLength(p.site.setbacks.front, u)}` }, { text: `Setback at the rear ${formatLength(p.site.setbacks.rear, u)}` }, { text: `Setbacks at the sides ${formatLength(p.site.setbacks.left, u, { bare: true })} and ${formatLength(p.site.setbacks.right, u)}` },
  ] };
}

/** Title page: name, the front of the house, the main figures and the list of sheets. */
function cover(set: SheetSet, a: Box2, t: number): { parts: Placed[]; scale?: string } {
  const { project, built, areas } = set;
  const { ctx } = built;
  const units = project.settings.units;
  const [W, H] = [a.maxX - a.minX, a.maxY - a.minY];
  const prims: Prim[] = [];
  let big = 9 * t;
  while (big > 4 && textWidth(project.name, big, true) > W * 0.95) big *= 0.92;
  prims.push(text(a.minX + 4, a.maxY - 6 * t, project.name, big, { bold: true, base: 'top' }));
  const beds = ctx.byKind.room.filter((r) => !r.hidden && isBedroom(r.roomType)).length;
  const baths = ctx.byKind.room.filter((r) => !r.hidden && (r.roomType === 'bath' || r.roomType === 'powder')).length;
  const facts = [beds ? `${beds} ${beds === 1 ? 'bedroom' : 'bedrooms'}` : '', baths ? `${baths} ${baths === 1 ? 'bathroom' : 'bathrooms'}` : '', `${ctx.levels.length} ${ctx.levels.length === 1 ? 'floor' : 'floors'}`, `${formatArea(areas.builtUp, units, 0)} built-up`].filter(Boolean).join('  ·  ');
  prims.push(text(a.minX + 4, a.maxY - 10 * t - big, facts, 2.8 * t, { base: 'top', pen: { ...INK, color: 'soft' } }));
  const top = a.maxY - 18 * t - big;
  const low = a.minY + Math.min(H * 0.4, 96 * t);
  const parts: Placed[] = [];
  const front = elevationViews(project)[0]!;
  const room: Box2 = { minX: a.minX + 2, maxX: a.maxX - 2, minY: low + 6, maxY: top };
  let mm = 0.05;
  const marks = heightMarks(ctx);
  const high = marks[marks.length - 1]!.y;
  const wide = (Math.abs(front.ahead.x) > 0.5 ? areas.depth : areas.width) + 7;
  mm = Math.max(wide / (room.maxX - room.minX), (high + 0.8) / (room.maxY - room.minY));
  const d = drawElevation(built, front, { units, mm, colour: set.settings.style !== 'blueprint', shadows: true, patterns: true, heights: false, finishes: false, plants: true, boundary: false, marks: null });
  const cx = (d.box.minX + d.box.maxX) / 2;
  parts.push({ prims: d.prims, mm, at: { x: (room.minX + room.maxX) / 2 - cx / mm, y: room.minY + 3 - d.box.minY / mm } });
  // List of sheets on the left, figures on the right.
  const shown = set.list.filter((s) => !set.settings.excluded.includes(s.id));
  const half = W * 0.56;
  const size = 1.75 * t;
  let row = size * 2.3;
  const free = low - a.minY - 3;
  const cols = shown.length * row > free - row ? 2 : 1;
  const per = Math.ceil(shown.length / cols);
  row = Math.min(row, free / (per + 1));
  for (let c = 0; c < cols; c++) {
    const list = shown.slice(c * per, (c + 1) * per);
    if (list.length) prims.push(...table({ x: a.minX + 4 + c * (half / cols + 2), y: low }, half / cols - 2, [{ title: 'Sheet' }, { title: 'Drawing', grow: 1 }], list.map((s) => [s.number, s.title]), { size: Math.min(size, row / 1.9), row }).prims);
  }
  const col: Column[] = [{ title: 'Areas', grow: 1 }, { title: 'Built-up', align: 'right' }, { title: 'Carpet', align: 'right' }];
  const rows = areas.floors.map((f) => [f.name, formatArea(f.builtUp, units), formatArea(f.carpet, units)]);
  if (rows.length > 1) rows.push(['Whole house', formatArea(areas.builtUp, units), formatArea(areas.carpet, units)]);
  const x = a.minX + 4 + half + 8;
  const w = a.maxX - 4 - x;
  const areaTable = table({ x, y: low }, w, col, rows, { size, row: size * 2.3 });
  prims.push(...areaTable.prims);
  const more: string[][] = [['Plot', formatArea(areas.plot, units)], ['Ground coverage', `${Math.round(areas.coverage * 100)} %`], ['Floor area ratio', areas.far.toFixed(2)], ['Height', formatLength(high, units)], ['Place', project.settings.place.name]];
  const left = low - areaTable.height - 5 - a.minY;
  prims.push(...table({ x, y: low - areaTable.height - 5 }, w, [{ title: 'Project', grow: 1 }, { title: '', align: 'right' }], more.slice(0, Math.max(0, Math.floor(left / (size * 2.3)) - 1)), { size, row: size * 2.3 }).prims);
  parts.push({ prims, mm: 1, at: { x: 0, y: 0 } });
  return { parts };
}

/** One small drawing per kind of door and window, with its size and finish. */
function openingSheet(built: Built, kinds: readonly OpeningKind[], a: Box2, t: number): { parts: Placed[]; scale?: string } {
  const { project } = built.ctx;
  const units = project.settings.units;
  const list = kinds.filter((k) => k.sample.type !== 'void');
  const parts: Placed[] = [];
  const prims: Prim[] = [];
  const W = a.maxX - a.minX;
  const facts = 17 * t;
  const top = (o: OpeningKind['sample']): number => o.height + (o.type === 'window' ? o.sill : 0) + 0.1;
  /** Cards one after the other in rows, each as wide as it needs. */
  const lay = (mm: number): { x: number; y: number; w: number }[] | null => {
    const out: { x: number; y: number; w: number }[] = [];
    let y = a.maxY;
    for (let i = 0; i < list.length;) {
      const row: number[] = [];
      let sum = 0;
      let high = 0;
      while (i + row.length < list.length) {
        const o = list[i + row.length]!.sample;
        const w = Math.max(38 * t, o.width / mm + 18 * t);
        if (row.length && sum + w > W) break;
        row.push(w);
        sum += w;
        high = Math.max(high, top(o) / mm);
      }
      y -= high + facts + 7;
      // Short rows keep their width; full ones are spread to the edge.
      const spare = i + row.length < list.length ? (W - sum) / row.length : Math.min(6, (W - sum) / row.length);
      let x = a.minX;
      for (const w of row) {
        out.push({ x, y, w: w + spare });
        x += w + spare;
      }
      i += row.length;
    }
    return y >= a.minY - 1 && out.every((c) => c.x + c.w <= a.maxX + 1) ? out : null;
  };
  const n = scalesOf(project).find((q) => q >= 20 && lay(q / 1000)) ?? 200;
  const mm = n / 1000;
  const cards = lay(mm) ?? [];
  cards.forEach(({ x, y, w: cw }, i) => {
    const k = list[i]!;
    const o = k.sample;
    const c = x + cw / 2 + 2 * t;
    const foot = y + facts + 4;
    parts.push({ prims: drawOpening(built, o, mm, t, units), mm, at: { x: c, y: foot } });
    const st = openingStyle(o.style);
    const m = openingMaterials(o);
    const lines = [
      `${formatLength(o.width, units)} × ${formatLength(o.height, units)}${o.type === 'window' ? `, sill at ${formatLength(o.sill, units)}` : ''}`,
      `${o.type === 'door' && !st.glazed ? 'Leaf' : 'Frame'}: ${nameOf(project, o.type === 'door' && !st.glazed ? m.panel : m.frame)}`,
      `${k.ids.length} ${k.ids.length === 1 ? 'piece' : 'pieces'}${o.grille ? ', with safety grille' : ''}`,
    ];
    const lx = x + 4;
    prims.push({ k: 'text', at: { x: lx, y: y + facts - 2.6 * t }, text: k.mark, size: 2.6 * t, bold: true, base: 'bottom', pen: INK });
    prims.push(text(lx + textWidth(k.mark, 2.6 * t, true) + 2.4 * t, y + facts - 2.6 * t, shrink(st.name, 1.9 * t, cw - 10 - textWidth(k.mark, 2.6 * t, true)), 1.9 * t));
    lines.forEach((l, j) => prims.push(text(lx, y + facts - 4 * t - (j + 1) * 3.1 * t, shrink(l, 1.6 * t, cw - 7), 1.6 * t, { pen: { ...INK, color: 'soft' } })));
    prims.push(line(x + 3, foot, x + cw - 3, foot, 0.3), line(x + 3, y + 1.2, x + cw - 3, y + 1.2, 0.13, 'faint'));
  });
  parts.push({ prims, mm: 1, at: { x: 0, y: 0 } });
  return { parts, scale: scaleText(n, project) };
}

/** Every room with its size and finishes, floor by floor. */
function roomSheet(set: SheetSet, a: Box2, t: number): { parts: Placed[] } {
  const { project, built } = set;
  const units = project.settings.units;
  const rows: string[][] = [];
  built.ctx.geoms.forEach((g, i) => {
    const f = set.areas.floors[i]!;
    rows.push([`#${g.level.name}`, '', formatArea(f.rooms, units), '', '', '', '', '']);
    [...g.rooms].filter((r) => r.room && !r.room.hidden).sort((p, q) => q.area - p.area).forEach((r, j) => {
      const m = r.room!;
      const b = bounds(r.region.outer);
      rows.push([
        `${i + 1}${String(j + 1).padStart(2, '0')}`, m.name, formatArea(r.area, units), `${formatLength(cm(b.maxX - b.minX), units, { bare: true })} × ${formatLength(cm(b.maxY - b.minY), units, { bare: true })}`, m.open ? 'Open' : formatLength(g.clearHeight, units), nameOf(project, m.floor),
        `${nameOf(project, m.wall)}${m.dado && m.dado > 0.05 ? `; ${nameOf(project, m.dadoMaterial ?? 'tile-white')} to ${formatLength(m.dado, units)}` : ''}${m.accent && m.accentWalls?.length ? `; accent ${nameOf(project, m.accent)}` : ''}`, m.open === 'sky' ? 'Open to the sky' : nameOf(project, m.ceiling),
      ]);
    });
  });
  const row = Math.min(4.6 * t, (a.maxY - a.minY - 12) / (rows.length + 1));
  const { prims } = table({ x: a.minX + 3, y: a.maxY - 11 * t }, a.maxX - a.minX - 6, [{ title: 'No.' }, { title: 'Room' }, { title: 'Area', align: 'right' }, { title: 'Size' }, { title: 'Height' }, { title: 'Floor', grow: 1 }, { title: 'Walls', grow: 1.7 }, { title: 'Ceiling', grow: 0.8 }], rows, { size: Math.min(1.75 * t, row / 2), row });
  prims.push(text(a.minX + 3, a.maxY - 3 * t, 'Rooms and finishes', 3 * t, { bold: true, base: 'top' }));
  return { parts: [{ prims, mm: 1, at: { x: 0, y: 0 } }] };
}

/** To the centimetre, which is as fine as furniture and rooms get measured. */
const cm = (m: number): number => Math.round(m * 100) / 100;

/** Every kind of piece with its size and the rooms it stands in. A kind that comes in many sizes takes one row only. */
function furnitureRows(ctx: HouseContext): string[][] {
  const { project } = ctx;
  const units = project.settings.units;
  const list = new Map<string, { group: string; name: string; size: string; rooms: Map<string, number>; n: number }>();
  const sizes = new Map<string, Set<string>>();
  const sizeOf = (i: Item): string => i.size.map((s) => formatLength(Math.max(0.01, cm(s)), units, { bare: true })).join(' × ');
  for (const i of ctx.byKind.item) if (!i.hidden) sizes.set(i.name ?? i.type, (sizes.get(i.name ?? i.type) ?? new Set()).add(sizeOf(i)));
  for (const i of ctx.byKind.item) {
    const def = itemDef(i.type);
    if (i.hidden || !def || def.group === 'Plants' || def.group === 'Vehicles') continue;
    const g = ctx.geoms.find((q) => q.level.id === i.levelId);
    const where = g && i.z > g.level.height - 0.1 ? 'Roof' : g?.rooms.find((r) => pointInRegion(i.position, r.region))?.room?.name ?? 'Outside';
    const kinds = sizes.get(i.name ?? i.type)!.size;
    const size = kinds > 4 ? `${kinds} sizes` : sizeOf(i);
    const name = i.name ?? def.name;
    const key = `${def.group}|${name}|${size}`;
    const e = list.get(key) ?? { group: def.group, name, size, rooms: new Map(), n: 0 };
    e.n++;
    e.rooms.set(where, (e.rooms.get(where) ?? 0) + 1);
    list.set(key, e);
  }
  const rows: string[][] = [];
  let last = '';
  for (const e of [...list.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name))) {
    if (e.group !== last) rows.push([`#${(last = e.group)}`, '', '', '']);
    rows.push([e.name, String(e.n), e.size, [...e.rooms].map(([r, n]) => (n > 1 ? `${r} (${n})` : r)).join(', ')]);
  }
  return rows;
}

function furnitureSheet(rows: string[][], a: Box2, t: number, per: number): { parts: Placed[] } {
  const cols = a.maxX - a.minX > 300 * t ? 2 : 1;
  const each = per / cols;
  const w = (a.maxX - a.minX - 6 - (cols - 1) * 8) / cols;
  const prims: Prim[] = [text(a.minX + 3, a.maxY - 3 * t, 'Furniture and fittings', 3 * t, { bold: true, base: 'top' })];
  for (let c = 0; c < cols; c++) {
    const part = rows.slice(c * each, (c + 1) * each);
    if (part.length) prims.push(...table({ x: a.minX + 3 + c * (w + 8), y: a.maxY - 11 * t }, w, [{ title: 'Piece', grow: 0.6 }, { title: 'Pieces', align: 'right' }, { title: 'Width × depth × height' }, { title: 'Where', grow: 1 }], part, { size: 1.65 * t, row: 4.4 * t }).prims);
  }
  return { parts: [{ prims, mm: 1, at: { x: 0, y: 0 } }] };
}

/** Everything of a sheet in paper millimetres, for looking up its extent. */
export const sheetBounds = (s: Sheet): Box2 => s.parts.reduce((b, p) => {
  const q = primBounds(p.prims);
  return { minX: Math.min(b.minX, p.at.x + q.minX / p.mm), minY: Math.min(b.minY, p.at.y + q.minY / p.mm), maxX: Math.max(b.maxX, p.at.x + q.maxX / p.mm), maxY: Math.max(b.maxY, p.at.y + q.maxY / p.mm) };
}, { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity });
