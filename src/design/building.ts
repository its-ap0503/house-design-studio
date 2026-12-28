import { openShare, openingStyle } from '@/catalog/openings';
import { roomSpec } from '@/catalog/rooms';
import type { FacadeStyle, InteriorStyle, Volume } from '@/catalog/styles';
import { innerDoorFinish } from './style';
import { type Region, bounds, intersect, offsetRegions, regionArea, simplifyRing, subtract, unionRings } from '@/geometry/polygon';
import { createProject, makeLevels } from '@/model/defaults';
import { Draft } from '@/model/draft';
import { Rng } from '@/model/rng';
import type { Id, MaterialRef, Opening, Project, Room, RoomType, Slab, Tier, Vec2, Wall, WallRole } from '@/model/types';
import { type Cell, OUTSIDE, PUBLIC, type Plan, type Rect, type Space, areaOf, mainCell } from './layout';
import type { StairRoom } from './programme';

/*
 * Turns floor plans made of rectangles into a real house: walls with doors and windows, stairs, terraces,
 * porches with columns, and a roof.
 */

export interface HouseSpec {
  name: string;
  seed: string;
  tier: Tier;
  floors: readonly Plan[];
  stair: StairRoom | null;
  /** Floor to floor, and ground floor above the ground, m. */
  storey: number;
  plinth: number;
  facade: FacadeStyle;
  interior: InteriorStyle;
  /** Left and right changed over. */
  mirror: boolean;
  /** Free ground around the house, m. */
  yard: { front: number; rear: number; left: number; right: number };
  /** 0 keeps the living rooms apart with walls, 1 leaves them open to each other. */
  open: number;
  roof: { pitch: number; overhang: number; solar: number; chimney: boolean; /** Overrides the parapet of the facade style. */ parapet?: number };
  /** Which part of the outside is clad in the second material. */
  volume?: Volume;
}

/** One room, or one place in the open, on one floor. */
export interface Place {
  /** Room record, or empty for places in the open. */
  id: Id;
  key: string;
  type: Space;
  name: string;
  of?: string;
  level: number;
  cells: Cell[];
  /** The largest of its rectangles. */
  box: Rect;
  area: number;
}

/** A stretch of wall with the same place on each side all along. Left and right are seen from the wall's start. */
export interface Edge {
  wall: Wall;
  s0: number;
  s1: number;
  left: Place | null;
  right: Place | null;
  /** Rectangles on either side. */
  leftCell: Cell | null;
  rightCell: Cell | null;
}

export type Side = 'front' | 'back' | 'left' | 'right';

export interface Shell {
  project: Project;
  draft: Draft;
  spec: HouseSpec;
  r: Rng;
  places: Place[];
  edges: Edge[];
  /** Everything that is built or paved as part of the house. */
  box: Rect;
  /** Outline of the closed rooms on every floor, to the outer face of the walls. */
  outline: Region[][];
  entry: {
    door: Opening; at: Vec2; out: Vec2; place: Place; under: Place | null;
    /** Where the steps reach the ground, and how wide they are. */
    foot: Vec2; wide: number;
  } | null;
  /** Slabs that were laid for places in the open, by place. */
  slabs: Map<Place, Slab[]>;
  /** Height of door and window heads above the floor. */
  head: number;
  balconies: { place: Place; rect: Rect; side: Side; slab: Slab }[];
}

const HALF = 0.115;
const isOut = (c: Pick<Place, 'type'> | null): boolean => !c || OUTSIDE.has(c.type);
const roomType = (t: Space): RoomType => (t === 'void' || t === 'porch' || t === 'deck' || t === 'garden' ? 'other' : t);

/** Which place owns every patch of a floor. */
class Patches {
  readonly xs: number[];
  readonly ys: number[];
  private readonly own: (Cell | null)[];

