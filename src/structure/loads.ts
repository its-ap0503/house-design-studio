import type { HouseContext } from '@/build/house';
import { roofBase } from '@/build/house';
import { roofShape } from '@/build/roofs';
import { stairLayout } from '@/build/stairs';
import { assembly, assemblyThickness } from '@/catalog/assemblies';
import { type Region, bounds, ccw, offsetRegions, pointInRegion, region, regionArea, subtract } from '@/geometry/polygon';
import { dist, mad, norm, sub } from '@/geometry/vec';
import type { Beam, Column, RoomType, Slab, Vec2 } from '@/model/types';
import { framed } from './area';
import { WEIGHT } from './materials';
import type { FrameModel, Member } from './model';
import { type LoadCase, emptyCase } from './solve';

/** Steps in which the load along each bar is kept. */
export const STEPS = 12;

/** A small patch of floor with what rests on it. */
export interface Patch {
  x: number;
  y: number;
  /** m2 */
  area: number;
  /** kN/m2 */
  dead: number;
  live: number;
}

/** What one floor weighs, kN, for floors 1 and up. */
export interface FloorWeight {
  dead: number;
  live: number;
  /** Mass that an earthquake shakes, as a weight, and its middle. */
  shaken: number;
  x: number;
  y: number;
}

/** A part of a floor that sticks out past the beams. */
export interface Overhang {
  floor: number;
  slab: Slab;
  region: Region;
}

export interface Takedown {
  dead: LoadCase;
  live: LoadCase;
  floors: FloorWeight[];
  /** Floors 1 and up. */
  patches: Patch[][];
  /** Walls that stand on a slab and not on a beam: place, floor and weight. */
  strips: { floor: number; x: number; y: number; load: number }[];
  overhangs: Overhang[];
  /** Weights by what they are, kN, for the summary. */
  parts: Record<LoadPart, number>;
}

export type LoadPart = 'slabs' | 'finishes' | 'walls' | 'beams' | 'columns' | 'roof' | 'stairs' | 'tanks' | 'live';

/** People and furniture by room, kN/m2, for the code's basic value of a home. */
export function liveLoad(type: RoomType | undefined, basic: number): number {
  switch (type) {
    case 'corridor': case 'stair': case 'store': case 'balcony': case 'verandah': case 'foyer': return Math.max(basic, 3);
    case 'garage': return Math.max(basic, 2.5);
    case 'library': return Math.max(basic, 4);
    case 'gym': case 'theatre': return Math.max(basic, 4);
    default: return basic;
  }
}

/** Weight of a wall, kN per m2 of its face. */
export function wallWeight(assemblyId: string, thickness: number): number {
  const a = assembly(assemblyId);
  const kg = a.layers.reduce((s, l) => s + l.thickness * l.density, 0);
  // A wall drawn thicker or thinner than its build-up gets more or less of the same.
  const k = thickness > 0.03 ? Math.min(2.5, Math.max(0.5, thickness / Math.max(0.03, assemblyThickness(a) - 0.027))) : 1;
  return (kg * k * 9.81) / 1000;
}

interface Hit {
  bar: number;
  /** Share of the way along the bar. */
  t: number;
  /** How far away it is, m. */
  distance: number;
  length: number;
}

/** Finds the beam of a floor that is nearest to a point. Asked many thousand times, hence the plain numbers. */
class Catcher {
  private readonly list: Float64Array;
  private readonly bars: number[] = [];

  constructor(model: FrameModel, members: readonly Member[]) {
    const v: number[] = [];
    for (const m of members) for (const i of m.bars) {
      const p = model.nodes[model.bars[i]!.a]!;
      const q = model.nodes[model.bars[i]!.b]!;
      const l = Math.hypot(q.x - p.x, q.y - p.y);
      v.push(p.x, p.y, (q.x - p.x) / l, (q.y - p.y) / l, l);
      this.bars.push(i);
    }
    this.list = Float64Array.from(v);
  }

  near(p: Vec2, reach = Infinity): Hit | null {
    const v = this.list;
    let low = reach * reach;
    let at = -1;
    let along = 0;
    for (let i = 0; i < v.length; i += 5) {
      const dx = p.x - v[i]!;
      const dy = p.y - v[i + 1]!;
      let s = dx * v[i + 2]! + dy * v[i + 3]!;
      if (s < 0) s = 0;
      else if (s > v[i + 4]!) s = v[i + 4]!;
      const ex = dx - v[i + 2]! * s;
      const ey = dy - v[i + 3]! * s;
      const d = ex * ex + ey * ey;
      if (d < low - 1e-9) {
        low = d;
        at = i;
        along = s;
      }
    }
    return at < 0 ? null : { bar: this.bars[at / 5]!, t: along / v[at + 4]!, distance: Math.sqrt(low), length: v[at + 4]! };
  }
}

