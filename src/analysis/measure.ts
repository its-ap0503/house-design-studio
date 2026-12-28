import { type HouseContext, faceFinish, openingSides, resolveRef, roofBase, roomAt } from '@/build/house';
import { roofShape } from '@/build/roofs';
import { stairLayout } from '@/build/stairs';
import { GROUND_USES } from '@/build/support';
import { type OpeningStyle, openingStyle } from '@/catalog/openings';
import { roomSpec } from '@/catalog/rooms';
import type { LevelGeom, WallFace } from '@/geometry/level';
import { type Region, ccw, intersect, perimeter, pointInRegion, region, regionArea, subtract, unionRegions } from '@/geometry/polygon';
import { angleOf, deg, dist, mul } from '@/geometry/vec';
import type { Id, MaterialRef, Opening, RailingStyle, RoomType, SlabUse, Vec2 } from '@/model/types';

/* Everything about a house that can be counted or measured, once for all the insights that need it. */

export interface RoomFact {
  id: Id;
  levelId: Id;
  name: string;
  type: RoomType;
  area: number;
  perimeter: number;
  height: number;
  /** Largest circle that fits, across, m. */
  width: number;
  center: Vec2;
  /** Has no roof or no floor of its own. */
  open: boolean;
  /** Under the roof, not under another floor. */
  top: boolean;
  /** Stands on the ground. */
  ground: boolean;
}

/** One window, door or gap in a wall. */
export interface HoleFact {
  id: Id;
  levelId: Id;
  wallId: Id;
  type: Opening['type'];
  style: string;
  width: number;
  height: number;
  sill: number;
  /** Area that lets in light and area that can be opened for air, m2. */
  glazed: number;
  opens: number;
  glass: MaterialRef;
  /** Room ids or `outside` on both sides of the wall. */
  sides: [string, string];
  /** Way it looks out, degrees clockwise from true north, when one side is outside. */
  bearing: number | null;
  /** Middle in plan and the direction out of the house. */
  at: Vec2;
  out: Vec2;
  /** How far a shade stands out over it, m. */
  shade: number;
  /** Depth of the wall it sits in, m. */
  reveal: number;
}

/** Part of a wall between the house and the open air. */
export interface OuterFact {
  wallId: Id;
  levelId: Id;
  /** Room behind it. */
  room: string;
  bearing: number;
  assembly: string;
  /** Without windows and doors, m2. */
  area: number;
  length: number;
}

export interface Finish {
  where: 'floor' | 'wall' | 'dado' | 'ceiling' | 'ceiling-design' | 'skirting' | 'outside' | 'tread';
  material: MaterialRef;
  /** m2, or m for skirting. */
  amount: number;
  room?: Id;
  levelId: Id;
}

export interface Measures {
  rooms: RoomFact[];
  holes: HoleFact[];
  outer: OuterFact[];
  /** Built walls by how they are made, m2 without openings, and their length. */
  walls: { assembly: string; area: number; length: number; ids: Id[] }[];
  finishes: Finish[];
  roofs: { id: Id; pitched: boolean; plan: number; area: number; material: MaterialRef; solar: number; polygon: Vec2[] }[];
  /** Flat tops of the house: roofs and terraces over rooms, m2. */
  flat: number;
  stairs: { id: Id; levelId: Id; width: number; riser: number; tread: number; steps: number; rise: number; area: number; concrete: number }[];
  railings: { id: Id; style: RailingStyle; use: 'railing' | 'fence' | 'boundary' | 'hedge' | 'stair' | 'balcony'; length: number; height: number }[];
  slabs: { id: Id; use: SlabUse; area: number; material: MaterialRef; depth: number }[];
  /** Built-up area of all floors and of the ground floor, m2. */
  builtUp: number;
  ground: number;
}

/** Share of an opening that lets air through. Large fixed panes may have one part that opens. */
const openShare = (s: OpeningStyle, o: Opening): number => (o.type !== 'window' || o.opens === undefined ? s.opens : o.opens ? s.opens || 0.45 : 0);

const total = (l: readonly Region[]): number => l.reduce((s, r) => s + regionArea(r), 0);

/** Degrees clockwise from true north of a direction in plan. */
export const bearingOf = (d: Vec2, north: number): number => ((90 - deg(angleOf(d)) - north) % 360 + 360) % 360;

/** Area of the openings that lie in one flat piece of wall, between two heights. */
function holesIn(geom: LevelGeom, f: WallFace, from: number, to: number): number {
  const [a, b] = [Math.min(f.s0, f.s1), Math.max(f.s0, f.s1)];
  let s = 0;
  for (const o of geom.walls.get(f.wallId)?.openings ?? []) {
    if (o.hidden) continue;
    const w = Math.min(b, o.t + o.width / 2) - Math.max(a, o.t - o.width / 2);
    const h = Math.min(to, o.sill + o.height) - Math.max(from, o.sill);
    if (w > 0 && h > 0) s += w * h * (openingStyle(o.style).id === 'round' ? 0.785 : 1);
  }
  return s;
}

