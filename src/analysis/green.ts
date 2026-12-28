import type { HouseContext } from '@/build/house';
import { roofBase } from '@/build/house';
import { roofShape } from '@/build/roofs';
import { assembly } from '@/catalog/assemblies';
import { climateOf } from '@/catalog/climate';
import { itemDef } from '@/catalog/items';
import { material } from '@/catalog/materials';
import { isBedroom } from '@/catalog/rooms';
import { ringArea } from '@/geometry/polygon';
import { formatArea, formatMoney } from '@/model/units';
import type { Id, Project } from '@/model/types';
import type { ComfortResult } from './comfort';
import { type FrameTake, PANEL_KW, RATES } from './cost';
import type { Finding } from './findings';
import { type Measures, bearingOf } from './measure';

/* Electricity, sun power, water and the carbon a house stands for. */

export const peopleOf = (p: Project, m: Measures): number => p.settings.people ?? Math.max(2, m.rooms.filter((r) => isBedroom(r.type)).length + 1);

// ---------- energy ----------

export interface EnergyResult {
  people: number;
  /** Electricity in a year, kWh, by what it is used for. */
  use: { cooling: number; hotWater: number; lights: number; appliances: number };
  total: number;
  /** Panels on the house now, and as many as its roofs hold. */
  panels: number;
  room: number;
  /** Electricity from the panels there are, and from one more, in a year, kWh. */
  makes: number;
  onePanel: number;
  /** Panels that cover what the house uses, as far as the roofs allow. */
  advised: number;
  /** Rupees for a kilowatt hour. */
  tariff: number;
  /** Cost of the advised panels and the years until they have paid for themselves. */
  cost: number;
  years: number;
  /** The roof that panels go on, when there is one to put them on. */
  roof: Id | null;
}

/** Share of the best yield that a slope gives: 1 when it faces the noon sun at the angle of the latitude. */
export function slopeYield(pitch: number, bearing: number, lat: number): number {
  const best = lat < 0 ? 0 : 180;
  const off = Math.abs(((bearing - best + 540) % 360) - 180);
  const tilt = Math.min(1, pitch / 60);
  // Lying flat loses about 8 %. Turned away from the noon sun it gets worse the steeper it is.
  return 0.92 + 0.08 * Math.min(1, pitch / 20) * Math.cos((off * Math.PI) / 180) - tilt * 0.5 * (1 - Math.cos((off * Math.PI) / 180)) * 0.75;
}

export function houseEnergy(ctx: HouseContext, m: Measures, c: ComfortResult, rate = RATES.solar!.rate): EnergyResult {
  const { project, byKind } = ctx;
  const climate = climateOf(project);
  const people = peopleOf(project, m);
  const indoor = m.rooms.filter((r) => !r.open).reduce((s, r) => s + r.area, 0);
  // Bedrooms are cooled through the night, living rooms for a few hours. A hot year has about 900 hours at full work.
  const hours = (climate.warmth / 1450) * 900;
  const cooling = c.rooms.reduce((s, r) => { if (!r.ac.length) return s; const t = m.rooms.find((q) => q.id === r.id)!.type; return s + (r.load * hours * (isBedroom(t) ? 0.85 : t === 'dressing' || t === 'gym' || t === 'theatre' ? 0.2 : 0.4)) / 1000 / 3.9; }, 0);
  const heater = byKind.item.some((i) => i.type === 'solar-heater' && !i.hidden);
  const hotWater = people * (climate.cool < 0 ? 520 : climate.cool < 10 ? 320 : climate.cool < 18 ? 210 : 120) * (heater ? 0.25 : 1);
  const lights = indoor * 4.2;
  const appliances = 650 + people * 190 + (byKind.item.some((i) => i.type === 'ev-charger' && !i.hidden) ? 1800 : 0) + (byKind.slab.some((s) => s.use === 'pool' && !s.hidden) ? 1500 : 0);
  const total = cooling + hotWater + lights + appliances;

  const { lat } = project.settings.place;
  const each = climate.sun * 365 * 0.78 * PANEL_KW;
  let [room, makes, panels] = [0, 0, 0];
  let roof: { id: Id; room: number } | null = null;
  for (const r of m.roofs) {
    const e = project.entities[r.id];
    if (e?.kind !== 'roof') continue;
    let [fits, share] = [0, 0.97];
    if (r.pitched) {
      for (const p of roofShape(e, roofBase(ctx, e)).planes) {
        const y = slopeYield((Math.atan(p.slope) * 180) / Math.PI, bearingOf({ x: -p.up.x, y: -p.up.y }, project.settings.north), lat);
        const n = Math.floor((ringArea(p.points) * Math.hypot(1, p.slope) * 0.62) / 2.6);
        if (y > 0.82 && n > fits) [fits, share] = [n, y];
      }
    } else fits = Math.floor((r.plan * 0.5) / 4.4);
    room += fits;
    panels += r.solar;
    makes += r.solar * each * share;
    if (fits && (!roof || fits > roof.room)) roof = { id: r.id, room: fits };
  }
  const rest = m.flat - m.roofs.filter((r) => !r.pitched).reduce((s, r) => s + r.plan, 0);
  const terrace = Math.floor(Math.max(0, rest * 0.5) / 4.4);
  room += terrace;
  const tariff = project.rates.tariff ?? RATES.tariff!.rate;
  const advised = Math.min(room, Math.max(0, Math.ceil(total / (each * 0.97))));
  const cost = advised * PANEL_KW * rate;
  return { people, use: { cooling, hotWater, lights, appliances }, total, panels, room, makes, onePanel: each * 0.97, advised, tariff, cost, years: advised ? cost / (advised * each * 0.97 * tariff) : 0, roof: roof?.id ?? null };
}

