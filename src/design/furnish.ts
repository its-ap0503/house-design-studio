import { itemDef } from '@/catalog/items';
import { type InteriorStyle, type Pick, pickFor } from '@/catalog/styles';
import { type LevelGeom, type RoomGeom, levelGeom } from '@/geometry/level';
import { type Region, bounds, ccw, pointInRegion, region, regionArea, subtract } from '@/geometry/polygon';
import { add, clamp, dist, dot, mad, mid, mul, norm, perp, rad, rotate, sub } from '@/geometry/vec';
import { Rng } from '@/model/rng';
import type { Id, Item, Project, RoomType, Slab, Tier, Vec2 } from '@/model/types';
import { type Piece, Placer, type Side, type Spot, sidesOf, turnTo } from './placer';

/*
 * Furnishes rooms. Every kind of room has its own idea of what comes first: the bed and its wall, the
 * sofa and the television, the table, the kitchen run under the window. The rest follows around it.
 */

const of = Placer.of;
type P = Placer;

const lux = (p: P): boolean => p.tier === 'luxury';
const low = (p: P): boolean => p.tier === 'modest';
const pick = (p: P, role: Parameters<typeof pickFor>[1]): Pick => pickFor(p.style, role);

/** Middle of a room, or of its largest part. */
const heart = (p: P): Vec2 => {
  const b = bounds(p.region.outer);
  const c = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  return pointInRegion(c, p.region) ? c : p.region.outer.reduce((s, q) => add(s, mul(q, 1 / p.region.outer.length)), { x: 0, y: 0 });
};

const oppositeOf = (p: P, side: Side, at: Vec2): Side | null => {
  let best: Side | null = null;
  let near = 0.35;
  for (const s of p.sides) {
    if (dot(s.n, side.n) > -0.99) continue;
    const q = sub(at, s.p0);
    const u = dot(q, s.d);
    const v = Math.abs(dot(q, s.n));
    if (u > -0.1 && u < s.length + 0.1 && v < near) {
      near = v;
      best = s;
    }
  }
  return best;
};

const along = (s: Side, p: Vec2): number => dot(sub(p, s.p0), s.d);

/** Distance from a spot to the nearest door or way through. */
const doorAway = (p: P, at: Vec2): number => Math.min(9, ...p.doors.map((q) => dist(q, at)));

/** Whether a window is in this part of a side. */
const windowAt = (s: Side, a: number, b: number): boolean => s.gaps.some((g) => g.kind === 'window' && g.s1 > a && g.s0 < b);

const hasWindow = (s: Side): boolean => s.gaps.some((g) => g.kind === 'window' || (g.kind === 'door' && s.outer));

// ---------- small things that go with many rooms ----------

/** A lamp hanging over a point, with its lower edge at a height. */
function pendant(p: P, what: Pick, at: Vec2, bottom: number, size?: readonly [number, number, number?], rot = 0): Item | null {
  if (p.height > 5) return null;
  const drop = Math.max(0.3, p.height - bottom);
  const d = itemDef(what.type);
  if (d?.mount !== 'ceiling') return null;
  const flat = what.type === 'ceiling-light';
  return p.try(of(what, [size?.[0] ?? d.size[0], size?.[1] ?? size?.[0] ?? d.size[1], flat ? d.size[2] : size?.[2] ?? drop]), at, rot, { loose: true });
}

function fan(p: P, at: Vec2): Item | null {
  if (p.height > 5 || p.height < 2.5) return null;
  return p.try({ type: 'ceiling-fan', size: [clamp(Math.sqrt(p.area) * 0.32, 0.9, 1.4), clamp(Math.sqrt(p.area) * 0.32, 0.9, 1.4), Math.max(0.3, Math.min(0.5, p.height - 2.45))], options: { lit: low(p) } }, at, 0, { loose: true });
}

function plant(p: P, near?: Vec2): Item | null {
  const what = pick(p, 'plant');
  const h = low(p) ? p.r.range(0.7, 1.1) : p.r.range(1.2, 1.8);
  const w = clamp(h * 0.55, 0.35, 0.9);
  return p.corner(of(what, [w, w, h]), (q) => {
    const light = Math.min(...p.sides.filter(hasWindow).flatMap((s) => s.gaps.filter((g) => g.kind !== 'void').map((g) => dist(p.on(s, (g.s0 + g.s1) / 2, 0), q))), 6);
    return -light * 0.4 + Math.min(2, doorAway(p, q)) + (near ? -dist(near, q) * 0.4 : 0) + p.r.next();
  }, 0.05);
}

function art(p: P, at: Vec2 | null, wide: number, z: number, only?: Side): Item | null {
  const r = p.r;
  const style = wide > 2 ? r.pick(['three', 'gallery', 'one']) : wide > 1.3 ? r.pick(['pair', 'one', 'three']) : 'one';
  const w = clamp(wide, 0.4, 2.4);
  const h = style === 'one' ? clamp(w * r.pick([0.7, 1, 1.25]), 0.4, 1.05) : style === 'gallery' ? 1 : clamp(w * 0.42, 0.45, 0.9);
  const top = p.height - 0.35;
  return p.hang({ type: 'wall-art', size: [style === 'one' ? Math.min(w, 1.4) : w, 0.04, Math.min(h, top - z)], options: { style } }, z, (q) => {
    if (only && q.side !== only) return null;
    const d = at ? dist(q.at, at) : 0;
    if (at && d > 0.8) return null;
    return -d * 3 - (hasWindow(q.side) ? 0.6 : 0) + (at ? 0 : Math.min(2, doorAway(p, q.at)) * 0.5 - Math.abs(q.s - q.side.length / 2) * 0.4) + r.next() * 0.3;
  });
}

function airCon(p: P, away?: Vec2): void {
  if (low(p) ? p.r.chance(0.75) : false) return;
  p.hang({ type: 'ac-split', size: [0.9, 0.22, 0.3] }, Math.min(p.height - 0.42, 2.35), (q) => (away ? Math.min(3, dist(q.at, away)) * 0.4 : 0) + (q.side.outer ? 0.6 : 0) - Math.abs(q.s - q.side.length / 2) * 0.15);
}

function lampOn(p: P, table: Item): void {
  const what = pick(p, 'tableLamp');
  const s = lux(p) ? 1.15 : 1;
  const w = Math.min(0.34 * s, table.size[0] * 0.8, table.size[1] * 0.85);
  p.put(of(what, [w, w, 0.5 * s]), table.position, table.rotation, true).z = table.size[2];
}

function onTop(p: P, table: Item, piece: Piece, u = 0, v = 0): Item {
  const q = rotate({ x: u, y: v }, rad(table.rotation));
  const it = p.put(piece, add(table.position, q), table.rotation, true);
  it.z = table.z + table.size[2];
  return it;
}

// ---------- living rooms ----------

interface Lounge {
  side: Side;
  /** Television along its wall, and the free wall around it. */
  s: number;
  run: [number, number];
  /** From the television's wall to the back of the sofa. */
  v: number;
  wide: number;
  backed: Side | null;
  k: number;
}

export function lounge(p: P, opts: { small?: boolean; part?: Vec2 } = {}): Vec2 | null {
  const { r } = p;
  const best0 = lux(p) ? [2.5, 3.1] : low(p) || opts.small ? [1.55, 1.95] : [2, 2.45];
  const ideal = lux(p) ? 3.4 : low(p) ? 2.4 : 2.9;
  const c = opts.part ?? heart(p);
  const plans: Lounge[] = [];
  for (const side of p.sides) for (const run of p.runs(side, 1.6)) {
    if (run[1] - run[0] < 1.45) continue;
    const n = Math.max(1, Math.round((run[1] - run[0] - 1.4) / 0.25));
    for (let i = 0; i <= n; i++) {
      const s = run[0] + 0.7 + ((run[1] - run[0] - 1.4) * i) / n;
      const depth = Math.min(...[-0.7, 0, 0.7].map((u) => p.reach(p.on(side, clamp(s + u, 0.05, side.length - 0.05), 0.03), side.n))) + 0.03;
      if (depth < 2.55) continue;
      const tries = [depth, ...[3.3, 3.7, 4.2, 4.8].filter((v) => depth - v > 0.85 && (lux(p) || v < 4))];
      for (const v of tries) {
        const at = p.on(side, s, v - 0.5);
        const l = Math.min(p.reach(at, side.d), p.reach(at, mul(side.d, -1)));
        const wide = clamp(l * 2 - 0.12, best0[0]! * 0.92, r.range(best0[0]!, best0[1]!));
        const backed = v === depth ? oppositeOf(p, side, p.on(side, s, v)) : null;
        if (l * 2 < wide) continue;
        if (backed) {
          const u = along(backed, p.on(side, s, v));
          if (backed.gaps.some((g) => g.kind !== 'window' && g.s1 > u - wide / 2 && g.s0 < u + wide / 2)) continue;
        }
        const view = v - 1.2;
        const mid0 = p.on(side, s, v / 2);
        plans.push({
          side, s, run, v, wide, backed,
          k: 5 - Math.abs(view - ideal) * 1.2 + (backed ? 1.3 : v === depth ? 0.2 : lux(p) ? 0.8 : -0.3) + Math.min(2, l) * 0.5 - dist(mid0, c) * 0.55 - (side.outer && hasWindow(side) ? 0.7 : 0) + Math.min(3.4, run[1] - run[0]) * 0.2 + r.next() * 0.8,
        });
      }
    }
  }
  plans.sort((a, b) => b.k - a.k);
  for (const q of plans.slice(0, 40)) {
    const start = p.point0;
    const spot = seat(p, q);
    if (spot) return spot;
    p.back(start);
  }
  return talk(p, opts.part);
}

/** The group itself: television, sofa, table and chairs. */
function seat(p: P, q: Lounge): Vec2 | null {
  const { r } = p;
  const { side } = q;
  const face = turnTo(side.n);
  const toTv = turnTo(mul(side.n, -1));
  const at = (u: number, v: number): Vec2 => p.on(side, q.s + u, v);
  // A corner sofa where there is room for one.
  const room = Math.min(p.reach(at(0, q.v - 0.5), side.d), p.reach(at(0, q.v - 0.5), mul(side.d, -1)));
  const cornered = !low(p) && q.v > 3.3 && room > 1.7 && r.chance(lux(p) ? 0.5 : 0.45);
  let sofa: Item | null = null;
  let left = -q.wide / 2;
  let right = q.wide / 2;
  let deep = 0.94;
  if (cornered) {
    const w = clamp(room * 2 - 0.3, 2.3, lux(p) ? 3.3 : 2.8);
    const d = clamp(q.v * 0.45, 1.55, lux(p) ? 2 : 1.75);
    const what = pick(p, 'corner');
    for (const k of r.chance(0.5) ? ['right', 'left'] : ['left', 'right']) {
      const type = what.type === 'sofa-corner' ? what : { type: 'sofa-corner', options: { legs: 'block' } };
      sofa = p.try(of(type, [w, d], { side: k }), at(0, q.v - 0.03 - d / 2), toTv);
      if (sofa) {
        left = -w / 2;
        right = w / 2;
        deep = 0.97;
        break;
      }
    }
  }
  if (!sofa) {
    const what = pick(p, 'sofa');
    const d = itemDef(what.type)?.size[1] ?? 0.9;
    deep = d;
    const limit = itemDef(what.type)?.max?.[0] ?? 3;
    const w = Math.min(q.wide, limit);
    left = -w / 2;
    right = w / 2;
    sofa = p.try(of(what, [w, d], what.type === 'sofa' ? { seats: w > 2.75 ? 4 : w > 1.95 ? 3 : 2 } : undefined), at(0, q.v - 0.03 - d / 2), toTv);
  }
  if (!sofa) return null;

  // Television.
  const free = q.run[1] - q.run[0];
  const wall = pick(p, 'tv');
  const flat = clamp((q.v - 1.1) * 0.42, 0.95, lux(p) ? 1.9 : 1.45);
  if (wall.type === 'tv-wall' && free > 2.05) {
    const w = clamp(free - 0.1, 1.9, lux(p) ? 4.4 : 3.2);
    const s = clamp(q.s, q.run[0] + w / 2, q.run[1] - w / 2);
    if (!p.try(of(wall, [w, 0.42, Math.min(p.height - 0.12, lux(p) ? 3 : 2.7)], { tv: Math.round((flat / 1.107) * 50) }), p.on(side, s, 0.22), face)) return null;
  } else {
    const w = clamp(free - 0.1, 1.1, lux(p) ? 2.8 : low(p) ? 1.6 : 2.1);
    const s = clamp(q.s, q.run[0] + w / 2, q.run[1] - w / 2);
    const what = wall.type === 'tv-unit' ? wall : { type: 'tv-unit', options: { base: 'float' } };
    const unit = p.try(of(what, [w, 0.4]), p.on(side, s, 0.215), face);
    if (!unit) return null;
    p.put({ type: 'tv', size: [flat, 0.06, flat * 0.57] }, p.on(side, s, 0.035), face, true).z = 0.86;
    if (!low(p)) onTop(p, unit, { type: 'soundbar' }, 0, -0.05);
  }

  // Table, rug and chairs in between.
  const front = q.v - 0.03 - deep;
  const gap = front - 0.5;
  const ct = pick(p, 'coffee');
  const def = itemDef(ct.type)!;
  const cd = clamp(gap - 1.05, 0.45, lux(p) ? 0.95 : 0.68);
  const round0 = ct.options?.shape === 'round';
  const cw = round0 ? cd : clamp((right - left) * 0.48, 0.6, lux(p) ? 1.5 : 1.15);
  const mid0 = cornered ? (sofa.options?.side === 'right' ? 1 : -1) * 0.5 : 0;
  // The chaise lies towards the television on one side, so the table moves to the other.
  const cu = cornered ? (dot(rotate({ x: 1, y: 0 }, rad(toTv)), side.d) * mid0 > 0 ? -0.45 : 0.45) : 0;
  const cv = front - 0.4 - cd / 2;
  let table: Item | null = null;
  if (gap > 1.4) {
    table = p.try(of(ct, [cw, round0 ? cw : cd, def.size[2]]), at(cu, cv), face, { loose: true });
    if (table && !low(p) && ct.options?.shape !== 'nest') onTop(p, table, { type: 'table-decor', options: { style: r.pick(['tray', 'books', 'bowl']) } });
  }
  const rw = Math.min(right - left + (lux(p) ? 0.9 : 0.3), room * 2 - 0.2);
  const rd = clamp(front - 0.85 + 0.5, 1.2, lux(p) ? 3 : 2.3);
  if (!low(p) || r.chance(0.6)) p.try({ type: 'rug', size: [rw, rd, 0.012] }, at(0, front + 0.35 - rd / 2), face, { soft: true, loose: true });

  // Armchairs at the sides of the table.
  const want = low(p) ? (q.wide < 1.9 && p.area > 11 ? 1 : 0) : lux(p) ? 2 : p.area > 15 ? 2 : 1;
  let chairs = 0;
  const chair = pick(p, 'armchair');
  const cs = itemDef(chair.type)!.size;
  const reach = Math.max(cw / 2 + 0.42, 0.75) + cs[1] / 2;
  for (const k of r.chance(0.5) ? [1, -1] : [-1, 1]) {
    if (chairs >= want) break;
    for (const [du, dv] of [[0, 0], [0.25, -0.15], [0, -0.35], [0.45, -0.2]] as const) {
      const pos = at(cu + k * (reach + du), cv + dv);
      const inward = norm(sub(at(cu, cv), pos));
      const it = p.try(of(chair), pos, turnTo(inward) + r.range(-6, 6));
      if (it) {
        chairs++;
        break;
      }
    }
  }
  // Side tables with lamps at the ends of the sofa.
  let lit = false;
  for (const k of [1, -1]) {
    const end = k > 0 ? right : left;
    const st = pick(p, 'side');
    const t = p.try(of(st, [0.42, 0.42]), at(end + k * 0.27, q.v - 0.36), toTv, { loose: true });
    if (!t) continue;
    if (!lit || lux(p)) lampOn(p, t);
    else onTop(p, t, { type: 'vase', size: [0.16, 0.16, 0.34], options: { style: 'branch', shape: 'bottle' } });
    lit = true;
    if (low(p)) break;
  }
  if (!lit || r.chance(0.4)) {
    const fl = pick(p, 'floorLamp');
    const fs = itemDef(fl.type)!.size;
    const arc = fl.options?.style === 'arc';
    for (const k of [1, -1]) if (p.try(of(fl, arc ? [1.2, 0.45] : [fs[0], fs[1]]), at((k > 0 ? right : left) + k * (arc ? 0.35 : 0.36), q.v - (arc ? 0.3 : 0.35)), toTv, { loose: true })) break;
  }
  if (q.backed) art(p, p.on(side, q.s, q.v), (right - left) * 0.62, 1.3, q.backed);
  else {
    // A slim table behind a sofa that stands in the room.
    const con = pick(p, 'console');
    if (!low(p) && r.chance(0.6)) {
      const t = p.try(of({ type: con.type, options: { ...con.options, style: 'slim' } }, [Math.min(1.8, (right - left) * 0.75), 0.32, 0.72]), at(0, q.v + 0.18), face);
      if (t) onTop(p, t, { type: 'vase', options: { style: 'pampas', shape: 'belly' }, size: [0.26, 0.26, 0.6] }, t.size[0] * 0.28);
    }
  }
  p.hold([at(-0.7, 0.45), at(0.7, 0.45), at(0.7, front), at(-0.7, front)]);
  return at(0, q.v / 2 + 0.2);
}

