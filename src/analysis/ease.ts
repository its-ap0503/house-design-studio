import type { HouseContext } from '@/build/house';
import { itemDef } from '@/catalog/items';
import { kitchenPlan } from '@/catalog/items/kitchen';
import { openingStyle } from '@/catalog/openings';
import { isBedroom, roomSpec } from '@/catalog/rooms';
import { floorOf } from '@/design/placer';
import { bounds, convexOverlap, orientedRect, pointInRegion } from '@/geometry/polygon';
import { dist, mad, rad, rotate } from '@/geometry/vec';
import { openingFits } from '@/model/edit';
import type { Id, Item, RoomType, Vec2 } from '@/model/types';
import { formatArea, formatLength, formatSmall } from '@/model/units';
import { type Finding, listed } from './findings';
import type { Measures, RoomFact } from './measure';

/* How easy the house is to live in: room sizes, doors, stairs, room to move. */

/** A piece of furniture without the free space people need to use it. */
export interface Tight {
  id: Id;
  room: Id | null;
  levelId: Id;
  /** Free depth in front of it and what is usual, m. */
  free: number;
  wanted: number;
  /** The space itself, for the plan. */
  shape: Vec2[];
  /** What stands in it. */
  by: Id | 'wall';
}

export interface KitchenWork {
  room: Id;
  levelId: Id;
  sink: Vec2;
  hob: Vec2;
  fridge: Vec2;
  /** Round trip between the three, m. */
  way: number;
}

export interface EaseResult {
  tight: Tight[];
  blocked: { door: Id; by: Id; levelId: Id }[];
  /** Rooms that nobody can walk into. */
  shut: Id[];
  kitchens: KitchenWork[];
  /** Narrowest way into the rooms for a wheelchair: doors wide enough and all of them. */
  wide: number;
  doors: number;
  /** Rooms on the ground floor that a wheelchair reaches. */
  level: { bedroom: boolean; bath: boolean };
}

/** Smallest rooms in the National Building Code of India (2016 figures): area m2 and width m. */
const LEAST: Partial<Record<RoomType, [area: number, width: number]>> = {
  living: [9.5, 2.4], master: [9.5, 2.4], bedroom: [7.5, 2.1], kids: [7.5, 2.1], guest: [7.5, 2.1], study: [0, 2.1], family: [9.5, 2.4], dining: [0, 2.1], kitchen: [5, 1.8], bath: [1.8, 1.2], powder: [1.1, 0.9], store: [0, 0],
};
/** Things that are easily pushed aside. */
const LOOSE = new Set(['dining-chair', 'bar-stool', 'pouf', 'bean-bag', 'accent-chair', 'coffee-table', 'side-table', 'nightstand', 'rug', 'armchair', 'lounge-chair', 'laundry-basket', 'swing', 'potted-plant', 'planter', 'floor-lamp', 'bench', 'toy-storage', 'kids-table', 'patio-set']);
const NEEDS = new Set(['wardrobe', 'wc', 'vanity', 'basin', 'kitchen-run', 'kitchen-tall', 'kitchen-base', 'cooking-range', 'fridge', 'washing-machine', 'dressing-table', 'sideboard', 'bookshelf', 'drawers', 'shoe-rack', 'shower', 'bathtub', 'utility-sink', 'desk', 'bed', 'mandir']);

/** Stretches along the front of a piece, one of which has to be free. A shower is entered at one place, of a wide wardrobe only half is opened at a time. */
function stretches(i: Item): [number, number][] {
  const w = i.size[0];
  const wide = i.type === 'shower' || i.type === 'bathtub' ? 0.52 : ['wardrobe', 'bed', 'kitchen-tall', 'kitchen-run'].includes(i.type) ? w / 2 - 0.1 : w;
  if (w < 1.15 || wide >= w) return [[-w / 2 + Math.min(0.15, w * 0.2), w / 2 - Math.min(0.15, w * 0.2)]];
  const n = Math.ceil((w - 0.1 - wide) / 0.12);
  return Array.from({ length: n + 1 }, (_, k): [number, number] => { const x = -w / 2 + 0.05 + ((w - 0.1 - wide) * k) / n; return [x, x + wide]; });
}

