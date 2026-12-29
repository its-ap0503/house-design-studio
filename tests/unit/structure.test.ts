import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { houseContext } from '@/build/house';
import { makeDesign } from '@/design/generate';
import type { Column, Project } from '@/model/types';
import { analyse } from '@/structure/analyse';
import { framed } from '@/structure/area';
import { applySetOut, houseMark, setOut } from '@/structure/setout';

const designs = JSON.parse(readFileSync('src/data/designs.json', 'utf8')) as { id: string }[];
const house = (id: string, change?: (p: Project) => void): Project => {
  const p = makeDesign(designs.find((d) => d.id === id) as never)!;
  change?.(p);
  applySetOut(p, setOut(p));
  return p;
};
const over = (r: ReturnType<typeof analyse>): string[] => [...r.beams, ...r.columns, ...r.slabs, ...r.footings].filter((x) => !(x.use <= 1.001)).map((x) => `${x.kind} ${x.id} ${x.use.toFixed(2)}`);

describe('setting out and checking the structure of whole houses', () => {
  // A small house, a house with a porch and terraces, a courtyard house and a big one with a double-height hall.
  it.each(['m020', 'd024', 'h192', 'h372'])('%s holds everywhere, and what comes down equals what it weighs', (id) => {
    const p = house(id);
    const ctx = houseContext(p);
    const r = analyse(ctx);
    expect(over(r)).toEqual([]);
    expect(r.issues.filter((i) => i.tone === 'bad')).toEqual([]);
    const weight = Object.values(r.weight.parts).reduce((a, b) => a + b, 0);
    const down = Object.values(r.feet).reduce((s, f) => s + f[0]!.load, 0);
    expect(down / weight).toBeCloseTo(1, 3);
    // Every column on the ground has a footing, and no column stands in a doorway.
    const ground = ctx.byKind.column.filter((c) => !c.decorative && c.levelId === ctx.levels[0]!.id);
    const footed = new Set(ctx.byKind.footing.flatMap((f) => f.columns ?? []));
    expect(ground.every((c) => footed.has(c.id))).toBe(true);
    for (const c of ground) for (const w of ctx.geoms[0]!.walls.values()) for (const o of w.openings) {
      const at = { x: w.wall.a.x + w.dir.x * o.t, y: w.wall.a.y + w.dir.y * o.t };
      expect(Math.hypot(at.x - c.position.x, at.y - c.position.y)).toBeGreaterThan(Math.min(0.25, o.width / 2 - 0.05));
    }
  });

  it('works the same for American and European codes and for a steel frame', () => {
    for (const codes of ['ACI', 'EC'] as const) expect(over(analyse(houseContext(house('d120', (p) => { p.settings.codes = codes; }))))).toEqual([]);
    const steel = house('d120', (p) => { p.structure.system = 'steel-frame'; });
    const r = analyse(houseContext(steel));
    expect(over(r)).toEqual([]);
    expect(r.quantities.steel).toBeGreaterThan(1000);
  });

  it('gives a house few sizes of beams and columns unless exact ones are asked for', () => {
    const sizes = (p: Project): string[] => [...new Set(Object.values(p.entities).flatMap((e) => (e.kind === 'beam' || (e.kind === 'column' && !e.decorative) ? [`${e.kind} ${e.width} ${e.depth}`] : [])))];
    const few = house('h199');
    const exact = house('h199', (p) => { p.structure.sizes = 'exact'; });
    expect(sizes(few).length).toBeLessThan(sizes(exact).length * 0.75);
    expect([over(analyse(houseContext(few))), over(analyse(houseContext(exact)))]).toEqual([[], []]);
    const concrete = (p: Project): number => Object.values(analyse(houseContext(p)).quantities.concrete).reduce((t, x) => t + x, 0);
    expect(concrete(few)).toBeLessThan(concrete(exact) * 1.06);
  });

  it('fixes a steel beam stiffly to its only support', () => {
    // In this house a short beam sticks out past the beam that carries it.
    expect(over(analyse(houseContext(house('h255', (p) => { p.structure.system = 'steel-frame'; }))))).toEqual([]);
  });

  it('shakes more in a higher earthquake zone and asks for more steel', () => {
    const [low, high] = (['II', 'V'] as const).map((zone) => analyse(houseContext(house('d120', (p) => { p.structure.seismicZone = zone; }))));
    expect(high!.quake!.push[0] / low!.quake!.push[0]).toBeGreaterThan(3);
    const bars = (r: ReturnType<typeof analyse>): number => Object.values(r.quantities.bars).reduce((a, b) => a + b, 0);
    expect(bars(high!)).toBeGreaterThan(bars(low!) * 1.1);
  });

  it('keeps columns changed by hand and replaces only its own', () => {
    const p = house('m020');
    const c = Object.values(p.entities).find((e): e is Column => e.kind === 'column' && Boolean(e.auto))!;
    delete c.auto;
    c.width = 0.5;
    const before = Object.values(p.entities).filter((e) => e.kind === 'column').length;
    const again = setOut(p);
    applySetOut(p, again);
    expect(again.remove).not.toContain(c.id);
    expect((p.entities[c.id] as Column).width).toBe(0.5);
    expect(Object.values(p.entities).filter((e) => e.kind === 'column').length).toBe(before);
    expect(over(analyse(houseContext(p)))).toEqual([]);
  });

  it('notices when the walls have changed since', () => {
    const p = house('m020');
    expect(p.structure.setOutFor).toBe(houseMark(p));
    const wall = Object.values(p.entities).find((e) => e.kind === 'wall')!;
    if (wall.kind === 'wall') wall.a = { x: wall.a.x + 0.5, y: wall.a.y };
    expect(p.structure.setOutFor).not.toBe(houseMark(p));
  });

  it('gives a terrace over a terrace posts to stand on', () => {
    const p = makeDesign(designs.find((d) => d.id === 'd024') as never)!;
    const ctx = houseContext(p);
    const posts = ctx.byKind.column.filter((c) => c.decorative && c.width > 0.2 && c.levelId === ctx.levels[1]!.id);
    expect(posts.length).toBeGreaterThan(0);
    expect(framed(ctx).edges.length).toBeGreaterThan(1);
  });
});
