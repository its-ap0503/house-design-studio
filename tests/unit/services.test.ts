import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gutterPipes } from '@/build/gutters';
import { type HouseContext, HouseBuilder, houseContext } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import { makeDesign } from '@/design/generate';
import { SERVICES } from '@/drawings/services';
import { drawSheet, sheetSet } from '@/drawings/sheets';
import { bounds, pointInRegion, ringArea } from '@/geometry/polygon';
import { dist, dot, mad, perp, sub } from '@/geometry/vec';
import type { Project, ServicePoint } from '@/model/types';
import { shareOut, wattsOf } from '@/services/circuits';
import { layPipes, wayRound } from '@/services/pipes';
import { applyPoints, pointsMark, setOutPoints } from '@/services/points';

const DESIGNS = JSON.parse(readFileSync('src/data/designs.json', 'utf8')) as { id: string }[];
const plain = (id: string): Project => makeDesign(DESIGNS.find((d) => d.id === id) as never)!;
const fitted = (id: string): Project => { const p = plain(id); applyPoints(p, setOutPoints(houseContext(p))); return p; };
const pointsOf = (p: Project): ServicePoint[] => Object.values(p.entities).filter((e): e is ServicePoint => e.kind === 'service');

const HOMES = ['m020', 'd010', 'h120'].map((id) => { const p = fitted(id); return { id, p, ctx: houseContext(p) }; });
const inRoom = (ctx: HouseContext, s: ServicePoint): string => ctx.geoms.find((g) => g.level.id === s.levelId)!.rooms.find((r) => pointInRegion(s.position, r.region))?.room?.roomType ?? 'outside';

describe('rain of pitched roofs', () => {
  it.each(['m008', 'd092', 'd113', 'h120'])('of %s has a way down from every gutter, clear of rooms and windows', (id) => {
    const ctx = houseContext(plain(id));
    for (const r of ctx.byKind.roof.filter((q) => q.style !== 'flat' && q.gutter !== false)) {
      const pipes = gutterPipes(ctx, r);
      expect(pipes.length, r.id).toBeGreaterThan(0);
      const top = ctx.levels.find((l) => l.id === r.levelId)!.elevation;
      for (const q of pipes) for (const g of ctx.geoms) {
        if (g.level.elevation > top || (q.stop !== null && g.level.elevation < q.stop - 0.5)) continue;
        expect(g.rooms.some((x) => pointInRegion(q.at, x.region)), `${g.level.name} pipe in a room`).toBe(false);
        for (const w of g.walls.values()) for (const o of w.openings) {
          const d = sub(q.at, mad(w.wall.a, w.dir, o.t));
          expect(Math.abs(dot(d, q.out)) < 0.5 && Math.abs(dot(d, perp(q.out))) < o.width / 2, `${g.level.name} pipe in front of a ${o.type}`).toBe(false);
        }
      }
      const drawn = layPipes(ctx).stacks.filter((s) => s.roof && ctx.levels[s.to]!.id === r.levelId);
      for (const q of pipes) expect(drawn.some((s) => dist(s.at, q.at) < 1.1), 'on the sheet too').toBe(true);
    }
  });
});

