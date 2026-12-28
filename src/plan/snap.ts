import { itemDef } from '@/catalog/items';
import { type LevelGeom, type WallFace, levelGeom } from '@/geometry/level';
import { convexOverlap, orientedRect, pointInRegion } from '@/geometry/polygon';
import { angleOf, clamp, cross, deg, dist, dot, fromAngle, lineCross, mad, mid, nearestOnSegment, norm, norm360, perp, rad, round, segmentCross, sub } from '@/geometry/vec';
import type { Entity, Id, Item, Project, Vec2, Vec3 } from '@/model/types';

/** Line shown while something lines up with something else. */
export interface Guide {
  a: Vec2;
  b: Vec2;
}

export type SnapKind = 'free' | 'grid' | 'end' | 'mid' | 'cross' | 'wall' | 'align' | 'angle';

export interface PointSnap {
  p: Vec2;
  kind: SnapKind;
  guides: Guide[];
}

export interface PointOptions {
  /** Reach in metres: a few pixels at the current zoom. */
  tol: number;
  grid: number;
  /** Start of the line being drawn. Turns on angle snapping. */
  from?: Vec2 | null;
  /** Keeps strictly to multiples of 15 degrees. */
  strict?: boolean;
  /** Entities that are being moved. */
  ignore?: ReadonlySet<Id>;
  /** Corners of the shape being drawn. */
  extra?: readonly Vec2[];
  off?: boolean;
}

interface Marks {
  ends: Vec2[];
  mids: Vec2[];
  lines: { a: Vec2; b: Vec2 }[];
}

const marksCache = new WeakMap<Project['entities'], Map<string, Marks>>();

/** Points and lines of a floor that others can be attached to. */
function marks(p: Project, levelId: Id, ignore?: ReadonlySet<Id>): Marks {
  const key = `${levelId}|${ignore ? [...ignore].join() : ''}`;
  let by = marksCache.get(p.entities);
  if (!by) marksCache.set(p.entities, (by = new Map()));
  const hit = by.get(key);
  if (hit) return hit;
  const m: Marks = { ends: [], mids: [], lines: [] };
  const run = (a: Vec2, b: Vec2): void => {
    m.ends.push(a, b);
    m.mids.push(mid(a, b));
    m.lines.push({ a, b });
  };
  for (const id in p.entities) {
    const e = p.entities[id]!;
    if (e.levelId !== levelId || e.hidden || ignore?.has(id)) continue;
    if (e.kind === 'wall' || e.kind === 'beam') run(e.a, e.b);
    else if (e.kind === 'slab' || e.kind === 'roof') e.polygon.forEach((q, i) => run(q, e.polygon[(i + 1) % e.polygon.length]!));
    else if (e.kind === 'railing') e.path.slice(1).forEach((q, i) => run(e.path[i]!, q));
    else if (e.kind === 'column') m.ends.push(e.position);
  }
  // Outer corners of the house help when tracing round it.
  for (const r of levelGeom(p, levelId).footprint) r.outer.forEach((q, i) => run(q, r.outer[(i + 1) % r.outer.length]!));
  if (p.levels.reduce((a, b) => (b.elevation < a.elevation ? b : a)).id === levelId) p.site.boundary.forEach((q, i) => run(q, p.site.boundary[(i + 1) % p.site.boundary.length]!));
  by.set(key, m);
  return m;
}

const nearest = (list: readonly Vec2[], p: Vec2, tol: number): Vec2 | null => {
  let best: Vec2 | null = null;
  let d = tol;
  for (const q of list) {
    const k = dist(p, q);
    if (k < d) {
      d = k;
      best = q;
    }
  }
  return best;
};

