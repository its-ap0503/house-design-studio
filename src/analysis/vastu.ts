import type { HouseContext } from '@/build/house';
import { bounds, centroid } from '@/geometry/polygon';
import { rad } from '@/geometry/vec';
import type { Id, RoomType, Vec2 } from '@/model/types';
import { type Finding, listed } from './findings';
import { type Measures, bearingOf } from './measure';

/* Vastu: where tradition puts the rooms of a house. Nothing here is a matter of safety or law. */

export const SIDES = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'] as const;
export type Side = (typeof SIDES)[number] | 'middle';
const SHORT: Record<string, Side> = { N: 'north', NE: 'north-east', E: 'east', SE: 'south-east', S: 'south', SW: 'south-west', W: 'west', NW: 'north-west', M: 'middle' };
const sides = (s: string): Side[] => s.split(' ').filter(Boolean).map((k) => SHORT[k]!);

/** Best places, places that are fine, and places to avoid. The rest is neutral. */
const PLACES: Partial<Record<RoomType, { best: Side[]; fine: Side[]; avoid: Side[]; weight: number }>> = {
  kitchen: { best: sides('SE'), fine: sides('NW E S'), avoid: sides('NE SW N M'), weight: 3 },
  master: { best: sides('SW'), fine: sides('S W'), avoid: sides('NE SE M'), weight: 3 },
  bedroom: { best: sides('S W NW'), fine: sides('SW N E'), avoid: sides('NE M'), weight: 1 },
  kids: { best: sides('W NW'), fine: sides('N E S'), avoid: sides('SW SE M'), weight: 1 },
  guest: { best: sides('NW'), fine: sides('N E W S SE'), avoid: sides('SW M'), weight: 1 },
  pooja: { best: sides('NE'), fine: sides('E N W'), avoid: sides('S SW SE'), weight: 3 },
  living: { best: sides('N E NE'), fine: sides('NW W S'), avoid: sides('SW'), weight: 2 },
  family: { best: sides('N E NE'), fine: sides('NW W S M'), avoid: sides('SW'), weight: 1 },
  dining: { best: sides('W E'), fine: sides('N S SE NW M'), avoid: sides('SW'), weight: 1 },
  bath: { best: sides('NW W'), fine: sides('S SE E'), avoid: sides('NE SW M'), weight: 2 },
  powder: { best: sides('NW W'), fine: sides('S SE E'), avoid: sides('NE SW M'), weight: 1 },
  study: { best: sides('W N E NE'), fine: sides('NW S'), avoid: sides('SE M'), weight: 1 },
  library: { best: sides('W N E NE'), fine: sides('NW S'), avoid: sides('SE M'), weight: 1 },
  stair: { best: sides('S W SW'), fine: sides('SE NW'), avoid: sides('NE M'), weight: 2 },
  store: { best: sides('SW W S'), fine: sides('NW SE'), avoid: sides('NE'), weight: 1 },
  garage: { best: sides('NW SE'), fine: sides('N E W S'), avoid: sides('NE SW'), weight: 1 },
  utility: { best: sides('NW SE'), fine: sides('W S E'), avoid: sides('NE SW'), weight: 1 },
};
/** The eight ways a main door can look, by the same measure. */
const DOOR: Record<Side, number> = { north: 1, 'north-east': 1, east: 1, 'south-east': 0.3, south: 0.4, 'south-west': 0, west: 0.7, 'north-west': 0.7, middle: 0.5 };

export interface VastuItem {
  id: Id;
  what: 'room' | 'door' | 'bed' | 'cooking';
  side: Side;
  mark: 'best' | 'fine' | 'neutral' | 'avoid';
  wanted: Side[];
}

export interface VastuResult {
  /** 0 to 100. */
  score: number;
  items: VastuItem[];
  centre: Vec2;
}

export const sideOf = (bearing: number): Side => SIDES[Math.round(bearing / 45) % 8]!;

