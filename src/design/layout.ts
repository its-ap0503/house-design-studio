import type { Rng } from '@/model/rng';
import type { RoomType } from '@/model/types';

/*
 * Floor plans from a list of wishes.
 *
 * A house is laid out along a hall. The hall runs across the plot or from front to back, and the rooms
 * stand in two rows on either side of it. Many arrangements are tried and scored on size, proportion,
 * daylight, access and what should lie next to what, and the best one is kept.
 */

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Rooms, and places in the open that are part of the plan. `void` is the upper part of a room below. */
export type Space = RoomType | 'porch' | 'deck' | 'garden' | 'void';

export interface Cell {
  /** Cells with the same key make one room. */
  key: string;
  type: Space;
  name: string;
  /** Room it is reached from: an attached bath, a dressing room, a utility room. */
  of?: string;
  /** Area the room should have, m². */
  want?: number;
  rect: Rect;
}

export const OUTSIDE: ReadonlySet<Space> = new Set<Space>(['porch', 'deck', 'garden', 'verandah', 'terrace', 'balcony']);
/** Rooms that other rooms may be entered from. */
export const PUBLIC: ReadonlySet<Space> = new Set<Space>(['foyer', 'corridor', 'living', 'dining', 'family', 'stair']);
const NEEDS_SUN: ReadonlySet<Space> = new Set<Space>(['living', 'dining', 'kitchen', 'bedroom', 'master', 'kids', 'guest', 'study', 'family', 'gym', 'library']);

/** Direction of the hall, and the depths of the first row, the hall and the second row. The first row is at the front or on the left. */
export interface Frame {
  axis: 'across' | 'along';
  a: number;
  h: number;
  b: number;
  length: number;
}

interface Part {
  key: string;
  type: Space;
  name: string;
  of?: string;
  want?: number;
  /** Along the hall, from the start of the unit. */
  u0: number;
  u1: number;
  /** Away from the hall. */
  v0: number;
  v1: number;
}

/** One way to lay out a unit in a row of a given depth. */
interface Shape {
  min: number;
  ideal: number;
  max: number;
  parts: (w: number) => Part[];
}

/** A room, or rooms that belong together, such as a bedroom with its bath. */
export interface Unit {
  id: string;
  make: (depth: number, r: Rng) => Shape | null;
  /** From -1, best at the back or far end, to 1, best at the front. */
  front?: number;
  /** Wants two outside walls. */
  corner?: number;
  /** Rooms it should share a wall with. */
  near?: readonly string[];
  /** Open ground, terraces and other parts that are not built. */
  gap?: boolean;
}

export interface RoomWish {
  key: string;
  type: Space;
  name: string;
  area: number;
  /** Least width, m. */
  min: number;
}

const GRID = 0.05;
const snap = (x: number): number => Math.round(x / GRID) * GRID;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** A single room as deep as its row. */
export function roomUnit(w: RoomWish, extra: Partial<Unit> = {}): Unit {
  return {
    id: w.key, ...extra,
    make: (d) => {
      if (d < w.min * 0.9) return null;
      const ideal = Math.max(w.min, w.area / d);
      return { min: Math.max(w.min, ideal * 0.8), ideal, max: Math.max(w.min * 1.15, ideal * 1.4), parts: (u) => [{ key: w.key, type: w.type, name: w.name, want: w.area, u0: 0, u1: u, v0: 0, v1: d }] };
    },
  };
}

/** Open ground or a terrace that takes whatever length is left. */
export function gapUnit(key: string, type: Space, name: string, min: number, max: number, extra: Partial<Unit> = {}): Unit {
  return { id: key, gap: true, ...extra, make: (d) => ({ min, ideal: (min + Math.min(max, min * 1.6)) / 2, max, parts: (u) => [{ key, type, name, u0: 0, u1: u, v0: 0, v1: d }] }) };
}

/**
 * Bedroom with its own bath, and a dressing room when asked for. `spare` is a small room, such as a
 * second bath or a store, that can use the space between the attached bath and the hall.
 */
