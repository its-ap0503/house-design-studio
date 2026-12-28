import { ArrowRight } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { climateOf } from '@/catalog/climate';
import type { Topic } from '@/analysis/findings';
import { type Insights } from '@/analysis/insights';
import { type Grid, GREY_SKY, darkRoom } from '@/analysis/light';
import { SIDES, type VastuItem } from '@/analysis/vastu';
import { openingStyle } from '@/catalog/openings';
import type { Id, Project, Vec2 } from '@/model/types';
import { formatArea, formatLength, formatMoney } from '@/model/units';
import { rad } from '@/geometry/vec';
import { Seg } from '../kit';
import { FindingCard } from './Findings';
import { DAYLIGHT_TICKS, HEAT, HEAT_TICKS, LIGHT, SUN_TICKS, css, daylightShare, heatShare, isDark, markColour, scaleColour, stopsOf, sunShare } from './colours';
import { type Page, open, useInsights } from './engine';
import { type Extra, type Heat, PlanMap, type RoomNote, ScaleLegend } from './PlanMap';
import { TOPICS, summaryOf } from './topics';

interface PlanProps { project: Project; told: Insights; levelId: Id; lit: readonly Id[] }

const pickRoom = (id: Id | null): void => useInsights.setState({ lit: id ? [id] : [] });
const valueAt = (g: Grid | undefined, p: Vec2): number => {
  if (!g) return -1;
  const [x, y] = [Math.floor((p.x - g.x0) / g.step), Math.floor((p.y - g.y0) / g.step)];
  return x < 0 || y < 0 || x >= g.nx || y >= g.ny ? -1 : g.values[y * g.nx + x]!;
};

/** The colours on the plan depend on the theme, so they are worked out again when it changes. */
const useTheme = (): boolean => { useInsights((s) => s.levelId); return isDark(); };

function Daylight({ project, told, levelId, lit }: PlanProps) {
  const dark = useTheme();
  const grid = told.light.daylight.find((g) => g.levelId === levelId);
  const heat = useMemo((): Heat | null => { const stops = stopsOf(LIGHT); return grid ? { grid, colour: (v) => scaleColour(stops, daylightShare(v)) } : null; }, [grid, dark]);
  const notes = useMemo(() => Object.fromEntries(told.light.rooms.map((r): [Id, RoomNote] => [r.id, { text: r.daylight < 0.05 ? 'none' : `${r.daylight.toFixed(r.daylight < 10 ? 1 : 0)} %${darkRoom(r) ? ', too dark' : ''}` }])), [told]);
  return (
    <PlanMap project={project} levelId={levelId} notes={notes} heat={heat} lit={lit} onPick={pickRoom} tip={(p, id) => { const v = valueAt(grid, p); return v < 0 || !id ? null : <><b>{told.names[id]}</b><br />{v.toFixed(1)} % of the light outside<br />{Math.round((v / 100) * GREY_SKY / 10) * 10} lux on a grey day</>; }}>
      <ScaleLegend stops={stopsOf(LIGHT)} ticks={DAYLIGHT_TICKS} share={daylightShare} unit="% of the light outside, at table height" />
    </PlanMap>
  );
}

const DAYS = [{ value: 0, label: '21 December' }, { value: 1, label: '21 March' }, { value: 2, label: '21 June' }];
const seen = { day: 0 };

function Sun({ project, told, levelId, lit }: PlanProps) {
  const dark = useTheme();
  const [day, put] = useState(seen.day);
  const grid = told.light.sun[day as 0 | 1 | 2].find((g) => g.levelId === levelId);
  const heat = useMemo((): Heat | null => { const stops = stopsOf(LIGHT); return grid ? { grid, colour: (v) => scaleColour(stops, sunShare(v)) } : null; }, [grid, dark]);
  const notes = useMemo(() => Object.fromEntries(told.light.rooms.map((r): [Id, RoomNote] => { const h = r.sun[day as 0 | 1 | 2]; return [r.id, { text: h < 0.3 ? 'no sun' : `${h.toFixed(h < 3 ? 1 : 0)} h` }]; })), [told, day]);
  return (
    <PlanMap project={project} levelId={levelId} notes={notes} heat={heat} lit={lit} onPick={pickRoom} tip={(p, id) => { const v = valueAt(grid, p); return v < 0 || !id ? null : <><b>{told.names[id]}</b><br />{v < 0.3 ? 'No sun reaches the floor here' : `Sun on the floor here for ${v.toFixed(1)} hours`}</>; }}>
      <div className="float" style={{ right: 12, top: 12 }} onPointerDown={(e) => e.stopPropagation()}><Seg value={day} options={DAYS} onChange={(d) => { seen.day = d; put(d); }} /></div>
      <ScaleLegend stops={stopsOf(LIGHT)} ticks={SUN_TICKS} share={sunShare} unit="hours of sun on the floor" />
    </PlanMap>
  );
}

