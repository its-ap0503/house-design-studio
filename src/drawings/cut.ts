import { type HouseContext, resolveRef, roofBase } from '@/build/house';
import type { Chunk } from '@/build/parts';
import { roofShape } from '@/build/roofs';
import { stairLayout } from '@/build/stairs';
import { GROUND_USES, slabTop } from '@/build/support';
import { material } from '@/catalog/materials';
import { openingShape } from '@/catalog/openings';
import { topSlabOf } from '@/geometry/level';
import { type Region, ccw, offsetRing, orientedRect, region, rectRing, subtract, unionRegions } from '@/geometry/polygon';
import { roofBreaks, roofHeightAt } from '@/geometry/roof';
import { dist, dot, fromAngle, lerp2, mad, norm, perp, rad, sub } from '@/geometry/vec';
import type { Id, Vec2, Wall } from '@/model/types';
import type { HatchKind } from './prims';

/** What a cut surface is made of, which decides its hatch. */
export type CutKind = 'masonry' | 'block' | 'stone' | 'concrete' | 'timber' | 'insulated' | 'board' | 'glass' | 'finish' | 'roof' | 'fill' | 'earth' | 'water' | 'metal';

export interface CutPiece {
  kind: CutKind;
  /** In the picture plane: x along the cut, y height above ground. */
  region: Region;
  id: Id | null;
}

export const CUT_HATCH: Record<CutKind, { hatch: HatchKind; spacing: number }> = {
  masonry: { hatch: 'diagonal', spacing: 1.3 }, block: { hatch: 'cross', spacing: 1.8 }, stone: { hatch: 'gravel', spacing: 1.6 }, concrete: { hatch: 'concrete', spacing: 1.1 }, timber: { hatch: 'timber', spacing: 0.7 },
  insulated: { hatch: 'insulation', spacing: 1.6 }, board: { hatch: 'diagonal', spacing: 0.8 }, glass: { hatch: 'none', spacing: 1 }, finish: { hatch: 'none', spacing: 1 }, roof: { hatch: 'diagonal', spacing: 0.9 },
  fill: { hatch: 'gravel', spacing: 1.8 }, earth: { hatch: 'earth', spacing: 2 }, water: { hatch: 'water', spacing: 1.6 }, metal: { hatch: 'solid', spacing: 1 },
};

export interface CutLine {
  /** Point at x = 0. */
  origin: Vec2;
  /** Unit vector to the right of the picture. */
  right: Vec2;
}

export interface HouseCut {
  pieces: CutPiece[];
  /** Ground surface outside and below the house. */
  ground: number;
}

/** Stretches of a cut line inside a plan region. */
export function crossRegion(r: Region, o: CutLine): [number, number][] {
  const n = perp(o.right);
  // A hair off the line keeps it from running exactly along an edge.
  const p = mad(o.origin, n, 1.3e-5);
  const xs: number[] = [];
  for (const ring of [r.outer, ...r.holes]) for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const da = dot(sub(a, p), n);
    const db = dot(sub(b, p), n);
    if (da > 0 === db > 0) continue;
    const f = da / (da - db);
    xs.push(dot(sub(a, p), o.right) * (1 - f) + dot(sub(b, p), o.right) * f);
  }
  xs.sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1]! - xs[i]! > 1e-4) out.push([xs[i]!, xs[i + 1]!]);
  return out;
}

const wallKind = (w: Wall): CutKind => {
  const a = w.assembly;
  if (w.role === 'glass' || a.startsWith('glass')) return 'glass';
  if (a.startsWith('aac')) return 'block';
  if (a.startsWith('concrete')) return 'concrete';
  if (a.startsWith('stone') || a.startsWith('laterite')) return 'stone';
  if (a.startsWith('timber')) return 'insulated';
  if (a.startsWith('stud')) return 'board';
  return 'masonry';
};

const box = (u0: number, u1: number, y0: number, y1: number): Region => region(rectRing(u0, y0, u1, y1));

/** Depth of the walls' foundation below ground when no footings are drawn, m. */
const FOUND = 1.05;
const SCREED = 0.05;

