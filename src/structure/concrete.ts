import type { Code } from './codes';

/* Strength of reinforced concrete sections. Lengths in metres, strengths in MPa, forces in kN and kNm. */

const ES = 2e5;
export const barArea = (dia: number, count = 1): number => (count * Math.PI * (dia / 1000) ** 2) / 4;
/** Weight of a bar, kg/m. */
export const barWeight = (dia: number): number => (dia * dia) / 162.2;

/** Bending moment a rectangle takes with steel on the pulled side only and on both sides. */
export function bendingStrength(code: Code, fc: number, fy: number, b: number, d: number, tension: number, squeezed = 0, top = 0.05): number {
  const s = code.block.stress(fc) * fc * 1000;
  const k = code.block.depth(fc);
  const fyd = code.yield(fy) * 1000;
  // Finds the neutral axis at which push and pull are equal.
  const push = (x: number): number => s * b * k * x + squeezed * topStress(x);
  const topStress = (x: number): number => Math.min(fyd, Math.max(0, code.block.strain * (1 - top / x) * ES * 1000)) - (top < k * x ? s : 0);
  const pull = (x: number): number => tension * Math.min(fyd, code.block.strain * Math.max(0, d / x - 1) * ES * 1000);
  let lo = 1e-5;
  let hi = d;
  for (let i = 0; i < 50; i++) {
    const m = (lo + hi) / 2;
    if (push(m) < pull(m)) lo = m;
    else hi = m;
  }
  const x = (lo + hi) / 2;
  const phi = code.phi(code.block.strain * (d / x - 1), fy);
  return phi * (s * b * k * x * (d - (k * x) / 2) + squeezed * Math.max(0, topStress(x)) * (d - top));
}

export interface SteelNeed {
  /** m2 */
  tension: number;
  squeezed: number;
  /** The concrete is too small for this moment however much steel goes in. */
  tooSmall: boolean;
}

/** Steel a rectangle needs for a moment. Adds bars on the squeezed side when the concrete alone would crush. */
export function bendingSteel(code: Code, fc: number, fy: number, b: number, d: number, moment: number, top = 0.05): SteelNeed {
  const s = code.block.stress(fc) * fc * 1000;
  const k = code.block.depth(fc);
  const fyd = code.yield(fy) * 1000;
  const xMax = code.axis(fy) * d;
  const phi = code.phi(code.block.strain * (d / xMax - 1) + 1e-9, fy);
  const M = moment / phi;
  const most = s * b * k * xMax * (d - (k * xMax) / 2);
  const max = code.steel.beamMax * b * (d + 0.04);
  if (M <= most) {
    const y = d - Math.sqrt(Math.max(0, d * d - (2 * M) / (s * b)));
    const tension = (s * b * y) / fyd;
    return { tension, squeezed: 0, tooSmall: tension > max };
  }
  const extra = M - most;
  const fsc = Math.min(fyd, code.block.strain * (1 - top / xMax) * ES * 1000) - s;
  const squeezed = extra / (fsc * (d - top));
  const tension = (s * b * k * xMax) / fyd + (extra / (d - top)) / fyd;
  return { tension, squeezed, tooSmall: tension > max || squeezed > max || top > xMax * 0.8 };
}

export interface BarSpot {
  x: number;
  y: number;
  /** m2 */
  a: number;
}

/** Bars round the edge of a column. */
export interface ColumnBars {
  count: number;
  dia: number;
  /** Bars along the faces parallel to its width and to its depth, corners included. */
  across: number;
  along: number;
}

/** Places the bars of a column, measured from its middle: x along the width, y along the depth. */
export function columnSpots(shape: 'rect' | 'round', width: number, depth: number, bars: ColumnBars, inset: number): BarSpot[] {
  const a = barArea(bars.dia);
  if (shape === 'round') {
    const r = width / 2 - inset;
    return Array.from({ length: bars.count }, (_x, i) => ({ x: r * Math.cos((2 * Math.PI * i) / bars.count), y: r * Math.sin((2 * Math.PI * i) / bars.count), a }));
  }
  const w = width / 2 - inset;
  const h = depth / 2 - inset;
  const out: BarSpot[] = [];
  for (let i = 0; i < bars.across; i++) for (const s of [-1, 1]) out.push({ x: -w + (2 * w * i) / (bars.across - 1), y: s * h, a });
  for (let i = 1; i < bars.along - 1; i++) for (const s of [-1, 1]) out.push({ x: s * w, y: -h + (2 * h * i) / (bars.along - 1), a });
  return out;
}

/** Sensible ways to put bars into a column of this size, lightest first. */
export function columnChoices(shape: 'rect' | 'round', width: number, depth: number, min: number, max: number): ColumnBars[] {
  const area = shape === 'round' ? (Math.PI * width * width) / 4 : width * depth;
  const out: ColumnBars[] = [];
  const need = (l: number): number => Math.max(2, Math.ceil((l - 0.1) / 0.3) + 1);
  for (const dia of [12, 16, 20, 25, 32]) {
    if (shape === 'round') {
      for (const count of [6, 8, 10, 12, 16]) out.push({ count, dia, across: 0, along: 0 });
      continue;
    }
    for (let across = need(width); across <= Math.max(2, Math.floor((width - 0.1) / 0.075) + 1) && across <= 6; across++) {
      for (let along = need(depth); along <= Math.max(2, Math.floor((depth - 0.1) / 0.075) + 1) && along <= 7; along++) {
        const count = 2 * across + 2 * (along - 2);
        if (count >= 4 && Math.abs(across / along - width / depth) < 1.2) out.push({ count, dia, across, along });
      }
    }
  }
  return out.filter((c) => { const r = barArea(c.dia, c.count) / area; return r >= min && r <= max; }).sort((p, q) => barArea(p.dia, p.count) - barArea(q.dia, q.count) || p.count - q.count);
}

