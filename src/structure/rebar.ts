import type { HouseContext } from '@/build/house';
import type { Region } from '@/geometry/polygon';
import { dist, dot, fromAngle, mad, norm, perp, rad, sub } from '@/geometry/vec';
import type { Beam, Column, Footing, Id, Vec2 } from '@/model/types';
import type { StructureResult } from './analyse';
import type { BarSet, BeamDesign } from './beams';
import type { ColumnDesign } from './columns';
import { barWeight, columnSpots } from './concrete';
import { framed } from './area';
import type { FootingDesign } from './footings';
import { type Line, clipLine } from './lines';
import { COVER } from './materials';
import type { SlabDesign } from './slabs';

/*
 * Every reinforcing bar of the house as a line in space, with its shape and length for the bending schedule. Plan x and y, z up, all
 * in metres.
 */

export type Point = [number, number, number];

/** Shapes of the bending schedule: straight, one leg, two legs, closed tie, link with two hooks, and ring. */
export type BarShape = 'straight' | 'L' | 'U' | 'tie' | 'link' | 'ring';

export interface BarGroup {
  /** What the bars are for, in plain words. */
  what: string;
  dia: number;
  shape: BarShape;
  /** Straight parts between the bends, m. */
  legs: number[];
  /** Length to cut, m. */
  cut: number;
  /** One line per bar. */
  lines: Point[][];
}

export interface MemberBars {
  id: Id;
  kind: 'column' | 'beam' | 'slab' | 'footing';
  groups: BarGroup[];
}

/** How far a bar must run on beside another, or into concrete, before it can pull at its full strength. */
export const lap = (dia: number): number => Math.round((50 * dia) / 10) / 100;

const HOOK = 0.1;
const length = (l: readonly Point[]): number => l.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - l[i - 1]![0], p[1] - l[i - 1]![1], p[2] - l[i - 1]![2]) : 0), 0);
const legsOf = (l: readonly Point[]): number[] => l.slice(1).map((p, i) => Math.round(Math.hypot(p[0] - l[i]![0], p[1] - l[i]![1], p[2] - l[i]![2]) * 1000) / 1000);

function group(what: string, dia: number, shape: BarShape, lines: Point[][], more = 0): BarGroup | null {
  if (!lines.length) return null;
  const long = lines.reduce((a, b) => (length(b) > length(a) ? b : a));
  const mean = lines.reduce((s, l) => s + length(l), 0) / lines.length;
  return { what, dia, shape, legs: legsOf(long), cut: mean + more, lines };
}

const put = (out: BarGroup[], g: BarGroup | null): void => {
  if (g) out.push(g);
};

/** Places along a member at which ties sit: close together at both ends, further apart between. `joint` is a stretch where bars overlap, with ties no further apart than 100 mm. */
function tieSpots(from: number, to: number, zone: number, close: number, wide: number, joint?: [number, number]): number[] {
  const L = to - from;
  if (L <= 0.05) return [];
  const out: number[] = [];
  const z = Math.min(zone, L / 2);
  const a = Math.max(1, Math.ceil(z / close - 1e-6));
  for (let i = 0; i <= a; i++) out.push(from + (z * i) / a);
  const fill = (p: number, q: number, spacing: number): void => {
    const m = Math.max(1, Math.ceil((q - p) / spacing - 1e-6));
    for (let i = 1; i <= m; i++) out.push(p + ((q - p) * i) / m);
  };
  const [p, q] = [from + z, to - z];
  const [ja, jb] = joint ? [Math.min(q, Math.max(p, joint[0])), Math.min(q, Math.max(p, joint[1]))] : [q, q];
  if (q - p > 0.02) {
    if (ja - p > 0.02) fill(p, ja, wide);
    if (jb - ja > 0.02) fill(ja, jb, Math.min(wide, 0.1));
    if (q - jb > 0.02) fill(jb, q, wide);
  }
  for (let i = 0; i <= a; i++) out.push(to - z + (z * i) / a);
  return out.filter((s, i) => i === 0 || s - out[i - 1]! > 0.02);
}

/** Heights of the floors: the plinth, then the top of every slab. */
export const floorHeights = (ctx: HouseContext): number[] => [ctx.levels[0]!.elevation - ctx.levels[0]!.slab, ...ctx.levels.map((l) => l.elevation + l.height)];

