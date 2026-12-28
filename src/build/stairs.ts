import { ccw, orientedRect, region, subtract, unionRings } from '@/geometry/polygon';
import { add, fromAngle, mad, mul, perp, rad } from '@/geometry/vec';
import type { MaterialRef, Stair, Vec2, Vec3 } from '@/model/types';
import { buildRailing, railingMaterials } from './railing';
import type { MeshBuilder } from './mesh';

export interface Step {
  /** Outline in plan, counter-clockwise. */
  ring: Vec2[];
  /** Height of the walking surface above the lower floor. */
  top: number;
  kind: 'tread' | 'landing';
  /** Edge of the ring where the riser stands. */
  front: [Vec2, Vec2];
}

export interface StairLayout {
  steps: Step[];
  /** Rise of one step. */
  riser: number;
  rise: number;
  /** Everything the stair covers in plan. */
  footprint: Vec2[];
  /** Hole needed in the floor above. */
  void: Vec2[];
  /** Walking line with heights, for the arrow on the plan. */
  line: { p: Vec2; h: number }[];
  /** Edges of the flights where a guard can stand, with the direction that points off the stair. */
  sides: { path: { p: Vec2; h: number }[]; out: Vec2 }[];
  /** Edge where the stair arrives on the floor above. */
  arrival: [Vec2, Vec2];
}

