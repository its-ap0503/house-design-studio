import { cross, dot, fromAngle, rad, sub } from '@/geometry/vec';
import type { Column, Footing, Id, Vec2 } from '@/model/types';
import { type Check, kN, kNm } from './beams';
import type { Code, Combo } from './codes';
import { barArea, barWeight, bendingSteel, bendingStrength } from './concrete';
import { COVER } from './materials';
import type { FrameModel, Member } from './model';
import { type Mesh, pickMesh } from './slabs';
import type { FrameResult } from './solve';

/** Pads slope down from the column. This is how thick they still are at their edges, m. */
export const edgeDepth = (depth: number): number => Math.min(depth, Math.max(0.15, Math.round((depth * 0.45) / 0.05) * 0.05));

/** What a column hands to its footing. */
export interface FootForce {
  /** kN, down positive. */
  load: number;
  /** Moments that tilt it along x and along y of the plan, kNm. */
  tx: number;
  ty: number;
  kind: Combo['kind'];
}

export interface FootingDesign {
  id: Id;
  kind: 'footing';
  shape: Footing['shape'];
  width: number;
  length: number;
  depth: number;
  founding: number;
  columns: Id[];
  /** Bars along the width and along the length, at the bottom. */
  bottom: [Mesh, Mesh];
  /** Bars at the top, along the length, for footings under several columns. */
  top: Mesh | null;
  use: number;
  checks: Check[];
  /** Everyday load, kN, and pressure on the ground, kN/m2. */
  load: number;
  pressure: number;
}

/** Combinations for the ground, which is checked with real loads: everyday, and with a sideways push. */
export function groundCombos(quake: boolean, wind: boolean): Combo[] {
  const out: Combo[] = [{ name: 'D + L', f: [1, 1, 0, 0, 0, 0, 0, 0], kind: 'gravity' }];
  for (const s of [1, -1]) for (const i of [0, 1]) {
    if (quake) out.push({ name: `D + L ${s > 0 ? '+' : '−'} E${i ? 'Y' : 'X'}`, f: [1, 0.5, i ? 0 : s, i ? s : 0, 0, 0, 0, 0], kind: 'quake' });
    if (wind) out.push({ name: `D + L ${s > 0 ? '+' : '−'} W${i ? 'Y' : 'X'}`, f: [1, 1, 0, 0, 0, 0, i ? 0 : s, i ? s : 0], kind: 'wind' });
  }
  return out;
}

/** Forces a column brings down to its foot, in the axes of the plan. */
export function footForces(model: FrameModel, m: Member, results: readonly FrameResult[], combos: readonly Combo[]): FootForce[] {
  const i = m.bars[0]!;
  const side = model.bars[i]!.side!;
  return combos.map((c) => {
    let load = 0;
    let along = 0;
    let across = 0;
    for (const [ci, r] of results.entries()) {
      const f = c.f[ci]!;
      if (!f) continue;
      const e = r.ends[i]!;
      load += f * e[0]!;
      // Local y points along `side`; bending about it tilts the foot across.
      along += f * e[5]!;
      across += f * -e[4]!;
    }
    return { load, tx: Math.abs(along * side.x - across * side.y), ty: Math.abs(along * side.y + across * side.x), kind: c.kind };
  });
}

/** Size of the pad a load needs on this ground. */
export function padSize(forces: readonly FootForce[], soil: number, bonus: number, w: number, d: number): number {
  let a = Math.max(0.9, Math.ceil((Math.max(w, d) + 0.4) / 0.05) * 0.05);
  for (; a < 6; a += 0.05) if (forces.every((f) => pressureUnder(f, a, a) <= soil * (f.kind === 'gravity' ? 1 : bonus))) break;
  return Math.round(a * 100) / 100;
}

/** Largest pressure under a rigid pad, with the weight of the pad and the soil on it counted as a tenth of the load. */
function pressureUnder(f: FootForce, bx: number, by: number): number {
  const p = Math.max(1, f.load * 1.1);
  const ex = f.tx / p;
  const ey = f.ty / p;
  const kx = (6 * ex) / bx;
  const ky = (6 * ey) / by;
  if (kx + ky <= 1) return (p / (bx * by)) * (1 + kx + ky);
  // Part of the pad lifts off: the load sits in the middle of what still presses.
  const [ux, uy] = [Math.max(0.05, bx / 2 - ex) * 3, Math.max(0.05, by / 2 - ey) * 3];
  return (2 * p) / (Math.min(bx, ux) * Math.min(by, uy)) * (ky < 0.2 || kx < 0.2 ? 1 : 0.75);
}

