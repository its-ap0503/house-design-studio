import type { HouseContext } from '@/build/house';
import { type Region, innerPoint, orientedBounds, orientedRect, pointInRegion, region, regionArea, subtract } from '@/geometry/polygon';
import { dist, fromAngle, mad, nearestOnSegment, norm, perp, sub } from '@/geometry/vec';
import type { Beam, Id, Vec2 } from '@/model/types';
import { framed } from './area';
import { type Check, kNm } from './beams';
import type { Code } from './codes';
import { barArea, barWeight, bendingSteel, bendingStrength } from './concrete';
import type { Takedown } from './loads';
import { COVER } from './materials';
import type { FrameModel } from './model';

export interface Mesh {
  dia: number;
  /** m */
  spacing: number;
}

export interface SlabDesign {
  id: string;
  kind: 'slab';
  floor: number;
  /** The balcony or canopy, when it is one. */
  slabId?: Id;
  region: Region;
  /** Middle of the widest part. */
  middle: Vec2;
  /** Direction of the short span, radians. */
  angle: number;
  /** Clear spans, the short one first, m. */
  short: number;
  long: number;
  thickness: number;
  /** Carries both ways, one way, or sticks out. */
  type: 'both ways' | 'one way' | 'cantilever';
  /** Edges beyond which the slab goes on: start and end of the short span, then of the long one. */
  goesOn: [boolean, boolean, boolean, boolean];
  /** Bottom bars along the short and the long span, and top bars over the edges. For cantilevers the main bars lie at the top. */
  bottom: [Mesh, Mesh];
  top: Mesh;
  use: number;
  checks: Check[];
  /** kN/m2, without factors. */
  load: { dead: number; live: number };
  /** Bending per metre of width, kNm. */
  moments: { short: number; long: number; edge: number };
}

export const meshText = (m: Mesh): string => `${m.dia} mm every ${Math.round(m.spacing * 1000)} mm`;

/** Bars per metre with at least this area, m2. */
export function pickMesh(area: number, thickness: number, dias: readonly number[] = [8, 10, 12, 16]): Mesh {
  const most = Math.min(3 * (thickness - 0.025), 0.2);
  for (const dia of dias) {
    const s = Math.floor(Math.min(most, barArea(dia) / Math.max(area, 1e-7)) / 0.025 + 1e-6) * 0.025;
    if (s >= 0.1 - 1e-9) return { dia, spacing: s };
  }
  return { dia: dias[dias.length - 1]!, spacing: 0.1 };
}

/**
 * Bending of a slab held on four sides, by the method behind table 26 of IS 456 and table 3.14 of BS 8110. `on` says at which
 * edges the slab goes on: two for the short span, two for the long one. Returns factors on w · short² for the middle and edges.
 */
export function plateFactors(ratio: number, on: readonly boolean[]): { short: number; long: number; shortEdge: number; longEdge: number } {
  const off = on.filter((x) => !x).length;
  const by = (24 + 2 * off + 1.5 * off * off) / 1000;
  const edge = (x: boolean): number => (x ? (4 / 3) * by : 0);
  const g = (2 / 9) * (3 - (Math.sqrt(18) / ratio) * (Math.sqrt(by + edge(on[2]!)) + Math.sqrt(by + edge(on[3]!))));
  // √γ = √(β + β₁) + √(β + β₂), where an edge that goes on has 4/3 β.
  const parts = (on[0] ? Math.sqrt(7 / 3) : 1) + (on[1] ? Math.sqrt(7 / 3) : 1);
  const bx = Math.max(by, g / parts ** 2);
  return { short: bx, long: by, shortEdge: on[0] || on[1] ? (4 / 3) * bx : 0, longEdge: on[2] || on[3] ? (4 / 3) * by : 0 };
}

/** Slab panels of a floor: what is left between the beams. */
export function panelsOf(house: HouseContext, model: FrameModel, floor: number): Region[] {
  const ctx = framed(house);
  const bands: Region[] = (model.beamsOn[floor] ?? []).map((m) => {
    const b = m.entity as Beam;
    const d = norm(sub(b.b, b.a));
    return region(orientedRect({ x: (b.a.x + b.b.x) / 2, y: (b.a.y + b.b.y) / 2 }, dist(b.a, b.b) + 0.2, b.width, Math.atan2(d.y, d.x)));
  });
  return subtract(ctx.slabs[floor] ?? [], bands).filter((r) => regionArea(r) > 0.6 && innerPoint(r).radius > 0.22);
}

