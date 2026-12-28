import type { CodeSet } from '@/model/types';

/*
 * The rules of the three building codes, reduced to what a house needs. Forces in kN, lengths in metres, strengths in MPa unless
 * said otherwise. Steel areas are in m2.
 */

/** Order of the load cases in every combination. */
export const CASES = ['dead', 'live', 'quakeX', 'quakeY', 'turnX', 'turnY', 'windX', 'windY'] as const;

export interface Combo {
  name: string;
  /** One factor per load case. */
  f: number[];
  kind: 'gravity' | 'quake' | 'wind';
}

export interface Code {
  id: CodeSet;
  /** Names of the standards, for the drawings. */
  names: { concrete: string; loads: string; quake: string; steel: string; bars: string };
  /** Stress of the concrete block at failure as a share of the strength, its depth as a share of the neutral axis, and the strain at the edge. */
  block: { stress: (f: number) => number; depth: (f: number) => number; strain: number };
  /** Usable stress of bars that yield. */
  yield: (fy: number) => number;
  /** Reduction of the strength of a section by the strain of the outermost bar in tension. 1 where the codes reduce the materials instead. */
  phi: (strain: number, fy: number) => number;
  phiShear: number;
  /** Largest depth of the neutral axis in a beam as a share of its effective depth. */
  axis: (fy: number) => number;
  /** Most a column may carry when squeezed evenly. */
  squash: (fc: number, fy: number, concrete: number, steel: number) => number;
  /** Shape of the curve that joins the two ways of bending a column. */
  biaxial: (load: number, squash: number) => number;
  /** Shear stress concrete takes alone, MPa. `rho` is the share of tension steel, `d` the effective depth. */
  shear: (fc: number, rho: number, d: number) => number;
  /** Shear stress at which the section is too small whatever the ties, MPa. */
  shearLimit: (fc: number) => number;
  /** Whether ties take only what the concrete cannot (true) or all of it once ties are needed. */
  shearAdds: boolean;
  /** Height over which ties work, as a share of the effective depth. */
  tieReach: number;
  /** Shear stress around a column head or a footing, MPa. */
  punch: (fc: number, ratio: number, rho: number, d: number) => number;
  /** Distance of the critical line around a column, as a share of the effective depth. */
  punchAt: number;
  steel: {
    beamMin: (fc: number, fy: number, ductile: boolean) => number;
    beamMax: number;
    columnMin: number;
    columnMax: number;
    slabMin: (fy: number) => number;
  };
  /** Least depth of a beam or slab that keeps it from sagging, as span / depth. */
  slender: (kind: 'cantilever' | 'simple' | 'end' | 'inner', part: 'beam' | 'slab', fy: number, rho: number, rhoNeeded: number, rhoTop: number, fc: number) => number;
  /** The same for slabs that carry both ways, where the code has a rule of its own. `ratio` is the long span over the short one. */
  plate?: (ratio: number, fy: number) => number;
  combos: (quake: boolean, wind: boolean) => Combo[];
  /** Factor on dead and live load that rules slabs and footings. */
  gravity: { dead: number; live: number };
  /** How much more the ground may carry during a gust or an earthquake. */
  groundBonus: number;
  /** How much stronger the columns at a joint must be than the beams there. */
  joint: number;
  /** Most two floors may move apart, as a share of the storey height, under the design earthquake. */
  drift: number;
  /** By how much the calculated drift grows when the frame gives way. */
  driftFactor: (ductile: boolean) => number;
}

const SIGNS = [1, -1];

/** All directions of a sideways push with the given factors on dead and live load. */
function sideways(kind: 'quake' | 'wind', dead: number, live: number, push: number): Combo[] {
  const out: Combo[] = [];
  for (const [i, way] of ['X', 'Y'].entries()) for (const s of SIGNS) for (const t of kind === 'quake' ? SIGNS : [0]) {
    const f = [dead, live, 0, 0, 0, 0, 0, 0];
    if (kind === 'quake') {
      f[2 + i] = s * push;
      f[4 + i] = t * push;
    } else f[6 + i] = s * push;
    const what = `${kind === 'quake' ? 'E' : 'W'}${way}`;
    out.push({ name: `${dead} D${live ? ` + ${live} L` : ''} ${s > 0 ? '+' : '−'} ${push} ${what}`, f, kind });
  }
  return out;
}

const only = (dead: number, live: number): Combo => ({ name: `${dead} D${live ? ` + ${live} L` : ''}`, f: [dead, live, 0, 0, 0, 0, 0, 0], kind: 'gravity' });
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));