export function suiteUnit(w: RoomWish, bath: RoomWish | null, dress: RoomWish | null, spare: RoomWish | null, extra: Partial<Unit> = {}): Unit {
  return {
    id: w.key, ...extra,
    make: (d, r) => {
      const bed = (u0: number, u1: number, v0: number, v1: number): Part => ({ key: w.key, type: w.type, name: w.name, want: w.area, u0, u1, v0, v1 });
      const small = (q: RoomWish, of: string | undefined, u0: number, u1: number, v0: number, v1: number): Part => ({ key: q.key, type: q.type, name: q.name, of, u0, u1, v0, v1 });
      if (!bath) return roomUnit(w).make(d, r);
      const strip = Math.max(bath.min, dress?.min ?? 0);
      // The bath and dressing room lie between the bedroom and the hall, beside a short lobby.
      if (!spare && d > w.min + strip + 0.1 && r.chance(d > 5.4 ? 0.65 : 0.4)) {
        const deep = clamp(snap(d - Math.max(w.min, w.area / 4.2)), strip, Math.min(d - w.min, 2.6));
        const lobby = 1.3;
        const need = (bath.area + (dress?.area ?? 0)) / deep + lobby;
        const ideal = Math.max(w.area / (d - deep), need, w.min);
        const flip = r.chance(0.5);
        const inner = r.chance(0.5);
        return {
          min: Math.max(w.min, need * 0.86, ideal * 0.84), ideal, max: ideal * 1.3,
          parts: (u) => {
            const free = u - lobby;
            const bw = dress ? (free * bath.area) / (bath.area + dress.area) : free;
            const at = (a: number, b: number): [number, number] => (flip ? [u - b, u - a] : [a, b]);
            const out = [bed(...at(0, lobby), 0, deep), bed(0, u, deep, d)];
            if (dress) {
              // The dressing room comes first, so that the bath behind it stays private.
              out.push(small(dress, w.key, ...at(lobby, lobby + free - bw), 0, deep), small(bath, inner ? w.key : dress.key, ...at(lobby + free - bw, u), 0, deep));
            } else out.push(small(bath, w.key, ...at(lobby, u), 0, deep));
            return out;
          },
        };
      }
      // Bath, dressing room or spare room in a narrow column beside the bedroom.
      const others = (dress?.area ?? 0) + (spare?.area ?? 0);
      const cw = clamp(snap((bath.area + others) / (d * (others ? 1 : 0.62))), Math.max(bath.min, dress?.min ?? 0, spare?.min ?? 0), 3.2);
      const long = clamp(snap(bath.area / cw), 1.7, d);
      const rest = d - long;
      const flip = r.chance(0.5);
      const ideal = Math.max(w.min, (w.area - (rest > 0.9 && !dress && !spare ? rest * cw : 0)) / d) + cw;
      return {
        min: Math.max(w.min + cw, ideal * 0.86), ideal, max: ideal * 1.3,
        parts: (u) => {
          const k = clamp(snap(u - Math.max(w.min, (u * (ideal - cw)) / ideal)), cw, cw * 1.25);
          const at = (a: number, b: number): [number, number] => (flip ? [u - b, u - a] : [a, b]);
          const col = at(u - k, u);
          const out = [bed(...at(0, u - k), 0, d)];
          const cut = rest < 0.95 && !dress ? 0 : rest;
          if (cut > 0) out.push(dress ? small(dress, w.key, ...col, 0, cut) : spare && cut > 1.15 ? small(spare, undefined, ...col, 0, cut) : bed(...col, 0, cut));
          out.push(small(bath, dress && r0(w.key) ? dress.key : w.key, ...col, cut, d));
          return out;
        },
      };
    },
  };
}

/** Same answer for the same room every time, so that a shape does not change while it is being fitted. */
const r0 = (key: string): boolean => key.charCodeAt(key.length - 1) % 2 === 0;

/** A bath reached from the hall. What is left between them becomes a short lobby. */
export function bathUnit(w: RoomWish, extra: Partial<Unit> = {}): Unit {
  return {
    id: w.key, ...extra,
    make: (d) => {
      const long = clamp(snap(w.area / w.min), 1.7, d);
      const rest = d - long;
      const deep = rest < 0.9 ? d : long;
      const ideal = Math.max(w.min, w.area / deep);
      return {
        min: Math.max(1.2, ideal * 0.88), ideal, max: ideal * 1.3,
        parts: (u) => [{ key: w.key, type: w.type, name: w.name, u0: 0, u1: u, v0: d - deep, v1: d }, ...(deep < d ? [{ key: 'hall', type: 'corridor' as const, name: 'Hall', u0: 0, u1: u, v0: 0, v1: d - deep }] : [])],
      };
    },
  };
}