/** A rectangle in front of an item, `from` to `to` metres away from it. */
function before(i: Item, from: number, to: number, [x0, x1]: readonly [number, number] = [-i.size[0] / 2, i.size[0] / 2]): Vec2[] {
  const d = i.size[1];
  const a = rad(i.rotation);
  return [[x0, -d / 2 - from], [x1, -d / 2 - from], [x1, -d / 2 - to], [x0, -d / 2 - to]].map(([x, y]) => { const q = rotate({ x: x!, y: y! }, a); return { x: i.position.x + q.x, y: i.position.y + q.y }; }).reverse();
}
/** Floor that a thing takes. Of a tree that is only the trunk. */
const footprint = (i: Item): Vec2[][] => (itemDef(i.type)?.group === 'Plants' && i.size[2] > 1.7 ? [orientedRect(i.position, 0.35, 0.35, rad(i.rotation))] : floorOf(i));
/** Roofs on posts leave the floor free. */
const OVERHEAD = new Set(['pergola', 'parasol', 'string-lights', 'gate', 'play-tent']);
const stands = (i: Item): boolean => { const d = itemDef(i.type); return !i.hidden && Boolean(d) && !d!.flat && !OVERHEAD.has(i.type) && !(i.type === 'shower' && i.options?.style === 'none') && (d!.mount ?? 'floor') === 'floor' && i.z < 0.4 && i.size[2] > 0.25; };

