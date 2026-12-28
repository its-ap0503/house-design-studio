import { bounds, ccw, centroid, distanceToRing, offsetRing, pointInRing, ringArea } from '@/geometry/polygon';
import { type RoofPlane, planArea, roofBreaks, roofHeightAt, roofLines, roofPlanes } from '@/geometry/roof';
import { dist, dot, lerp2, mad, norm, perp, sub } from '@/geometry/vec';
import type { MaterialRef, Roof, Vec2, Vec3 } from '@/model/types';
import type { MeshBuilder } from './mesh';
import { type PartSet, flat } from './parts';
import { prism } from './stairs';

export interface RoofShape {
  /** Plan outline including the overhang. */
  outline: Vec2[];
  /** Wall line. */
  polygon: Vec2[];
  /** Planes with heights already absolute: the underside of the roof. */
  planes: RoofPlane[];
  /** Height of the wall top the roof sits on. */
  base: number;
  thickness: number;
}

const RIB = 0.11;

/** Geometry of a pitched roof in absolute heights. Shared by the 3D model, the drawings and the area take-off. */
export function roofShape(roof: Roof, base: number): RoofShape {
  const polygon = ccw(roof.polygon);
  const outline = roof.overhang > 0.001 ? offsetRing(polygon, roof.overhang) : polygon;
  const raw = roofPlanes(outline, roof.style, roof.pitch, roof.direction);
  // Lower the eaves so that the underside meets the top of the wall at the wall line.
  let drop = Infinity;
  const inner = offsetRing(polygon, -0.002);
  for (let i = 0; i < inner.length; i++) {
    for (const t of [0, 0.25, 0.5, 0.75]) {
      const h = roofHeightAt(raw, lerp2(inner[i]!, inner[(i + 1) % inner.length]!, t));
      if (h !== null) drop = Math.min(drop, h);
    }
  }
  if (!Number.isFinite(drop)) drop = 0;
  const planes = raw.map((p) => ({ ...p, points: p.points.map((q) => ({ ...q, h: q.h - drop + base })) }));
  return { outline, polygon, planes, base, thickness: roof.thickness };
}

export interface RoofFinish {
  wall: MaterialRef;
  trim: MaterialRef;
  soffit: MaterialRef;
  fascia: MaterialRef;
  /** Compass: degrees clockwise from plan up to true north. */
  north: number;
  south: boolean;
  /** Outlines of open courts that a flat roof leaves free. */
  courts?: readonly Vec2[][];
}

export function buildRoof(set: PartSet, roof: Roof, base: number, slab: number, fin: RoofFinish, ground: number): void {
  if (roof.style === 'flat' || roof.pitch < 0.5) buildFlat(set, roof, base, slab, fin);
  else buildPitched(set, roof, base, fin, ground);
}

function buildFlat(set: PartSet, roof: Roof, base: number, slab: number, fin: RoofFinish): void {
  const polygon = ccw(roof.polygon);
  const over = roof.overhang;
  const outline = over > 0.01 ? offsetRing(polygon, over) : polygon;
  const id = roof.id;
  const top = base + 0.004;
  const courts = (fin.courts ?? []).filter((c) => c.every((p) => pointInRing(p, outline)));
  flat(set.mesh('roof', roof.material, id), outline, courts, top, true);
  if (over > 0.01) {
    const t = Math.max(slab, roof.thickness);
    const under = base - t;
    const inner = offsetRing(polygon, -0.01);
    flat(set.mesh('roof', fin.soffit, id), outline, [inner], under, false);
    edges(set.mesh('roof', fin.fascia, id), outline, under, top);
  }
  const h = roof.parapet ?? 0;
  if (h > 0.02) {
    const th = Math.min(0.15, 0.04 + h * 0.25);
    const wall = roof.parapetMaterial ?? (over > 0.01 ? fin.fascia : fin.wall);
    const inner = offsetRing(outline, -th);
    if (inner.length >= 3) {
      edges(set.mesh('roof', wall, id), outline, base, base + h);
      edges(set.mesh('roof', wall, id), inner, base, base + h, true);
      prism(set.mesh('roof', fin.trim, id), offsetRing(outline, 0.025), base + h, base + h + 0.05, 0, [offsetRing(outline, -th - 0.025)]);
    }
  }
  for (const court of courts) {
    // A low kerb keeps rain on the roof out of the court.
    const kerb = Math.max(0.16, Math.min(h, 0.45));
    const back = offsetRing(court, 0.13);
    edges(set.mesh('roof', fin.wall, id), court, base - Math.max(slab, 0.1), base + kerb, true);
    edges(set.mesh('roof', fin.wall, id), back, base, base + kerb);
    prism(set.mesh('roof', fin.trim, id), offsetRing(court, 0.155), base + kerb, base + kerb + 0.05, 0, [offsetRing(court, -0.025)]);
  }
  const b = bounds(polygon);
  const c = centroid(polygon);
  if (roof.solar) solarRacks(set, roof, polygon, top, fin, courts);
  if (roof.skylights) {
    const n = roof.skylights;
    for (let i = 0; i < n; i++) {
      const p = { x: b.minX + ((b.maxX - b.minX) * (i + 1)) / (n + 1), y: c.y };
      if (!pointInRing(p, polygon) || distanceToRing(p, polygon) < 0.9 || courts.some((q) => pointInRing(p, q) || distanceToRing(p, q) < 0.8)) continue;
      set.mesh('roof', 'gunmetal', id).box(p.x, top, -p.y, 1.1, 0.22, 1.1, { r: 0.01 });
      set.mesh('roof', 'glass-grey', id).box(p.x, top + 0.22, -p.y, 1.0, 0.02, 1.0);
    }
  }
}

