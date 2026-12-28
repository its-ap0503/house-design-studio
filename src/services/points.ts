import { type HouseContext, roomSpots } from '@/build/house';
import { roadDirection } from '@/build/site';
import { itemDef, shapeOf } from '@/catalog/items';
import { kitchenPlan } from '@/catalog/items/kitchen';
import { openingStyle } from '@/catalog/openings';
import { isBedroom, roomSpec } from '@/catalog/rooms';
import { SERVICES } from '@/drawings/services';
import type { LevelGeom, RoomGeom, WallFace } from '@/geometry/level';
import { bounds, innerPoint, pointInRegion } from '@/geometry/polygon';
import { add, dist, dot, mad, mul, rad, rotate, sub } from '@/geometry/vec';
import { newId } from '@/model/ids';
import type { Id, Item, Opening, Project, RoomType, ServicePoint, ServiceType, Vec2 } from '@/model/types';
import { Walls, nearestFace } from './walls';

/*
 * Sets out the electrical and water points of a house from its rooms and furniture, the way an electrician and a plumber would
 * mark them on the walls: a switch board where a hand looks for it behind the door, sockets beside beds and desks, a power socket
 * for every machine, taps and waste behind every basin. Heights and distances follow IS 732 and the National Electrical Code.
 */

/** 6 A sockets a room should have, beside those for its machines. */
const SOCKETS: Partial<Record<RoomType, number>> = {
  living: 4, family: 4, dining: 2, master: 3, bedroom: 3, kids: 3, guest: 3, study: 4, library: 3, theatre: 4, gym: 3, bar: 2, foyer: 1, corridor: 1, pooja: 1, utility: 1,
  store: 1, garage: 2, dressing: 1, balcony: 1, terrace: 1, verandah: 1, courtyard: 1, stair: 1, other: 2,
};
/** Rooms whose switches are outside, away from the water or the weather. */
const SWITCHED_OUTSIDE = new Set<RoomType>(['bath', 'powder', 'balcony', 'terrace', 'verandah', 'courtyard']);
const WITH_FAN = new Set<RoomType>(['living', 'dining', 'family', 'master', 'bedroom', 'kids', 'guest', 'study', 'library', 'other']);
/** From which rooms people come in first. */
const COMING_FROM: RoomType[] = ['corridor', 'foyer', 'stair', 'living', 'family', 'dining', 'kitchen', 'verandah', 'other'];
/** Lamps that are plugged in, so they need a socket and no point of their own. */
const PLUGGED = new Set(['floor-lamp', 'table-lamp', 'string-lights']);

/** Machines that need a socket: which kind, how high, and what they draw. */
const MACHINES: Record<string, { type: ServiceType; z: number; watts: number; side?: number }> = {
  fridge: { type: 'socket-power', z: 0.6, watts: 300 }, microwave: { type: 'socket-power', z: 1.1, watts: 1300 }, 'washing-machine': { type: 'socket-power', z: 1.1, watts: 2000, side: 0.25 },
  treadmill: { type: 'socket-power', z: 0.3, watts: 1500 }, inverter: { type: 'socket-power', z: 0.6, watts: 500 }, 'ev-charger': { type: 'socket-power', z: 1.1, watts: 3300 },
  lift: { type: 'socket-power', z: 1.6, watts: 3700 }, jacuzzi: { type: 'socket-power', z: 0.4, watts: 2500 }, aquarium: { type: 'socket', z: 0.3, watts: 100 }, computer: { type: 'socket', z: 0.3, watts: 200 },
  'projector-screen': { type: 'socket', z: 2.2, watts: 300 }, 'dressing-table': { type: 'socket', z: 0.9, watts: 100 }, 'cooking-range': { type: 'socket-power', z: 0.6, watts: 2100 }, recliner: { type: 'socket', z: 0.3, watts: 60 },
};

interface Space {
  g: LevelGeom;
  r: RoomGeom;
  type: RoomType;
  walls: Walls;
  items: Item[];
  /** Lamps and fans that the switches of this room turn on. */
  lights: ServicePoint[];
  doors: { at: Vec2; width: number }[];
}

/** Where a point of an item lies in the house: x to the right along its back, y from its middle towards the back. */
const onItem = (i: Item, x: number, y: number): Vec2 => add(i.position, rotate({ x, y }, rad(i.rotation)));

