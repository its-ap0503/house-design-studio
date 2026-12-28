import { describe, expect, it } from 'vitest';
import { ringArea } from '@/geometry/polygon';
import { gableEnds, planArea, roofHeightAt, roofLines, roofPlanes, skeletonFaces } from '@/geometry/roof';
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
