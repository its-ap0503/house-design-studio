import { stairLayout } from '@/build/stairs';
import { wallHalf } from '@/geometry/level';
import { type Box2, bounds, orientedRect, placeRing } from '@/geometry/polygon';
import { add, clamp, cross, dist, dot, lineCross, mad, mid, nearestOnSegment, norm, norm360, perp, rad, rotateAround, same, sub } from '@/geometry/vec';
import { newId } from './ids';
import type { Entity, Id, Level, Opening, Project, Vec2, Wall } from './types';

/** Two wall ends closer than this belong to one corner, m. */
export const JOINT = 0.03;

export const wallsOf = (p: Project, levelId: Id): Wall[] => Object.values(p.entities).filter((e): e is Wall => e.kind === 'wall' && e.levelId === levelId);
export const openingsOf = (p: Project, wallId: Id): Opening[] => Object.values(p.entities).filter((e): e is Opening => e.kind === 'opening' && e.wallId === wallId);
export const get = <K extends Entity['kind']>(p: Project, id: Id, kind: K): Extract<Entity, { kind: K }> | undefined => {
  const e = p.entities[id];
  return e?.kind === kind ? (e as Extract<Entity, { kind: K }>) : undefined;
};

/** Writes new ends to a wall and keeps its openings where they stand in the room, as far as they still fit. */
function setEnds(p: Project, was: Wall, a: Vec2, b: Vec2): void {
  const w = get(p, was.id, 'wall');
  if (!w || dist(a, b) < 0.05) return;
  const d0 = norm(sub(was.b, was.a));
  const d1 = norm(sub(b, a));
  const len = dist(a, b);
  w.a = { x: a.x, y: a.y };
  w.b = { x: b.x, y: b.y };
  for (const o of openingsOf(p, w.id)) {
    const place = mad(was.a, d0, o.t);
    // Same direction: hold the opening in place. Turned wall: keep its share of the length.
    const t = dot(d0, d1) > 0.999 ? dot(sub(place, a), d1) : (o.t / dist(was.a, was.b)) * len;
    o.t = clamp(t, Math.min(len / 2, o.width / 2 + 0.05), Math.max(len / 2, len - o.width / 2 - 0.05));
  }
}

/** Moves walls and stretches everything joined to them. `base` is the project before the drag began. */
export function moveWalls(p: Project, base: Project, ids: readonly Id[], delta: Vec2): void {
  const moving = new Set(ids);
  const moved = ids.map((id) => get(base, id, 'wall')).filter((w) => w !== undefined);
  for (const levelId of new Set(moved.map((w) => w.levelId))) {
    const here = moved.filter((w) => w.levelId === levelId);
    const others = wallsOf(base, levelId).filter((w) => !moving.has(w.id));
    for (const w of here) {
      const dir = norm(sub(w.b, w.a));
      const end = (q: Vec2): Vec2 => {
        const shifted = add(q, delta);
        // An end that butts into the side of a standing wall slides along it.
        for (const o of others) {
          if (o.role === 'parapet' || dist(q, o.a) < JOINT || dist(q, o.b) < JOINT) continue;
          const near = nearestOnSegment(q, o.a, o.b);
          if (near.distance > wallHalf(o) + 0.02) continue;
          const hit = lineCross(shifted, dir, o.a, norm(sub(o.b, o.a)));
          if (hit && nearestOnSegment(hit, o.a, o.b).distance < 0.5) return hit;
        }
        return shifted;
      };
      setEnds(p, w, end(w.a), end(w.b));
    }
    for (const o of others) {
      const od = norm(sub(o.b, o.a));
      const follow = (q: Vec2): Vec2 => {
        for (const w of here) if (dist(q, w.a) < JOINT || dist(q, w.b) < JOINT) return add(q, delta);
        for (const w of here) {
          const near = nearestOnSegment(q, w.a, w.b);
          if (near.distance > wallHalf(w) + 0.02) continue;
          return lineCross(q, od, add(w.a, delta), norm(sub(w.b, w.a))) ?? add(q, delta);
        }
        return q;
      };
      const a = follow(o.a);
      const b = follow(o.b);
      if (a !== o.a || b !== o.b) setEnds(p, o, a, b);
    }
  }
}

