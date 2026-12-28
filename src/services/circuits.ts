import type { HouseContext } from '@/build/house';
import { itemDef } from '@/catalog/items';
import { SERVICES } from '@/drawings/services';
import { pointInRegion } from '@/geometry/polygon';
import { dist } from '@/geometry/vec';
import type { Id, ServicePoint, Vec2 } from '@/model/types';

/*
 * Shares the electrical points of a house out over circuits, and works out breakers, wires, the load and the supply. The rules
 * are those of IS 732 and the National Electrical Code of India: lamps, fans and 6 A sockets together on circuits of at most ten
 * points and 800 W, at most two 16 A sockets on one circuit, a circuit of their own for air conditioners, heaters and big machines.
 */

export type CircuitKind = 'light' | 'power' | 'ac' | 'heater' | 'machine' | 'spare';

export interface Circuit {
  /** L1, P2, AC1: written beside its points on the plan. */
  name: string;
  kind: CircuitKind;
  /** What it feeds, in words. */
  feeds: string;
  points: Id[];
  /** How many they count as: small lamps that go on together are one for every six. */
  count: number;
  watts: number;
  /** Breaker, A, and copper wire, mm2. */
  breaker: number;
  wire: number;
}

export interface Board {
  /** The distribution board it stands for, when one is drawn. */
  id: Id | null;
  level: number;
  name: string;
  circuits: Circuit[];
  watts: number;
}

export interface Supply {
  boards: Board[];
  /** Everything switched on at once, W. */
  connected: number;
  /** What is likely to run together, W. */
  demand: number;
  phases: 1 | 3;
  /** Main switch, A. */
  main: number;
  /** Circuit of every point. */
  of: Map<Id, string>;
}

const LIGHT_POINTS = 10;
const LIGHT_WATTS = 800;
const POWER_WATTS = 3000;
/** Small lamps that one switch turns on together count as one point for every six of them. */
const GANG = 6;

export const wattsOf = (s: ServicePoint): number => s.watts ?? SERVICES[s.type].watts ?? 0;

/** Breaker and wire for a load that has a circuit to itself. */
export function sizeFor(watts: number): { breaker: number; wire: number } {
  const amps = watts / 230;
  // A breaker runs warm, so it is not loaded above four fifths.
  if (amps <= 12.8) return { breaker: 16, wire: 2.5 };
  if (amps <= 17) return { breaker: 20, wire: 4 };
  if (amps <= 27) return { breaker: 32, wire: 6 };
  return { breaker: 40, wire: 10 };
}

const MAINS = [25, 32, 40, 63, 80, 100, 125, 160, 200];

/** The room a point serves: the one it is in, or lies nearest to. */
export function roomOf(ctx: HouseContext, level: number, p: Vec2): { id: Id; name: string } | null {
  const g = ctx.geoms[level];
  if (!g) return null;
  const r = g.rooms.find((q) => pointInRegion(p, q.region)) ?? null;
  return r ? { id: r.id, name: r.room?.name ?? 'Room' } : null;
}

