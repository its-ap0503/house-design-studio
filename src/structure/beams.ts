import type { Beam } from '@/model/types';
import type { Code, Combo } from './codes';
import { barArea, barWeight, bendingSteel, bendingStrength, tiesFor } from './concrete';
import { COVER } from './materials';
import type { FrameModel, Member } from './model';
import { type FrameResult, type LoadCase, alongBar } from './solve';
import { STEPS } from './loads';

export interface BarSet {
  count: number;
  dia: number;
}

/** One thing that was checked, in words anybody can follow. */
export interface Check {
  title: string;
  /** Share of what it can take. Over 1 is too much. */
  use: number;
  /** What acts on it and what it can take, ready to print. */
  acts: string;
  takes: string;
  /** Load combination that rules, when there is one. */
  from?: string;
}

/** Largest and smallest forces along a beam over all load combinations. */
export interface Envelope {
  /** Distance from the start, m. */
  s: number[];
  /** Sagging moment, kNm. */
  sag: number[];
  /** Hogging moment as a positive number, kNm. */
  hog: number[];
  /** Shear without sign, kN. */
  shear: number[];
  /** Under dead and live load alone, for the diagram and for capacity design. */
  usual: { moment: number[]; shear: number[] };
  /** Downward movement under dead and live load, m, short term. */
  sink: number[];
}

export interface BeamDesign {
  id: string;
  kind: 'beam';
  floor: number;
  width: number;
  depth: number;
  /** Between the middles of the supports, and between their faces. */
  length: number;
  clear: number;
  /** Bars at the bottom, all along. */
  bottom: BarSet;
  /** Bars at the top, all along. */
  top: BarSet;
  /** More bars at the top over the start and the end, a quarter of the span long. */
  start: BarSet | null;
  end: BarSet | null;
  /** Bars half way up deep beams. */
  side: BarSet | null;
  ties: { dia: number; legs: number; ends: number; middle: number; zone: number };
  use: number;
  checks: Check[];
  forces: Envelope;
  /** Bending strength over the start, over the end and in the middle, kNm. */
  strength: { hogStart: number; hogEnd: number; sag: number };
  /** Beams of the same size and with the same bars that go on in line, before the start and after the end. */
  on: [string | null, string | null];
  /** Steel section, when it is one. */
  section?: string;
  /** Too small whatever bars go in. */
  tooSmall: boolean;
}

/** Bars that a beam shares with those next to it. `start` and `end` are the ones over the supports, on top of those that run through. */
export interface SharedBars {
  bottom: BarSet;
  top: BarSet;
  start?: BarSet | null;
  end?: BarSet | null;
}

const n1 = (x: number): string => x.toFixed(Math.abs(x) < 10 ? 1 : 0);
export const kN = (x: number): string => `${n1(x)} kN`;
export const kNm = (x: number): string => `${n1(x)} kNm`;

