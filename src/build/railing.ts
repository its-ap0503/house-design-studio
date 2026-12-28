import type { MaterialRef, RailingStyle, Vec3 } from '@/model/types';
import { type MeshBuilder, vadd, vlen, vmul, vnorm, vsub } from './mesh';

export interface RailingSpec {
  style: RailingStyle;
  height: number;
  closed?: boolean;
}

/** Longest gap between posts for each style, m. */
const BAY: Record<RailingStyle, number> = {
  none: 1, glass: 1.3, metal: 1.4, cable: 1.5, wood: 1.5, baluster: 1.8, solid: 100, mesh: 1.5,
};

/**
 * Builds a guard along a path of points at floor level. The path can climb, for stairs.
 * Slots: `rail`, `post`, `infill`, `glass`, `base`.
 */
export function buildRailing(b: MeshBuilder, path: readonly Vec3[], spec: RailingSpec): void {
  if (spec.style === 'none' || path.length < 2) return;
  const pts = path.filter((p, i) => i === 0 || vlen(vsub(p, path[i - 1]!)) > 0.02);
  if (spec.closed && pts.length > 2 && vlen(vsub(pts[0]!, pts[pts.length - 1]!)) < 0.02) pts.pop();
  if (pts.length < 2) return;
  const h = spec.height;
  const up = (p: Vec3, y: number): Vec3 => [p[0], p[1] + y, p[2]];
  const count = spec.closed ? pts.length : pts.length - 1;

  if (spec.style === 'solid') {
    b.slot('base');
    for (let i = 0; i < count; i++) slab(b, pts[i]!, pts[(i + 1) % pts.length]!, 0, h - 0.05, 0.12, 0.06);
    b.slot('rail');
    for (let i = 0; i < count; i++) slab(b, pts[i]!, pts[(i + 1) % pts.length]!, h - 0.05, 0.05, 0.17, 0.085);
    return;
  }

  const bay = BAY[spec.style];
  const posts: Vec3[] = [];
  for (let i = 0; i < count; i++) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const n = Math.max(1, Math.ceil(vlen(vsub(q, p)) / bay));
    const cells: [Vec3, Vec3][] = [];
    for (let k = 0; k < n; k++) cells.push([lerp(p, q, k / n), lerp(p, q, (k + 1) / n)]);
    for (const [a, c] of cells) {
      posts.push(a);
      bayInfill(b, a, c, spec.style, h);
    }
    if (!spec.closed && i === count - 1) posts.push(q);
  }

  for (const p of posts) {
    b.slot('post');
    switch (spec.style) {
      case 'glass':
        b.box(p[0], p[1], p[2], 0.05, h - 0.02, 0.05, { r: 0.004 });
        break;
      case 'wood':
        b.box(p[0], p[1], p[2], 0.09, h + 0.06, 0.09, { r: 0.006 });
        b.box(p[0], p[1] + h + 0.06, p[2], 0.115, 0.025, 0.115, { r: 0.006 });
        break;
      case 'baluster':
        b.box(p[0], p[1], p[2], 0.24, h + 0.02, 0.24, { r: 0.006 });
        b.box(p[0], p[1] + h + 0.02, p[2], 0.3, 0.05, 0.3, { r: 0.01 });
        break;
      default:
        b.box(p[0], p[1], p[2], 0.04, h - 0.01, 0.04, { r: 0.003 });
    }
  }

  // Handrail.
  b.slot('rail');
  if (spec.style === 'baluster') {
    for (let i = 0; i < count; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % pts.length]!;
      slab(b, p, q, h - 0.1, 0.1, 0.2, 0);
      slab(b, p, q, 0, 0.1, 0.2, 0);
    }
  } else if (spec.style === 'wood') {
    for (let i = 0; i < count; i++) b.bar(up(pts[i]!, h - 0.02), up(pts[(i + 1) % pts.length]!, h - 0.02), 0.075, 0.045);
  } else if (spec.style === 'metal' || spec.style === 'mesh') {
    for (let i = 0; i < count; i++) b.bar(up(pts[i]!, h), up(pts[(i + 1) % pts.length]!, h), 0.05, 0.022);
  } else {
    b.tube(pts.map((p) => up(p, h)), 0.022, { seg: 14, closed: spec.closed });
  }
}

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Upright band between two points that follows the slope. */
function slab(b: MeshBuilder, p: Vec3, q: Vec3, y: number, h: number, w: number, over: number): void {
  const flat = vnorm([q[0] - p[0], 0, q[2] - p[2]]);
  const side: Vec3 = [flat[2] * (w / 2), 0, -flat[0] * (w / 2)];
  const a = vadd(p, vmul(flat, -over));
  const c = vadd(q, vmul(flat, over));
  const lift = (o: Vec3, k: number, s: number): Vec3 => [o[0] + side[0] * s, o[1] + y + k * h, o[2] + side[2] * s];
  b.quad(lift(a, 0, 1), lift(a, 1, 1), lift(c, 1, 1), lift(c, 0, 1), quadUv(p, q, y, h, true));
  b.quad(lift(c, 0, -1), lift(c, 1, -1), lift(a, 1, -1), lift(a, 0, -1), quadUv(p, q, y, h, true));
  b.quad(lift(a, 1, 1), lift(a, 1, -1), lift(c, 1, -1), lift(c, 1, 1));
  b.quad(lift(a, 0, -1), lift(a, 0, 1), lift(c, 0, 1), lift(c, 0, -1));
  b.quad(lift(a, 0, -1), lift(a, 1, -1), lift(a, 1, 1), lift(a, 0, 1));
  b.quad(lift(c, 0, 1), lift(c, 1, 1), lift(c, 1, -1), lift(c, 0, -1));
}

