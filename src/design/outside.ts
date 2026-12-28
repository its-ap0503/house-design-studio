import { supportHeight } from '@/build/support';
import { openingStyle } from '@/catalog/openings';
import { type Region, bounds, distanceToRing, offsetRegions, pointInRegion, region, regionArea, simplifyRing, subtract, unionRegions } from '@/geometry/polygon';
import { add, clamp, dist, mad, mul, nearestOnSegment, perp } from '@/geometry/vec';
import { newItem } from '@/model/create';
import { Rng } from '@/model/rng';
import type { Item, MaterialRef, Opening, Slab, SlabUse, Vec2, Vec3, Wall } from '@/model/types';
import { type Shell, rectOf } from './building';
import { houseCamera } from './cameras';
import { carPaint, furnishSlab } from './furnish';
import type { Rect } from './layout';
import { turnTo } from './placer';

/*
 * Everything around a house: gates and walls, drive and paths, terraces with steps, beds, trees and pools,
 * and the features that give each facade style its character.
 */

export interface YardOptions {
  seed: string;
  pool?: boolean;
}

const HALF = 0.115;
const box = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
const wide = (r: Rect): number => r.x1 - r.x0;
const deep = (r: Rect): number => r.y1 - r.y0;

/** A door or window in an outside wall of the ground floor or the floors above, seen from the street or the garden. */
interface Face {
  opening: Opening;
  wall: Wall;
  level: number;
  /** Middle of the opening on the outer face of the wall. */
  at: Vec2;
  out: Vec2;
}

class Yard {
  readonly r: Rng;
  readonly plot: Rect;
  /** Ground that is built on, paved or planted. */
  taken: Region[];
  readonly faces: Face[] = [];
  readonly items: Item[] = [];
  readonly trees: { at: Vec2; r: number }[] = [];
  terrace: Rect[] = [];
  gates: { x: number; w: number; car: boolean }[] = [];
  drive: Rect | null = null;
  path: Rect[] = [];

  constructor(readonly h: Shell, readonly o: YardOptions) {
    this.r = new Rng(`${o.seed}:yard`);
    const b = bounds(h.project.site.boundary);
    this.plot = { x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY };
    const paved = Object.values(h.project.entities).filter((e): e is Slab => e.kind === 'slab' && e.levelId === this.ground && e.use !== 'canopy');
    this.taken = unionRegions([...h.outline[0]!, ...paved.map((s) => region(s.polygon))]);
    for (const e of Object.values(h.project.entities)) {
      if (e.kind !== 'opening') continue;
      const wall = h.project.entities[e.wallId];
      if (wall?.kind !== 'wall' || wall.role !== 'exterior') continue;
      const l = dist(wall.a, wall.b);
      const d = mul({ x: wall.b.x - wall.a.x, y: wall.b.y - wall.a.y }, 1 / l);
      const p = mad(wall.a, d, e.t);
      const level = h.project.levels.findIndex((q) => q.id === wall.levelId);
      const n = perp(d);
      const inside = (q: Vec2): boolean => h.outline[level]!.some((g) => pointInRegion(q, g));
      const [one, two] = [inside(mad(p, n, 0.3)), inside(mad(p, n, -0.3))];
      if (one === two) continue;
      const out = one ? mul(n, -1) : n;
      this.faces.push({ opening: e, wall, level, at: mad(p, out, HALF), out });
    }
  }

  get ground(): string {
    return this.h.project.levels[0]!.id;
  }

  get tier(): Shell['spec']['tier'] {
    return this.h.spec.tier;
  }

  /** Lays something on ground that is still free. Returns the pieces. */
  lay(ring: readonly Vec2[], use: SlabUse, material: MaterialRef, top: number, extra: Partial<Slab> = {}, least = 0.25): Slab[] {
    const plot = region(this.h.project.site.boundary);
    const inPlot = subtract([region(ring)], subtract([region(offsetRegions([plot], 40)[0]!.outer)], [plot]));
    const out: Slab[] = [];
    for (const g of subtract(inPlot, this.taken)) {
      if (regionArea(g) < least) continue;
      out.push(this.h.draft.slab(this.ground, simplifyRing(g.outer), use, material, { top, thickness: 0.08, ...(g.holes.length ? { holes: g.holes } : {}), ...extra }));
    }
    this.taken = unionRegions([...this.taken, ...inPlot]);
    return out;
  }

  /** Puts something down outside. `abs` is its height above the ground, for things that hang on a wall. */
  put(type: string, at: Vec2, rot: number, size?: Vec3, options?: Item['options'], abs?: number, materials?: Item['materials']): Item {
    const f = (v: number): number => Math.round(v * 1000) / 1000;
    const it = newItem(this.ground, type, { x: f(at.x), y: f(at.y) }, ((Math.round(rot) % 360) + 360) % 360, {
      ...(size ? { size: size.map(f) as unknown as Vec3 } : {}), ...(options ? { options } : {}), ...(materials ? { materials } : {}),
    });
    it.id = this.h.draft.id();
    if (abs !== undefined) it.z = f(abs - supportHeight(this.h.project, this.ground, it.position));
    this.h.project.entities[it.id] = it;
    this.items.push(it);
    return it;
  }

  /** Free ground around a point, m. Negative when it is built on. */
  clear(p: Vec2): number {
    let d = Math.min(p.x - this.plot.x0, this.plot.x1 - p.x, p.y - this.plot.y0, this.plot.y1 - p.y);
    for (const g of this.taken) {
      if (pointInRegion(p, g)) return -1;
      d = Math.min(d, distanceToRing(p, g.outer), ...g.holes.map((q) => distanceToRing(p, q)));
    }
    return d;
  }

  /** Distance from the walls of the house, at any floor. */
  toHouse(p: Vec2): number {
    let d = 99;
    for (const floor of this.h.outline) for (const g of floor) d = Math.min(d, pointInRegion(p, g) ? -1 : distanceToRing(p, g.outer));
    return d;
  }
}

// ---------- getting there ----------

