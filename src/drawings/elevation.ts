import type { HouseContext } from '@/build/house';
import type { Chunk } from '@/build/parts';
import { roadDirection } from '@/build/site';
import { type Box2, bounds } from '@/geometry/polygon';
import { deg, mad, mul, norm360 } from '@/geometry/vec';
import type { Id, Project, Vec2 } from '@/model/types';
import { extent, gather } from './gather';
import { EMPTY, type ViewFrame, lookAt, rightOf } from './hidden';
import type { Marks } from './marks';
import type { Pen, Prim } from './prims';
import { type Finish, type UprightStyle, across, finishTags, glassStrokes, groundLine, heightChain, heightMarks, levelMarks, marksBox, surfaceLines, tintPicture } from './upright';

/** What `HouseBuilder.build` gives back. */
export interface Built {
  chunks: Chunk[];
  ctx: HouseContext;
}

export type FaceId = 'front' | 'rear' | 'left' | 'right';

export interface ElevationView {
  id: FaceId;
  name: string;
  /** Compass side the face looks to. */
  compass: string;
  /** Plan direction the viewer looks in. */
  ahead: Vec2;
}

const POINTS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

/** Compass side a plan direction points to. */
export function compassOf(project: Project, d: Vec2): string {
  const bearing = norm360(deg(Math.atan2(d.x, d.y)) - project.settings.north);
  return POINTS[Math.round(bearing / 45) % 8]!;
}

/** The four sides of the house. The front is the side to the road; left and right are as seen from there. */
export function elevationViews(project: Project): ElevationView[] {
  const out = roadDirection(project.site.roadSide);
  const ahead = mul(out, -1);
  const right = rightOf(ahead);
  const side = (id: FaceId, name: string, a: Vec2): ElevationView => ({ id, name, ahead: a, compass: compassOf(project, mul(a, -1)) });
  return [side('front', 'Front elevation', ahead), side('rear', 'Rear elevation', out), side('left', 'Left side elevation', right), side('right', 'Right side elevation', mul(right, -1))];
}

export interface ElevationOptions extends UprightStyle {
  /** Material colours with light and shadow under the lines. */
  colour: boolean;
  /** Shadows on a drawing without colours. */
  shadows: boolean;
  /** Courses of brick, tiles, boards and stone. */
  patterns: boolean;
  /** Height marks and the chain of floor heights. */
  heights: boolean;
  /** Numbered tags on the finishes. */
  finishes: boolean;
  plants: boolean;
  /** Compound wall, fence and gate. */
  boundary: boolean;
  /** Marks of doors and windows. */
  marks?: Marks | null;
}

/** A finished upright drawing. */
export interface Upright {
  prims: Prim[];
  /** Everything that is drawn, m. */
  box: Box2;
  /** The house itself. */
  house: Box2;
  finishes: Finish[];
}

/** Point in the middle of the house, where every upright drawing has its x = 0. */
export function houseMiddle(ctx: HouseContext): Vec2 {
  const pts = ctx.geoms.flatMap((g) => g.footprint.flatMap((r) => r.outer));
  if (!pts.length) return { x: 0, y: 0 };
  const b = bounds(pts);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}

const WEIGHT = [0, 0.1, 0.2, 0.3, 0.5];
const FINE: Pen = { layer: 'pattern', weight: 0.08, color: 'faint' };

