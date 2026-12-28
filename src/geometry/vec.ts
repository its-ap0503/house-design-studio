import type { Vec2 } from '@/model/types';

export const EPS = 1e-6;

export const v = (x: number, y: number): Vec2 => ({ x, y });
export const add = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec2, b: Vec2): Vec2 => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a: Vec2, k: number): Vec2 => ({ x: a.x * k, y: a.y * k });
export const mad = (a: Vec2, d: Vec2, k: number): Vec2 => ({ x: a.x + d.x * k, y: a.y + d.y * k });
export const dot = (a: Vec2, b: Vec2): number => a.x * b.x + a.y * b.y;
export const cross = (a: Vec2, b: Vec2): number => a.x * b.y - a.y * b.x;
export const len = (a: Vec2): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp2 = (a: Vec2, b: Vec2, t: number): Vec2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const mid = (a: Vec2, b: Vec2): Vec2 => lerp2(a, b, 0.5);
export const norm = (a: Vec2): Vec2 => {
  const l = Math.hypot(a.x, a.y);
  return l < 1e-12 ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l };
};
/** Quarter turn counter-clockwise: the left-hand side when walking along `a`. */
export const perp = (a: Vec2): Vec2 => ({ x: -a.y, y: a.x });
export const angleOf = (a: Vec2): number => Math.atan2(a.y, a.x);
export const fromAngle = (r: number): Vec2 => ({ x: Math.cos(r), y: Math.sin(r) });
export const rotate = (a: Vec2, r: number): Vec2 => {
  const c = Math.cos(r);
  const s = Math.sin(r);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
};
export const rotateAround = (p: Vec2, c: Vec2, r: number): Vec2 => add(c, rotate(sub(p, c), r));
export const rad = (deg: number): number => (deg * Math.PI) / 180;
export const deg = (r: number): number => (r * 180) / Math.PI;
export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const round = (x: number, step: number): number => Math.round(x / step) * step;
export const same = (a: Vec2, b: Vec2, tol = 1e-4): boolean => Math.abs(a.x - b.x) < tol && Math.abs(a.y - b.y) < tol;
/** Angle folded into 0 to 360. */
export const norm360 = (d: number): number => ((d % 360) + 360) % 360;

/** Where two infinite lines (point, direction) cross, or null when parallel. */
export function lineCross(p: Vec2, d: Vec2, q: Vec2, e: Vec2): Vec2 | null {
  const den = cross(d, e);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(q, p), e) / den;
  return mad(p, d, t);
}

/** Closest point on segment ab, with its parameter (0 to 1) and distance. */
export function nearestOnSegment(p: Vec2, a: Vec2, b: Vec2): { point: Vec2; t: number; distance: number } {
  const d = sub(b, a);
  const l2 = dot(d, d);
  const t = l2 < 1e-12 ? 0 : clamp(dot(sub(p, a), d) / l2, 0, 1);
  const point = mad(a, d, t);
  return { point, t, distance: dist(p, point) };
}

/** Crossing point of segments ab and cd, if they properly meet. */
export function segmentCross(a: Vec2, b: Vec2, c: Vec2, d: Vec2): { point: Vec2; t: number; u: number } | null {
  const r = sub(b, a);
  const s = sub(d, c);
  const den = cross(r, s);
  if (Math.abs(den) < 1e-12) return null;
  const ac = sub(c, a);
  const t = cross(ac, s) / den;
  const u = cross(ac, r) / den;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return { point: mad(a, r, t), t, u };
}
