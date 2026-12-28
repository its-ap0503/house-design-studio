import * as ClipperNS from 'clipper-lib';
import type { Vec2 } from '@/model/types';
import { cross, dist, lerp2, nearestOnSegment, sub } from './vec';

// clipper-lib is CommonJS: bundlers expose it on the namespace, Node on the default export.
const C: typeof ClipperNS = ((ClipperNS as unknown as { default?: typeof ClipperNS }).default ?? ClipperNS) as typeof ClipperNS;

/** An outline with its holes. Outer rings run counter-clockwise, holes clockwise. */
export interface Region {
  outer: Vec2[];
  holes: Vec2[][];
}

const SCALE = 1e5;
const toPath = (ring: readonly Vec2[]): ClipperNS.Path =>
  ring.map((p) => ({ X: Math.round(p.x * SCALE), Y: Math.round(p.y * SCALE) }));
const fromPath = (path: ClipperNS.Path): Vec2[] => path.map((p) => ({ x: p.X / SCALE, y: p.Y / SCALE }));

export function signedArea(ring: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}

export const ringArea = (ring: readonly Vec2[]): number => Math.abs(signedArea(ring));

export const regionArea = (r: Region): number => ringArea(r.outer) - r.holes.reduce((s, h) => s + ringArea(h), 0);

export function perimeter(ring: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) s += dist(ring[i]!, ring[(i + 1) % ring.length]!);
  return s;
}

export function ccw(ring: readonly Vec2[]): Vec2[] {
  return signedArea(ring) < 0 ? ring.slice().reverse() : ring.slice();
}

export function centroid(ring: readonly Vec2[]): Vec2 {
  let x = 0;
  let y = 0;
  let s = 0;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const c = a.x * b.y - b.x * a.y;
    s += c;
    x += (a.x + b.x) * c;
    y += (a.y + b.y) * c;
  }
  if (Math.abs(s) < 1e-9) {
    const n = ring.length || 1;
    return ring.reduce((m, p) => ({ x: m.x + p.x / n, y: m.y + p.y / n }), { x: 0, y: 0 });
  }
  return { x: x / (3 * s), y: y / (3 * s) };
}

export interface Box2 {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function bounds(points: readonly Vec2[]): Box2 {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of points) {
    if (p.x < b.minX) b.minX = p.x;
    if (p.y < b.minY) b.minY = p.y;
    if (p.x > b.maxX) b.maxX = p.x;
    if (p.y > b.maxY) b.maxY = p.y;
  }
  return b;
}

export function pointInRing(p: Vec2, ring: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export const pointInRegion = (p: Vec2, r: Region): boolean =>
  pointInRing(p, r.outer) && !r.holes.some((h) => pointInRing(p, h));

export function distanceToRing(p: Vec2, ring: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const d = nearestOnSegment(p, ring[i]!, ring[(i + 1) % ring.length]!).distance;
    if (d < best) best = d;
  }
  return best;
}

