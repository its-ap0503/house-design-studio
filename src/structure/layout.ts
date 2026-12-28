import type { HouseContext } from '@/build/house';
import { stairLayout } from '@/build/stairs';
import { type Region, bounds, innerPoint, offsetRegions, orientedBounds, orientedRect, pointInRegion, pointInRing, region, regionArea, subtract } from '@/geometry/polygon';
import { cross, dist, dot, fromAngle, mad, nearestOnSegment, perp } from '@/geometry/vec';
import type { Vec2 } from '@/model/types';
import { type FrameContext, framed } from './area';
import { type Line, type Run, type Span, along, clipLine, covers, crossing, joinSpans, offLine, onLine, wallLines } from './lines';

/*
 * Decides where columns and beams go. Beams follow the walls, because there they do not show. Columns go where beams meet, stand
 * above each other, and stay out of doors, windows, stairs and the middle of rooms. Everything is worked out from the top floor
 * down, since a column has to pass through all floors below it.
 */

export interface PlannedColumn {
  /** Where the lines of the walls meet, not yet shifted to lie flush with a face. */
  at: Vec2;
  /** First and last level it stands on. */
  from: number;
  to: number;
  /** Lines it stands on, the most important first. */
  lines: Line[];
}

export interface PlannedBeam {
  /** 1 carries the floor of level 1, and so on. 0 is the plinth. */
  floor: number;
  line: Line;
  from: number;
  to: number;
  /** Carries only slab and light walls, and may rest on other beams. */
  minor: boolean;
}

export interface FramePlan {
  columns: PlannedColumn[];
  beams: PlannedBeam[];
  lines: Line[];
}

/** Half the width of a column plus some room for the frame of a door or window. */
const CLEAR = 0.17;
const BLOCKED = Infinity;
const IN_ROOM = 9;

interface Floor {
  index: number;
  area: Region[];
  /** Beams under outer and bearing walls. */
  main: Map<Line, Span[]>;
  /** Beams that only make the slabs smaller. */
  minor: Map<Line, Span[]>;
}

const spansOf = (f: Floor, l: Line): Span[] => [...(f.main.get(l) ?? []), ...(f.minor.get(l) ?? [])];

function takeAway(list: readonly Span[], cut: readonly Span[]): Span[] {
  let out = [...list];
  for (const [c, d] of cut) out = out.flatMap(([a, b]): Span[] => (d <= a || c >= b ? [[a, b]] : ([[a, Math.min(b, c)], [Math.max(a, d), b]] as Span[]).filter(([p, q]) => q - p > 0.05)));
  return out;
}

/** Longest slab that still works with this thickness, m. */
export const slabReach = (thickness: number): number => Math.min(5.2, Math.max(2.8, thickness * 31));

function mainSpans(ctx: FrameContext, lines: Line[], index: number, maxSpan: number): Floor {
  const area = ctx.slabs[index]!;
  const floor: Floor = { index, area, main: new Map(), minor: new Map() };
  const outsideGlass = (l: Line, r: Run): boolean => {
    const m = onLine(l, (r.from + r.to) / 2);
    const foot = ctx.geoms[r.level]!.footprint;
    return [0.35, -0.35].some((k) => !foot.some((q) => pointInRegion(mad(m, l.n, k), q)));
  };
  const heavy = (l: Line, r: Run): boolean => r.kind === 'outside' || r.kind === 'bearing' || r.kind === 'edge' || (r.kind === 'glass' && outsideGlass(l, r));
  // The line may run a hand's width beside the wall, and so just outside the edge of the floor.
  const wide = offsetRegions(area, 0.17);
  const below = new Map<Line, Span[]>();
  for (const l of lines) {
    const spans = l.runs.filter((r) => r.level === index - 1 && heavy(l, r)).flatMap((r) => clipLine(l, wide, r.from, r.to));
    if (spans.length) below.set(l, joinSpans(spans, 0.3));
  }
  for (const l of lines) {
    let spans = below.get(l) ?? [];
    let above = joinSpans(l.runs.filter((r) => r.level === index && heavy(l, r)).flatMap((r) => clipLine(l, area, r.from, r.to)), 0.3);
    // A wall that stands a little to the side of a beam is carried by the slab next to it.
    for (const [m, s] of below) if (m !== l && Math.abs(cross(m.d, l.d)) < 0.02 && Math.abs(offLine(l, onLine(m, s[0]![0]))) < 0.6) above = takeAway(above, s.map(([a, b]): Span => [along(l, onLine(m, a)) - 0.2, along(l, onLine(m, b)) + 0.2]));
    above = above.filter(([a, b]) => b - a > 0.8 || covers(spans, a, 0.1) || covers(spans, b, 0.1));
    spans = joinSpans([...spans, ...above], 0.3);
    // Beams run on across wide openings, so that the frame hangs together.
    for (let i = 0; i + 1 < spans.length; i++) {
      const from = spans[i]![1];
      const to = spans[i + 1]![0];
      const open = clipLine(l, area, from, to);
      if (to - from <= maxSpan * 1.4 && open.length === 1 && open[0]![1] - open[0]![0] > to - from - 0.05) spans.splice(i--, 2, [spans[i + 1]![0], spans[i + 2]![1]]);
    }
    if (spans.length) floor.main.set(l, spans);
  }
  reachOut(floor, floor.main, maxSpan * 1.4);
  return floor;
}