/** Kitchen with a utility room or a pantry beside or behind it. */
export function kitchenUnit(w: RoomWish, utility: RoomWish | null, store: RoomWish | null, extra: Partial<Unit> = {}): Unit {
  return {
    id: w.key, ...extra,
    make: (d, r) => {
      if (!utility) return roomUnit(w).make(d, r);
      const part = (q: RoomWish, of: string | undefined, u0: number, u1: number, v0: number, v1: number): Part => ({ key: q.key, type: q.type, name: q.name, of, u0, u1, v0, v1 });
      if (!store && d > w.min + utility.min + 0.4 && r.chance(0.35)) {
        // Utility room at the far end, for corners where the kitchen has a window on its side.
        const deep = clamp(snap(utility.area / Math.max(w.min, w.area / d)), utility.min, d - w.min);
        const ideal = Math.max(w.min, w.area / (d - deep));
        return { min: Math.max(w.min, ideal * 0.82), ideal, max: ideal * 1.3, parts: (u) => [part(w, undefined, 0, u, 0, d - deep), part(utility, w.key, 0, u, d - deep, d)] };
      }
      const cw = clamp(snap((utility.area + (store?.area ?? 0)) / d), Math.max(utility.min, store?.min ?? 0), 2.6);
      const long = store ? clamp(snap(utility.area / cw), 1.3, d - 1.2) : d;
      const flip = r.chance(0.5);
      const ideal = Math.max(w.min, w.area / d) + cw;
      return {
        min: Math.max(w.min + cw, ideal * 0.84), ideal, max: ideal * 1.3,
        parts: (u) => {
          const at = (a: number, b: number): [number, number] => (flip ? [u - b, u - a] : [a, b]);
          const out = [part(w, undefined, ...at(0, u - cw), 0, d), part(utility, w.key, ...at(u - cw, u), d - long, d)];
          if (store) out.push(part(store, w.key, ...at(u - cw, u), 0, d - long));
          return out;
        },
      };
    },
  };
}

/** Stairs of a fixed width that start from the hall. */
export function stairUnit(width: number, depth: number, extra: Partial<Unit> = {}): Unit {
  return {
    id: 'stair', ...extra,
    make: (d) => (d < depth - 0.01 ? null : { min: width, ideal: width, max: width, parts: (u) => [{ key: 'stair', type: 'stair', name: 'Staircase', u0: 0, u1: u, v0: 0, v1: d }] }),
  };
}

/** A part of the hall itself. `depth` is the width of the hall there. */
export function hallUnit(key: string, type: Space, name: string, area: number, min: number, flex: boolean): Unit {
  return { id: key, make: (h) => ({ min: Math.max(min, flex ? 0 : (area / h) * 0.7), ideal: Math.max(min, area / h), max: flex ? 60 : (area / h) * 1.6 + 0.5, parts: (u) => [{ key, type, name, u0: 0, u1: u, v0: 0, v1: h }] }) };
}

/** Stairs across the whole end of the hall. */
export function hallStair(length: number, width: number): Unit {
  return { id: 'stair', make: (h) => (h < width - 0.01 || h > width + 0.9 ? null : { min: length, ideal: length, max: length + 0.35, parts: (u) => [{ key: 'stair', type: 'stair', name: 'Staircase', u0: 0, u1: u, v0: 0, v1: h }] }) };
}

/** An open court in the middle of the hall, with a walk on both sides. */
export function courtUnit(area: number, walk: number): Unit {
  return {
    id: 'court',
    make: (h) => {
      const inner = h - walk * 2;
      if (inner < 2) return null;
      const ideal = clamp(area / inner, 2.4, 9);
      return {
        min: ideal * 0.8, ideal, max: ideal * 1.3,
        parts: (u) => [
          { key: 'hall', type: 'corridor', name: 'Gallery', u0: 0, u1: u, v0: 0, v1: walk }, { key: 'court', type: 'courtyard', name: 'Courtyard', u0: 0, u1: u, v0: walk, v1: h - walk },
          { key: 'hall', type: 'corridor', name: 'Gallery', u0: 0, u1: u, v0: h - walk, v1: h },
        ],
      };
    },
  };
}

// ---------- putting units together ----------

/** Part of a row that is already taken, such as the staircase coming up from below. */
export interface Taken {
  row: 0 | 1 | 'hall';
  u0: number;
  u1: number;
  parts: Part[];
}

/** One idea for a floor: how the hall runs, how deep it and the rows beside it are, and what goes where. */
export interface Scheme {
  axis: Frame['axis'];
  /** Either row can be left out with a depth of zero. */
  a: readonly [number, number];
  h: readonly [number, number];
  b: readonly [number, number];
  units: readonly Unit[];
  /** Parts of the hall in order, chosen anew for every attempt. */
  hall: (r: Rng) => Unit[];
}

export interface Task {
  r: Rng;
  schemes: readonly Scheme[];
  /** Fixes the frame of a floor that stands on another one. */
  fixed?: { frame: Frame; taken: Taken[] };
  /** Largest building the plot allows. */
  limit: { w: number; d: number };
  /** Ground floors need a front door. */
  entry: boolean;
  /** What is built on the floor below. */
  below?: readonly Cell[];
  /** Floors with a street front or a garden behind the living rooms score differently. */
  mood: { livingFront: number; compact: number };
  tries?: number;
}

