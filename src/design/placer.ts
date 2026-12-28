import { itemDef } from '@/catalog/items';
import { openingStyle } from '@/catalog/openings';
import type { InteriorStyle, Pick } from '@/catalog/styles';
import type { LevelGeom, RoomGeom } from '@/geometry/level';
import { type Region, bounds, convexOverlap, distanceToRing, offsetRegions, orientedRect, pointInRegion, pointInRing, regionArea } from '@/geometry/polygon';
import { add, cross, dist, dot, mad, mul, norm, perp, rad, rotate, segmentCross, sub } from '@/geometry/vec';
import { newItem } from '@/model/create';
import type { Rng } from '@/model/rng';
import type { Id, Item, MaterialRef, Opening, Project, RoomType, Tier, Vec2, Vec3 } from '@/model/types';
import { itemFinishes } from './style';

/*
 * Finds places for furniture in a room: against walls, in groups or free, without blocking doors, windows
 * or the way through.
 */

/** A door, window or wide opening in one side of a room. */
export interface Gap {
  s0: number;
  s1: number;
  kind: 'door' | 'window' | 'void';
  sill: number;
  head: number;
  opening: Opening;
  /** The door's leaf moves into this room. */
  swings: boolean;
}

/** One straight side of a room, seen from inside: `n` points into the room. */
export interface Side {
  p0: Vec2;
  d: Vec2;
  n: Vec2;
  length: number;
  gaps: Gap[];
  walls: Id[];
  /** Faces the open air. */
  outer: boolean;
}

export interface Piece {
  type: string;
  size?: readonly [number, number, number];
  options?: Record<string, number | string | boolean>;
  z?: number;
  mirrored?: boolean;
  materials?: Record<string, MaterialRef>;
  name?: string;
}

interface Standing {
  item: Item | null;
  /** The floor it covers. Corner sofas have two parts. */
  rings: Vec2[][];
  z0: number;
  z1: number;
  /** Chairs and other things that are easily moved do not close a way. */
  loose: boolean;
}

export interface Spot {
  side: Side;
  /** Along the side, to the middle of the piece. */
  s: number;
  at: Vec2;
  rot: number;
}

export interface Want {
  piece: Piece;
  sides?: readonly Side[];
  /** Space left between the wall and the back, m. */
  gap?: number;
  /** Free floor in front, for using it, m. */
  front?: number;
  /** Free wall on both sides, m. */
  flank?: number;
  /** May stand in front of a window even when it is taller than the sill. */
  overWindow?: boolean;
  loose?: boolean;
  /** Higher is better; null rules a spot out. */
  score: (p: Spot) => number | null;
  /** Keeps the floor in front free afterwards. On unless it is set to false. */
  hold?: boolean;
  /** Stands with its side to the wall, such as a bicycle. */
  sideways?: boolean;
  step?: number;
}

const TOL = 0.015;
/** Half the width a person needs to walk through. */
const BODY = 0.27;
const CELL = 0.1;

/** Turns the back of a piece to a wall whose side looks along `n`. */
export const turnTo = (n: Vec2): number => (Math.atan2(n.x, -n.y) * 180) / Math.PI;