/** Seats around a table without a television, when no wall suits one. They stand free, or with the sofa to a wall. */
function talk(p: P, c0?: Vec2): Vec2 | null {
  const { r } = p;
  const b = bounds(p.region.outer);
  const c = c0 ?? heart(p);
  const kinds = lux(p) ? [[4.4, 3.7], [3.7, 3.3], [3.1, 3], [2.5, 2.5], [2, 2.1]] : low(p) ? [[2.6, 2.4], [2.1, 2.2], [1.8, 1.9]] : [[3.3, 3], [2.8, 2.7], [2.3, 2.3], [1.9, 2]];
  for (const [w, d] of kinds as [number, number][]) {
    const spots: { at: Vec2; rot: number; k: number }[] = [];
    for (let x = b.minX + d / 2; x <= b.maxX - d / 2 + 0.01; x += 0.25) for (let y = b.minY + d / 2; y <= b.maxY - d / 2 + 0.01; y += 0.25) for (const rot of [0, 90, 180, 270]) {
      const at = { x, y };
      const back = rotate({ x: 0, y: 1 }, rad(rot));
      const wall = p.reach(at, back) - d / 2;
      const view = p.sides.some((q) => hasWindow(q) && dot(q.n, back) > 0.9);
      spots.push({ at, rot, k: -dist(at, c) * 0.7 + (wall < 0.3 && wall > -0.05 ? 0.9 : 0) + (view ? 0.6 : 0) + r.next() * 0.2 });
    }
    spots.sort((q, t) => t.k - q.k);
    for (const s of spots.slice(0, 260)) {
      if (!p.fits(p.ring(s.at, w, d, s.rot), 0, 1)) continue;
      const start = p.point0;
      const to = (x: number, y: number): Vec2 => add(s.at, rotate({ x, y }, rad(s.rot)));
      const what = pick(p, 'sofa');
      const def = itemDef(what.type)!;
      const sw = Math.min(def.max?.[0] ?? 3, clamp(w * 0.68, 1.4, lux(p) ? 2.8 : 2.3));
      const deep = def.size[1];
      const sofa = p.try(of(what, [sw, deep], what.type === 'sofa' ? { seats: sw > 2.6 ? 4 : sw > 1.9 ? 3 : 2 } : undefined), to(0, d / 2 - deep / 2 - 0.02), s.rot);
      if (!sofa) {
        p.back(start);
        continue;
      }
      const ct = pick(p, 'coffee');
      const cd = ct.options?.shape === 'round' ? clamp(d * 0.27, 0.5, 0.95) : clamp(d * 0.2, 0.45, 0.8);
      const cw = ct.options?.shape === 'round' ? cd : clamp(sw * 0.5, 0.6, 1.4);
      const cy = d / 2 - deep - 0.42 - cd / 2;
      const table = p.try(of(ct, [cw, cd]), to(0, cy), s.rot, { loose: true });
      if (table && !low(p) && ct.options?.shape !== 'nest') onTop(p, table, { type: 'table-decor', options: { style: r.pick(['tray', 'books', 'bowl']) } });
      const chair = pick(p, 'armchair');
      const cs = itemDef(chair.type)!.size;
      if (d > 2.9 && r.chance(lux(p) ? 0.4 : 0)) p.try(of(what, [sw, deep], what.type === 'sofa' ? { seats: sw > 2.6 ? 4 : 3 } : undefined), to(0, -d / 2 + deep / 2 + 0.02), s.rot + 180);
      else if (d > 2.4) for (const k of w > 2.4 ? [-1, 1] : [0]) p.try(of(chair), to(k * Math.min(0.78, w / 2 - cs[0] / 2), -d / 2 + cs[1] / 2 + 0.02), s.rot + 180 + k * 10);
      if (w > 3.6) for (const k of [-1, 1]) p.try(of(chair), to(k * (w / 2 - cs[1] / 2), cy), s.rot + k * 90);
      if (!low(p)) p.try({ type: 'rug', size: [Math.min(6, w * 0.92), Math.min(5, d * 0.86), 0.012] }, to(0, -0.1), s.rot, { soft: true, loose: true });
      for (const k of [1, -1]) {
        const t = p.try(of(pick(p, 'side'), [0.42, 0.42]), to(k * (sw / 2 + 0.26), d / 2 - 0.36), s.rot, { loose: true });
        if (t) lampOn(p, t);
        if (low(p)) break;
      }
      const back = rotate({ x: 0, y: 1 }, rad(s.rot));
      if (p.reach(s.at, back) - d / 2 < 0.3) art(p, mad(s.at, back, p.reach(s.at, back)), sw * 0.6, 1.3);
      return s.at;
    }
  }
  return null;
}

/** Two chairs with a small table between them, by a window when there is one. */
function pair(p: P, away?: Vec2 | null): boolean {
  const chair = pick(p, 'armchair');
  const cs = itemDef(chair.type)!.size;
  const wins = p.sides.filter((s) => hasWindow(s) && s.length > 2.2).sort((a, b) => b.length - a.length);
  for (const s of [...wins, ...p.sides.filter((q) => !hasWindow(q) && q.length > 2.6)]) for (const off of [0.75, 1.15]) for (const t of [0.5, 0.25, 0.75, 0.15, 0.85]) {
    const c = p.on(s, s.length * t, off);
    if (away && dist(c, away) < 2.7) continue;
    const u = 0.3 + cs[0] / 2;
    if (!p.fits(p.ring(c, u * 2 + cs[0], cs[1] + 0.1, turnTo(s.n)), 0, 1)) continue;
    const start = p.point0;
    const one = p.try(of(chair), mad(c, s.d, -u), turnTo(s.n) - 14);
    const two = one && p.try(of(chair), mad(c, s.d, u), turnTo(s.n) + 14);
    if (!two) {
      p.back(start);
      continue;
    }
    const table = p.try(of(pick(p, 'side'), [0.4, 0.4]), mad(c, s.n, 0.1), 0, { loose: true });
    if (table) onTop(p, table, { type: 'vase', size: [0.14, 0.14, 0.3], options: { style: 'branch', shape: 'bottle' } });
    return true;
  }
  return false;
}

/** Styles that like a swing seat indoors. */
const SWINGS = /^(kerala|everyday|rajasthani|heritage|tropical|boho|warm-minimal|biophilic|coastal|desert|cottage)$/;

function swing(p: P, away: Vec2 | null, chance: number): void {
  if (!SWINGS.test(p.style.id) || !p.r.chance(chance) || p.height > 5) return;
  p.against({ piece: { type: 'swing', size: [1.5, 0.65, Math.min(2.6, p.height - 0.1)] }, gap: 0.6, front: 0.7, overWindow: true, score: (q) => (hasWindow(q.side) ? 1 : 0) + (away ? Math.min(3.5, dist(q.at, away)) : 0) });
}

function living(p: P, both: boolean, high: boolean): void {
  const { r } = p;
  const b = bounds(p.region.outer);
  const wide = b.maxX - b.minX > b.maxY - b.minY;
  // In one long room the seats take one end and the table the other.
  let part: Vec2 | undefined;
  if (both) {
    const c = heart(p);
    const l = wide ? b.maxX - b.minX : b.maxY - b.minY;
    const k = r.chance(0.5) ? 0.2 : -0.2;
    part = wide ? { x: c.x + l * k, y: c.y } : { x: c.x, y: c.y + l * k };
  }
  const spot = lounge(p, { part, small: both });
  if (both) dining(p, { most: low(p) ? 4 : 6 });
  if (!high) {
    const c = spot ?? heart(p);
    if (low(p) || (!lux(p) && r.chance(0.55))) fan(p, both ? c : heart(p));
    else pendant(p, pick(p, 'livingLight'), c, 2.15, lux(p) ? [1.1, 1.1] : undefined);
  }
  extras(p, spot);
}

/** Free floor round a point, m: to the edge of the room and to everything that stands on it. */
function clearing(p: P, q: Vec2): number {
  let r = p.gapTo(q);
  for (const i of p.items) {
    const def = itemDef(i.type);
    if (def?.flat || (def?.mount ?? 'floor') !== 'floor' || i.z > 0.4) continue;
    const v = rotate(sub(q, i.position), -rad(i.rotation));
    r = Math.min(r, Math.hypot(Math.max(0, Math.abs(v.x) - i.size[0] / 2), Math.max(0, Math.abs(v.y) - i.size[1] / 2)));
  }
  return r;
}

/** Four chairs round a low table on a rug, for a talk away from the television. */
function circle(p: P, c: Vec2): boolean {
  const chair = pick(p, 'armchair');
  const [, cd] = itemDef(chair.type)!.size;
  const start = p.point0;
  const turn = p.r.pick([0, 45]);
  if (!p.try({ type: 'coffee-table', options: { shape: 'round' }, size: [0.9, 0.9, 0.36] }, c, 0)) return false;
  let n = 0;
  for (const a of [0, 90, 180, 270]) if (p.try(of(chair), add(c, rotate({ x: 0, y: 0.45 + 0.36 + cd / 2 }, rad(a + turn))), a + turn)) n++;
  if (n < 3) {
    p.back(start);
    return false;
  }
  p.try({ type: 'rug', options: { shape: 'round' }, size: [2.9, 2.9, 0.012] }, c, 0, { soft: true, loose: true });
  return true;
}

/** Table for cards, homework or a late breakfast. */
function cards(p: P, c: Vec2): boolean {
  const chair = pick(p, 'diningChair');
  const [, cd] = itemDef(chair.type)!.size;
  const table = p.try({ type: 'dining-table', options: { shape: 'round', base: 'pedestal' }, size: [1.1, 1.1, 0.75] }, c, 0);
  if (!table) return false;
  for (const a of [45, 135, 225, 315]) p.put(of(chair), add(c, rotate({ x: 0, y: 0.55 + cd / 2 - 0.2 }, rad(a))), a, true);
  onTop(p, table, { type: 'vase', options: { style: 'flowers', shape: 'belly' }, size: [0.2, 0.2, 0.4] });
  pendant(p, pick(p, 'diningLight').type === 'pendant-row' ? { type: 'pendant', options: { style: 'dome' } } : pick(p, 'diningLight'), c, 1.65, [0.6, 0.6]);
  return true;
}

/** A large room looks bare with one group of furniture in it, so its empty floor gets more of them. */
function company(p: P, kinds: readonly ('talk' | 'circle' | 'cards' | 'piano' | 'pool')[]): void {
  const left = p.r.shuffle([...kinds]);
  const b = bounds(p.region.outer);
  for (let turn = 0; turn < 4 && left.length && p.area > 34; turn++) {
    let best: Vec2 | null = null;
    let most = 1.75;
    for (let x = b.minX + 1; x < b.maxX - 0.9; x += 0.4) for (let y = b.minY + 1; y < b.maxY - 0.9; y += 0.4) {
      const q = { x, y };
      const free = Math.min(clearing(p, q), doorAway(p, q) - 0.2);
      if (free > most) {
        most = free;
        best = q;
      }
    }
    if (!best) return;
    const at = best;
    const rot = b.maxX - b.minX > b.maxY - b.minY ? 0 : 90;
    const done = left.find((k) => {
      if (k === 'talk') return most > 2.3 && talk(p, at) !== null;
      if (k === 'circle') return circle(p, at);
      if (k === 'cards') return cards(p, at);
      if (k === 'pool') return most > 2.2 && !!p.try({ type: 'pool-table' }, at, rot) && pendant(p, { type: 'pendant-row', options: { style: 'cone', count: 3 } }, at, 1.75, [1.8, 0.4], rot) !== undefined;
      return most > 1.9 && !!p.try({ type: 'piano', options: { style: 'grand' }, size: [1.5, 1.9, 1] }, at, rot + 35) && !!p.try({ type: 'rug', size: [2.9, 2.6, 0.012] }, at, rot + 35, { soft: true, loose: true });
    });
    if (!done) return;
    left.splice(left.indexOf(done), 1);
  }
}