function drives(y: Yard): void {
  const { h, r } = y;
  const { outside } = h.spec.facade;
  const garage = y.faces.find((f) => f.level === 0 && openingStyle(f.opening.style).group === 'Garage doors' && f.out.y < -0.5);
  const porch = h.places.find((p) => p.type === 'porch');
  let strip: Rect | null = null;
  if (garage) strip = box(garage.at.x - garage.opening.width / 2 - 0.25, 0, garage.at.x + garage.opening.width / 2 + 0.25, garage.at.y);
  else if (porch) {
    const m = (porch.box.x0 + porch.box.x1) / 2;
    const w = Math.min(6, wide(porch.box) - 0.2);
    strip = box(m - w / 2, 0, m + w / 2, porch.box.y0 - HALF);
  } else if (h.spec.yard.front > 5.4 && h.entry) {
    // A place for a car beside the path to the door.
    const left = h.entry.foot.x > (y.plot.x0 + y.plot.x1) / 2;
    const x = left ? y.plot.x0 + 0.6 : y.plot.x1 - 0.6;
    strip = box(x, 0, left ? x + 2.9 : x - 2.9, Math.min(5.4, h.spec.yard.front - 0.4));
    if (h.entry.foot.x > strip.x0 - 1 && h.entry.foot.x < strip.x1 + 1) strip = null;
  }
  if (strip && deep(strip) > 0.4) {
    y.lay(rectOf(strip), 'driveway', outside.drive, 0.02);
    y.drive = strip;
    y.gates.push({ x: (strip.x0 + strip.x1) / 2, w: clamp(wide(strip), 2.8, 5.6), car: true });
  }
  const { entry } = h;
  if (!entry) return;
  const pw = Math.min({ modest: 1.1, medium: 1.5, luxury: 2.2 }[y.tier], Math.max(1, entry.wide));
  const covered = porch && entry.under === porch && y.drive;
  if (covered) return;
  const { foot, out } = entry;
  const turn = out.y > -0.5;
  const x = turn ? foot.x + out.x * (pw / 2) : foot.x;
  if (turn) y.path.push(box(foot.x - out.x * 0.02, foot.y - pw / 2, foot.x + out.x * pw, foot.y + pw / 2));
  const top = turn ? foot.y : foot.y + 0.02;
  // Paths that end beside the drive join it instead of having a gate of their own.
  const join = y.drive && x + pw / 2 > y.drive.x0 - 1.6 && x - pw / 2 < y.drive.x1 + 1.6;
  const end = join ? Math.max(0.5, Math.min(top - pw, 1.2)) : 0;
  y.path.push(box(x - pw / 2, end, x + pw / 2, top));
  if (join) y.path.push(x < y.drive!.x0 ? box(x - pw / 2, end, y.drive!.x0 + 0.05, end + pw) : box(y.drive!.x1 - 0.05, end, x + pw / 2, end + pw));
  else y.gates.push({ x, w: clamp(pw, 1, 1.6), car: false });
  const stones = !join && !turn && top - end > 2.6 && h.spec.facade.garden === 'lush' && r.chance(0.4);
  if (stones) {
    y.put('stepping-stones', { x, y: top / 2 }, 90, [top - 0.2, Math.min(1.2, pw), 0.04], { shape: r.pick(['slab', 'crazy', 'round']) });
    y.taken = unionRegions([...y.taken, region(rectOf(box(x - pw / 2, end, x + pw / 2, top)))]);
  } else for (const q of y.path) y.lay(rectOf(q), 'paving', outside.paving, 0.028);
}

function walls(y: Yard): void {
  const { h, tier } = { h: y.h, tier: y.tier };
  const { outside, facade } = h.spec.facade;
  const { x0, x1, y1 } = y.plot;
  const front = 0.16;
  const post = 0.36;
  const stops = [...y.gates].sort((a, b) => a.x - b.x);
  const open = outside.fence !== 'solid';
  // Low enough at the street for the house and its garden to be seen.
  const high = open ? { modest: 1.25, medium: 1.4, luxury: 1.5 }[tier] : { modest: 1.05, medium: 1.1, luxury: 1.15 }[tier];
  const gateHigh = open ? high : high + 0.2;
  const left = h.spec.yard.left > 0.25;
  const right = h.spec.yard.right > 0.25;
  const wood = outside.fence === 'wood';
  const extra = { material: wood ? outside.boundary : facade.frame, plinthMaterial: wood ? facade.plinth : outside.boundary, plinth: open ? (wood ? 0.25 : 0.55) : undefined };
  let at = x0 + 0.1;
  const run = (a: number, b: number): void => {
    if (b - a > 0.4) h.draft.railing(y.ground, [{ x: a, y: front }, { x: b, y: front }], 'boundary', outside.fence, high, extra);
  };
  for (const g of stops) {
    run(at, g.x - g.w / 2 - post);
    y.put('gate', { x: g.x, y: front }, 0, [g.w, 0.1, gateHigh], { style: outside.gate, leaves: g.car ? (g.w > 4.4 ? 2 : 2) : 1, posts: true }, undefined, {
      frame: facade.frame, post: wood ? facade.plinth : outside.boundary, infill: /clad|cedar|teak|oak|walnut|wood|corten/.test(facade.accent) ? facade.accent : /clad|teak|oak|walnut|wood/.test(facade.door) ? facade.door : facade.frame,
    });
    at = g.x + g.w / 2 + post;
  }
  run(at, x1 - 0.1);
  const side = { modest: 1.5, medium: 1.7, luxury: 2 }[tier];
  // The side walls are low beside the front garden and higher beside the house.
  const step = Math.min(y1 - 1, h.box.y0 - 0.4);
  const plain = { plinthMaterial: tier === 'luxury' ? outside.boundary : facade.wall };
  const path: Vec2[] = [];
  const tall = step > 1.2;
  if (left) path.push({ x: x0 + 0.1, y: tall ? step : front }, { x: x0 + 0.1, y: y1 - 0.1 });
  else path.push({ x: x0 + 0.1, y: y1 - 0.1 });
  path.push({ x: x1 - 0.1, y: y1 - 0.1 });
  if (right) path.push({ x: x1 - 0.1, y: tall ? step : front });
  h.draft.railing(y.ground, path, 'boundary', wood ? 'wood' : 'solid', side, wood ? extra : plain);
  if (tall) for (const [on, x] of [[left, x0 + 0.1], [right, x1 - 0.1]] as const) if (on) h.draft.railing(y.ground, [{ x, y: front }, { x, y: step - 0.05 }], 'boundary', wood ? 'wood' : open ? outside.fence : 'solid', high, wood || open ? extra : { plinthMaterial: outside.boundary });
  // Name plate and lamps at the gate.
  const main = stops.find((g) => !g.car) ?? stops[0];
  if (main && tier !== 'modest') for (const k of [-1, 1]) y.put('garden-light', { x: main.x + k * (main.w / 2 + 0.7), y: 0.55 }, 0, [0.14, 0.14, 0.6], { style: 'bollard' });
}

// ---------- terraces and steps ----------

const stepsOf = (plinth: number): number => Math.max(0, Math.round(plinth / 0.16) - 1);

function steps(y: Yard, from: Vec2, out: Vec2, w: number, material: MaterialRef): void {
  const { plinth } = y.h.spec;
  const n = stepsOf(plinth);
  const side = perp(out);
  for (let i = 0; i < n; i++) {
    const q = (a: number, s: number): Vec2 => add(mad(from, out, a), mul(side, s));
    const ring = [q(i * 0.3 - 0.01, -w / 2), q((i + 1) * 0.3, -w / 2), q((i + 1) * 0.3, w / 2), q(i * 0.3 - 0.01, w / 2)];
    y.lay(ring, 'porch', material, -0.02 - ((i + 1) * plinth) / (n + 1), { thickness: 0.12, edge: y.h.spec.facade.facade.plinth });
  }
}