/** Moves a corner: every wall end that meets there comes along. */
export function moveNode(p: Project, base: Project, levelId: Id, from: Vec2, to: Vec2): void {
  for (const w of wallsOf(base, levelId)) {
    const a = dist(w.a, from) < JOINT;
    const b = dist(w.b, from) < JOINT;
    if (a || b) setEnds(p, w, a ? to : w.a, b ? to : w.b);
  }
}

/** Ways a wall may slide: along its own normal when it is joined to others, freely when it stands alone. */
export function isJoined(p: Project, w: Wall): boolean {
  return wallsOf(p, w.levelId).some((o) => o.id !== w.id && [w.a, w.b].some((q) => nearestOnSegment(q, o.a, o.b).distance < wallHalf(o) + 0.02));
}

/** Parts of the frame, sockets and taps that are moved or copied on their own belong to the user from then on. Together with the house they stay with the app. */
function keepByHand(p: Project, ids: readonly Id[]): void {
  const list = ids.map((id) => p.entities[id]);
  if (!list.every((e) => e?.kind === 'column' || e?.kind === 'beam' || e?.kind === 'footing' || e?.kind === 'service')) return;
  for (const e of list as Extract<Entity, { auto?: boolean }>[]) if (e.auto && !e.locked) delete e.auto;
}

const ADJUST = (q: Vec2, f: (v: Vec2) => Vec2): Vec2 => f(q);

/** Applies a rigid movement (and optional mirror) to entities. `turn` is in degrees. */
function transform(p: Project, base: Project, ids: readonly Id[], f: (v: Vec2) => Vec2, turn: (deg: number) => number, mirror: boolean): void {
  keepByHand(p, ids);
  for (const id of ids) {
    const was = base.entities[id];
    const e = p.entities[id];
    if (!was || !e || e.locked) continue;
    switch (was.kind) {
      case 'wall':
      case 'beam':
      case 'dimension':
      case 'section': {
        const t = e as typeof was;
        t.a = ADJUST(was.a, f);
        t.b = ADJUST(was.b, f);
        break;
      }
      case 'slab':
      case 'roof': {
        const t = e as typeof was;
        t.polygon = was.polygon.map(f);
        if (mirror) t.polygon.reverse();
        if (was.kind === 'slab' && was.holes) (t as typeof was).holes = was.holes.map((h) => h.map(f));
        if (was.kind === 'roof' && was.direction !== undefined) (t as typeof was).direction = norm360(turn(was.direction));
        break;
      }
      case 'railing':
        (e as typeof was).path = was.path.map(f);
        break;
      case 'item': {
        const t = e as typeof was;
        t.position = f(was.position);
        t.rotation = norm360(turn(was.rotation));
        if (mirror) t.mirrored = !was.mirrored;
        break;
      }
      case 'column':
      case 'footing':
      case 'service':
      case 'underlay':
      case 'text': {
        const t = e as typeof was;
        t.position = f(was.position);
        t.rotation = norm360(turn(was.rotation));
        break;
      }
      case 'stair': {
        const t = e as typeof was;
        t.position = f(was.position);
        t.rotation = norm360(mirror ? 180 + turn(was.rotation) : turn(was.rotation));
        if (mirror) t.turn = was.turn === 'left' ? 'right' : 'left';
        break;
      }
      case 'room':
        (e as typeof was).seed = f(was.seed);
        break;
      case 'opening':
        break;
    }
  }
}

export function translate(p: Project, base: Project, ids: readonly Id[], delta: Vec2): void {
  const walls = ids.filter((id) => base.entities[id]?.kind === 'wall' && !base.entities[id]?.locked);
  if (walls.length) moveWalls(p, base, walls, delta);
  transform(p, base, ids.filter((id) => base.entities[id]?.kind !== 'wall'), (v) => add(v, delta), (r) => r, false);
}

export function rotateBy(p: Project, base: Project, ids: readonly Id[], centre: Vec2, deg: number): void {
  transform(p, base, ids, (v) => rotateAround(v, centre, rad(deg)), (r) => r + deg, false);
}

/** Mirrors left to right about an upright line through `x`, or top to bottom about `y`. */
export function flip(p: Project, base: Project, ids: readonly Id[], centre: Vec2, axis: 'x' | 'y'): void {
  if (axis === 'x') transform(p, base, ids, (v) => ({ x: 2 * centre.x - v.x, y: v.y }), (r) => -r, true);
  else transform(p, base, ids, (v) => ({ x: v.x, y: 2 * centre.y - v.y }), (r) => 180 - r, true);
  // Openings sit at distances from the wall's start, which stays put, but swing the other way round.
  for (const id of ids) {
    const o = get(p, id, 'opening');
    if (o && ids.includes(o.wallId)) o.flipSide = !o.flipSide;
  }
}

