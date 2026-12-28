import type { Draft } from 'immer';
import { itemDef } from '@/catalog/items';
import type { InteriorStyle } from '@/catalog/styles';
import { furnishRoom } from '@/design/furnish';
import { applyInterior } from '@/design/style';
import { levelGeom } from '@/geometry/level';
import { orientedRect, pointInRegion, pointInRing } from '@/geometry/polygon';
import { cross, dist, dot, mad, norm, rad, sub } from '@/geometry/vec';
import { align, boundsOf, centreOf, flip, get, mergeWalls, paste, remove, rotateBy, translate, wallsOf } from '@/model/edit';
import { newWall } from '@/model/create';
import { newId } from '@/model/ids';
import type { Entity, Id, Item, MaterialRef, Project, Tier, Vec2, WallRole } from '@/model/types';
import { edit, getState, setState, toast } from './store';

/** Pieces that stand on another piece and go wherever it goes. */
export function riders(p: Project, ids: readonly Id[]): Id[] {
  const out = new Set<Id>();
  for (const id of ids) {
    const base = p.entities[id];
    if (base?.kind !== 'item' || itemDef(base.type)?.mount === 'ceiling' || itemDef(base.type)?.flat) continue;
    const ring = orientedRect(base.position, base.size[0], base.size[1], rad(base.rotation));
    for (const e of Object.values(p.entities)) {
      if (e.kind !== 'item' || e.id === id || e.levelId !== base.levelId || ids.includes(e.id)) continue;
      const def = itemDef(e.type);
      if (def?.mount !== 'surface' && e.z < 0.25) continue;
      if (def?.mount === 'ceiling' || def?.mount === 'wall') continue;
      if (Math.abs(e.z - base.z - base.size[2]) < base.size[2] * 0.45 + 0.05 && pointInRing(e.position, ring)) out.add(e.id);
    }
  }
  return [...out];
}

/** Height of the top of whatever stands at a point, for things put onto tables and shelves. */
export function surfaceAt(p: Project, levelId: Id, at: Vec2, ignore?: Id): number {
  let top = 0;
  for (const e of Object.values(p.entities)) {
    if (e.kind !== 'item' || e.levelId !== levelId || e.id === ignore) continue;
    const d = itemDef(e.type);
    if (!d || d.flat || d.mount === 'ceiling' || d.mount === 'surface' || !['Tables', 'Storage', 'Kitchen', 'Study', 'Bathroom'].includes(d.group) || e.size[2] > 1.4) continue;
    if (pointInRing(at, orientedRect(e.position, e.size[0], e.size[1], rad(e.rotation)))) top = Math.max(top, e.z + e.size[2]);
  }
  return top;
}

/** Adds a wall, leaving out the stretches where one already stands. Returns the ids of what was added. */
export function addWall(p: Project, levelId: Id, a: Vec2, b: Vec2, role: WallRole): Id[] {
  const length = dist(a, b);
  if (length < 0.05) return [];
  const d = norm(sub(b, a));
  let free: [number, number][] = [[0, length]];
  for (const w of wallsOf(p, levelId)) {
    if (w.role === 'parapet' !== (role === 'parapet')) continue;
    const wd = norm(sub(w.b, w.a));
    if (Math.abs(cross(d, wd)) > 0.01 || Math.abs(cross(d, sub(w.a, a))) > 0.04) continue;
    const s0 = Math.min(dot(sub(w.a, a), d), dot(sub(w.b, a), d));
    const s1 = Math.max(dot(sub(w.a, a), d), dot(sub(w.b, a), d));
    free = free.flatMap(([x, y]): [number, number][] => (s1 <= x + 0.01 || s0 >= y - 0.01 ? [[x, y]] : [[x, s0], [s1, y]])).filter(([x, y]) => y - x > 0.05);
  }
  return free.map(([x, y]) => {
    const w = newWall(levelId, mad(a, d, x), mad(a, d, y), role);
    p.entities[w.id] = w;
    return w.id;
  });
}

