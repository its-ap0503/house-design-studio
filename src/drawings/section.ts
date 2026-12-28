import type { HouseContext } from '@/build/house';
import { roadDirection } from '@/build/site';
import type { RoomGeom } from '@/geometry/level';
import { type Box2, bounds, region, rectRing, subtract } from '@/geometry/polygon';
import { dist, dot, fromAngle, mad, mul, norm, perp, rad, sub } from '@/geometry/vec';
import type { Id, Project, RoomType, SectionLine, Vec2 } from '@/model/types';
import { formatLength } from '@/model/units';
import { CUT_HATCH, type CutKind, type CutLine, crossRegion, cutHouse, sliceMeshes } from './cut';
import { dimension } from './dims';
import { type Built, type Upright, compassOf, houseMiddle } from './elevation';
import { extent, gather } from './gather';
import { type ViewFrame, lookAt, rightOf } from './hidden';
import type { Prim } from './prims';
import { textWidth } from './textwidth';
import { type UprightStyle, glassStrokes, groundLine, heightChain, heightMarks, levelMarks, marksBox, surfaceLines, tintPicture } from './upright';

export interface SectionView {
  id: string;
  label: string;
  name: string;
  /** Where the cut runs in plan. */
  a: Vec2;
  b: Vec2;
  /** Plan direction the viewer looks in. */
  ahead: Vec2;
  /** Line drawn by the user, or null for the ones the app chose. */
  line: Id | null;
}

export interface SectionOptions extends UprightStyle {
  colour: boolean;
  /** Dark cut surfaces, or hatched by material. */
  cut: 'solid' | 'hatch';
  furniture: boolean;
  heights: boolean;
  rooms: boolean;
}

const LIVED: ReadonlySet<RoomType> = new Set(['living', 'dining', 'kitchen', 'bedroom', 'master', 'kids', 'guest', 'family', 'study', 'library', 'theatre', 'foyer', 'courtyard', 'stair']);

/** How much a cut shows: rooms and openings count for it, running along inside a wall against it. */
function worth(ctx: HouseContext, cut: CutLine): number {
  let score = 0;
  for (const g of ctx.geoms) {
    for (const r of g.rooms) for (const [a, b] of crossRegion(r.region, cut)) if (b - a > 1) score += (LIVED.has(r.room?.roomType ?? 'other') ? 2 : 0.6) + (r.room?.open ? 1.5 : 0);
    for (const s of g.solid) for (const [a, b] of crossRegion(s, cut)) if (b - a > 0.45) score -= 1.5 * (b - a);
    for (const w of g.walls.values()) for (const o of w.openings) {
      if (o.type === 'void' || Math.abs(dot(w.dir, cut.right)) > 0.5) continue;
      const u = dot(sub(mad(w.wall.a, w.dir, o.t), cut.origin), perp(cut.right));
      if (Math.abs(u) < o.width / 2 - 0.1) score += w.wall.role === 'exterior' ? 1 : 0.3;
    }
  }
  return score;
}

