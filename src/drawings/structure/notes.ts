import type { Box2 } from '@/geometry/polygon';
import type { CodeSet } from '@/model/types';
import { formatLength, formatSmall } from '@/model/units';
import { CODES } from '@/structure/codes';
import { COVER } from '@/structure/materials';
import { lap } from '@/structure/rebar';
import { type Body, INK, text } from '../paper';
import type { Prim } from '../prims';
import { type Column, table } from '../table';
import { wrapText } from '../textwidth';
import type { StructureFacts } from './facts';
import type { PlanLook } from './plans';
import { barTotals } from './schedules';

/* The first structural sheet: what the drawings assume, what to buy and what to watch on site. */

/** Name of a concrete or a bar as it is ordered. */
export function concreteName(code: CodeSet, strength: number): string {
  if (code === 'IS') return `M${strength}`;
  if (code === 'ACI') return `${strength} MPa (${Math.round((strength * 145.04) / 100) * 100} psi)`;
  const cube: Record<number, number> = { 20: 25, 25: 30, 30: 37, 35: 45, 40: 50, 45: 55, 50: 60 };
  return `C${strength}/${cube[strength] ?? Math.round(strength * 1.23)}`;
}
export function steelName(code: CodeSet, strength: number): string {
  if (code === 'IS') return `Fe ${strength}${strength >= 500 ? 'D' : ''}`;
  if (code === 'ACI') return `Grade ${Math.round(strength / 6.895 / 5) * 5}, ASTM A706`;
  return `B${strength}B or better`;
}

type Block = { title: string; paras?: string[]; table?: { columns: Column[]; rows: string[][] } };

const people = (x: number): string => `${x} kN/m² (${Math.round(x * 102)} kg/m²)`;
const count = (x: number): string => Math.round(x).toLocaleString('en-IN');

function blocks(f: StructureFacts, look: PlanLook): Block[] {
  const { units } = look;
  const { project } = f.ctx;
  const s = project.structure;
  const code = CODES[project.settings.codes];
  const { quake, wind, quantities: q } = f.result;
  const small = (m: number): string => formatSmall(m, units);
  const dias = [...new Set(f.bars.flatMap((m) => m.groups.map((g) => g.dia)))].sort((a, b) => a - b);
  const totals = barTotals(f.bars);
  const steelFrame = f.result.columns.some((c) => c.section) || f.result.beams.some((b) => b.section);
  const sum = (o: Record<string, number>): number => Object.values(o).reduce((a, b) => a + b, 0);
  const out: Block[] = [];
  out.push({ title: 'Read this first', paras: [
    'These drawings come from a calculation in House Design Studio. They help you to plan, to compare prices and to talk to builders.',
    'They are not a permission to build. Before any work starts, a structural engineer has to check and sign them, and the soil has to be tested where the house will stand.',
  ] });
  out.push({ title: 'Standards', paras: [`Concrete to ${code.names.concrete}, loads to ${code.names.loads}, earthquakes to ${code.names.quake}${steelFrame ? `, steel to ${code.names.steel}` : ''}. Bars bent and drawn to ${code.names.bars}.`] });
  out.push({ title: 'Concrete', paras: [
    `${concreteName(code.id, s.concrete)} for footings, columns, beams and slabs.`,
    ...(code.id === 'IS' ? ['At least 300 kg of cement in every m³, and no more than half a kilogram of water for each kilogram of cement.', 'Under the footings 75 mm of lean concrete, M10.'] : [`Under the footings ${small(0.075)} of lean concrete.`]),
    'Never add water on site to make it flow. Vibrate it, and fill each column in one go up to the underside of the beams.',
    'Keep it wet for at least 7 days, and for 10 days in hot weather or with fly ash or slag cement.',
  ] });
  out.push({ title: 'Bars', paras: [`${steelName(code.id, s.steel)}, ribbed, free of loose rust, oil and paint. Thicknesses are in millimetres.`, 'Hold all bars in place with spacers of concrete or plastic, never with bricks or stones.'] });
  out.push({ title: 'Concrete over the outermost bars', table: { columns: [{ title: 'Part', grow: 1 }, { title: 'At least', align: 'right' }], rows: [['Footings', small(COVER.footing)], ['Columns', small(COVER.column)], ['Beams', small(COVER.beam)], ['Slabs', small(COVER.slab)]] } });
  out.push({ title: 'Where bars overlap', paras: [
    ...(s.ductile && quake ? ['Columns: only in the middle half of a storey, never at a floor. Ties there no further apart than 100 mm.', 'Beams: at the top only in the middle of a span, at the bottom only further from a column than twice the depth of the beam.'] : ['Columns: right above a floor. Beams: at the top in the middle of a span, at the bottom near the supports.']),
    'No more than half of the bars may be joined in one place. Give the others a longer start, so that their joints come later.',
  ], table: { columns: [{ title: 'Thickness', grow: 1 }, { title: 'Overlap by', align: 'right' }], rows: dias.map((d) => [`${d} mm`, formatLength(lap(d), units)]) } });
  out.push({ title: 'What the frame carries', table: { columns: [{ title: 'Load', grow: 1 }, { title: 'Taken as', align: 'right' }], rows: [
    ['People and furniture on floors', people(s.liveFloor)], ['Use of the roof', people(s.liveRoof)], ['Floor finishes', people(s.finishes)], ['Walls and slabs', 'their real weight'],
    ['Strongest gust', wind ? `${s.wind} m/s, ${wind.pressure.toFixed(2)} kN/m²` : 'not looked at'], ['Earthquake', quake ? `${code.id === 'IS' ? `zone ${s.seismicZone}, ` : ''}${Math.round(Math.max(...quake.share) * 100)} % of the weight sideways` : 'not looked at'],
  ] } });
  out.push({ title: 'Ground', paras: [
    `The footings count on soil that safely carries ${s.soil} kN/m² (${(s.soil / 9.81).toFixed(0)} t/m²) at ${formatLength(s.foundingDepth, units)} below the ground. This is a guess until the soil has been tested.`,
    'Do not pour on filled-up, muddy or soft ground. Dig deeper and fill up with lean concrete instead.',
  ] });
  if (code.id === 'IS') out.push({ title: 'When the formwork may go', table: { columns: [{ title: 'Part', grow: 1 }, { title: 'After', align: 'right' }], rows: [['Sides of columns and beams', '1 day'], ['Props of slabs up to 4.5 m', '7 days'], ['Props of slabs over 4.5 m', '14 days'], ['Props of beams up to 6 m', '14 days'], ['Props of beams over 6 m', '21 days']] } });
  else out.push({ title: 'When the formwork may go', paras: ['Sides of columns and beams after a day. Props under slabs and beams only when the engineer agrees.'] });
  if (quake) out.push({ title: 'For earthquakes', paras: ['Close every tie with hooks that turn 135° into the concrete.', 'Ties go on through the crossing of beams and columns. Leaving them out there is a common cause of collapse.', 'No pipes inside columns, and no holes through beams.', 'Tie walls to the columns, and give long or high walls a concrete band.'] });
  const c = q.concrete;
  const kg = (kind: string): number => f.bars.filter((m) => m.kind === kind).reduce((a, m) => a + barTotals([m]).weight, 0);
  out.push({ title: 'How much it takes', table: { columns: [{ title: 'Part', grow: 1 }, { title: 'Concrete, m³', align: 'right' }, { title: 'Bars, kg', align: 'right' }], rows: [
    ['Footings', c.footings.toFixed(1), count(kg('footing'))], ['Columns', c.columns.toFixed(1), count(kg('column'))], ['Beams', c.beams.toFixed(1), count(kg('beam'))], ['Slabs', c.slabs.toFixed(1), count(kg('slab'))],
    ['All together', sum(c).toFixed(1), count(totals.weight)],
  ] }, paras: [`Formwork ${units === 'imperial' ? `${count(q.formwork / 0.0929)} sq ft` : `${count(q.formwork)} m²`}, digging ${units === 'imperial' ? `${count(q.digging / 0.7646)} cubic yards` : `${count(q.digging)} m³`}${q.steel > 1 ? `, rolled steel ${count(q.steel)} kg` : ''}. Stairs, bands and lintels are not counted.`] });
  return out;
}