const isWet = (t: RoomType): boolean => t === 'bath' || t === 'powder';

export function setOutPoints(ctx: HouseContext): ServicePoint[] {
  const { project } = ctx;
  const out: ServicePoint[] = [];
  const put = (levelId: Id, type: ServiceType, position: Vec2, rotation: number, z: number, extra: Partial<ServicePoint> = {}): ServicePoint => {
    const p: ServicePoint = { id: newId('v'), kind: 'service', levelId, type, position, rotation, z: Math.round(z * 100) / 100, auto: true, ...extra };
    out.push(p);
    return p;
  };
  const items = ctx.byKind.item.filter((i) => !i.hidden);
  const doors = ctx.byKind.opening.filter((o) => !o.hidden && o.type !== 'window');
  const spaces: Space[] = ctx.geoms.flatMap((g) => g.rooms.filter((r) => !r.room?.hidden).map((r): Space => {
    const inside = items.filter((i) => i.levelId === g.level.id && pointInRegion(i.position, r.region));
    const swings = doors.filter((o) => o.type === 'door' && g.walls.has(o.wallId)).flatMap((o) => {
      const w = g.walls.get(o.wallId)!;
      const p = mad(w.wall.a, w.dir, o.t);
      const side = o.flipSide ? 1 : -1;
      if (!pointInRegion(mad(p, w.normal, side * (w.half + 0.2)), r.region)) return [];
      const two = openingStyle(o.style).leaves >= 2;
      return (two ? [-1, 1] : [o.flipHand ? 1 : -1]).map((k) => ({ at: mad(mad(p, w.dir, (k * o.width) / 2), w.normal, side * w.half), reach: two ? o.width / 2 : o.width, wallId: o.wallId, middle: p }));
    });
    return { g, r, type: r.room?.roomType ?? 'other', walls: new Walls(g, r.faces, inside, swings), items: inside, lights: [], doors: doors.filter((o) => g.walls.has(o.wallId)).map((o) => { const w = g.walls.get(o.wallId)!; return { at: mad(w.wall.a, w.dir, o.t), width: o.width }; }) };
  }));
  const outer = ctx.geoms.map((g) => new Walls(g, g.groups.flatMap((q) => q.faces).filter((f) => f.space === 'outside'), []));
  // The bell and the camera keep clear of the lamps beside the door.
  for (const i of items) if (itemDef(i.type)?.mount === 'wall') outer[ctx.geoms.findIndex((g) => g.level.id === i.levelId)]?.block(i.position);
  const at = (g: LevelGeom, id: string): Space | undefined => spaces.find((s) => s.g === g && s.r.id === id);
  const top = (s: Space): number => s.g.clearHeight;

  /** Rooms on both sides of a door. */
  const sidesOf = (g: LevelGeom, o: Opening): [string | undefined, string | undefined] => {
    const w = g.walls.get(o.wallId);
    if (!w) return [undefined, undefined];
    const p = mad(w.wall.a, w.dir, o.t);
    const on = (k: number): string | undefined => {
      const q = mad(p, w.normal, k * (w.half + 0.15));
      return g.rooms.find((r) => pointInRegion(q, r.region))?.id;
    };
    return [on(1), on(-1)];
  };
  const ways = ctx.geoms.map((g) => doors.filter((o) => g.walls.has(o.wallId)).map((o) => ({ o, sides: sidesOf(g, o) })));

  /** The place for a hand beside a door: on the side of the handle, in the room the hand is in. */
  const beside = (s: Space, o: Opening, z: number): ReturnType<Walls['near']> => {
    const w = s.g.walls.get(o.wallId)!;
    const hinge = o.flipHand ? 1 : -1;
    const single = o.type === 'door' && openingStyle(o.style).leaves < 2;
    for (const k of single ? [-hinge, hinge] : [1, -1]) {
      const wish = mad(w.wall.a, w.dir, o.t + k * (o.width / 2 + 0.22));
      const spot = s.walls.near(wish, z, { reach: 0.75 });
      if (spot) return spot;
    }
    return s.walls.near(mad(w.wall.a, w.dir, o.t), z, { reach: 2.5 });
  };

  /** The front door: by its style, or the outer door that opens into the hall. */
  const ground = ctx.geoms[0];
  const main = ground ? ways[0]!.filter((q) => q.o.type === 'door' && q.sides.includes(undefined) !== q.sides.every((x) => x === undefined))
    .map((q) => {
      const s = at(ground, (q.sides[0] ?? q.sides[1])!)!;
      const w = ground.walls.get(q.o.wallId)!;
      const front = dot(mad(w.wall.a, w.dir, q.o.t), roadDirection(project.site.roadSide));
      return { ...q, s, rank: (q.o.style.startsWith('main') ? 100 : 0) + (openingStyle(q.o.style).group === 'Garage doors' ? -200 : 0) + (s.type === 'foyer' ? 30 : s.type === 'living' ? 20 : ['corridor', 'verandah', 'dining'].includes(s.type) ? 10 : 0) + front * 0.1 };
    }).sort((a, b) => b.rank - a.rank)[0] : undefined;

  // ---------- lamps and fans ----------

  for (const s of spaces) {
    const { g, r } = s;
    const id = g.level.id;
    const high = top(s);
    for (const i of s.items) {
      const def = itemDef(i.type);
      if (i.type === 'ceiling-fan') s.lights.push(put(id, 'fan-point', i.position, 0, high, { serves: i.id }));
      else if ((def?.group === 'Lighting' && !PLUGGED.has(i.type)) || (i.type === 'bath-mirror' && shapeOf(def!, i).on('lit'))) {
        const hung = def!.mount === 'ceiling';
        s.lights.push(put(id, 'light-point', hung ? i.position : onItem(i, 0, 0), i.rotation, hung ? high : i.z + i.size[2] / 2, { serves: i.id, watts: Math.max(5, Math.round((i.light?.lumens ?? def!.light?.lumens ?? 800) / 90)) }));
      }
    }
    // A spot right beside a lamp of its own would only cost a second hole.
    for (const p of roomSpots(r)) if (!s.lights.some((q) => q.type === 'light-point' && dist(q.position, p) < 0.3)) s.lights.push(put(id, 'light-point', p, 0, high, { watts: 7 }));
    if (r.room?.open === 'below' || (s.type === 'lift' && s.lights.length)) continue;
    const middle = pointInRegion(r.center, r.region) ? r.center : innerPoint(r.region).point;
    if (!s.lights.some((q) => q.type === 'light-point')) {
      const outside = roomSpec(s.type).outdoor || r.room?.open === 'sky';
      const spot = outside ? s.walls.near(middle, 2.1) : null;
      if (spot) s.lights.push(put(id, 'light-point', spot.position, spot.rotation, 2.1));
      else if (!outside) s.lights.push(put(id, 'light-point', middle, 0, high));
    }
    if (WITH_FAN.has(s.type) && r.area > 6 && !s.items.some((i) => i.type === 'ceiling-fan' || i.type === 'ac-split')) {
      // A fan needs its blades clear of the lamp that usually has the middle of the room.
      const b = bounds(r.region.outer);
      const lamp = s.lights.some((q) => dist(q.position, middle) < 0.8);
      const step = lamp ? (b.maxX - b.minX > b.maxY - b.minY ? { x: 1.1, y: 0 } : { x: 0, y: 1.1 }) : { x: 0, y: 0 };
      const p = add(middle, step);
      if (pointInRegion(p, r.region)) s.lights.push(put(id, 'fan-point', p, 0, high));
    }
  }

  // ---------- machines and sockets ----------

  const wired: [Space, Vec2][] = [];
  const socket = (s: Space, type: ServiceType, wish: Vec2, z: number, o: { reach?: number; behind?: boolean; serves?: Id; watts?: number } = {}): ServicePoint | null => {
    const spot = s.walls.near(wish, z, { reach: o.reach ?? 1.6, behind: o.behind ?? true });
    if (!spot) return null;
    if (type === 'socket' || type === 'socket-power') wired.push([s, spot.position]);
    return put(s.g.level.id, type, spot.position, spot.rotation, z, { ...(o.serves ? { serves: o.serves } : {}), ...(o.watts ? { watts: o.watts } : {}) });
  };

  for (const s of spaces) {
    const { g } = s;
    for (const i of s.items) {
      const [w, d] = i.size;
      const back = d / 2;
      const m = MACHINES[i.type];
      if (m) socket(s, m.type, onItem(i, m.side ? w / 2 + m.side : 0, back), m.z, { serves: i.id, watts: m.watts });
      else if (i.type === 'ac-split') socket(s, 'ac-point', onItem(i, w / 2 + 0.12, back), SERVICES['ac-point'].z, { serves: i.id });
      else if (['bed', 'bed-poster', 'bunk-bed', 'diwan'].includes(i.type)) {
        // One on each side, at the height of a bedside table.
        for (const k of [-1, 1]) socket(s, 'socket', onItem(i, k * (w / 2 + 0.28), back), 0.65, { reach: 0.6, serves: i.id });
      } else if (['tv', 'tv-unit', 'tv-wall'].includes(i.type)) {
        if (i.type !== 'tv' || !s.items.some((q) => (q.type === 'tv-unit' || q.type === 'tv-wall') && dist(q.position, i.position) < 0.8)) {
          for (const [k, t] of [['tv', 0], ['socket', 0.28], ['data', -0.28]] as const) socket(s, k, onItem(i, t, back), i.type === 'tv' ? Math.max(0.3, i.z) : 0.45, { serves: i.id, reach: 1 });
        }
      } else if (i.type === 'desk') {
        socket(s, 'socket', onItem(i, 0.15, back), 0.9, { serves: i.id, watts: 200 });
        socket(s, 'data', onItem(i, -0.15, back), 0.9, { serves: i.id });
      } else if (i.type === 'cctv') {
        const spot = outer[ctx.geoms.indexOf(g)]!.near(i.position, i.z, { reach: 0.6, behind: true });
        put(g.level.id, 'camera', spot?.position ?? i.position, spot?.rotation ?? i.rotation, i.z, { serves: i.id });
      }
    }

    // Kitchens: a socket for every stretch of worktop, the oven and the hood on their own.
    const runs = s.items.filter((i) => i.type === 'kitchen-run' || i.type === 'kitchen-island');
    for (const i of runs) {
      const sh = shapeOf(itemDef(i.type)!, i);
      const run = i.type === 'kitchen-run' ? kitchenPlan(sh.w, sh.str('sink'), sh.str('hob'), sh.str('corner')) : { sink: sh.str('kind') === 'sink' ? { x: 0, w: 0.7 } : undefined, hob: sh.str('kind') === 'hob' ? { x: 0, w: 0.7 } : undefined };
      const back = i.size[1] / 2;
      if (run.hob) {
        if (i.type === 'kitchen-run' && sh.on('oven')) socket(s, 'socket-power', onItem(i, run.hob.x, back), 0.4, { serves: i.id, watts: 2100, reach: 0.8 });
        if (i.type === 'kitchen-run' && sh.str('hood') !== 'none') socket(s, 'socket', onItem(i, run.hob.x + 0.15, back), 2.1, { serves: i.id, watts: 200, reach: 0.8 });
        socket(s, 'gas', onItem(i, run.hob.x - 0.3, back), 0.6, { serves: i.id, reach: 0.8 });
      }
      if (i.type !== 'kitchen-run') continue;
      let n = 0;
      for (let x = -sh.w / 2 + 0.35; x <= sh.w / 2 - 0.3; x += 0.15) {
        // Clear of the water and of the flame, and a forearm apart.
        if ((run.sink && Math.abs(x - run.sink.x) < run.sink.w / 2 + 0.2) || (run.hob && Math.abs(x - run.hob.x) < run.hob.w / 2 + 0.2)) continue;
        const p = socket(s, n % 2 ? 'socket' : 'socket-power', onItem(i, x, back), 1.1, { serves: i.id, reach: 0.3 });
        if (!p) continue;
        n++;
        x += 1.05;
      }
    }

    if (isWet(s.type)) {
      const basin = s.items.find((i) => i.type === 'vanity' || i.type === 'basin');
      const wash = s.items.find((i) => i.type === 'shower' || i.type === 'bathtub');
      if (basin) socket(s, 'socket', onItem(basin, basin.size[0] / 2 + 0.2, basin.size[1] / 2), 1.25, { serves: basin.id, reach: 0.7 });
      const heater = s.items.find((i) => i.type === 'geyser');
      if (wash || heater) {
        // Sixty centimetres clear of the spray.
        const wish = heater ? onItem(heater, heater.size[0] / 2 + 0.15, heater.size[1] / 2) : onItem(wash!, -(wash!.size[0] / 2 + 0.7), wash!.size[1] / 2);
        socket(s, 'geyser-point', wish, SERVICES['geyser-point'].z, { reach: 4, ...(heater ? { serves: heater.id } : {}) });
      }
      const wall = s.r.faces.find((f) => g.walls.get(f.wallId)?.wall.role === 'exterior') ?? s.r.faces[0];
      const spot = wall && s.walls.near(mul(add(wall.p0, wall.p1), 0.5), SERVICES.exhaust.z, { behind: true, reach: 3 });
      if (spot) s.lights.push(put(g.level.id, 'exhaust', spot.position, spot.rotation, SERVICES.exhaust.z));
    }
  }
  // What is still missing, spread as far apart as the walls allow.
  for (const s of spaces) {
    const want = s.type === 'corridor' && s.r.area < 4 ? 0 : (SOCKETS[s.type] ?? 0);
    const have = wired.filter(([q]) => q === s).map(([, p]) => p);
    while (have.length < want) {
      const spot = s.walls.farthest(have.length ? have : [s.r.center], 0.3);
      if (!spot) break;
      put(s.g.level.id, 'socket', spot.position, spot.rotation, roomSpec(s.type).outdoor ? 0.6 : 0.3);
      have.push(spot.position);
    }
  }

  // ---------- switches ----------

  const board = (s: Space, o: Opening, links: ServicePoint[]): void => {
    if (!links.length) return;
    const spot = beside(s, o, SERVICES.switch.z);
    if (spot) put(s.g.level.id, 'switch', spot.position, spot.rotation, SERVICES.switch.z, { link: links.map((l) => l.id) });
  };
  for (const [li, g] of ctx.geoms.entries()) for (const s of spaces.filter((q) => q.g === g)) {
    const mine = ways[li]!.filter((q) => q.sides.includes(s.r.id));
    const from = (q: (typeof mine)[number]): Space | undefined => { const other = q.sides.find((x) => x !== s.r.id); return other ? at(g, other) : undefined; };
    const rank = (q: (typeof mine)[number]): number => {
      const o = from(q);
      if (q === main || (main && q.o === main.o)) return -1;
      const i = o ? COMING_FROM.indexOf(o.type) : 50;
      return i < 0 ? (o && isBedroom(o.type) ? 20 : 30) : i;
    };
    const order = [...mine].sort((a, b) => rank(a) - rank(b));
    const door = order[0];
    if (!door) {
      // Open to the next room on one side: the board goes on the nearest wall.
      const spot = s.lights.length ? s.walls.near(s.r.center, SERVICES.switch.z) : null;
      if (spot) put(g.level.id, 'switch', spot.position, spot.rotation, SERVICES.switch.z, { link: s.lights.map((l) => l.id) });
      continue;
    }
    const next = from(door);
    if (SWITCHED_OUTSIDE.has(s.type) && next && !SWITCHED_OUTSIDE.has(next.type)) board(next, door.o, s.lights);
    else board(s, door.o, s.lights);
    // Long passages and stairs are switched from both ends, bedrooms also from the bed.
    const b = bounds(s.r.region.outer);
    if ((s.type === 'corridor' || s.type === 'living') && order.length > 1 && Math.max(b.maxX - b.minX, b.maxY - b.minY) > 6) {
      const p = (q: (typeof mine)[number]): Vec2 => { const w = g.walls.get(q.o.wallId)!; return mad(w.wall.a, w.dir, q.o.t); };
      const far = [...order.slice(1)].filter((q) => from(q)).sort((a, q) => dist(p(q), p(door)) - dist(p(a), p(door)))[0];
      if (far && dist(p(far), p(door)) > 4) board(s, far.o, s.lights);
    }
    const bed = isBedroom(s.type) ? s.items.find((i) => i.type === 'bed' || i.type === 'bed-poster') : undefined;
    if (bed && s.lights.length) {
      const spot = s.walls.near(onItem(bed, bed.size[0] / 2 + 0.28, bed.size[1] / 2), 0.75, { reach: 0.9, behind: true });
      if (spot) put(g.level.id, 'switch', spot.position, spot.rotation, 0.75, { link: s.lights.map((l) => l.id) });
    }
  }

  // Lamps in the garden and on the outer walls are switched from beside the front door.
  for (const [li, g] of ctx.geoms.entries()) {
    const known = new Set(spaces.flatMap((s) => s.items.map((i) => i.id)));
    const lamps = items.filter((i) => i.levelId === g.level.id && !known.has(i.id) && itemDef(i.type)?.group === 'Lighting' && !PLUGGED.has(i.type))
      .map((i) => put(g.level.id, 'light-point', i.position, i.rotation, i.z + i.size[2] / 2, { serves: i.id, watts: Math.max(5, Math.round((i.light?.lumens ?? 500) / 90)) }));
    if (!lamps.length) continue;
    const by = li === 0 && main ? { s: main.s, o: main.o } : ways[li]!.map((q) => ({ s: at(g, q.sides[0] ?? q.sides[1] ?? ''), o: q.o, out: q.sides.includes(undefined) })).filter((q) => q.out && q.s).map((q) => ({ s: q.s!, o: q.o }))[0];
    if (by) board(by.s, by.o, lamps);
  }

  // ---------- board, bell and alarms ----------

  if (main && ground) {
    const w = ground.walls.get(main.o.wallId)!;
    const p = mad(w.wall.a, w.dir, main.o.t);
    const k = main.o.flipHand ? -1 : 1;
    const bell = outer[0]!.near(mad(p, w.dir, k * (main.o.width / 2 + 0.2)), SERVICES.bell.z, { reach: 1.2 });
    if (bell) put(ground.level.id, 'bell', bell.position, bell.rotation, SERVICES.bell.z);
    if (!items.some((i) => i.type === 'cctv')) {
      const eye = outer[0]!.near(mad(p, w.dir, -k * (main.o.width / 2 + 0.5)), SERVICES.camera.z, { reach: 2, behind: true });
      if (eye) put(ground.level.id, 'camera', eye.position, eye.rotation, SERVICES.camera.z);
    }
  }
  let first: Vec2 | null = main && ground ? (() => { const w = ground.walls.get(main.o.wallId)!; return mad(w.wall.a, w.dir, main.o.t); })() : null;
  for (const g of ctx.geoms) {
    const here = spaces.filter((s) => s.g === g && s.r.room?.open !== 'sky');
    const wish = first ?? here[0]?.r.center;
    if (!wish) continue;
    const kinds: RoomType[] = ['foyer', 'corridor', 'stair', 'utility', 'store', 'family', 'living', 'dining'];
    for (const s of [...here].filter((q) => kinds.includes(q.type)).sort((a, b) => kinds.indexOf(a.type) - kinds.indexOf(b.type)).concat(here)) {
      const spot = s.walls.near(wish, SERVICES.db.z, {});
      if (!spot) continue;
      put(g.level.id, 'db', spot.position, spot.rotation, SERVICES.db.z);
      first = spot.position;
      break;
    }
    for (const s of here) if (['corridor', 'stair', 'living', 'family', 'kitchen'].includes(s.type) && s.r.area > 3 && s.r.room?.open !== 'below') {
      const middle = pointInRegion(s.r.center, s.r.region) ? s.r.center : innerPoint(s.r.region).point;
      const p = [{ x: 0.7, y: 0 }, { x: 0, y: 0.7 }, { x: -0.7, y: 0 }, { x: 0, y: -0.7 }].map((q) => add(middle, q)).find((q) => pointInRegion(q, s.r.region) && out.every((v) => v.levelId !== g.level.id || dist(v.position, q) > 0.3));
      if (p) put(g.level.id, 'smoke', p, 0, top(s));
    }
  }

  // ---------- water ----------

  const solar = items.some((i) => i.type === 'solar-heater');
  const pipe = (s: Space, type: ServiceType, i: Item, x: number, z: number, y = i.size[1] / 2): void => {
    // Not kept apart from anything: a tap has to be where the basin is. Things in the middle of a room get their pipes through the floor.
    const at = onItem(i, x, y);
    const wall = nearestFace(s.r.faces, at);
    const p = wall && wall.d < 0.35 && type !== 'floor-trap' ? { position: mad(wall.p, wall.n, 0.06), rotation: wall.rotation } : { position: at, rotation: i.rotation };
    put(s.g.level.id, type, p.position, p.rotation, z, { serves: i.id });
  };
  for (const s of spaces) {
    let traps = 0;
    // Without a heater in the room or on the roof a basin has cold water only.
    const warm = solar || out.some((q) => q.type === 'geyser-point' && q.levelId === s.g.level.id && pointInRegion(q.position, s.r.region));
    for (const i of s.items) {
      const w = i.size[0];
      if (i.type === 'wc') { pipe(s, 'water', i, -0.22, 0.25); pipe(s, 'drain', i, 0, 0.15); } else if (i.type === 'vanity' || i.type === 'basin') {
        for (const x of w > 1.35 ? [-w / 4, w / 4] : [0]) { pipe(s, 'water', i, x - 0.1, 0.55); if (warm) pipe(s, 'hot-water', i, x + 0.1, 0.55); pipe(s, 'drain', i, x, 0.5); }
      } else if (i.type === 'shower') { pipe(s, 'water', i, -0.1, 1.1); pipe(s, 'hot-water', i, 0.1, 1.1); pipe(s, 'floor-trap', i, 0, 0, 0); traps++; } else if (i.type === 'bathtub' || i.type === 'jacuzzi') {
        const x = w / 2 - 0.25;
        pipe(s, 'water', i, x - 0.1, 0.6); pipe(s, 'hot-water', i, x + 0.1, 0.6); pipe(s, 'drain', i, x, 0.05);
      } else if (i.type === 'washing-machine') { pipe(s, 'water', i, -0.15, 1); pipe(s, 'drain', i, 0.1, 0.6); } else if (i.type === 'utility-sink') { pipe(s, 'water', i, -0.1, 0.9); pipe(s, 'drain', i, 0.05, 0.4); } else if (i.type === 'kitchen-run' || i.type === 'kitchen-island') {
        const sh = shapeOf(itemDef(i.type)!, i);
        const x = i.type === 'kitchen-run' ? kitchenPlan(sh.w, sh.str('sink'), sh.str('hob'), sh.str('corner')).sink?.x : sh.str('kind') === 'sink' ? 0 : undefined;
        if (x === undefined) continue;
        pipe(s, 'water', i, x - 0.12, 0.5);
        if (solar) pipe(s, 'hot-water', i, x + 0.12, 0.5);
        pipe(s, 'drain', i, x, 0.45);
      }
    }
    const { r, g } = s;
    if (isWet(s.type) && r.area > 1.8) {
      const p = freeCorner(s, 0.35);
      if (p) put(g.level.id, 'floor-trap', p, 0, 0);
    } else if (s.type === 'utility' || roomSpec(s.type).outdoor) {
      // Rain on open floors: one outlet for every forty square metres.
      const n = s.type === 'utility' || r.room?.open !== 'sky' && s.type === 'verandah' ? 1 : Math.min(4, Math.ceil(r.area / 40));
      const used: Vec2[] = [];
      for (let k = 0; k < n; k++) {
        const p = freeCorner(s, 0.3, used);
        if (!p) break;
        used.push(p);
        put(g.level.id, 'floor-trap', p, 0, 0);
      }
      traps += n;
    }
  }
  // A tap for the garden at the front and at the back.
  if (ground) {
    const road = roadDirection(project.site.roadSide);
    const b = bounds(ground.footprint.flatMap((q) => q.outer));
    const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
    const half = Math.abs(road.x) > 0.5 ? (b.maxX - b.minX) / 2 : (b.maxY - b.minY) / 2;
    const side = { x: -road.y, y: road.x };
    const wide = Math.abs(road.x) > 0.5 ? (b.maxY - b.minY) / 2 : (b.maxX - b.minX) / 2;
    for (const k of [1, -1]) {
      const spot = outer[0]!.near(add(mad(c, road, k * half), mul(side, k * wide * 0.8)), 0.5, { behind: true });
      if (spot) put(ground.level.id, 'water', spot.position, spot.rotation, 0.5, { name: 'Garden tap' });
    }
  }
  return out;
}

