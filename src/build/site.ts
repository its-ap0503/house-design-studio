import { type Region, bounds, offsetRegions, rectRing, region, simplifyRing, subtract } from '@/geometry/polygon';
import type { MaterialRef, Site, Vec2 } from '@/model/types';
import { buildSurroundings } from './context';
import type { HouseContext } from './house';
import { type Chunk, PartSet, flat } from './parts';
import { prism } from './stairs';

const OUTSKIRTS: Record<Site['surroundings'], MaterialRef> = {
  open: 'meadow', suburban: 'meadow', urban: 'paver-grey', hills: 'meadow', desert: 'sand', coast: 'sand',
};

/** Unit vector pointing from the plot to the road. */
export const roadDirection = (side: Site['roadSide']): Vec2 =>
  side === 'south' ? { x: 0, y: -1 } : side === 'north' ? { x: 0, y: 1 } : side === 'east' ? { x: 1, y: 0 } : { x: -1, y: 0 };

/** The part of the plot that may be built on: inside the set-backs. */
export function buildingLine(s: Site): Vec2[] {
  const b = bounds(s.boundary);
  const sides = { south: { front: 'south', left: 'west', right: 'east', rear: 'north' }, north: { front: 'north', left: 'east', right: 'west', rear: 'south' }, east: { front: 'east', left: 'south', right: 'north', rear: 'west' }, west: { front: 'west', left: 'north', right: 'south', rear: 'east' } }[s.roadSide];
  const by: Record<string, number> = {};
  for (const k of ['front', 'left', 'right', 'rear'] as const) by[sides[k]] = s.setbacks[k];
  return [{ x: b.minX + by.west!, y: b.minY + by.south! }, { x: b.maxX - by.east!, y: b.minY + by.south! }, { x: b.maxX - by.east!, y: b.maxY - by.north! }, { x: b.minX + by.west!, y: b.maxY - by.north! }];
}

/** Whether a wall, fence or hedge shows where the plot ends. */
export const fenced = (ctx: HouseContext): boolean => ctx.byKind.railing.some((r) => r.use !== 'railing' && !r.hidden);

/** Lime line and corner stones, as a surveyor leaves them. Without them an open plot can't be told from the land around it. */
function stakeOut(set: PartSet, plot: Region): void {
  const lime = set.mesh('site', 'paint:#f4f1e8:matt');
  for (const r of subtract([plot], offsetRegions([plot], -0.1))) flat(lime, r.outer, r.holes, 0.006, true);
  const stone = set.mesh('site', 'granite-grey');
  const cap = set.mesh('site', 'paint:#c8452f:matt');
  for (const p of plot.outer) {
    const [a, b] = [0.09, 0.4];
    const post = (h: number): Vec2[] => rectRing(p.x - h, p.y - h, p.x + h, p.y + h);
    prism(stone, post(a), -0.1, b);
    prism(cap, post(a + 0.004), b - 0.1, b + 0.004);
  }
}

/** Plot, land around it, footpath and road. */
export function buildSite(ctx: HouseContext): Chunk[] {
  const { project } = ctx;
  const { site } = project;
  const set = new PartSet(ctx.levels[0]?.id ?? null);
  const plot = region(simplifyRing(site.boundary));
  const b = bounds(site.boundary);
  const pools = ctx.byKind.slab.filter((s) => !s.hidden && (s.use === 'pool' || s.use === 'pond')).map((s) => region(s.polygon));
  const holes = [...pools, ...offsetRegions(ctx.geoms[0]?.footprint ?? [], -0.05)];
  const inside = holes.length ? subtract([plot], holes) : [plot];
  for (const r of inside) flat(set.mesh('site', site.ground), r.outer, r.holes, 0, true);
  if (!fenced(ctx)) stakeOut(set, plot);

  // Land beyond the plot, in rings so that far ground does not need many triangles.
  const far = 160;
  const out = roadDirection(site.roadSide);
  const across: Vec2 = { x: -out.y, y: out.x };
  const edge = Math.max(...site.boundary.map((p) => p.x * out.x + p.y * out.y));
  const path = 1.8;
  const at = (along: number, away: number): Vec2 => ({ x: across.x * along + out.x * away, y: across.y * along + out.y * away });
  const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  const mid = c.x * across.x + c.y * across.y;
  const band = (from: number, to: number): Vec2[] => [at(mid - far, from), at(mid + far, from), at(mid + far, to), at(mid - far, to)];
  const whole = region([{ x: c.x - far, y: c.y - far }, { x: c.x + far, y: c.y - far }, { x: c.x + far, y: c.y + far }, { x: c.x - far, y: c.y + far }]);
  const roadEnd = edge + path + site.roadWidth;
  const hasRoad = site.roadWidth > 0.5;
  const cut = [plot];
  if (hasRoad) cut.push(region(band(edge, roadEnd + path)));
  for (const r of subtract([whole], cut)) flat(set.mesh('context', OUTSKIRTS[site.surroundings]), r.outer, r.holes, -0.02, true);
  if (hasRoad) {
    prism(set.mesh('context', 'paver-grey'), band(edge, edge + path - 0.12), -0.12, 0.0);
    prism(set.mesh('context', 'concrete'), band(edge + path - 0.12, edge + path), -0.12, 0.012);
    prism(set.mesh('context', 'concrete'), band(roadEnd, roadEnd + 0.12), -0.12, 0.012);
    prism(set.mesh('context', 'paver-grey'), band(roadEnd + 0.12, roadEnd + path), -0.12, 0.0);
    flat(set.mesh('context', 'asphalt'), band(edge + path, roadEnd), [], -0.11, true);
    const dash = set.mesh('context', 'paint:#e9e6dc:matt');
    const m = edge + path + site.roadWidth / 2;
    for (let s = -60; s < 60; s += 5) flat(dash, [at(mid + s, m - 0.06), at(mid + s + 2.4, m - 0.06), at(mid + s + 2.4, m + 0.06), at(mid + s, m + 0.06)], [], -0.106, true);
  }
  const spans = site.boundary.map((p) => ({ along: p.x * across.x + p.y * across.y, away: p.x * out.x + p.y * out.y }));
  buildSurroundings(set, site, {
    at,
    turn: (Math.atan2(across.y, across.x) * 180) / Math.PI,
    mid,
    left: Math.min(...spans.map((q) => q.along)),
    right: Math.max(...spans.map((q) => q.along)),
    front: edge,
    rear: Math.min(...spans.map((q) => q.away)),
    roadEnd: hasRoad ? roadEnd : edge,
    hasRoad,
  });
  return [set.finish('site')];
}