  constructor(cells: readonly Cell[]) {
    const uniq = (v: number[]): number[] => [...new Set(v.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);
    this.xs = uniq(cells.flatMap((c) => [c.rect.x0, c.rect.x1]));
    this.ys = uniq(cells.flatMap((c) => [c.rect.y0, c.rect.y1]));
    this.own = [];
    for (let j = 0; j + 1 < this.ys.length; j++) for (let i = 0; i + 1 < this.xs.length; i++) {
      const x = (this.xs[i]! + this.xs[i + 1]!) / 2;
      const y = (this.ys[j]! + this.ys[j + 1]!) / 2;
      this.own.push(cells.find((c) => x > c.rect.x0 && x < c.rect.x1 && y > c.rect.y0 && y < c.rect.y1) ?? null);
    }
  }

  at(i: number, j: number): Cell | null {
    const n = this.xs.length - 1;
    return i < 0 || j < 0 || i >= n || j >= this.ys.length - 1 ? null : (this.own[j * n + i] ?? null);
  }
}

/** Joins the cells of one room that touch each other. */
function placesOf(cells: readonly Cell[], level: number): Place[] {
  const out: Place[] = [];
  const left = new Set(cells);
  const meet = (a: Rect, b: Rect): boolean => {
    const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
    const y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    return (Math.abs(x) < 1e-3 && y > 0.5) || (Math.abs(y) < 1e-3 && x > 0.5);
  };
  for (const c of cells) {
    if (!left.has(c)) continue;
    left.delete(c);
    const mine = [c];
    for (let i = 0; i < mine.length; i++) for (const q of left) if (q.key === c.key && meet(mine[i]!.rect, q.rect)) {
      left.delete(q);
      mine.push(q);
    }
    const box = mine.reduce((a, b) => (areaOf(b.rect) > areaOf(a.rect) ? b : a)).rect;
    const { type, name } = mainCell(mine);
    out.push({ id: '', key: c.key, type, name, of: mine.find((q) => q.of)?.of, level, cells: mine, box, area: mine.reduce((s, q) => s + areaOf(q.rect), 0) });
  }
  return out;
}

export const rectOf = (r: Rect): Vec2[] => [{ x: r.x0, y: r.y0 }, { x: r.x1, y: r.y0 }, { x: r.x1, y: r.y1 }, { x: r.x0, y: r.y1 }];
export const middle = (r: Rect): Vec2 => ({ x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2 });

/** Direction a wall's side faces. */
export function facing(e: Edge, side: 'left' | 'right'): Side {
  const level = Math.abs(e.wall.a.y - e.wall.b.y) < 1e-6;
  if (level) return side === 'left' ? 'back' : 'front';
  return side === 'left' ? 'left' : 'right';
}

export const OUTWARD: Record<Side, Vec2> = { front: { x: 0, y: -1 }, back: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

export const pointOn = (e: Edge, s: number): Vec2 => {
  const l = Math.hypot(e.wall.b.x - e.wall.a.x, e.wall.b.y - e.wall.a.y) || 1;
  return { x: e.wall.a.x + ((e.wall.b.x - e.wall.a.x) * s) / l, y: e.wall.a.y + ((e.wall.b.y - e.wall.a.y) * s) / l };
};

export function buildHouse(spec: HouseSpec): Shell {
  const r = new Rng(`${spec.seed}:house`);
  const { tier, storey, facade } = spec;
  const luxury = tier === 'luxury';
  const modest = tier === 'modest';
  const width = Math.max(...spec.floors.flatMap((f) => f.cells.map((c) => c.rect.x1)));
  const { yard } = spec;
  const lift = (c: Cell): Cell => {
    const q = c.rect;
    const [x0, x1] = spec.mirror ? [width - q.x1, width - q.x0] : [q.x0, q.x1];
    const f = (v: number): number => Math.round(v * 1000) / 1000;
    return { ...c, rect: { x0: f(x0 + yard.left), x1: f(x1 + yard.left), y0: f(q.y0 + yard.front), y1: f(q.y1 + yard.front) } };
  };
  const floors = spec.floors.map((f) => f.cells.map(lift));
  const all = floors.flat().map((c) => c.rect);
  const box: Rect = { x0: Math.min(...all.map((q) => q.x0)), y0: Math.min(...all.map((q) => q.y0)), x1: Math.max(...all.map((q) => q.x1)), y1: Math.max(...all.map((q) => q.y1)) };
  const plot = { w: Math.round((box.x1 + yard.right) * 2) / 2, d: Math.round((box.y1 + yard.rear) * 2) / 2 };
  const project = createProject({
    name: spec.name, tier, facade: facade.facade, levels: makeLevels(floors.length, spec.plinth, storey), now: '2026-01-01T00:00:00.000Z',
    site: {
      boundary: rectOf({ x0: 0, y0: 0, x1: plot.w, y1: plot.d }), setbacks: { front: yard.front - 0.15, rear: Math.round((plot.d - box.y1 - 0.15) * 100) / 100, left: yard.left - 0.15, right: Math.round((plot.w - box.x1 - 0.15) * 100) / 100 },
      roadSide: 'south', roadWidth: luxury ? 9 : 7.5, ground: 'lawn', surroundings: 'suburban',
    },
  });
  project.id = `design-${spec.seed}`;
  const d = new Draft(project, 'g');
  const head = modest ? 2.1 : luxury ? Math.min(2.55, storey - 0.5) : 2.25;
  const shell: Shell = { project, draft: d, spec, r, places: [], edges: [], box, outline: [], entry: null, slabs: new Map(), head, balconies: [] };
  const byFloor = floors.map((cells, i) => placesOf(cells, i));
  shell.places = byFloor.flat();
  const levelId = (i: number): Id => project.levels[i]!.id;

  // ---------- rooms ----------
  for (const p of shell.places) {
    if (OUTSIDE.has(p.type)) continue;
    const s = roomSpec(roomType(p.type));
    const extra: Partial<Room> = {};
    if (p.type === 'courtyard') extra.open = p.level === 0 ? 'sky' : 'below';
    if (p.type === 'void') extra.open = 'below';
    const seed = middle(p.box);
    p.id = d.room(levelId(p.level), seed, p.type === 'courtyard' && p.level > 0 ? 'Open to court' : p.name, roomType(p.type), { floor: s.floor, wall: s.wall, ceiling: s.ceiling }, extra).id;
    if (p.type === 'courtyard' && p.level > 0) (project.entities[p.id] as Room).wall = 'facade:wall';
  }

  // ---------- walls ----------
  const stairStart = new Map<Place, Side>();
  const openCourt = facade.features.includes('columns') || facade.features.includes('jali') || r.chance(0.35);
  /** How freely two living rooms flow into each other, the same everywhere in the house. */
  const flow = spec.open;
  const between = (a: Place | null, b: Place | null): WallRole | null => {
    if (a === b) return null;
    if (isOut(a) && isOut(b)) return null;
    if (isOut(a) || isOut(b)) return 'exterior';
    const pair = (t: Space): boolean => a!.type === t || b!.type === t;
    const other = (t: Space): Place => (a!.type === t ? b! : a!);
    if (pair('courtyard')) {
      const o = other('courtyard');
      if (o.type === 'courtyard') return null;
      return PUBLIC.has(o.type) && (openCourt || a!.level > 0) ? 'divider' : 'exterior';
    }
    if (pair('void')) return PUBLIC.has(other('void').type) ? 'divider' : 'partition';
    const both = PUBLIC.has(a!.type) && PUBLIC.has(b!.type);
    if (both && !pair('stair')) {
      const quiet = pair('living') || pair('family');
      if (pair('foyer')) return flow > 0.25 ? 'divider' : 'partition';
      if (!quiet) return 'divider';
      return flow > 0.55 ? 'divider' : 'partition';
    }
    return pair('stair') || pair('garage') ? 'interior' : 'partition';
  };
  const clad = cladding(shell, byFloor);
  floors.forEach((cells, li) => {
    const patch = new Patches(cells);
    const { xs, ys } = patch;
    const placeOf = new Map<Cell, Place>();
    for (const p of byFloor[li]!) for (const c of p.cells) placeOf.set(c, p);
    const who = (c: Cell | null): Place | null => (c ? placeOf.get(c)! : null);
    // Lines where rooms change over in most of the house carry the floors above, and are built thicker.
    const spine = new Set<string>();
    const frame = spec.floors[li]!.frame;
    const at = (v: number): number => (frame.axis === 'across' ? v + yard.front : (spec.mirror ? width - v : v) + yard.left);
    for (const v of [frame.a, frame.a + frame.h]) spine.add(`${frame.axis === 'across' ? 'h' : 'v'}${at(v).toFixed(2)}`);
    const stairs = byFloor[li]!.find((p) => p.type === 'stair');
    if (stairs && spec.stair) stairStart.set(stairs, stairSide(stairs, byFloor[li]!, spec.stair));

    const run = (along: 'h' | 'v', at0: number, stops: readonly number[], sides: (k: number) => [Cell | null, Cell | null]): void => {
      type Bit = { from: number; to: number; role: WallRole; l: Cell | null; r: Cell | null; skin: MaterialRef | undefined };
      const bits: Bit[] = [];
      for (let k = 0; k + 1 < stops.length; k++) {
        const [l, q] = sides(k);
        let role = between(who(l), who(q));
        if (role === 'partition' && spine.has(`${along}${at0.toFixed(2)}`)) role = 'interior';
        if (role === 'interior') {
          // Stairs stay open to the hall on the side they start from.
          const st = who(l)?.type === 'stair' ? 'l' : who(q)?.type === 'stair' ? 'r' : null;
          if (st) {
            const p = who(st === 'l' ? l : q)!;
            const o = who(st === 'l' ? q : l);
            const side: Side = along === 'h' ? (st === 'l' ? 'front' : 'back') : st === 'l' ? 'right' : 'left';
            if (stairStart.get(p) === side && o && PUBLIC.has(o.type)) role = 'divider';
          }
        }
        if (!role) continue;
        const last = bits[bits.length - 1];
        const skin = role === 'exterior' ? (isOut(who(l)) ? clad.get(who(q)!) : isOut(who(q)) ? clad.get(who(l)!) : undefined) : undefined;
        if (last && last.to === stops[k] && last.role === role && last.l === l && last.r === q) last.to = stops[k + 1]!;
        else bits.push({ from: stops[k]!, to: stops[k + 1]!, role, l, r: q, skin });
      }
      for (let i = 0; i < bits.length;) {
        let j = i;
        while (j + 1 < bits.length && bits[j + 1]!.from === bits[j]!.to && bits[j + 1]!.role === bits[i]!.role && bits[j + 1]!.skin === bits[i]!.skin) j++;
        const { from, skin } = bits[i]!;
        const point = (v: number): Vec2 => (along === 'h' ? { x: v, y: at0 } : { x: at0, y: v });
        const w = d.wall(levelId(li), point(from), point(bits[j]!.to), bits[i]!.role, skin ? (isOut(who(bits[i]!.l)) ? { finishLeft: skin } : { finishRight: skin }) : {});
        for (const b of bits.slice(i, j + 1)) shell.edges.push({ wall: w, s0: b.from - from, s1: b.to - from, left: who(b.l), right: who(b.r), leftCell: b.l, rightCell: b.r });
        i = j + 1;
      }
    };
    xs.forEach((x, i) => run('v', x, ys, (k) => [patch.at(i - 1, k), patch.at(i, k)]));
    ys.forEach((y, j) => run('h', y, xs, (k) => [patch.at(k, j), patch.at(k, j - 1)]));

    const inside = cells.filter((c) => !OUTSIDE.has(c.type)).map((c) => rectOf(c.rect));
    shell.outline.push(offsetRegions(unionRings(inside), HALF));
  });

  doors(shell);
  windows(shell);
  if (spec.stair) for (const [p, side] of stairStart) if (p.level < floors.length - 1) stairs(shell, p, side);
  slabs(shell);
  roofs(shell);
  return shell;
}

/** Rooms whose outside walls are clad in the second material, so that the house reads as more than one box. */
function cladding(h: Shell, byFloor: readonly Place[][]): Map<Place, MaterialRef> {
  const out = new Map<Place, MaterialRef>();
  const { spec, r } = h;
  const { volume = 'none', facade } = spec;
  const top = byFloor.length - 1;
  const rooms = (li: number): Place[] => byFloor[li]!.filter((p) => !OUTSIDE.has(p.type) && p.type !== 'courtyard');
  const stone = /ledge|stone|brick|laterite|travertine|slate/;
  if (volume === 'none') return out;
  // Rough stone and brick carry; wood and plaster rest on them, never the other way round.
  const rough = (ref: MaterialRef): boolean => /ledge|basalt|rubble|brick|laterite/.test(ref);
  const { wall, accent } = facade.facade;
  const up = volume === 'base' && rough(wall) && /cladding|shingle|fluted/.test(accent);
  const down = volume === 'upper' && rough(accent) && !rough(wall);
  if ((up || down) && top > 0) for (let li = up ? 1 : 0; li <= (up ? top : 0); li++) for (const p of rooms(li)) out.set(p, 'facade:accent');
  else if (volume === 'base' && top > 0) for (const p of rooms(0)) out.set(p, stone.test(facade.facade.plinth) && !stone.test(facade.facade.accent) && !/clad|fluted/.test(facade.facade.accent) ? 'facade:plinth' : 'facade:accent');
  else if (volume === 'upper' && top > 0) for (const p of rooms(top)) out.set(p, 'facade:accent');
  else {
    // The room at the front that stands out the most, best on a corner and with the largest front.
    const li = top > 0 && r.chance(0.8) ? r.int(1, top) : 0;
    const all = rooms(li);
    const front = Math.min(...all.map((p) => p.box.y0));
    const [x0, x1] = [Math.min(...all.map((p) => p.box.x0)), Math.max(...all.map((p) => p.box.x1))];
    const score = (p: Place): number => {
      const face = Math.max(0, ...p.cells.filter((c) => c.rect.y0 < front + 2.2 && !all.some((q) => q !== p && q.cells.some((d) => Math.abs(d.rect.y1 - c.rect.y0) < 1e-3 && d.rect.x1 > c.rect.x0 + 0.3 && d.rect.x0 < c.rect.x1 - 0.3))).map((c) => c.rect.x1 - c.rect.x0));
      if (face < 2.2 || face > (x1 - x0) * 0.75) return 0;
      return face + (p.box.x0 < x0 + 0.1 || p.box.x1 > x1 - 0.1 ? 3 : 0) + (p.box.y0 < front + 0.1 ? 1 : 0) + r.next();
    };
    const best = all.map((p) => ({ p, k: score(p) })).sort((a, b) => b.k - a.k)[0];
    if (best && best.k > 0) out.set(best.p, 'facade:accent');
  }
  return out;
}

/** The side of the staircase that faces the hall, where the first step is. */
function stairSide(p: Place, places: readonly Place[], s: StairRoom): Side {
  const b = p.box;
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  let best: Side = 'back';
  let most = -1;
  const sides: [Side, number, number, (q: Rect) => number][] = [
    ['front', w, h, (q) => (Math.abs(q.y1 - b.y0) < 1e-3 ? Math.min(q.x1, b.x1) - Math.max(q.x0, b.x0) : 0)],
    ['back', w, h, (q) => (Math.abs(q.y0 - b.y1) < 1e-3 ? Math.min(q.x1, b.x1) - Math.max(q.x0, b.x0) : 0)],
    ['left', h, w, (q) => (Math.abs(q.x1 - b.x0) < 1e-3 ? Math.min(q.y1, b.y1) - Math.max(q.y0, b.y0) : 0)],
    ['right', h, w, (q) => (Math.abs(q.x0 - b.x1) < 1e-3 ? Math.min(q.y1, b.y1) - Math.max(q.y0, b.y0) : 0)],
  ];
  for (const [side, across, deep, touch] of sides) {
    if (across < s.width - 0.02 || deep < s.depth - 0.02) continue;
    let k = 0;
    for (const q of places) if (PUBLIC.has(q.type) && q.type !== 'stair') for (const c of q.cells) k += Math.max(0, touch(c.rect)) * (q.key === 'hall' ? 1.5 : 1);
    if (k > most) {
      most = k;
      best = side;
    }
  }
  return best;
}

function stairs(h: Shell, p: Place, side: Side): void {
  const s = h.spec.stair!;
  const b = p.box;
  const out = OUTWARD[side];
  const up: Vec2 = { x: -out.x, y: -out.y };
  const first = Math.floor((s.steps - 1) / 2);
  const deep = first * s.tread + s.flight;
  const level = out.x === 0;
  // The landing stands against the far wall.
  const far = level ? (up.y > 0 ? b.y1 : b.y0) : up.x > 0 ? b.x1 : b.x0;
  const start = far - (level ? up.y : up.x) * (HALF + 0.01 + deep);
  const lo = level ? b.x0 : b.y0;
  const hi = level ? b.x1 : b.y1;
  const total = s.flight * 2 + s.well;
  const mid = (lo + hi) / 2;
  // The first flight is on the side the turn leaves from.
  const left = h.r.chance(0.5);
  const l: Vec2 = { x: -up.y, y: up.x };
  const off = (total / 2 - s.flight / 2) * (left ? -1 : 1);
  const position: Vec2 = level ? { x: mid + l.x * off, y: start } : { x: start, y: mid + l.y * off };
  const { interior, facade, tier } = h.spec;
  h.draft.stair(h.project.levels[p.level]!.id, position, (Math.atan2(up.y, up.x) * 180) / Math.PI, {
    shape: 'U', width: s.flight, steps: s.steps, tread: s.tread, well: s.well, turn: left ? 'left' : 'right', structure: tier === 'luxury' ? h.r.pick(['open', 'stringer', 'solid'] as const) : 'solid',
    railing: tier === 'modest' ? 'metal' : facade.railing.style === 'solid' ? 'metal' : h.r.pick([facade.railing.style, 'glass', 'metal'] as const),
    treadMaterial: /^(tile|terrazzo|kota|checker)/.test(interior.floor.main) ? (tier === 'modest' ? 'kota' : interior.stone === 'microcement' ? 'oak' : interior.wood) : interior.wood, railingMaterial: interior.metal,
  });
}

// ---------- doors ----------

const EASE: Partial<Record<Space, number>> = { corridor: 0, foyer: 0.6, family: 0.8, dining: 1, living: 2.2, stair: 2.8 };

interface DoorKind {
  style: string;
  width: number;
  height?: number;
}

function innerDoor(h: Shell, room: Place, from: Place): DoorKind {
  const { tier, interior } = h.spec;
  const luxury = tier === 'luxury';
  const plain = tier === 'modest' ? 'flush' : luxury ? 'groove' : /shaker/.test(interior.kitchen.face) ? 'panel' : 'groove';
  const steel = interior.metal === 'black-metal' || interior.metal === 'gunmetal';
  switch (room.type) {
    case 'bath': case 'powder': return { style: 'flush', width: luxury ? 0.85 : 0.75 };
    case 'store': return { style: 'louvre', width: 0.75 };
    case 'utility': return { style: tier === 'modest' ? 'flush' : 'louvre', width: 0.8 };
    case 'dressing': return { style: luxury ? 'pocket' : 'louvre', width: 0.85 };
    case 'pooja': return { style: 'double', width: luxury ? 1.5 : 1.2 };
    case 'study': case 'library': return { style: tier === 'modest' ? 'panel' : steel ? 'glass-steel' : 'french', width: steel ? 0.95 : 1.4 };
    case 'kitchen': return { style: tier === 'modest' ? 'opening' : steel ? 'glass-steel' : 'pocket', width: tier === 'modest' ? 1 : 0.95 };
    case 'gym': case 'bar': return { style: steel ? 'glass-steel' : 'glass', width: 0.95 };
    case 'theatre': return { style: 'groove', width: 1 };
    case 'garage': return { style: 'flush', width: 0.9 };
    default: return { style: from.type === 'dressing' ? 'opening' : plain, width: luxury ? 1 : 0.9 };
  }
}

const taken = new WeakMap<Shell, Map<Id, [number, number][]>>();

const used = (h: Shell, wall: Id): [number, number][] => {
  let m = taken.get(h);
  if (!m) taken.set(h, (m = new Map()));
  let list = m.get(wall);
  if (!list) m.set(wall, (list = []));
  return list;
};

/** Whether a stretch of wall has nothing in it yet. */
const clearAt = (h: Shell, wall: Id, s0: number, s1: number, gap = 0.12): boolean => used(h, wall).every(([a, b]) => s1 < a - gap || s0 > b + gap);

function put(h: Shell, e: Edge, t: number, style: string, width: number, height: number, sill: number, extra: Partial<Opening> = {}): Opening {
  const f = (v: number): number => Math.round(v * 1000) / 1000;
  used(h, e.wall.id).push([t - width / 2, t + width / 2]);
  return h.draft.opening(e.wall, f(t), openingStyle(style).type, style, f(width), f(height), f(sill), extra);
}

const NARROW = 0.2;

/** Hangs a door in the best corner of a stretch of wall, opening into `room`. */
function hang(h: Shell, e: Edge, room: Place, kind: DoorKind, toward: Vec2 | null): Opening | null {
  const span = e.s1 - e.s0 - NARROW * 2;
  let { width } = kind;
  let { style } = kind;
  if (span < width) {
    if (openingStyle(style).leaves > 1 || width > 0.95) {
      style = h.spec.tier === 'modest' ? 'flush' : 'groove';
      width = 0.9;
    }
    width = Math.min(width, Math.max(0.65, Math.floor(span * 20) / 20));
    if (span < width - 0.01) return null;
  }
  const cell = e.left === room ? e.leftCell! : e.rightCell!;
  const level = Math.abs(e.wall.a.y - e.wall.b.y) < 1e-6;
  const base = level ? e.wall.a.x : e.wall.a.y;
  const [lo, hi] = level ? [cell.rect.x0, cell.rect.x1] : [cell.rect.y0, cell.rect.y1];
  const wide = openingStyle(style).leaves > 1 || width >= 1.2;
  const options: { t: number; low: boolean; cost: number }[] = [];
  const add = (t: number, low: boolean, bias: number): void => {
    if (t - width / 2 < e.s0 + NARROW - 0.01 || t + width / 2 > e.s1 - NARROW + 0.01 || !clearAt(h, e.wall.id, t - width / 2, t + width / 2)) return;
    const p = pointOn(e, t);
    // Distance to the nearest corner of the room it opens into.
    const corner = Math.min(Math.abs(base + t - width / 2 - lo), Math.abs(hi - base - t - width / 2));
    options.push({ t, low, cost: corner * 1.2 + (toward ? Math.hypot(p.x - toward.x, p.y - toward.y) * 0.35 : 0) + bias });
  };
  add(e.s0 + NARROW + width / 2, true, 0);
  add(e.s1 - NARROW - width / 2, false, 0);
  add((e.s0 + e.s1) / 2, true, wide ? -3 : 1.4);
  if (!options.length) for (let t = e.s0 + NARROW + width / 2; t < e.s1 - NARROW - width / 2; t += 0.1) add(t, true, 2);
  const best = options.sort((a, b) => a.cost - b.cost)[0];
  if (!best) return null;
  const height = Math.min(kind.height ?? Math.min(h.head, h.spec.tier === 'luxury' ? 2.4 : 2.1), h.spec.storey - 0.35);
  const extra: Partial<Opening> = {};
  if (e.left === room) extra.flipSide = true;
  if (!best.low) extra.flipHand = true;
  if (!isOut(e.left) && !isOut(e.right)) Object.assign(extra, innerDoorFinish(style, h.spec.interior));
  return put(h, e, best.t, style, width, style === 'opening' ? h.head : height, 0, extra);
}

const has = (e: Edge, p: Place): boolean => e.left === p || e.right === p;
const across = (e: Edge, p: Place): Place | null => (e.left === p ? e.right : e.left);

function doors(h: Shell): void {
  const { spec, r } = h;
  const walls = h.edges.filter((e) => e.wall.role !== 'divider');
  const dividers = h.edges.filter((e) => e.wall.role === 'divider');

  // ---------- front door ----------
  const ways: { e: Edge; side: 'left' | 'right'; score: number; under: Place | null; place: Place }[] = [];
  for (const e of walls) for (const side of ['left', 'right'] as const) {
    const inside = side === 'left' ? e.right : e.left;
    const outer = side === 'left' ? e.left : e.right;
    if (!inside || inside.level !== 0 || !isOut(outer) || !['foyer', 'living', 'corridor', 'dining'].includes(inside.type) || outer?.type === 'deck') continue;
    const look = facing(e, side);
    const l = e.s1 - e.s0;
    if (l < 1.35 || look === 'back') continue;
    const type = inside.type === 'foyer' ? 4 : inside.type === 'living' ? 2.4 : inside.type === 'corridor' ? 1.8 : 1;
    ways.push({ e, side, place: inside, under: outer, score: type + (look === 'front' ? 2.4 : 0) + (outer?.type === 'verandah' ? 1.6 : outer?.type === 'porch' ? 0.5 : 0) + Math.min(1, l / 6) });
  }
  ways.sort((a, b) => b.score - a.score);
  const way = ways[0];
  if (way) {
    const { e, side, place } = way;
    const st = openingStyle(spec.facade.windows.door);
    const l = e.s1 - e.s0 - NARROW * 2;
    let style = st.id;
    let width = st.width;
    if (l < width + 0.1) [style, width] = l > 1.95 && spec.tier !== 'modest' ? ['main-sidelight', 1.8] : ['main', Math.min(1.2, l)];
    const height = Math.min(Math.max(h.head, spec.tier === 'luxury' ? Math.min(st.height, h.head + 0.15) : h.head), spec.storey - 0.4);
    // A foyer has its door in the middle, a living room to one side so that a wall stays free.
    const t = place.type === 'foyer' || l < width + 1.4 ? (e.s0 + e.s1) / 2 : r.chance(0.5) ? e.s0 + NARROW + 0.15 + width / 2 : e.s1 - NARROW - 0.15 - width / 2;
    const door = put(h, e, t, style, width, height, 0, { ...(side === 'right' ? { flipSide: true } : {}), ...(t > (e.s0 + e.s1) / 2 ? { flipHand: true } : {}) });
    const out = OUTWARD[facing(e, side)];
    const p = pointOn(e, t);
    h.entry = { door, at: { x: p.x + out.x * HALF, y: p.y + out.y * HALF }, out, place, under: way.under, foot: p, wide: door.width };
  }

  // ---------- rooms ----------
  const reached = new Set<Place>();
  const rooms = h.places.filter((p) => p.id && p.type !== 'void' && p.type !== 'courtyard');
  // Living rooms first: they open to each other.
  for (const p of rooms) if (PUBLIC.has(p.type)) reached.add(p);
  const joined = new Set<string>();
  const key = (a: Place, b: Place): string => [h.places.indexOf(a), h.places.indexOf(b)].sort().join('-');
  for (const e of dividers) if (e.left && e.right) joined.add(key(e.left, e.right));
  const pairs = new Map<string, Edge[]>();
  for (const e of walls) if (e.left && e.right && PUBLIC.has(e.left.type) && PUBLIC.has(e.right.type) && e.left.type !== 'stair' && e.right.type !== 'stair') {
    const k = key(e.left, e.right);
    if (!joined.has(k)) pairs.set(k, [...(pairs.get(k) ?? []), e]);
  }
  for (const list of pairs.values()) {
    const e = list.sort((a, b) => b.s1 - b.s0 - (a.s1 - a.s0))[0]!;
    const l = e.s1 - e.s0 - NARROW * 2;
    if (l < 0.9) continue;
    const w = Math.min(l, spec.tier === 'modest' ? 1.6 : spec.tier === 'medium' ? 2.4 : 3.2, Math.max(1.1, l * 0.66));
    const arch = spec.facade.features.includes('arches');
    put(h, e, (e.s0 + e.s1) / 2, arch && w < 2.2 ? 'arch' : 'opening', w, Math.min(h.head + 0.1, spec.storey - 0.35), 0);
  }

  const order = rooms.filter((p) => !PUBLIC.has(p.type)).sort((a, b) => Number(!!a.of) - Number(!!b.of));
  const kids = (p: Place): Vec2 | null => {
    const q = rooms.filter((x) => x.of === p.key && x.level === p.level);
    return q.length ? middle(q[0]!.box) : null;
  };
  const linkTo = (p: Place, pick: (q: Place) => number | null): boolean => {
    const options = walls.filter((e) => has(e, p) && across(e, p)).flatMap((e) => {
      const q = across(e, p)!;
      const l = e.s1 - e.s0 - NARROW * 2;
      const k = isOut(q) || q === p || l < 0.62 ? null : pick(q);
      // A short piece of wall only takes a door that is too narrow for furniture.
      return k === null ? [] : [{ e, q, cost: k - Math.min(l, 3) * 0.3 + (l < 0.8 && !['bath', 'powder', 'store'].includes(p.type) ? 2.5 : 0) }];
    }).sort((a, b) => a.cost - b.cost);
    for (const o of options) {
      // Doors to a bath are near the way in, bedroom doors near the bath: the rest of the room stays quiet.
      const near = p.of ? hallDoor(h, o.q) : kids(p);
      if (hang(h, o.e, p, innerDoor(h, p, o.q), near)) return true;
    }
    return false;
  };
  for (const p of order) {
    let ok = false;
    if (p.of) ok = linkTo(p, (q) => (q.key === p.of ? 0 : null));
    if (!ok) ok = linkTo(p, (q) => (!PUBLIC.has(q.type) ? null : (EASE[q.type] ?? 3) + (p.type === 'kitchen' && q.type === 'dining' ? -2 : 0) + (p.type === 'garage' && q.type === 'foyer' ? -0.6 : 0)));
    if (!ok) ok = linkTo(p, (q) => (['bath', 'powder', 'courtyard', 'void', 'garage', 'pooja', 'theatre'].includes(q.type) ? null : 1));
    if (ok) reached.add(p);
  }

  // Back door from the utility room or the kitchen.
  const back = rooms.find((p) => p.type === 'utility' && p.level === 0) ?? rooms.find((p) => p.type === 'kitchen' && p.level === 0);
  if (back) {
    const e = walls.filter((q) => has(q, back) && isOut(across(q, back)) && q.s1 - q.s0 > 1.6 && facing(q, q.left === back ? 'right' : 'left') !== 'front').sort((a, b) => b.s1 - b.s0 - (a.s1 - a.s0))[0];
    if (e && (back.type === 'utility' || e.s1 - e.s0 > 3.6)) hang(h, e, back, { style: spec.tier === 'modest' ? 'flush' : 'glass', width: 0.85 }, null);
  }

  // Garage door towards the road.
  for (const p of rooms.filter((q) => q.type === 'garage')) {
    const e = walls.filter((q) => has(q, p) && isOut(across(q, p))).sort((a, b) => score(b) - score(a))[0];
    function score(q: Edge): number {
      return (facing(q, q.left === p ? 'right' : 'left') === 'front' ? 20 : 0) + q.s1 - q.s0;
    }
    if (!e) continue;
    const l = e.s1 - e.s0 - 0.5;
    const timber = /wood|cedar|teak|oak|cladding|mahogany|walnut/.test(spec.facade.facade.accent + spec.facade.facade.door);
    const [style, w] = l > 5 ? ['garage-wide', Math.min(5.2, l)] : [timber ? 'garage-timber' : 'garage', Math.min(3.2, l)];
    put(h, e, (e.s0 + e.s1) / 2, style as string, w as number, Math.min(2.4, spec.storey - 0.5), 0);
  }
}

/** Middle of the door a room is entered by, for placing things near or far from it. */
function hallDoor(h: Shell, p: Place): Vec2 | null {
  for (const e of h.edges) {
    if (!has(e, p)) continue;
    const q = across(e, p);
    if (!q || !PUBLIC.has(q.type)) continue;
    const s = used(h, e.wall.id).find(([a, b]) => a >= e.s0 - 0.01 && b <= e.s1 + 0.01);
    if (s) return pointOn(e, (s[0] + s[1]) / 2);
  }
  // Not hung yet: the wall to the hall is near enough.
  const e = h.edges.filter((x) => has(x, p) && across(x, p) && PUBLIC.has(across(x, p)!.type)).sort((a, b) => b.s1 - b.s0 - (a.s1 - a.s0))[0];
  return e ? pointOn(e, (e.s0 + e.s1) / 2) : null;
}

// ---------- windows ----------

type Glass = 'usual' | 'big' | 'small' | 'garden' | 'kitchen' | 'tall' | 'stair';

function windows(h: Shell): void {
  const { spec, r, head } = h;
  const { tier, facade, interior } = spec;
  const luxury = tier === 'luxury';
  const low = tier !== 'luxury' && facade.roof.styles[0] === 'flat';
  const shade = low && !facade.features.includes('shutters') ? 0.45 : 0;
  const lined = interior.metal === 'black-metal' || /Industrial|Japandi|Compact/i.test(interior.name) ? 'blind' : 'drape';
  const centres: Vec2[] = [];

  const outside = h.edges.filter((e) => e.wall.role === 'exterior').map((e) => {
    const side = isOut(e.left) || e.left?.type === 'courtyard' ? 'left' as const : 'right' as const;
    return { e, side, look: facing(e, side), room: side === 'left' ? e.right! : e.left!, outer: side === 'left' ? e.left : e.right };
  }).filter((o) => o.room && o.room.id && o.room.type !== 'courtyard');

  // Every terrace gets a door, best from the hall, else from the largest bedroom.
  const doorTo = new Map<Place, Place>();
  for (const t of h.places) {
    if (!['terrace', 'deck', 'verandah', 'balcony'].includes(t.type)) continue;
    const next = outside.filter((o) => o.outer === t && o.e.s1 - o.e.s0 > 1.5);
    const rank: Partial<Record<Space, number>> = t.level ? { corridor: 5, family: 6, stair: 0, master: 4, bedroom: 3, kids: 2, gym: 3, bar: 4, study: 2, living: 5, dining: 5 } : { living: 6, dining: 6, family: 6, corridor: 3, kitchen: 1, master: 3, foyer: 1 };
    const best = next.sort((a, b) => (rank[b.room.type] ?? 0) - (rank[a.room.type] ?? 0) + (b.e.s1 - b.e.s0 - a.e.s1 + a.e.s0) * 0.1)[0];
    if (best && (rank[best.room.type] ?? 0) > 0) doorTo.set(t, best.room);
  }

  // Balconies in front of the best bedrooms.
  const want = spec.floors.length > 1 ? (luxury ? 2 : tier === 'medium' ? 1 : r.chance(0.4) ? 1 : 0) : 0;
  const rank = (t: Space): number => ({ master: 3, family: 2.6, bedroom: 1.4, kids: 1, corridor: 0.6 } as Partial<Record<Space, number>>)[t] ?? 0;
  const spots = outside.filter((o) => o.room.level > 0 && !o.outer && (o.look === 'front' || (o.look === 'back' && luxury)) && rank(o.room.type) > 0 && o.e.s1 - o.e.s0 > 2.7)
    .sort((a, b) => rank(b.room.type) + (b.look === 'front' ? 1.5 : 0) - rank(a.room.type) - (a.look === 'front' ? 1.5 : 0));
  const picked = new Set(spots.slice(0, want));

  for (const o of outside) {
    const { e, room, look, outer } = o;
    const l = e.s1 - e.s0;
    const clear = l - 0.46;
    if (clear < 0.5) continue;
    const t: Space = room.type;
    if (t === 'theatre' || (t === 'garage' && look === 'front')) continue;
    const garden = (outer && doorTo.get(outer) === room) || (outer?.type === 'deck' && ['living', 'dining', 'family'].includes(t));
    const balcony = picked.has(o);
    let kind: Glass;
    if (garden || balcony) kind = 'garden';
    else if (outer?.type === 'courtyard') kind = PUBLIC.has(t) ? 'garden' : t === 'bath' || t === 'powder' ? 'small' : 'usual';
    else if (['bath', 'powder', 'utility', 'store', 'pooja', 'dressing', 'garage'].includes(t)) kind = 'small';
    else if (t === 'kitchen') kind = 'kitchen';
    else if (t === 'stair') kind = 'stair';
    else if (t === 'foyer') kind = 'tall';
    else if (t === 'void') kind = 'big';
    else if ((t === 'living' || t === 'dining' || t === 'family') && look === 'back' && room.level === 0 && l > 2.4 && !outer) kind = 'garden';
    else if (['living', 'family', 'master', 'dining', 'gym'].includes(t) && (look === 'front' || look === 'back')) kind = 'big';
    else kind = 'usual';

    const spec2 = facade.windows;
    const id = kind === 'garden' ? spec2.garden : kind === 'big' ? spec2.big : kind === 'small' ? spec2.small : kind === 'tall' ? 'slit' : kind === 'stair' ? (luxury ? 'full-height' : spec2.usual) : spec2.usual;
    let st = openingStyle(id);
    let sill = st.sill;
    let top = head;
    let h0 = 0;
    const covered = !!outer && outer.type !== 'courtyard';
    if (kind === 'garden') {
      if (st.id === 'sliding' && clear > 4.4 && luxury) st = openingStyle('sliding-wide');
      if (clear < 1.5) st = openingStyle(st.id === 'french' ? 'glass' : interior.metal === 'black-metal' ? 'glass-steel' : 'glass');
      sill = 0;
    } else if (kind === 'kitchen') {
      sill = 1.05;
      if (st.id === 'full-height' || st.id === 'picture') st = openingStyle('sliding-window');
    } else if (kind === 'small') {
      h0 = Math.min(st.height, 0.75);
      sill = head - h0;
    } else if (kind === 'stair') {
      // Light over the half landing.
      const landing = spec.storey / 2;
      if (room.level < spec.floors.length - 1) {
        sill = Math.min(landing + 0.5, spec.storey - 1.35);
        top = Math.min(spec.storey - 0.4, sill + 1.2);
        if (st.id === 'full-height' || st.id === 'slit') st = openingStyle('picture');
      } else if (st.id === 'full-height') sill = 0.5;
    } else if (st.id === 'clerestory') sill = head - st.height;
    if (st.id === 'full-height' && room.level > 0 && !covered) sill = 0.05;
    const height = h0 || top - sill;
    if (height < 0.35) continue;

    // How many, and how wide.
    let n = 1;
    let w = st.width;
    if (kind === 'garden') w = Math.min(clear, st.id === 'french' ? Math.min(2.2, st.width) : ['glass', 'glass-steel'].includes(st.id) ? st.width : Math.max(st.width * 0.8, Math.min(st.width * 1.35, clear * 0.7)));
    else if (kind === 'small') w = Math.min(clear, st.id === 'clerestory' || st.id === 'steel-grid' ? 1.2 : st.width);
    else if (kind === 'tall') {
      w = 0.45;
      n = 2;
    } else if (st.width < 1.35) n = Math.max(1, Math.min(4, Math.round(clear / (st.width * (kind === 'big' ? 1.75 : 2.3)))));
    else {
      n = clear > 5.4 ? 2 : 1;
      w = Math.max(0.75, Math.min(st.width * (kind === 'big' ? 1.3 : 1), (clear / n) * (kind === 'big' ? 0.68 : 0.52)));
    }
    if (kind === 'stair') {
      n = 1;
      w = Math.min(w, 1.5);
    }
    w = Math.min(w, clear / n - (n > 1 ? 0.3 : 0));
    if (w < 0.42) continue;
    w = Math.round(w * 20) / 20;
    const extra: Partial<Opening> = {};
    if (st.type === 'window') {
      if (shade && !covered && kind !== 'stair' && w > 0.5) extra.sunshade = shade;
      if (tier !== 'luxury' && low && room.level === 0 && ['casement', 'casement-3', 'sliding-window'].includes(st.id)) extra.grille = true;
    }
    if (['living', 'family', 'master', 'bedroom', 'kids', 'guest', 'dining', 'study', 'library'].includes(t) && height > 1) {
      extra.curtain = t === 'living' || t === 'dining' ? (height > 1.9 ? 'sheer' : 'drape') : lined;
      if (extra.curtain !== 'blind') extra.curtainMaterial = extra.curtain === 'sheer' ? 'sheer-white' : interior.curtain;
    } else if (t === 'kitchen' && r.chance(0.4)) extra.curtain = 'roman';
    if (st.type === 'door' && o.side === 'right') extra.flipSide = true;

    for (let i = 0; i < n; i++) {
      let s = e.s0 + 0.23 + (clear * (i + 0.5)) / n;
      if (kind === 'tall') s = i === 0 ? e.s0 + 0.55 : e.s1 - 0.55;
      if (kind === 'small' && t === 'bath' && clear > 2.4) s = e.s0 + 0.23 + clear * 0.5;
      // Lines up with a window on the floor below when it is nearly over it.
      const p = pointOn(e, s);
      const below = centres.find((c) => Math.abs(c.x - p.x) < 0.7 && Math.abs(c.y - p.y) < 0.7 && Math.hypot(c.x - p.x, c.y - p.y) > 0.001);
      if (below) {
        const moved = s + (below.x - p.x) + (below.y - p.y);
        if (moved - w / 2 > e.s0 + 0.2 && moved + w / 2 < e.s1 - 0.2) s = moved;
      }
      const tries = [0, 0.3, -0.3, 0.6, -0.6, 1, -1, 1.5, -1.5, 2, -2, 2.6, -2.6];
      const move = tries.find((q) => s + q - w / 2 > e.s0 + 0.18 && s + q + w / 2 < e.s1 - 0.18 && clearAt(h, e.wall.id, s + q - w / 2, s + q + w / 2, 0.25));
      if (move === undefined) continue;
      const op = put(h, e, s + move, st.id, w, st.type === 'door' ? head : height, st.type === 'door' ? 0 : sill, extra);
      centres.push(pointOn(e, op.t));
      if (balcony) {
        const out = OUTWARD[look];
        const deep = luxury ? 1.6 : 1.2;
        const wide = Math.min(l - 0.1, Math.max(2.4, luxury ? l * 0.9 : w + 1.6));
        const c = pointOn(e, Math.min(e.s1 - 0.05 - wide / 2, Math.max(e.s0 + 0.05 + wide / 2, op.t)));
        const rect: Rect = { x0: c.x - wide / 2, x1: c.x + wide / 2, y0: out.y < 0 ? c.y - HALF - deep : c.y + HALF - 0.02, y1: out.y < 0 ? c.y - HALF + 0.02 : c.y + HALF + deep };
        const slab = h.draft.slab(h.project.levels[room.level]!.id, rectOf(rect), 'balcony', facade.outside.deck, { thickness: 0.16, top: 0.01, railing: facade.railing.style, railingMaterial: facade.railing.material, soffit: facade.roof.soffit, name: 'Balcony' });
        h.balconies.push({ place: room, rect, side: look, slab });
      }
    }
  }

  // Large fixed panes get a part that opens where the room would have too little air without it, as few as will do.
  const air = new Map<Place, { area: number; fixed: { q: Opening; rank: number }[] }>();
  for (const o of outside) {
    const e = air.get(o.room) ?? { area: 0, fixed: [] };
    for (const q of Object.values(h.project.entities)) {
      if (q.kind !== 'opening' || q.wallId !== o.e.wall.id || q.t < o.e.s0 || q.t > o.e.s1) continue;
      const share = openShare(q);
      e.area += q.width * q.height * share;
      // The front keeps its clear panes as long as another side can help.
      if (!share) e.fixed.push({ q, rank: q.width * q.height - (o.look === 'front' ? 100 : 0) });
    }
    air.set(o.room, e);
  }
  for (const [room, { area, fixed }] of air) {
    let have = area;
    for (const { q } of fixed.sort((a, b) => b.rank - a.rank)) {
      if (have >= room.area * 0.13) break;
      q.opens = true;
      have += q.width * q.height * openShare(q);
    }
  }
}

// ---------- slabs, columns and roofs ----------

function slabs(h: Shell): void {
  const { spec, draft: d, project } = h;
  const { facade, tier } = spec;
  const pitched = facade.roof.styles[0] !== 'flat';
  const single = spec.floors.length === 1;
  const plinth = spec.plinth;
  const lay = (p: Place, slab: Slab): void => {
    h.slabs.set(p, [...(h.slabs.get(p) ?? []), slab]);
  };

  for (const p of h.places.filter((q) => OUTSIDE.has(q.type) && q.level === 0)) {
    const b = p.box;
    const ground = project.levels[0]!.id;
    // Runs under the walls of the rooms beside it, and out to their face.
    const wide = offsetRegions(unionRings(p.cells.map((c) => rectOf(c.rect))), HALF);
    const shape = subtract(wide, h.outline[0]!)[0]?.outer ?? rectOf(b);
    if (p.type === 'porch') lay(p, d.slab(ground, simplifyRing(shape), 'driveway', facade.outside.drive, { top: 0.05, thickness: 0.1, name: p.name }));
    else if (p.type === 'verandah') lay(p, d.slab(ground, simplifyRing(shape), 'porch', facade.outside.deck, { top: -0.02, thickness: plinth, name: p.name }));
    else if (p.type === 'deck') lay(p, d.slab(ground, simplifyRing(shape), 'deck', tier === 'modest' ? facade.outside.deck : /deck|teak|oak/.test(facade.outside.deck) ? facade.outside.deck : 'deck-teak', { top: -0.02, thickness: 0.15, name: p.name }));
    if (p.type === 'garden') continue;

    // Something to stand on: columns at free corners, and in between when the span is long.
    const over = spec.floors.length > 1 ? h.places.filter((q) => q.level === 1 && !(q.type === 'terrace' && p.type === 'deck') && q.cells.some((c) => c.rect.x0 < b.x1 - 0.3 && c.rect.x1 > b.x0 + 0.3 && c.rect.y0 < b.y1 - 0.3 && c.rect.y1 > b.y0 + 0.3)) : [];
    const roofed = single ? p.type !== 'deck' : over.length > 0;
    if (roofed) posts(h, p);
    if (single && !pitched && p.type !== 'deck') {
      const top = Math.max(spec.storey - 0.42, Math.min(spec.storey - 0.12, h.head + 0.55));
      lay(p, d.slab(ground, simplifyRing(shape), 'canopy', 'roof-terrace', { top, thickness: 0.18, soffit: facade.roof.soffit, name: '' }));
    }
  }

  // Whatever lies over an open terrace higher up stands on columns too.
  for (let li = 1; li + 1 < spec.floors.length; li++) {
    for (const p of h.places.filter((q) => q.level === li && (q.type === 'terrace' || q.type === 'verandah'))) {
      const b = p.box;
      if (h.places.some((q) => q.level === li + 1 && q.type !== 'garden' && q.type !== 'courtyard' && q.cells.some((c) => Math.min(c.rect.x1, b.x1) - Math.max(c.rect.x0, b.x0) > 0.6 && Math.min(c.rect.y1, b.y1) - Math.max(c.rect.y0, b.y0) > 0.6))) posts(h, p);
    }
  }

  // Terraces on the floors above: over rooms, porches and verandahs, but not over a deck.
  for (let li = 1; li < spec.floors.length; li++) {
    const open = h.places.filter((q) => q.level === li && (q.type === 'terrace' || q.type === 'verandah' || q.type === 'balcony'));
    if (!open.length) continue;
    const covered = h.places.filter((q) => q.level === li - 1 && q.type !== 'deck' && q.type !== 'garden' && q.type !== 'courtyard').flatMap((q) => q.cells.map((c) => rectOf(c.rect)));
    const base = offsetRegions(unionRings(covered), HALF);
    const area = intersect(offsetRegions(unionRings(open.flatMap((q) => q.cells.map((c) => rectOf(c.rect)))), HALF), base);
    for (const g of subtract(area, offsetRegions(h.outline[li]!, -0.2))) {
      if (regionArea(g) < 2.2) continue;
      const q = open.find((o) => o.cells.some((c) => intersect([g], unionRings([rectOf(c.rect)])).some((x) => regionArea(x) > 1.5))) ?? open[0]!;
      const ring = simplifyRing(g.outer);
      lay(q, d.slab(project.levels[li]!.id, ring, 'balcony', facade.outside.deck, { holes: g.holes.length ? g.holes : undefined, thickness: 0.17, top: 0.02, railing: facade.railing.style, railingMaterial: facade.railing.material, soffit: facade.roof.soffit, name: q.name }));
    }
  }

  // Landing and steps at the front door.
  const { entry } = h;
  if (entry) {
    const { at, out, door } = entry;
    const side: Vec2 = { x: -out.y, y: out.x };
    const ground = project.levels[0]!.id;
    const under = entry.under?.type;
    const strip = (from: number, to: number, w: number, top: number, name = ''): void => {
      const q = (a: number, s: number): Vec2 => ({ x: at.x + out.x * a + side.x * s, y: at.y + out.y * a + side.y * s });
      d.slab(ground, [q(from, -w / 2), q(to, -w / 2), q(to, w / 2), q(from, w / 2)], 'porch', facade.outside.deck, { top, thickness: Math.max(0.1, plinth + top), edge: facade.facade.plinth, name });
    };
    const n = Math.max(0, Math.round(plinth / 0.155) - 1);
    if (under === 'verandah') {
      const b = entry.under!.box;
      const deep = out.y < 0 ? at.y - b.y0 + HALF : out.x > 0 ? b.x1 - at.x + HALF : at.x - b.x0 + HALF;
      for (let i = 0; i < n; i++) strip(deep + i * 0.3 - 0.01, deep + (i + 1) * 0.3, door.width + 1.2, -0.02 - ((i + 1) * plinth) / (n + 1));
      entry.foot = { x: at.x + out.x * (deep + n * 0.3), y: at.y + out.y * (deep + n * 0.3) };
      entry.wide = door.width + 1.2;
    } else {
      const deep = under === 'porch' ? 1.1 : tier === 'luxury' ? 2.2 : 1.3;
      const w = door.width + (tier === 'luxury' ? 2.4 : 1);
      strip(-0.02, deep, w, -0.02);
      for (let i = 0; i < n; i++) strip(deep + i * 0.3 - 0.01, deep + (i + 1) * 0.3, w, -0.02 - ((i + 1) * plinth) / (n + 1));
      entry.foot = { x: at.x + out.x * (deep + n * 0.3), y: at.y + out.y * (deep + n * 0.3) };
      entry.wide = w;
      // Shelter over the door, unless the floor above already gives it.
      const sheltered = under === 'porch' || h.balconies.some((q) => q.place.level === 1 && at.x > q.rect.x0 && at.x < q.rect.x1 && q.side === 'front');
      if (!sheltered) {
        const q = (a: number, s: number): Vec2 => ({ x: at.x + out.x * a + side.x * s, y: at.y + out.y * a + side.y * s });
        const reach = tier === 'luxury' ? 2 : 1.2;
        const thickness = tier === 'luxury' ? 0.18 : 0.14;
        const half = w / 2 + 0.1;
        d.slab(ground, [q(-0.02, -half), q(reach, -half), q(reach, half), q(-0.02, half)], 'canopy', facade.facade.trim, { top: door.height + 0.42, thickness, soffit: /cladding|cedar|teak|oak|wood/.test(facade.facade.accent) ? facade.facade.accent : facade.roof.soffit });
        if (tier === 'luxury' && facade.features.includes('columns')) for (const s of [-1, 1]) d.column(ground, q(reach - 0.25, s * (half - 0.25)), column(h, door.height + 0.28 + (plinth > 0 ? 0 : 0)));
      }
    }
  }
  // Steps from a deck or verandah into the garden.
  for (const p of h.places.filter((q) => q.level === 0 && q.type === 'deck')) {
    const b = p.box;
    const n = Math.max(0, Math.round(plinth / 0.16) - 1);
    const w = Math.min(3, (b.x1 - b.x0) * 0.7);
    const c = (b.x0 + b.x1) / 2;
    const y = b.y1 > (h.box.y0 + h.box.y1) / 2 ? b.y1 + HALF : b.y0 - HALF;
    const k = y > (h.box.y0 + h.box.y1) / 2 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const y0 = y + k * i * 0.32;
      const y1 = y0 + k * 0.33;
      d.slab(project.levels[0]!.id, rectOf({ x0: c - w / 2, x1: c + w / 2, y0: Math.min(y0, y1), y1: Math.max(y0, y1) }), 'deck', (h.slabs.get(p)?.[0]?.material) ?? 'deck-teak', { top: -0.02 - ((i + 1) * plinth) / (n + 1), thickness: 0.12 });
    }
  }
}

const column = (h: Shell, height?: number): Partial<{ shape: 'rect' | 'round'; width: number; depth: number; material: string; decorative: boolean; height: number }> => {
  const { column: c } = h.spec.facade;
  const w = c.shape === 'round' ? (h.spec.tier === 'luxury' ? 0.42 : 0.24) : h.spec.tier === 'luxury' ? 0.4 : 0.3;
  return { shape: c.shape, width: w, depth: w, material: c.material, decorative: true, ...(height ? { height } : {}) };
};

/** Columns around an open place that has a roof or a floor over it. */
function posts(h: Shell, p: Place): void {
  const b = p.box;
  const inside = h.places.filter((q) => q.level === p.level && q.id).flatMap((q) => q.cells.map((c) => c.rect));
  const near = (x: number, y: number): boolean => inside.some((q) => x > q.x0 - 0.3 && x < q.x1 + 0.3 && y > q.y0 - 0.3 && y < q.y1 + 0.3);
  const most = p.type === 'verandah' ? 2.7 : 5.2;
  // Flush with the walls above and below.
  const inset = Math.max(0, (column(h).width ?? 0.3) / 2 - HALF);
  const done: Vec2[] = [];
  const put1 = (x: number, y: number): void => {
    if (near(x, y) || done.some((q) => Math.hypot(q.x - x, q.y - y) < 0.6)) return;
    done.push({ x, y });
    h.draft.column(h.project.levels[p.level]!.id, { x, y }, column(h));
  };
  const line = (ax: number, ay: number, bx: number, by: number): void => {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / most));
    for (let i = 0; i <= n; i++) put1(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n);
  };
  const [x0, y0, x1, y1] = [b.x0 + inset, b.y0 + inset, b.x1 - inset, b.y1 - inset];
  const free = (x: number, y: number): boolean => !inside.some((q) => x > q.x0 && x < q.x1 && y > q.y0 && y < q.y1);
  const mx = (x0 + x1) / 2;
  const my = (y0 + y1) / 2;
  if (free(mx, b.y0 - 0.2)) line(x0, y0, x1, y0);
  if (free(mx, b.y1 + 0.2)) line(x0, y1, x1, y1);
  if (free(b.x0 - 0.2, my)) line(x0, y0, x0, y1);
  if (free(b.x1 + 0.2, my)) line(x1, y0, x1, y1);
}

