import type { RoofStyle, Vec2 } from '@/model/types';
import { bounds, ccw, orientedBounds, pointInRing, ringArea, simplifyRing } from './polygon';
import { cross, deg, dist, dot, mad, mul, norm, perp, rad, sub } from './vec';
import { wingRoof } from './wings';

/** A point of the roof in plan with its height above the eaves. */
export interface RoofPoint {
  x: number;
  y: number;
  h: number;
}

/** One flat roof plane. `up` is the plan direction in which it climbs. */
export interface RoofPlane {
  points: RoofPoint[];
  up: Vec2;
  /** Rise over run. */
  slope: number;
  /** Index of the eaves edge it grows from, if any. */
  edge: number;
}

interface Node2 {
  p: Vec2;
  t: number;
}

interface Vertex {
  /** Edges before and after this vertex. */
  a: number;
  b: number;
  start: Node2;
  p: Vec2;
}

interface Line {
  /** Inward unit normal. */
  n: Vec2;
  /** Point on the edge at time zero. */
  o: Vec2;
  d: Vec2;
  speed: number;
}

const EPS_LEN = 1e-5;

/**
 * Weighted straight skeleton of a simple polygon: the pattern of ridges, hips and valleys that
 * a roof of equal pitch makes over it. Edges with speed 0 stay put and become gables.
 */