/** Where the bars of a storey begin and stop, and where its floors lie. */
interface ColumnRun {
  bottom: number;
  top: number;
  /** Height at which the bars begin, and at which they stop after they have run beside those of the next storey. */
  from: number;
  to: number;
  starts: boolean;
  ends: boolean;
}

function columnBars(c: Column, d: ColumnDesign, { bottom, top, from, to, starts, ends }: ColumnRun): BarGroup[] {
  const out: BarGroup[] = [];
  const u = fromAngle(rad(c.rotation));
  const v = perp(u);
  const at = (x: number, y: number, z: number): Point => [c.position.x + u.x * x + v.x * y, c.position.y + u.y * x + v.y * y, z];
  const shape = c.shape === 'round' ? 'round' : 'rect';
  const inset = COVER.column + d.ties.dia / 1000;
  const spots = columnSpots(shape, c.width, c.depth, d.bars, inset + d.bars.dia / 2000);
  const foot = 0.3;
  const bars = spots.map((s): Point[] => {
    const r = Math.hypot(s.x, s.y) || 1;
    const line: Point[] = [];
    if (starts) line.push(at(s.x + (s.x / r) * foot, s.y + (s.y / r) * foot, bottom));
    line.push(at(s.x, s.y, from));
    if (ends) {
      const bend = (12 * d.bars.dia) / 1000;
      line.push(at(s.x, s.y, top - 0.04), at(s.x - (s.x / r) * bend, s.y - (s.y / r) * bend, top - 0.04));
    } else line.push(at(s.x, s.y, to));
    return line;
  });
  put(out, group(starts ? 'Main bars, from the footing up' : 'Main bars', d.bars.dia, starts && ends ? 'U' : starts || ends ? 'L' : 'straight', bars));
  const at0 = starts ? bottom + 0.15 : bottom + 0.05;
  // Bars that come up from below overlap with these ones, and ties hold the two together there.
  const overlap: [number, number] | undefined = starts || from <= at0 + 0.1 ? undefined : [from - 0.05, from + lap(d.bars.dia) + 0.05];
  const levels = tieSpots(at0, top - 0.05, d.ties.zone, d.ties.ends, d.ties.middle, overlap);
  if (shape === 'round') {
    const r = c.width / 2 - COVER.column - d.ties.dia / 2000;
    put(out, group('Rings', d.ties.dia, 'ring', levels.map((z) => Array.from({ length: 17 }, (_x, i) => at(r * Math.cos((i * Math.PI) / 8), r * Math.sin((i * Math.PI) / 8), z))), 2 * HOOK));
    return out;
  }
  const w = c.width / 2 - COVER.column - d.ties.dia / 2000;
  const h = c.depth / 2 - COVER.column - d.ties.dia / 2000;
  put(out, group('Ties', d.ties.dia, 'tie', levels.map((z) => [at(-w, -h, z), at(w, -h, z), at(w, h, z), at(-w, h, z), at(-w, -h, z)]), 2 * HOOK));
  // Links hold the bars that sit between the corners.
  const across = spots.filter((s, i) => i < d.bars.across * 2 && i % 2 === 0 && i > 0 && i < d.bars.across * 2 - 2).map((s) => s.x);
  const along = spots.slice(d.bars.across * 2).filter((_s, i) => i % 2 === 0).map((s) => s.y);
  put(out, group('Links across the depth', d.ties.dia, 'link', levels.flatMap((z) => across.map((x): Point[] => [at(x, -h, z + 0.01), at(x, h, z + 0.01)])), 2 * HOOK));
  put(out, group('Links across the width', d.ties.dia, 'link', levels.flatMap((z) => along.map((y): Point[] => [at(-w, y, z + 0.02), at(w, y, z + 0.02)])), 2 * HOOK));
  return out;
}

interface EndOf {
  /** Half the support, measured along the beam. */
  half: number;
  /** The next beam in line when it has the same bars: these run through to the middle of it, or past the column and a little further. */
  next: { length: number; half: number; clear: number } | null;
  /** Another beam goes on in the same line, with bars of its own. */
  past: boolean;
}

