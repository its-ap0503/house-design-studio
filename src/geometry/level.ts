import type { Id, Level, Opening, Project, Room, Vec2, Wall } from '@/model/types';
import {
  type Region, bounds, ccw, centroid, innerPoint, intersect, offsetRegions, perimeter, pointInRegion, region, regionArea,
  ringArea, simplifyRing, subtract, unionRings,
} from './polygon';
import { add, clamp, cross, dist, dot, len, lineCross, mad, mul, norm, perp, sub } from './vec';

/** A wall with its corners worked out against its neighbours. */
export interface WallGeom {
  wall: Wall;
  dir: Vec2;
  /** Unit vector to the left when walking from a to b. */
  normal: Vec2;
  length: number;
  half: number;
  height: number;
  base: number;
  /** Counter-clockwise outline, joined to its neighbours. */
  outline: Vec2[];
  startLeft: Vec2;
  startRight: Vec2;
  endLeft: Vec2;
  endRight: Vec2;
  openings: Opening[];
}

/** One flat vertical face of the walls, seen from a room or from outside. Free space is on the right of p0 to p1. */
export interface WallFace {
  wallId: Id;
  side: 'left' | 'right' | 'cap';
  p0: Vec2;
  p1: Vec2;
  /** Distances of p0 and p1 along the wall's centre line from its start. */
  s0: number;
  s1: number;
  /** Room record id, `outside`, or `void:n` for an enclosed space with no record yet. */
  space: string;
}

export interface RoomGeom {
  /** Room record id, or a generated key when the room has no record yet. */
  id: Id;
  room: Room | null;
  region: Region;
  area: number;
  perimeter: number;
  center: Vec2;
  /** Radius of the largest circle that fits, m. */
  clear: number;
  faces: WallFace[];
}

export interface WallGroup {
  base: number;
  height: number;
  solid: Region[];
  faces: WallFace[];
}

export interface LevelGeom {
  level: Level;
  walls: Map<Id, WallGeom>;
  /** Union of all full-height walls. */
  solid: Region[];
  groups: WallGroup[];
  rooms: RoomGeom[];
  /** Outline of the building on this level, courtyards filled. */
  footprint: Region[];
  /** Clear height from floor to the underside of the slab above. */
  clearHeight: number;
}

const NODE_TOL = 0.025;
const DIVIDER_WIDTH = 0.004;

interface Arm {
  wall: Wall;
  dir: Vec2;
  half: number;
  angle: number;
  /** A point on the arm's centre line. */
  origin: Vec2;
  end: 'a' | 'b' | 'through';
}

export const isEnclosing = (w: Wall): boolean => w.role !== 'parapet';

export function wallHalf(w: Wall): number {
  return w.role === 'divider' ? DIVIDER_WIDTH / 2 : w.thickness / 2;
}