function press(c: LoadCase, h: Hit, load: number): void {
  let w = c.bars.get(h.bar);
  if (!w) c.bars.set(h.bar, (w = new Float64Array(STEPS)));
  w[Math.min(STEPS - 1, Math.floor(h.t * STEPS))]! += load / (h.length / STEPS);
}

/** Works out what everything weighs and which beam carries it. */
export function takeLoads(house: HouseContext, model: FrameModel): Takedown {
  const ctx = framed(house);
  const { project, levels, geoms } = ctx;
  const s = project.structure;
  const n = levels.length;
  const dead = emptyCase();
  const live = emptyCase();
  const parts: Record<LoadPart, number> = { slabs: 0, finishes: 0, walls: 0, beams: 0, columns: 0, roof: 0, stairs: 0, tanks: 0, live: 0 };
  const floors: FloorWeight[] = levels.map(() => ({ dead: 0, live: 0, shaken: 0, x: 0, y: 0 }));
  const patches: Patch[][] = levels.map(() => []);
  const strips: Takedown['strips'] = [];
  const overhangs: Overhang[] = [];
  const catchers = model.beamsOn.map((m) => new Catcher(model, m));
  const slabOf = (floor: number): number => (floor < n ? levels[floor]!.slab : (levels[n - 1]!.slab || 0.15));
  const shake = (floor: number, p: Vec2, w: number): void => {
    const f = floors[floor - 1];
    if (!f || !w) return;
    f.shaken += w;
    f.x += w * p.x;
    f.y += w * p.y;
  };
  const put = (floor: number, p: Vec2, w: number, part: LoadPart, reach?: number, known?: Hit | null): number | null => {
    if (!w) return null;
    const hit = known === undefined ? (catchers[floor]?.near(p, reach) ?? null) : known;
    if (!hit) return null;
    press(part === 'live' ? live : dead, hit, w);
    parts[part] += w;
    const f = floors[floor - 1];
    if (f) f[part === 'live' ? 'live' : 'dead'] += w;
    // A quarter of the people and furniture swings along, or half of heavy loads. Nobody is on the roof.
    if (part === 'live') {
      if (floor < n) shake(floor, p, w * 0.25);
    } else if (part !== 'walls') shake(floor, p, w);
    return hit.distance;
  };

  const pitched = ctx.byKind.roof.filter((r) => !r.hidden && r.style !== 'flat' && r.pitch >= 0.5);
  for (let floor = 1; floor <= n; floor++) {
    const area = ctx.slabs[floor] ?? [];
    const t = slabOf(floor);
    const y = model.heights[floor]!;
    const covers = pitched.filter((r) => Math.abs(roofBase(ctx, r) - y) < 0.3).map((r) => region(r.polygon));
    for (const [w, h, p] of cells(area)) {
      const g = geoms[floor];
      const inside = g?.footprint.some((r) => pointInRegion(p, r)) ?? false;
      const covered = covers.some((r) => pointInRegion(p, r));
      const room = inside ? g!.rooms.find((r) => pointInRegion(p, r.region))?.room?.roomType : undefined;
      const finish = inside ? s.finishes : covered ? 0.25 : s.finishes + 0.5;
      const people = inside ? liveLoad(room, s.liveFloor) : covered ? Math.min(0.75, s.liveRoof) : s.liveRoof;
      const dA = w * h;
      const hit = catchers[floor]!.near(p);
      put(floor, p, t * WEIGHT.concrete * dA, 'slabs', undefined, hit);
      put(floor, p, finish * dA, 'finishes', undefined, hit);
      put(floor, p, people * dA, 'live', undefined, hit);
      patches[floor - 1]!.push({ x: p.x, y: p.y, area: dA, dead: t * WEIGHT.concrete + finish, live: people });
    }

  }

  // Balconies and canopies: only what sticks out past the floor.
  for (const e of ctx.byKind.slab) {
    if (e.hidden || !['balcony', 'floor', 'deck', 'canopy', 'porch'].includes(e.use)) continue;
    const level = levels.findIndex((l) => l.id === e.levelId);
    const floor = e.use === 'canopy' ? level + 1 : level;
    if (level < 0 || floor < 1) continue;
    const out = subtract([region(ccw(e.polygon), e.holes)], offsetRegions(ctx.slabs[floor] ?? [], 0.01)).filter((r) => regionArea(r) > 0.3);
    for (const r of out) {
      // Posts of its own take half of a canopy. One that stands away from the house is none of the frame's business.
      const half = ctx.byKind.column.filter((c) => c.decorative && c.levelId === e.levelId && pointInRegion(c.position, r)).length > 1 ? 0.5 : 1;
      let near = Infinity;
      for (const [w, h, p] of cells([r], 0.25)) {
        const dA = w * h;
        const d = put(floor, p, (e.thickness * WEIGHT.concrete + (e.use === 'canopy' ? 0.5 : s.finishes)) * dA * half, 'slabs', 6);
        if (d === null) continue;
        near = Math.min(near, d);
        put(floor, p, (e.use === 'canopy' ? 0.75 : liveLoad('balcony', s.liveFloor)) * dA * half, 'live', 6);
      }
      if (near < 0.8) overhangs.push({ floor, slab: e, region: r });
      if (e.railing && e.railing !== 'none') for (let i = 0; i < r.outer.length; i++) along(r.outer[i]!, r.outer[(i + 1) % r.outer.length]!, 0.25, (p, l) => put(floor, p, (e.railing === 'solid' ? 2.4 : 0.7) * l, 'walls', 6));
    }
  }

  for (const [level, g] of geoms.entries()) {
    for (const w of g.walls.values()) {
      const { wall } = w;
      if (wall.hidden || wall.role === 'divider') continue;
      const face = wallWeight(wall.assembly, wall.thickness);
      along(wall.a, wall.b, 0.1, (p, l, at) => {
        let h = w.height;
        for (const o of w.openings) if (Math.abs(at - o.t) < o.width / 2) h -= Math.min(h, o.height) * 0.85;
        const load = face * h * l;
        const reach = level === 0 ? 0.35 : undefined;
        const d = put(level, p, load, 'walls', reach);
        if (d !== null && d > 0.35) strips.push({ floor: level, x: p.x, y: p.y, load });
        // Half of a wall swings with the floor below it, half with the one above.
        shake(level, p, load / 2);
        shake(level + 1, p, load / 2);
      });
    }
  }

  for (const r of ctx.byKind.roof) {
    if (r.hidden) continue;
    const y = roofBase(ctx, r);
    const floor = model.heights.findIndex((h, i) => i > 0 && Math.abs(h - y) < 0.4);
    if (floor < 1) continue;
    if (r.style === 'flat' || r.pitch < 0.5) {
      const h = r.parapet ?? 0;
      if (h > 0.05) for (let i = 0; i < r.polygon.length; i++) along(r.polygon[i]!, r.polygon[(i + 1) % r.polygon.length]!, 0.25, (p, l) => { put(floor, p, 2.6 * h * l, 'walls'); shake(floor, p, 2.6 * h * l); });
      continue;
    }
    // Tiles on their frame weigh about 1.1 kN/m2 along the slope, sheet and shingle about half of that.
    const heavy = /tile|slate|stone/.test(r.material) ? 1.1 : 0.55;
    for (const plane of roofShape(r, y).planes) {
      const slope = Math.hypot(1, ...slopeOf(plane.points));
      for (const [w, h, p] of cells([region(ccw(plane.points.map(({ x, y: q }) => ({ x, y: q }))))], 0.3)) {
        put(floor, p, heavy * slope * w * h, 'roof');
        put(floor, p, 0.4 * w * h, 'live');
      }
    }
  }

  for (const st of ctx.byKind.stair) {
    const level = levels.findIndex((l) => l.id === st.levelId);
    if (st.hidden || level < 0 || (st.rise !== undefined && st.rise < levels[level]!.height - 0.4)) continue;
    const layout = stairLayout(st, st.rise ?? levels[level]!.height);
    const own = st.structure === 'solid' ? 6.8 : 2.2;
    for (const [w, h, p] of cells([region(ccw(layout.footprint))], 0.25)) {
      for (const floor of [level + 1, level]) {
        put(floor, p, (own / 2) * w * h, 'stairs', floor ? undefined : 0.01);
        put(floor, p, 1.5 * w * h, 'live', floor ? undefined : 0.01);
      }
    }
  }
  for (const r of ctx.byKind.railing) {
    const level = levels.findIndex((l) => l.id === r.levelId);
    if (r.hidden || level < 1 || r.use === 'hedge') continue;
    const w = (r.style === 'solid' ? 2.4 : 0.6) * r.height;
    for (let i = 0; i + 1 < r.path.length; i++) along(r.path[i]!, r.path[i + 1]!, 0.25, (p, l) => put(level, p, w * l, 'walls', 2));
  }
  for (const it of ctx.byKind.item) {
    if (it.type !== 'water-tank' && it.type !== 'jacuzzi' && it.type !== 'hot-tub') continue;
    const level = levels.findIndex((l) => l.id === it.levelId);
    const floor = it.z > levels[level]!.height - 0.3 ? level + 1 : level;
    if (floor < 1) continue;
    put(floor, it.position, it.size[0] * it.size[1] * it.size[2] * 0.78 * WEIGHT.water + 1, 'tanks');
  }

  const down = (node: number, w: number): void => {
    const f = dead.nodes.get(node) ?? [0, 0, 0, 0, 0, 0];
    f[2]! -= w;
    dead.nodes.set(node, f);
  };
  for (const m of model.members) {
    if (m.kind === 'beam') {
      const b = m.entity as Beam;
      const t = m.floor ? slabOf(m.floor) : 0;
      const w = b.shape === 'steel' ? 0.9 : b.width * Math.max(0, b.depth - t) * WEIGHT.concrete;
      along(b.a, b.b, 0.25, (p, l) => put(m.floor, p, w * l, 'beams'));
      continue;
    }
    const c = m.entity as Column;
    const w = c.shape === 'steel' ? 0.8 : (c.shape === 'round' ? (Math.PI * c.width ** 2) / 4 : c.width * c.depth) * WEIGHT.concrete;
    for (let i = 0; i + 1 < m.stops.length; i++) {
      const load = w * (m.stops[i + 1]! - m.stops[i]!);
      // What rests on the footing itself would never pass through the column, so the top end gets it.
      const low = model.nodes[m.nodes[i]!]!.fixed ? 0 : load / 2;
      down(m.nodes[i]!, low);
      down(m.nodes[i + 1]!, load - low);
      parts.columns += load;
    }
    const own = (w * levels[m.floor]!.height) / 2;
    const f = floors[m.floor];
    if (f) f.dead += own * 2;
    shake(m.floor + 1, c.position, own);
    shake(m.floor, c.position, own);
  }
  for (const f of floors) {
    f.x = f.shaken ? f.x / f.shaken : 0;
    f.y = f.shaken ? f.y / f.shaken : 0;
  }
  return { dead, live, floors, patches, strips, overhangs, parts };
}