/** Sides of a room from its wall faces, with everything that is in them. */
export function sidesOf(g: RoomGeom, lg: LevelGeom, outside: (wall: Id) => boolean): Side[] {
  const list: Side[] = [];
  for (const f of g.faces) {
    if (f.side === 'cap') continue;
    const l = dist(f.p0, f.p1);
    if (l < 0.05) continue;
    const d = norm(sub(f.p1, f.p0));
    const n: Vec2 = { x: d.y, y: -d.x };
    const gaps: Gap[] = [];
    const wall = lg.walls.get(f.wallId);
    for (const o of wall?.openings ?? []) {
      const lo = Math.min(f.s0, f.s1);
      const hi = Math.max(f.s0, f.s1);
      if (o.t < lo - 0.02 || o.t > hi + 0.02) continue;
      const u = f.s1 > f.s0 ? o.t - f.s0 : f.s0 - o.t;
      const st = openingStyle(o.style);
      // A leaf swings to the left of the wall when flipped, and we stand on the side the face looks to.
      const left = f.side === 'left';
      gaps.push({ s0: u - o.width / 2, s1: u + o.width / 2, kind: o.type, sill: o.sill, head: o.sill + o.height, opening: o, swings: o.type === 'door' && st.group !== 'Garage doors' && !/^(sliding|pocket|barn|bifold)/.test(o.style) && Boolean(o.flipSide) === left });
    }
    list.push({ p0: f.p0, d, n, length: l, gaps, walls: [f.wallId], outer: outside(f.wallId) });
  }
  // Joins pieces of one straight side.
  for (let again = true; again;) {
    again = false;
    outer: for (const a of list) for (const b of list) {
      if (a === b || dot(a.d, b.d) < 0.999) continue;
      const end = mad(a.p0, a.d, a.length);
      if (dist(end, b.p0) > 0.03) continue;
      for (const g2 of b.gaps) a.gaps.push({ ...g2, s0: g2.s0 + a.length, s1: g2.s1 + a.length });
      a.length += b.length;
      a.walls.push(...b.walls);
      a.outer = a.outer && b.outer;
      list.splice(list.indexOf(b), 1);
      again = true;
      break outer;
    }
  }
  return list;
}

export interface PlacerOptions {
  project: Project;
  levelId: Id;
  region: Region;
  sides: Side[];
  roomType: RoomType;
  style: InteriorStyle;
  tier: Tier;
  r: Rng;
  /** Floor to ceiling. */
  height: number;
  /** Things that are there already and stay, such as columns and pieces the user locked. */
  fixed?: readonly Item[];
  nextId?: () => Id;
}

/** The floor a piece covers. A corner sofa leaves the space between its two parts free. */
export function floorOf(it: Item): Vec2[][] {
  const [w, d] = it.size;
  if (it.type !== 'sofa-corner') return [orientedRect(it.position, w, d, rad(it.rotation))];
  const part = (x: number, y: number, a: number, b: number): Vec2[] => orientedRect(add(it.position, rotate({ x, y }, rad(it.rotation))), a, b, rad(it.rotation));
  return [part(0, (d - 0.97) / 2, w, 0.97), part((it.options?.side === 'left' ? -1 : 1) * (w / 2 - 0.5), 0, 1, d)];
}

export class Placer {
  readonly project: Project;
  readonly region: Region;
  readonly sides: Side[];
  readonly style: InteriorStyle;
  readonly tier: Tier;
  readonly r: Rng;
  readonly height: number;
  readonly area: number;
  readonly items: Item[] = [];
  private readonly things: Standing[] = [];
  /** Floor that must stay free: door swings and the space in front of cupboards. */
  private readonly zones: Vec2[][] = [];
  private readonly keep: Vec2[][] = [];
  private readonly grid: { x0: number; y0: number; w: number; h: number; block: Int16Array };
  private readonly gates: number[][] = [];

  constructor(private readonly o: PlacerOptions) {
    this.project = o.project;
    this.region = o.region;
    this.sides = o.sides;
    this.style = o.style;
    this.tier = o.tier;
    this.r = o.r;
    this.height = o.height;
    this.area = regionArea(o.region);
    const b = bounds(o.region.outer);
    const w = Math.ceil((b.maxX - b.minX) / CELL) + 1;
    const h = Math.ceil((b.maxY - b.minY) / CELL) + 1;
    this.grid = { x0: b.minX, y0: b.minY, w, h, block: new Int16Array(w * h) };
    const free = offsetRegions([o.region], -BODY + 0.02);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (!free.some((q) => pointInRegion(this.point(i, j), q))) this.grid.block[j * w + i] = 1;
    for (const s of o.sides) for (const g of s.gaps) {
      if (g.kind === 'window') continue;
      const cars = openingStyle(g.opening.style).group === 'Garage doors';
      const wide = g.s1 - g.s0;
      const m = (g.s0 + g.s1) / 2;
      const deep = g.swings ? Math.max(0.75, wide / Math.max(1, openingStyle(g.opening.style).leaves)) + 0.05 : g.kind === 'void' ? 0.6 : 0.55;
      if (cars) continue;
      this.zones.push(this.strip(s, g.s0 - 0.04, g.s1 + 0.04, 0, deep));
      const cells: number[] = [];
      for (const away of [BODY + 0.02, 0.45, 0.6]) for (let u = -wide / 2 + 0.2; u <= wide / 2 - 0.19; u += 0.1) cells.push(...this.cellAt(this.on(s, m + u, away)));
      if (cells.length) this.gates.push(cells);
    }
    for (const it of o.fixed ?? []) this.mark(it, false);
  }

