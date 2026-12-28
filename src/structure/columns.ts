import type { Column } from '@/model/types';
import type { BeamDesign, Check } from './beams';
import { kN, kNm } from './beams';
import type { Code, Combo } from './codes';
import { type ColumnBars, barArea, barWeight, columnChoices, columnMoment, columnSpots, columnUse, tiesFor } from './concrete';
import { COVER } from './materials';
import type { FrameModel, Member } from './model';
import type { FrameResult } from './solve';

export interface ColumnDesign {
  id: string;
  kind: 'column';
  level: number;
  shape: Column['shape'];
  width: number;
  depth: number;
  length: number;
  bars: ColumnBars;
  /** Ties close together over `zone` at the head and foot, further apart between. `cross` are extra links across the middle. */
  ties: { dia: number; ends: number; middle: number; zone: number; cross: number };
  use: number;
  checks: Check[];
  /** Load under dead and live load, and the largest one of all combinations, kN. */
  load: { usual: number; most: number; least: number };
  /** Steel as a share of the concrete. */
  steel: number;
  /** The combination that rules: load and moments along the width and along the depth. */
  worst: { load: number; mx: number; my: number; from: string };
  section?: string;
  tooSmall: boolean;
}

export interface ColumnForce {
  /** kN, squeezing positive. */
  load: number;
  /** Moments that bend it along its width and along its depth, kNm. */
  mx: number;
  my: number;
  vx: number;
  vy: number;
  from: string;
}

/** Forces at the foot and head of every piece of a column, for all combinations. */
export function columnForces(m: Member, results: readonly FrameResult[], combos: readonly Combo[]): ColumnForce[] {
  const out: ColumnForce[] = [];
  for (const c of combos) for (const i of m.bars) for (const at of [0, 6]) {
    const f = [0, 0, 0, 0, 0];
    for (const [ci, r] of results.entries()) {
      const k = c.f[ci]!;
      if (!k) continue;
      const e = r.ends[i]!;
      f[0]! += k * (at ? -e[6]! : e[0]!);
      f[1]! += k * e[at + 5]!;
      f[2]! += k * e[at + 4]!;
      f[3]! += k * e[at + 1]!;
      f[4]! += k * e[at + 2]!;
    }
    out.push({ load: f[0]!, mx: Math.abs(f[1]!), my: Math.abs(f[2]!), vx: Math.abs(f[3]!), vy: Math.abs(f[4]!), from: c.name });
  }
  return out;
}

const INSET = COVER.column + 0.008;

/** Adds what the codes want on top of the calculated moments: a load that is never quite in the middle, and the bow of a slim column. */
function withBow(code: Code, f: ColumnForce, width: number, depth: number, clear: number): { mx: number; my: number } {
  const load = Math.max(0, f.load);
  const off = (h: number): number => Math.max(0.02, h / 30 + (code.id === 'IS' ? clear / 500 : 0));
  const bow = (h: number): number => {
    const slim = (1.2 * clear) / h;
    return slim > 12 ? (load * h * slim * slim) / 2000 : 0;
  };
  // The least offset counts one way at a time: the way that is already bent more.
  const [mx, my] = [f.mx + bow(width), f.my + bow(depth)];
  return mx / width >= my / depth ? { mx: Math.max(mx, load * off(width)), my } : { mx, my: Math.max(my, load * off(depth)) };
}

export interface JointNeed {
  /** Bending strength the column needs so that the beams give way first, along its width and its depth, kNm. */
  mx: number;
  my: number;
}

