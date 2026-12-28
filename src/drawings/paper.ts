import type { Box2 } from '@/geometry/polygon';
import type { Project, SheetSettings, Vec2 } from '@/model/types';
import type { Pen, Prim } from './prims';
import { textWidth } from './textwidth';

/* What all sheets are made with: paper sizes, scales, and how views are laid out side by side. */

/** Paper sizes in millimetres, lying on their long side. */
export const PAPER: Record<SheetSettings['size'], { w: number; h: number; label: string }> = {
  A4: { w: 297, h: 210, label: 'A4' }, A3: { w: 420, h: 297, label: 'A3' }, A2: { w: 594, h: 420, label: 'A2' }, A1: { w: 841, h: 594, label: 'A1' }, A0: { w: 1189, h: 841, label: 'A0' },
  'ARCH-B': { w: 457.2, h: 304.8, label: 'Arch B, 18 × 12 in' }, 'ARCH-C': { w: 609.6, h: 457.2, label: 'Arch C, 24 × 18 in' }, 'ARCH-D': { w: 914.4, h: 609.6, label: 'Arch D, 36 × 24 in' },
};

/** Drawings that share a scale and lie somewhere on the sheet. */
export interface Placed {
  prims: Prim[];
  /** Model metres per paper millimetre; 1 for things drawn in millimetres. */
  mm: number;
  /** Where the drawing's own zero lies on the paper, mm from the bottom left. */
  at: Vec2;
}

/** What a sheet shows inside its frame. */
export interface Body {
  views?: View[];
  /** Free drawing in paper millimetres, given the area left of the title strip. */
  free?: (area: Box2) => { parts: Placed[]; scale?: string };
  /** Texts for the strip on the right. */
  keys?: () => Key[];
  north?: boolean;
  /** Takes the place of the usual lines about sizes and heights. */
  notes?: string[];
  /** How many views may stand side by side. */
  columns?: number;
}

export interface Key {
  title: string;
  lines: {
    tag?: string;
    /** A small drawing in place of a tag, in millimetres around its middle, at most 9 wide and 4 high. */
    symbol?: Prim[];
    text: string;
  }[];
}

export interface View {
  title: string;
  note?: string;
  /** Size on paper including heights and dimensions, mm, before anything is drawn. */
  guess: (mm: number) => [w: number, h: number];
  draw: (mm: number) => { prims: Prim[]; box: Box2 };
}

const METRIC = [5, 10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500, 750, 1000];
const IMPERIAL = [6, 12, 16, 24, 32, 48, 64, 96, 128, 192, 240, 360, 480, 720, 960];
const INCH: Record<number, string> = { 6: '2″ = 1′-0″', 12: '1″ = 1′-0″', 16: '¾″ = 1′-0″', 24: '½″ = 1′-0″', 32: '⅜″ = 1′-0″', 48: '¼″ = 1′-0″', 64: '3/16″ = 1′-0″', 96: '⅛″ = 1′-0″', 128: '3/32″ = 1′-0″', 192: '1/16″ = 1′-0″', 240: '1″ = 20′', 360: '1″ = 30′', 480: '1″ = 40′', 720: '1″ = 60′', 960: '1″ = 80′' };

export const scalesOf = (p: Project): readonly number[] => (p.settings.units === 'imperial' ? IMPERIAL : METRIC);
export const scaleText = (n: number, p: Project): string => (p.settings.units === 'imperial' ? (INCH[n] ?? `1:${n}`) : `1:${n}`);

export const INK: Pen = { layer: 'sheet', weight: 0.2 };
export const line = (x0: number, y0: number, x1: number, y1: number, weight = 0.2, color?: Pen['color']): Prim => ({ k: 'line', a: { x: x0, y: y0 }, b: { x: x1, y: y1 }, pen: { layer: 'sheet', weight, color } });
export const text = (x: number, y: number, t: string, size: number, o: Partial<Extract<Prim, { k: 'text' }>> = {}): Prim => ({ k: 'text', at: { x, y }, text: t, size, pen: INK, base: 'bottom', ...o });

/** Bigger paper is read from further away. */
export const grade = (s: SheetSettings['size']): { k: number; strip: number; edge: number } => {
  const { w } = PAPER[s];
  return w < 350 ? { k: 0.82, strip: 48, edge: 7 } : w < 500 ? { k: 1, strip: 62, edge: 10 } : w < 700 ? { k: 1.12, strip: 74, edge: 12 } : w < 1000 ? { k: 1.3, strip: 92, edge: 15 } : { k: 1.55, strip: 116, edge: 20 };
};

/** Height kept free under a view for its title, mm. */
export const TITLE_HIGH = 13;