  /** A stretch of open edge towards the next room, that people walk through. */
  open(a: Vec2, b: Vec2): void {
    const l = dist(a, b);
    const cells: number[] = [];
    for (let s = 0.2; s < l - 0.19; s += 0.1) {
      const p = mad(a, norm(sub(b, a)), s);
      for (const n of [perp(norm(sub(b, a))), mul(perp(norm(sub(b, a))), -1)]) cells.push(...this.cellAt(mad(p, n, BODY + 0.05)));
    }
    if (cells.length > 3) this.gates.push(cells);
  }

  /** Ways in and out that have been seen so far. */
  get doors(): Vec2[] {
    const out: Vec2[] = [];
    for (const s of this.sides) for (const g of s.gaps) if (g.kind !== 'window') out.push(this.on(s, (g.s0 + g.s1) / 2, 0));
    return out;
  }

  private point(i: number, j: number): Vec2 {
    return { x: this.grid.x0 + i * CELL, y: this.grid.y0 + j * CELL };
  }

  private cellAt(p: Vec2): number[] {
    const { x0, y0, w, h, block } = this.grid;
    const i = Math.round((p.x - x0) / CELL);
    const j = Math.round((p.y - y0) / CELL);
    return i < 0 || j < 0 || i >= w || j >= h || block[j * w + i]! > 0 ? [] : [j * w + i];
  }

  /** Point `away` from a side, `s` along it. */
  on(side: Side, s: number, away: number): Vec2 {
    return mad(mad(side.p0, side.d, s), side.n, away);
  }

  strip(side: Side, s0: number, s1: number, v0: number, v1: number): Vec2[] {
    return [this.on(side, s0, v0), this.on(side, s1, v0), this.on(side, s1, v1), this.on(side, s0, v1)];
  }

  /** Free floor from a point in a direction, m. */
  reach(p: Vec2, d: Vec2, most = 30): number {
    const far = mad(p, d, most);
    let best = most;
    for (const ring of [this.region.outer, ...this.region.holes]) for (let i = 0; i < ring.length; i++) {
      const hit = segmentCross(p, far, ring[i]!, ring[(i + 1) % ring.length]!);
      if (hit) best = Math.min(best, dist(p, hit.point));
    }
    return best;
  }

  /** Middle of the way in: the first door or wide opening. */
  get entry(): Vec2 | null {
    for (const kind of ['door', 'void'] as const) for (const s of this.sides) for (const g of s.gaps) if (g.kind === kind && !s.outer) return this.on(s, (g.s0 + g.s1) / 2, 0);
    for (const s of this.sides) for (const g of s.gaps) if (g.kind !== 'window') return this.on(s, (g.s0 + g.s1) / 2, 0);
    return null;
  }

  /** Stretches of a side where something of this height can stand. */
  runs(side: Side, height: number, windows = false, margin = 0.06): [number, number][] {
    let out: [number, number][] = [[0, side.length]];
    for (const g of side.gaps) {
      if (g.kind === 'window' && (windows || g.sill >= height - 0.01)) continue;
      const lo = g.s0 - margin;
      const hi = g.s1 + margin;
      out = out.flatMap(([a, b]): [number, number][] => (hi <= a || lo >= b ? [[a, b]] : [[a, lo], [hi, b]])).filter(([a, b]) => b - a > 0.05);
    }
    return out;
  }

  ring(at: Vec2, w: number, d: number, rot: number, grow = 0): Vec2[] {
    return orientedRect(at, w + grow * 2, d + grow * 2, rad(rot));
  }

