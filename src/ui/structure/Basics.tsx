import { useMemo } from 'react';
import type { StructureSettings } from '@/model/types';
import { formatArea, formatLength } from '@/model/units';
import { edit, useStore } from '@/store/store';
import { CODES } from '@/structure/codes';
import type { LoadPart } from '@/structure/loads';
import { LengthRow, SelectRow } from '../fields';
import { Num, Row, Section, Toggle } from '../kit';
import { CityRow, builtArea } from '../panels/HousePanel';
import type { Found } from './engine';
import { kNText, small, tonnes } from './words';

/** Usual soils with what they carry, kN/m2. */
const SOILS: [string, number][] = [['Soft clay', 75], ['Loose sand', 100], ['Medium clay', 130], ['Medium sand', 180], ['Stiff clay or murrum', 250], ['Dense gravel', 400], ['Weathered rock', 600], ['Hard rock', 1500]];
const GRADES: Record<'IS' | 'ACI' | 'EC', { concrete: [number, string][]; steel: [number, string][] }> = {
  IS: { concrete: [20, 25, 30, 35, 40, 45, 50].map((f) => [f, `M${f}`]), steel: [[415, 'Fe 415'], [500, 'Fe 500'], [550, 'Fe 550']] },
  ACI: { concrete: [[21, '3,000 psi'], [28, '4,000 psi'], [35, '5,000 psi'], [41, '6,000 psi']], steel: [[420, 'Grade 60'], [550, 'Grade 80']] },
  EC: { concrete: [[20, 'C20/25'], [25, 'C25/30'], [30, 'C30/37'], [35, 'C35/45'], [40, 'C40/50']], steel: [[500, 'B500'], [400, 'B400']] },
};

const put = (label: string, f: (s: StructureSettings) => void, key?: string): void => edit(label, (p) => f(p.structure), { key });
/** A list of numbers that also shows a value which is not on it. */
const withOwn = (list: readonly [number, string][], v: number, unit: string): [string, string][] => [...(list.some(([n]) => n === v) ? [] : [[String(v), `${v} ${unit}`] as [string, string]]), ...list.map(([n, l]) => [String(n), l] as [string, string])];