const sel = (): Id[] => getState().selection.filter((id) => getState().project.entities[id]);
const movable = (ids: readonly Id[]): Id[] => ids.filter((id) => !getState().project.entities[id]?.locked);

export function removeSelected(): void {
  const ids = sel();
  if (!ids.length) return;
  const { project } = getState();
  const rooms = ids.filter((id) => project.entities[id]!.kind === 'room');
  const rest = ids.filter((id) => project.entities[id]!.kind !== 'room');
  if (!rest.length && rooms.length) {
    toast('A room goes away when one of its walls does. Select a wall to remove it.');
    return;
  }
  if (rest.every((id) => project.entities[id]!.locked)) {
    toast('This is locked. Unlock it first.');
    return;
  }
  const own = new Set([...rest, ...riders(project, rest)]);
  edit(rest.length > 1 ? `Delete ${rest.length} things` : 'Delete', (p) => void remove(p, [...own]), { select: [] });
}

export function duplicateSelected(): void {
  const ids = sel().filter((id) => getState().project.entities[id]!.kind !== 'room');
  if (!ids.length) return;
  const { project } = getState();
  const all = [...ids, ...riders(project, ids)];
  const b = boundsOf(project, ids);
  const step = b ? Math.min(1, Math.max(0.3, (b.maxX - b.minX) * 0.25)) : 0.5;
  let made: Id[] = [];
  edit('Duplicate', (p) => {
    made = paste(p, all.map((id) => project.entities[id]!), { x: step, y: -step });
  });
  setState({ selection: made.slice(0, ids.length) });
}

export function copySelected(cut = false): void {
  const { project } = getState();
  const ids = sel().filter((id) => project.entities[id]!.kind !== 'room');
  if (!ids.length) return;
  const all = new Set([...ids, ...riders(project, ids)]);
  for (const e of Object.values(project.entities)) if (e.kind === 'opening' && all.has(e.wallId)) all.add(e.id);
  setState({ clipboard: [...all].map((id) => project.entities[id]!) });
  if (cut) edit('Cut', (p) => void remove(p, [...all]), { select: [] });
  else toast(all.size > 1 ? `Copied ${all.size} things` : 'Copied');
}

export function pasteClipboard(at?: Vec2 | null): void {
  const { clipboard, project, levelId } = getState();
  if (!clipboard.length) return;
  const src: Project = { ...project, entities: Object.fromEntries(clipboard.map((e) => [e.id, e])) };
  const b = boundsOf(src, clipboard.filter((e) => e.kind !== 'opening').map((e) => e.id));
  const same = clipboard[0]!.levelId === levelId;
  const c = b && centreOf(b);
  const delta = at && c ? { x: Math.round((at.x - c.x) * 20) / 20, y: Math.round((at.y - c.y) * 20) / 20 } : same ? { x: 0.5, y: -0.5 } : { x: 0, y: 0 };
  let made: Id[] = [];
  edit('Paste', (p) => {
    made = paste(p, clipboard, delta, levelId);
  });
  setState({ selection: made });
}

export function selectAll(): void {
  const { project, levelId } = getState();
  setState({ selection: Object.values(project.entities).filter((e) => e.levelId === levelId && !e.hidden && e.kind !== 'room' && e.kind !== 'opening' && e.kind !== 'underlay').map((e) => e.id) });
}

const middle = (p: Project, ids: readonly Id[]): Vec2 | null => {
  const one = ids.length === 1 ? p.entities[ids[0]!] : null;
  if (one && 'position' in one && one.kind !== 'stair' && one.kind !== 'beam') return one.position;
  const b = boundsOf(p, ids);
  return b && centreOf(b);
};

