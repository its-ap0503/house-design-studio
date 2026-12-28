import { type Box2, bounds, distanceToRing, orientedRect, region, ringArea, subtract, unionRegions } from '@/geometry/polygon';
import { angleOf, dist, dot, fromAngle, mad, mid, mul, norm, perp, rad, sub } from '@/geometry/vec';
import type { Beam, Column, UnitSystem, Vec2 } from '@/model/types';
import { formatLength, formatSmall } from '@/model/units';
import { clipLine } from '@/structure/lines';
import { COVER } from '@/structure/materials';
import { floorOf } from '@/structure/model';
import { floorHeights } from '@/structure/rebar';
import type { SlabDesign } from '@/structure/slabs';
import { dimension, dimensionChain, readable } from '../dims';
import type { Key, View } from '../paper';
import { type Fill, type Pen, type Prim, transformPrims } from '../prims';
import { textWidth } from '../textwidth';
import { heightText } from '../upright';
import { type GridLine, type StructureFacts, floorTitle, meshShort } from './facts';

/* Plans for the people who build the frame: where every column, footing, beam and slab bar goes. */

export interface PlanLook {
  units: UnitSystem;
  /** Factor on the size of all texts. */
  t: number;
  colour: boolean;
}

const pen = (layer: string, weight: number, color?: Pen['color'], dash?: number[]): Pen => ({ layer, weight, color, dash });

/** Distances from the house to the chain of dimensions, the overall one and the middle of the first bubble, paper mm. */
const [CHAIN, OVERALL, BUBBLE] = [7, 13.5, 21];
const RADIUS = 3.1;
const FAR = 5;

/** Puts bubbles that would touch into rows behind each other. Returns the row of every line. */
function rowsOf(lines: readonly GridLine[], mm: number, t: number): number[] {
  const ends: number[] = [];
  return lines.map((l) => {
    let r = ends.findIndex((e) => l.at - e >= (RADIUS * 2 + 0.5) * t * mm);
    if (r < 0) r = ends.length < 4 ? ends.length : ends.indexOf(Math.min(...ends));
    ends[r] = l.at;
    return r;
  });
}