/** Forces along a beam for every load case, joined over its bars, then combined. Values inside a column count at its face. */
export function envelope(model: FrameModel, m: Member, cases: readonly LoadCase[], results: readonly FrameResult[], combos: readonly Combo[], halves: readonly number[]): Envelope & { ruled: { sag: string; hog: string; shear: string } } {
  const s: number[] = [];
  const M: number[][] = cases.map(() => []);
  const V: number[][] = cases.map(() => []);
  const sink: number[] = [];
  for (const [k, i] of m.bars.entries()) {
    const from = m.stops[k]!;
    const L = m.stops[k + 1]! - from;
    const p = model.nodes[model.bars[i]!.a]!;
    const q = model.nodes[model.bars[i]!.b]!;
    const real = Math.hypot(p.x - q.x, p.y - q.y);
    const lo = m.onColumn[k] ? Math.min(halves[k] ?? 0, L * 0.4) : 0;
    const hi = L - (m.onColumn[k + 1] ? Math.min(halves[k + 1] ?? 0, L * 0.4) : 0);
    const each = cases.map((c, ci) => alongBar(results[ci]!.ends[i]!, c.bars.get(i), real, STEPS));
    // The line of the beam bends as its moments say; two rounds of adding up give the movement.
    const flex = model.bars[i]!.E * model.bars[i]!.Iy;
    const u = [0, 1].map((ci) => ({ a: results[ci]!.moves[model.bars[i]!.a]![2]!, b: results[ci]!.moves[model.bars[i]!.b]![2]! }));
    const h = real / STEPS;
    const usual = Array.from({ length: STEPS + 1 }, (_x, j) => each[0]!.moment[j]! + each[1]!.moment[j]!);
    const dip = [0];
    let slope = 0;
    for (let j = 1; j <= STEPS; j++) {
      const bend = (usual[j - 1]! + usual[j]!) / 2 / flex;
      dip.push(dip[j - 1]! + slope * h + (bend * h * h) / 2);
      slope += bend * h;
    }
    for (let j = 0; j <= STEPS; j++) {
      const at = (j / STEPS) * L;
      const x = Math.min(hi, Math.max(lo, at));
      const f = (x / L) * STEPS;
      const j0 = Math.min(STEPS - 1, Math.floor(f));
      const t = f - j0;
      s.push(from + x);
      for (const [ci, e] of each.entries()) {
        M[ci]!.push(e.moment[j0]! * (1 - t) + e.moment[j0 + 1]! * t);
        V[ci]!.push(e.shear[j0]! * (1 - t) + e.shear[j0 + 1]! * t);
      }
      const line = (u[0]!.a + u[1]!.a) * (1 - j / STEPS) + (u[0]!.b + u[1]!.b) * (j / STEPS);
      sink.push(-(line + dip[j]! - (dip[STEPS]! * j) / STEPS));
    }
  }
  const out = { s, sag: s.map(() => 0), hog: s.map(() => 0), shear: s.map(() => 0), usual: { moment: s.map((_x, j) => M[0]![j]! + M[1]![j]!), shear: s.map((_x, j) => V[0]![j]! + V[1]![j]!) }, sink, ruled: { sag: '', hog: '', shear: '' } };
  const top = { sag: 0, hog: 0, shear: 0 };
  for (const c of combos) for (let j = 0; j < s.length; j++) {
    let a = 0;
    let v = 0;
    for (let ci = 0; ci < cases.length; ci++) {
      const f = c.f[ci]!;
      if (!f) continue;
      a += f * M[ci]![j]!;
      v += f * V[ci]![j]!;
    }
    if (a > out.sag[j]!) out.sag[j] = a;
    if (-a > out.hog[j]!) out.hog[j] = -a;
    if (Math.abs(v) > out.shear[j]!) out.shear[j] = Math.abs(v);
    if (a > top.sag) [top.sag, out.ruled.sag] = [a, c.name];
    if (-a > top.hog) [top.hog, out.ruled.hog] = [-a, c.name];
    if (Math.abs(v) > top.shear) [top.shear, out.ruled.shear] = [Math.abs(v), c.name];
  }
  return out;
}

const TIE = 0.008;
/** Bars that fit side by side into a beam. */
const perRow = (width: number, dia: number): number => Math.max(2, Math.floor((width - 2 * (COVER.beam + TIE) + Math.max(0.025, dia / 1000)) / (dia / 1000 + Math.max(0.025, dia / 1000))));

/** Depth from the squeezed edge to the middle of the bars. */
function reach(width: number, depth: number, count: number, dia: number): number {
  const row = perRow(width, dia);
  const one = COVER.beam + TIE + dia / 2000;
  if (count <= row) return depth - one;
  const second = count - row;
  return depth - one - (second / count) * (dia / 1000 + 0.025);
}

/** Lightest set of bars with at least this area. */
export function pickBars(area: number, width: number, dias: readonly number[], least = 2, taken = 0): BarSet | null {
  let best: BarSet | null = null;
  let low = Infinity;
  for (const dia of dias) {
    const most = perRow(width, dia) * 2 - taken;
    for (let count = least; count <= most; count++) {
      const a = barArea(dia, count);
      if (a < area) continue;
      // Few bars in one row are easier to place and to pour around.
      const cost = a * (1 + 0.03 * Math.max(0, count + taken - perRow(width, dia)) + 0.012 * count);
      if (cost < low) {
        low = cost;
        best = { count, dia };
      }
      break;
    }
  }
  return best;
}

