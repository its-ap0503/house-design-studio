import type { HouseContext } from '@/build/house';
import { framed } from './area';
import { bounds } from '@/geometry/polygon';
import { dot, norm, perp, sub } from '@/geometry/vec';
import type { Beam, Column, Footing, Id } from '@/model/types';
import { type Bend, type Deck, bendsOf } from './bends';
import { type BarSet, type BeamDesign, type SharedBars, beamSteel, designBeam, envelope } from './beams';
import { type Code, CODES, type Combo } from './codes';
import { type ColumnDesign, columnForces, columnSteel, designColumn, jointNeeds } from './columns';
import { barArea } from './concrete';
import { type FootForce, type FootingDesign, designFooting, footForces, footingSteel, groundCombos } from './footings';
import { type Quake, type Wind, earthquake, pushCase, windLoads } from './lateral';
import { type Takedown, takeLoads } from './loads';
import { type FrameIssue, type FrameModel, type Member, frameModel } from './model';
import { type SlabDesign, designSlabs, slabSteel } from './slabs';
import { type FrameResult, type LoadCase, solveFrame } from './solve';
import { designSteelBeam, designSteelColumn, steelPerMetre } from './steel';

export interface Drift {
  floor: number;
  /** How far the floor moves past the one below in the design earthquake or wind, m. */
  x: number;
  y: number;
  limit: number;
  /** Movement of the worst corner over that of the middle. */
  twist: number;
}

export interface Quantities {
  /** m3 */
  concrete: { columns: number; beams: number; slabs: number; footings: number };
  /** kg */
  bars: { columns: number; beams: number; slabs: number; footings: number };
  /** kg of rolled steel. */
  steel: number;
  /** m2 */
  formwork: number;
  /** Blinding under the footings and soil to dig out, m3. */
  blinding: number;
  digging: number;
}

export interface StructureResult {
  code: Code['id'];
  beams: BeamDesign[];
  columns: ColumnDesign[];
  slabs: SlabDesign[];
  footings: FootingDesign[];
  issues: FrameIssue[];
  weight: { parts: Takedown['parts']; floors: { dead: number; live: number; shaken: number }[] };
  quake: Quake | null;
  wind: Wind | null;
  drift: Drift[];
  quantities: Quantities;
  /** How every member and floor moves, for showing how the house bends. */
  bends: Bend[];
  decks: Deck[];
  /** Foot forces for the footings, by column. */
  feet: Record<Id, FootForce[]>;
}

/** The solved frame, before any member is designed. */
export interface Solved {
  model: FrameModel;
  loads: Takedown;
  quake: Quake | null;
  wind: Wind | null;
  cases: LoadCase[];
  results: FrameResult[];
  combos: Combo[];
}

/** Loads the frame and solves it. */
export function solveHouse(ctx: HouseContext): Solved {
  const s = ctx.project.structure;
  const code = CODES[ctx.project.settings.codes];
  const model = frameModel(ctx);
  const loads = takeLoads(ctx, model);
  for (const [i, f] of loads.floors.entries()) if (f.shaken > 0) model.middles[i] = { x: f.x, y: f.y };
  const quake = earthquake(ctx, model, loads);
  const wind = windLoads(ctx, model);
  const still = ctx.levels.map(() => ({ x: 0, y: 0 }));
  const e = quake?.floors ?? still;
  const w = wind?.floors ?? still;
  const metre = ctx.levels.map(() => 1);
  const cases = [loads.dead, loads.live, pushCase(e, 'x'), pushCase(e, 'y'), pushCase(e, 'x', metre), pushCase(e, 'y', metre), pushCase(w, 'x'), pushCase(w, 'y')];
  const results = model.bars.length ? solveFrame(model.nodes, model.bars, model.middles, cases) : [];
  let combos = code.combos(Boolean(quake), Boolean(wind));
  if (quake && results.length) {
    const pts = ctx.geoms.flatMap((g) => g.footprint.flatMap((r) => r.outer));
    const b = bounds(pts);
    const top = ctx.levels.length - 1;
    // The push acts a twentieth of the width off the middle of the weight, and what is already lopsided counts half as much again.
    const arm = (k: 0 | 1): number => {
      const turn = results[4 + k]!.slabs[top]![2];
      const lop = Math.abs(turn) > 1e-12 ? Math.abs(results[2 + k]!.slabs[top]![2] / turn) : 0;
      const width = k ? b.maxX - b.minX : b.maxY - b.minY;
      return 0.05 * width + 0.5 * Math.min(lop, width / 2);
    };
    const arms = [arm(0), arm(1)];
    combos = combos.map((c) => ({ ...c, f: c.f.map((x, i) => (i === 4 || i === 5 ? x * arms[i - 4]! : x)) }));
  }
  return { model, loads, quake, wind, cases, results, combos };
}

