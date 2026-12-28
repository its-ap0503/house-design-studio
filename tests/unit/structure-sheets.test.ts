import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import { makeDesign } from '@/design/generate';
import { layerOf } from '@/drawings/layers';
import { PAPER } from '@/drawings/paper';
import { type Sheet, type SheetSet, drawSheet, sheetBounds, sheetSet } from '@/drawings/sheets';
import { alike, joinMarks, letter, structureFacts } from '@/drawings/structure/facts';
import { barTotals } from '@/drawings/structure/schedules';
import type { Project } from '@/model/types';
import { applySetOut, setOut } from '@/structure/setout';

const DESIGNS = JSON.parse(readFileSync('src/data/designs.json', 'utf8')) as { id: string }[];
function house(id: string, sheets: Partial<Project['sheets']> = {}, change?: (p: Project) => void): Project {
  const p = makeDesign(DESIGNS.find((d) => d.id === id) as never)!;
  change?.(p);
  applySetOut(p, setOut(p));
  return { ...p, sheets: { ...p.sheets, size: 'A3', style: 'ink', ...sheets } };
}
const setOf = (p: Project): SheetSet => sheetSet(new HouseBuilder(buildItem, buildSite).build(p));
const ours = (set: SheetSet): SheetSet['list'] => set.list.filter((s) => s.group === 'Structure');
const words = (s: Sheet): string[] => s.parts.flatMap((p) => p.prims.flatMap((q) => (q.k === 'text' ? [q.text] : [])));

const project = house('d120');
const set = setOf(project);
const f = structureFacts(set.built.ctx);
const sheets = new Map(ours(set).map((s) => [s.number, drawSheet(set, s.id)]));
/** Everything written on the sheets whose number begins like this. */
const read = (begin: string): string[] => [...sheets].filter(([n]) => n.startsWith(begin)).flatMap(([, s]) => words(s));

function stays(s: Sheet, size: keyof typeof PAPER): void {
  const b = sheetBounds(s);
  expect(b.minX >= 0 && b.minY >= 0 && b.maxX <= PAPER[size].w && b.maxY <= PAPER[size].h, `${s.title} on ${size}`).toBe(true);
}

describe('structural sheets', () => {
  it('come only with a frame', () => {
    const bare = makeDesign(DESIGNS.find((d) => d.id === 'm020') as never)!;
    expect(ours(setOf(bare))).toEqual([]);
  });

  it('have notes, plans, schedules, details and a list of bars, each with a number and a name of its own', () => {
    for (const n of ['S-01', 'S-02', 'S-11', 'S-12', 'S-13', 'S-21', 'S-22', 'S-31', 'S-41', 'S-51', 'S-61', 'S-71']) expect([...sheets.keys()]).toContain(n);
    const all = set.list.map((s) => s.number);
    expect(new Set(all).size).toBe(all.length);
    expect(new Set(set.list.map((s) => s.title)).size).toBe(all.length);
  });

  it('stay on their paper, small and large', () => {
    for (const s of sheets.values()) stays(s, 'A3');
    for (const size of ['A4', 'A1', 'ARCH-B'] as const) {
      const other = setOf({ ...project, sheets: { ...project.sheets, size, style: 'blueprint' } });
      for (const s of ours(other)) stays(drawSheet(other, s.id), size);
    }
  });

  it('show every member on a plan and in a schedule', () => {
    const onPlans = new Set([...read('S-0'), ...read('S-1')]);
    const inLists = [...read('S-3'), ...read('S-4'), ...read('S-5')].join(' ');
    for (const d of [...f.result.columns, ...f.result.beams, ...f.result.slabs, ...f.result.footings]) expect(onPlans, d.id).toContain(f.marks.of[d.id]!);
    for (const group of [f.result.beams, f.result.columns]) for (const d of group) {
      const [, head, n] = /^(\D+)(\d+)$/.exec(f.marks.of[d.id]!)!;
      // A member is named itself or lies inside a run such as B101–B104.
      const named = new RegExp(`\\b${head}${n}\\b`).test(inLists) || [...inLists.matchAll(new RegExp(`\\b${head}(\\d+)–${head}(\\d+)\\b`, 'g'))].some((q) => Number(q[1]) <= Number(n) && Number(n) <= Number(q[2]));
      expect(named, f.marks.of[d.id]).toBe(true);
    }
  });

  it('add up the bars to what the house needs', () => {
    const { by, weight } = barTotals(f.bars);
    expect(by.reduce((s, b) => s + b.weight, 0)).toBeCloseTo(weight);
    const { columns, beams, slabs, footings } = f.result.quantities.bars;
    expect(weight / (columns + beams + slabs + footings)).toBeGreaterThan(0.85);
    expect(weight / (columns + beams + slabs + footings)).toBeLessThan(1.2);
    expect(read('S-71').join(' ')).toContain(`${Math.round(weight).toLocaleString('en-IN')} kg`);
  });

  it('have a layer with a name for everything they draw', () => {
    const symbol = layerOf('symbol');
    const used = new Set([...sheets.values()].flatMap((s) => s.parts.flatMap((p) => p.prims.flatMap((q) => ('pen' in q && q.pen ? [q.pen.layer] : [])))));
    expect([...used].filter((l) => l !== 'symbol' && layerOf(l) === symbol)).toEqual([]);
  });

  it('speak of preliminary numbers on every sheet', () => {
    for (const s of sheets.values()) expect(words(s).join(' '), s.title).toMatch(/Preliminary/);
  });

  it('can be drawn for a steel frame, for one storey in feet and for other codes', () => {
    const list = [
      house('m070', {}, (p) => { p.structure.system = 'steel-frame'; }),
      house('m020', { size: 'A4' }, (p) => { p.settings.units = 'imperial'; p.settings.codes = 'ACI'; }),
      house('m020', {}, (p) => { p.settings.codes = 'EC'; }),
    ];
    for (const p of list) {
      const other = setOf(p);
      expect(ours(other).length).toBeGreaterThan(6);
      for (const s of ours(other)) stays(drawSheet(other, s.id), p.sheets.size);
    }
  });
});