/** Length of a slab through a point in one direction, from edge to edge. */
function chord(r: Region, p: Vec2, d: Vec2): [number, number] {
  let lo = -Infinity;
  let hi = Infinity;
  const n = perp(d);
  for (const ring of [r.outer, ...r.holes]) for (let i = 0; i < ring.length; i++) {
    const a = sub(ring[i]!, p);
    const b = sub(ring[(i + 1) % ring.length]!, p);
    const ha = a.x * n.x + a.y * n.y;
    const hb = b.x * n.x + b.y * n.y;
    if (ha > 0 === hb > 0) continue;
    const t = ha / (ha - hb);
    const s = (a.x + (b.x - a.x) * t) * d.x + (a.y + (b.y - a.y) * t) * d.y;
    if (s > 0) hi = Math.min(hi, s);
    else lo = Math.max(lo, s);
  }
  return [Number.isFinite(lo) ? lo : 0, Number.isFinite(hi) ? hi : 0];
}

/** Adds bars to a slab that sags too much: with less stress in the steel it cracks and bends less. At most twice what strength asks for. */
function stiffen(code: Code, fc: number, fy: number, kind: 'cantilever' | 'simple' | 'end' | 'inner', needed: number, mesh: Mesh, d: number, t: number, ratio: number): [Mesh, number] {
  let m = mesh;
  let limit = 0;
  for (let k = 1; k <= 2.01; k += 0.2) {
    if (k > 1) m = pickMesh(Math.max(needed * d * k, (barArea(mesh.dia) / mesh.spacing) * 1.001), t);
    limit = code.slender(kind, 'slab', fy, barArea(m.dia) / m.spacing / d, needed, 0, fc);
    if (limit >= ratio) break;
  }
  return [m, limit];
}

function meshCheck(code: Code, fc: number, fy: number, title: string, moment: number, m: Mesh, d: number): Check {
  const takes = bendingStrength(code, fc, fy, 1, d, barArea(m.dia) / m.spacing);
  return { title, use: moment / takes, acts: `${kNm(moment)} per metre`, takes: `${kNm(takes)} per metre` };
}