/** Half the size of a column along the direction of a beam. */
function halfAlong(c: Column, b: Beam): number {
  if (c.shape === 'round') return c.width / 2;
  const turn = Math.atan2(b.b.y - b.a.y, b.b.x - b.a.x) - (c.rotation * Math.PI) / 180;
  const [k, s] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  return Math.min(k > 1e-6 ? c.width / 2 / k : Infinity, s > 1e-6 ? c.depth / 2 / s : Infinity);
}

export interface Designed {
  beams: BeamDesign[];
  columns: ColumnDesign[];
}

/** Designs every beam and column for the forces in the solved frame. */
export function designFrame(ctx: HouseContext, solved: Solved): Designed {
  const { model, cases, results, combos, quake } = solved;
  const s = ctx.project.structure;
  const code = CODES[ctx.project.settings.codes];
  const columnAt = new Map<number, Column>();
  for (const m of model.members) if (m.kind === 'column') for (const n of m.nodes) columnAt.set(n, m.entity as Column);
  const beams = designBeams(model.members.filter((m) => m.kind === 'beam').map((m) => {
    const halves = m.nodes.map((n, i) => (m.onColumn[i] && columnAt.has(n) ? halfAlong(columnAt.get(n)!, m.entity as Beam) : 0));
    const env = envelope(model, m, cases, results, combos, halves);
    if ((m.entity as Beam).shape === 'steel') return { m, make: () => designSteelBeam(code, m, env) };
    return { m, make: (shared) => designBeam(code, s.concrete, s.steel, s.ductile, Boolean(quake), m, env, [halves[0]!, halves[halves.length - 1]!], shared) };
  }));
  const byId = new Map(beams.map((d) => [d.id, d]));
  const columns: ColumnDesign[] = [];
  const barsAbove = new Map<number, ColumnDesign>();
  const list = model.members.filter((m) => m.kind === 'column').sort((a, b) => b.floor - a.floor);
  const feet = new Set(list.map((m) => m.nodes[0]!));
  for (const m of list) {
    const e = m.entity as Column;
    const forces = columnForces(m, results, combos);
    const usual = results[0]!.ends[m.bars[0]!]![0]! + results[1]!.ends[m.bars[0]!]![0]!;
    if (e.shape === 'steel') {
      columns.push(designSteelColumn(code, m, forces, usual));
      continue;
    }
    const head = m.nodes[m.nodes.length - 1]!;
    const { need, pull } = jointNeeds(model, m, byId, code.joint, !feet.has(head));
    const over = barsAbove.get(head);
    const same = over && over.shape === e.shape && Math.abs(over.width - e.width) < 1e-6 && Math.abs(over.depth - e.depth) < 1e-6;
    const d = designColumn(code, s.concrete, s.steel, s.ductile, Boolean(quake), m, forces, need, pull, over ? barArea(over.bars.dia, over.bars.count) : 0, usual, same ? over.bars : undefined);
    columns.push(d);
    barsAbove.set(m.nodes[0]!, d);
  }
  return { beams, columns };
}

/**
 * Designs all beams. Beams of one size in one line get the same bars, so that these run through over the columns: that is stronger in
 * an earthquake, quicker to build and leaves fewer kinds of bars to mix up.
 */
function designBeams(list: readonly { m: Member; make: (shared?: SharedBars) => BeamDesign }[]): BeamDesign[] {
  const out = list.map((b) => b.make());
  const plain = (i: number): Beam | null => { const e = list[i]!.m.entity as Beam; return e.shape === 'steel' || e.rebar ? null : e; };
  const starts = new Map<number, number[]>();
  list.forEach(({ m }, i) => { if (plain(i)) starts.set(m.nodes[0]!, [...(starts.get(m.nodes[0]!) ?? []), i]); });
  const next = list.map(({ m }, i): number => {
    const e = plain(i);
    if (!e) return -1;
    return (starts.get(m.nodes[m.nodes.length - 1]!) ?? []).find((j) => {
      const q = plain(j)!;
      const [d, k] = [norm(sub(e.b, e.a)), norm(sub(q.b, q.a))];
      return j !== i && list[j]!.m.floor === m.floor && dot(d, k) > 0.999 && Math.abs(dot(sub(q.a, e.b), perp(d))) < 0.04 && Math.abs(q.width - e.width) < 1e-6 && Math.abs(q.depth - e.depth) < 1e-6;
    }) ?? -1;
  });
  const area = (b: BarSet | null | undefined): number => (b ? barArea(b.dia, b.count) : 0);
  const most = (sets: readonly BarSet[]): BarSet => sets.reduce((a, b) => (area(b) > area(a) + 1e-9 ? b : a));
  const later = new Set(next);
  for (let first = 0; first < list.length; first++) {
    if (later.has(first) || next[first]! < 0) continue;
    const run = [first];
    for (let i = next[first]!; i >= 0; i = next[i]!) run.push(i);
    const bottom = most(run.map((i) => out[i]!.bottom));
    const top = most(run.map((i) => out[i]!.top));
    for (const i of run) out[i] = list[i]!.make({ bottom, top });
    const over = run.map((i, k) => { const n = run[k + 1]; return n === undefined ? null : [out[i]!.end, out[n]!.start].reduce((a, b) => (area(b) > area(a) ? b : a)); });
    run.forEach((i, k) => {
      const [a, b] = [k ? over[k - 1]! : out[i]!.start, k < run.length - 1 ? over[k]! : out[i]!.end];
      if (area(a) !== area(out[i]!.start) || area(b) !== area(out[i]!.end)) out[i] = list[i]!.make({ bottom, top, start: a, end: b });
      else {
        out[i]!.start = a;
        out[i]!.end = b;
      }
      out[i]!.on = [k ? list[run[k - 1]!]!.m.id : null, k < run.length - 1 ? list[run[k + 1]!]!.m.id : null];
    });
  }
  return out;
}

