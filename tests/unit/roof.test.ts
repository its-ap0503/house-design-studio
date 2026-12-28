import { describe, expect, it } from 'vitest';
import { bounds, pointInRing, rectRing, ringArea, unionRings } from '@/geometry/polygon';
import { gableEnds, planArea, roofHeightAt, roofLines, roofPlanes, skeletonFaces } from '@/geometry/roof';
import { Rng } from '@/model/rng';
import type { Vec2 } from '@/model/types';

const poly = (...xy: number[]): Vec2[] => {
  const out: Vec2[] = [];
  for (let i = 0; i < xy.length; i += 2) out.push({ x: xy[i]!, y: xy[i + 1]! });
  return out;
};

const shapes: Record<string, Vec2[]> = {
  rectangle: poly(0, 0, 10, 0, 10, 6, 0, 6),
  square: poly(0, 0, 8, 0, 8, 8, 0, 8),
  'L equal wings': poly(0, 0, 10, 0, 10, 4, 4, 4, 4, 10, 0, 10),
  'L unequal wings': poly(0, 0, 12, 0, 12, 5, 7, 5, 7, 11, 0, 11),
  T: poly(0, 6, 4, 6, 4, 0, 9, 0, 9, 6, 13, 6, 13, 10, 0, 10),
  U: poly(0, 0, 14, 0, 14, 10, 10, 10, 10, 4, 4, 4, 4, 10, 0, 10),
  Z: poly(0, 0, 8, 0, 8, 5, 13, 5, 13, 10, 5, 10, 5, 6, 0, 6),
  plus: poly(4, 0, 8, 0, 8, 4, 12, 4, 12, 8, 8, 8, 8, 12, 4, 12, 4, 8, 0, 8, 0, 4, 4, 4),
  hexagon: poly(4, 0, 8, 0, 10, 3.5, 8, 7, 4, 7, 2, 3.5),
  trapezium: poly(0, 0, 12, 0, 9, 7, 1, 7),
  stepped: poly(0, 0, 11, 0, 11, 2, 13, 2, 13, 9, 6, 9, 6, 8, 0, 8),
};

describe('straight skeleton', () => {
  for (const [name, ring] of Object.entries(shapes)) {
    it(`covers a ${name} exactly once`, () => {
      const faces = skeletonFaces(ring);
      const total = faces.reduce((s, f) => s + planArea(f.ring.map((n) => n.p)), 0);
      expect(total).toBeCloseTo(ringArea(ring), 2);
      for (const f of faces) expect(planArea(f.ring.map((n) => n.p))).toBeGreaterThan(0);
    });
  }
});

describe('roof planes', () => {
  it('gives a rectangle a ridge at half the short span', () => {
    const planes = roofPlanes(shapes.rectangle!, 'hip', 45);
    expect(roofHeightAt(planes, { x: 5, y: 3 })).toBeCloseTo(3, 3);
    expect(planes).toHaveLength(4);
  });

  it('gives a gable two planes with the ridge running end to end', () => {
    const planes = roofPlanes(shapes.rectangle!, 'gable', 45);
    expect(planes).toHaveLength(2);
    expect(roofHeightAt(planes, { x: 0.01, y: 3 })).toBeCloseTo(3, 2);
    const ridge = roofLines(planes, shapes.rectangle!).filter((l) => l.kind === 'ridge');
    expect(ridge).toHaveLength(1);
    expect(Math.abs(ridge[0]!.a.x - ridge[0]!.b.x)).toBeCloseTo(10, 2);
  });

  it('covers an L with gables on both wings', () => {
    const ring = shapes['L unequal wings']!;
    expect(gableEnds(ring).length).toBeGreaterThanOrEqual(2);
    const planes = roofPlanes(ring, 'gable', 35);
    const total = planes.reduce((s, p) => s + planArea(p.points), 0);
    expect(total).toBeCloseTo(ringArea(ring), 1);
  });

  for (const style of ['shed', 'butterfly', 'barrel', 'mansard'] as const) {
    it(`covers the plan with a ${style} roof`, () => {
      const planes = roofPlanes(shapes.rectangle!, style, 25);
      const total = planes.reduce((s, p) => s + Math.abs(planArea(p.points)), 0);
      expect(total).toBeCloseTo(60, 1);
      expect(Math.min(...planes.flatMap((p) => p.points.map((q) => q.h)))).toBeGreaterThanOrEqual(-1e-6);
    });
  }

  it('finds valleys on an L-shaped hip roof', () => {
    const planes = roofPlanes(shapes['L unequal wings']!, 'hip', 30);
    const kinds = roofLines(planes, shapes['L unequal wings']!).map((l) => l.kind);
    expect(kinds.filter((k) => k === 'valley').length).toBeGreaterThanOrEqual(1);
    expect(kinds.filter((k) => k === 'eave')).toHaveLength(6);
  });
});

/** Biggest jump in height between neighbouring points: a roof without steps has none. */
function worstStep(ring: Vec2[], slope: number): number {
  const planes = roofPlanes(ring, 'gable', (Math.atan(slope) * 180) / Math.PI);
  const b = bounds(ring);
  let worst = 0;
  const d = 0.05;
  for (let x = b.minX + 0.033; x < b.maxX; x += 0.21) for (let y = b.minY + 0.041; y < b.maxY; y += 0.23) {
    const p = { x, y };
    if (!pointInRing(p, ring)) continue;
    const h = roofHeightAt(planes, p);
    if (h === null) return 99;
    for (const q of [{ x: x + d, y }, { x, y: y + d }]) {
      if (!pointInRing(q, ring) || !pointInRing({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }, ring)) continue;
      worst = Math.max(worst, Math.abs((roofHeightAt(planes, q) ?? 99) - h) - slope * d);
    }
  }
  return worst;
}

describe('gable roofs over right-angled outlines', () => {
  const right = ['L equal wings', 'L unequal wings', 'T', 'U', 'Z', 'plus', 'stepped'];
  const random: [string, Vec2[]][] = Array.from({ length: 40 }, (_, i) => {
    const r = new Rng(`roof-${i}`);
    const blocks = [rectRing(0, 0, r.range(7, 14), r.range(6, 11))];
    for (let n = r.int(1, 3); n > 0; n--) {
      const b = bounds(blocks[0]!);
      const [w, d] = [r.range(3, 7), r.range(2, 6)];
      const x = r.range(-w * 0.6, b.maxX - w * 0.4);
      const y = r.chance(0.5) ? r.range(-d, -0.6) : r.range(b.maxY - d + 0.6, b.maxY);
      blocks.push(rectRing(x, y, x + w, y + d));
    }
    const all = unionRings(blocks).sort((p, q) => ringArea(q.outer) - ringArea(p.outer));
    return [`random house ${i}`, all[0]!.outer] as [string, Vec2[]];
  });
  for (const [name, ring] of [...right.map((k) => [k, shapes[k]!] as [string, Vec2[]]), ...random]) {
    it(`covers a ${name} once and without steps`, () => {
      const planes = roofPlanes(ring, 'gable', 30);
      const total = planes.reduce((s, p) => s + planArea(p.points), 0);
      expect(total).toBeCloseTo(ringArea(ring), 0);
      expect(worstStep(ring, Math.tan(Math.PI / 6))).toBeLessThan(0.02);
      const b = bounds(ring);
      expect(Math.max(...planes.flatMap((p) => p.points.map((q) => q.h)))).toBeLessThanOrEqual((Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2) * Math.tan(Math.PI / 6) + 1e-3);
    });
  }
});