export function skeletonFaces(polygon: readonly Vec2[], speeds?: readonly number[]): { edge: number; ring: Node2[] }[] {
  const ring = ccw(polygon);
  const n = ring.length;
  const lines: Line[] = ring.map((p, i) => {
    const q = ring[(i + 1) % n]!;
    const d = norm(sub(q, p));
    return { n: perp(d), o: p, d, speed: speeds?.[i] ?? 1 };
  });
  const arcs: [Node2, Node2][][] = ring.map(() => []);
  const addArc = (edge: number, from: Node2, to: Node2) => {
    if (dist(from.p, to.p) > EPS_LEN || Math.abs(from.t - to.t) > EPS_LEN) arcs[edge]!.push([from, to]);
  };

  /** Where the moving lines of two edges cross at time t, or null when they run parallel. */
  const meet = (a: Line, b: Line, t: number): Vec2 | null => {
    const den = cross(a.d, b.d);
    if (Math.abs(den) < 1e-7) return null;
    const pa = mad(a.o, a.n, a.speed * t);
    const pb = mad(b.o, b.n, b.speed * t);
    return mad(pa, a.d, cross(sub(pb, pa), b.d) / den);
  };
  const velocity = (a: Line, b: Line): Vec2 | null => {
    const den = cross(a.n, b.n);
    if (Math.abs(den) < 1e-7) return dot(a.n, b.n) > 0 ? mul(a.n, (a.speed + b.speed) / 2) : null;
    return { x: (a.speed * b.n.y - b.speed * a.n.y) / den, y: (b.speed * a.n.x - a.speed * b.n.x) / den };
  };

  const first: Vertex[] = ring.map((p, i) => ({ a: (i + n - 1) % n, b: i, start: { p, t: 0 }, p }));
  const work: { loop: Vertex[]; t: number }[] = [{ loop: first, t: 0 }];
  let guard = 0;

  while (work.length && guard++ < 400) {
    const { loop, t } = work.pop()!;
    if (loop.length < 2) continue;
    const pts = loop.map((x) => x.p);
    if (loop.length === 2 || ringArea(pts) < 1e-7) {
      // The front has folded onto a line: every edge left closes along it.
      loop.forEach((x, i) => {
        const y = loop[(i + 1) % loop.length]!;
        addArc(x.a, x.start, { p: x.p, t });
        addArc(x.b, x.start, { p: x.p, t });
        addArc(x.b, { p: x.p, t }, { p: y.p, t });
      });
      continue;
    }
    const vel = loop.map((x) => velocity(lines[x.a]!, lines[x.b]!));
    let dt = Infinity;
    for (let i = 0; i < loop.length; i++) {
      const j = (i + 1) % loop.length;
      const d = lines[loop[i]!.b]!.d;
      const vi = vel[i];
      const vj = vel[j];
      if (!vi || !vj) continue;
      const l0 = dot(sub(loop[j]!.p, loop[i]!.p), d);
      const l1 = dot(sub(vj, vi), d);
      if (l0 < EPS_LEN && l1 <= 0) dt = 0;
      else if (l1 < -1e-9) dt = Math.min(dt, Math.max(0, -l0 / l1));
    }
    // Reflex corners can run into an edge on the far side.
    for (let i = 0; i < loop.length; i++) {
      const vtx = loop[i]!;
      const la = lines[vtx.a]!;
      const lb = lines[vtx.b]!;
      const vi = vel[i];
      if (!vi || cross(la.d, lb.d) > -1e-7) continue;
      for (let k = 0; k < loop.length; k++) {
        const e = loop[k]!.b;
        const next = loop[(k + 1) % loop.length]!;
        if (e === vtx.a || e === vtx.b) continue;
        const le = lines[e]!;
        const gap = dot(sub(vtx.p, loop[k]!.p), le.n);
        const close = le.speed - dot(vi, le.n);
        if (close <= 1e-9 || gap < -1e-6) continue;
        const te = Math.max(0, gap / close);
        if (te >= dt - 1e-9) continue;
        const hit = mad(vtx.p, vi, te);
        const vk = vel[k];
        const vn = vel[(k + 1) % loop.length];
        const pk = vk ? mad(loop[k]!.p, vk, te) : loop[k]!.p;
        const pn = vn ? mad(next.p, vn, te) : next.p;
        const s = dot(sub(hit, pk), le.d);
        const l = dot(sub(pn, pk), le.d);
        if (s >= -1e-5 && s <= l + 1e-5) dt = te;
      }
    }
    if (!Number.isFinite(dt)) {
      // Nothing left to collide (can only happen with fixed edges): close as it stands.
      loop.forEach((x) => {
        addArc(x.a, x.start, { p: x.p, t });
        addArc(x.b, x.start, { p: x.p, t });
      });
      continue;
    }

    const t1 = t + dt;
    let moved: Vertex[] = loop.map((x, i) => {
      const exact = meet(lines[x.a]!, lines[x.b]!, t1);
      const vi = vel[i];
      return { ...x, p: exact ?? (vi ? mad(x.p, vi, dt) : x.p) };
    });

    // Merge corners that have met.
    let merged = true;
    while (merged && moved.length > 2) {
      merged = false;
      for (let i = 0; i < moved.length; i++) {
        const j = (i + 1) % moved.length;
        const x = moved[i]!;
        const y = moved[j]!;
        if (dist(x.p, y.p) > 2e-4) continue;
        const node: Node2 = { p: x.p, t: t1 };
        addArc(x.a, x.start, node);
        addArc(x.b, x.start, node);
        addArc(y.a, y.start, node);
        addArc(y.b, y.start, node);
        const joined: Vertex = { a: x.a, b: y.b, start: node, p: x.p };
        moved = moved.filter((_, k) => k !== i && k !== j);
        moved.splice(j === 0 ? moved.length : i, 0, joined);
        merged = true;
        break;
      }
    }
    if (moved.length === 2 || ringArea(moved.map((x) => x.p)) < 1e-6) {
      work.push({ loop: moved, t: t1 });
      continue;
    }

    // Split where a corner now touches another edge.
    let split = false;
    for (let i = 0; i < moved.length && !split; i++) {
      const x = moved[i]!;
      for (let k = 0; k < moved.length; k++) {
        const j = (k + 1) % moved.length;
        if (k === i || j === i) continue;
        const p = moved[k]!.p;
        const q = moved[j]!.p;
        const l = dist(p, q);
        if (l < 1e-6) continue;
        const d = mul(sub(q, p), 1 / l);
        const s = dot(sub(x.p, p), d);
        if (Math.abs(cross(d, sub(x.p, p))) > 2e-4 || s < -2e-4 || s > l + 2e-4) continue;
        const e = moved[k]!.b;
        const node: Node2 = { p: x.p, t: t1 };
        addArc(x.a, x.start, node);
        addArc(x.b, x.start, node);
        // One loop runs from the corner forward to the edge, the other from the edge back to the corner.
        const one: Vertex[] = [{ a: e, b: x.b, start: node, p: x.p }];
        for (let m = (i + 1) % moved.length; ; m = (m + 1) % moved.length) {
          one.push(moved[m]!);
          if (m === k) break;
        }
        const two: Vertex[] = [{ a: x.a, b: e, start: node, p: x.p }];
        for (let m = j; m !== i; m = (m + 1) % moved.length) two.push(moved[m]!);
        for (const part of [one, two]) {
          const clean = dropTouching(part, t1, addArc);
          if (clean.length >= 2) work.push({ loop: clean, t: t1 });
        }
        split = true;
        break;
      }
    }
    if (!split) work.push({ loop: moved, t: t1 });
  }

  // Chain each edge's arcs into a closed face.
  return lines.map((_, i) => {
    const a: Node2 = { p: ring[i]!, t: 0 };
    const b: Node2 = { p: ring[(i + 1) % n]!, t: 0 };
    return { edge: i, ring: chain(a, b, arcs[i]!) };
  });
}

