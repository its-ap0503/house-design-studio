import type { Vec3 } from '@/model/types';

/*
 * Linear elastic frame in three dimensions. Metres, kilonewtons, z up. Every node moves in six ways. Nodes on a floor slab share
 * its movement in plan, since a slab is very stiff in its own plane: they follow one point of the slab that slides and turns.
 */

export interface FrameNode {
  x: number;
  y: number;
  z: number;
  /** Slab it moves with, or -1. */
  slab: number;
  fixed?: boolean;
}

export interface FrameBar {
  a: number;
  b: number;
  /** kN/m2 */
  E: number;
  G: number;
  /** m2, m4. `Iy` resists bending in the vertical plane of a beam, and along the depth of a column. */
  A: number;
  Iy: number;
  Iz: number;
  J: number;
  /** Local y axis of a column, in plan. Beams have theirs level. */
  side?: { x: number; y: number };
  /** Ends that turn freely. */
  pinA?: boolean;
  pinB?: boolean;
}

export interface LoadCase {
  /** Downward load on a bar, kN/m, in equal steps from its start to its end. */
  bars: Map<number, Float64Array>;
  /** Forces on a node: three forces and three moments. */
  nodes: Map<number, number[]>;
  /** Forces in plan on a slab, at its middle: along x, along y, and turning. */
  slabs: Map<number, [number, number, number]>;
}

export const emptyCase = (): LoadCase => ({ bars: new Map(), nodes: new Map(), slabs: new Map() });

export interface FrameResult {
  /** Movement of each node: three shifts and three turns. */
  moves: Float64Array[];
  /** Forces on the ends of each bar in its own axes, twelve numbers. */
  ends: Float64Array[];
  /** Movement of each slab at its middle. */
  slabs: [number, number, number][];
}

const unit = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};
const crossed = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Own axes of a bar: along it, sideways, and up (for beams). */
export function barAxes(p: FrameNode, q: FrameNode, side?: { x: number; y: number }): [Vec3, Vec3, Vec3] {
  const x = unit([q.x - p.x, q.y - p.y, q.z - p.z]);
  if (Math.abs(x[2]) > 0.95) {
    const y0: Vec3 = side ? [side.x, side.y, 0] : [1, 0, 0];
    const z = unit(crossed(x, y0));
    return [x, crossed(z, x), z];
  }
  const y = unit(crossed([0, 0, 1], x));
  return [x, y, crossed(x, y)];
}

function barStiffness(b: FrameBar, L: number): Float64Array {
  const k = new Float64Array(144);
  const put = (i: number, j: number, v: number): void => {
    k[i * 12 + j] = v;
    k[j * 12 + i] = v;
  };
  const ax = (b.E * b.A) / L;
  put(0, 0, ax), put(6, 6, ax), put(0, 6, -ax);
  const t = (b.G * b.J) / L;
  put(3, 3, t), put(9, 9, t), put(3, 9, -t);
  // Bending sideways, about the local z axis.
  const z = (b.E * b.Iz) / L ** 3;
  put(1, 1, 12 * z), put(7, 7, 12 * z), put(1, 7, -12 * z), put(1, 5, 6 * L * z), put(1, 11, 6 * L * z), put(5, 7, -6 * L * z), put(7, 11, -6 * L * z);
  put(5, 5, 4 * L * L * z), put(11, 11, 4 * L * L * z), put(5, 11, 2 * L * L * z);
  // Bending up and down, about the local y axis.
  const y = (b.E * b.Iy) / L ** 3;
  put(2, 2, 12 * y), put(8, 8, 12 * y), put(2, 8, -12 * y), put(2, 4, -6 * L * y), put(2, 10, -6 * L * y), put(4, 8, 6 * L * y), put(8, 10, 6 * L * y);
  put(4, 4, 4 * L * L * y), put(10, 10, 4 * L * L * y), put(4, 10, 2 * L * L * y);
  return k;
}

/** What a downward load, given in equal steps, does to the ends of a bar with clamped ends. In the bar's own axes. */
function clampedEnds(q: Float64Array, L: number): Float64Array {
  const f = new Float64Array(12);
  const n = q.length;
  const h = L / n;
  for (let i = 0; i < n; i++) {
    if (!q[i]) continue;
    // Two points per step give the exact answer for an even load.
    for (const g of [-0.288675134594813, 0.288675134594813]) {
      const x = (i + 0.5 + g) * h;
      const p = (q[i]! * h) / 2;
      const s = x / L;
      f[2]! -= p * (1 - 3 * s * s + 2 * s ** 3);
      f[4]! += p * x * (1 - s) ** 2;
      f[8]! -= p * (3 * s * s - 2 * s ** 3);
      f[10]! -= p * x * s * (1 - s);
    }
  }
  return f;
}

