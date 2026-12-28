import type { HouseContext } from '@/build/house';
import type { Chunk, PartClass } from '@/build/parts';
import { itemDef } from '@/catalog/items';
import { type LevelGeom, levelGeom } from '@/geometry/level';
import { pointInRegion } from '@/geometry/polygon';
import type { Id, Item, MaterialRef, Vec2 } from '@/model/types';
import { type LineClass, type Solid, type ViewFrame, rightOf } from './hidden';

export interface GatherOptions {
  /** `outside` shows the shell only, `section` the rooms behind the cut as well, `room` one room from within. */
  view: 'outside' | 'section' | 'room';
  furniture: boolean;
  plants: boolean;
  /** Compound walls, fences and gates. */
  boundary: boolean;
  /** Concrete frame instead of the finished house. */
  structure?: boolean;
  /** Room to look at. */
  room?: { levelId: Id; id: string };
  /** For sections and rooms: which pieces of furniture stand behind the picture plane. */
  frame?: ViewFrame;
}

export interface Gathered {
  solids: Solid[];
  /** Material behind each tone number. */
  tones: MaterialRef[];
  /** Entity behind each owner number. */
  owners: (Id | null)[];
}

/** Bends that show as a line, by kind of thing: walls and roofs at the slightest, soft furniture only at real edges. */
const CREASE: Partial<Record<PartClass, number>> = { wall: 3, slab: 3, roof: 3, floor: 3, ceiling: 3, column: 12, structure: 12, stair: 12, opening: 24, railing: 28, item: 33, site: 8 };

/** Heaviest line, by kind of thing. */
const MOST: Partial<Record<PartClass, LineClass>> = { opening: 2, railing: 2, item: 2, stair: 2 };

const SKIP: ReadonlySet<PartClass> = new Set(['context', 'light', 'cap', 'water']);