/** Vertical band around a ring. `inward` faces the inside. */
function edges(b: MeshBuilder, ring: readonly Vec2[], y0: number, y1: number, inward = false): void {
  const r = inward ? ccw(ring).reverse() : ccw(ring);
  for (let i = 0; i < r.length; i++) {
    const p = r[i]!;
    const q = r[(i + 1) % r.length]!;
    const d = norm(sub(q, p));
    const u0 = dot(p, d);
    const u1 = dot(q, d);
    b.quad([p.x, y0, -p.y], [q.x, y0, -q.y], [q.x, y1, -q.y], [p.x, y1, -p.y], [
      { x: u0, y: y0 }, { x: u1, y: y0 }, { x: u1, y: y1 }, { x: u0, y: y1 },
    ]);
  }
}

function buildPitched(set: PartSet, roof: Roof, base: number, fin: RoofFinish, ground: number): void {
  const id = roof.id;
  const shape = roofShape(roof, base);
  const { planes, outline, polygon } = shape;
  const t = roof.thickness;
  const cover = set.mesh('roof', roof.material, id);
  const under = set.mesh('roof', fin.soffit, id);
  for (const p of planes) {
    const side: Vec2 = { x: p.up.y, y: -p.up.x };
    const stretch = Math.hypot(1, p.slope);
    const l = Math.hypot(p.slope, 1);
    const n: Vec3 = [(-p.up.x * p.slope) / l, 1 / l, (p.up.y * p.slope) / l];
    const byKey = new Map(p.points.map((q) => [q, q.h] as const));
    const o = p.points[0]!;
    const h = (q: Vec2) => byKey.get(q as never) ?? o.h + dot(sub(q, o), p.up) * p.slope;
    const uv = (q: Vec2): Vec2 => ({ x: dot(q, side), y: dot(q, p.up) * stretch });
    cover.face(p.points, [], (q) => [q.x, h(q) + t, -q.y], n, uv);
    under.face(p.points, [], (q) => [q.x, h(q), -q.y], [-n[0], -n[1], -n[2]], uv);
  }

  const lines = roofLines(planes, outline);
  const fascia = set.mesh('roof', fin.fascia, id);
  const cap = set.mesh('roof', roof.material, id);
  const metal = roof.material.startsWith('seam') || roof.material === 'corrugated';
  for (const ln of lines) {
    const a: Vec3 = [ln.a.x, ln.a.h, -ln.a.y];
    const c: Vec3 = [ln.b.x, ln.b.h, -ln.b.y];
    if (ln.kind === 'eave' || ln.kind === 'rake') {
      // Board along the edge, seen from outside.
      const m = { x: (ln.a.x + ln.b.x) / 2, y: (ln.a.y + ln.b.y) / 2 };
      const d = norm(sub(ln.b, ln.a));
      let out = perp(d);
      if (pointInRing(mad(m, out, 0.02), outline)) out = { x: -out.x, y: -out.y };
      const deep = 0.05;
      const board = (off: number, lo: number, hi: number, flip: boolean) => {
        const p0: Vec3 = [a[0] + out.x * off, a[1] + lo, a[2] - out.y * off];
        const p1: Vec3 = [c[0] + out.x * off, c[1] + lo, c[2] - out.y * off];
        const p2: Vec3 = [c[0] + out.x * off, c[1] + hi, c[2] - out.y * off];
        const p3: Vec3 = [a[0] + out.x * off, a[1] + hi, a[2] - out.y * off];
        // Counter-clockwise from outside means walking with the outside on the right.
        const right = out.x * d.y - out.y * d.x > 0;
        if (right !== flip) fascia.quad(p0, p1, p2, p3);
        else fascia.quad(p1, p0, p3, p2);
      };
      board(0.02, -deep, t + 0.01, false);
      board(-0.001, -deep, 0, true);
      const u = [out.x * 0.02, -out.y * 0.02] as const;
      fascia.quad([a[0], a[1] - deep, a[2]], [a[0] + u[0], a[1] - deep, a[2] + u[1]], [c[0] + u[0], c[1] - deep, c[2] + u[1]], [c[0], c[1] - deep, c[2]]);
      fascia.quad([c[0], c[1] - deep, c[2]], [c[0] + u[0], c[1] - deep, c[2] + u[1]], [a[0] + u[0], a[1] - deep, a[2] + u[1]], [a[0], a[1] - deep, a[2]]);
      if (ln.kind === 'eave' && roof.gutter !== false) {
        const g = 0.085;
        set.mesh('roof', fin.trim, id).tube([
          [a[0] + out.x * g, a[1] + t - 0.09, a[2] - out.y * g],
          [c[0] + out.x * g, c[1] + t - 0.09, c[2] - out.y * g],
        ], 0.06, { seg: 12 });
      }
    } else if (ln.kind !== 'valley') {
      cap.tube([[a[0], a[1] + t, a[2]], [c[0], c[1] + t, c[2]]], metal ? 0.035 : 0.075, { seg: 10, flatten: metal ? 0.6 : 0.75 });
    }
  }

  // Walls that fill the gap up to the roof: gables, high sides of a shed and so on.
  const wall = set.mesh('roof', fin.wall, id);
  const inner = offsetRing(polygon, -0.003);
  if (inner.length === polygon.length) {
    for (let i = 0; i < polygon.length; i++) {
      const near = inner.reduce((s, p) => (dist(p, polygon[i]!) < dist(s, polygon[i]!) ? p : s));
      const next = polygon[(i + 1) % polygon.length]!;
      const nearNext = inner.reduce((s, p) => (dist(p, next) < dist(s, next) ? p : s));
      const p = polygon[i]!;
      const cuts = roofBreaks(planes, near, nearNext);
      const top = cuts.map((k) => ({ k, h: (roofHeightAt(planes, lerp2(near, nearNext, Math.min(0.9999, Math.max(0.0001, k)))) ?? base) - base }));
      if (Math.max(...top.map((q) => q.h)) < 0.03) continue;
      const l = dist(p, next);
      const d = norm(sub(next, p));
      const u0 = dot(p, d);
      const ring: Vec2[] = [{ x: 0, y: 0 }, { x: l, y: 0 }];
      for (const q of top.slice().reverse()) ring.push({ x: q.k * l, y: Math.max(0, q.h + 0.01) });
      const clean = ring.filter((q, k) => k === 0 || dist(q, ring[k - 1]!) > 1e-4);
      wall.face(clean, [], (q) => [p.x + d.x * q.x, base + q.y, -(p.y + d.y * q.x)], [d.y, 0, d.x], (q) => ({ x: u0 + q.x, y: base + q.y }));
      wall.face(clean, [], (q) => [p.x + d.x * q.x - d.y * 0.1, base + q.y, -(p.y + d.y * q.x + d.x * 0.1)], [-d.y, 0, -d.x], (q) => ({ x: -u0 - q.x, y: base + q.y }));
    }
  }

  if (roof.gutter !== false && ringArea(polygon) > 20) {
    // Rainwater pipes at two far corners.
    const b = bounds(polygon);
    const pipe = set.mesh('roof', fin.trim, id);
    for (const target of [{ x: b.minX, y: b.maxY }, { x: b.maxX, y: b.maxY }]) {
      const corner = polygon.reduce((s, p) => (dist(p, target) < dist(s, target) ? p : s));
      const eave = lines.find((ln) => ln.kind === 'eave' && Math.min(distToLine(corner, ln.a, ln.b)) < roof.overhang + 0.05);
      if (!eave) continue;
      const c = centroid(polygon);
      const out = norm(sub(corner, c));
      const p = { x: corner.x + Math.sign(out.x) * -0.25, y: corner.y + Math.sign(out.y) * 0.06 };
      pipe.tube([
        [p.x, eave.a.h + t - 0.12, -(p.y + Math.sign(out.y) * roof.overhang)],
        [p.x, eave.a.h - 0.12, -(p.y + Math.sign(out.y) * roof.overhang * 0.6)],
        [p.x, base - 0.45, -p.y],
        [p.x, ground + 0.1, -p.y],
      ], 0.04, { seg: 12 });
    }
  }

  const biggest = planes.slice().sort((p, q) => Math.abs(planArea(q.points)) - Math.abs(planArea(p.points)));
  if (roof.chimney && biggest[0]) {
    const plane = biggest[0];
    const c = centroid(plane.points);
    const high = Math.max(...planes.flatMap((p) => p.points.map((q) => q.h)));
    const side: Vec2 = { x: plane.up.y, y: -plane.up.x };
    const p = mad(mad(c, side, 0.18 * Math.sqrt(Math.abs(planArea(plane.points)))), plane.up, 0.4);
    const h = roofHeightAt(planes, p) ?? base;
    const y1 = high + t + 0.75;
    set.mesh('roof', roof.parapetMaterial ?? 'brick-red', id).box(p.x, h - 0.2, -p.y, 0.75, y1 - h + 0.2, 0.55, { upright: true });
    set.mesh('roof', fin.trim, id).box(p.x, y1, -p.y, 0.88, 0.07, 0.68, { r: 0.01 });
    for (const dx of [-0.18, 0.18]) set.mesh('roof', 'terracotta', id).cylinder(p.x + dx, y1 + 0.07, -p.y, 0.1, 0.26, { r1: 0.085, seg: 18, bevel: 0.01 });
  }

  const northRad = (fin.north * Math.PI) / 180;
  const sunward: Vec2 = { x: (fin.south ? -1 : 1) * Math.sin(northRad), y: (fin.south ? -1 : 1) * Math.cos(northRad) };
  const facing = (p: RoofPlane) => -dot(p.up, sunward) * Math.sqrt(Math.abs(planArea(p.points)));
  if (roof.solar) {
    const best = planes.slice().sort((p, q) => facing(q) - facing(p))[0];
    if (best) onPlane(best, t, roof.solar, 1.03, 1.72, 0.03, 0.45, (at, n, u, v) => {
      panel(set, id, at, n, u, v, 1.03, 1.72);
    });
  }
  if (roof.skylights) {
    const best = planes.slice().sort((p, q) => facing(p) - facing(q)).find((p) => Math.abs(planArea(p.points)) > 8) ?? planes[0];
    if (best) onPlane(best, t, roof.skylights, 0.8, 1.2, 1.1, 0.8, (at, n, u, v) => {
      const lift = (k: number, a: number, c: number): Vec3 => [at[0] + n[0] * k + u[0] * a + v[0] * c, at[1] + n[1] * k + u[1] * a + v[1] * c, at[2] + n[2] * k + u[2] * a + v[2] * c];
      block(set.mesh('roof', 'gunmetal', id), lift, 0.8, 1.2, -0.05, 0.09);
      block(set.mesh('roof', 'glass-blue', id), lift, 0.68, 1.08, 0.09, 0.1);
    });
  }
}