function dropTouching(loop: Vertex[], t: number, addArc: (e: number, a: Node2, b: Node2) => void): Vertex[] {
  let out = loop;
  let again = true;
  while (again && out.length > 2) {
    again = false;
    for (let i = 0; i < out.length; i++) {
      const j = (i + 1) % out.length;
      const x = out[i]!;
      const y = out[j]!;
      if (dist(x.p, y.p) > 2e-4) continue;
      const node: Node2 = { p: x.p, t };
      for (const w of [x, y]) {
        addArc(w.a, w.start, node);
        addArc(w.b, w.start, node);
      }
      const joined: Vertex = { a: x.a, b: y.b, start: node, p: x.p };
      out = out.filter((_, k) => k !== i && k !== j);
      out.splice(j === 0 ? out.length : i, 0, joined);
      again = true;
      break;
    }
  }
  return out;
}

const close2 = (a: Node2, b: Node2) => dist(a.p, b.p) < 6e-4 && Math.abs(a.t - b.t) < 6e-4;

function chain(a: Node2, b: Node2, arcs: [Node2, Node2][]): Node2[] {
  const left = arcs.filter(([p, q]) => !close2(p, q));
  // Arcs reported twice (once from each event) are the same edge.
  const unique: [Node2, Node2][] = [];
  for (const arc of left) {
    if (!unique.some(([p, q]) => (close2(p, arc[0]) && close2(q, arc[1])) || (close2(p, arc[1]) && close2(q, arc[0])))) unique.push(arc);
  }
  const out: Node2[] = [a, b];
  let at = b;
  let guard = 0;
  while (unique.length && guard++ < 200) {
    // Prefer the arc that turns most sharply left so that nested pockets close properly.
    let pick = -1;
    let flip = false;
    for (let i = 0; i < unique.length; i++) {
      if (close2(unique[i]![0], at)) {
        pick = i;
        flip = false;
        break;
      }
      if (close2(unique[i]![1], at)) {
        pick = i;
        flip = true;
        break;
      }
    }
    if (pick < 0) break;
    const [arc] = unique.splice(pick, 1);
    at = flip ? arc![0] : arc![1];
    if (close2(at, a)) break;
    out.push(at);
  }
  return out;
}

/** Edges that make sensible gables: short ends whose two neighbours run away from them in parallel. */
export function gableEnds(polygon: readonly Vec2[], direction?: number): number[] {
  const ring = ccw(polygon);
  const n = ring.length;
  const edge = (i: number) => sub(ring[(i + 1) % n]!, ring[i % n]!);
  const ends: { i: number; length: number }[] = [];
  for (let i = 0; i < n; i++) {
    const d = norm(edge(i));
    const before = norm(edge((i + n - 1) % n));
    const after = norm(edge((i + 1) % n));
    const convex = cross(before, d) > 0.2 && cross(d, after) > 0.2;
    if (convex && dot(before, after) < -0.98) ends.push({ i, length: dist(ring[i]!, ring[(i + 1) % n]!) });
  }
  if (n === 4) {
    const along = direction ?? longestDirection(ring);
    const dir = { x: Math.cos(rad(along)), y: Math.sin(rad(along)) };
    return ends.filter((e) => Math.abs(dot(norm(edge(e.i)), dir)) < 0.5).map((e) => e.i);
  }
  // On an L, T or U the wings end in gables; long sides never do.
  return ends
    .filter((e) => {
      const before = dist(ring[(e.i + n - 1) % n]!, ring[e.i]!);
      const after = dist(ring[(e.i + 1) % n]!, ring[(e.i + 2) % n]!);
      return e.length <= Math.max(before, after) * 1.35;
    })
    .map((e) => e.i);
}

function longestDirection(ring: readonly Vec2[]): number {
  const o = orientedBounds(ring);
  return deg(o.width >= o.depth ? o.angle : o.angle + Math.PI / 2);
}