export function rotateSelected(deg: number): void {
  const { project } = getState();
  const ids = movable(sel()).filter((id) => !['room', 'opening'].includes(project.entities[id]!.kind));
  const c = middle(project, ids);
  if (!c) return;
  edit('Turn', (p) => rotateBy(p, project, [...ids, ...riders(project, ids)], c, deg));
}

export function flipSelected(axis: 'x' | 'y'): void {
  const { project } = getState();
  const ids = movable(sel()).filter((id) => project.entities[id]!.kind !== 'room');
  if (ids.every((id) => project.entities[id]!.kind === 'opening')) {
    edit(axis === 'x' ? 'Swap hinge side' : 'Swap swing', (p) => {
      for (const id of ids) {
        const o = get(p, id, 'opening')!;
        if (axis === 'x') o.flipHand = !o.flipHand;
        else o.flipSide = !o.flipSide;
      }
    });
    return;
  }
  const c = middle(project, ids);
  if (c) edit('Mirror', (p) => flip(p, project, [...ids, ...riders(project, ids)], c, axis));
}

export function nudge(dx: number, dy: number): void {
  const { project } = getState();
  const ids = movable(sel()).filter((id) => project.entities[id]!.kind !== 'room');
  if (!ids.length) return;
  const openings = ids.filter((id) => project.entities[id]!.kind === 'opening');
  edit('Nudge', (p) => {
    for (const id of openings) {
      const o = get(p, id, 'opening')!;
      const w = get(p, o.wallId, 'wall')!;
      const len = dist(w.a, w.b);
      const d = norm(sub(w.b, w.a));
      const t = o.t + dot({ x: dx, y: dy }, d);
      if (t > o.width / 2 && t < len - o.width / 2) o.t = t;
    }
    const base = JSON.parse(JSON.stringify(project)) as Project;
    const rest = ids.filter((id) => !openings.includes(id));
    translate(p, base, [...rest, ...riders(project, rest)], { x: dx, y: dy });
  }, { key: 'nudge' });
}

export function groupSelected(): void {
  const ids = sel();
  if (ids.length < 2) return;
  const g = newId('g');
  edit('Group', (p) => ids.forEach((id) => { p.entities[id]!.groupId = g; }));
  toast('Grouped. Hold Alt to pick one thing out of a group.');
}

export function ungroupSelected(): void {
  edit('Ungroup', (p) => sel().forEach((id) => { delete p.entities[id]!.groupId; }));
}

export function setFlag(flag: 'locked' | 'hidden', on: boolean, ids: readonly Id[] = sel()): void {
  edit(flag === 'locked' ? (on ? 'Lock' : 'Unlock') : on ? 'Hide' : 'Show', (p) => {
    for (const id of ids) if (p.entities[id]) {
      if (on) p.entities[id]![flag] = true;
      else delete p.entities[id]![flag];
    }
  }, flag === 'hidden' && on ? { select: [] } : {});
}

export function alignSelected(how: Parameters<typeof align>[3]): void {
  const { project } = getState();
  edit('Line up', (p) => align(p, project, movable(sel()), how));
}

export function joinWalls(): void {
  const ids = sel();
  let ok = false;
  edit('Join walls', (p) => {
    const [first, ...rest] = ids;
    for (const id of rest) ok = mergeWalls(p, first!, id) || ok;
  }, { select: ids.slice(0, 1) });
  if (!ok) toast('Only walls that run on from each other in a straight line can be joined.');
}

/** A surface that can take a finish. */
export type PaintTarget =
  | { on: 'floor' | 'ceiling' | 'walls' | 'dado' | 'accent'; roomId: Id }
  | { on: 'face'; wallId: Id; side: 'left' | 'right' }
  | { on: 'part'; id: Id; slot: string }
  | { on: 'entity'; id: Id };

