import { offsetRing, pointInRegion, pointInRing, ringArea } from '@/geometry/polygon';
import { planArea, roofHeightAt, roofLines } from '@/geometry/roof';
import { dist, dot, mad, mul, norm, perp, sub } from '@/geometry/vec';
import type { Roof, Vec2 } from '@/model/types';
import type { HouseContext } from './house';
import { roofBase, roofShape } from './roofs';
import { roadDirection } from './site';

/** A pipe that takes the rain from the gutter of a pitched roof down the wall. */
export interface RainPipe {
  /** Where it runs down, just off the wall. */
  at: Vec2;
  /** Away from the wall. */
  out: Vec2;
  /** The underside of the roof at the gutter, m. */
  eave: number;
  /** Height of the lower roof or terrace it ends on. Null when it goes all the way to the ground. */
  stop: number | null;
}

/** One pipe for this much roof, m² on plan. */
export const ROOF_PER_PIPE = 50;

const toLine = (p: Vec2, a: Vec2, b: Vec2): number => {
  const d = sub(b, a);
  const l = dot(d, d);
  return dist(p, l ? mad(a, d, Math.min(1, Math.max(0, dot(sub(p, a), d) / l))) : a);
};

/** What something falling from a height at this place lands on, when it is not the ground: a wider floor below or a lower roof. */
export function landsOn(ctx: HouseContext, at: Vec2, from: number, but?: string): number | null {
  let top: number | null = null;
  ctx.geoms.forEach((g, i) => {
    const y = g.level.elevation + g.level.height;
    if (y > from - 0.6 || !g.footprint.some((r) => pointInRegion(at, r))) return;
    top = Math.max(top ?? -Infinity, ctx.levels[i + 1]?.elevation ?? y);
  });
  for (const r of ctx.byKind.roof) {
    if (r.hidden || r.id === but) continue;
    const base = roofBase(ctx, r);
    if (base > from - 0.6) continue;
    const ring = r.overhang > 0.001 ? offsetRing(r.polygon, r.overhang) : r.polygon;
    if (!pointInRing(at, ring)) continue;
    const h = r.style === 'flat' || r.pitch < 0.5 ? base : (roofHeightAt(roofShape(r, base).planes, at) ?? base) + r.thickness;
    if (h < from - 0.3) top = Math.max(top ?? -Infinity, h);
  }
  return top;
}

/**
 * The rain pipes of a pitched roof. Every gutter gets at least one, a long one more. They stand near the corners, at the back of the house if there is a
 * choice, beside windows and not in front of them, and where the way to the ground is free.
 */
export function gutterPipes(ctx: HouseContext, roof: Roof): RainPipe[] {
  if (roof.gutter === false || roof.style === 'flat' || roof.pitch < 0.5) return [];
  const base = roofBase(ctx, roof);
  const { planes, outline, polygon } = roofShape(roof, base);
  if (Math.abs(ringArea(polygon)) < 8) return [];
  const eaves = roofLines(planes, outline).filter((l) => l.kind === 'eave');
  const front = roadDirection(ctx.project.site.roadSide);
  const holes = ctx.geoms.flatMap((g) => (g.level.elevation > base - 0.6 ? [] : [...g.walls.values()].flatMap((w) => w.openings.map((o) => ({ at: mad(w.wall.a, w.dir, o.t), half: o.width / 2 })))));
  const walls = ctx.geoms.filter((g) => g.level.elevation < base - 0.6).slice(-1).flatMap((g) => g.footprint.map((r) => r.outer));
  const posts = ctx.byKind.column.filter((c) => !c.hidden).map((c) => c.position);

  // Gutters that meet at a corner of the house are one.
  const runs: { lines: typeof eaves; area: number }[] = [];
  for (const line of eaves) {
    const area = planes.filter((p) => [line.a, line.b].every((q) => p.points.some((v) => dist(v, q) < 0.01))).reduce((s, p) => s + Math.abs(planArea(p.points)), 0);
    const near = runs.filter((r) => r.lines.some((l) => [l.a, l.b].some((p) => dist(p, line.a) < 0.05 || dist(p, line.b) < 0.05)));
    for (const r of near) runs.splice(runs.indexOf(r), 1);
    runs.push({ lines: [line, ...near.flatMap((r) => r.lines)], area: near.reduce((s, r) => s + r.area, area) });
  }

  const places: { at: Vec2; out: Vec2; eave: number; stop: number | null; run: number; cost: number }[] = [];
  polygon.forEach((a, i) => {
    const b = polygon[(i + 1) % polygon.length]!;
    const l = dist(a, b);
    if (l < 0.6) return;
    const dir = norm(sub(b, a));
    const out = mul(perp(dir), -1);
    for (let s = 0.25; s <= l - 0.25 + 1e-6; s += Math.max(0.1, Math.min(0.4, (l - 0.5) / Math.max(1, Math.round((l - 0.5) / 0.4))))) {
      const foot = mad(a, dir, s);
      const edge = mad(foot, out, roof.overhang);
      const run = runs.findIndex((r) => r.lines.some((q) => toLine(edge, q.a, q.b) < 0.03));
      if (run < 0) continue;
      const at = mad(foot, out, 0.06);
      const stop = landsOn(ctx, at, base, roof.id);
      let cost = Math.min(2, Math.min(s, l - s) * 0.3) + (dot(out, front) > 0.7 ? 1.5 : 0) + (stop === null ? 0 : 3);
      if (holes.some((h) => Math.abs(dot(sub(at, h.at), out)) < 0.7 && Math.abs(dot(sub(at, h.at), dir)) < h.half + 0.15)) cost += 6;
      // Under the edge of a porch there is only air, except beside a post.
      if (!walls.some((w) => w.some((p, k) => toLine(at, p, w[(k + 1) % w.length]!) < 0.35)) && !posts.some((p) => dist(p, at) < 0.45)) cost += 4;
      places.push({ at, out, eave: runs[run]!.lines[0]!.a.h, stop, run, cost });
      if (l <= 0.9) break;
    }
  });

  const chosen: RainPipe[] = [];
  runs.forEach((r, run) => {
    const own: Vec2[] = [];
    for (let n = Math.min(6, Math.max(1, Math.ceil(r.area / ROOF_PER_PIPE))); n > 0; n--) {
      const worth = (p: (typeof places)[number]): number => p.cost - (own.length ? Math.min(12, ...own.map((q) => dist(q, p.at))) * 0.4 : 0);
      const best = places.filter((p) => p.run === run && own.every((q) => dist(q, p.at) > 2)).sort((p, q) => worth(p) - worth(q))[0];
      if (!best) break;
      own.push(best.at);
      // Two gutters that end at the same corner share a pipe on the drawing, but not in the house, so only the very same place is left out.
      if (chosen.every((c) => dist(c.at, best.at) > 0.15)) chosen.push({ at: best.at, out: best.out, eave: best.eave, stop: best.stop });
    }
  });
  return chosen;
}