/** Everything solid that a vertical plane cuts through. */
export function cutHouse(ctx: HouseContext, cut: CutLine): HouseCut {
  const { project, levels, geoms } = ctx;
  const out: CutPiece[] = [];
  const add = (kind: CutKind, regions: readonly Region[], id: Id | null = null): void => {
    for (const r of regions) if (r.outer.length >= 3) out.push({ kind, region: r, id });
  };
  const footings = ctx.byKind.footing.some((e) => !e.hidden);
  const at = (u: number): Vec2 => mad(cut.origin, cut.right, u);
  const along = (p: Vec2): number => dot(sub(p, cut.origin), cut.right);

  levels.forEach((level, i) => {
    const geom = geoms[i]!;
    const elev = level.elevation;
    for (const g of geom.groups) {
      const walls = [...new Set(g.faces.map((f) => f.wallId))].map((id) => geom.walls.get(id)!).filter((w) => w && !w.wall.hidden);
      const first = walls[0];
      if (!first || first.wall.role === 'divider') continue;
      const spans = g.solid.flatMap((r) => crossRegion(r, cut));
      const holes: Region[] = [];
      const lintels: Region[] = [];
      for (const w of walls) for (const o of w.openings) {
        if (o.hidden) continue;
        const c = mad(w.wall.a, w.dir, o.t);
        const shape = openingShape(o);
        const turn = dot(w.dir, cut.right);
        const plan = region(orientedRect(c, o.width, w.wall.thickness + 0.04, Math.atan2(w.dir.y, w.dir.x)));
        for (const [a, b] of crossRegion(plan, cut)) {
          if (Math.abs(turn) > 0.9) {
            const uc = along(c);
            holes.push(region(ccw(shape.map((q) => ({ x: uc + q.x * Math.sign(turn), y: elev + q.y })))));
            continue;
          }
          // Height of the opening where the cut passes through it.
          const t = dot(sub(at((a + b) / 2), c), w.dir);
          const ys: number[] = [];
          for (let k = 0; k < shape.length; k++) {
            const p = shape[k]!;
            const q = shape[(k + 1) % shape.length]!;
            if (p.x > t !== q.x > t) ys.push(p.y + ((t - p.x) * (q.y - p.y)) / (q.x - p.x));
          }
          if (ys.length < 2) continue;
          const lo = Math.min(...ys);
          const hi = Math.max(...ys);
          holes.push(box(a - 0.01, b + 0.01, elev + (lo < 0.03 ? -0.01 : lo), elev + hi));
          if (o.height + o.sill < geom.clearHeight - 0.25 && ['masonry', 'block', 'stone'].includes(wallKind(w.wall))) lintels.push(box(a + 0.02, b - 0.02, elev + hi, elev + hi + 0.15));
        }
      }
      // The wall type may differ along one group, so each stretch asks the wall it runs through.
      for (const [a, b] of spans) {
        const m = at((a + b) / 2);
        const own = walls.reduce((s, w) => (gapTo(w.wall, m) < gapTo(s.wall, m) ? w : s));
        const kind = wallKind(own.wall);
        const y0 = elev + g.base;
        const y1 = y0 + g.height;
        const body = subtract([box(a, b, y0, y1)], [...holes, ...lintels]);
        const clipped = lintels.length ? intersectSpan(lintels, a, b) : [];
        add('concrete', clipped, own.wall.id);
        add(kind, body, own.wall.id);
        // Plinth wall and foundation.
        if (i === 0 && g.base < 0.01 && !['glass', 'board'].includes(kind) && own.wall.role !== 'parapet' && b - a < 1.2) {
          if (footings) add(kind, [box(a, b, -0.35, y0)], own.wall.id);
          else {
            const deep = own.wall.role === 'exterior' || own.wall.structural ? FOUND : 0.45;
            const base = kind === 'concrete' ? 'concrete' : kind === 'stone' ? 'stone' : 'masonry';
            add(base, [box(a, b, -deep + 0.3, y0), box(a - 0.11, b + 0.11, -deep + 0.15, -deep + 0.3)], own.wall.id);
            add('concrete', [box(a - 0.26, b + 0.26, -deep, -deep + 0.15)], own.wall.id);
          }
        }
      }
    }
  });

  // Floor plates.
  for (let i = 0; i <= levels.length; i++) {
    const top = i === levels.length;
    const level = top ? levels[i - 1] : levels[i];
    if (!level) continue;
    const y1 = top ? level.elevation + level.height : level.elevation;
    const spans = (ctx.slabs[i] ?? []).flatMap((r) => crossRegion(r, cut));
    if (i === 0) {
      for (const [a, b] of spans) {
        add('finish', [box(a, b, y1 - SCREED, y1)]);
        add('concrete', [box(a, b, y1 - SCREED - 0.1, y1 - SCREED)]);
        if (y1 - SCREED - 0.1 > 0.05) add('fill', [box(a, b, 0, y1 - SCREED - 0.1)]);
      }
      continue;
    }
    const t = top ? topSlabOf(project) : level.slab;
    const over = top ? [] : geoms[i]!.footprint.flatMap((r) => crossRegion(r, cut));
    for (const [a, b] of spans) {
      add('concrete', [box(a, b, y1 - t, y1 - (over.length ? SCREED : 0))]);
      const dry = over.map(([p, q]): [number, number] => [Math.max(a, p), Math.min(b, q)]).filter(([p, q]) => q - p > 0.01);
      for (const [p, q] of dry) add('finish', [box(p, q, y1 - SCREED, y1)]);
      if (over.length) add('finish', subtract([box(a, b, y1 - SCREED, y1)], dry.map(([p, q]) => box(p, q, y1 - 1, y1 + 1))));
    }
  }

  for (const s of ctx.byKind.slab) {
    if (s.hidden) continue;
    const y1 = slabTop(project, s);
    const spans = crossRegion(region(ccw(s.polygon), s.holes), cut);
    const timber = material(resolveRef(project, s.material), project).category === 'wood';
    for (const [a, b] of spans) {
      if (s.use === 'pool' || s.use === 'pond') {
        const depth = s.depth ?? (s.use === 'pool' ? 1.4 : 0.5);
        const w = s.use === 'pool' ? 0.2 : 0.1;
        add('concrete', subtract([box(a - w, b + w, -depth - w, y1 + 0.03)], [box(a, b, -depth, y1 + 1)]), s.id);
        add('water', [box(a, b, -depth, y1 - 0.08)], s.id);
      } else if (GROUND_USES.has(s.use)) {
        if (s.use === 'paving' || s.use === 'driveway') {
          add('finish', [box(a, b, y1 - 0.05, y1)], s.id);
          add('concrete', [box(a, b, Math.min(-0.05, y1 - 0.15), y1 - 0.05)], s.id);
        } else if (y1 > 0.1) add('fill', [box(a, b, 0, y1)], s.id);
      } else {
        const y0 = y1 - s.thickness;
        add(timber && s.use === 'deck' ? 'timber' : 'concrete', [box(a, b, y0, y1)], s.id);
        if ((s.use === 'porch' || s.use === 'deck') && y0 > 0.04 && y0 < 1.2) add('fill', [box(a, b, 0, y0)], s.id);
      }
    }
  }

  for (const r of ctx.byKind.roof) if (!r.hidden) {
    const base = roofBase(ctx, r);
    if (r.style === 'flat' || r.pitch < 0.5) {
      const poly = ccw(r.polygon);
      const outline = r.overhang > 0.01 ? offsetRing(poly, r.overhang) : poly;
      const t = Math.max(topSlabOf(project), r.thickness);
      if (r.overhang > 0.01) for (const q of subtract([region(outline)], [region(poly)])) for (const [a, b] of crossRegion(q, cut)) add('concrete', [box(a, b, base - t, base)], r.id);
      const h = r.parapet ?? 0;
      const th = Math.min(0.15, 0.04 + h * 0.25);
      if (h > 0.02) {
        const inner = offsetRing(outline, -th);
        if (inner.length >= 3) for (const q of subtract([region(outline)], [region(inner)])) for (const [a, b] of crossRegion(q, cut)) {
          add(h > 0.3 ? 'masonry' : 'concrete', [box(a, b, base, base + h)], r.id);
          add('concrete', [box(a - 0.025, b + 0.025, base + h, base + h + 0.05)], r.id);
        }
      }
      // Screed laid to falls with waterproofing.
      const bare = subtract([region(poly)], [...ctx.voids[ctx.voids.length - 1]!]);
      for (const q of bare) for (const [a, b] of crossRegion(q, cut)) add('finish', [box(a + (h > 0.02 && r.overhang < 0.01 ? th : 0), b - (h > 0.02 && r.overhang < 0.01 ? th : 0), base, base + 0.09)], r.id);
      continue;
    }
    const shape = roofShape(r, base);
    const plates: Region[] = [];
    for (const p of shape.planes) {
      const o = p.points[0]!;
      const h = (q: Vec2): number => o.h + dot(sub(q, o), p.up) * p.slope;
      for (const [a, b] of crossRegion(region(ccw(p.points)), cut)) {
        const [ha, hb] = [h(at(a)), h(at(b))];
        const e = 0.004;
        const slope = (hb - ha) / (b - a);
        plates.push(region(ccw([{ x: a - e, y: ha - e * slope }, { x: b + e, y: hb + e * slope }, { x: b + e, y: hb + e * slope + r.thickness }, { x: a - e, y: ha - e * slope + r.thickness }])));
      }
    }
    add('roof', unionRegions(plates), r.id);
    // Gable walls that stand on the house's outline.
    const inner = offsetRing(shape.polygon, -0.003);
    if (inner.length === shape.polygon.length) shape.polygon.forEach((p, i) => {
      const q = shape.polygon[(i + 1) % shape.polygon.length]!;
      const d = norm(sub(q, p));
      const strip = [p, q, mad(q, perp(d), 0.115), mad(p, perp(d), 0.115)];
      const near = (v: Vec2): Vec2 => inner.reduce((s, w) => (dist(w, v) < dist(s, v) ? w : s));
      const cuts = roofBreaks(shape.planes, near(p), near(q));
      const high = Math.max(...cuts.map((k) => (roofHeightAt(shape.planes, lerp2(near(p), near(q), Math.min(0.999, Math.max(0.001, k)))) ?? base) - base));
      if (high < 0.05) return;
      for (const [a, b] of crossRegion(region(ccw(strip)), cut)) {
        if (b - a > 1) {
          // The cut runs along the gable.
          const pts: Vec2[] = [{ x: a, y: base }, { x: b, y: base }];
          for (const k of [...cuts].sort((x, y) => (along(lerp2(p, q, y)) - along(lerp2(p, q, x))))) pts.push({ x: along(lerp2(p, q, k)), y: Math.max(base, roofHeightAt(shape.planes, lerp2(near(p), near(q), Math.min(0.999, Math.max(0.001, k)))) ?? base) });
          add('masonry', [region(ccw(pts))], r.id);
          continue;
        }
        const y = roofHeightAt(shape.planes, at((a + b) / 2));
        if (y !== null && y > base + 0.03) add('masonry', [box(a, b, base, y)], r.id);
      }
    });
  }

  for (const s of ctx.byKind.stair) {
    if (s.hidden) continue;
    const level = levels.find((l) => l.id === s.levelId) ?? levels[0]!;
    const l = stairLayout(s, s.rise ?? level.height);
    const y = s.rise !== undefined && !geoms.find((g) => g.level.id === s.levelId)?.footprint.length ? 0 : level.elevation;
    const slabs: Region[] = [];
    const waist = s.structure === 'solid' ? 0.15 : 0.05;
    for (const st of l.steps) {
      const f = perp(norm(sub(st.front[1], st.front[0])));
      const mid = st.ring.reduce((q, p) => ({ x: q.x + p.x / st.ring.length, y: q.y + p.y / st.ring.length }), { x: 0, y: 0 });
      const climb = dot(sub(mid, st.front[0]), f) > 0 ? f : { x: -f.x, y: -f.y };
      const lean = dot(climb, cut.right);
      for (const [a, b] of crossRegion(region(st.ring), cut)) {
        const top = y + st.top;
        if (st.kind === 'landing' || s.structure !== 'solid') slabs.push(box(a, b, top - waist, top));
        else if (Math.abs(lean) < 0.3) slabs.push(box(a, b, Math.max(y, top - l.riser / 2 - waist), top));
        else {
          const [lo, hi] = [Math.max(y, top - l.riser - waist), Math.max(y, top - waist)];
          slabs.push(region(ccw(lean > 0 ? [{ x: a - 0.002, y: lo }, { x: b + 0.002, y: hi }, { x: b + 0.002, y: top }, { x: a - 0.002, y: top }] : [{ x: a - 0.002, y: hi }, { x: b + 0.002, y: lo }, { x: b + 0.002, y: top }, { x: a - 0.002, y: top }])));
        }
      }
    }
    add(s.structure === 'solid' ? 'concrete' : material(resolveRef(project, s.treadMaterial), project).category === 'wood' ? 'timber' : 'concrete', unionRegions(slabs), s.id);
  }

  for (const c of ctx.byKind.column) {
    if (c.hidden) continue;
    const level = levels.find((l) => l.id === c.levelId) ?? levels[0]!;
    const geom = geoms.find((g) => g.level.id === c.levelId)!;
    const plan = c.shape === 'round' ? region(Array.from({ length: 24 }, (_, k) => mad(c.position, fromAngle((k * Math.PI) / 12), c.width / 2))) : region(orientedRect(c.position, c.width, c.depth, rad(c.rotation)));
    for (const [a, b] of crossRegion(plan, cut)) {
      const y0 = c.decorative ? 0 : levels[0] === level ? -0.35 : level.elevation;
      add(c.shape === 'steel' ? 'metal' : 'concrete', [box(a, b, y0, c.decorative ? level.elevation + geom.clearHeight : level.elevation + level.height)], c.id);
    }
  }
  for (const b of ctx.byKind.beam) {
    if (b.hidden) continue;
    const level = levels.find((l) => l.id === b.levelId) ?? levels[0]!;
    const d = norm(sub(b.b, b.a));
    const plan = region(orientedRect(lerp2(b.a, b.b, 0.5), dist(b.a, b.b), b.width, Math.atan2(d.y, d.x)));
    const y1 = b.position === 'plinth' ? level.elevation - level.slab : level.elevation + level.height;
    for (const [p, q] of crossRegion(plan, cut)) add(b.shape === 'steel' ? 'metal' : 'concrete', [box(p, q, y1 - b.depth, y1)], b.id);
  }
  for (const f of ctx.byKind.footing) {
    if (f.hidden) continue;
    for (const [a, b] of crossRegion(region(orientedRect(f.position, f.width, f.length, rad(f.rotation))), cut)) {
      const y0 = -f.founding;
      add('concrete', [box(a, b, y0, y0 + (f.shape === 'pad' ? Math.max(0.15, f.depth * 0.45) : f.depth)), box(a - 0.075, b + 0.075, y0 - 0.075, y0)], f.id);
      if (f.shape === 'pad') {
        const m = (a + b) / 2;
        const lo = y0 + Math.max(0.15, f.depth * 0.45);
        add('concrete', [region([{ x: a, y: lo }, { x: b, y: lo }, { x: Math.min(b, m + 0.22), y: y0 + f.depth }, { x: Math.max(a, m - 0.22), y: y0 + f.depth }])], f.id);
      }
      const c = ctx.byKind.column.find((q) => q.id === f.columnId);
      if (c) for (const [p, q] of crossRegion(region(orientedRect(c.position, c.width, c.depth, rad(c.rotation))), cut)) add('concrete', [box(p, q, y0 + f.depth, 0)], f.id);
    }
  }
  return { pieces: merge(out), ground: 0 };
}