/** Works out mitred and butted corners for a set of walls. */
export function resolveWalls(walls: readonly Wall[], openings: readonly Opening[], clearHeight: number): Map<Id, WallGeom> {
  const out = new Map<Id, WallGeom>();
  const live = walls.filter((w) => dist(w.a, w.b) > 0.01);
  const solidWalls = live.filter((w) => w.role !== 'divider');

  const armsAt = (p: Vec2): Arm[] => {
    const arms: Arm[] = [];
    for (const w of solidWalls) {
      const d = norm(sub(w.b, w.a));
      const l = dist(w.a, w.b);
      const half = w.thickness / 2;
      if (dist(w.a, p) < NODE_TOL) arms.push({ wall: w, dir: d, half, angle: Math.atan2(d.y, d.x), origin: w.a, end: 'a' });
      else if (dist(w.b, p) < NODE_TOL) {
        const r = mul(d, -1);
        arms.push({ wall: w, dir: r, half, angle: Math.atan2(r.y, r.x), origin: w.b, end: 'b' });
      } else {
        const s = dot(sub(p, w.a), d);
        const off = Math.abs(cross(d, sub(p, w.a)));
        if (s > 0 && s < l && off < half + NODE_TOL) {
          const r = mul(d, -1);
          arms.push({ wall: w, dir: d, half, angle: Math.atan2(d.y, d.x), origin: w.a, end: 'through' });
          arms.push({ wall: w, dir: r, half, angle: Math.atan2(r.y, r.x), origin: w.a, end: 'through' });
        }
      }
    }
    return arms.sort((x, y) => x.angle - y.angle);
  };

  /** Corners of one wall end: [left, right] as seen walking away from the node. */
  const corners = (w: Wall, end: 'a' | 'b'): { left: Vec2; right: Vec2 } => {
    const p = end === 'a' ? w.a : w.b;
    const d = end === 'a' ? norm(sub(w.b, w.a)) : norm(sub(w.a, w.b));
    const n = perp(d);
    const half = wallHalf(w);
    const plainLeft = mad(p, n, half);
    const plainRight = mad(p, n, -half);
    if (w.role === 'divider') return { left: plainLeft, right: plainRight };
    const arms = armsAt(p);
    const i = arms.findIndex((a) => a.wall === w && a.end === end);
    if (i < 0 || arms.length < 2) return { left: plainLeft, right: plainRight };
    const next = arms[(i + 1) % arms.length]!;
    const prev = arms[(i + arms.length - 1) % arms.length]!;
    const reach = (h: number) => Math.max(half, h) * 4 + 0.02;
    const solve = (other: Arm, mySide: 1 | -1): Vec2 => {
      const mine = mad(p, n, half * mySide);
      const on = perp(other.dir);
      const theirs = mad(other.origin, on, -other.half * mySide);
      const turn = cross(d, other.dir);
      // Nearly parallel: keep the square corner.
      if (Math.abs(turn) < 0.02) return mine;
      const hit = lineCross(mine, d, theirs, other.dir);
      if (!hit || dist(hit, p) > reach(other.half)) return mine;
      return hit;
    };
    return { left: solve(next, 1), right: solve(prev, -1) };
  };

  for (const w of live) {
    const dir = norm(sub(w.b, w.a));
    const normal = perp(dir);
    const start = corners(w, 'a');
    const end = corners(w, 'b');
    // Walking away from b flips left and right.
    const startLeft = start.left;
    const startRight = start.right;
    const endLeft = end.right;
    const endRight = end.left;
    const height = w.height ?? clearHeight;
    out.set(w.id, {
      wall: w,
      dir,
      normal,
      length: dist(w.a, w.b),
      half: wallHalf(w),
      height,
      base: w.base ?? 0,
      startLeft,
      startRight,
      endLeft,
      endRight,
      outline: ccw([startRight, w.b && endRight, w.b, endLeft, startLeft, w.a]),
      openings: openings.filter((o) => o.wallId === w.id).sort((p, q) => p.t - q.t),
    });
  }
  return out;
}

/** Splits the outline of the solid walls into faces and says which wall each belongs to. */
function facesOf(solid: readonly Region[], geoms: readonly WallGeom[], dividers: readonly WallGeom[], spaceAt: (p: Vec2) => string): WallFace[] {
  const faces: WallFace[] = [];
  /** Where dividers end on the stretch from p to q: from there on the wall belongs to the next room. */
  const cuts = (p: Vec2, d: Vec2, from: number, to: number): number[] => {
    const at: number[] = [];
    for (const g of dividers) {
      if (Math.abs(cross(d, g.dir)) < 0.05) continue;
      const hit = lineCross(p, d, g.wall.a, g.dir);
      if (!hit) continue;
      const s = dot(sub(hit, g.wall.a), g.dir);
      if (Math.min(Math.abs(s), Math.abs(s - g.length)) > 0.35 && (s < 0 || s > g.length)) continue;
      const u = dot(sub(hit, p), d);
      if (u > from + 0.02 && u < to - 0.02) at.push(u);
    }
    return at.sort((a, b) => a - b);
  };
  const rings: Vec2[][] = [];
  for (const r of solid) {
    rings.push(simplifyRing(r.outer, 5e-4));
    for (const h of r.holes) rings.push(simplifyRing(h, 5e-4));
  }
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const p = ring[i]!;
      const q = ring[(i + 1) % ring.length]!;
      const l = dist(p, q);
      if (l < 1e-4) continue;
      const d = norm(sub(q, p));
      const out = mul(perp(d), -1);
      // Collect the wall sides that run along this edge.
      const hits: { from: number; to: number; g: WallGeom; side: 'left' | 'right' }[] = [];
      for (const g of geoms) {
        if (Math.abs(cross(d, g.dir)) > 0.002) continue;
        for (const side of ['left', 'right'] as const) {
          const k = side === 'left' ? 1 : -1;
          // The face must look away from the wall's body.
          if (dot(out, g.normal) * k < 0.9) continue;
          const linePoint = mad(g.wall.a, g.normal, g.half * k);
          if (Math.abs(cross(g.dir, sub(p, linePoint))) > 0.004) continue;
          const a = side === 'left' ? g.startLeft : g.startRight;
          const b = side === 'left' ? g.endLeft : g.endRight;
          const u = dot(sub(a, p), d);
          const w = dot(sub(b, p), d);
          const from = clamp(Math.min(u, w), 0, l);
          const to = clamp(Math.max(u, w), 0, l);
          if (to - from > 1e-3) hits.push({ from, to, g, side });
        }
      }
      hits.sort((x, y) => x.from - y.from);
      const emit = (from: number, to: number, g: WallGeom, side: 'left' | 'right' | 'cap') => {
        if (to - from < 1e-4) return;
        const stops = [...cuts(p, d, from, to), to];
        const spaces = stops.map((s, i) => spaceAt(mad(mad(p, d, ((stops[i - 1] ?? from) + s) / 2), out, 0.03)));
        let start = from;
        for (const [i, stop] of stops.entries()) {
          if (spaces[i + 1] === spaces[i]) continue;
          const p0 = mad(p, d, start);
          const p1 = mad(p, d, stop);
          faces.push({ wallId: g.wall.id, side, p0, p1, s0: dot(sub(p0, g.wall.a), g.dir), s1: dot(sub(p1, g.wall.a), g.dir), space: spaces[i]! });
          start = stop;
        }
      };
      let at = 0;
      for (const h of hits) {
        const from = Math.max(h.from, at);
        if (from - at > 1e-3) emit(at, from, nearestWall(geoms, mad(p, d, (at + from) / 2)), 'cap');
        else if (from > at) at = Math.min(from, at);
        if (h.to > from) {
          emit(Math.max(at, from - 1e-3 < at ? at : from), h.to, h.g, h.side);
          at = h.to;
        }
      }
      if (l - at > 1e-3) emit(at, l, nearestWall(geoms, mad(p, d, (at + l) / 2)), 'cap');
    }
  }
  return faces;
}