/** Works out where every step goes. The stair climbs from its position in the direction of its rotation. */
export function stairLayout(s: Stair, rise: number): StairLayout {
  const n = Math.max(2, Math.round(s.steps));
  const riser = rise / n;
  const f = fromAngle(rad(s.rotation));
  const l = perp(f);
  const k = s.turn === 'left' ? 1 : -1;
  // Local frame: u along the climb, w towards the side the stair turns to.
  const at = (u: number, w: number): Vec2 => add(add(s.position, mul(f, u)), mul(l, w * k));
  const half = s.width / 2;
  const t = s.tread;
  const steps: Step[] = [];
  const line: { p: Vec2; h: number }[] = [];
  const sides: StairLayout['sides'] = [];

  const flight = (origin: { u: number; w: number }, dir: 0 | 1 | 2, count: number, from: number) => {
    // dir 0 climbs along +u, 1 along +w, 2 along -u.
    const place = (a: number, b: number): Vec2 =>
      dir === 0 ? at(origin.u + a, origin.w + b) : dir === 1 ? at(origin.u - b, origin.w + a) : at(origin.u - a, origin.w - b);
    for (let i = 0; i < count; i++) {
      const p0 = place(i * t, -half);
      const p1 = place(i * t, half);
      steps.push({
        ring: ccw([p0, place((i + 1) * t, -half), place((i + 1) * t, half), p1]),
        top: from + (i + 1) * riser,
        kind: 'tread',
        front: [p0, p1],
      });
    }
    const h0 = from + riser;
    const h1 = from + count * riser;
    const end = count * t;
    line.push({ p: place(0, 0), h: from }, { p: place(end, 0), h: h1 });
    for (const b of [-half, half]) {
      const o = place(0, b);
      const q = place(0, b * 2);
      const m = Math.hypot(q.x - o.x, q.y - o.y) || 1;
      sides.push({
        path: [{ p: place(t * 0.5, b), h: h0 }, { p: place(Math.max(t * 0.5, end - t * 0.5), b), h: h1 }],
        out: { x: (q.x - o.x) / m, y: (q.y - o.y) / m },
      });
    }
    return place;
  };

  let footprint: Vec2[];
  let arrival: [Vec2, Vec2];

  if (s.shape === 'spiral') {
    const r = s.width;
    const total = Math.max(300, Math.min(420, n * 26));
    const da = rad(total) / n;
    const c = at(0, 0);
    const a0 = rad(s.rotation) - (Math.PI / 2) * k;
    const point = (rr: number, a: number): Vec2 => ({ x: c.x + Math.cos(a) * rr, y: c.y + Math.sin(a) * rr });
    const outer: { p: Vec2; h: number }[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + da * i * k;
      const e = a + da * k * 1.08;
      const ring: Vec2[] = [point(0.07, a)];
      for (let j = 0; j <= 4; j++) ring.push(point(r, a + ((e - a) * j) / 4));
      ring.push(point(0.07, e));
      steps.push({ ring: ccw(ring), top: (i + 1) * riser, kind: i === n - 1 ? 'landing' : 'tread', front: [point(0.07, a), point(r, a)] });
      line.push({ p: point(r * 0.62, a + (da * k) / 2), h: (i + 1) * riser });
      outer.push({ p: point(r - 0.03, a + (da * k) / 2), h: (i + 1) * riser });
    }
    sides.push({ path: outer, out: { x: 0, y: 0 } });
    footprint = [];
    for (let i = 0; i < 36; i++) footprint.push(point(r + 0.05, (i / 36) * Math.PI * 2));
    const end = a0 + da * n * k;
    arrival = [point(0.07, end), point(r, end)];
  } else if (s.shape === 'straight') {
    flight({ u: 0, w: 0 }, 0, n - 1, 0);
    const run = (n - 1) * t;
    footprint = ccw([at(0, -half), at(run, -half), at(run, half), at(0, half)]);
    arrival = [at(run, -half), at(run, half)];
  } else if (s.shape === 'U') {
    const well = s.well ?? 0.1;
    const first = Math.floor((n - 1) / 2);
    const second = n - 1 - first - 1;
    flight({ u: 0, w: 0 }, 0, first, 0);
    const run = first * t;
    const wide = s.width * 2 + well;
    const h = (first + 1) * riser;
    steps.push({
      ring: ccw([at(run, -half), at(run + s.width, -half), at(run + s.width, -half + wide), at(run, -half + wide)]),
      top: h,
      kind: 'landing',
      front: [at(run, -half), at(run, half)],
    });
    line.push({ p: at(run + half, 0), h }, { p: at(run + half, s.width + well), h });
    sides.push({ path: [{ p: at(run + s.width, -half), h }, { p: at(run + s.width, -half + wide), h }], out: f });
    sides.push({ path: [{ p: at(run, half), h }, { p: at(run, half + well), h }], out: mul(f, -1) });
    flight({ u: run, w: s.width + well }, 2, second, h);
    const deep = run + s.width;
    footprint = ccw([at(Math.min(0, run - second * t), -half), at(deep, -half), at(deep, -half + wide), at(Math.min(0, run - second * t), -half + wide)]);
    arrival = [at(run - second * t, half + well), at(run - second * t, half + well + s.width)];
  } else {
    // L-shaped, with a landing or with winding steps in the corner.
    const winders = s.shape === 'winder' ? 3 : 1;
    const left = n - 1 - winders;
    const first = Math.max(1, Math.round(left * 0.5));
    const second = Math.max(1, left - first);
    flight({ u: 0, w: 0 }, 0, first, 0);
    const run = first * t;
    if (winders === 1) {
      const h = (first + 1) * riser;
      steps.push({ ring: ccw([at(run, -half), at(run + s.width, -half), at(run + s.width, half), at(run, half)]), top: h, kind: 'landing', front: [at(run, -half), at(run, half)] });
      line.push({ p: at(run + half, 0), h });
    } else {
      // Three wedges around the inner corner.
      const inner = at(run, half);
      const cuts = [at(run, -half), at(run + s.width * 0.577, -half), at(run + s.width, -half), at(run + s.width, half - s.width * 0.577), at(run + s.width, half)];
      const rings: Vec2[][] = [
        [inner, cuts[0]!, cuts[1]!],
        [inner, cuts[1]!, cuts[2]!, cuts[3]!],
        [inner, cuts[3]!, cuts[4]!],
      ];
      rings.forEach((ring, i) => steps.push({ ring: ccw(ring), top: (first + 1 + i) * riser, kind: 'tread', front: [inner, ring[1]!] }));
      line.push({ p: at(run + half * 0.8, -half * 0.1), h: (first + 2) * riser });
    }
    const h = (first + winders) * riser;
    sides.push({ path: [{ p: at(run, -half), h }, { p: at(run + s.width, -half), h }], out: mul(l, -k) });
    sides.push({ path: [{ p: at(run + s.width, -half), h }, { p: at(run + s.width, half), h }], out: f });
    flight({ u: run + half, w: half }, 1, second, h);
    const top = half + second * t;
    footprint = subtract(unionRings([
      [at(0, -half), at(run + s.width, -half), at(run + s.width, half), at(0, half)],
      [at(run, -half), at(run + s.width, -half), at(run + s.width, top), at(run, top)],
    ]), [])[0]?.outer ?? [];
    arrival = [at(run, top), at(run + s.width, top)];
  }
  line.push({ p: { x: (arrival[0].x + arrival[1].x) / 2, y: (arrival[0].y + arrival[1].y) / 2 }, h: rise });

  // The hole above: every step with less than about 2.1 m of headroom, taken as the whole stair after the first few steps.
  let hole = footprint;
  if (s.shape === 'straight') {
    const free = Math.max(0, Math.min(n - 3, Math.floor((rise - 2.2 - 0.15) / riser)));
    hole = ccw([at(free * t, -half), at((n - 1) * t, -half), at((n - 1) * t, half), at(free * t, half)]);
  }
  return { steps, riser, rise, footprint, void: hole, line, sides, arrival };
}

