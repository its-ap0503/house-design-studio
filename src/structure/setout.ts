import { type HouseContext, houseContext } from '@/build/house';
import { convexOverlap, orientedRect, pointInRegion } from '@/geometry/polygon';
import { add, deg, dist, dot, fromAngle, mad, mul, norm, perp, rad, sub } from '@/geometry/vec';
import { newId } from '@/model/ids';
import type { Beam, Column, Entity, Footing, Id, Project, Slab, Vec2 } from '@/model/types';
import { framed } from './area';
import { designFrame, driftOf, feetOf, solveHouse, type Solved } from './analyse';
import { CODES } from './codes';
import { type FootForce, designFooting, padSize } from './footings';
import { type FramePlan, type PlannedColumn, planFrame } from './layout';
import { along, onLine } from './lines';
import { STEEL_SECTIONS } from './materials';
import { designSlabs } from './slabs';

/*
 * Turns the plan of a frame into columns, beams and footings of the project, then makes them just large enough. Members that were
 * drawn or changed by hand are kept as they are.
 */

const step = (x: number, by: number): number => Math.round(Math.ceil(x / by - 1e-6) * by * 1000) / 1000;

/** Steps in which beams and columns grow. A house of few sizes needs few moulds and leaves less to mix up on site. */
const paceOf = (p: Project): number => (p.structure.sizes === 'exact' ? 0.05 : 0.1);

/** Everything that the structure depends on and that is not part of it, boiled down to one short text. */
export function houseMark(project: Project): string {
  let h = 5381;
  const eat = (s: string): void => {
    for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  };
  for (const l of project.levels) eat(`${l.elevation.toFixed(2)},${l.height.toFixed(2)},${l.slab.toFixed(3)};`);
  const parts: string[] = [];
  for (const e of Object.values(project.entities)) {
    if (e.kind === 'wall') parts.push(`w${e.levelId}${e.a.x.toFixed(2)},${e.a.y.toFixed(2)},${e.b.x.toFixed(2)},${e.b.y.toFixed(2)},${e.role},${e.structural}`);
    else if (e.kind === 'opening') parts.push(`o${e.wallId}${e.t.toFixed(2)},${e.width.toFixed(2)}`);
    else if (e.kind === 'stair') parts.push(`s${e.levelId}${e.position.x.toFixed(2)},${e.position.y.toFixed(2)},${e.rotation},${e.shape},${e.steps}`);
    else if (e.kind === 'slab') parts.push(`t${e.levelId}${e.use}${e.polygon.map((q) => `${q.x.toFixed(2)},${q.y.toFixed(2)}`).join()}`);
    else if (e.kind === 'column' && e.decorative) parts.push(`p${e.levelId}${e.position.x.toFixed(2)},${e.position.y.toFixed(2)},${e.width}`);
  }
  for (const p of parts.sort()) eat(p);
  const { setOutFor: _old, ...s } = project.structure;
  eat(JSON.stringify([project.settings.codes, ...Object.entries(s).sort(([a], [b]) => (a < b ? -1 : 1))]));
  return h.toString(36);
}

