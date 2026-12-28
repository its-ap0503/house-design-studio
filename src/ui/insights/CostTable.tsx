import { ChevronRight, FileDown, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import type { CostGroupId, CostLine } from '@/analysis/cost';
import type { Insights } from '@/analysis/insights';
import type { Id, Project } from '@/model/types';
import { formatMoney, fromInr, toInr } from '@/model/units';
import { desktop } from '@/store/desktop';
import { edit, toast } from '@/store/store';
import { Button, IconButton, Num } from '../kit';
import { UNIT, costCsv } from './csv';

const amount = (l: CostLine): string => (l.unit === 'sum' ? '1' : l.amount >= 100 || Number.isInteger(l.amount) ? Math.round(l.amount).toLocaleString('en-IN') : l.amount.toFixed(1));

export const setRate = (key: string, value: number | null, label = 'Change rate'): void => edit(label, (p) => { if (value === null) delete p.rates[key]; else p.rates[key] = value; }, { key: `rate:${key}` });

/** Every part of the house with its amount, rate and cost. Rates can be typed over. */
export function CostTable({ project, told, onShow }: { project: Project; told: Insights; onShow: (ids: readonly Id[]) => void }) {
  const { cost } = told;
  const { currency } = project.settings;
  const [open, setOpen] = useState<ReadonlySet<CostGroupId>>(() => new Set());
  const all = cost.build + cost.furniture;
  const most = Math.max(1, ...cost.groups.map((g) => g.cost));
  const money = (x: number): string => formatMoney(x, currency);
  const flip = (id: CostGroupId): void => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const own = Object.keys(project.rates).filter((k) => k !== 'price-level' && k !== 'tariff').length;
  const save = async (): Promise<void> => {
    const at = await desktop.saveAs(`${project.name} cost.csv`, [{ label: 'Table for Excel', ext: ['csv'] }], costCsv(project, cost));
    if (at) toast('Saved the cost table', 'good', { label: 'Show file', run: () => void desktop.reveal(at) });
  };
  return (
    <div className="sheet-page">
      <header>
        <div><h2>What it costs to build</h2><p>Amounts are measured from your drawing. Open a part to see its lines, and type over any rate.</p></div>
        <Button small onClick={() => setOpen((s) => (s.size ? new Set() : new Set(cost.groups.map((g) => g.id))))}>{open.size ? 'Close all' : 'Open all'}</Button>
        <Button small icon={<FileDown size={14} />} onClick={() => void save()}>Save for Excel</Button>
      </header>
      <table className="data cost">
        <thead><tr><th>Part</th><th className="num">Amount</th><th className="num">Rate</th><th className="num">Cost</th><th aria-label="Share" /></tr></thead>
        {cost.groups.map((g) => {
          const on = open.has(g.id);
          return (
            <tbody key={g.id}>
              <tr className="part">
                <td colSpan={3}><button type="button" aria-expanded={on} onClick={() => flip(g.id)}><ChevronRight size={14} />{g.name}</button></td>
                <td className="num">{money(g.cost)}</td>
                <td><span className="share" data-tip={`${((100 * g.cost) / all).toFixed(1)} % of everything`}><i style={{ width: `${(100 * g.cost) / most}%` }} /></span><em>{Math.round((100 * g.cost) / all)} %</em></td>
              </tr>
              {on && g.lines.map((l, i) => {
                const mine = project.rates[l.key] !== undefined;
                return (
                  <tr key={`${l.key}${i}`} className="line">
                    <td>{l.ids?.length ? <button type="button" className="link" data-tip="Show it in the design" onClick={() => onShow(l.ids!)}>{l.name}</button> : l.name}</td>
                    <td className="num">{l.unit === 'percent' ? '' : `${amount(l)} ${l.unit === 'no' && Math.round(l.amount) === 1 ? 'piece' : UNIT[l.unit]}`}</td>
                    <td className="rate">
                      {mine && <IconButton small icon={<RotateCcw size={12} />} label={`Back to the usual rate of ${l.unit === 'percent' ? `${l.usual} %` : money(l.usual)}`} onClick={() => setRate(l.key, null, 'Back to the usual rate')} />}
                      <Num label={`Rate for ${l.name}`} unit="none" min={0} max={l.unit === 'percent' ? 60 : 1e9} step={l.unit === 'percent' ? 0.5 : Math.max(1, Math.round(l.rate / 50))} post={l.unit === 'percent' ? '%' : undefined} value={l.unit === 'percent' ? l.rate : fromInr(l.rate, currency)} onChange={(v) => setRate(l.key, l.unit === 'percent' ? v : toInr(v, currency))} />
                    </td>
                    <td className="num">{money(l.cost)}</td><td />
                  </tr>
                );
              })}
            </tbody>
          );
        })}
        <tbody className="sums">
          <tr><td colSpan={3}>House, with fees and reserve</td><td className="num">{money(cost.build)}</td><td /></tr>
          <tr><td colSpan={3}>Furniture and things</td><td className="num">{money(cost.furniture)}</td><td /></tr>
          <tr className="total"><td colSpan={3}>Everything</td><td className="num">{money(all)}</td><td /></tr>
        </tbody>
      </table>
      <p className="note">A preliminary estimate. {told.frame.known ? 'Concrete and steel come from the structure of the house.' : 'Concrete and steel are guessed from the size of the house until its structure is set out.'} {own > 0 && <button type="button" className="link" onClick={() => edit('Back to the usual rates', (p) => { for (const k of Object.keys(p.rates)) if (k !== 'price-level' && k !== 'tariff') delete p.rates[k]; })}>Put {own === 1 ? 'your own rate' : `all ${own} of your own rates`} back to the usual</button>}</p>
    </div>
  );
}
