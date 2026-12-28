import type { Box2 } from '@/geometry/polygon';
import type { Pen, Prim } from '../prims';
import { clipText, textWidth, wrapText } from '../textwidth';

/* Long tables that run over several columns and sheets. A block of rows shares its first cell, such as all bars of one kind of beam. */

export type Cell = string | ((box: Box2) => Prim[]);

export interface TableColumn {
  /** May have two lines. */
  title: string;
  align?: 'left' | 'right' | 'center';
  /** Share of the free width. */
  grow?: number;
  /** Fixed width as a multiple of the text size, for cells that are drawn or that wrap. */
  width?: number;
}

/** A heading over the blocks that follow, or rows that share the first cell. */
export type TableItem = { head: string; right?: string } | { first: string; under?: string; rows: Cell[][] };

export interface LongTable {
  columns: TableColumn[];
  items: TableItem[];
  /** Cap height of the text and height of a row, mm. */
  size: number;
  row: number;
}

const INK: Pen = { layer: 'table', weight: 0.2 };
const isHead = (i: TableItem): i is { head: string; right?: string } => 'head' in i;

/** Widths of all columns for a total width, the same on every sheet. */
function widths(t: LongTable, width: number): number[] {
  const pad = t.size * 0.75;
  const need = t.columns.map((c, i) => {
    if (c.width) return c.width * t.size;
    const title = Math.max(...c.title.split('\n').map((l) => textWidth(l, t.size, true)));
    const cells = t.items.flatMap((q) => (isHead(q) ? [] : i ? q.rows.map((r) => { const v = r[i - 1]; return typeof v === 'string' ? textWidth(v, t.size) : 0; }) : [textWidth(q.first, t.size, true)]));
    return cells.reduce((a, b) => Math.max(a, b), title) + pad * 2;
  });
  const sum = need.reduce((a, b) => a + b, 0);
  const grow = t.columns.reduce((a, c) => a + (c.grow ?? 0), 0);
  if (sum <= width) return need.map((w, i) => w + (grow ? ((t.columns[i]!.grow ?? 0) / grow) * (width - sum) : (width - sum) / need.length));
  // Too wide: what can grow gives way first, then everything a little.
  const loose = need.reduce((a, w, i) => a + (t.columns[i]!.grow ? w : 0), 0);
  const less = Math.min(sum - width, loose * 0.5);
  const cut = need.map((w, i) => (t.columns[i]!.grow ? w - (less * w) / loose : w));
  const over = cut.reduce((a, b) => a + b, 0) / width;
  return cut.map((w) => w / over);
}

/** Rows a block takes: as many as it has, or as its first cell needs. */
const linesOf = (t: LongTable, item: TableItem, first: number): number => (isHead(item) ? 1 : Math.max(item.rows.length, firstLines(t, item, first).length));

function firstLines(t: LongTable, item: Exclude<TableItem, { head: string }>, width: number): { text: string; bold: boolean }[] {
  const inner = width - t.size * 1.5;
  return [...wrapText(item.first, t.size, inner, true).map((text) => ({ text, bold: true })), ...(item.under ? wrapText(item.under, t.size * 0.9, inner).map((text) => ({ text, bold: false })) : [])];
}

const headRows = (t: LongTable): number => Math.max(...t.columns.map((c) => c.title.split('\n').length));

/** Splits a table into parts that fit a height. A heading never ends a part, and is repeated where its blocks go on. */
export function breakTable(t: LongTable, width: number, height: number, firstHeight = height): TableItem[][] {
  const w = widths(t, width)[0]!;
  const parts: TableItem[][] = [];
  let part: TableItem[] = [];
  let head: { head: string; right?: string } | null = null;
  const room = (): number => Math.floor(((parts.length ? height : firstHeight) + 1e-6) / t.row) - headRows(t);
  let used = 0;
  for (const [i, item] of t.items.entries()) {
    const n = linesOf(t, item, w);
    const next = t.items[i + 1];
    const need = isHead(item) && next ? n + linesOf(t, next, w) : n;
    if (part.length && used + need > room()) {
      parts.push(part);
      part = [];
      used = 0;
      if (!isHead(item) && head) {
        part.push({ ...head, head: `${head.head}, continued` });
        used = 1;
      }
    }
    if (isHead(item)) head = item;
    part.push(item);
    used += n;
  }
  if (part.length) parts.push(part);
  return parts;
}

