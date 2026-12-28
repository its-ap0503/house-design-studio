/** Seamless noise: every function repeats with the given period so textures tile without a seam. */

const hash = (x: number, y: number, s: number): number => {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 2147483647 ^ 0x5bd1e995);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return (h ^ (h >>> 15)) >>> 0;
};

/** Random number from 0 to 1 for a lattice point. */
export const rand2 = (x: number, y: number, s = 0): number => hash(x, y, s) / 4294967296;

const wrap = (i: number, p: number): number => ((i % p) + p) % p;
const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

const GX = new Float64Array(64);
const GY = new Float64Array(64);
for (let i = 0; i < 64; i++) {
  GX[i] = Math.cos((i / 64) * Math.PI * 2);
  GY[i] = Math.sin((i / 64) * Math.PI * 2);
}

/** Gradient noise, about -1 to 1. `x` and `y` are in cells; `px` and `py` are whole periods. */
export function perlin(x: number, y: number, px: number, py: number, seed = 0): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const x0 = wrap(xi, px);
  const y0 = wrap(yi, py);
  const x1 = x0 + 1 === px ? 0 : x0 + 1;
  const y1 = y0 + 1 === py ? 0 : y0 + 1;
  const u = fade(xf);
  const v = fade(yf);
  const a = hash(x0, y0, seed) & 63;
  const b = hash(x1, y0, seed) & 63;
  const c = hash(x0, y1, seed) & 63;
  const d = hash(x1, y1, seed) & 63;
  const g0 = GX[a]! * xf + GY[a]! * yf;
  const g1 = GX[b]! * (xf - 1) + GY[b]! * yf;
  const g2 = GX[c]! * xf + GY[c]! * (yf - 1);
  const g3 = GX[d]! * (xf - 1) + GY[d]! * (yf - 1);
  const top = g0 + (g1 - g0) * u;
  const bot = g2 + (g3 - g2) * u;
  return (top + (bot - top) * v) * 1.5;
}

/** Layered noise, about -1 to 1. */
export function fbm(x: number, y: number, px: number, py: number, octaves: number, seed = 0, gain = 0.5): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += perlin(x * f, y * f, px * f, py * f, seed + o * 31) * amp;
    norm += amp;
    amp *= gain;
    f *= 2;
  }
  return sum / norm;
}

/** Ridged noise from 0 to 1: bright along thin winding lines. */
export function ridge(x: number, y: number, px: number, py: number, octaves: number, seed = 0): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let f = 1;
  for (let o = 0; o < octaves; o++) {
    sum += (1 - Math.abs(perlin(x * f, y * f, px * f, py * f, seed + o * 17))) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
}

export interface Cell {
  /** Distance to the nearest and second nearest point, in cells. */
  f1: number;
  f2: number;
  /** Random number of the nearest cell. */
  id: number;
  /** Offset to the nearest point. */
  dx: number;
  dy: number;
}

const cell: Cell = { f1: 0, f2: 0, id: 0, dx: 0, dy: 0 };

/** Cellular noise. The returned object is reused between calls. */
export function worley(x: number, y: number, px: number, py: number, seed = 0, jitter = 1): Cell {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  let id = 0;
  let bx = 0;
  let by = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = wrap(xi + i, px);
      const cy = wrap(yi + j, py);
      const h = hash(cx, cy, seed);
      const ox = xi + i + 0.5 + ((h & 0xffff) / 65535 - 0.5) * jitter;
      const oy = yi + j + 0.5 + ((h >>> 16) / 65535 - 0.5) * jitter;
      const dx = ox - x;
      const dy = oy - y;
      const d = dx * dx + dy * dy;
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = hash(cx, cy, seed + 977) / 4294967296;
        bx = dx;
        by = dy;
      } else if (d < f2) f2 = d;
    }
  }
  cell.f1 = Math.sqrt(f1);
  cell.f2 = Math.sqrt(f2);
  cell.id = id;
  cell.dx = bx;
  cell.dy = by;
  return cell;
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