/** The house with everything that stands under or in it, measured along the grid. */
function reach(f: StructureFacts): { u0: number; u1: number; v0: number; v1: number } {
  const { ctx, grid } = f;
  const pts = ctx.slabs.flatMap((s) => s.flatMap((r) => r.outer));
  for (const g of ctx.byKind.footing) pts.push(...orientedRect(g.position, g.width, g.length, rad(g.rotation)));
  for (const d of f.result.slabs) pts.push(...d.region.outer);
  pts.push(...f.marks.stacks.map((s) => s.at));
  const us = pts.map((p) => dot(p, grid.u));
  const vs = pts.map((p) => dot(p, grid.v));
  return { u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
}

/** Grid lines with their bubbles above and on the left, and the distances between them. */
function gridDrawing(f: StructureFacts, mm: number, look: PlanLook): { prims: Prim[]; box: Box2 } {
  const { grid } = f;
  const { t, units } = look;
  const { u0, u1, v0, v1 } = reach(f);
  const at = (u: number, v: number): Vec2 => ({ x: grid.u.x * u + grid.v.x * v, y: grid.u.y * u + grid.v.y * v });
  const line = pen('grid', 0.13, 'soft', [6, 1.2, 0.8, 1.2]);
  const prims: Prim[] = [];
  const off = (paper: number): number => paper * mm * t;
  const rows = { across: rowsOf(grid.across, mm, t), up: rowsOf(grid.up, mm, t) };
  const deep = (list: number[]): number => BUBBLE + Math.max(0, ...list) * (RADIUS * 2 + 0.6) + RADIUS;
  const bubble = (c: Vec2, name: string): void => {
    prims.push({ k: 'arc', c, r: off(RADIUS), from: 0, to: Math.PI * 2, pen: pen('grid', 0.25), fill: { color: 'paper' } });
    prims.push({ k: 'text', at: c, text: name, size: 2 * t, bold: true, align: 'center', base: 'middle', pen: pen('grid', 0.2) });
  };
  grid.across.forEach((l, i) => {
    const y = v1 + off(BUBBLE + rows.across[i]! * (RADIUS * 2 + 0.6));
    prims.push({ k: 'line', a: at(l.at, v0 - off(FAR - 1)), b: at(l.at, y - off(RADIUS)), pen: line });
    bubble(at(l.at, y), l.name);
  });
  grid.up.forEach((l, i) => {
    const x = u0 - off(BUBBLE + rows.up[i]! * (RADIUS * 2 + 0.6));
    prims.push({ k: 'line', a: at(x + off(RADIUS), l.at), b: at(u1 + off(FAR - 1), l.at), pen: line });
    bubble(at(x, l.at), l.name);
  });
  const o = { size: 1.7 * t, feet: false };
  const chain = (list: readonly GridLine[], place: (u: number) => Vec2, sign: 1 | -1): void => {
    if (list.length < 2) return;
    prims.push(...dimensionChain(list.map((l) => l.at), place, sign * off(CHAIN), units, mm, o));
    if (list.length > 2) prims.push(...dimension(place(list[0]!.at), place(list[list.length - 1]!.at), sign * off(OVERALL), units, mm, o));
  };
  chain(grid.across, (u) => at(u, v1), 1);
  chain(grid.up, (v) => at(u0, v), 1);
  const [left, top] = [u0 - off(deep(rows.up)), v1 + off(deep(rows.across))];
  return { prims, box: bounds([at(left, top), at(u1 + off(FAR), top), at(left, v0 - off(FAR)), at(u1 + off(FAR), v0 - off(FAR))]) };
}

function planView(f: StructureFacts, title: string, look: PlanLook, make: (mm: number) => Prim[], note?: string): View {
  return {
    title, note,
    guess: (mm) => { const b = gridDrawing(f, mm, look).box; return [(b.maxX - b.minX) / mm, (b.maxY - b.minY) / mm]; },
    draw: (mm) => { const g = gridDrawing(f, mm, look); return { prims: [...g.prims, ...make(mm)], box: g.box }; },
  };
}

function columnPrims(c: Column, fill: Fill, cross = false): Prim[] {
  const p = pen('column', 0.35);
  if (c.shape === 'round') return [{ k: 'arc', c: c.position, r: c.width / 2, from: 0, to: Math.PI * 2, pen: p, fill }];
  const [w, h] = [c.width / 2, c.depth / 2];
  if (c.shape === 'steel') {
    const [g, s] = [Math.max(0.012, c.depth * 0.07), Math.max(0.005, c.width * 0.03)];
    const I = [[-w, -h], [w, -h], [w, -h + g], [s, -h + g], [s, h - g], [w, h - g], [w, h], [-w, h], [-w, h - g], [-s, h - g], [-s, -h + g], [-w, -h + g]].map(([x, y]) => ({ x: x!, y: y! }));
    return transformPrims([{ k: 'path', closed: true, pts: I, pen: { ...p, weight: 0.2 }, fill: { color: 'poche' } }], c.position, rad(c.rotation));
  }
  const pts = orientedRect(c.position, c.width, c.depth, rad(c.rotation));
  const out: Prim[] = [{ k: 'path', closed: true, pts, pen: p, fill }];
  if (cross) out.push({ k: 'line', a: pts[0]!, b: pts[2]!, pen: { ...p, weight: 0.18 } }, { k: 'line', a: pts[1]!, b: pts[3]!, pen: { ...p, weight: 0.18 } });
  return out;
}

/** Name of a column beside its upper right corner. */
function columnMark(c: Column, mark: string, mm: number, t: number): Prim {
  const a = rad(c.rotation);
  const [w, h] = c.shape === 'round' ? [c.width / 2, c.width / 2] : [(Math.abs(Math.cos(a)) * c.width + Math.abs(Math.sin(a)) * c.depth) / 2, (Math.abs(Math.sin(a)) * c.width + Math.abs(Math.cos(a)) * c.depth) / 2];
  return { k: 'text', at: { x: c.position.x + w + 0.7 * mm * t, y: c.position.y + h + 0.6 * mm * t }, text: mark, size: 1.7 * t, bold: true, align: 'left', base: 'bottom', halo: true, pen: pen('mark', 0.2) };
}

const levelOf = (f: StructureFacts, c: Column): number => f.ctx.levels.findIndex((l) => l.id === c.levelId);
const columnsOn = (f: StructureFacts, level: number): Column[] => f.ctx.byKind.column.filter((c) => !c.decorative && levelOf(f, c) === level);

/** Walls of the ground floor in the background, to show what stands where. */
const wallsBehind = (f: StructureFacts): Prim[] => (f.ctx.geoms[0]?.groups ?? []).flatMap((g) => g.solid).map((r) => ({ k: 'path', pts: r.outer, holes: r.holes, closed: true, pen: pen('below', 0.13, 'faint') }));

/** Footings with the columns that stand on them. */
export function footingPlan(f: StructureFacts, look: PlanLook): View {
  const { t, units, colour } = look;
  return planView(f, 'Columns and footings', look, (mm) => {
    const prims: Prim[] = [...wallsBehind(f)];
    const texts: Prim[] = [];
    for (const d of f.result.footings) {
      const e = f.ctx.project.entities[d.id];
      if (e?.kind !== 'footing') continue;
      const ring = orientedRect(e.position, e.width, e.length, rad(e.rotation));
      prims.push({ k: 'path', closed: true, pts: ring, pen: pen('footing', 0.35), fill: colour ? { color: '#8fa3b5', opacity: 0.22 } : undefined });
      const stands = d.columns.flatMap((c) => { const q = f.ctx.project.entities[c]; return q?.kind === 'column' ? [q] : []; });
      if (d.shape === 'pad' && stands[0]) {
        // The top of the pad is flat around the column and slopes down from there.
        const c = stands[0];
        const top = orientedRect(c.position, c.width + 0.1, (c.shape === 'round' ? c.width : c.depth) + 0.1, rad(c.rotation));
        const near = (p: Vec2): Vec2 => top.reduce((a, b) => (dist(b, p) < dist(a, p) ? b : a));
        prims.push({ k: 'path', closed: true, pts: top, pen: pen('footing', 0.13, 'soft') }, ...ring.map((p): Prim => ({ k: 'line', a: p, b: near(p), pen: pen('footing', 0.13, 'soft') })));
      }
      const b = bounds(ring);
      const wide = (b.maxX - b.minX) / mm;
      const words = [f.marks.of[d.id] ?? '', `${formatLength(d.width, units, { bare: true })} × ${formatLength(d.length, units, { bare: true })}`];
      const low = stands.length === 1 ? Math.min(...stands.map((c) => c.position.y - Math.max(c.width, c.depth) / 2)) : e.position.y + 2 * mm * t;
      const k = Math.min(1, (wide * 0.94) / Math.max(textWidth(words[0]!, 1.9 * t, true), textWidth(words[1]!, 1.5 * t)), Math.max(0.74, (low - b.minY) / mm / (5.4 * t)));
      const x = (b.minX + b.maxX) / 2;
      const y = Math.max(b.minY + 4.8 * mm * t * k, (low + b.minY) / 2 + 2.4 * mm * t * k);
      texts.push({ k: 'text', at: { x, y }, text: words[0]!, size: 1.9 * t * k, bold: true, align: 'center', base: 'top', halo: true, pen: pen('mark', 0.2) });
      texts.push({ k: 'text', at: { x, y: y - 2.7 * mm * t * k }, text: words[1]!, size: 1.5 * t * k, align: 'center', base: 'top', halo: true, pen: pen('mark', 0.18, 'soft') });
    }
    for (const c of columnsOn(f, 0)) {
      prims.push(...columnPrims(c, { color: 'poche' }));
      texts.push(columnMark(c, f.marks.of[c.id] ?? '', mm, t));
    }
    return [...prims, ...texts];
  }, 'Sizes of the footings at the bottom');
}

/** Two lines across an opening in a floor. */
function openMark(ring: readonly Vec2[]): Prim[] {
  const b = bounds(ring);
  const corner = (x: number, y: number): Vec2 => ring.reduce((a, p) => (Math.hypot(p.x - x, p.y - y) < Math.hypot(a.x - x, a.y - y) ? p : a));
  const p = pen('void', 0.13, 'soft');
  return [{ k: 'line', a: corner(b.minX, b.minY), b: corner(b.maxX, b.maxY), pen: p }, { k: 'line', a: corner(b.minX, b.maxY), b: corner(b.maxX, b.minY), pen: p }];
}

function arrow(c: Vec2, d: Vec2, half: number, ends: 'both' | 'one', mm: number, t: number): Prim[] {
  const p = pen('mark', 0.18);
  const s = 1.5 * mm * t;
  const n = perp(d);
  const tip = (e: Vec2, k: number): Prim => ({ k: 'path', closed: true, pts: [e, mad(mad(e, d, -k * s * 1.4), n, s * 0.35), mad(mad(e, d, -k * s * 1.4), n, -s * 0.35)], pen: p, fill: { color: 'ink' } });
  const [a, b] = [mad(c, d, -half), mad(c, d, half)];
  return [{ k: 'line', a, b, pen: p }, tip(b, 1), ...(ends === 'both' ? [tip(a, -1)] : [])];
}

/** Way in which a slab that sticks out points away from the house. */
const outward = (d: SlabDesign): Vec2 => mul(fromAngle(d.angle), d.goesOn[0] || !d.goesOn[1] ? 1 : -1);

/** Mark and thickness of a slab in a circle, with arrows in the directions in which it carries. */
function slabMark(f: StructureFacts, d: SlabDesign, mm: number, look: PlanLook, arrows: boolean): Prim[] {
  const { t, units } = look;
  const free = distanceToRing(d.middle, d.region.outer);
  const k = Math.min(1, Math.max(0.62, (free * 0.92) / (3.5 * t * mm)));
  const r = 3.5 * t * mm * k;
  const out: Prim[] = [];
  if (arrows) {
    const u = fromAngle(d.angle);
    const half = (l: number): number => Math.max(r + 2.4 * mm * t, Math.min(l * 0.36, 13 * mm * t));
    if (d.type === 'cantilever') {
      if (free > r * 0.8) out.push(...arrow(d.middle, outward(d), Math.min(half(d.short), d.short / 2), 'one', mm, t));
    } else {
      if (d.short / 2 > r + 2.4 * mm * t) out.push(...arrow(d.middle, u, Math.min(half(d.short), d.short / 2), 'both', mm, t));
      if (d.type === 'both ways') out.push(...arrow(d.middle, perp(u), Math.min(half(d.long), d.long / 2), 'both', mm, t));
    }
  }
  const { x, y } = d.middle;
  const mark = f.marks.of[d.id] ?? '';
  out.push(
    { k: 'arc', c: d.middle, r, from: 0, to: Math.PI * 2, pen: pen('mark', 0.2), fill: { color: 'paper' } }, { k: 'line', a: { x: x - r, y }, b: { x: x + r, y }, pen: pen('mark', 0.13) },
    { k: 'text', at: { x, y: y + r * 0.44 }, text: mark, size: Math.min(1.55 * t * k, ((r * 1.5) / mm / textWidth(mark, 1, true))), bold: true, align: 'center', base: 'middle', pen: pen('mark', 0.2) },
    { k: 'text', at: { x, y: y - r * 0.44 }, text: formatSmall(d.thickness, units, { bare: true }), size: 1.4 * t * k, align: 'center', base: 'middle', pen: pen('mark', 0.18) },
  );
  return out;
}

/** Floor area, its openings, the beams under it and the columns: the ground for both plans of a floor. */
function floorGround(f: StructureFacts, floor: number, look: PlanLook, quiet: boolean): Prim[] {
  const { ctx } = f;
  const out: Prim[] = [];
  const w = quiet ? 0.13 : 0.25;
  const area = floor ? [...(ctx.slabs[floor] ?? []), ...f.result.slabs.filter((d) => d.floor === floor && d.type === 'cantilever').map((d) => d.region)] : [];
  for (const r of unionRegions(area)) {
    out.push({ k: 'path', pts: r.outer, holes: r.holes, closed: true, pen: pen('slab', w), fill: look.colour ? { color: '#f5f2ec' } : undefined });
    for (const h of r.holes) if (ringArea(h) > 0.3) out.push(...openMark(h));
  }
  const beams = ctx.byKind.beam.filter((b) => floorOf(ctx, b) === floor);
  const rects = beams.filter((b) => b.shape !== 'steel').map((b) => region(orientedRect(mid(b.a, b.b), dist(b.a, b.b) + b.width, b.width, angleOf(sub(b.b, b.a)))));
  const posts = [floor - 1, floor].flatMap((l) => (l < 0 ? [] : columnsOn(f, l))).filter((c) => c.shape !== 'steel').map((c) => region(orientedRect(c.position, c.width, c.shape === 'round' ? c.width : c.depth, rad(c.rotation))));
  for (const r of subtract(unionRegions(rects), posts)) out.push({ k: 'path', pts: r.outer, holes: r.holes, closed: true, pen: pen('beam', quiet ? 0.13 : 0.25, quiet ? 'soft' : undefined), fill: { color: look.colour ? '#e4e9ee' : 'paper' } });
  for (const b of beams) if (b.shape === 'steel') {
    const d = norm(sub(b.b, b.a));
    out.push({ k: 'line', a: mad(b.a, d, 0.12), b: mad(b.b, d, -0.12), pen: pen('beam', quiet ? 0.3 : 0.7) });
  }
  const below = floor ? columnsOn(f, floor - 1) : columnsOn(f, 0);
  const above = floor ? columnsOn(f, floor) : below;
  const over = (c: Column, list: readonly Column[]): boolean => list.some((q) => dist(q.position, c.position) < 0.3);
  for (const c of below) out.push(...columnPrims(c, over(c, above) || floor === 0 ? { color: 'poche' } : { color: 'paper', hatch: 'diagonal', spacing: 0.9 }));
  for (const c of above) if (!over(c, below)) out.push(...columnPrims(c, { color: 'paper' }, true));
  return out;
}

const beamSizeText = (f: StructureFacts, b: Beam, units: UnitSystem): string => f.design.beam.get(b.id)?.section ?? `${formatSmall(b.width, units, { bare: true })} × ${formatSmall(b.depth, units, { bare: true })}`;

const touch = (p: Box2, q: Box2): boolean => p.minX < q.maxX && q.minX < p.maxX && p.minY < q.maxY && q.minY < p.maxY;

/** Name and size of a beam along its upper or left side, where nothing else is written yet. */
function beamText(f: StructureFacts, b: Beam, mm: number, look: PlanLook, taken: Box2[]): Prim[] {
  const { t, units } = look;
  const angle = readable(angleOf(sub(b.b, b.a)));
  const up = { x: -Math.sin(angle), y: Math.cos(angle) };
  const along = fromAngle(angle);
  const mark = f.marks.of[b.id] ?? '';
  const size = beamSizeText(f, b, units);
  const free = (dist(b.a, b.b) - 0.3) / mm;
  const [wm, ws] = [textWidth(mark, 1.6 * t, true), textWidth(size, 1.4 * t)];
  const gap = 1.3 * t;
  const middle = mad(mid(b.a, b.b), up, (b.shape === 'steel' ? 0.13 : b.width / 2) + 0.6 * mm * t);
  const p = pen('mark', 0.2);
  /** Box round a text of this length that starts so far from the middle. */
  const boxAt = (shift: number, wide: number): Box2 => bounds([[-wide / 2, 0], [wide / 2, 0], [wide / 2, 2 * t], [-wide / 2, 2 * t]].map(([x, y]) => mad(mad(middle, along, (shift + x!) * mm), up, y! * mm)));
  for (const both of [true, false]) {
    const wide = both ? wm + ws + gap : wm;
    const k = both ? 1 : Math.max(0.7, Math.min(1, free / wm));
    const slack = Math.max(0, (free - wide * k) / 2);
    if (both && wide > free) continue;
    const shifts = [0, 0.3, -0.3, 0.55, -0.55, 0.8, -0.8, 1, -1].map((s) => s * slack);
    const shift = shifts.find((s) => !taken.some((q) => touch(q, boxAt(s, wide * k)))) ?? (both ? null : 0);
    if (shift === null) continue;
    taken.push(boxAt(shift, wide * k));
    const c = mad(middle, along, shift * mm);
    if (!both) return [{ k: 'text', at: c, text: mark, size: 1.6 * t * k, bold: true, angle, align: 'center', base: 'bottom', halo: true, pen: p }];
    return [
      { k: 'text', at: mad(c, along, ((wm - wide) / 2) * mm), text: mark, size: 1.6 * t, bold: true, angle, align: 'center', base: 'bottom', halo: true, pen: p },
      { k: 'text', at: mad(c, along, ((wide - ws) / 2) * mm), text: size, size: 1.4 * t, angle, align: 'center', base: 'bottom', halo: true, pen: { ...p, weight: 0.18, color: 'soft' } },
    ];
  }
  return [];
}

/** Beams, slabs and columns that carry one floor. */
export function framingPlan(f: StructureFacts, floor: number, look: PlanLook): View {
  const { ctx } = f;
  const name = floorTitle(ctx, floor);
  return planView(f, floor ? `Beams and slabs that carry the ${name.toLowerCase()}` : 'Ground beams', look, (mm) => {
    const { t } = look;
    const slabs = f.result.slabs.filter((d) => d.floor === floor);
    const posts = (floor ? columnsOn(f, floor - 1) : columnsOn(f, 0)).map((c) => columnMark(c, f.marks.of[c.id] ?? '', mm, t));
    const taken: Box2[] = [
      ...slabs.map(({ middle: { x, y } }) => { const r = 3.6 * mm * t; return { minX: x - r, minY: y - r, maxX: x + r, maxY: y + r }; }),
      ...posts.flatMap((p) => (p.k === 'text' ? [{ minX: p.at.x - 0.5 * mm, minY: p.at.y - 0.3 * mm, maxX: p.at.x + (textWidth(p.text, p.size, true) + 1) * mm, maxY: p.at.y + p.size * mm }] : [])),
      ...columnsOn(f, Math.max(0, floor - 1)).map((c) => bounds(orientedRect(c.position, c.width, c.depth, rad(c.rotation)))),
    ];
    return [
      ...(floor ? [] : wallsBehind(f)), ...floorGround(f, floor, look, false), ...slabs.flatMap((d) => slabMark(f, d, mm, look, true)),
      ...ctx.byKind.beam.filter((b) => floorOf(ctx, b) === floor).flatMap((b) => beamText(f, b, mm, look, taken)), ...posts,
    ];
  }, floor ? 'Seen from above, before the concrete is poured' : 'Tie the columns together under the walls');
}

/** A bar on a slab plan with the text beside it. */
interface BarStroke {
  a: Vec2;
  b: Vec2;
  words: string;
  top: boolean;
  /** Short strokes at the start and the end. */
  hook: [boolean, boolean];
}

const BAR_TEXT = 1.4;
const textShare = (s: BarStroke, mm: number, t: number): number => Math.min(1, (dist(s.a, s.b) / (textWidth(s.words, BAR_TEXT * t) * mm)) * 0.98);

/** Corners of the text beside a bar. */
function textBox(s: BarStroke, mm: number, t: number): Box2 | null {
  const k = textShare(s, mm, t);
  if (!s.words || k < 0.78) return null;
  const angle = readable(angleOf(sub(s.b, s.a)));
  const [u, up] = [fromAngle(angle), { x: -Math.sin(angle), y: Math.cos(angle) }];
  const c = mad(mid(s.a, s.b), up, (s.top ? -1 : 1) * (0.6 + BAR_TEXT / 2) * mm * t);
  const [w, h] = [(textWidth(s.words, BAR_TEXT * t * k) * mm) / 2 + 0.4 * mm, (BAR_TEXT / 2 + 0.4) * mm * t];
  return bounds([[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, y]) => mad(mad(c, u, x!), up, y!)));
}