/** Finds the point the user most likely means: a corner, a wall, a straight angle, a line-up with something else, or the grid. */
export function snapPoint(p: Project, levelId: Id, at: Vec2, o: PointOptions): PointSnap {
  if (o.off) return { p: at, kind: 'free', guides: [] };
  const m = marks(p, levelId, o.ignore);
  const ends = o.extra ? [...o.extra, ...m.ends] : m.ends;
  const { tol, from } = o;
  if (!o.strict || !from) {
    const e = nearest(ends, at, tol * 1.2);
    if (e) return { p: e, kind: 'end', guides: from ? angleGuide(from, e) : [] };
    const near = m.lines.filter((l) => nearestOnSegment(at, l.a, l.b).distance < tol * 1.5);
    for (let i = 0; i < near.length && near.length < 12; i++) for (let j = i + 1; j < near.length; j++) {
      const x = segmentCross(near[i]!.a, near[i]!.b, near[j]!.a, near[j]!.b);
      if (x && dist(x.point, at) < tol * 1.2) return { p: x.point, kind: 'cross', guides: [] };
    }
    const c = nearest(m.mids, at, tol);
    if (c) return { p: c, kind: 'mid', guides: [] };
  }

  if (from && dist(from, at) > 1e-3) {
    // Straight up, across, diagonal, or square to the walls that meet at the start.
    const now = angleOf(sub(at, from));
    const step = o.strict ? rad(15) : rad(45);
    const wants = [Math.round(now / step) * step];
    if (!o.strict) for (const l of m.lines) {
      if (nearestOnSegment(from, l.a, l.b).distance > 0.02) continue;
      const a = angleOf(sub(l.b, l.a));
      wants.push(...[0, 1, 2, 3].map((k) => a + (k * Math.PI) / 2));
    }
    let ray: Vec2 | null = null;
    let least = o.strict ? Infinity : Math.max(rad(2.2), Math.min(rad(7), tol / dist(from, at)));
    for (const a of wants) {
      const off = Math.abs(Math.atan2(Math.sin(a - now), Math.cos(a - now)));
      if (off < least) {
        least = off;
        ray = fromAngle(a);
      }
    }
    if (ray) {
      const along = dot(sub(at, from), ray);
      const flat = mad(from, ray, along);
      const guides = angleGuide(from, flat);
      let best: { t: number; g: Guide[]; kind: SnapKind } | null = null;
      let d = tol * 1.3;
      const consider = (t: number, g: Guide[], kind: SnapKind): void => {
        if (t > 0.02 && Math.abs(t - along) < d) {
          d = Math.abs(t - along);
          best = { t, g, kind };
        }
      };
      for (const l of m.lines) {
        const x = lineCross(from, ray, l.a, norm(sub(l.b, l.a)));
        if (x && nearestOnSegment(x, l.a, l.b).distance < 1e-6) consider(dot(sub(x, from), ray), [], 'wall');
      }
      if (!best) for (const q of ends) {
        // Level with a corner further away.
        const t = dot(sub(q, from), ray);
        const foot = mad(from, ray, t);
        if (dist(foot, q) > 0.05) consider(t, [{ a: q, b: foot }], 'align');
      }
      const hit = best as { t: number; g: Guide[]; kind: SnapKind } | null;
      if (hit) return { p: mad(from, ray, hit.t), kind: hit.kind, guides: [...guides, ...hit.g] };
      const t = o.grid > 0 ? Math.max(o.grid, round(along, o.grid)) : along;
      return { p: mad(from, ray, t), kind: 'angle', guides };
    }
  }

  let line: { q: Vec2; d: number; l: { a: Vec2; b: Vec2 } } | null = null;
  for (const l of m.lines) {
    const n = nearestOnSegment(at, l.a, l.b);
    if (n.distance < tol && (!line || n.distance < line.d)) line = { q: n.point, d: n.distance, l };
  }
  if (line) {
    // Whole steps from the end of the wall.
    const d = norm(sub(line.l.b, line.l.a));
    const t = dot(sub(line.q, line.l.a), d);
    const s = o.grid > 0 ? round(t, o.grid) : t;
    return { p: mad(line.l.a, d, clamp(s, 0, dist(line.l.a, line.l.b))), kind: 'wall', guides: [] };
  }

  const guides: Guide[] = [];
  let x: number | null = null;
  let y: number | null = null;
  let dx = tol;
  let dy = tol;
  let gx: Vec2 | null = null;
  let gy: Vec2 | null = null;
  for (const q of ends) {
    if (Math.abs(q.x - at.x) < dx) {
      dx = Math.abs(q.x - at.x);
      x = q.x;
      gx = q;
    }
    if (Math.abs(q.y - at.y) < dy) {
      dy = Math.abs(q.y - at.y);
      y = q.y;
      gy = q;
    }
  }
  const g = (v: number): number => (o.grid > 0 ? round(v, o.grid) : v);
  const out = { x: x ?? g(at.x), y: y ?? g(at.y) };
  if (gx) guides.push({ a: gx, b: out });
  if (gy) guides.push({ a: gy, b: out });
  return { p: out, kind: guides.length ? 'align' : o.grid > 0 ? 'grid' : 'free', guides };
}