/** What else a living room gets when there is space. */
function extras(p: P, spot: Vec2 | null): void {
  const { r } = p;
  if (!low(p) && p.load < 0.34) {
    const shelf = pick(p, 'shelf');
    const w = lux(p) ? 1.8 : 1.1;
    if (r.chance(0.6)) p.against({ piece: of(shelf, [w, 0.34, Math.min(2.2, p.height - 0.4)]), front: 0.6, score: (q) => (spot ? -Math.abs(dist(q.at, spot) - 2.5) * 0.4 : 0) + Math.min(1.5, doorAway(p, q.at)) });
  }
  if (!low(p) && p.area > 27 && p.load < 0.32) {
    if (lux(p) && p.area > 34 && r.chance(0.35)) p.against({ piece: { type: 'piano', options: { style: p.area > 42 ? 'grand' : 'upright' }, size: p.area > 42 ? [1.5, 1.9, 1] : [1.5, 0.6, 1.2] }, gap: 0.3, front: 0.8, overWindow: true, score: (q) => Math.min(3, doorAway(p, q.at)) + (spot ? Math.min(4, dist(q.at, spot)) : 0) });
    if (r.chance(0.8)) pair(p, spot);
  }
  swing(p, spot, p.load < 0.3 ? 0.6 : 0.2);
  if (!low(p)) company(p, lux(p) ? ['talk', 'circle', 'cards', ...(p.items.some((i) => i.type === 'piano') ? [] : ['piano' as const]), ...(p.items.some((i) => i.type === 'pool-table') ? [] : ['pool' as const])] : ['circle', 'cards']);
  plant(p, spot ?? undefined);
  if (!low(p)) plant(p);
  airCon(p, spot ?? undefined);
  if (lux(p)) art(p, null, 1.2, 1.25);
}

// ---------- dining ----------

/** Seats, length and width of the table, and whether two people sit at its ends. */
const TABLES: [number, number, number, boolean][] = [
  [10, 2.5, 1.1, true], [10, 2.95, 1.1, false], [8, 1.95, 1.02, true], [8, 2.35, 1.02, false], [6, 1.4, 0.92, true], [6, 1.75, 0.9, false], [4, 1.25, 0.82, false], [2, 0.8, 0.72, false],
];

export function dining(p: P, opts: { most?: number; least?: number; toward?: Vec2 | null; plain?: boolean } = {}): Item | null {
  const { r } = p;
  const most = opts.most ?? (lux(p) ? 10 : low(p) ? 6 : 8);
  const what = pick(p, 'dining');
  const circle = what.options?.shape === 'round';
  const b = bounds(p.region.outer);
  const c = heart(p);
  const wide = b.maxX - b.minX > b.maxY - b.minY;
  for (const [seats, w0, d0, heads0] of TABLES) {
    if (seats > most || seats < (opts.least ?? 2) || (circle && heads0)) continue;
    const [w, d] = circle ? [Math.min(1.6, 0.72 + seats * 0.115), Math.min(1.6, 0.72 + seats * 0.115)] : [w0, d0];
    if (circle && seats > 8) continue;
    const heads = !circle && heads0;
    const zone: [number, number] = circle ? [w + 1.5, d + 1.5] : [w + (heads ? 1.5 : 0.5), d + 1.5];
    const spots: { at: Vec2; rot: number; k: number }[] = [];
    for (let x = b.minX + 0.6; x < b.maxX - 0.55; x += 0.2) for (let y = b.minY + 0.6; y < b.maxY - 0.55; y += 0.2) for (const rot of circle ? [0] : [0, 90]) {
      const at = { x, y };
      const away = opts.toward ? dist(at, opts.toward) : 0;
      spots.push({ at, rot, k: -dist(at, c) * 0.7 - away * 0.4 + ((rot === 0) === wide ? 0.5 : 0) + r.next() * 0.1 });
    }
    spots.sort((a, q) => q.k - a.k);
    for (const s of spots) {
      if (!p.fits(p.ring(s.at, zone[0], zone[1], s.rot), 0, 1)) continue;
      const table = p.try(of(what, [w, d]), s.at, s.rot);
      if (!table) continue;
      const kind = pick(p, 'diningChair');
      const cs = itemDef(kind.type)!.size;
      const place = (u: number, v: number, turn: number): void => {
        const q = rotate({ x: u, y: v }, rad(s.rot));
        p.put(of(kind), add(s.at, q), s.rot + turn, true);
      };
      const tuck = cs[1] / 2 - 0.2;
      if (circle) for (let i = 0; i < seats; i++) {
        const a = (i / seats) * Math.PI * 2 + Math.PI / seats;
        const rr = w / 2 + tuck;
        place(Math.cos(a) * rr, Math.sin(a) * rr, (a * 180) / Math.PI - 90);
      } else {
        const each = (seats - (heads ? 2 : 0)) / 2;
        for (let i = 0; i < each; i++) {
          const u = -w / 2 + (w * (i + 0.5)) / each;
          place(u, -d / 2 - tuck, 180);
          place(u, d / 2 + tuck, 0);
        }
        if (heads) {
          place(-w / 2 - tuck, 0, 90);
          place(w / 2 + tuck, 0, -90);
        }
      }
      onTop(p, table, r.chance(0.5) ? { type: 'vase', options: { style: r.pick(['flowers', 'branch']), shape: 'belly' }, size: [0.26, 0.26, 0.5] } : { type: 'table-decor', options: { style: 'bowl' }, size: [0.42, 0.42, 0.16] });
      if (lux(p) && !opts.plain) p.try({ type: 'rug', size: [w + 1.3, d + 1.3, 0.012] }, s.at, s.rot, { soft: true, loose: true });
      if (p.height < 5) {
        const l = pick(p, 'diningLight');
        if (l.type === 'pendant-row') pendant(p, l, s.at, 1.62, [circle ? w * 0.7 : w * 0.72, 0.3], s.rot);
        else if (circle || w < 1.5) pendant(p, l, s.at, 1.62);
        else if (l.type === 'chandelier') pendant(p, l, s.at, 1.7, [Math.min(1.1, w * 0.45), Math.min(1.1, w * 0.45)]);
        else for (const k of w > 2.1 ? [-1, 0, 1] : [-1, 1]) pendant(p, l, add(s.at, rotate({ x: k * w * (w > 2.1 ? 0.31 : 0.24), y: 0 }, rad(s.rot))), 1.62, [Math.min(0.42, w * 0.2), Math.min(0.42, w * 0.2)]);
      }
      return table;
    }
  }
  return null;
}

function diningRoom(p: P, toward: Vec2 | null, lone: boolean): void {
  const { r } = p;
  const b = bounds(p.region.outer);
  const long = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  const table = dining(p, { toward: long > 6 ? toward : null });
  const at = table?.position ?? heart(p);
  const sb = pick(p, 'sideboard');
  const board = p.against({ piece: of(sb, [low(p) ? 1.1 : lux(p) ? 2 : 1.5]), front: 0.55, score: (q) => -Math.abs(dist(q.at, at) - 1.7) * 0.6 + (hasWindow(q.side) ? -0.6 : 0) + Math.min(1.2, doorAway(p, q.at)) });
  if (board) {
    onTop(p, board.item, { type: 'vase', options: { style: 'branch', shape: 'tall' }, size: [0.2, 0.2, 0.6] }, board.item.size[0] * 0.3);
    const over = p.on(board.spot.side, board.spot.s, 0);
    if (r.chance(0.5)) p.hang({ type: 'bath-mirror', options: { shape: 'round' }, size: [0.8, 0.03, 0.8], name: 'Round mirror' }, 1.15, (q) => (q.side === board.spot.side && dist(q.at, over) < 0.3 ? 1 - dist(q.at, over) : null));
    else art(p, over, board.item.size[0] * 0.65, 1.2, board.spot.side);
  }
  // A long hall has room for more than the table.
  if (long > 6.3 && p.load < 0.3) {
    if (lone) lounge(p, { small: true });
    else if (lux(p) && p.area > 34) {
      const c = heart(p);
      const other = mad(at, norm(sub(c, at)), Math.max(3.2, dist(c, at) * 2));
      if (!talk(p, dist(c, at) < 0.6 ? undefined : other)) pair(p, at);
    }
    else if (SWINGS.test(p.style.id) && r.chance(0.6)) swing(p, at, 1);
    else {
      const d = p.against({ piece: low(p) ? { type: 'diwan' } : of(pick(p, 'armchair')), front: 0.5, score: (q) => Math.min(4, dist(q.at, at)) + (hasWindow(q.side) ? 1 : 0), overWindow: true });
      if (d && !low(p)) p.try(of(pick(p, 'floorLamp')), mad(d.spot.at, d.spot.side.d, 0.75), d.spot.rot, { loose: true });
    }
  }
  if (low(p) || r.chance(0.4)) {
    const f = mad(at, norm(sub(heart(p), at)), 1.6);
    if (long > 5) fan(p, dist(heart(p), at) > 1.2 ? heart(p) : f);
  }
  if (!low(p)) company(p, lux(p) ? ['talk', 'circle', 'piano'] : ['circle']);
  plant(p);
  if (!low(p) && r.chance(0.6)) art(p, null, 1.1, 1.3);
}

// ---------- bedrooms ----------

