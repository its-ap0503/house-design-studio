import type { Box2 } from '@/geometry/polygon';
import type { Beam, UnitSystem, Vec2 } from '@/model/types';
import { formatLength, formatSmall } from '@/model/units';
import type { BeamDesign } from '@/structure/beams';
import type { ColumnDesign } from '@/structure/columns';
import { columnSpots } from '@/structure/concrete';
import { edgeDepth } from '@/structure/footings';
import { COVER } from '@/structure/materials';
import { floorOf } from '@/structure/model';
import { type BarShape, type MemberBars, groupWeight } from '@/structure/rebar';
import { type Body, INK, type Key, type Placed, line, text } from '../paper';
import { type Pen, type Prim, roundedRect } from '../prims';
import { textWidth } from '../textwidth';
import { type StructureFacts, alike, barKey, byMark, floorTitle, joinMarks, meshShort, readingWay, setShort } from './facts';
import type { PlanLook } from './plans';
import { type Cell, type LongTable, type TableItem, breakTable, drawTable } from './schedule-table';

/* Lists of all members with their sizes and bars, and the list from which the bars are cut and bent. */

const REBAR = (look: PlanLook, weight = 0.3): Pen => ({ layer: 'rebar', weight, color: look.colour ? 'accent' : 'ink' });
const CONCRETE = (look: PlanLook, layer: string): Pick<Extract<Prim, { k: 'path' }>, 'pen' | 'fill'> => ({ pen: { layer, weight: 0.35 }, fill: { color: look.colour ? '#ebe8e2' : 'paper' } });
const dot = (c: Vec2, dia: number, mm: number, look: PlanLook): Prim => ({ k: 'arc', c, r: Math.max(dia / 2000, 0.5 * mm), from: 0, to: Math.PI * 2, pen: REBAR(look, 0.1), fill: { color: look.colour ? 'accent' : 'ink' } });
const heading = (a: Box2, t: number, title: string): Prim => text(a.minX + 3, a.maxY - 3 * t, title, 3 * t, { bold: true, base: 'top' });

/** Cross section of a column, its middle at zero. */
export function columnSection(d: ColumnDesign, mm: number, look: PlanLook): Prim[] {
  const [w, h] = [d.width, d.shape === 'round' ? d.width : d.depth];
  if (d.section) {
    const [g, s] = [Math.max(0.01, h * 0.06), Math.max(0.006, w * 0.035)];
    const I = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, -h / 2 + g], [s, -h / 2 + g], [s, h / 2 - g], [w / 2, h / 2 - g], [w / 2, h / 2], [-w / 2, h / 2], [-w / 2, h / 2 - g], [-s, h / 2 - g], [-s, -h / 2 + g], [-w / 2, -h / 2 + g]].map(([x, y]) => ({ x: x!, y: y! }));
    return [{ k: 'path', closed: true, pts: I, pen: { layer: 'column', weight: 0.25 }, fill: { color: 'poche' } }];
  }
  const c = COVER.column;
  const tie = d.ties.dia / 1000;
  const [tw, th] = [w / 2 - c - tie / 2, h / 2 - c - tie / 2];
  const spots = columnSpots(d.shape === 'round' ? 'round' : 'rect', d.width, d.depth, d.bars, c + tie + d.bars.dia / 2000);
  const out: Prim[] = [];
  if (d.shape === 'round') out.push({ k: 'arc', c: { x: 0, y: 0 }, r: w / 2, from: 0, to: Math.PI * 2, ...CONCRETE(look, 'column'), pen: { layer: 'column', weight: 0.35 } }, { k: 'arc', c: { x: 0, y: 0 }, r: tw, from: 0, to: Math.PI * 2, pen: REBAR(look) });
  else {
    out.push({ k: 'path', closed: true, pts: roundedRect(0, 0, w, h, 0), ...CONCRETE(look, 'column') }, { k: 'path', closed: true, pts: roundedRect(0, 0, tw * 2, th * 2, 0.02), pen: REBAR(look) });
    spots.forEach((s, i) => { if (i % 2 === 0 && i > 0 && i < d.bars.across * 2 - 2) out.push({ k: 'line', a: { x: s.x, y: -th }, b: { x: s.x, y: th }, pen: REBAR(look, 0.2) }); });
    spots.slice(d.bars.across * 2).forEach((s, i) => { if (i % 2 === 0) out.push({ k: 'line', a: { x: -tw, y: s.y }, b: { x: tw, y: s.y }, pen: REBAR(look, 0.2) }); });
  }
  return [...out, ...spots.map((s) => dot(s, d.bars.dia, mm, look))];
}