export interface Plan {
  frame: Frame;
  cells: Cell[];
  taken: Taken[];
  cost: number;
}

interface State {
  scheme: Scheme;
  frame: Frame;
  rows: [Unit[], Unit[]];
  shapes: Map<string, Shape | null>;
  hall: Unit[];
}

function toRect(f: Frame, row: 0 | 1 | 'hall', u0: number, u1: number, v0: number, v1: number): Rect {
  const base = row === 'hall' ? f.a : row === 0 ? f.a : f.a + f.h;
  const [lo, hi] = row === 0 ? [base - v1, base - v0] : [base + v0, base + v1];
  return f.axis === 'across' ? { x0: snap(u0), x1: snap(u1), y0: snap(lo), y1: snap(hi) } : { x0: snap(lo), x1: snap(hi), y0: snap(u0), y1: snap(u1) };
}

/** Widths that fill a length, as near to what every unit likes as possible, and how far off they are. */
function fill(shapes: readonly Shape[], length: number): { widths: number[]; cost: number } {
  const total = shapes.reduce((s, q) => s + q.ideal, 0);
  const diff = length - total;
  const room = shapes.map((q) => (diff > 0 ? q.max - q.ideal : q.ideal - q.min));
  const free = room.reduce((s, q) => s + q, 0);
  const k = free > 1e-6 ? Math.abs(diff) / free : 0;
  const over = Math.max(0, Math.abs(diff) - free);
  const widths = shapes.map((q, i) => q.ideal + Math.sign(diff) * Math.min(1, k) * room[i]! + (over > 0 ? (Math.sign(diff) * over * q.ideal) / Math.max(total, 1e-6) : 0));
  return { widths, cost: over * over * 26 + over * 14 + Math.min(1, k) * 1.5 };
}

const overlap = (a0: number, a1: number, b0: number, b1: number): number => Math.min(a1, b1) - Math.max(a0, b0);

/** Length of the edge two rectangles have in common. */
export function touch(a: Rect, b: Rect): number {
  if (Math.abs(a.x1 - b.x0) < 1e-4 || Math.abs(b.x1 - a.x0) < 1e-4) return Math.max(0, overlap(a.y0, a.y1, b.y0, b.y1));
  if (Math.abs(a.y1 - b.y0) < 1e-4 || Math.abs(b.y1 - a.y0) < 1e-4) return Math.max(0, overlap(a.x0, a.x1, b.x0, b.x1));
  return 0;
}

export const areaOf = (r: Rect): number => (r.x1 - r.x0) * (r.y1 - r.y0);

/** Smallest rooms a design may have: area m2 and width m. A little below the building code, since walls can still be moved by a hand's width. */
export const LEAST: Partial<Record<Space, [area: number, width: number]>> = {
  living: [9, 2.3], master: [8.4, 2.35], bedroom: [7, 2.05], kids: [7, 2.05], guest: [7, 2.05], study: [5, 1.8], family: [7.5, 2], dining: [6, 2], kitchen: [4.6, 1.6], bath: [1.75, 1.1], powder: [1.1, 0.85],
};
/** What walls take from a room that is measured to their middle, m. */
const WALLS = 0.18;

/** Wall that two rooms need in common. A bed has to get through a bedroom's door. */
const SHARE = { door: 1.0, bed: 1.25, bath: 0.85 };
const SLEEP: ReadonlySet<Space> = new Set<Space>(['master', 'bedroom', 'kids', 'guest']);