/** Lengthens beams that end in the open until they meet another beam, and drops short ones that lead nowhere. */
function reachOut(floor: Floor, which: Map<Line, Span[]>, furthest: number): void {
  for (const [l, spans] of [...which].sort((p, q) => longest(q[1]) - longest(p[1]))) {
    const meets: number[] = [];
    for (const m of new Set([...floor.main.keys(), ...floor.minor.keys()])) {
      if (m === l) continue;
      const x = crossing(l, m);
      if (x && spansOf(floor, m).some(([a, b]) => x.t > a - 0.3 && x.t < b + 0.3)) meets.push(x.s);
    }
    meets.sort((a, b) => a - b);
    const out: Span[] = [];
    for (const [a, b] of spans) {
      const end = (s: number, dir: 1 | -1, other: number): number => {
        const close = meets.filter((x) => Math.abs(x - s) < 0.35).sort((x, y) => Math.abs(x - s) - Math.abs(y - s))[0];
        if (close !== undefined) return close;
        const next = dir > 0 ? meets.find((x) => x > s) : [...meets].reverse().find((x) => x < s);
        if (next !== undefined && Math.abs(next - s) < furthest) {
          const way = clipLine(l, floor.area, Math.min(s, next), Math.max(s, next));
          if (way.reduce((t, [p, q]) => t + q - p, 0) > Math.abs(next - s) - 0.1) return next;
        }
        const back = dir > 0 ? [...meets].reverse().find((x) => x < s && x > other + 0.5) : meets.find((x) => x > s && x < other - 0.5);
        return back !== undefined && Math.abs(back - s) < 0.8 ? back : s;
      };
      const p = end(a, -1, b);
      const q = end(b, 1, a);
      const held = meets.some((x) => Math.abs(x - p) < 0.1) && meets.some((x) => Math.abs(x - q) < 0.1);
      if (q - p > (held ? 0.5 : 1.2)) out.push([p, q]);
    }
    if (out.length) which.set(l, joinSpans(out));
    else which.delete(l);
  }
}

const longest = (s: readonly Span[]): number => s.reduce((m, [a, b]) => Math.max(m, b - a), 0);

export interface Pick {
  s: number;
  cost: number;
}

/** Picks the cheapest set of points between two ends, given what a gap costs. The ends come at their own price, and `none` is the price of no points at all. */
export function pickPoints(from: number, to: number, picks: readonly Pick[], gap: (length: number) => number, first: (overhang: number) => number, last: (overhang: number) => number, none: number): { at: number[]; cost: number } {
  const at = picks.filter((p) => Number.isFinite(p.cost) && p.s >= from - 0.3 && p.s <= to + 0.3).sort((a, b) => a.s - b.s);
  const best = at.map((p) => p.cost + first(Math.max(0, p.s - from)));
  const back = at.map(() => -1);
  for (let i = 0; i < at.length; i++) {
    for (let j = 0; j < i; j++) {
      const c = best[j]! + at[i]!.cost + gap(at[i]!.s - at[j]!.s);
      if (c < best[i]!) {
        best[i] = c;
        back[i] = j;
      }
    }
  }
  let end = -1;
  let low = none;
  for (let i = 0; i < at.length; i++) {
    const c = best[i]! + last(Math.max(0, to - at[i]!.s));
    if (c < low) {
      low = c;
      end = i;
    }
  }
  const out: number[] = [];
  for (let i = end; i >= 0; i = back[i]!) out.unshift(at[i]!.s);
  return { at: out, cost: low };
}