/** A corner of a room with nothing standing on it, as far as possible from its door: where the floor falls to. */
function freeCorner(s: Space, inset: number, used: readonly Vec2[] = []): Vec2 | null {
  const ring = s.r.region.outer;
  let best: { p: Vec2; v: number } | null = null;
  for (let i = 0; i < ring.length; i++) {
    const q = ring[i]!;
    const a = ring[(i + ring.length - 1) % ring.length]!;
    const b = ring[(i + 1) % ring.length]!;
    const p = add(q, add(mul(sub(a, q), inset / (dist(a, q) || 1)), mul(sub(b, q), inset / (dist(b, q) || 1))));
    if (!pointInRegion(p, s.r.region)) continue;
    const near = Math.min(3, ...s.items.filter((k) => !itemDef(k.type)?.flat && itemDef(k.type)?.mount !== 'ceiling').map((k) => Math.max(0, dist(k.position, p) - Math.min(k.size[0], k.size[1]) / 2)));
    const outside = s.r.faces.some((f) => s.g.walls.get(f.wallId)?.wall.role !== 'interior' && dist(q, f.p0) + dist(q, f.p1) < dist(f.p0, f.p1) + 0.05) ? 0.8 : 0;
    const apart = used.length ? Math.min(...used.map((u) => dist(u, p))) : 0;
    // Nobody should step over it in the doorway or have it under an open door.
    const door = s.doors.some((d) => dist(d.at, p) < d.width + 0.15) ? 1.6 : 0;
    // Under a tub or in the shower, which has one already, it would be of no use.
    const under = s.items.some((k) => { const q = rotate(sub(p, k.position), -rad(k.rotation)); return itemDef(k.type)?.mount !== 'ceiling' && Math.abs(q.x) < k.size[0] / 2 && Math.abs(q.y) < k.size[1] / 2; }) ? 1.2 : 0;
    const v = near + outside + apart * 2 - door - under;
    if (!best || v > best.v) best = { p, v };
  }
  return best?.p ?? null;
}

