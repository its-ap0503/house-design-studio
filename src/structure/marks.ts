import type { HouseContext } from '@/build/house';
import { dist } from '@/geometry/vec';
import type { Beam, Column, Id, Vec2 } from '@/model/types';
import type { StructureResult } from './analyse';
import { floorOf } from './model';

/** Reading order on a plan: rows from the top down, and from left to right in a row. */
export const inRows = <T>(list: readonly T[], at: (t: T) => Vec2, row = 1.2): T[] => {
  const left = [...list].sort((a, b) => at(b).y - at(a).y);
  const out: T[] = [];
  while (left.length) {
    const y = at(left[0]!).y;
    const line = left.filter((t) => at(t).y > y - row);
    out.push(...line.sort((a, b) => at(a).x - at(b).x));
    for (const t of line) left.splice(left.indexOf(t), 1);
  }
  return out;
};

export interface Marks {
  /** Mark of every member by its id: C1, B101, S101, F1. Columns above each other share one. */
  of: Record<Id, string>;
  /** Columns that stand above each other, from the bottom up. */
  stacks: { mark: string; at: Vec2; columns: Column[] }[];
}

/** Gives every member the short name it has on the drawings. */
export function memberMarks(ctx: HouseContext, r: Pick<StructureResult, 'slabs' | 'footings'>): Marks {
  const of: Record<Id, string> = {};
  const level = (id: Id): number => ctx.levels.findIndex((l) => l.id === id);
  const stacks: Marks['stacks'] = [];
  for (const c of ctx.byKind.column.filter((e) => !e.decorative).sort((a, b) => level(a.levelId) - level(b.levelId))) {
    const s = stacks.find((q) => { const top = q.columns[q.columns.length - 1]!; return level(top.levelId) === level(c.levelId) - 1 && dist(top.position, c.position) < 0.3; });
    if (s) s.columns.push(c);
    else stacks.push({ mark: '', at: c.position, columns: [c] });
  }
  const sorted = inRows(stacks, (s) => s.at);
  sorted.forEach((s, i) => {
    s.mark = `C${i + 1}`;
    for (const c of s.columns) of[c.id] = s.mark;
  });
  for (let f = 0; f <= ctx.levels.length; f++) {
    const here = ctx.byKind.beam.filter((b: Beam) => floorOf(ctx, b) === f);
    inRows(here, (b) => ({ x: (b.a.x + b.b.x) / 2, y: (b.a.y + b.b.y) / 2 }), 0.4).forEach((b, i) => { of[b.id] = f ? `B${f * 100 + i + 1}` : `G${i + 1}`; });
    inRows(r.slabs.filter((s) => s.floor === f), (s) => s.middle, 1.6).forEach((s, i) => { of[s.id] = `S${f * 100 + i + 1}`; });
  }
  let shared = 0;
  const first = (cols: readonly Id[]): number => Math.min(...cols.map((c) => Number((of[c] ?? 'C999').slice(1))));
  for (const f of [...r.footings].sort((a, b) => first(a.columns) - first(b.columns))) of[f.id] = f.columns.length > 1 ? `CF${++shared}` : (of[f.columns[0]!] ?? 'C0').replace('C', 'F');
  return { of, stacks: sorted };
}