const angleGuide = (from: Vec2, to: Vec2): Guide[] => {
  const d = sub(to, from);
  const a = Math.abs(deg(Math.atan2(d.y, d.x))) % 90;
  return Math.min(a, 90 - a) < 0.05 && dist(from, to) > 0.05 ? [{ a: from, b: to }] : [];
};

export interface ItemSnap {
  position: Vec2;
  rotation: number;
  guides: Guide[];
  /** Whether it now stands against a wall. */
  wall: Id | null;
  /** Room it is in, if any. */
  hits: boolean;
}

/** Pieces that belong with their back to a wall. */
export function clings(type: string): boolean {
  const d = itemDef(type);
  if (!d || d.flat || d.mount === 'ceiling' || d.mount === 'surface') return false;
  if (d.mount === 'wall') return true;
  if (d.outdoor || ['Tables', 'Plants', 'Vehicles', 'Outdoor'].includes(d.group)) return ['console', 'desk', 'dressing-table'].includes(type);
  if (d.group === 'Leisure') return false;
  if (d.group === 'Seating') return ['sofa', 'sofa-corner', 'sofa-classic', 'sofa-wood', 'bench', 'diwan'].includes(type);
  return !['kitchen-island', 'rug', 'toilet-paper', 'laundry-basket', 'bathtub', 'crib'].includes(type);
}

const facesNear = (g: LevelGeom, p: Vec2, r: number): { f: WallFace; d: Vec2; out: Vec2; s: number; off: number; len: number }[] => {
  const list: { f: WallFace; d: Vec2; out: Vec2; s: number; off: number; len: number }[] = [];
  for (const q of g.groups) {
    if (q.base > 1.5) continue;
    for (const f of q.faces) {
      const len = dist(f.p0, f.p1);
      if (len < 0.12) continue;
      const d = norm(sub(f.p1, f.p0));
      const out = { x: d.y, y: -d.x };
      const s = dot(sub(p, f.p0), d);
      const off = dot(sub(p, f.p0), out);
      if (off > -0.35 && off < r && s > -0.4 && s < len + 0.4) list.push({ f, d, out, s, off, len });
    }
  }
  return list;
};

