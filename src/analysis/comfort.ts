import type { HouseContext } from '@/build/house';
import { resolveRef } from '@/build/house';
import { assembly, assemblyThickness, uValue } from '@/catalog/assemblies';
import { type ClimateZone, climateOf } from '@/catalog/climate';
import { glassFacts } from '@/catalog/glass';
import { material } from '@/catalog/materials';
import { isBedroom, roomSpec } from '@/catalog/rooms';
import { formatArea, formatSmall } from '@/model/units';
import type { Id, Project, RoomType, Vec3 } from '@/model/types';
import { sunDirection, sunPosition } from '@/render/sky';
import { type Finding, listed } from './findings';
import { type LightResult, reflectance } from './light';
import type { Measures, RoomFact } from './measure';

/* Warmth, cooling and fresh air. */

export interface RoomComfort {
  id: Id;
  /** Heat to be taken out on the hottest afternoon, W, and what it is made of. */
  load: number;
  parts: { sun: number; glass: number; walls: number; roof: number; air: number; people: number };
  /** Sizes of the air conditioners it needs, in tons of cooling. Empty where nobody would put one. */
  ac: number[];
  /** Windows that open, as a share of the floor. */
  opens: number;
  /** Air can blow through: it can come in on one side and leave on another. */
  cross: boolean;
}

export interface ComfortResult {
  zone: ClimateZone;
  rooms: RoomComfort[];
  /** Heat through walls and windows in the cooling season for each square metre of the outside, W/m2, as the energy code for homes works it out. Null where it does not apply. */
  retv: number | null;
  /** Parts of it: walls, glass and sun through the glass. */
  retvParts: [number, number, number];
  /** Heat transfer of the roof and of each kind of outside wall, W/m2K. */
  roofU: number;
  wallU: { assembly: string; name: string; u: number; area: number }[];
  /** Window area over outside wall area. */
  glassShare: number;
  /** Share of the floor that windows have to open to. */
  opensWanted: number;
  /** All rooms with a cooler together: heat to take out, W. */
  load: number;
}

/** Openable windows for each square metre of floor, Energy Conservation and Sustainable Building Code for homes, 2024. */
export const OPENS_WANTED: Record<ClimateZone, number> = { composite: 0.125, 'hot-dry': 0.1, 'warm-humid': 0.1666, temperate: 0.125, cold: 0.0833 };
export const RETV_LIMIT = 15;
export const ROOF_U_LIMIT = 1.2;
const RETV: Partial<Record<ClimateZone, [number, number, number]>> = { composite: [6.06, 1.85, 68.99], 'hot-dry': [6.06, 1.85, 68.99], 'warm-humid': [5.15, 1.31, 65.21], temperate: [3.38, 0.37, 63.69] };
/** How much each side of the house counts: north, north-east and on round the compass. */
const SIDE_NORTH = [0.55, 0.829, 1.155, 1.211, 1.089, 1.202, 1.143, 0.821];
const SIDE_SOUTH = [0.659, 0.906, 1.155, 1.125, 0.966, 1.124, 1.156, 0.908];
const COOLED = new Set<RoomType>(['living', 'dining', 'family', 'master', 'bedroom', 'kids', 'guest', 'study', 'library', 'theatre', 'gym', 'bar', 'dressing', 'other']);
const SIZES = [0.8, 1, 1.5, 2];
/** Heat that one ton of cooling takes away, W. */
const TON = 3517;

/** Units on the market that together take this heat away. */
function coolers(load: number): number[] {
  const t = load / TON;
  if (t <= 2.1) return [SIZES.find((s) => s * 1.06 >= t) ?? 2];
  const n = Math.ceil(t / 2.1);
  return Array.from({ length: n }, () => SIZES.find((s) => s * 1.06 >= t / n) ?? 2);
}

/** Heat transfer of the flat roofs with the insulation the user has chosen. */
export function flatRoofU(p: Project): number {
  return 1 / (1 / uValue(assembly('roof-rcc')) + (p.settings.roofInsulation ?? 0) / 0.034);
}