export function drawElevation({ chunks, ctx }: Built, view: Pick<ElevationView, 'ahead'>, o: ElevationOptions): Upright {
  const { project } = ctx;
  const { ahead } = view;
  const { mm } = o;
  const t = o.text ?? 1;
  const origin = houseMiddle(ctx);
  const g = gather(ctx, chunks, { view: 'outside', furniture: true, plants: o.plants, boundary: o.boundary });
  const own = extent(g.solids.filter((s) => !s.outline && !isBoundary(ctx, g.owners[s.owner] ?? null)), origin, ahead);
  if (!Number.isFinite(own.minX)) return { prims: [], box: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, house: { minX: 0, minY: 0, maxX: 1, maxY: 1 }, finishes: [] };
  const house: Box2 = { minX: own.minX, minY: 0, maxX: own.maxX, maxY: own.maxY };
  const beside = o.plants || o.boundary ? 2.4 : 0.4;
  const frame: ViewFrame = { origin, ahead, near: -Infinity, far: Infinity, step: Math.max(0.004, mm * 0.08), box: { minX: own.minX - beside, maxX: own.maxX + beside, minY: 0, maxY: own.maxY + 0.3 } };
  // Leaves are left to the colours, or else a tree is a cloud of lines.
  const v = lookAt(o.colour ? g.solids.map((s) => (s.outline ? { ...s, mute: true } : s)) : g.solids, frame);
  const prims: Prim[] = [];
  if (o.colour || o.shadows) prims.push(tintPicture(v, g.solids, g.tones, project, { colour: o.colour, shadows: true, fade: 60 }));
  if (o.patterns) prims.push(...surfaceLines(v, g.tones, project, o, FINE));
  prims.push(...glassStrokes(v, g.tones, project, o, { layer: 'glass', weight: 0.1, color: o.colour ? 'paper' : 'soft' }));
  for (const s of v.strokes) prims.push({ k: 'path', pts: s.pts, pen: { layer: s.cls === 4 ? 'outline' : 'view', weight: WEIGHT[s.cls]!, color: s.cls === 1 ? 'soft' : 'ink' } });

  if (o.marks) prims.push(...openingTags(ctx, v, g.owners, o.marks, o, origin, ahead));
  const tags = o.finishes ? finishTags(v, g.tones, project, o, (f) => !['item', 'opening'].includes(project.entities[g.owners[v.owner[f]!] ?? '']?.kind ?? '')) : null;
  if (tags) prims.push(...tags.prims);

  const wing = 5 * mm;
  prims.push(...groundLine([[frame.box.minX - wing, frame.box.maxX + wing]], 0, o));
  const box: Box2 = { minX: frame.box.minX - wing, maxX: frame.box.maxX + wing, minY: -3 * mm, maxY: house.maxY };
  if (o.heights) {
    const marks = heightMarks(ctx);
    const left = house.minX - Math.max(beside, 3 * mm);
    prims.push(...heightChain(marks.map((m) => m.y), left, o), ...levelMarks(marks, house.maxX + beside, o));
    box.minX = Math.min(box.minX, left - 17 * mm * t);
    const m = marksBox(marks, o);
    box.maxX = Math.max(box.maxX, house.maxX + beside + m.width);
    box.minY = Math.min(box.minY, m.minY);
    box.maxY = Math.max(box.maxY, m.maxY);
  }
  return { prims, box, house, finishes: tags?.finishes ?? [] };
}

const isBoundary = (ctx: HouseContext, id: Id | null): boolean => {
  const e = id ? ctx.project.entities[id] : undefined;
  return e?.kind === 'railing' && e.use !== 'railing';
};

/** D1, W2 on every door and window that can be seen. */
function openingTags(ctx: HouseContext, v: ReturnType<typeof lookAt>, owners: readonly (Id | null)[], marks: Marks, s: UprightStyle, origin: Vec2, ahead: Vec2): Prim[] {
  const out: Prim[] = [];
  const { box, step } = v.frame;
  const t = s.text ?? 1;
  ctx.geoms.forEach((g) => {
    for (const w of g.walls.values()) for (const e of w.openings) {
      const mark = marks.of.get(e.id);
      if (!mark || e.hidden || Math.abs(w.dir.x * ahead.x + w.dir.y * ahead.y) > 0.3) continue;
      const at = { x: across(mad(w.wall.a, w.dir, e.t), origin, ahead), y: g.level.elevation + e.sill + e.height * (e.type === 'door' ? 0.62 : 0.32) };
      const cell = Math.floor((at.y - box.minY) / step) * v.w + Math.floor((at.x - box.minX) / step);
      const f = v.face[cell] ?? EMPTY;
      if (f < 0 || owners[v.owner[f]!] !== e.id) continue;
      out.push({ k: 'text', at, text: mark, size: 1.6 * t, align: 'center', base: 'middle', halo: true, pen: { layer: 'mark', weight: 0.15 } });
    }
  });
  return out;
}