function nearestWall(geoms: readonly WallGeom[], p: Vec2): WallGeom {
  let best = geoms[0]!;
  let bestD = Infinity;
  for (const g of geoms) {
    const s = clamp(dot(sub(p, g.wall.a), g.dir), 0, g.length);
    const d = Math.abs(len(sub(p, add(g.wall.a, mul(g.dir, s)))) - g.half);
    if (d < bestD) {
      bestD = d;
      best = g;
    }
  }
  return best;
}

const MIN_ROOM = 0.35;

export function computeLevel(level: Level, clearHeight: number, walls: readonly Wall[], openings: readonly Opening[], rooms: readonly Room[]): LevelGeom {
  const geoms = resolveWalls(walls, openings, clearHeight);
  const list = [...geoms.values()];
  const enclosing = list.filter((g) => isEnclosing(g.wall) && g.height + g.base >= Math.min(1.9, clearHeight * 0.75));
  const solidAll = unionRings(enclosing.map((g) => g.outline));

  // Rooms are the holes of the solid, minus anything standing free inside them.
  const roomGeoms: RoomGeom[] = [];
  const taken = new Set<Id>();
  const footprint: Region[] = [];
  const outers = solidAll.map((r) => r.outer);
  const topLevel = solidAll.filter((r) => !solidAll.some((o) => o !== r && o.holes.some((h) => pointInRegion(r.outer[0]!, region(h)))));
  for (const r of topLevel) if (ringArea(r.outer) > MIN_ROOM && r.holes.length) footprint.push(region(r.outer));

  const holes = solidAll.flatMap((r) => r.holes);
  let voidIndex = 0;
  for (const h of holes) {
    const ring = simplifyRing(ccw(h), 5e-4);
    if (ringArea(ring) < MIN_ROOM) continue;
    const whole = region(ring);
    const inner = outers.filter((o) => ringArea(o) < ringArea(ring) && pointInRegion(o[0]!, whole)).map((o) => region(o));
    const pieces = inner.length ? subtract([whole], inner) : [whole];
    for (const piece of pieces) {
      const area = regionArea(piece);
      if (area < MIN_ROOM) continue;
      const inside = rooms.filter((rm) => !taken.has(rm.id) && pointInRegion(rm.seed, piece));
      const record = inside[0] ?? null;
      if (record) taken.add(record.id);
      const { point, radius } = innerPoint(piece);
      roomGeoms.push({
        id: record?.id ?? `void:${level.id}:${voidIndex++}`,
        room: record,
        region: { outer: piece.outer, holes: piece.holes.map((x) => simplifyRing(x, 5e-4)) },
        area,
        perimeter: perimeter(piece.outer) + piece.holes.reduce((s, x) => s + perimeter(x), 0),
        center: pointInRegion(centroid(piece.outer), piece) ? centroid(piece.outer) : point,
        clear: radius,
        faces: [],
      });
    }
  }

  const spaceAt = (p: Vec2): string => {
    for (const r of roomGeoms) if (pointInRegion(p, r.region)) return r.id;
    return 'outside';
  };

  // Walls of different heights are kept apart so that the taller one keeps its whole face.
  const groups = new Map<string, { base: number; height: number; members: WallGeom[] }>();
  for (const g of list) {
    if (g.wall.role === 'divider') continue;
    const key = `${g.base.toFixed(3)}:${g.height.toFixed(3)}:${g.wall.role === 'glass' ? g.wall.id : ''}`;
    let entry = groups.get(key);
    if (!entry) groups.set(key, (entry = { base: g.base, height: g.height, members: [] }));
    entry.members.push(g);
  }
  const wallGroups: WallGroup[] = [];
  const dividers = list.filter((g) => g.wall.role === 'divider');
  for (const entry of groups.values()) {
    const solid = unionRings(entry.members.map((g) => g.outline));
    wallGroups.push({ base: entry.base, height: entry.height, solid, faces: facesOf(solid, entry.members, dividers, spaceAt) });
  }
  for (const g of wallGroups) {
    for (const f of g.faces) {
      if (f.space === 'outside') continue;
      roomGeoms.find((r) => r.id === f.space)?.faces.push(f);
    }
  }

  return { level, walls: geoms, solid: solidAll, groups: wallGroups, rooms: roomGeoms, footprint, clearHeight };
}

