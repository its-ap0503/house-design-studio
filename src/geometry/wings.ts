import type { Vec2 } from '@/model/types';
import { type Region, pointInRing, rectRing, region, ringArea, simplifyRing, subtract, unionRegions } from './polygon';
import type { RoofPlane } from './roof';
import { dist, dot, norm, sub } from './vec';

/** One gabled block of the house: a rectangle with a ridge along its middle. */
interface Wing {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  axis: 'x' | 'y';
  slope: number;
  /** The end is sloped instead of a gable, because something lower stands against it. */
  hip: [boolean, boolean];
}

interface Plane {
  /** Height = a·x + b·y + c. */
  a: number;
  b: number;
  c: number;
}

const has = (w: Wing, p: Vec2, slack = 1e-6): boolean => p.x > w.x0 - slack && p.x < w.x1 + slack && p.y > w.y0 - slack && p.y < w.y1 + slack;
const span = (w: Wing): number => (w.axis === 'x' ? w.y1 - w.y0 : w.x1 - w.x0);
const at = (q: Plane, p: Vec2): number => q.a * p.x + q.b * p.y + q.c;

function planesOf(w: Wing): Plane[] {
  const k = w.slope;
  const west = { a: k, b: 0, c: -k * w.x0 };
  const east = { a: -k, b: 0, c: k * w.x1 };
  const south = { a: 0, b: k, c: -k * w.y0 };
  const north = { a: 0, b: -k, c: k * w.y1 };
  const [sides, ends] = w.axis === 'x' ? [[south, north], [west, east]] : [[west, east], [south, north]];
  return [...sides, ...ends.filter((_, i) => w.hip[i])];
}

const heightOf = (w: Wing, p: Vec2): number => Math.min(...planesOf(w).map((q) => at(q, p)));

/** Part of a convex outline where a linear function is not negative. */
function keep(points: readonly Vec2[], f: Plane): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    const [u, v] = [at(f, p), at(f, q)];
    if (u >= 0) out.push(p);
    if (u >= 0 !== v >= 0) out.push({ x: p.x + ((q.x - p.x) * u) / (u - v), y: p.y + ((q.y - p.y) * u) / (u - v) });
  }
  return out;
}

const unique = (list: number[]): number[] => list.sort((a, b) => a - b).filter((v, i, all) => i === 0 || v - all[i - 1]! > 1e-3);

/**
 * Gable roof over an outline with only right angles, such as an L, T, U or a stepped front: the biggest
 * block gets the main roof and every part that sticks out gets a gable of its own that runs into it.
 * Returns null for other outlines.
 */
