import { roofShape } from '@/build/roofs';
import { roadDirection } from '@/build/site';
import { type StairLayout, stairLayout } from '@/build/stairs';
import { GROUND_USES } from '@/build/support';
import { resolveRef } from '@/build/house';
import { mixHex } from '@/catalog/colour';
import { itemDef, itemMaterials, itemSymbol } from '@/catalog/items';
import { material, swatch } from '@/catalog/materials';
import { openingStyle, openingSymbol } from '@/catalog/openings';
import { roomSpec } from '@/catalog/rooms';
import { type LevelGeom, type WallGeom, levelGeom } from '@/geometry/level';
import { type Box2, type Region, bandAround, bounds, ccw, innerPoint, offsetRegions, orientedBounds, orientedRect, pointInRegion, region, samplePath, subtract } from '@/geometry/polygon';
import { roofLines } from '@/geometry/roof';
import { angleOf, lerp2, mad, mid, mul, norm, perp, rad, sub } from '@/geometry/vec';
import type {
  Beam, Column, Dimension, Entity, Footing, Id, Item, Project, Railing, Roof, Room, SectionLine, ServicePoint, Slab, SlabUse, Stair, TextNote, UnitSystem, Vec2,
} from '@/model/types';
import { formatArea, formatLength } from '@/model/units';
import { dimension, readable } from './dims';
import { type Fill, type HatchKind, type Pen, type Prim, transformPrims } from './prims';
import { serviceSymbol } from './services';
import { textWidth } from './textwidth';

export interface PlanOptions {
  /** `finish` shows floor materials, `type` tints rooms by use. */
  rooms: 'finish' | 'type' | 'none';
  /** Solid dark walls, or hatched ones as on working drawings. */
  walls: 'solid' | 'hatch' | 'outline';
  furniture: boolean;
  /** Lamps and fans on the ceiling, dashed. */
  ceiling: boolean;
  dimensions: boolean;
  labels: boolean;
  services: boolean;
  columns: boolean;
  beams: boolean;
  footings: boolean;
  roof: boolean;
  site: boolean;
  /** Faint outline of the floor below. */
  below: boolean;
  units: UnitSystem;
  /** Size of one paper millimetre in model metres: 0.1 at 1:100. */
  mm: number;
  /** Makes names and figures larger than they print, for reading on a screen. */
  text?: number;
}

export interface Drawn {
  /** Entity it stands for, when it stands for one. */
  id: Id | null;
  what: Entity['kind'] | 'site' | 'below' | 'void';
  prims: Prim[];
}

/** Height at which the plan is cut, m above the floor. */
export const CUT = 1.2;

const pen = (layer: string, weight: number, color?: Pen['color'], dash?: number[]): Pen => ({ layer, weight, color, dash });
const THIN = 0.13;

const ringOf = (r: Region, p?: Pen, fill?: Fill): Prim => ({ k: 'path', pts: r.outer, holes: r.holes, closed: true, pen: p, fill });

const HATCH: Record<string, HatchKind> = {
  brick: 'diagonal', laterite: 'diagonal', aac: 'cross', concrete: 'concrete', stone: 'gravel', earth: 'earth', timber: 'insulation', stud: 'insulation',
};

const cutRects = (g: LevelGeom): Region[] =>
  [...g.walls.values()].flatMap((w) => w.openings.filter((o) => o.sill < CUT + 0.05 && o.sill + o.height > CUT - 0.4).map((o) =>
    region(orientedRect(mad(w.wall.a, w.dir, o.t), o.width, w.half * 2 + 0.012, angleOf(w.dir)))));

const wallCache = new WeakMap<LevelGeom, Map<string, Drawn[]>>();