/** Adds beams wherever a slab would be too large, first of all under and over light walls. */
function splitSlabs(ctx: HouseContext, lines: Line[], floor: Floor): void {
  const reach = slabReach(floor.index < ctx.levels.length ? ctx.levels[floor.index]!.slab : 0.15);
  aroundStairs(ctx, lines, floor);
  for (let round = 0; round < 3; round++) {
    let more = false;
    for (const face of panels(floor)) {
      const box = orientedBounds(face.outer);
      // Measured across the widest part, which also works for floors in the shape of an L.
      const heart = innerPoint(face);
      const chord = (angle: number): { d: Vec2; from: number; to: number } => {
        const d = fromAngle(angle);
        const l: Line = { d, n: perp(d), c: dot(heart.point, perp(d)), runs: [] };
        const s = along(l, heart.point);
        const [from, to] = clipLine(l, [face]).find(([a, b]) => s >= a - 0.01 && s <= b + 0.01) ?? [s, s];
        return { d, from, to };
      };
      const sides = [chord(box.angle), chord(box.angle + Math.PI / 2)].sort((p, q) => q.to - q.from - p.to + p.from) as [ReturnType<typeof chord>, ReturnType<typeof chord>];
      const large = sides[0].to - sides[0].from;
      const small = sides[1].to - sides[1].from;
      // A round corner of an L reaches further than its widest circle.
      if (heart.radius * 2 <= reach && large <= reach * 1.25) continue;
      if (small <= reach || (small <= reach * 1.08 && large < small * 1.35)) continue;
      // Beams run across the short way, or the long way where walls make that the better choice.
      const ways = sides.slice(0, large < Math.min(small * 1.5, 7.5) ? 2 : 1).map((side, k) => rowOfBeams(floor, lines, face, heart.point, side, k ? large : small, reach));
      const best = ways[1] && ways[1].cost < ways[0]!.cost ? ways[1] : ways[0]!;
      for (const line of best.lines) {
        if (!lines.includes(line)) lines.push(line);
        const spans = clipLine(line, [face]).filter(([a, b]) => b - a > 0.6).map(([a, b]): Span => [a - 0.2, b + 0.2]);
        if (!spans.length) continue;
        floor.minor.set(line, joinSpans([...(floor.minor.get(line) ?? []), ...spans], 0.45));
        more = true;
      }
    }
    if (!more) break;
    reachOut(floor, floor.minor, 3.2);
  }
}

/**
 * A beam that divides a slab is drawn right across it, which in a house without inner bearing walls can be the whole house. Where it would run
 * too far, a main beam goes across below it, under a wall if there is one near the middle, and that one gets the columns.
 */
function holdLong(lines: Line[], floor: Floor, maxSpan: number): void {
  const mains = (l: Line): number[] => [...floor.main].flatMap(([m, spans]) => {
    const x = m === l ? null : crossing(l, m);
    return x && covers(spans, x.t, 0.3) ? [x.s] : [];
  }).sort((a, b) => a - b);
  const given = new Set<string>();
  for (let round = 0; round < 12; round++) {
    const long = [...floor.minor].flatMap(([l, spans]) => {
      const held = mains(l);
      return spans.flatMap(([a, b]) => {
        const stops = [a, ...held.filter((s) => s > a + 0.3 && s < b - 0.3), b];
        return stops.slice(1).map((to, i) => ({ l, from: stops[i]!, to, key: `${lines.indexOf(l)}:${stops[i]!.toFixed(1)}` }));
      });
    }).filter((q) => q.to - q.from > maxSpan * 1.5 && !given.has(q.key)).sort((p, q) => q.to - q.from - p.to + p.from)[0];
    if (!long) return;
    const { l, from, to } = long;
    const L = to - from;
    const parts = Math.ceil(L / (maxSpan * 1.2));
    const ideal = Array.from({ length: parts - 1 }, (_, k) => from + (L * (k + 1)) / parts);
    const d = l.n.x < -1e-6 || (Math.abs(l.n.x) <= 1e-6 && l.n.y < 0) ? { x: -l.n.x, y: -l.n.y } : l.n;
    const n = perp(d);
    const across = [
      ...lines.flatMap((m) => {
        const x = Math.abs(dot(m.d, l.d)) < 0.1 && m.runs.length ? crossing(l, m) : null;
        return x && x.s > from + L * 0.2 && x.s < to - L * 0.2 ? [{ m, s: x.s }] : [];
      }),
      ...ideal.map((s) => ({ m: { d, n, c: dot(onLine(l, s), n), runs: [] } as Line, s })),
    ];
    let best: { m: Line; span: Span; cost: number } | null = null;
    for (const { m, s } of across) {
      const t = along(m, onLine(l, s));
      const inside = clipLine(m, floor.area).find(([a, b]) => t > a && t < b);
      if (!inside) continue;
      const held = mains(m);
      const span: Span = [Math.max(inside[0], ...held.filter((x) => x < t - 0.6)), Math.min(inside[1], ...held.filter((x) => x > t + 0.6))];
      const wall = joinSpans(m.runs.filter((r) => r.level === floor.index - 1 || r.level === floor.index).map((r): Span => [Math.max(span[0], r.from), Math.min(span[1], r.to)]).filter(([a, b]) => b > a))
        .reduce((q, [a, b]) => q + b - a, 0) / (span[1] - span[0]);
      const cost = ((span[1] - span[0]) / maxSpan) * (1.6 - wall) + (1 - wall) * 2 + (Math.min(...ideal.map((q) => Math.abs(q - s))) / maxSpan) * 2.5;
      if (!best || cost < best.cost) best = { m, span, cost };
    }
    if (!best) {
      given.add(long.key);
      continue;
    }
    if (!lines.includes(best.m)) lines.push(best.m);
    floor.main.set(best.m, joinSpans([...(floor.main.get(best.m) ?? []), best.span], 0.3));
    const rest = takeAway(floor.minor.get(best.m) ?? [], [best.span]).filter(([a, b]) => b - a > 0.6);
    if (rest.length) floor.minor.set(best.m, rest);
    else floor.minor.delete(best.m);
  }
}