export function houseComfort(ctx: HouseContext, m: Measures, light: LightResult): ComfortResult {
  const { project } = ctx;
  const { settings } = project;
  const climate = climateOf(project);
  const free = new Map(light.holes.map((h) => [h.id, h.free]));
  const flatU = flatRoofU(project);
  const pitchedU = uValue(assembly('roof-pitched'));
  const pitched = m.roofs.filter((r) => r.pitched).reduce((s, r) => s + r.plan, 0);
  const roofU = m.flat + pitched > 0 ? (m.flat * flatU + pitched * pitchedU) / (m.flat + pitched) : flatU;

  // A clear day in the middle of May, every hour from nine to seven. In the southern half of the world summer is in December.
  const day = settings.place.lat < 0 ? 350 : settings.place.lat > 35 ? 190 : 140;
  const hours = Array.from({ length: 11 }, (_, i) => 9 + i).map((h) => {
    const at = sunPosition(settings.place.lat, { day, hour: h });
    const up = Math.max(0, Math.sin((at.altitude * Math.PI) / 180));
    const beam = up > 0.02 ? 950 * Math.exp(-0.21 / up) : 0;
    return { dir: sunDirection(at, settings.north), beam, up, air: climate.hot - 5 * (1 - Math.cos(((h - 15) * Math.PI) / 12)) };
  });
  const onWall = (h: (typeof hours)[number], out: { x: number; y: number }): number => h.beam * Math.max(0, h.dir[0] * out.x - h.dir[2] * out.y);
  const INSIDE = 25;
  // Outside walls remember the last hours, so their share of the sun is that of the day so far.
  const facing = (bearing: number): Vec3 => { const a = ((bearing + settings.north) * Math.PI) / 180; return [Math.sin(a), 0, Math.cos(a)]; };

  const outside = new Map<string, number>();
  const dark = (ref: string): number => { let v = outside.get(ref); if (v === undefined) outside.set(ref, (v = 1 - reflectance(material(ref, project).color))); return v; };
  const wallTone = dark(resolveRef(project, project.facade.wall));

  const rooms = m.rooms.filter((r) => !r.open).map((r): RoomComfort => {
    const own = m.outer.filter((w) => w.room === r.id);
    const holes = m.holes.filter((h) => h.bearing !== null && h.sides.includes(r.id));
    const cooled = COOLED.has(r.type) && r.area > 4;
    const persons = r.type === 'theatre' ? r.area / 3 : ['living', 'dining', 'family'].includes(r.type) ? Math.min(8, Math.max(3, r.area / 6)) : r.type === 'gym' ? 3 : r.type === 'study' || r.type === 'dressing' ? 1 : 2;
    let best: RoomComfort['parts'] = { sun: 0, glass: 0, walls: 0, roof: 0, air: 0, people: 0 };
    let load = -1;
    for (const [i, h] of hours.entries()) {
      const past = hours.slice(Math.max(0, i - 5), i + 1);
      const mean = (f: (q: (typeof hours)[number]) => number): number => past.reduce((s, q) => s + f(q), 0) / past.length;
      const dt = h.air - INSIDE;
      let [sun, glass, walls] = [0, 0, 0];
      for (const q of holes) {
        const g = glassFacts(q.glass, project);
        const before = hours[Math.max(0, i - 1)]!;
        const direct = 0.6 * onWall(h, q.out) + 0.4 * onWall(before, q.out);
        // The sky and the ground send warmth too, even into the shade.
        sun += q.glazed * g.heat * (direct * (free.get(q.id) ?? 1) + 70 + 60 * h.up) * 0.78;
        glass += q.width * q.height * (q.glazed > 0.03 ? g.u : 2.6) * dt;
      }
      for (const w of own) {
        const d = facing(w.bearing);
        const heat = mean((q) => q.beam * Math.max(0, q.dir[0] * d[0] - q.dir[2] * d[2]) + 60);
        walls += w.area * uValue(assembly(w.assembly)) * Math.max(0, mean((q) => q.air) - INSIDE + (wallTone * heat) / 23) * 0.85;
      }
      const roofHeat = mean((q) => q.beam * q.up + 90);
      const roof = r.top ? r.area * (pitched > m.flat ? pitchedU : flatU) * Math.max(0, mean((q) => q.air) - INSIDE + (0.6 * roofHeat) / 23 - 3) * 0.8 : 0;
      const damp = climate.zone === 'warm-humid' ? 2.4 : climate.zone === 'hot-dry' ? 1.1 : 1.6;
      const air = 0.33 * 0.6 * r.area * r.height * dt * damp;
      const people = persons * 125 + r.area * 9;
      const sum = sun + glass + walls + roof + air + people;
      if (sum > load) { load = sum; best = { sun, glass, walls, roof, air, people }; }
    }
    const sides = new Set(holes.filter((h) => h.opens > 0.2).map((h) => Math.round(h.bearing! / 90) % 4));
    const across = m.holes.some((h) => h.bearing === null && h.sides.includes(r.id) && h.type === 'void');
    return { id: r.id, load, parts: best, ac: cooled && climate.warmth > 60 ? coolers(load) : [], opens: holes.reduce((s, h) => s + h.opens, 0) / Math.max(0.1, r.area), cross: sides.size > 1 || (sides.size === 1 && across) };
  });

  // The envelope as the code for homes sees it.
  const factors = RETV[climate.zone];
  const side = Math.abs(settings.place.lat) >= 23.5 ? SIDE_NORTH : SIDE_SOUTH;
  const at = (bearing: number): number => side[Math.round(bearing / 45) % 8]!;
  let [area, walls, glass, sun, windows] = [0, 0, 0, 0, 0];
  for (const w of m.outer) { area += w.area; walls += w.area * uValue(assembly(w.assembly)) * at(w.bearing); }
  for (const h of m.holes) {
    if (h.bearing === null) continue;
    const a = h.width * h.height;
    const g = glassFacts(h.glass, project);
    area += a;
    windows += h.glazed;
    walls += (a - h.glazed) * 2.6 * at(h.bearing);
    glass += h.glazed * g.u * at(h.bearing);
    sun += h.glazed * g.heat * (0.25 + 0.75 * (free.get(h.id) ?? 1)) * at(h.bearing);
  }
  const parts: [number, number, number] = factors && area > 1 ? [(factors[0] * walls) / area, (factors[1] * glass) / area, (factors[2] * sun) / area] : [0, 0, 0];
  const kinds = new Map<string, number>();
  for (const w of m.outer) kinds.set(w.assembly, (kinds.get(w.assembly) ?? 0) + w.area);
  return {
    zone: climate.zone, rooms, retv: factors && area > 1 ? parts[0] + parts[1] + parts[2] : null, retvParts: parts, roofU,
    wallU: [...kinds].sort((a, b) => b[1] - a[1]).map(([id, a]) => ({ assembly: id, name: assembly(id).name, u: uValue(assembly(id)), area: a })),
    glassShare: area > 1 ? windows / area : 0, opensWanted: OPENS_WANTED[climate.zone], load: rooms.reduce((s, r) => s + (r.ac.length ? r.load : 0), 0),
  };
}