function walls(g: LevelGeom, style: PlanOptions['walls']): Drawn[] {
  let byStyle = wallCache.get(g);
  if (!byStyle) wallCache.set(g, (byStyle = new Map()));
  const hit = byStyle.get(style);
  if (hit) return hit;
  const out: Drawn[] = [];
  const holes = cutRects(g);
  const less = (r: Region[]): Region[] => (holes.length ? subtract(r, holes) : r);
  const edge = pen('wall', style === 'outline' ? 0.25 : 0.5);
  for (const w of g.walls.values()) {
    const { wall } = w;
    if (wall.role === 'divider') {
      out.push({ id: wall.id, what: 'wall', prims: [{ k: 'line', a: wall.a, b: wall.b, pen: pen('wall', 0.18, 'soft', [2, 1.5]) }] });
      continue;
    }
    const low = w.base + w.height < CUT || w.base > CUT;
    const own = less([region(w.outline)]);
    let fill: Fill | undefined;
    if (wall.role === 'glass') fill = { color: 'paper' };
    else if (low) fill = { color: 'paper' };
    else if (style === 'solid') fill = { color: 'poche' };
    else if (style === 'hatch') fill = { color: 'paper', hatch: HATCH[wall.assembly.split('-')[0]!] ?? 'diagonal', spacing: 1.1 };
    else fill = { color: 'paper' };
    const prims: Prim[] = own.map((r) => ringOf(r, wall.role === 'glass' || low ? pen('wall', 0.2) : undefined, fill));
    if (wall.role === 'glass') {
      for (const k of [-0.25, 0.25]) prims.push({ k: 'line', a: mad(wall.a, w.normal, w.half * k * 2), b: mad(wall.b, w.normal, w.half * k * 2), pen: pen('wall', THIN) });
      const n = Math.max(1, Math.round(w.length / 1.4));
      for (let i = 1; i < n; i++) {
        const c = mad(wall.a, w.dir, (w.length * i) / n);
        if (w.openings.some((o) => Math.abs(o.t - (w.length * i) / n) < o.width / 2)) continue;
        prims.push({ k: 'line', a: mad(c, w.normal, w.half), b: mad(c, w.normal, -w.half), pen: pen('wall', 0.3) });
      }
    }
    out.push({ id: wall.id, what: 'wall', prims });
  }
  // One clean outline round everything that is cut.
  const tall = g.groups.filter((q) => q.base + q.height >= CUT && q.base <= CUT).flatMap((q) => less(q.solid));
  out.push({ id: null, what: 'wall', prims: tall.map((r) => ringOf(r, edge)) });
  byStyle.set(style, out);
  return out;
}

function openings(w: WallGeom): Drawn[] {
  return w.openings.map((o) => {
    const at = mad(w.wall.a, w.dir, o.t);
    const st = openingStyle(o.style);
    if (o.sill > CUT + 0.05 && st.type === 'window') {
      // Above the cut: shown dashed inside the solid wall.
      const p = pen('window', 0.18, 'paper', [1.2, 0.8]);
      const t = w.half * 2;
      return { id: o.id, what: 'opening' as const, prims: transformPrims([{ k: 'path', closed: true, pts: orientedRect({ x: 0, y: 0 }, o.width, t * 0.55, 0), pen: p }], at, angleOf(w.dir)) };
    }
    const prims = openingSymbol(o, w.half * 2);
    prims.unshift({ k: 'path', closed: true, pts: orientedRect({ x: 0, y: 0 }, o.width, w.half * 2, 0), fill: { color: 'paper' } });
    return { id: o.id, what: 'opening' as const, prims: transformPrims(prims, at, angleOf(w.dir)) };
  });
}

/** Rooms with nothing under them on this floor. */
export const isVoid = (r: Room | null): boolean => r?.open === 'below';

function roomPart(p: Project, r: LevelGeom['rooms'][number], o: PlanOptions): Prim[] {
  if (!r.room) return o.rooms === 'none' ? [] : [ringOf(r.region, undefined, { color: '#e9e9e6', opacity: 0.6 })];
  if (isVoid(r.room)) {
    const b = orientedBounds(r.region.outer);
    const c = orientedRect(b.center, b.width, b.depth, b.angle);
    const line = pen('void', 0.18, 'soft', [3, 1.5]);
    return [ringOf(r.region, undefined, { color: 'paper' }), { k: 'line', a: c[0]!, b: c[2]!, pen: line }, { k: 'line', a: c[1]!, b: c[3]!, pen: line }];
  }
  if (o.rooms === 'none') return [];
  const ref = resolveRef(p, r.room.floor);
  if (o.rooms === 'type') return [ringOf(r.region, undefined, { color: roomSpec(r.room.roomType).tint })];
  return [ringOf(r.region, undefined, { material: ref, color: swatch(material(ref, p)) })];
}

/** Widest free run through a point along a direction, inside a region. */
function reach(r: Region, c: Vec2, d: Vec2): number {
  let ahead = Infinity;
  let behind = Infinity;
  for (const ring of [r.outer, ...r.holes]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const e = sub(ring[(i + 1) % ring.length]!, a);
    const den = d.x * e.y - d.y * e.x;
    if (Math.abs(den) < 1e-9) continue;
    const q = sub(a, c);
    const u = (q.x * d.y - q.y * d.x) / den;
    if (u < 0 || u > 1) continue;
    const t = (q.x * e.y - q.y * e.x) / den;
    if (t > 0) ahead = Math.min(ahead, t);
    else behind = Math.min(behind, -t);
  }
  return Math.min(ahead, behind) * 2;
}