const DIAS = [12, 16, 20, 25, 32];
export const setText = (b: BarSet): string => `${b.count} × ${b.dia} mm`;

/** Designs a concrete beam: bars, ties and every check. */
export function designBeam(code: Code, fc: number, fy: number, ductile: boolean, quake: boolean, m: Member, env: Envelope & { ruled: { sag: string; hog: string; shear: string } }, halves: [number, number], shared?: SharedBars): BeamDesign {
  const e = m.entity as Beam;
  const { width: b, depth: D } = e;
  const L = m.length;
  const clear = Math.max(0.3, L - (m.onColumn[0] ? halves[0] : 0) - (m.onColumn[m.onColumn.length - 1] ? halves[1] : 0));
  const strict = ductile && quake;
  const least = code.steel.beamMin(fc, fy, strict) * b * D;
  const peak = (list: readonly number[], from: number, to: number): number => env.s.reduce((t, x, j) => (x >= from - 1e-6 && x <= to + 1e-6 ? Math.max(t, list[j]!) : t), 0);
  const sag = peak(env.sag, 0, L);
  const hogStart = peak(env.hog, 0, L * 0.35);
  const hogEnd = peak(env.hog, L * 0.65, L);
  const hogMid = peak(env.hog, L * 0.3, L * 0.7);
  const d0 = D - 0.05;
  const need = (moment: number, d = d0) => bendingSteel(code, fc, fy, b, d, moment);
  const nSag = need(sag);
  const nStart = need(hogStart);
  const nEnd = need(hogEnd);
  let tooSmall = nSag.tooSmall || nStart.tooSmall || nEnd.tooSmall;
  const free = !m.held[0] || !m.held[1];

  // Bottom bars run right through. In earthquake country they carry half of what the top carries at a column.
  let bottomNeed = Math.max(least, nSag.tension, nStart.squeezed, nEnd.squeezed, strict ? Math.max(nStart.tension, nEnd.tension) / 2 : 0);
  let topNeed = Math.max(least, need(hogMid).tension, nSag.squeezed, strict ? Math.max(nStart.tension, nEnd.tension) / 4 : 0);
  const own = e.rebar;
  let bottom: BarSet = { count: 2, dia: 12 };
  let top: BarSet = { count: 2, dia: 12 };
  let start: BarSet | null = null;
  let end: BarSet | null = null;
  let strength = { hogStart: 0, hogEnd: 0, sag: 0 };
  for (let round = 0; round < 3; round++) {
    bottom = own?.main ?? shared?.bottom ?? pickBars(bottomNeed, b, DIAS) ?? { count: perRow(b, 25) * 2, dia: 25 };
    top = own?.top ?? shared?.top ?? pickBars(topNeed, b, DIAS, 2) ?? { count: perRow(b, 25), dia: 25 };
    const extra = (area: number): BarSet | null => {
      const more = area - barArea(top.dia, top.count);
      if (more <= area * 0.02 || own?.top) return null;
      return pickBars(more, b, DIAS.filter((x) => Math.abs(DIAS.indexOf(x) - DIAS.indexOf(top.dia)) <= 1), 1, top.count) ?? { count: Math.max(1, perRow(b, 25) * 2 - top.count), dia: 25 };
    };
    start = shared?.start !== undefined ? shared.start : extra(Math.max(nStart.tension, least));
    end = shared?.end !== undefined ? shared.end : extra(Math.max(nEnd.tension, least));
    // With the bars known, their real depth is known, and so is the real strength.
    const topAt = (x: BarSet | null): { a: number; d: number } => ({ a: barArea(top.dia, top.count) + (x ? barArea(x.dia, x.count) : 0), d: reach(b, D, top.count + (x?.count ?? 0), Math.max(top.dia, x?.dia ?? 0)) });
    const under = barArea(bottom.dia, bottom.count);
    const dSag = reach(b, D, bottom.count, bottom.dia);
    const sagTake = bendingStrength(code, fc, fy, b, dSag, under, barArea(top.dia, top.count));
    const [ts, te] = [topAt(start), topAt(end)];
    strength = { sag: sagTake, hogStart: bendingStrength(code, fc, fy, b, ts.d, ts.a, under), hogEnd: bendingStrength(code, fc, fy, b, te.d, te.a, under) };
    let good = true;
    if (sag > sagTake) {
      bottomNeed = Math.max(bottomNeed, under) * Math.min(1.25, (sag / sagTake) * 1.02);
      good = false;
    }
    if (hogStart > strength.hogStart) {
      nStart.tension *= Math.min(1.25, (hogStart / strength.hogStart) * 1.03);
      good = false;
    }
    if (hogEnd > strength.hogEnd) {
      nEnd.tension *= Math.min(1.25, (hogEnd / strength.hogEnd) * 1.03);
      good = false;
    }
    if (good || own?.main) break;
    topNeed = Math.max(topNeed, strict ? Math.max(nStart.tension, nEnd.tension) / 4 : 0);
  }

  const topMost = barArea(top.dia, top.count) + Math.max(start ? barArea(start.dia, start.count) : 0, end ? barArea(end.dia, end.count) : 0);
  if (Math.max(topMost, barArea(bottom.dia, bottom.count)) > code.steel.beamMax * b * D * 1.02) tooSmall = true;

  // Shear a little way in from the support, where it starts to matter.
  const inFrom = d0 + (m.onColumn[0] ? halves[0] : 0);
  const inTo = L - d0 - (m.onColumn[m.onColumn.length - 1] ? halves[1] : 0);
  const atEnds = Math.max(peak(env.shear, inFrom, Math.max(inFrom, L * 0.3)), peak(env.shear, Math.min(inTo, L * 0.7), inTo));
  const onFrame = m.onColumn[0] && m.onColumn[m.onColumn.length - 1];
  let shear = atEnds || peak(env.shear, 0, L);
  let shearFrom = env.ruled.shear;
  if (strict && onFrame) {
    // The ties must outlast the bars: shear when both ends bend to their full strength.
    const gravity = Math.max(...env.usual.shear.map(Math.abs)) * 1.2;
    const sway = (1.4 * Math.max(strength.hogStart, strength.hogEnd) + 1.4 * strength.sag) / clear;
    const capacity = gravity + sway;
    if (capacity > shear) {
      shear = capacity;
      shearFrom = 'both ends bending to their full strength';
    }
  }
  const rho = Math.min(barArea(top.dia, top.count), barArea(bottom.dia, bottom.count)) / (b * d0);
  const thin = Math.min(bottom.dia, top.dia) / 1000;
  const zoneMax = strict && !free ? Math.max(0.1, Math.min(d0 / 4, 6 * thin)) : Math.min(0.75 * d0, 0.3);
  const midMax = strict ? Math.min(d0 / 2, 0.3) : Math.min(0.75 * d0, 0.3);
  const ends = own?.ties ? { dia: own.ties.dia, legs: 2, spacing: own.ties.spacing, use: tiesUse(code, fc, fy, b, d0, shear, rho, own.ties) } : tiesFor(code, fc, fy, b, d0, shear, rho, zoneMax, !(strict && onFrame));
  const midShear = Math.max(peak(env.shear, L * 0.3, L * 0.7), shear * 0.5);
  const middle = own?.ties ? ends : tiesFor(code, fc, fy, b, d0, midShear, rho, midMax);
  const ties = { dia: ends.dia, legs: ends.legs, ends: ends.spacing, middle: Math.max(ends.spacing, middle.dia > ends.dia || middle.legs > ends.legs ? ends.spacing : middle.spacing), zone: Math.min(2 * D, L / 3) };
  if (ends.use > 1) tooSmall = true;

  // Sagging: the usual limits of span over depth.
  const kind = free ? 'cantilever' : beamEndKind(env, L);
  const rhoHave = barArea(bottom.dia, bottom.count) / (b * d0);
  const limit = free
    ? code.slender('cantilever', 'beam', fy, topMost / (b * d0), Math.max(hogStart, hogEnd) > 0 ? need(Math.max(hogStart, hogEnd)).tension / (b * d0) : 0.001, rhoHave, fc)
    : code.slender(kind, 'beam', fy, rhoHave, nSag.tension / (b * d0), barArea(top.dia, top.count) / (b * d0), fc);
  const ratio = clear / (code.id === 'ACI' ? D : d0);
  const checks: Check[] = [];
  if (sag > 0.5) checks.push({ title: 'Bending in the middle', use: sag / strength.sag, acts: kNm(sag), takes: kNm(strength.sag), from: env.ruled.sag });
  if (hogStart > 0.5) checks.push({ title: 'Bending over the first support', use: hogStart / strength.hogStart, acts: kNm(hogStart), takes: kNm(strength.hogStart), from: env.ruled.hog });
  if (hogEnd > 0.5) checks.push({ title: 'Bending over the second support', use: hogEnd / strength.hogEnd, acts: kNm(hogEnd), takes: kNm(strength.hogEnd), from: env.ruled.hog });
  checks.push({ title: 'Shear near the supports', use: ends.use, acts: kN(shear), takes: kN(shear / Math.max(ends.use, 1e-6)), from: shearFrom });
  checks.push({ title: 'Stiff enough not to sag', use: ratio / limit, acts: `span is ${ratio.toFixed(1)} × depth`, takes: `up to ${limit.toFixed(1)} × depth` });
  const side = D > 0.75 ? { count: 2 * Math.ceil((D - 0.35) / 0.3), dia: 10 } : null;
  return {
    id: m.id, kind: 'beam', floor: m.floor, width: b, depth: D, length: L, clear, bottom, top, start, end, side, ties, checks, strength, on: [null, null], tooSmall,
    use: Math.max(...checks.map((c) => c.use), tooSmall ? 1.01 : 0),
    forces: { s: env.s, sag: env.sag, hog: env.hog, shear: env.shear, usual: env.usual, sink: env.sink },
  };
}

