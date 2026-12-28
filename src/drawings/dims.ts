import type { LevelGeom } from '@/geometry/level';
import { type Box2, bounds } from '@/geometry/polygon';
import { angleOf, dist, dot, mad, mid, norm, perp, sub } from '@/geometry/vec';
import type { UnitSystem, Vec2 } from '@/model/types';
import { formatLength } from '@/model/units';
import type { Pen, Prim } from './prims';
import { textWidth } from './textwidth';

const PEN: Pen = { layer: 'dimension', weight: 0.15, color: 'soft' };

/** Text angle that reads from the bottom or the right of the sheet. */
export function readable(angle: number): number {
  let a = angle;
  while (a > Math.PI / 2 + 1e-6) a -= Math.PI;
  while (a <= -Math.PI / 2 + 1e-6) a += Math.PI;
  return a;
}

/** One dimension with its two extension lines and slanted ticks. `mm` is the size of a paper millimetre in model metres. */
export function dimension(a: Vec2, b: Vec2, offset: number, units: UnitSystem, mm: number, opts: { pen?: Pen; text?: string; size?: number; feet?: boolean; /** Longest extension line, paper mm. */ foot?: number; /** Figure under the line instead of on it. */ under?: boolean } = {}): Prim[] {
  const pen = opts.pen ?? PEN;
  const length = dist(a, b);
  if (length < 1e-4) return [];
  const d = norm(sub(b, a));
  const n = perp(d);
  const p = mad(a, n, offset);
  const q = mad(b, n, offset);
  const out = Math.sign(offset) || 1;
  const size = opts.size ?? 1.8;
  const prims: Prim[] = [{ k: 'line', a: mad(p, d, -1.2 * mm), b: mad(q, d, 1.2 * mm), pen }];
  if (Math.abs(offset) > 1.5 * mm && opts.feet !== false) {
    const from = Math.max(mm, Math.abs(offset) - (opts.foot ?? Infinity) * mm) * out;
    prims.push({ k: 'line', a: mad(a, n, from), b: mad(p, n, out * 1.2 * mm), pen }, { k: 'line', a: mad(b, n, from), b: mad(q, n, out * 1.2 * mm), pen });
  }
  const tick = { x: (d.x + n.x) * 0.8 * mm, y: (d.y + n.y) * 0.8 * mm };
  for (const e of [p, q]) prims.push({ k: 'line', a: sub(e, tick), b: { x: e.x + tick.x, y: e.y + tick.y }, pen: { ...pen, weight: 0.3, color: 'ink' } });
  const text = opts.text ?? formatLength(length, units, { bare: true });
  const angle = readable(angleOf(d));
  const up = { x: -Math.sin(angle), y: Math.cos(angle) };
  const wide = textWidth(text, size) * mm;
  const at = mad(mid(p, q), up, (opts.under ? -1.1 : 0.7) * mm);
  prims.push({ k: 'text', at, text, size: wide > length ? size * 0.85 : size, angle, align: 'center', base: opts.under ? 'top' : 'bottom', pen: { ...pen, color: 'ink' }, halo: true });
  return prims;
}

/** Dimensions from point to point in one line. Figures wider than their gap take turns above and under it. */
export function dimensionChain(stops: readonly number[], at: (u: number) => Vec2, offset: number, units: UnitSystem, mm: number, opts: { size?: number; feet?: boolean; foot?: number } = {}): Prim[] {
  const size = opts.size ?? 1.8;
  const tight = (i: number): boolean => i > 0 && i < stops.length && textWidth(formatLength(stops[i]! - stops[i - 1]!, units, { bare: true }), size) * mm > stops[i]! - stops[i - 1]!;
  const out: Prim[] = [];
  let under = false;
  for (let i = 1; i < stops.length; i++) {
    under = tight(i) && !under;
    out.push(...dimension(at(stops[i - 1]!), at(stops[i]!), offset, units, mm, { ...opts, under, size }));
  }
  return out;
}

export type Side = 'south' | 'north' | 'east' | 'west';

const FRAME: Record<Side, { along: Vec2; out: Vec2 }> = {
  south: { along: { x: 1, y: 0 }, out: { x: 0, y: -1 } },
  north: { along: { x: 1, y: 0 }, out: { x: 0, y: 1 } },
  west: { along: { x: 0, y: 1 }, out: { x: -1, y: 0 } },
  east: { along: { x: 0, y: 1 }, out: { x: 1, y: 0 } },
};