/** Cuts a plane at a height; returns the part below and the part above. */
function cutAt(points: RoofPoint[], h: number): { below: RoofPoint[]; above: RoofPoint[] } {
  const clip = (keep: (p: RoofPoint) => boolean): RoofPoint[] => {
    const out: RoofPoint[] = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      if (keep(a)) out.push(a);
      if (keep(a) !== keep(b) && Math.abs(b.h - a.h) > 1e-9) {
        const k = (h - a.h) / (b.h - a.h);
        out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, h });
      }
    }
    return out;
  };
  return { below: clip((p) => p.h <= h), above: clip((p) => p.h > h) };
}

function clipHalf(points: readonly Vec2[], o: Vec2, n: Vec2): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    const da = dot(sub(a, o), n);
    const db = dot(sub(b, o), n);
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const k = da / (da - db);
      out.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
    }
  }
  return out;
}

/** All sloping planes of a roof over a polygon, with heights measured from the eaves. */
export function roofPlanes(polygon: readonly Vec2[], style: RoofStyle, pitch: number, direction?: number): RoofPlane[] {
  const ring = simplifyRing(ccw(polygon), 1e-3);
  if (ring.length < 3) return [];
  const k = Math.tan(rad(pitch));
  const flat = (): RoofPlane[] => [{ points: ring.map((p) => ({ ...p, h: 0 })), up: { x: 1, y: 0 }, slope: 0, edge: -1 }];
  if (style === 'flat' || pitch < 0.5) return flat();

  if (style === 'shed') {
    const dir = direction ?? longestDirection(ring) + 90;
    const up = { x: Math.cos(rad(dir)), y: Math.sin(rad(dir)) };
    const low = Math.min(...ring.map((p) => dot(p, up)));
    return [{ points: ring.map((p) => ({ ...p, h: (dot(p, up) - low) * k })), up, slope: k, edge: -1 }];
  }

  if (style === 'butterfly' || style === 'barrel') {
    const along = rad(direction ?? longestDirection(ring));
    const axis = { x: Math.cos(along), y: Math.sin(along) };
    const side = perp(axis);
    const ds = ring.map((p) => dot(p, side));
    const lo = Math.min(...ds);
    const hi = Math.max(...ds);
    const c = (lo + hi) / 2;
    const half = (hi - lo) / 2;
    if (style === 'butterfly') {
      return [1, -1].map((s) => {
        const n = mul(side, s);
        const pts = clipHalf(ring, mul(side, c), n);
        return { points: pts.map((p) => ({ ...p, h: Math.abs(dot(p, side) - c) * k })), up: n, slope: k, edge: -1 };
      }).filter((p) => p.points.length >= 3);
    }
    const strips = 14;
    const rise = Math.min(half, half * k);
    const radius = (half * half + rise * rise) / (2 * rise);
    const height = (d: number) => Math.sqrt(Math.max(0, radius * radius - d * d)) - (radius - rise);
    const out: RoofPlane[] = [];
    for (let i = 0; i < strips; i++) {
      const a = -Math.cos((Math.PI * i) / strips) * half;
      const b = -Math.cos((Math.PI * (i + 1)) / strips) * half;
      let pts = clipHalf(ring, mul(side, c + a), side);
      pts = clipHalf(pts, mul(side, c + b), mul(side, -1));
      if (pts.length < 3) continue;
      const ha = height(a);
      const hb = height(b);
      const slope = (hb - ha) / (b - a);
      out.push({
        points: pts.map((p) => ({ ...p, h: Math.max(0, ha + (dot(p, side) - c - a) * slope) })),
        up: slope >= 0 ? side : mul(side, -1),
        slope: Math.abs(slope),
        edge: -1,
      });
    }
    return out;
  }

  if (style === 'gable') {
    const wings = wingRoof(ring, k, direction);
    if (wings) return wings;
  }
  const gables = style === 'gable' ? new Set(gableEnds(ring, direction)) : new Set<number>();
  const faces = skeletonFaces(ring, ring.map((_, i) => (gables.has(i) ? 0 : 1)));
  const planes: RoofPlane[] = [];
  for (const f of faces) {
    if (gables.has(f.edge) || f.ring.length < 3) continue;
    const a = ring[f.edge]!;
    const b = ring[(f.edge + 1) % ring.length]!;
    const up = perp(norm(sub(b, a)));
    const points = f.ring.map((q) => ({ x: q.p.x, y: q.p.y, h: q.t * k }));
    if (Math.abs(planArea(points)) < 1e-4) continue;
    planes.push({ points, up, slope: k, edge: f.edge });
  }
  if (style === 'mansard') {
    // Steep skirt, then a shallow cap.
    const top = Math.max(...planes.flatMap((p) => p.points.map((q) => q.h))) || 1;
    const run = Math.min(1.1, (top / k) * 0.4);
    const steep = Math.tan(rad(Math.max(pitch, 62)));
    const shallow = Math.tan(rad(12));
    const cut = run * k;
    const out: RoofPlane[] = [];
    for (const p of planes) {
      const { below, above } = cutAt(p.points, cut);
      if (below.length >= 3) out.push({ ...p, slope: steep, points: below.map((q) => ({ ...q, h: (q.h / k) * steep })) });
      if (above.length >= 3) out.push({ ...p, slope: shallow, points: above.map((q) => ({ ...q, h: run * steep + (q.h / k - run) * shallow })) });
    }
    return out;
  }
  return planes;
}