/** Cross section of a beam, its middle at zero: over a support, or half way between them. */
export function beamSection(d: BeamDesign, where: 'start' | 'end' | 'middle', mm: number, look: PlanLook): Prim[] {
  const [w, h] = [d.width, d.depth];
  const c = COVER.beam;
  const tie = d.ties.dia / 1000;
  const inset = c + tie;
  const out: Prim[] = [{ k: 'path', closed: true, pts: roundedRect(0, 0, w, h, 0), ...CONCRETE(look, 'beam') }, { k: 'path', closed: true, pts: roundedRect(0, 0, w - 2 * c - tie, h - 2 * c - tie, 0.02), pen: REBAR(look) }];
  if (d.ties.legs > 2) out.push({ k: 'path', closed: true, pts: roundedRect(0, 0, w * 0.4, h - 2 * c - tie, 0.02), pen: REBAR(look, 0.2) });
  const per = (dia: number): number => Math.max(2, Math.floor((w - 2 * inset + Math.max(0.025, dia / 1000)) / (dia / 1000 + Math.max(0.025, dia / 1000))));
  /** Bars next to each other, with those that find no room in a second row. */
  const layer = (all: number[], side: 1 | -1): void => {
    const big = Math.max(...all);
    const n = Math.min(all.length, per(big));
    all.forEach((dia, i) => {
      const second = i >= n;
      const k = second ? all.length - n : n;
      const j = second ? i - n : i;
      const half = w / 2 - inset - big / 2000;
      const x = k < 2 ? 0 : -half + (2 * half * j) / (k - 1);
      out.push(dot({ x, y: side * (h / 2 - inset - dia / 2000 - (second ? big / 1000 + 0.025 : 0)) }, dia, mm, look));
    });
  };
  const more = where === 'start' ? d.start : where === 'end' ? d.end : null;
  const run = Array.from({ length: d.top.count }, () => d.top.dia);
  layer(more ? [run[0]!, ...Array.from({ length: more.count }, () => more.dia), ...run.slice(1)] : run, 1);
  layer(Array.from({ length: d.bottom.count }, () => d.bottom.dia), -1);
  if (d.side) for (let i = 0; i < d.side.count / 2; i++) for (const s of [-1, 1]) out.push(dot({ x: s * (w / 2 - inset - 0.005), y: h / 2 - (h * (i + 1)) / (d.side.count / 2 + 1) }, d.side.dia, mm, look));
  return out;
}

const crossText = (w: number, d: number, units: UnitSystem): string => `${formatSmall(w, units, { bare: true })} × ${formatSmall(d, units, { bare: true })}`;
export const columnSize = (d: ColumnDesign, units: UnitSystem): string => d.section ?? (d.shape === 'round' ? `Round, ${formatSmall(d.width, units)}` : crossText(d.width, d.depth, units));

// ---------- columns ----------

interface ColumnCard {
  marks: string;
  /** One design per storey, null where the column is missing. */
  storeys: (ColumnDesign | null)[];
}

function columnCards(f: StructureFacts): ColumnCard[] {
  const rows = f.marks.stacks.map((s) => ({ mark: s.mark, storeys: f.ctx.levels.map((l) => { const c = s.columns.find((q) => q.levelId === l.id); return (c && f.design.column.get(c.id)) ?? null; }) }));
  return alike(rows, (r) => r.storeys.map((d) => d && [d.section, d.shape, d.width, d.depth, d.bars, d.ties])).map((g) => ({ marks: joinMarks(g.map((r) => r.mark)), storeys: g[0]!.storeys }));
}