/** Designs a concrete column. `above` are the bars of the column on top of it when it has the same size, `atLeast` their area, `usual` the everyday load. */
export function designColumn(code: Code, fc: number, fy: number, ductile: boolean, quake: boolean, m: Member, forces: readonly ColumnForce[], joint: JointNeed, beamPull: number, atLeast: number, usual: number, above?: ColumnBars): ColumnDesign {
  const e = m.entity as Column;
  const shape = e.shape === 'round' ? 'round' : 'rect';
  const w = e.width;
  const h = shape === 'round' ? e.width : e.depth;
  const area = shape === 'round' ? (Math.PI * w * w) / 4 : w * h;
  const strict = ductile && quake;
  const clear = Math.max(...m.stops.map((s, i) => (i ? s - m.stops[i - 1]! : 0))) - 0.4;
  const loads = forces.map((f) => ({ ...f, ...withBow(code, f, w, h, clear) }));
  // Only the outermost combinations matter, which saves most of the work. A light load is the worse one while the bars are
  // pulled, a heavy one when the concrete is close to crushing.
  const half = 0.35 * code.squash(fc, fy, area, 0);
  const outer = loads.filter((a, i) => !loads.some((b, j) => {
    if (i === j || b.mx < a.mx || b.my < a.my) return false;
    const same = b.load === a.load && b.mx === a.mx && b.my === a.my;
    if (same) return j < i;
    return a.load > half ? b.load >= a.load : b.load <= a.load;
  }));
  const judge = (bars: ColumnBars): { use: number; worst: (typeof loads)[number] } => {
    const spots = columnSpots(shape, w, h, bars, INSET + bars.dia / 2000);
    let use = 0;
    let worst = outer[0]!;
    // The most promising first, so that hopeless sets are dropped early.
    for (const f of outer) {
      const u = columnUse(code, fc, fy, shape, w, h, spots, f.load, f.mx, f.my);
      if (u > use) {
        use = u;
        worst = f;
      }
    }
    return { use, worst };
  };
  const lightest = Math.min(...forces.map((f) => f.load));
  const holds = (bars: ColumnBars): number => {
    if (!strict || (!joint.mx && !joint.my)) return 0;
    const spots = columnSpots(shape, w, h, bars, INSET + bars.dia / 2000);
    const load = Math.max(0, usual * 0.9);
    return Math.max(joint.mx ? joint.mx / Math.max(1e-6, columnMoment(code, fc, fy, shape, w, h, spots, 'x', load)) : 0, joint.my ? joint.my / Math.max(1e-6, columnMoment(code, fc, fy, shape, w, h, spots, 'y', load)) : 0);
  };
  const choices = columnChoices(shape, w, h, Math.max(code.steel.columnMin, (atLeast / area) * 0.999), code.steel.columnMax);
  const own = e.rebar?.main;
  /** The lightest set of a list that works. Steel only helps upwards, so it is found by halving. */
  const lightestOf = (list: readonly ColumnBars[]): ColumnBars | null => {
    const works = (c: ColumnBars): boolean => judge(c).use <= 0.98 && holds(c) <= 1;
    let lo = 0;
    let hi = list.length - 1;
    if (hi < 0 || !works(list[hi]!)) return null;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (works(list[mid]!)) hi = mid;
      else lo = mid + 1;
    }
    return list[hi]!;
  };
  let bars: ColumnBars = own ? barsOf(shape, w, h, own) : (choices[choices.length - 1] ?? { count: 4, dia: 12, across: 2, along: 2 });
  if (!own) {
    const best = lightestOf(choices);
    // Bars that stand right under those of the storey above are far easier to join, which is worth a little more steel.
    const same = above && best ? lightestOf(choices.filter((c) => c.count === above.count && c.across === above.across && c.along === above.along && c.dia >= above.dia)) : null;
    bars = same && barArea(same.dia, same.count) <= barArea(best!.dia, best!.count) * 1.35 ? same : (best ?? bars);
  }
  const found = judge(bars);
  const first = holds(bars);
  const steel = barArea(bars.dia, bars.count);
  const tooSmall = found.use > 1 || first > 1.1;

  // Ties: enough for shear, and close together at the head and foot so that the core stays whole when the frame sways.
  const vPush = Math.max(...forces.map((f) => Math.max(f.vx, f.vy)));
  const shear = Math.max(vPush, strict ? Math.min((1.4 * beamPull) / Math.max(2, clear), vPush * 4) : 0);
  const face = Math.max(w, h);
  const spacingEnd = strict ? Math.max(0.075, Math.min(Math.min(w, h) / 4, (6 * bars.dia) / 1000, 0.1)) : Math.min(Math.min(w, h), (16 * bars.dia) / 1000, 0.3);
  const spacingMid = strict ? Math.min(Math.min(w, h) / 2, (8 * bars.dia) / 1000 + 0.05, 0.2) : Math.min(Math.min(w, h), (16 * bars.dia) / 1000, 0.3);
  const forShear = tiesFor(code, fc, fy, face === w ? h : w, face - INSET, shear, steel / 2 / (w * h), spacingEnd);
  const cross = shape === 'round' ? 0 : Math.max(0, bars.across - 2) + Math.max(0, bars.along - 2);
  let dia = Math.max(8, forShear.dia, Math.ceil(bars.dia / 4));
  let ends = Math.floor(Math.min(spacingEnd, forShear.legs > 2 && !cross ? forShear.spacing / 2 : forShear.spacing) / 0.025 + 1e-6) * 0.025;
  if (strict && code.id === 'IS') {
    // IS 13920, 7.6.1 c: area of a tie by the size of the core it holds.
    const core = shape === 'round' ? (Math.PI * (w - 2 * COVER.column) ** 2) / 4 : (w - 2 * COVER.column) * (h - 2 * COVER.column);
    const span = shape === 'round' ? w - 2 * COVER.column : Math.min(0.3, Math.max((w - 2 * COVER.column) / Math.max(1, bars.across > 2 ? 2 : 1), (h - 2 * COVER.column) / Math.max(1, bars.along > 2 ? 2 : 1)));
    const k = shape === 'round' ? 0.09 : 0.18;
    const least = shape === 'round' ? 0.024 : 0.05;
    const want = (s: number): number => Math.max(k * s * span * (fc / Math.min(fy, 500)) * (area / core - 1), least * s * span * (fc / Math.min(fy, 500)));
    for (const [t, s] of [[8, 0.1], [8, 0.075], [10, 0.1], [10, 0.075], [12, 0.1], [12, 0.075]] as const) {
      if (t < dia || s > ends + 1e-9) continue;
      dia = t;
      ends = s;
      if (barArea(t) >= want(s)) break;
    }
  }
  ends = Math.max(0.075, ends);
  const zone = Math.ceil((strict ? Math.max(face, clear / 6, 0.45) : Math.max(face, 0.45)) / 0.05 - 1e-6) * 0.05;
  const checks: Check[] = [
    { title: 'Load and bending together', use: found.use, acts: `${kN(found.worst.load)} with ${kNm(found.worst.mx)} and ${kNm(found.worst.my)}`, takes: `${(found.use > 0 ? 100 / found.use : 999).toFixed(0)} % of that`, from: found.worst.from },
    { title: 'Squeezed by the load alone', use: Math.max(...forces.map((f) => f.load)) / code.squash(fc, fy, area - steel, steel), acts: kN(Math.max(...forces.map((f) => f.load))), takes: kN(code.squash(fc, fy, area - steel, steel)) },
    { title: 'Shear', use: forShear.use, acts: kN(shear), takes: kN(shear / Math.max(1e-6, forShear.use)) },
  ];
  if (first > 0) checks.push({ title: 'Stronger than the beams it holds', use: first, acts: `${kNm(Math.max(joint.mx, joint.my))} wanted`, takes: `${kNm(Math.max(joint.mx, joint.my) / first)}` });
  if (strict && Math.min(w, h) < 0.299) checks.push({ title: 'Wide enough for earthquake country', use: 0.3 / Math.min(w, h), acts: `${Math.round(Math.min(w, h) * 1000)} mm`, takes: 'at least 300 mm' });
  return {
    id: m.id, kind: 'column', level: m.floor, shape: e.shape, width: w, depth: h, length: m.length, bars, ties: { dia, ends, middle: Math.max(ends, Math.floor(spacingMid / 0.025 + 1e-6) * 0.025), zone, cross },
    use: Math.max(...checks.map((c) => c.use)), checks, load: { usual, most: Math.max(...forces.map((f) => f.load)), least: lightest }, steel: steel / area, worst: found.worst, tooSmall,
  };
}