export function applyMaterial(p: Draft<Project>, t: PaintTarget, ref: MaterialRef): void {
  if (t.on === 'face') {
    const w = get(p, t.wallId, 'wall');
    if (w) w[t.side === 'left' ? 'finishLeft' : 'finishRight'] = ref;
    return;
  }
  if (t.on === 'part') {
    const e = p.entities[t.id];
    if (e?.kind === 'item') e.materials = { ...e.materials, [t.slot]: ref };
    else if (e?.kind === 'opening') {
      if (t.slot === 'glass') e.glass = ref;
      else if (t.slot === 'frame') e.frame = ref;
      else if (t.slot === 'curtain') e.curtainMaterial = ref;
      else e.panel = ref;
    }
    return;
  }
  if (t.on === 'entity') {
    const e = p.entities[t.id];
    if (!e) return;
    if (e.kind === 'slab' || e.kind === 'roof' || e.kind === 'column' || e.kind === 'beam' || e.kind === 'railing') e.material = ref;
    else if (e.kind === 'stair') e.treadMaterial = ref;
    else if (e.kind === 'item') {
      const slot = Object.keys(itemDef(e.type)?.materials ?? {})[0];
      if (slot) e.materials = { ...e.materials, [slot]: ref };
    } else if (e.kind === 'opening') e.panel = ref;
    return;
  }
  const r = get(p, t.roomId, 'room');
  if (!r) return;
  if (t.on === 'floor') r.floor = ref;
  else if (t.on === 'ceiling') r.ceiling = ref;
  else if (t.on === 'dado') r.dadoMaterial = ref;
  else if (t.on === 'accent') r.accent = ref;
  else r.wall = ref;
}

/** Room at a point on a floor. */
export const roomAtPoint = (p: Project, levelId: Id, at: Vec2): Id | null => levelGeom(p, levelId).rooms.find((r) => pointInRegion(at, r.region))?.room?.id ?? null;

export const itemsIn = (p: Project, roomId: Id): Item[] => {
  const r = p.entities[roomId];
  if (r?.kind !== 'room') return [];
  const g = levelGeom(p, r.levelId).rooms.find((q) => q.room?.id === roomId);
  return g ? Object.values(p.entities).filter((e: Entity): e is Item => e.kind === 'item' && e.levelId === r.levelId && pointInRegion(e.position, g.region)) : [];
};

/**
 * Lays out furniture for rooms. What is in them goes, apart from locked pieces, unless `keep` is set.
 * Gives the number of rooms that got something.
 */
export function furnishRooms(ids: readonly Id[], o: { style: InteriorStyle; tier: Tier; seed: string; keep: boolean; surfaces: boolean }): number {
  const base = getState().project;
  const next: Project = { ...base, entities: { ...base.entities } };
  const gone: Id[] = [];
  const fresh: Item[] = [];
  let done = 0;
  for (const id of ids) {
    const room = get(base, id, 'room');
    const g = room && levelGeom(base, room.levelId).rooms.find((r) => r.room?.id === id);
    if (!room || !g) continue;
    const taken = o.keep ? [] : Object.values(next.entities).filter((e): e is Item => e.kind === 'item' && e.levelId === room.levelId && !e.locked && pointInRegion(e.position, g.region));
    for (const e of taken) delete next.entities[e.id];
    const items = furnishRoom(next, room.levelId, id, { style: o.style, tier: o.tier, seed: `${o.seed}-${id}`, nextId: () => newId('i'), add: o.keep });
    if (!items.length) {
      for (const e of taken) next.entities[e.id] = e;
      continue;
    }
    gone.push(...taken.map((e) => e.id));
    for (const e of items) next.entities[e.id] = e;
    fresh.push(...items);
    done++;
  }
  if (done || o.surfaces) edit(ids.length === 1 ? 'Furnish the room' : 'Furnish rooms', (p) => {
    for (const id of gone) delete p.entities[id];
    for (const e of fresh) p.entities[e.id] = e;
    if (o.surfaces) applyInterior(p, [...ids], o.style, o.tier, { surfaces: true, pieces: false, shapes: false });
  }, { select: ids.length === 1 ? [...ids] : [] });
  return done;
}