/** Sheets with a cross section of every kind of column on every storey. */
export function columnSheets(f: StructureFacts, area: Box2, look: PlanLook): (() => Body)[] {
  const { t, units } = look;
  const cards = columnCards(f);
  if (!cards.length) return [];
  const all = cards.flatMap((c) => c.storeys).filter((d): d is ColumnDesign => d !== null);
  const [w, h] = [Math.max(...all.map((d) => d.width)), Math.max(...all.map((d) => (d.shape === 'round' ? d.width : d.depth)))];
  const n = [20, 25, 50].find((q) => (h * 1000) / q <= 27 * t && (w * 1000) / q <= 36 * t) ?? 50;
  const mm = (units === 'imperial' ? { 20: 24, 25: 24, 50: 48 }[n]! : n) / 1000;
  const [sw, sh] = [w / mm, h / mm];
  const side = 9 * t;
  const cell = { w: Math.max(sw + 6, 33 * t), h: sh + 17.5 * t };
  const name = 7 * t;
  const W = area.maxX - area.minX - 6;
  const H = area.maxY - area.minY - 12 * t;
  const storeys = f.ctx.levels.length;
  const band = name + storeys * cell.h;
  const per = Math.max(1, Math.floor((W - side) / cell.w));
  const bands = Math.max(1, Math.floor((H + 5 * t) / (band + 5 * t)));
  // Tall houses on small paper: the cards shrink until one band fits.
  const squeeze = Math.min(1, H / band);
  const pages: ColumnCard[][] = [];
  for (let i = 0; i < cards.length; i += per * bands) pages.push(cards.slice(i, i + per * bands));
  return pages.map((page) => () => ({
    keys: () => [columnKey(f, look)],
    free: (a) => {
      const prims: Prim[] = [heading(a, t, 'Columns')];
      const parts: Placed[] = [];
      const wide = Math.min((W - side) / Math.min(per, Math.max(page.length, Math.ceil(per * 0.6))), cell.w * 1.5);
      for (let b = 0; b * per < page.length; b++) {
        const row = page.slice(b * per, (b + 1) * per);
        const top = a.maxY - 11 * t - b * (band + 5 * t);
        const x0 = a.minX + 3;
        const x1 = x0 + side + row.length * wide;
        const low = top - name - storeys * cell.h * squeeze;
        const rule = (xa: number, ya: number, xb: number, yb: number, weight: number, color?: Pen['color']): void => { prims.push({ ...line(xa, ya, xb, yb, weight, color), pen: { layer: 'table', weight, color } } as Prim); };
        for (let i = 0; i <= storeys; i++) rule(x0, top - name - i * cell.h * squeeze, x1, top - name - i * cell.h * squeeze, i === 0 || i === storeys ? 0.3 : 0.13, i === 0 || i === storeys ? undefined : 'soft');
        rule(x0, top, x1, top, 0.35);
        for (let i = 0; i <= row.length; i++) rule(x0 + side + i * wide, top, x0 + side + i * wide, low, 0.13, 'soft');
        rule(x0, top, x0, low, 0.13, 'soft');
        f.ctx.levels.forEach((l, i) => prims.push(text(x0 + side / 2, top - name - (storeys - i - 0.5) * cell.h * squeeze, l.name, Math.min(1.9 * t, (cell.h * squeeze * 0.9) / textWidth(l.name, 1, true)), { bold: true, align: 'center', base: 'middle', angle: Math.PI / 2 })));
        row.forEach((c, j) => {
          const cx = x0 + side + (j + 0.5) * wide;
          prims.push(text(cx, top - name / 2, c.marks, Math.min(2.1 * t, ((wide - 2) / textWidth(c.marks, 1, true))), { bold: true, align: 'center', base: 'middle' }));
          c.storeys.forEach((d, i) => {
            const y1 = top - name - (storeys - 1 - i) * cell.h * squeeze;
            if (!d) {
              prims.push(text(cx, y1 - (cell.h * squeeze) / 2, 'No column here', 1.5 * t, { align: 'center', base: 'middle', pen: { ...INK, color: 'faint' } }));
              return;
            }
            const words = columnWords(d, units);
            const foot = y1 - cell.h * squeeze + 2 * t;
            const step = 3 * t * Math.max(0.75, squeeze);
            words.forEach((q, k) => prims.push(text(cx, foot + (words.length - 1 - k) * step, q, Math.min((k ? 1.5 : 1.8) * t, (wide - 2) / textWidth(q, 1, !k)), { bold: !k, align: 'center', pen: k ? { ...INK, weight: 0.15 } : INK })));
            const free = y1 - 2 * t - (foot + words.length * step);
            const k = Math.min(1, free / ((d.shape === 'round' ? d.width : d.depth) / mm));
            parts.push({ prims: columnSection(d, mm / k, look), mm: mm / k, at: { x: cx, y: foot + words.length * step + free / 2 } });
          });
        });
      }
      return { parts: [{ prims, mm: 1, at: { x: 0, y: 0 } }, ...parts], scale: squeeze === 1 ? (units === 'imperial' ? (n === 50 ? '¼″ = 1′-0″' : '½″ = 1′-0″') : `1:${n}`) : '' };
    },
  }));
}