  /** Whether a rectangle lies in the room and touches nothing. */
  fits(ring: readonly Vec2[], z0 = 0, z1 = 2, soft: boolean | 'things' = false): boolean {
    const c = ring.reduce((s, p) => add(s, mul(p, 1 / ring.length)), { x: 0, y: 0 });
    const small = ring.map((p) => mad(p, norm(sub(c, p)), TOL * 1.5));
    if (!small.every((p) => pointInRegion(p, this.region))) return false;
    for (const r of [this.region.outer, ...this.region.holes]) for (const p of r) if (pointInRing(p, small)) return false;
    if (soft === true) return true;
    if (!soft) {
      if (z0 < 1.95) for (const z of this.zones) if (convexOverlap(ring, z, TOL)) return false;
      if (z0 < 1.2) for (const z of this.keep) if (convexOverlap(ring, z, TOL)) return false;
    }
    return !this.things.some((t) => t.z0 < z1 - 0.01 && t.z1 > z0 + 0.01 && t.rings.some((q) => convexOverlap(ring, q, TOL)));
  }

  /** Whether every way in still leads to every other one. */
  flows(): boolean {
    const { w, h, block } = this.grid;
    const open = this.gates.map((g) => g.filter((c) => block[c] === 0));
    if (open.some((g) => !g.length)) return false;
    if (open.length < 2) return true;
    const seen = new Uint8Array(w * h);
    const todo = [open[0]![0]!];
    seen[todo[0]!] = 1;
    while (todo.length) {
      const c = todo.pop()!;
      const i = c % w;
      for (const q of [i > 0 ? c - 1 : -1, i < w - 1 ? c + 1 : -1, c - w, c + w]) {
        if (q < 0 || q >= w * h || seen[q] || block[q]! > 0) continue;
        seen[q] = 1;
        todo.push(q);
      }
    }
    return open.every((g) => g.some((c) => seen[c]));
  }

  private stamp(ring: readonly Vec2[], by: 1 | -1): void {
    const { x0, y0, w, h, block } = this.grid;
    const c = ring.reduce((s, p) => add(s, mul(p, 1 / ring.length)), { x: 0, y: 0 });
    const e = norm(sub(ring[1]!, ring[0]!));
    const f = perp(e);
    const a = dist(ring[0]!, ring[1]!) / 2 + BODY;
    const b = dist(ring[1]!, ring[2]!) / 2 + BODY;
    const r = Math.hypot(a, b);
    for (let j = Math.max(0, Math.floor((c.y - r - y0) / CELL)); j <= Math.min(h - 1, Math.ceil((c.y + r - y0) / CELL)); j++) {
      for (let i = Math.max(0, Math.floor((c.x - r - x0) / CELL)); i <= Math.min(w - 1, Math.ceil((c.x + r - x0) / CELL)); i++) {
        const q = sub(this.point(i, j), c);
        const u = Math.abs(dot(q, e));
        const v = Math.abs(dot(q, f));
        if (u < a && v < b && Math.hypot(Math.max(0, u - a + BODY), Math.max(0, v - b + BODY)) < BODY) block[j * w + i]! += by;
      }
    }
  }

  private mark(it: Item, loose: boolean): Standing {
    const def = itemDef(it.type);
    const ceiling = def?.mount === 'ceiling';
    const z0 = ceiling ? this.height - it.z - it.size[2] : it.z;
    const t: Standing = { item: it, rings: floorOf(it), z0, z1: ceiling ? this.height : it.z + it.size[2], loose };
    if (def?.flat) return t;
    this.things.push(t);
    if (!loose && z0 < 1.2) for (const q of t.rings) this.stamp(q, 1);
    return t;
  }

  private remove(t: Standing): void {
    this.things.splice(this.things.indexOf(t), 1);
    if (!t.loose && t.z0 < 1.2) for (const q of t.rings) this.stamp(q, -1);
    const i = this.items.indexOf(t.item!);
    if (i >= 0) this.items.splice(i, 1);
  }

  /** Takes away everything put down after a point, to try something else. */
  back(to: { items: number; keep: number }): void {
    while (this.items.length > to.items) {
      const it = this.items[this.items.length - 1]!;
      const t = this.things.find((q) => q.item === it);
      if (t) this.remove(t);
      else this.items.pop();
    }
    this.keep.length = to.keep;
  }

  get point0(): { items: number; keep: number } {
    return { items: this.items.length, keep: this.keep.length };
  }

  sizeOf(p: Piece): [number, number, number] {
    const d = itemDef(p.type);
    return [...(p.size ?? d?.size ?? [0.5, 0.5, 0.5])] as [number, number, number];
  }

