import { type HouseContext, roofBase } from '@/build/house';
import { roofShape } from '@/build/roofs';
import { GROUND_USES } from '@/build/support';
import { openingStyle } from '@/catalog/openings';
import { type Region, bounds, ccw, pointInRegion, pointInRing, region } from '@/geometry/polygon';
import type { RoofPlane } from '@/geometry/roof';
import type { Id, Vec2, Vec3 } from '@/model/types';

/* Straight lines through a house: what light meets on its way in. */

interface Hole {
  id: Id;
  s0: number;
  s1: number;
  z0: number;
  z1: number;
  /** Share of light that passes: 1 for a plain opening, 0 for a closed door. */
  clear: number;
}

interface Barrier {
  id: Id;
  ax: number;
  ay: number;
  dx: number;
  dy: number;
  length: number;
  z0: number;
  z1: number;
  holes: Hole[];
}

interface Plate {
  region: Region;
  box: { minX: number; minY: number; maxX: number; maxY: number };
  z0: number;
  z1: number;
}

export class HouseRays {
  /** Walls of each floor, with heights above the ground. */
  private readonly walls: Barrier[][];
  private readonly all: Barrier[];
  private readonly plates: Plate[] = [];
  private readonly planes: RoofPlane[] = [];

  constructor(readonly ctx: HouseContext) {
    const { geoms, levels, byKind } = ctx;
    this.walls = geoms.map((g, i) => {
      const e = levels[i]!.elevation;
      const list: Barrier[] = [];
      for (const w of g.walls.values()) {
        if (w.wall.hidden || w.wall.role === 'divider' || w.length < 0.01) continue;
        const clear = w.wall.role === 'glass' ? 0.75 : 0;
        list.push({
          id: w.wall.id, ax: w.wall.a.x, ay: w.wall.a.y, dx: w.dir.x, dy: w.dir.y, length: w.length, z0: e + w.base, z1: e + w.base + w.height,
          holes: [
            ...w.openings.filter((o) => !o.hidden).map((o): Hole => { const s = openingStyle(o.style); return { id: o.id, s0: o.t - o.width / 2, s1: o.t + o.width / 2, z0: e + o.sill, z1: e + o.sill + o.height, clear: o.type === 'void' ? 1 : s.glazed * 0.78 }; }),
            ...(clear ? [{ id: w.wall.id, s0: 0, s1: w.length, z0: e, z1: e + 9, clear }] : []),
          ],
        });
      }
      return list;
    });
    this.all = this.walls.flat();
    const plate = (r: Region, z0: number, z1: number): void => { this.plates.push({ region: r, box: bounds(r.outer), z0, z1 }); };
    ctx.slabs.forEach((list, i) => {
      if (i === 0) return;
      const l = levels[i];
      const top = l ? l.elevation : levels[i - 1]!.elevation + levels[i - 1]!.height;
      for (const r of list) plate(r, top - (l?.slab ?? 0.15), top);
    });
    for (const s of byKind.slab) {
      if (s.hidden || GROUND_USES.has(s.use) || s.use === 'porch' || s.use === 'deck') continue;
      const e = levels.find((l) => l.id === s.levelId)?.elevation ?? 0;
      plate(region(ccw(s.polygon), s.holes), e + s.top - s.thickness, e + s.top);
    }
    for (const o of byKind.opening) {
      if (o.hidden || !o.sunshade || o.sunshade < 0.05) continue;
      const i = levels.findIndex((l) => l.id === o.levelId);
      const w = geoms[i]?.walls.get(o.wallId);
      if (!w) continue;
      const z = levels[i]!.elevation + o.sill + o.height + 0.05;
      const at = (s: number, n: number): Vec2 => ({ x: w.wall.a.x + w.dir.x * s + w.normal.x * n, y: w.wall.a.y + w.dir.y * s + w.normal.y * n });
      const reach = w.half + o.sunshade;
      const [a, b] = [o.t - o.width / 2 - 0.15, o.t + o.width / 2 + 0.15];
      plate(region(ccw([at(a, -reach), at(b, -reach), at(b, reach), at(a, reach)])), z, z + 0.08);
    }
    for (const r of byKind.roof) {
      if (r.hidden) continue;
      const base = roofBase(ctx, r);
      if (r.style === 'flat' || r.pitch < 0.5) plate(region(ccw(r.polygon)), base, base + r.thickness);
      else this.planes.push(...roofShape(r, base).planes);
    }
  }

  /**
   * Share of light that gets from one point of a floor to another through what stands between them. Points right in a wall belong to `skip`.
   * Heights are above the ground.
   */
  between(level: number, p: Vec2, zp: number, q: Vec2, zq: number, skip: Id): number {
    let share = 1;
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    for (const w of this.walls[level]!) {
      if (w.id === skip) continue;
      const den = ex * w.dy - ey * w.dx;
      if (den > -1e-9 && den < 1e-9) continue;
      const rx = w.ax - p.x;
      const ry = w.ay - p.y;
      const t = (rx * w.dy - ry * w.dx) / den;
      if (t <= 0 || t >= 1) continue;
      const s = (rx * ey - ry * ex) / den;
      if (s < 0 || s > w.length) continue;
      const z = zp + (zq - zp) * t;
      if (z < w.z0 || z > w.z1) continue;
      let pass = 0;
      for (const h of w.holes) if (s > h.s0 && s < h.s1 && z > h.z0 && z < h.z1) { pass = h.clear; break; }
      share *= pass;
      if (share < 0.01) return 0;
    }
    return share;
  }

  /** Whether the house itself stands in the way of a ray that leaves towards the sky. The first few centimetres do not count. */
  blocked(p: Vec2, z: number, d: Vec3, skip: Id | null, start = 0.02): boolean {
    // d: plan x, height, plan -y, as the sky gives it.
    const [dx, dz, dy] = [d[0], d[1], -d[2]];
    for (const w of this.all) {
      if (w.id === skip) continue;
      const den = dx * w.dy - dy * w.dx;
      if (den > -1e-9 && den < 1e-9) continue;
      const rx = w.ax - p.x;
      const ry = w.ay - p.y;
      const t = (rx * w.dy - ry * w.dx) / den;
      if (t <= start) continue;
      const s = (rx * dy - ry * dx) / den;
      if (s < 0 || s > w.length) continue;
      const h = z + dz * t;
      if (h > w.z0 && h < w.z1) return true;
    }
    if (dz > 1e-6) {
      for (const f of this.plates) {
        const t = (f.z0 - z) / dz;
        if (t <= start) continue;
        const x = p.x + dx * t;
        const y = p.y + dy * t;
        if (x < f.box.minX || x > f.box.maxX || y < f.box.minY || y > f.box.maxY) continue;
        if (pointInRegion({ x, y }, f.region)) return true;
      }
      for (const f of this.planes) {
        // Height of the roof over the point where the ray is, followed until both meet.
        const o = f.points[0]!;
        const climb = (f.up.x * dx + f.up.y * dy) * f.slope;
        if (Math.abs(dz - climb) < 1e-9) continue;
        const t = (o.h + (f.up.x * (p.x - o.x) + f.up.y * (p.y - o.y)) * f.slope - z) / (dz - climb);
        if (t > start && pointInRing({ x: p.x + dx * t, y: p.y + dy * t }, f.points)) return true;
      }
    }
    return false;
  }
}