/** Builds the stair with its foot at height `y`. `keep` decides which sides get a guard. */
export function buildStair(b: MeshBuilder, s: Stair, layout: StairLayout, y: number, keep: (side: StairLayout['sides'][number]) => boolean): void {
  const tt = s.structure === 'solid' ? 0.03 : 0.06;
  const r = layout.riser;
  for (const [i, st] of layout.steps.entries()) {
    const top = y + st.top;
    const nose = 0.025;
    const [f0, f1] = st.front;
    const e = Math.hypot(f1.x - f0.x, f1.y - f0.y) || 1;
    // Direction of climb at this step: away from its front edge, into its ring.
    let g: Vec2 = { x: -(f1.y - f0.y) / e, y: (f1.x - f0.x) / e };
    const mx = st.ring.reduce((a, p) => a + p.x, 0) / st.ring.length - (f0.x + f1.x) / 2;
    const my = st.ring.reduce((a, p) => a + p.y, 0) / st.ring.length - (f0.y + f1.y) / 2;
    if (g.x * mx + g.y * my < 0) g = mul(g, -1);

    b.slot('tread');
    const isFront = (p: Vec2) => Math.hypot(p.x - f0.x, p.y - f0.y) < 1e-4 || Math.hypot(p.x - f1.x, p.y - f1.y) < 1e-4;
    const ring = s.shape === 'spiral' || s.shape === 'winder' ? st.ring : st.ring.map((p) => (isFront(p) ? mad(p, g, -nose) : p));
    prism(b, ring, top - tt, top, Math.atan2(g.y, g.x) + Math.PI / 2);
    if (s.structure === 'solid') {
      b.slot('riser');
      const last = i === layout.steps.length - 1;
      const under = Math.max(y, top - tt - r - 0.16 - (st.kind === 'landing' ? 0 : 0.02));
      void last;
      prism(b, st.ring, under, top - tt, Math.atan2(g.y, g.x) + Math.PI / 2);
    }
  }
  if (s.shape === 'spiral') {
    b.slot('stringer');
    const c = s.position;
    b.cylinder(c.x, y, -c.y, 0.07, layout.rise + 1.05, { seg: 24, bevel: 0.01 });
  } else if (s.structure === 'stringer') {
    b.slot('stringer');
    for (const sd of layout.sides) {
      const inset = 0.04;
      const pts = sd.path.map((q): Vec3 => [q.p.x - sd.out.x * inset, y + q.h - tt - 0.14, -(q.p.y - sd.out.y * inset)]);
      for (let i = 0; i + 1 < pts.length; i++) b.bar(extend(pts[i]!, pts[i + 1]!, -0.12), extend(pts[i + 1]!, pts[i]!, -0.12), 0.05, 0.24);
    }
  }
  if (s.railing !== 'none') {
    for (const sd of layout.sides) {
      if (!keep(sd)) continue;
      const inset = 0.05;
      buildRailing(b, sd.path.map((q): Vec3 => [q.p.x - sd.out.x * inset, y + q.h, -(q.p.y - sd.out.y * inset)]), { style: s.railing, height: 0.95 });
    }
  }
}

const extend = (a: Vec3, b: Vec3, d: number): Vec3 => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
  return [a[0] + ((b[0] - a[0]) / l) * d, a[1] + ((b[1] - a[1]) / l) * d, a[2] + ((b[2] - a[2]) / l) * d];
};

/** Upright prism over a plan outline, with the texture's grain turned to `grain` radians. */
export function prism(b: MeshBuilder, ring: readonly Vec2[], y0: number, y1: number, grain = 0, holes: readonly (readonly Vec2[])[] = []): void {
  const c = Math.cos(grain);
  const s = Math.sin(grain);
  const uv = (p: Vec2): Vec2 => ({ x: p.x * c + p.y * s, y: -p.x * s + p.y * c });
  b.face(ring, holes, (p) => [p.x, y1, -p.y], [0, 1, 0], uv);
  b.face(ring, holes, (p) => [p.x, y0, -p.y], [0, -1, 0], uv);
  const walls = (r: readonly Vec2[], outward: boolean) => {
    const list = outward ? ccw(r) : ccw(r).reverse();
    for (let i = 0; i < list.length; i++) {
      const p = list[i]!;
      const q = list[(i + 1) % list.length]!;
      const l = Math.hypot(q.x - p.x, q.y - p.y);
      if (l < 1e-5) continue;
      b.quad([p.x, y0, -p.y], [q.x, y0, -q.y], [q.x, y1, -q.y], [p.x, y1, -p.y], [
        { x: 0, y: y0 }, { x: l, y: y0 }, { x: l, y: y1 }, { x: 0, y: y1 },
      ]);
    }
  };
  walls(ring, true);
  for (const h of holes) walls(h, false);
}

export function stairMaterials(s: Stair): Record<string, MaterialRef> {
  return {
    tread: s.treadMaterial,
    riser: s.riserMaterial,
    stringer: s.railingMaterial ?? 'black-metal',
    ...railingMaterials(s.railing, s.railingMaterial),
  };
}

/** Sizes a stair to climb a height comfortably: riser near 165 mm, 2R + T near 600 to 640 mm. */
export function comfortableStair(rise: number, run?: number): { steps: number; tread: number } {
  const steps = Math.max(3, Math.round(rise / 0.165));
  const riser = rise / steps;
  const tread = Math.min(0.3, Math.max(0.25, 0.62 - 2 * riser));
  if (run && (steps - 1) * tread > run) return { steps, tread: Math.max(0.23, run / (steps - 1)) };
  return { steps, tread: Math.round(tread * 200) / 200 };
}

export { orientedRect, region };