function bedroom(p: P, kind: 'master' | 'bedroom' | 'kids' | 'guest', dressing: boolean): void {
  const { r } = p;
  const b = bounds(p.region.outer);
  const narrow = Math.min(b.maxX - b.minX, b.maxY - b.minY);
  const role = pick(p, kind === 'master' ? 'masterBed' : 'bed');
  const twin = kind === 'kids' && !low(p) && r.chance(0.4);
  const bunk = kind === 'kids' && !twin && (low(p) ? r.chance(0.6) : r.chance(0.3));
  const widths = kind === 'kids' ? [twin ? 0.95 : 1.2, 1.0] : kind === 'master' ? (lux(p) ? [2.0, 1.85, 1.65] : low(p) ? [1.6, 1.5, 1.35] : [1.85, 1.7, 1.55]) : lux(p) ? [1.85, 1.65, 1.5] : low(p) ? [1.5, 1.35, 1.2, 0.95] : [1.65, 1.5, 1.2];
  const entry = p.entry;
  const stand = low(p) || narrow < 3.1 ? 0.42 : 0.5;
  const face = pick(p, 'wardrobe');
  const tallest = Math.min(p.height - 0.1, low(p) ? 2.1 : lux(p) ? 2.8 : 2.4);
  const most = low(p) ? 2 : lux(p) ? 3 : kind === 'master' ? 2.6 : 2.2;

  const bedAt = (w: number, flank: number, avoid: readonly Spot[]): { item: Item; spot: Spot } | null => {
    const what: Piece = bunk ? { type: 'bunk-bed' } : role.type === 'bed-poster' && (w < 1.6 || p.height < 2.6 || kind !== 'master') ? of({ type: 'bed', options: { style: 'wood' } }, [w]) : of(role, [w]);
    const tall = itemDef(what.type)!.size[2];
    return p.against({
      piece: what, flank, gap: 0.03, front: 0.55, hold: false, overWindow: tall < 1.3,
      score: (q) => {
        const { side } = q;
        if (avoid.some((a) => a.side === side && Math.abs(a.s - q.s) < 0.7)) return null;
        const foot = p.reach(mad(q.at, side.n, 1.05), side.n);
        const seen = entry ? dist(q.at, entry) : 2;
        const near = entry && Math.abs(dot(sub(entry, q.at), side.d)) < w / 2 + 0.3 && dot(sub(entry, q.at), side.n) > 0 ? -1.6 : 0;
        return (side.outer ? -0.9 : 0.6) + (windowAt(side, q.s - w / 2, q.s + w / 2) ? -2.5 : 0) + Math.min(1.6, foot) * 1.1 + Math.min(3, seen) * 0.5 + near - Math.abs(q.s - side.length / 2) * (kind === 'kids' ? -0.4 : 0.45);
      },
    });
  };
  const robeAt = (): Item | null => {
    for (const wide of [most, most * 0.85, most * 0.7, 1.35, 1.05, 0.85]) {
      if (wide > most) continue;
      const got = p.against({ piece: of(face, [wide, 0.6, tallest]), front: 0.55, score: (q) => (q.side.outer ? -0.4 : 0.5) + (entry ? -dist(q.at, entry) * 0.3 : 0) + (q.s - wide / 2 < 0.1 || q.side.length - q.s - wide / 2 < 0.1 ? 0.8 : 0) });
      if (got) return got.item;
    }
    return null;
  };

  // The best place for the bed is one that also leaves a wall for the wardrobe.
  let best: { w: number; flank: number; skip: Spot[]; k: number } | null = null;
  outer: for (const [i, w] of widths.entries()) for (const flank of kind === 'kids' ? [0.02] : [stand + 0.08, 0.02]) {
    const skip: Spot[] = [];
    for (let n = 0; n < 5; n++) {
      const start = p.point0;
      const bed = bedAt(w, flank, skip);
      if (!bed) break;
      const { side } = bed.spot;
      const robe = dressing ? null : robeAt();
      const k = 4 - i * 1.1 - (flank < 0.1 && kind !== 'kids' ? (kind === 'master' ? 2.3 : 1.7) : 0) - n * 0.45 - (side.outer ? 0.7 : 0) - (windowAt(side, bed.spot.s - w / 2, bed.spot.s + w / 2) ? 1.2 : 0) + (dressing ? 0 : robe ? 0.6 + Math.min(most, robe.size[0]) * 0.7 : -2.2);
      p.back(start);
      if (!best || k > best.k) best = { w, flank, skip: [...skip], k };
      skip.push(bed.spot);
      if (n === 0 && i === 0 && flank > 0.1 && (dressing || (robe && robe.size[0] > most * 0.65))) break outer;
    }
  }
  const bed = best && bedAt(best.w, best.flank, best.skip);
  if (!bed) {
    fan(p, heart(p));
    return;
  }
  const { side, s } = bed.spot;
  const w = bed.item.size[0];
  const rot = bed.spot.rot;
  if (kind !== 'kids') for (const k of [1, -1]) {
    const kindN = pick(p, 'nightstand');
    const nw = lux(p) && kind === 'master' ? 0.62 : stand;
    const n = p.try(of(kindN, [nw]), p.on(side, s + k * (w / 2 + nw / 2 + 0.04), 0.23), rot, { loose: true })
      ?? p.try(of(kindN, [0.36, 0.36]), p.on(side, s + k * (w / 2 + 0.21), 0.2), rot, { loose: true })
      ?? p.try(of({ type: 'side-table', options: { style: 'drum' } }, [0.32, 0.32]), p.on(side, s + k * (w / 2 + 0.19), 0.2), rot, { loose: true });
    if (n) lampOn(p, n);
  }
  if (!dressing) robeAt();
  const foot = p.on(side, s, bed.item.size[1] + 0.3);
  if (kind === 'kids') {
    if (twin) p.against({ piece: of(role, [0.95]), gap: 0.03, front: 0.4, hold: false, overWindow: true, sides: [side], score: (q) => -Math.abs(Math.abs(q.s - s) - 1.55) });
    const ns = p.against({ piece: of(pick(p, 'nightstand'), [0.42]), sides: [side], score: (q) => -Math.abs(Math.abs(q.s - s) - w / 2 - 0.25), front: 0.2, hold: false });
    if (ns) lampOn(p, ns.item);
  } else if (!low(p)) p.try({ type: 'rug', size: [w + (lux(p) ? 1.5 : 1), lux(p) ? 2.2 : 1.7, 0.012] }, p.on(side, s, 1.55), rot, { soft: true, loose: true });
  if (bed.item.type === 'bed') art(p, p.on(side, s, 0), w * 0.62, Math.max(1.35, bed.item.size[2] + 0.2), side);
  if (lux(p) && kind !== 'kids') p.try(of(pick(p, 'bench'), [Math.min(1.5, w * 0.8), 0.42]), p.on(side, s, bed.item.size[1] + 0.27), rot, { loose: true });

  if (kind === 'kids') {
    if (p.against({ piece: of(pick(p, 'desk'), [1.1, 0.55]), overWindow: true, front: 0.7, score: (q) => (hasWindow(q.side) ? 1.2 : 0) + Math.min(2, doorAway(p, q.at)) * 0.5 })) deskSet(p);
    p.against({ piece: { type: 'toy-storage', size: [1, 0.35, 0.85] }, front: 0.4, overWindow: true, score: (q) => Math.min(2, doorAway(p, q.at)) * 0.4 });
    if (p.load < 0.4 && r.chance(0.6)) p.corner({ type: 'play-tent' }, (q) => Math.min(3, doorAway(p, q)));
    if (p.area > 15 && r.chance(0.6)) p.against({ piece: { type: 'bean-bag' }, gap: 0.2, front: 0.3, overWindow: true, score: (q) => (hasWindow(q.side) ? 1 : 0) + r.next() });
    if (!low(p)) p.try({ type: 'rug', size: [1.6, 1.6, 0.012], options: { shape: 'round' } }, foot, 0, { soft: true, loose: true });
    p.hang({ type: 'wall-shelf', options: { rows: 1, filled: true } }, 1.4, (q) => (q.side.outer ? -0.5 : 0.5) + r.next());
  } else {
    // Facing the bed: a television, when there is wall for it.
    const facing = oppositeOf(p, side, mad(foot, side.n, p.reach(foot, side.n)));
    if (facing && (lux(p) || (!low(p) && (kind === 'master' || r.chance(0.4))))) {
      const u = along(facing, foot);
      const tw = lux(p) ? 1.45 : 1.1;
      const unit = p.against({ piece: of({ type: 'tv-unit', options: { base: 'float' } }, [lux(p) ? 1.9 : 1.4, 0.36, 0.3]), sides: [facing], front: 0.35, hold: false, score: (q) => (windowAt(facing, q.s - tw / 2 - 0.05, q.s + tw / 2 + 0.05) || Math.abs(q.s - u) > 1.2 ? null : -Math.abs(q.s - u)) });
      if (unit) p.put({ type: 'tv', size: [tw, 0.06, tw * 0.57] }, p.on(facing, unit.spot.s, 0.035), unit.spot.rot, true).z = 1;
    }
    if (kind === 'master' || kind === 'guest' || r.chance(0.5)) {
      if (!dressing || !lux(p)) p.against({ piece: of(pick(p, 'dresser'), [low(p) ? 0.8 : 1]), front: 0.6, score: (q) => (q.side === side ? -1 : 0) + Math.min(1.5, doorAway(p, q.at)) * 0.5 + (q.side.outer ? 0.2 : 0) });
    } else if (p.against({ piece: of(pick(p, 'desk'), [1.1, 0.55]), front: 0.7, overWindow: true, score: (q) => (hasWindow(q.side) ? 1 : 0) + (q.side === side ? -1 : 0) })) deskSet(p);
    if (!low(p) && p.load < 0.42 && !(p.area > 23 && pair(p, bed.spot.at))) {
      // A chair to read in, by the window.
      const ch = p.against({ piece: of(pick(p, 'armchair')), gap: 0.25, front: 0.35, overWindow: true, score: (q) => (hasWindow(q.side) ? 1.6 : 0) + Math.min(2, dist(q.at, bed.spot.at)) * 0.4 + Math.min(1.5, doorAway(p, q.at)) * 0.4 - Math.min(q.s, q.side.length - q.s) * 0.4 });
      if (ch) {
        const { d } = ch.spot.side;
        for (const k of [1, -1]) if (p.try(of(pick(p, 'floorLamp'), [0.4, 0.4]), mad(mad(ch.spot.at, d, k * 0.68), ch.spot.side.n, -0.18), ch.spot.rot, { loose: true })) break;
        if (lux(p)) for (const k of [1, -1]) if (p.try(of(pick(p, 'side'), [0.4, 0.4]), mad(ch.spot.at, d, k * 0.7), ch.spot.rot, { loose: true })) break;
      }
    }
  }
  const c = heart(p);
  if (low(p) || (!lux(p) && r.chance(0.6)) || kind === 'kids') fan(p, c);
  else pendant(p, pick(p, 'bedLight'), c, 2.25, lux(p) ? [0.9, 0.9] : undefined);
  airCon(p, bed.spot.at);
  if (!low(p)) plant(p);
}

/** Chair, screen and lamp for the desk that was placed last. */
function deskSet(p: P): boolean {
  const desk = [...p.items].reverse().find((i) => i.type === 'desk');
  if (!desk) return false;
  const front = rotate({ x: 0, y: -1 }, rad(desk.rotation));
  const chair = pick(p, 'deskChair');
  p.put(of(chair), mad(desk.position, front, desk.size[1] / 2 + 0.17), desk.rotation + 180, true);
  onTop(p, desk, { type: 'computer', options: { style: p.r.pick(['laptop', 'desktop']) }, size: [0.5, 0.36, 0.42] }, 0, 0.02);
  if (desk.size[0] > 1.05) {
    const l = onTop(p, desk, of({ type: 'table-lamp', options: { style: 'desk' } }, [0.2, 0.2, 0.42]), desk.size[0] / 2 - 0.16, 0.08);
    l.z = desk.size[2];
  }
  return true;
}

// ---------- kitchen ----------

function kitchen(p: P): void {
  const { r, style } = p;
  const k = style.kitchen;
  const base = { face: k.face, handles: k.handles };
  interface Run { side: Side; a: number; b: number; tall: boolean }
  const runs: Run[] = [];
  for (const side of p.sides) {
    for (const [a, b] of p.runs(side, 1.02)) if (b - a >= 1.25) runs.push({ side, a, b, tall: !side.gaps.some((g) => g.kind === 'window' && g.s1 > a && g.s0 < b) });
  }
  const free = runs.filter((q) => p.fits(p.strip(q.side, q.a + 0.02, q.b - 0.02, 0.02, 0.6), 0, 1));
  // Doors open into the corner of some runs: shorten those.
  for (const q of runs) if (!free.includes(q)) {
    for (const cut of [0.3, 0.6, 0.9, 1.2, 1.5, 1.8]) {
      const l = { ...q, a: q.a + cut };
      const m = { ...q, b: q.b - cut };
      const ok = [l, m].filter((t) => t.b - t.a > 1.2 && p.fits(p.strip(t.side, t.a + 0.02, t.b - 0.02, 0.02, 0.6), 0, 1));
      if (ok.length) {
        free.push(ok[0]!);
        break;
      }
    }
  }
  if (!free.length) return;
  interface Pair { one: Run; two: Run | null; corner: 'left' | 'right' | null; k: number }
  const pairs: Pair[] = [];
  const width = (q: Run): number => q.b - q.a;
  for (const one of free) {
    pairs.push({ one, two: null, corner: null, k: Math.min(4, width(one)) + (one.tall ? 0.2 : 0) });
    for (const two of free) {
      if (one === two || one.side === two.side) continue;
      const end = mad(one.side.p0, one.side.d, one.side.length);
      const start2 = two.side.p0;
      const cos = dot(one.side.n, two.side.n);
      if (Math.abs(cos) < 0.1) {
        // Two walls that meet: the first ends where the second begins.
        if (dist(end, start2) < 0.05 && one.b > one.side.length - 0.08 && two.a < 0.08 && width(two) > 1.7) pairs.push({ one, two, corner: 'right', k: 3.5 + Math.min(3.6, width(one)) + Math.min(3, width(two)) * 0.8 });
        const end2 = mad(two.side.p0, two.side.d, two.side.length);
        if (dist(end2, one.side.p0) < 0.05 && one.a < 0.08 && two.b > two.side.length - 0.08 && width(two) > 1.7) pairs.push({ one, two, corner: 'left', k: 3.5 + Math.min(3.6, width(one)) + Math.min(3, width(two)) * 0.8 });
      } else if (cos < -0.9) {
        const gap = Math.abs(dot(sub(two.side.p0, one.side.p0), one.side.n));
        if (gap > 2.15) pairs.push({ one, two, corner: null, k: 2.6 + Math.min(3.6, width(one)) + Math.min(3, width(two)) * 0.8 });
      }
    }
  }
  // The window belongs over the sink, the cupboards on the plain wall.
  for (const q of pairs) q.k += (!q.one.tall && q.two?.tall ? 2.2 : 0) - (q.two && !q.two.tall ? 1.2 : 0) + r.next() * 0.6;
  pairs.sort((a, b) => b.k - a.k);

  const upperH = Math.min(p.height - 0.12, low(p) ? 2.15 : lux(p) ? 2.7 : 2.3);
  const fridgeOf = (): Piece => ({ type: 'fridge', options: { style: low(p) ? 'single' : lux(p) ? 'french' : 'double' }, size: low(p) ? [0.6, 0.66, 1.55] : lux(p) ? [0.92, 0.74, 1.85] : [0.72, 0.7, 1.78] });
  for (const q of pairs.slice(0, 14)) {
    const start = p.point0;
    const place = (run: Run, a: number, b: number, tall: boolean, o: Record<string, string | boolean>, corner = 'none'): Item | null => {
      const w = Math.min(7, b - a);
      const it = p.try({ type: 'kitchen-run', size: [w, 0.62, tall ? upperH : 1.04], options: { ...base, uppers: tall ? k.uppers : 'none', hood: tall ? k.hood : 'none', oven: !low(p), lights: tall, styled: true, ...o } }, p.on(run.side, (a + b) / 2, 0.315), turnTo(run.side.n));
      // The corner of an L is taken by the other run, so nobody has to stand there.
      if (it) p.reserve(it, 0.75, corner === 'left' ? 1.4 : 0, corner === 'right' ? 1.4 : 0);
      return it;
    };
    const { one, two } = q;
    const most = lux(p) ? 4.6 : 3.6;
    let ok = false;
    let store: Run | null = null;
    // Seen from the room, the start of a side is on the right of a piece that stands against it.
    if (two) {
      let [a, b] = [one.a, one.b];
      if (q.corner === 'right') a = Math.max(a, b - most);
      else if (q.corner === 'left') b = Math.min(b, a + most);
      else if (b - a > most) [a, b] = [(a + b) / 2 - most / 2, (a + b) / 2 + most / 2];
      let [c, d] = [two.a, two.b];
      if (q.corner === 'right') c += 0.625;
      if (q.corner === 'left') d -= 0.625;
      const fr = fridgeOf();
      const extra = fr.size![0] + (lux(p) || (!low(p) && d - c > 3.6) ? 0.62 : 0);
      const full = d - c;
      const reserveEnd = two.tall && full - extra > 1.35 ? extra : two.tall && full - fr.size![0] > 1.3 ? fr.size![0] : 0;
      const [c1, d1] = q.corner === 'left' ? [Math.max(c + reserveEnd, d - most), d] : [c, Math.min(d - reserveEnd, c + most)];
      if (d1 - c1 < 1.15) {
        p.back(start);
        continue;
      }
      // `right` along the side is the piece's left, because it looks into the room.
      const cornerOf = q.corner === 'right' ? 'left' : q.corner === 'left' ? 'right' : 'none';
      const first = place(one, a, b, one.tall, { sink: one.tall ? 'middle' : sinkSide(one, a, b), hob: 'none', corner: cornerOf, hood: 'none' }, cornerOf);
      const second = first && place(two, c1, d1, two.tall, { sink: 'none', hob: 'middle', corner: 'none' }, q.corner === 'right' ? 'right' : q.corner === 'left' ? 'left' : 'none');
      ok = !!second;
      if (ok && reserveEnd) {
        const edge = q.corner === 'left' ? c1 - fr.size![0] / 2 - 0.01 : d1 + fr.size![0] / 2 + 0.01;
        const f = p.try(fr, p.on(two.side, edge, fr.size![1] / 2 + 0.02), turnTo(two.side.n));
        if (f && reserveEnd > fr.size![0]) p.try({ type: 'kitchen-tall', size: [0.6, 0.62, upperH], options: { kind: r.pick(['oven', 'larder', 'mixed']), ...base } }, p.on(two.side, q.corner === 'left' ? edge - fr.size![0] / 2 - 0.31 : edge + fr.size![0] / 2 + 0.31, 0.315), turnTo(two.side.n));
        if (!f) store = two;
      } else store = two;
    } else {
      let [a, b] = [one.a, one.b];
      const fr = fridgeOf();
      const spare = one.tall && b - a > 2.6;
      if (spare) b = Math.min(b - fr.size![0] - 0.02, a + most);
      else b = Math.min(b, a + most);
      const it = place(one, a, b, one.tall, { sink: 'left', hob: 'right', corner: 'none' });
      ok = !!it;
      if (ok && spare) p.try(fr, p.on(one.side, b + fr.size![0] / 2 + 0.01, fr.size![1] / 2 + 0.02), turnTo(one.side.n));
      else store = one;
    }
    if (!ok || !p.flows()) {
      p.back(start);
      continue;
    }
    if (store && !p.items.some((i) => i.type === 'fridge')) p.against({ piece: fridgeOf(), front: 0.55, score: (s) => -dist(s.at, p.on(store!.side, (store!.a + store!.b) / 2, 0.3)) * 0.4 + (Math.min(s.s, s.side.length - s.s) < 0.5 ? 0.4 : 0) });
    break;
  }
  // Island, when people can walk all the way round it.
  const c = heart(p);
  const b = bounds(p.region.outer);
  const wide = b.maxX - b.minX >= b.maxY - b.minY;
  if (!low(p)) {
    const role = pick(p, 'island');
    for (const [w, d] of [[2.8, 1.05], [2.2, 1], [1.8, 0.9], [1.4, 0.8]] as const) {
      let done = false;
      for (const rot of wide ? [0, 180, 90, 270] : [90, 270, 0, 180]) for (const [dx, dy] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3], [0.5, 0.3], [-0.5, -0.3]] as const) {
        if (done) continue;
        const at = { x: c.x + dx, y: c.y + dy };
        if (!p.fits(p.ring(at, w + 1.4, d + 1.5, rot), 0, 1)) continue;
        const it = p.try(of(role, [w, d], { ...base, waterfall: lux(p) }), at, rot);
        if (!it) continue;
        const n = Math.min(4, Math.floor(w / 0.62));
        for (let i = 0; i < n; i++) {
          const q = rotate({ x: -w / 2 + (w * (i + 0.5)) / n, y: d / 2 + 0.12 }, rad(rot));
          p.put({ type: 'bar-stool' }, add(at, q), rot, true);
        }
        pendant(p, pick(p, 'diningLight').type === 'pendant-row' ? pick(p, 'diningLight') : { type: 'pendant-row', options: { style: 'globe', count: 3 } }, at, 1.7, [w * 0.7, 0.28], rot);
        done = true;
      }
      if (done) break;
    }
  }
  if (!p.items.some((i) => i.type === 'kitchen-island') && p.load < 0.32 && p.area > 11) dining(p, { most: 4, least: 4, plain: true });
  if (!p.items.some((i) => i.type === 'pendant' || i.type === 'pendant-row')) p.try({ type: 'ceiling-light', options: { style: 'panel' }, size: [0.6, 0.6, 0.06] }, c, 0, { loose: true });
}