/** Whether a line passes through a box. Good enough for lines that run along the sides of it or nearly so. */
function through(a: Vec2, b: Vec2, q: Box2): boolean {
  for (let i = 0; i <= 24; i++) {
    const p = { x: a.x + ((b.x - a.x) * i) / 24, y: a.y + ((b.y - a.y) * i) / 24 };
    if (p.x > q.minX && p.x < q.maxX && p.y > q.minY && p.y < q.maxY) return true;
  }
  return false;
}
/** How much a bar gets in the way of those already drawn. */
function clash(s: BarStroke, drawn: readonly { s: BarStroke; box: Box2 | null }[], marks: readonly Box2[], mm: number, t: number): number {
  const box = textBox(s, mm, t);
  let n = 0;
  for (const m of marks) n += (box && touch(box, m) ? 4 : 0) + (through(s.a, s.b, m) ? 2 : 0);
  for (const o of drawn) {
    if (box && o.box && touch(box, o.box)) n += 4;
    if (box && through(o.s.a, o.s.b, box)) n += 3;
    if (o.box && through(s.a, s.b, o.box)) n += 3;
    // Two bars right beside each other read as one.
    const d = norm(sub(s.b, s.a));
    if (Math.abs(dot(d, norm(sub(o.s.b, o.s.a)))) > 0.98 && Math.abs(dot(sub(o.s.a, s.a), perp(d))) < 2.6 * mm * t) {
      const [p, q] = [dot(sub(o.s.a, s.a), d), dot(sub(o.s.b, s.a), d)];
      if (Math.max(p, q) > 0.15 && Math.min(p, q) < dist(s.a, s.b) - 0.15) n += 3;
    }
  }
  return n;
}