const IS: Code = {
  id: 'IS',
  names: { concrete: 'IS 456:2000', loads: 'IS 875', quake: 'IS 1893 (Part 1):2016 and IS 13920:2016', steel: 'IS 800:2007', bars: 'IS 2502 and SP 34' },
  // 0.36 fck over the neutral axis with its middle at 0.42, written as an even block.
  block: { stress: () => 0.36 / 0.84, depth: () => 0.84, strain: 0.0035 },
  yield: (fy) => 0.87 * fy,
  phi: () => 1,
  phiShear: 1,
  axis: (fy) => 0.0035 / (0.0055 + (0.87 * fy) / 2e5),
  squash: (fc, fy, c, s) => (0.4 * fc * c + 0.67 * fy * s) * 1000,
  biaxial: (p, full) => clamp(1 + (p / full - 0.2) / 0.6, 1, 2),
  shear: (fc, rho) => {
    const pt = clamp(rho * 100, 0.15, 3);
    const beta = Math.max(1, (0.8 * fc) / (6.89 * pt));
    return (0.85 * Math.sqrt(0.8 * fc) * (Math.sqrt(1 + 5 * beta) - 1)) / (6 * beta);
  },
  shearLimit: (fc) => Math.min(4, 0.62 * Math.sqrt(fc)),
  shearAdds: true,
  tieReach: 1,
  punch: (fc, ratio) => Math.min(1, 0.5 + ratio) * 0.25 * Math.sqrt(fc),
  punchAt: 0.5,
  steel: {
    beamMin: (fc, fy, ductile) => Math.max(0.85 / fy, ductile ? (0.24 * Math.sqrt(fc)) / fy : 0),
    beamMax: 0.025, columnMin: 0.008, columnMax: 0.04,
    slabMin: (fy) => (fy > 300 ? 0.0012 : 0.0015),
  },
  slender: (kind, _part, fy, rho, needed, rhoTop) => {
    const basic = { cantilever: 7, simple: 20, end: 23, inner: 26 }[kind];
    const fs = 0.58 * fy * Math.min(1, needed / Math.max(rho, 1e-6));
    const tension = clamp(1 / (0.225 + 0.00322 * fs - 0.625 * Math.log10(1 / Math.max(rho * 100, 0.12))), 0.7, 2);
    const squeezed = 1 + (rhoTop * 100) / (3 + rhoTop * 100);
    return basic * tension * squeezed;
  },
  combos: (quake, wind) => [only(1.5, 1.5), ...(quake ? [...sideways('quake', 1.2, 1.2, 1.2), ...sideways('quake', 1.5, 0, 1.5), ...sideways('quake', 0.9, 0, 1.5)] : []), ...(wind ? [...sideways('wind', 1.2, 1.2, 1.2), ...sideways('wind', 1.5, 0, 1.5), ...sideways('wind', 0.9, 0, 1.5)] : [])],
  gravity: { dead: 1.5, live: 1.5 },
  groundBonus: 1.25,
  joint: 1.4,
  drift: 0.004,
  driftFactor: () => 1,
};

const ACI: Code = {
  id: 'ACI',
  names: { concrete: 'ACI 318-19', loads: 'ASCE 7-22', quake: 'ASCE 7-22', steel: 'AISC 360-22', bars: 'ACI 315' },
  block: { stress: () => 0.85, depth: (f) => clamp(0.85 - (0.05 * (f - 28)) / 7, 0.65, 0.85), strain: 0.003 },
  yield: (fy) => fy,
  phi: (e, fy) => clamp(0.65 + (0.25 * (e - fy / 2e5)) / 0.003, 0.65, 0.9),
  phiShear: 0.75,
  // Keeps the outer bars at a strain of yield + 0.003.
  axis: (fy) => 0.003 / (0.006 + fy / 2e5),
  squash: (fc, fy, c, s) => 0.8 * 0.65 * (0.85 * fc * c + fy * s) * 1000,
  biaxial: () => 1.25,
  shear: (fc) => 0.17 * Math.sqrt(fc),
  shearLimit: (fc) => 0.83 * Math.sqrt(fc),
  shearAdds: true,
  tieReach: 1,
  punch: (fc, ratio) => Math.min(0.33, 0.17 * (1 + 2 * ratio)) * Math.sqrt(fc),
  punchAt: 0.5,
  steel: { beamMin: (fc, fy) => Math.max(1.4 / fy, (0.25 * Math.sqrt(fc)) / fy), beamMax: 0.025, columnMin: 0.01, columnMax: 0.04, slabMin: () => 0.0018 },
  slender: (kind, part, fy) => (part === 'beam' ? { cantilever: 8, simple: 16, end: 18.5, inner: 21 } : { cantilever: 10, simple: 20, end: 24, inner: 28 })[kind] / (0.4 + fy / 700),
  // Table 8.3.1.2 for slabs on stiff beams, turned into the short span over the thickness.
  plate: (ratio, fy) => Math.min((36 + 9 * ratio) / (0.8 + fy / 1400), 40) / ratio,
  // Wind speeds are asked for as they come up once in fifty years, hence 1.6.
  combos: (quake, wind) => [only(1.4, 0), only(1.2, 1.6), ...(quake ? [...sideways('quake', 1.2, 1, 1), ...sideways('quake', 0.9, 0, 1)] : []), ...(wind ? [...sideways('wind', 1.2, 1, 1.6), ...sideways('wind', 0.9, 0, 1.6)] : [])],
  gravity: { dead: 1.2, live: 1.6 },
  groundBonus: 1.33,
  joint: 1.2,
  drift: 0.02,
  driftFactor: (ductile) => (ductile ? 5.5 : 2.5),
};

