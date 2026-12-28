import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { applyFix } from '@/analysis/findings';
import { type Insights, insights, look } from '@/analysis/insights';
import { sideOf } from '@/analysis/vastu';
import { houseContext } from '@/build/house';
import { openShare, opensFrom } from '@/catalog/openings';
import { makeDesign } from '@/design/generate';
import type { Id, Opening, Project } from '@/model/types';
import { costCsv } from '@/ui/insights/csv';

const designs = JSON.parse(readFileSync('src/data/designs.json', 'utf8')) as { id: string }[];
const house = (id: string, change?: (p: Project) => void): Project => {
  const p = makeDesign(designs.find((d) => d.id === id) as never)!;
  change?.(p);
  return p;
};
/** Brick walls, a bare roof and clear glass, as most houses are built. */
const plain = (p: Project): void => {
  p.settings.roofInsulation = 0;
  p.facade.glass = 'glass';
  for (const e of Object.values(p.entities)) if (e.kind === 'wall' && e.assembly === 'aac-200') e.assembly = 'brick-230';
};
const told = (p: Project): Insights => insights(look(p));
const near = (a: number, b: number): void => expect(Math.abs(a - b)).toBeLessThan(Math.max(1, Math.abs(b)) * 1e-6);

/** The room of a kind, and its windows that lie in one outside wall. */
function roomWith(p: Project, type: string): { id: Id; windows: Opening[] } {
  const m = look(p).m;
  const r = m.rooms.find((q) => q.type === type && m.holes.some((h) => h.type === 'window' && h.bearing !== null && h.sides.includes(q.id)))!;
  return { id: r.id, windows: m.holes.filter((h) => h.type === 'window' && h.bearing !== null && h.sides.includes(r.id)).map((h) => p.entities[h.id] as Opening) };
}

describe('cost', () => {
  const p = house('d120');
  const i = told(p);

  it('adds up from the lines to the whole', () => {
    for (const g of i.cost.groups) {
      near(g.lines.reduce((s, l) => s + l.cost, 0), g.cost);
      for (const l of g.lines) if (l.unit !== 'percent') near(l.amount * l.rate, l.cost);
    }
    near(i.cost.groups.filter((g) => g.id !== 'furniture').reduce((s, g) => s + g.cost, 0), i.cost.build);
    near(i.cost.build / i.areas.builtUp, i.cost.perArea);
    expect(i.cost.quote).toBeLessThan(i.cost.perArea);
  });

  it('is within what contractors ask', () => {
    // Quotes in 2026 run from about 1,600 rupees a square foot for a plain house to 4,600 for a luxurious one. Small homes with two baths are dear for their size.
    for (const id of ['m020', 'm049', 'd120', 'd465', 'h024', 'h093']) {
      const { quote } = told(house(id)).cost;
      expect(quote / 10.764, id).toBeGreaterThan(1600);
      expect(quote / 10.764, id).toBeLessThan(4600);
    }
  });

  it('uses the rates of the user', () => {
    const line = i.cost.groups.find((g) => g.id === 'walls')!.lines[0]!;
    const q = told(house('d120', (h) => { h.rates[line.key] = line.rate * 2; }));
    const now = q.cost.groups.find((g) => g.id === 'walls')!.lines.find((l) => l.key === line.key && l.name === line.name)!;
    near(now.cost, line.cost * 2);
    near(now.usual, line.usual);
  });

  it('is saved as a table with every line', () => {
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(costCsv(p, i.cost));
    expect(text.startsWith('\ufeffPart,Item,Amount')).toBe(true);
    expect(text.split('\r\n').length).toBeGreaterThan(i.cost.groups.reduce((n, g) => n + g.lines.length + 1, 0));
    expect(text).toContain(`House with fees,,,,,${Math.round(i.cost.build * 100) / 100}`);
  });
});