describe.each(HOMES)('points of $id', ({ p, ctx }) => {
  const points = pointsOf(p);

  it('gives every room light, and a switch for every lamp', () => {
    for (const g of ctx.geoms) for (const r of g.rooms) {
      if (!r.room || r.room.hidden || r.room.open === 'below') continue;
      expect(points.some((s) => s.levelId === g.level.id && s.type === 'light-point' && dist(s.position, r.center) < 40 && pointInRegion(s.position, { outer: r.region.outer, holes: [] })), r.room.name).toBe(true);
    }
    const switched = new Set(points.flatMap((s) => s.link ?? []));
    for (const s of points) if (['light-point', 'fan-point', 'exhaust'].includes(s.type)) expect(switched.has(s.id), `${s.type} in ${inRoom(ctx, s)}`).toBe(true);
  });

  it('keeps switches of bathrooms outside them and one board on every floor', () => {
    for (const s of points) if (s.type === 'switch') expect(['bath', 'powder']).not.toContain(inRoom(ctx, s));
    for (const l of p.levels) if (points.some((s) => s.levelId === l.id)) expect(points.filter((s) => s.levelId === l.id && s.type === 'db').length, l.name).toBe(1);
  });

  it('has water and a waste for every toilet and basin', () => {
    for (const i of ctx.byKind.item) {
      if (!['wc', 'vanity', 'basin', 'washing-machine'].includes(i.type)) continue;
      expect(points.some((s) => s.serves === i.id && s.type === 'water'), i.type).toBe(true);
      expect(points.some((s) => s.serves === i.id && s.type === 'drain'), i.type).toBe(true);
    }
  });

  it('shares them out over circuits within the limits', () => {
    const supply = shareOut(ctx);
    const by = new Map(points.map((s) => [s.id, s]));
    for (const c of supply.boards.flatMap((b) => b.circuits)) {
      const list = c.points.map((id) => by.get(id)!);
      if (c.kind === 'light') {
        expect(c.count).toBeLessThanOrEqual(10);
        // One group of lamps may pass the limit by itself, two may not.
        expect(c.watts).toBeLessThanOrEqual(850);
      } else if (c.kind === 'power') expect(list.length).toBeLessThanOrEqual(2);
      else expect(list.length).toBe(1);
      // The breaker lets the load pass and goes before the wire gets hot.
      expect(c.watts / 230).toBeLessThanOrEqual(c.breaker);
      expect(c.breaker).toBeLessThanOrEqual({ 1.5: 10, 2.5: 16, 4: 25, 6: 32, 10: 50 }[c.wire]!);
    }
    for (const s of points) if (wattsOf(s) && SERVICES[s.type].group !== 'water') expect(supply.of.has(s.id), s.type).toBe(true);
    expect(supply.demand).toBeLessThan(supply.connected);
    expect(supply.main * (supply.phases === 3 ? 415 * Math.sqrt(3) : 230)).toBeGreaterThan(supply.demand);
  });

  it('leads every waste to a pipe outside and on to the road', () => {
    const pipes = layPipes(ctx);
    ctx.geoms.forEach((g, i) => {
      for (const s of points.filter((q) => q.levelId === g.level.id && q.type === 'drain')) expect(pipes.floors[i]!.some((q) => q.path.some((v) => dist(v, s.position) < 0.12)), `waste of ${p.entities[s.serves!]?.kind}`).toBe(true);
    });
    // Rain finds its way down from every large flat roof.
    for (const r of ctx.byKind.roof) if (r.style === 'flat' && Math.abs(ringArea(r.polygon)) > 12) expect(pipes.stacks.some((q) => q.roof && ctx.levels[q.to]!.id === r.levelId), 'rain of a flat roof').toBe(true);
    // Pipes up the house stand outside its rooms.
    for (const s of [...pipes.stacks, ...pipes.risers]) expect(ctx.geoms[0]!.rooms.filter((r) => pointInRegion(s.at, r.region) && !['balcony', 'terrace', 'verandah', 'courtyard'].includes(r.room?.roomType ?? '')).length, s.name).toBe(0);
    // Water runs downhill: chambers get deeper towards the road.
    const depths = pipes.chambers.map((c) => c.depth);
    expect(Math.min(...depths)).toBeGreaterThan(0.4);
    const last = pipes.sewer[pipes.sewer.length - 1]!.path.at(-1)!;
    const b = bounds(p.site.boundary);
    expect(last.x < b.minX || last.x > b.maxX || last.y < b.minY || last.y > b.maxY).toBe(true);
    expect(depths[depths.length - 1]).toBe(Math.max(...depths));
  });
});

describe('switches and sockets in 3D', () => {
  it('lie flat on a wall, at the height of their point, and look into the room', () => {
    const { p, ctx } = HOMES[1]!;
    const { chunks } = new HouseBuilder(buildItem, buildSite).build(p);
    const plates = chunks.filter((c) => c.id.startsWith('plates:')).flatMap((c) => c.instances);
    const wanted = pointsOf(p).filter((s) => ['switch', 'socket', 'socket-power', 'db', 'bell', 'tv', 'data', 'exhaust', 'ac-point', 'geyser-point', 'smoke'].includes(s.type));
    expect(plates.length).toBe(wanted.length);
    for (const i of plates) {
      const s = p.entities[i.entityId!] as ServicePoint;
      const g = ctx.geoms.find((q) => q.level.id === s.levelId)!;
      expect(i.matrix[13]).toBeCloseTo(g.level.elevation + s.z, 3);
      if (s.type === 'smoke') continue;
      const at = { x: i.matrix[12]!, y: -i.matrix[14]! };
      // Local z leads away from the wall, to where the symbol stands on the plan.
      const out = { x: i.matrix[8]!, y: -i.matrix[10]! };
      expect(dist(at, s.position)).toBeLessThan(0.12);
      expect((s.position.x - at.x) * out.x + (s.position.y - at.y) * out.y).toBeGreaterThan(0.05);
    }
  });
});