const distToLine = (p: Vec2, a: Vec2, b: Vec2): number => {
  const d = norm(sub(b, a));
  return Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x);
};

function block(b: MeshBuilder, at: (k: number, a: number, c: number) => Vec3, w: number, h: number, k0: number, k1: number): void {
  const x = w / 2;
  const y = h / 2;
  b.quad(at(k1, -x, -y), at(k1, x, -y), at(k1, x, y), at(k1, -x, y));
  b.quad(at(k0, -x, -y), at(k0, x, -y), at(k1, x, -y), at(k1, -x, -y));
  b.quad(at(k0, x, -y), at(k0, x, y), at(k1, x, y), at(k1, x, -y));
  b.quad(at(k0, x, y), at(k0, -x, y), at(k1, -x, y), at(k1, x, y));
  b.quad(at(k0, -x, y), at(k0, -x, -y), at(k1, -x, -y), at(k1, -x, y));
  b.quad(at(k0, -x, y), at(k0, x, y), at(k0, x, -y), at(k0, -x, -y));
}

function panel(set: PartSet, id: string, at: Vec3, n: Vec3, u: Vec3, v: Vec3, w: number, h: number): void {
  const p = (k: number, a: number, c: number): Vec3 => [at[0] + n[0] * k + u[0] * a + v[0] * c, at[1] + n[1] * k + u[1] * a + v[1] * c, at[2] + n[2] * k + u[2] * a + v[2] * c];
  block(set.mesh('roof', 'aluminium', id), p, w - 0.02, h - 0.02, 0.08, 0.115);
  block(set.mesh('roof', 'appliance-black', id), p, w - 0.06, h - 0.06, 0.11, 0.118);
  const lines = set.mesh('roof', 'steel', id);
  for (let i = 1; i < 6; i++) {
    const a = -w / 2 + 0.03 + ((w - 0.06) * i) / 6;
    lines.quad(p(0.1186, a - 0.002, -h / 2 + 0.03), p(0.1186, a + 0.002, -h / 2 + 0.03), p(0.1186, a + 0.002, h / 2 - 0.03), p(0.1186, a - 0.002, h / 2 - 0.03));
  }
}

