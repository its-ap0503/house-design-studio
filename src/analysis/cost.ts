import { climateOf } from '@/catalog/climate';
import { assembly } from '@/catalog/assemblies';
import { itemDef } from '@/catalog/items';
import { material } from '@/catalog/materials';
import { openingStyle } from '@/catalog/openings';
import type { HouseContext } from '@/build/house';
import { SERVICES } from '@/drawings/services';
import type { Id, Project, RailingStyle, ServiceType } from '@/model/types';
import type { Measures } from './measure';

/* What the house costs to build, from its own measurements. Every rate can be changed by the user. */

export type Unit = 'm2' | 'm3' | 'm' | 'kg' | 'no' | 'percent' | 'sum' | 'kw';

/** What the frame takes, from the structure of the house or guessed from its size. */
export interface FrameTake {
  known: boolean;
  concrete: number;
  bars: number;
  formwork: number;
  digging: number;
  lean: number;
  /** Rolled steel, kg. */
  steel: number;
}

export interface CostLine {
  /** Key of the rate, shared by lines that use the same one. */
  key: string;
  name: string;
  unit: Unit;
  amount: number;
  /** Rupees for one unit, as used. */
  rate: number;
  /** Rupees for one unit before the user changed it. */
  usual: number;
  cost: number;
  /** Members to show when the line is picked. */
  ids?: Id[];
}

export type CostGroupId = 'ground' | 'frame' | 'walls' | 'roof' | 'openings' | 'floors' | 'surfaces' | 'stairs' | 'water' | 'power' | 'kitchen' | 'outside' | 'extras' | 'furniture';

export interface CostGroup {
  id: CostGroupId;
  name: string;
  lines: CostLine[];
  cost: number;
}

export interface CostResult {
  groups: CostGroup[];
  /** All that belongs to the house, with fees. */
  build: number;
  furniture: number;
  /** Cost of the house for a square metre of built-up area. */
  perArea: number;
  /** The same for what a builder's quote usually covers: no kitchen, garden, solar panels, air conditioners or fees. */
  quote: number;
  /** Price level against Delhi, as used. */
  level: number;
}

/**
 * Usual rates in rupees with material, labour and tax, for Delhi at the end of 2026. Put together from published dealer prices (ready-mix M25 about
 * 6,050 a cubic metre, Fe 500D bars 62 to 65 a kilogram) and contractors' rates for the work. Finishes, doors and furniture have theirs in the catalogue.
 */
export const RATES: Record<string, { name: string; unit: Unit; rate: number }> = {
  dig: { name: 'Digging the foundations', unit: 'm3', rate: 290 },
  fill: { name: 'Filling up and compacting', unit: 'm3', rate: 430 },
  lean: { name: 'Lean concrete under the footings', unit: 'm3', rate: 6300 },
  termite: { name: 'Protection against termites', unit: 'm2', rate: 95 },
  base: { name: 'Concrete base and damp-proofing under the ground floor', unit: 'm2', rate: 820 },
  concrete: { name: 'Reinforced concrete, placed', unit: 'm3', rate: 7300 },
  bars: { name: 'Steel bars, cut, bent and tied', unit: 'kg', rate: 78 },
  formwork: { name: 'Formwork and props', unit: 'm2', rate: 430 },
  steelwork: { name: 'Steel columns and beams, put up', unit: 'kg', rate: 102 },
  bands: { name: 'Lintels and concrete bands in the walls', unit: 'm', rate: 420 },
  'flat-roof': { name: 'Slope, waterproofing and heat-reflecting tiles', unit: 'm2', rate: 1180 },
  'roof-frame': { name: 'Rafters, boards and gutters of the pitched roof', unit: 'm2', rate: 2100 },
  grille: { name: 'Safety grilles', unit: 'm2', rate: 1650 },
  shade: { name: 'Sunshades over windows', unit: 'm2', rate: 2300 },
  skirting: { name: 'Skirting', unit: 'm', rate: 190 },
  'false-ceiling': { name: 'Shaped ceilings', unit: 'm2', rate: 880 },
  primer: { name: 'Putty and primer on the outside', unit: 'm2', rate: 90 },
  'pipes-bath': { name: 'Pipes, drains and waterproofing of a bathroom', unit: 'no', rate: 46000 },
  'pipes-kitchen': { name: 'Pipes and drains of a kitchen or utility', unit: 'no', rate: 21000 },
  /** These two grow with the house: see where they are used. */
  mains: { name: 'Pump, main pipes, sewer and rainwater pit', unit: 'sum', rate: 40000 },
  wiring: { name: 'Wiring, switches and sockets', unit: 'm2', rate: 900 },
  board: { name: 'Main board, meter and earthing', unit: 'sum', rate: 18000 },
  downlight: { name: 'Recessed lights', unit: 'no', rate: 950 },
  solar: { name: 'Solar panels with inverter', unit: 'kw', rate: 55000 },
  insulation: { name: 'Insulation on the flat roof, for every 50 mm', unit: 'm2', rate: 640 },
  /** Not part of the building: what a kilowatt hour costs at home. */
  tariff: { name: 'Electricity, one unit', unit: 'no', rate: 7.5 },
  pool: { name: 'Pool or pond with pump and filter', unit: 'm3', rate: 21000 },
  permits: { name: 'Permits and connections', unit: 'm2', rate: 620 },
  architect: { name: 'Architect and engineer', unit: 'percent', rate: 5 },
  contractor: { name: "Contractor's management and profit", unit: 'percent', rate: 8 },
  reserve: { name: 'Reserve for surprises', unit: 'percent', rate: 7 },
  delivery: { name: 'Delivery and fitting of the furniture', unit: 'percent', rate: 3 },
};