export function wingRoof(ring: readonly Vec2[], slope: number, direction?: number): RoofPlane[] | null {
  if (ring.length < 6) return null;
  const ex = norm(sub(ring[1]!, ring[0]!));
  const ey = { x: -ex.y, y: ex.x };
  for (let i = 0; i < ring.length; i++) {
    const d = norm(sub(ring[(i + 1) % ring.length]!, ring[i]!));
    if (Math.min(Math.abs(dot(d, ex)), Math.abs(dot(d, ey))) > 2e-3) return null;
  }
  const local = ring.map((p) => ({ x: dot(p, ex), y: dot(p, ey) }));
  const xs = unique(local.map((p) => p.x));
  const ys = unique(local.map((p) => p.y));
  const [nx, ny] = [xs.length - 1, ys.length - 1];
  if (nx * ny > 160) return null;
  const cell = (i: number, j: number): boolean => pointInRing({ x: (xs[i]! + xs[i + 1]!) / 2, y: (ys[j]! + ys[j + 1]!) / 2 }, local);
  const full: boolean[][] = Array.from({ length: nx }, (_, i) => Array.from({ length: ny }, (_, j) => cell(i, j)));
  const size = (i: number, j: number): number => (xs[i + 1]! - xs[i]!) * (ys[j + 1]! - ys[j]!);

  // Every rectangle of whole cells that fits into the outline.
  const boxes: [number, number, number, number][] = [];
  for (let i0 = 0; i0 < nx; i0++) for (let j0 = 0; j0 < ny; j0++) {
    let limit = ny;
    for (let i1 = i0; i1 < nx; i1++) {
      let j = j0;
      while (j < limit && full[i1]![j]) j++;
      limit = j;
      if (limit <= j0) break;
      for (let j1 = j0; j1 < limit; j1++) boxes.push([i0, i1, j0, j1]);
    }
  }
  if (!boxes.length) return null;
  const extent = ([i0, i1, j0, j1]: [number, number, number, number]) => ({ x0: xs[i0]!, x1: xs[i1 + 1]!, y0: ys[j0]!, y1: ys[j1 + 1]! });
  const area = (b: [number, number, number, number]): number => { const e = extent(b); return (e.x1 - e.x0) * (e.y1 - e.y0); };
  const main = boxes.reduce((a, b) => (area(b) > area(a) + 1e-6 ? b : a));

  const solve = (axis: 'x' | 'y'): { wings: Wing[]; cost: number } => {
    const wings: Wing[] = [{ ...extent(main), axis, slope, hip: [false, false] }];
    const done: boolean[][] = full.map((c) => c.map((v) => !v));
    const cover = ([i0, i1, j0, j1]: [number, number, number, number]): void => {
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) done[i]![j] = true;
    };
    cover(main);
    for (let n = 0; n < 12; n++) {
      let best: { b: [number, number, number, number]; gain: number; area: number } | null = null;
      for (const b of boxes) {
        let gain = 0;
        for (let i = b[0]; i <= b[1]; i++) for (let j = b[2]; j <= b[3]; j++) if (!done[i]![j]) gain += size(i, j);
        if (gain < 1e-6) continue;
        const a = area(b);
        if (!best || gain > best.gain + 1e-6 || (gain > best.gain - 1e-6 && a > best.area + 1e-6)) best = { b, gain, area: a };
      }
      if (!best) break;
      wings.push(attach(best.b, wings, done));
      cover(best.b);
    }
    // An end that would stand as a bare wall above a lower roof becomes a slope.
    for (let again = true; again; ) {
      again = false;
      for (const w of wings) for (const end of [0, 1] as const) {
        if (w.hip[end]) continue;
        const [lo, hi] = w.axis === 'x' ? [w.y0, w.y1] : [w.x0, w.x1];
        for (let s = 1; s < 40; s++) {
          const across = lo + ((hi - lo) * s) / 40;
          const edge = w.axis === 'x' ? { x: end ? w.x1 : w.x0, y: across } : { x: across, y: end ? w.y1 : w.y0 };
          const beyond = w.axis === 'x' ? { x: edge.x + (end ? 0.02 : -0.02), y: across } : { x: across, y: edge.y + (end ? 0.02 : -0.02) };
          if (!pointInRing(beyond, local)) continue;
          const next = Math.max(0, ...wings.filter((q) => q !== w && has(q, beyond)).map((q) => heightOf(q, beyond)));
          if (next < heightOf(w, edge) - 0.012) {
            w.hip[end] = again = true;
            break;
          }
        }
      }
    }
    const m = wings[0]!;
    const long = m.x1 - m.x0 >= m.y1 - m.y0 ? 'x' : 'y';
    return { wings, cost: wings.reduce((s, w) => s + Number(w.hip[0]) + Number(w.hip[1]), 0) + (axis === long ? 0 : 0.8) + Math.max(...wings.map((w) => (span(w) * w.slope) / 2)) * 0.06 };
  };

  /** A block that sticks out: its ridge points away from what is there already, and ends under the slope of that. */
  function attach(b: [number, number, number, number], wings: readonly Wing[], done: readonly boolean[][]): Wing {
    const [i0, i1, j0, j1] = b;
    const e = extent(b);
    const column = (i: number): boolean => { for (let j = j0; j <= j1; j++) if (done[i]![j]) return false; return true; };
    const row = (j: number): boolean => { for (let i = i0; i <= i1; i++) if (done[i]![j]) return false; return true; };
    const free = { x: [column(i0), column(i1)], y: [row(j0), row(j1)] };
    const [canX, canY] = [free.x[0]! || free.x[1]!, free.y[0]! || free.y[1]!];
    const axis = canX !== canY ? (canX ? 'x' : 'y') : e.x1 - e.x0 >= e.y1 - e.y0 ? 'x' : 'y';
    const w: Wing = { ...e, axis, slope, hip: [false, false] };
    const [low, high] = free[axis];
    if (low !== high) {
      // Only one end is free: the other one stops where the roof it meets is highest.
      const seam = axis === 'x' ? { x: low ? edgeOf('x', true) : edgeOf('x', false), y: (e.y0 + e.y1) / 2 } : { x: (e.x0 + e.x1) / 2, y: low ? edgeOf('y', true) : edgeOf('y', false) };
      const into = low ? 0.02 : -0.02;
      const probe = axis === 'x' ? { x: seam.x + into, y: seam.y } : { x: seam.x, y: seam.y + into };
      const host = wings.filter((q) => has(q, probe)).sort((p, q) => span(q) * q.slope - span(p) * p.slope)[0];
      if (host) {
        const half = span(host) / 2;
        const mid = axis === 'x' ? (host.x0 + host.x1) / 2 : (host.y0 + host.y1) / 2;
        const from = seam[axis];
        const deep = host.axis === axis ? half : Math.abs(mid - from);
        if (axis === 'x') { if (low) w.x1 = Math.min(e.x1, from + deep); else w.x0 = Math.max(e.x0, from - deep); }
        else if (low) w.y1 = Math.min(e.y1, from + deep);
        else w.y0 = Math.max(e.y0, from - deep);
        // What is cut off has to be covered already.
        if (axis === 'x') {
          if (low) { let i = i1; while (i >= i0 && xs[i + 1]! > w.x1 && covered('x', i)) i--; w.x1 = Math.max(w.x1, xs[i + 1]!); }
          else { let i = i0; while (i <= i1 && xs[i]! < w.x0 && covered('x', i)) i++; w.x0 = Math.min(w.x0, xs[i]!); }
        } else if (low) { let j = j1; while (j >= j0 && ys[j + 1]! > w.y1 && covered('y', j)) j--; w.y1 = Math.max(w.y1, ys[j + 1]!); }
        else { let j = j0; while (j <= j1 && ys[j]! < w.y0 && covered('y', j)) j++; w.y0 = Math.min(w.y0, ys[j]!); }
        w.slope = Math.min(slope, (half * host.slope * 0.98) / (span(w) / 2));
      }
    }
    return w;

    function covered(k: 'x' | 'y', n: number): boolean {
      if (k === 'x') { for (let j = j0; j <= j1; j++) if (!done[n]![j]) return false; }
      else for (let i = i0; i <= i1; i++) if (!done[i]![n]) return false;
      return true;
    }

    /** Where the free part ends. */
    function edgeOf(k: 'x' | 'y', fromLow: boolean): number {
      if (k === 'x') {
        if (fromLow) { let i = i0; while (i <= i1 && column(i)) i++; return xs[i]!; }
        let i = i1; while (i >= i0 && column(i)) i--;
        return xs[i + 1]!;
      }
      if (fromLow) { let j = j0; while (j <= j1 && row(j)) j++; return ys[j]!; }
      let j = j1; while (j >= j0 && row(j)) j--;
      return ys[j + 1]!;
    }
  }

  let plan: Wing[];
  if (direction !== undefined) {
    const d = { x: Math.cos((direction * Math.PI) / 180), y: Math.sin((direction * Math.PI) / 180) };
    plan = solve(Math.abs(dot(d, ex)) >= Math.abs(dot(d, ey)) ? 'x' : 'y').wings;
  } else {
    const [a, b] = [solve('x'), solve('y')];
    plan = a.cost <= b.cost ? a.wings : b.wings;
  }
  return faces(plan, ex, ey);
}