/** One bar as it lies in a slab, with its thickness and spacing. */
function barPrims(s: BarStroke, mm: number, look: PlanLook): Prim[] {
  const { t } = look;
  const d = norm(sub(s.b, s.a));
  const angle = readable(angleOf(d));
  const up = { x: -Math.sin(angle), y: Math.cos(angle) };
  const p = pen('rebar', 0.3, look.colour ? 'accent' : 'ink', s.top ? [1.8, 0.9] : undefined);
  const tick = mul(up, (s.top ? -1 : 1) * 1.1 * mm * t);
  const out: Prim[] = [{ k: 'line', a: s.a, b: s.b, pen: p }];
  for (const [e, on] of [[s.a, s.hook[0]], [s.b, s.hook[1]]] as const) if (on) out.push({ k: 'line', a: e, b: { x: e.x + tick.x, y: e.y + tick.y }, pen: { ...p, dash: undefined } });
  const k = textShare(s, mm, t);
  if (s.words && k >= 0.78) out.push({ k: 'text', at: mad(mid(s.a, s.b), up, (s.top ? -0.7 : 0.6) * mm * t), text: s.words, size: BAR_TEXT * t * k, angle, align: 'center', base: s.top ? 'top' : 'bottom', halo: true, pen: pen('rebar', 0.18) });
  return out;
}