/** The best row of beams across a slab: `side` is the way the row runs, `length` how long each beam gets. */
function rowOfBeams(floor: Floor, lines: Line[], face: Region, heart: Vec2, side: { d: Vec2; from: number; to: number }, length: number, reach: number): { lines: Line[]; cost: number } {
  const u = side.d;
  const v = perp(u);
  const mid = (side.from + side.to) / 2;
  const wide = side.to - side.from;
  const middle = mad(heart, u, mid - dot(heart, u));
  const picks: (Pick & { line?: Line })[] = [];
  for (const l of lines) {
    if (Math.abs(cross(l.d, v)) > 0.02) continue;
    const s = dot(onLine(l, dot(middle, l.d)), u) - mid;
    if (Math.abs(s) > wide / 2 - 0.6) continue;
    const inside = clipLine(l, [face]).reduce((t, [a, b]) => t + b - a, 0);
    const wall = joinSpans(l.runs.filter((r) => r.level === floor.index - 1 || r.level === floor.index).flatMap((r) => clipLine(l, [face], r.from, r.to)));
    const share = wall.reduce((t, [a, b]) => t + b - a, 0) / Math.max(inside, 0.1);
    if (share > 0.2) picks.push({ s, cost: 0.5 + (1 - share) * 2, line: l });
  }
  for (let s = -wide / 2 + 1.2; s <= wide / 2 - 1.2; s += 0.25) picks.push({ s, cost: 3.4 });
  const gap = (g: number): number => (g < 1.2 ? 1.5 : 0) + 0.3 * (g / reach) ** 2 + (g > reach ? 2 + (g - reach) * 6 : 0);
  const { at, cost } = pickPoints(-wide / 2, wide / 2, picks, gap, gap, gap, gap(wide));
  const d = v.x < -1e-6 || (Math.abs(v.x) <= 1e-6 && v.y < 0) ? { x: -v.x, y: -v.y } : v;
  const n = perp(d);
  return {
    lines: at.map((s) => picks.find((p) => p.s === s && p.line)?.line ?? { d, n, c: dot(mad(middle, u, s), n), runs: [] }),
    cost: cost + at.length * 0.7 * (length / reach) ** 2,
  };
}