/** Text in columns of one height, or null when it does not find room. */
function columnsOf(list: readonly Block[], a: Box2, top: number, high: number, size: number, cols: number, gap: number): Prim[] | null {
  const w = (a.maxX - a.minX - 6 - gap * (cols - 1)) / cols;
  const step = size * 1.8;
  const row = size * 2.45;
  const out: Prim[] = [];
  let col = 0;
  let y = top;
  for (const b of list) {
    const paras = (b.paras ?? []).map((p) => wrapText(p, size, w));
    const need = size * 3.1 + paras.reduce((s, p) => s + p.length * step + size * 0.7, 0) + (b.table ? (b.table.rows.length + 1) * row : 0);
    if (y - need < top - high && y < top) {
      col++;
      y = top;
    }
    if (col >= cols || y - need < top - high) return null;
    const x = a.minX + 3 + col * (w + gap);
    out.push(text(x, y, b.title, size * 1.2, { bold: true, base: 'top' }));
    y -= size * 3.1;
    for (const p of paras) {
      p.forEach((l, i) => out.push(text(x, y - i * step, l, size, { base: 'top', pen: { ...INK, weight: 0.15 } })));
      y -= p.length * step + size * 0.7;
    }
    if (b.table) {
      const d = table({ x, y }, w, b.table.columns, b.table.rows, { size, row });
      out.push(...d.prims);
      y -= d.height + size * 0.5;
    }
    y -= size * 2.4;
  }
  return out;
}

/** Fills columns of about the same height with the largest letters that find room. */
function lay(list: readonly Block[], a: Box2, t: number): Prim[] {
  const top = a.maxY - 11 * t;
  const H = top - a.minY - 2;
  for (let size = 2.1 * t; size > 0.9; size *= 0.97) {
    const cols = Math.max(2, Math.floor((a.maxX - a.minX) / (50 * size)));
    for (let share = 0.4; share <= 1.001; share += 0.04) {
      const out = columnsOf(list, a, top, H * share, size, cols, 8 * t);
      if (out) return out;
    }
  }
  return [];
}

export const notesSheet = (f: StructureFacts, look: PlanLook): Body => ({
  free: (a) => ({ parts: [{ prims: [text(a.minX + 3, a.maxY - 3 * look.t, 'About the structure', 3 * look.t, { bold: true, base: 'top' }), ...lay(blocks(f, look), a, look.t)], mm: 1, at: { x: 0, y: 0 } }] }),
});