/** Takes the stiffness out of an end that turns freely, and hands its share of the load on. */
function release(k: Float64Array, loads: Float64Array[], i: number): void {
  const d = k[i * 13]!;
  if (d < 1e-12) return;
  const row = k.slice(i * 12, i * 12 + 12);
  for (const f of loads) {
    const m = f[i]! / d;
    for (let r = 0; r < 12; r++) f[r]! -= row[r]! * m;
    f[i] = 0;
  }
  for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) k[r * 12 + c]! -= (row[r]! * row[c]!) / d;
  for (let r = 0; r < 12; r++) {
    k[r * 12 + i] = 0;
    k[i * 12 + r] = 0;
  }
}

/** Symmetric matrix that keeps each column only from its first number down to the diagonal. */
class Skyline {
  private readonly top: Int32Array;
  private readonly start: Int32Array;
  private readonly v: Float64Array;

  constructor(readonly n: number, first: Int32Array) {
    this.top = first;
    this.start = new Int32Array(n + 1);
    for (let j = 0; j < n; j++) this.start[j + 1] = this.start[j]! + (j - first[j]! + 1);
    this.v = new Float64Array(this.start[n]!);
  }

  add(i: number, j: number, x: number): void {
    if (i > j) return;
    this.v[this.start[j]! + i - this.top[j]!]! += x;
  }

  /** Splits the matrix into factors in place. Returns the first row that has no hold, or -1. */
  factor(): number {
    const { n, top, start, v } = this;
    for (let j = 0; j < n; j++) {
      const tj = top[j]!;
      const sj = start[j]! - tj;
      for (let i = tj + 1; i < j; i++) {
        const ti = top[i]!;
        const si = start[i]! - ti;
        let s = 0;
        for (let k = Math.max(ti, tj); k < i; k++) s += v[si + k]! * v[sj + k]!;
        v[sj + i]! -= s;
      }
      let d = v[sj + j]!;
      const was = d;
      for (let k = tj; k < j; k++) {
        const u = v[sj + k]!;
        const l = u / v[start[k + 1]! - 1]!;
        v[sj + k] = l;
        d -= u * l;
      }
      if (!(d > 1e-10 * Math.max(1, Math.abs(was)))) return j;
      v[sj + j] = d;
    }
    return -1;
  }

  solve(b: Float64Array): void {
    const { n, top, start, v } = this;
    for (let j = 0; j < n; j++) {
      const sj = start[j]! - top[j]!;
      let s = b[j]!;
      for (let k = top[j]!; k < j; k++) s -= v[sj + k]! * b[k]!;
      b[j] = s;
    }
    for (let j = 0; j < n; j++) b[j]! /= v[start[j + 1]! - 1]!;
    for (let j = n - 1; j >= 0; j--) {
      const sj = start[j]! - top[j]!;
      const x = b[j]!;
      for (let k = top[j]!; k < j; k++) b[k]! -= v[sj + k]! * x;
    }
  }
}

/** Order of the nodes that keeps neighbours close together, so that the matrix stays narrow. */
function narrowOrder(count: number, bars: readonly FrameBar[]): number[] {
  const next: number[][] = Array.from({ length: count }, () => []);
  for (const b of bars) {
    next[b.a]!.push(b.b);
    next[b.b]!.push(b.a);
  }
  const seen = new Uint8Array(count);
  const out: number[] = [];
  const walk = (from: number): number[] => {
    const list = [from];
    const mark = new Set(list);
    for (let i = 0; i < list.length; i++) for (const n of next[list[i]!]!.slice().sort((p, q) => next[p]!.length - next[q]!.length)) if (!mark.has(n)) {
      mark.add(n);
      list.push(n);
    }
    return list;
  };
  for (let i = 0; i < count; i++) {
    if (seen[i]) continue;
    // The far end of a first walk is a good place to start the real one.
    const far = walk(i);
    const list = walk(far[far.length - 1]!);
    for (const n of list) seen[n] = 1;
    out.push(...list);
  }
  return out.reverse();
}

