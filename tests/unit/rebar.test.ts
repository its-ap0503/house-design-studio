import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { houseContext } from '@/build/house';
import { makeDesign } from '@/design/generate';
import { translate } from '@/model/edit';
import type { Column, Project } from '@/model/types';
import { analyse } from '@/structure/analyse';
import { memberMarks } from '@/structure/marks';
import { groupWeight, houseBars, packBars } from '@/structure/rebar';
import { applySetOut, houseMark, setOut } from '@/structure/setout';

const DESIGNS = JSON.parse(readFileSync('src/data/designs.json', 'utf8')) as { id: string }[];
function house(id: string): Project {
  const p = makeDesign(DESIGNS.find((d) => d.id === id) as never)!;
  applySetOut(p, setOut(p));
  return p;
}

const project = house('d120');
const ctx = houseContext(project);
const result = analyse(ctx);

describe('names of members', () => {
  const marks = memberMarks(ctx, result);
  it('gives every part one, and columns that stand above each other the same', () => {
    for (const d of [...result.columns, ...result.beams, ...result.slabs, ...result.footings]) expect(marks.of[d.id]).toMatch(/^(C|B|G|S|F|CF)\d+$/);
    const [lower, upper] = marks.stacks.find((s) => s.columns.length === 2)!.columns;
    expect(marks.of[lower!.id]).toBe(marks.of[upper!.id]);
    const beams = result.beams.map((b) => marks.of[b.id]);
    expect(new Set(beams).size).toBe(beams.length);
  });
  it('names a footing after its column', () => {
    const f = result.footings.find((q) => q.columns.length === 1)!;
    expect(marks.of[f.id]!.slice(1)).toBe(marks.of[f.columns[0]!]!.slice(1));
  });
});

describe('bars in space', () => {
  const bars = houseBars(ctx, result);
  it('weighs about what the quantities say', () => {
    for (const [kind, name] of [['column', 'columns'], ['beam', 'beams'], ['slab', 'slabs'], ['footing', 'footings']] as const) {
      const kg = bars.filter((m) => m.kind === kind).reduce((s, m) => s + m.groups.reduce((t, g) => t + groupWeight(g), 0), 0);
      expect(kg / result.quantities.bars[name], name).toBeGreaterThan(0.85);
      expect(kg / result.quantities.bars[name], name).toBeLessThan(1.2);
    }
  });
  it('keeps every bar of a beam inside its concrete', () => {
    for (const d of result.beams) {
      const e = project.entities[d.id]!;
      if (e.kind !== 'beam') continue;
      const l = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y);
      const v = { x: -(e.b.y - e.a.y) / l, y: (e.b.x - e.a.x) / l };
      const m = bars.find((q) => q.id === d.id)!;
      const z = m.groups.flatMap((g) => g.lines.flat().map((p) => p[2]));
      expect(Math.max(...z) - Math.min(...z)).toBeLessThan(d.depth);
      for (const g of m.groups) for (const p of g.lines.flat()) expect(Math.abs((p[0] - e.a.x) * v.x + (p[1] - e.a.y) * v.y)).toBeLessThan(d.width / 2);
    }
  });
  it('puts as many bars into a member as were designed', () => {
    const d = result.columns[0]!;
    expect(bars.find((m) => m.id === d.id)!.groups[0]!.lines).toHaveLength(d.bars.count);
    const b = result.beams.find((q) => q.start || q.end)!;
    const m = bars.find((q) => q.id === b.id)!;
    expect(m.groups.find((g) => g.what === 'Bottom bars')!.lines).toHaveLength(b.bottom.count);
    expect(m.groups.find((g) => g.what === 'Top bars')!.lines).toHaveLength(b.top.count);
  });
  it('travels to the window without losing a piece', () => {
    const p = packBars(bars);
    expect(p.members.at(-1)!.to * 7).toBe(p.pieces.length);
    expect(p.members.flatMap((m) => m.groups).reduce((s, g) => s + g.count, 0)).toBe(bars.flatMap((m) => m.groups).reduce((s, g) => s + g.lines.length, 0));
  });
});

describe('how the house moves', () => {
  it('sinks beams a little under their load and pushes the top furthest in an earthquake', () => {
    const sag = result.bends.filter((b) => result.beams.some((d) => d.id === b.id)).map((b) => Math.min(...b.usual.filter((_x, i) => i % 3 === 2)));
    expect(Math.min(...sag)).toBeLessThan(-0.0005);
    expect(Math.min(...sag)).toBeGreaterThan(-0.03);
    const [low, high] = result.decks;
    expect(Math.abs(high!.quakeX[0])).toBeGreaterThan(Math.abs(low!.quakeX[0]));
  });
  it('joins a column to the floor it carries', () => {
    const c = result.columns.find((q) => q.level === 0)!;
    const e = project.entities[c.id] as Column;
    const b = result.bends.find((q) => q.id === c.id)!;
    const d = result.decks[0]!;
    expect(b.quakeX.at(-3)!).toBeCloseTo(d.quakeX[0] - d.quakeX[2] * (e.position.y - d.middle.y), 5);
  });
});

describe('what belongs to the user', () => {
  it('keeps a column that was moved by itself, but not one that moved with the house', () => {
    const auto = Object.values(project.entities).find((e): e is Column => e.kind === 'column' && Boolean(e.auto))!;
    const alone = structuredClone(project);
    translate(alone, project, [auto.id], { x: 0.5, y: 0 });
    expect((alone.entities[auto.id] as Column).auto).toBeUndefined();
    const all = structuredClone(project);
    translate(all, project, Object.keys(project.entities), { x: 0.5, y: 0 });
    expect((all.entities[auto.id] as Column).auto).toBe(true);
  });
  it('notices when the settings have changed', () => {
    expect(houseMark(project)).toBe(project.structure.setOutFor);
    expect(houseMark({ ...project, structure: { ...project.structure, soil: 120 } })).not.toBe(project.structure.setOutFor);
  });
});