/** Forces on the ground under every column. */
export function feetOf(ctx: HouseContext, solved: Solved): Record<Id, FootForce[]> {
  const { model, results, quake, wind } = solved;
  const combos = groundCombos(Boolean(quake), Boolean(wind));
  const out: Record<Id, FootForce[]> = {};
  for (const m of model.members) if (m.kind === 'column' && model.nodes[m.nodes[0]!]!.fixed) out[m.id] = footForces(model, m, results, combos);
  void ctx;
  return out;
}

/** How far every storey moves sideways. */
export function driftOf(ctx: HouseContext, { model, results }: Solved): Drift[] {
  if (!results.length) return [];
  const code = CODES[ctx.project.settings.codes];
  const grow = code.driftFactor(ctx.project.structure.ductile);
  return ctx.levels.map((l, i) => {
    const at = (r: number, k: 0 | 1): number => results[r]!.slabs[i]![k] - (i ? results[r]!.slabs[i - 1]![k] : base(model, results[r]!, k));
    const corner = (r: number, k: 0 | 1): number => Math.max(0, ...model.nodes.flatMap((p, n) => (p.slab === i ? [Math.abs(results[r]!.moves[n]![k]!)] : [])));
    const twist = Math.max(...([0, 1] as const).map((k) => {
      const mid = Math.abs(results[2 + k]!.slabs[i]![k]);
      return mid > 1e-6 ? corner(2 + k, k) / mid : 1;
    }));
    return { floor: i + 1, x: Math.max(Math.abs(at(2, 0)) * grow, Math.abs(at(6, 0))), y: Math.max(Math.abs(at(3, 1)) * grow, Math.abs(at(7, 1))), limit: code.drift * l.height, twist };
  });
}

/** Works out the whole structure of a house. */
export function analyse(house: HouseContext): StructureResult {
  const ctx = framed(house);
  const { project } = ctx;
  const s = project.structure;
  const code = CODES[project.settings.codes];
  const solved = solveHouse(ctx);
  const { model, loads, quake, wind, results } = solved;
  const issues = [...model.issues];
  const { beams, columns } = results.length ? designFrame(ctx, solved) : { beams: [], columns: [] };
  const slabs = designSlabs(ctx, model, loads, code, s.concrete, s.steel);
  const feet = results.length ? feetOf(ctx, solved) : {};
  const footings: FootingDesign[] = [];
  const standing = new Set<Id>();
  for (const f of ctx.byKind.footing) {
    const on = (f.columns ?? []).filter((c) => feet[c]);
    for (const c of on) standing.add(c);
    if (on.length) footings.push(designFooting(code, s.concrete, s.steel, s.soil, f, on.map((c) => ({ entity: project.entities[c] as Column, forces: feet[c]! }))));
  }
  const bare = Object.keys(feet).filter((c) => !standing.has(c));
  if (bare.length) issues.push({ tone: 'warn', text: 'These columns have no footing yet.', ids: bare });
  if (model.planted.size && quake) issues.push({ tone: 'warn', text: 'These columns stand on a beam and not on a column below. That works, but it is the first thing to avoid in earthquake country.', ids: [...model.planted] });

  const drift = driftOf(ctx, solved);
  if (results.length) {
    if (quake && drift.some((d) => Math.max(d.x, d.y) > d.limit)) issues.push({ tone: 'bad', text: 'The house sways too far in an earthquake. Make the columns larger or add beams between them.', ids: [] });
    if (quake && drift.some((d) => d.twist > 1.5)) issues.push({ tone: 'warn', text: 'The house twists when it sways, because the columns are stiffer on one side. Spread large columns more evenly.', ids: [] });
  }
  if (!model.members.some((m) => m.kind === 'column')) issues.unshift({ tone: 'info', text: 'There is no frame yet. Set out the structure to get columns, beams and footings that follow the walls.', ids: [] });
  const weak = [...beams, ...columns, ...slabs, ...footings].filter((d) => d.use > 1.001);
  if (weak.length) issues.unshift({ tone: 'bad', text: `${weak.length === 1 ? 'One part is' : `${weak.length} parts are`} not strong enough yet.`, ids: weak.map((d) => d.id) });

  return {
    code: code.id, beams, columns, slabs, footings, issues, quake, wind, drift, feet,
    weight: { parts: loads.parts, floors: loads.floors.map(({ dead, live, shaken }) => ({ dead, live, shaken })) },
    quantities: measure(ctx, model, beams, columns, slabs, footings, code),
    ...bendsOf(solved, beams, code.driftFactor(s.ductile)),
  };
}