/** The sections of a house: the lines the user drew, or else one along the stairs and one the other way through the living room. */
export function sectionViews(ctx: HouseContext): SectionView[] {
  const { project } = ctx;
  const own = ctx.byKind.section.filter((s) => !s.hidden && dist(s.a, s.b) > 0.3).sort((p, q) => p.label.localeCompare(q.label));
  if (own.length) return own.map((s: SectionLine): SectionView => {
    const d = norm(sub(s.b, s.a));
    return { id: `section-${s.id}`, label: s.label, name: `Section ${s.label}–${s.label}`, a: s.a, b: s.b, ahead: mul(perp(d), s.flip ? 1 : -1), line: s.id };
  });
  const pts = ctx.geoms.flatMap((g) => g.footprint.flatMap((r) => r.outer));
  if (!pts.length) return [];
  const mid = houseMiddle(ctx);
  const road = roadDirection(project.site.roadSide);
  const stair = ctx.byKind.stair.find((s) => !s.hidden);
  const out: SectionView[] = [];
  const add = (through: Vec2, ahead: Vec2): void => {
    const right = rightOf(ahead);
    const us = pts.map((p) => dot(sub(p, through), right));
    const label = 'ABCD'[out.length]!;
    out.push({ id: `section-${label.toLowerCase()}`, label, name: `Section ${label}–${label}`, a: mad(through, right, Math.min(...us) - 1.2), b: mad(through, right, Math.max(...us) + 1.2), ahead, line: null });
  };
  /** Best place for a cut near a point: it moves sideways until it shows most. */
  const settle = (p: Vec2, ahead: Vec2, reach: number): Vec2 => {
    let best = p;
    let top = -Infinity;
    for (let k = -reach; k <= reach + 1e-9; k += 0.15) {
      const q = mad(p, ahead, k);
      const s = worth(ctx, { origin: q, right: rightOf(ahead) }) - Math.abs(k) * 0.35;
      if (s > top) [top, best] = [s, q];
    }
    return best;
  };
  let first = road;
  if (stair) {
    const climb = fromAngle(rad(stair.rotation));
    // Look across the flight that is cut towards the other one.
    const side = mul(perp(climb), stair.turn === 'left' ? 1 : -1);
    first = Math.abs(side.x) > Math.abs(side.y) ? { x: Math.sign(side.x), y: 0 } : { x: 0, y: Math.sign(side.y) };
    add(settle(stair.position, first, Math.max(0, stair.width / 2 - 0.2)), first);
  }
  const rooms = ctx.geoms[0]?.rooms ?? [];
  const main = rooms.find((r) => r.room?.roomType === 'living') ?? rooms.find((r) => r.room?.roomType === 'family') ?? [...rooms].sort((a, b) => b.area - a.area)[0];
  const second = stair ? (Math.abs(first.x) > 0.5 ? mul(road, Math.abs(road.y) > 0.5 ? -1 : 0) : { x: 1, y: 0 }) : mul(road, -1);
  const ahead = Math.hypot(second.x, second.y) > 0.5 ? second : { x: 0, y: 1 };
  add(settle(main?.center ?? mid, ahead, 1.8), ahead);
  if (!stair) {
    const other = perp(ahead);
    add(settle(main?.center ?? mid, other, 1.8), other);
  }
  return out;
}

const WEIGHT = [0, 0.09, 0.14, 0.2, 0.25];

const SOLID: Partial<Record<CutKind, string>> = { glass: '#9db7c4', finish: '#c9c2b6', fill: '#d9d2c6', water: '#a9cbd8', earth: '#cfc4b2' };

