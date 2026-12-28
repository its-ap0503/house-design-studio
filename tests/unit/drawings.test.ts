import { describe, expect, it } from 'vitest';
import designs from '@/data/designs.json';
import { type Design, makeDesign } from '@/design/generate';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import { drawElevation, elevationViews } from '@/drawings/elevation';
import { openingMarks } from '@/drawings/marks';
import { png } from '@/drawings/png';
import { primBounds } from '@/drawings/prims';
import { drawSection, drawWall, sectionViews, wallViews } from '@/drawings/section';
import { toSvg } from '@/drawings/svg';
import { heightMarks, heightText } from '@/drawings/upright';

const project = makeDesign((designs as unknown as Design[]).find((d) => d.id === 'm020')!)!;
const built = new HouseBuilder(buildItem, buildSite).build(project);
const plain = { units: 'metric', mm: 0.1, colour: false } as const;

describe('elevations', () => {
  it('has four sides that look at the house from different directions', () => {
    const views = elevationViews(project);
    expect(views.map((v) => v.id)).toEqual(['front', 'rear', 'left', 'right']);
    expect(new Set(views.map((v) => `${v.ahead.x},${v.ahead.y}`)).size).toBe(4);
    expect(new Set(views.map((v) => v.compass)).size).toBe(4);
  });

  it('shows the same width and height from opposite sides', () => {
    const o = { ...plain, shadows: false, patterns: false, heights: false, finishes: false, plants: false, boundary: false };
    const [front, rear] = elevationViews(project).map((v) => drawElevation(built, v, o));
    expect(front!.prims.length).toBeGreaterThan(40);
    expect(front!.house.maxX - front!.house.minX).toBeCloseTo(rear!.house.maxX - rear!.house.minX, 3);
    expect(front!.house.maxY).toBeCloseTo(rear!.house.maxY, 3);
    const b = primBounds(front!.prims.filter((p) => p.k !== 'path' || p.pen?.layer === 'outline'));
    expect(b.maxY).toBeLessThan(front!.house.maxY + 0.05);
  });

  it('marks the ground, every floor and the top in order', () => {
    const marks = heightMarks(built.ctx);
    expect(marks[0]).toEqual({ name: 'Ground', y: 0 });
    expect(marks.length).toBeGreaterThanOrEqual(project.levels.length + 2);
    marks.forEach((m, i) => expect(m.y).toBeGreaterThanOrEqual(marks[i - 1]?.y ?? 0));
    expect(heightText(0, 'metric')).toBe('±0.000');
    expect(heightText(3.15, 'metric')).toBe('+3.150');
    expect(heightText(-1.05, 'metric')).toBe('−1.050');
  });
});

describe('sections and room walls', () => {
  it('cuts the house twice, square to each other, and draws hatched pieces', () => {
    const views = sectionViews(built.ctx);
    expect(views.length).toBe(2);
    expect(views[0]!.ahead.x * views[1]!.ahead.x + views[0]!.ahead.y * views[1]!.ahead.y).toBeCloseTo(0);
    const s = drawSection(built, views[0]!, { ...plain, mm: 0.05, cut: 'hatch', furniture: false, heights: true, rooms: true });
    expect(s.prims.some((p) => p.k === 'path' && p.pen?.layer === 'cut')).toBe(true);
    expect(s.prims.some((p) => p.k === 'text' && p.text.startsWith('Clear height'))).toBe(true);
    expect(s.house.minY).toBeLessThan(-0.5);
  });

  it('draws four walls of a room as wide as the room', () => {
    const g = built.ctx.geoms[0]!;
    const room = g.rooms.find((r) => r.room?.roomType === 'kitchen')!;
    const walls = wallViews(project, room).map((v) => drawWall(built, room, g.level.id, v, { ...plain, mm: 0.05, furniture: true, heights: true }));
    expect(walls.length).toBe(4);
    const wide = walls.map((w) => w.house.maxX - w.house.minX);
    expect(wide[0]).toBeCloseTo(wide[2]!, 3);
    expect(wide[1]).toBeCloseTo(wide[3]!, 3);
  });
});

describe('marks and files', () => {
  it('gives every door and window a mark, equal ones the same', () => {
    const { kinds, of } = openingMarks(built.ctx);
    expect(of.size).toBe(built.ctx.byKind.opening.filter((o) => !o.hidden).length);
    expect(kinds[0]!.mark).toBe('D1');
    expect(new Set(kinds.map((k) => k.mark)).size).toBe(kinds.length);
    for (const k of kinds) for (const id of k.ids) {
      const o = project.entities[id]!;
      expect(o.kind === 'opening' && Math.abs(o.width - k.sample.width) < 0.01).toBe(true);
    }
    // The sheet names what is really built: parts in the drawing and in the house are of one material.
    for (const k of kinds) for (const c of built.chunks) for (const i of c.instances) if (i.entityId === k.sample.id && i.cls === 'opening') {
      for (const q of i.parts) if (k.materials[q.slot]) expect(i.materials[q.slot], `${k.mark} ${q.slot}`).toBe(k.materials[q.slot]);
    }
  });

  it('writes pictures into an SVG file', () => {
    const file = png(2, 1, Uint8Array.of(255, 0, 0, 255, 0, 0, 255, 128));
    expect([...file.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    const svg = toSvg([{ prims: [{ k: 'image', w: 2, h: 1, data: new Uint8Array(8), box: { minX: 0, minY: 0, maxX: 2, maxY: 1 } }] }], { box: { minX: 0, minY: 0, maxX: 4, maxY: 2 }, mm: 0.1 });
    expect(svg).toContain('<image x="0" y="10" width="20" height="10"');
  });
});
