import type { HouseContext } from '@/build/house';
import { type Region, pointInRegion } from '@/geometry/polygon';
import { cross, dot, mul, norm, perp, sub } from '@/geometry/vec';
import type { Id, Vec2, Wall } from '@/model/types';

/** A stretch of wall seen from the line it stands on. */
export interface Run {
  /** Index of the level the wall stands on. */
  level: number;
  from: number;
  to: number;
  wallId: Id;
  kind: 'outside' | 'bearing' | 'partition' | 'glass';
  thickness: number;
}

/** All walls of the house that stand on, or nearly on, one straight line in plan. */
export interface Line {
  /** Direction, always pointing right or up. */
  d: Vec2;
  /** Unit vector to the left of it. */
  n: Vec2;
  /** Distance of the line from the origin, along `n`. */
  c: number;
  runs: Run[];
}

export type Span = [number, number];

/** Walls whose middles are closer than this to one line share one beam. */
const NEAR = 0.16;

export const onLine = (l: Line, s: number): Vec2 => ({ x: l.d.x * s + l.n.x * l.c, y: l.d.y * s + l.n.y * l.c });
export const along = (l: Line, p: Vec2): number => dot(p, l.d);
export const offLine = (l: Line, p: Vec2): number => dot(p, l.n) - l.c;

const kindOf = (w: Wall): Run['kind'] | null => {
  if (w.role === 'divider' || w.role === 'parapet') return null;
  if (w.role === 'glass') return 'glass';
  return w.role === 'exterior' ? 'outside' : w.structural ? 'bearing' : 'partition';
};

/** Unit direction that points right, or up when the wall runs up. */
export function forward(a: Vec2, b: Vec2): Vec2 {
  const d = norm(sub(b, a));
  return d.x < -1e-6 || (Math.abs(d.x) <= 1e-6 && d.y < 0) ? mul(d, -1) : d;
}

/** Sorts the walls of all floors onto shared lines, so that beams and columns of different floors stand above each other. */
export function wallLines(ctx: HouseContext): Line[] {
  const all: { w: Wall; level: number; kind: Run['kind']; length: number }[] = [];
  for (const [level, g] of ctx.geoms.entries()) {
    for (const { wall: w, length } of g.walls.values()) {
      const kind = kindOf(w);
      // Low walls and very short stubs carry nothing and need no beam.
      if (!kind || length < 0.3 || w.hidden || (w.height !== undefined && w.height < g.clearHeight - 0.4)) continue;
      all.push({ w, level, kind, length });
    }
  }
  const rank = { outside: 0, bearing: 1, glass: 2, partition: 3 };
  all.sort((a, b) => rank[a.kind] - rank[b.kind] || b.length - a.length);
  const lines: Line[] = [];
  for (const { w, level, kind } of all) {
    const d = forward(w.a, w.b);
    const m = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
    let line = lines.find((l) => Math.abs(cross(l.d, d)) < 0.012 && Math.abs(offLine(l, m)) < NEAR);
    if (!line) {
      const n = perp(d);
      line = { d, n, c: dot(m, n), runs: [] };
      lines.push(line);
    }
    const s = along(line, w.a);
    const e = along(line, w.b);
    line.runs.push({ level, from: Math.min(s, e), to: Math.max(s, e), wallId: w.id, kind, thickness: w.thickness });
  }
  return lines;
}

/** Joins spans that touch or nearly touch. */
export function joinSpans(list: readonly Span[], gap = 0.02): Span[] {
  const out: Span[] = [];
  for (const [a, b] of [...list].sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + gap) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** Parts of a line that lie inside an area. */
export function clipLine(l: Line, area: readonly Region[], from = -1e4, to = 1e4): Span[] {
  const cuts: number[] = [];
  for (const r of area) {
    for (const ring of [r.outer, ...r.holes]) {
      for (let i = 0; i < ring.length; i++) {
        const p = ring[i]!;
        const q = ring[(i + 1) % ring.length]!;
        const hp = offLine(l, p);
        const hq = offLine(l, q);
        if (hp > 0 === hq > 0) continue;
        cuts.push(along(l, p) + ((along(l, q) - along(l, p)) * hp) / (hp - hq));
      }
    }
  }
  const at = [from, ...cuts.filter((c) => c > from && c < to).sort((a, b) => a - b), to];
  const out: Span[] = [];
  for (let i = 0; i + 1 < at.length; i++) {
    const a = at[i]!;
    const b = at[i + 1]!;
    if (b - a < 1e-4) continue;
    const m = onLine(l, (a + b) / 2);
    if (area.some((r) => pointInRegion(m, r))) out.push([a, b]);
  }
  return joinSpans(out, 1e-3);
}

export const covers = (list: readonly Span[], s: number, slack = 0): boolean => list.some(([a, b]) => s >= a - slack && s <= b + slack);

/** Where two lines cross, as distances along both. Null when they run side by side. */
export function crossing(p: Line, q: Line): { s: number; t: number } | null {
  // The point x with dot(x, p.n) = p.c and dot(x, q.n) = q.c.
  const det = cross(p.n, q.n);
  if (Math.abs(det) < 0.08) return null;
  const at = { x: (p.c * q.n.y - q.c * p.n.y) / det, y: (p.n.x * q.c - q.n.x * p.c) / det };
  return { s: along(p, at), t: along(q, at) };
}