function terraces(y: Yard): void {
  const { h, r, tier } = { h: y.h, r: y.r, tier: y.tier };
  const { outside, facade } = h.spec.facade;
  const { plinth } = h.spec;
  const high = (p: Vec2): boolean => supportHeight(h.project, y.ground, p) > plinth - 0.12;
  const doors = y.faces.filter((f) => f.level === 0 && f.opening.type !== 'window' && f.opening !== h.entry?.door && openingStyle(f.opening.style).group !== 'Garage doors' && !high(mad(f.at, f.out, 0.45)));
  const large = doors.filter((f) => f.opening.width >= 1.3);
  const seen = new Set<Face>();
  const mat = tier === 'modest' ? outside.deck : r.pick([outside.deck, outside.deck, /deck/.test(outside.deck) ? 'travertine' : 'deck-teak']);
  const room = (p: Vec2, out: Vec2): number => (out.y > 0.5 ? y.plot.y1 - p.y : out.y < -0.5 ? p.y : out.x > 0.5 ? y.plot.x1 - p.x : p.x - y.plot.x0);
  for (const f of large.sort((a, b) => b.opening.width - a.opening.width)) {
    if (seen.has(f)) continue;
    const level = Math.abs(f.out.y) > 0.5;
    const near = large.filter((q) => !seen.has(q) && q.out.x === f.out.x && q.out.y === f.out.y && Math.abs(level ? q.at.y - f.at.y : q.at.x - f.at.x) < 0.3);
    // Doors in one wall share a terrace when they are not far apart.
    const group = [f];
    for (let again = true; again;) {
      again = false;
      for (const q of near) if (!group.includes(q) && group.some((g) => dist(g.at, q.at) - (g.opening.width + q.opening.width) / 2 < 4)) {
        group.push(q);
        again = true;
      }
    }
    group.forEach((g) => seen.add(g));
    const s = (p: Vec2): number => (level ? p.x : p.y);
    const lo = Math.min(...group.map((g) => s(g.at) - g.opening.width / 2)) - 0.55;
    const hi = Math.max(...group.map((g) => s(g.at) + g.opening.width / 2)) + 0.55;
    const free = room(f.at, f.out) - 0.5 - stepsOf(plinth) * 0.3;
    if (free < 0.9) {
      steps(y, mad(f.at, f.out, 0), f.out, f.opening.width + 0.3, outside.deck);
      continue;
    }
    const d = Math.min(free, y.o.pool && f.out.y > 0.5 ? 3.2 : { modest: 1.3, medium: 2.8, luxury: 4 }[tier]);
    const base = level ? f.at.y : f.at.x;
    const k = level ? f.out.y : f.out.x;
    const ring = level ? rectOf(box(lo, base - k * 0.02, hi, base + k * d)) : rectOf(box(base - k * 0.02, lo, base + k * d, hi));
    const laid = y.lay(ring, 'deck', mat, -0.02, { thickness: 0.15, name: d > 1.8 ? 'Terrace' : '', edge: facade.plinth }).sort((a, b) => regionArea(region(b.polygon)) - regionArea(region(a.polygon)))[0];
    const c = (lo + hi) / 2;
    const edge = level ? { x: c, y: base + k * d } : { x: base + k * d, y: c };
    steps(y, edge, f.out, tier === 'luxury' ? hi - lo : Math.min(hi - lo, 2.6), mat);
    const b = bounds(ring);
    y.terrace.push({ x0: b.minX, y0: b.minY, x1: b.maxX, y1: b.maxY });
    if (laid && d > 1.8 && tier !== 'modest') {
      for (const it of furnishSlab(h.project, laid, 'deck', { style: h.spec.interior, tier, seed: `${y.o.seed}:${laid.id}`, nextId: () => h.draft.id() })) h.project.entities[it.id] = it;
      if (h.spec.facade.features.includes('pergola') && wide(y.terrace.at(-1)!) > 3 && deep(y.terrace.at(-1)!) > 2.4) {
        const t = y.terrace.at(-1)!;
        const m = { x: (t.x0 + t.x1) / 2, y: (t.y0 + t.y1) / 2 };
        const size: Vec3 = [Math.min(9, wide(t) - 0.2), Math.min(6, deep(t) - 0.1), 2.7];
        const it = y.put('pergola', m, 0, size, { style: r.pick(['flat', 'rafter']), curtains: tier === 'luxury' && r.chance(0.4) });
        it.levelId = y.ground;
      }
    }
  }
  // Landings at the kitchen and other small doors.
  for (const f of doors.filter((q) => q.opening.width < 1.3)) {
    const n = stepsOf(plinth);
    const free = room(f.at, f.out) - 0.25;
    const w = f.opening.width + 0.4;
    const side = perp(f.out);
    const q = (a: number, s: number): Vec2 => add(mad(f.at, f.out, a), mul(side, s));
    const d = Math.min(1, free);
    if (d < 0.5) continue;
    y.lay([q(-0.02, -w / 2), q(d, -w / 2), q(d, w / 2), q(-0.02, w / 2)], 'porch', outside.deck, -0.02, { thickness: plinth, edge: facade.plinth });
    if (free > d + n * 0.3) steps(y, q(d, 0), f.out, w, outside.deck);
    else {
      const k = room(q(d / 2, w), side) > room(q(d / 2, -w), mul(side, -1)) ? 1 : -1;
      steps(y, q(d / 2, (k * w) / 2), mul(side, k), d - 0.02, outside.deck);
    }
  }
}

// ---------- water ----------

function pool(y: Yard): void {
  const { h, r } = y;
  const back = Math.max(h.box.y1, ...y.terrace.map((t) => t.y1)) + 0.9;
  const { plot } = y;
  const areas = [box(plot.x0 + 1.2, back, plot.x1 - 1.2, plot.y1 - 1.2), box(plot.x0 + 1.2, h.box.y0, h.box.x0 - 1.2, plot.y1 - 1.2), box(h.box.x1 + 1.2, h.box.y0, plot.x1 - 1.2, plot.y1 - 1.2)]
    .filter((a) => a.x1 > a.x0 && a.y1 > a.y0).sort((a, b) => Math.min(wide(b), deep(b)) * 2 + Math.max(wide(b), deep(b)) - Math.min(wide(a), deep(a)) * 2 - Math.max(wide(a), deep(a)));
  const a = areas[0];
  if (!a || Math.min(wide(a), deep(a)) < 3.6) return;
  const level = wide(a) >= deep(a);
  const [long, short] = level ? [wide(a), deep(a)] : [deep(a), wide(a)];
  const w = clamp(short - 2.6, 2.4, 4.6);
  const l = clamp(long * 0.62, 5, 12);
  if (long < l + 1.6) return;
  const c = { x: (a.x0 + a.x1) / 2, y: (a.y0 + a.y1) / 2 };
  // The sunny side with the loungers is the wider one.
  const k = r.chance(0.5) ? 1 : -1;
  const spare = short - w;
  const shift = level ? { x: k * (long - l) * 0.12, y: spare * 0.24 } : { x: spare * 0.24, y: k * (long - l) * 0.12 };
  const m = add(c, shift);
  const [px, py] = level ? [l, w] : [w, l];
  const water = box(m.x - px / 2, m.y - py / 2, m.x + px / 2, m.y + py / 2);
  const grow = 1.1;
  const deck = level ? box(water.x0 - grow, water.y0 - Math.min(2.4, water.y0 - a.y0), water.x1 + grow, water.y1 + Math.min(1, a.y1 - water.y1)) : box(water.x0 - Math.min(2.4, water.x0 - a.x0), water.y0 - grow, water.x1 + Math.min(1, a.x1 - water.x1), water.y1 + grow);
  const before = y.taken;
  const slab = h.draft.slab(y.ground, rectOf(water), 'pool', r.pick(['mosaic-aqua', 'mosaic-aqua', 'mosaic-deep']), { top: 0, thickness: 0.2, depth: 1.4, edge: r.pick(['travertine', 'granite-white', 'kota']), name: 'Pool' });
  y.taken = unionRegions([...before, ...offsetRegions([region(slab.polygon)], 0.35)]);
  y.lay(rectOf(deck), 'paving', y.h.spec.facade.outside.deck, 0.03);
  // Loungers in a row, facing the water.
  const n = Math.min(4, Math.floor(l / 2.2));
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) / n;
    const at = level ? { x: water.x0 + px * s, y: water.y0 - 1.38 } : { x: water.x0 - 1.38, y: water.y0 + py * s };
    if (level ? water.y0 - a.y0 < 2.2 : water.x0 - a.x0 < 2.2) break;
    if (i % 2 === 1 && n > 2) y.put(i === 1 ? 'parasol' : 'side-table', at, 0, i === 1 ? [2.4, 2.4, 2.5] : [0.45, 0.45, 0.45], i === 1 ? { shape: 'round' } : { style: 'drum' });
    else y.put('lounger', at, level ? 180 : 90, [0.75, 1.95, 0.85]);
  }
  for (const s of [0, 0.5, 1]) for (const v of level ? [deck.y1 - 0.15] : [deck.x1 - 0.15]) y.put('garden-light', level ? { x: deck.x0 + 0.3 + (wide(deck) - 0.6) * s, y: v } : { x: v, y: deck.y0 + 0.3 + (deep(deck) - 0.6) * s }, 0, [0.12, 0.12, 0.5], { style: 'bollard' });
}