function quadUv(p: Vec3, q: Vec3, y: number, h: number, _up: boolean): [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] {
  const l = Math.hypot(q[0] - p[0], q[2] - p[2]);
  return [{ x: 0, y: p[1] + y }, { x: 0, y: p[1] + y + h }, { x: l, y: q[1] + y + h }, { x: l, y: q[1] + y }];
}

function bayInfill(b: MeshBuilder, p: Vec3, q: Vec3, style: RailingStyle, h: number): void {
  const l = vlen(vsub(q, p));
  const at = (t: number, y: number): Vec3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t + y, p[2] + (q[2] - p[2]) * t];
  if (style === 'glass') {
    b.slot('glass');
    const m = Math.min(0.045 / l, 0.2);
    const flat = vnorm([q[0] - p[0], 0, q[2] - p[2]]);
    const s: Vec3 = [flat[2] * 0.006, 0, -flat[0] * 0.006];
    const a0 = at(m, 0.07);
    const a1 = at(m, h - 0.07);
    const c0 = at(1 - m, 0.07);
    const c1 = at(1 - m, h - 0.07);
    b.quad(vadd(a0, s), vadd(a1, s), vadd(c1, s), vadd(c0, s));
    b.quad(vsub(c0, s), vsub(c1, s), vsub(a1, s), vsub(a0, s));
    b.quad(vadd(a1, s), vsub(a1, s), vsub(c1, s), vadd(c1, s));
    return;
  }
  b.slot('infill');
  if (style === 'metal') {
    b.slot('rail').bar(at(0, 0.09), at(1, 0.09), 0.035, 0.018);
    b.slot('infill');
    const n = Math.max(1, Math.round(l / 0.11));
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const c = at(t, 0);
      b.box(c[0], c[1] + 0.09, c[2], 0.013, h - 0.1, 0.013);
    }
  } else if (style === 'cable') {
    const n = Math.max(4, Math.round((h - 0.1) / 0.1));
    for (let i = 1; i < n; i++) b.rod(at(0, (h * i) / n), at(1, (h * i) / n), 0.004, 6);
  } else if (style === 'wood') {
    b.slot('rail').bar(at(0, 0.09), at(1, 0.09), 0.06, 0.035);
    b.slot('infill');
    const n = Math.max(2, Math.round(l / 0.12));
    for (let i = 1; i < n; i++) {
      const c = at(i / n, 0);
      b.box(c[0], c[1] + 0.1, c[2], 0.034, h - 0.14, 0.034, { r: 0.003 });
    }
  } else if (style === 'baluster') {
    const n = Math.max(2, Math.round(l / 0.22));
    const hh = h - 0.2;
    for (let i = 1; i < n; i++) {
      const c = at(i / n, 0.1);
      b.lathe(c[0], c[1], c[2], [
        [0.055, 0], [0.055, 0.04], [0.035, 0.06], [0.04, hh * 0.14], [0.066, hh * 0.3], [0.058, hh * 0.42], [0.03, hh * 0.72],
        [0.027, hh * 0.84], [0.042, hh * 0.88], [0.032, hh * 0.92], [0.055, hh * 0.95], [0.055, hh],
      ], { seg: 14, crease: 50 });
    }
  } else if (style === 'mesh') {
    b.slot('rail').bar(at(0, 0.08), at(1, 0.08), 0.035, 0.018);
    b.slot('infill');
    const n = Math.max(2, Math.round(l / 0.07));
    for (let i = 1; i < n; i++) b.rod(at(i / n, 0.08), at(i / n, h - 0.01), 0.0025, 5);
    const m = Math.max(2, Math.round((h - 0.1) / 0.07));
    for (let i = 1; i < m; i++) b.rod(at(0, 0.08 + ((h - 0.09) * i) / m), at(1, 0.08 + ((h - 0.09) * i) / m), 0.0025, 5);
  }
}

export function railingMaterials(style: RailingStyle, main?: MaterialRef): Record<string, MaterialRef> {
  const metal = main ?? (style === 'glass' ? 'steel' : 'black-metal');
  switch (style) {
    case 'wood':
      return { rail: main ?? 'oak', post: main ?? 'oak', infill: main ?? 'oak', glass: 'glass', base: main ?? 'oak' };
    case 'baluster':
    case 'solid': {
      const m = main ?? 'stucco-white';
      return { rail: m, post: m, infill: m, glass: 'glass', base: m };
    }
    case 'glass':
      return { rail: metal, post: metal, infill: metal, glass: 'glass', base: metal };
    default:
      return { rail: metal, post: metal, infill: style === 'cable' ? 'steel' : metal, glass: 'glass', base: metal };
  }
}
