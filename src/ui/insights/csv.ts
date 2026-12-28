import type { CostResult, Unit } from '@/analysis/cost';
import type { Project } from '@/model/types';
import { fromInr } from '@/model/units';

export const UNIT: Record<Unit, string> = { m2: 'm²', m3: 'm³', m: 'm', kg: 'kg', no: 'pieces', percent: '%', sum: 'lump sum', kw: 'kW' };

/** The cost of the house as a table that Excel opens, with the amounts of every line. */
export function costCsv(p: Project, c: CostResult): Uint8Array {
  const { currency } = p.settings;
  const cell = (x: string | number): string => (typeof x === 'number' ? String(Math.round(x * 100) / 100) : /[",\n;]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x);
  const rows: (string | number)[][] = [['Part', 'Item', 'Amount', 'Unit', `Rate, ${currency}`, `Cost, ${currency}`]];
  for (const g of c.groups) {
    for (const l of g.lines) {
      const share = l.unit === 'percent';
      rows.push([g.name, l.name, share ? l.rate : l.amount, UNIT[l.unit], share ? '' : fromInr(l.rate, currency), fromInr(l.cost, currency)]);
    }
    rows.push([`${g.name}, together`, '', '', '', '', fromInr(g.cost, currency)]);
  }
  rows.push([], ['House with fees', '', '', '', '', fromInr(c.build, currency)], ['Furniture', '', '', '', '', fromInr(c.furniture, currency)], ['Everything', '', '', '', '', fromInr(c.build + c.furniture, currency)], [], ['A preliminary estimate from the drawing. Ask for offers before you decide.']);
  // The mark at the start tells Excel that the letters are Unicode.
  return new TextEncoder().encode(`\ufeff${rows.map((r) => r.map(cell).join(',')).join('\r\n')}\r\n`);
}