// ---------- green ----------

type Plant = [type: string, options: Item['options'], w: number, d: number, h: number];

const SHRUBS: Record<string, readonly Plant[]> = {
  simple: [['shrub', { style: 'flower' }, 0.8, 0.8, 0.75], ['shrub', { style: 'round' }, 0.8, 0.8, 0.8], ['shrub', { style: 'low' }, 0.9, 0.7, 0.4]],
  lush: [['shrub', { style: 'flower' }, 1, 1, 0.95], ['shrub', { style: 'round' }, 1.1, 1.1, 1.1], ['flower-bed', { style: 'mixed' }, 1.4, 0.6, 0.45], ['shrub', { style: 'low' }, 1, 0.8, 0.45], ['flower-bed', { style: 'lavender' }, 1.3, 0.6, 0.55], ['palm', { style: 'areca' }, 1.4, 1.4, 2.2]],
  formal: [['shrub', { style: 'ball' }, 0.8, 0.8, 0.85], ['shrub', { style: 'low' }, 1, 0.7, 0.4], ['shrub', { style: 'ball' }, 0.6, 0.6, 0.62], ['flower-bed', { style: 'lavender' }, 1.5, 0.55, 0.5], ['conifer', { style: 'cone' }, 0.8, 0.8, 2]],
  dry: [['flower-bed', { style: 'grass' }, 1.3, 0.6, 0.7], ['shrub', { style: 'low' }, 0.8, 0.7, 0.4], ['potted-plant', { style: 'cactus', pot: 'round' }, 0.5, 0.5, 1], ['flower-bed', { style: 'lavender' }, 1.3, 0.55, 0.5], ['shrub', { style: 'round' }, 0.7, 0.7, 0.6]],
  tropical: [['banana', {}, 1.9, 1.9, 2.8], ['palm', { style: 'areca' }, 1.6, 1.6, 2.5], ['shrub', { style: 'flower' }, 1, 1, 0.9], ['shrub', { style: 'round' }, 1.1, 1.1, 1], ['flower-bed', { style: 'mixed' }, 1.4, 0.6, 0.45], ['bamboo', {}, 1.8, 0.6, 3.4]],
};

const TREES: Record<string, readonly [string, Item['options'], number, number][]> = {
  simple: [['tree', { style: 'round' }, 3.8, 5.2], ['tree', { style: 'frangipani' }, 3, 3.6], ['tree', { style: 'flower' }, 3.6, 4.8]],
  lush: [['tree', { style: 'round' }, 5, 7], ['tree', { style: 'multi' }, 4.2, 5.4], ['tree', { style: 'flower' }, 4.4, 5.6], ['tree', { style: 'tall' }, 3.4, 8], ['tree', { style: 'frangipani' }, 3.4, 4]],
  formal: [['conifer', { style: 'column' }, 1.2, 4.8], ['tree', { style: 'ball' }, 1.7, 2.8], ['tree', { style: 'tall' }, 3.4, 7.5], ['conifer', { style: 'column' }, 1.2, 5.2]],
  dry: [['tree', { style: 'multi' }, 3.8, 4.6], ['palm', { style: 'fan' }, 3, 5], ['conifer', { style: 'column' }, 1.1, 4.6], ['tree', { style: 'frangipani' }, 3.2, 3.6]],
  tropical: [['palm', { style: 'coconut' }, 4.6, 8.5], ['palm', { style: 'fan' }, 3.2, 4.8], ['tree', { style: 'multi' }, 4.6, 5.8], ['tree', { style: 'frangipani' }, 3.4, 4.2], ['palm', { style: 'coconut' }, 4.4, 7.4]],
};

/** Beds along the boundary, filled with shrubs and flowers. */
function beds(y: Yard): void {
  const { h, r, tier } = { h: y.h, r: y.r, tier: y.tier };
  const { garden } = h.spec.facade;
  const { plot } = y;
  const { yard } = h.spec;
  const strip = tier === 'modest' ? 0.6 : tier === 'medium' ? 0.85 : 1.15;
  const list: { ring: Rect; along: 'x' | 'y' }[] = [];
  const edge = 0.24;
  if (yard.rear > strip + 1.3) list.push({ ring: box(plot.x0 + edge, plot.y1 - edge - strip, plot.x1 - edge, plot.y1 - edge), along: 'x' });
  if (yard.front > strip + 1.6) list.push({ ring: box(plot.x0 + edge, 0.3, plot.x1 - edge, 0.3 + strip * 0.8), along: 'x' });
  if (yard.left > strip + 1.2) list.push({ ring: box(plot.x0 + edge, 0.3 + strip, plot.x0 + edge + strip, plot.y1 - edge - strip), along: 'y' });
  if (yard.right > strip + 1.2) list.push({ ring: box(plot.x1 - edge - strip, 0.3 + strip, plot.x1 - edge, plot.y1 - edge - strip), along: 'y' });
  // Under the front windows.
  if (yard.front > 2.4 && tier !== 'modest') list.push({ ring: box(h.box.x0, h.box.y0 - 0.75, h.box.x1, h.box.y0 - 0.12), along: 'x' });
  const most = { modest: 14, medium: 26, luxury: 52 }[tier];
  const total = list.reduce((s, q) => s + Math.max(wide(q.ring), deep(q.ring)), 0);
  const kinds = SHRUBS[garden]!;
  const bed = garden === 'dry' ? 'gravel-golden' : garden === 'formal' ? 'pebble-white' : 'mulch';
  for (const { ring, along } of list) {
    // Every bed gets its share of the plants.
    let left = Math.ceil((most * Math.max(wide(ring), deep(ring))) / total);
    const gapped = Math.max(1, (Math.max(wide(ring), deep(ring)) / left) * 0.8);
    const pieces = y.lay(rectOf(ring), 'bed', bed, 0.045, {}, 0.5);
    for (const s of pieces) {
      const b = bounds(s.polygon);
      const [lo, hi] = along === 'x' ? [b.minX, b.maxX] : [b.minY, b.maxY];
      let at = lo + 0.35;
      const low = ring.y1 > h.box.y0 - 0.3 && ring.y1 < h.box.y0;
      while (at < hi - 0.3 && left > 0) {
        const pool0 = low ? kinds.filter((k) => k[4] < 0.8) : tier === 'modest' ? kinds.filter((k) => k[4] < 2.6) : kinds;
        const [type, options, w, d, hh] = r.pick(pool0.length ? pool0 : kinds);
        const k = r.range(0.85, 1.15);
        const size: Vec3 = [Math.min(w * k, type === 'shrub' ? 1.6 : 3), Math.min(d * k, strip * 1.5), hh * k];
        const step = size[0];
        if (at + step / 2 > hi - 0.05) break;
        const c = along === 'x' ? { x: at + step / 2 - 0.2, y: (b.minY + b.maxY) / 2 } : { x: (b.minX + b.maxX) / 2, y: at + step / 2 - 0.2 };
        if (pointInRegion(c, region(s.polygon, s.holes)) && y.toHouse(c) > size[1] / 2 - 0.05) {
          y.put(type, c, along === 'x' ? 0 : 90, size, { ...options });
          left--;
        }
        at += Math.max(step * 0.95, gapped * r.range(0.7, 1.2));
      }
    }
  }
  // A clipped hedge behind the front wall for formal gardens.
  if (garden === 'formal' && yard.front > 4) for (const side of [-1, 1]) {
    const x = side < 0 ? plot.x0 + 0.6 : plot.x1 - 0.6;
    if (y.clear({ x, y: yard.front * 0.6 }) > -1) h.draft.railing(y.ground, [{ x, y: 1.6 }, { x, y: yard.front * 0.9 }], 'hedge', 'none', 0.9);
  }
}