function columnWords(d: ColumnDesign, units: UnitSystem): string[] {
  if (d.section) return [d.section, formatLength(d.length, units)];
  return [columnSize(d, units), `${setShort(d.bars)} mm bars`, `${d.shape === 'round' ? 'Rings' : 'Ties'} ${meshShort({ dia: d.ties.dia, spacing: d.ties.ends }, units)} and ${formatSmall(d.ties.middle, units, { bare: true })}`, `Close together over ${formatLength(d.ties.zone, units)}`];
}

const columnKey = (f: StructureFacts, { units }: PlanLook): Key => ({ title: 'How to read it', lines: f.result.columns.every((c) => c.section) ? [
  { text: 'The name stands for a rolled steel section, the number in it for its depth.' }, { text: 'Below it is the length from the foot plate or the floor to the next floor.' }, { text: 'The plans show which way round a column stands.' },
] : [
  { tag: units === 'imperial' ? '9″ × 18″' : '230 × 450', text: 'Width and depth of the column' }, { tag: '8 × 16', text: 'Eight bars, each 16 mm thick' },
  { tag: units === 'imperial' ? '8 @ 4″ and 6″' : '8 @ 100 and 150', text: 'Ties 8 mm thick: the first distance at the foot and the head of the storey, the second one between' },
  { text: 'The plans show which way round a column stands.' }, { text: `Concrete over the ties: ${formatSmall(COVER.column, units)}` },
] });

// ---------- beams ----------

const tieText = (d: BeamDesign, spacing: number, units: UnitSystem): string => `${meshShort({ dia: d.ties.dia, spacing }, units)}${d.ties.legs > 2 ? `, ${d.ties.legs} legs` : ''}`;

function beamTable(f: StructureFacts, look: PlanLook): LongTable {
  const { units, t } = look;
  const items: TableItem[] = [];
  for (let floor = 0; floor <= f.ctx.levels.length; floor++) {
    const list = byMark(f.ctx.byKind.beam.filter((b) => floorOf(f.ctx, b) === floor && f.design.beam.has(b.id)), (b) => f.marks.of[b.id]).map((b) => ({ b, d: f.design.beam.get(b.id)!, on: readingWay(b) }));
    if (!list.length) continue;
    items.push({ head: floor ? `Under the ${floorTitle(f.ctx, floor).toLowerCase()}` : 'Ground beams' });
    for (const g of alike(list, ({ d, on }) => (d.section ? [d.section] : [d.width, d.depth, d.bottom, d.top, on ? d.start : d.end, on ? d.end : d.start, d.side, d.ties]))) {
      const { d, on } = g[0]!;
      const [a, b] = on ? [d.start, d.end] : [d.end, d.start];
      const set = (s: { count: number; dia: number } | null): string => (s ? setShort(s) : '–');
      items.push({
        first: joinMarks(g.map((q) => f.marks.of[q.b.id] ?? '')),
        rows: [d.section ? [d.section, '', '', '', '', '', '', '', ''] : [crossText(d.width, d.depth, units), set(d.bottom), set(d.top), set(a), set(b), set(d.side), tieText(d, d.ties.ends, units), formatLength(d.ties.zone, units, { bare: true }), tieText(d, d.ties.middle, units)]],
      });
    }
  }
  return {
    columns: [{ title: 'Beams', width: 27 }, { title: 'Width × depth' }, { title: 'Bottom,\nall along' }, { title: 'Top,\nall along' }, { title: 'More on top,\nleft or lower end' }, { title: 'More on top,\nright or upper end' }, { title: 'Sides' }, { title: 'Ties near\nboth ends' }, { title: 'Over a\nlength of' }, { title: 'Ties\nbetween' }],
    items, size: 1.6 * t, row: 4.5 * t,
  };
}