export function measure(ctx: HouseContext): Measures {
  const { project, geoms, levels, byKind } = ctx;
  const { north } = project.settings;
  const m: Measures = { rooms: [], holes: [], outer: [], walls: [], finishes: [], roofs: [], flat: 0, stairs: [], railings: [], slabs: [], builtUp: 0, ground: 0 };
  const walls = new Map<string, Measures['walls'][number]>();
  const finish = (f: Finish): void => { if (f.amount > 0.01) m.finishes.push(f); };

  for (const [i, geom] of geoms.entries()) {
    const level = levels[i]!;
    const levelId = level.id;
    const plate = geom.rooms.filter((r) => r.room?.open).map((r) => r.region);
    const built = plate.length ? subtract(geom.footprint, plate) : geom.footprint;
    m.builtUp += total(built);
    if (i === 0) m.ground = total(built);
    const over = i + 1 < levels.length ? unionRegions(ctx.slabs[i + 1] ?? []) : [];
    const outsideOf = (id: string): boolean => id === 'outside' || roomAt(geom, id)?.open === 'sky';

    for (const g of geom.walls.values()) {
      const w = g.wall;
      if (w.hidden || w.role === 'divider') continue;
      const cut = g.openings.filter((o) => !o.hidden).reduce((s, o) => s + o.width * Math.min(o.height, g.height), 0);
      const e = walls.get(w.assembly) ?? { assembly: w.assembly, area: 0, length: 0, ids: [] };
      e.area += Math.max(0, g.length * g.height - cut);
      e.length += g.length;
      e.ids.push(w.id);
      walls.set(w.assembly, e);
      for (const o of g.openings) {
        if (o.hidden) continue;
        const st = openingStyle(o.style);
        const s = openingSides(geom, g, o);
        const [l, r] = [outsideOf(s.left), outsideOf(s.right)];
        const at = { x: w.a.x + g.dir.x * o.t, y: w.a.y + g.dir.y * o.t };
        const out = l && !r ? g.normal : mul(g.normal, -1);
        const area = o.width * o.height;
        m.holes.push({
          id: o.id, levelId, wallId: w.id, type: o.type, style: o.style, width: o.width, height: o.height, sill: o.sill, glazed: area * st.glazed, opens: area * openShare(st, o),
          glass: resolveRef(project, o.glass ?? 'facade:glass'), sides: [s.left, s.right], bearing: l !== r ? bearingOf(out, north) : null, at, out, shade: o.sunshade ?? 0, reveal: w.thickness,
        });
      }
    }

    for (const group of geom.groups) for (const f of group.faces) {
      const wall = geom.walls.get(f.wallId)?.wall;
      if (!wall || wall.hidden || wall.role === 'divider') continue;
      const L = dist(f.p0, f.p1);
      const area = Math.max(0, L * group.height - holesIn(geom, f, group.base, group.base + group.height));
      const ref = faceFinish(project, geom, f);
      const room = roomAt(geom, f.space);
      if (outsideOf(f.space)) {
        // Outside the walls go on past the floor slab.
        finish({ where: 'outside', material: ref, amount: area + L * (wall.role === 'parapet' ? 0 : level.slab), levelId });
        continue;
      }
      const dado = room?.dado && room.dadoMaterial ? Math.min(room.dado, group.base + group.height) - group.base : 0;
      const tiled = dado > 0 ? Math.max(0, L * dado - holesIn(geom, f, group.base, group.base + dado)) : 0;
      if (tiled) finish({ where: 'dado', material: resolveRef(project, room!.dadoMaterial!), amount: tiled, room: room!.id, levelId });
      finish({ where: 'wall', material: ref, amount: area - tiled, room: room?.id, levelId });
    }

    for (const r of geom.rooms) {
      const name = r.room?.name ?? 'Room';
      const type = r.room?.roomType ?? 'other';
      const outdoor = Boolean(roomSpec(type).outdoor);
      m.rooms.push({
        id: r.id, levelId, name, type, area: r.area, perimeter: r.perimeter, height: geom.clearHeight, width: r.clear * 2, center: r.center, open: Boolean(r.room?.open) || outdoor,
        top: i === levels.length - 1 || total(intersect([r.region], over)) < r.area * 0.5, ground: i === 0,
      });
      if (!r.room) continue;
      const q = r.room;
      if (q.open !== 'below') finish({ where: 'floor', material: resolveRef(project, q.floor), amount: r.area, room: r.id, levelId });
      if (q.open !== 'sky' && !outdoor) {
        const d = q.ceilingDesign;
        const plain = !d || d.style === 'plain' || d.style === 'open';
        finish({ where: 'ceiling', material: resolveRef(project, q.ceiling), amount: r.area, room: r.id, levelId });
        if (!plain) finish({ where: 'ceiling-design', material: resolveRef(project, d.accent ?? d.material ?? q.ceiling), amount: d.style === 'tray' || d.style === 'cove' ? Math.max(0, r.area - Math.max(0, Math.sqrt(r.area) - 2 * d.border) ** 2) : r.area, room: r.id, levelId });
      }
      if (q.skirting !== 0 && !(q.dado && q.dado > 0.2) && !outdoor) {
        const doors = m.holes.filter((h) => h.levelId === levelId && h.sill < 0.05 && h.sides.includes(r.id)).reduce((s, h) => s + h.width, 0);
        finish({ where: 'skirting', material: resolveRef(project, q.skirtingMaterial ?? 'facade:trim'), amount: Math.max(0, r.perimeter - doors), room: r.id, levelId });
      }
    }

    // What the house has of outside walls, by the room behind each piece.
    for (const group of geom.groups) for (const f of group.faces) {
      const g = geom.walls.get(f.wallId);
      if (!g || g.wall.hidden || !outsideOf(f.space) || g.wall.role === 'parapet' || group.height < 1.5) continue;
      const L = dist(f.p0, f.p1);
      if (L < 0.05 || f.side === 'cap') continue;
      const mid = (f.s0 + f.s1) / 2;
      const back = f.side === 'left' ? -1 : 1;
      const p = { x: g.wall.a.x + g.dir.x * mid + g.normal.x * back * (g.half + 0.1), y: g.wall.a.y + g.dir.y * mid + g.normal.y * back * (g.half + 0.1) };
      const room = geom.rooms.find((r) => pointInRegion(p, r.region));
      if (!room || outsideOf(room.id)) continue;
      m.outer.push({
        wallId: g.wall.id, levelId, room: room.id, bearing: bearingOf(mul(g.normal, -back), north), assembly: g.wall.assembly,
        area: Math.max(0, L * group.height - holesIn(geom, f, group.base, group.base + group.height)), length: L,
      });
    }
  }
  m.walls = [...walls.values()].sort((a, b) => b.area - a.area);

  for (const r of byKind.roof) {
    if (r.hidden) continue;
    const plan = regionArea(region(ccw(r.polygon)));
    const pitched = r.style !== 'flat' && r.pitch >= 0.5;
    const area = pitched ? roofShape(r, roofBase(ctx, r)).planes.reduce((s, p) => s + Math.abs(regionArea({ outer: p.points, holes: [] })) * Math.hypot(1, p.slope), 0) : plan;
    if (!pitched) m.flat += plan;
    m.roofs.push({ id: r.id, pitched, plan, area, material: resolveRef(project, r.material), solar: r.solar ?? 0, polygon: r.polygon });
  }
  for (const [i, geom] of geoms.entries()) {
    // Terraces: roofs of rooms that nothing stands on, on the floors above them.
    const above = geoms[i + 1];
    if (!above) continue;
    m.flat += Math.max(0, total(subtract(geom.footprint, above.footprint)) - byKind.roof.filter((r) => !r.hidden && r.levelId === geom.level.id).reduce((s, r) => s + regionArea(region(ccw(r.polygon))), 0));
  }

  for (const s of byKind.stair) {
    if (s.hidden) continue;
    const level = levels.find((l) => l.id === s.levelId) ?? levels[0]!;
    const rise = s.rise ?? level.height;
    const q = stairLayout(s, rise);
    const area = s.steps * s.width * (s.tread + q.riser);
    const slope = Math.hypot(s.tread, q.riser) * s.steps;
    m.stairs.push({ id: s.id, levelId: s.levelId, width: s.width, riser: q.riser, tread: s.tread, steps: s.steps, rise, area, concrete: s.structure === 'solid' ? slope * s.width * 0.15 + s.steps * s.width * (s.tread * q.riser) / 2 : 0 });
    finish({ where: 'tread', material: resolveRef(project, s.treadMaterial), amount: area, levelId: s.levelId });
    if (s.railing !== 'none') m.railings.push({ id: s.id, style: s.railing, use: 'stair', length: slope * (s.width > 1.2 ? 2 : 1.4), height: 0.95 });
  }
  for (const r of byKind.railing) {
    if (r.hidden) continue;
    const length = r.path.slice(1).reduce((s, p, i) => s + dist(r.path[i]!, p), 0) + (r.closed && r.path.length > 2 ? dist(r.path[0]!, r.path[r.path.length - 1]!) : 0);
    m.railings.push({ id: r.id, style: r.style, use: r.use, length, height: r.height });
  }
  for (const s of byKind.slab) {
    if (s.hidden) continue;
    const shape = region(ccw(s.polygon), s.holes);
    m.slabs.push({ id: s.id, use: s.use, area: regionArea(shape), material: resolveRef(project, s.material), depth: s.depth ?? s.thickness });
    if (s.railing && s.railing !== 'none' && !GROUND_USES.has(s.use)) {
      const open = (s.openEdges ?? []).reduce((q, e) => q + dist(s.polygon[e % s.polygon.length]!, s.polygon[(e + 1) % s.polygon.length]!), 0);
      m.railings.push({ id: s.id, style: s.railing, use: 'balcony', length: Math.max(0, perimeter(s.polygon) - open), height: 1.05 });
    }
  }
  return m;
}