/** Fits a piece in among walls and other pieces. `turn` lets it face away from the wall it is put against. */
export function snapItem(p: Project, levelId: Id, it: { type: string; size: Vec3; rotation: number; z?: number; id?: Id }, at: Vec2, o: { tol: number; grid: number; turn: boolean; off?: boolean; ignore?: ReadonlySet<Id> }): ItemSnap {
  const def = itemDef(it.type);
  const g = levelGeom(p, levelId);
  let rotation = it.rotation;
  let pos = at;
  let wall: Id | null = null;
  const guides: Guide[] = [];
  const [w, d] = it.size;
  const held = { u: false, v: false };
  const done = (): ItemSnap => ({ position: pos, rotation: norm360(rotation), guides, wall, hits: overlaps(p, levelId, { ...it, position: pos, rotation }, o.ignore) });
  if (o.off) return done();

  const free = def?.mount === 'ceiling' || def?.flat;
  if (!free) {
    const reach = def?.mount === 'wall' ? Infinity : d / 2 + Math.max(0.28, o.tol * 2.5);
    const faces = facesNear(g, at, reach).filter((f) => f.off > -0.3);
    const best = o.turn && clings(it.type) ? faces.sort((a, b) => a.off - b.off)[0] : undefined;
    if (best) {
      rotation = deg(Math.atan2(best.out.x, -best.out.y));
      const lo = w / 2;
      const hi = best.len - w / 2;
      let s = best.s;
      // Slides into a corner when close to one.
      if (Math.abs(s - lo) < Math.max(0.12, o.tol)) s = lo;
      else if (Math.abs(s - hi) < Math.max(0.12, o.tol)) s = hi;
      else if (Math.abs(s - best.len / 2) < o.tol) {
        s = best.len / 2;
        const c = mad(best.f.p0, best.d, s);
        guides.push({ a: c, b: mad(c, best.out, Math.min(3, d + 0.6)) });
      } else if (o.grid > 0) s = round(s - lo, o.grid) + lo;
      if (hi > lo) s = clamp(s, lo - 0.001, hi + 0.001);
      pos = mad(mad(best.f.p0, best.d, s), best.out, d / 2 + (def?.mount === 'wall' ? 0 : 0.01));
      wall = best.f.wallId;
      return done();
    }
    // Not turned to a wall: still slides flush against any that is parallel to a side.
    const r = rad(rotation);
    for (const [axis, half, key] of [[fromAngle(r), w / 2, 'u'], [fromAngle(r + Math.PI / 2), d / 2, 'v']] as const) {
      let least = Math.max(0.05, o.tol);
      let shift = 0;
      for (const f of facesNear(g, at, half + 0.6)) {
        const k = dot(f.out, axis);
        if (Math.abs(k) < 0.999) continue;
        const gap = f.off - half;
        if (Math.abs(gap) < least) {
          least = Math.abs(gap);
          shift = -gap * Math.sign(k);
          held[key] = true;
          wall = f.f.wallId;
        }
      }
      if (held[key]) pos = mad(pos, axis, shift);
    }
  }

  // Line up with other pieces and with the middle of the room.
  const r = rad(rotation);
  const u = fromAngle(r);
  const v = perp(u);
  const room = g.rooms.find((q) => pointInRegion(pos, q.region));
  const here = { u: dot(pos, u), v: dot(pos, v) };
  const targets: { key: 'u' | 'v'; at: number; from: Vec2 }[] = [];
  const add2 = (c: Vec2, hw: number, hd: number): void => {
    for (const k of [-1, 0, 1]) {
      const pu = mad(c, u, k * hw);
      const pv = mad(c, v, k * hd);
      targets.push({ key: 'u', at: dot(pu, u), from: pu }, { key: 'v', at: dot(pv, v), from: pv });
    }
  };
  for (const id in p.entities) {
    const e = p.entities[id]!;
    if (e.levelId !== levelId || id === it.id || o.ignore?.has(id) || e.hidden) continue;
    if (e.kind === 'item') {
      if (dist(e.position, pos) > 7 || (room && !pointInRegion(e.position, room.region))) continue;
      const turn = Math.abs(norm360(e.rotation - rotation) % 90);
      if (Math.min(turn, 90 - turn) > 0.5) continue;
      const side = Math.round(norm360(e.rotation - rotation) / 90) % 2 === 1;
      add2(e.position, (side ? e.size[1] : e.size[0]) / 2, (side ? e.size[0] : e.size[1]) / 2);
    }
  }
  if (room) targets.push({ key: 'u', at: dot(room.center, u), from: room.center }, { key: 'v', at: dot(room.center, v), from: room.center });
  for (const key of ['u', 'v'] as const) {
    if (held[key]) continue;
    const axis = key === 'u' ? u : v;
    const half = key === 'u' ? w / 2 : d / 2;
    let least = o.tol * 0.8;
    let hit: { shift: number; from: Vec2; edge: number } | null = null;
    for (const t of targets) {
      if (t.key !== key) continue;
      for (const edge of [0, -1, 1]) {
        const gap = t.at - (here[key] + edge * half);
        if (Math.abs(gap) < least - (edge === 0 ? 0 : 0.004)) {
          least = Math.abs(gap);
          hit = { shift: gap, from: t.from, edge };
        }
      }
    }
    if (hit) {
      pos = mad(pos, axis, hit.shift);
      guides.push({ a: hit.from, b: mad(pos, axis, hit.edge * half) });
    } else if (o.grid > 0) {
      const now = dot(pos, axis);
      pos = mad(pos, axis, round(now, o.grid) - now);
    }
  }
  return done();
}