/** Clear wall height: up to the underside of the slab above, or the full storey at the top. */
export function clearHeightOf(project: Project, level: Level): number {
  const above = project.levels.find((l) => Math.abs(l.elevation - (level.elevation + level.height)) < 0.05);
  return level.height - (above ? above.slab : topSlabOf(project));
}

/** Thickness of the slab that closes the top storey. */
export function topSlabOf(project: Project): number {
  return project.levels.length ? Math.min(0.15, project.levels[project.levels.length - 1]!.slab || 0.15) : 0.15;
}

const cache = new WeakMap<Level, { key: unknown[]; value: LevelGeom }>();

/** Level geometry for a project, recomputed only when something on that level changed. */
export function levelGeom(project: Project, levelId: Id): LevelGeom {
  const level = project.levels.find((l) => l.id === levelId) ?? project.levels[0]!;
  const walls: Wall[] = [];
  const openings: Opening[] = [];
  const rooms: Room[] = [];
  for (const id in project.entities) {
    const e = project.entities[id]!;
    if (e.levelId !== level.id) continue;
    if (e.kind === 'wall') walls.push(e);
    else if (e.kind === 'opening') openings.push(e);
    else if (e.kind === 'room') rooms.push(e);
  }
  const clear = clearHeightOf(project, level);
  const key: unknown[] = [clear, walls.length, openings.length, ...walls, ...openings, ...rooms];
  const hit = cache.get(level);
  if (hit && hit.key.length === key.length && hit.key.every((k, i) => k === key[i])) return hit.value;
  const value = computeLevel(level, clear, walls, openings, rooms);
  cache.set(level, { key, value });
  return value;
}

/** A room and those open to it, where no more than a line on the floor lies between them. */
export function openPlan(g: LevelGeom, room: Id): Set<Id> {
  const lines = [...g.walls.values()].filter((w) => w.wall.role === 'divider').map((w) => {
    const n = Math.ceil(w.length * 2);
    const beside = Array.from({ length: n * 2 }, (_, i) => mad(mad(w.wall.a, w.dir, (w.length * ((i % n) + 0.5)) / n), w.normal, i < n ? 0.05 : -0.05));
    return g.rooms.filter((r) => beside.some((p) => pointInRegion(p, r.region))).map((r) => r.id);
  });
  const out = new Set([room]);
  // The set grows while it is gone through, so rooms further on are found as well.
  for (const r of out) for (const line of lines) if (line.includes(r)) for (const q of line) out.add(q);
  return out;
}

/** Overall box around everything built on a level. */
export function levelBounds(g: LevelGeom) {
  const pts = g.footprint.flatMap((r) => r.outer);
  if (pts.length) return bounds(pts);
  const all = [...g.walls.values()].flatMap((w) => w.outline);
  return all.length ? bounds(all) : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

export { intersect, offsetRegions };