/** Wins where two materials claim the same place, strongest first. */
const RANK: CutKind[] = ['metal', 'concrete', 'glass', 'timber', 'roof', 'stone', 'masonry', 'block', 'insulated', 'board', 'finish', 'water', 'fill', 'earth'];

/** Melts pieces of one material together and gives overlaps to the stronger one, as columns run through walls. */
function merge(pieces: CutPiece[]): CutPiece[] {
  const out: CutPiece[] = [];
  const taken: Region[] = [];
  for (const kind of RANK) {
    const mine = pieces.filter((p) => p.kind === kind);
    if (!mine.length) continue;
    let all = unionRegions(mine.map((p) => p.region));
    if (taken.length) all = subtract(all, taken);
    for (const r of all) out.push({ kind, region: r, id: mine.length === 1 ? mine[0]!.id : null });
    taken.push(...all);
  }
  return out;
}

const gapTo = (w: Wall, p: Vec2): number => {
  const d = norm(sub(w.b, w.a));
  const t = Math.max(0, Math.min(dist(w.a, w.b), dot(sub(p, w.a), d)));
  return dist(p, mad(w.a, d, t)) - w.thickness / 2;
};

const intersectSpan = (list: Region[], a: number, b: number): Region[] => list.filter((r) => {
  const xs = r.outer.map((p) => p.x);
  return Math.max(...xs) > a && Math.min(...xs) < b;
});