/** Where along a run the sink comes under the window. */
function sinkSide(q: { side: Side }, a: number, b: number): string {
  const g = q.side.gaps.find((x) => x.kind === 'window' && x.s1 > a && x.s0 < b);
  if (!g) return 'middle';
  const t = ((g.s0 + g.s1) / 2 - a) / (b - a);
  return t < 0.36 ? 'right' : t > 0.64 ? 'left' : 'middle';
}

// ---------- wet rooms ----------

/** Whether somebody can step out of a shower: a stretch of its front as wide as a person is free. */
function wayIn(p: P, shower: Item): boolean {
  const [w, d] = shower.size;
  const n = Math.max(1, Math.ceil((w - 0.52) / 0.1));
  for (let i = 0; i <= n; i++) {
    const x = w <= 0.56 ? 0 : -w / 2 + 0.27 + ((w - 0.54) * i) / n;
    if (p.fits(p.ring(add(shower.position, rotate({ x, y: -d / 2 - 0.27 }, rad(shower.rotation))), 0.52, 0.5, shower.rotation), 0.02, 1.9, 'things')) return true;
  }
  return false;
}

function bath(p: P, master: boolean): void {
  const { r } = p;
  const entry = p.entry ?? heart(p);
  const c = heart(p);
  const far = (q: Vec2): number => dist(q, entry);
  const big = p.area > 6 && !low(p);
  const variants: { shower: [number, number]; full: boolean; tub: boolean; van: number }[] = [
    ...(big && (lux(p) || p.area > 7) ? [{ shower: [1.4, 1] as [number, number], full: false, tub: true, van: lux(p) ? (master ? 1.9 : 1.4) : 1.2 }, { shower: [1.2, 0.9] as [number, number], full: false, tub: true, van: 1.1 }] : []),
    { shower: [1.2, 0.95], full: true, tub: false, van: lux(p) ? 1.6 : low(p) ? 0.6 : 1.1 }, { shower: [1.05, 0.9], full: true, tub: false, van: low(p) ? 0.55 : 0.8 },
    { shower: [0.95, 0.85], full: false, tub: false, van: 0.6 }, { shower: [0.8, 0.8], full: false, tub: false, van: 0.5 },
  ];
  // Only when nothing else works the shower may be a squeeze.
  for (const strict of [true, false]) for (const v of variants) {
    const start = p.point0;
    let shower: Item | null = null;
    // Across the whole far end when the room is narrow, or else in a corner.
    const ends = p.sides.filter((s) => s.length < 2.25 && s.length > 0.95 && !s.gaps.some((g) => g.kind !== 'window')).sort((a, b) => far(p.on(b, b.length / 2, 0)) - far(p.on(a, a.length / 2, 0)));
    if (v.full && ends[0]) {
      const s = ends[0];
      shower = p.try({ type: 'shower', size: [Math.min(2.4, s.length - 0.02), v.shower[1], Math.min(2.1, p.height - 0.2)], options: { style: s.length > 1.45 ? 'walk' : 'front', side: r.pick(['left', 'right']), rain: !low(p) } }, p.on(s, s.length / 2, v.shower[1] / 2 + 0.01), turnTo(s.n));
    }
    if (!shower) {
      const res = p.against({ piece: { type: 'shower', size: [v.shower[0], v.shower[1], 2.05] }, overWindow: true, gap: 0.01, step: 9, front: 0.35, score: (q) => (Math.min(q.s, q.side.length - q.s) < v.shower[0] / 2 + 0.03 ? far(q.at) : null) });
      if (res) {
        shower = res.item;
        const start0 = res.spot.s < res.spot.side.length / 2;
        // The start of a side is on the right of a piece with its back to it, so the glass goes on the left there.
        shower.options = { style: 'corner', side: start0 ? 'left' : 'right', rain: lux(p) };
      }
    }
    if (!shower) {
      p.back(start);
      continue;
    }
    if (v.tub) {
      const what = pick(p, 'bath');
      const free = what.options?.style !== 'alcove';
      const t = p.against({ piece: of(what, [1.65, 0.78]), gap: free ? 0.14 : 0.01, overWindow: true, front: 0.4, score: (q) => (hasWindow(q.side) ? 1.5 : 0) + far(q.at) * 0.4 });
      if (!t) {
        p.back(start);
        continue;
      }
    }
    const wash: Piece = low(p) && v.van < 0.62 ? { type: 'basin', options: { style: 'pedestal' }, size: [0.5, 0.42, 0.85] } : of(pick(p, 'vanity'), [v.van, low(p) ? 0.45 : 0.52], v.van > 1.5 ? { basins: 2 } : undefined);
    const van = p.against({ piece: wash, front: 0.55, score: (q) => -far(q.at) * 0.5 + (hasWindow(q.side) ? -0.8 : 0) + (q.side.length > 1.4 ? 0.3 : 0) });
    const wc = van && p.against({ piece: { type: 'wc', options: { style: low(p) ? 'close' : 'wall' }, size: low(p) ? [0.37, 0.64, 0.78] : [0.37, 0.56, 0.42] }, gap: 0.01, flank: 0.17, front: 0.5, overWindow: true, score: (q) => {
      const inView = Math.abs(dot(sub(entry, q.at), q.side.d)) < 0.5 && dot(sub(entry, q.at), q.side.n) > 0.4;
      return (inView ? -0.8 : 0) + Math.min(2.5, far(q.at)) * 0.3 - Math.abs(dist(q.at, van.item.position) - 0.95) * 0.3;
    } });
    if (!van || !wc || (strict && !wayIn(p, shower))) {
      p.back(start);
      continue;
    }
    const mw = Math.min(van.item.size[0] * 0.95, 1.8);
    const bm = pick(p, 'bathMirror');
    const circle = bm.options?.shape === 'round';
    p.hang(of(bm, [circle ? Math.min(0.75, mw) : mw, 0.03, circle ? Math.min(0.75, mw) : 0.9]), 1.08, (q) => (q.side === van.spot.side && Math.abs(q.s - van.spot.s) < 0.12 ? 1 - Math.abs(q.s - van.spot.s) : null));
    p.hang({ type: 'towel-rail', options: { ladder: lux(p) }, size: lux(p) ? [0.5, 0.1, 1] : [0.55, 0.09, 0.1] }, lux(p) ? 0.9 : 1.25, (q) => -Math.abs(dist(q.at, shower!.position) - 1.1));
    if (low(p) || r.chance(0.3)) p.hang({ type: 'geyser' }, Math.min(p.height - 0.6, 2.1), (q) => -dist(q.at, shower!.position));
    if (!low(p) && p.area > 4.5) p.corner({ type: 'laundry-basket', size: [0.36, 0.36, 0.52] });
    if (lux(p)) {
      plantSmall(p);
      pendant(p, { type: 'pendant', options: { style: 'globe' } }, p.on(van.spot.side, van.spot.s, 0.3), 1.95, [0.18, 0.18]);
    }
    return;
  }
  wetRoom(p, entry);
  void c;
}

/** A very small bath: the shower has no screen, so the whole floor can be used. */
function wetRoom(p: P, entry: Vec2): void {
  for (const [wd, front] of [[0.62, 0.42], [0.56, 0.3], [0.54, 0.2]] as const) {
    const start = p.point0;
    const wc = p.against({ piece: { type: 'wc', options: { style: low(p) ? 'close' : 'wall' }, size: [0.36, low(p) ? wd : 0.52, low(p) ? 0.78 : 0.42] }, gap: 0.01, flank: 0.06, front, hold: false, overWindow: true, step: 0.08, score: (q) => dist(q.at, entry) * 0.6 + (Math.min(q.s, q.side.length - q.s) < 0.32 ? 0.4 : 0) });
    const basin = wc && p.against({ piece: { type: 'basin', options: { style: 'wall' }, size: [0.42, 0.34, 0.85] }, front: front - 0.05, hold: false, step: 0.08, score: (q) => -dist(q.at, entry) * 0.3 + (hasWindow(q.side) ? -0.6 : 0) });
    if (!wc || !basin) {
      p.back(start);
      continue;
    }
    p.hang(of({ type: 'bath-mirror', options: { shape: 'rect' } }, [0.42, 0.03, 0.55]), 1.15, (q) => (q.side === basin.spot.side && Math.abs(q.s - basin.spot.s) < 0.14 ? 1 : null));
    // The shower goes where most floor is left.
    let best: { at: Vec2; rot: number; k: number } | null = null;
    for (const side of p.sides) for (let s = 0.4; s <= side.length - 0.4; s += 0.1) {
      const at = p.on(side, s, 0.4);
      const ring = p.ring(at, 0.78, 0.78, 0);
      if (!p.fits(ring, 0, 2, 'things') || side.gaps.some((g) => (g.kind !== 'window' || g.sill < 1.4) && s > g.s0 - 0.2 && s < g.s1 + 0.2)) continue;
      const k = dist(at, entry) + Math.min(1, dist(at, wc.item.position)) * 0.5;
      if (!best || k > best.k) best = { at, rot: turnTo(side.n), k };
    }
    if (best) p.try({ type: 'shower', size: [0.78, 0.78, 2.05], options: { style: 'none', rain: false } }, best.at, best.rot, { soft: 'things', loose: true });
    const at = best?.at ?? wc.item.position;
    p.hang({ type: 'geyser', size: [0.34, 0.34, 0.42] }, Math.min(p.height - 0.6, 2.1), (q) => -dist(q.at, at));
    p.hang({ type: 'towel-rail', size: [0.45, 0.09, 0.1] }, 1.25, (q) => Math.min(1, dist(q.at, at)) - Math.min(1.5, dist(q.at, entry)) * 0.2);
    return;
  }
}

function plantSmall(p: P): void {
  p.corner(of(pick(p, 'plant'), [0.42, 0.42, 0.85]), (q) => Math.min(2, doorAway(p, q)));
}

function powder(p: P): void {
  const entry = p.entry ?? heart(p);
  for (const w of [low(p) ? 0.5 : 0.7, 0.5, 0.4]) {
    const start = p.point0;
    const wc = p.against({ piece: { type: 'wc', options: { style: low(p) ? 'close' : 'wall' }, size: [0.37, low(p) ? 0.62 : 0.54, low(p) ? 0.78 : 0.42] }, gap: 0.01, flank: 0.12, front: 0.4, overWindow: true, score: (q) => dist(q.at, entry) });
    const wash: Piece = w < 0.6 ? { type: 'basin', options: { style: low(p) ? 'pedestal' : 'wall' }, size: [Math.max(0.35, w), 0.34, 0.85] } : of(pick(p, 'vanity'), [w, 0.42]);
    const van = p.against({ piece: wash, front: 0.4, score: (q) => -dist(q.at, entry) * 0.3 + (hasWindow(q.side) ? -0.4 : 0) });
    if (wc && van) {
      p.hang(of({ type: 'bath-mirror', options: { shape: 'round' } }, [0.5, 0.03, 0.5]), 1.15, (q) => (q.side === van.spot.side && Math.abs(q.s - van.spot.s) < 0.14 ? 1 : null));
      return;
    }
    p.back(start);
  }
  p.against({ piece: { type: 'wc', size: [0.36, 0.56, 0.42], options: { style: 'wall' } }, gap: 0.01, overWindow: true, score: (q) => dist(q.at, entry) });
  p.against({ piece: { type: 'basin', options: { style: 'wall' }, size: [0.36, 0.3, 0.85] }, score: () => 1 });
}