export function drawSection({ chunks, ctx }: Built, view: SectionView, o: SectionOptions): Upright {
  const { project } = ctx;
  const { mm } = o;
  const t = o.text ?? 1;
  const { ahead } = view;
  const mid = houseMiddle(ctx);
  // x = 0 is the middle of the house, so that sections line up with elevations.
  const right = rightOf(ahead);
  const origin = mad(view.a, right, dot(sub(mid, view.a), right));
  const cut: CutLine = { origin, right };
  const { pieces } = cutHouse(ctx, cut);
  const frame: ViewFrame = { origin, ahead, near: 0, far: Infinity, step: Math.max(0.004, mm * 0.08), box: { minX: 0, minY: 0, maxX: 0, maxY: 0 } };
  const g = gather(ctx, chunks, { view: 'section', furniture: o.furniture, plants: o.furniture, boundary: false, frame });
  const own = extent(g.solids.filter((s) => !s.outline), origin, ahead);
  for (const p of pieces) for (const q of p.region.outer) {
    own.minX = Math.min(own.minX, q.x);
    own.maxX = Math.max(own.maxX, q.x);
    own.maxY = Math.max(own.maxY, q.y);
  }
  if (!Number.isFinite(own.minX)) return { prims: [], box: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, house: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, finishes: [] };
  const deepest = Math.min(0, ...pieces.flatMap((p) => p.region.outer.map((q) => q.y)));
  const house: Box2 = { minX: own.minX, minY: deepest, maxX: own.maxX, maxY: own.maxY };
  frame.box = { minX: own.minX - 0.4, maxX: own.maxX + 0.4, minY: 0, maxY: own.maxY + 0.3 };
  const v = lookAt(g.solids, frame, pieces.map((p) => p.region));
  const prims: Prim[] = [];
  if (o.colour) prims.push(tintPicture(v, g.solids, g.tones, project, { colour: true, shadows: false, fade: 14 }));
  else prims.push(...surfaceLines(v, g.tones, project, o, { layer: 'pattern', weight: 0.07, color: 'faint' }));
  prims.push(...glassStrokes(v, g.tones, project, o, { layer: 'glass', weight: 0.08, color: o.colour ? 'paper' : 'faint' }));
  for (const s of v.strokes) prims.push({ k: 'path', pts: s.pts, pen: { layer: 'beyond', weight: WEIGHT[s.cls]!, color: s.cls < 3 ? 'faint' : 'soft' } });

  // Ground beside the house, wherever nothing is built at that height.
  const wing = 6 * mm;
  const strip = region(rectRing(frame.box.minX - wing, -0.5, frame.box.maxX + wing, -0.02));
  const above = ctx.slabs[0]?.flatMap((r) => crossRegion(r, cut)) ?? [];
  const covered = [...pieces.filter((p) => p.region.outer.some((q) => q.y < -0.01)).map((p) => p.region), ...above.map(([a, b]) => region(rectRing(a, -1, b, 1)))];
  const free = subtract([strip], covered).map((r) => bounds(r.outer)).filter((b) => b.maxY > -0.03);
  prims.push(...groundLine(free.map((b) => [b.minX, b.maxX] as const), 0, o));

  for (const p of pieces) {
    const poche = p.kind !== 'glass' && p.kind !== 'finish' && p.kind !== 'fill' && p.kind !== 'water' && p.kind !== 'earth';
    const flat = SOLID[p.kind];
    prims.push({ k: 'path', pts: p.region.outer, holes: p.region.holes, closed: true, fill: { color: 'paper' } });
    prims.push({
      k: 'path', pts: p.region.outer, holes: p.region.holes, closed: true, pen: { layer: poche ? 'cut' : 'cut-fine', weight: poche ? 0.5 : 0.15 },
      fill: o.cut === 'solid' && poche ? { color: 'poche' } : { ...CUT_HATCH[p.kind], color: o.colour ? flat : undefined },
    });
  }
  for (const s of sliceMeshes(ctx, chunks, cut)) prims.push({ k: 'path', pts: s.pts, closed: s.closed, pen: { layer: 'cut-fine', weight: 0.25 }, fill: s.closed ? { color: 'paper' } : undefined });

  if (o.rooms) prims.push(...roomNames(ctx, cut, o));
  const box: Box2 = { minX: frame.box.minX - wing, maxX: frame.box.maxX + wing, minY: Math.min(deepest, -3 * mm), maxY: house.maxY };
  if (o.heights) {
    const marks = heightMarks(ctx);
    if (deepest < -0.3) marks.unshift({ name: 'Foundation', y: deepest });
    const left = frame.box.minX;
    prims.push(...heightChain(marks.filter((m) => m.y >= 0).map((m) => m.y), left, o), ...levelMarks(marks, frame.box.maxX, o));
    const m = marksBox(marks, o);
    box.minX = Math.min(box.minX, left - 17 * mm * t);
    box.maxX = Math.max(box.maxX, frame.box.maxX + m.width);
    box.minY = Math.min(box.minY, m.minY);
    box.maxY = Math.max(box.maxY, m.maxY);
  }
  return { prims, box, house, finishes: [] };
}

/** Name and clear height in every room the cut runs through. */
function roomNames(ctx: HouseContext, cut: CutLine, o: UprightStyle): Prim[] {
  const out: Prim[] = [];
  const t = o.text ?? 1;
  ctx.geoms.forEach((g) => {
    for (const r of g.rooms) {
      if (!r.room || r.room.hidden) continue;
      const span = crossRegion(r.region, cut).sort((a, b) => b[1] - b[0] - (a[1] - a[0]))[0];
      if (!span) continue;
      const wide = (span[1] - span[0]) / (o.mm * t);
      const size = Math.min(2, (2 * wide * 0.9) / Math.max(1, textWidth(r.room.name, 2, true)));
      if (size < 1.2) continue;
      const at = { x: (span[0] + span[1]) / 2, y: g.level.elevation + g.clearHeight * 0.62 };
      out.push({ k: 'text', at, text: r.room.name, size: size * t, bold: true, align: 'center', base: 'bottom', halo: true, pen: { layer: 'text', weight: 0.2 } });
      if (!r.room.open && r.room.roomType !== 'stair') {
        const clear = r.room.ceilingDesign && !['plain', 'open'].includes(r.room.ceilingDesign.style) ? g.clearHeight - r.room.ceilingDesign.drop : g.clearHeight;
        const text = [`Clear height ${formatLength(clear, o.units)}`, formatLength(clear, o.units)].find((q) => textWidth(q, 1.4) < wide * 0.94);
        if (text) out.push({ k: 'text', at: { x: at.x, y: at.y - 0.9 * o.mm * t }, text, size: 1.4 * t, align: 'center', base: 'top', halo: true, pen: { layer: 'text', weight: 0.15, color: 'soft' } });
      }
    }
  });
  return out;
}