export function planArea(points: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

/** Height of the roof above the eaves at a point in plan, or null outside it. */
export function roofHeightAt(planes: readonly RoofPlane[], p: Vec2): number | null {
  let best: number | null = null;
  for (const plane of planes) {
    if (!pointInRing(p, plane.points)) continue;
    const o = plane.points[0]!;
    const h = o.h + dot(sub(p, o), plane.up) * plane.slope;
    if (best === null || h > best) best = h;
  }
  return best;
}

/** Breakpoints along a plan segment where it crosses from one roof plane to the next. */
export function roofBreaks(planes: readonly RoofPlane[], a: Vec2, b: Vec2): number[] {
  const out = new Set<number>([0, 1]);
  const d = sub(b, a);
  for (const plane of planes) {
    for (let i = 0; i < plane.points.length; i++) {
      const p = plane.points[i]!;
      const q = plane.points[(i + 1) % plane.points.length]!;
      const e = sub(q, p);
      const den = cross(d, e);
      if (Math.abs(den) < 1e-9) continue;
      const t = cross(sub(p, a), e) / den;
      const u = cross(sub(p, a), d) / den;
      if (t > 1e-4 && t < 1 - 1e-4 && u > -1e-6 && u < 1 + 1e-6) out.add(Math.round(t * 1e6) / 1e6);
    }
  }
  return [...out].sort((x, y) => x - y);
}

/** Ridge, hip and valley lines, for caps and for the roof plan. */
export function roofLines(planes: readonly RoofPlane[], outline: readonly Vec2[]): { a: RoofPoint; b: RoofPoint; kind: 'ridge' | 'hip' | 'valley' | 'eave' | 'rake' }[] {
  const out: { a: RoofPoint; b: RoofPoint; kind: 'ridge' | 'hip' | 'valley' | 'eave' | 'rake' }[] = [];
  const key = (p: RoofPoint) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`;
  const seen = new Map<string, { plane: RoofPlane; a: RoofPoint; b: RoofPoint }>();
  const b2 = bounds(outline);
  const size = Math.max(b2.maxX - b2.minX, b2.maxY - b2.minY);
  const onEdge = (a: Vec2, b: Vec2) =>
    outline.some((p, i) => {
      const q = outline[(i + 1) % outline.length]!;
      const d = norm(sub(q, p));
      return Math.abs(cross(d, sub(a, p))) < 1e-3 && Math.abs(cross(d, sub(b, p))) < 1e-3;
    });
  for (const plane of planes) {
    for (let i = 0; i < plane.points.length; i++) {
      const a = plane.points[i]!;
      const b = plane.points[(i + 1) % plane.points.length]!;
      if (dist(a, b) < size * 1e-4) continue;
      const k = [key(a), key(b)].sort().join('|');
      const other = seen.get(k);
      if (!other) {
        seen.set(k, { plane, a, b });
        continue;
      }
      seen.delete(k);
      const level = Math.abs(a.h - b.h) < 1e-3;
      const lower = a.h <= b.h ? a : b;
      // In a valley both planes climb away from the line; on a hip they fall away from it.
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const c = plane.points.reduce((s, p) => ({ x: s.x + p.x / plane.points.length, y: s.y + p.y / plane.points.length }), { x: 0, y: 0 });
      const away = norm(sub(c, m));
      const valley = dot(away, plane.up) > 0.05 && !level;
      out.push({ a: lower, b: lower === a ? b : a, kind: level && !valley ? 'ridge' : valley ? 'valley' : 'hip' });
    }
  }
  for (const s of seen.values()) {
    if (!onEdge(s.a, s.b)) continue;
    out.push({ a: s.a, b: s.b, kind: Math.abs(s.a.h - s.b.h) < 1e-3 ? 'eave' : 'rake' });
  }
  return out;
}