/** Deletes entities and whatever cannot exist without them. */
export function remove(p: Project, ids: readonly Id[]): Id[] {
  const gone = new Set(ids.filter((id) => p.entities[id] && !p.entities[id]!.locked));
  for (const e of Object.values(p.entities)) {
    if (e.kind === 'opening' && gone.has(e.wallId)) gone.add(e.id);
    if (e.kind === 'footing' && e.columns?.length && e.columns.every((c) => gone.has(c))) gone.add(e.id);
  }
  for (const id of gone) delete p.entities[id];
  for (const e of Object.values(p.entities)) {
    if (e.kind === 'room' && e.accentWalls?.some((w) => gone.has(w))) e.accentWalls = e.accentWalls.filter((w) => !gone.has(w));
    if (e.kind === 'service' && e.link?.some((l) => gone.has(l))) e.link = e.link.filter((l) => !gone.has(l));
    if (e.kind === 'footing' && e.columns?.some((c) => gone.has(c))) e.columns = e.columns.filter((c) => !gone.has(c));
  }
  return [...gone];
}

/** Copies entities into a project, keeping the links between them. Returns the new ids. */
export function paste(p: Project, source: readonly Entity[], delta: Vec2, levelId?: Id): Id[] {
  const map = new Map(source.map((e) => [e.id, newId(e.kind[0])]));
  const groups = new Map<Id, Id>();
  const out: Id[] = [];
  for (const s of source) {
    if (s.kind === 'opening' && !map.has(s.wallId)) {
      // A lone door goes back into the wall it came from, next to the original.
      const w = get(p, s.wallId, 'wall');
      if (!w || (levelId && w.levelId !== levelId)) continue;
      const o = structuredClone(s) as Opening;
      o.id = map.get(s.id)!;
      const len = dist(w.a, w.b);
      o.t = s.t + s.width + 0.3 <= len - s.width / 2 ? s.t + s.width + 0.3 : Math.max(s.width / 2, s.t - s.width - 0.3);
      p.entities[o.id] = o;
      out.push(o.id);
      continue;
    }
    const e = structuredClone(s) as Entity;
    e.id = map.get(s.id)!;
    if (levelId) e.levelId = levelId;
    if (e.groupId) {
      if (!groups.has(e.groupId)) groups.set(e.groupId, newId('g'));
      e.groupId = groups.get(e.groupId);
    }
    if (e.kind === 'opening') e.wallId = map.get(e.wallId)!;
    if (e.kind === 'footing' && e.columns) e.columns = e.columns.map((c) => map.get(c)).filter((c) => c !== undefined);
    if (e.kind === 'room' && e.accentWalls) e.accentWalls = e.accentWalls.map((w) => map.get(w)).filter((w) => w !== undefined);
    if (e.kind === 'service' && e.link) e.link = e.link.map((w) => map.get(w)).filter((w) => w !== undefined);
    p.entities[e.id] = e;
    out.push(e.id);
  }
  keepByHand(p, out);
  if (delta.x || delta.y) {
    const base = { ...p, entities: structuredClone(Object.fromEntries(out.map((id) => [id, JSON.parse(JSON.stringify(p.entities[id])) as Entity]))) } as Project;
    transform(p, base, out, (v) => add(v, delta), (r) => r, false);
  }
  return out;
}