/** Everything the engine starts from. Each value can be changed. */
export function Basics() {
  const s = useStore((q) => q.project.structure);
  const codes = useStore((q) => q.project.settings.codes);
  const g = GRADES[codes];
  const names = CODES[codes].names;
  return (
    <>
      <Section title="Frame" id="s-frame">
        <SelectRow label="Built of" value={s.system} options={[['rcc-frame', 'Concrete frame'], ['steel-frame', 'Steel frame, concrete slabs']]} onChange={(v) => put('Change frame', (q) => { q.system = v; })} />
        <SelectRow label="Concrete" value={String(s.concrete)} options={withOwn(g.concrete, s.concrete, 'MPa')} onChange={(v) => put('Change concrete', (q) => { q.concrete = Number(v); })} />
        <SelectRow label="Bars" tip="Strength of the reinforcing bars" value={String(s.steel)} options={withOwn(g.steel, s.steel, 'MPa')} onChange={(v) => put('Change bars', (q) => { q.steel = Number(v); })} />
        <LengthRow label="Longest beam" tip="Columns are placed so that beams get no longer than about this" value={s.maxSpan} min={3} max={9} step={0.25} onChange={(v) => put('Change longest beam', (q) => { q.maxSpan = v; }, 'span')} />
        <LengthRow label="Column, at least" mm value={s.columnMin} min={0.2} max={0.8} step={0.05} onChange={(v) => put('Change least column', (q) => { q.columnMin = v; }, 'colmin')} />
        {s.system === 'rcc-frame' && <SelectRow label="Sizes" tip="Few sizes need fewer moulds and leave less to mix up on site, for about 2 % more concrete" value={s.sizes ?? 'few'} options={[['few', 'Few, quick to build'], ['exact', 'Exact, least concrete']]} onChange={(v) => put('Change sizes', (q) => { q.sizes = v; })} />}
        <Toggle label="Safe to bend in earthquakes" tip="Closer ties and strong columns, so that the frame bends and does not break" value={s.ductile} onChange={(v) => put('Change earthquake detailing', (q) => { q.ductile = v; })} />
      </Section>
      <Section title="Place" id="s-place">
        <CityRow />
        <SelectRow label="Earthquakes" value={s.seismicZone} options={[['none', 'None'], ['II', 'Zone II, low'], ['III', 'Zone III, moderate'], ['IV', 'Zone IV, severe'], ['V', 'Zone V, very severe']]} onChange={(v) => put('Change earthquake zone', (q) => { q.seismicZone = v; })} />
        <Row label="Wind speed" tip="Strongest gust in 50 years, 10 m above open ground"><Num label="Wind speed" unit="none" post="m/s" min={20} max={90} value={s.wind} onChange={(v) => put('Change wind', (q) => { q.wind = v; }, 'wind')} /></Row>
        <SelectRow label="Around it" value={s.terrain} options={[['open', 'Open sea or flat land'], ['country', 'Fields, few buildings'], ['suburb', 'Suburb, trees'], ['city', 'City, tall buildings']]} onChange={(v) => put('Change surroundings', (q) => { q.terrain = v; })} />
      </Section>
      <Section title="Ground" id="s-ground">
        <SelectRow label="Soil" value={SOILS.find(([, v]) => v === s.soil)?.[0] ?? ''} options={[...(SOILS.some(([, v]) => v === s.soil) ? [] : [['', 'From a soil test'] as const]), ...SOILS.map(([n]) => [n, n] as const)]} onChange={(n) => { const q = SOILS.find((o) => o[0] === n); if (q) put('Change soil', (t) => { t.soil = q[1]; }); }} />
        <Row label="It carries" tip="Safe bearing capacity. Take it from a soil test before you build."><Num label="Safe bearing capacity" unit="none" post="kN/m²" min={30} max={5000} step={10} value={s.soil} onChange={(v) => put('Change soil', (q) => { q.soil = v; }, 'soil')} /></Row>
        <SelectRow label="In a quake" tip="Soft ground makes an earthquake stronger" value={s.ground} options={[['hard', 'Rock or hard ground'], ['medium', 'Medium ground'], ['soft', 'Soft ground']]} onChange={(v) => put('Change ground', (q) => { q.ground = v; })} />
        <LengthRow label="Footing depth" tip="Underside of the footings below the ground" value={s.foundingDepth} min={0.6} max={6} step={0.1} onChange={(v) => put('Change footing depth', (q) => { q.foundingDepth = v; }, 'found')} />
      </Section>
      <Section title="Loads" id="s-loads">
        <Row label="People, rooms" tip="Weight of people and furniture on the floors"><Num label="Load on floors" unit="none" post="kN/m²" min={0.5} max={15} step={0.25} value={s.liveFloor} onChange={(v) => put('Change floor load', (q) => { q.liveFloor = v; }, 'lf')} /></Row>
        <Row label="People, roof"><Num label="Load on the roof" unit="none" post="kN/m²" min={0.25} max={10} step={0.25} value={s.liveRoof} onChange={(v) => put('Change roof load', (q) => { q.liveRoof = v; }, 'lr')} /></Row>
        <Row label="Floor finish" tip="Weight of tiles, bedding and plaster"><Num label="Weight of floor finishes" unit="none" post="kN/m²" min={0} max={6} step={0.25} value={s.finishes} onChange={(v) => put('Change finishes', (q) => { q.finishes = v; }, 'fin')} /></Row>
        <p className="note">Weights of walls, slabs, stairs, roofs and water tanks come from the drawing.</p>
      </Section>
      <Section title="Rules" id="s-rules" start={false}>
        <SelectRow label="Building code" value={codes} options={[['IS', 'Indian Standards'], ['ACI', 'American, ACI and ASCE'], ['EC', 'European, Eurocodes']]} onChange={(v) => edit('Change building code', (p) => {
          p.settings.codes = v;
          // Grades have other names and values elsewhere, so the closest one is taken.
          const near = (list: readonly [number, string][], x: number): number => list.reduce((a, b) => (Math.abs(b[0] - x) < Math.abs(a[0] - x) ? b : a))[0];
          p.structure.concrete = near(GRADES[v].concrete, p.structure.concrete);
          p.structure.steel = near(GRADES[v].steel, p.structure.steel);
        })} />
        <p className="note">{[names.concrete, names.quake, names.loads, names.steel].join(', ')}.</p>
      </Section>
    </>
  );
}