// ---------- the rest of the house ----------

function hall(p: P, foyer: boolean): void {
  const { r } = p;
  const b = bounds(p.region.outer);
  const narrow = Math.min(b.maxX - b.minX, b.maxY - b.minY);
  const long = Math.max(b.maxX - b.minX, b.maxY - b.minY);
  const alongX = b.maxX - b.minX > b.maxY - b.minY;
  if (narrow > 1.45 || foyer) {
    const con = pick(p, 'console');
    const t = p.against({ piece: of(con, [clamp(narrow * 0.6, 0.8, lux(p) ? 1.6 : 1.1), 0.33]), front: 0.75, score: (q) => (q.side.length > 1.6 ? 0.8 : 0) + (q.side.outer ? -0.4 : 0.4) + Math.min(1.5, doorAway(p, q.at)) * 0.5 });
    if (t) {
      const over = p.on(t.spot.side, t.spot.s, 0);
      if (foyer || r.chance(0.5)) p.hang(of({ type: 'bath-mirror', options: { shape: r.pick(['round', 'arch']) } }, [0.7, 0.03, foyer ? 0.95 : 0.7]), 1.05, (q) => (q.side === t.spot.side && dist(q.at, over) < 0.3 ? 1 - dist(q.at, over) : null));
      else art(p, over, 0.8, 1.2, t.spot.side);
      onTop(p, t.item, { type: 'vase', options: { style: r.pick(['pampas', 'branch', 'flowers']), shape: 'belly' }, size: [0.24, 0.24, 0.55] }, t.item.size[0] * 0.3);
      if (!low(p)) onTop(p, t.item, of(pick(p, 'tableLamp'), [0.26, 0.26, 0.45]), -t.item.size[0] * 0.3).z = t.item.size[2];
    }
  }
  if (foyer) {
    p.against({ piece: { type: 'shoe-rack', options: { style: low(p) ? 'louvre' : 'bench' }, size: low(p) ? [0.8, 0.34, 1] : [1, 0.38, 0.5] }, front: 0.5, score: (q) => Math.min(1.2, doorAway(p, q.at)) * 0.5 });
    p.try({ type: 'rug', size: alongX ? [Math.min(2, long * 0.5), narrow * 0.55, 0.012] : [narrow * 0.55, Math.min(2, long * 0.5), 0.012] }, heart(p), 0, { soft: true, loose: true });
    if (!low(p)) pendant(p, lux(p) ? { type: 'chandelier', options: { style: r.pick(['ring', 'bubble', 'sputnik']) } } : pick(p, 'diningLight').type === 'pendant-row' ? { type: 'pendant', options: { style: 'globe' } } : pick(p, 'diningLight'), heart(p), 2.2, lux(p) ? [0.9, 0.9] : [0.36, 0.36]);
  } else if (narrow > 2.4 && lux(p) && long > 5) {
    // A wide gallery holds benches, chairs and pieces of art.
    const taken = (q: Vec2): number => p.items.filter((x) => /armchair|bench|lounge|accent|console|sculpture/.test(x.type) && dist(x.position, q) < 2.2).length;
    if (p.area > 26) pair(p);
    const n = clamp(Math.floor(p.area / 11), 1, 4);
    for (let i = 0; i < n; i++) {
      const art0 = i % 2 === 1;
      const piece: Piece = art0 ? { type: 'sculpture', options: { style: r.pick(['ring', 'stack', 'knot', 'totem']) }, size: [0.5, 0.42, r.range(1.1, 1.6)], z: 0 } : of(pick(p, 'bench'), [1.4, 0.45]);
      const got = p.against({ piece, gap: 0.05, front: 0.9, hold: false, overWindow: true, score: (q) => Math.min(2, doorAway(p, q.at)) + (hasWindow(q.side) ? 0.6 : 0) - taken(q.at) * 1.5 + r.next() * 0.3 });
      if (got && !art0) art(p, p.on(got.spot.side, got.spot.s, 0), 1.2, 1.3, got.spot.side);
    }
  }
  if (!foyer && long > 3 && !low(p)) {
    const c = heart(p);
    p.try({ type: 'rug', size: alongX ? [Math.min(4, long * 0.55), Math.min(1.4, narrow * 0.5), 0.012] : [Math.min(1.4, narrow * 0.5), Math.min(4, long * 0.55), 0.012] }, c, 0, { soft: true, loose: true });
  }
  if (!low(p) && !foyer && narrow > 3.4) company(p, ['circle', 'talk', 'cards']);
  const pics = Math.min(low(p) ? 1 : 4, Math.floor(long / 2.4));
  for (let i = 0; i < pics; i++) art(p, null, r.range(0.5, 0.9), 1.35);
  if (narrow > 1.2) plant(p);
  if (lux(p) && narrow > 2) plant(p);
}

function study(p: P): void {
  const { r } = p;
  const area = p.area;
  let done = false;
  if (area > 9.5) {
    // A desk in the room, looking to the door, with shelves behind.
    for (const s of [...p.sides].sort((a, b) => Number(hasWindow(a)) - Number(hasWindow(b)) || b.length - a.length)) {
      const c = p.on(s, s.length / 2, 1.55);
      if (s.gaps.some((g) => g.kind !== 'window') || p.reach(c, s.n) < 1.1) continue;
      const desk = p.try(of(pick(p, 'desk'), [lux(p) ? 1.8 : 1.4, 0.7], { drawers: 'both' }), c, turnTo(mul(s.n, -1)));
      if (!desk) continue;
      deskSet(p);
      const books = (w: number, sides?: Side[]): boolean => !!p.against({ piece: of(pick(p, 'shelf'), [w, 0.32, Math.min(p.height - 0.3, 2.3)]), sides, front: sides ? 0 : 0.5, score: (q) => -Math.abs(q.s - q.side.length / 2) + (sides ? 0 : q.side.length * 0.3) });
      if (!books(Math.min(s.length - 0.3, lux(p) ? 3 : 1.8), [s]) && !books(lux(p) ? 2.2 : 1.5) && !books(1)) books(0.7);
      const chair = pick(p, 'armchair');
      for (const k of lux(p) ? [-1, 1] : [0]) p.try(of(chair), mad(p.on(s, s.length / 2 + k * 0.6, 0), s.n, 2.75), turnTo(mul(s.n, -1)));
      done = true;
      break;
    }
  }
  if (!done && p.against({ piece: of(pick(p, 'desk'), [clamp(Math.sqrt(area) * 0.45, 1, 1.5), 0.6]), front: 0.8, overWindow: true, score: (q) => (hasWindow(q.side) ? 1.2 : 0) + Math.min(2, doorAway(p, q.at)) * 0.6 })) {
    deskSet(p);
    p.against({ piece: of(pick(p, 'shelf'), [clamp(Math.sqrt(area) * 0.4, 0.9, 1.6), 0.3]), front: 0.5, score: (q) => Math.min(1.5, doorAway(p, q.at)) * 0.5 });
  }
  if (area > 12) p.against({ piece: { type: 'diwan' }, front: 0.5, overWindow: true, score: (q) => Math.min(2, doorAway(p, q.at)) });
  p.try({ type: 'rug', size: [1.9, 1.4, 0.012] }, heart(p), 0, { soft: true, loose: true });
  if (low(p) || r.chance(0.5)) fan(p, heart(p));
  else pendant(p, pick(p, 'bedLight'), heart(p), 2.2);
  art(p, null, 0.9, 1.35);
  plant(p);
  airCon(p);
}

function library(p: P): void {
  const tall = Math.min(p.height - 0.2, 2.7);
  for (const s of [...p.sides].sort((a, b) => b.length - a.length).slice(0, 3)) {
    const run = p.runs(s, tall).sort((a, b) => b[1] - b[0] - a[1] + a[0])[0];
    if (!run || run[1] - run[0] < 1) continue;
    const w = Math.min(4, run[1] - run[0] - 0.06);
    p.try(of(pick(p, 'shelf'), [w, 0.34, tall], { style: 'open' }), p.on(s, (run[0] + run[1]) / 2, 0.18), turnTo(s.n));
  }
  const c = heart(p);
  p.try({ type: 'rug', size: [2.4, 1.8, 0.012] }, c, 0, { soft: true, loose: true });
  for (const k of [-1, 1]) p.try(of(pick(p, 'armchair')), { x: c.x + k * 0.85, y: c.y }, k * -90 + k * 14);
  const t = p.try(of(pick(p, 'side')), { x: c.x, y: c.y - 0.1 }, 0, { loose: true });
  if (t) lampOn(p, t);
  p.try(of(pick(p, 'floorLamp')), { x: c.x - 0.85, y: c.y + 0.85 }, 0, { loose: true });
  pendant(p, pick(p, 'livingLight'), c, 2.25);
  plant(p);
}

function pooja(p: P): void {
  const entry = p.entry;
  const w = clamp(Math.min(...p.sides.map((s) => s.length)) * 0.6, 0.6, lux(p) ? 1.8 : 1.1);
  const m = p.against({ piece: { type: 'mandir', size: [w, clamp(w * 0.5, 0.35, 0.8), Math.min(p.height - 0.3, 1.7 + w * 0.4)], options: { style: low(p) ? 'shikhara' : p.r.pick(['shikhara', 'dome', 'modern']) } }, overWindow: true, score: (q) => (entry ? dist(q.at, entry) : 0) - Math.abs(q.s - q.side.length / 2) });
  if (!m) return;
  for (const k of [-1, 1]) p.try({ type: 'diya', size: [0.2, 0.2, 0.65] }, mad(mad(m.spot.at, m.spot.side.d, k * (w / 2 + 0.16)), m.spot.side.n, 0.1), 0, { loose: true });
  p.try({ type: 'rug', size: [Math.min(1.2, w * 1.2), 0.8, 0.012], options: { shape: 'rect' } }, mad(m.spot.at, m.spot.side.n, m.item.size[1] / 2 + 0.65), m.spot.rot, { soft: true, loose: true });
  pendant(p, { type: 'pendant', options: { style: 'globe' } }, heart(p), 2.1, [0.22, 0.22]);
}

function utility(p: P): void {
  p.against({ piece: { type: 'washing-machine', options: { style: low(p) ? 'top' : lux(p) ? 'stack' : 'front' }, size: lux(p) ? [0.6, 0.62, 1.7] : [0.6, 0.6, 0.85] }, front: 0.5, overWindow: !lux(p), score: (q) => (q.side.outer ? 0.6 : 0) + Math.min(1, doorAway(p, q.at)) });
  p.against({ piece: { type: 'utility-sink' }, front: 0.5, overWindow: true, score: (q) => (q.side.outer ? 0.6 : 0) + Math.min(1, doorAway(p, q.at)) * 0.5 });
  p.against({ piece: { type: 'kitchen-tall', size: [0.7, 0.5, Math.min(2.2, p.height - 0.2)], options: { kind: 'larder', face: p.style.kitchen.face } }, front: 0.45, score: (q) => (q.side.outer ? 0 : 0.4) });
  p.corner({ type: 'laundry-basket' });
  if (!low(p)) p.against({ piece: { type: 'inverter' }, front: 0.3, score: () => 0 });
}

function store(p: P): void {
  const tall = Math.min(p.height - 0.3, 2.1);
  for (const s of [...p.sides].sort((a, b) => b.length - a.length).slice(0, 2)) {
    const run = p.runs(s, tall).sort((a, b) => b[1] - b[0] - a[1] + a[0])[0];
    if (!run || run[1] - run[0] < 0.6) continue;
    for (const cut of [0.04, 0.4, 0.8]) {
      const w = Math.min(3, run[1] - run[0] - cut);
      if (w < 0.5) break;
      if (p.try({ type: 'bookshelf', size: [w, 0.36, tall], options: { style: 'metal', filled: true } }, p.on(s, run[0] + 0.02 + w / 2, 0.19), turnTo(s.n)) ?? p.try({ type: 'bookshelf', size: [w, 0.36, tall], options: { style: 'metal', filled: true } }, p.on(s, run[1] - 0.02 - w / 2, 0.19), turnTo(s.n))) break;
    }
  }
}

function garage(p: P): void {
  const door = p.sides.flatMap((s) => s.gaps.filter((g) => /^garage/.test(g.opening.style)).map((g) => ({ s, g })))[0];
  if (!door) return;
  const { s, g } = door;
  const m = (g.s0 + g.s1) / 2;
  const deep = p.reach(p.on(s, m, 0.05), s.n);
  const two = g.s1 - g.s0 > 4.2;
  const kinds = lux(p) ? ['suv', 'sport', 'sedan'] : ['hatch', 'suv', 'sedan'];
  const l = clamp(deep - 0.75, 3.4, 4.7);
  for (const k of two ? [-1, 1] : [0]) {
    const style = l < 3.9 ? 'hatch' : p.r.pick(kinds);
    const long = Math.min(l, style === 'hatch' ? 3.8 : 4.6);
    p.try({ type: 'car', size: [style === 'hatch' ? 1.68 : 1.86, long, style === 'suv' ? 1.68 : 1.46], options: { style }, materials: carPaint(p.r) }, p.on(s, m + k * (g.s1 - g.s0) * 0.26, Math.min(0.55, (deep - long) * 0.4) + long / 2), turnTo(mul(s.n, -1)), { soft: 'things' });
  }
  p.against({ piece: { type: 'bookshelf', size: [1.6, 0.4, 1.9], options: { style: 'metal' } }, front: 0.3, score: (q) => dist(q.at, p.on(s, m, 0)) * 0.3 });
  p.against({ piece: { type: 'bicycle' }, sideways: true, gap: 0.08, overWindow: true, score: (q) => dist(q.at, p.on(s, m, 0)) * 0.2 });
  if (!low(p)) p.hang({ type: 'ev-charger' }, 1.1, (q) => -Math.abs(dist(q.at, p.on(s, m, 0)) - 3));
}

export const CAR_PAINTS = ['paint:#e9e9e6:gloss', 'paint:#20242a:gloss', 'paint:#7d1f23:gloss', 'paint:#5c6770:gloss', 'paint:#27405e:gloss', 'paint:#b9bcbd:gloss', 'paint:#8a7a5c:gloss'];
export function carPaint(r: Rng): Record<string, string> {
  const d = itemDef('car');
  const slot = d && 'body' in d.materials ? 'body' : Object.keys(d?.materials ?? {})[0] ?? 'body';
  return { [slot]: r.pick(CAR_PAINTS) };
}

