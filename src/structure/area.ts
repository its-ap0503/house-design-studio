import type { HouseContext } from '@/build/house';
import { type Region, bounds, ccw, distanceToRing, innerPoint, offsetRegions, pointInRegion, region, regionArea, subtract, unionRegions } from '@/geometry/polygon';
import { dist, mad, mid, norm, perp, sub } from '@/geometry/vec';
import type { Vec2 } from '@/model/types';

/** An edge of a terrace that has no wall under it. */
export interface FreeEdge {
  /** Level below the terrace, where the columns stand. */
  level: number;
  a: Vec2;
  b: Vec2;
}

/** The house as the frame sees it: terraces on posts belong to the floors. */
export interface FrameContext extends HouseContext {
  edges: FreeEdge[];
}

/** Balconies up to this depth simply stick out of the house, m. */
export const STICKS_OUT = 1.75;
/** How far the middle of an edge beam lies inside the edge. */
const INSET = 0.115;

const known = new WeakMap<HouseContext, FrameContext>();

/** Adds the terraces that need beams and columns of their own to the floors of the house. */
export function framed(ctx: HouseContext): FrameContext {
  const had = known.get(ctx);
  if (had) return had;
  const slabs = ctx.slabs.map((s) => s);
  const edges: FreeEdge[] = [];
  for (const e of ctx.byKind.slab) {
    if (e.hidden || (e.use !== 'balcony' && e.use !== 'floor' && e.use !== 'canopy')) continue;
    const own = ctx.levels.findIndex((l) => l.id === e.levelId);
    // The roof of a porch hangs a little lower than the floor above. Small shelters far below it are not part of the frame.
    if (e.use === 'canopy' && (own < 0 || Math.abs((e.top ?? 0) - ctx.levels[own]!.height) > 0.45)) continue;
    const floor = e.use === 'canopy' ? own + 1 : own;
    if (floor < 1) continue;
    const old = slabs[floor] ?? [];
    for (const r of subtract([region(ccw(e.polygon), e.holes)], offsetRegions(old, 0.01))) {
      if (regionArea(r) < 1.5 || !needsFrame(ctx, r, floor, e.use === 'canopy')) continue;
      slabs[floor] = offsetRegions(unionRegions(offsetRegions([...slabs[floor]!, r], 0.02)), -0.02);
      const ring = ccw(r.outer);
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % ring.length]!;
        if (dist(p, q) < 0.8) continue;
        const inward = perp(norm(sub(q, p)));
        if (old.some((s) => pointInRegion(mad(mid(p, q), inward, -0.1), s))) continue;
        edges.push({ level: floor - 1, a: mad(p, inward, INSET), b: mad(q, inward, INSET) });
      }
    }
  }
  const out: FrameContext = { ...ctx, slabs, edges };
  known.set(ctx, out);
  known.set(out, out);
  return out;
}

/** Whether a terrace reaches out too far to be held by the house alone, or stands on posts anyway. */
function needsFrame(ctx: HouseContext, r: Region, floor: number, canopy: boolean): boolean {
  const deep = innerPoint(r).radius * 2 > STICKS_OUT;
  if (deep && !canopy) return true;
  const posts = ctx.byKind.column.filter((c) => c.width > 0.2 && c.levelId === ctx.levels[floor - 1]!.id && pointInRegion(c.position, r) && distanceToRing(c.position, r.outer) < 0.6);
  if (deep && posts.length) return true;
  const b = bounds(posts.map((c) => c.position));
  return posts.length > 1 && Math.max(b.maxX - b.minX, b.maxY - b.minY) > 1.2;
}
