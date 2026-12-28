import { gutterPipes } from '@/build/gutters';
import type { HouseContext } from '@/build/house';
import { roadDirection } from '@/build/site';
import { bounds, offsetRing, pointInRegion, ringArea } from '@/geometry/polygon';
import { add, dist, dot, mad, mul, norm, perp, sub } from '@/geometry/vec';
import type { ServicePoint, Vec2 } from '@/model/types';

/*
 * Lays the pipes between taps, wastes and the pipes that go up and down the house: cold water along the walls from a down pipe,
 * hot water from the heater, waste to the nearest trap and on to a pipe on the outer wall, and from there under the ground to the
 * road. Two kinds of waste pipe, as is usual in India: one for toilets, one for everything else. Sizes are outer
 * sizes in millimetres, for planning.
 */

export type PipeUse = 'cold' | 'hot' | 'waste' | 'soil' | 'rain' | 'sewer';

export interface Pipe {
  use: PipeUse;
  path: Vec2[];
  /** mm. */
  size: number;
}

export interface Stack {
  /** S1, W2, R1. */
  name: string;
  use: 'soil' | 'waste' | 'rain';
  at: Vec2;
  /** Away from the wall it stands at. */
  out: Vec2;
  size: number;
  /** Floors it passes, from and to. */
  from: number;
  to: number;
  /** Takes the rain of the roof over the topmost of these floors. */
  roof?: boolean;
  /** The floor it ends on when it does not go down to the ground: a terrace or the top of a lower roof. */
  ends?: number;
}

export interface Chamber {
  name: string;
  at: Vec2;
  /** Depth of the pipe below the ground, m. */
  depth: number;
}

export interface Plumbing {
  /** Pipes of every floor. */
  floors: Pipe[][];
  stacks: Stack[];
  /** Down pipes for water, beside the stacks. */
  risers: { name: string; at: Vec2; out: Vec2; size: number; hot: boolean; to: number }[];
  /** Under the ground outside. */
  sewer: Pipe[];
  chambers: Chamber[];
  /** Metres of pipe by use and size, `cold 25`. */
  lengths: Map<string, number>;
}

/** Waste pipes from what they drain, mm. */
const WASTE: Record<string, number> = { wc: 110, vanity: 40, basin: 40, bathtub: 50, jacuzzi: 50, 'kitchen-run': 50, 'kitchen-island': 50, 'washing-machine': 50, 'utility-sink': 50 };
const FALL = 1 / 60;
/** Floors under the sky, where a pipe may pass. */
const OPEN = new Set(['balcony', 'terrace', 'courtyard', 'verandah']);

/** How far along a closed ring a point lies, and the ring's length. */
function along(ring: readonly Vec2[], p: Vec2): { s: number; d: number } {
  let best = { s: 0, d: Infinity };
  let at = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const l = dist(a, b);
    const t = l ? Math.min(1, Math.max(0, dot(sub(p, a), sub(b, a)) / (l * l))) : 0;
    const d = dist(p, mad(a, sub(b, a), t));
    if (d < best.d) best = { s: at + t * l, d };
    at += l;
  }
  return best;
}

/** The shorter way from one point to another along a closed ring. */
export function wayRound(ring: readonly Vec2[], from: Vec2, to: Vec2): Vec2[] {
  const steps: number[] = [0];
  for (let i = 0; i < ring.length; i++) steps.push(steps[i]! + dist(ring[i]!, ring[(i + 1) % ring.length]!));
  const total = steps[ring.length]!;
  const [a, b] = [along(ring, from).s, along(ring, to).s];
  const point = (s: number): Vec2 => {
    const q = ((s % total) + total) % total;
    const i = Math.max(0, Math.min(ring.length - 1, steps.findIndex((x) => x > q + 1e-9) - 1));
    const l = steps[i + 1]! - steps[i]!;
    return l ? mad(ring[i]!, sub(ring[(i + 1) % ring.length]!, ring[i]!), (q - steps[i]!) / l) : ring[i]!;
  };
  const ahead = (((b - a) % total) + total) % total;
  const forward = ahead <= total / 2;
  const go = forward ? ahead : total - ahead;
  const out = [point(a)];
  // Every corner on the way.
  const corners = steps.slice(0, ring.length).map((s) => (((forward ? s - a : a - s) % total) + total) % total).filter((s) => s > 1e-6 && s < go - 1e-6).sort((x, y) => x - y);
  for (const c of corners) out.push(point(forward ? a + c : a - c));
  out.push(point(b));
  return out;
}

