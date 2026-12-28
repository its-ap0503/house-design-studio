import { type HouseContext, houseContext } from '@/build/house';
import { convexOverlap, orientedRect, pointInRegion } from '@/geometry/polygon';
import { add, deg, dist, dot, mad, mul, norm, perp, rad, sub } from '@/geometry/vec';
import { newId } from '@/model/ids';
import type { Beam, Column, Entity, Footing, Id, Project, Vec2 } from '@/model/types';
import { designFrame, driftOf, feetOf, solveHouse, type Solved } from './analyse';
import { CODES } from './codes';
import { type FootForce, designFooting, padSize } from './footings';
import { type FramePlan, type PlannedColumn, planFrame } from './layout';
import { onLine } from './lines';
import { STEEL_SECTIONS } from './materials';

/*
 * Turns the plan of a frame into columns, beams and footings of the project, then makes them just large enough. Members that were
 * drawn or changed by hand are kept as they are.
 */

const step = (x: number, by: number): number => Math.round(Math.ceil(x / by - 1e-6) * by * 1000) / 1000;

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
  }
  for (const p of parts.sort()) eat(p);
  const s = project.structure;
  eat(`${s.system},${s.maxSpan},${s.columnMin}`);
  return h.toString(36);
}

/** The project without the members that the app set out itself. */
export function withoutAuto(project: Project): Project {
  const entities: Record<Id, Entity> = {};
  for (const [id, e] of Object.entries(project.entities)) if (!((e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing') && e.auto)) entities[id] = e;
  return { ...project, entities };
}

interface Draft {
  columns: { plan: PlannedColumn; parts: Column[]; w: number; d: number }[];
  beams: { beam: Beam; line: string }[];
}

/** Which way is into the house from an outer wall, along the normal of its line. 0 for inner walls. */
function inward(ctx: HouseContext, c: PlannedColumn, n: Vec2): number {
  for (let level = c.to; level >= c.from; level--) {
    const foot = ctx.geoms[level]!.footprint;
    const [a, b] = [1, -1].map((k) => foot.some((r) => pointInRegion(mad(c.at, n, k * 0.45), r)));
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
  const side = inward(ctx, c, main.n);
  const thick = Math.max(0.1, ...main.runs.map((r) => r.thickness));
  if (side) p = mad(p, main.n, (side * Math.max(0, d - thick)) / 2);
  const cross = c.lines.find((l) => Math.abs(dot(l.d, main.d)) < 0.2);
  if (cross) {
    const s = inward(ctx, c, cross.n);
    const t = Math.max(0.1, ...cross.runs.map((r) => r.thickness));
    if (s) p = mad(p, cross.n, (s * Math.max(0, w - t)) / 2);
  }
  return { position: p, rotation: Math.round(deg(Math.atan2(main.d.y, main.d.x)) * 100) / 100 };
}

function draftFrame(ctx: HouseContext, plan: FramePlan): Draft {
  const s = ctx.project.structure;
  const steel = s.system === 'steel-frame';
  const code = ctx.project.settings.codes;
  const first = STEEL_SECTIONS[code];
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
      depth: steel && b.floor ? section.depth : b.floor === 0 ? Math.max(0.3, step(L / 14, 0.05)) : Math.max(0.3, slab + 0.15, step(L / 13, 0.05)),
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

/** Makes columns and beams larger until they hold. Returns whether anything changed. */
function grow(ctx: HouseContext, d: Draft): boolean {
  const solved = solveHouse(ctx);
  if (!solved.results.length) return false;
  const found = designFrame(ctx, solved);
  const code = ctx.project.settings.codes;
  let more = false;
  const beamOf = new Map(found.beams.map((b) => [b.id, b]));
  for (const b of d.beams) {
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
    if (e.depth < 0.6 || (e.depth < 0.75 && e.width >= 0.3)) e.depth = step(Math.min(0.75, e.depth + big), 0.05);
    else if (e.width < 0.45) e.width = e.width < 0.3 ? 0.3 : step(e.width + 0.05, 0.05);
    else if (e.depth < 1) e.depth = step(e.depth + big, 0.05);
    else continue;
    more = true;
  }
  // Beams in one line look the same, which also makes them easier to cast.
  const lines = new Map<string, number>();
  for (const b of d.beams) if (b.beam.shape === 'rect') lines.set(b.line, Math.max(lines.get(b.line) ?? 0, b.beam.depth));
  for (const b of d.beams) {
    const most = lines.get(b.line);
    if (most !== undefined && b.beam.shape === 'rect' && b.beam.depth < most - 0.101) {
      b.beam.depth = step(most - 0.1, 0.05);
      more = true;
    }
  }
  // A house that sways too far gets deeper beams first, then larger columns.
  const loose = swayTooFar(ctx, solved);
  if (loose.length) {
    const soft = d.beams.filter((b) => b.beam.shape === 'rect' && b.beam.depth < 0.45 && loose.some((i) => b.beam.levelId === ctx.levels[i]!.id));
    for (const b of soft) b.beam.depth = step(b.beam.depth + 0.05, 0.05);
    if (soft.length) more = true;
    if (soft.length < d.beams.length / 6) for (const c of d.columns) {
      if (c.parts[0]!.shape !== 'rect' || c.w >= 0.6) continue;
      if (c.w <= c.d + 0.101) c.w = step(c.w + 0.05, 0.05);
      else c.d = step(c.d + 0.05, 0.05);
      for (const p of c.parts) Object.assign(p, placed(ctx, c.plan, c.w, c.d), { width: c.w, depth: c.d });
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
      if (!next) continue;
      [c.w, c.d] = [next.width, next.depth];
    } else {
      if (c.w >= 0.9 && c.d >= 0.6) continue;
      const big = worst.use > 1.5 ? 0.1 : 0.05;
      const { mx, my } = worst.worst;
      // Longer along the way it bends most. Never slimmer than half as wide as long.
      if ((mx >= my && c.w < 2.2 * c.d) || c.d >= 0.6) c.w = step(c.w + big, 0.05);
      else c.d = step(c.d + big, 0.05);
    }
    for (const p of c.parts) Object.assign(p, placed(ctx, c.plan, c.w, c.d), { width: c.w, depth: c.d });
    more = true;
  }
  return more;
}

/** Footings under all columns: one pad each, shared ones where pads would touch. */
export function setFootings(ctx: HouseContext, feet: Record<Id, FootForce[]>, taken: ReadonlySet<Id> = new Set()): Footing[] {
  const { project } = ctx;
  const s = project.structure;
  const code = CODES[project.settings.codes];
  interface Pad { columns: Column[]; at: Vec2; w: number; l: number; rotation: number }
  let pads: Pad[] = Object.keys(feet).filter((id) => !taken.has(id)).map((id) => {
    const c = project.entities[id] as Column;
    // A little to spare, since the feet settle by a few centimetres when the pads are known.
    const size = padSize(feet[id]!, s.soil * 0.92, code.groundBonus, c.width, c.depth);
    return { columns: [c], at: c.position, w: size, l: size, rotation: c.rotation };
  });
  const ring = (p: Pad): Vec2[] => orientedRect(p.at, p.w + 0.1, p.l + 0.1, rad(p.rotation));
  for (let i = 0; i < pads.length; i++) {
    for (let j = i + 1; j < pads.length; j++) {
      if (!convexOverlap(ring(pads[i]!), ring(pads[j]!))) continue;
      pads.push(join([...pads[i]!.columns, ...pads[j]!.columns]));
      pads = pads.filter((_p, k) => k !== i && k !== j);
      i = -1;
      break;
    }
  }
  function join(columns: Column[]): Pad {
    const total = columns.reduce((t, c) => t + feet[c.id]![0]!.load, 0);
    const mid = columns.reduce((m, c) => mad(m, c.position, feet[c.id]![0]!.load / total), { x: 0, y: 0 });
    // Runs along the two columns that are furthest apart.
    let far: [Column, Column] = [columns[0]!, columns[1]!];
    for (const a of columns) for (const b of columns) if (dist(a.position, b.position) > dist(far[0].position, far[1].position)) far = [a, b];
    const u = norm(sub(far[1].position, far[0].position));
    const n = perp(u);
    const xs = columns.map((c) => dot(sub(c.position, mid), u));
    const ys = columns.map((c) => dot(sub(c.position, mid), n));
    // Centred under the weight, so that it presses evenly.
    const l = 2 * Math.max(...xs.map(Math.abs)) + 1;
    const least = 2 * Math.max(...ys.map(Math.abs)) + 0.7;
    let w = Math.max(0.9, least);
    for (; w < 8; w += 0.05) {
      const f: Footing = { id: 'x', kind: 'footing', levelId: '', shape: 'strip', position: mid, width: w, length: l, depth: 0.5, founding: 1.5, rotation: deg(Math.atan2(n.y, n.x)) };
      if (designFooting(code, s.concrete, s.steel, s.soil * 0.92, f, columns.map((c) => ({ entity: c, forces: feet[c.id]! }))).checks[0]!.use <= 1) break;
    }
    // Width runs across, length along: the footing's own x axis is its width.
    return { columns, at: mid, w: step(w, 0.05), l: step(l, 0.05), rotation: deg(Math.atan2(u.y, u.x)) - 90 };
  }
  return pads.map((p) => {
    const f: Footing = {
      id: newId('f'), kind: 'footing', levelId: ctx.levels[0]!.id, shape: p.columns.length === 1 ? 'pad' : p.columns.length > 3 ? 'raft' : 'strip', position: p.at, width: p.w, length: p.l, depth: 0.3,
      founding: s.foundingDepth, rotation: Math.round(p.rotation * 100) / 100, columns: p.columns.map((c) => c.id), auto: true,
    };
    const on = p.columns.map((c) => ({ entity: c, forces: feet[c.id]! }));
    for (; f.depth < 1.2; f.depth = Math.round((f.depth + 0.05) * 100) / 100) {
      const d = designFooting(code, s.concrete, s.steel, s.soil, f, on);
      if (d.checks.slice(1).every((c) => c.use <= 1)) break;
    }
    return f;
  });
}

export interface SetOut {
  /** New members to put into the project. */
  entities: Entity[];
  /** Ids of the ones they replace. */
  remove: Id[];
  mark: string;
}

/** Sets out and sizes the whole structure. */
export function setOut(project: Project): SetOut {
  const base = withoutAuto(project);
  const remove = Object.keys(project.entities).filter((id) => !base.entities[id]);
  const mark = houseMark(project);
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
  for (let round = 0; round < 9; round++) {
    const now = houseContext(next);
    if (!grow(now, draft)) break;
    next = put(base, draft);
  }
  const done = houseContext(next);
  const solved = solveHouse(done);
  const feet = solved.results.length ? feetOf(done, solved) : {};
  const taken = new Set(ctx.byKind.footing.flatMap((f) => f.columns ?? []));
  const footings = setFootings(done, feet, taken);
  return { entities: [...draft.columns.flatMap((c) => c.parts), ...draft.beams.map((b) => b.beam), ...footings], remove, mark };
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
  p.structure.setOutFor = s.mark;
}