describe('points set out again', () => {
  it('keeps ids and what was changed by hand', () => {
    const p = fitted('m020');
    const before = pointsOf(p);
    const moved = before.find((s) => s.type === 'socket' && !s.serves)!;
    moved.position = { x: moved.position.x + 0.4, y: moved.position.y };
    delete moved.auto;
    const own: ServicePoint = { id: 'mine', kind: 'service', levelId: p.levels[0]!.id, type: 'data', position: { x: 100, y: 100 }, rotation: 0, z: 0.3 };
    p.entities.mine = own;
    applyPoints(p, setOutPoints(houseContext(p)));
    const after = pointsOf(p);
    expect(after.length).toBe(before.length + 1);
    expect(p.entities[moved.id]).toEqual(moved);
    expect(p.entities.mine).toEqual(own);
    for (const s of before) expect(p.entities[s.id], s.type).toBeDefined();
    for (const s of after) for (const id of s.link ?? []) expect(p.entities[id]).toBeDefined();
  });

  it('notices that furniture was moved, not that something was painted', () => {
    const p = fitted('m020');
    expect(p.services?.setOutFor).toBe(pointsMark(p));
    const bed = Object.values(p.entities).find((e) => e.kind === 'item')!;
    if (bed.kind !== 'item') return;
    bed.materials = { ...bed.materials, body: 'paint:#ffffff:matt' };
    expect(p.services?.setOutFor).toBe(pointsMark(p));
    bed.position = { x: bed.position.x + 1, y: bed.position.y };
    expect(p.services?.setOutFor).not.toBe(pointsMark(p));
  });
});

describe('sheets for wiring and water', () => {
  it('are added once there are points, for every floor and in every look', () => {
    const none = sheetSet(new HouseBuilder(buildItem, buildSite).build(plain('m020')));
    expect(none.list.some((s) => s.group === 'Wiring and water')).toBe(false);
    for (const { p } of HOMES.slice(0, 2)) for (const style of ['ink', 'colour', 'blueprint'] as const) for (const size of ['A3', 'A4'] as const) {
      const set = sheetSet(new HouseBuilder(buildItem, buildSite).build({ ...p, sheets: { ...p.sheets, style, size } }));
      const ours = set.list.filter((s) => s.group === 'Wiring and water');
      expect(ours.filter((s) => s.number.startsWith('E-1')).length).toBe(p.levels.filter((l) => pointsOf(p).some((s) => s.levelId === l.id && SERVICES[s.type].group !== 'water')).length);
      for (const s of ours) {
        const sheet = drawSheet(set, s.id);
        for (const part of sheet.parts) for (const q of part.prims) {
          const at = q.k === 'text' ? q.at : q.k === 'line' ? q.a : q.k === 'arc' ? q.c : q.k === 'path' ? q.pts[0] : undefined;
          if (!at) continue;
          const [x, y] = [part.at.x + at.x / part.mm, part.at.y + at.y / part.mm];
          expect(Number.isFinite(x) && Number.isFinite(y)).toBe(true);
          expect(x > -1 && y > -1 && x < sheet.w + 1 && y < sheet.h + 1, `${s.number} ${size}: ${q.k} at ${x.toFixed()}, ${y.toFixed()}`).toBe(true);
        }
      }
    }
  });

  it('find the shorter way round a room', () => {
    const ring = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
    expect(wayRound(ring, { x: 1, y: 0 }, { x: 0, y: 1 })).toEqual([{ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }]);
    expect(wayRound(ring, { x: 3, y: 0 }, { x: 3, y: 3 }).length).toBe(4);
  });
});