export function energyFindings(ctx: HouseContext, e: EnergyResult): Finding[] {
  const { project } = ctx;
  const money = (x: number): string => formatMoney(x, project.settings.currency, { short: true });
  const kwh = (x: number): string => `${(Math.round(x / 10) * 10).toLocaleString('en-IN')} units`;
  const out: Finding[] = [];
  if (e.panels > 0) out.push({ topic: 'energy', tone: 'good', ids: ctx.byKind.roof.filter((r) => r.solar).map((r) => r.id), title: `The panels make ${Math.round((100 * e.makes) / e.total)} % of the electricity`, text: `${e.panels} panels give about ${kwh(e.makes)} a year, worth ${money(e.makes * e.tariff)}.` });
  if (e.advised > e.panels + 1 && e.years < 15) {
    const roof = e.roof ? project.entities[e.roof] : undefined;
    out.push({
      topic: 'energy', tone: 'info', ids: e.roof ? [e.roof] : [], title: `${e.advised} solar panels would cover ${e.advised * e.onePanel >= e.total ? 'all' : `${Math.round((100 * e.advised * e.onePanel) / e.total)} %`} of the electricity`,
      text: `They cost about ${money(e.cost)} and save ${money(e.advised * e.onePanel * e.tariff)} a year, so they pay for themselves in about ${Math.max(1, Math.round(e.years))} years.`,
      fix: roof?.kind === 'roof' ? { label: `Put ${Math.min(60, e.advised)} panels on the roof`, set: [{ id: roof.id, to: { solar: Math.min(60, e.advised) } }] } : undefined,
    });
  }
  if (e.use.cooling > e.total * 0.4) out.push({ topic: 'energy', tone: 'info', ids: [], title: `Cooling takes ${Math.round((100 * e.use.cooling) / e.total)} % of the electricity`, text: 'Shade, insulation on the roof and blocks that keep the heat out pay back here. The Warmth and air page shows where to start.' });
  return out;
}

// ---------- water ----------

export interface WaterResult {
  people: number;
  /** Litres a day, and cubic metres a year. */
  day: number;
  year: number;
  /** Roof that rain runs off, m2, and what it brings in a year, m3. */
  roof: number;
  rain: number;
  /** Tanks worth building, m3: on the roof, under the ground and for rain. */
  overhead: number;
  sump: number;
  store: number;
  /** Room for one hour of heavy rain to sink into the ground, m3. */
  pit: number;
  /** Plot that lets rain sink in, share. */
  soft: number;
}

/** Litres for each person and day in a house with flushing toilets, IS 1172. */
export const LITRES = 135;

export function houseWater(ctx: HouseContext, m: Measures): WaterResult {
  const { project } = ctx;
  const people = peopleOf(project, m);
  const climate = climateOf(project);
  const day = people * LITRES;
  const roof = m.roofs.filter((r) => r.pitched).reduce((s, r) => s + r.plan, 0) + m.flat;
  const rain = (roof * climate.rain * 0.85 * 0.9) / 1000;
  const half = (x: number): number => Math.ceil(x * 2) / 2;
  const plot = ringArea(project.site.boundary);
  const hard = m.ground + m.slabs.filter((s) => ['paving', 'driveway', 'porch', 'pool', 'pond'].includes(s.use)).reduce((s, q) => s + q.area, 0);
  return { people, day, year: (day * 365) / 1000, roof, rain, overhead: half(day / 1000), sump: half((day * 2) / 1000), store: Math.min(30, half(Math.min(rain / 8, (day * 45 * 0.5) / 1000))), pit: half(roof * 0.025), soft: plot ? Math.max(0, 1 - hard / plot) : 0 };
}

export function waterFindings(ctx: HouseContext, w: WaterResult): Finding[] {
  const { units } = ctx.project.settings;
  const out: Finding[] = [];
  const share = Math.min(1, w.rain / w.year);
  if (w.roof > 5) out.push({ topic: 'water', tone: share > 0.25 ? 'good' : 'info', ids: [], title: `Rain on the roof could give ${Math.round(share * 100)} % of the water`, text: `${formatArea(w.roof, units, 0)} of roof collect about ${Math.round(w.rain)} m³ a year. A tank of ${w.store} m³ keeps it for the dry weeks, for flushing and the garden; a pit of ${w.pit} m³ lets the rest sink into the ground.`, rule: 'Many Indian cities ask for rainwater harvesting on plots above 100 to 300 m²' });
  const tank = ctx.byKind.item.filter((i) => i.type === 'water-tank' && !i.hidden);
  if (!tank.length) out.push({ topic: 'water', tone: 'info', ids: [], title: 'No water tank on the roof yet', text: `${w.people} people use about ${w.day} litres a day. Plan ${w.overhead} m³ on the roof and ${w.sump} m³ below the ground. You find the tank in the library under Outdoor.` });
  if (w.soft < 0.2) out.push({ topic: 'water', tone: 'info', ids: [], title: `Only ${Math.round(w.soft * 100)} % of the plot lets rain sink in`, text: 'Grass, gravel or pavers with gaps instead of closed paving keep the ground water up and the street dry.' });
  return out;
}