/** Cuts an area into small rectangles whose sum is exactly the area. */
export function cells(area: readonly Region[], step = 0.2): [number, number, Vec2][] {
  const out: [number, number, Vec2][] = [];
  for (const r of area) {
    const b = bounds(r.outer);
    const nx = Math.max(1, Math.round((b.maxX - b.minX) / step));
    const ny = Math.max(1, Math.round((b.maxY - b.minY) / step));
    const w = (b.maxX - b.minX) / nx;
    const h = (b.maxY - b.minY) / ny;
    const mine: Vec2[] = [];
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const p = { x: b.minX + (i + 0.5) * w, y: b.minY + (j + 0.5) * h };
      if (pointInRegion(p, r)) mine.push(p);
    }
    if (!mine.length) continue;
    const k = regionArea(r) / (mine.length * w * h);
    for (const p of mine) out.push([w * k, h, p]);
  }
  return out;
}

/** Walks along a line in even steps: the middle of each step, its length and its distance from the start. */
function along(a: Vec2, b: Vec2, step: number, f: (p: Vec2, length: number, at: number) => void): void {
  const l = dist(a, b);
  const n = Math.max(1, Math.round(l / step));
  const d = norm(sub(b, a));
  for (let i = 0; i < n; i++) f(mad(a, d, ((i + 0.5) * l) / n), l / n, ((i + 0.5) * l) / n);
}

/** Rise of a plane per metre along x and along y. */
function slopeOf(points: readonly { x: number; y: number; h: number }[]): [number, number] {
  const o = points[0]!;
  let best: [number, number] = [0, 0];
  let big = 1e-6;
  for (let i = 1; i + 1 < points.length; i++) {
    const p = points[i]!;
    const q = points[i + 1]!;
    const k = (p.x - o.x) * (q.y - o.y) - (q.x - o.x) * (p.y - o.y);
    if (Math.abs(k) <= big) continue;
    big = Math.abs(k);
    best = [((p.h - o.h) * (q.y - o.y) - (q.h - o.h) * (p.y - o.y)) / k, ((q.h - o.h) * (p.x - o.x) - (p.h - o.h) * (q.x - o.x)) / k];
  }
  return best;
}