function barsOf(shape: 'rect' | 'round', w: number, h: number, set: { count: number; dia: number }): ColumnBars {
  if (shape === 'round') return { ...set, across: 0, along: 0 };
  // Spreads the number asked for as evenly round the edge as it goes.
  const pairs = Math.max(0, Math.round((set.count - 4) / 2));
  const along = 2 + Math.round((pairs * h) / (w + h));
  const across = 2 + pairs - (along - 2);
  return { dia: set.dia, across, along, count: 2 * across + 2 * (along - 2) };
}

/** Beam strengths that meet at each node, split along the axes of the column there. */
export function jointNeeds(model: FrameModel, column: Member, beams: ReadonlyMap<string, BeamDesign>, share: number, roof: boolean): { need: JointNeed; pull: number } {
  const e = column.entity as Column;
  const axis = { x: Math.cos((e.rotation * Math.PI) / 180), y: Math.sin((e.rotation * Math.PI) / 180) };
  const head = column.nodes[column.nodes.length - 1]!;
  let [xp, xn, yp, yn] = [0, 0, 0, 0];
  let [xs, ys] = [0, 0];
  for (const m of model.beamsOn[column.floor + 1] ?? []) {
    const k = m.nodes.indexOf(head);
    const d = beams.get(m.id);
    if (k < 0 || !d || d.section) continue;
    const b = m.entity as { a: { x: number; y: number }; b: { x: number; y: number } };
    const l = Math.hypot(b.b.x - b.a.x, b.b.y - b.a.y);
    const dir = { x: (b.b.x - b.a.x) / l, y: (b.b.y - b.a.y) / l };
    const cx = Math.abs(dir.x * axis.x + dir.y * axis.y);
    const cy = Math.abs(dir.x * -axis.y + dir.y * axis.x);
    const sides: [number, number][] = [];
    if (k > 0) sides.push([-1, d.strength.hogEnd]);
    if (k < m.nodes.length - 1) sides.push([1, d.strength.hogStart]);
    for (const [s, hog] of sides) {
      const along = s * (dir.x * axis.x + dir.y * axis.y);
      const across = s * (dir.x * -axis.y + dir.y * axis.x);
      if (along > 0) xp += hog * cx;
      else xn += hog * cx;
      if (across > 0) yp += hog * cy;
      else yn += hog * cy;
      xs = Math.max(xs, d.strength.sag * cx);
      ys = Math.max(ys, d.strength.sag * cy);
    }
  }
  // When the frame sways, one side bends down over the column and the other bends up.
  const pullX = Math.max(xp, xn) + (xp && xn ? xs : 0);
  const pullY = Math.max(yp, yn) + (yp && yn ? ys : 0);
  return { need: roof ? { mx: 0, my: 0 } : { mx: (share * pullX) / 2, my: (share * pullY) / 2 }, pull: Math.max(pullX, pullY) };
}

/** Weight of the bars and ties of one storey of a column, kg, with laps. */
export function columnSteel(d: ColumnDesign): number {
  if (d.section) return 0;
  const lap = (50 * d.bars.dia) / 1000;
  const zone = Math.min(d.length, 2 * d.ties.zone);
  const loops = Math.ceil(zone / d.ties.ends) + Math.ceil(Math.max(0, d.length - zone) / d.ties.middle);
  const loop = (d.shape === 'round' ? Math.PI * (d.width - 0.08) : 2 * (d.width - 0.08) + 2 * (d.depth - 0.08)) + 0.2;
  const links = d.ties.cross * (Math.min(d.width, d.depth) + 0.1);
  return d.bars.count * barWeight(d.bars.dia) * (d.length + lap) + loops * (loop + links) * barWeight(d.ties.dia);
}