export function beamSheets(f: StructureFacts, area: Box2, look: PlanLook): (() => Body)[] {
  const table = beamTable(f, look);
  const W = area.maxX - area.minX - 6;
  const H = area.maxY - area.minY - 13 * look.t;
  return breakTable(table, W, H).map((items) => () => ({
    keys: () => [{ title: 'How to read it', lines: [
      { tag: '3 × 16', text: 'Three bars, each 16 mm thick' }, { tag: look.units === 'imperial' ? '8 @ 4″' : '8 @ 100', text: `Ties 8 mm thick, one every ${look.units === 'imperial' ? '4 inches' : '100 mm'}` },
      ...(f.result.beams.some((b) => b.section) ? [{ text: 'A name with a number stands for a rolled steel section and its depth.' }] : []), { text: 'Left, right, lower and upper as one looks at the plan.' }, { text: 'The bars on top at an end reach 27 % of the clear span into the beam.' }, { text: `Concrete over the ties: ${formatSmall(COVER.beam, look.units)}` }, { text: 'The sheet with the typical details shows how the bars lie.' },
    ] }],
    free: (a) => ({ parts: [{ prims: [heading(a, look.t, 'Beams'), ...drawTable(table, items, a.minX + 3, a.maxY - 11 * look.t, W).prims], mm: 1, at: { x: 0, y: 0 } }] }),
  }));
}

// ---------- slabs and footings ----------

function footingTable(f: StructureFacts, look: PlanLook): LongTable {
  const { units, t } = look;
  const long = (m: number): string => formatLength(m, units, { bare: true });
  const items = alike(byMark(f.result.footings, (d) => f.marks.of[d.id]), (d) => [d.shape, d.width, d.length, d.depth, d.founding, d.bottom, d.top]).map((g): TableItem => {
    const d = g[0]!;
    return { first: joinMarks(g.map((q) => f.marks.of[q.id] ?? '')), rows: [[
      `${long(d.width)} × ${long(d.length)}`, long(d.depth), d.shape === 'pad' ? long(edgeDepth(d.depth)) : long(d.depth), long(d.founding), meshShort(d.bottom[0], units), meshShort(d.bottom[1], units), d.top ? meshShort(d.top, units) : '–',
      `${Math.round(Math.max(...g.map((q) => q.load)))}`, `${Math.round(Math.max(...g.map((q) => q.pressure)))}`,
    ]] };
  });
  return { columns: [{ title: 'Footings', width: 27 }, { title: 'Width × length' }, { title: 'Depth at\nthe column' }, { title: 'Depth at\nthe edge' }, { title: 'Underside\nbelow ground' }, { title: 'Bottom bars\nalong the width' }, { title: 'Bottom bars\nalong the length' }, { title: 'Top bars' }, { title: 'Load,\nkN' }, { title: 'On the soil,\nkN/m²' }], items, size: 1.6 * t, row: 4.5 * t };
}

