import { type Region, bounds, pointInRegion, region } from '@/geometry/polygon';
import type { UnitSystem, Vec2 } from '@/model/types';
import { hatchLines } from './hatches';
import { layerOf } from './layers';
import type { Fill, Pen, Prim } from './prims';
import type { Sheet } from './sheets';

type Code = [code: number, value: string | number];

/** Line weights that CAD programs know, hundredths of a millimetre. */
const WEIGHTS = [5, 9, 13, 15, 18, 20, 25, 30, 35, 40, 50, 53, 60, 70, 80, 90, 100];
const DEG = 180 / Math.PI;

const nearest = (weight: number): number => WEIGHTS.reduce((a, b) => (Math.abs(b - weight * 100) < Math.abs(a - weight * 100) ? b : a));

/** Letters that have a place of their own in the Windows character set of older CAD files, and stand-ins for those that many CAD fonts lack. */
const WINDOWS: Record<string, string> = { '€': '\x80', '…': '\x85', '‘': '\x91', '’': '\x92', '“': '\x93', '”': '\x94', '•': '\x95', '–': '\x96', '—': '\x97', '−': '-', '′': "'", '″': '"' };

/** Text as it is written into the file: Windows letters as they are, all others by their number. */
const plain = (s: string): string => [...s].map((c) => {
  const n = c.codePointAt(0)!;
  return n < 32 ? ' ' : n < 127 || (n > 159 && n < 256) ? c : (WINDOWS[c] ?? `\\U+${n.toString(16).toUpperCase().padStart(4, '0')}`);
}).join('');

const num = (x: number): string => {
  const s = x.toFixed(4).replace(/\.?0+$/, '');
  return s === '-0' || s === '' ? '0' : s;
};

/** Pattern lines of a hatch as CAD programs repeat them: angle, a point on the line, the step to the next one, dashes. Lengths in repeats of the pattern. */
const PATTERNS: Partial<Record<string, [angle: number, x: number, y: number, dx: number, dy: number, dashes: number[]][]>> = {
  diagonal: [[45, 0, 0, -0.5, 0.5, []]],
  cross: [[45, 0, 0, -0.5, 0.5, []], [135, 1, 0, 0.5, 0.5, []]],
  tile: [[0, 0, 0, 0, 1, []], [90, 0, 0, 1, 0, []]],
  brick: [[0, 0, 0, 0, 0.5, []], [90, 0.25, 0.5, 1, 0, [0.5, -0.5]], [90, 0.75, 0, 1, 0, [0.5, -0.5]]],
  timber: [[0, 0, 0.02, 0, 1, []], [0, 0, 0.35, 0, 1, []], [0, 0, 0.68, 0, 1, []]],
};

/**
 * Writes a sheet as a DXF drawing for CAD programs. Everything has its real size, in millimetres or inches; the frame around it is enlarged by the scale,
 * so that the drawing can be measured and also plotted at that scale. Pictures under coloured drawings are left out.
 */