const RAIL: Record<Exclude<RailingStyle, 'none'>, [name: string, rate: number]> = {
  glass: ['Glass railing', 8800], metal: ['Metal railing', 3100], cable: ['Cable railing', 4600], wood: ['Wooden railing', 3900], baluster: ['Baluster railing', 5200], solid: ['Solid parapet', 2300], mesh: ['Mesh railing', 1900],
};
const FENCE: Record<string, [name: string, rate: number]> = {
  boundary: ['Boundary wall', 4300], fence: ['Fence', 2900], hedge: ['Hedge', 750],
};

/** Rated power of one solar panel, kW. */
export const PANEL_KW = 0.54;

/** Pieces that stay in the house when people move out. */
const FIXED_WATER = new Set(['wc', 'vanity', 'basin', 'bathtub', 'shower', 'jacuzzi', 'geyser', 'utility-sink', 'water-tank', 'solar-heater', 'bath-mirror', 'towel-rail']);
const FIXED_KITCHEN = new Set(['kitchen-run', 'kitchen-island', 'kitchen-tall', 'kitchen-base', 'kitchen-wall', 'bar-counter', 'cooking-range']);
const FIXED_POWER = new Set(['ac-split', 'ac-outdoor', 'inverter', 'cctv', 'ev-charger', 'switchboard', 'lift']);
const GARDEN = new Set(['gate', 'pergola', 'fountain', 'stepping-stones', 'garden-light', 'mailbox', 'pool-ladder']);

/** What the frame of a house of this size usually takes, until its structure has been set out. */
export function guessFrame(m: Measures): FrameTake {
  return { known: false, concrete: m.builtUp * 0.29, bars: m.builtUp * 34, formwork: m.builtUp * 2.45, digging: m.ground * 0.85, lean: m.ground * 0.03, steel: 0 };
}

/** Share of the usual price that a piece of another size costs. */
function sizeShare(type: string, size: readonly number[]): number {
  const d = itemDef(type);
  if (!d) return 1;
  const k = (size[0]! * Math.max(size[1]!, 0.1) * Math.max(size[2]!, 0.1)) / (d.size[0] * Math.max(d.size[1], 0.1) * Math.max(d.size[2], 0.1));
  return Math.min(3, Math.max(0.5, k ** 0.6));
}