/** Beams along the edges of stair holes that have no wall beside them. */
function aroundStairs(ctx: HouseContext, lines: Line[], floor: Floor): void {
  for (const hole of ctx.voids[floor.index] ?? []) {
    let ring = hole.outer;
    if (ring.length > 8) {
      const b = orientedBounds(ring);
      ring = orientedRect(b.center, b.width, b.depth, b.angle);
    }
    const edges = ring.map((p, i) => [p, ring[(i + 1) % ring.length]!] as const).filter(([p, q]) => dist(p, q) > 0.8).sort((e, f) => dist(f[0], f[1]) - dist(e[0], e[1]));
    // The beam along one edge may be what holds the end of the next, so those with nothing close by wait for a second round.
    for (const [slack, [p, q]] of [1.2, Infinity].flatMap((s) => edges.map((e) => [s, e] as const))) {
      const m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      const near = [...floor.main.keys(), ...floor.minor.keys()].some((l) => {
        const d = { x: q.x - p.x, y: q.y - p.y };
        return Math.abs(cross(l.d, d)) < 0.05 * dist(p, q) && Math.abs(offLine(l, m)) < 0.55 && covers(spansOf(floor, l), along(l, m), 0.1);
      });
      if (near) continue;
      let d = { x: (q.x - p.x) / dist(p, q), y: (q.y - p.y) / dist(p, q) };
      if (d.x < -1e-6 || (Math.abs(d.x) <= 1e-6 && d.y < 0)) d = { x: -d.x, y: -d.y };
      const n = perp(d);
      const away = pointInRing(mad(m, n, 0.05), ring) ? -0.115 : 0.115;
      const base = mad(m, n, away);
      if (!floor.area.some((r) => pointInRegion(base, r))) continue;
      const line: Line = { d, n, c: dot(base, n), runs: [] };
      const half = dist(p, q) / 2;
      const s = along(line, m);
      const meets: number[] = [];
      for (const o of new Set([...floor.main.keys(), ...floor.minor.keys()])) {
        const x = crossing(line, o);
        if (x && spansOf(floor, o).some(([a, b]) => x.t > a - 0.3 && x.t < b + 0.3)) meets.push(x.s);
      }
      const lo = Math.max(...meets.filter((x) => x < s - half + 0.6));
      const hi = Math.min(...meets.filter((x) => x > s + half - 0.6));
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi - lo > Math.min(10, half * 2 + slack) || hi - lo < 0.8) continue;
      lines.push(line);
      floor.minor.set(line, [[lo, hi]]);
    }
  }
}

/** What is left of the floor between the beams. */
export function panels(floor: { area: Region[]; main: ReadonlyMap<Line, Span[]>; minor: ReadonlyMap<Line, Span[]> }): Region[] {
  const bands: Region[] = [];
  for (const map of [floor.main, floor.minor]) for (const [l, spans] of map) for (const [a, b] of spans) bands.push(region(orientedRect(onLine(l, (a + b) / 2), b - a + 0.2, 0.2, Math.atan2(l.d.y, l.d.x))));
  return subtract(floor.area, bands).filter((r) => regionArea(r) > 0.4);
}

/** How bad it is to put a column at a point of a level: 0 inside a wall, more out in the open, `Infinity` in a door. */
export function spotCost(ctx: HouseContext, level: number, p: Vec2): number {
  const g = ctx.geoms[level]!;
  let wall = false;
  let glass = false;
  let near = Infinity;
  for (const w of g.walls.values()) {
    if (w.wall.role === 'divider' || w.wall.role === 'parapet') continue;
    const q = nearestOnSegment(p, w.wall.a, w.wall.b);
    near = Math.min(near, q.distance - w.half);
    if (q.distance > w.half + 0.06) continue;
    if (w.wall.role === 'glass') glass = true;
    else wall = true;
    const s = dist(q.point, w.wall.a);
    for (const o of w.openings) if (Math.abs(s - o.t) < o.width / 2 + CLEAR) return BLOCKED;
  }
  for (const s of ctx.byKind.stair) {
    if (s.hidden) continue;
    const at = ctx.levels.findIndex((l) => l.id === s.levelId);
    if (at !== level && at !== level - 1) continue;
    const layout = stairLayout(s, s.rise ?? ctx.levels[at]!.height);
    if (!wall && pointInRing(p, at === level ? layout.footprint : layout.void)) return BLOCKED;
  }
  if (wall || ctx.byKind.column.some((c) => c.decorative && c.width > 0.2 && c.levelId === ctx.levels[level]!.id && dist(c.position, p) < 0.3)) return 0;
  if (glass) return 1.5;
  if (g.footprint.some((r) => pointInRegion(p, r))) return near < 0.3 ? 4 : IN_ROOM;
  if (ctx.byKind.slab.some((s) => s.use === 'driveway' && pointInRing(p, s.polygon))) return 3;
  return 0.6;
}