const EC: Code = {
  id: 'EC',
  names: { concrete: 'EN 1992-1-1', loads: 'EN 1991', quake: 'EN 1998-1', steel: 'EN 1993-1-1', bars: 'EN ISO 3766' },
  block: { stress: () => 0.85 / 1.5, depth: () => 0.8, strain: 0.0035 },
  yield: (fy) => fy / 1.15,
  phi: () => 1,
  phiShear: 1,
  axis: () => 0.45,
  squash: (fc, fy, c, s) => ((0.85 * fc) / 1.5) * c * 1000 + Math.min(400, fy / 1.15) * s * 1000,
  biaxial: (p, full) => {
    const r = p / full;
    return r < 0.1 ? 1 : r < 0.7 ? 1 + ((r - 0.1) * 0.5) / 0.6 : Math.min(2, 1.5 + ((r - 0.7) * 0.5) / 0.3);
  },
  shear: (fc, rho, d) => {
    const k = Math.min(2, 1 + Math.sqrt(0.2 / Math.max(d, 0.05)));
    return Math.max(0.12 * k * (100 * Math.min(0.02, rho) * fc) ** (1 / 3), 0.035 * k ** 1.5 * Math.sqrt(fc));
  },
  // Struts at 45 degrees.
  shearLimit: (fc) => (0.9 * 0.6 * (1 - fc / 250) * (fc / 1.5)) / 2,
  shearAdds: false,
  tieReach: 0.9,
  punch: (fc, _ratio, rho, d) => {
    const k = Math.min(2, 1 + Math.sqrt(0.2 / Math.max(d, 0.05)));
    return Math.max(0.12 * k * (100 * Math.min(0.02, rho) * fc) ** (1 / 3), 0.035 * k ** 1.5 * Math.sqrt(fc));
  },
  punchAt: 2,
  steel: { beamMin: (fc, fy) => Math.max((0.26 * 0.3 * fc ** (2 / 3)) / fy, 0.0013), beamMax: 0.03, columnMin: 0.01, columnMax: 0.04, slabMin: (fy) => Math.max(0.0013, 0.00065 * (500 / fy) * 2) },
  slender: (kind, _part, fy, rho, needed, rhoTop, fc) => {
    const K = { cantilever: 0.4, simple: 1, end: 1.3, inner: 1.5 }[kind];
    const r0 = Math.sqrt(fc) / 1000;
    const r = Math.max(needed, 0.002);
    const base = r <= r0 ? 11 + (1.5 * Math.sqrt(fc) * r0) / r + 3.2 * Math.sqrt(fc) * (r0 / r - 1) ** 1.5 : 11 + (1.5 * Math.sqrt(fc) * r0) / Math.max(r - rhoTop, r * 0.5) + (Math.sqrt(fc) * Math.sqrt(rhoTop / r0)) / 12;
    return Math.min(K * base * Math.min(1.5, ((500 / fy) * rho) / r), K * 32);
  },
  combos: (quake, wind) => [only(1.35, 1.5), ...(quake ? sideways('quake', 1, 0.3, 1) : []), ...(wind ? [...sideways('wind', 1.35, 1.05, 1.5), ...sideways('wind', 1, 0, 1.5)] : [])],
  gravity: { dead: 1.35, live: 1.5 },
  groundBonus: 1.3,
  joint: 1.3,
  drift: 0.01,
  driftFactor: (ductile) => (ductile ? 3.9 : 1.5) * 0.5,
};

export const CODES: Record<CodeSet, Code> = { IS, ACI, EC };