const solid = (type: string): boolean => {
  const d = itemDef(type);
  return !!d && !d.flat && d.mount !== 'ceiling';
};

/** Whether a piece runs into a wall or another piece. */
export function overlaps(p: Project, levelId: Id, it: { type: string; size: Vec3; position: Vec2; rotation: number; z?: number; id?: Id }, ignore?: ReadonlySet<Id>): boolean {
  if (!solid(it.type)) return false;
  const ring = orientedRect(it.position, it.size[0], it.size[1], rad(it.rotation));
  const z0 = it.z ?? itemDef(it.type)?.z ?? 0;
  const z1 = z0 + it.size[2];
  for (const id in p.entities) {
    const e: Entity = p.entities[id]!;
    if (e.kind !== 'item' || e.levelId !== levelId || id === it.id || ignore?.has(id) || e.hidden || !solid(e.type)) continue;
    if (e.z >= z1 - 0.02 || e.z + e.size[2] <= z0 + 0.02 || dist(e.position, it.position) > (Math.hypot(...e.size.slice(0, 2)) + Math.hypot(it.size[0], it.size[1])) / 2) continue;
    // Chairs are meant to go under tables, and small things on top of big ones.
    const pair = [itemDef(e.type)?.group, itemDef(it.type)?.group];
    if (pair.includes('Seating') && (pair.includes('Tables') || pair.includes('Study') || pair.includes('Kitchen'))) continue;
    if (itemDef(e.type)?.mount === 'surface' || itemDef(it.type)?.mount === 'surface') continue;
    if (convexOverlap(ring, orientedRect(e.position, e.size[0], e.size[1], rad(e.rotation)), 0.015)) return true;
  }
  for (const w of levelGeom(p, levelId).walls.values()) {
    if (w.wall.role === 'divider' || w.base > z1) continue;
    if (convexOverlap(ring, w.outline.length === 6 ? [w.startRight, w.endRight, w.endLeft, w.startLeft] : w.outline, 0.02)) return true;
  }
  return false;
}

/** Clear distances from the sides of a piece to the walls around it, for the figures shown while it moves. */
export function gaps(p: Project, levelId: Id, it: Pick<Item, 'position' | 'rotation' | 'size'>): Guide[] {
  const g = levelGeom(p, levelId);
  const out: Guide[] = [];
  const r = rad(it.rotation);
  for (let k = 0; k < 4; k++) {
    const d = fromAngle(r + (k * Math.PI) / 2);
    const from = mad(it.position, d, (k % 2 ? it.size[1] : it.size[0]) / 2);
    let best = 12;
    for (const q of g.groups) for (const f of q.faces) {
      const e = sub(f.p1, f.p0);
      const den = cross(d, e);
      if (Math.abs(den) < 1e-9) continue;
      const a = sub(f.p0, from);
      const t = cross(a, e) / den;
      const u = cross(a, d) / den;
      if (t > -0.02 && t < best && u >= 0 && u <= 1) best = t;
    }
    if (best < 12 && best > 0.02) out.push({ a: from, b: mad(from, d, best) });
  }
  return out;
}