/** Sets out the whole frame. `fixed` are columns that are already there and stay. */
export function planFrame(house: HouseContext, maxSpan: number, fixed: readonly { at: Vec2; from: number; to: number }[] = []): FramePlan {
  const ctx = framed(house);
  const lines = wallLines(ctx);
  const n = ctx.levels.length;
  const floors: Floor[] = [];
  for (let f = 1; f <= n; f++) {
    const floor = mainSpans(ctx, lines, f, maxSpan);
    splitSlabs(ctx, lines, floor);
    holdLong(lines, floor, maxSpan);
    floors.push(floor);
  }
  const columns: PlannedColumn[] = fixed.map((c) => ({ ...c, lines: lines.filter((l) => Math.abs(offLine(l, c.at)) < 0.3).sort(byWeight) }));
  const spot = new Map<string, number>();
  const cost = (level: number, p: Vec2): number => {
    const key = `${level}:${p.x.toFixed(2)}:${p.y.toFixed(2)}`;
    let c = spot.get(key);
    if (c === undefined) spot.set(key, (c = spotCost(ctx, level, p)));
    return c;
  };

  for (let f = n; f >= 1; f--) {
    const floor = floors[f - 1]!;
    const order = [...floor.main].sort((a, b) => weight(b[0]) - weight(a[0]) || longest(b[1]) - longest(a[1]));
    for (const [l, spans] of order) {
      const crossings = [...new Set([...floor.main.keys(), ...floor.minor.keys()])].filter((m) => m !== l).flatMap((m) => {
        const x = crossing(l, m);
        const on = x && spansOf(floor, m).find(([a, b]) => x.t > a - 0.15 && x.t < b + 0.15);
        if (!x || !on) return [];
        // An end is held by a beam that runs past it, or that sticks out a little way from a column close by.
        const close = columns.some((c) => c.to >= f - 1 && c.from <= f - 1 && Math.abs(offLine(m, c.at)) < 0.2 && Math.abs(along(m, c.at) - x.t) < 1 && Math.abs(along(m, c.at) - x.t) > 0.2);
        return [{ s: x.s, main: floor.main.has(m), through: close || (x.t > on[0] + 0.3 && x.t < on[1] - 0.3) }];
      });
      for (const [a, b] of spans) {
        const picks: (Pick & { from: number })[] = [];
        const here = columns.filter((c) => c.to >= f - 1 && c.from <= f - 1);
        const offer = (s: number, base: number): void => {
          if (s < a - 0.05 || s > b + 0.05) return;
          const p = onLine(l, s);
          // Two columns next to each other help nobody.
          let worst = here.some((c) => dist(c.at, p) < 1.3 && dist(c.at, p) > 0.2) ? 1.2 : 0;
          let from = 0;
          let spotty = 0;
          for (let j = f - 1; j >= 0; j--) {
            const c = cost(j, p);
            if (c >= IN_ROOM && j < f - 1 && onBeam(floors[j], p)) {
              // It may stand on a beam where the storey below has no place for it.
              from = j + 1;
              worst += 4;
              break;
            }
            spotty = Math.max(spotty, c);
          }
          worst += spotty;
          picks.push({ s, cost: base + worst, from });
        };
        for (const x of crossings) offer(x.s, x.main ? 0.9 : 1);
        offer(a, 0.9);
        offer(b, 0.9);
        for (let s = a + 0.3; s < b - 0.2; s += 0.25) offer(s, 1.7);
        // Narrow piers between two windows, and places in line with a column across the room.
        for (const s of besideOpenings(ctx, l, f - 1)) offer(s, 1.6);
        for (const c of here) if (Math.abs(offLine(l, c.at)) > 1) offer(along(l, c.at), 1.15);
        for (const c of ctx.byKind.column) if (c.decorative && c.width > 0.2 && Math.abs(offLine(l, c.position)) < 0.35 && c.levelId === ctx.levels[f - 1]!.id) offer(along(l, c.position), 0.9);
        for (const c of here) if (Math.abs(offLine(l, c.at)) < 0.2) picks.push({ s: along(l, c.at), cost: 0, from: c.from });
        const gap = (g: number): number => (g < 1.4 ? 2.5 * (1.4 - g) + 0.6 : 0) + 0.3 * (g / maxSpan) ** 2 + (g > maxSpan ? (g - maxSpan) * 1.5 : 0) + (g > maxSpan * 1.5 ? (g - maxSpan * 1.5) * 7 : 0);
        // An end rests on a beam that runs past it, or else it sticks out from the last column.
        const held = (s: number): boolean => crossings.some((x) => x.main && x.through && Math.abs(x.s - s) < 0.12);
        const out = (o: number): number => (o < 0.25 ? 0 : 0.8 + 1.4 * o + (o > 1.5 ? 9 * (o - 1.5) : 0));
        const end = (s: number) => (held(s) ? (o: number): number => (o < 0.25 ? 0 : Math.min(out(o), 0.3 + gap(o))) : out);
        const none = held(a) && held(b) ? 0.6 + gap(b - a) : held(a) || held(b) ? 0.3 + out(b - a) : out(b - a) + 20;
        for (const s of pickPoints(a, b, picks, gap, end(a), end(b), none).at) {
          const p = onLine(l, s);
          if (columns.some((c) => dist(c.at, p) < 0.25 && c.to >= f - 1 && c.from <= f - 1)) continue;
          const same = picks.filter((q) => q.s === s).sort((x, y) => x.cost - y.cost)[0]!;
          // A column that was planted higher up can stand on this one.
          columns.push({ at: p, from: same.from, to: f - 1, lines: [] });
        }
      }
    }
  }
  for (const c of columns) c.lines = lines.filter((l) => Math.abs(offLine(l, c.at)) < 0.2 && (l.runs.length > 0)).sort(byWeight);

  const beams: PlannedBeam[] = [];
  for (const floor of floors) tieAcross(ctx, floor, columns, lines, maxSpan);
  for (const floor of floors) for (const minor of [false, true]) for (const [line, spans] of minor ? floor.minor : floor.main) for (const [a, b] of spans) beams.push(...cutAtSupports(floor, columns, line, a, b, minor));
  // Ground beams tie the feet of the columns together and carry the walls of the ground floor.
  const ground = ctx.geoms[0]!;
  for (const b of beams.filter((q) => q.floor === 1)) {
    const mids = [0.25, 0.5, 0.75].map((k) => onLine(b.line, b.from + (b.to - b.from) * k));
    const walled = mids.some((m) => [...ground.walls.values()].some((w) => w.wall.role !== 'divider' && nearestOnSegment(m, w.wall.a, w.wall.b).distance < 0.2));
    const held = [b.from, b.to].filter((s) => columns.some((c) => c.from === 0 && dist(c.at, onLine(b.line, s)) < 0.3)).length;
    if (held === 2 || (walled && (held === 1 || b.minor || b.to - b.from > 0.8))) beams.push({ ...b, floor: 0 });
  }
  // A ground beam that ends in the soil holds nothing.
  for (let gone = true; gone; ) {
    gone = false;
    const low = beams.filter((b) => b.floor === 0);
    for (const b of low) {
      const held = [b.from, b.to].every((s) => {
        const p = onLine(b.line, s);
        return columns.some((c) => c.from === 0 && dist(c.at, p) < 0.45) || low.some((o) => o !== b && nearestOnSegment(p, onLine(o.line, o.from), onLine(o.line, o.to)).distance < 0.2);
      });
      if (held) continue;
      beams.splice(beams.indexOf(b), 1);
      gone = true;
      break;
    }
  }
  return { columns, beams, lines };
}