function Warmth({ project, told, levelId, lit }: PlanProps) {
  const dark = useTheme();
  const notes = useMemo(() => {
    const stops = stopsOf(HEAT);
    return Object.fromEntries(told.comfort.rooms.map((r): [Id, RoomNote] => {
      const area = told.rooms.find((q) => q.id === r.id)!.area;
      return [r.id, { text: r.ac.length ? `AC of ${r.ac.map((x) => `${x}`).join(' + ')} ton${r.ac.length === 1 && r.ac[0]! <= 1 ? '' : 's'}` : '', fill: css(scaleColour(stops, heatShare(r.load / area))) }];
    }));
  }, [told, dark]);
  const parts: [keyof Insights['comfort']['rooms'][number]['parts'], string][] = [['sun', 'Sun through the glass'], ['glass', 'Warm glass and frames'], ['walls', 'Walls'], ['roof', 'Roof'], ['air', 'Fresh air'], ['people', 'People and lamps']];
  return (
    <PlanMap project={project} levelId={levelId} notes={notes} lit={lit} onPick={pickRoom} tip={(_p, id) => {
      const r = told.comfort.rooms.find((q) => q.id === id);
      if (!r) return null;
      return <><b>{told.names[r.id]}</b><br />{(r.load / 1000).toFixed(1)} kW of heat on a hot afternoon{parts.filter(([k]) => r.parts[k] > r.load * 0.04).sort((a, b) => r.parts[b[0]] - r.parts[a[0]]).map(([k, n]) => <span key={k} className="tip-line">{n}<i>{Math.round((100 * r.parts[k]) / r.load)} %</i></span>)}</>;
    }}>
      <ScaleLegend stops={stopsOf(HEAT)} ticks={HEAT_TICKS} share={heatShare} unit="W of heat for each m² of floor" />
    </PlanMap>
  );
}

function Marks({ list }: { list: [string, string][] }) {
  return <div className="badge legend-box">{list.map(([c, t]) => <span key={t}><i style={{ background: c, border: '1px solid var(--line-2)' }} />{t}</span>)}</div>;
}

function Sound({ project, told, levelId, lit }: PlanProps) {
  const dark = useTheme();
  const notes = useMemo(() => Object.fromEntries(told.sound.rooms.map((r): [Id, RoomNote] => { const k = r.echo / r.echoMost; return [r.id, { text: `${r.echo.toFixed(1)} s`, fill: markColour(k <= 1.1 ? 'good' : k <= 1.35 ? 'fine' : k <= 2 ? 'warn' : 'bad') }]; })), [told, dark]);
  const extra = useMemo((): Extra => (g, at) => {
    const thin = getComputedStyle(document.documentElement).getPropertyValue('--bad').trim();
    for (const w of told.sound.walls) {
      if (w.keeps >= 35 || w.door) continue;
      for (const id of w.walls) {
        const e = project.entities[id];
        if (e?.kind !== 'wall' || e.levelId !== levelId) continue;
        const [a, b] = [at(e.a), at(e.b)];
        g.strokeStyle = thin;
        g.lineWidth = 3;
        g.setLineDash([6, 4]);
        g.beginPath();
        g.moveTo(a.x, a.y);
        g.lineTo(b.x, b.y);
        g.stroke();
      }
    }
  }, [told, project, levelId]);
  return (
    <PlanMap project={project} levelId={levelId} notes={notes} lit={lit} extra={extra} onPick={pickRoom} tip={(_p, id) => {
      const r = told.sound.rooms.find((q) => q.id === id);
      const near = told.sound.walls.filter((w) => w.quiet === id);
      if (!r && !near.length) return null;
      return <><b>{told.names[id!]}</b>{r && <><br />Sound dies away in {r.echo.toFixed(1)} s, {r.echoMost.toFixed(1)} s is pleasant</>}{near.slice(0, 5).map((w) => <span key={w.loud} className="tip-line">To {told.names[w.loud]}{w.door ? ', with a door' : ''}<i>{Math.round(w.keeps)} dB</i></span>)}</>;
    }}>
      <Marks list={[[markColour('good'), 'Pleasant'], [markColour('fine'), 'Fine'], [markColour('warn'), 'Echoes'], [markColour('bad'), 'Echoes a lot']]} />
    </PlanMap>
  );
}