export function sheetDxf(sheet: Sheet, units: UnitSystem): Uint8Array {
  const ratio = Math.max(1, ...sheet.parts.filter((p) => p.mm !== 1).map((p) => p.mm * 1000));
  /** Drawing units per paper millimetre. */
  const k = units === 'imperial' ? ratio / 25.4 : ratio;
  const model = '1F';
  let last = 0x100;
  const handle = (): string => (last++).toString(16).toUpperCase();
  const entities: Code[] = [];
  const layers = new Map<string, number>();
  const dashes = new Map<string, number[]>();

  const start = (type: string, pen: Pen | undefined, suffix = ''): void => {
    const l = layerOf(pen?.layer);
    const name = suffix && !l.cad.endsWith(suffix) ? l.cad + suffix : l.cad;
    layers.set(name, suffix ? 9 : l.color);
    entities.push([0, type], [5, handle()], [330, model], [100, 'AcDbEntity'], [8, name]);
    if (pen?.dash?.length) {
      const id = `HDS-${pen.dash.map((d) => Math.round(d * 100)).join('-')}`;
      dashes.set(id, pen.dash);
      entities.push([6, id]);
    }
    if (pen) entities.push([370, nearest(pen.weight)]);
  };
  const polyline = (pts: readonly Vec2[], closed: boolean, pen: Pen, suffix?: string): void => {
    if (pts.length < 2) return;
    start('LWPOLYLINE', pen, suffix);
    entities.push([100, 'AcDbPolyline'], [90, pts.length], [70, closed ? 1 : 0]);
    for (const p of pts) entities.push([10, num(p.x)], [20, num(p.y)]);
  };
  const hatch = (r: Region, f: Fill, pen: Pen | undefined, solid: boolean): void => {
    const s = (f.spacing ?? 2) * k * (hatchLines(f.hatch ?? 'none')?.size ?? 1);
    const lines = solid ? [] : PATTERNS[f.hatch!]!;
    start('HATCH', pen && { ...pen, weight: 0.13, dash: undefined }, solid ? '' : '-PATT');
    entities.push([100, 'AcDbHatch'], [10, 0], [20, 0], [30, 0], [210, 0], [220, 0], [230, 1], [2, solid ? 'SOLID' : `HDS_${f.hatch!.toUpperCase()}`], [70, solid ? 1 : 0], [71, 0], [91, 1 + r.holes.length]);
    [r.outer, ...r.holes].forEach((ring, i) => {
      entities.push([92, i ? 18 : 3], [72, 0], [73, 1], [93, ring.length]);
      for (const p of ring) entities.push([10, num(p.x)], [20, num(p.y)]);
      entities.push([97, 0]);
    });
    entities.push([75, 0], [76, solid ? 1 : 2]);
    if (!solid) {
      entities.push([52, 0], [41, 1], [77, 0], [78, lines.length]);
      for (const [angle, x, y, dx, dy, d] of lines) entities.push([53, angle], [43, num(x * s)], [44, num(y * s)], [45, num(dx * s)], [46, num(dy * s)], [79, d.length], ...d.map((q): Code => [49, num(q * s)]));
    }
    entities.push([98, 0]);
  };
  /** Irregular patterns, such as concrete, stroke by stroke. Marks that would cross the edge are left out. */
  const marks = (r: Region, f: Fill, pen: Pen | undefined): void => {
    const h = hatchLines(f.hatch!);
    if (!h) return;
    const s = (f.spacing ?? 2) * k * h.size;
    const b = bounds(r.outer);
    for (let i = Math.floor(b.minX / s); i * s < b.maxX; i++) for (let j = Math.floor(b.minY / s); j * s < b.maxY; j++) for (const l of h.lines) {
      const pts: Vec2[] = [];
      for (let q = 0; q < l.length; q += 2) pts.push({ x: (i + l[q]!) * s, y: (j + 1 - l[q + 1]!) * s });
      if (pts.every((p) => pointInRegion(p, r))) polyline(pts, false, { layer: pen?.layer ?? 'pattern', weight: 0.13 }, '-PATT');
    }
  };
  const area = (rings: Vec2[][], f: Fill, pen: Pen | undefined): void => {
    if (!rings[0] || rings[0].length < 3) return;
    const r = region(rings[0], rings.slice(1));
    if (f.color === 'poche' || f.color === 'ink' || f.color === 'soft' || f.color === 'accent') hatch(r, f, pen, true);
    if (!f.hatch || f.hatch === 'none') return;
    if (PATTERNS[f.hatch]) hatch(r, f, pen, false);
    else marks(r, f, pen);
  };

  for (const part of sheet.parts) {
    const at = (p: Vec2): Vec2 => ({ x: (part.at.x + p.x / part.mm) * k, y: (part.at.y + p.y / part.mm) * k });
    const size = k / part.mm;
    const draw = (p: Prim): void => {
      switch (p.k) {
        case 'line': {
          const [a, b] = [at(p.a), at(p.b)];
          start('LINE', p.pen);
          entities.push([100, 'AcDbLine'], [10, num(a.x)], [20, num(a.y)], [30, 0], [11, num(b.x)], [21, num(b.y)], [31, 0]);
          return;
        }
        case 'arc': {
          const c = at(p.c);
          const full = Math.abs(p.to - p.from) > Math.PI * 1.999;
          if (p.fill && full) area([Array.from({ length: 36 }, (_, i) => ({ x: c.x + Math.cos((i / 18) * Math.PI) * p.r * size, y: c.y + Math.sin((i / 18) * Math.PI) * p.r * size }))], p.fill, p.pen);
          start(full ? 'CIRCLE' : 'ARC', p.pen);
          entities.push([100, 'AcDbCircle'], [10, num(c.x)], [20, num(c.y)], [30, 0], [40, num(p.r * size)]);
          const [from, to] = p.to >= p.from ? [p.from, p.to] : [p.to, p.from];
          if (!full) entities.push([100, 'AcDbArc'], [50, num(turn(from))], [51, num(turn(to))]);
          return;
        }
        case 'path': {
          const rings = [p.pts, ...(p.holes ?? [])].map((r) => r.map(at));
          if (p.fill) area(rings, p.fill, p.pen);
          if (p.pen) rings.forEach((r, i) => polyline(r, i > 0 || Boolean(p.closed), p.pen!));
          return;
        }
        case 'text': {
          if (!p.text) return;
          const c = at(p.at);
          const [h, v] = [p.align === 'center' ? 1 : p.align === 'right' ? 2 : 0, p.base === 'middle' ? 2 : p.base === 'top' ? 3 : 0];
          start('TEXT', { layer: p.pen.layer, weight: 0.13 });
          entities.push([100, 'AcDbText'], [10, num(c.x)], [20, num(c.y)], [30, 0], [40, num(p.size * k)], [1, plain(p.text)], [50, num(turn(p.angle ?? 0))], [7, p.bold ? 'HDS-BOLD' : 'HDS'], [72, h]);
          if (h || v) entities.push([11, num(c.x)], [21, num(c.y)], [31, 0]);
          entities.push([100, 'AcDbText'], [73, v]);
        }
      }
    };
    part.prims.forEach(draw);
  }

  const [w, h] = [sheet.w * k, sheet.h * k];
  const table = (name: string, id: string, rows: Code[][]): Code[] => [
    [0, 'TABLE'], [2, name], [5, id], [330, 0], [100, 'AcDbSymbolTable'], [70, rows.length], ...(name === 'DIMSTYLE' ? ([[100, 'AcDbDimStyleTable']] as Code[]) : []), ...rows.flat(), [0, 'ENDTAB'],
  ];
  const record = (type: string, owner: string, kind: string, name: string, rest: Code[], id = handle()): Code[] => [[0, type], [type === 'DIMSTYLE' ? 105 : 5, id], [330, owner], [100, 'AcDbSymbolTableRecord'], [100, kind], [2, name], ...rest];
  const line = (name: string, about: string, d: readonly number[]): Code[] => record('LTYPE', '5', 'AcDbLinetypeTableRecord', name, [
    [70, 0], [3, about], [72, 65], [73, d.length], [40, num(d.reduce((a, b) => a + b, 0) * k)], ...d.flatMap((q, i): Code[] => [[49, num((i % 2 ? -q : q) * k)], [74, 0]]),
  ]);
  const style = (name: string, font: string): Code[] => record('STYLE', '3', 'AcDbTextStyleTableRecord', name, [[70, 0], [40, 0], [41, 1], [50, 0], [71, 0], [42, num(2 * k)], [3, font], [4, '']]);
  const block = (name: string, id: string, end: string, owner: string): Code[] => [
    [0, 'BLOCK'], [5, id], [330, owner], [100, 'AcDbEntity'], [8, '0'], [100, 'AcDbBlockBegin'], [2, name], [70, 0], [10, 0], [20, 0], [30, 0], [3, name], [1, ''],
    [0, 'ENDBLK'], [5, end], [330, owner], [100, 'AcDbEntity'], [8, '0'], [100, 'AcDbBlockEnd'],
  ];
  const tables = [
    ...table('VPORT', '8', [record('VPORT', '8', 'AcDbViewportTableRecord', '*Active', [[70, 0], [10, 0], [20, 0], [11, 1], [21, 1], [12, num(w / 2)], [22, num(h / 2)], [13, 0], [23, 0], [14, 10], [24, 10], [15, 10], [25, 10], [16, 0], [26, 0], [36, 1], [17, 0], [27, 0], [37, 0], [40, num(h * 1.05)], [41, 1.6], [42, 50], [43, 0], [44, 0], [50, 0], [51, 0], [71, 0], [72, 1000], [73, 1], [74, 3], [75, 0], [76, 0], [77, 0], [78, 0]])]),
    ...table('LTYPE', '5', [line('ByBlock', '', []), line('ByLayer', '', []), line('Continuous', 'Solid line', []), ...[...dashes].map(([id, d]) => line(id, 'Dashed', d))]),
    ...table('LAYER', '2', [...new Map([['0', 7], ...layers])].map(([name, color]) => record('LAYER', '2', 'AcDbLayerTableRecord', name, [[70, 0], [62, color], [6, 'Continuous'], [370, -3], [390, 'F']]))),
    ...table('STYLE', '3', [style('Standard', 'arial.ttf'), style('HDS', 'ARIALN.TTF'), style('HDS-BOLD', 'ARIALNB.TTF')]),
    ...table('VIEW', '6', []), ...table('UCS', '7', []),
    ...table('APPID', '9', [record('APPID', '9', 'AcDbRegAppTableRecord', 'ACAD', [[70, 0]])]),
    ...table('DIMSTYLE', 'A', [record('DIMSTYLE', 'A', 'AcDbDimStyleTableRecord', 'Standard', [[70, 0]])]),
    ...table('BLOCK_RECORD', '1', [record('BLOCK_RECORD', '1', 'AcDbBlockTableRecord', '*Model_Space', [[340, 0]], model), record('BLOCK_RECORD', '1', 'AcDbBlockTableRecord', '*Paper_Space', [[340, 0]], '1B')]),
  ];
  const section = (name: string, body: Code[]): Code[] => [[0, 'SECTION'], [2, name], ...body, [0, 'ENDSEC']];
  const all: Code[] = [
    ...section('HEADER', [
      [9, '$ACADVER'], [1, 'AC1015'], [9, '$DWGCODEPAGE'], [3, 'ANSI_1252'], [9, '$INSUNITS'], [70, units === 'imperial' ? 1 : 4], [9, '$MEASUREMENT'], [70, units === 'imperial' ? 0 : 1], [9, '$LUNITS'], [70, units === 'imperial' ? 4 : 2], [9, '$LTSCALE'], [40, 1], [9, '$LWDISPLAY'], [290, 1],
      [9, '$EXTMIN'], [10, 0], [20, 0], [30, 0], [9, '$EXTMAX'], [10, num(w)], [20, num(h)], [30, 0], [9, '$HANDSEED'], [5, (last + 16).toString(16).toUpperCase()],
    ]),
    ...section('CLASSES', []), ...section('TABLES', tables), ...section('BLOCKS', [...block('*Model_Space', '20', '21', model), ...block('*Paper_Space', '1C', '1D', '1B')]), ...section('ENTITIES', entities),
    ...section('OBJECTS', [[0, 'DICTIONARY'], [5, 'C'], [330, 0], [100, 'AcDbDictionary'], [281, 1], [3, 'ACAD_GROUP'], [350, 'D'], [3, 'ACAD_PLOTSTYLENAME'], [350, 'E'], [0, 'DICTIONARY'], [5, 'D'], [330, 'C'], [100, 'AcDbDictionary'], [281, 1],
      [0, 'ACDBDICTIONARYWDFLT'], [5, 'E'], [330, 'C'], [100, 'AcDbDictionary'], [281, 1], [3, 'Normal'], [350, 'F'], [100, 'AcDbDictionaryWithDefault'], [340, 'F'], [0, 'ACDBPLACEHOLDER'], [5, 'F'], [330, 'E']]),
    [0, 'EOF'],
  ];
  const text = `${all.map(([c, v]) => `${String(c).padStart(3)}\r\n${v}`).join('\r\n')}\r\n`;
  return Uint8Array.from(text, (c) => c.charCodeAt(0));
}

const turn = (a: number): number => (((a * DEG) % 360) + 360) % 360;
