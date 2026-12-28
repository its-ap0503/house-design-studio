import { describe, expect, it } from 'vitest';
import { MeshBuilder, type MeshPart, roundRect } from '@/build/mesh';

/** Signed volume: positive only when a closed mesh faces outwards. */
function volume(parts: MeshPart[]): number {
  let v = 0;
  for (const { positions: p, indices: t } of parts) {
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [t[i]! * 3, t[i + 1]! * 3, t[i + 2]! * 3];
      v += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
    }
  }
  return v / 6;
}

/** Share of triangles whose stored normals agree with their winding. */
function agreement(parts: MeshPart[]): number {
  let good = 0;
  let all = 0;
  for (const { positions: p, normals: n, indices: t } of parts) {
    for (let i = 0; i < t.length; i += 3) {
      const [a, b, c] = [t[i]! * 3, t[i + 1]! * 3, t[i + 2]! * 3];
      const u = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!];
      const w = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!];
      const f = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
      const l = Math.hypot(f[0]!, f[1]!, f[2]!);
      if (l < 1e-12) continue;
      const m = [0, 1, 2].map((k) => n[a + k]! + n[b + k]! + n[c + k]!);
      all++;
      if (f[0]! * m[0]! + f[1]! * m[1]! + f[2]! * m[2]! > 0) good++;
    }
  }
  return good / all;
}

const cases: [string, (b: MeshBuilder) => void, number, number][] = [
  ['box', (b) => b.box(0, 0, 0, 1, 2, 3), 6, 0.001],
  ['rounded box', (b) => b.box(1, 1, 1, 1, 1, 1, { r: 0.02, seg: 3 }), 1, 0.01],
  ['cylinder', (b) => b.cylinder(0, 0, 0, 0.5, 2, { seg: 64 }), Math.PI * 0.5, 0.01],
  ['bevelled cylinder', (b) => b.cylinder(0, 0, 0, 0.5, 2, { seg: 64, bevel: 0.01 }), Math.PI * 0.5, 0.02],
  ['cone', (b) => b.cylinder(0, 0, 0, 0.5, 3, { r1: 0, seg: 64 }), (Math.PI * 0.25 * 3) / 3, 0.02],
  ['rod', (b) => b.rod([0, 0, 0], [1, 2, 2], 0.1, 32), Math.PI * 0.01 * 3, 0.03],
  ['bar', (b) => b.bar([0, 0, 0], [0, 3, 0], 0.1, 0.2), 0.06, 0.001],
  ['slanted bar', (b) => b.bar([0, 0, 0], [1, 2, 2], 0.1, 0.2), 0.06, 0.001],
  ['ellipsoid', (b) => b.ellipsoid(0, 1, 0, 1, 2, 3, 48), (4 / 3) * Math.PI * 6, 0.02],
  ['extrusion with a hole', (b) => b.extrude(roundRect(2, 2, 0), [roundRect(1, 1, 0)], 0, 0.5), 1.5, 0.001],
  ['plate', (b) => b.plate(roundRect(2, 3, 0), [], 1, 0.1), 0.6, 0.001],
  ['mirrored box', (b) => b.scale(-1, 1, 1).box(1, 0, 0, 1, 1, 1), 1, 0.001],
];

describe('mesh builder', () => {
  for (const [name, build, expected, tol] of cases) {
    it(`makes a closed ${name} that faces outwards`, () => {
      const b = new MeshBuilder();
      build(b);
      const parts = b.finish();
      expect(volume(parts)).toBeGreaterThan(expected * (1 - tol) - 1e-6);
      expect(volume(parts)).toBeLessThan(expected * (1 + tol) + 1e-6);
      expect(agreement(parts)).toBe(1);
    });
  }

  it('makes plump, closed cushions in all three directions', () => {
    for (const axis of ['x', 'y', 'z'] as const) {
      const b = new MeshBuilder();
      b.cushion(0, 0, 0, axis === 'x' ? 0.2 : 0.6, axis === 'y' ? 0.2 : 0.6, axis === 'z' ? 0.2 : 0.6, { axis });
      const parts = b.finish();
      expect(volume(parts)).toBeGreaterThan(0.6 * 0.6 * 0.2 * 0.85);
      expect(volume(parts)).toBeLessThan(0.6 * 0.6 * 0.2 * 1.35);
      expect(agreement(parts)).toBeGreaterThan(0.995);
    }
  });
});