  private make(p: Piece, at: Vec2, rot: number): Item {
    const size = this.sizeOf(p).map((x) => Math.round(x * 1000) / 1000) as unknown as Vec3;
    const f = (x: number): number => Math.round(x * 1000) / 1000;
    const it = newItem(this.o.levelId, p.type, { x: f(at.x), y: f(at.y) }, ((Math.round(rot * 10) / 10) % 360 + 360) % 360, {
      size, ...(p.options ? { options: { ...p.options } } : {}), ...(p.z !== undefined ? { z: f(p.z) } : {}), ...(p.mirrored ? { mirrored: true } : {}), ...(p.name ? { name: p.name } : {}),
    });
    if (this.o.nextId) it.id = this.o.nextId();
    const finishes = { ...itemFinishes(p.type, this.style, this.o.roomType, this.r), ...p.materials };
    if (Object.keys(finishes).length) it.materials = finishes;
    if (it.light) it.light = { ...it.light, kelvin: this.style.kelvin };
    return it;
  }

  /** Puts a piece down without asking whether it fits. */
  put(p: Piece, at: Vec2, rot: number, loose = false): Item {
    const it = this.make(p, at, rot);
    this.items.push(it);
    this.mark(it, loose);
    return it;
  }

  /** Puts a piece down when it fits and people can still get past. */
  try(p: Piece, at: Vec2, rot: number, opts: { loose?: boolean; grow?: number; soft?: boolean | 'things' } = {}): Item | null {
    const [w, d, h] = this.sizeOf(p);
    const def = itemDef(p.type);
    const ceiling = def?.mount === 'ceiling';
    const z = p.z ?? def?.z ?? 0;
    const z0 = ceiling ? this.height - z - h : z;
    if (!this.fits(this.ring(at, w, d, rot, opts.grow ?? 0), z0, ceiling ? this.height : z + h, def?.flat || opts.soft)) return null;
    const it = this.make(p, at, rot);
    const t = this.mark(it, Boolean(opts.loose));
    if (!def?.flat && !opts.loose && z0 < 1.2 && !this.flows()) {
      this.remove(t);
      return null;
    }
    this.items.push(it);
    return it;
  }

  /** Keeps the floor in front of a piece free for good. `left` and `right` leave out a part at its ends. */
  reserve(it: Item, deep: number, left = 0, right = 0): void {
    const q = rotate({ x: (left - right) / 2, y: -(it.size[1] + deep) / 2 }, rad(it.rotation));
    const w = it.size[0] - 0.04 - left - right;
    if (w > 0.1) this.keep.push(this.ring(add(it.position, q), w, deep, it.rotation));
  }

  /** Keeps a piece of floor free for good, such as the view from a sofa to the television. */
  hold(ring: Vec2[]): void {
    this.keep.push(ring);
  }

  /** Whether there is wall, and not a door or an open edge, right behind a point at the edge of the room. */
  wallAt(p: Vec2): boolean {
    return this.sides.some((s) => {
      const q = sub(p, s.p0);
      const u = dot(q, s.d);
      return Math.abs(dot(q, s.n)) < 0.05 && u > -0.02 && u < s.length + 0.02 && !s.gaps.some((g) => (g.kind !== 'window' || g.sill < 0.3) && u > g.s0 && u < g.s1);
    });
  }