function beamBars(b: Beam, d: BeamDesign, top: number, ends: [EndOf, EndOf]): BarGroup[] {
  const out: BarGroup[] = [];
  const L = dist(b.a, b.b);
  const u = norm(sub(b.b, b.a));
  const v = perp(u);
  const at = (s: number, x: number, z: number): Point => [b.a.x + u.x * s + v.x * x, b.a.y + u.y * s + v.y * x, top + z];
  const inset = COVER.beam + d.ties.dia / 1000;
  const across = (n: number, i: number, dia: number): number => (n < 2 ? 0 : (-1 + (2 * i) / (n - 1)) * (b.width / 2 - inset - dia / 2000));
  const room = (dia: number): number => Math.max(2, Math.floor((b.width - 2 * inset + 0.025) / (dia / 1000 + Math.max(0.025, dia / 1000))));
  /** Bars side by side, the rest in a second row. */
  const rows = (set: BarSet, z: number, dir: 1 | -1, taken = 0): [number, number][] => {
    const per = room(set.dia);
    const spots: [number, number][] = [];
    if (taken) {
      // Extra bars fill the gaps between the ones that run through, and go below them when there is no gap left.
      const gaps = Math.max(0, per - taken);
      for (let i = 0; i < set.count; i++) spots.push(i < gaps ? [across(gaps + 2, i + 1, set.dia), z] : [across(Math.max(2, set.count - gaps), i - gaps, set.dia), z + dir * (set.dia / 1000 + 0.025)]);
      return spots;
    }
    const firstRow = Math.min(per, set.count);
    for (let i = 0; i < set.count; i++) spots.push(i < firstRow ? [across(firstRow, i, set.dia), z] : [across(Math.max(2, set.count - firstRow), i - firstRow, set.dia), z + dir * (set.dia / 1000 + 0.025)]);
    return spots;
  };
  /**
   * One bar from end to end. At an outer column it turns down or up into it. Where a beam with the same bars goes on, it runs through
   * and overlaps with the next one: at the top in the middle of the span, at the bottom away from the columns.
   */
  const long = (x: number, z: number, dia: number, bend: 1 | -1, from = 0, to = L): Point[] => {
    const line: Point[] = [];
    const leg = Math.min(Math.max((12 * dia) / 1000, lap(dia) - Math.max(0.2, ends[0].half * 2)), b.depth - 0.08);
    if (from === 0) {
      if (ends[0].next) line.push(at(bend < 0 ? L / 2 - lap(dia) / 2 : ends[0].half + 2 * b.depth, x, z));
      else if (ends[0].past) line.push(at(-ends[0].half - lap(dia), x, z));
      else line.push(at(-ends[0].half + COVER.column + 0.02, x, z + bend * leg), at(-ends[0].half + COVER.column + 0.02, x, z));
    } else line.push(at(from, x, z));
    if (to === L) {
      const n = ends[1].next;
      if (n) line.push(at(L + (bend < 0 ? n.length / 2 + lap(dia) / 2 : ends[1].half + 2 * b.depth + lap(dia)), x, z));
      else if (ends[1].past) line.push(at(L + ends[1].half + lap(dia), x, z));
      else line.push(at(L + ends[1].half - COVER.column - 0.02, x, z), at(L + ends[1].half - COVER.column - 0.02, x, z + bend * leg));
    } else line.push(at(to, x, z));
    return line;
  };
  const shapeOf = (n: number): BarShape => (n === 4 ? 'U' : n === 3 ? 'L' : 'straight');
  const add = (what: string, set: BarSet, z: number, dir: 1 | -1, from: number, to: number, taken = 0): void => {
    const lines = rows(set, z, dir, taken).map(([x, h]) => long(x, h, set.dia, dir, from, to));
    put(out, group(what, set.dia, shapeOf(lines[0]!.length), lines));
  };
  const zTop = -(inset + d.top.dia / 2000);
  add('Bottom bars', d.bottom, -b.depth + inset + d.bottom.dia / 2000, 1, 0, L);
  add('Top bars', d.top, zTop, -1, 0, L);
  // Bars over a column between two like beams belong to the first of them.
  if (d.start && !ends[0].next) add('More top bars at the first support', d.start, zTop, -1, 0, ends[0].half + d.clear * 0.27, d.top.count);
  const n = ends[1].next;
  if (d.end) add(n ? 'More top bars over the column between' : 'More top bars at the second support', d.end, zTop, -1, L - ends[1].half - d.clear * 0.27, n ? L + ends[1].half + n.clear * 0.27 : L, d.top.count);
  if (d.side) {
    const rowsN = d.side.count / 2;
    const lines: Point[][] = [];
    for (let i = 0; i < rowsN; i++) for (const s of [-1, 1]) lines.push([at(0, s * (b.width / 2 - inset - 0.005), -b.depth * ((i + 1) / (rowsN + 1))), at(L, s * (b.width / 2 - inset - 0.005), -b.depth * ((i + 1) / (rowsN + 1)))]);
    put(out, group('Bars on the sides', d.side.dia, 'straight', lines));
  }
  const w = b.width / 2 - COVER.beam - d.ties.dia / 2000;
  const [lo, hi] = [-b.depth + COVER.beam + d.ties.dia / 2000, -COVER.beam - d.ties.dia / 2000];
  const spots = tieSpots(ends[0].half + 0.05, L - ends[1].half - 0.05, d.ties.zone, d.ties.ends, d.ties.middle);
  const loop = (half: number, shift: number) => (s: number): Point[] => [at(s + shift, -half, hi), at(s + shift, -half, lo), at(s + shift, half, lo), at(s + shift, half, hi), at(s + shift, -half, hi)];
  put(out, group('Ties', d.ties.dia, 'tie', spots.map(loop(w, 0)), 2 * HOOK));
  if (d.ties.legs > 2) put(out, group('Inner ties', d.ties.dia, 'tie', spots.map(loop(w * 0.4, 0.012)), 2 * HOOK));
  return out;
}