/** Checks a footing under one or more columns. */
export function designFooting(code: Code, fc: number, fy: number, soil: number, f: Footing, columns: readonly { entity: Column; forces: readonly FootForce[] }[]): FootingDesign {
  const area = f.width * f.length;
  const u = fromAngle(rad(f.rotation));
  const checks: Check[] = [];
  const d = f.depth - COVER.footing - 0.008;
  const factor = (code.gravity.dead + code.gravity.live) / 2;
  const everyday = columns.reduce((s, c) => s + c.forces[0]!.load, 0);
  // Where the columns stand on the footing: along its width and along its length.
  const spots = columns.map((c) => {
    const v = sub(c.entity.position, f.position);
    const turn = rad(c.entity.rotation - f.rotation);
    const flat = Math.abs(Math.cos(turn)) > 0.7;
    const [w, h] = c.entity.shape === 'round' ? [c.entity.width * 0.89, c.entity.width * 0.89] : flat ? [c.entity.width, c.entity.depth] : [c.entity.depth, c.entity.width];
    return { x: dot(v, u), y: cross(u, v), w, h, load: c.forces[0]!.load, c };
  });
  let worst = { use: 0, q: 0, limit: soil, from: 'D + L' };
  const kinds = columns[0]?.forces ?? [];
  for (const [i, k] of kinds.entries()) {
    const load = columns.reduce((s, c) => s + c.forces[i]!.load, 0);
    const tx = columns.reduce((s, c) => s + Math.abs(c.forces[i]!.tx * u.x) + Math.abs(c.forces[i]!.ty * u.y), 0) + Math.abs(spots.reduce((s, p, j) => s + p.x * columns[j]!.forces[i]!.load, 0));
    const ty = columns.reduce((s, c) => s + Math.abs(c.forces[i]!.tx * u.y) + Math.abs(c.forces[i]!.ty * u.x), 0) + Math.abs(spots.reduce((s, p, j) => s + p.y * columns[j]!.forces[i]!.load, 0));
    const q = pressureUnder({ load, tx, ty, kind: k.kind }, f.width, f.length);
    const limit = soil * (k.kind === 'gravity' ? 1 : code.groundBonus);
    if (q / limit > worst.use) worst = { use: q / limit, q, limit, from: k.kind === 'gravity' ? 'dead and live load' : k.kind === 'quake' ? 'an earthquake' : 'wind' };
  }
  checks.push({ title: 'Pressure on the ground', use: worst.use, acts: `${worst.q.toFixed(0)} kN/m²`, takes: `${worst.limit.toFixed(0)} kN/m²`, from: worst.from });

  const press = (factor * everyday) / area;
  // Under one column the pad bends both ways like brackets. Under several it also spans between them along its length.
  let bendW = 0;
  let bendL = 0;
  let lift = 0;
  let shear = 0;
  for (const p of spots) {
    const outW = Math.max(f.width / 2 - p.x, f.width / 2 + p.x) - p.w / 2;
    bendW = Math.max(bendW, (press * outW * outW) / 2 * (spots.length > 1 ? Math.min(2, f.length / spots.length / (p.h + 2 * d)) : 1));
    shear = Math.max(shear, press * Math.max(0, outW - d));
  }
  const row = [...spots].sort((a, b) => a.y - b.y);
  if (f.shape === 'raft') {
    // Works like a slab hung upside down on the columns.
    const near = (p: (typeof spots)[0]): number => Math.min(...spots.map((o) => (o === p ? Infinity : Math.hypot(o.x - p.x, o.y - p.y))));
    const span = Math.max(...spots.map(near));
    const out = Math.max(...[-1, 1].flatMap((k) => [f.width / 2 - Math.max(...spots.map((p) => k * p.x)), f.length / 2 - Math.max(...spots.map((p) => k * p.y))]));
    bendW = bendL = Math.max((press * out * out) / 2, (press * span * span) / 10);
    lift = (press * span * span) / 10;
    shear = press * Math.max(0, Math.max(out, span / 2) - 0.15 - d);
  } else if (spots.length === 1) {
    const p = spots[0]!;
    const outL = Math.max(f.length / 2 - p.y, f.length / 2 + p.y) - p.h / 2;
    bendL = (press * outL * outL) / 2;
    shear = Math.max(shear, press * Math.max(0, outL - d));
  } else {
    // Walks along the length and adds up what pushes up and what presses down.
    const n = 80;
    for (let i = 0; i <= n; i++) {
      const y = -f.length / 2 + (f.length * i) / n;
      let m = (press * (y + f.length / 2) ** 2) / 2;
      let v = press * (y + f.length / 2);
      for (const p of row) if (y > p.y) {
        m -= (factor * p.load * (y - p.y)) / f.width;
        v -= (factor * p.load) / f.width;
      }
      bendL = Math.max(bendL, m);
      lift = Math.max(lift, -m);
      if (!row.some((p) => Math.abs(y - p.y) < p.h / 2 + d)) shear = Math.max(shear, Math.abs(v));
    }
  }
  const least = code.steel.slabMin(fy) * f.depth;
  const steel = (m: number): Mesh => pickMesh(Math.max(least, bendingSteel(code, fc, fy, 1, d, m, 0.06).tension), Math.min(f.depth, 0.3), [10, 12, 16, 20]);
  const bottom: [Mesh, Mesh] = [steel(bendW), steel(bendL)];
  const top = spots.length > 1 ? steel(lift) : null;
  const bend = (title: string, m: number, mesh: Mesh): void => {
    if (m <= 0) return;
    const takes = bendingStrength(code, fc, fy, 1, d, barArea(mesh.dia) / mesh.spacing, 0, 0.06);
    checks.push({ title, use: m / takes, acts: `${kNm(m)} per metre`, takes: `${kNm(takes)} per metre` });
  };
  bend('Bending across the width', bendW, bottom[0]);
  bend('Bending along the length', bendL, bottom[1]);
  if (top) bend('Bending between the columns', lift, top);
  const rho = Math.min(barArea(bottom[0].dia) / bottom[0].spacing, barArea(bottom[1].dia) / bottom[1].spacing) / d;
  const own = code.phiShear * code.shear(fc, Math.max(rho, 0.0015), d) * d * 1000;
  checks.push({ title: 'Shear across the footing', use: shear / own, acts: `${kN(shear)} per metre`, takes: `${kN(own)} per metre` });
  let punch = { use: 0, acts: 0, takes: 1 };
  for (const p of spots) {
    const a = code.punchAt * d;
    // Half of the way out on each side, with round corners when the line is far from the column.
    const round = code.punchAt > 1;
    const edge = 2 * (p.w + p.h) + (round ? 2 * Math.PI * a : 8 * a);
    const inside = Math.min(area, round ? p.w * p.h + 2 * a * (p.w + p.h) + Math.PI * a * a : (p.w + 2 * a) * (p.h + 2 * a));
    const v = Math.max(0, factor * p.load - press * inside);
    const takes = code.phiShear * code.punch(fc, Math.min(p.w, p.h) / Math.max(p.w, p.h), rho, d) * edge * d * 1000;
    if (v / takes > punch.use) punch = { use: v / takes, acts: v, takes };
  }
  checks.push({ title: 'Column punching through', use: punch.use, acts: kN(punch.acts), takes: kN(punch.takes) });
  return {
    id: f.id, kind: 'footing', shape: f.shape, width: f.width, length: f.length, depth: f.depth, founding: f.founding, columns: columns.map((c) => c.entity.id), bottom, top, checks,
    use: Math.max(...checks.map((c) => c.use)), load: everyday, pressure: (everyday * 1.1) / area,
  };
}

/** Weight of the bars in a footing, kg. */
export function footingSteel(d: FootingDesign): number {
  const bars = (m: Mesh, l: number, over: number): number => (Math.floor((over - 0.1) / m.spacing) + 1) * (l - 0.1 + 0.3) * barWeight(m.dia);
  return bars(d.bottom[0], d.width, d.length) + bars(d.bottom[1], d.length, d.width) + (d.top ? bars(d.top, d.length, d.width) * 1.3 : 0);
}

export interface PadPlan {
  at: Vec2;
  width: number;
  length: number;
  depth: number;
  rotation: number;
  shape: Footing['shape'];
  columns: Id[];
}