const longOf = (p: readonly Vec2[]): number => p.slice(1).reduce((a, q, i) => a + dist(q, p[i]!), 0);
/** An L from one place to another: first along a direction, then across it. */
const elbow = (a: Vec2, b: Vec2, d: Vec2): Vec2[] => {
  const c = mad(a, d, dot(sub(b, a), d));
  return dist(a, c) < 0.05 || dist(c, b) < 0.05 ? [a, b] : [a, c, b];
};
/** To a pipe on the outer wall: along the wall inside, then straight out through it. */
const leave = (from: Vec2, to: { at: Vec2; out: Vec2 }): Vec2[] => elbow(from, to.at, perp(to.out));
const supplySize = (taps: number): number => (taps <= 1 ? 20 : taps <= 4 ? 25 : taps <= 12 ? 32 : 40);

export function layPipes(ctx: HouseContext): Plumbing {
  const { project } = ctx;
  const floors: Pipe[][] = ctx.levels.map(() => []);
  const stacks: Stack[] = [];
  const count = { soil: 0, waste: 0, rain: 0 };
  const itemOf = (s: ServicePoint): string => { const e = s.serves ? project.entities[s.serves] : undefined; return e?.kind === 'item' ? e.type : ''; };
  const points = ctx.byKind.service.filter((s) => !s.hidden);
  const plot = project.site.boundary;

  const front = roadDirection(project.site.roadSide);
  const holes = ctx.geoms.flatMap((g) => [...g.walls.values()].filter((w) => w.wall.role === 'exterior').flatMap((w) => w.openings.map((o) => ({ at: mad(w.wall.a, w.dir, o.t), half: o.width / 2 }))));

  /** What speaks against a pipe up the house at this place: a window or a door behind it, the front, a room or a balcony on another floor. */
  const against = (q: Vec2, out: Vec2, up: boolean): number => {
    let v = dot(out, front) > 0.7 ? 1 : 0;
    // From the ground floor waste goes straight out under the floor, where nobody sees it.
    if (!up) return v * 0.5;
    if (holes.some((h) => Math.abs(dot(sub(q, h.at), out)) < 0.7 && Math.abs(dot(sub(q, h.at), perp(out))) < h.half + 0.15)) v += 5;
    for (const g of ctx.geoms) {
      const r = g.rooms.find((x) => pointInRegion(q, x.region));
      if (r) v += OPEN.has(r.room?.roomType ?? 'other') ? 2 : 8;
    }
    return v;
  };
  /** How far a pipe has to go through other rooms. Every metre of that is a metre of somebody else's floor to open. */
  const beyond = (ring: readonly Vec2[], q: Vec2): number => (pointInRegion(q, { outer: [...ring], holes: [] }) ? 0 : Math.max(0, along(ring, q).d - 0.45) * 2.5);

  /** The best place just outside the outer walls of a floor for a pipe that serves something in a room. */
  const outsideAt = (level: number, p: Vec2, room: readonly Vec2[], up: boolean): { at: Vec2; out: Vec2; d: number; cost: number } | null => {
    let best: { at: Vec2; out: Vec2; d: number; cost: number } | null = null;
    for (const r of ctx.geoms[level]!.footprint) for (let i = 0; i < r.outer.length; i++) {
      const a = r.outer[i]!;
      const b = r.outer[(i + 1) % r.outer.length]!;
      const l = dist(a, b);
      if (l < 0.5) continue;
      const dir = norm(sub(b, a));
      const out = mul(perp(dir), -1);
      const wish = Math.min(l - 0.2, Math.max(0.2, dot(sub(p, a), dir)));
      for (let k = 0; k < 40; k++) {
        const s = wish + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.25;
        if (s < 0.2 || s > l - 0.2) continue;
        const at = mad(mad(a, dir, s), out, 0.1);
        const d = dist(p, at);
        if (best && d >= best.cost) continue;
        const cost = d + beyond(room, at) + against(at, out, up);
        if (!best || cost < best.cost) best = { at, out, d, cost };
      }
    }
    return best;
  };
  /** The nearest free place beside other pipes along the same wall. */
  const besides = (at: Vec2, out: Vec2, taken: readonly Vec2[], apart: number, up: boolean): Vec2 => {
    const places = [0, 1, -1, 2, -2, 3, -3, 4, -4].map((k) => mad(at, perp(out), k * apart)).filter((q) => taken.every((x) => dist(x, q) > apart * 0.9));
    return places.map((q) => ({ q, v: dist(q, at) + against(q, out, up) })).sort((a, b) => a.v - b.v)[0]?.q ?? at;
  };
  const stackFor = (use: Stack['use'], level: number, p: Vec2, room: readonly Vec2[], up = level > 0): Stack | null => {
    const o = outsideAt(level, p, room, up);
    // One that already passes nearby saves a pipe, as long as it stays out of the rooms of this floor.
    const known = stacks.filter((s) => s.use === use && dist(s.at, p) < 6 && !ctx.geoms[level]!.rooms.some((r) => pointInRegion(s.at, r.region) && !OPEN.has(r.room?.roomType ?? 'other')))
      .map((s) => ({ s, cost: dist(s.at, p) + beyond(room, s.at) })).sort((a, b) => a.cost - b.cost)[0];
    if (known && known.cost < (o?.cost ?? Infinity) + (up ? 3 : 0.8)) {
      known.s.from = Math.min(known.s.from, level);
      known.s.to = Math.max(known.s.to, level);
      return known.s;
    }
    if (!o || o.d > 9) return null;
    // Pipes stand side by side, not in each other.
    const s: Stack = { name: `${use[0]!.toUpperCase()}${++count[use]}`, use, at: besides(o.at, o.out, stacks.map((x) => x.at), 0.25, up), out: o.out, size: use === 'waste' ? 75 : 110, from: level, to: level };
    stacks.push(s);
    return s;
  };

  // From the top down, so that lower floors join the pipes that already come from above.
  const wet: { level: number; ring: Vec2[]; cold: ServicePoint[]; hot: ServicePoint[]; heater: ServicePoint | undefined }[] = [];
  for (let level = ctx.levels.length - 1; level >= 0; level--) {
    const g = ctx.geoms[level]!;
    const here = points.filter((s) => s.levelId === g.level.id);
    for (const r of g.rooms) {
      const inside = here.filter((s) => pointInRegion(s.position, r.region));
      const traps = inside.filter((s) => s.type === 'floor-trap');
      const drains = inside.filter((s) => s.type === 'drain');
      const type = r.room?.roomType ?? 'other';
      const open = OPEN.has(type);
      for (const s of drains.filter((q) => itemOf(q) === 'wc')) {
        const k = stackFor('soil', level, s.position, r.region.outer);
        if (!k) continue;
        floors[level]!.push({ use: 'soil', size: 110, path: leave(s.position, k) });
      }
      const rest = drains.filter((q) => itemOf(q) !== 'wc');
      if (rest.length || (traps.length && !open)) {
        const from = traps[0]?.position ?? rest[0]!.position;
        const k = stackFor('waste', level, from, r.region.outer);
        if (k) {
          for (const t of traps) floors[level]!.push({ use: 'waste', size: 75, path: leave(t.position, k) });
          for (const s of rest) {
            // Through the trap in the floor when there is one near, as that keeps its water seal fresh.
            const t = [...traps].sort((a, b) => dist(a.position, s.position) - dist(b.position, s.position))[0];
            floors[level]!.push({ use: 'waste', size: WASTE[itemOf(s)] ?? 50, path: t && dist(t.position, s.position) < 4 ? elbow(s.position, t.position, k.out) : [s.position, ...wayRound(offsetRing(r.region.outer, -0.06), s.position, k.at), k.at] });
          }
        }
      }
      if (open) for (const t of traps) {
        const k = stackFor('rain', level, t.position, r.region.outer);
        if (k) floors[level]!.push({ use: 'rain', size: 110, path: leave(t.position, k) });
      }
      const cold = inside.filter((s) => s.type === 'water');
      const hot = inside.filter((s) => s.type === 'hot-water');
      if (cold.length || hot.length) wet.push({ level, ring: offsetRing(r.region.outer, -0.06), cold, hot, heater: inside.find((s) => s.type === 'geyser-point') });
    }
  }

  // Flat roofs: a pipe for every fifty square metres, in the corners farthest from each other, the back of the house first.
  for (const r of ctx.byKind.roof) {
    if (r.hidden || (r.style !== 'flat' && r.pitch >= 0.5)) continue;
    const level = ctx.levels.findIndex((l) => l.id === r.levelId);
    const area = Math.abs(ringArea(r.polygon));
    if (level < 0 || area < 6) continue;
    const under = { outer: offsetRing(ringArea(r.polygon) > 0 ? r.polygon : [...r.polygon].reverse(), 0.3), holes: [] };
    const corners = ctx.geoms[level]!.footprint.flatMap((f) => offsetRing(f.outer, -0.35).filter((at) => pointInRegion(at, under) && pointInRegion(at, f)).map((at) => ({ at, ring: f.outer })));
    const chosen: Vec2[] = [];
    for (let n = Math.min(6, Math.ceil(area / 50)); n > 0 && corners.length; n--) {
      const worth = (p: Vec2): number => (chosen.length ? Math.min(...chosen.map((c) => dist(c, p))) : 0) - dot(p, front) * (chosen.length ? 0.2 : 1);
      const { at, ring } = corners.reduce((a, b) => (worth(b.at) > worth(a.at) ? b : a));
      if (chosen.some((c) => dist(c, at) < 2)) break;
      chosen.push(at);
      const k = stackFor('rain', level, at, ring, true);
      if (k) k.roof = true;
    }
  }

  // Pitched roofs: the pipes of their gutters.
  for (const r of ctx.byKind.roof) {
    const level = ctx.levels.findIndex((l) => l.id === r.levelId);
    if (r.hidden || level < 0) continue;
    for (const p of gutterPipes(ctx, r)) {
      const ends = p.stop === null ? 0 : ctx.levels.findIndex((l) => l.elevation > p.stop! - 0.6);
      stacks.push({
        name: `R${++count.rain}`, use: 'rain', at: besides(p.at, p.out, stacks.map((x) => x.at), 0.25, true), out: p.out, size: 110, from: level, to: level, roof: true,
        ...(ends > 0 ? { ends: Math.min(ends, level) } : {}),
      });
    }
  }

  // Water comes down beside the waste, on the other side of the same wall.
  const risers: Plumbing['risers'] = [];
  const taps = new Map<Plumbing['risers'][number], number>();
  for (const w of wet) {
    if (w.ring.length < 3) continue;
    const middle = mul([...w.cold, ...w.hot].reduce((a, s) => add(a, s.position), { x: 0, y: 0 }), 1 / (w.cold.length + w.hot.length));
    // It comes from the tank on the roof, so it has to find its way past every floor.
    const o = outsideAt(w.level, middle, w.ring, true);
    const known = risers.map((r) => ({ r, cost: dist(r.at, middle) + beyond(w.ring, r.at) })).sort((a, b) => a.cost - b.cost)[0];
    let riser = known && known.cost < (o?.cost ?? Infinity) + 2 ? known.r : undefined;
    if (!riser) {
      if (!o) continue;
      riser = { name: `C${risers.length + 1}`, at: besides(o.at, o.out, [...stacks, ...risers].map((x) => x.at), 0.25, true), out: o.out, size: 25, hot: false, to: 0 };
      risers.push(riser);
    }
    taps.set(riser, (taps.get(riser) ?? 0) + w.cold.length + w.hot.length);
    // The farthest tap gives the way of the pipe; those in between hang on it.
    const run = (use: 'cold' | 'hot', from: Vec2, list: ServicePoint[]): void => {
      const paths = list.map((s) => ({ s, path: wayRound(w.ring, from, s.position) })).sort((a, b) => longOf(b.path) - longOf(a.path));
      const laid: Vec2[][] = [];
      for (const { s, path } of paths) {
        // Already passed by a longer pipe the same way.
        const end = path[path.length - 1]!;
        if (!laid.some((l) => l.slice(1).some((q, i) => dist(l[i]!, end) + dist(end, q) < dist(l[i]!, q) + 0.02))) {
          laid.push(path);
          floors[w.level]!.push({ use, size: supplySize(list.length), path: from === riser!.at ? [...elbow(from, path[0]!, riser!.out), ...path.slice(1)] : path });
        }
        floors[w.level]!.push({ use, size: 20, path: [end, s.position] });
      }
    };
    run('cold', riser.at, [...w.cold, ...(w.heater ? [w.heater] : [])]);
    if (w.hot.length && w.heater) run('hot', w.heater.position, w.hot);
    else if (w.hot.length) {
      riser.hot = true;
      run('hot', riser.at, w.hot);
    }
  }
  for (const r of risers) {
    r.size = supplySize(taps.get(r) ?? 1);
    r.to = 0;
  }

  // ---------- under the ground ----------

  const sewer: Pipe[] = [];
  const chambers: Chamber[] = [];
  const base = ctx.geoms[0]?.footprint.slice().sort((a, b) => ringArea(b.outer) - ringArea(a.outer))[0];
  const down = stacks.filter((s) => s.use !== 'rain');
  if (base && down.length) {
    const road = roadDirection(project.site.roadSide);
    const plotBox = bounds(plot);
    // Inside the plot, also where the house stands close to its edge.
    const keep = (v: number, a: number, b: number): number => (b - a < 1 ? v : Math.min(b - 0.45, Math.max(a + 0.45, v)));
    const ring = offsetRing(base.outer, 0.8).map((p) => ({ x: keep(p.x, plotBox.minX, plotBox.maxX), y: keep(p.y, plotBox.minY, plotBox.maxY) }));
    const edge = Math.max(...plot.map((p) => dot(p, road)));
    // Leaves on the side of the front where most of the waste comes down.
    const side = perp(road);
    const mean = down.reduce((a, s) => a + dot(s.at, side), 0) / down.length;
    const ends = ring.filter((p) => dot(p, road) > Math.max(...ring.map((q) => dot(q, road))) - 0.4);
    const corner = [...ends].sort((a, b) => Math.abs(dot(a, side) - mean) - Math.abs(dot(b, side) - mean))[0] ?? ring[0]!;
    const start = 0.45;
    const stops = down.map((s) => ({ s, way: wayRound(ring, s.at, corner) })).map((q) => ({ ...q, long: longOf(q.way) })).sort((a, b) => b.long - a.long);
    const places: { at: Vec2; way: Vec2[]; long: number }[] = [];
    for (const q of stops) {
      const at = q.way[0]!;
      const near = places.find((p) => dist(p.at, at) < 1.5);
      sewer.push({ use: 'sewer', size: 110, path: [q.s.at, near?.at ?? at] });
      if (!near) places.push({ at, way: q.way, long: q.long });
    }
    const far = places[0]?.long ?? 0;
    const depth = (left: number): number => Math.round((start + (far - left) * FALL) * 100) / 100;
    places.forEach((p, i) => chambers.push({ name: `IC${i + 1}`, at: p.at, depth: depth(p.long) }));
    // Pipes that run the same way share the trench: each goes only as far as the next chamber on its way.
    for (const p of places) {
      const next = places.filter((q) => q !== p && q.long < p.long && Math.abs(longOf(wayRound(ring, p.at, q.at)) + q.long - p.long) < 0.1).sort((a, b) => b.long - a.long)[0];
      sewer.push({ use: 'sewer', size: 110, path: next ? wayRound(ring, p.at, next.at) : p.way });
    }
    if (!places.some((p) => dist(p.at, corner) < 0.6)) chambers.push({ name: `IC${chambers.length + 1}`, at: corner, depth: depth(0) });
    const last = mad(corner, road, Math.max(0.4, edge - dot(corner, road) - 0.6));
    const out = mad(corner, road, edge - dot(corner, road) + 1.2);
    if (dist(last, corner) > 1.2) chambers.push({ name: `IC${chambers.length + 1}`, at: last, depth: Math.round((start + (far + dist(last, corner)) * FALL) * 100) / 100 });
    if (plotBox.maxX > plotBox.minX) sewer.push({ use: 'sewer', size: 160, path: [corner, out] });
  }

  const lengths = new Map<string, number>();
  const measure = (p: Pipe): void => { const k = `${p.use} ${p.size}`; lengths.set(k, (lengths.get(k) ?? 0) + longOf(p.path)); };
  for (const f of floors) f.forEach(measure);
  sewer.forEach(measure);
  const roofAt = (ctx.levels[ctx.levels.length - 1]?.elevation ?? 0) + (ctx.levels[ctx.levels.length - 1]?.height ?? 3);
  for (const s of stacks) {
    // A toilet on the ground floor needs no pipe up the house.
    const last = ctx.levels[s.to]!;
    const top = s.roof ? last.elevation + last.height : s.use === 'rain' || !s.to ? last.elevation : roofAt + 1;
    lengths.set(`${s.use} ${s.size}`, (lengths.get(`${s.use} ${s.size}`) ?? 0) + top - (ctx.levels[s.ends ?? 0]?.elevation ?? 0) + 0.5);
  }
  for (const r of risers) lengths.set(`cold ${r.size}`, (lengths.get(`cold ${r.size}`) ?? 0) + roofAt);
  return { floors, stacks, risers, sewer, chambers, lengths };
}