function tiesUse(code: Code, fc: number, fy: number, b: number, d: number, shear: number, rho: number, ties: { dia: number; spacing: number }): number {
  const own = code.shear(fc, rho, d) * b * d * 1000;
  const steel = (barArea(ties.dia, 2) * code.yield(Math.min(fy, 500)) * 1000 * code.tieReach * d) / ties.spacing;
  const v = shear / code.phiShear;
  return Math.max(v / (code.shearLimit(fc) * b * d * 1000), v / (code.shearAdds ? own + steel : Math.max(own, steel)));
}

/** Whether the beam runs on past its ends, judged by the moment it has there under everyday load. */
export function beamEndKind(env: Pick<Envelope, 'usual' | 's'>, L: number): 'simple' | 'end' | 'inner' {
  const big = Math.max(...env.usual.moment, 1);
  const at = (from: number, to: number): number => Math.max(0, ...env.usual.moment.map((m, j) => (env.s[j]! >= from && env.s[j]! <= to ? -m : 0)));
  const firm = [at(0, L * 0.1) > big * 0.35, at(L * 0.9, L) > big * 0.35];
  return firm[0] && firm[1] ? 'inner' : firm[0] || firm[1] ? 'end' : 'simple';
}

/** Weight of the bars and ties of a beam, kg, with laps and hooks. */
export function beamSteel(d: BeamDesign): number {
  if (d.section) return 0;
  const L = d.length;
  const run = (b: BarSet | null, l: number): number => (b ? b.count * barWeight(b.dia) * l : 0);
  const hook = 0.6;
  const zone = Math.min(L, 2 * d.ties.zone);
  const loops = Math.ceil(zone / d.ties.ends) + Math.ceil(Math.max(0, L - zone) / d.ties.middle);
  const loop = (2 * (d.width - 0.05) + 2 * (d.depth - 0.05) + 0.2) * (d.ties.legs / 2);
  return run(d.bottom, L + hook) + run(d.top, L + hook) + run(d.start, L * 0.25 + hook / 2) + run(d.end, L * 0.25 + hook / 2) + run(d.side, L) + loops * loop * barWeight(d.ties.dia);
}