function trees(y: Yard): void {
  const { h, r, tier } = { h: y.h, r: y.r, tier: y.tier };
  const kinds = TREES[h.spec.facade.garden]!;
  const { plot } = y;
  const area = wide(plot) * deep(plot) - h.outline[0]!.reduce((s, g) => s + regionArea(g), 0);
  const want = clamp(Math.round(area / { modest: 45, medium: 55, luxury: 60 }[tier]), tier === 'modest' ? 1 : 2, tier === 'luxury' ? 10 : 5);
  const beds0 = Object.values(h.project.entities).filter((e): e is Slab => e.kind === 'slab' && e.use === 'bed').map((s) => region(s.polygon, s.holes));
  const blocked = subtract(y.taken, beds0);
  // Crowns stay off the drive and the gates.
  const ways = [...(y.drive ? [y.drive] : []), ...y.gates.map((g) => box(g.x - g.w / 2, 0, g.x + g.w / 2, 1))];
  const gap = (q: Rect, p: Vec2): number => Math.hypot(Math.max(q.x0 - p.x, 0, p.x - q.x1), Math.max(q.y0 - p.y, 0, p.y - q.y1));
  // Where people stand to look at the house, and what they come to see.
  const eyes = (['corner', 'corner2', 'front'] as const).map((k) => houseCamera(h.project, k).position).map(([x, , z]) => ({ x, y: -z }));
  const sights = [h.entry?.at, { x: (h.box.x0 + h.box.x1) / 2, y: h.box.y0 }].filter((q): q is Vec2 => !!q);
  const hides = (p: Vec2, r0: number): number => eyes.reduce((n, e) => n + sights.filter((q) => nearestOnSegment(p, e, q).distance < r0 * 0.9).length, 0);
  // All trees at the front stand on one side, so that the house is seen freely from the other.
  let lane = 0;
  const mid = (plot.x0 + plot.x1) / 2;
  for (let i = 0; i < want; i++) {
    const [type, options, w, hh] = kinds[(i + r.int(0, 1)) % kinds.length]!;
    let best: { p: Vec2; k: number; r: number } | null = null;
    for (let n = 0; n < 160; n++) {
      const p = { x: r.range(plot.x0 + 0.6, plot.x1 - 0.6), y: r.range(plot.y0 + 0.9, plot.y1 - 0.6) };
      if (blocked.some((g) => pointInRegion(p, g) || distanceToRing(p, g.outer) < 0.45)) continue;
      const house = y.toHouse(p);
      let rad0 = Math.min((w / 2) * r.range(0.85, 1.1), house - 0.15);
      if (rad0 < (w / 2) * 0.55 || house < 1) continue;
      if (y.trees.some((t) => dist(t.at, p) < (t.r + rad0) * 0.8)) continue;
      if (ways.some((q) => gap(q, p) < rad0 * 0.55)) continue;
      // Trees frame the front of the house and do not hide it: small ones, at the edges of the plot.
      const front = p.y < h.box.y0 + 1;
      const inFront = y.trees.filter((t) => t.at.y < h.box.y0 + 1);
      if (front) {
        const edge = Math.min(p.x - plot.x0, plot.x1 - p.x);
        const slim = type === 'conifer' || (type === 'palm' && options?.style !== 'fan');
        if (lane && Math.sign(p.x - mid) !== lane) continue;
        if (inFront.length >= (tier === 'luxury' ? 3 : 1) || (!slim && (edge > wide(plot) * 0.2 || p.y > h.spec.yard.front * 0.55)) || (slim && edge > wide(plot) * 0.34)) continue;
        if (!slim) rad0 = Math.min(rad0, { modest: 0.95, medium: 1.25, luxury: 1.7 }[tier]);
      }
      const k = rad0 * 1.2 + (front ? 1 - hides(p, rad0) * 0.6 : 0) + r.next();
      if (!best || k > best.k) best = { p, k, r: rad0 };
    }
    if (!best) continue;
    const k = (best.r * 2) / w;
    if (best.p.y < h.box.y0 + 1) lane ||= Math.sign(best.p.x - mid);
    y.put(type, best.p, r.range(0, 360), [best.r * 2, best.r * 2, hh * clamp(k, 0.7, 1.15)], { ...options });
    y.trees.push({ at: best.p, r: best.r });
  }
}

/** Gravel or paving along the foot of the walls, and paths at the sides of narrow plots. */
function apron(y: Yard): void {
  const { h, tier } = { h: y.h, tier: y.tier };
  const { outside, garden } = h.spec.facade;
  const { plot } = y;
  const { yard } = h.spec;
  const side = outside.paving === 'soil' ? 'paver-sand' : outside.paving;
  if (yard.left > 0.3 && yard.left < 1.9) y.lay(rectOf(box(plot.x0 + 0.2, h.box.y0 - 0.2, h.box.x0, plot.y1 - 0.2)), 'paving', side, 0.022);
  if (yard.right > 0.3 && yard.right < 1.9) y.lay(rectOf(box(h.box.x1, h.box.y0 - 0.2, plot.x1 - 0.2, plot.y1 - 0.2)), 'paving', side, 0.022);
  if (yard.rear > 0.3 && yard.rear < 2.2) y.lay(rectOf(box(plot.x0 + 0.2, h.box.y1, plot.x1 - 0.2, plot.y1 - 0.2)), 'paving', side, 0.022);
  const w = tier === 'modest' ? 0.6 : 0.45;
  for (const g of offsetRegions(unionRegions(h.outline[0]!), w)) y.lay(g.outer, tier === 'modest' ? 'paving' : 'gravel', tier === 'modest' ? side : garden === 'dry' ? 'gravel-golden' : garden === 'tropical' ? 'pebble-white' : 'gravel', 0.012);
}