export function shareOut(ctx: HouseContext): Supply {
  const boards: Board[] = [];
  const of = new Map<Id, string>();
  const points = ctx.byKind.service.filter((s) => !s.hidden && SERVICES[s.type].group !== 'water');
  const type = (s: ServicePoint): string => { const e = s.serves ? ctx.project.entities[s.serves] : undefined; return e?.kind === 'item' ? e.type : ''; };
  const count = { L: 0, P: 0, AC: 0, WH: 0, M: 0 };
  for (const [level, l] of ctx.levels.entries()) {
    const here = points.filter((s) => s.levelId === l.id);
    if (!here.length) continue;
    const place = (s: ServicePoint): { id: Id; name: string } => roomOf(ctx, level, s.position) ?? { id: 'outside', name: 'Outside' };
    // Rooms one after the other, so that a circuit stays in one part of the floor.
    const order: { id: Id; name: string; all: ServicePoint[]; at: Vec2 }[] = [];
    for (const s of here) {
      const r = place(s);
      const known = order.find((q) => q.id === r.id);
      if (known) known.all.push(s);
      else order.push({ ...r, all: [s], at: s.position });
    }
    const board = here.find((s) => s.type === 'db') ?? null;
    const sorted: typeof order = [];
    let at = board?.position ?? order[0]!.at;
    while (order.length) {
      const i = order.reduce((b, q, k) => (dist(q.at, at) < dist(order[b]!.at, at) ? k : b), 0);
      const next = order.splice(i, 1)[0]!;
      sorted.push(next);
      at = next.at;
    }

    const circuits: Circuit[] = [];
    const add = (key: keyof typeof count, kind: CircuitKind, feeds: string, list: ServicePoint[], size: { breaker: number; wire: number }, n = list.length): void => {
      const name = `${key}${++count[key]}`;
      circuits.push({ name, kind, feeds, points: list.map((s) => s.id), count: n, watts: list.reduce((a, s) => a + wattsOf(s), 0), ...size });
      for (const s of list) of.set(s.id, name);
    };

    let bag: ServicePoint[] = [];
    let rooms: string[] = [];
    let used = 0;
    const close = (): void => {
      if (bag.length) add('L', 'light', `Lights, fans and sockets: ${[...new Set(rooms)].join(', ')}`, bag, { breaker: 10, wire: 1.5 }, Math.max(1, used));
      [bag, rooms, used] = [[], [], 0];
    };
    for (const r of sorted) {
      const small = r.all.filter((s) => ['light-point', 'fan-point', 'exhaust', 'socket', 'tv', 'bell', 'smoke', 'camera'].includes(s.type));
      // Lamps that go on together are one group; everything else counts by itself.
      const lamps = small.filter((s) => s.type === 'light-point' && !s.serves);
      const groups: ServicePoint[][] = [];
      for (let i = 0; i < lamps.length; i += GANG) groups.push(lamps.slice(i, i + GANG));
      // Alarms, cameras and the bell take next to nothing and hang on the lights beside them.
      const tiny = small.filter((s) => ['smoke', 'camera', 'bell', 'tv'].includes(s.type));
      groups.push(...small.filter((s) => !lamps.includes(s) && !tiny.includes(s)).map((s) => [s]));
      for (const g of groups) {
        const w = g.reduce((a, s) => a + wattsOf(s), 0);
        if (used + 1 > LIGHT_POINTS || bag.reduce((a, s) => a + wattsOf(s), 0) + w > LIGHT_WATTS) close();
        bag.push(...g);
        rooms.push(r.name);
        used++;
      }
      if (tiny.length) {
        bag.push(...tiny);
        rooms.push(r.name);
      }
    }
    close();

    const big: ServicePoint[] = [];
    let pair: ServicePoint[] = [];
    let pairRooms: string[] = [];
    const closePair = (): void => {
      if (pair.length) add('P', 'power', `Power sockets: ${[...new Set(pairRooms)].join(', ')}`, pair, { breaker: 20, wire: 4 });
      [pair, pairRooms] = [[], []];
    };
    for (const r of sorted) for (const s of r.all.filter((q) => q.type === 'socket-power')) {
      if (wattsOf(s) > 1600) big.push(s);
      else {
        if (pair.length === 2 || pair.reduce((a, q) => a + wattsOf(q), 0) + wattsOf(s) > POWER_WATTS) closePair();
        pair.push(s);
        pairRooms.push(r.name);
      }
    }
    closePair();
    const nameOf = (s: ServicePoint): string => (type(s) === 'kitchen-run' ? 'Oven' : (itemDef(type(s))?.name ?? 'Machine'));
    for (const s of big) add('M', 'machine', `${nameOf(s)}, ${place(s).name}`, [s], sizeFor(wattsOf(s)));
    for (const s of here.filter((q) => q.type === 'geyser-point')) add('WH', 'heater', `Water heater, ${place(s).name}`, [s], { breaker: 20, wire: 4 });
    for (const s of here.filter((q) => q.type === 'ac-point')) add('AC', 'ac', `Air conditioner, ${place(s).name}`, [s], { breaker: Math.max(20, sizeFor(wattsOf(s)).breaker), wire: Math.max(4, sizeFor(wattsOf(s)).wire) });
    boards.push({ id: board?.id ?? null, level, name: board?.name ?? `${l.name} board`, circuits, watts: circuits.reduce((a, c) => a + c.watts, 0) });
  }

  // What runs at the same time: two thirds of the lamps, the largest of each kind of machine in full and a share of the rest.
  const all = boards.flatMap((b) => b.circuits);
  const some = (kind: CircuitKind, rest: number): number => {
    const w = all.filter((c) => c.kind === kind).flatMap((c) => (kind === 'power' ? c.points.map((id) => wattsOf(ctx.project.entities[id] as ServicePoint)) : [c.watts])).sort((a, b) => b - a);
    return w.reduce((a, x, i) => a + x * (i ? rest : 1), 0);
  };
  const demand = Math.round(all.filter((c) => c.kind === 'light').reduce((a, c) => a + c.watts, 0) * 0.66 + some('power', 0.4) + some('ac', 0.75) + some('heater', 0.5) + some('machine', 0.4));
  // One phase carries a main switch of 40 A with some room to spare.
  const phases = demand > 7400 ? 3 : 1;
  const amps = phases === 1 ? demand / 230 : demand / (Math.sqrt(3) * 415 * 0.9);
  const main = MAINS.find((m) => m >= amps * 1.2) ?? MAINS[MAINS.length - 1]!;
  return { boards, connected: all.reduce((a, c) => a + c.watts, 0), demand, phases, main, of };
}