/** Outline of an entity on the plan. Empty for things without an area of their own, such as rooms. */
export function outline(p: Project, e: Entity): Vec2[] {
  switch (e.kind) {
    case 'wall': {
      const n = perp(norm(sub(e.b, e.a)));
      const h = Math.max(0.03, wallHalf(e));
      return [mad(e.a, n, -h), mad(e.b, n, -h), mad(e.b, n, h), mad(e.a, n, h)];
    }
    case 'opening': {
      const w = get(p, e.wallId, 'wall');
      if (!w) return [];
      const d = norm(sub(w.b, w.a));
      return orientedRect(mad(w.a, d, e.t), e.width, Math.max(0.1, w.thickness + 0.02), Math.atan2(d.y, d.x));
    }
    case 'item':
      return orientedRect(e.position, e.size[0], e.size[1], rad(e.rotation));
    case 'column':
      return orientedRect(e.position, e.width, e.depth, rad(e.rotation));
    case 'footing':
      return orientedRect(e.position, e.width, e.length, rad(e.rotation));
    case 'slab':
    case 'roof':
      return e.polygon;
    case 'stair': {
      const level = p.levels.find((l) => l.id === e.levelId);
      const l = stairLayout(e, e.rise ?? level?.height ?? 3);
      return l.footprint;
    }
    case 'beam': {
      const n = perp(norm(sub(e.b, e.a)));
      return [mad(e.a, n, -e.width / 2), mad(e.b, n, -e.width / 2), mad(e.b, n, e.width / 2), mad(e.a, n, e.width / 2)];
    }
    case 'underlay':
      return placeRing(orientedRect({ x: 0, y: 0 }, e.pixelWidth * e.scale, e.pixelHeight * e.scale, 0), e.position, rad(e.rotation));
    case 'service':
      return orientedRect(e.position, 0.2, 0.2, 0);
    case 'railing':
    case 'room':
    case 'dimension':
    case 'text':
    case 'section':
      return [];
  }
}

/** Points that say where an entity is, for boxes and centres. */
export function extent(p: Project, e: Entity): Vec2[] {
  const o = outline(p, e);
  if (o.length) return o;
  if (e.kind === 'railing') return e.path;
  if (e.kind === 'dimension' || e.kind === 'section') return [e.a, e.b];
  if (e.kind === 'text') return [e.position];
  if (e.kind === 'room') return [e.seed];
  return [];
}

export function boundsOf(p: Project, ids: readonly Id[]): Box2 | null {
  const pts = ids.flatMap((id) => (p.entities[id] ? extent(p, p.entities[id]!) : []));
  return pts.length ? bounds(pts) : null;
}

export const centreOf = (b: Box2): Vec2 => ({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 });

/** Joins two walls that run on from each other into one. */
export function mergeWalls(p: Project, one: Id, two: Id): boolean {
  const a = get(p, one, 'wall');
  const b = get(p, two, 'wall');
  if (!a || !b || a.levelId !== b.levelId) return false;
  const d = norm(sub(a.b, a.a));
  if (Math.abs(cross(d, norm(sub(b.b, b.a)))) > 0.01) return false;
  const ends = [a.a, a.b, b.a, b.b];
  const pairs = [[a.a, b.a], [a.a, b.b], [a.b, b.a], [a.b, b.b]] as const;
  if (!pairs.some(([x, y]) => dist(x, y) < JOINT)) return false;
  const s = ends.map((q) => dot(sub(q, a.a), d));
  const lo = ends[s.indexOf(Math.min(...s))]!;
  const hi = ends[s.indexOf(Math.max(...s))]!;
  const start = { ...lo };
  const finish = { ...hi };
  for (const w of [a, b]) {
    const wd = norm(sub(w.b, w.a));
    for (const o of openingsOf(p, w.id)) {
      const at = mad(w.a, wd, o.t);
      o.t = dot(sub(at, start), d);
      if (dot(wd, d) < 0) o.flipSide = !o.flipSide;
      o.wallId = a.id;
    }
  }
  a.a = start;
  a.b = finish;
  delete p.entities[b.id];
  return true;
}

/** Cuts a wall in two at a distance from its start. */
export function splitWall(p: Project, id: Id, t: number): Id | null {
  const w = get(p, id, 'wall');
  if (!w) return null;
  const len = dist(w.a, w.b);
  if (t < 0.1 || t > len - 0.1) return null;
  const at = mad(w.a, norm(sub(w.b, w.a)), t);
  const second = structuredClone(JSON.parse(JSON.stringify(w)) as Wall);
  second.id = newId('w');
  second.a = at;
  p.entities[second.id] = second;
  w.b = { ...at };
  for (const o of openingsOf(p, w.id)) {
    if (o.t > t) {
      o.wallId = second.id;
      o.t = Math.max(o.width / 2, o.t - t);
    }
  }
  for (const e of Object.values(p.entities)) if (e.kind === 'room' && e.accentWalls?.includes(id)) e.accentWalls.push(second.id);
  return second.id;
}

/** Whether an opening fits on a wall without hitting its ends or other openings. */
export function openingFits(p: Project, wall: Wall, t: number, width: number, ignore?: Id): boolean {
  const len = dist(wall.a, wall.b);
  if (t - width / 2 < 0.02 || t + width / 2 > len - 0.02) return false;
  return !openingsOf(p, wall.id).some((o) => o.id !== ignore && Math.abs(o.t - t) < (o.width + width) / 2 + 0.02);
}