function slabTable(f: StructureFacts, look: PlanLook): LongTable {
  const { units, t } = look;
  const items: TableItem[] = [];
  for (let floor = 1; floor <= f.ctx.levels.length; floor++) {
    const list = byMark(f.result.slabs.filter((d) => d.floor === floor), (d) => f.marks.of[d.id]);
    if (list.length) items.push({ head: `Slabs of the ${floorTitle(f.ctx, floor).toLowerCase()}` });
    for (const g of alike(list, (d) => [d.type, d.thickness, d.bottom, d.top])) {
      const d = g[0]!;
      const out = d.type === 'cantilever';
      const spans = g.map((q) => q.short);
      const [lo, hi] = [Math.min(...spans), Math.max(...spans)].map((x) => formatLength(x, units, { bare: true }));
      items.push({ first: joinMarks(g.map((q) => f.marks.of[q.id] ?? '')), rows: [[
        formatSmall(d.thickness, units, { bare: true }), out ? 'Sticks out' : d.type === 'one way' ? 'One way' : 'Both ways', lo === hi ? lo! : `${lo} to ${hi}`,
        out ? '–' : meshShort(d.bottom[0], units), out ? '–' : meshShort(d.bottom[1], units), out ? `${meshShort(d.top, units)}, back into the house` : `${meshShort(d.top, units)} over the beams`, out ? meshShort({ dia: d.bottom[1].dia, spacing: Math.max(0.15, d.bottom[1].spacing) }, units) : '–',
      ]] });
    }
  }
  return { columns: [{ title: 'Slabs', width: 27 }, { title: 'Thickness' }, { title: 'Carries' }, { title: 'Short span' }, { title: 'Bottom bars,\nshort way' }, { title: 'Bottom bars,\nlong way' }, { title: 'Top bars' }, { title: 'Spreaders' }], items, size: 1.6 * t, row: 4.5 * t };
}

/** Slabs and footings below each other, on one sheet when they fit. */
export function slabFootingSheets(f: StructureFacts, area: Box2, look: PlanLook): { title: string; make: () => Body }[] {
  const { t, units } = look;
  const W = area.maxX - area.minX - 6;
  const H = area.maxY - area.minY - 2 * t;
  const TITLE = 9 * t;
  const blocks = [{ title: 'Footings', table: footingTable(f, look) }, { title: 'Slabs', table: slabTable(f, look) }].filter((b) => b.table.items.length);
  const pages: { title: string; table: LongTable; items: TableItem[] }[][] = [[]];
  let left = H;
  for (const b of blocks) {
    const high = (n: TableItem[]): number => drawTable(b.table, n, 0, 0, W).height;
    if (left < H && left - TITLE < Math.min(high(b.table.items), H * 0.35)) {
      pages.push([]);
      left = H;
    }
    breakTable(b.table, W, H - TITLE, left - TITLE).forEach((items, i) => {
      if (i) {
        pages.push([]);
        left = H;
      }
      pages[pages.length - 1]!.push({ title: b.title, table: b.table, items });
      left -= TITLE + high(items) + 5 * t;
    });
  }
  const names = pages.map((p) => p.map((b) => b.title).join(' and ').replace(/^(.)(.*) and (.)/, (_m, a: string, b: string, c: string) => `${a}${b} and ${c.toLowerCase()}`));
  return pages.filter((p) => p.length).map((page, i) => ({
    title: names.filter((n) => n === names[i]).length > 1 ? `${names[i]} ${names.slice(0, i + 1).filter((n) => n === names[i]).length}` : names[i]!,
    make: () => ({
      keys: () => [{ title: 'How to read it', lines: [
        { tag: units === 'imperial' ? '10 @ 6″' : '10 @ 150', text: `Bars 10 mm thick, one every ${units === 'imperial' ? '6 inches' : '150 mm'}` }, ...(page.some((b) => b.title === 'Slabs') ? [{ text: `Concrete under the slab bars: ${formatSmall(COVER.slab, units)}` }] : []),
        ...(page.some((b) => b.title === 'Footings') ? [{ text: `Concrete around the footing bars: ${formatSmall(COVER.footing, units)}` }, { text: 'Under every footing lies a layer of lean concrete 75 mm thick that is not counted in its depth.' }] : []),
      ] }],
      free: (a) => {
        const prims: Prim[] = [];
        let y = a.maxY - 3 * t;
        for (const b of page) {
          prims.push(text(a.minX + 3, y, b.title, 3 * t, { bold: true, base: 'top' }));
          const d = drawTable(b.table, b.items, a.minX + 3, y - 8 * t, W);
          prims.push(...d.prims);
          y -= 8 * t + d.height + 6 * t;
        }
        return { parts: [{ prims, mm: 1, at: { x: 0, y: 0 } }] };
      },
    }),
  }));
}