/** Cuts a text short with an ellipsis so that it fits a width. */
export const shrink = (s: string, size: number, width: number): string => {
  let q = s;
  while (q.length > 2 && textWidth(q, size) > width) q = `${q.slice(0, -2).trimEnd()}…`;
  return q;
};

/** Area for drawings, left of the title strip, mm. */
export function drawArea(size: SheetSettings['size']): Box2 {
  const { w, h } = PAPER[size];
  const { strip, edge } = grade(size);
  return { minX: edge + 4, minY: edge + 4, maxX: w - edge - strip - 4, maxY: h - edge - 4 };
}

/** Puts views on as few sheets as possible without making them too small. */
export function split<T extends View>(views: readonly T[], area: Box2, scales: readonly number[], per: number): T[][] {
  const best = (list: readonly T[]): number => scales.find((n) => fit(list.map((v) => v.guess(n / 1000)), area, 4)) ?? Infinity;
  if (!views.length) return [];
  const all = best(views);
  const parts: T[][] = [];
  for (let i = 0; i < views.length; i += per) parts.push(views.slice(i, i + per) as T[]);
  const apart = Math.max(...parts.map(best));
  return all <= 100 || all <= apart ? [views as T[]] : parts;
}

export interface Grid {
  cols: number[];
  rows: number[];
}

const GAP = 8;

/** Finds rows and columns in which boxes of these sizes fit the area. */
export function fit(sizes: readonly [number, number][], area: Box2, most: number): Grid | null {
  let best: Grid | null = null;
  let waste = Infinity;
  for (let n = 1; n <= Math.min(most, sizes.length); n++) {
    const cols = Array.from({ length: n }, (_, c) => Math.max(...sizes.filter((_s, i) => i % n === c).map((s) => s[0])));
    const rows = Array.from({ length: Math.ceil(sizes.length / n) }, (_, r) => Math.max(...sizes.filter((_s, i) => Math.floor(i / n) === r).map((s) => s[1])) + TITLE_HIGH);
    const w = cols.reduce((a, b) => a + b, 0) + GAP * (cols.length - 1);
    const h = rows.reduce((a, b) => a + b, 0) + GAP * 0.5 * (rows.length - 1);
    const [W, H] = [area.maxX - area.minX, area.maxY - area.minY];
    if (w > W || h > H) continue;
    const left = Math.abs(w / W - h / H);
    if (left < waste) [waste, best] = [left, { cols, rows }];
  }
  return best;
}

/** Number, name, scale and measuring bar under a view. */
export function viewTitle(n: number, v: View, scale: string, ratio: number, p: Project, t: number, room = Infinity): Prim[] {
  const r = 3.2 * t;
  const name = textWidth(v.title, 2.4 * t, true);
  const sub = [scale, v.note].filter(Boolean).join('  ·  ');
  const wide = Math.min(room - 3, Math.max(name, textWidth(sub, 1.7 * t)) + r * 2 + 6);
  const out: Prim[] = [
    { k: 'arc', c: { x: r, y: r + 0.6 }, r, from: 0, to: Math.PI * 2, pen: { ...INK, weight: 0.35 } },
    text(r, r + 0.6, String(n), 2.4 * t, { align: 'center', base: 'middle', bold: true }),
    text(r * 2 + 2, r + 1.4, v.title, 2.4 * t, { bold: true }),
    line(r * 2, r + 0.6, wide, r + 0.6, 0.35),
    text(r * 2 + 2, r - 0.6, sub, 1.7 * t, { base: 'top', pen: { ...INK, color: 'soft' } }),
  ];
  // Bar to measure from, in case the sheet is printed at another size.
  const unit = p.settings.units === 'imperial' ? 0.3048 : 1;
  const step = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((s) => (s * unit * 1000) / ratio > 9) ?? 50;
  const s = (step * unit * 1000) / ratio;
  const x = wide + 8;
  if (x + 4 * s + 4 > room) return out;
  for (let i = 0; i < 4; i++) out.push({ k: 'path', closed: true, pts: [{ x: x + i * s, y: r }, { x: x + (i + 1) * s, y: r }, { x: x + (i + 1) * s, y: r + 1.2 }, { x: x + i * s, y: r + 1.2 }], pen: { ...INK, weight: 0.13 }, fill: { color: i % 2 ? 'paper' : 'ink' } });
  for (let i = 0; i <= 4; i += 2) out.push(text(x + i * s, r + 1.9, `${Number((i * step).toFixed(1))}${i === 4 ? (p.settings.units === 'imperial' ? ' ft' : ' m') : ''}`, 1.4 * t, { align: 'center', pen: { ...INK, color: 'soft' } }));
  return out;
}