export function houseEase(ctx: HouseContext, m: Measures): EaseResult {
  const { geoms, byKind } = ctx;
  const out: EaseResult = { tight: [], blocked: [], shut: [], kitchens: [], wide: 0, doors: 0, level: { bedroom: false, bath: false } };
  for (const g of geoms) {
    const items = byKind.item.filter((i) => i.levelId === g.level.id && stands(i));
    const shapes = items.map((i) => ({ i, rings: footprint(i) }));
    const walls = [...g.walls.values()].filter((w) => w.wall.role !== 'divider' && !w.wall.hidden);
    for (const { i } of shapes) {
      const want = itemDef(i.type)!.front;
      if (!want || !NEEDS.has(i.type)) continue;
      const room = g.rooms.find((r) => pointInRegion(i.position, r.region));
      if (!room?.room || roomSpec(room.room.roomType).outdoor) continue;
      // Looks further and further away from the piece until something is in the way. Wide things only need a part of it.
      const need = Math.min(want, 0.75);
      let free = 0;
      let by: Id | 'wall' = 'wall';
      for (const way of stretches(i)) for (let d = 0.1; ; d += 0.05) {
        if (d > need + 0.001) { free = need; break; }
        const strip = before(i, d - 0.05, d, way);
        const hit = shapes.find((q) => q.i !== i && !LOOSE.has(q.i.type) && q.rings.some((g) => convexOverlap(strip, g, 0.02)));
        const wall = !hit && strip.some((p) => walls.some((w) => { const s = (p.x - w.wall.a.x) * w.dir.x + (p.y - w.wall.a.y) * w.dir.y; const t = Math.abs((p.x - w.wall.a.x) * w.normal.x + (p.y - w.wall.a.y) * w.normal.y); return t < w.half - 0.01 && s > 0 && s < w.length && !w.openings.some((o) => o.sill < 0.05 && Math.abs(o.t - s) < o.width / 2); }));
        if (hit || wall) { if (d - 0.05 > free || !free) { free = Math.max(free, d - 0.05); by = hit ? hit.i.id : 'wall'; } break; }
      }
      if (free < need - 0.12) out.tight.push({ id: i.id, room: room.id, levelId: g.level.id, free, wanted: need, shape: before(i, 0, need), by });
    }
    // Nothing may stand right behind or before a door.
    for (const w of g.walls.values()) for (const o of w.openings) {
      if (o.hidden || o.type !== 'door' || openingStyle(o.style).group === 'Garage doors') continue;
      const at = { x: w.wall.a.x + w.dir.x * o.t, y: w.wall.a.y + w.dir.y * o.t };
      const wide = openingStyle(o.style).group === 'Glazed doors' && o.width > 1.7;
      const half = Math.min(o.width / 2, wide ? 0.4 : 0.6) - 0.1;
      for (const k of [1, -1]) {
        const far = w.half + (wide ? 0.35 : 0.5);
        const p = (s: number, n: number): Vec2 => ({ x: at.x + w.dir.x * s + w.normal.x * n * k, y: at.y + w.dir.y * s + w.normal.y * n * k });
        const ring = [p(-half, w.half), p(half, w.half), p(half, far), p(-half, far)];
        const hit = shapes.find((q) => !LOOSE.has(q.i.type) && q.rings.some((g) => convexOverlap(k > 0 ? ring : [...ring].reverse(), g, 0.02)));
        if (hit) out.blocked.push({ door: o.id, by: hit.i.id, levelId: g.level.id });
      }
    }
    for (const r of g.rooms) {
      if (r.room?.roomType !== 'kitchen') continue;
      const inside = byKind.item.filter((i) => i.levelId === g.level.id && !i.hidden && pointInRegion(i.position, r.region));
      const at = (i: Item, x: number): Vec2 => { const q = rotate({ x: i.mirrored ? -x : x, y: -i.size[1] / 2 }, rad(i.rotation)); return { x: i.position.x + q.x, y: i.position.y + q.y }; };
      let [sink, hob, fridge]: (Vec2 | null)[] = [null, null, null];
      for (const i of inside) {
        const d = itemDef(i.type);
        const opt = (k: string): string => String(i.options?.[k] ?? d?.options?.[k]?.value ?? 'none');
        if (i.type === 'kitchen-run') {
          const q = kitchenPlan(i.size[0], opt('sink'), opt('hob'), opt('corner'));
          if (q.sink) sink = at(i, q.sink.x);
          if (q.hob) hob = at(i, q.hob.x);
        } else if (i.type === 'kitchen-island') {
          if (opt('kind') === 'sink') sink ??= at(i, 0);
          if (opt('kind') === 'hob') hob ??= at(i, 0);
        } else if (i.type === 'cooking-range') hob = at(i, 0);
        else if (i.type === 'fridge') fridge = at(i, 0);
      }
      if (sink && hob && fridge) out.kitchens.push({ room: r.id, levelId: g.level.id, sink, hob, fridge, way: dist(sink, hob) + dist(hob, fridge) + dist(fridge, sink) });
    }
  }

  // Who can get where: rooms are joined by doors, gaps, drawn lines and stairs.
  const next = new Map<string, Set<string>>();
  const join = (a: string, b: string): void => { for (const [p, q] of [[a, b], [b, a]] as const) { if (!next.has(p)) next.set(p, new Set()); next.get(p)!.add(q); } };
  for (const h of m.holes) if (h.type !== 'window' && h.sill < 0.3) join(...h.sides);
  for (const [k, g] of geoms.entries()) {
    for (const w of g.walls.values()) {
      if (w.wall.role !== 'divider') continue;
      // One line can part more than two rooms, so it is looked at step by step.
      const steps = Math.max(1, Math.round(w.length / 0.5));
      for (let i = 0; i < steps; i++) {
        const c = mad(w.wall.a, w.dir, (w.length * (i + 0.5)) / steps);
        const [a, b] = [0.1, -0.1].map((d) => g.rooms.find((r) => pointInRegion(mad(c, w.normal, d), r.region))?.id);
        if (a && b) join(a, b);
      }
    }
    for (const s of byKind.stair) {
      if (s.levelId !== g.level.id || s.hidden) continue;
      const here = g.rooms.find((r) => pointInRegion(s.position, r.region))?.id ?? 'outside';
      const above = geoms[k + 1];
      // The top of a stair is somewhere near its void on the floor above.
      const box = ctx.voids[k + 1]?.length ? bounds(ctx.voids[k + 1]!.flatMap((r) => r.outer)) : null;
      for (const r of above?.rooms ?? []) { const b = bounds(r.region.outer); if (box && b.minX < box.maxX + 0.3 && b.maxX > box.minX - 0.3 && b.minY < box.maxY + 0.3 && b.maxY > box.minY - 0.3 && (r.room?.roomType === 'stair' || r.room?.roomType === 'corridor' || r.room?.roomType === 'family' || r.room?.roomType === 'living')) join(here, r.id); }
    }
  }
  const seen = new Set(['outside']);
  const todo = ['outside'];
  while (todo.length) for (const n of next.get(todo.pop()!) ?? []) if (!seen.has(n)) { seen.add(n); todo.push(n); }
  // On upper floors only rooms with no opening at all are reported: a stair can end in many ways.
  out.shut = m.rooms.filter((r) => !r.open && r.area > 0.8 && r.type !== 'lift' && (r.ground ? !seen.has(r.id) : !next.has(r.id))).map((r) => r.id);

  const inner = m.holes.filter((h) => h.type === 'door' && !h.sides.includes('outside'));
  out.doors = inner.length;
  out.wide = inner.filter((h) => h.width >= 0.9).length;
  const reach = (types: (t: RoomType) => boolean, least: number): boolean => m.rooms.some((r) => r.ground && types(r.type) && r.width >= least && m.holes.some((h) => h.type !== 'window' && h.sides.includes(r.id) && h.width >= 0.85));
  out.level = { bedroom: reach(isBedroom, 2.6), bath: reach((t) => t === 'bath', 1.5) };
  return out;
}