export function rectRing(minX: number, minY: number, maxX: number, maxY: number): Vec2[] {
  return [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
}

/** Rectangle of size w by d around a centre, turned by `r` radians. */
export function orientedRect(c: Vec2, w: number, d: number, r: number): Vec2[] {
  const cs = Math.cos(r);
  const sn = Math.sin(r);
  return [
    [-w / 2, -d / 2],
    [w / 2, -d / 2],
    [w / 2, d / 2],
    [-w / 2, d / 2],
  ].map(([x, y]) => ({ x: c.x + x! * cs - y! * sn, y: c.y + x! * sn + y! * cs }));
}

function treeToRegions(tree: ClipperNS.PolyTree): Region[] {
  const out: Region[] = [];
  const visit = (node: ClipperNS.PolyNode) => {
    for (const child of node.Childs()) {
      if (child.IsHole()) {
        visit(child);
        continue;
      }
      const outer = ccw(fromPath(child.Contour()));
      const holes: Vec2[][] = [];
      for (const h of child.Childs()) if (h.IsHole()) holes.push(ccw(fromPath(h.Contour())).reverse());
      if (outer.length >= 3) out.push({ outer, holes });
      visit(child);
    }
  };
  visit(tree);
  return out;
}

type Op = 'union' | 'difference' | 'intersection';

function run(op: Op, subject: readonly (readonly Vec2[])[], clip: readonly (readonly Vec2[])[]): Region[] {
  const c = new C.Clipper();
  c.StrictlySimple = true;
  for (const ring of subject) if (ring.length >= 3) c.AddPath(toPath(ring), C.PolyType.ptSubject, true);
  for (const ring of clip) if (ring.length >= 3) c.AddPath(toPath(ring), C.PolyType.ptClip, true);
  const tree = new C.PolyTree();
  const kind =
    op === 'union' ? C.ClipType.ctUnion : op === 'difference' ? C.ClipType.ctDifference : C.ClipType.ctIntersection;
  c.Execute(kind, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return treeToRegions(tree);
}

const rings = (regions: readonly Region[]): Vec2[][] => regions.flatMap((r) => [ccw(r.outer), ...r.holes.map((h) => ccw(h).reverse())]);

/** Union of simple rings, whatever their direction. */
export const unionRings = (list: readonly (readonly Vec2[])[]): Region[] => run('union', list.map((r) => ccw(r)), []);
export const unionRegions = (list: readonly Region[]): Region[] => run('union', rings(list), []);
export const subtract = (a: readonly Region[], b: readonly Region[]): Region[] => run('difference', rings(a), rings(b));
export const intersect = (a: readonly Region[], b: readonly Region[]): Region[] => run('intersection', rings(a), rings(b));
export const region = (outer: readonly Vec2[], holes: readonly (readonly Vec2[])[] = []): Region => ({
  outer: ccw(outer),
  holes: holes.map((h) => ccw(h).reverse()),
});

/** Grows (positive) or shrinks (negative) regions, keeping sharp corners. */
export function offsetRegions(list: readonly Region[], delta: number, join: 'miter' | 'round' = 'miter'): Region[] {
  if (Math.abs(delta) < 1e-9) return list.slice();
  const co = new C.ClipperOffset(4, 0.002 * SCALE);
  co.AddPaths(
    rings(list).map(toPath),
    join === 'miter' ? C.JoinType.jtMiter : C.JoinType.jtRound,
    C.EndType.etClosedPolygon,
  );
  const out: ClipperNS.Paths = [];
  co.Execute(out, delta * SCALE);
  const c = new C.Clipper();
  c.AddPaths(out, C.PolyType.ptSubject, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctUnion, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return treeToRegions(tree);
}

export const offsetRing = (ring: readonly Vec2[], delta: number): Vec2[] => {
  const out = offsetRegions([region(ring)], delta);
  if (!out.length) return [];
  return out.reduce((a, b) => (ringArea(a.outer) >= ringArea(b.outer) ? a : b)).outer;
};

/** Thickens an open path into a band of the given width. */
export function bandAround(path: readonly Vec2[], width: number, closed = false): Region[] {
  const co = new C.ClipperOffset(4, 0.002 * SCALE);
  co.AddPath(toPath(path), C.JoinType.jtMiter, closed ? C.EndType.etClosedLine : C.EndType.etOpenButt);
  const out: ClipperNS.Paths = [];
  co.Execute(out, (width / 2) * SCALE);
  const c = new C.Clipper();
  c.AddPaths(out, C.PolyType.ptSubject, true);
  const tree = new C.PolyTree();
  c.Execute(C.ClipType.ctUnion, tree, C.PolyFillType.pftNonZero, C.PolyFillType.pftNonZero);
  return treeToRegions(tree);
}

/** Drops repeated points and points that lie on a straight run. */
export function simplifyRing(ring: readonly Vec2[], tol = 1e-3): Vec2[] {
  let pts = ring.filter((p, i) => dist(p, ring[(i + 1) % ring.length]!) > tol);
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[(i + pts.length - 1) % pts.length]!;
      const b = pts[i]!;
      const c = pts[(i + 1) % pts.length]!;
      const ab = sub(b, a);
      const ac = sub(c, a);
      const l = Math.hypot(ac.x, ac.y);
      if (l < tol || Math.abs(cross(ab, ac)) / l < tol) {
        pts = pts.filter((_, k) => k !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}

/** A point well inside the region: the best of a grid of candidates, refined. */
export function innerPoint(r: Region): { point: Vec2; radius: number } {
  const b = bounds(r.outer);
  const all = [r.outer, ...r.holes];
  const score = (p: Vec2) => (pointInRegion(p, r) ? Math.min(...all.map((ring) => distanceToRing(p, ring))) : -1);
  let best = centroid(r.outer);
  let bestScore = score(best);
  const n = 12;
  for (let i = 1; i < n; i++) {
    for (let j = 1; j < n; j++) {
      const p = { x: b.minX + ((b.maxX - b.minX) * i) / n, y: b.minY + ((b.maxY - b.minY) * j) / n };
      const s = score(p);
      if (s > bestScore + 1e-6) {
        best = p;
        bestScore = s;
      }
    }
  }
  let step = Math.max(b.maxX - b.minX, b.maxY - b.minY) / n / 2;
  while (step > 0.01) {
    let moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const p = { x: best.x + dx * step, y: best.y + dy * step };
      const s = score(p);
      if (s > bestScore + 1e-6) {
        best = p;
        bestScore = s;
        moved = true;
      }
    }
    if (!moved) step /= 2;
  }
  return { point: best, radius: Math.max(0, bestScore) };
}

/** Smallest rectangle, turned to the longest edge's direction, that covers the ring. */
export function orientedBounds(ring: readonly Vec2[]): { center: Vec2; width: number; depth: number; angle: number } {
  let best = { center: { x: 0, y: 0 }, width: 0, depth: 0, angle: 0 };
  let bestArea = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    if (dist(a, b) < 1e-6) continue;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const c = Math.cos(-angle);
    const s = Math.sin(-angle);
    const bb = bounds(ring.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c })));
    const w = bb.maxX - bb.minX;
    const d = bb.maxY - bb.minY;
    if (w * d < bestArea - 1e-6) {
      bestArea = w * d;
      const m = { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2 };
      best = {
        center: { x: m.x * Math.cos(angle) - m.y * Math.sin(angle), y: m.x * Math.sin(angle) + m.y * Math.cos(angle) },
        width: w,
        depth: d,
        angle,
      };
    }
  }
  return best;
}