/** Lays equal rectangles on a roof plane, centred, as many rows as needed. */
function onPlane(
  plane: RoofPlane, t: number, count: number, w: number, h: number, gap: number, margin: number,
  put: (at: Vec3, n: Vec3, u: Vec3, v: Vec3) => void,
): void {
  const up = plane.up;
  const side: Vec2 = { x: up.y, y: -up.x };
  const stretch = Math.hypot(1, plane.slope);
  const us = plane.points.map((p) => dot(p, side));
  const vs = plane.points.map((p) => dot(p, up));
  const [u0, u1, v0, v1] = [Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)];
  const dv = (h + gap) / stretch;
  const rows = Math.max(1, Math.floor((v1 - v0 - 2 * margin) / dv));
  const cols = Math.max(1, Math.floor((u1 - u0 - 2 * margin) / (w + gap)));
  const o = plane.points[0]!;
  const l = Math.hypot(plane.slope, 1);
  const n: Vec3 = [(-up.x * plane.slope) / l, 1 / l, (up.y * plane.slope) / l];
  const u: Vec3 = [side.x, 0, -side.y];
  const v: Vec3 = [up.x / l, plane.slope / l, -up.y / l];
  let left = count;
  const usedRows = Math.min(rows, Math.ceil(count / cols));
  const vMid = (v0 + v1) / 2 - ((usedRows - 1) * dv) / 2;
  for (let r = 0; r < rows && left > 0; r++) {
    const inRow = Math.min(cols, left);
    for (let c = 0; c < inRow; c++) {
      const uu = (u0 + u1) / 2 + (c - (inRow - 1) / 2) * (w + gap);
      const vv = vMid + r * dv;
      const p = { x: side.x * uu + up.x * vv, y: side.y * uu + up.y * vv };
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => mad(mad(p, side, (a! * w) / 2), up, (b! * h) / 2 / stretch));
      if (!corners.every((q) => pointInRing(q, plane.points))) continue;
      const hh = o.h + dot(sub(p, o), up) * plane.slope + t;
      put([p.x, hh, -p.y], n, u, v);
      left--;
    }
  }
}