// ---------- the face of the house ----------

interface Blank {
  x0: number;
  x1: number;
  y: number;
  top: number;
  /** Already clad in the second material. */
  clad: boolean;
}

/** Stretches of the front without doors, windows, balconies or anything else, from the ground up. */
function blanks(y: Yard): Blank[] {
  const { h } = y;
  const out: Blank[] = [];
  const skins: { y: number; x0: number; x1: number }[] = [];
  const at = new Map<string, { y: number; bits: [number, number][] }>();
  for (const e of Object.values(h.project.entities)) {
    if (e.kind !== 'wall' || e.role !== 'exterior' || Math.abs(e.a.y - e.b.y) > 1e-6) continue;
    if (e.finishLeft || e.finishRight) skins.push({ y: e.a.y, x0: Math.min(e.a.x, e.b.x), x1: Math.max(e.a.x, e.b.x) });
    if (e.levelId !== y.ground) continue;
    const m = { x: (e.a.x + e.b.x) / 2, y: e.a.y - 0.4 };
    if (h.outline[0]!.some((g) => pointInRegion(m, g))) continue;
    const k = e.a.y.toFixed(2);
    const row = at.get(k) ?? { y: e.a.y, bits: [] };
    row.bits.push([Math.min(e.a.x, e.b.x) - HALF, Math.max(e.a.x, e.b.x) + HALF]);
    at.set(k, row);
  }
  for (const { y: yy, bits } of at.values()) {
    const joined: [number, number][] = [];
    for (const b of bits.sort((a, c) => a[0] - c[0])) {
      const last = joined.at(-1);
      if (last && b[0] < last[1] + 0.05) last[1] = Math.max(last[1], b[1]);
      else joined.push([...b]);
    }
    for (const [lo, hi] of joined) {
      let free: [number, number][] = [[lo, hi]];
      const cut = (a: number, b: number): void => {
        free = free.flatMap(([p, q]): [number, number][] => (b <= p || a >= q ? [[p, q]] : [[p, a], [b, q]])).filter(([p, q]) => q - p > 0.45);
      };
      const up = h.outline.slice(1).findIndex((floor) => !floor.some((g) => pointInRegion({ x: (lo + hi) / 2, y: yy + 0.05 }, g)));
      const floors = up < 0 ? h.outline.length : up + 1;
      for (const f of y.faces) if (f.out.y < -0.5 && f.level < floors && Math.abs(f.at.y - yy) < 0.4) cut(f.at.x - f.opening.width / 2 - 0.16, f.at.x + f.opening.width / 2 + 0.16);
      for (const q of h.balconies) if (q.side === 'front') cut(q.rect.x0 - 0.1, q.rect.x1 + 0.1);
      for (const p of h.places) if (p.level === 0 && OPEN.has(p.type) && p.box.y1 > yy - 1 && p.box.y1 < yy + 1) cut(p.box.x0 - 0.1, p.box.x1 + 0.1);
      if (h.entry && Math.abs(h.entry.at.y - yy) < 0.5) cut(h.entry.at.x - h.entry.wide / 2 - 0.1, h.entry.at.x + h.entry.wide / 2 + 0.1);
      const levels = h.project.levels;
      const top = levels[floors - 1]!.elevation + levels[floors - 1]!.height;
      for (const [x0, x1] of free) out.push({ x0, x1, y: yy - HALF, top, clad: skins.some((q) => Math.abs(q.y - yy) < 0.05 && q.x0 < x1 - 0.1 && q.x1 > x0 + 0.1) });
    }
  }
  return out.sort((a, b) => b.x1 - b.x0 - a.x1 + a.x0);
}

const OPEN: ReadonlySet<string> = new Set(['porch', 'verandah', 'deck']);