function roofs(h: Shell): void {
  const { spec, draft: d, project, r } = h;
  const { facade } = spec;
  const top = spec.floors.length - 1;
  const style = facade.roof.styles;
  const flat = style[0] === 'flat';
  const parapet = spec.roof.parapet ?? facade.roof.parapet;
  let rings = h.outline[top]!;
  if (!flat && top === 0) {
    // One roof reaches over the porch and the verandah.
    const open = h.places.filter((q) => q.level === 0 && (q.type === 'porch' || q.type === 'verandah')).flatMap((q) => q.cells.map((c) => rectOf(c.rect)));
    if (open.length) rings = offsetRegions(unionRings([...h.places.filter((q) => q.level === 0 && q.id).flatMap((q) => q.cells.map((c) => rectOf(c.rect))), ...open]), HALF);
  }
  const kind = r.pick(style);
  for (const g of rings) {
    const ring = simplifyRing(g.outer);
    const area = regionArea(g);
    if (flat) {
      d.roof(project.levels[top]!.id, ring, 'flat', facade.roof.material, {
        pitch: 0, overhang: parapet >= 0.4 ? Math.min(0.06, spec.roof.overhang) : spec.roof.overhang, thickness: parapet < 0.2 ? 0.2 : 0.15, parapet, parapetMaterial: spec.volume === 'upper' && spec.floors.length > 1 ? facade.facade.accent : facade.roof.parapetMaterial, soffit: facade.roof.soffit, fascia: spec.volume === 'upper' && spec.floors.length > 1 ? facade.facade.accent : facade.roof.fascia, solar: area > 40 ? spec.roof.solar || undefined : undefined,
      });
    } else {
      const shape = ring.length > 4 ? (style.includes('hip') ? 'hip' : 'gable') : kind;
      // Wide houses get a flatter roof, so that it never grows taller than the house below it.
      const q = bounds(ring);
      const [wide, deep] = [q.maxX - q.minX, q.maxY - q.minY];
      const span = Math.min(wide, deep);
      const rise = shape === 'shed' ? 1.5 : shape === 'butterfly' ? 1.4 : { modest: 2.6, medium: 3.4, luxury: 4.2 }[spec.tier];
      // A single slope falls towards the street, or to one side on a narrow plot.
      const fall = shape !== 'shed' ? 0 : deep <= wide || r.chance(0.5) ? 90 : r.pick([0, 180]);
      const run = shape !== 'shed' ? span / 2 : fall === 90 ? deep : wide;
      const steep = (Math.atan(rise / run) * 180) / Math.PI;
      d.roof(project.levels[top]!.id, ring, shape, facade.roof.material, {
        pitch: Math.round(Math.min(spec.roof.pitch, steep) * 10) / 10, ...(shape === 'shed' ? { direction: fall } : {}), overhang: spec.roof.overhang, thickness: 0.14, soffit: facade.roof.soffit, fascia: facade.roof.fascia, gutter: true, chimney: spec.roof.chimney || undefined, solar: area > 50 ? spec.roof.solar || undefined : undefined,
      });
    }
  }
}
