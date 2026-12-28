import type { HouseContext } from '@/build/house';
import { dot, fromAngle, perp, sub } from '@/geometry/vec';
import type { Beam, Id, Vec2 } from '@/model/types';
import { formatSmall } from '@/model/units';
import { type StructureResult, analyse } from '@/structure/analyse';
import { type FrameContext, framed } from '@/structure/area';
import type { BeamDesign } from '@/structure/beams';
import type { ColumnDesign } from '@/structure/columns';
import type { FootingDesign } from '@/structure/footings';
import { type Marks, memberMarks } from '@/structure/marks';
import { type BarGroup, type MemberBars, houseBars } from '@/structure/rebar';
import type { SlabDesign } from '@/structure/slabs';

/* What all structural drawings share: the checked structure, the marks, the bars and the grid lines. */

export interface GridLine {
  name: string;
  /** Distance along the direction it is measured in, m. */
  at: number;
}

/** Lines through the columns, from which a builder sets out the house. */
export interface HouseGrid {
  /** Direction in which the numbered lines follow each other, and the lettered ones. */
  u: Vec2;
  v: Vec2;
  /** Numbered from left to right. */
  across: GridLine[];
  /** Lettered from the bottom up. */
  up: GridLine[];
}

export interface StructureFacts {
  ctx: FrameContext;
  result: StructureResult;
  marks: Marks;
  bars: MemberBars[];
  grid: HouseGrid;
  design: { beam: Map<Id, BeamDesign>; column: Map<Id, ColumnDesign>; slab: Map<Id, SlabDesign>; footing: Map<Id, FootingDesign> };
}

/** Kinds of things that carry or weigh something. Everything else can change without the structure changing. */
const HEAVY = new Set(['wall', 'opening', 'room', 'roof', 'stair', 'railing', 'slab', 'column', 'beam', 'footing']);
const FULL_OF_WATER = new Set(['water-tank', 'jacuzzi', 'hot-tub']);

const keyOf = ({ project }: HouseContext): string => JSON.stringify([
  project.id, project.levels, project.structure, project.settings.codes, project.settings.place,
  Object.values(project.entities).filter((e) => HEAVY.has(e.kind) || (e.kind === 'item' && FULL_OF_WATER.has(e.type))),
]);

export const hasFrame = (ctx: HouseContext): boolean => ctx.byKind.column.some((c) => !c.decorative) && ctx.byKind.beam.length > 0;

let last: { key: string; facts: Omit<StructureFacts, 'ctx'> } | null = null;

/** Checks the structure of a house and names its members. Moving a chair or a colour does not make it work it all out again. */
export function structureFacts(house: HouseContext): StructureFacts {
  const ctx = framed(house);
  const key = keyOf(house);
  if (last?.key === key) return { ctx, ...last.facts };
  const result = analyse(house);
  const marks = memberMarks(ctx, result);
  const byId = <T extends { id: Id }>(list: readonly T[]): Map<Id, T> => new Map(list.map((d) => [d.id, d]));
  const facts = {
    result, marks, bars: houseBars(house, result), grid: gridOf(ctx, marks),
    design: { beam: byId(result.beams), column: byId(result.columns), slab: byId(result.slabs), footing: byId(result.footings) },
  };
  last = { key, facts };
  return { ctx, ...facts };
}

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
/** A, B, C and on to AA. I and O are left out, since they look like figures. */
export const letter = (i: number): string => (i >= LETTERS.length ? letter(Math.floor(i / LETTERS.length) - 1) : '') + LETTERS[i % LETTERS.length]!;

/** Lines through all columns, along the way in which most of the beams run. */
function gridOf(ctx: HouseContext, marks: Marks): HouseGrid {
  const turns = new Map<number, number>();
  for (const b of ctx.byKind.beam) {
    const d = sub(b.b, b.a);
    const a = Math.round((((Math.atan2(d.y, d.x) * 180) / Math.PI + 360 + 45) % 90 - 45) * 2) / 2;
    turns.set(a, (turns.get(a) ?? 0) + Math.hypot(d.x, d.y));
  }
  const turn = [...turns].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
  const u = fromAngle((turn * Math.PI) / 180);
  const v = perp(u);
  const lines = (d: Vec2): number[] => {
    const all = marks.stacks.map((s) => dot(s.at, d)).sort((a, b) => a - b);
    const groups: number[][] = [];
    for (const x of all) {
      const g = groups[groups.length - 1];
      if (g && x - g[0]! < 0.07) g.push(x);
      else groups.push([x]);
    }
    // The line runs where most of its columns stand.
    return groups.map((g) => [...g].sort((a, b) => g.filter((x) => Math.abs(x - b) < 2e-3).length - g.filter((x) => Math.abs(x - a) < 2e-3).length)[0]!);
  };
  return { u, v, across: lines(u).map((at, i) => ({ name: String(i + 1), at })), up: lines(v).map((at, i) => ({ name: letter(i), at })) };
}

const rank = (mark: string): number => Number(/\d+/.exec(mark)?.[0] ?? 0) + (mark.startsWith('CF') ? 1000 : 0);
/** Puts members in the order of their marks. */
export const byMark = <T>(list: readonly T[], mark: (t: T) => string | undefined): T[] => [...list].sort((a, b) => rank(mark(a) ?? '') - rank(mark(b) ?? ''));

/** `C1–C4, C7`: names in order, with runs drawn together. */
export function joinMarks(list: readonly string[]): string {
  const split = [...new Set(list)].map((m) => { const q = /^(\D*)(\d+)$/.exec(m); return { m, head: q?.[1] ?? m, n: Number(q?.[2] ?? NaN) }; }).sort((a, b) => a.head.localeCompare(b.head) || a.n - b.n);
  const out: string[] = [];
  for (let i = 0; i < split.length; i++) {
    let j = i;
    while (j + 1 < split.length && split[j + 1]!.head === split[i]!.head && split[j + 1]!.n === split[j]!.n + 1) j++;
    if (j > i + 1) {
      out.push(`${split[i]!.m}–${split[j]!.m}`);
      i = j;
    } else out.push(split[i]!.m);
  }
  return out.join(', ');
}

/** Members that are built the same, each with the key they share. */
export function alike<T>(list: readonly T[], key: (t: T) => unknown): T[][] {
  const by = new Map<string, T[]>();
  for (const t of list) {
    const k = JSON.stringify(key(t));
    const g = by.get(k);
    if (g) g.push(t);
    else by.set(k, [t]);
  }
  return [...by.values()];
}

/** What makes two groups of bars the same for the person who bends them: everything to the nearest centimetre. */
export const barKey = (g: BarGroup): unknown => [g.what, g.dia, g.shape, g.legs.map((l) => Math.round(l * 100)), Math.round(g.cut * 100), g.lines.length];

/** Start and end of a beam as one reads the plan: from the left, or from the bottom. */
export function readingWay(b: Beam): boolean {
  const d = sub(b.b, b.a);
  return Math.abs(d.x) > Math.abs(d.y) * 0.02 ? d.x > 0 : d.y > 0;
}

/** Floors by the names people use. */
export const floorTitle = (ctx: HouseContext, floor: number): string => (floor === 0 ? 'Ground beams' : floor < ctx.levels.length ? ctx.levels[floor]!.name : 'Roof');

/** Bars at a distance from each other: `8 @ 150`. */
export const meshShort = (m: { dia: number; spacing: number }, units: 'metric' | 'imperial'): string => `${m.dia} @ ${formatSmall(m.spacing, units, { bare: true })}`;
export const setShort = (b: { count: number; dia: number }): string => `${b.count} × ${b.dia}`;