function features(y: Yard): void {
  const { h, r, tier } = { h: y.h, r: y.r, tier: y.tier };
  const { facade } = h.spec;
  const has = (f: string): boolean => (facade.features as readonly string[]).includes(f);
  const { levels } = h.project;
  const colour = facade.facade;
  const free = blanks(y);
  const flat = facade.roof.styles[0] === 'flat';

  /** Covers a blank part of the front with something, as high as the wall. */
  const cover = (q: Blank, style: string, material: MaterialRef, thick: number, from = 0, most = 99): void => {
    const w = Math.min(q.x1 - q.x0, 9);
    for (let z = from; z < Math.min(q.top, most) - 0.05; z += 6) {
      const tall = Math.min(6, Math.min(q.top, most) - z);
      if (tall < 0.35) break;
      y.put('wall-panel', { x: (q.x0 + q.x1) / 2, y: q.y - thick / 2 }, 0, [w, thick, tall], { style }, z, { panel: material, trim: colour.frame, back: colour.accent });
    }
  };
  const next = (least: number, plain = false): Blank | undefined => {
    const i = free.findIndex((q) => q.x1 - q.x0 >= least && !(plain && q.clad));
    return i < 0 ? undefined : free.splice(i, 1)[0];
  };

  if (has('stone')) {
    const stone = /ledge|stone|brick|laterite|travertine/.test(colour.accent) ? colour.accent : colour.plinth;
    const q = next(0.7, true);
    if (q) cover(q, 'stone', stone, 0.08);
    const p = tier === 'luxury' ? next(1, true) : undefined;
    if (p) cover(p, 'stone', stone, 0.08);
  }
  if (has('greenwall')) {
    const q = next(1);
    if (q) y.put('green-wall', { x: (q.x0 + q.x1) / 2, y: q.y - 0.11 }, 0, [Math.min(8, q.x1 - q.x0 - 0.1), 0.2, Math.min(7, q.top - 0.6)], undefined, 0.45);
  }
  if (has('slats')) {
    const q = next(0.6, true);
    const wood = /clad|cedar|teak|oak|walnut|wood|slat/.test(colour.accent) ? colour.accent : /teak|oak|walnut|wood|clad/.test(colour.door) ? colour.door : colour.frame;
    if (q) cover(q, 'slats', wood, 0.09, 0.05);
  }
  if (has('fins')) {
    const q = next(0.8);
    if (q) {
      const n = clamp(Math.floor((q.x1 - q.x0) / 0.32), 3, 11);
      const step = (q.x1 - q.x0) / n;
      for (let i = 0; i < n; i++) h.draft.column(y.ground, { x: q.x0 + step * (i + 0.5), y: q.y - 0.17 }, { shape: 'rect', width: 0.06, depth: 0.32, material: colour.accent, decorative: true, height: Math.min(q.top, 9.5) });
    }
  }
  if (has('brickpiers')) for (const q of free.slice(0, 2)) h.draft.column(y.ground, { x: (q.x0 + q.x1) / 2, y: q.y - 0.1 }, { shape: 'rect', width: Math.min(0.75, q.x1 - q.x0), depth: 0.24, material: facade.column.material, decorative: true, height: q.top });

  // Shutters beside the front windows.
  if (has('shutters')) for (const f of y.faces) {
    if (f.opening.type !== 'window' || Math.abs(f.out.y) < 0.5 || f.out.y > 0 || f.opening.width > 1.7 || f.opening.height < 0.9) continue;
    const w = clamp(f.opening.width * 0.28, 0.32, 0.5);
    const clash = (x: number): boolean => y.faces.some((q) => q !== f && q.level === f.level && q.out.y < -0.5 && Math.abs(q.at.y - f.at.y) < 0.3 && Math.abs(q.at.x - x) < q.opening.width / 2 + w / 2 + 0.05);
    const xs = [-1, 1].map((k) => f.at.x + k * (f.opening.width / 2 + 0.07 + w / 2));
    if (xs.some(clash) || xs.some((x) => !h.outline[f.level]!.some((g) => pointInRegion({ x, y: f.at.y + 0.1 }, g)))) continue;
    for (const x of xs) {
      const it = y.put('wall-panel', { x, y: f.at.y - 0.022 }, 0, [w, 0.04, f.opening.height], { style: 'slats' }, undefined, { panel: colour.frame, back: colour.frame });
      it.levelId = levels[f.level]!.id;
      it.z = levels[f.level]!.elevation + f.opening.sill - supportHeight(h.project, it.levelId, it.position);
    }
  }

  // Bands of colour where the floors meet, and a cornice below the roof.
  const ring = (li: number, grow: number, top: number, thickness: number, material: MaterialRef): void => {
    for (const g of offsetRegions(h.outline[li]!, grow)) {
      const holes = offsetRegions(h.outline[li]!, -0.03).map((q) => q.outer).filter((q) => pointInRegion(q[0]!, g));
      h.draft.slab(levels[li]!.id, simplifyRing(g.outer), 'canopy', material, { top, thickness, holes, edge: material, soffit: material, name: '' });
    }
  };
  if (has('band')) for (let li = 1; li < levels.length; li++) ring(li, 0.05, 0.06, 0.34, colour.accent);
  if (has('cornice')) {
    const top = levels.length - 1;
    if (flat) {
      ring(top, 0.26, levels[top]!.height + 0.02, 0.12, colour.trim);
      ring(top, 0.14, levels[top]!.height - 0.1, 0.12, colour.trim);
    }
    for (let li = 1; li < levels.length; li++) ring(li, 0.1, 0.03, 0.16, colour.trim);
  }

  // A frame around the largest window or balcony of the floor above the entrance.
  if (has('frame') && levels.length > 1) {
    const front = y.faces.filter((f) => f.level >= 1 && f.out.y < -0.5 && f.opening.width > 1.4).sort((a, b) => b.opening.width - a.opening.width)[0];
    if (front) {
      const level = levels[front.level]!;
      const balcony = h.balconies.find((q) => q.place.level === front.level && q.side === 'front' && front.at.x > q.rect.x0 && front.at.x < q.rect.x1);
      const [x0, x1] = balcony ? [balcony.rect.x0 - 0.08, balcony.rect.x1 + 0.08] : [front.at.x - front.opening.width / 2 - 0.4, front.at.x + front.opening.width / 2 + 0.4];
      const d = balcony ? balcony.rect.y1 - balcony.rect.y0 + 0.06 : 0.5;
      const yy = front.at.y;
      const t = 0.16;
      const mat = colour.accent;
      const tall = Math.min(level.height + 0.1, 3.6);
      for (const x of [x0 - t / 2, x1 + t / 2]) {
        const c = h.draft.column(level.id, { x, y: yy - d / 2 }, { shape: 'rect', width: t, depth: d, material: mat, decorative: true });
        const base = supportHeight(h.project, level.id, c.position);
        c.height = level.elevation + tall - base;
      }
      const lid = (top: number): void => { h.draft.slab(level.id, rectOf(box(x0 - t, yy - d, x1 + t, yy + 0.01)), 'canopy', mat, { top, thickness: t, edge: mat, soffit: /clad|teak|oak|walnut/.test(mat) ? mat : facade.roof.soffit, name: '' }); };
      lid(tall + t);
      if (!balcony) lid(0);
    }
  }

  // Pierced stone in front of a small upper window, or at the end of the verandah.
  if (has('jali')) {
    const f = y.faces.filter((q) => q.level >= 1 && q.out.y < -0.5 && q.opening.type === 'window' && !h.balconies.some((b) => b.place.level === q.level && q.at.x > b.rect.x0 && q.at.x < b.rect.x1)).sort((a, b) => a.opening.width - b.opening.width)[0];
    const porch = h.places.find((p) => p.type === 'verandah' && p.level === 0) ?? h.places.find((p) => p.type === 'porch');
    const stone = /stone|jaisal|brick|laterite/.test(colour.wall + colour.accent) ? (/brick/.test(colour.wall) ? 'brick-red' : /laterite/.test(colour.wall) ? 'sandstone-red' : 'sandstone') : colour.accent;
    if (f) {
      const level = levels[f.level]!;
      const w = Math.min(4, f.opening.width + 0.5);
      const it = y.put('screen', { x: f.at.x, y: f.at.y - 0.16 }, 0, [w, 0.08, Math.min(3.4, level.height - 0.1)], { style: 'jali' }, undefined, { panel: stone, frame: stone });
      it.levelId = level.id;
      it.z = 0.05;
    } else if (porch && deep(porch.box) > 1.5) {
      const west = !h.outline[0]!.some((g) => pointInRegion({ x: porch.box.x0 - 0.3, y: (porch.box.y0 + porch.box.y1) / 2 }, g));
      y.put('screen', { x: west ? porch.box.x0 + 0.1 : porch.box.x1 - 0.1, y: (porch.box.y0 + porch.box.y1) / 2 }, 90, [Math.min(3, deep(porch.box) - 0.6), 0.08, 2.4], { style: 'jali' }, undefined, { panel: stone, frame: stone });
    }
  }

  // Lamps on the front: beside the door, and between the windows for houses that like to glow.
  const { entry } = h;
  const modern = flat && !has('cornice') && !has('arches');
  if (entry) {
    const side = perp(entry.out);
    const lamp = modern ? 'updown' : 'lantern';
    for (const k of tier === 'modest' ? [1] : [-1, 1]) {
      const p = add(entry.at, add(mul(side, k * (entry.door.width / 2 + 0.28)), mul(entry.out, lamp === 'updown' ? 0.06 : 0.09)));
      if (h.outline[0]!.some((g) => pointInRegion(mad(p, entry.out, -0.3), g))) y.put('wall-light', p, turnTo(entry.out), lamp === 'updown' ? [0.12, 0.12, 0.26] : [0.18, 0.18, 0.36], { style: lamp }, h.spec.plinth + 1.85);
    }
    // A plant on either side of the door.
    for (const k of [-1, 1]) {
      const s = k * Math.min(entry.wide / 2 - 0.2, entry.door.width / 2 + 0.42);
      const at = add(entry.at, add(mul(side, s), mul(entry.out, 0.32)));
      const w = tier === 'modest' ? 0.34 : 0.44;
      const garden: Record<string, string> = { simple: 'money', lush: 'fern', formal: 'olive', dry: 'cactus', tropical: 'areca' };
      if (entry.wide / 2 - Math.abs(s) >= 0.15) y.put('potted-plant', at, 0, [w, w, tier === 'luxury' ? 1.3 : 0.85], { style: garden[facade.garden]!, pot: modern ? 'cube' : 'round' });
    }
  }
  if (has('lightlines')) for (const q of free.slice(0, 3)) y.put('wall-light', { x: (q.x0 + q.x1) / 2, y: q.y - 0.05 }, 0, [0.1, 0.1, 0.5], { style: 'bar' }, h.spec.plinth + 1.9);
  if (has('planters')) for (const q of free.slice(0, 2)) {
    const c = { x: (q.x0 + q.x1) / 2, y: q.y - 0.42 };
    if (y.clear(c) > 0 || tier === 'luxury') y.put('planter', c, 0, [Math.min(2.4, q.x1 - q.x0), 0.5, 1], { style: r.pick(['mixed', 'grass']) });
  }
}