function place(s: State, task: Task): { cells: Cell[]; cost: number; taken: Taken[] } | null {
  const f = s.frame;
  const cells: Cell[] = [];
  const taken: Taken[] = [];
  let cost = 0;
  const lay = (row: 0 | 1 | 'hall', units: readonly Unit[], from: number, to: number, depth: number): boolean => {
    if (!units.length) return to - from < 0.06;
    const shapes: Shape[] = [];
    for (const u of units) {
      const key = `${u.id}:${depth.toFixed(2)}`;
      let sh = s.shapes.get(key);
      if (sh === undefined) {
        sh = u.make(depth, task.r);
        s.shapes.set(key, sh);
      }
      if (!sh) return false;
      shapes.push(sh);
    }
    const { widths, cost: c } = fill(shapes, to - from);
    cost += c;
    let at = from;
    units.forEach((u, i) => {
      const start = snap(at);
      at += widths[i]!;
      const end = i === units.length - 1 ? to : snap(at);
      const parts = shapes[i]!.parts(end - start);
      for (const q of parts) cells.push({ key: q.key, type: q.type, name: q.name, of: q.of, want: q.want, rect: toRect(f, row, start + q.u0, start + q.u1, q.v0, q.v1) });
      if (u.id === 'stair' || u.id === 'court') taken.push({ row, u0: start, u1: end, parts });
    });
    return true;
  };
  const depth = { 0: f.a, 1: f.b, hall: f.h };
  for (const row of [0, 1, 'hall'] as const) {
    const list = row === 'hall' ? s.hall : s.rows[row];
    const own = (task.fixed?.taken ?? []).filter((t) => t.row === row);
    if (depth[row] < 0.05) {
      if (list.length) return null;
      continue;
    }
    if (!own.length) {
      if (!lay(row, list, 0, f.length, depth[row])) return null;
      continue;
    }
    // Rows with something fixed in them fall into stretches, and units go where they fit best.
    const stops = own.sort((p, q) => p.u0 - q.u0);
    const gaps: [number, number][] = [];
    let u = 0;
    for (const t of stops) {
      if (t.u0 - u > 0.06) gaps.push([u, t.u0]);
      u = t.u1;
      for (const q of t.parts) cells.push({ key: q.key, type: q.type, name: q.name, of: q.of, want: q.want, rect: toRect(f, row, t.u0 + q.u0, t.u0 + q.u1, q.v0, q.v1) });
      taken.push(t);
    }
    if (f.length - u > 0.06) gaps.push([u, f.length]);
    if (row === 'hall') {
      // Every stretch of the hall is hall.
      for (const [k, [from, to]] of gaps.entries()) if (!lay(row, [list[Math.min(k, list.length - 1)]!], from, to, depth[row])) return null;
      continue;
    }
    let i = 0;
    for (let g = 0; g < gaps.length; g++) {
      const [from, to] = gaps[g]!;
      const mine: Unit[] = [];
      let used = 0;
      while (i < list.length && (g === gaps.length - 1 || !mine.length || used + (s.shapes.get(`${list[i]!.id}:${depth[row].toFixed(2)}`)?.ideal ?? 3) * 0.6 < to - from)) {
        const w = s.shapes.get(`${list[i]!.id}:${depth[row].toFixed(2)}`)?.ideal ?? 3;
        mine.push(list[i]!);
        used += w;
        i++;
        if (used > to - from && g < gaps.length - 1) break;
      }
      if (!lay(row, mine, from, to, depth[row])) return null;
    }
  }
  // What a small room leaves over belongs to the part of the hall that it opens to.
  const parts = new Set(s.hall.map((u) => u.id));
  const main = cells.filter((c) => parts.has(c.key) && c.name !== 'Hall' && !OUTSIDE.has(c.type) && c.type !== 'courtyard' && c.type !== 'stair');
  for (const c of cells) {
    if (c.key !== 'hall' || c.name !== 'Hall') continue;
    const next = main.map((q) => ({ q, k: touch(c.rect, q.rect) })).sort((a, b) => b.k - a.k)[0];
    if (next && next.k > 0.8) c.key = next.q.key;
  }
  return { cells, cost, taken };
}

/** The part of a row that a room takes up, for keeping the place over it free on the floor above. */
export function takeOver(f: Frame, r: Rect, part: Omit<Part, 'u0' | 'u1' | 'v0' | 'v1'>): Taken {
  const across = f.axis === 'across';
  const lo = across ? r.y0 : r.x0;
  const row = lo < f.a - 1e-3 ? 0 : 1;
  const [u0, u1] = across ? [r.x0, r.x1] : [r.y0, r.y1];
  return { row, u0, u1, parts: [{ ...part, u0: 0, u1: u1 - u0, v0: 0, v1: row === 0 ? f.a : f.b }] };
}

/** Lengths of a room's edges that face the open air, by side. */
export function openEdges(cells: readonly Cell[], c: Cell): { front: number; back: number; left: number; right: number } {
  const r = c.rect;
  let front = r.x1 - r.x0;
  let back = front;
  let left = r.y1 - r.y0;
  let right = left;
  for (const o of cells) {
    if (o === c || OUTSIDE.has(o.type) || o.type === 'courtyard') continue;
    const q = o.rect;
    if (Math.abs(q.y1 - r.y0) < 1e-4) front -= Math.max(0, overlap(q.x0, q.x1, r.x0, r.x1));
    if (Math.abs(q.y0 - r.y1) < 1e-4) back -= Math.max(0, overlap(q.x0, q.x1, r.x0, r.x1));
    if (Math.abs(q.x1 - r.x0) < 1e-4) left -= Math.max(0, overlap(q.y0, q.y1, r.y0, r.y1));
    if (Math.abs(q.x0 - r.x1) < 1e-4) right -= Math.max(0, overlap(q.y0, q.y1, r.y0, r.y1));
  }
  return { front, back, left, right };
}