/** Average sideways movement of the ground beams, where they are, since the lowest storey is measured from there. */
function base(model: FrameModel, r: FrameResult, k: 0 | 1): number {
  const low = model.nodes.flatMap((p, n) => (p.slab < 0 && !p.fixed && Math.abs(p.z - model.heights[0]!) < 0.01 ? [r.moves[n]![k]!] : []));
  return low.length ? low.reduce((s, x) => s + x, 0) / low.length : 0;
}

function measure(ctx: HouseContext, model: FrameModel, beams: readonly BeamDesign[], columns: readonly ColumnDesign[], slabs: readonly SlabDesign[], footings: readonly FootingDesign[], code: Code): Quantities {
  const q: Quantities = { concrete: { columns: 0, beams: 0, slabs: 0, footings: 0 }, bars: { columns: 0, beams: 0, slabs: 0, footings: 0 }, steel: 0, formwork: 0, blinding: 0, digging: 0 };
  for (const c of columns) {
    if (c.section) {
      q.steel += steelPerMetre(code, 'columns', c.width, c.depth) * c.length;
      continue;
    }
    const round = c.shape === 'round';
    q.concrete.columns += (round ? (Math.PI * c.width ** 2) / 4 : c.width * c.depth) * c.length;
    q.formwork += (round ? Math.PI * c.width : 2 * (c.width + c.depth)) * c.length;
    q.bars.columns += columnSteel(c);
  }
  for (const b of beams) {
    if (b.section) {
      q.steel += steelPerMetre(code, 'beams', b.width, b.depth) * b.length;
      continue;
    }
    const t = b.floor === 0 ? 0 : b.floor < ctx.levels.length ? ctx.levels[b.floor]!.slab : 0.15;
    q.concrete.beams += b.width * Math.max(0, b.depth - t) * b.clear;
    q.formwork += (b.width + 2 * Math.max(0, b.depth - t)) * b.clear;
    q.bars.beams += beamSteel(b);
  }
  for (let f = 1; f <= ctx.levels.length; f++) {
    const area = (ctx.slabs[f] ?? []).reduce((s, r) => s + Math.abs(areaOf(r.outer)) - r.holes.reduce((t, h) => t + Math.abs(areaOf(h)), 0), 0);
    q.concrete.slabs += area * (f < ctx.levels.length ? ctx.levels[f]!.slab : 0.15);
    q.formwork += area;
  }
  for (const d of slabs) {
    q.bars.slabs += slabSteel(d);
    if (d.id.startsWith('overhang')) q.concrete.slabs += d.short * d.long * d.thickness;
  }
  for (const f of footings) {
    // Pads slope up towards the column.
    const full = f.width * f.length * f.depth;
    q.concrete.footings += f.shape === 'pad' ? full * 0.68 : full;
    q.bars.footings += footingSteel(f);
    q.blinding += (f.width + 0.15) * (f.length + 0.15) * 0.075;
    q.digging += (f.width + 0.6) * (f.length + 0.6) * (f.founding + 0.075);
    q.formwork += 2 * (f.width + f.length) * Math.min(f.depth, 0.3);
  }
  void model;
  return q;
}

const areaOf = (ring: readonly { x: number; y: number }[]): number => ring.reduce((s, p, i) => { const n = ring[(i + 1) % ring.length]!; return s + p.x * n.y - n.x * p.y; }, 0) / 2;

export type AnyDesign = BeamDesign | ColumnDesign | SlabDesign | FootingDesign;
export type { Footing, Member };
