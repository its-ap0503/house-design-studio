import type { Draft } from 'immer';
import { WandSparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { RATES } from '@/analysis/cost';
import type { Insights } from '@/analysis/insights';
import { climateOf } from '@/catalog/climate';
import type { Project, ProjectSettings } from '@/model/types';
import { fromInr, toInr } from '@/model/units';
import { edit } from '@/store/store';
import { goTo } from '../commands';
import { LengthRow } from '../fields';
import { Button, Num, Row, Section } from '../kit';
import { CityRow } from '../panels/HousePanel';
import { setRate } from './CostTable';
import type { Page } from './engine';

const change = (label: string, f: (s: Draft<ProjectSettings>) => void, key: string): void => edit(label, (p) => f(p.settings), { key: `insights:${key}` });

function People({ told }: { told: Insights }) {
  return <Row label="People living here"><Num label="People" unit="int" min={1} max={40} value={told.energy.people} onChange={(v) => change('Change people', (s) => { s.people = v; }, 'people')} /></Row>;
}
const North = ({ project }: { project: Project }) => <Row label="North turned" tip="Clockwise from the top of the plan"><Num label="North" unit="deg" step={5} value={project.settings.north} onChange={(v) => change('Turn north', (s) => { s.north = ((v % 360) + 360) % 360; }, 'north')} /></Row>;

function Limits({ project, told }: { project: Project; told: Insights }) {
  const { permit: p } = told;
  const put = (k: 'far' | 'coverage' | 'height', v: number): void => change('Change limits', (s) => { s.limits = { ...s.limits, [k]: v }; }, k);
  return (
    <>
      <Row label="Floor area ratio" tip="Built-up area of all floors over the area of the plot, also FAR or FSI"><Num label="Floor area ratio" unit="none" min={0.1} max={10} step={0.05} value={p.farMost} onChange={(v) => put('far', v)} /></Row>
      <Row label="Ground cover"><Num label="Ground cover" unit="none" post="%" min={5} max={100} step={1} value={Math.round(p.coverageMost * 1000) / 10} onChange={(v) => put('coverage', v / 100)} /></Row>
      <LengthRow label="Height" value={p.heightMost} min={3} max={60} step={0.1} onChange={(v) => put('height', v)} />
      {project.settings.limits ? <button type="button" className="link" onClick={() => edit('Use the usual limits', (q) => { delete q.settings.limits; })}>Back to the usual limits</button> : <p className="note">These are usual for a plot of this size. Your town planning office has the exact ones.</p>}
    </>
  );
}

/** What the numbers of a page hang on, and can be changed right there. */
export function PageSettings({ page, project, told }: { page: Page; project: Project; told: Insights }) {
  const { currency } = project.settings;
  const rows: ReactNode[] = [];
  if (page === 'cost') {
    rows.push(<CityRow key="city" />);
    rows.push(<Row key="level" label="Prices here" tip="Against the prices in Delhi, for everything"><Num label="Prices here" unit="none" post="%" min={40} max={300} step={1} value={Math.round(told.cost.level * 100)} onChange={(v) => setRate('price-level', v / 100, 'Change price level')} /></Row>);
    if (project.rates['price-level'] !== undefined) rows.push(<button key="usual" type="button" className="link" onClick={() => setRate('price-level', null, 'Use the usual prices')}>Back to the usual {Math.round(climateOf(project).price * 100)} % for this city</button>);
    if (!told.frame.known) rows.push(<div key="frame" className="ask"><p className="note">Concrete and steel are only guessed so far. With columns and beams in place they are counted.</p><Button small icon={<WandSparkles size={14} />} onClick={() => goTo('structure')}>Go to the structure</Button></div>);
  } else if (page === 'areas') rows.push(<Limits key="limits" project={project} told={told} />);
  else if (page === 'daylight' || page === 'sun' || page === 'vastu') rows.push(<CityRow key="city" />, <North key="north" project={project} />);
  else if (page === 'comfort') rows.push(
    <CityRow key="city" />, <North key="north" project={project} />,
    <Row key="roof" label="Roof insulation" tip="Foam boards on the flat roof, under the tiles"><Num label="Roof insulation" unit="mm" min={0} max={0.2} step={0.01} value={project.settings.roofInsulation ?? 0} onChange={(v) => change('Change roof insulation', (s) => { s.roofInsulation = v; }, 'roof')} /></Row>);
  else if (page === 'energy') rows.push(
    <CityRow key="city" />, <People key="people" told={told} />,
    <Row key="tariff" label="Price of a unit" tip="What you pay for one kilowatt hour"><Num label="Price of a unit" unit="none" min={0} max={100} step={0.1} value={Math.round(fromInr(told.energy.tariff, currency) * 100) / 100} onChange={(v) => setRate('tariff', Math.abs(toInr(v, currency) - RATES.tariff!.rate) < 1e-6 ? null : toInr(v, currency), 'Change the price of electricity')} /></Row>);
  else if (page === 'water') rows.push(<CityRow key="city" />, <People key="people" told={told} />);
  return rows.length ? <Section title="Worked out with" id={`ins-${page}`}>{rows}</Section> : null;
}