interface RoomSum {
  key: string;
  type: Space;
  of?: string;
  want?: number;
  cells: Cell[];
  area: number;
}

/** The cell that says what a room is: the largest one, but a strip that was left over in front of a small room never turns a hall into a passage. */
export function mainCell(cells: readonly Cell[]): Cell {
  const own = cells.filter((c) => c.type !== 'corridor');
  return (own.length ? own : cells).reduce((a, b) => (areaOf(b.rect) > areaOf(a.rect) ? b : a));
}

export function roomsOf(cells: readonly Cell[]): Map<string, RoomSum> {
  const out = new Map<string, RoomSum>();
  for (const c of cells) {
    const r = out.get(c.key);
    if (r) {
      r.cells.push(c);
      r.area += areaOf(c.rect);
      if (r.type === 'corridor') r.type = c.type;
    } else out.set(c.key, { key: c.key, type: c.type, of: c.of, want: c.want, cells: [c], area: areaOf(c.rect) });
  }
  return out;
}

const shared = (a: RoomSum, b: RoomSum): number => {
  let best = 0;
  for (const p of a.cells) for (const q of b.cells) best = Math.max(best, touch(p.rect, q.rect));
  return best;
};

function score(cells: readonly Cell[], s: State, task: Task): number {
  const rooms = roomsOf(cells);
  const list = [...rooms.values()].filter((r) => !OUTSIDE.has(r.type));
  const publics = list.filter((r) => PUBLIC.has(r.type));
  let cost = 0;
  let width = 0;
  let depth = 0;
  for (const c of cells) {
    width = Math.max(width, c.rect.x1);
    depth = Math.max(depth, c.rect.y1);
  }
  if (width > task.limit.w) cost += (width - task.limit.w) * 60 + 25;
  if (depth > task.limit.d) cost += (depth - task.limit.d) * 60 + 25;

  for (const r of list) {
    let sun = 0;
    let sides = 0;
    let frontage = 0;
    for (const c of r.cells) {
      const e = openEdges(cells, c);
      for (const v of [e.front, e.back, e.left, e.right]) if (v > 0.7) {
        sun += v;
        sides++;
      }
      if (c.rect.y0 < depth * 0.6) frontage = Math.max(frontage, e.front);
      const w = c.rect.x1 - c.rect.x0;
      const d = c.rect.y1 - c.rect.y0;
      const ratio = Math.max(w, d) / Math.min(w, d);
      if (r.cells.length === 1 && NEEDS_SUN.has(r.type) && ratio > 1.7) cost += (ratio - 1.7) * (r.type === 'kitchen' ? 5 : 16);
      if (r.type === 'corridor' && w * d > 9) cost += (w * d - 9) * 0.25 * task.mood.compact;
    }
    if (NEEDS_SUN.has(r.type)) {
      const want = r.type === 'kitchen' || r.type === 'dining' ? 0.9 : 1.4;
      if (sun < want) cost += r.type === 'dining' ? 5 : r.type === 'family' ? 7 : r.type === 'kitchen' ? 14 : 34;
      else if (sides > 1) cost -= r.type === 'living' ? 3 : 1.5;
    } else if (r.type === 'bath' && sun < 0.6) cost += 3;
    else if (r.type === 'stair' && sun < 0.6) cost += 2;
    if (r.type === 'garage') {
      if (frontage < 2.5) cost += 70;
      const deep = r.cells[0]!.rect.y1 - r.cells[0]!.rect.y0;
      if (deep < 5) cost += (5 - deep) * 22;
    }

    // A room should get about the space it asked for.
    if (r.want) {
      const k = r.area / r.want;
      if (k < 0.92) cost += (0.92 - k) * 45;
      else if (k > 1.5) cost += (k - 1.5) * 8;
    }

    // Nobody can use a room without space to move.
    const least = LEAST[r.type];
    if (least) {
      const q = mainCell(r.cells).rect;
      const [w, d] = [q.x1 - q.x0 - WALLS, q.y1 - q.y0 - WALLS];
      const short = Math.max(0, least[1] + 0.05 - Math.min(w, d)) * 60 + Math.max(0, least[0] * 1.03 - w * d - (r.area - areaOf(q))) * 12;
      if (short > 0) cost += 30 + short;
    }

    // Rooms like halls of a hotel cost much and feel empty.
    if (PUBLIC.has(r.type) && r.area > 60) cost += (r.area - 60) * 0.3;

    // Ways in.
    const way = SLEEP.has(r.type) ? SHARE.bed : SHARE.door;
    if (r.of) {
      const p = rooms.get(r.of);
      const k = p ? shared(r, p) : 0;
      if (k < SHARE.bath) cost += 60;
    } else if (!PUBLIC.has(r.type) && r.type !== 'courtyard' && r.type !== 'void') {
      let best = 0;
      let quiet = false;
      for (const p of publics) {
        const k = shared(r, p);
        best = Math.max(best, k);
        if (k >= way && p.type !== 'living') quiet = true;
      }
      if (best < way) cost += 60 + (way - best) * 20;
      else if (!quiet && /bed|master|kids|guest|bath|powder/.test(r.type)) cost += 5;
    }
  }

  // Everything public hangs together.
  if (publics.length > 1) {
    const seen = new Set([publics[0]!.key]);
    const todo = [publics[0]!];
    while (todo.length) {
      const p = todo.pop()!;
      for (const q of publics) if (!seen.has(q.key) && shared(p, q) >= 1) {
        seen.add(q.key);
        todo.push(q);
      }
    }
    cost += (publics.length - seen.size) * 60;
  }

  const get = (t: Space): RoomSum | undefined => list.find((r) => r.type === t);
  const living = get('living');
  const dining = get('dining');
  const kitchen = get('kitchen');
  if (kitchen && dining) cost += shared(kitchen, dining) >= 0.9 ? -8 : 7;
  else if (kitchen && living && !dining) cost += shared(kitchen, living) >= 0.9 ? -4 : 5;
  if (living && dining) cost += shared(living, dining) >= 1.2 ? -5 : 3;
  const mid = (r: RoomSum): number => r.cells.reduce((q, c) => q + ((c.rect.y0 + c.rect.y1) / 2) * areaOf(c.rect), 0) / r.area / Math.max(depth, 1);
  if (living) cost += (mid(living) - 0.5) * 9 * task.mood.livingFront;

  if (task.entry) {
    let best = 0;
    for (const c of cells) {
      if (c.type !== 'foyer' && c.type !== 'living' && c.key !== 'hall' && c.type !== 'dining') continue;
      const e = openEdges(cells, c);
      const q = Math.min(2, e.front) * (c.type === 'foyer' ? 1.5 : c.type === 'living' ? 1.15 : 1);
      if (e.front >= 1.4) best = Math.max(best, q);
      else if (Math.max(e.left, e.right) >= 1.5) best = Math.max(best, 0.7);
    }
    cost += best <= 0 ? 80 : best < 1 ? 16 : (3 - best) * 2;
  }

  for (const [row, units] of s.rows.entries()) {
    units.forEach((u, i) => {
      const alongRow = units.length > 1 ? i / (units.length - 1) : 0.5;
      const toFront = s.frame.axis === 'across' ? (row === 0 ? 1 : -1) : 1 - alongRow * 2;
      if (u.front) cost -= u.front * toFront * 4;
      if (u.corner) cost -= i === 0 || i === units.length - 1 ? u.corner * 2 : 0;
      if (u.near) for (const n of u.near) {
        const p = rooms.get(u.id);
        const q = rooms.get(n);
        if (p && q && shared(p, q) > 0.9) cost -= 3;
      }
      // Open corners shape the house better than notches in the middle of a row.
      if (u.gap && units.length > 2 && i > 0 && i < units.length - 1) cost += 3;
    });
  }

  if (task.below) {
    // Wet rooms over wet rooms, and rooms over rooms.
    const wet = (t: Space): boolean => t === 'bath' || t === 'kitchen' || t === 'utility' || t === 'powder';
    for (const c of cells) {
      if (OUTSIDE.has(c.type)) continue;
      let onWet = 0;
      let on = 0;
      for (const b of task.below) {
        const k = Math.max(0, overlap(c.rect.x0, c.rect.x1, b.rect.x0, b.rect.x1)) * Math.max(0, overlap(c.rect.y0, c.rect.y1, b.rect.y0, b.rect.y1));
        if (b.type !== 'garden' && b.type !== 'deck') on += k;
        if (wet(b.type)) onWet += k;
      }
      const a = areaOf(c.rect);
      if (on < a * 0.55) cost += 10 * (1 - on / a);
      if (c.type === 'bath' && onWet > a * 0.4) cost -= 2;
    }
  }
  return cost;
}