export function houseCost(ctx: Pick<HouseContext, 'project' | 'byKind'>, m: Measures, frame: FrameTake): CostResult {
  const { project, byKind } = ctx;
  const own = project.rates;
  const level = own['price-level'] ?? climateOf(project).price;
  const groups: CostGroup[] = [];
  /** `share` tells how the price level of the place works on a rate: things that are shipped cost about the same everywhere. */
  const group = (id: CostGroupId, name: string, lines: (CostLine | null)[]): CostGroup => {
    const kept = lines.filter((l): l is CostLine => l !== null && l.amount > 1e-6);
    const g = { id, name, lines: kept, cost: kept.reduce((s, l) => s + l.cost, 0) };
    if (kept.length) groups.push(g);
    return g;
  };
  const line = (key: string, amount: number, o: { name?: string; unit?: Unit; rate?: number; ids?: Id[]; plain?: boolean } = {}): CostLine => {
    const r = RATES[key];
    const usual = Math.round((o.rate ?? r?.rate ?? 0) * (o.plain ? 1 : level) * 100) / 100;
    const rate = own[key] ?? usual;
    return { key, name: o.name ?? r?.name ?? key, unit: o.unit ?? r?.unit ?? 'no', amount, rate, usual, cost: amount * rate, ids: o.ids };
  };
  const { structure, entities } = project;

  // Under the house and the frame.
  const plinth = Math.max(0.15, project.levels[0]?.elevation ?? 0.45);
  group('ground', 'Ground and foundations', [
    line('dig', frame.digging), line('lean', frame.lean), line('fill', Math.max(0, frame.digging * 0.6 + m.ground * Math.max(0, plinth - 0.15))), line('termite', m.ground), line('base', m.ground),
  ]);
  const stairs = m.stairs.reduce((s, q) => s + q.concrete, 0);
  group('frame', 'Frame and slabs', [
    line('concrete', frame.concrete + stairs, { name: `Reinforced concrete M${structure.concrete}, placed`, rate: RATES.concrete!.rate + (structure.concrete - 25) * 85 }),
    line('bars', frame.bars + stairs * 95), line('formwork', frame.formwork + stairs * 8), line('steelwork', frame.steel),
  ]);
  const masonry = m.walls.filter((w) => !w.assembly.startsWith('glass') && !w.assembly.startsWith('stud'));
  group('walls', 'Walls and plaster', [
    ...m.walls.map((w) => { const a = assembly(w.assembly); return line(`wall:${a.id}`, w.area, { name: a.name, unit: 'm2', rate: a.cost, ids: w.ids }); }),
    line('bands', masonry.reduce((s, w) => s + w.length, 0)),
  ]);
  const pitched = m.roofs.filter((r) => r.pitched);
  const covers = by(pitched, (r) => r.material, (r) => r.area);
  group('roof', 'Roof', [
    line('flat-roof', m.flat), line('insulation', m.flat * ((project.settings.roofInsulation ?? 0) / 0.05)), line('roof-frame', pitched.reduce((s, r) => s + r.area, 0)),
    ...covers.map(([ref, area]) => { const q = material(ref, project); return line(`mat:${ref}`, area, { name: q.name, unit: 'm2', rate: q.cost ?? 1200, ids: pitched.filter((r) => r.material === ref).map((r) => r.id) }); }),
  ]);

  // Doors and windows, all of one kind and nearly one size together.
  const kinds = new Map<string, { name: string; price: number; n: number; ids: Id[] }>();
  for (const h of m.holes) {
    const s = openingStyle(h.style);
    const k = `${s.id}:${h.width.toFixed(1)}×${h.height.toFixed(1)}`;
    const price = Math.round((s.price * Math.max(0.2, (h.width * h.height) / (s.width * s.height)) ** 0.85) / 50) * 50;
    const e = kinds.get(k) ?? { name: `${s.name}, ${h.width.toFixed(1)} × ${h.height.toFixed(1)} m`, price, n: 0, ids: [] };
    e.n++;
    e.ids.push(h.id);
    kinds.set(k, e);
  }
  // The price of a window is with clear glass. Anything better costs its difference.
  const plain = material('glass').cost ?? 0;
  const glazing = by(m.holes.filter((h) => h.glazed > 0.03 && h.glass !== 'glass'), (h) => h.glass, (h) => h.glazed).map(([ref, area]) => { const q = material(ref, project); return line(`glass:${ref}`, area, { name: `Extra for ${q.name.toLowerCase()}`, unit: 'm2', rate: Math.max(0, (q.cost ?? plain) - plain) }); });
  const grilles = byKind.opening.filter((o) => o.grille && !o.hidden);
  group('openings', 'Doors and windows', [
    ...[...kinds].sort((a, b) => b[1].price * b[1].n - a[1].price * a[1].n).map(([k, e]) => line(`open:${k}`, e.n, { name: e.name, unit: 'no', rate: e.price, ids: e.ids })),
    line('grille', grilles.reduce((s, o) => s + o.width * o.height, 0), { ids: grilles.map((o) => o.id) }),
    ...glazing, line('shade', m.holes.reduce((s, h) => s + (h.shade > 0 ? h.shade * (h.width + 0.3) : 0), 0)),
  ]);

  // Finishes, by material.
  const mats = (where: string[], tag: string): CostLine[] => {
    const list = m.finishes.filter((f) => where.includes(f.where));
    // All paints of one finish are one line: their colour does not change the price.
    const keyOf = (ref: string): string => (ref.startsWith('paint:') ? `paint:${ref.split(':')[2] ?? 'matt'}` : ref);
    return by(list, (f) => keyOf(f.material), (f) => f.amount).map(([k, area]) => {
      const paint = k.startsWith('paint:');
      const q = material(paint ? `paint:#ffffff:${k.slice(6)}` : k, project);
      const rooms = [...new Set(list.filter((f) => keyOf(f.material) === k && f.room).map((f) => f.room!))];
      return line(`mat:${k}`, area, { name: `${tag}${paint ? `${k.slice(6) === 'gloss' ? 'High gloss' : cap(k.slice(6))} paint` : q.name}`, unit: 'm2', rate: q.cost ?? 900, ids: rooms });
    }).sort((a, b) => b.cost - a.cost);
  };
  const skirting = m.finishes.filter((f) => f.where === 'skirting').reduce((s, f) => s + f.amount, 0);
  group('floors', 'Floors', [...mats(['floor'], ''), line('skirting', skirting)]);
  const outsidePaint = m.finishes.filter((f) => f.where === 'outside').reduce((s, f) => s + f.amount, 0);
  const design = m.finishes.filter((f) => f.where === 'ceiling-design').reduce((s, f) => s + f.amount, 0);
  group('surfaces', 'Paint, tiles and ceilings', [...mats(['wall', 'dado'], 'Walls: '), ...mats(['ceiling'], 'Ceilings: '), line('false-ceiling', design), ...mats(['outside'], 'Outside: '), line('primer', outsidePaint)]);
  const rails = (uses: string[]): CostLine[] => by(m.railings.filter((r) => uses.includes(r.use) && r.style !== 'none'), (r) => r.style, (r) => r.length)
    .map(([style, l]) => { const [name, rate] = RAIL[style as Exclude<RailingStyle, 'none'>]; return line(`rail:${style}`, l, { name, unit: 'm', rate, ids: m.railings.filter((r) => uses.includes(r.use) && r.style === style).map((r) => r.id) }); });
  group('stairs', 'Stairs and railings', [...mats(['tread'], 'Steps: '), ...rails(['stair', 'balcony', 'railing'])]);

  // Water, power and what is built in.
  const rooms = m.rooms;
  const baths = rooms.filter((r) => r.type === 'bath' || r.type === 'powder');
  const kitchens = rooms.filter((r) => r.type === 'kitchen' || r.type === 'utility');
  const items = byKind.item.filter((i) => !i.hidden && itemDef(i.type));
  const pieces = (keep: (type: string, g: string) => boolean): CostLine[] => {
    const g = new Map<string, { n: number; cost: number; ids: Id[]; name: string }>();
    for (const i of items) {
      const d = itemDef(i.type)!;
      if (!keep(i.type, d.group) || !d.cost) continue;
      const e = g.get(i.type) ?? { n: 0, cost: 0, ids: [], name: d.name };
      e.n++;
      e.cost += d.cost * sizeShare(i.type, i.size);
      e.ids.push(i.id);
      g.set(i.type, e);
    }
    return [...g].map(([type, e]) => line(`item:${type}`, e.n, { name: e.name, unit: 'no', rate: Math.round(e.cost / e.n / 50) * 50, ids: e.ids, plain: true })).sort((a, b) => b.cost - a.cost);
  };
  const wet = baths.length;
  group('water', 'Water and bathrooms', [
    line('pipes-bath', wet, { ids: baths.map((r) => r.id) }), line('pipes-kitchen', kitchens.length, { ids: kitchens.map((r) => r.id) }), line('mains', m.builtUp > 1 ? 1 : 0, { rate: round(RATES.mains!.rate + m.builtUp * 620) }), ...pieces((t) => FIXED_WATER.has(t)),
  ]);
  const indoor = rooms.filter((r) => !r.open);
  const spots = byKind.room.reduce((s, r) => s + (r.ceilingDesign?.downlights ?? 0), 0);
  const panels = m.roofs.reduce((s, r) => s + r.solar, 0);
  // Counted point by point once they are on the plans, and by the floor area before that.
  const points = byKind.service.filter((s) => !s.hidden && SERVICES[s.type].group !== 'water' && s.type !== 'db');
  const wiring = points.length
    ? by(points, (s) => s.type, () => 1).map(([t, n]) => { const q = SERVICES[t as ServiceType]; return line(`point:${t}`, n, { name: `${q.label}, wired`, unit: 'no', rate: q.cost, ids: points.filter((s) => s.type === t).map((s) => s.id) }); }).sort((a, b) => b.cost - a.cost)
    : [line('wiring', indoor.reduce((s, r) => s + r.area, 0))];
  group('power', 'Electricity and lights', [
    ...wiring, line('board', m.builtUp > 1 ? 1 : 0, { rate: round(RATES.board!.rate + m.builtUp * 160) }), line('downlight', spots), ...pieces((t, g) => FIXED_POWER.has(t) || (g === 'Lighting' && !['floor-lamp', 'table-lamp', 'garden-light', 'string-lights'].includes(t))),
    line('solar', panels * PANEL_KW, { ids: m.roofs.filter((r) => r.solar).map((r) => r.id) }),
  ]);
  group('kitchen', 'Kitchen fittings', pieces((t) => FIXED_KITCHEN.has(t)));

  // Around the house.
  const wetSlabs = m.slabs.filter((s) => s.use === 'pool' || s.use === 'pond');
  const paved = m.slabs.filter((s) => ['paving', 'driveway', 'lawn', 'bed', 'gravel', 'deck', 'porch', 'balcony', 'canopy'].includes(s.use));
  const fences = m.railings.filter((r) => r.use === 'boundary' || r.use === 'fence' || r.use === 'hedge');
  group('outside', 'Terraces, garden and boundary', [
    ...by(paved, (s) => s.material, (s) => s.area).map(([ref, area]) => { const q = material(ref, project); return line(`mat:${ref}`, area, { name: q.name, unit: 'm2', rate: q.cost ?? 700, ids: paved.filter((s) => s.material === ref).map((s) => s.id) }); }).sort((a, b) => b.cost - a.cost),
    line('pool', wetSlabs.reduce((s, q) => s + q.area * q.depth, 0), { ids: wetSlabs.map((s) => s.id) }),
    ...by(fences, (r) => r.use, (r) => r.length * (r.use === 'hedge' ? 1 : r.height / 1.5)).map(([use, l]) => { const [name, rate] = FENCE[use]!; return line(`fence:${use}`, l, { name, unit: 'm', rate, ids: fences.filter((r) => r.use === use).map((r) => r.id) }); }),
    ...pieces((t, g) => g === 'Plants' && !['potted-plant', 'hanging-plant', 'planter'].includes(t)), ...pieces((t) => GARDEN.has(t)),
  ]);

  const works = groups.reduce((s, g) => s + g.cost, 0);
  const share = (key: string, base: number): CostLine => { const l = line(key, base / 100, { plain: true }); return l; };
  group('extras', 'Fees and reserve', [share('contractor', works), share('architect', works), line('permits', m.builtUp), share('reserve', works)]);
  const build = groups.reduce((s, g) => s + g.cost, 0);
  const apart = new Set(['solar', 'item:ac-split', 'item:lift', 'item:inverter', 'item:ev-charger']);
  const quoted = groups.filter((g) => g.id !== 'kitchen' && g.id !== 'outside' && g.id !== 'extras').reduce((s, g) => s + g.lines.reduce((q, l) => q + (apart.has(l.key) ? 0 : l.cost), 0), 0) * (1 + (own.contractor ?? RATES.contractor!.rate) / 100);

  const taken = new Set([...FIXED_WATER, ...FIXED_KITCHEN, ...FIXED_POWER, ...GARDEN]);
  const curtains = byKind.opening.filter((o) => o.curtain && o.curtain !== 'none' && !o.hidden && entities[o.wallId]);
  const loose = pieces((t, g) => !taken.has(t) && (g === 'Plants' ? ['potted-plant', 'hanging-plant', 'planter'].includes(t) : g === 'Lighting' ? ['floor-lamp', 'table-lamp', 'garden-light', 'string-lights'].includes(t) : true));
  const blinds = line('curtains', curtains.reduce((s, o) => s + (o.width + 0.4) * (o.curtain === 'drape' || o.curtain === 'sheer' ? 2.5 : o.height + 0.2), 0), { name: 'Curtains and blinds', unit: 'm2', rate: 1500, plain: true, ids: curtains.map((o) => o.id) });
  const sum = [...loose, blinds].reduce((s, l) => s + l.cost, 0);
  const f = group('furniture', 'Furniture and things', [...loose, blinds, share('delivery', sum)]);
  return { groups, build, furniture: f.cost, perArea: m.builtUp ? build / m.builtUp : 0, quote: m.builtUp ? quoted / m.builtUp : 0, level };
}

const round = (x: number): number => Math.round(x / 100) * 100;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Adds amounts up by a key, largest first. */
function by<T>(list: readonly T[], key: (t: T) => string, amount: (t: T) => number): [string, number][] {
  const m = new Map<string, number>();
  for (const t of list) m.set(key(t), (m.get(key(t)) ?? 0) + amount(t));
  return [...m].filter(([, n]) => n > 0.01).sort((a, b) => b[1] - a[1]);
}