function solarRacks(set: PartSet, roof: Roof, polygon: Vec2[], top: number, fin: RoofFinish, courts: readonly Vec2[][]): void {
  const north = (fin.north * Math.PI) / 180;
  const k = fin.south ? 1 : -1;
  // Panels lean towards the equator.
  const up: Vec2 = { x: Math.sin(north) * k, y: Math.cos(north) * k };
  const side: Vec2 = { x: up.y, y: -up.x };
  const us = polygon.map((p) => dot(p, side));
  const vs = polygon.map((p) => dot(p, up));
  const tilt = 0.3;
  const w = 1.03;
  const h = 1.72;
  const pitch = h * Math.cos(tilt) + 0.9;
  let left = roof.solar ?? 0;
  for (let vv = Math.max(...vs) - 1.4; vv > Math.min(...vs) + 1.2 && left > 0; vv -= pitch) {
    for (let uu = Math.min(...us) + 1; uu < Math.max(...us) - 0.8 && left > 0; uu += w + 0.03) {
      const p = { x: side.x * uu + up.x * vv, y: side.y * uu + up.y * vv };
      if (!pointInRing(p, polygon) || distanceToRing(p, polygon) < 0.95 || courts.some((q) => pointInRing(p, q) || distanceToRing(p, q) < 0.95)) continue;
      const n: Vec3 = [-up.x * Math.sin(tilt), Math.cos(tilt), up.y * Math.sin(tilt)];
      const v: Vec3 = [up.x * Math.cos(tilt), Math.sin(tilt), -up.y * Math.cos(tilt)];
      const rise = 0.35 + (Math.sin(tilt) * h) / 2;
      const c: Vec3 = [p.x, top + rise - 0.1, -p.y];
      panel(set, roof.id, c, n, [side.x, 0, -side.y], v, w, h);
      const leg = set.mesh('roof', 'aluminium', roof.id);
      for (const s of [-1, 1]) {
        const q = mad(p, up, (s * h * 0.36) * Math.cos(tilt));
        leg.box(q.x, top, -q.y, 0.04, rise + s * Math.sin(tilt) * h * 0.36, 0.04);
      }
      left--;
    }
  }
}

export { RIB };