/** The house with its points, or with those the app would set out when there are none yet. */
export function withPoints(ctx: HouseContext): HouseContext {
  if (ctx.byKind.service.some((s) => SERVICES[s.type].group !== 'water')) return ctx;
  const service = setOutPoints(ctx);
  return { ...ctx, project: { ...ctx.project, entities: { ...ctx.project.entities, ...Object.fromEntries(service.map((s) => [s.id, s])) } }, byKind: { ...ctx.byKind, service } };
}

/** Says in short which rooms, doors and furniture a house has, to notice when points no longer fit it. */
export function pointsMark(p: Project): string {
  let h = 0x811c9dc5;
  const put = (...v: unknown[]): void => {
    const t = JSON.stringify(v);
    for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 0x01000193) >>> 0;
  };
  put(p.site.roadSide, p.levels.map((l) => [l.id, l.height]));
  for (const e of Object.values(p.entities)) {
    if (e.kind === 'wall') put(e.id, e.a, e.b, e.thickness, e.role);
    else if (e.kind === 'opening') put(e.id, e.wallId, e.t, e.width, e.height, e.sill, e.style, e.flipSide, e.flipHand, e.hidden);
    else if (e.kind === 'room') put(e.id, e.roomType, e.open, e.hidden);
    else if (e.kind === 'item') put(e.id, e.type, e.position, e.rotation, e.size, e.options, e.hidden);
  }
  return h.toString(36);
}