function Ease({ project, told, levelId, lit }: PlanProps) {
  const { units } = project.settings;
  const dark = useTheme();
  const notes = useMemo(() => Object.fromEntries(told.rooms.filter((r) => r.levelId === levelId && !r.open).map((r): [Id, RoomNote] => {
    const f = told.findings.find((q) => q.topic === 'ease' && q.ids.includes(r.id) && /small|way into/.test(q.title));
    return [r.id, { text: formatArea(r.area, units), fill: f ? markColour(f.tone === 'bad' ? 'bad' : f.tone === 'warn' ? 'warn' : 'fine') : undefined }];
  })), [told, levelId, units, dark]);
  const extra = useMemo((): Extra => (g, at) => {
    const t = getComputedStyle(document.documentElement);
    const [warn, good, ink] = ['--warn', '--good', '--ink-2'].map((n) => t.getPropertyValue(n).trim());
    for (const q of told.ease.tight) {
      if (q.levelId !== levelId) continue;
      g.beginPath();
      q.shape.forEach((p, i) => { const s = at(p); if (i) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); });
      g.closePath();
      g.globalAlpha = 0.25;
      g.fillStyle = warn!;
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = warn!;
      g.lineWidth = 1.5;
      g.setLineDash([4, 3]);
      g.stroke();
    }
    g.setLineDash([]);
    for (const k of told.ease.kitchens) {
      if (k.levelId !== levelId) continue;
      const c = [k.sink, k.hob, k.fridge].map(at);
      g.strokeStyle = k.way > 8.2 ? warn! : good!;
      g.lineWidth = 2;
      g.beginPath();
      c.forEach((s, i) => { if (i) g.lineTo(s.x, s.y); else g.moveTo(s.x, s.y); });
      g.closePath();
      g.stroke();
      for (const s of c) { g.beginPath(); g.arc(s.x, s.y, 4.5, 0, 7); g.fillStyle = k.way > 8.2 ? warn! : good!; g.fill(); }
    }
    // Clear width of every inside door.
    g.font = '500 11px Plex, sans-serif';
    g.textAlign = 'center';
    for (const e of Object.values(project.entities)) {
      if (e.kind !== 'opening' || e.type !== 'door' || e.levelId !== levelId || e.hidden || openingStyle(e.style).group === 'Garage doors') continue;
      const w = project.entities[e.wallId];
      if (w?.kind !== 'wall') continue;
      const l = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y) || 1;
      const s = at({ x: w.a.x + ((w.b.x - w.a.x) * e.t) / l, y: w.a.y + ((w.b.y - w.a.y) * e.t) / l });
      const text = formatLength(e.width, units, { bare: true });
      const half = g.measureText(text).width / 2 + 4;
      g.fillStyle = t.getPropertyValue('--panel').trim();
      g.globalAlpha = 0.9;
      g.beginPath();
      g.roundRect(s.x - half, s.y - 8, half * 2, 16, 4);
      g.fill();
      g.globalAlpha = 1;
      g.fillStyle = e.width < 0.695 ? warn! : ink!;
      g.fillText(text, s.x, s.y + 4);
    }
  }, [told, project, levelId, units]);
  return (
    <PlanMap project={project} levelId={levelId} notes={notes} lit={lit} extra={extra} onPick={pickRoom} tip={(_p, id) => { const r = told.rooms.find((q) => q.id === id); return r ? <><b>{told.names[r.id]}</b><br />{formatArea(r.area, units)}, {formatLength(Math.round(r.width * 20) / 20, units)} wide<br />{formatLength(r.height, units)} high</> : null; }}>
      <Marks list={[['transparent', 'Numbers at doors: their width'], [markColour('warn'), 'Too small, or too little room to move']]} />
    </PlanMap>
  );
}