/** Bars in the slabs of one floor: one of each kind stands for all beside it. */
export function slabBarPlan(f: StructureFacts, floor: number, look: PlanLook): View {
  const { units, t } = look;
  return planView(f, `Bars in the slabs of the ${floorTitle(f.ctx, floor).toLowerCase()}`, look, (mm) => {
    const slabs = f.result.slabs.filter((d) => d.floor === floor);
    const marks = slabs.map((d): Box2 => { const r = 3.7 * t * mm; return { minX: d.middle.x - r, minY: d.middle.y - r, maxX: d.middle.x + r, maxY: d.middle.y + r }; });
    const drawn: { s: BarStroke; box: Box2 | null }[] = [];
    /** Tries several places side by side and takes the one where the bars and their texts stay clear of the rest. */
    const lay = (places: readonly number[], make: (off: number) => BarStroke[]): void => {
      let best: BarStroke[] = [];
      let least = Infinity;
      for (const [i, off] of places.entries()) {
        const list = make(off);
        if (!list.length) continue;
        const n = list.reduce((s, b) => s + clash(b, drawn, marks, mm, t), 0) + i * 0.2;
        if (n < least) [least, best] = [n, list];
      }
      for (const s of best) drawn.push({ s, box: textBox(s, mm, t) });
    };
    for (const d of slabs) {
      /** Longest run of the slab along a line that passes its middle at a distance. */
      const run = (angle: number, off: number): [Vec2, Vec2] | null => {
        const u = fromAngle(angle);
        const n = perp(u);
        const c = dot(d.middle, n) + off;
        const m = dot(d.middle, u);
        const s = clipLine({ d: u, n, c, runs: [] }, [d.region]).sort((p, q) => Math.abs((p[0] + p[1]) / 2 - m) - Math.abs((q[0] + q[1]) / 2 - m))[0];
        if (!s || s[1] - s[0] < 0.2) return null;
        const at = (x: number): Vec2 => ({ x: u.x * x + n.x * c, y: u.y * x + n.y * c });
        return [at(s[0]), at(s[1])];
      };
      const across = d.angle + Math.PI / 2;
      const spread = (share: number[], width: number): number[] => share.map((s) => s * width);
      if (d.type === 'cantilever') {
        const out = outward(d);
        const words = meshShort({ dia: d.bottom[1].dia, spacing: Math.max(0.15, d.bottom[1].spacing) }, units);
        lay(spread([0.16, -0.16, 0.3, -0.3, 0.38, -0.38, 0.24, -0.24], d.long), (off) => {
          const r = run(d.angle, off);
          if (!r) return [];
          const [a, b] = dot(sub(r[1], r[0]), out) > 0 ? r : [r[1], r[0]];
          return [{ a: mad(a, out, -1.2 * d.short), b: mad(b, out, -0.03), words: meshShort(d.top, units), top: true, hook: [false, true] }];
        });
        lay(spread([0.28, -0.28, 0.36, -0.36], d.short), (off) => { const r = run(across, off); return r ? [{ a: r[0], b: r[1], words, top: true, hook: [false, false] }] : []; });
        continue;
      }
      const whole = (r: [Vec2, Vec2] | null, words: string, top: boolean): BarStroke[] => {
        if (!r) return [];
        const u = norm(sub(r[1], r[0]));
        return [{ a: mad(r[0], u, -0.1), b: mad(r[1], u, 0.1), words, top, hook: [true, true] }];
      };
      const reachIn = 0.3 * d.short;
      const ends = (r: [Vec2, Vec2] | null): BarStroke[] => {
        const words = meshShort(d.top, units);
        if (!r || dist(r[0], r[1]) <= 2 * reachIn + 0.2) return whole(r, words, true);
        const u = norm(sub(r[1], r[0]));
        return [{ a: mad(r[0], u, -0.1), b: mad(r[0], u, reachIn), words, top: true, hook: [true, true] }, { a: mad(r[1], u, -reachIn), b: mad(r[1], u, 0.1), words, top: true, hook: [true, true] }];
      };
      lay(spread([-0.24, 0.24, -0.32, 0.32, -0.16, 0.16], d.long), (off) => whole(run(d.angle, off), meshShort(d.bottom[0], units), false));
      lay(spread([-0.24, 0.24, -0.32, 0.32, -0.16, 0.16], d.short), (off) => whole(run(across, off), meshShort(d.bottom[1], units), false));
      lay(spread([0.28, -0.28, 0.36, -0.36, 0.2, -0.2, 0.12, -0.12, 0.4], d.long), (off) => ends(run(d.angle, off)));
      if (d.type === 'both ways') lay(spread([0.12, -0.12, 0.2, -0.2, 0.3, -0.3, 0.38, -0.38, 0], d.short), (off) => ends(run(across, off)));
    }
    return [...floorGround(f, floor, look, true), ...drawn.flatMap(({ s }) => barPrims(s, mm, look)), ...slabs.flatMap((d) => slabMark(f, d, mm, look, false))];
  }, 'Solid lines lie at the bottom, dashed ones at the top');
}