// ---------- bars to cut and bend ----------

/** Outline of a bent bar, small enough for a cell of the table. */
const shapeCell = (shape: BarShape, look: PlanLook): Cell => (box) => {
  const pen = REBAR(look, 0.25);
  const c = { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 };
  const h = (box.maxY - box.minY) * 0.27;
  const w = Math.min((box.maxX - box.minX) * 0.36, h * 4.2);
  const path = (pts: [number, number][], closed = false): Prim => ({ k: 'path', closed, pts: pts.map(([x, y]) => ({ x: c.x + x, y: c.y + y })), pen });
  switch (shape) {
    case 'straight': return [path([[-w, 0], [w, 0]])];
    case 'L': return [path([[-w, h], [-w, -h * 0.8], [w, -h * 0.8]])];
    case 'U': return [path([[-w, h], [-w, -h * 0.8], [w, -h * 0.8], [w, h]])];
    case 'link': return [path([[-w * 0.6 + h, h * 0.8], [-w * 0.6, h * 0.4], [-w * 0.6, -h * 0.3], [w * 0.6, -h * 0.3], [w * 0.6, h * 0.4], [w * 0.6 - h, h * 0.8]])];
    case 'ring': return [{ k: 'arc', c, r: h * 1.15, from: 0, to: Math.PI * 2, pen }];
    case 'tie': return [path([[-h * 1.7, -h], [h * 1.7, -h], [h * 1.7, h], [-h * 1.7, h]], true), path([[-h * 1.7, h * 0.35], [-h * 1.1, h * 0.05]]), path([[-h * 1.05, h], [-h * 0.75, h * 0.4]])];
  }
};

function legsText(shape: BarShape, legs: readonly number[], units: UnitSystem): string {
  const n = (m: number): string => formatLength(Math.round(m * 100) / 100, units, { bare: true });
  if (shape === 'straight' || !legs.length) return '';
  if (shape === 'ring') return `Ø ${n((legs.reduce((a, b) => a + b, 0)) / Math.PI)}`;
  if (shape === 'tie') return `${n(legs[0]!)} × ${n(legs[1]!)}`;
  return legs.map(n).join(' + ');
}

export interface BarTotals {
  /** Weight by thickness, kg, thin ones first. */
  by: { dia: number; length: number; weight: number }[];
  weight: number;
}

export function barTotals(bars: readonly MemberBars[]): BarTotals {
  const by = new Map<number, { length: number; weight: number }>();
  for (const m of bars) for (const g of m.groups) {
    const e = by.get(g.dia) ?? { length: 0, weight: 0 };
    e.length += g.lines.length * g.cut;
    e.weight += groupWeight(g);
    by.set(g.dia, e);
  }
  const list = [...by].sort((a, b) => a[0] - b[0]).map(([dia, e]) => ({ dia, ...e }));
  return { by: list, weight: list.reduce((s, e) => s + e.weight, 0) };
}

const NOUN: Record<MemberBars['kind'], string> = { column: 'columns', beam: 'beams', slab: 'slabs', footing: 'footings' };
const kg = (x: number): string => Math.round(x).toLocaleString('en-IN');

