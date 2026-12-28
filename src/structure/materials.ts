import type { StructureSettings } from '@/model/types';
import type { CodeSet } from '@/model/types';

/** Weights, kN/m3. */
export const WEIGHT = { concrete: 25, steel: 78.5, water: 9.81, soil: 18 };

/** Stiffness of concrete, kN/m2. Strengths in MPa. */
export function concreteStiffness(code: CodeSet, strength: number): number {
  if (code === 'IS') return 5000 * Math.sqrt(strength) * 1000;
  if (code === 'ACI') return 4700 * Math.sqrt(strength) * 1000;
  return 22e6 * ((strength + 8) / 10) ** 0.3;
}
export const STEEL_STIFFNESS = 2e8;

/** An I section. Sizes in metres. */
export interface SteelSection {
  name: string;
  depth: number;
  width: number;
  web: number;
  flange: number;
}

const S = (name: string, depth: number, width: number, web: number, flange: number): SteelSection => ({ name, depth: depth / 1000, width: width / 1000, web: web / 1000, flange: flange / 1000 });

/** Rolled sections from light to heavy: Indian (IS 808, and IS 12778 for the wide ones), American (ASTM A6) and European (EN 10365). */
export const STEEL_SECTIONS: Record<CodeSet, { beams: SteelSection[]; columns: SteelSection[] }> = {
  IS: {
    beams: [
      S('ISMB 150', 150, 80, 4.8, 7.6), S('ISMB 200', 200, 100, 5.7, 10.8), S('ISMB 250', 250, 125, 6.9, 12.5), S('ISMB 300', 300, 140, 7.5, 12.4), S('ISMB 350', 350, 140, 8.1, 14.2),
      S('ISMB 400', 400, 140, 8.9, 16), S('ISMB 450', 450, 150, 9.4, 17.4), S('ISMB 500', 500, 180, 10.2, 17.2), S('ISMB 550', 550, 190, 11.2, 19.3), S('ISMB 600', 600, 210, 12, 20.8), S('WPB 600×300×212', 600, 300, 15.5, 30),
    ],
    columns: [S('ISHB 150', 150, 150, 5.4, 9), S('ISHB 200', 200, 200, 6.1, 9), S('ISHB 225', 225, 225, 6.5, 9.1), S('ISHB 250', 250, 250, 6.9, 9.7), S('ISHB 300', 300, 250, 7.6, 10.6), S('ISHB 350', 350, 250, 8.3, 11.6), S('ISHB 400', 400, 250, 9.1, 12.7), S('ISHB 450', 450, 250, 9.8, 13.7),
      S('WPB 360×300×142', 360, 300, 12.5, 22.5), S('WPB 400×300×155', 400, 300, 13.5, 24), S('WPB 450×300×171', 450, 300, 14, 26), S('WPB 500×300×187', 500, 300, 14.5, 28), S('WPB 600×300×212', 600, 300, 15.5, 30)],
  },
  ACI: {
    beams: [S('W8×18', 207, 133, 5.8, 8.4), S('W10×22', 259, 146, 6.1, 9.1), S('W12×26', 310, 165, 5.8, 9.7), S('W14×30', 351, 171, 6.9, 9.8), S('W16×36', 403, 177, 7.5, 10.9), S('W18×50', 457, 190, 9, 14.5), S('W21×62', 533, 209, 10.2, 15.6), S('W24×76', 607, 228, 11.2, 17.3)],
    columns: [S('W6×20', 157, 153, 6.6, 9.3), S('W8×31', 203, 203, 7.2, 11), S('W8×40', 210, 205, 9.1, 14.2), S('W10×49', 253, 254, 8.6, 14.2), S('W12×65', 308, 305, 9.9, 15.4), S('W14×90', 356, 369, 11.2, 18), S('W14×132', 373, 374, 16.4, 26.2), S('W14×176', 387, 398, 21.1, 33.3)],
  },
  EC: {
    beams: [S('IPE 160', 160, 82, 5, 7.4), S('IPE 200', 200, 100, 5.6, 8.5), S('IPE 240', 240, 120, 6.2, 9.8), S('IPE 300', 300, 150, 7.1, 10.7), S('IPE 360', 360, 170, 8, 12.7), S('IPE 400', 400, 180, 8.6, 13.5), S('IPE 450', 450, 190, 9.4, 14.6), S('IPE 500', 500, 200, 10.2, 16), S('IPE 600', 600, 220, 12, 19)],
    columns: [S('HEA 160', 152, 160, 6, 9), S('HEA 200', 190, 200, 6.5, 10), S('HEB 200', 200, 200, 9, 15), S('HEB 240', 240, 240, 10, 17), S('HEB 280', 280, 280, 10.5, 18), S('HEB 300', 300, 300, 11, 19), S('HEB 340', 340, 300, 12, 21.5), S('HEB 400', 400, 300, 13.5, 24), S('HEB 500', 500, 300, 14.5, 28)],
  },
};

/** The listed section nearest to a size, or one made of plates when none is close. */
export function steelSection(code: CodeSet, kind: 'beams' | 'columns', width: number, depth: number): SteelSection {
  const all = [...STEEL_SECTIONS[code][kind], ...STEEL_SECTIONS[code][kind === 'beams' ? 'columns' : 'beams'], ...Object.values(STEEL_SECTIONS).flatMap((s) => [...s.beams, ...s.columns])];
  const hit = all.find((s) => Math.abs(s.depth - depth) < 0.004 && Math.abs(s.width - width) < 0.004);
  if (hit) return hit;
  const flange = Math.max(0.008, width * 0.065);
  return { name: `Built-up ${Math.round(depth * 1000)} × ${Math.round(width * 1000)}`, depth, width, flange, web: Math.max(0.006, flange * 0.7) };
}

export interface SectionValues {
  A: number;
  /** About the level axis, along the strong way. */
  I: number;
  /** The weak way. */
  Iw: number;
  J: number;
  /** Plastic section moduli. */
  Z: number;
  Zw: number;
}

export function steelValues(s: SteelSection): SectionValues {
  const { depth: D, width: B, web: w, flange: f } = s;
  const h = D - 2 * f;
  return {
    A: 2 * B * f + h * w,
    I: (B * D ** 3 - (B - w) * h ** 3) / 12,
    Iw: (2 * f * B ** 3 + h * w ** 3) / 12,
    J: (2 * B * f ** 3 + h * w ** 3) / 3,
    Z: B * f * (D - f) + (w * h * h) / 4,
    Zw: (f * B * B) / 2 + (h * w * w) / 4,
  };
}

/** Resistance of a rectangle to twisting. */
export function twist(b: number, h: number): number {
  const s = Math.min(b, h);
  const l = Math.max(b, h);
  return l * s ** 3 * (1 / 3 - 0.21 * (s / l) * (1 - (s / l) ** 4 / 12));
}

/** Thickness of concrete over the ties, m. */
export const COVER = { beam: 0.025, column: 0.04, slab: 0.02, footing: 0.05 };

/** Level at which the feet of the columns are held, below the ground. */
export const footTop = (s: StructureSettings, footing?: { founding: number; depth: number }): number => -(footing ? footing.founding - footing.depth : Math.max(0.3, s.foundingDepth - 0.4));