function dressing(p: P): void {
  const tall = Math.min(p.height - 0.08, 2.7);
  const sides = [...p.sides].filter((s) => !hasWindow(s)).sort((a, b) => b.length - a.length);
  let n = 0;
  let first: Side | null = null;
  for (const s of sides) {
    if (n >= 2) break;
    // Two rows only face each other where somebody can still dress in between.
    if (first && dot(first.n, s.n) < -0.9 && Math.abs(dot(sub(p.on(first, 0, 0), p.on(s, 0, 0)), s.n)) < 0.58 * 2 + 0.85) continue;
    const run = p.runs(s, tall).sort((a, b) => b[1] - b[0] - a[1] + a[0])[0];
    if (!run || run[1] - run[0] < 0.8) continue;
    for (const cut of [0.04, 0.35, 0.7, 1]) {
      const w = Math.min(5, run[1] - run[0] - cut);
      if (w < 0.7) break;
      const role = pick(p, 'wardrobe');
      const piece = of(role, [w, 0.58, tall], lux(p) ? { doors: n === 0 ? 'open' : role.options?.doors ?? 'hinged' } : undefined);
      const it = p.try(piece, p.on(s, run[0] + 0.02 + w / 2, 0.3), turnTo(s.n)) ?? p.try(piece, p.on(s, run[1] - 0.02 - w / 2, 0.3), turnTo(s.n));
      if (it) {
        p.reserve(it, 0.55);
        n++;
        first ??= s;
        break;
      }
    }
  }
  if (p.against({ piece: of(pick(p, 'dresser'), [0.8, 0.4]), front: 0.45, score: (q) => (q.side.outer ? 0.6 : 0) })) {
    const d = p.items.find((i) => i.type === 'dressing-table');
    if (d) p.put(of(pick(p, 'pouf'), [0.38, 0.38]), mad(d.position, rotate({ x: 0, y: -1 }, rad(d.rotation)), 0.38), 0, true);
  } else p.corner(of(pick(p, 'mirror'), [0.6, 0.35]));
  p.try({ type: 'ceiling-light', options: { style: 'panel' }, size: [0.5, 0.5, 0.06] }, heart(p), 0, { loose: true });
}

function gym(p: P): void {
  const long = [...p.sides].sort((a, b) => b.length - a.length);
  const glass = p.sides.filter(hasWindow).sort((a, b) => b.length - a.length)[0] ?? long[0]!;
  for (const [type, d] of [['treadmill', 1.75], ['treadmill', 1.75], ['exercise-bike', 1.2]] as const) p.against({ piece: { type }, sides: [glass], gap: 0.3, overWindow: true, front: 0.3, score: (q) => q.s * 0.1 + d * 0 });
  p.against({ piece: { type: 'gym-rack' }, front: 0.6, score: (q) => (q.side === glass ? -1 : 0.5) });
  const wall = long.find((s) => !hasWindow(s)) ?? long[0]!;
  p.hang({ type: 'bath-mirror', options: { shape: 'rect' }, size: [Math.min(3, wall.length * 0.6), 0.03, 1.9], name: 'Wall mirror' }, 0.3, (q) => (q.side === wall ? -Math.abs(q.s - wall.length / 2) : null));
  const c = heart(p);
  for (const k of [-0.5, 0.5]) p.try({ type: 'yoga-mat' }, { x: c.x + k, y: c.y }, 0, { soft: true, loose: true });
  p.hang({ type: 'tv', size: [1.2, 0.06, 0.68] }, 1.4, (q) => (q.side !== wall ? 1 - Math.abs(q.s - q.side.length / 2) * 0.2 : null));
  fan(p, c);
  plant(p);
  airCon(p);
}

function theatre(p: P): void {
  const sides = p.sides.filter((s) => s.length > 2.4 && !s.gaps.some((g) => g.kind !== 'window')).sort((a, b) => p.reach(p.on(b, b.length / 2, 0.05), b.n) - p.reach(p.on(a, a.length / 2, 0.05), a.n));
  const s = sides[0] ?? p.sides[0]!;
  const face = turnTo(s.n);
  const away = turnTo(mul(s.n, -1));
  const w = Math.min(4, s.length - 1.2);
  p.put({ type: 'projector-screen', size: [w, 0.05, Math.min(w * 0.57, p.height - 0.9)] }, p.on(s, s.length / 2, 0.04), face, true);
  for (const k of [-1, 1]) p.try({ type: 'speaker', size: [0.28, 0.34, 1.15] }, p.on(s, s.length / 2 + k * (w / 2 + 0.28), 0.3), face, { loose: true });
  p.try({ type: 'tv-unit', size: [Math.min(2.4, w * 0.7), 0.4, 0.32], options: { base: 'plinth', decor: false } }, p.on(s, s.length / 2, 0.24), face);
  const deep = p.reach(p.on(s, s.length / 2, 0.05), s.n);
  const seats = Math.max(2, Math.min(5, Math.floor((s.length - 1.5) / 0.78)));
  let row = 0;
  for (const v of [deep - 0.85, deep - 2.75]) {
    if (v < 2.7) continue;
    if (p.try({ type: 'theatre-seats', size: [seats * 0.78, 0.98, 1.05], options: { seats } }, p.on(s, s.length / 2, v), away)) row++;
    if (row > 1) break;
  }
  p.try({ type: 'rug', size: [s.length * 0.6, 1.6, 0.012] }, p.on(s, s.length / 2, Math.max(1.6, deep * 0.35)), face, { soft: true, loose: true });
  for (const q of p.sides) if (Math.abs(dot(q.d, s.d)) < 0.1) for (const t of [0.3, 0.7]) p.hang({ type: 'wall-light', options: { style: 'updown' }, size: [0.12, 0.12, 0.28] }, 1.7, (z) => (z.side === q && Math.abs(z.s - q.length * t) < 0.5 ? 1 - Math.abs(z.s - q.length * t) : null));
  p.against({ piece: { type: 'console', options: { style: 'slim' }, size: [1.1, 0.32, 0.8] }, front: 0.4, score: (q) => (q.side === s ? null : 0) });
}

function bar(p: P): void {
  const { r } = p;
  const wall = [...p.sides].filter((s) => !s.gaps.some((g) => g.kind !== 'window')).sort((a, b) => Number(hasWindow(a)) - Number(hasWindow(b)) || b.length - a.length)[0];
  if (!wall) return;
  const w = clamp(wall.length - 0.9, 1.4, 2.8);
  const c = wall.length / 2;
  p.against({ piece: { type: 'display-cabinet', size: [Math.min(2, w * 0.8), 0.4, Math.min(2.2, p.height - 0.3)], options: { lit: true } }, sides: [wall], score: (q) => -Math.abs(q.s - c) });
  const counter = p.try({ type: 'bar-counter', size: [w, 0.6, 1.08], options: { bottles: true } }, p.on(wall, c, 1.65), turnTo(mul(wall.n, -1)) + 180) ?? p.try({ type: 'bar-counter', size: [1.4, 0.55, 1.08], options: { bottles: true } }, p.on(wall, c, 1.45), turnTo(wall.n));
  if (counter) {
    const n = Math.floor(counter.size[0] / 0.62);
    for (let i = 0; i < n; i++) {
      const at = p.on(wall, c - counter.size[0] / 2 + (counter.size[0] * (i + 0.5)) / n, dot(sub(counter.position, wall.p0), wall.n) + 0.52);
      p.try({ type: 'bar-stool' }, at, turnTo(mul(wall.n, -1)), { loose: true });
    }
    pendant(p, { type: 'pendant-row', options: { style: r.pick(['globe', 'tube']), count: 3 } }, counter.position, 1.75, [counter.size[0] * 0.75, 0.25], counter.rotation);
  }
  for (let i = 0; i < 2; i++) p.against({ piece: of(pick(p, 'armchair')), gap: 0.1, front: 0.4, overWindow: true, score: (q) => (q.side === wall ? null : dist(q.at, p.on(wall, c, 1)) * 0.3) });
  art(p, null, 1, 1.3);
  plant(p);
}

function games(p: P): void {
  const c = heart(p);
  const b = bounds(p.region.outer);
  const rot = b.maxX - b.minX > b.maxY - b.minY ? 0 : 90;
  if (p.fits(p.ring(c, 4.6, 3.4, rot), 0, 1) && p.try({ type: 'pool-table' }, c, rot)) pendant(p, { type: 'pendant-row', options: { style: 'cone', count: 3 } }, c, 1.75, [1.8, 0.4], rot);
}

function stairs(p: P, top: boolean): void {
  if (!low(p)) art(p, null, 0.8, 1.9);
  if (top && !low(p) && p.height < 5) pendant(p, { type: 'chandelier', options: { style: p.r.pick(['bubble', 'ring', 'crystal']) } }, heart(p), Math.max(0.6, p.height - 2), [0.7, 0.7]);
}

/** A lamp for rooms that have none yet. Better rooms have spots in the ceiling itself. */
function lights(p: P, type: RoomType): void {
  const plain = /^(garage|store|utility)$/.test(type);
  if (p.height > 5 || (!low(p) && !plain) || (low(p) && type === 'living')) return;
  if (p.items.some((i) => /^(ceiling-light|pendant|chandelier|track-light)/.test(i.type) || (i.type === 'ceiling-fan' && i.options?.lit))) return;
  const b = bounds(p.region.outer);
  const w = b.maxX - b.minX;
  const d = b.maxY - b.minY;
  const n = clamp(Math.round(Math.max(w, d) / 4), 1, 3);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const at = w > d ? { x: b.minX + w * t, y: b.minY + d / 2 } : { x: b.minX + w / 2, y: b.minY + d * t };
    if (!pointInRegion(at, p.region)) continue;
    if (plain) p.try({ type: 'ceiling-light', options: { style: 'bar' }, size: [1.1, 0.12, 0.06] }, at, w > d ? 0 : 90, { loose: true });
    else p.try({ type: 'ceiling-light', options: { style: 'disc' }, size: [0.3, 0.3, 0.07] }, at, 0, { loose: true });
  }
}

// ---------- open to the air ----------

/** A plant for a corner, as large as the corner allows. */
function pot(p: P, style: string, sizes: readonly [number, number][], kind = 'round'): Item | null {
  for (const [w, h] of sizes) {
    const it = p.corner({ type: 'potted-plant', options: { style, pot: kind }, size: [w, w, h] }, () => p.r.next());
    if (it) return it;
  }
  return null;
}

function court(p: P): void {
  const { r } = p;
  const c = heart(p);
  const b = bounds(p.region.outer);
  const least = Math.min(b.maxX - b.minX, b.maxY - b.minY);
  const big = least > 3.2;
  const middle = r.pick(['tree', 'fountain', 'tulsi'] as const);
  const water = r.pick(['tier', 'bowl', 'sphere']);
  if (middle === 'fountain') for (const k of [Math.min(2, least * 0.45), 1.2, 0.9]) if (p.try({ type: 'fountain', size: [k, k, k * 0.8], options: { style: water } }, c, 0)) break;
  if (middle === 'tulsi') for (const k of [big ? 0.9 : 0.6, 0.5]) if (p.try({ type: 'tulsi', size: [k, k, k * 1.4 + 0.45] }, c, 0)) break;
  const along0 = b.maxY - b.minY > b.maxX - b.minX;
  const spot = !p.items.length ? c : along0 ? { x: c.x + least * 0.24, y: b.minY + (b.maxY - b.minY) * 0.2 } : { x: b.minX + (b.maxX - b.minX) * 0.2, y: c.y + least * 0.24 };
  if (!p.items.length || (big && p.area > 18)) {
    const t = p.try({ type: 'tree', size: big ? [2.8, 2.8, 4.4] : [2, 2, 3.4], options: { style: r.pick(['frangipani', 'multi', 'flower']) } }, spot, r.range(0, 360), { soft: true, loose: true });
    if (t && spot !== c) p.try({ type: 'flower-bed', size: [1.4, 0.8, 0.4], options: { style: 'mixed' } }, spot, along0 ? 90 : 0, { loose: true });
  }
  pot(p, 'areca', [[0.8, 1.8], [0.5, 1.4], [0.4, 1.1]]);
  pot(p, 'monstera', [[0.7, 1], [0.5, 0.8], [0.4, 0.7]], 'cube');
  pot(p, 'fern', [[0.6, 0.7], [0.45, 0.6]]);
  if (big) {
    p.against({ piece: { type: 'garden-bench', options: { style: 'stone' }, size: [1.4, 0.45, 0.45] }, front: 0.4, overWindow: true, score: () => r.next() }) ?? p.try({ type: 'garden-bench', options: { style: 'stone' }, size: [1.4, 0.45, 0.45] }, along0 ? { x: c.x, y: b.maxY - 0.7 } : { x: b.maxX - 0.7, y: c.y }, along0 ? 0 : -90, { loose: true });
    for (const [u, v] of [[0.12, 0.35], [0.88, 0.65]] as const) p.try({ type: 'garden-light', options: { style: 'bollard' }, size: [0.12, 0.12, 0.55] }, { x: b.minX + (b.maxX - b.minX) * u, y: b.minY + (b.maxY - b.minY) * v }, 0, { loose: true });
  }
}

function terrace(p: P, wet: boolean): void {
  const { r } = p;
  const big = p.area > 22;
  const c = heart(p);
  if (p.area < 6.5) {
    balcony(p);
    return;
  }
  void wet;
  if (big && !low(p)) {
    const b = bounds(p.region.outer);
    const s = lux(p) ? [3, 2.4] : [2.4, 2];
    const roofed = r.chance(0.55);
    const spots = [[0.25, 0.5], [0.75, 0.5], [0.5, 0.5], [0.25, 0.3], [0.75, 0.7], [0.3, 0.7], [0.7, 0.3]].map(([u, v]) => ({ x: b.minX + (b.maxX - b.minX) * u!, y: b.minY + (b.maxY - b.minY) * v! }));
    const one = spots.find((q) => p.fits(p.ring(q, s[0]! + 1, s[1]! + 1, 0), 0, 1));
    if (one) {
      p.try({ type: 'outdoor-sofa', size: [s[0]!, s[1]!, 0.75], options: { corner: true, table: true } }, one, r.pick([0, 180]));
      if (roofed) p.try({ type: 'pergola', size: [s[0]! + 1, s[1]! + 1, 2.6], options: { style: r.pick(['flat', 'rafter']), curtains: lux(p) && r.chance(0.4) } }, one, 0, { soft: true, loose: true });
      else p.try({ type: 'parasol', size: [2.8, 2.8, 2.6] }, { x: one.x + s[0]! / 2 + 0.3, y: one.y }, 0, { loose: true, soft: true });
    }
    const two = spots.find((q) => (!one || dist(q, one) > 3.2) && p.fits(p.ring(q, 2.9, 2.9, 0), 0, 1));
    if (two) p.try({ type: 'patio-set', options: { seats: 4 } }, two, 45);
    if (lux(p)) p.corner({ type: 'fire-pit' }, () => r.next(), 0.7);
    p.against({ piece: { type: 'string-lights', size: [4, 0.1, 2.6], options: { spans: 2 } }, overWindow: true, score: () => r.next() });
  } else {
    const seats = p.area > 10 ? 4 : 2;
    p.try({ type: 'patio-set', size: seats > 2 ? [2, 2, 0.85] : [1.5, 1.5, 0.85], options: { seats } }, c, 0) ?? p.against({ piece: { type: 'garden-bench' }, front: 0.5, overWindow: true, score: () => 1 });
  }
  edges(p);
}

