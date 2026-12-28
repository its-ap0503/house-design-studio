import { roomSpec } from '@/catalog/rooms';
import { type RoomGeom, levelGeom } from '@/geometry/level';
import { innerPoint, intersect, pointInRegion, regionArea } from '@/geometry/polygon';
import { newId } from './ids';
import type { Id, Project, Room, RoomType } from './types';

/** Enclosed spaces smaller than this are ducts and gaps, not rooms, m2. */
const SMALLEST = 0.7;

/** First guess for a space that has just been enclosed, from its size and what the house already has. */
export function guessRoom(p: Project, g: RoomGeom): RoomType {
  const have = new Set(Object.values(p.entities).filter((e): e is Room => e.kind === 'room').map((r) => r.roomType));
  if (g.area < 1.8) return 'store';
  if (g.clear < 0.65 && g.area > 2) return 'corridor';
  if (g.area < 5.5) return 'bath';
  if (g.area < 9 && !have.has('kitchen')) return 'kitchen';
  if (g.area > 16 && !have.has('living')) return 'living';
  return g.area > 13 && !have.has('master') ? 'master' : 'bedroom';
}

/** Name for a room of a kind, numbered when the house has more than one. */
export function roomName(p: Project, type: RoomType, ignore?: Id): string {
  const label = roomSpec(type).label;
  const taken = new Set(Object.values(p.entities).filter((e): e is Room => e.kind === 'room' && e.id !== ignore).map((r) => r.name));
  if (!taken.has(label)) return label;
  for (let i = 2; ; i++) if (!taken.has(`${label} ${i}`)) return `${label} ${i}`;
}

export function newRoom(p: Project, levelId: Id, seed: Room['seed'], type: RoomType): Room {
  const s = roomSpec(type);
  return {
    id: newId('r'), kind: 'room', levelId, seed, name: roomName(p, type), roomType: type, floor: s.floor, wall: s.wall, ceiling: s.ceiling,
    ...(s.dado ? { dado: s.dado.height, dadoMaterial: s.dado.material } : {}),
  };
}

/** Changes what a room is used for, along with the finishes that were still at their defaults. */
export function setRoomType(p: Project, room: Room, type: RoomType): void {
  const was = roomSpec(room.roomType);
  const now = roomSpec(type);
  if (room.name.replace(/ \d+$/, '') === was.label) room.name = roomName(p, type, room.id);
  if (room.floor === was.floor) room.floor = now.floor;
  if (room.wall === was.wall) room.wall = now.wall;
  if (room.dado === was.dado?.height && room.dadoMaterial === was.dado?.material) {
    room.dado = now.dado?.height;
    room.dadoMaterial = now.dado?.material;
  }
  room.roomType = type;
}

/**
 * Brings room records back in step with the walls after an edit: new spaces get a room, rooms whose
 * walls moved keep their record, and rooms that no longer exist go away. Returns the same project when nothing changed.
 */
export function syncRooms(before: Project, after: Project): Project {
  let out: Project = after;
  const own = (): Project => {
    if (out === after) out = { ...after, entities: { ...after.entities } };
    return out;
  };
  for (const level of after.levels) {
    const now = levelGeom(after, level.id);
    const old = before.levels.some((l) => l.id === level.id) ? levelGeom(before, level.id) : null;
    if (old === now) continue;
    const records = Object.values(after.entities).filter((e): e is Room => e.kind === 'room' && e.levelId === level.id);
    const placed = new Set(now.rooms.map((r) => r.room?.id).filter(Boolean));
    const free = now.rooms.filter((r) => !r.room && r.area >= SMALLEST);
    for (const rec of records) {
      if (placed.has(rec.id)) continue;
      const was = old?.rooms.find((r) => r.room?.id === rec.id);
      let best: RoomGeom | null = null;
      let most = 0.15;
      if (was) {
        for (const f of free) {
          const both = intersect([was.region], [f.region]).reduce((s, r) => s + regionArea(r), 0);
          const share = both / Math.min(was.area, f.area);
          if (share > most) {
            most = share;
            best = f;
          }
        }
      }
      if (best) {
        free.splice(free.indexOf(best), 1);
        own().entities[rec.id] = { ...rec, seed: innerPoint(best.region).point };
      } else if (was || old) delete own().entities[rec.id];
    }
    // Keep seeds well inside, so that small moves of a wall never lose a room.
    for (const g of now.rooms) {
      if (!g.room) continue;
      const deep = innerPoint(g.region);
      if (Math.hypot(deep.point.x - g.room.seed.x, deep.point.y - g.room.seed.y) > deep.radius * 0.8 || !pointInRegion(g.room.seed, g.region)) {
        own().entities[g.room.id] = { ...(out.entities[g.room.id] as Room), seed: deep.point };
      }
    }
    for (const f of free) {
      const seed = innerPoint(f.region).point;
      const r = newRoom(out, level.id, seed, guessRoom(out, f));
      own().entities[r.id] = r;
    }
  }
  return out;
}