export function barTable(f: StructureFacts, look: PlanLook): LongTable {
  const { units, t } = look;
  const items: TableItem[] = [];
  const add = (title: string, list: MemberBars[]): void => {
    if (!list.length) return;
    items.push({ head: title, right: `${kg(list.reduce((s, m) => s + m.groups.reduce((a, g) => a + groupWeight(g), 0), 0))} kg` });
    for (const same of alike(byMark(list, (m) => f.marks.of[m.id]), (m) => m.groups.map(barKey))) {
      const n = same.length;
      items.push({
        first: joinMarks(same.map((m) => f.marks.of[m.id] ?? '')), under: n > 1 ? `${n} ${NOUN[same[0]!.kind]}` : undefined,
        rows: same[0]!.groups.map((g): Cell[] => {
          const each = g.lines.length;
          const all = each * n * g.cut;
          return [g.what, shapeCell(g.shape, look), String(g.dia), String(each), String(each * n), legsText(g.shape, g.legs, units), formatLength(Math.round(g.cut * 100) / 100, units, { bare: true }), units === 'imperial' ? `${Math.round(all / 0.3048).toLocaleString('en-IN')}′` : all.toFixed(1), (groupWeight(g) * n).toFixed(1)];
        }),
      });
    }
  };
  const levelOf = (id: string): number => { const c = f.ctx.project.entities[id]; return c?.kind === 'column' ? f.ctx.levels.findIndex((l) => l.id === c.levelId) : -1; };
  const of = (kind: MemberBars['kind']): MemberBars[] => f.bars.filter((m) => m.kind === kind && m.groups.length);
  add('Footings', of('footing'));
  f.ctx.levels.forEach((l, i) => add(`Columns, ${l.name.toLowerCase()}`, of('column').filter((m) => levelOf(m.id) === i)));
  for (let floor = 0; floor <= f.ctx.levels.length; floor++) {
    const name = floorTitle(f.ctx, floor).toLowerCase();
    add(floor ? `Beams under the ${name}` : 'Ground beams', of('beam').filter((m) => floorOf(f.ctx, f.ctx.project.entities[m.id] as Beam) === floor));
    add(`Slabs of the ${name}`, of('slab').filter((m) => f.design.slab.get(m.id)?.floor === floor));
  }
  return {
    columns: [
      { title: 'For', width: 15.5 }, { title: 'Bars', grow: 1 }, { title: 'Shape', width: 6.5, align: 'center' }, { title: 'mm', align: 'right' }, { title: 'Each', align: 'right' }, { title: 'All', align: 'right' }, { title: `Bent to${units === 'imperial' ? '' : ', m'}` },
      { title: `Cut to${units === 'imperial' ? '' : ', m'}`, align: 'right' }, { title: units === 'imperial' ? 'In all' : 'In all, m', align: 'right' }, { title: 'kg', align: 'right' },
    ],
    items, size: 1.45 * t, row: 3.9 * t,
  };
}

/** The bar bending schedule. */
export function barSheets(f: StructureFacts, area: Box2, look: PlanLook): (() => Body)[] {
  const { t, units } = look;
  const table = barTable(f, look);
  if (!table.items.length) return [];
  const cols = area.maxX - area.minX > 290 * t ? 2 : 1;
  const gap = 7 * t;
  const W = (area.maxX - area.minX - 6 - (cols - 1) * gap) / cols;
  const parts = breakTable(table, W, area.maxY - area.minY - 13 * t);
  const totals = barTotals(f.bars);
  const pages: TableItem[][][] = [];
  for (let i = 0; i < parts.length; i += cols) pages.push(parts.slice(i, i + cols));
  return pages.map((page) => () => ({
    keys: () => [
      { title: 'Bars to order', lines: [...totals.by.map((b) => ({ tag: `${b.dia} mm`, text: `${kg(b.weight)} kg, ${units === 'imperial' ? `${kg(b.length / 0.3048)} ft` : `${kg(b.length)} m`}` })), { tag: 'Total', text: `${kg(totals.weight)} kg` }, { text: 'Order about 5 % more for offcuts.' }] },
      { title: 'How to read it', lines: [{ text: 'Bent to: lengths of the straight parts between the bends, or width × height of a tie.' }, { text: 'Cut to: length of the straight bar before it is bent, hooks included.' }, { text: 'Measure the finished formwork before cutting.' }] },
    ],
    free: (a) => ({ parts: [{ prims: [heading(a, t, 'Bars to cut and bend'), ...page.flatMap((items, i) => drawTable(table, items, a.minX + 3 + i * (W + gap), a.maxY - 11 * t, W).prims)], mm: 1, at: { x: 0, y: 0 } }] }),
  }));
}