/** Room size as people say it: the sides of the box around the room, along its walls. */
export function roomSize(r: LevelGeom['rooms'][number]): [number, number] {
  const b = orientedBounds(r.region.outer);
  const flat = Math.abs(Math.cos(b.angle)) > 0.7;
  return flat ? [b.width, b.depth] : [b.depth, b.width];
}

interface Line {
  text: string;
  size: number;
  bold?: boolean;
}

/** Ways to label a room, from everything in full size down to a small name. */
function choices(r: LevelGeom['rooms'][number], o: PlanOptions): { lines: Line[]; k: number }[] {
  const { units } = o;
  const [w, d] = roomSize(r);
  const name: Line = { text: r.room!.name, size: 2.3, bold: true };
  const size: Line = { text: units === 'metric' ? `${w.toFixed(2)} × ${d.toFixed(2)} m` : `${formatLength(w, units)} × ${formatLength(d, units)}`, size: 1.8 };
  const area: Line = { text: formatArea(r.area, units), size: 1.8 };
  const out: { lines: Line[]; k: number }[] = [];
  const sizes = o.dimensions && r.area > 1.6;
  if (sizes && r.area > 5) for (const k of [1, 0.88]) out.push({ lines: [name, size, area], k });
  if (sizes) for (const k of [1, 0.88]) out.push({ lines: [name, size], k });
  if (r.area > 5) for (const k of [1, 0.88]) out.push({ lines: [name, area], k });
  for (const k of [1, 0.88, 0.76, 0.66]) out.push({ lines: [name], k });
  return out;
}

/** Name and size of a room, put where the least furniture stands in the way. */
function label(r: LevelGeom['rooms'][number], o: PlanOptions, busy: readonly Box2[]): Prim[] {
  if (!r.room) return [];
  const { text = 1 } = o;
  const mm = o.mm * text;
  const c = r.center;
  const across = reach(r.region, c, { x: 1, y: 0 });
  const along = reach(r.region, c, { x: 0, y: 1 });
  let pick: { lines: Line[]; k: number; w: number; h: number; turn: boolean } | null = null;
  for (const { lines, k } of choices(r, o)) {
    const w = Math.max(...lines.map((l) => textWidth(l.text, l.size, l.bold))) * k * mm;
    const h = (lines.length * 3.1 - 0.8) * k * mm;
    const tall = lines.length > 1 ? 0.52 : 0.8;
    if (w < across * 0.94 && h < along * tall) pick = { lines, k, w, h, turn: false };
    else if (along > across * 1.25 && w < along * 0.94 && h < across * tall) pick = { lines, k, w, h, turn: true };
    if (pick) break;
  }
  if (!pick) return [];
  const { lines, k, turn } = pick;
  const [bw, bh] = turn ? [pick.h, pick.w] : [pick.w, pick.h];
  const near = busy.filter((b) => b.maxX > c.x - across && b.minX < c.x + across && b.maxY > c.y - along && b.minY < c.y + along);
  let at = c;
  let best = Infinity;
  for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) {
    const p = { x: c.x + (i / 8) * across, y: c.y + (j / 8) * along };
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: p.x + (x! * bw) / 2, y: p.y + (y! * bh) / 2 }));
    if ((i || j) && !corners.every((q) => pointInRegion(q, r.region))) continue;
    let over = 0;
    for (const b of near) over += Math.max(0, Math.min(b.maxX, p.x + bw / 2) - Math.max(b.minX, p.x - bw / 2)) * Math.max(0, Math.min(b.maxY, p.y + bh / 2) - Math.max(b.minY, p.y - bh / 2));
    const score = over / (bw * bh) + (Math.hypot(i, j) / 8) * 0.7;
    if (score < best - 1e-9) {
      best = score;
      at = p;
    }
  }
  const down = turn ? { x: 1, y: 0 } : { x: 0, y: -1 };
  return lines.map((l, i) => ({
    k: 'text', at: mad(at, down, (i - (lines.length - 1) / 2) * 3.1 * k * mm), text: l.text, size: l.size * k * text, bold: l.bold, angle: turn ? Math.PI / 2 : 0, align: 'center', base: 'middle',
    pen: pen('label', 0.18, l.bold ? 'ink' : 'soft'), halo: true,
  }));
}