export interface WallView {
  id: string;
  name: string;
  compass: string;
  ahead: Vec2;
}

/** The four walls of a room, one after the other, starting with the longest. */
export function wallViews(project: Project, room: RoomGeom): WallView[] {
  let long: Vec2 = { x: 1, y: 0 };
  let most = 0;
  for (const f of room.faces) {
    const l = dist(f.p0, f.p1);
    if (l > most) [most, long] = [l, norm(sub(f.p1, f.p0))];
  }
  const first = perp(long);
  return [first, rightOf(first), mul(first, -1), mul(rightOf(first), -1)].map((ahead, i) => ({ id: 'abcd'[i]!, name: `Wall ${'ABCD'[i]}`, compass: compassOf(project, ahead), ahead }));
}

export interface RoomViewOptions extends UprightStyle {
  colour: boolean;
  furniture: boolean;
  heights: boolean;
}

/** One wall of a room as seen from inside it. */
export function drawWall({ chunks, ctx }: Built, room: RoomGeom, levelId: Id, view: Pick<WallView, 'ahead'>, o: RoomViewOptions): Upright {
  const { project } = ctx;
  const { ahead } = view;
  const { mm } = o;
  const t = o.text ?? 1;
  const g = ctx.geoms.find((q) => q.level.id === levelId)!;
  const right = rightOf(ahead);
  const c = room.center;
  const us = room.region.outer.map((p) => dot(sub(p, c), right));
  const ds = room.region.outer.map((p) => dot(sub(p, c), ahead));
  const [u0, u1, d0, d1] = [Math.min(...us), Math.max(...us), Math.min(...ds), Math.max(...ds)];
  // Furniture that stands at the wall belongs to the picture; what stands in the middle of the room would hide it.
  const origin = mad(c, ahead, d1 - Math.min(Math.max(1.5, (d1 - d0) * 0.45), d1 - d0));
  const y0 = g.level.elevation;
  const y1 = y0 + g.clearHeight;
  const frame: ViewFrame = { origin, ahead, near: -0.02, far: d1 + 3, step: Math.max(0.0025, mm * 0.08), box: { minX: u0, maxX: u1, minY: y0, maxY: y1 } };
  const s = gather(ctx, chunks, { view: 'room', furniture: o.furniture, plants: o.furniture, boundary: false, room: { levelId, id: room.id }, frame });
  const v = lookAt(s.solids, frame);
  const prims: Prim[] = [];
  if (o.colour) prims.push(tintPicture(v, s.solids, s.tones, project, { colour: true, shadows: false, fade: 30 }));
  prims.push(...surfaceLines(v, s.tones, project, o, { layer: 'pattern', weight: 0.07, color: 'faint' }), ...glassStrokes(v, s.tones, project, o, { layer: 'glass', weight: 0.09, color: o.colour ? 'paper' : 'faint' }));
  for (const k of v.strokes) if (k.cls < 4 || !k.pts.every((p) => p.x < u0 + 0.01 || p.x > u1 - 0.01 || p.y < y0 + 0.01 || p.y > y1 - 0.01)) prims.push({ k: 'path', pts: k.pts, pen: { layer: 'view', weight: [0, 0.09, 0.18, 0.25, 0.25][k.cls]!, color: k.cls === 1 ? 'soft' : 'ink' } });
  prims.push({ k: 'path', closed: true, pts: rectRing(u0, y0, u1, y1), pen: { layer: 'cut', weight: 0.5 } });
  const box: Box2 = { minX: u0, maxX: u1, minY: y0, maxY: y1 };
  if (o.heights) {
    prims.push(...dimension({ x: u0, y: y0 }, { x: u1, y: y0 }, -5 * mm * t, o.units, mm, { size: 1.7 * t }), ...dimension({ x: u0, y: y0 }, { x: u0, y: y1 }, 5 * mm * t, o.units, mm, { size: 1.7 * t }));
    box.minX -= 9 * mm * t;
    box.minY -= 7 * mm * t;
  }
  return { prims, box, house: { minX: u0, minY: y0, maxX: u1, maxY: y1 }, finishes: [] };
}

/** Rooms whose walls are worth drawing: kitchens, bathrooms and the living room. */
export const WALL_ROOMS: readonly RoomType[] = ['kitchen', 'bath', 'powder', 'living'];