const tidy = (list: number[], tol: number): number[] => {
  const s = [...list].sort((x, y) => x - y);
  return s.filter((x, i) => i === 0 || x - s[i - 1]! > tol);
};

/** Dimension chains round the house: door and window positions, wall positions, and the whole length. */
export function autoDimensions(g: LevelGeom, units: UnitSystem, mm: number, opts: { sides?: Side[]; tiers?: ('openings' | 'walls' | 'overall')[]; clear?: Box2; text?: number; /** Distance of the first chain, paper mm. */ gap?: number } = {}): Prim[] {
  const { text = 1, gap = 6 } = opts;
  const pts = g.footprint.flatMap((r) => r.outer);
  if (!pts.length) return [];
  const b = bounds(pts);
  const clear = opts.clear ?? b;
  const tiers = opts.tiers ?? ['openings', 'walls', 'overall'];
  const out: Prim[] = [];
  for (const side of opts.sides ?? (['south', 'west', 'north', 'east'] as const)) {
    const { along, out: away } = FRAME[side];
    const lo = along.x ? b.minX : b.minY;
    const hi = along.x ? b.maxX : b.maxY;
    const edge = side === 'south' ? b.minY : side === 'north' ? b.maxY : side === 'west' ? b.minX : b.maxX;
    const free = side === 'south' ? clear.minY : side === 'north' ? clear.maxY : side === 'west' ? clear.minX : clear.maxX;
    const depth = Math.abs(free - edge);
    // Walls that can be seen from this side without another one standing in front.
    const facing = [...g.walls.values()].filter((w) => (w.wall.role === 'exterior' || w.wall.role === 'glass') && Math.abs(dot(w.dir, away)) < 0.02);
    const seen = facing.filter((w) => {
      const u0 = Math.min(dot(w.wall.a, along), dot(w.wall.b, along));
      const u1 = Math.max(dot(w.wall.a, along), dot(w.wall.b, along));
      const at = dot(w.wall.a, away);
      return !facing.some((o) => {
        const v0 = Math.min(dot(o.wall.a, along), dot(o.wall.b, along));
        const v1 = Math.max(dot(o.wall.a, along), dot(o.wall.b, along));
        return o !== w && dot(o.wall.a, away) > at + 0.3 && v0 < u0 + 0.2 && v1 > u1 - 0.2;
      });
    });
    const chain = (list: number[], tier: number): void => {
      const s = tidy(list, 0.06);
      const off = depth + (gap + tier * 7) * mm * text;
      const at = (u: number): Vec2 => (along.x ? { x: u, y: edge } : { x: edge, y: u });
      const sign = dot(perp(along), away) > 0 ? 1 : -1;
      out.push(...dimensionChain(s, at, sign * off, units, mm, { size: 1.8 * text, feet: tier === 0 || s.length > 2 || list.length === 2, foot: opts.clear ? 4 * text : undefined }));
    };
    let tier = 0;
    if (tiers.includes('openings')) {
      const list = [lo, hi];
      for (const w of seen) {
        list.push(...[w.wall.a, w.wall.b].map((p) => dot(p, along)).map((u) => (Math.abs(u - lo) < w.half + 0.02 ? lo : Math.abs(u - hi) < w.half + 0.02 ? hi : u)));
        for (const o of w.openings) {
          const c = dot(mad(w.wall.a, w.dir, o.t), along);
          list.push(c - o.width / 2, c + o.width / 2);
        }
      }
      if (list.length > 2) chain(list, tier++);
    }
    if (tiers.includes('walls')) {
      const list = [lo, hi];
      for (const w of g.walls.values()) {
        if (w.wall.role === 'parapet' || w.wall.role === 'divider' || Math.abs(dot(w.dir, along)) > 0.02 || w.length < 1) continue;
        // Only walls that reach near this side of the house matter to it.
        const reach = Math.max(dot(w.wall.a, away), dot(w.wall.b, away));
        const u = dot(w.wall.a, along);
        if (dot(away, { x: b.maxX, y: b.maxY }) - reach > 100 || (away.x + away.y > 0 ? edge - reach : -edge - reach) > (along.x ? b.maxY - b.minY : b.maxX - b.minX) * 0.5) continue;
        if (u - lo > w.half + 0.05 && hi - u > w.half + 0.05) list.push(u);
      }
      if (list.length > 2) chain(list, tier++);
    }
    if (tiers.includes('overall')) chain([lo, hi], tier);
  }
  return out;
}