  /** Finds the best place against a wall. */
  against(want: Want): { item: Item; spot: Spot } | null {
    const [sx, sy, h] = this.sizeOf(want.piece);
    const [w, d] = want.sideways ? [sy, sx] : [sx, sy];
    const turn = want.sideways ? 90 : 0;
    const def = itemDef(want.piece.type);
    const z = want.piece.z ?? def?.z ?? 0;
    const gap = want.gap ?? 0.015;
    const flank = want.flank ?? 0;
    const spots: { p: Spot; k: number }[] = [];
    for (const side of want.sides ?? this.sides) {
      for (const [a, b] of this.runs(side, z < 0.05 ? h : z + h, want.overWindow)) {
        const lo = a + w / 2 + (a > 0.01 ? flank : Math.max(0, flank - 0.02));
        const hi = b - w / 2 - (b < side.length - 0.01 ? flank : Math.max(0, flank - 0.02));
        if (hi < lo - 1e-6) continue;
        const n = Math.max(1, Math.round((hi - lo) / (want.step ?? 0.15)));
        for (let i = 0; i <= n; i++) {
          const s = lo + ((hi - lo) * i) / n;
          const p: Spot = { side, s, at: this.on(side, s, d / 2 + gap), rot: turnTo(side.n) };
          const k = want.score(p);
          if (k !== null) spots.push({ p, k });
          if (hi - lo < 0.02) break;
        }
      }
    }
    spots.sort((q, t) => t.k - q.k);
    let left = 60;
    for (const { p } of spots) {
      if (left-- < 0) break;
      const ring = this.ring(p.at, w, d, p.rot);
      if (!this.fits(ring, z, z + h)) continue;
      if (want.front) {
        const front = this.ring(mad(p.at, p.side.n, (d + want.front) / 2), w - 0.06, want.front, p.rot);
        if (!this.fits(front, 0, 1, true) || this.things.some((t) => !t.loose && t.z0 < 1 && t.rings.some((q) => convexOverlap(front, q, TOL)))) continue;
      }
      const item = this.try(want.piece, p.at, p.rot + turn, { loose: want.loose });
      if (!item) continue;
      if (want.front && want.hold !== false) this.reserve(item, want.front);
      return { item, spot: p };
    }
    return null;
  }

  /** Finds a free corner for a lamp or a plant. */
  corner(piece: Piece, score: (p: Vec2) => number = () => 0, inset = 0.06): Item | null {
    const [w, d] = this.sizeOf(piece);
    const ring = this.region.outer;
    const spots: { at: Vec2; k: number }[] = [];
    for (let i = 0; i < ring.length; i++) {
      const v = ring[i]!;
      const a = norm(sub(ring[(i + ring.length - 1) % ring.length]!, v));
      const b = norm(sub(ring[(i + 1) % ring.length]!, v));
      if (cross(b, a) < 0.5) continue;
      if (this.sides.length && !(this.wallAt(mad(v, a, w / 2)) && this.wallAt(mad(v, b, d / 2)))) continue;
      const at = add(v, add(mul(a, w / 2 + inset), mul(b, d / 2 + inset)));
      spots.push({ at, k: score(at) });
    }
    for (const s of spots.sort((p, q) => q.k - p.k)) {
      const it = this.try(piece, s.at, 0);
      if (it) return it;
    }
    return null;
  }

  /** Hangs something on a wall at a height. */
  hang(piece: Piece, z: number, score: (p: Spot) => number | null, sides: readonly Side[] = this.sides): Item | null {
    const [, , h] = this.sizeOf(piece);
    const p: Piece = { ...piece, z };
    const res = this.against({ piece: p, sides, gap: 0.003, score, step: 0.2, overWindow: false, flank: 0.1 });
    void h;
    return res?.item ?? null;
  }

  /** The piece a style likes for a job, with its size worked out. */
  static of(p: Pick, size?: readonly number[], options?: Record<string, number | string | boolean>): Piece {
    const d = itemDef(p.type);
    const base = p.size ?? d?.size ?? [0.5, 0.5, 0.5];
    const fit = (x: number, i: 0 | 1 | 2): number => Math.min(d?.max?.[i] ?? x, Math.max(d?.min?.[i] ?? x, x));
    return { type: p.type, options: { ...p.options, ...options }, size: [fit(size?.[0] ?? base[0], 0), fit(size?.[1] ?? base[1], 1), fit(size?.[2] ?? base[2], 2)] };
  }

  /** Share of the floor that is taken. */
  get load(): number {
    return this.things.filter((t) => t.z0 < 1).reduce((s, t) => s + t.rings.reduce((q, g) => q + dist(g[0]!, g[1]!) * dist(g[1]!, g[2]!), 0), 0) / Math.max(0.1, this.area);
  }

  nearest(p: Vec2, re: RegExp): Item | null {
    let best: Item | null = null;
    for (const i of this.items) if (re.test(i.type) && (!best || dist(i.position, p) < dist(best.position, p))) best = i;
    return best;
  }

  /** Room for something of a size around a point, m. */
  gapTo(p: Vec2): number {
    return pointInRegion(p, this.region) ? distanceToRing(p, this.region.outer) : 0;
  }
}