/** Best wall for a door or window near a point. */
export function wallAt(p: Project, levelId: Id, at: Vec2, reach: number): { wallId: Id; t: number; side: 1 | -1; length: number; thickness: number } | null {
  let best: { wallId: Id; t: number; side: 1 | -1; length: number; thickness: number } | null = null;
  let least = Infinity;
  for (const w of levelGeom(p, levelId).walls.values()) {
    if (w.wall.role === 'divider' || w.wall.role === 'parapet') continue;
    const n = nearestOnSegment(at, w.wall.a, w.wall.b);
    const over = n.distance - w.half;
    if (over < reach && over < least) {
      least = over;
      best = { wallId: w.wall.id, t: n.t * w.length, side: dot(sub(at, n.point), w.normal) >= 0 ? 1 : -1, length: w.length, thickness: w.half * 2 };
    }
  }
  return best;
}

/** Slides an opening along its wall to a place where it fits and lines up well. */
export function snapOpening(p: Project, wallId: Id, t: number, width: number, o: { tol: number; grid: number; ignore?: Id; off?: boolean }): { t: number; fits: boolean; guides: Guide[] } {
  const w = p.entities[wallId];
  if (w?.kind !== 'wall') return { t, fits: false, guides: [] };
  const len = dist(w.a, w.b);
  const dir = norm(sub(w.b, w.a));
  const others = Object.values(p.entities).filter((e): e is Extract<Entity, { kind: 'opening' }> => e.kind === 'opening' && e.wallId === wallId && e.id !== o.ignore);
  const guides: Guide[] = [];
  let at = t;
  if (!o.off) {
    const wanted: { t: number; g?: Guide }[] = [{ t: len / 2, g: { a: mad(mad(w.a, dir, len / 2), perp(dir), 0.7), b: mad(mad(w.a, dir, len / 2), perp(dir), -0.7) } }];
    // Straight across from an opening in a facing wall.
    for (const e of Object.values(p.entities)) {
      if (e.kind !== 'opening' || e.wallId === wallId || e.levelId !== w.levelId) continue;
      const q = p.entities[e.wallId];
      if (q?.kind !== 'wall') continue;
      const qd = norm(sub(q.b, q.a));
      if (Math.abs(cross(dir, qd)) > 0.02) continue;
      const c = mad(q.a, qd, e.t);
      wanted.push({ t: dot(sub(c, w.a), dir), g: { a: c, b: mad(w.a, dir, dot(sub(c, w.a), dir)) } });
    }
    let least = o.tol;
    let hit: { t: number; g?: Guide } | null = null;
    for (const c of wanted) if (Math.abs(c.t - t) < least) {
      least = Math.abs(c.t - t);
      hit = c;
    }
    if (hit) {
      at = hit.t;
      if (hit.g) guides.push(hit.g);
    } else if (o.grid > 0) at = round(t - width / 2, o.grid) + width / 2;
  }
  const half = width / 2;
  if (len > width + 0.06) at = clamp(at, half + 0.03, len - half - 0.03);
  // Pushed aside by neighbours when there is room next to them.
  const clash = (x: number): boolean => others.some((e) => Math.abs(e.t - x) < (e.width + width) / 2 + 0.02);
  if (clash(at)) {
    const spots = others.flatMap((e) => [e.t - (e.width + width) / 2 - 0.05, e.t + (e.width + width) / 2 + 0.05]).filter((x) => x >= half && x <= len - half && !clash(x)).sort((a, b) => Math.abs(a - t) - Math.abs(b - t));
    if (spots[0] !== undefined && Math.abs(spots[0] - t) < 0.8) at = spots[0];
  }
  return { t: at, fits: len > width + 0.04 && !clash(at), guides };
}