/** Water tank and solar heater on flat roofs. */
function onRoof(y: Yard): void {
  const { h, r, tier } = { h: y.h, r: y.r, tier: y.tier };
  if (h.spec.facade.roof.styles[0] !== 'flat') return;
  const top = h.project.levels.length - 1;
  const level = h.project.levels[top]!;
  const g = [...h.outline[top]!].sort((a, b) => regionArea(b) - regionArea(a))[0];
  if (!g) return;
  const b = bounds(g.outer);
  const court = h.places.filter((p) => p.type === 'courtyard' && p.level === 0).map((p) => p.box);
  const put = (type: string, size: Vec3, spots: readonly Vec2[], options?: Item['options']): void => {
    for (const p of spots) {
      if (!pointInRegion(p, g) || distanceToRing(p, g.outer) < Math.max(size[0], size[1]) / 2 + 0.3) continue;
      if (court.some((c) => p.x > c.x0 - 1.4 && p.x < c.x1 + 1.4 && p.y > c.y0 - 1.4 && p.y < c.y1 + 1.4)) continue;
      if (y.items.some((i) => i.levelId === level.id && dist(i.position, p) < (Math.max(...i.size.slice(0, 2)) + Math.max(size[0], size[1])) / 2 + 0.2)) continue;
      const it = y.put(type, p, 0, size, options);
      it.levelId = level.id;
      it.z = level.height + 0.005;
      return;
    }
  };
  const corners = [{ x: b.minX + 1, y: b.maxY - 1 }, { x: b.maxX - 1, y: b.maxY - 1 }, { x: b.minX + 1.2, y: b.maxY - 1.6 }, { x: b.maxX - 1.2, y: b.maxY - 1.6 }];
  if (tier !== 'luxury') put('water-tank', [1.05, 1.05, 1.25], r.shuffle(corners));
  if (tier !== 'modest' && !h.spec.roof.solar && r.chance(0.5)) put('solar-heater', [1.6, 1.9, 1.35], [{ x: b.minX + 2.4, y: b.maxY - 2 }, { x: b.maxX - 2.4, y: b.maxY - 2 }]);
}

function cars(y: Yard): void {
  const { h, r, tier } = { h: y.h, r: y.r, tier: y.tier };
  const kinds = tier === 'luxury' ? ['suv', 'sport', 'sedan'] : tier === 'medium' ? ['suv', 'sedan', 'hatch'] : ['hatch', 'hatch', 'sedan'];
  const park = (at: Vec2, room: number, across: number): void => {
    const style = room < 4.4 ? 'hatch' : r.pick(kinds);
    const l = Math.min(room - 0.3, style === 'hatch' ? 3.75 : 4.5);
    if (l < 3.3 || across < 2.2) {
      y.put(r.pick(['scooter', 'motorbike']), at, 0);
      return;
    }
    y.put('car', at, r.chance(0.5) ? 0 : 180, [style === 'hatch' ? 1.66 : 1.84, l, style === 'suv' ? 1.66 : style === 'sport' ? 1.3 : 1.46], { style }, undefined, carPaint(r));
  };
  const porch = h.places.find((p) => p.type === 'porch');
  if (porch) {
    const { box: b } = porch;
    // The steps to the door may take a part of the porch.
    const door = h.entry?.under === porch ? h.entry : null;
    const free = door ? (door.at.x > (b.x0 + b.x1) / 2 ? [b.x0, Math.max(b.x0 + 2.3, door.at.x - door.wide / 2)] : [Math.min(b.x1 - 2.3, door.at.x + door.wide / 2), b.x1]) : [b.x0, b.x1];
    const back = door && door.out.y < -0.5 && free[1]! - free[0]! < 2.35 ? Math.min(b.y1, door.foot.y) : b.y1;
    park({ x: (free[0]! + free[1]!) / 2, y: (b.y0 + back) / 2 }, back - b.y0, free[1]! - free[0]!);
  }
  if (y.drive && !porch && deep(y.drive) > 4.6 && r.chance(tier === 'modest' ? 0.4 : 0.55)) park({ x: (y.drive.x0 + y.drive.x1) / 2 + (wide(y.drive) > 4.6 ? (r.chance(0.5) ? 1.3 : -1.3) : 0), y: Math.min(deep(y.drive) / 2 + 0.4, 3) }, deep(y.drive) - 0.6, Math.min(wide(y.drive), 3));
}

/** Lights along the way to the door, and a seat under the trees. */
function details(y: Yard): void {
  const { h, r, tier } = { h: y.h, r: y.r, tier: y.tier };
  if (tier !== 'modest') for (const q of y.path) {
    const up = deep(q) > wide(q);
    const l = Math.max(deep(q), wide(q));
    const n = Math.floor(l / 2.2);
    for (let i = 0; i < n; i++) for (const k of [-1, 1]) {
      const s = (i + 0.5) / n;
      const p = up ? { x: (q.x0 + q.x1) / 2 + k * (wide(q) / 2 + 0.18), y: q.y0 + l * s } : { x: q.x0 + l * s, y: (q.y0 + q.y1) / 2 + k * (deep(q) / 2 + 0.18) };
      if (y.clear(p) > 0.05) y.put('garden-light', p, 0, [0.12, 0.12, 0.5], { style: 'bollard' });
    }
  }
  if (tier === 'modest') return;
  const t = y.trees.find((q) => q.at.y > h.box.y1 && q.r > 1.2);
  if (t) {
    const p = { x: t.at.x, y: t.at.y - 1.1 };
    if (y.clear(p) > 0.6) y.put('garden-bench', p, 0, [1.5, 0.6, 0.85], { style: r.pick(['classic', 'stone', 'iron']) });
  }
}

/** Lays out the plot around a finished house. */
export function landscape(h: Shell, o: YardOptions): void {
  const y = new Yard(h, o);
  const { garden } = h.spec.facade;
  const small = Math.max(h.spec.yard.front, h.spec.yard.rear) < 2.4;
  h.project.site.ground = small ? 'paver-sand' : garden === 'dry' ? (h.spec.tier === 'modest' ? 'soil' : 'gravel-golden') : h.spec.facade.id === 'village' ? 'soil' : 'lawn';
  drives(y);
  walls(y);
  terraces(y);
  if (o.pool) pool(y);
  beds(y);
  apron(y);
  cars(y);
  trees(y);
  features(y);
  onRoof(y);
  details(y);
}