/** Places along a line where a column just clears a door or window of this level or one below. */
function besideOpenings(ctx: HouseContext, l: Line, level: number): number[] {
  const out: number[] = [];
  for (const r of l.runs) {
    const g = r.level > level ? undefined : ctx.geoms[r.level]!.walls.get(r.wallId);
    if (!g) continue;
    for (const o of g.openings) for (const k of [-1, 1]) out.push(along(l, mad(g.wall.a, g.dir, o.t + k * (o.width / 2 + CLEAR + 0.002))));
  }
  return out;
}

/** Ties columns that have beams along one direction only to a neighbour across, so that the frame is stiff both ways. */
function tieAcross(ctx: HouseContext, floor: Floor, columns: readonly PlannedColumn[], lines: Line[], maxSpan: number): void {
  const here = columns.filter((c) => c.from <= floor.index - 1 && c.to >= floor.index - 1);
  const all = (): Line[] => [...new Set([...floor.main.keys(), ...floor.minor.keys()])];
  for (const c of here) {
    const own = all().filter((l) => Math.abs(offLine(l, c.at)) < 0.25 && covers(spansOf(floor, l), along(l, c.at), 0.2));
    if (!own.length || own.some((l) => own.some((m) => Math.abs(cross(l.d, m.d)) > 0.5))) continue;
    const d0 = perp(own[0]!.d);
    const d = d0.x < -1e-6 || (Math.abs(d0.x) <= 1e-6 && d0.y < 0) ? { x: -d0.x, y: -d0.y } : d0;
    const n = perp(d);
    const line = lines.find((l) => Math.abs(cross(l.d, d)) < 0.02 && Math.abs(offLine(l, c.at)) < 0.1) ?? { d, n, c: dot(c.at, n), runs: [] };
    const s = along(line, c.at);
    let best: { to: number; cost: number } | null = null;
    for (const m of all()) {
      const x = crossing(line, m);
      if (!x || Math.abs(x.s - s) < 1 || Math.abs(x.s - s) > maxSpan * 1.2 || !covers(spansOf(floor, m), x.t, 0.1)) continue;
      const lo = Math.min(s, x.s);
      const hi = Math.max(s, x.s);
      if (clipLine(line, floor.area, lo, hi).reduce((t, [p, q]) => t + q - p, 0) < hi - lo - 0.15) continue;
      const wall = joinSpans(line.runs.filter((r) => r.level === floor.index - 1 || r.level === floor.index).map((r): Span => [Math.max(lo, r.from), Math.min(hi, r.to)]).filter(([p, q]) => q > p)).reduce((t, [p, q]) => t + q - p, 0) / (hi - lo);
      const facing = here.some((k) => k !== c && Math.abs(offLine(line, k.at)) < 0.2 && Math.abs(along(line, k.at) - x.s) < 0.2);
      if (!facing && wall < 0.6) continue;
      const cost = (hi - lo) * (1 - wall * 0.7) + (facing ? 0 : 2);
      if (!best || cost < best.cost) best = { to: x.s, cost };
    }
    if (!best) continue;
    if (!lines.includes(line)) lines.push(line);
    const lo = Math.min(s, best.to);
    const hi = Math.max(s, best.to);
    // A beam put in the open only to make a slab smaller is not needed next to this one.
    for (const [m, spans] of floor.minor) {
      if (m === line || m.runs.length || Math.abs(cross(m.d, line.d)) > 0.02 || Math.abs(offLine(line, onLine(m, spans[0]![0]))) > 1.3) continue;
      const kept = takeAway(spans, [[lo, hi]]).filter(([a, b]) => b - a > 0.6);
      if (kept.length) floor.minor.set(m, kept);
      else floor.minor.delete(m);
    }
    floor.minor.set(line, joinSpans([...(floor.minor.get(line) ?? []), [lo, hi]], 0.1));
  }
}