/** What came out: weights, pushes, sway and materials. */
export function Results({ found }: { found: Found }) {
  const { result: r, project } = found;
  const units = project.settings.units;
  const area = useMemo(() => builtArea(project), [project]);
  const parts = (Object.keys(PART) as (keyof typeof PART)[]).map((k) => [k, r.weight.parts[k]] as const).filter(([, v]) => v > 0.05).sort((a, b) => b[1] - a[1]);
  const total = r.weight.floors.reduce((s, f) => s + f.dead, 0);
  const live = r.weight.floors.reduce((s, f) => s + f.live, 0);
  const q = r.quantities;
  const m3 = Object.values(q.concrete).reduce((s, x) => s + x, 0);
  const kg = Object.values(q.bars).reduce((s, x) => s + x, 0);
  const one = (x: number): string => (x < 10 ? x.toFixed(1) : Math.round(x).toLocaleString('en-IN'));
  if (!r.columns.length) return <p className="empty">Set out the structure first. Then you see here what the house weighs, how it stands up to wind and earthquakes, and how much concrete and steel it takes.</p>;
  return (
    <>
      <Section title="Concrete and steel" id="r-mat">
        <table className="data tight">
          <thead><tr><th>Part</th><th className="num">Concrete, m³</th><th className="num">Bars, kg</th></tr></thead>
          <tbody>
            {([['Columns', 'columns'], ['Beams', 'beams'], ['Slabs', 'slabs'], ['Footings', 'footings']] as const).map(([label, k]) => <tr key={k}><td>{label}</td><td className="num">{one(q.concrete[k])}</td><td className="num">{one(q.bars[k])}</td></tr>)}
            <tr className="total"><td>Together</td><td className="num">{one(m3)}</td><td className="num">{one(kg)}</td></tr>
          </tbody>
        </table>
        {q.steel > 0 && <p className="note">Rolled steel sections: {(q.steel / 1000).toFixed(1)} t.</p>}
        <p className="note">{area > 0 && `That is ${(m3 / area).toFixed(2)} m³ of concrete and ${Math.round(kg / area)} kg of bars per m² built (${formatArea(area, units, 0)}). `}Also {one(q.formwork)} m² of formwork and {one(q.digging)} m³ of soil to dig out.</p>
      </Section>
      <Section title="What it weighs" id="r-weight">
        <p className="lead">{tonnes(total)}<span>on its own, and up to {tonnes(live)} of people and things</span></p>
        {parts.length > 0 && <table className="data tight"><tbody>{parts.map(([k, v]) => <tr key={k}><td>{PART[k]}</td><td className="num">{tonnes(v)}</td></tr>)}</tbody></table>}
      </Section>
      <Section title="Earthquake" id="r-quake">
        {r.quake ? (
          <>
            <p className="lead">{Math.round(Math.max(...r.quake.share) * 100)} %<span>of its weight pushes sideways: {kNText(r.quake.push[0])} along and {kNText(r.quake.push[1])} across</span></p>
            <p className="note">The house swings once in {r.quake.period.map((t) => t.toFixed(2)).join(' and ')} seconds.</p>
          </>
        ) : <p className="note">No earthquake is looked at in this zone.</p>}
        {r.drift.length > 0 && (
          <table className="data tight">
            <thead><tr><th>Storey</th><th className="num">Moves</th><th className="num">May move</th></tr></thead>
            <tbody>{[...r.drift].reverse().map((d) => { const m = Math.max(d.x, d.y); return <tr key={d.floor}><td>{project.levels[d.floor - 1]?.name}</td><td className="num" style={m > d.limit ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{units === 'imperial' ? small(m, units) : `${(m * 1000).toFixed(1)} mm`}</td><td className="num">{small(d.limit, units)}</td></tr>; })}</tbody>
          </table>
        )}
      </Section>
      <Section title="Wind" id="r-wind">
        {r.wind ? <p className="lead">{kNText(Math.max(...r.wind.push))}<span>in the strongest gust, {r.wind.pressure.toFixed(2)} kN/m² at the top</span></p> : <p className="note">No wind is looked at.</p>}
        <p className="note">{r.quake && r.wind ? (Math.max(...r.quake.push) > Math.max(...r.wind.push) ? 'The earthquake is what sizes this frame, not the wind.' : 'Wind pushes harder than an earthquake here.') : ''}</p>
      </Section>
      <Section title="How it was worked out" id="r-how" start={false}>
        <p className="note">The frame is solved in three dimensions with every beam, column and floor in it, for {CODES[r.code].combos(Boolean(r.quake), Boolean(r.wind)).length} combinations of weight, use, earthquake and wind. Codes: {Object.values(CODES[r.code].names).join(', ')}.</p>
        <p className="note">Footings stand on soil that carries {project.structure.soil} kN/m² at {formatLength(project.structure.foundingDepth, units)}. Settlement, water in the ground and retaining walls are not looked at.</p>
      </Section>
    </>
  );
}

const PART: Record<Exclude<LoadPart, 'live'>, string> = { slabs: 'Slabs', finishes: 'Floor finishes', walls: 'Walls', roof: 'Roofs', stairs: 'Stairs', beams: 'Beams', columns: 'Columns', tanks: 'Water tanks' };