// ---------- carbon ----------

export interface CarbonResult {
  /** Tonnes of CO2 from making and moving what the house is built of. */
  parts: { key: string; name: string; tons: number }[];
  build: number;
  /** Tonnes a year from electricity, with the panels taken off. */
  year: number;
  /** Built-up area, m2. */
  area: number;
}

/** Kilograms of CO2 for a cubic metre of concrete with its cement, and for a kilogram of bars. */
const CONCRETE = 310;
const BARS = 2.3;

export function houseCarbon(ctx: HouseContext, m: Measures, frame: FrameTake, e: EnergyResult): CarbonResult {
  const { project, byKind } = ctx;
  const parts: CarbonResult['parts'] = [];
  const add = (key: string, name: string, kg: number): void => { if (kg > 1) parts.push({ key, name, tons: kg / 1000 }); };
  const stairs = m.stairs.reduce((s, q) => s + q.concrete, 0);
  add('concrete', 'Concrete', (frame.concrete + stairs) * CONCRETE + frame.lean * 180 + m.ground * 24);
  add('steel', 'Steel', (frame.bars + stairs * 95) * BARS + frame.steel * 2.1);
  add('walls', 'Walls and plaster', m.walls.reduce((s, w) => s + w.area * assembly(w.assembly).carbon, 0));
  add('openings', 'Doors and windows', m.holes.reduce((s, h) => s + (h.type === 'void' ? 0 : h.glazed * ((material(h.glass, project).carbon ?? 18) + 26) + (h.width * h.height - h.glazed) * 22), 0));
  add('finishes', 'Floors, tiles and paint', m.finishes.reduce((s, f) => s + f.amount * (material(f.material, project).carbon ?? 6) * (f.where === 'skirting' ? 0.1 : 1), 0));
  add('roof', 'Roof', m.roofs.filter((r) => r.pitched).reduce((s, r) => s + r.area * (18 + (material(r.material, project).carbon ?? 15)), 0) + m.flat * (20 + (project.settings.roofInsulation ?? 0) * 100));
  add('outside', 'Paving and boundary', m.slabs.reduce((s, q) => s + q.area * (material(q.material, project).carbon ?? 6), 0) + m.railings.reduce((s, r) => s + (r.use === 'boundary' ? r.length * r.height * 38 : r.use === 'hedge' ? 0 : r.length * 14), 0));
  // Furniture: roughly a kilogram for every 45 rupees, less for costly pieces.
  add('furniture', 'Furniture', byKind.item.reduce((s, i) => { const d = i.hidden ? undefined : itemDef(i.type); return s + (d && d.group !== 'Plants' && d.group !== 'Vehicles' ? Math.min(420, 4 + d.cost ** 0.75 / 24) : 0); }, 0));
  parts.sort((a, b) => b.tons - a.tons);
  return { parts, build: parts.reduce((s, p) => s + p.tons, 0), year: (Math.max(0, e.total - e.makes) * climateOf(project).grid) / 1000, area: m.builtUp };
}

export function carbonFindings(c: CarbonResult, walls: Finding['fix'], saved: number): Finding[] {
  const out: Finding[] = [];
  if (!c.build) return out;
  const top = c.parts[0]!;
  out.push({ topic: 'carbon', tone: 'info', ids: [], title: `${top.name} ${top.name.endsWith('s') ? 'make' : 'makes'} up ${Math.round((100 * top.tons) / c.build)} % of the carbon in the building`, text: top.key === 'concrete' || top.key === 'steel' ? 'Cement with slag or fly ash (PSC, PPC) cuts it by a quarter to a half. Shorter spans and thinner slabs save both concrete and steel.' : 'Local and natural materials cut it most.' });
  if (walls && saved > 0.5) out.push({ topic: 'carbon', tone: 'info', ids: walls.set?.map((s) => s.id) ?? [], title: `Blocks instead of bricks save ${saved.toFixed(1)} t`, text: 'Aerated concrete blocks need no firing in a kiln and keep the rooms cooler as well.', fix: walls });
  if (c.year > 0.3) out.push({ topic: 'carbon', tone: 'info', ids: [], title: `${Math.round(c.build / c.year)} years of living equal the building itself`, text: `Electricity stands for ${c.year.toFixed(1)} t a year. Solar panels and less need for cooling bring it down.` });
  else out.push({ topic: 'carbon', tone: 'good', ids: [], title: 'Living in the house causes hardly any carbon', text: 'The solar panels make nearly all the electricity it needs.' });
  return out;
}