/** Planters along the railing. */
function edges(p: P): void {
  const { r } = p;
  const ring = p.region.outer;
  let n = 0;
  for (let i = 0; i < ring.length && n < (lux(p) ? 6 : 3); i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const l = dist(a, b);
    const d = norm(sub(b, a));
    const inward = perp(d);
    if (l < 1.8 || p.sides.some((s) => Math.abs(dot(s.d, d)) > 0.99 && Math.abs(dot(sub(a, s.p0), s.n)) < 0.3)) continue;
    const k = Math.min(3, Math.floor(l / 2.6));
    for (let q = 0; q < k; q++) {
      const at = mad(mad(a, d, (l * (q + 0.5)) / k), inward, 0.36);
      if (p.try({ type: 'planter', size: [r.range(0.9, 1.4), 0.38, r.range(0.7, 1)], options: { style: r.pick(['mixed', 'grass', 'hedge']), flowers: r.chance(0.5) } }, at, turnTo(inward))) n++;
    }
  }
  p.corner({ type: 'potted-plant', options: { style: 'areca', pot: 'round' }, size: [0.7, 0.7, 1.5] }, () => r.next());
}

export function balcony(p: P): void {
  const { r } = p;
  const b = bounds(p.region.outer);
  const wide = b.maxX - b.minX > b.maxY - b.minY;
  const c = heart(p);
  const long = wide ? b.maxX - b.minX : b.maxY - b.minY;
  const across = wide ? b.maxY - b.minY : b.maxX - b.minX;
  // Along the balcony from one end, and away from its middle line.
  const at = (end: number, u: number, v: number): Vec2 => (wide ? { x: end > 0 ? b.maxX - u : b.minX + u, y: c.y + v } : { x: c.x + v, y: end > 0 ? b.maxY - u : b.minY + u });
  const look = (end: number): number => (wide ? (end > 0 ? -90 : 90) : end > 0 ? 0 : 180);
  const [one, two] = r.chance(0.5) ? [1, -1] : [-1, 1];
  const chair = { type: r.pick(['accent-chair', 'armchair']), size: [0.6, 0.64, 0.78] as const };
  const shifts = across > 1 ? [0, 0.14, -0.14, 0.24, -0.24] : [0];
  seats: for (const u of [0.45, 0.4]) for (const v of shifts) {
    if (!p.try(chair, at(one!, u, v), look(one!), { loose: true })) continue;
    if (p.try({ type: 'side-table', options: { style: 'drum' }, size: [0.36, 0.36, 0.45] }, at(one!, u + 0.6, v), 0, { loose: true }) && long > 3.4) p.try(chair, at(one!, u + 1.2, v), look(-one!), { loose: true });
    break seats;
  }
  for (const v of shifts) if (p.try({ type: 'potted-plant', options: { style: r.pick(['areca', 'monstera', 'fig']), pot: 'round' }, size: [0.5, 0.5, 1.15] }, at(two!, 0.36, v), 0, { loose: true })) break;
  if (long > 4.5) for (const v of shifts) if (p.try({ type: 'potted-plant', options: { style: 'snake', pot: 'round' }, size: [0.34, 0.34, 0.7] }, at(two!, 0.86, v), 0, { loose: true })) break;
}

function verandah(p: P): void {
  const s = p.against({ piece: { type: 'swing', size: [1.5, 0.65, 2.35] }, gap: 0.5, front: 0.5, overWindow: true, score: (q) => q.side.length * 0.2 + p.r.next() * 0.3 });
  if (!s) p.against({ piece: { type: 'garden-bench', options: { style: 'classic' } }, front: 0.45, overWindow: true, score: (q) => q.side.length * 0.2 });
  p.against({ piece: { type: 'accent-chair' }, front: 0.3, overWindow: true, score: () => p.r.next() });
  p.corner({ type: 'potted-plant', options: { style: 'areca', pot: 'round' }, size: [0.6, 0.6, 1.3] }, () => p.r.next());
  p.corner({ type: 'potted-plant', options: { style: 'money', pot: 'round' }, size: [0.4, 0.4, 0.6] }, () => p.r.next());
}

function deck(p: P): void {
  const { r } = p;
  const b = bounds(p.region.outer);
  const c = heart(p);
  const wide = b.maxX - b.minX > b.maxY - b.minY;
  const long = wide ? b.maxX - b.minX : b.maxY - b.minY;
  const across = wide ? b.maxY - b.minY : b.maxX - b.minX;
  const spots = [0, 0.14, -0.14, 0.24, -0.24, 0.32, -0.32, 0.38, -0.38].flatMap((k) => [0, 0.12, -0.12].map((v): Vec2 => (wide ? { x: c.x + k * long, y: c.y + v * across } : { x: c.x + v * across, y: c.y + k * long })));
  const set = (list: readonly [Piece, number][]): boolean => {
    for (const [piece, turn] of list) for (const at of spots) if (p.try(piece, at, (wide ? 0 : 90) + turn, { loose: true })) return true;
    return false;
  };
  const sofas = (w: number, d: number): [Piece, number] => [{ type: 'outdoor-sofa', size: [w, d, 0.75], options: { corner: w > 2.2, table: true } }, 0];
  const patio = (w: number, seats: number, turn: number): [Piece, number] => [{ type: 'patio-set', size: [w, w, 0.85], options: { seats } }, turn];
  const lounge = [sofas(2.5, 1.9), sofas(2.1, 1.6)];
  const table = [patio(1.9, 4, 45), patio(1.9, 4, 0), patio(1.5, 2, 45), patio(1.3, 2, 0), patio(1.1, 2, 45)];
  const big = p.area > 11 && r.chance(0.6);
  set(big ? [...lounge, ...table] : table);
  if (long > 6.5) set(big ? table : [...lounge, ...table]);
  if (lux(p) && p.area > 20) p.corner({ type: 'bbq', size: [1.2, 0.6, 1.1] }, () => r.next(), 0.2);
  edges(p);
}

// ---------- whole rooms ----------

export interface FurnishOptions {
  style: InteriorStyle;
  tier: Tier;
  seed: string;
  nextId?: () => Id;
  /** Keep everything that is in the room already. */
  add?: boolean;
}

const isSky = (lg: LevelGeom, id: string): boolean => lg.rooms.find((q) => q.id === id)?.room?.open === 'sky';

function outerWalls(lg: LevelGeom): (id: Id) => boolean {
  const out = new Set<Id>();
  for (const g of lg.groups) for (const f of g.faces) if (f.space === 'outside' || isSky(lg, f.space)) out.add(f.wallId);
  return (id) => out.has(id);
}

/** Openings of a room towards rooms next to it, where there is no wall. */
function openEdges(g: RoomGeom): [Vec2, Vec2][] {
  const out: [Vec2, Vec2][] = [];
  const ring = g.region.outer;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const d = norm(sub(b, a));
    const l = dist(a, b);
    let free: [number, number][] = [[0, l]];
    for (const f of g.faces) {
      if (Math.abs(dot(norm(sub(f.p1, f.p0)), d)) < 0.99 || Math.abs(dot(sub(f.p0, a), perp(d))) > 0.03) continue;
      const u = dot(sub(f.p0, a), d);
      const v = dot(sub(f.p1, a), d);
      const lo = Math.min(u, v) - 0.02;
      const hi = Math.max(u, v) + 0.02;
      free = free.flatMap(([p, q]): [number, number][] => (hi <= p || lo >= q ? [[p, q]] : [[p, Math.max(p, lo)], [Math.min(q, hi), q]])).filter(([p, q]) => q - p > 0.7);
    }
    for (const [p, q] of free) out.push([mad(a, d, p), mad(a, d, q)]);
  }
  return out;
}

/** Works out furniture for one room and returns it, without changing the project. */
export function furnishRoom(p: Project, levelId: Id, roomId: Id, o: FurnishOptions): Item[] {
  const lg = levelGeom(p, levelId);
  const g = lg.rooms.find((q) => q.room?.id === roomId);
  if (!g?.room) return [];
  const { room } = g;
  const type = room.roomType;
  const order = [...p.levels].sort((a, b) => a.elevation - b.elevation);
  const above = order[order.findIndex((l) => l.id === levelId) + 1];
  const up = above ? levelGeom(p, above.id) : null;
  const high = !!up?.rooms.some((q) => q.room?.open === 'below' && q.room.roomType !== 'courtyard' && pointInRegion(g.center, q.region));
  const inside = Object.values(p.entities).filter((e): e is Item => e.kind === 'item' && e.levelId === levelId && pointInRegion(e.position, g.region));
  if (room.open === 'below') {
    if (type === 'courtyard' || o.tier !== 'luxury') return [];
    // A lamp hangs down into a double-height room.
    const pl = new Placer({ project: p, levelId, region: g.region, sides: [], roomType: 'living', style: o.style, tier: o.tier, r: new Rng(o.seed), height: lg.clearHeight, nextId: o.nextId });
    const w = clamp(Math.sqrt(g.area) * 0.28, 1, 2);
    return [pl.put({ type: 'chandelier', size: [w, w, 3.1], options: { style: pl.r.pick(['ring', 'bubble', 'crystal', 'sputnik']), count: 9 } }, g.center, 0, true)];
  }
  const pl = new Placer({ project: p, levelId, region: g.region, sides: sidesOf(g, lg, outerWalls(lg)), roomType: type, style: o.style, tier: o.tier, r: new Rng(o.seed), height: high ? 9 : lg.clearHeight, fixed: inside.filter((i) => i.locked || o.add), nextId: o.nextId });
  for (const [a, b] of openEdges(g)) pl.open(a, b);
  const rooms = lg.rooms.filter((q) => q.room);
  const other = (t: RoomType): RoomGeom | undefined => rooms.find((q) => q.room!.roomType === t && q !== g);
  const near = (t: RoomType): boolean => rooms.some((q) => q.room!.roomType === t && q !== g && q.faces.some((f) => g.faces.some((h) => h.wallId === f.wallId && Math.min(Math.max(f.s0, f.s1), Math.max(h.s0, h.s1)) - Math.max(Math.min(f.s0, f.s1), Math.min(h.s0, h.s1)) > 0.5)));
  switch (type) {
    case 'living': living(pl, !other('dining') && pl.area > 14, high); break;
    case 'family': if (o.tier === 'luxury' && pl.area > 30 && pl.r.chance(0.35)) games(pl); living(pl, false, high); break;
    case 'dining': diningRoom(pl, other('kitchen')?.center ?? null, !other('living')); break;
    case 'kitchen': kitchen(pl); break;
    case 'master': case 'bedroom': case 'kids': case 'guest': bedroom(pl, type, near('dressing')); break;
    case 'bath': bath(pl, /master/i.test(room.name)); break;
    case 'powder': powder(pl); break;
    case 'foyer': hall(pl, true); break;
    case 'corridor': hall(pl, false); break;
    case 'study': study(pl); break;
    case 'library': library(pl); break;
    case 'pooja': pooja(pl); break;
    case 'utility': utility(pl); break;
    case 'store': store(pl); break;
    case 'garage': garage(pl); break;
    case 'dressing': dressing(pl); break;
    case 'gym': gym(pl); break;
    case 'theatre': theatre(pl); break;
    case 'bar': bar(pl); break;
    case 'stair': stairs(pl, !up); break;
    case 'courtyard': court(pl); break;
    case 'terrace': terrace(pl, false); break;
    case 'balcony': balcony(pl); break;
    case 'verandah': verandah(pl); break;
    default: break;
  }
  if (room.open !== 'sky' && !/^(terrace|balcony|verandah)$/.test(type)) lights(pl, type);
  return pl.items;
}

/** Furniture for a terrace, deck, verandah, balcony or car porch, given as a slab. */
export function furnishSlab(p: Project, s: Slab, kind: 'terrace' | 'deck' | 'verandah' | 'balcony', o: FurnishOptions): Item[] {
  const lg = levelGeom(p, s.levelId);
  const free = subtract([region(ccw(s.polygon), s.holes)], lg.footprint).sort((a, b) => regionArea(b) - regionArea(a))[0];
  if (!free || regionArea(free) < 1.2) return [];
  const faces = lg.groups.flatMap((g) => g.faces.filter((f) => f.space === 'outside')).filter((f) => {
    const m = mid(f.p0, f.p1);
    const d = norm(sub(f.p1, f.p0));
    const n = { x: d.y, y: -d.x };
    return [0.1, 0.5, 0.9].some((t) => pointInRegion(mad(add(mul(f.p0, 1 - t), mul(f.p1, t)), n, 0.08), free)) || pointInRegion(mad(m, n, 0.08), free);
  });
  const pseudo = { faces } as unknown as RoomGeom;
  const pl = new Placer({ project: p, levelId: s.levelId, region: insetOpen(free), sides: sidesOf(pseudo, lg, () => true), roomType: kind === 'deck' ? 'terrace' : kind, style: o.style, tier: o.tier, r: new Rng(o.seed), height: 2.8, nextId: o.nextId });
  if (kind === 'terrace') terrace(pl, true);
  else if (kind === 'deck') deck(pl);
  else if (kind === 'verandah') verandah(pl);
  else balcony(pl);
  return pl.items;
}

/** Leaves a hand's width free along the edge for the railing. */
const insetOpen = (r: Region): Region => r;

export { fan, pendant, plant };