/** Evenly spaced points along an open or closed path. */
export function samplePath(path: readonly Vec2[], step: number, closed = false): { point: Vec2; dir: Vec2 }[] {
  const out: { point: Vec2; dir: Vec2 }[] = [];
  const n = closed ? path.length : path.length - 1;
  for (let i = 0; i < n; i++) {
    const a = path[i]!;
    const b = path[(i + 1) % path.length]!;
    const l = dist(a, b);
    if (l < 1e-6) continue;
    const dir = { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    const count = Math.max(1, Math.round(l / step));
    for (let k = 0; k < count; k++) out.push({ point: lerp2(a, b, k / count), dir });
    if (!closed && i === n - 1) out.push({ point: b, dir });
  }
  return out;
}

/** Turns a ring by an angle around the origin and moves it. */
export function placeRing(ring: readonly Vec2[], at: Vec2, r: number): Vec2[] {
  const c = Math.cos(r);
  const s = Math.sin(r);
  return ring.map((p) => ({ x: at.x + p.x * c - p.y * s, y: at.y + p.x * s + p.y * c }));
}

/** True when two convex polygons overlap by more than `slack`. */
export function convexOverlap(a: readonly Vec2[], b: readonly Vec2[], slack = 1e-4): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!;
      const q = poly[(i + 1) % poly.length]!;
      const l = dist(p, q);
      if (l < 1e-9) continue;
      const nx = (q.y - p.y) / l;
      const ny = (p.x - q.x) / l;
      let aMin = Infinity;
      let aMax = -Infinity;
      let bMin = Infinity;
      let bMax = -Infinity;
      for (const r of a) {
        const d = r.x * nx + r.y * ny;
        aMin = Math.min(aMin, d);
        aMax = Math.max(aMax, d);
      }
      for (const r of b) {
        const d = r.x * nx + r.y * ny;
        bMin = Math.min(bMin, d);
        bMax = Math.max(bMax, d);
      }
      if (aMax <= bMin + slack || bMax <= aMin + slack) return false;
    }
  }
  return true;
}