/**
 * Puts new points into the project in place of those the app set out before. Points changed or placed by hand stay, and the app
 * does not add a second one beside them. A point that is still wanted keeps its id, so switches go on working their lamps.
 */
export function applyPoints(p: Project, points: readonly ServicePoint[]): void {
  const old = Object.values(p.entities).filter((e): e is ServicePoint => e.kind === 'service');
  const pairs = points.flatMap((n) => old.filter((o) => o.type === n.type && o.levelId === n.levelId && o.serves === n.serves).map((o) => ({ n, o, d: dist(o.position, n.position) })).filter((q) => q.d < (q.n.serves ? 4 : 1.5)));
  const same = new Map<Id, ServicePoint>();
  const used = new Set<Id>();
  for (const { n, o } of pairs.sort((a, b) => a.d - b.d)) {
    if (same.has(n.id) || used.has(o.id)) continue;
    same.set(n.id, o);
    used.add(o.id);
  }
  const byHand = (e: ServicePoint): boolean => !e.auto || Boolean(e.locked);
  for (const e of old) if (!byHand(e)) delete p.entities[e.id];
  for (const n of points) {
    const o = same.get(n.id);
    if (o && byHand(o)) continue;
    const e: ServicePoint = { ...n, id: o?.id ?? n.id };
    if (o?.hidden) e.hidden = true;
    if (n.link) e.link = n.link.map((id) => same.get(id)?.id ?? id);
    p.entities[e.id] = e;
  }
  for (const e of old) if (byHand(e) && e.link?.some((id) => !p.entities[id])) (p.entities[e.id] as ServicePoint).link = e.link.filter((id) => p.entities[id]);
  p.services = { setOutFor: pointsMark(p) };
}