const weight = (l: Line): number => (l.runs.some((r) => r.kind === 'outside') ? 2 : l.runs.some((r) => r.kind === 'bearing' || r.kind === 'edge') ? 1 : 0);
const byWeight = (a: Line, b: Line): number => weight(b) - weight(a) || b.runs.length - a.runs.length;

const onBeam = (floor: Floor | undefined, p: Vec2): boolean => Boolean(floor) && [...floor!.main].some(([l, spans]) => Math.abs(offLine(l, p)) < 0.1 && covers(spans, along(l, p), 0.1));

/** One beam from support to support: columns for all beams, and the beams they rest on for the minor ones. */
function cutAtSupports(floor: Floor, columns: readonly PlannedColumn[], line: Line, a: number, b: number, minor: boolean): PlannedBeam[] {
  const stops = columns.filter((c) => c.from <= floor.index - 1 && c.to >= floor.index - 1 && Math.abs(offLine(line, c.at)) < 0.25).map((c) => along(line, c.at));
  if (minor) for (const [m, spans] of floor.main) {
    const x = crossing(line, m);
    if (x && covers(spans, x.t, 0.15)) stops.push(x.s);
  }
  const at = [a, ...stops.filter((s) => s > a + 0.3 && s < b - 0.3).sort((p, q) => p - q), b].filter((s, i, list) => i === 0 || s - list[i - 1]! > 0.25);
  if (at[at.length - 1] !== b) at[at.length - 1] = b;
  const out: PlannedBeam[] = [];
  const onColumn = (s: number): boolean => columns.some((c) => c.from <= floor.index - 1 && c.to >= floor.index - 1 && dist(c.at, onLine(line, s)) < 0.3);
  for (let i = 0; i + 1 < at.length; i++) {
    // Between two columns this close a beam would only be a stiff block that an earthquake breaks first. The slab bridges the gap.
    if (at[i + 1]! - at[i]! < 1 && onColumn(at[i]!) && onColumn(at[i + 1]!)) continue;
    out.push({ floor: floor.index, line, from: at[i]!, to: at[i + 1]!, minor });
  }
  return out;
}

export const planBounds = (ctx: HouseContext) => bounds(ctx.geoms.flatMap((g) => g.footprint.flatMap((r) => r.outer)));
