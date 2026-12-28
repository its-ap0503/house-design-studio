import { type HouseContext, houseContext } from '@/build/house';
import { assembly } from '@/catalog/assemblies';
import { isBedroom, roomSpec } from '@/catalog/rooms';
import type { Quantities } from '@/structure/analyse';
import type { Id, Project } from '@/model/types';
import { formatMoney } from '@/model/units';
import { type HouseAreas, houseAreas } from './areas';
import { type ComfortResult, betterWalls, comfortFindings, houseComfort } from './comfort';
import { type CostResult, type FrameTake, guessFrame, houseCost } from './cost';
import { type EaseResult, easeFindings, houseEase } from './ease';
import { type Finding, type Topic, byTone, listed } from './findings';
import { type CarbonResult, type EnergyResult, type WaterResult, carbonFindings, energyFindings, houseCarbon, houseEnergy, houseWater, waterFindings } from './green';
import { costIdeas } from './ideas';
import { GREY_SKY, type LightResult, darkRoom, houseLight } from './light';
import { type Measures, type RoomFact, measure } from './measure';
import { type PermitResult, housePermit, permitFindings } from './permit';
import { type SoundResult, houseSound, soundFindings } from './sound';
import { type Supply, shareOut } from '@/services/circuits';
import { withPoints } from '@/services/points';
import { type VastuResult, houseVastu, vastuFindings } from './vastu';

/* Everything the app can tell about a house, in one go. */

export interface Insights {
  rooms: RoomFact[];
  /** Name of every room, with its floor where two have the same. */
  names: Record<Id, string>;
  areas: HouseAreas;
  permit: PermitResult;
  frame: FrameTake;
  cost: CostResult;
  light: LightResult;
  comfort: ComfortResult;
  sound: SoundResult;
  ease: EaseResult;
  vastu: VastuResult;
  energy: EnergyResult;
  /** What to ask the electricity company for. */
  supply: Pick<Supply, 'connected' | 'demand' | 'phases' | 'main'>;
  water: WaterResult;
  carbon: CarbonResult;
  findings: Finding[];
}

/** Material of the frame as it has been designed. */
export function frameTake(q: Quantities): FrameTake {
  const sum = (o: Record<string, number>): number => Object.values(o).reduce((s, x) => s + x, 0);
  return { known: true, concrete: sum(q.concrete), bars: sum(q.bars), formwork: q.formwork, digging: q.digging, lean: q.blinding, steel: q.steel };
}

/** Rooms with the same name are told apart by their floor. */
export function roomNames(ctx: Pick<HouseContext, 'levels'>, rooms: readonly RoomFact[]): Record<Id, string> {
  const often = new Map<string, number>();
  for (const r of rooms) often.set(r.name, (often.get(r.name) ?? 0) + 1);
  const used = new Map<string, number>();
  return Object.fromEntries(rooms.map((r) => {
    if (often.get(r.name) === 1) return [r.id, r.name];
    const level = ctx.levels.find((l) => l.id === r.levelId)?.name.toLowerCase() ?? '';
    const floors = new Set(rooms.filter((q) => q.name === r.name).map((q) => q.levelId));
    const base = floors.size > 1 ? `${r.name} (${level})` : r.name;
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    const alike = rooms.filter((q) => q.name === r.name && (floors.size < 2 || q.levelId === r.levelId)).length;
    return [r.id, alike > 1 ? (floors.size > 1 ? `${r.name} ${n} (${level})` : `${r.name} ${n}`) : base];
  }));
}

const lux = (df: number): string => `${Math.round((df / 100) * GREY_SKY / 10) * 10} lux`;

function lightFindings(m: Measures, l: LightResult, name: (id: Id) => string): Finding[] {
  const out: Finding[] = [];
  const type = (id: Id) => m.rooms.find((r) => r.id === id)!.type;
  const rule = 'IS 2440 and SP 41: daylight factors for homes, with 8,000 lux outside';
  const dark = l.rooms.filter(darkRoom);
  const black = dark.filter((r) => r.daylight < 0.05);
  const dim = dark.filter((r) => r.daylight >= 0.05);
  if (black.length) out.push({ topic: 'daylight', tone: 'bad', ids: black.map((r) => r.id), title: `No daylight in ${listed(black.map((r) => name(r.id)))}`, text: 'Rooms to live in need a window. A wall to a brighter room can have a glass panel or a high window instead.', rule });
  if (dim.length) out.push({ topic: 'daylight', tone: 'warn', ids: dim.map((r) => r.id), title: `Not enough daylight in ${listed(dim.map((r) => name(r.id)))}`, text: `${dim.slice(0, 3).map((r) => `${name(r.id)}: ${lux(r.daylight)} on a grey day, ${lux(r.wanted)} wanted.`).join(' ')} Larger or higher windows and light walls help.`, rule });
  const corner = l.rooms.filter((r) => r.wanted > 0.32 && !dark.includes(r) && r.dark < r.wanted * 0.4);
  if (corner.length) out.push({ topic: 'daylight', tone: 'info', ids: corner.map((r) => r.id), title: `Dark corners in ${listed(corner.map((r) => name(r.id)))}`, text: 'There is light enough near the windows but little at the back. A second window, a lighter wall or a mirror carries it further.' });
  if (!dark.length && l.rooms.some((r) => r.wanted > 0.32)) out.push({ topic: 'daylight', tone: 'good', ids: [], title: 'Every room to live in has enough daylight', text: 'Even on a grey day no lamp is needed to read, cook or work.', rule });
  const glare = l.rooms.filter((r) => r.daylight > 9 && roomSpec(type(r.id)).habitable);
  if (glare.length) out.push({ topic: 'daylight', tone: 'info', ids: glare.map((r) => r.id), title: `Very bright: ${listed(glare.map((r) => name(r.id)))}`, text: 'Sheer curtains or blinds keep screens readable and colours from fading.' });

  const none = l.rooms.filter((r) => ['living', 'family', 'master', 'bedroom', 'kids'].includes(type(r.id)) && r.sun[0] < 0.7);
  if (none.length) out.push({ topic: 'sun', tone: 'info', ids: none.map((r) => r.id), title: `Hardly any winter sun in ${listed(none.map((r) => name(r.id)))}`, text: 'On the shortest day the sun stays below an hour in its windows. Rooms to the south get most of it.' });
  const morning = l.rooms.filter((r) => isBedroom(type(r.id)) && r.sun[1] >= 2);
  if (morning.length) out.push({ topic: 'sun', tone: 'good', ids: morning.map((r) => r.id), title: `Sunny bedrooms: ${listed(morning.map((r) => name(r.id)))}`, text: `They have ${Math.min(...morning.map((r) => r.sun[1])).toFixed(0)} hours of sun or more in spring and autumn.` });
  const long = l.rooms.filter((r) => roomSpec(type(r.id)).habitable && r.sun[2] > 7);
  if (long.length) out.push({ topic: 'sun', tone: 'info', ids: long.map((r) => r.id), title: `Long summer sun in ${listed(long.map((r) => name(r.id)))}`, text: `The sun is in the windows for up to ${Math.max(...long.map((r) => r.sun[2])).toFixed(0)} hours on the longest day. Sunshades, trees or a deep balcony keep it off.` });
  return out;
}