/** Parallel bars that fill an area. `reach` lengthens them into the beams at both ends. */
function fill(area: readonly Region[], angle: number, spacing: number, z: number, reach: number, cut?: (span: [number, number], line: Line) => [number, number][]): Point[][] {
  const d = fromAngle(angle);
  const n = perp(d);
  const cs = area.flatMap((r) => r.outer.map((p) => dot(p, n)));
  const lo = Math.min(...cs);
  const hi = Math.max(...cs);
  const count = Math.max(1, Math.floor((hi - lo - 0.05) / spacing) + 1);
  const start = (lo + hi - (count - 1) * spacing) / 2;
  const out: Point[][] = [];
  for (let i = 0; i < count; i++) {
    const line: Line = { d, n, c: start + i * spacing, runs: [] };
    for (const s of clipLine(line, area)) {
      if (s[1] - s[0] < 0.15) continue;
      for (const [a, b] of cut ? cut(s, line) : [[s[0] - reach, s[1] + reach] as [number, number]]) {
        const p = mad({ x: d.x * a, y: d.y * a }, n, line.c);
        const q = mad({ x: d.x * b, y: d.y * b }, n, line.c);
        out.push([[p.x, p.y, z], [q.x, q.y, z]]);
      }
    }
  }
  return out;
}

function slabBars(d: SlabDesign, top: number): BarGroup[] {
  const out: BarGroup[] = [];
  const area = [d.region];
  const low = top - d.thickness + COVER.slab;
  const high = top - COVER.slab;
  const long = d.angle + Math.PI / 2;
  const mm = (x: number): number => x / 1000;
  if (d.type === 'cantilever') {
    // Main bars lie at the top and reach back into the house one and a half times as far as they stick out.
    const back = d.goesOn[0] || !d.goesOn[1];
    const deep = 1.2 * d.short;
    put(out, group('Top bars, reaching back into the house', d.top.dia, 'straight', fill(area, d.angle, d.top.spacing, high - mm(d.top.dia) / 2, 0, ([a, b]) => [back ? [a - deep, b - 0.03] : [a + 0.03, b + deep]])));
    put(out, group('Spreaders', d.bottom[1].dia, 'straight', fill(area, long, Math.max(0.15, d.bottom[1].spacing), high - mm(d.top.dia) - mm(d.bottom[1].dia) / 2, -0.03)));
    return out;
  }
  put(out, group('Bottom bars, short way', d.bottom[0].dia, 'straight', fill(area, d.angle, d.bottom[0].spacing, low + mm(d.bottom[0].dia) / 2, 0.12)));
  put(out, group('Bottom bars, long way', d.bottom[1].dia, 'straight', fill(area, long, d.bottom[1].spacing, low + mm(d.bottom[0].dia) + mm(d.bottom[1].dia) / 2, 0.12)));
  const reach = 0.3 * d.short;
  const edge = ([a, b]: [number, number]): [number, number][] => (b - a <= 2 * reach + 0.2 ? [[a - 0.12, b + 0.12]] : [[a - 0.12, a + reach], [b - reach, b + 0.12]]);
  put(out, group('Top bars over the beams, short way', d.top.dia, 'straight', fill(area, d.angle, d.top.spacing, high - mm(d.top.dia) / 2, 0, edge)));
  if (d.type === 'both ways') put(out, group('Top bars over the beams, long way', d.top.dia, 'straight', fill(area, long, d.top.spacing, high - mm(d.top.dia) * 1.5, 0, edge)));
  return out;
}