/** Outlines of thin things in the cut: frames, railings, dropped ceilings. Pairs of points in the picture plane. */
export function sliceMeshes(ctx: HouseContext, chunks: readonly Chunk[], cut: CutLine): { pts: Vec2[]; closed: boolean }[] {
  const n = perp(cut.right);
  const segs: [Vec2, Vec2][] = [];
  const slice = (p: Float32Array, idx: Uint32Array, m: readonly number[] | null): void => {
    const nv = p.length / 3;
    const q = new Float64Array(nv * 3);
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < nv; i++) {
      const [x, y, z] = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
      const X = m ? m[0]! * x + m[4]! * y + m[8]! * z + m[12]! : x;
      const Y = m ? m[1]! * x + m[5]! * y + m[9]! * z + m[13]! : y;
      const Z = m ? m[2]! * x + m[6]! * y + m[10]! * z + m[14]! : z;
      const d = (X - cut.origin.x) * n.x + (-Z - cut.origin.y) * n.y - 1.7e-5;
      q[i * 3] = (X - cut.origin.x) * cut.right.x + (-Z - cut.origin.y) * cut.right.y;
      q[i * 3 + 1] = Y;
      q[i * 3 + 2] = d;
      if (d < lo) lo = d;
      if (d > hi) hi = d;
    }
    if (lo > 0 || hi < 0) return;
    for (let t = 0; t < idx.length; t += 3) {
      const pts: Vec2[] = [];
      for (let e = 0; e < 3; e++) {
        const i = idx[t + e]! * 3;
        const j = idx[t + ((e + 1) % 3)]! * 3;
        if (q[i + 2]! > 0 === q[j + 2]! > 0) continue;
        const f = q[i + 2]! / (q[i + 2]! - q[j + 2]!);
        pts.push({ x: q[i]! + (q[j]! - q[i]!) * f, y: q[i + 1]! + (q[j + 1]! - q[i + 1]!) * f });
      }
      if (pts.length === 2 && dist(pts[0]!, pts[1]!) > 1e-4) segs.push([pts[0]!, pts[1]!]);
    }
  };
  for (const c of chunks) {
    for (const p of c.parts) {
      const e = p.entityId ? ctx.project.entities[p.entityId] : undefined;
      if (p.cls === 'ceiling' || (p.cls === 'railing' && !(e?.kind === 'railing' && e.use !== 'railing'))) slice(p.mesh.positions, p.mesh.indices, null);
    }
    for (const i of c.instances) if (i.cls === 'opening') for (const p of i.parts) slice(p.positions, p.indices, i.matrix);
  }
  return link(segs);
}