const WORDS: Record<VastuItem['mark'], string> = { best: 'just right', fine: 'fine', neutral: 'neutral', avoid: 'better elsewhere' };

function Vastu({ project, told, levelId, lit }: PlanProps) {
  const dark = useTheme();
  const { centre, items } = told.vastu;
  const { north } = project.settings;
  const notes = useMemo(() => Object.fromEntries(items.filter((i) => i.what === 'room').map((i): [Id, RoomNote] => [i.id, { text: WORDS[i.mark], fill: markColour(i.mark === 'best' ? 'good' : i.mark === 'fine' ? 'fine' : i.mark === 'avoid' ? 'warn' : 'plain') }])), [items, dark]);
  const extra = useMemo((): Extra => (g, at, size) => {
    const t = getComputedStyle(document.documentElement);
    const { width, depth } = told.areas;
    const c = at(centre);
    const corner = at({ x: centre.x + width / 2, y: centre.y + depth / 2 });
    // Half of the box around the house, with a little air, on the screen.
    const [hx, hy] = [corner.x - c.x + 34, c.y - corner.y + 30];
    const rim = (bearing: number, more: number): Vec2 => {
      const a = rad(90 - north - bearing);
      const d = { x: Math.cos(a), y: -Math.sin(a) };
      const k = Math.min(Math.abs(d.x) < 1e-6 ? Infinity : (hx + more * 1.4) / Math.abs(d.x), Math.abs(d.y) < 1e-6 ? Infinity : (hy + more) / Math.abs(d.y));
      return { x: c.x + d.x * k, y: c.y + d.y * k };
    };
    g.strokeStyle = t.getPropertyValue('--ink-3').trim();
    g.lineWidth = 1;
    g.setLineDash([2, 4]);
    // Lines between the eight sides, and their names around the house.
    for (let i = 0; i < 8; i++) {
      const edge = rim((i + 0.5) * 45, 0);
      g.beginPath();
      g.moveTo(c.x, c.y);
      g.lineTo(edge.x, edge.y);
      g.stroke();
      const name = SIDES[i]!.replace(/^./, (x) => x.toUpperCase());
      g.font = `${i % 2 ? 400 : 600} 12px Plex, sans-serif`;
      g.textAlign = 'center';
      const half = g.measureText(name).width / 2 + 5;
      const at0 = rim(i * 45, 12);
      const at1 = { x: Math.min(size.x - half - 6, Math.max(half + 6, at0.x)), y: Math.min(size.y - 14, Math.max(14, at0.y)) };
      g.fillStyle = t.getPropertyValue('--desk').trim();
      g.globalAlpha = 0.8;
      g.beginPath();
      g.roundRect(at1.x - half, at1.y - 9, half * 2, 18, 4);
      g.fill();
      g.globalAlpha = 1;
      g.fillStyle = t.getPropertyValue(i === 0 ? '--accent' : '--ink').trim();
      g.fillText(name, at1.x, at1.y + 4);
    }
    g.setLineDash([]);
  }, [centre, north, told]);
  return (
    <PlanMap project={project} levelId={levelId} notes={notes} lit={lit} extra={extra} onPick={pickRoom} tip={(_p, id) => { const i = items.find((q) => q.id === id && q.what === 'room'); return i ? <><b>{told.names[i.id]}</b><br />Lies in the {i.side}, {WORDS[i.mark]}<br />Best: {i.wanted.join(', ')}</> : null; }}>
      <Marks list={[[markColour('good'), 'Just right'], [markColour('fine'), 'Fine'], [markColour('plain'), 'Neutral'], [markColour('warn'), 'Better elsewhere']]} />
    </PlanMap>
  );
}

// ---------- pages without a plan ----------