const SLAB_LOOK: Record<SlabUse, { fill: string; hatch?: HatchKind }> = {
  floor: { fill: '#ececea' }, balcony: { fill: '#e6eadf' }, porch: { fill: '#e6e4de' }, deck: { fill: '#e2d4bd', hatch: 'timber' }, paving: { fill: '#e3e1dc', hatch: 'tile' },
  driveway: { fill: '#dcdcda' }, lawn: { fill: '#dbe8cf', hatch: 'grass' }, bed: { fill: '#cfdcbc', hatch: 'grass' }, gravel: { fill: '#e6e0d3', hatch: 'gravel' },
  pool: { fill: '#c4e3ec', hatch: 'water' }, pond: { fill: '#c9e2df', hatch: 'water' }, canopy: { fill: '#ffffff' },
};

function slab(p: Project, s: Slab, o: PlanOptions): Prim[] {
  const holes = s.holes ?? [];
  const look = SLAB_LOOK[s.use];
  if (s.use === 'canopy') return [{ k: 'path', pts: s.polygon, holes, closed: true, pen: pen('slab', 0.25, 'soft', [3, 1.5]) }];
  const ref = resolveRef(p, s.material);
  const water = s.use === 'pool' || s.use === 'pond';
  const fill: Fill = o.rooms === 'finish' ? (water ? { color: '#9fd3e0', material: 'water' } : { material: ref, color: swatch(material(ref, p)) }) : o.rooms === 'type' ? { color: look.fill, hatch: look.hatch, spacing: 2.4 } : { hatch: look.hatch, spacing: 2.6 };
  const out: Prim[] = [{ k: 'path', pts: s.polygon, holes, closed: true, pen: pen(GROUND_USES.has(s.use) ? 'landscape' : 'slab', water ? 0.35 : 0.25), fill }];
  if (water) for (const r of offsetRegions([region(ccw(s.polygon))], 0.3)) out.push(ringOf(r, pen('landscape', THIN, 'soft')));
  if (s.railing && s.railing !== 'none') {
    const ring = ccw(s.polygon);
    const inner = offsetRegions([region(ring)], -0.06)[0];
    for (let i = 0; i < ring.length; i++) {
      if (s.openEdges?.includes(i)) continue;
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      const n = perp(norm(sub(b, a)));
      out.push({ k: 'line', a, b, pen: pen('railing', 0.25) });
      if (inner) out.push({ k: 'line', a: mad(a, n, 0.06), b: mad(b, n, 0.06), pen: pen('railing', THIN) });
    }
  }
  return out;
}