export function gather(ctx: HouseContext, chunks: readonly Chunk[], o: GatherOptions): Gathered {
  const { project } = ctx;
  const solids: Solid[] = [];
  const tones: MaterialRef[] = [];
  const toneOf = new Map<MaterialRef, number>();
  const owners: (Id | null)[] = [];
  const ownerOf = new Map<string, number>();
  const tone = (ref: MaterialRef): number => {
    let n = toneOf.get(ref);
    if (n === undefined) {
      n = tones.push(ref) - 1;
      toneOf.set(ref, n);
    }
    return n;
  };
  const owner = (id: Id | null, cls: PartClass): number => {
    const key = id ?? `-${cls}`;
    let n = ownerOf.get(key);
    if (n === undefined) {
      n = owners.push(id) - 1;
      ownerOf.set(key, n);
    }
    return n;
  };
  const lowest = ctx.levels[0]?.id;
  const homes = new Map<Id, LevelGeom>(ctx.levels.map((l) => [l.id, levelGeom(project, l.id)]));
  const inHouse = (levelId: Id, p: Vec2): boolean => homes.get(levelId)?.footprint.some((r) => pointInRegion(p, r)) ?? false;
  const f = o.frame;
  const away = (p: Vec2): number => (f ? (p.x - f.origin.x) * f.ahead.x + (p.y - f.origin.y) * f.ahead.y : 0);
  const target = o.room ? homes.get(o.room.levelId)?.rooms.find((r) => r.id === o.room!.id) : undefined;

  const itemShown = (i: Item): 'full' | 'outline' | null => {
    const def = itemDef(i.type);
    if (!def || def.group === 'Vehicles') return null;
    const plant = def.group === 'Plants';
    if (plant && !o.plants) return null;
    const inside = inHouse(i.levelId, i.position);
    if (o.view === 'room') {
      if (!target || i.levelId !== o.room!.levelId || !pointInRegion(i.position, target.region) || away(i.position) < 0) return null;
      return o.furniture || def.mount === 'wall' ? (plant ? 'outline' : 'full') : null;
    }
    if (o.view === 'outside') {
      if (inside) return null;
      if (plant) return 'outline';
      // Garden furniture would stand in front of the house; what hangs on it or stands on its terraces belongs to it.
      if (i.levelId === lowest && def.mount !== 'wall' && !['pergola', 'ac-outdoor'].includes(i.type)) return null;
      return o.furniture || def.mount === 'wall' ? 'full' : null;
    }
    // What the cut would only graze, such as a vase, is left out as a whole.
    if (away(i.position) < Math.max(0.02, Math.min(0.2, Math.min(i.size[0], i.size[1]) / 2)) || (!inside && i.levelId === lowest && def.mount !== 'wall')) return null;
    return o.furniture || def.mount === 'wall' || def.group === 'Bathroom' || def.group === 'Kitchen' ? (plant ? 'outline' : 'full') : null;
  };

  for (const c of chunks) {
    for (const p of c.parts) {
      if (SKIP.has(p.cls) || (p.cls === 'structure') !== Boolean(o.structure)) continue;
      const e = p.entityId ? project.entities[p.entityId] : undefined;
      if (e?.kind === 'railing' && e.use !== 'railing' && !o.boundary) continue;
      if (p.cls === 'site') {
        // Paving and lawns lie flat; only raised beds and the like show from the side.
        if (e?.kind !== 'slab' || e.top < 0.12) continue;
      }
      if (o.view === 'outside' && (p.cls === 'ceiling' || p.cls === 'floor')) continue;
      if (o.view === 'outside' && p.cls === 'wall' && p.space && p.space !== 'outside' && homes.get(p.levelId ?? '')?.rooms.find((r) => r.id === p.space)?.room?.open !== 'sky') continue;
      if (o.view === 'room') {
        const same = p.levelId === o.room!.levelId;
        if (p.cls === 'wall' ? !same || p.space !== o.room!.id : p.cls === 'floor' || p.cls === 'ceiling' ? !same || p.space !== o.room!.id : p.cls !== 'stair' && p.cls !== 'column') continue;
      }
      solids.push({ part: p.mesh, matrix: null, tone: tone(p.material), owner: owner(p.entityId, p.cls), crease: CREASE[p.cls] ?? 20, culled: p.cls === 'wall', most: MOST[p.cls] });
    }
    for (const i of c.instances) {
      if (SKIP.has(i.cls)) continue;
      const e = i.entityId ? project.entities[i.entityId] : undefined;
      let how: 'full' | 'outline' | null = 'full';
      if (e?.kind === 'item') how = itemShown(e);
      else if (e?.kind === 'service') how = o.view === 'room' && target && e.levelId === o.room!.levelId && pointInRegion(e.position, target.region) && away(e.position) >= 0 ? 'outline' : null;
      else if (e?.kind === 'opening' && o.view === 'room') {
        const g = homes.get(e.levelId)?.walls.get(e.wallId);
        if (!g || e.levelId !== o.room!.levelId || !target?.faces.some((q) => q.wallId === e.wallId)) how = null;
      }
      if (!how) continue;
      for (const m of i.parts) {
        // Curtains hang in folds; every fold as a line would turn them black.
        const cloth = m.slot === 'curtain';
        solids.push({ part: m, matrix: i.matrix, tone: tone(i.materials[m.slot] ?? 'plastic-white'), owner: owner(i.entityId, i.cls), crease: cloth ? 75 : (CREASE[i.cls] ?? 20), outline: how === 'outline', most: how === 'outline' || cloth ? 1 : MOST[i.cls] });
      }
    }
  }
  return { solids, tones, owners };
}

/** Extent of the geometry along the picture plane and in height. */
export function extent(solids: readonly Solid[], origin: Vec2, ahead: Vec2): { minX: number; maxX: number; minY: number; maxY: number; near: number; far: number } {
  const r = rightOf(ahead);
  const b = { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, near: Infinity, far: -Infinity };
  for (const { part, matrix: m } of solids) {
    const p = part.positions;
    for (let i = 0; i < p.length; i += 3) {
      const [x, y, z] = [p[i]!, p[i + 1]!, p[i + 2]!];
      const X = m ? m[0]! * x + m[4]! * y + m[8]! * z + m[12]! : x;
      const Y = m ? m[1]! * x + m[5]! * y + m[9]! * z + m[13]! : y;
      const Z = m ? m[2]! * x + m[6]! * y + m[10]! * z + m[14]! : z;
      const u = (X - origin.x) * r.x + (-Z - origin.y) * r.y;
      const d = (X - origin.x) * ahead.x + (-Z - origin.y) * ahead.y;
      if (u < b.minX) b.minX = u;
      if (u > b.maxX) b.maxX = u;
      if (Y < b.minY) b.minY = Y;
      if (Y > b.maxY) b.maxY = Y;
      if (d < b.near) b.near = d;
      if (d > b.far) b.far = d;
    }
  }
  return b;
}
