import type { Beam, Column } from '@/model/types';
import type { BeamDesign, Check, Envelope } from './beams';
import { kN, kNm } from './beams';
import type { Code } from './codes';
import type { ColumnDesign, ColumnForce } from './columns';
import { STEEL_STIFFNESS, steelSection, steelValues } from './materials';
import type { Member } from './model';

/* Rolled steel beams and columns by the limit state method, close to IS 800, AISC 360 and EN 1993 alike. */

/** Yield strength of structural steel, MPa, and what the code divides it by. */
const FY = { IS: 250, ACI: 345, EC: 275 } as const;
const GAMMA = { IS: 1.1, ACI: 1 / 0.9, EC: 1 } as const;

export function designSteelBeam(code: Code, m: Member, env: Envelope & { ruled: { sag: string; hog: string; shear: string } }): BeamDesign {
  const e = m.entity as Beam;
  const s = steelSection(code.id, 'beams', e.width, e.depth);
  const v = steelValues(s);
  const f = (FY[code.id] / GAMMA[code.id]) * 1000;
  const L = m.length;
  const sag = Math.max(...env.sag);
  const hog = Math.max(...env.hog);
  const shear = Math.max(...env.shear);
  const full = v.Z * f;
  // The slab holds the top. Where the beam hogs, its free bottom edge can bow out sideways over about a quarter of the span.
  const free = !m.held[0] || !m.held[1] ? L : L * 0.25;
  const slim = free / (Math.sqrt(v.Iw / v.A) * 86);
  const bowed = full * Math.min(1, slim < 0.4 ? 1 : 1 / (1 + 0.45 * (slim - 0.2) ** 1.6));
  const takesShear = (s.depth * s.web * f) / Math.sqrt(3);
  const cantilever = !m.held[0] || !m.held[1];
  // Movement between the supports, taken from the line that joins the ends.
  const [a, b] = [env.sink[0]!, env.sink[env.sink.length - 1]!];
  const sink = cantilever ? Math.abs(b - a) : Math.max(...env.sink.map((x, j) => x - (a + ((b - a) * env.s[j]!) / L)));
  const most = L / (cantilever ? 150 : 300);
  const checks: Check[] = [];
  if (sag > 0.5) checks.push({ title: 'Bending in the middle', use: sag / full, acts: kNm(sag), takes: kNm(full), from: env.ruled.sag });
  if (hog > 0.5) checks.push({ title: 'Bending over the supports', use: hog / bowed, acts: kNm(hog), takes: kNm(bowed), from: env.ruled.hog });
  checks.push({ title: 'Shear near the supports', use: shear / takesShear, acts: kN(shear), takes: kN(takesShear), from: env.ruled.shear });
  checks.push({ title: 'Stiff enough not to sag', use: sink / most, acts: `${(sink * 1000).toFixed(1)} mm`, takes: `${(most * 1000).toFixed(1)} mm` });
  const none = { count: 0, dia: 0 };
  const use = Math.max(...checks.map((c) => c.use));
  return {
    id: m.id, kind: 'beam', floor: m.floor, width: e.width, depth: e.depth, length: L, clear: L, bottom: none, top: none, start: null, end: null, side: null, ties: { dia: 0, legs: 0, ends: 0, middle: 0, zone: 0 },
    checks, strength: { hogStart: bowed, hogEnd: bowed, sag: full }, on: [null, null], tooSmall: use > 1, use, section: s.name, forces: { s: env.s, sag: env.sag, hog: env.hog, shear: env.shear, usual: env.usual, sink: env.sink },
  };
}

/** Share of the squash load a slim steel column keeps before it bows: curve b or c of IS 800 and EN 1993. */
export function buckling(slim: number, curve: number): number {
  const k = 0.5 * (1 + curve * (slim - 0.2) + slim * slim);
  return Math.min(1, 1 / (k + Math.sqrt(Math.max(0, k * k - slim * slim))));
}

export function designSteelColumn(code: Code, m: Member, forces: readonly ColumnForce[], usual: number): ColumnDesign {
  const e = m.entity as Column;
  const s = steelSection(code.id, 'columns', e.width, e.depth);
  const v = steelValues(s);
  const fy = FY[code.id] * 1000;
  const f = fy / GAMMA[code.id];
  const clear = Math.max(...m.stops.map((q, i) => (i ? q - m.stops[i - 1]! : 0)));
  const slim = (I: number): number => (1.2 * clear) / (Math.PI * Math.sqrt((I / v.A) * (STEEL_STIFFNESS / fy)));
  const keep = Math.min(buckling(slim(v.I), 0.34), buckling(slim(v.Iw), 0.49));
  const [N, Mw, Ms] = [v.A * f * keep, v.Zw * f, v.Z * f];
  let use = 0;
  let worst = forces[0]!;
  for (const q of forces) {
    const n = Math.max(0, q.load) / N;
    // Moments grow as the load bows the column further.
    const u = n + (1 + 0.6 * n) * (0.9 * (q.my / Ms) + 0.9 * (q.mx / Mw));
    if (u > use) [use, worst] = [u, q];
  }
  const most = Math.max(...forces.map((q) => q.load));
  const shear = Math.max(...forces.map((q) => Math.max(q.vx, q.vy)));
  const takesShear = (s.depth * s.web * f) / Math.sqrt(3);
  const checks: Check[] = [
    { title: 'Load and bending together', use, acts: `${kN(worst.load)} with ${kNm(worst.mx)} and ${kNm(worst.my)}`, takes: `${(100 / Math.max(use, 0.01)).toFixed(0)} % of that`, from: worst.from },
    { title: 'Bowing out under the load alone', use: most / N, acts: kN(most), takes: kN(N) },
    { title: 'Shear', use: shear / takesShear, acts: kN(shear), takes: kN(takesShear) },
  ];
  const top = Math.max(...checks.map((c) => c.use));
  return {
    id: m.id, kind: 'column', level: m.floor, shape: 'steel', width: e.width, depth: e.depth, length: m.length, bars: { count: 0, dia: 0, across: 0, along: 0 }, ties: { dia: 0, ends: 0, middle: 0, zone: 0, cross: 0 }, use: top, checks,
    load: { usual, most, least: Math.min(...forces.map((q) => q.load)) }, steel: 1, worst: { load: worst.load, mx: worst.mx, my: worst.my, from: worst.from }, section: s.name, tooSmall: top > 1,
  };
}

/** kg per metre of a rolled section. */
export const steelPerMetre = (code: Code, kind: 'beams' | 'columns', width: number, depth: number): number => steelValues(steelSection(code.id, kind, width, depth)).A * 7850;