describe('grid and names', () => {
  it('runs a line through every column', () => {
    const { u, v, across, up } = f.grid;
    for (const { at } of f.marks.stacks) {
      expect(Math.min(...across.map((l) => Math.abs(l.at - at.x * u.x - at.y * u.y)))).toBeLessThan(0.07);
      expect(Math.min(...up.map((l) => Math.abs(l.at - at.x * v.x - at.y * v.y)))).toBeLessThan(0.07);
    }
    expect(across.map((l) => l.at)).toEqual([...across.map((l) => l.at)].sort((a, b) => a - b));
  });
  it('leaves out letters that look like figures', () => {
    expect([0, 7, 8, 13, 23, 24].map(letter)).toEqual(['A', 'H', 'J', 'P', 'Z', 'AA']);
  });
  it('draws runs of names together', () => {
    expect(joinMarks(['C3', 'C1', 'C2', 'C7', 'C10', 'C9'])).toBe('C1–C3, C7, C9, C10');
    expect(alike([1, 2, 3, 4], (n) => n % 2)).toEqual([[1, 3], [2, 4]]);
  });
});

describe('bars that are easy to build', () => {
  it('lets beams in one line share their bars', () => {
    const by = new Map(f.result.beams.map((b) => [b.id, b]));
    for (const b of f.result.beams) for (const id of b.on) {
      const q = id ? by.get(id) : undefined;
      if (!q || q.width !== b.width || q.depth !== b.depth) continue;
      expect(q.top).toEqual(b.top);
      expect(q.bottom).toEqual(b.bottom);
    }
  });
  it('laps column bars only in the middle half of a storey', () => {
    const column = f.result.columns.find((c) => c.level === 0 && f.marks.stacks.some((s) => s.columns.length > 1 && s.columns[0]!.id === c.id))!;
    const above = f.marks.stacks.find((s) => s.columns[0]!.id === column.id)!.columns[1]!;
    const top = Math.max(...f.bars.find((m) => m.id === column.id)!.groups[0]!.lines.flat().map((p) => p[2]));
    const from = Math.min(...f.bars.find((m) => m.id === above.id)!.groups[0]!.lines.flat().map((p) => p[2]));
    const level = f.ctx.levels[1]!;
    const [floor, height] = [level.elevation, level.height];
    expect(from).toBeGreaterThan(floor + height * 0.15);
    expect(top).toBeLessThan(floor + height * 0.85);
    expect(top - from).toBeGreaterThan(0.4);
  });
});
