import { itemDef } from '@/catalog/items';
import type { LevelGeom, WallFace } from '@/geometry/level';
import { orientedRect } from '@/geometry/polygon';
import { angleOf, deg, dist, dot, mad, norm, norm360, perp, rad, sub } from '@/geometry/vec';
import type { Item, Vec2 } from '@/model/types';

/* Finds places on the walls of a room where something can be mounted: beside doors, behind furniture, clear of windows. */

export interface Spot {
  /** Where the symbol stands: a hand's breadth in front of the wall. */
  position: Vec2;
  /** Turns the symbol so that the wall is behind it, degrees. */
  rotation: number;
  wallId: string;
}

/** Furniture that closes off the wall behind it all the way up. */
const CLOSED = new Set(['wardrobe', 'bookshelf', 'kitchen-tall', 'fridge', 'display-cabinet', 'tv-wall', 'mirror-standing', 'fireplace', 'shower', 'bathtub', 'jacuzzi', 'lift']);
/** Distance of the symbol from the wall, m. */
const OFF = 0.1;

interface Run {
  face: WallFace;
  dir: Vec2;
  length: number;
}

export class Walls {
  private readonly runs: Run[];
  private readonly taken: { at: Vec2; z: number }[] = [];

  constructor(private readonly geom: LevelGeom, faces: readonly WallFace[], private readonly items: readonly Item[]) {
    this.runs = faces.flatMap((face) => {
      const g = geom.walls.get(face.wallId);
      const length = dist(face.p0, face.p1);
      return !g || length < 0.12 || g.base > 0.1 || g.wall.role === 'glass' || g.wall.role === 'divider' || g.wall.role === 'parapet' ? [] : [{ face, dir: norm(sub(face.p1, face.p0)), length }];
    });
  }

  /** Free stretches of a wall at a height, as distances along it. */
  private free(r: Run, z: number, behind: boolean): [number, number][] {
    const g = this.geom.walls.get(r.face.wallId)!;
    if (g.height < z + 0.15) return [];
    let out: [number, number][] = [[0.06, r.length - 0.06]];
    const cut = (a: number, b: number): void => {
      out = out.flatMap(([p, q]): [number, number][] => (b <= p || a >= q ? [[p, q]] : [...(a > p ? [[p, a] as [number, number]] : []), ...(b < q ? [[b, q] as [number, number]] : [])]));
    };
    const { s0, s1 } = r.face;
    const along = (s: number): number => ((s - s0) / (s1 - s0 || 1)) * r.length;
    for (const o of g.openings) {
      if (z < o.sill - 0.12 || z > o.sill + o.height + 0.1) continue;
      const [a, b] = [along(o.t - o.width / 2), along(o.t + o.width / 2)];
      cut(Math.min(a, b) - 0.1, Math.max(a, b) + 0.1);
    }
    if (!behind) for (const i of this.items) {
      const def = itemDef(i.type);
      if (!def || def.flat || def.mount === 'ceiling' || (def.mount === 'wall' && (i.z > z + 0.1 || i.z + i.size[2] < z - 0.1))) continue;
      if (!CLOSED.has(i.type) && (def.mount ?? 'floor') === 'floor' && i.z + i.size[2] < z) continue;
      const ring = orientedRect(i.position, i.size[0], i.size[1], rad(i.rotation));
      const away = ring.map((p) => -dot(sub(p, r.face.p0), perp(r.dir)));
      if (Math.min(...away) > 0.18 || Math.max(...away) < -0.05) continue;
      const u = ring.map((p) => dot(sub(p, r.face.p0), r.dir));
      cut(Math.min(...u) - 0.05, Math.max(...u) + 0.05);
    }
    return out.filter(([a, b]) => b - a > 0.02);
  }

  /**
   * The free place nearest to a wish, or null when no wall is near enough. `behind` allows places that furniture hides.
   * Things that are mounted near each other keep a hand's breadth between them, so that they can be told apart on the plan too.
   */
  near(wish: Vec2, z: number, o: { reach?: number; behind?: boolean; wallId?: string } = {}): Spot | null {
    let best: { at: Vec2; r: Run; d: number } | null = null;
    for (const r of this.runs) {
      if (o.wallId && r.face.wallId !== o.wallId) continue;
      const u = dot(sub(wish, r.face.p0), r.dir);
      for (const [a, b] of this.free(r, z, o.behind ?? false)) {
        // Steps outwards from the wished place until nothing else is in the way.
        for (let k = 0; k < 40; k++) {
          const t = Math.min(b, Math.max(a, u)) + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.13;
          if (t < a - 1e-6 || t > b + 1e-6) continue;
          const at = mad(mad(r.face.p0, r.dir, t), perp(r.dir), -OFF);
          if (this.taken.some((q) => dist(q.at, at) < 0.25)) continue;
          const d = dist(at, wish);
          if (!best || d < best.d - 1e-6) best = { at, r, d };
          break;
        }
      }
    }
    if (!best || best.d > (o.reach ?? 99)) return null;
    this.taken.push({ at: best.at, z });
    return { position: best.at, rotation: Math.round(norm360(deg(angleOf(best.r.dir))) * 10) / 10, wallId: best.r.face.wallId };
  }

  /** The place that lies farthest from all of these, so that sockets spread around the room. */
  farthest(from: readonly Vec2[], z: number): Spot | null {
    let best: { at: Vec2; d: number } | null = null;
    for (const r of this.runs) for (const [a, b] of this.free(r, z, false)) {
      for (let t = a + 0.1; t <= Math.max(a + 0.1, b - 0.1); t += 0.3) {
        if (t > b) break;
        const at = mad(r.face.p0, r.dir, t);
        const d = Math.min(...from.map((q) => dist(q, at)), 50);
        if (!best || d > best.d + 1e-6) best = { at, d };
      }
    }
    return best && best.d > 0.9 ? this.near(best.at, z) : null;
  }

  /** Marks a place as used by something that is not mounted through this list. */
  block(at: Vec2, z = 0): void {
    this.taken.push({ at, z });
  }
}