export function easeFindings(ctx: HouseContext, m: Measures, e: EaseResult, name: (id: Id) => string): Finding[] {
  const { project } = ctx;
  const { units, codes } = project.settings;
  const out: Finding[] = [];
  const L = (x: number): string => formatLength(Math.round(x * 20) / 20, units);
  const thing = (id: Id): string => { const i = project.entities[id]; return i?.kind === 'item' ? (i.name ?? itemDef(i.type)?.name ?? 'Something') : 'Something'; };
  const code = codes === 'IS';

  if (e.shut.length) out.push({ topic: 'ease', tone: 'bad', ids: e.shut, title: `There is no way into ${listed(e.shut.map(name))}`, text: 'Add a door, or a gap in one of the walls.' });
  const small: RoomFact[] = [];
  const snug: RoomFact[] = [];
  for (const r of m.rooms) {
    if (r.open) continue;
    const least = code ? LEAST[r.type] : undefined;
    const s = roomSpec(r.type);
    if (least && (r.area < least[0] * 0.985 || r.width < least[1] - 0.03)) small.push(r);
    else if (s.habitable && (r.area < s.minArea * 0.9 || r.width < s.minWidth - 0.15)) snug.push(r);
  }
  for (const r of small) {
    const [a, w] = LEAST[r.type]!;
    out.push({ topic: 'ease', tone: 'warn', ids: [r.id], levelId: r.levelId, title: `${name(r.id)} is smaller than the building rules ask for`, text: `It has ${formatArea(r.area, units)} and is ${L(r.width)} wide. ${a ? `At least ${formatArea(a, units)} and ` : 'At least '}${L(w)} of width are asked for. The rules of your town have the last word.`, rule: 'National Building Code of India, 2016 figures' });
  }
  if (snug.length) out.push({ topic: 'ease', tone: 'info', ids: snug.map((r) => r.id), title: `${listed(snug.map((r) => name(r.id)))} ${snug.length > 1 ? 'are' : 'is'} rather small`, text: snug.slice(0, 3).map((r) => { const s = roomSpec(r.type); return `${name(r.id)}: ${formatArea(r.area, units)}, ${L(r.width)} wide; ${formatArea(s.minArea, units)} and ${L(s.minWidth)} are comfortable.`; }).join(' ') });

  const low = m.rooms.filter((r) => !r.open && roomSpec(r.type).habitable && r.height < (code ? 2.745 : 2.4));
  if (low.length) out.push({ topic: 'ease', tone: 'warn', ids: low.map((r) => r.id), title: `Low ceilings in ${listed(low.map((r) => name(r.id)))}`, text: `They are ${L(Math.min(...low.map((r) => r.height)))} high. ${L(code ? 2.75 : 2.4)} is the least for rooms to live in${code ? ', or 2.4 m where the room is air-conditioned' : ''}. Raise the floor-to-floor height.`, rule: code ? 'National Building Code of India, 2016 figures' : undefined });

  const inner = m.holes.filter((h) => h.type === 'door' && !h.sides.includes('outside'));
  const typeOf = (id: string): RoomType | null => m.rooms.find((r) => r.id === id)?.type ?? null;
  const wet = (h: (typeof inner)[number]): boolean => h.sides.some((s) => { const t = typeOf(s); return t === 'bath' || t === 'powder' || t === 'store' || t === 'utility' || t === 'pooja' || t === 'dressing'; });
  const narrow = inner.filter((h) => h.width < (wet(h) ? 0.695 : 0.795));
  const widen = (list: typeof inner, to: number): Finding['fix'] => {
    const ok = list.filter((h) => { const w = project.entities[h.wallId]; const o = project.entities[h.id]; return w?.kind === 'wall' && o?.kind === 'opening' && openingFits(project, w, o.t, to, o.id); });
    return ok.length ? { label: ok.length > 1 ? `Make ${ok.length} doors ${L(to)} wide` : `Make it ${L(to)} wide`, set: ok.map((h) => ({ id: h.id, to: { width: to } })) } : undefined;
  };
  if (narrow.length) out.push({ topic: 'ease', tone: 'warn', ids: narrow.map((h) => h.id), title: `${narrow.length > 1 ? `${narrow.length} doors are` : 'One door is'} too narrow`, text: `Furniture and people with bags need ${L(0.9)} to rooms and ${L(0.75)} to bathrooms.`, fix: widen(narrow, 0.9) });
  const slim = inner.filter((h) => !narrow.includes(h) && h.width < 0.89);
  if (slim.length) out.push({ topic: 'ease', tone: 'info', ids: slim.map((h) => h.id), title: `${slim.length} of ${inner.length} inside doors are too narrow for a wheelchair`, text: `${L(0.9)} makes life easier in old age, and for moving furniture.${e.level.bedroom && e.level.bath ? ' The ground floor already has a bedroom and a bathroom that are large enough.' : ''}`, fix: widen(slim, 0.9) });

  for (const s of m.stairs) {
    const bad: string[] = [];
    if (s.riser > 0.1905) bad.push(`steps are ${formatSmall(s.riser, units)} high, ${formatSmall(0.19, units)} is the most`);
    if (s.tread < 0.2495) bad.push(`treads are ${formatSmall(s.tread, units)} deep, ${formatSmall(0.25, units)} is the least`);
    if (s.width < 0.895) bad.push(`the stair is ${L(s.width)} wide, ${L(0.9)} is the least`);
    if (bad.length) { const t = bad.join('; '); out.push({ topic: 'ease', tone: 'warn', ids: [s.id], levelId: s.levelId, title: 'The stairs are hard to climb', text: `${t.charAt(0).toUpperCase()}${t.slice(1)}.`, rule: code ? 'National Building Code of India, 2016 figures, for homes' : undefined }); }
  }
  if (m.stairs.length && !out.some((f) => f.title === 'The stairs are hard to climb')) out.push({ topic: 'ease', tone: 'good', ids: m.stairs.map((s) => s.id), title: 'The stairs are easy to climb', text: `Steps are ${formatSmall(m.stairs[0]!.riser, units)} high and ${formatSmall(m.stairs[0]!.tread, units)} deep.` });
  const weak = m.railings.filter((r) => (r.use === 'balcony' || r.use === 'railing') && r.height < 0.995 && r.style !== 'none');
  if (weak.length) out.push({ topic: 'ease', tone: 'bad', ids: weak.map((r) => r.id), title: 'A railing is too low', text: `Railings at balconies and terraces need at least ${L(1)}, better ${L(1.2)}.`, fix: { label: `Raise to ${L(1.1)}`, set: weak.filter((r) => project.entities[r.id]?.kind === 'railing').map((r) => ({ id: r.id, to: { height: 1.1 } })) } });
  const ground = project.levels[0]?.id;
  const open = m.holes.filter((h) => h.type === 'window' && h.bearing !== null && h.opensFrom < 0.745 && h.opens > 0.1 && h.levelId !== ground && !(project.entities[h.id] as { grille?: boolean }).grille
    // A balcony or terrace before the window catches everybody.
    && !ctx.byKind.slab.some((s) => s.levelId === h.levelId && pointInRegion({ x: h.at.x + h.out.x * 0.5, y: h.at.y + h.out.y * 0.5 }, { outer: s.polygon, holes: [] })));
  if (open.length) out.push({ topic: 'ease', tone: 'warn', ids: open.map((h) => h.id), title: `${open.length} low window${open.length > 1 ? 's' : ''} upstairs that open${open.length > 1 ? '' : 's'}`, text: `A child can climb out where the sill is lower than ${L(0.75)}. Add a grille or a bar, or use panes that stay shut.`, fix: { label: 'Add safety grilles', set: open.map((h) => ({ id: h.id, to: { grille: true } })) } });

  if (e.blocked.length) out.push({ topic: 'ease', tone: 'warn', ids: e.blocked.flatMap((b) => [b.door, b.by]), title: `${listed(e.blocked.map((b) => thing(b.by)))} ${new Set(e.blocked.map((b) => b.by)).size > 1 ? 'stand' : 'stands'} in the way of a door`, text: `Leave at least ${L(0.5)} free on both sides of doors.` });
  if (e.tight.length) out.push({ topic: 'ease', tone: 'info', ids: e.tight.flatMap((t) => [t.id, ...(t.by === 'wall' ? [] : [t.by])]), title: `Little room in front of ${listed(e.tight.map((t) => thing(t.id)))}`, text: e.tight.slice(0, 3).map((t) => `${thing(t.id)}${t.room ? ` in ${name(t.room)}` : ''}: ${L(t.free)} free, ${L(t.wanted)} is comfortable.`).join(' ') });
  for (const k of e.kitchens) {
    if (k.way > 8.2) out.push({ topic: 'ease', tone: 'info', ids: [k.room], levelId: k.levelId, title: `Long ways in ${name(k.room)}`, text: `From the fridge to the sink, the hob and back is ${L(k.way)}. Between ${L(3.6)} and ${L(7.9)} makes cooking easy.` });
    else out.push({ topic: 'ease', tone: 'good', ids: [k.room], levelId: k.levelId, title: `Short ways in ${name(k.room)}`, text: `Fridge, sink and hob are ${L(k.way)} apart, once around.` });
  }
  const beds = m.rooms.filter((r) => isBedroom(r.type)).length;
  const baths = m.rooms.filter((r) => r.type === 'bath').length;
  if (beds > 1 && baths * 2 < beds) out.push({ topic: 'ease', tone: 'info', ids: [], title: 'Few bathrooms', text: `${beds} bedrooms share ${baths || 'no'} bathroom${baths === 1 ? '' : 's'}. One for every two bedrooms avoids queues in the morning.` });
  return out;
}