/** The visible surfaces: every slope of every block, where no other block is higher. */
function faces(wings: readonly Wing[], ex: Vec2, ey: Vec2): RoofPlane[] {
  const flat = new Map<string, { plane: Plane; parts: Region[] }>();
  wings.forEach((w, i) => {
    const own = planesOf(w);
    own.forEach((q, j) => {
      let part: Vec2[] = rectRing(w.x0, w.y0, w.x1, w.y1);
      own.forEach((o, k) => { if (k !== j && part.length) part = keep(part, { a: o.a - q.a, b: o.b - q.b, c: o.c - q.c }); });
      if (part.length < 3 || ringArea(part) < 1e-4) return;
      const over: Region[] = [];
      wings.forEach((m, n) => {
        if (n === i) return;
        let block: Vec2[] = rectRing(m.x0, m.y0, m.x1, m.y1);
        for (const o of planesOf(m)) {
          const d = { a: o.a - q.a, b: o.b - q.b, c: o.c - q.c };
          const same = Math.abs(d.a) + Math.abs(d.b) < 1e-9 && Math.abs(d.c) < 1e-6;
          if (same ? n > i : false) block = [];
          else if (!same) block = keep(block, d);
          if (block.length < 3) break;
        }
        if (block.length >= 3 && ringArea(block) > 1e-6) over.push(region(block));
      });
      const left = over.length ? subtract([region(part)], unionRegions(over)) : [region(part)];
      const key = [q.a, q.b, q.c].map((v) => v.toFixed(4)).join();
      const entry = flat.get(key) ?? { plane: q, parts: [] };
      entry.parts.push(...left);
      flat.set(key, entry);
    });
  });
  // Neighbours in the same plane become one surface, and corners that all but meet are made to meet.
  const corners: Vec2[] = [];
  const snap = (p: Vec2): Vec2 => {
    const near = corners.find((c) => dist(c, p) < 4e-3);
    if (near) return near;
    corners.push(p);
    return p;
  };
  const rings: { plane: Plane; ring: Vec2[] }[] = [];
  for (const { plane, parts } of flat.values()) for (const g of unionRegions(parts)) {
    const ring = simplifyRing(g.outer.map(snap), 2e-3);
    if (ring.length >= 3 && ringArea(ring) > 2e-3) rings.push({ plane, ring });
  }
  const used = rings.flatMap((r) => r.ring);
  return rings.map(({ plane, ring }) => {
    const points: Vec2[] = [];
    ring.forEach((p, i) => {
      const q = ring[(i + 1) % ring.length]!;
      const l = dist(p, q);
      const d = norm(sub(q, p));
      const between = used
        .map((c) => ({ c, t: dot(sub(c, p), d), off: Math.abs((c.x - p.x) * d.y - (c.y - p.y) * d.x) }))
        .filter((c) => c.off < 4e-3 && c.t > 5e-3 && c.t < l - 5e-3)
        .sort((a, b) => a.t - b.t)
        .filter((c, k, all) => k === 0 || c.t - all[k - 1]!.t > 5e-3);
      points.push(p, ...between.map((c) => c.c));
    });
    const slope = Math.hypot(plane.a, plane.b);
    const up = slope > 1e-9 ? { x: plane.a / slope, y: plane.b / slope } : { x: 1, y: 0 };
    return {
      points: points.map((p) => ({ x: ex.x * p.x + ey.x * p.y, y: ex.y * p.x + ey.y * p.y, h: Math.max(0, at(plane, p)) })),
      up: { x: ex.x * up.x + ey.x * up.y, y: ex.y * up.x + ey.y * up.y },
      slope,
      edge: -1,
    };
  });
}