/** Name of a porch, terrace or pool, in its middle. */
function slabName(s: Slab, o: PlanOptions): Prim[] {
  if (!s.name) return [];
  const { point, radius } = innerPoint(region(ccw(s.polygon), s.holes));
  const text = o.text ?? 1;
  const b = bounds(s.polygon);
  const turn = b.maxY - b.minY > (b.maxX - b.minX) * 1.8;
  const room = Math.max(radius * 2, turn ? b.maxY - b.minY : b.maxX - b.minX) * 0.9;
  const k = Math.min(1, room / (textWidth(s.name, 2) * o.mm * text));
  if (k < 0.55) return [];
  return [{ k: 'text', at: radius * 2 > 1.2 ? point : { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, text: s.name, size: 2 * k * text, angle: turn ? Math.PI / 2 : 0, align: 'center', base: 'middle', pen: pen('label', 0.18, 'soft'), halo: true }];
}

const arrow = (at: Vec2, dir: Vec2, size: number, p: Pen): Prim => {
  const n = perp(dir);
  return { k: 'path', closed: true, pts: [at, mad(mad(at, dir, -size), n, size * 0.32), mad(mad(at, dir, -size), n, -size * 0.32)], pen: p, fill: { color: p.color ?? 'ink' } };
};

/** A stair as seen on the floor it starts from (`up`), or from the floor it arrives at. */
function stair(s: Stair, l: StairLayout, up: boolean, mm: number, text = 1): Prim[] {
  const out: Prim[] = [{ k: 'path', pts: l.footprint, closed: true, fill: { color: 'paper', opacity: 0.85 } }];
  const line = pen('stair', 0.2);
  const cut = up ? CUT + 0.25 : -1;
  for (const st of l.steps) {
    const above = up && st.top > cut && l.rise > CUT + 0.6;
    out.push({ k: 'path', pts: st.ring, closed: true, pen: above ? pen('stair', THIN, 'faint', [1.5, 1]) : line });
  }
  const pts = l.line.map((q) => q.p);
  if (pts.length > 1) {
    const path = up ? pts : [...pts].reverse();
    const soft = pen('stair', 0.18);
    const last = path.at(-1)!;
    const dir = norm(sub(last, path.at(-2)!));
    const first = path[0]!;
    const from = mad(first, norm(sub(path[1]!, first)), up ? s.tread * 0.5 : 0);
    out.push({ k: 'path', pts: [from, ...path.slice(1, -1), mad(last, dir, -0.05)], pen: soft }, arrow(last, dir, 1.9 * mm, soft), { k: 'arc', c: from, r: 0.6 * mm, from: 0, to: Math.PI * 2, pen: soft, fill: { color: 'ink' } });
    const d0 = norm(sub(path[1]!, first));
    out.push({ k: 'text', at: mad(first, d0, up ? -1.6 * mm : 1.8 * mm), text: up ? 'UP' : 'DN', size: 1.7 * text, angle: readable(angleOf(perp(d0))), align: 'center', base: 'middle', pen: pen('stair', 0.18), halo: true });
  }
  if (up && l.rise > CUT + 0.6) {
    // Break line where the stair passes through the cutting plane.
    const at = l.steps.find((q) => q.top > cut);
    if (at) {
      const [a, b] = at.front;
      const d = norm(sub(b, a));
      const n = perp(d);
      const m = mid(a, b);
      const tilt = (q: Vec2, k: number): Vec2 => mad(q, n, k * 0.22);
      const z = 0.07;
      out.push({ k: 'path', pen: pen('stair', 0.25), pts: [tilt(mad(a, d, -0.08), -1), mad(tilt(m, -0.1), d, -z), mad(mad(m, n, 0.16), d, -z * 0.3), mad(mad(m, n, -0.16), d, z * 0.3), mad(tilt(m, 0.1), d, z), tilt(mad(b, d, 0.08), 1)] });
    }
  }
  return out;
}

function railing(r: Railing): Prim[] {
  const closed = Boolean(r.closed);
  const width = r.use === 'hedge' ? 0.55 : r.plinth || r.style === 'solid' ? 0.15 : 0.06;
  const body = bandAround(r.path, width, closed);
  if (r.use === 'hedge') return body.map((q) => ringOf(q, pen('landscape', 0.2), { color: '#b9cfa2', hatch: 'grass', spacing: 1.6 }));
  const out: Prim[] = body.map((q) => ringOf(q, pen('railing', r.use === 'railing' ? 0.2 : 0.3), { color: 'paper' }));
  if (r.use !== 'railing') for (const { point, dir } of samplePath(r.path, 2.4, closed)) {
    out.push({ k: 'path', closed: true, pts: orientedRect(point, 0.2, 0.2, angleOf(dir)), pen: pen('railing', 0.25), fill: { color: 'poche' } });
  }
  return out;
}

function column(c: Column): Prim[] {
  const solid: Fill = { color: c.decorative ? 'paper' : 'poche' };
  const line = pen('column', 0.35);
  if (c.shape === 'round') return [{ k: 'arc', c: c.position, r: c.width / 2, from: 0, to: Math.PI * 2, pen: line, fill: solid }];
  if (c.shape === 'steel') {
    const w = c.width / 2;
    const h = c.depth / 2;
    const f = Math.max(0.008, c.depth * 0.06);
    const t = Math.max(0.006, c.width * 0.035);
    const I: Vec2[] = [[-w, -h], [w, -h], [w, -h + f], [t, -h + f], [t, h - f], [w, h - f], [w, h], [-w, h], [-w, h - f], [-t, h - f], [-t, -h + f], [-w, -h + f]].map(([x, y]) => ({ x: x!, y: y! }));
    return transformPrims([{ k: 'path', closed: true, pts: I, pen: line, fill: solid }], c.position, rad(c.rotation));
  }
  return [{ k: 'path', closed: true, pts: orientedRect(c.position, c.width, c.depth, rad(c.rotation)), pen: line, fill: solid }];
}

function beam(b: Beam): Prim[] {
  const n = perp(norm(sub(b.b, b.a)));
  const p = pen('beam', 0.2, 'soft', [2.4, 1.2]);
  return [1, -1].map((k) => ({ k: 'line', a: mad(b.a, n, (k * b.width) / 2), b: mad(b.b, n, (k * b.width) / 2), pen: p }));
}

function footing(f: Footing): Prim[] {
  const ring = orientedRect(f.position, f.width, f.length, rad(f.rotation));
  if (f.shape === 'pile') return [{ k: 'arc', c: f.position, r: f.width / 2, from: 0, to: Math.PI * 2, pen: pen('footing', 0.3, 'soft', [2, 1]) }];
  return [{ k: 'path', closed: true, pts: ring, pen: pen('footing', 0.3, 'soft', [2.4, 1.2]) }];
}

function roof(p: Project, r: Roof, o: PlanOptions): Prim[] {
  const level = p.levels.find((l) => l.id === r.levelId)!;
  const shape = roofShape(r, level.elevation + (r.base ?? level.height));
  const line = pen('roof', 0.25, 'soft', [4, 1.6]);
  const out: Prim[] = [{ k: 'path', pts: shape.outline, closed: true, pen: line }];
  if (o.roof && r.style !== 'flat') for (const l of roofLines(shape.planes, shape.outline)) {
    if (l.kind === 'eave' || l.kind === 'rake') continue;
    out.push({ k: 'line', a: { x: l.a.x, y: l.a.y }, b: { x: l.b.x, y: l.b.y }, pen: pen('roof', THIN, 'faint', [4, 1.2, 0.6, 1.2]) });
  }
  return out;
}

const itemCache = new WeakMap<Item, { tint: string | null; prims: Prim[] }>();

/** Symbol of a piece. With a tint it is filled with that colour, otherwise it stays white. */
function item(i: Item, tint: string | null): Prim[] {
  const hit = itemCache.get(i);
  if (hit && hit.tint === tint) return hit.prims;
  const def = itemDef(i.type);
  const hung = def?.mount === 'ceiling';
  const plant = def?.group === 'Plants';
  const body: Fill = tint ? { color: tint, opacity: plant ? 0.86 : 1 } : { color: 'paper' };
  const own = itemSymbol(i).map((q): Prim => {
    if (q.k === 'image') return q;
    const base = { ...q.pen, layer: hung ? 'ceiling' : plant ? 'planting' : 'furniture', weight: q.pen?.weight ?? 0.18, ...(hung ? { dash: [1, 0.8], color: 'soft' } : {}) } as Pen;
    if (q.k === 'path') return { ...q, pen: base, fill: q.closed && !hung ? (q.fill ?? body) : q.fill };
    if (q.k === 'arc') return { ...q, pen: base, fill: !hung && Math.abs(q.to - q.from) > 6.2 ? (q.fill ?? body) : q.fill };
    return { ...q, pen: base };
  });
  const prims = transformPrims(own, i.position, rad(i.rotation), i.mirrored);
  itemCache.set(i, { tint, prims });
  return prims;
}

/** Colour a piece shows on a coloured plan: a light tone of its main material. */
export function itemColour(p: Project, i: Item): string {
  const def = itemDef(i.type);
  const m = itemMaterials(i);
  const ref = def?.group === 'Plants' ? (m.leaf ?? m.leaves ?? Object.values(m)[0]) : Object.values(m)[0];
  const c = ref ? swatch(material(resolveRef(p, ref), p)) : '#dddddd';
  return mixHex(c, '#ffffff', def?.group === 'Plants' ? 0.25 : def?.flat ? 0.35 : 0.5);
}

/** Drawing order of pieces: rugs, then low things, then what hangs above. */
export function itemRank(i: Item): number {
  const d = itemDef(i.type);
  if (d?.flat) return 0;
  if (d?.mount === 'ceiling') return 4;
  return i.z > 1.3 ? 3 : i.z > 0.25 ? 2 : 1;
}

function text(t: TextNote, mm: number): Prim[] {
  const out: Prim[] = t.text.split('\n').map((line, i) => ({
    k: 'text', at: mad(t.position, { x: Math.sin(rad(t.rotation)), y: -Math.cos(rad(t.rotation)) }, i * t.size * 1.6 * mm), text: line, size: t.size, angle: rad(t.rotation), align: 'left', base: 'bottom',
    pen: pen('note', 0.18), halo: true,
  }));
  if (t.leader) out.push({ k: 'line', a: mad(t.position, { x: -1, y: 0 }, 0.6 * mm), b: t.leader, pen: pen('note', 0.18) }, arrow(t.leader, norm(sub(t.leader, t.position)), 1.8 * mm, pen('note', 0.18)));
  return out;
}

function section(s: SectionLine, mm: number): Prim[] {
  const d = norm(sub(s.b, s.a));
  const look = mul(perp(d), s.flip ? 1 : -1);
  const thick = pen('section', 0.6, 'accent');
  const out: Prim[] = [{ k: 'line', a: s.a, b: s.b, pen: pen('section', 0.25, 'accent', [6, 1.5, 1, 1.5]) }];
  for (const [e, k] of [[s.a, -1], [s.b, 1]] as const) {
    const c = mad(mad(e, d, k * 3.6 * mm), look, 0);
    out.push({ k: 'line', a: e, b: mad(e, d, -k * 6 * mm), pen: thick });
    out.push({ k: 'path', closed: true, pts: [mad(c, look, 5.2 * mm), mad(c, d, 3.4 * mm), mad(c, d, -3.4 * mm)], pen: pen('section', 0.18, 'accent'), fill: { color: 'accent' } });
    out.push({ k: 'arc', c, r: 3.1 * mm, from: 0, to: Math.PI * 2, pen: pen('section', 0.3, 'accent'), fill: { color: 'paper' } });
    out.push({ k: 'text', at: c, text: s.label, size: 2.4, bold: true, align: 'center', base: 'middle', pen: pen('section', 0.2, 'accent') });
  }
  return out;
}

const service = (s: ServicePoint, mm: number): Prim[] => transformPrims(serviceSymbol(s.type, Math.max(0.7, Math.min(1.6, mm / 0.1))), s.position, rad(s.rotation));

function site(p: Project, o: PlanOptions): Drawn[] {
  const { site: s } = p;
  const b = bounds(s.boundary);
  const { mm } = o;
  const out = roadDirection(s.roadSide);
  const along = perp(out);
  const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const half = Math.abs(out.x) > 0.5 ? (b.maxX - b.minX) / 2 : (b.maxY - b.minY) / 2;
  const span = Math.abs(out.x) > 0.5 ? (b.maxY - b.minY) / 2 : (b.maxX - b.minX) / 2;
  const near = mad(c, out, half + 1.5);
  const far = mad(near, out, s.roadWidth);
  const w = span + 3;
  const edge = pen('site', 0.25, 'soft');
  const road: Prim[] = [
    { k: 'path', closed: true, pts: [mad(near, along, -w), mad(near, along, w), mad(far, along, w), mad(far, along, -w)], fill: { color: o.rooms === 'none' ? 'paper' : '#d9dadb', opacity: 0.7 } },
    { k: 'line', a: mad(near, along, -w), b: mad(near, along, w), pen: edge },
    { k: 'line', a: mad(far, along, -w), b: mad(far, along, w), pen: edge },
    { k: 'line', a: mad(mid(near, far), along, -w), b: mad(mid(near, far), along, w), pen: pen('site', 0.18, 'faint', [5, 3]) },
    { k: 'text', at: mad(mid(near, far), out, -s.roadWidth * 0.24), text: `ROAD ${formatLength(s.roadWidth, o.units)} WIDE`, size: 2.2 * (o.text ?? 1), angle: readable(angleOf(along)), align: 'center', base: 'middle', pen: pen('site', 0.18, 'soft') },
  ];
  const sb = s.setbacks;
  const sides = { south: { front: 'south', left: 'west', right: 'east', rear: 'north' }, north: { front: 'north', left: 'east', right: 'west', rear: 'south' }, east: { front: 'east', left: 'south', right: 'north', rear: 'west' }, west: { front: 'west', left: 'north', right: 'south', rear: 'east' } }[s.roadSide];
  const by = { south: 0, north: 0, east: 0, west: 0 } as Record<string, number>;
  for (const k of ['front', 'left', 'right', 'rear'] as const) by[sides[k]] = sb[k];
  const inner: Vec2[] = [{ x: b.minX + by.west!, y: b.minY + by.south! }, { x: b.maxX - by.east!, y: b.minY + by.south! }, { x: b.maxX - by.east!, y: b.maxY - by.north! }, { x: b.minX + by.west!, y: b.maxY - by.north! }];
  return [
    { id: null, what: 'site', prims: road },
    { id: null, what: 'site', prims: [{ k: 'path', pts: s.boundary, closed: true, fill: o.rooms === 'finish' ? { material: resolveRef(p, s.ground), color: swatch(material(s.ground, p)), opacity: 0.55 } : o.rooms === 'type' ? { color: '#eef2e8' } : undefined, pen: pen('site', 0.5, 'ink', [8, 1.5, 1, 1.5, 1, 1.5]) }] },
    { id: null, what: 'site', prims: [{ k: 'path', pts: inner, closed: true, pen: pen('site', 0.18, 'faint', [2.5, 1.5]) }, { k: 'text', at: mad(lerp2(inner[0]!, inner[1]!, 0), { x: 1, y: 0 }, 0.8 * mm), text: 'Building line', size: 1.5 * (o.text ?? 1), align: 'left', base: 'top', pen: pen('site', 0.18, 'faint') }] },
  ];
}

/** Box around the plot and everything on a floor. */
export function planBox(p: Project, levelId: Id): Box2 {
  const pts: Vec2[] = [...p.site.boundary];
  for (const r of levelGeom(p, levelId).footprint) pts.push(...r.outer);
  return bounds(pts);
}

/** Everything on one floor, from the ground up, ready to be drawn on screen or paper. */
export function drawPlan(p: Project, levelId: Id, o: PlanOptions): Drawn[] {
  const g = levelGeom(p, levelId);
  const order = [...p.levels].sort((a, b) => a.elevation - b.elevation);
  const at = order.findIndex((l) => l.id === levelId);
  const below = order[at - 1];
  const here: Entity[] = [];
  const under: Stair[] = [];
  for (const id in p.entities) {
    const e = p.entities[id]!;
    if (e.hidden) continue;
    if (e.levelId === levelId) here.push(e);
    else if (e.kind === 'stair' && e.levelId === below?.id) under.push(e);
  }
  const of = <K extends Entity['kind']>(kind: K): Extract<Entity, { kind: K }>[] => here.filter((e): e is Extract<Entity, { kind: K }> => e.kind === kind);
  const out: Drawn[] = [];
  if (o.site && at === 0) out.push(...site(p, o));
  if (o.below && below) {
    const bg = levelGeom(p, below.id);
    out.push({ id: null, what: 'below', prims: bg.footprint.map((r) => ringOf(r, pen('below', 0.18, 'faint', [2, 1.2]))) });
  }
  const slabs = of('slab').sort((a, b) => (GROUND_USES.has(a.use) ? 0 : 1) - (GROUND_USES.has(b.use) ? 0 : 1) || a.top - b.top);
  for (const s of slabs) if (s.use !== 'canopy') out.push({ id: s.id, what: 'slab', prims: slab(p, s, o) });
  for (const f of o.footings ? of('footing') : []) out.push({ id: f.id, what: 'footing', prims: footing(f) });
  for (const r of g.rooms) if (!r.room?.hidden) out.push({ id: r.room?.id ?? null, what: 'room', prims: roomPart(p, r, o) });
  const height = order[at]?.height ?? 3;
  for (const s of under) out.push({ id: null, what: 'void', prims: stair(s, stairLayout(s, s.rise ?? below!.height), false, o.mm, o.text) });
  for (const s of of('stair')) out.push({ id: s.id, what: 'stair', prims: stair(s, stairLayout(s, s.rise ?? height), true, o.mm, o.text) });
  // Tanks and panels on the roof belong to the roof plan.
  const items = o.furniture || o.ceiling ? of('item').filter((i) => (itemDef(i.type)?.mount === 'ceiling' ? o.ceiling : o.furniture && (o.roof || i.z < height - 0.1))).sort((a, b) => itemRank(a) - itemRank(b)) : [];
  for (const i of items) out.push({ id: i.id, what: 'item', prims: item(i, o.rooms === 'finish' ? itemColour(p, i) : null) });
  for (const r of of('railing')) out.push({ id: r.id, what: 'railing', prims: railing(r) });
  const hidden = new Set(of('wall').map((w) => w.id));
  for (const w of walls(g, o.walls)) if (w.id === null || hidden.has(w.id)) out.push(w);
  for (const w of g.walls.values()) out.push(...openings(w));
  if (o.columns) for (const c of of('column')) out.push({ id: c.id, what: 'column', prims: column(c) });
  if (o.beams) for (const b of of('beam')) out.push({ id: b.id, what: 'beam', prims: beam(b) });
  for (const s of slabs) if (s.use === 'canopy') out.push({ id: s.id, what: 'slab', prims: slab(p, s, o) });
  for (const r of of('roof')) out.push({ id: r.id, what: 'roof', prims: roof(p, r, o) });
  if (o.services) for (const s of of('service')) out.push({ id: s.id, what: 'service', prims: service(s, o.mm) });
  if (o.labels) {
    for (const s of slabs) if (s.name) out.push({ id: s.id, what: 'slab', prims: slabName(s, o) });
    const busy = items.filter((i) => !itemDef(i.type)?.flat && itemDef(i.type)?.mount !== 'ceiling').map((i) => bounds(orientedRect(i.position, i.size[0], i.size[1], rad(i.rotation))));
    for (const r of g.rooms) if (r.room && !r.room.hidden) out.push({ id: r.room.id, what: 'room', prims: label(r, o, busy) });
  }
  if (o.dimensions) for (const d of of('dimension')) out.push({ id: d.id, what: 'dimension', prims: dimension(d.a, d.b, (d as Dimension).offset, o.units, o.mm, { size: 1.8 * (o.text ?? 1) }) });
  for (const t of of('text')) out.push({ id: t.id, what: 'text', prims: text(t, o.mm) });
  for (const s of of('section')) out.push({ id: s.id, what: 'section', prims: section(s, o.mm) });
  return out;
}