function fresh(task: Task): State {
  const { r } = task;
  const pick = (q: readonly [number, number]): number => (q[1] < 0.05 ? 0 : snap(r.range(q[0], q[1])));
  const scheme = r.pick(task.schemes);
  const frame = task.fixed?.frame ?? { axis: scheme.axis, a: pick(scheme.a), h: pick(scheme.h), b: pick(scheme.b), length: 0 };
  const rows: [Unit[], Unit[]] = [[], []];
  const open = ([0, 1] as const).filter((i) => (i === 0 ? frame.a : frame.b) > 0.05);
  const load = [0, 0];
  for (const u of r.shuffle(scheme.units)) {
    let row = open[0] ?? 0;
    if (open.length > 1) {
      const lean = frame.axis === 'across' && u.front ? u.front * 0.45 : 0;
      row = r.next() < 0.5 + lean + (load[1]! - load[0]!) * 0.03 ? 0 : 1;
    }
    rows[row].push(u);
    load[row]! += u.make(row === 0 ? frame.a : frame.b, r)?.ideal ?? 4;
  }
  return { scheme, frame, rows, shapes: new Map(), hall: scheme.hall(r) };
}

function settle(s: State, task: Task): void {
  if (task.fixed) return;
  // The length follows from what has to go in.
  const need = (units: readonly Unit[], d: number): number => {
    if (d < 0.05 || !units.length) return 0;
    let sum = 0;
    for (const u of units) {
      const key = `${u.id}:${d.toFixed(2)}`;
      let sh = s.shapes.get(key);
      if (sh === undefined) {
        sh = u.make(d, task.r);
        s.shapes.set(key, sh);
      }
      sum += sh?.ideal ?? 5;
    }
    return sum;
  };
  const one = need(s.rows[0], s.frame.a);
  const two = need(s.rows[1], s.frame.b);
  const most = s.frame.axis === 'across' ? task.limit.w : task.limit.d;
  const least = need(s.hall, s.frame.h) * 0.8;
  const mean = one && two ? Math.max(one, two) * 0.6 + Math.min(one, two) * 0.4 : Math.max(one, two);
  s.frame = { ...s.frame, length: snap(Math.min(most, Math.max(mean, least, 3))) };
}