function footingBars(f: Footing, d: FootingDesign): BarGroup[] {
  const out: BarGroup[] = [];
  const u = fromAngle(rad(f.rotation));
  const v = perp(u);
  const base = -f.founding;
  const at = (x: number, y: number, z: number): Point => [f.position.x + u.x * x + v.x * y, f.position.y + u.y * x + v.y * y, z];
  const mat = (what: string, mesh: { dia: number; spacing: number }, len: number, over: number, z: number, along: boolean, up: number): void => {
    const n = Math.max(2, Math.floor((over - 2 * COVER.footing) / mesh.spacing) + 1);
    const w = over / 2 - COVER.footing;
    const l = len / 2 - COVER.footing;
    const lines = Array.from({ length: n }, (_x, i): Point[] => {
      const t = -w + (2 * w * i) / (n - 1);
      const p = (s: number, h: number): Point => (along ? at(t, s, h) : at(s, t, h));
      return [p(-l, z + up), p(-l, z), p(l, z), p(l, z + up)];
    });
    put(out, group(what, mesh.dia, 'U', lines));
  };
  const z = base + COVER.footing + d.bottom[0].dia / 2000;
  const leg = Math.min(0.2, f.depth - 0.12);
  mat('Bottom bars, across', d.bottom[0], f.width, f.length, z, false, leg);
  mat('Bottom bars, along', d.bottom[1], f.length, f.width, z + (d.bottom[0].dia + d.bottom[1].dia) / 2000, true, leg);
  if (d.top) {
    mat('Top bars, along', d.top, f.length, f.width, base + f.depth - COVER.footing - d.top.dia / 2000, true, -leg);
    mat('Top spreaders', { dia: 10, spacing: 0.2 }, f.width, f.length, base + f.depth - COVER.footing - d.top.dia / 1000 - 0.005, false, -leg);
  }
  return out;
}

/** Half the column that holds the end of a beam, measured along the beam. Null where there is none. */
export function halfSupport(ctx: HouseContext, floor: number, p: Vec2, dir: Vec2): number | null {
  const around = [ctx.levels[Math.max(0, floor - 1)]?.id, ctx.levels[floor]?.id];
  const c = ctx.byKind.column.find((q) => !q.decorative && around.includes(q.levelId) && dist(q.position, p) < Math.max(0.35, Math.max(q.width, q.depth) / 2 + 0.05));
  if (!c) return null;
  const t = Math.abs(dot(fromAngle(rad(c.rotation)), dir));
  return c.shape === 'round' ? c.width / 2 : (t > 0.7 ? c.width : c.depth) / 2;
}