/** What is worked out once and does not change with the frame or with rates. */
export interface Looked {
  ctx: HouseContext;
  m: Measures;
  areas: HouseAreas;
  light: LightResult;
  comfort: ComfortResult;
}

export function look(project: Project): Looked {
  const ctx = houseContext(project);
  const m = measure(ctx);
  const light = houseLight(ctx, m);
  return { ctx, m, areas: houseAreas(ctx), light, comfort: houseComfort(ctx, m, light) };
}

export function insights({ ctx, m, areas, light, comfort }: Looked, take: FrameTake | null = null): Insights {
  const { project } = ctx;
  const frame = take ?? guessFrame(m);
  const names = roomNames(ctx, m.rooms);
  const name = (id: Id): string => names[id] ?? 'Room';
  const cost = houseCost(ctx, m, frame);
  const permit = housePermit(ctx, areas);
  const sound = houseSound(ctx, m);
  const ease = houseEase(ctx, m);
  const vastu = houseVastu(ctx, m);
  const energy = houseEnergy(ctx, m, comfort, cost.groups.find((g) => g.id === 'power')?.lines.find((l) => l.key === 'solar')?.rate ?? project.rates.solar);
  const { connected, demand, phases, main } = shareOut(withPoints(ctx));
  const water = houseWater(ctx, m);
  const carbon = houseCarbon(ctx, m, frame, energy);
  const findings: Finding[] = [];
  if (m.builtUp > 1) {
    const { currency } = project.settings;
    const top = cost.groups.filter((g) => g.id !== 'extras' && g.id !== 'furniture').sort((a, b) => b.cost - a.cost).slice(0, 2);
    if (top.length > 1) findings.push({ topic: 'cost', tone: 'info', ids: [], title: `Most of the money goes into ${top[0]!.name.toLowerCase()}`, text: `${formatMoney(top[0]!.cost, currency, { short: true })}, which is ${Math.round((100 * top[0]!.cost) / (cost.build + cost.furniture))} % of everything. Next ${top[1]!.name.includes(' and ') ? 'come' : 'comes'} ${top[1]!.name.toLowerCase()} with ${formatMoney(top[1]!.cost, currency, { short: true })}.` });
    findings.push(...costIdeas(ctx, m, frame, cost.build), ...permitFindings(ctx, areas, permit), ...lightFindings(m, light, name), ...comfortFindings(ctx, m, comfort, name), ...soundFindings(ctx, m, sound, name), ...easeFindings(ctx, m, ease, name));
    if (project.settings.codes === 'IS') findings.push(...vastuFindings(ctx, vastu, name));
    const blocks = betterWalls(ctx, m, 'aac-200');
    const changed = new Set(blocks.map((b) => b.id));
    const saved = ctx.byKind.wall.filter((w) => changed.has(w.id)).reduce((s, w) => { const g = ctx.geoms.find((q) => q.walls.has(w.id))!.walls.get(w.id)!; const holes = g.openings.reduce((q, o) => q + o.width * o.height, 0); return s + Math.max(0, g.length * g.height - holes) * (assembly(w.assembly).carbon - assembly('aac-200').carbon); }, 0) / 1000;
    findings.push(...energyFindings(ctx, energy), ...waterFindings(ctx, water), ...carbonFindings(carbon, blocks.length ? { label: 'Change the outside walls', set: blocks } : undefined, saved));
  }
  findings.sort(byTone);
  return { rooms: m.rooms, names, areas, permit, frame, cost, light, comfort, sound, ease, vastu, energy, supply: { connected, demand, phases, main }, water, carbon, findings };
}

export const findingsOf = (i: Insights, t: Topic): Finding[] => i.findings.filter((f) => f.topic === t);