// ---------- how to read the plans ----------

type KeyLine = Key['lines'][number];

const square = (fill: Fill, cross = false): Prim[] => {
  const s = 1.5;
  const p = pen('column', 0.35);
  const out: Prim[] = [{ k: 'path', closed: true, pts: [{ x: -s, y: -s }, { x: s, y: -s }, { x: s, y: s }, { x: -s, y: s }], pen: p, fill }];
  if (cross) out.push({ k: 'line', a: { x: -s, y: -s }, b: { x: s, y: s }, pen: { ...p, weight: 0.18 } }, { k: 'line', a: { x: -s, y: s }, b: { x: s, y: -s }, pen: { ...p, weight: 0.18 } });
  return out;
};

/** A rolled section seen from its end. */
const steelSymbol = (): Prim[] => columnPrims({ shape: 'steel', position: { x: 0, y: 0 }, width: 3.4, depth: 3.4, rotation: 0 } as Column, { color: 'poche' });

const gridKey: KeyLine = {
  symbol: [
    { k: 'line', a: { x: 0, y: 0 }, b: { x: 4.4, y: 0 }, pen: pen('grid', 0.13, 'soft', [2, 0.6, 0.5, 0.6]) }, { k: 'arc', c: { x: -2, y: 0 }, r: 1.7, from: 0, to: Math.PI * 2, pen: pen('grid', 0.25), fill: { color: 'paper' } },
    { k: 'text', at: { x: -2, y: 0 }, text: '1', size: 1.4, bold: true, align: 'center', base: 'middle', pen: pen('grid', 0.2) },
  ],
  text: 'Line to measure from, through the middle of the columns',
};