/** Horizontal bars that share one scale. */
export function Bars({ rows, unit }: { rows: { name: string; value: number; text: string; soft?: boolean; tip?: string }[]; unit?: string }) {
  const most = Math.max(1e-6, ...rows.map((r) => r.value));
  return (
    <div className="bars" role="table" aria-label={unit}>
      {rows.map((r) => (
        <div key={r.name} role="row" data-tip={r.tip}><span role="cell">{r.name}</span><b><i className={r.soft ? 'soft' : ''} style={{ width: `${(100 * r.value) / most}%` }} /></b><em role="cell">{r.text}</em></div>
      ))}
    </div>
  );
}

function Limit({ name, value, most, show, text }: { name: string; value: number; most: number; show: (v: number) => string; text: string }) {
  const over = value > most * 1.003;
  const top = Math.max(value, most) * 1.12;
  return (
    <div className="limit-row">
      <span>{name}</span>
      <div className="meter"><i style={{ width: `${(100 * value) / top}%`, background: over ? 'var(--bad)' : 'var(--accent)' }} /><u style={{ left: `${(100 * most) / top}%` }} /></div>
      <em style={over ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{show(value)} of {show(most)}{over ? ', too much' : ''}</em>
      <small>{text}</small>
    </div>
  );
}

function Areas({ project, told }: { project: Project; told: Insights }) {
  const { units } = project.settings;
  const { areas: a, permit: p } = told;
  const A = (x: number): string => formatArea(x, units);
  return (
    <div className="sheet-page">
      <header><div><h2>Areas and permits</h2><p>Floor areas the way sale papers and permits ask for them, and what your plot allows.</p></div></header>
      <table className="data">
        <thead><tr><th>Floor</th><th className="num" data-tip="Everything inside the outer face of the outside walls">Built-up</th><th className="num" data-tip="Inside the outside walls, with thin inside walls, as RERA counts it">Carpet</th><th className="num" data-tip="The floors of the rooms themselves">Rooms</th><th className="num">Balconies and porches</th></tr></thead>
        <tbody>
          {a.floors.map((f) => <tr key={f.levelId}><td>{f.name}</td><td className="num">{A(f.builtUp)}</td><td className="num">{A(f.carpet)}</td><td className="num">{A(f.rooms)}</td><td className="num">{A(f.open)}</td></tr>)}
          {a.floors.length > 1 && <tr className="total"><td>Together</td><td className="num">{A(a.builtUp)}</td><td className="num">{A(a.carpet)}</td><td className="num">{A(a.rooms)}</td><td className="num">{A(a.open)}</td></tr>}
        </tbody>
      </table>
      <h3>What the plot allows</h3>
      <div className="limits">
        <Limit name="Floor area ratio" value={p.far} most={p.farMost} show={(v) => v.toFixed(2)} text={`Built-up area of all floors over the plot of ${A(a.plot)}. Also called FAR or FSI.`} />
        <Limit name="Ground cover" value={p.coverage} most={p.coverageMost} show={(v) => `${Math.round(v * 100)} %`} text="Part of the plot that the house stands on." />
        <Limit name="Height" value={p.height} most={p.heightMost} show={(v) => formatLength(v, units)} text="From the ground to the top of the uppermost walls." />
      </div>
      <h3>Rooms</h3>
      <table className="data">
        <thead><tr><th>Room</th><th>Floor</th><th className="num">Area</th><th className="num">Width</th><th className="num">Height</th></tr></thead>
        <tbody>{told.rooms.filter((r) => r.area > 0.5).map((r) => <tr key={r.id}><td>{told.names[r.id]!.replace(/ \([a-z ]+\)$/, '')}</td><td>{project.levels.find((l) => l.id === r.levelId)?.name}</td><td className="num">{A(r.area)}</td><td className="num">{formatLength(Math.round(r.width * 100) / 100, units)}</td><td className="num">{r.open ? 'open' : formatLength(r.height, units)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}

const units0 = (x: number): string => Math.round(x).toLocaleString('en-IN');

function Energy({ project, told }: { project: Project; told: Insights }) {
  const e = told.energy;
  const money = (x: number): string => formatMoney(x, project.settings.currency, { short: true });
  const more = e.advised > e.panels;
  return (
    <div className="sheet-page">
      <header><div><h2>Electricity and sun power</h2><p>What {e.people} people use in {project.settings.place.name || 'your place'} in a year, and what the roof can give.</p></div></header>
      <h3>Used in a year, in units (kWh)</h3>
      <Bars rows={[
        { name: 'Cooling', value: e.use.cooling, text: units0(e.use.cooling), tip: 'Air conditioners of the usual five-star kind, from the heat that comes into each room' }, { name: 'Hot water', value: e.use.hotWater, text: units0(e.use.hotWater) },
        { name: 'Appliances', value: e.use.appliances, text: units0(e.use.appliances), tip: 'Fridge, washing machine, television, pumps and kitchen' }, { name: 'Fans and lamps', value: e.use.lights, text: units0(e.use.lights) },
      ].sort((a, b) => b.value - a.value)} />
      <h3>Used against made</h3>
      <Bars rows={[{ name: 'Used', value: e.total, text: `${units0(e.total)}, ${money(e.total * e.tariff)}` }, { name: e.panels ? `Made by ${e.panels} panels` : 'Made now', value: e.makes, text: units0(e.makes), soft: true }, ...(more ? [{ name: `Made by ${e.advised} panels`, value: e.advised * e.onePanel, text: `${units0(e.advised * e.onePanel)}, ${money(e.advised * e.onePanel * e.tariff)}`, soft: true }] : [])]} />
      <h3>Supply from the grid</h3>
      <table className="data"><tbody>
        <tr><td>Everything switched on at once</td><td className="num">{(told.supply.connected / 1000).toFixed(1)} kW</td></tr>
        <tr><td>Likely to run together</td><td className="num">{(told.supply.demand / 1000).toFixed(1)} kW</td></tr>
        <tr><td>Connection to ask for</td><td className="num">{Math.ceil(told.supply.demand / 1000)} kW, {told.supply.phases === 3 ? 'three phases' : 'one phase'}</td></tr>
        <tr><td>Main switch</td><td className="num">{told.supply.main} A</td></tr>
      </tbody></table>
      <h3>Solar panels</h3>
      <table className="data"><tbody>
        <tr><td>Sunshine on a flat square metre</td><td className="num">{climateOf(project).sun.toFixed(1)} kWh a day</td></tr>
        <tr><td>One panel of 540 W makes</td><td className="num">{units0(e.onePanel)} units a year</td></tr>
        <tr><td>Panels that fit on your roofs</td><td className="num">{e.room}</td></tr>
        <tr><td>Panels that make sense</td><td className="num">{e.advised}</td></tr>
        <tr><td>They cost about</td><td className="num">{money(e.cost)}</td></tr>
        <tr><td>Paid back after</td><td className="num">{e.advised ? `${e.years.toFixed(0)} years` : 'No room on the roof'}</td></tr>
      </tbody></table>
      <p className="note">Estimates from the climate of the place and usual habits. Money from the grid for spare electricity and state subsidies are not counted.</p>
    </div>
  );
}

function Water({ project, told }: { project: Project; told: Insights }) {
  const w = told.water;
  const { units } = project.settings;
  return (
    <div className="sheet-page">
      <header><div><h2>Water and rain</h2><p>What {w.people} people need, and what falls on the roof.</p></div></header>
      <h3>In a year, in m³</h3>
      <Bars rows={[{ name: 'Needed', value: w.year, text: `${units0(w.year)} m³` }, { name: 'Rain from the roof', value: w.rain, text: `${units0(w.rain)} m³`, soft: true }]} />
      <h3>Worth building</h3>
      <table className="data"><tbody>
        <tr><td>Tank on the roof, for one day</td><td className="num">{w.overhead} m³</td></tr>
        <tr><td>Tank below the ground, for two days</td><td className="num">{w.sump} m³</td></tr>
        <tr><td>Tank for rain, for the garden and flushing</td><td className="num">{w.store} m³</td></tr>
        <tr><td>Pit where rain sinks into the ground, for one hour of heavy rain</td><td className="num">{w.pit} m³</td></tr>
      </tbody></table>
      <h3>Behind the numbers</h3>
      <table className="data"><tbody>
        <tr><td>Water for each person</td><td className="num">135 litres a day</td></tr>
        <tr><td>Rain in {project.settings.place.name || 'your place'}</td><td className="num">{units0(climateOf(project).rain)} mm a year</td></tr>
        <tr><td>Roof that collects it</td><td className="num">{formatArea(w.roof, units, 0)}</td></tr>
        <tr><td>Plot where rain can sink in</td><td className="num">{Math.round(w.soft * 100)} %</td></tr>
      </tbody></table>
    </div>
  );
}

function Carbon({ told }: { told: Insights }) {
  const c = told.carbon;
  const t = (x: number): string => `${x < 10 ? x.toFixed(1) : Math.round(x)} t`;
  return (
    <div className="sheet-page">
      <header><div><h2>Carbon footprint</h2><p>CO₂ from making what the house is built of, and from the electricity it uses.</p></div></header>
      <h3>In the building, {t(c.build)} together</h3>
      <Bars rows={c.parts.map((p) => ({ name: p.name, value: p.tons, text: t(p.tons) }))} />
      <h3>Over 50 years</h3>
      <Bars rows={[{ name: 'The building', value: c.build, text: t(c.build) }, { name: 'Electricity, as it is made today', value: c.year * 50, text: t(c.year * 50), soft: true }]} />
      <p className="note">That is {Math.round((c.build * 1000) / Math.max(1, c.area))} kg for each square metre of floor. Repairs and the end of the house are left out, and electricity gets cleaner every year.</p>
    </div>
  );
}

function Overview({ project, told }: { project: Project; told: Insights }) {
  const main = told.findings.filter((f) => f.topic !== 'vastu' && (f.tone === 'bad' || f.tone === 'warn'));
  const save = told.findings.filter((f) => f.saves).slice(0, 3);
  const good = told.findings.filter((f) => f.tone === 'good' && f.topic !== 'vastu');
  const tiles: Topic[] = ['cost', 'areas', 'daylight', 'comfort', 'energy', 'carbon'];
  return (
    <div className="sheet-page wide">
      <header><div><h2>{project.name}</h2><p>{main.length ? `The house was looked at from ${TOPICS.length - 1} sides. These things are worth your time.` : 'The house was looked at from every side, and nothing needs fixing.'}</p></div></header>
      <div className="tiles-row">
        {tiles.map((t) => { const s = summaryOf(t, told, project); return <button key={t} type="button" onClick={() => open(t)}><span>{TOPICS.find((q) => q.id === t)!.name}</span><b>{s.value}</b><em>{s.text}</em></button>; })}
      </div>
      {main.length > 0 && <><h3>Worth fixing</h3><div className="cards-col">{main.map((f, i) => <FindingCard key={`${f.title}${i}`} finding={f} topic />)}</div></>}
      {save.length > 0 && <><h3>Ways to spend less</h3><div className="cards-col">{save.map((f, i) => <FindingCard key={`${f.title}${i}`} finding={f} />)}</div><button type="button" className="link" onClick={() => open('cost')}>See the whole cost<ArrowRight size={13} /></button></>}
      {good.length > 0 && <><h3>Already good</h3><div className="cards-col">{good.map((f, i) => <FindingCard key={`${f.title}${i}`} finding={f} topic />)}</div></>}
    </div>
  );
}

const PLANS: Partial<Record<Page, (p: PlanProps) => ReactNode>> = { daylight: Daylight, sun: Sun, comfort: Warmth, sound: Sound, ease: Ease, vastu: Vastu };
export const hasPlan = (p: Page): boolean => p in PLANS;

export function Middle({ page, project, told, levelId, lit, cost }: { page: Page; project: Project; told: Insights; levelId: Id; lit: readonly Id[]; cost: ReactNode }) {
  const Plan = PLANS[page];
  if (Plan) return <Plan project={project} told={told} levelId={levelId} lit={lit} />;
  if (page === 'cost') return <>{cost}</>;
  if (page === 'areas') return <Areas project={project} told={told} />;
  if (page === 'energy') return <Energy project={project} told={told} />;
  if (page === 'water') return <Water project={project} told={told} />;
  if (page === 'carbon') return <Carbon told={told} />;
  return <Overview project={project} told={told} />;
}