/** Outside walls of a kind that lets heat through, changed to one that does not. */
export function betterWalls(ctx: HouseContext, m: Measures, to: string): { id: Id; to: Record<string, unknown> }[] {
  const ids = new Set(m.outer.filter((w) => uValue(assembly(w.assembly)) > 1.1 && !w.assembly.startsWith('glass')).map((w) => w.wallId));
  const thickness = Math.round(assemblyThickness(assembly(to)) * 200) / 200;
  return ctx.byKind.wall.filter((w) => ids.has(w.id) && w.role !== 'glass').map((w) => ({ id: w.id, to: { assembly: to, thickness } }));
}

export function comfortFindings(ctx: HouseContext, m: Measures, c: ComfortResult, name: (id: Id) => string): Finding[] {
  const { project } = ctx;
  const { units } = project.settings;
  const out: Finding[] = [];
  const warm = climateOf(project).warmth > 60;
  const fact = (id: Id): RoomFact => m.rooms.find((r) => r.id === id)!;
  if (warm && m.flat > 5 && flatRoofU(project) > ROOF_U_LIMIT) {
    out.push({
      topic: 'comfort', tone: 'warn', ids: m.rooms.filter((r) => r.top && !r.open).map((r) => r.id), title: 'The flat roof lets the heat in',
      text: `It passes ${flatRoofU(project).toFixed(1)} W for each square metre and degree. ${formatSmall(0.05, units)} of insulation under the tiles brings that down to ${(1 / (1 / flatRoofU(project) + 0.05 / 0.034)).toFixed(1)} and keeps the top floor cooler.`,
      rule: `Energy code for homes, 2024: no more than ${ROOF_U_LIMIT} W/m²K`, fix: { label: `Add ${formatSmall(0.05, units)} of insulation`, settings: { roofInsulation: 0.05 } },
    });
  }
  if (c.retv !== null && warm) {
    const limit = `Energy code for homes, 2024: heat through the walls and windows (RETV) up to ${RETV_LIMIT} W/m²`;
    if (c.retv > RETV_LIMIT) {
      const most = c.retvParts.indexOf(Math.max(...c.retvParts));
      const walls = betterWalls(ctx, m, 'aac-200');
      out.push({
        topic: 'comfort', tone: 'warn', ids: most === 2 ? [] : walls.map((w) => w.id), title: 'Walls and windows let much heat in', rule: limit,
        text: most === 2 ? `${c.retv.toFixed(1)} W come through each square metre, most of it sunshine through the glass. Glass against the sun or deeper sunshades help most.` : `${c.retv.toFixed(1)} W come through each square metre, most of it through the walls. Aerated concrete blocks keep out about three times as much heat as brick, and cost less.`,
        fix: most === 2 ? { label: 'Use double glass against the sun', facade: { glass: 'glass-cool' } } : walls.length ? { label: 'Build outside walls of aerated block', set: walls } : undefined,
      });
    } else out.push({ topic: 'comfort', tone: 'good', ids: [], title: 'Walls and windows keep the heat out well', text: `${c.retv.toFixed(1)} W come through each square metre in the warm months.`, rule: limit });
  }
  const stuffy = c.rooms.filter((r) => roomSpec(fact(r.id).type).habitable && fact(r.id).type !== 'theatre' && r.opens < c.opensWanted * 0.85);
  // Panes that cannot be opened, in the rooms that lack air.
  const shutIn = (list: RoomComfort[]): Measures['holes'] => m.holes.filter((h) => h.bearing !== null && h.type === 'window' && h.opens < 0.05 && list.some((r) => h.sides.includes(r.id)));
  const letOpen = (list: Measures['holes']): Finding['fix'] => (list.length ? { label: list.length > 1 ? `Let ${list.length} fixed windows open` : 'Let the fixed window open', set: list.map((h) => ({ id: h.id, to: { opens: true } })) } : undefined);
  const shut = stuffy.filter((r) => r.opens < 0.005);
  const some = stuffy.filter((r) => r.opens >= 0.005);
  const rule = `Energy code for homes, 2024: windows that open to at least ${(c.opensWanted * 100).toFixed(c.opensWanted > 0.1 && c.opensWanted < 0.16 ? 1 : 0)} % of the floor here`;
  if (shut.length) out.push({ topic: 'comfort', tone: 'bad', ids: shut.map((r) => r.id), title: `No fresh air in ${listed(shut.map((r) => name(r.id)))}`, text: 'There is no window or outside door that can be opened. Add one, or plan a fan that brings in fresh air.', rule, fix: letOpen(shutIn(shut)) });
  if (some.length) {
    out.push({
      topic: 'comfort', tone: 'info', ids: some.map((r) => r.id), title: `Little fresh air in ${listed(some.map((r) => name(r.id)))}`, rule, fix: letOpen(shutIn(some)),
      text: some.slice(0, 4).map((r) => `${name(r.id)}: ${formatArea(r.opens * fact(r.id).area, units)} of windows open, ${formatArea(c.opensWanted * fact(r.id).area, units)} would be good.`).join(' '),
    });
  }
  const steamy = c.rooms.filter((r) => ['bath', 'powder'].includes(fact(r.id).type) && r.opens < 0.005);
  if (steamy.length) out.push({ topic: 'comfort', tone: 'info', ids: steamy.map((r) => r.id), title: `${listed(steamy.map((r) => name(r.id)))} ${steamy.length > 1 ? 'need' : 'needs'} an exhaust fan`, text: 'No window can be opened there. A fan that moves 25 to 40 litres a second through a duct keeps mould away.', fix: letOpen(shutIn(steamy)) });
  const still = c.rooms.filter((r) => isBedroom(fact(r.id).type) && !r.cross && r.opens > 0.005);
  if (still.length && warm) out.push({ topic: 'comfort', tone: 'info', ids: still.map((r) => r.id), title: `Air does not blow through ${listed(still.map((r) => name(r.id)))}`, text: 'All windows are on one side. A second window on another side, or a vent over the door, lets the breeze through at night.' });
  const hot = c.rooms.filter((r) => r.ac.length && r.parts.sun > r.load * 0.45 && r.parts.sun > 900);
  if (hot.length && warm) {
    const panes = m.holes.filter((h) => h.bearing !== null && h.glazed > 0.4 && hot.some((r) => h.sides.includes(r.id)));
    // A deeper shade does little against the low sun of the evening, so windows that have one get better glass.
    const bare = panes.filter((h) => h.type === 'window' && h.shade < 0.3);
    const clear = panes.filter((h) => glassFacts(h.glass, project).heat > 0.45);
    const shade = bare.length > 0;
    out.push({
      topic: 'comfort', tone: 'warn', ids: [...hot.map((r) => r.id), ...(shade ? bare : clear).map((h) => h.id)], title: `The afternoon sun heats up ${listed(hot.map((r) => name(r.id)))}`,
      text: `Sunshine through the glass brings in up to ${(Math.max(...hot.map((r) => r.parts.sun)) / 1000).toFixed(1)} kW there. ${shade ? 'A sunshade over the windows keeps much of it outside.' : clear.length ? 'Double glass against the sun keeps more than half of it outside.' : 'Blinds outside or a tree in front of the windows help further.'}`,
      fix: shade ? { label: `Put sunshades over ${bare.length} window${bare.length > 1 ? 's' : ''}`, set: bare.map((h) => ({ id: h.id, to: { sunshade: 0.6 } })) }
        : clear.length ? { label: `Use glass against the sun in ${clear.length} ${clear.length > 1 ? 'places' : 'place'}`, set: clear.map((h) => ({ id: h.id, to: { glass: 'glass-cool' } })) } : undefined,
    });
  }
  return out;
}