/** Circle with the mark of a slab, with arrows or without. */
const slabSymbol = (arrows: boolean): Prim[] => [
  ...(arrows ? arrow({ x: 0, y: 0 }, { x: 1, y: 0 }, 4.4, 'both', 1, 0.9) : []),
  { k: 'arc', c: { x: 0, y: 0 }, r: 1.9, from: 0, to: Math.PI * 2, pen: pen('mark', 0.2), fill: { color: 'paper' } }, { k: 'line', a: { x: -1.9, y: 0 }, b: { x: 1.9, y: 0 }, pen: pen('mark', 0.13) },
];

export const footingKey = (f: StructureFacts, look: PlanLook): Key => ({ title: 'How to read it', lines: [
  { symbol: columnsOn(f, 0).some((c) => c.shape === 'steel') ? steelSymbol() : square({ color: 'poche' }), text: 'Column' },
  { symbol: [{ k: 'path', closed: true, pts: [{ x: -2.6, y: -2 }, { x: 2.6, y: -2 }, { x: 2.6, y: 2 }, { x: -2.6, y: 2 }], pen: pen('footing', 0.35), fill: look.colour ? { color: '#8fa3b5', opacity: 0.22 } : undefined }], text: 'Footing with its width and length' },
  gridKey,
] });

/** Explains only what this floor has. */
export function framingKey(f: StructureFacts, floor: number, look: PlanLook): Key {
  const { ctx } = f;
  const below = floor ? columnsOn(f, floor - 1) : [];
  const above = floor ? columnsOn(f, floor) : [];
  const over = (c: Column, list: readonly Column[]): boolean => list.some((q) => dist(q.position, c.position) < 0.3);
  const slabs = f.result.slabs.filter((d) => d.floor === floor);
  const first = ctx.byKind.beam.find((b) => floorOf(ctx, b) === floor && f.marks.of[b.id]);
  const lines: KeyLine[] = [];
  const steel = [...columnsOn(f, Math.max(0, floor - 1)), ...above].some((c) => c.shape === 'steel');
  if (steel) lines.push({ symbol: steelSymbol(), text: 'Steel column' });
  else if (!floor) lines.push({ symbol: square({ color: 'poche' }), text: 'Column' });
  if (!steel && below.some((c) => over(c, above))) lines.push({ symbol: square({ color: 'poche' }), text: 'Column that goes on above' });
  if (!steel && below.some((c) => !over(c, above))) lines.push({ symbol: square({ color: 'paper', hatch: 'diagonal', spacing: 0.9 }), text: 'Column that ends here' });
  if (!steel && above.some((c) => !over(c, below))) lines.push({ symbol: square({ color: 'paper' }, true), text: 'Column that begins here, on a beam' });
  if (slabs.length) lines.push({ symbol: slabSymbol(true), text: 'Slab, with its thickness below. The arrows show which way it carries.' });
  if (floor && ctx.slabs[floor]?.some((r) => r.holes.some((h) => ringArea(h) > 0.3))) lines.push({ symbol: openMark([{ x: -2.2, y: -1.6 }, { x: 2.2, y: -1.6 }, { x: 2.2, y: 1.6 }, { x: -2.2, y: 1.6 }]), text: 'Opening in the floor' });
  lines.push(gridKey);
  if (first) lines.push({ tag: f.marks.of[first.id]!, text: `Beam, with its ${f.design.beam.get(first.id)?.section ? 'steel section' : 'width and depth'}` });
  lines.push({ text: `Top of the ${floor ? 'slab' : 'beams'} at ${heightText(floorHeights(ctx)[floor]!, look.units)} from the ground` });
  return { title: 'How to read it', lines };
}

export function slabBarKey(f: StructureFacts, floor: number, look: PlanLook): Key {
  const d = f.result.slabs.find((s) => s.floor === floor);
  const bar = (top: boolean): Prim[] => barPrims({ a: { x: -4, y: 0 }, b: { x: 4, y: 0 }, words: '', top, hook: [true, true] }, 1, look);
  const words = d && meshShort(d.bottom[0], look.units);
  return { title: 'How to read it', lines: [
    { symbol: bar(false), text: 'Bars at the bottom of the slab' },
    { symbol: bar(true), text: 'Bars at the top, over the beams' },
    ...(d && words ? [{ tag: words, text: `Bars ${d.bottom[0].dia} mm thick, one every ${formatSmall(d.bottom[0].spacing, look.units)}` }] : []),
    { text: 'Each bar on the plan stands for all the bars beside it in the same slab.' },
    { symbol: slabSymbol(false), text: 'Slab, with its thickness below' },
    { text: `Concrete over the bars: ${formatSmall(COVER.slab, look.units)}` },
  ] };
}
