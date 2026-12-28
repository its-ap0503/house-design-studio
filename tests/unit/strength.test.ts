import { describe, expect, it } from 'vitest';
import { CODES } from '@/structure/codes';
import { barArea, bendingSteel, bendingStrength, columnMoment, columnSpots } from '@/structure/concrete';
import { plateFactors } from '@/structure/slabs';
import { buckling } from '@/structure/steel';
import { padSize } from '@/structure/footings';
import { response } from '@/structure/lateral';

const { IS, ACI, EC } = CODES;

describe('strength of concrete against handbook values', () => {
  it('IS 456: the most a beam takes with steel on one side only, M20 and Fe 415, is 2.76 b d²', () => {
    const k = (fc: number, fy: number): number => {
      const x = IS.axis(fy) * 0.5;
      return (0.36 * fc * 1000 * 0.3 * x * (0.5 - 0.42 * x)) / (0.3 * 0.25);
    };
    for (const [fc, fy, value] of [[20, 415, 2.76], [25, 415, 3.45], [20, 500, 2.66], [25, 500, 3.33]] as const) {
      expect(k(fc, fy) / 1000).toBeCloseTo(value, 1);
      const just = bendingSteel(IS, fc, fy, 0.3, 0.5, value * 0.985 * 1000 * 0.3 * 0.25);
      expect(just.squeezed).toBe(0);
      expect(bendingSteel(IS, fc, fy, 0.3, 0.5, value * 1.05 * 1000 * 0.3 * 0.25).squeezed).toBeGreaterThan(0);
    }
  });

  it('SP 16: M20 and Fe 415, M/bd² = 2 needs 0.640 % of steel', () => {
    const { tension } = bendingSteel(IS, 20, 415, 0.23, 0.4, 2 * 1000 * 0.23 * 0.16);
    expect((tension / (0.23 * 0.4)) * 100).toBeCloseTo(0.64, 2);
  });

  it('ACI 318: 300 × 540 with 1500 mm² of grade 420 in 28 MPa concrete takes 281 kNm', () => {
    expect(bendingStrength(ACI, 28, 420, 0.3, 0.54, 1500e-6)).toBeCloseTo(281, -0.5);
  });

  it('Eurocode 2: 300 × 450, C25, 150 kNm needs about 848 mm²', () => {
    expect(bendingSteel(EC, 25, 500, 0.3, 0.45, 150).tension * 1e6).toBeGreaterThan(835);
    expect(bendingSteel(EC, 25, 500, 0.3, 0.45, 150).tension * 1e6).toBeLessThan(862);
  });

  it('steel worked out for a moment gives just that moment back, with one layer and with two', () => {
    for (const code of [IS, ACI, EC]) for (const m of [60, 140, 260]) {
      const { tension, squeezed, tooSmall } = bendingSteel(code, 25, 500, 0.3, 0.45, m);
      if (!tooSmall) expect(bendingStrength(code, 25, 500, 0.3, 0.45, tension, squeezed) / m).toBeCloseTo(1, 1);
    }
  });

  it('IS 456 table 19: shear strength of M25', () => {
    for (const [pt, tau] of [[0.25, 0.36], [0.5, 0.49], [0.75, 0.57], [1, 0.64], [1.5, 0.74], [2, 0.82]] as const) expect(IS.shear(25, pt / 100, 0.4)).toBeCloseTo(tau, 1.7);
  });

  it('a column bends most at a middling load and hardly at all near its full load', () => {
    for (const code of [IS, ACI, EC]) {
      const spots = columnSpots('rect', 0.3, 0.45, { count: 8, dia: 16, across: 3, along: 3 }, 0.056);
      const at = (p: number): number => columnMoment(code, 25, 500, 'rect', 0.3, 0.45, spots, 'y', p);
      expect(at(600)).toBeGreaterThan(at(0));
      expect(at(600)).toBeGreaterThan(at(1900));
      // Without a load it is a beam with bars at both faces.
      const beam = bendingStrength(code, 25, 500, 0.3, 0.45 - 0.056, barArea(16, 3), barArea(16, 3), 0.056);
      expect(at(0) / beam).toBeGreaterThan(1);
      expect(at(0) / beam).toBeLessThan(1.35);
      // Bent the long way it is stronger than the short way.
      expect(at(300)).toBeGreaterThan(columnMoment(code, 25, 500, 'rect', 0.3, 0.45, spots, 'x', 300));
    }
  });
});

describe('slabs held on four sides, IS 456 table 26', () => {
  const on = (...x: number[]): boolean[] => x.map(Boolean);
  const cases: [string, boolean[], [number, number, number][]][] = [
    ['inner panel', on(1, 1, 1, 1), [[1, 0.024, 0.032], [1.5, 0.041, 0.053], [2, 0.049, 0.065]]],
    ['one short edge ends', on(1, 1, 1, 0), [[1, 0.028, 0.037], [1.5, 0.044, 0.057], [2, 0.052, 0.067]]],
    ['two edges next to each other end', on(1, 0, 1, 0), [[1, 0.035, 0.047], [1.5, 0.056, 0.075], [2, 0.069, 0.091]]],
    ['all four end', on(0, 0, 0, 0), [[1, 0.056, 0], [1.5, 0.089, 0], [2, 0.107, 0]]],
  ];
  it.each(cases)('%s', (_name, edges, rows) => {
    for (const [ratio, mid, edge] of rows) {
      const f = plateFactors(ratio, edges);
      // The formula is the one behind BS 8110 table 3.14. The Indian table was rounded differently, by up to 5 % either way.
      expect(f.short / mid).toBeGreaterThan(0.95);
      expect(f.short / mid).toBeLessThan(1.05);
      if (edge) expect(f.shortEdge / edge).toBeGreaterThan(0.95);
      if (edge) expect(f.shortEdge / edge).toBeLessThan(1.05);
    }
  });
});

describe('other checks', () => {
  it('slim steel columns keep less: buckling curve b at 1.0 is 0.597, curve c is 0.540', () => {
    expect(buckling(1, 0.34)).toBeCloseTo(0.597, 3);
    expect(buckling(1, 0.49)).toBeCloseTo(0.54, 2);
    expect(buckling(0.1, 0.34)).toBe(1);
  });

  it('a pad for 500 kN on 200 kN/m² ground is 1.7 m wide', () => {
    expect(padSize([{ load: 500, tx: 0, ty: 0, kind: 'gravity' }], 200, 1.25, 0.3, 0.3)).toBeCloseTo(1.7, 2);
    // Tilting needs more ground.
    expect(padSize([{ load: 500, tx: 60, ty: 0, kind: 'gravity' }], 200, 1.25, 0.3, 0.3)).toBeGreaterThan(1.9);
  });

  it('IS 1893: the ground shakes stiff houses 2.5 times, and slow ones less, more so on hard ground', () => {
    expect(response('IS', 'medium', 0.3)).toBeCloseTo(2.5, 6);
    expect(response('IS', 'medium', 1)).toBeCloseTo(1.36, 6);
    expect(response('IS', 'hard', 1)).toBeCloseTo(1, 6);
    expect(response('IS', 'soft', 1)).toBeCloseTo(1.67, 6);
  });
});