/** The project without the members that the app set out itself. */
export function withoutAuto(project: Project): Project {
  const entities: Record<Id, Entity> = {};
  for (const [id, e] of Object.entries(project.entities)) if (!((e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing') && e.auto)) entities[id] = e;
  return { ...project, entities };
}

interface Draft {
  /** `turned`: a steel column whose strong way runs along its wall instead of across. */
  columns: { plan: PlannedColumn; parts: Column[]; w: number; d: number; turned?: boolean }[];
  beams: { beam: Beam; line: string; tried?: { width: number; depth: number; use: number }[] }[];
}

/** Which way is into the house from an outer wall, along the normal of its line. 0 for inner walls. */
function inward(ctx: HouseContext, c: PlannedColumn, n: Vec2): number {
  for (let level = c.to; level >= c.from; level--) {
    const floor = framed(ctx).slabs[level + 1]!;
    const [a, b] = [1, -1].map((k) => floor.some((r) => pointInRegion(mad(c.at, n, k * 0.45), r)));
    if (a !== b) return a ? 1 : -1;
  }
  return 0;
}

/** Puts a column of a given size where it lies flush with the outer face of the walls it stands in. */
function placed(ctx: HouseContext, c: PlannedColumn, w: number, d: number): { position: Vec2; rotation: number } {
  const main = c.lines[0];
  if (!main) return { position: c.at, rotation: 0 };
  let p = c.at;
  // `d` lies across the main line, `w` along it.
  const cross = c.lines.find((l) => Math.abs(dot(l.d, main.d)) < 0.2);
  for (const [l, size] of [[main, d], [cross, w]] as const) {
    if (!l) continue;
    // The wall it stands in, which may lie a little beside the shared line.
    const s = along(l, c.at);
    const here = l.runs.filter((r) => r.level >= c.from && r.level <= c.to && s > r.from - 0.3 && s < r.to + 0.3);
    const wall = here.find((r) => r.kind === 'outside') ?? here[0];
    const side = inward(ctx, c, l.n);
    const thick = wall?.thickness ?? Math.max(0.1, ...l.runs.map((r) => r.thickness));
    p = mad(p, l.n, (wall?.off ?? 0) + (side * Math.max(0, size - thick)) / 2);
  }
  return { position: p, rotation: Math.round(deg(Math.atan2(main.d.y, main.d.x)) * 100) / 100 };
}

/** Gives all storeys of a column its size and place. */
function resize(ctx: HouseContext, c: Draft['columns'][0]): void {
  const at = c.turned ? placed(ctx, c.plan, c.d, c.w) : placed(ctx, c.plan, c.w, c.d);
  if (c.turned) at.rotation = Math.round((at.rotation + 90) * 100) / 100;
  for (const p of c.parts) Object.assign(p, at, { width: c.w, depth: c.d });
}

function draftFrame(ctx: HouseContext, plan: FramePlan): Draft {
  const s = ctx.project.structure;
  const steel = s.system === 'steel-frame';
  const code = ctx.project.settings.codes;
  const first = STEEL_SECTIONS[code];
  const pace = paceOf(ctx.project);
  const columns: Draft['columns'] = [];
  for (const c of plan.columns) {
    // Low houses start with square columns, taller ones with a longer side along the wall.
    const storeys = ctx.levels.length - c.from;
    const w = steel ? first.columns[1]!.width : Math.max(s.columnMin, storeys > 2 ? 0.4 : 0.3);
    const d = steel ? first.columns[1]!.depth : s.columnMin;
    const parts: Column[] = [];
    for (let level = c.from; level <= c.to; level++) parts.push({ id: newId('c'), kind: 'column', levelId: ctx.levels[level]!.id, ...placed(ctx, c, w, d), shape: steel ? 'steel' : 'rect', width: w, depth: d, auto: true });
    columns.push({ plan: c, parts, w, d });
  }
  const beams: Draft['beams'] = plan.beams.map((b) => {
    const a = onLine(b.line, b.from);
    const e = onLine(b.line, b.to);
    const L = b.to - b.from;
    const thick = Math.max(0, ...b.line.runs.map((r) => r.thickness));
    const slab = b.floor === 0 ? 0 : (ctx.levels[b.floor]?.slab ?? 0.15);
    const section = first.beams.find((q) => q.depth >= L / 20) ?? first.beams[first.beams.length - 1]!;
    const beam: Beam = {
      id: newId('b'), kind: 'beam', levelId: ctx.levels[Math.max(0, b.floor - 1)]!.id, a, b: e,
      width: steel && b.floor ? section.width : thick > 0.18 || b.floor === 0 ? 0.23 : 0.2,
      depth: steel && b.floor ? section.depth : b.floor === 0 ? Math.max(0.3, step(L / 14, pace)) : Math.max(0.3, step(Math.max(slab + 0.15, L / 13), pace)),
      shape: steel && b.floor ? 'steel' : 'rect', position: b.floor === 0 ? 'plinth' : 'top', auto: true,
    };
    return { beam, line: `${b.floor}:${plan.lines.indexOf(b.line)}` };
  });
  return { columns, beams };
}

const put = (base: Project, d: Draft): Project => {
  const entities = { ...base.entities };
  for (const c of d.columns) for (const p of c.parts) entities[p.id] = p;
  for (const b of d.beams) entities[b.beam.id] = b.beam;
  return { ...base, entities };
};

/** Storeys that move further than the code allows. */
const swayTooFar = (ctx: HouseContext, solved: Solved): number[] => driftOf(ctx, solved).flatMap((q, i) => (Math.max(q.x, q.y) > q.limit ? [i] : []));

/** Sizes for short beams, width and depth, in the order they are tried. */
const SHORT = [[0.3, 0.3], [0.23, 0.4], [0.3, 0.4], [0.45, 0.2], [0.45, 0.3], [0.3, 0.5], [0.45, 0.4], [0.45, 0.5], [0.45, 0.6]] as const;

/**
 * Short beams do not simply get better when they grow: the stiffer they are, the more an earthquake asks of them. So a few sizes are
 * tried in turn, and the best one stays.
 */
function tryNext(b: Draft['beams'][0], use: number): boolean {
  const e = b.beam;
  const tried = (b.tried ??= []);
  if (tried.length > SHORT.length) return false;
  tried.push({ width: e.width, depth: e.depth, use });
  const next = SHORT[tried.length - 1];
  const best = tried.reduce((p, q) => (q.use < p.use ? q : p));
  const [width, depth] = next ?? [best.width, best.depth];
  if (width === e.width && depth === e.depth) return Boolean(next);
  [e.width, e.depth] = [width, depth];
  return true;
}

/** Makes columns and beams larger until they hold. Returns whether anything changed. */
function grow(ctx: HouseContext, d: Draft): boolean {
  const solved = solveHouse(ctx);
  if (!solved.results.length) return false;
  const found = designFrame(ctx, solved);
  const code = ctx.project.settings.codes;
  const pace = paceOf(ctx.project);
  let more = false;
  const beamOf = new Map(found.beams.map((b) => [b.id, b]));
  const linksColumns = new Set(solved.model.members.filter((m) => m.kind === 'beam' && m.onColumn[0] && m.onColumn[m.onColumn.length - 1] && m.onColumn.length === 2).map((m) => m.id));
  for (const b of [...d.beams]) {
    const r = beamOf.get(b.beam.id);
    if (!r || r.use <= 1.0005) continue;
    const e = b.beam;
    if (e.shape === 'steel') {
      const list = STEEL_SECTIONS[code].beams;
      const next = list[list.findIndex((q) => q.depth === e.depth) + (r.use > 1.6 ? 2 : 1)] ?? list[list.length - 1]!;
      if (next.depth !== e.depth) [e.width, e.depth, more] = [next.width, next.depth, true];
      continue;
    }
    const big = r.use > 1.35 ? 0.1 : 0.05;
    if (r.clear < 2.2) {
      const next = tryNext(b, r.use);
      if (next) more = true;
      else if (linksColumns.has(b.beam.id)) {
        // Better no beam at all than one that breaks first: the slab holds two columns this close together.
        d.beams.splice(d.beams.indexOf(b), 1);
        more = true;
      }
      continue;
    }
    if (e.depth < 0.6 || (e.depth < 0.75 && e.width >= 0.3)) e.depth = step(Math.min(0.75, e.depth + big), pace);
    else if (e.width < 0.45) e.width = e.width < 0.3 ? 0.3 : step(e.width + 0.05, 0.05);
    else if (e.depth < 1) e.depth = step(e.depth + big, pace);
    else continue;
    more = true;
  }
  // Beams in one line look the same, which also makes them easier to cast.
  const lines = new Map<string, number>();
  for (const b of d.beams) if (b.beam.shape === 'rect') lines.set(b.line, Math.max(lines.get(b.line) ?? 0, b.beam.depth));
  for (const b of d.beams) {
    const most = lines.get(b.line);
    if (most !== undefined && b.beam.shape === 'rect' && b.beam.depth < most - 0.101 && dist(b.beam.a, b.beam.b) > 2) {
      b.beam.depth = step(most - 0.1, pace);
      more = true;
    }
  }
  // A house that sways too far gets deeper beams first, then larger columns.
  const loose = swayTooFar(ctx, solved);
  if (loose.length) {
    const soft = d.beams.filter((b) => b.beam.shape === 'rect' && b.beam.depth < 0.45 && loose.some((i) => b.beam.levelId === ctx.levels[i]!.id));
    for (const b of soft) b.beam.depth = step(b.beam.depth + 0.05, pace);
    if (soft.length) more = true;
    if (soft.length < d.beams.length / 6) for (const c of d.columns) {
      if (c.parts[0]!.shape !== 'rect' || (c.w >= 0.75 && c.d >= 0.6)) continue;
      if (c.d >= 0.6 || (c.w < 0.75 && c.w <= c.d + 0.101)) c.w = step(c.w + 0.05, pace);
      else c.d = step(c.d + 0.05, pace);
      resize(ctx, c);
      more = true;
    }
  }
  const columnOf = new Map(found.columns.map((c) => [c.id, c]));
  for (const c of d.columns) {
    const all = c.parts.map((p) => columnOf.get(p.id)).filter((x) => x !== undefined);
    const worst = all.sort((a, b) => b.use - a.use)[0];
    if (!worst || worst.use <= 1.0005) continue;
    if (c.parts[0]!.shape === 'steel') {
      const list = STEEL_SECTIONS[code].columns;
      const next = list[list.findIndex((q) => q.depth === c.d && q.width === c.w) + 1];
      // A rolled column is several times stronger one way than the other, so it is turned before it grows.
      if (!c.turned && worst.worst.mx > worst.worst.my) c.turned = true;
      else if (next) [c.w, c.d] = [next.width, next.depth];
      else continue;
    } else {
      if (c.w >= 1.1 && c.d >= 0.6) continue;
      const big = worst.use > 1.5 ? 0.1 : 0.05;
      const { mx, my } = worst.worst;
      // Longer along the way it bends most. Never slimmer than half as wide as long.
      if ((mx >= my && c.w < 2.2 * c.d) || c.d >= 0.6) c.w = step(c.w + big, pace);
      else c.d = step(c.d + big, pace);
    }
    resize(ctx, c);
    more = true;
  }
  return more;
}

/** Slabs that sag or bend too much get thicker, up to 20 cm. Null when all are fine. */
function thicken(ctx: HouseContext): { levels: Project['levels']; slabs: Record<Id, Slab> } | null {
  const solved = solveHouse(ctx);
  const s = ctx.project.structure;
  const found = designSlabs(ctx, solved.model, solved.loads, CODES[ctx.project.settings.codes], s.concrete, s.steel);
  const levels = ctx.project.levels.map((l) => ({ ...l }));
  const slabs: Record<Id, Slab> = {};
  let more = false;
  for (const d of found) {
    if (d.use <= 1.0005 || d.thickness >= 0.2) continue;
    const t = Math.min(0.2, step(d.thickness * Math.min(1.25, d.use), 0.01));
    if (d.slabId) {
      const e = ctx.project.entities[d.slabId] as Slab;
      if (t > (slabs[e.id]?.thickness ?? e.thickness)) slabs[e.id] = { ...e, thickness: t };
    } else {
      const id = ctx.levels[Math.min(d.floor, ctx.levels.length - 1)]!.id;
      const l = levels.find((q) => q.id === id)!;
      l.slab = Math.max(l.slab, t);
    }
    more = true;
  }
  return more ? { levels, slabs } : null;
}

const footUse = (ctx: HouseContext, feet: Record<Id, FootForce[]>, f: Footing): number => {
  const s = ctx.project.structure;
  return designFooting(CODES[ctx.project.settings.codes], s.concrete, s.steel, s.soil, f, (f.columns ?? []).map((id) => ({ entity: ctx.project.entities[id] as Column, forces: feet[id]! }))).use;
};

interface Pad {
  columns: Column[];
  at: Vec2;
  /** Along its own x and y axis, m. */
  size: [number, number];
  /** Degrees. */
  rotation: number;
  /** Axis along which it was cut short to clear a neighbour. */
  cut?: 0 | 1;
}

/** Longest side of a pad compared to its short side. */
const SLIM = 2.2;

/** Footings under all columns: one pad each, narrower ones where pads would touch, and shared ones where that is not enough. */
export function setFootings(ctx: HouseContext, feet: Record<Id, FootForce[]>, taken: ReadonlySet<Id> = new Set()): Footing[] {
  const { project } = ctx;
  const s = project.structure;
  const code = CODES[project.settings.codes];
  // A little to spare, since the feet settle by a few centimetres when the pads are known.
  const soil = s.soil * 0.92;
  const shapeOf = (n: number, line: boolean): Footing['shape'] => (n === 1 ? 'pad' : line ? 'strip' : 'raft');
  const straight = (columns: readonly Column[]): boolean => {
    const [a, b] = furthest(columns);
    const n = perp(norm(sub(b.position, a.position)));
    return columns.every((c) => Math.abs(dot(sub(c.position, a.position), n)) < 0.6);
  };
  const entity = (p: Pad, depth: number): Footing => ({
    id: newId('f'), kind: 'footing', levelId: ctx.levels[0]!.id, shape: shapeOf(p.columns.length, p.columns.length < 2 || straight(p.columns)), position: p.at, width: p.size[0], length: p.size[1], depth,
    founding: s.foundingDepth, rotation: Math.round(p.rotation * 100) / 100, columns: p.columns.map((c) => c.id), auto: true,
  });
  const design = (f: Footing, columns: readonly Column[]) => designFooting(code, s.concrete, s.steel, soil, f, columns.map((c) => ({ entity: c, forces: feet[c.id]! })));
  const holds = (p: Pad): boolean => design(entity(p, 0.5), p.columns).checks[0]!.use <= 1;

  const pads: Pad[] = Object.keys(feet).filter((id) => !taken.has(id)).map((id) => {
    const c = project.entities[id] as Column;
    const size = padSize(feet[id]!, soil, code.groundBonus, c.width, c.depth);
    return { columns: [c], at: c.position, size: [size, size], rotation: c.rotation };
  });
  const half = (p: Pad, axis: 0 | 1): number => {
    const c = p.columns[0]!;
    return Math.max(0.35, (axis ? c.depth : c.width) / 2 + 0.15);
  };
  /** Cuts a pad short along the axis that points at a neighbour and makes it longer the other way. */
  const cut = (p: Pad, towards: Vec2, reach: number): Pad | null => {
    const u = fromAngle(rad(p.rotation));
    const axis: 0 | 1 = Math.abs(dot(towards, u)) >= Math.abs(dot(towards, perp(u))) ? 0 : 1;
    if (p.columns.length > 1 || (p.cut !== undefined && p.cut !== axis) || reach < half(p, axis)) return null;
    const short = Math.floor((reach * 2) / 0.05 + 1e-6) * 0.05;
    const out: Pad = { ...p, size: [...p.size], cut: axis };
    out.size[axis] = Math.round(short * 100) / 100;
    for (let l = p.size[axis ? 0 : 1]; l <= short * SLIM; l += 0.05) {
      out.size[axis ? 0 : 1] = Math.round(l * 100) / 100;
      if (holds(out)) return out;
    }
    return null;
  };
  const join = (columns: Column[]): Pad => {
    const total = columns.reduce((t, c) => t + feet[c.id]![0]!.load, 0);
    const middle = columns.reduce((m, c) => mad(m, c.position, feet[c.id]![0]!.load / total), { x: 0, y: 0 });
    // Runs along the two columns that are furthest apart, and lies centred under the weight, so that it presses evenly.
    const [a, b] = furthest(columns);
    const u = norm(sub(b.position, a.position));
    const n = perp(u);
    const far = (d: Vec2): number => Math.max(...columns.map((c) => Math.abs(dot(sub(c.position, middle), d)) + Math.max(c.width, c.depth) / 2));
    // Its own x axis is its width, across the row of columns.
    const p: Pad = { columns, at: middle, size: [Math.max(0.9, step(2 * far(n) + 0.3, 0.05)), step(2 * far(u) + 0.6, 0.05)], rotation: deg(Math.atan2(u.y, u.x)) - 90 };
    for (let k = 0; k < 160 && !holds(p); k++) p.size[p.size[0] < p.size[1] ? 0 : 1] = step(p.size[p.size[0] < p.size[1] ? 0 : 1] + 0.05, 0.05);
    return p;
  };
  const ring = (p: Pad): Vec2[] => orientedRect(p.at, p.size[0] + 0.1, p.size[1] + 0.1, rad(p.rotation));
  /** How far a pad reaches from its middle in a direction. */
  const extent = (p: Pad, d: Vec2): number => {
    const u = fromAngle(rad(p.rotation));
    return (Math.abs(dot(d, u)) * p.size[0] + Math.abs(dot(d, perp(u))) * p.size[1]) / 2;
  };
  for (let round = 0; round < 300; round++) {
    let hit: [number, number] | null = null;
    for (let i = 0; i < pads.length && !hit; i++) for (let j = i + 1; j < pads.length && !hit; j++) if (convexOverlap(ring(pads[i]!), ring(pads[j]!))) hit = [i, j];
    if (!hit) break;
    const [p, q] = [pads[hit[0]]!, pads[hit[1]]!];
    const v = sub(q.at, p.at);
    // Between two pads the gap is shared by their size. A shared footing stays, and the pad next to it gives way.
    const way = (x: Pad): Vec2 => {
      const u = fromAngle(rad(x.rotation));
      return Math.abs(dot(v, u)) >= Math.abs(dot(v, perp(u))) ? u : perp(u);
    };
    const single = p.columns.length === 1 ? p : q;
    const d = way(single);
    const room = Math.abs(dot(v, d)) - 0.12;
    const [ep, eq] = [extent(p, d), extent(q, d)];
    const both = p.columns.length === 1 && q.columns.length === 1;
    const np = both ? cut(p, d, (room * ep) / (ep + eq)) : p.columns.length === 1 ? cut(p, d, room - eq) : p;
    const nq = both ? cut(q, d, (room * eq) / (ep + eq)) : q.columns.length === 1 ? cut(q, d, room - ep) : q;
    if (np && nq && (np !== p || nq !== q)) {
      pads[hit[0]] = np;
      pads[hit[1]] = nq;
    } else {
      pads.splice(hit[1], 1);
      pads.splice(hit[0], 1);
      pads.push(join([...p.columns, ...q.columns]));
    }
  }
  return pads.map((p) => {
    const f = entity(p, 0.3);
    for (; f.depth < 1.2; f.depth = Math.round((f.depth + 0.05) * 100) / 100) if (design(f, p.columns).checks.slice(1).every((c) => c.use <= 1)) break;
    return f;
  });
}

function furthest(columns: readonly Column[]): [Column, Column] {
  let far: [Column, Column] = [columns[0]!, columns[columns.length - 1]!];
  for (const a of columns) for (const b of columns) if (dist(a.position, b.position) > dist(far[0].position, far[1].position)) far = [a, b];
  return far;
}

export interface SetOut {
  /** New members to put into the project. */
  entities: Entity[];
  /** Ids of the ones they replace. */
  remove: Id[];
  /** Slabs that had to become thicker: of whole floors by level, and of balconies and canopies. */
  floors: { id: Id; slab: number }[];
  slabs: { id: Id; thickness: number }[];
  mark: string;
}

/** Sets out and sizes the whole structure. */
export function setOut(project: Project): SetOut {
  let base = withoutAuto(project);
  const remove = Object.keys(project.entities).filter((id) => !base.entities[id]);
  const ctx = houseContext(base);
  const level = (id: Id): number => ctx.levels.findIndex((l) => l.id === id);
  const own = ctx.byKind.column.filter((c) => !c.decorative).map((c) => ({ at: c.position, from: level(c.levelId), to: level(c.levelId) }));
  const plan = planFrame(ctx, project.structure.maxSpan, own);
  // Columns drawn by hand are already in the project, and so are beams drawn along the same line.
  const mine = new Set(own.map((c) => `${c.at.x}:${c.at.y}:${c.from}`));
  plan.columns = plan.columns.filter((c) => !mine.has(`${c.at.x}:${c.at.y}:${c.from}`));
  const drawn = ctx.byKind.beam;
  plan.beams = plan.beams.filter((b) => {
    const [p, q] = [onLine(b.line, b.from), onLine(b.line, b.to)];
    const m = mul(add(p, q), 0.5);
    return !drawn.some((e) => (e.position === 'plinth' ? level(e.levelId) : level(e.levelId) + 1) === b.floor && between(m, e.a, e.b) && Math.abs(dot(norm(sub(e.b, e.a)), b.line.d)) > 0.99);
  });
  const draft = draftFrame(ctx, plan);
  let next = put(base, draft);
  for (let round = 0; round < 3; round++) {
    const thicker = thicken(houseContext(next));
    if (!thicker) break;
    base = { ...base, levels: thicker.levels, entities: { ...base.entities, ...thicker.slabs } };
    next = put(base, draft);
  }
  // How deep the footings lie changes the length of the lowest columns, and with it a little of everything.
  const taken = new Set(ctx.byKind.footing.flatMap((f) => f.columns ?? []));
  let footings: Footing[] = [];
  /** Forces at the feet of the last rounds together. New footings change them a little, so each is made for all it has felt. */
  let felt: Record<Id, FootForce[]> = {};
  const whole = (): HouseContext => houseContext({ ...next, entities: { ...next.entities, ...Object.fromEntries(footings.map((f) => [f.id, f])) } });
  for (let pass = 0; pass < 5; pass++) {
    let grown = false;
    for (let round = 0; round < (pass ? 5 : 18) && grow(whole(), draft); round++) {
      next = put(base, draft);
      grown = true;
    }
    // Slabs rest on beams that have grown or turned since they were first sized.
    const thicker = pass < 3 ? thicken(whole()) : null;
    if (thicker) {
      base = { ...base, levels: thicker.levels, entities: { ...base.entities, ...thicker.slabs } };
      next = put(base, draft);
      grown = true;
    }
    const now = whole();
    const solved = solveHouse(now);
    if (!solved.results.length) break;
    const feet = feetOf(now, solved);
    if (footings.length && !grown && footings.every((f) => footUse(now, feet, f) <= 1)) break;
    felt = Object.fromEntries(Object.entries(feet).map(([id, f]) => [id, pass > 1 ? [...f, ...(felt[id] ?? [])] : f]));
    footings = setFootings(now, felt, taken);
  }
  return {
    entities: [...draft.columns.flatMap((c) => c.parts), ...draft.beams.map((b) => b.beam), ...footings], remove, mark: houseMark(base),
    floors: base.levels.filter((l) => l.slab !== project.levels.find((o) => o.id === l.id)?.slab).map((l) => ({ id: l.id, slab: l.slab })),
    slabs: Object.values(base.entities).flatMap((e) => (e.kind === 'slab' && e !== project.entities[e.id] ? [{ id: e.id, thickness: e.thickness }] : [])),
  };
}

function between(p: Vec2, a: Vec2, b: Vec2): boolean {
  const d = norm(sub(b, a));
  const s = dot(sub(p, a), d);
  return s > 0 && s < dist(a, b) && Math.abs(dot(sub(p, a), perp(d))) < 0.3;
}

/** Puts a new structure into the project in place of the old one. */
export function applySetOut(p: Project, s: SetOut): void {
  for (const id of s.remove) delete p.entities[id];
  for (const e of s.entities) p.entities[e.id] = e;
  for (const f of s.floors) {
    const l = p.levels.find((q) => q.id === f.id);
    if (l) l.slab = f.slab;
  }
  for (const t of s.slabs) {
    const e = p.entities[t.id];
    if (e?.kind === 'slab') e.thickness = t.thickness;
  }
  p.structure.setOutFor = s.mark;
}