/** All bars of the house. */
export function houseBars(house: HouseContext, r: StructureResult): MemberBars[] {
  const ctx = framed(house);
  const { entities } = ctx.project;
  const z = floorHeights(ctx);
  const out: MemberBars[] = [];
  const columns = ctx.byKind.column.filter((c) => !c.decorative);
  const levelOf = (id: Id): number => ctx.levels.findIndex((l) => l.id === id);
  const footingUnder = new Map<Id, Footing>();
  for (const f of ctx.byKind.footing) for (const c of f.columns ?? []) footingUnder.set(c, f);
  // Where earthquakes matter, column bars may only be joined in the middle half of a storey. Elsewhere it is easier right above the floor.
  const strict = ctx.project.structure.ductile && r.quake !== null;
  const designs = new Map(r.columns.map((d) => [d.id, d]));
  const beside = (c: Column, level: number): Column | undefined => columns.find((q) => levelOf(q.levelId) === level && dist(q.position, c.position) < 0.3 && !designs.get(q.id)?.section);
  /** Height above a floor at which the bars of a storey begin. */
  const lift = (level: number, overlap: number): number => (strict ? Math.max(0, (z[level + 1]! - z[level]! - 0.4 - overlap) / 2) : 0);
  for (const d of r.columns) {
    if (d.section) continue;
    const c = entities[d.id] as Column;
    const li = levelOf(c.levelId);
    const f = footingUnder.get(c.id);
    const above = beside(c, li + 1);
    const below = li ? beside(c, li - 1) : undefined;
    const thin = (q: Column): number => Math.min(d.bars.dia, designs.get(q.id)?.bars.dia ?? d.bars.dia);
    const bottom = li ? (below ? z[li]! : z[li]! - 0.4) : f ? -f.founding + COVER.footing + 0.03 : z[0]! - 1;
    const top = z[li + 1]!;
    const from = below ? bottom + lift(li, lap(thin(below))) : bottom;
    const to = above ? top + lift(li + 1, lap(thin(above))) + lap(thin(above)) : top;
    out.push({ id: d.id, kind: 'column', groups: columnBars(c, d, { bottom, top, from, to, starts: li === 0, ends: !above }) });
  }
  const beams = new Map(r.beams.map((d) => [d.id, d]));
  for (const d of r.beams) {
    if (d.section) continue;
    const b = entities[d.id] as Beam;
    const dir = norm(sub(b.b, b.a));
    const end = (p: Vec2, k: 0 | 1): EndOf => {
      const half = halfSupport(ctx, d.floor, p, dir) ?? 0.115;
      const n = d.on[k] ? beams.get(d.on[k]!) : undefined;
      const past = !n && r.beams.some((q) => {
        if (q.id === d.id || q.floor !== d.floor || q.section) return false;
        const e = entities[q.id] as Beam;
        if (Math.abs(dot(norm(sub(e.b, e.a)), dir)) < 0.99) return false;
        return [e.a, e.b].some((s, i) => dist(s, p) < 0.2 && dot(sub(i ? e.a : e.b, s), dir) * (k ? 1 : -1) > 0);
      });
      return { half, next: n ? { length: n.length, half, clear: n.clear } : null, past };
    };
    out.push({ id: d.id, kind: 'beam', groups: beamBars(b, d, z[d.floor]!, [end(b.a, 0), end(b.b, 1)]) });
  }
  for (const d of r.slabs) {
    const e = d.slabId ? entities[d.slabId] : undefined;
    const canopy = e?.kind === 'slab' && e.use === 'canopy' ? ctx.levels[levelOf(e.levelId)]!.elevation + (e.top ?? 0) : z[d.floor]!;
    out.push({ id: d.id, kind: 'slab', groups: slabBars(d, canopy) });
  }
  for (const d of r.footings) out.push({ id: d.id, kind: 'footing', groups: footingBars(entities[d.id] as Footing, d) });
  return out;
}

/** Weight of a group of bars, kg. */
export const groupWeight = (g: BarGroup): number => g.lines.length * g.cut * barWeight(g.dia);

/** The bars in a form that travels fast between threads and is quick to draw: straight pieces of seven numbers, both ends and the thickness in metres. */
export interface PackedBars {
  members: { id: Id; kind: MemberBars['kind']; from: number; to: number; groups: (Omit<BarGroup, 'lines'> & { count: number; from: number; to: number })[] }[];
  pieces: Float32Array;
}

export function packBars(list: readonly MemberBars[]): PackedBars {
  const total = list.reduce((s, m) => s + m.groups.reduce((t, g) => t + g.lines.reduce((u, l) => u + l.length - 1, 0), 0), 0);
  const pieces = new Float32Array(total * 7);
  let n = 0;
  const members = list.map((m) => {
    const start = n;
    const groups = m.groups.map(({ lines, ...g }) => {
      const from = n;
      for (const l of lines) for (let i = 1; i < l.length; i++) {
        pieces.set(l[i - 1]!, n * 7);
        pieces.set(l[i]!, n * 7 + 3);
        pieces[n * 7 + 6] = g.dia / 1000;
        n++;
      }
      return { ...g, count: lines.length, from, to: n };
    });
    return { id: m.id, kind: m.kind, from: start, to: n, groups };
  });
  return { members, pieces };
}