/** Solves the frame for several load cases at once. `middles` are the points of the slabs that the others follow. */
export function solveFrame(nodes: readonly FrameNode[], bars: readonly FrameBar[], middles: readonly { x: number; y: number }[], cases: readonly LoadCase[]): FrameResult[] {
  const order = narrowOrder(nodes.length, bars);
  // For each way a node can move: which unknowns it follows, and how strongly.
  const follow: [number, number][][][] = new Array(nodes.length);
  let n = 0;
  const used = new Set<number>();
  for (const i of order) {
    const p = nodes[i]!;
    const own = (): [number, number][] => (p.fixed ? [] : [[n++, 1]]);
    if (p.slab < 0 || p.fixed) follow[i] = [own(), own(), own(), own(), own(), own()];
    else {
      used.add(p.slab);
      follow[i] = [[], [], own(), own(), own(), []];
    }
  }
  const slabAt = new Map<number, number>();
  for (const s of used) {
    slabAt.set(s, n);
    n += 3;
  }
  for (const [i, p] of nodes.entries()) {
    if (p.slab < 0 || p.fixed) continue;
    const s = slabAt.get(p.slab)!;
    const m = middles[p.slab]!;
    follow[i]![0] = [[s, 1], [s + 2, -(p.y - m.y)]];
    follow[i]![1] = [[s + 1, 1], [s + 2, p.x - m.x]];
    follow[i]![5] = [[s + 2, 1]];
  }

  const first = new Int32Array(n);
  for (let j = 0; j < n; j++) first[j] = j;
  const linked = bars.map((b) => [...follow[b.a]!, ...follow[b.b]!]);
  for (const links of linked) {
    let low = n;
    for (const l of links) for (const [q] of l) if (q < low) low = q;
    for (const l of links) for (const [q] of l) if (low < first[q]!) first[q] = low;
  }
  const K = new Skyline(n, first);
  const loads = cases.map(() => new Float64Array(n));

  const parts = bars.map((b, i) => {
    const p = nodes[b.a]!;
    const q = nodes[b.b]!;
    const L = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
    const axes = barAxes(p, q, b.side);
    const k = barStiffness(b, L);
    const held = cases.map((c) => {
      const w = c.bars.get(i);
      return w ? clampedEnds(w, L) : new Float64Array(12);
    });
    if (b.pinA) for (const e of [4, 5]) release(k, held, e);
    if (b.pinB) for (const e of [10, 11]) release(k, held, e);
    // Turned from the bar's axes into the axes of the house.
    const T = (r: number, c: number): number => (Math.floor(r / 3) === Math.floor(c / 3) ? axes[r % 3]![c % 3]! : 0);
    const g = new Float64Array(144);
    const half = new Float64Array(144);
    for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) {
      let s = 0;
      const block = Math.floor(c / 3) * 3;
      for (let m = block; m < block + 3; m++) s += k[r * 12 + m]! * T(m, c);
      half[r * 12 + c] = s;
    }
    for (let r = 0; r < 12; r++) for (let c = 0; c < 12; c++) {
      let s = 0;
      const block = Math.floor(r / 3) * 3;
      for (let m = block; m < block + 3; m++) s += T(m, r) * half[m * 12 + c]!;
      g[r * 12 + c] = s;
    }
    const links = linked[i]!;
    for (let r = 0; r < 12; r++) for (const [gr, wr] of links[r]!) for (let c = 0; c < 12; c++) for (const [gc, wc] of links[c]!) if (gr <= gc) K.add(gr, gc, g[r * 12 + c]! * wr * wc);
    for (const [ci, f] of held.entries()) for (let r = 0; r < 12; r++) {
      let s = 0;
      const block = Math.floor(r / 3) * 3;
      for (let m = block; m < block + 3; m++) s += T(m, r) * f[m]!;
      if (s) for (const [gr, wr] of links[r]!) loads[ci]![gr]! += s * wr;
    }
    return { k, held, axes };
  });
  for (const [ci, c] of cases.entries()) {
    for (const [i, f] of c.nodes) for (let r = 0; r < 6; r++) if (f[r]) for (const [g, w] of follow[i]![r]!) loads[ci]![g]! += f[r]! * w;
    for (const [s, f] of c.slabs) {
      const at = slabAt.get(s);
      if (at !== undefined) for (let r = 0; r < 3; r++) loads[ci]![at + r]! += f[r]!;
    }
  }
  if (K.factor() >= 0) throw new Error('Part of the frame is not held by anything');

  return cases.map((_c, ci) => {
    const u = loads[ci]!;
    K.solve(u);
    const moves = nodes.map((_p, i) => Float64Array.from(follow[i]!, (l) => l.reduce((s, [g, w]) => s + u[g]! * w, 0)));
    const ends = bars.map((b, i) => {
      const { k, held, axes } = parts[i]!;
      const d = new Float64Array(12);
      for (let r = 0; r < 12; r++) {
        const m = moves[r < 6 ? b.a : b.b]!;
        const base = Math.floor((r % 6) / 3) * 3;
        d[r] = axes[r % 3]![0]! * m[base]! + axes[r % 3]![1]! * m[base + 1]! + axes[r % 3]![2]! * m[base + 2]!;
      }
      const f = new Float64Array(12);
      for (let r = 0; r < 12; r++) {
        let s = -held[ci]![r]!;
        for (let c = 0; c < 12; c++) s += k[r * 12 + c]! * d[c]!;
        f[r] = s;
      }
      return f;
    });
    return { moves, ends, slabs: middles.map((_m, s): [number, number, number] => { const at = slabAt.get(s); return at === undefined ? [0, 0, 0] : [u[at]!, u[at + 1]!, u[at + 2]!]; }) };
  });
}

/** Sagging moment and shear along a beam, at the borders between the steps of its load. */
export function alongBar(ends: Float64Array, q: Float64Array | undefined, L: number, steps: number): { moment: Float64Array; shear: Float64Array } {
  const moment = new Float64Array(steps + 1);
  const shear = new Float64Array(steps + 1);
  const h = L / steps;
  let v = ends[2]!;
  let m = ends[4]!;
  moment[0] = m;
  shear[0] = v;
  for (let i = 0; i < steps; i++) {
    const w = q ? q[Math.min(q.length - 1, Math.floor(((i + 0.5) * q.length) / steps))]! : 0;
    m += v * h - (w * h * h) / 2;
    v -= w * h;
    moment[i + 1] = m;
    shear[i + 1] = v;
  }
  return { moment, shear };
}