export function houseVastu(ctx: HouseContext, m: Measures): VastuResult {
  const { project, geoms, byKind } = ctx;
  const { north } = project.settings;
  const items: VastuItem[] = [];
  let [got, most] = [0, 0];
  const add = (i: VastuItem, weight: number, value = i.mark === 'best' ? 1 : i.mark === 'fine' ? 0.8 : i.mark === 'neutral' ? 0.5 : 0): void => { items.push(i); got += value * weight; most += weight; };
  const ring = geoms[0]?.footprint.slice().sort((a, b) => b.outer.length - a.outer.length)[0]?.outer;
  const centre = ring ? centroid(ring) : { x: 0, y: 0 };
  const box = ring ? bounds(ring) : { minX: 0, minY: 0, maxX: 1, maxY: 1 };
  const place = (p: Vec2): Side => {
    const d = { x: p.x - centre.x, y: p.y - centre.y };
    if (Math.abs(d.x) < (box.maxX - box.minX) / 7 && Math.abs(d.y) < (box.maxY - box.minY) / 7) return 'middle';
    return sideOf(bearingOf(d, north));
  };
  for (const r of m.rooms) {
    const t = PLACES[r.type];
    if (!t || r.open) continue;
    const side = place(r.center);
    add({ id: r.id, what: 'room', side, wanted: t.best, mark: t.best.includes(side) ? 'best' : t.fine.includes(side) ? 'fine' : t.avoid.includes(side) ? 'avoid' : 'neutral' }, t.weight);
  }
  // The main door is the widest one that leads from outside into the foyer or a living room.
  const doors = m.holes.filter((h) => h.type === 'door' && h.bearing !== null && h.levelId === project.levels[0]?.id);
  const main = doors.find((h) => h.style.startsWith('main') || h.style === 'pivot') ?? doors.find((h) => m.rooms.some((r) => h.sides.includes(r.id) && (r.type === 'foyer' || r.type === 'living')));
  if (main) {
    const side = sideOf(main.bearing!);
    const v = DOOR[side];
    add({ id: main.id, what: 'door', side, wanted: ['north', 'east', 'north-east'], mark: v >= 1 ? 'best' : v >= 0.6 ? 'fine' : v > 0 ? 'neutral' : 'avoid' }, 3, v);
  }
  // Heads of the beds: anywhere but north. The back of a bed is at its head.
  for (const i of byKind.item) {
    if (i.hidden || !(i.type === 'bed' || i.type === 'bed-poster')) continue;
    const a = rad(i.rotation);
    const side = sideOf(bearingOf({ x: -Math.sin(a), y: Math.cos(a) }, north));
    add({ id: i.id, what: 'bed', side, wanted: ['south', 'east'], mark: side === 'south' || side === 'east' ? 'best' : side === 'north' ? 'avoid' : 'fine' }, 1);
  }
  // Somebody who cooks looks at the wall behind the hob.
  for (const i of byKind.item) {
    if (i.hidden || i.type !== 'kitchen-run' || i.options?.hob === 'none') continue;
    const a = rad(i.rotation);
    const side = sideOf(bearingOf({ x: -Math.sin(a), y: Math.cos(a) }, north));
    add({ id: i.id, what: 'cooking', side, wanted: ['east'], mark: side === 'east' ? 'best' : side === 'south' ? 'avoid' : 'fine' }, 1);
  }
  return { score: most ? Math.round((100 * got) / most) : 0, items, centre };
}

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function vastuFindings(_ctx: HouseContext, v: VastuResult, name: (id: Id) => string): Finding[] {
  const out: Finding[] = [];
  const or = (l: Side[]): string => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} or ${l[l.length - 1]!}`);
  const away = v.items.filter((i) => i.what === 'room' && i.mark === 'avoid');
  for (const i of away) out.push({ topic: 'vastu', tone: 'info', ids: [i.id], title: `${name(i.id)} lies in the ${i.side}${i.side === 'middle' ? ' of the house' : ''}`, text: `Tradition would rather have it in the ${or(i.wanted)}.` });
  const door = v.items.find((i) => i.what === 'door');
  if (door) out.push({ topic: 'vastu', tone: door.mark === 'best' ? 'good' : 'info', ids: [door.id], title: `The main door looks ${door.side}`, text: door.mark === 'best' ? 'North, east and north-east are the most welcome sides.' : 'North, east and north-east are said to be the most welcome sides.' });
  const beds = v.items.filter((i) => i.what === 'bed' && i.mark === 'avoid');
  if (beds.length) out.push({ topic: 'vastu', tone: 'info', ids: beds.map((i) => i.id), title: `${beds.length > 1 ? `${beds.length} beds have their` : 'A bed has its'} head to the north`, text: 'South or east is the advice. Turn the bed if the room allows it.' });
  const cook = v.items.filter((i) => i.what === 'cooking' && i.mark !== 'best');
  if (cook.length) out.push({ topic: 'vastu', tone: 'info', ids: cook.map((i) => i.id), title: `${cap(cook[0]!.side)} is what the cook looks at`, text: 'Tradition has the cook face east.' });
  const right = v.items.filter((i) => i.what === 'room' && i.mark === 'best');
  if (right.length) out.push({ topic: 'vastu', tone: 'good', ids: right.map((i) => i.id), title: `${listed(right.map((i) => name(i.id)))} ${new Set(right.map((i) => i.id)).size > 1 ? 'are' : 'is'} just where tradition wants ${right.length > 1 ? 'them' : 'it'}`, text: 'Keep them there when you change the plan.' });
  return out;
}