/** Joins loose segments into rings and open lines. */
function link(segs: [Vec2, Vec2][]): { pts: Vec2[]; closed: boolean }[] {
  const key = (p: Vec2): string => `${Math.round(p.x * 5000)},${Math.round(p.y * 5000)}`;
  const nodes = new Map<string, number[]>();
  segs.forEach(([a, b], i) => {
    for (const p of [a, b]) {
      const k = key(p);
      const l = nodes.get(k);
      if (l) l.push(i);
      else nodes.set(k, [i]);
    }
  });
  const used = new Uint8Array(segs.length);
  const out: { pts: Vec2[]; closed: boolean }[] = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const pts = [segs[i]![0], segs[i]![1]];
    for (const back of [false, true]) for (;;) {
      const end = back ? pts[0]! : pts[pts.length - 1]!;
      const next = nodes.get(key(end))?.find((j) => !used[j]);
      if (next === undefined) break;
      used[next] = 1;
      const [a, b] = segs[next]!;
      const p = key(a) === key(end) ? b : a;
      if (back) pts.unshift(p);
      else pts.push(p);
    }
    const closed = pts.length > 3 && key(pts[0]!) === key(pts[pts.length - 1]!);
    if (closed) pts.pop();
    const clean = pts.filter((p, k) => {
      if (!closed && (k === 0 || k === pts.length - 1)) return true;
      const a = pts[(k + pts.length - 1) % pts.length]!;
      const b = pts[(k + 1) % pts.length]!;
      return Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) > 1e-7;
    });
    if (clean.length >= 2) out.push({ pts: clean, closed });
  }
  return out;
}