describe('light', () => {
  it('grows with a larger window and stays within sense', () => {
    const p = house('m020');
    const { id, windows } = roomWith(p, 'living');
    const before = told(p).light.rooms.find((r) => r.id === id)!.daylight;
    for (const w of windows) { w.height *= 0.5; }
    const after = told(p).light.rooms.find((r) => r.id === id)!.daylight;
    expect(after).toBeLessThan(before * 0.85);
    expect(after).toBeGreaterThan(0);
    for (const r of told(house('h024')).light.rooms) { expect(r.daylight).toBeLessThan(60); for (const s of r.sun) expect(s).toBeLessThanOrEqual(14.5); }
  });

  it('is gone where the windows are hidden', () => {
    const p = house('m020');
    const { id } = roomWith(p, 'living');
    for (const e of Object.values(p.entities)) if (e.kind === 'opening') e.hidden = true;
    const r = told(p).light.rooms.find((q) => q.id === id)!;
    expect(r.daylight).toBeLessThan(0.05);
    expect(r.sun).toEqual([0, 0, 0]);
  });
});

describe('tips', () => {
  // Every fix that is offered must do what it says: the tip goes away or gets milder, and nothing breaks.
  it.each(['m020', 'd120', 'h024'])('of %s can be followed with one click', (id) => {
    const p = house(id, plain);
    const before = told(p);
    const fixes = before.findings.filter((f) => f.fix);
    expect(fixes.length).toBeGreaterThan(1);
    for (const f of fixes) {
      const q = structuredClone(p);
      applyFix(q, f.fix!);
      expect(q, f.title).not.toEqual(p);
      const again = told(q).findings.find((x) => x.topic === f.topic && x.title === f.title && x.text === f.text);
      expect(again, `${f.title} → ${f.fix!.label}`).toBeUndefined();
    }
  });

  it('for walls and glass bring the heat down', () => {
    const p = house('d120', plain);
    const before = told(p).comfort;
    const q = structuredClone(p);
    for (const e of Object.values(q.entities)) if (e.kind === 'opening' && e.type === 'window') e.glass = 'glass-cool';
    const glass = told(q).comfort;
    expect(glass.retv!).toBeLessThan(before.retv!);
    expect(glass.load).toBeLessThan(before.load);
    q.settings.roofInsulation = 0.05;
    const roof = told(q).comfort;
    expect(roof.roofU).toBeLessThan(before.roofU * 0.5);
    expect(roof.load).toBeLessThan(glass.load);
  });

  it('ask for low windows upstairs to be made safe, and large panes are', () => {
    const p = house('d120');
    const top = p.levels[1]!.id;
    const [first, ...rest] = Object.values(p.entities).filter((e): e is Opening => e.kind === 'opening' && e.type === 'window' && e.levelId === top);
    for (const e of [first!, ...rest]) e.sill = 0.9;
    const low = (): boolean => told(p).findings.some((f) => /low window/.test(f.title));
    Object.assign(first!, { style: 'casement', sill: 0.4, height: 1.8 });
    expect(low()).toBe(true);
    // A fixed pane that opens does so above railing height only.
    Object.assign(first!, { style: 'picture', opens: true });
    expect(opensFrom(first!)).toBe(1);
    expect(openShare(first!)).toBeGreaterThan(0.4);
    expect(low()).toBe(false);
  });
});

describe('sides of the sky', () => {
  it('have names', () => {
    expect([0, 44, 91, 180, 269, 350].map(sideOf)).toEqual(['north', 'north-east', 'east', 'south', 'west', 'north']);
  });

  it('turn with the north arrow', () => {
    const p = house('d120');
    const side = (q: Project): Record<Id, string> => Object.fromEntries(told(q).vastu.items.filter((x) => x.what === 'room').map((x) => [x.id, x.side]));
    const before = side(p);
    const q = structuredClone(p);
    q.settings.north += 180;
    const after = side(q);
    const other: Record<string, string> = { north: 'south', south: 'north', east: 'west', west: 'east', 'north-east': 'south-west', 'south-west': 'north-east', 'north-west': 'south-east', 'south-east': 'north-west', middle: 'middle' };
    for (const [id, s] of Object.entries(before)) expect(after[id]).toBe(other[s]);
  });
});

describe('walls between open rooms', () => {
  it('belong to the room in front of them, piece by piece', () => {
    // A wall that runs past the open border of two rooms has one face for each of them.
    for (const id of ['d120', 'h024', 'h372']) {
      const ctx = houseContext(house(id));
      for (const g of ctx.geoms) for (const r of g.rooms) if (r.room) {
        const own = g.groups.flatMap((q) => q.faces).filter((f) => f.space === r.room!.id);
        expect(own.length, `${id} ${r.room.name}`).toBeGreaterThan(0);
      }
    }
  });
});