/** Draws one part of a table, hanging down from its upper left corner. */
export function drawTable(t: LongTable, items: readonly TableItem[], x0: number, y0: number, width: number): { prims: Prim[]; height: number } {
  const w = widths(t, width);
  const { size, row } = t;
  const pad = size * 0.75;
  const xs = w.reduce<number[]>((a, q) => [...a, a[a.length - 1]! + q], [x0]);
  const prims: Prim[] = [];
  const rule = (y: number, weight: number, color?: Pen['color'], from = x0): void => { prims.push({ k: 'line', a: { x: from, y }, b: { x: x0 + width, y }, pen: { layer: 'table', weight, color } }); };
  const cell = (i: number, y: number, v: string, bold = false, s = size, pen: Pen = { ...INK, weight: bold ? 0.2 : 0.15 }): void => {
    if (!v) return;
    const { align = 'left' } = t.columns[i]!;
    const x = align === 'right' ? xs[i + 1]! - pad : align === 'center' ? (xs[i]! + xs[i + 1]!) / 2 : xs[i]! + pad;
    prims.push({ k: 'text', at: { x, y }, text: clipText(v, s, w[i]! - pad * 1.3, bold), size: s, bold, align, base: 'middle', pen });
  };
  let y = y0;
  rule(y, 0.35);
  const heads = headRows(t);
  t.columns.forEach((c, i) => {
    const lines = c.title.split('\n');
    lines.forEach((l, j) => cell(i, y - row * (heads / 2 + (j - (lines.length - 1) / 2) * 0.86), l, true));
  });
  y -= row * heads;
  rule(y, 0.25);
  for (const item of items) {
    if (isHead(item)) {
      prims.push({ k: 'path', closed: true, pts: [{ x: x0, y }, { x: x0 + width, y }, { x: x0 + width, y: y - row }, { x: x0, y: y - row }], fill: { color: 'faint', opacity: 0.18 } });
      prims.push({ k: 'text', at: { x: x0 + pad, y: y - row / 2 }, text: clipText(item.head, size, width - pad * 2, true), size, bold: true, base: 'middle', pen: INK });
      if (item.right) prims.push({ k: 'text', at: { x: x0 + width - pad, y: y - row / 2 }, text: item.right, size, bold: true, align: 'right', base: 'middle', pen: INK });
      y -= row;
      rule(y, 0.13, 'faint');
      continue;
    }
    const n = linesOf(t, item, w[0]!);
    const first = firstLines(t, item, w[0]!);
    const lead = Math.min(row, (row * n) / first.length);
    first.forEach((l, j) => prims.push({ k: 'text', at: { x: x0 + pad, y: y - row / 2 - j * lead * 0.94 }, text: l.text, size: l.bold ? size : size * 0.9, bold: l.bold, base: 'middle', pen: l.bold ? INK : { ...INK, weight: 0.15, color: 'soft' } }));
    item.rows.forEach((r, j) => {
      const top = y - j * row;
      r.forEach((v, i) => {
        if (typeof v === 'string') cell(i + 1, top - row / 2, v);
        else prims.push(...v({ minX: xs[i + 1]!, maxX: xs[i + 2]!, minY: top - row, maxY: top }));
      });
      if (j < item.rows.length - 1) rule(top - row, 0.09, 'faint', xs[1]!);
    });
    y -= n * row;
    rule(y, 0.13, item.rows.length > 1 ? 'soft' : 'faint');
  }
  rule(y, 0.25);
  return { prims, height: y0 - y };
}
