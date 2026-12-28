import type { HatchKind } from './prims';

const seed = (i: number): number => ((Math.sin(i * 127.1 + 11.7) * 43758.5453) % 1 + 1) % 1;

/** Lines of one repeat of a hatch, in a unit square, and how many spacings the square covers. */
export function hatchLines(kind: HatchKind): { size: number; lines: number[][] } | null {
  switch (kind) {
    case 'diagonal': return { size: 1, lines: [[0, 1, 1, 0], [-0.1, 0.1, 0.1, -0.1], [0.9, 1.1, 1.1, 0.9]] };
    case 'cross': return { size: 1, lines: [[0, 1, 1, 0], [0, 0, 1, 1]] };
    case 'tile': return { size: 2, lines: [[0, 0, 1, 0], [0, 0, 0, 1]] };
    case 'brick': return { size: 2, lines: [[0, 0, 1, 0], [0, 0.5, 1, 0.5], [0.25, 0, 0.25, 0.5], [0.75, 0.5, 0.75, 1]] };
    case 'timber': return { size: 2, lines: [[0, 0.02, 1, 0.02], [0, 0.35, 1, 0.35], [0, 0.68, 1, 0.68]] };
    case 'insulation': return { size: 1, lines: [Array.from({ length: 25 }, (_, i) => [i / 24, 0.5 + 0.45 * Math.sin((i / 24) * Math.PI * 2)]).flat()] };
    case 'concrete': return { size: 3, lines: [...Array.from({ length: 9 }, (_, i) => [seed(i), seed(i + 40), seed(i) + 0.012, seed(i + 40)]), [0.2, 0.3, 0.32, 0.22, 0.34, 0.36, 0.2, 0.3], [0.68, 0.74, 0.8, 0.7, 0.76, 0.84, 0.68, 0.74]] };
    case 'gravel': return { size: 3, lines: Array.from({ length: 6 }, (_, i) => Array.from({ length: 11 }, (_q, k) => [0.15 + 0.7 * seed(i) + Math.cos((k * Math.PI) / 5) * 0.07, 0.15 + 0.7 * seed(i + 9) + Math.sin((k * Math.PI) / 5) * 0.045]).flat()) };
    case 'grass': return { size: 3, lines: [2, 3, 4].flatMap((i) => { const x = 0.2 + 0.6 * seed(i); const y = 0.25 + 0.6 * seed(i + 18); return [[x, y, x - 0.05, y - 0.09], [x, y, x, y - 0.12], [x, y, x + 0.05, y - 0.09]]; }) };
    case 'earth': return { size: 3, lines: [[0.1, 0.1], [0.55, 0.55]].flatMap(([x, y]) => [0, 0.09, 0.18].map((k) => [x! + k, y! + 0.25, x! + 0.25 + k, y!])) };
    case 'water': return { size: 3, lines: [0.25, 0.75].map((y) => Array.from({ length: 13 }, (_, i) => [i / 12, y + 0.05 * Math.sin((i / 12) * Math.PI * 4)]).flat()) };
    default: return null;
  }
}