const copy = (s: State): State => ({ scheme: s.scheme, frame: s.frame, rows: [[...s.rows[0]], [...s.rows[1]]], shapes: new Map(s.shapes), hall: [...s.hall] });

function mutate(s: State, task: Task): State {
  const { r } = task;
  const n = copy(s);
  const spots = ([0, 1] as const).flatMap((row) => n.rows[row].map((_u, i) => [row, i] as const));
  const what = r.next();
  if (what < 0.34 && spots.length > 1) {
    const [r1, i1] = r.pick(spots);
    const [r2, i2] = r.pick(spots);
    const t = n.rows[r1][i1]!;
    n.rows[r1][i1] = n.rows[r2][i2]!;
    n.rows[r2][i2] = t;
  } else if (what < 0.56 && spots.length) {
    const [r1, i1] = r.pick(spots);
    const [u] = n.rows[r1].splice(i1, 1);
    const to = (n.frame.a < 0.05 ? 1 : n.frame.b < 0.05 ? 0 : r.int(0, 1)) as 0 | 1;
    n.rows[to].splice(r.int(0, n.rows[to].length), 0, u!);
  } else if (what < 0.82 && n.shapes.size) {
    n.shapes.delete(r.pick([...n.shapes.keys()]));
  } else if (what < 0.9) n.hall = n.scheme.hall(r);
  else if (!task.fixed) {
    const f = n.scheme;
    const k = r.pick(['a', 'h', 'b'] as const);
    if (n.frame[k] > 0.05) n.frame = { ...n.frame, [k]: snap(clamp(n.frame[k] + r.range(-0.5, 0.5), f[k][0], f[k][1])) };
  }
  settle(n, task);
  return n;
}

/** Tries many arrangements and returns the best one. */
export function arrange(task: Task): Plan | null {
  const { r } = task;
  let best: Plan | null = null;
  const judge = (s: State): Plan | null => {
    const p = place(s, task);
    return p && { frame: s.frame, cells: p.cells, taken: p.taken, cost: p.cost + score(p.cells, s, task) };
  };
  const rounds = task.tries ?? 7;
  for (let k = 0; k < rounds; k++) {
    // Starts from the best of a few random arrangements, then improves it step by step.
    let now: State | null = null;
    let plan: Plan | null = null;
    for (let i = 0; i < 24; i++) {
      const s = fresh(task);
      settle(s, task);
      const p = judge(s);
      if (p && (!plan || p.cost < plan.cost)) [now, plan] = [s, p];
    }
    if (!now || !plan) continue;
    let heat = 8;
    for (let i = 0; i < 260; i++) {
      const s = mutate(now, task);
      const p = judge(s);
      heat *= 0.984;
      if (!p) continue;
      if (p.cost < plan.cost || r.next() < Math.exp((plan.cost - p.cost) / heat)) [now, plan] = [s, p];
      if (!best || plan.cost < best.cost) best = plan;
    }
  }
  return best;
}