/** Moment a column takes together with a load, bent along its depth (`y`) or its width (`x`). Load in kN, squeezing positive. */
export function columnMoment(code: Code, fc: number, fy: number, shape: 'rect' | 'round', width: number, depth: number, spots: readonly BarSpot[], way: 'x' | 'y', load: number): number {
  const b = way === 'y' ? width : depth;
  const h = way === 'y' ? depth : width;
  const s = code.block.stress(fc) * fc * 1000;
  const k = code.block.depth(fc);
  const fyd = code.yield(fy) * 1000;
  const e = code.block.strain;
  const rows = spots.map((p) => ({ at: h / 2 - (way === 'y' ? p.y : p.x), a: p.a }));
  const far = Math.max(...rows.map((r) => r.at));
  const state = (x: number): { n: number; m: number } => {
    const a = Math.min(h, k * x);
    let n: number;
    let m: number;
    if (shape === 'round') {
      // The squeezed part of a circle.
      const r = h / 2;
      const c = Math.min(1, Math.max(-1, 1 - a / r));
      const t = Math.acos(c);
      const area = r * r * (t - Math.sin(t) * Math.cos(t));
      n = s * area;
      m = area > 0 ? n * ((2 * r * Math.sin(t) ** 3) / (3 * (t - Math.sin(t) * Math.cos(t)))) : 0;
    } else {
      n = s * b * a;
      m = n * (h / 2 - a / 2);
    }
    for (const r of rows) {
      const strain = e * (1 - r.at / x);
      const f = Math.max(-fyd, Math.min(fyd, strain * ES * 1000)) - (r.at < a ? s : 0);
      n += f * r.a;
      m += f * r.a * (h / 2 - r.at);
    }
    const phi = code.phi(e * (far / x - 1), fy);
    return { n: phi * n, m: phi * m };
  };
  let lo = h * 1e-3;
  let hi = h * 20;
  if (state(hi).n < load) return 0;
  if (state(lo).n > load) return 0;
  for (let i = 0; i < 45; i++) {
    const x = Math.sqrt(lo * hi);
    if (state(x).n < load) lo = x;
    else hi = x;
  }
  return Math.max(0, state(Math.sqrt(lo * hi)).m);
}

/** Share of its strength a column uses under a load with moments both ways. */
export function columnUse(code: Code, fc: number, fy: number, shape: 'rect' | 'round', width: number, depth: number, spots: readonly BarSpot[], load: number, mx: number, my: number): number {
  const area = shape === 'round' ? (Math.PI * width * width) / 4 : width * depth;
  const steel = spots.reduce((t, p) => t + p.a, 0);
  const full = code.squash(fc, fy, area - steel, steel);
  const pressed = load / full;
  if (pressed > 1) return pressed;
  const cx = columnMoment(code, fc, fy, shape, width, depth, spots, 'x', load);
  const cy = columnMoment(code, fc, fy, shape, width, depth, spots, 'y', load);
  if (cx <= 0 || cy <= 0) return Math.max(pressed, mx + my > 0 ? 9 : 0);
  if (shape === 'round') return Math.max(pressed, Math.hypot(mx, my) / cx);
  const p = code.biaxial(Math.max(0, load), full);
  return Math.max(pressed, ((mx / cx) ** p + (my / cy) ** p) ** (1 / p));
}

/** Ties needed for a shear force: legs, diameter and spacing. */
export function tiesFor(code: Code, fc: number, fy: number, b: number, d: number, shear: number, rho: number, most: number, trustConcrete = true): { dia: number; legs: number; spacing: number; use: number } {
  const v = shear / code.phiShear;
  const own = trustConcrete ? code.shear(fc, rho, d) * b * d * 1000 : 0;
  const limit = code.shearLimit(fc) * b * d * 1000;
  const need = v <= own ? 0 : code.shearAdds ? v - own : v;
  const fyt = Math.min(fy, 500);
  let last = { dia: 10, legs: 4, spacing: 0.075, use: v / limit };
  for (const [dia, legs] of [[8, 2], [10, 2], [8, 4], [10, 4], [12, 4]] as const) {
    const a = barArea(dia, legs);
    const strong = a * code.yield(fyt) * 1000 * code.tieReach * d;
    // At least as much as keeps a crack from opening: 0.4 b / 0.87 fy.
    const least = (a * 0.87 * fyt) / (0.4 * b);
    let s = Math.min(most, least, need > 0 ? strong / need : Infinity);
    s = Math.floor(s / 0.025 + 1e-6) * 0.025;
    const real = Math.max(0.075, s);
    const holds = code.shearAdds ? own + strong / real : Math.max(own, strong / real);
    last = { dia, legs, spacing: real, use: Math.max(v / limit, v / holds) };
    if (s >= 0.1 - 1e-9 || (s >= 0.075 - 1e-9 && dia >= 10)) return last;
  }
  return last;
}