const settle = (levels: Level[]): void => {
  levels.sort((a, b) => a.elevation - b.elevation);
  for (let i = 1; i < levels.length; i++) levels[i]!.elevation = Math.round((levels[i - 1]!.elevation + levels[i - 1]!.height) * 1000) / 1000;
};

export function setLevelHeight(p: Project, id: Id, height: number): void {
  const l = p.levels.find((q) => q.id === id);
  if (!l) return;
  l.height = height;
  settle(p.levels);
}

/** Adds a storey above another one, with a copy of its outer walls or of everything on it. */
export function addLevel(p: Project, above: Id, name: string, copy: 'nothing' | 'walls' | 'everything'): Id {
  const i = p.levels.findIndex((l) => l.id === above);
  const from = p.levels[i]!;
  const id = newId('L');
  p.levels.splice(i + 1, 0, { id, name, elevation: from.elevation + from.height, height: from.height, slab: from.slab });
  // Everything above moves up by a storey.
  for (let k = i + 2; k < p.levels.length; k++) p.levels[k]!.elevation += from.height;
  const roofs = Object.values(p.entities).filter((e) => e.kind === 'roof' && e.levelId === from.id);
  for (const r of roofs) r.levelId = id;
  if (copy !== 'nothing') {
    const src = Object.values(p.entities).filter((e) => e.levelId === from.id && e.kind !== 'roof' && e.kind !== 'stair' && e.kind !== 'footing' && !(e.kind === 'slab' && e.use !== 'balcony') && !(e.kind === 'railing' && e.use !== 'railing')
      && (copy === 'everything' || (e.kind === 'wall' && (e.role === 'exterior' || e.role === 'glass')) || e.kind === 'column'
        || (e.kind === 'opening' && ['exterior', 'glass'].includes(get(p, e.wallId, 'wall')?.role ?? '') && !e.style.startsWith('main') && !e.style.startsWith('garage'))));
    paste(p, JSON.parse(JSON.stringify(src)) as Entity[], { x: 0, y: 0 }, id);
  }
  return id;
}

export function removeLevel(p: Project, id: Id): boolean {
  if (p.levels.length < 2) return false;
  const i = p.levels.findIndex((l) => l.id === id);
  const l = p.levels[i];
  if (!l) return false;
  const below = p.levels[i - 1];
  for (const e of Object.values(p.entities)) {
    if (e.levelId !== id) continue;
    if (e.kind === 'roof' && below && i === p.levels.length - 1) e.levelId = below.id;
    else delete p.entities[e.id];
  }
  p.levels.splice(i, 1);
  for (let k = i; k < p.levels.length; k++) p.levels[k]!.elevation -= l.height;
  return true;
}

/** Lines entities up, or spreads them evenly. */
export function align(p: Project, base: Project, ids: readonly Id[], how: 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom' | 'spread-x' | 'spread-y'): void {
  const boxes = ids.map((id) => ({ id, box: boundsOf(base, [id]) })).filter((b): b is { id: Id; box: Box2 } => b.box !== null);
  const all = boundsOf(base, ids);
  if (!all || boxes.length < 2) return;
  if (how === 'spread-x' || how === 'spread-y') {
    const k = how === 'spread-x' ? 'x' : 'y';
    const list = boxes.map((b) => ({ id: b.id, c: centreOf(b.box)[k] })).sort((a, b) => a.c - b.c);
    const first = list[0]!.c;
    const step = (list.at(-1)!.c - first) / (list.length - 1);
    list.forEach((b, i) => translate(p, base, [b.id], k === 'x' ? { x: first + step * i - b.c, y: 0 } : { x: 0, y: first + step * i - b.c }));
    return;
  }
  const c = centreOf(all);
  for (const { id, box } of boxes) {
    const m = centreOf(box);
    const d = {
      left: { x: all.minX - box.minX, y: 0 }, right: { x: all.maxX - box.maxX, y: 0 }, centre: { x: c.x - m.x, y: 0 },
      bottom: { x: 0, y: all.minY - box.minY }, top: { x: 0, y: all.maxY - box.maxY }, middle: { x: 0, y: c.y - m.y },
    }[how];
    translate(p, base, [id], d);
  }
}

export { mid, same };