/** Designs all slabs of the house. */
export function designSlabs(house: HouseContext, model: FrameModel, loads: Takedown, code: Code, fc: number, fy: number): SlabDesign[] {
  const ctx = framed(house);
  const out: SlabDesign[] = [];
  const g = code.gravity;
  for (let floor = 1; floor <= ctx.levels.length; floor++) {
    const t = floor < ctx.levels.length ? ctx.levels[floor]!.slab : (ctx.levels[ctx.levels.length - 1]!.slab || 0.15);
    const patches = loads.patches[floor - 1]!;
    const strips = loads.strips.filter((s) => s.floor === floor);
    const least = code.steel.slabMin(fy) * t;
    const all = ctx.slabs[floor] ?? [];
    for (const [i, r] of panelsOf(ctx, model, floor).entries()) {
      const mine = patches.filter((p) => pointInRegion(p, r));
      const area = regionArea(r);
      const sum = mine.reduce((s, p) => s + p.area, 0) || 1;
      const walls = strips.filter((p) => pointInRegion(p, r)).reduce((s, p) => s + p.load, 0) / area;
      const dead = mine.reduce((s, p) => s + p.dead * p.area, 0) / sum + walls;
      const live = mine.reduce((s, p) => s + p.live * p.area, 0) / sum;
      const heart = innerPoint(r);
      const box = orientedBounds(r.outer);
      const [a, b] = [box.angle, box.angle + Math.PI / 2].map((q) => ({ q, c: chord(r, heart.point, fromAngle(q)) }));
      const [sh, lo] = a!.c[1] - a!.c[0] <= b!.c[1] - b!.c[0] ? [a!, b!] : [b!, a!];
      // In an L the slab spans across its widest part, not from tip to tip.
      const short = Math.min(sh.c[1] - sh.c[0], heart.radius * 2.3);
      const long = lo.c[1] - lo.c[0];
      // Looked at in three places along the edge, since a neighbour may cover only part of it.
      const beyond = (q: number, s: number, other: [number, number], least = 2): boolean => {
        const p = mad(heart.point, fromAngle(q), s);
        return [0.25, 0.5, 0.75].filter((k) => all.some((x) => pointInRegion(mad(p, perp(fromAngle(q)), other[0] + (other[1] - other[0]) * k), x))).length >= least;
      };
      const flip = ([a, b]: [number, number]): [number, number] => [-b, -a];
      const [ls, ss] = lo === b ? [lo.c, flip(sh.c)] : [flip(lo.c), sh.c];
      const goesOn: SlabDesign['goesOn'] = [beyond(sh.q, sh.c[0] - 0.6, ls), beyond(sh.q, sh.c[1] + 0.6, ls), beyond(lo.q, lo.c[0] - 0.6, ss), beyond(lo.q, lo.c[1] + 0.6, ss)];
      // An edge without a beam under it leaves the slab to stick out.
      const heldAt = (q: number, s: number): boolean => {
        const p = mad(heart.point, fromAngle(q), s);
        return (model.beamsOn[floor] ?? []).some((m) => { const e = m.entity as Beam; return nearestOnSegment(p, e.a, e.b).distance < e.width / 2 + 0.2; });
      };
      const held = [heldAt(sh.q, sh.c[0]), heldAt(sh.q, sh.c[1]), heldAt(lo.q, lo.c[0]), heldAt(lo.q, lo.c[1])];
      const w = g.dead * dead + g.live * live;
      const d1 = t - COVER.slab - 0.005;
      const d2 = d1 - 0.01;
      const span = short + Math.min(d1, 0.2);
      const reach = long + Math.min(d1, 0.2);
      const narrow = held[0] && held[1];
      const sideways = held[2] && held[3];
      let type: SlabDesign['type'];
      let moments: SlabDesign['moments'];
      // With beams on three sides, or on two and the way between them long, it is stiffer to reach out from the nearest one.
      const juts = !narrow && (!sideways || (held[0] !== held[1] && short * 2 < long && beyond(sh.q, held[0] ? sh.c[0] - 0.6 : sh.c[1] + 0.6, ls, 1)));
      if (juts && short > 0.4) {
        type = 'cantilever';
        const l = held[0] || held[1] ? short : long;
        moments = { short: 0, long: 0, edge: (w * l * l) / 2 };
      } else if (narrow && (!sideways || reach / span > 2)) {
        type = 'one way';
        const k = goesOn[0] && goesOn[1] ? { m: 1 / 14, e: 1 / 11 } : goesOn[0] || goesOn[1] ? { m: 1 / 11, e: 1 / 10 } : { m: 1 / 8, e: 0 };
        moments = { short: w * span * span * k.m, long: 0, edge: w * span * span * k.e };
      } else if (!narrow) {
        // Held only along its long way.
        type = 'one way';
        moments = { short: (w * reach * reach) / 8, long: 0, edge: goesOn[2] || goesOn[3] ? (w * reach * reach) / 10 : 0 };
      } else {
        type = 'both ways';
        const f = plateFactors(Math.max(1, reach / span), goesOn);
        const m = w * span * span;
        moments = { short: f.short * m, long: f.long * m, edge: Math.max(f.shortEdge, f.longEdge) * m };
      }
      const steel = (m: number, d: number): number => Math.max(least, bendingSteel(code, fc, fy, 1, d, m, 0.03).tension);
      const bottom: [Mesh, Mesh] = [pickMesh(steel(moments.short, d1), t), pickMesh(steel(moments.long, d2), t)];
      const top = pickMesh(steel(moments.edge, d1), t);
      const kind = type === 'cantilever' ? 'cantilever' : goesOn[0] && goesOn[1] ? 'inner' : goesOn[0] || goesOn[1] ? 'end' : 'simple';
      const across = type === 'one way' && !narrow ? reach : type === 'cantilever' ? (held[0] || held[1] ? short : long) : span;
      const ratio = across / (code.id === 'ACI' ? t : d1);
      const needed = steel(type === 'cantilever' ? moments.edge : moments.short, d1) / d1;
      const plate = type === 'both ways' ? code.plate?.(Math.max(1, reach / span), fy) : undefined;
      const [main, limit] = plate ? [bottom[0], plate] : stiffen(code, fc, fy, kind, needed, type === 'cantilever' ? top : bottom[0], d1, t, ratio);
      if (type === 'cantilever') Object.assign(top, main);
      else bottom[0] = main;
      const checks: Check[] = [];
      if (moments.short > 0) checks.push(meshCheck(code, fc, fy, 'Bending in the middle, short way', moments.short, bottom[0], d1));
      if (moments.long > 0) checks.push(meshCheck(code, fc, fy, 'Bending in the middle, long way', moments.long, bottom[1], d2));
      if (moments.edge > 0) checks.push(meshCheck(code, fc, fy, type === 'cantilever' ? 'Bending where it leaves the house' : 'Bending over the beams', moments.edge, top, d1));
      checks.push({ title: 'Stiff enough not to sag', use: ratio / limit, acts: `span is ${ratio.toFixed(1)} × depth`, takes: `up to ${limit.toFixed(1)} × depth` });
      out.push({
        id: `slab:${floor}:${i}`, kind: 'slab', floor, region: r, middle: heart.point, angle: type === 'one way' && !narrow ? lo.q : sh.q, short, long, thickness: t, type, goesOn, bottom, top, checks,
        use: Math.max(...checks.map((c) => c.use)), load: { dead, live }, moments,
      });
    }
  }
  // Balconies and canopies that stick out of the house.
  for (const [i, o] of loads.overhangs.entries()) {
    const beams = model.beamsOn[o.floor] ?? [];
    let far = 0;
    for (const p of o.region.outer) far = Math.max(far, Math.min(...beams.map((m) => { const b = m.entity as Beam; return nearestOnSegment(p, b.a, b.b).distance - b.width / 2; })));
    if (!Number.isFinite(far) || far < 0.25) continue;
    // On posts at its outer edge it does not stick out but spans.
    const posts = ctx.byKind.column.filter((c) => c.levelId === ctx.levels[o.floor - 1]!.id && o.region.outer.some((p, k) => nearestOnSegment(c.position, p, o.region.outer[(k + 1) % o.region.outer.length]!).distance < 0.6) && pointInRegion(c.position, o.region));
    if (posts.length > 1) continue;
    const t = o.slab.thickness;
    const canopy = o.slab.use === 'canopy';
    const dead = t * 25 + (canopy ? 0.5 : ctx.project.structure.finishes);
    const live = canopy ? 0.75 : Math.max(3, ctx.project.structure.liveFloor);
    const rail = o.slab.railing && o.slab.railing !== 'none' ? 0.7 : 0;
    const w = g.dead * dead + g.live * live;
    const m = (w * far * far) / 2 + g.dead * rail * far;
    const d = t - COVER.slab - 0.006;
    const need = Math.max(code.steel.slabMin(fy) * t, bendingSteel(code, fc, fy, 1, d, m, 0.03).tension);
    const spread = pickMesh(code.steel.slabMin(fy) * t, t);
    const ratio = far / (code.id === 'ACI' ? t : d);
    const [top, limit] = stiffen(code, fc, fy, 'cantilever', need / d, pickMesh(need, t, [10, 12, 16]), d, t, ratio);
    const checks = [meshCheck(code, fc, fy, 'Bending where it leaves the house', m, top, d), { title: 'Stiff enough not to sag', use: ratio / limit, acts: `reaches out ${ratio.toFixed(1)} × depth`, takes: `up to ${limit.toFixed(1)} × depth` }];
    const heart = innerPoint(o.region);
    out.push({
      id: `overhang:${o.slab.id}:${i}`, kind: 'slab', floor: o.floor, slabId: o.slab.id, region: o.region, middle: heart.point, angle: outward(o.region, beams.map((b) => b.entity as Beam), heart.point), short: far, long: regionArea(o.region) / Math.max(far, 0.2), thickness: t, type: 'cantilever',
      goesOn: [true, false, false, false], bottom: [spread, spread], top, checks, use: Math.max(...checks.map((c) => c.use)), load: { dead, live }, moments: { short: 0, long: 0, edge: m },
    });
  }
  return out;
}

/** Direction from the nearest beam to a point outside. */
function outward(_r: Region, beams: readonly Beam[], p: Vec2): number {
  let best = 0;
  let low = Infinity;
  for (const b of beams) {
    const q = nearestOnSegment(p, b.a, b.b);
    if (q.distance >= low) continue;
    low = q.distance;
    best = Math.atan2(p.y - q.point.y, p.x - q.point.x);
  }
  return best;
}

/** Weight of the bars in a slab, kg. */
export function slabSteel(d: SlabDesign): number {
  const area = regionArea(d.region);
  const per = (m: Mesh): number => barWeight(m.dia) / m.spacing;
  if (d.type === 'cantilever') return area * 1.6 * per(d.top) + area * per(d.bottom[0]);
  // Top bars reach a quarter of the span in from each edge, with spreaders across them.
  return area * 1.05 * (per(d.bottom[0]) + per(d.bottom[1])) + area * (0.5 * per(d.top) + 0.35 * (barWeight(8) / 0.2));
}
