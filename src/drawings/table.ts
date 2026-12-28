import type { Vec2 } from '@/model/types';
import type { Pen, Prim } from './prims';
import { clipText, textWidth } from './textwidth';

export interface Column {
  title: string;
  /** Share of the free width, for columns that may grow. */
  grow?: number;
  align?: 'left' | 'right' | 'center';
}

export interface TableOptions {
  /** Cap height of the text, mm. */
  size?: number;
  /** Height of a row, mm. */
  row?: number;
}

const LINE: Pen = { layer: 'table', weight: 0.13, color: 'faint' };
const INK: Pen = { layer: 'table', weight: 0.2 };

/** Ruled table in paper millimetres, hanging down from its top left corner. A row that starts with `#` is a heading over the rows below it. */
export function table(at: Vec2, width: number, columns: readonly Column[], rows: readonly (readonly string[])[], o: TableOptions = {}): { prims: Prim[]; height: number } {
  const size = o.size ?? 1.8;
  const high = o.row ?? size * 2.6;
  const pad = size * 0.9;
  const need = columns.map((c, i) => Math.max(textWidth(c.title, size, true), ...rows.filter((r) => !r[0]?.startsWith('#')).map((r) => textWidth(r[i] ?? '', size))) + pad * 2);
  const sum = need.reduce((a, b) => a + b, 0);
  const grow = columns.reduce((a, c) => a + (c.grow ?? 0), 0);
  let wide = need;
  if (sum < width) wide = need.map((w, i) => w + (grow ? ((columns[i]!.grow ?? 0) / grow) * (width - sum) : (width - sum) / columns.length));
  else if (sum > width) {
    // Long texts give way first.
    const fixed = columns.map((c) => !c.grow);
    const keep = need.reduce((a, w, i) => a + (fixed[i] ? w : 0), 0);
    const rest = Math.max(width * 0.2, width - keep);
    const loose = sum - keep || 1;
    wide = need.map((w, i) => (fixed[i] ? w : (w / loose) * rest));
    const over = wide.reduce((a, b) => a + b, 0) / width;
    if (over > 1) wide = wide.map((w) => w / over);
  }
  const prims: Prim[] = [];
  const cell = (text: string, x: number, w: number, y: number, align: Column['align'], bold: boolean, pen: Pen): void => {
    if (!text) return;
    const ax = align === 'right' ? x + w - pad : align === 'center' ? x + w / 2 : x + pad;
    prims.push({ k: 'text', at: { x: ax, y: y - high / 2 }, text: clipText(text, size, w - pad * 1.4, bold), size, align: align ?? 'left', base: 'middle', bold, pen });
  };
  let y = at.y;
  prims.push({ k: 'line', a: { x: at.x, y }, b: { x: at.x + width, y }, pen: { ...INK, weight: 0.35 } });
  let x = at.x;
  columns.forEach((c, i) => {
    cell(c.title, x, wide[i]!, y, c.align, true, INK);
    x += wide[i]!;
  });
  y -= high;
  prims.push({ k: 'line', a: { x: at.x, y }, b: { x: at.x + width, y }, pen: { ...INK, weight: 0.25 } });
  for (const r of rows) {
    if (r[0]?.startsWith('#')) {
      prims.push({ k: 'path', closed: true, pts: [{ x: at.x, y }, { x: at.x + width, y }, { x: at.x + width, y: y - high }, { x: at.x, y: y - high }], fill: { color: 'faint', opacity: 0.18 } });
      prims.push({ k: 'text', at: { x: at.x + pad, y: y - high / 2 }, text: r[0].slice(1), size, bold: true, base: 'middle', pen: INK });
      columns.forEach((c, i) => { if (i && r[i]) cell(r[i]!, at.x + wide.slice(0, i).reduce((a, b) => a + b, 0), wide[i]!, y, c.align, true, INK); });
    } else {
      x = at.x;
      columns.forEach((c, i) => {
        cell(r[i] ?? '', x, wide[i]!, y, c.align, false, { ...INK, weight: 0.15 });
        x += wide[i]!;
      });
    }
    y -= high;
    prims.push({ k: 'line', a: { x: at.x, y }, b: { x: at.x + width, y }, pen: LINE });
  }
  prims.push({ k: 'line', a: { x: at.x, y }, b: { x: at.x + width, y }, pen: { ...INK, weight: 0.25 } });
  return { prims, height: at.y - y };
}
