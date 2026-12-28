import type { Material, TexturePattern } from '@/model/types';
import { type Rgb, hexToRgb, hslToRgb, rgbToHsl } from './colour';
import { fbm, mix, perlin, rand2, ridge, smooth, worley } from './noise';

/** A generated, seamless surface. */
export interface TextureSet {
  size: number;
  /** sRGB colour with alpha. */
  color: Uint8ClampedArray;
  /** Normal x, normal y, roughness, occlusion. */
  detail: Uint8ClampedArray;
}

/** Patterns stretched once over the object (a painting, a rug) instead of repeating in metres. */
export const UNIT_PATTERNS: ReadonlySet<TexturePattern> = new Set(['art', 'rug', 'screen']);

export const hasTexture = (m: Material): boolean => m.pattern !== 'none';

interface Px {
  r: number;
  g: number;
  b: number;
  /** Height in metres. */
  h: number;
  /** Roughness, starts at the material's own value. */
  q: number;
  a: number;
}

type Shader = (u: number, v: number, o: Px) => void;

const TAU = Math.PI * 2;
const fract = (x: number): number => x - Math.floor(x);
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

function put(o: Px, a: Rgb, b: Rgb, t: number): void {
  o.r = a[0] + (b[0] - a[0]) * t;
  o.g = a[1] + (b[1] - a[1]) * t;
  o.b = a[2] + (b[2] - a[2]) * t;
}
function tone(o: Px, k: number): void {
  o.r *= k;
  o.g *= k;
  o.b *= k;
}
function over(o: Px, c: Rgb, t: number): void {
  o.r += (c[0] - o.r) * t;
  o.g += (c[1] - o.g) * t;
  o.b += (c[2] - o.b) * t;
}

const shift = (c: Rgb, dh: number, ds: number, dl: number): Rgb => {
  const [h, s, l] = rgbToHsl(c);
  return hslToRgb([h + dh, clamp01(s * (1 + ds)), clamp01(l * (1 + dl))]);
};

/** Wood figure: growth rings, fibres and pores. `a` runs along the grain, `c` across, both in repeats. */
function woodGrain(a: number, c: number, s: number, seed: number, rings: number): { t: number; h: number } {
  const warp = fbm(a * 2, c * 3, 2, 3, 3, seed + 5) * 0.55 + perlin(a * 1, c * 6, 1, 6, seed + 9) * 0.18;
  const q = c * rings + warp * rings * 0.045 + fbm(a * 3, c * 8, 3, 8, 2, seed + 21) * 1.4;
  const f = fract(q);
  const ring = f < 0.78 ? smooth(0, 0.78, f) : 1 - smooth(0.78, 1, f);
  const fibreAcross = Math.max(8, Math.round(260 * s));
  const fibreAlong = Math.max(2, Math.round(7 * s));
  const fibre = perlin(a * fibreAlong, c * fibreAcross, fibreAlong, fibreAcross, seed + 33);
  const poreAlong = Math.max(4, Math.round(26 * s));
  const poreAcross = Math.max(16, Math.round(420 * s));
  const pore = smooth(0.42, 0.8, perlin(a * poreAlong, c * poreAcross, poreAlong, poreAcross, seed + 47));
  const broad = fbm(a * 2, c * 5, 2, 5, 3, seed + 61);
  const t = clamp01(0.34 + (ring - 0.45) * 0.36 + fibre * 0.2 + broad * 0.3 + pore * 0.3);
  return { t, h: -pore * 0.00012 - ring * 0.00004 };
}

function compile(m: Material): Shader {
  const c1 = hexToRgb(m.color);
  const c2 = m.color2 ? hexToRgb(m.color2) : shift(c1, 0, 0.05, -0.22);
  const c3 = m.color3 ? hexToRgb(m.color3) : shift(c1, 0, -0.4, 0.25);
  const S = m.scale || 1;
  const vary = m.variation ?? 0.35;
  const seed = Math.round(m.seed ?? 0) * 101 + 7;
  const base = m.roughness;

  switch (m.pattern) {
    case 'plaster':
      return (u, v, o) => {
        const n = fbm(u * 24, v * 24, 24, 24, 4, seed);
        const w = fbm(u * 4, v * 4, 4, 4, 3, seed + 3);
        put(o, c1, c1, 0);
        tone(o, 1 + w * 0.05 * (vary + 0.2) + n * 0.02);
        o.h = n * 0.0009 + w * 0.0012;
        o.q = base + n * 0.04;
      };

    case 'wood':
      return (u, v, o) => {
        const g = woodGrain(u, v, S, seed, Math.max(4, Math.round(44 * S)));
        put(o, c1, c2, g.t);
        o.h = g.h;
        o.q = base + (g.t - 0.4) * 0.14;
      };

    case 'planks':
    case 'cladding': {
      const clad = m.pattern === 'cladding';
      const rows = clad ? Math.max(3, Math.round(S / 0.14)) : Math.max(3, Math.round(S / 0.185));
      const gap = clad ? 0.006 : 0.0016;
      return (u, v, o) => {
        const rv = v * rows;
        const row = Math.floor(rv) % rows;
        const fv = rv - Math.floor(rv);
        const joint = rand2(row, 3, seed);
        const x = u - joint;
        const plank = x < 0 ? 0 : 1;
        // One end joint per row, so every board is a full repeat long and wraps round.
        const du = Math.min(Math.abs(fract(u - joint + 0.5) - 0.5), 1) * S;
        const dv = Math.min(fv, 1 - fv) * (S / rows);
        const id = rand2(row, 11, seed);
        void plank;
        const g = woodGrain(fract(u + id * 7.3), fract(v * 0.5 + id * 3.1), S * 0.55, seed + row * 13, Math.max(3, Math.round(24 * S)));
        put(o, c1, c2, clamp01(g.t + (id - 0.5) * vary * 0.9));
        tone(o, 1 + (rand2(row, 23, seed) - 0.5) * vary * 0.35);
        const edge = Math.min(clad ? 9 : du, dv);
        const groove = 1 - smooth(gap * 0.4, gap * 1.6, edge);
        tone(o, 1 - groove * (clad ? 0.75 : 0.55));
        o.h = g.h - groove * (clad ? 0.006 : 0.0009) - (1 - smooth(0, gap * 4, edge)) * 0.0004;
        o.q = base + (g.t - 0.4) * 0.12 + groove * 0.3;
      };
    }

    case 'herringbone': {
      const n = 6;
      const cells = n * 2 * Math.max(1, Math.round(S / 1.2));
      const w = S / cells;
      return (u, v, o) => {
        const x = u * cells;
        const y = v * cells;
        const i = Math.floor(x);
        const j = Math.floor(y);
        const k = (((i - j) % (2 * n)) + 2 * n) % (2 * n);
        let along: number;
        let across: number;
        let idA: number;
        let idB: number;
        if (k < n) {
          along = k + (x - i);
          across = y - j;
          idA = (((i - k) % cells) + cells) % cells;
          idB = j % cells;
        } else {
          along = 2 * n - 1 - k + (y - j);
          across = x - i;
          idA = (i % cells) + 500;
          idB = (((j - (2 * n - 1 - k)) % cells) + cells) % cells;
        }
        const id = rand2(idA, idB, seed);
        const g = woodGrain(fract(along / (n * 2.2) + id * 5), fract(across * 0.13 + id * 9), 0.5, seed + 3, 16);
        put(o, c1, c2, clamp01(g.t + (id - 0.5) * vary));
        tone(o, 1 + (rand2(idA, idB, seed + 1) - 0.5) * vary * 0.4 + (k < n ? 0.03 : -0.03));
        const edge = Math.min(along, n - along, across, 1 - across) * w;
        const groove = 1 - smooth(0.0004, 0.0018, edge);
        tone(o, 1 - groove * 0.5);
        o.h = g.h - groove * 0.0008;
        o.q = base + (g.t - 0.4) * 0.12 + groove * 0.3;
      };
    }

    case 'chevron': {
      const cols = 2 * Math.max(1, Math.round(S / 0.9));
      const strips = Math.max(4, Math.round(S / 0.1));
      return (u, v, o) => {
        const x = u * cols;
        const col = Math.floor(x);
        const f = x - col;
        const slope = (strips / cols) * 0.8;
        const kk = Math.round(slope * cols) / cols;
        const y = v * strips + (col % 2 === 0 ? f : 1 - f) * kk * 1.0;
        const row = ((Math.floor(y) % strips) + strips) % strips;
        const across = fract(y);
        const id = rand2(col % cols, row, seed);
        const g = woodGrain(fract(f * 0.4 + id * 5), fract(across * 0.12 + id * 9), 0.5, seed + 3, 16);
        put(o, c1, c2, clamp01(g.t + (id - 0.5) * vary));
        tone(o, 1 + (rand2(col, row, seed + 1) - 0.5) * vary * 0.4 + (col % 2 ? 0.035 : -0.035));
        const edge = Math.min((Math.min(f, 1 - f) * S) / cols, (Math.min(across, 1 - across) * S) / strips);
        const groove = 1 - smooth(0.0004, 0.0018, edge);
        tone(o, 1 - groove * 0.5);
        o.h = g.h - groove * 0.0008;
        o.q = base + (g.t - 0.4) * 0.12 + groove * 0.3;
      };
    }

    case 'parquet': {
      const cells = 2 * Math.max(1, Math.round(S / 0.6));
      const strips = 5;
      return (u, v, o) => {
        const x = u * cells;
        const y = v * cells;
        const i = Math.floor(x);
        const j = Math.floor(y);
        const turned = (i + j) % 2 === 1;
        const a = turned ? y - j : x - i;
        const b = (turned ? x - i : y - j) * strips;
        const s = Math.floor(b);
        const id = rand2(i * 7 + s, j, seed + (turned ? 50 : 0));
        const g = woodGrain(fract(a * 0.3 + id * 5), fract((b - s) * 0.1 + id * 9), 0.5, seed, 16);
        put(o, c1, c2, clamp01(g.t + (id - 0.5) * vary));
        tone(o, 1 + (turned ? 0.04 : -0.04));
        const edge = Math.min((Math.min(a, 1 - a) * S) / cells, (Math.min(b - s, 1 - b + s) * S) / cells / strips);
        const groove = 1 - smooth(0.0004, 0.0016, edge);
        tone(o, 1 - groove * 0.5);
        o.h = g.h - groove * 0.0007;
        o.q = base + groove * 0.3;
      };
    }

    case 'marble':
      return (u, v, o) => {
        const wx = fbm(u * 3, v * 3, 3, 3, 4, seed + 1) * 0.42;
        const wy = fbm(u * 3, v * 3, 3, 3, 4, seed + 2) * 0.42;
        const x = u + wx * 0.33;
        const y = v + wy * 0.33;
        const cloud = fbm(x * 3, y * 3, 3, 3, 5, seed + 4);
        const big = ridge(2 * (x + y), 1 * y * 2, 2, 2, 3, seed + 5);
        const bigVein = smooth(0.8, 0.985, big) * smooth(-0.35, 0.35, fbm(x * 2, y * 2, 2, 2, 2, seed + 6));
        const fine = ridge(5 * (x + y), 4 * y, 5, 4, 3, seed + 7);
        const fineVein = smooth(0.84, 0.98, fine) * smooth(-0.1, 0.5, fbm(x * 3, y * 3, 3, 3, 2, seed + 8));
        const hair = smooth(0.93, 0.995, ridge(9 * (x - y), 7 * y, 9, 7, 2, seed + 9)) * 0.4;
        put(o, c1, c2, clamp01(smooth(-0.1, 0.8, cloud) * 0.18 * (0.5 + vary)));
        over(o, c2, clamp01(bigVein * (0.5 + vary * 0.6)));
        over(o, c3, clamp01(bigVein * bigVein * vary * 0.7));
        over(o, c2, clamp01(fineVein * 0.45 + hair * 0.4));
        o.h = 0;
        o.q = base + bigVein * 0.03;
      };

    case 'travertine':
      return (u, v, o) => {
        const w = fbm(u * 3, v * 3, 3, 3, 3, seed) * 0.05;
        const band = fbm(u * 2, (v + w) * 18, 2, 18, 4, seed + 2);
        const cl = fbm(u * 6, v * 6, 6, 6, 4, seed + 3);
        put(o, c1, c2, clamp01(0.4 + band * 0.75 + cl * 0.2));
        const holes = smooth(0.42, 0.62, perlin(u * 70, (v + w) * 130, 70, 130, seed + 4) * smooth(-0.1, 0.4, band + 0.1));
        tone(o, 1 - holes * 0.4);
        o.h = -holes * 0.0012;
        o.q = base + holes * 0.35 + cl * 0.05;
      };

    case 'granite':
      return (u, v, o) => {
        const a = worley(u * 90, v * 90, 90, 90, seed);
        const ia = a.id;
        const b = worley(u * 190, v * 190, 190, 190, seed + 1);
        const ib = b.id;
        const n = fbm(u * 6, v * 6, 6, 6, 4, seed + 2);
        put(o, c1, c2, clamp01((ia - 0.45) * 1.6 + n * 0.5));
        if (ib > 0.8) over(o, c3, 0.75);
        else if (ib < 0.16) tone(o, 0.55);
        o.h = 0;
        o.q = base + (ib - 0.5) * 0.06;
      };

    case 'terrazzo':
      return (u, v, o) => {
        put(o, c1, c1, 0);
        tone(o, 1 + fbm(u * 30, v * 30, 30, 30, 2, seed) * 0.03);
        const palette = [c2, c3, shift(c2, 0, 0, 0.35), shift(c3, 0, 0, -0.35), shift(c1, 0, 0, -0.45)];
        for (const [n, keep, r] of [[16, 0.62, 0.36], [34, 0.5, 0.34], [70, 0.4, 0.3]] as const) {
          const e = perlin(u * n * 3, v * n * 3, n * 3, n * 3, seed + n) * 0.12;
          const w = worley(u * n, v * n, n, n, seed + n, 0.9);
          if (w.id > keep) continue;
          const pick = palette[Math.floor((w.id / keep) * palette.length * 0.999)]!;
          // Chips are angular: use the larger of two directions as the distance.
          const ang = w.id * 40;
          const ax = Math.abs(w.dx * Math.cos(ang) + w.dy * Math.sin(ang));
          const ay = Math.abs(-w.dx * Math.sin(ang) + w.dy * Math.cos(ang));
          const d = Math.max(ax, ay * 0.8 + ax * 0.35) + e;
          over(o, pick, 1 - smooth(r - 0.03, r, d));
        }
        o.h = 0;
      };

    case 'tile':
    case 'checker': {
      const n = 4;
      const grout = 0.0024;
      const g3 = m.color3 ? c3 : shift(c1, 0, -0.6, -0.18);
      return (u, v, o) => {
        const x = u * n;
        const y = v * n;
        const i = Math.floor(x);
        const j = Math.floor(y);
        const id = rand2(i, j, seed);
        const cloud = fbm(u * 5 + id * 3, v * 5 + id * 5, 5, 5, 4, seed + 1);
        const veins = smooth(0.86, 0.99, ridge(3 * (u + v) + id * 9, 3 * v + id * 7, 3, 3, 3, seed + 2));
        const baseC = m.pattern === 'checker' && (i + j) % 2 === 1 ? c2 : c1;
        put(o, baseC, m.pattern === 'checker' ? baseC : c2, clamp01(vary * (0.35 + cloud * 0.8 + veins * 0.5)) * (m.pattern === 'checker' ? 0 : 1));
        tone(o, 1 + (id - 0.5) * 0.12 * vary + cloud * 0.03);
        const edge = (Math.min(x - i, 1 - x + i, y - j, 1 - y + j) * S) / n;
        const line = 1 - smooth(grout * 0.5, grout, edge);
        over(o, g3, line);
        o.h = -line * 0.0011 - (1 - smooth(grout, grout * 2.4, edge)) * 0.0004;
        o.q = mix(base + cloud * 0.03, 0.9, line);
      };
    }

    case 'hex': {
      const nx = 7;
      const ny = 8;
      const g3 = m.color3 ? c3 : shift(c1, 0, -0.6, -0.3);
      return (u, v, o) => {
        let best = 9;
        let second = 9;
        let id = 0;
        const px = u * nx;
        const py = v * ny;
        for (let j = -1; j <= 1; j++) {
          const row = Math.floor(py) + j;
          const off = ((row % 2) + 2) % 2 ? 0.5 : 0;
          for (let i = -1; i <= 1; i++) {
            const col = Math.floor(px - off + 0.5) + i;
            const dx = px - (col + off);
            const dy = (py - (row + 0.5)) * 0.866;
            const ax = Math.abs(dx);
            const ay = Math.abs(dy);
            const d = Math.max(ax, ax * 0.5 + ay * 0.866);
            if (d < best) {
              second = best;
              best = d;
              id = rand2(((col % nx) + nx) % nx, ((row % ny) + ny) % ny, seed);
            } else if (d < second) second = d;
          }
        }
        put(o, c1, c2, vary * id);
        const edge = ((0.5 - best) * S) / nx;
        const line = 1 - smooth(0.0008, 0.0018, edge);
        over(o, g3, line);
        o.h = -line * 0.001 - (1 - smooth(0.0015, 0.005, edge)) * 0.0004;
        o.q = mix(base, 0.9, line);
      };
    }

    case 'subway':
    case 'brick':
    case 'paver': {
      const brick = m.pattern === 'brick';
      const paver = m.pattern === 'paver';
      const cols = brick ? Math.max(2, Math.round(S / 0.24)) : paver ? Math.max(2, Math.round(S / 0.22)) : Math.max(2, Math.round(S / 0.2));
      const rows = 2 * Math.max(1, Math.round((brick ? S / 0.08 : paver ? S / 0.11 : S / 0.1) / 2));
      const joint = brick ? 0.0095 : paver ? 0.005 : 0.0022;
      const g3 = m.color3 ? c3 : brick ? ([0.72, 0.69, 0.64] as Rgb) : paver ? shift(c1, 0, -0.5, -0.5) : ([0.86, 0.86, 0.84] as Rgb);
      const rough = brick || paver;
      return (u, v, o) => {
        const wob = rough ? fbm(u * 40, v * 40, 40, 40, 3, seed + 9) : 0;
        const y = v * rows;
        const row = Math.floor(y);
        const x = u * cols + (row % 2) * 0.5;
        const col = Math.floor(x);
        const id = rand2(col % cols, row, seed);
        const id2 = rand2(col % cols, row, seed + 5);
        const ex = (Math.min(x - col, 1 - x + col) * S) / cols;
        const ey = (Math.min(y - row, 1 - y + row) * S) / rows;
        const r = rough ? 0.004 : 0.0015;
        const inX = Math.max(0, r + joint / 2 - ex);
        const inY = Math.max(0, r + joint / 2 - ey);
        const edge = r - Math.hypot(inX, inY) + wob * (rough ? 0.0022 : 0);
        const line = 1 - smooth(0, rough ? 0.0016 : 0.0008, edge);
        const n = fbm(u * 28 + id * 4, v * 28 + id * 6, 28, 28, 4, seed + 2);
        put(o, c1, c2, clamp01((id - 0.5) * 1.6 * vary + 0.35 * vary + n * 0.3 * (rough ? 1 : 0.15)));
        if (rough && id2 > 0.86) tone(o, 1 - vary * 0.45);
        tone(o, 1 + (id2 - 0.5) * 0.24 * vary + n * (rough ? 0.12 : 0.02));
        over(o, g3, line);
        if (rough) tone(o, 1 + wob * 0.06);
        const pillow = rough ? 0 : (1 - smooth(0, 0.012, Math.min(ex, ey))) * 0.0009 + n * 0.0002 * (vary * 3);
        o.h = rough ? (1 - line) * (0.006 + n * 0.0016 + (id - 0.5) * 0.002) + wob * 0.0006 : -line * 0.0014 - pillow;
        o.q = mix(base + n * 0.05, 0.93, line);
      };
    }

    case 'mosaic': {
      const n = Math.max(8, Math.round(S / 0.025));
      const g3 = m.color3 ? c3 : ([0.88, 0.88, 0.86] as Rgb);
      return (u, v, o) => {
        const x = u * n;
        const y = v * n;
        const i = Math.floor(x);
        const j = Math.floor(y);
        const id = rand2(i, j, seed);
        put(o, c1, c2, id);
        tone(o, 1 + (rand2(i, j, seed + 3) - 0.5) * 0.5 * vary);
        const edge = Math.min(x - i, 1 - x + i, y - j, 1 - y + j);
        const line = 1 - smooth(0.05, 0.09, edge);
        over(o, g3, line);
        o.h = -line * 0.0009 + (rand2(i, j, seed + 4) - 0.5) * (x - i - 0.5) * 0.0012;
        o.q = mix(base, 0.9, line);
      };
    }

    case 'moroccan': {
      const n = 4;
      const variant = Math.abs(Math.round(m.seed ?? 0)) % 3;
      return (u, v, o) => {
        const x = fract(u * n) * 2 - 1;
        const y = fract(v * n) * 2 - 1;
        const ax = Math.abs(x);
        const ay = Math.abs(y);
        const id = rand2(Math.floor(u * n), Math.floor(v * n), seed);
        put(o, c1, c1, 0);
        const sq = Math.max(ax, ay);
        const di = (ax + ay) / Math.SQRT2;
        const r = Math.hypot(x, y);
        const rc = Math.hypot(1 - ax, 1 - ay);
        const aa = 0.012;
        if (variant === 0) {
          const star = Math.min(sq, di);
          over(o, c2, 1 - smooth(0.62 - aa, 0.62 + aa, star));
          over(o, c1, 1 - smooth(0.5 - aa, 0.5 + aa, star));
          over(o, c3, 1 - smooth(0.34 - aa, 0.34 + aa, star));
          over(o, c1, 1 - smooth(0.14 - aa, 0.14 + aa, r));
          over(o, c3, 1 - smooth(0.26 - aa, 0.26 + aa, rc));
        } else if (variant === 1) {
          const petal = r - 0.32 - 0.3 * Math.abs(Math.cos(2 * Math.atan2(y, x)));
          over(o, c2, 1 - smooth(-aa, aa, petal));
          over(o, c1, 1 - smooth(-aa, aa, petal + 0.12));
          over(o, c3, 1 - smooth(-aa, aa, petal + 0.22));
          over(o, c2, 1 - smooth(0.42 - aa, 0.42 + aa, rc));
          over(o, c1, 1 - smooth(0.3 - aa, 0.3 + aa, rc));
          over(o, c3, 1 - smooth(0.16 - aa, 0.16 + aa, rc));
        } else {
          const ring = Math.abs(rc - 0.72);
          over(o, c2, 1 - smooth(0.13 - aa, 0.13 + aa, ring));
          over(o, c3, 1 - smooth(0.045 - aa, 0.045 + aa, ring));
          over(o, c2, 1 - smooth(0.3 - aa, 0.3 + aa, di));
          over(o, c1, 1 - smooth(0.16 - aa, 0.16 + aa, di));
        }
        const wear = fbm(u * 18, v * 18, 18, 18, 4, seed + 2);
        tone(o, 1 + wear * 0.09 + (id - 0.5) * 0.08 * vary);
        const line = 1 - smooth(0.01, 0.022, 1 - sq);
        tone(o, 1 - line * 0.35);
        o.h = -line * 0.0009;
        o.q = base + wear * 0.08 + line * 0.3;
      };
    }

    case 'stone':
      return (u, v, o) => {
        const n = 5;
        const wx = fbm(u * 14, v * 14, 14, 14, 3, seed + 1) * 0.12;
        const wy = fbm(u * 14, v * 14, 14, 14, 3, seed + 2) * 0.12;
        const w = worley(u * n + wx, v * n * 1.0 + wy, n, n, seed, 0.85);
        const gap = w.f2 - w.f1;
        const id = w.id;
        const f1 = w.f1;
        const line = 1 - smooth(0.05, 0.13, gap);
        const rough = fbm(u * 40, v * 40, 40, 40, 5, seed + 3);
        put(o, c1, c2, clamp01(id * 1.1));
        if (id > 0.72) over(o, c3, 0.55);
        tone(o, 1 + rough * 0.22 + (rand2(Math.floor(id * 9999), 1, seed) - 0.5) * 0.3 * vary);
        const mortar: Rgb = [0.6, 0.57, 0.52];
        over(o, mortar, line);
        o.h = (1 - line) * (0.018 - f1 * 0.014 + rough * 0.006);
        o.q = base + rough * 0.05;
      };

    case 'ledge': {
      const rows = 14;
      const tops: number[] = [0];
      for (let i = 0; i < rows; i++) tops.push(tops[i]! + 0.6 + rand2(i, 1, seed) * 0.9);
      const total = tops[rows]!;
      return (u, v, o) => {
        const y = v * total;
        let row = 0;
        while (row < rows - 1 && y >= tops[row + 1]!) row++;
        const rh = tops[row + 1]! - tops[row]!;
        const fy = (y - tops[row]!) / rh;
        const pieces = 4 + Math.floor(rand2(row, 2, seed) * 3);
        const x = fract(u + rand2(row, 3, seed)) * pieces;
        let col = Math.floor(x);
        let fx = x - col;
        const cut = 0.3 + rand2(row * 31 + col, 5, seed) * 0.4;
        const len = fx < cut ? cut : 1 - cut;
        const part = fx < cut ? 0 : 1;
        fx = fx < cut ? fx / cut : (fx - cut) / (1 - cut);
        col = col * 2 + part;
        const id = rand2(row, col + 40, seed);
        const depth = rand2(row, col + 90, seed);
        const rough = fbm(u * 36, v * 48, 36, 48, 5, seed + 3);
        const ex = Math.min(fx, 1 - fx) * len * (S / pieces);
        const ey = (Math.min(fy, 1 - fy) * rh * S) / total;
        const line = 1 - smooth(0.0008, 0.005, Math.min(ex, ey) + rough * 0.0015);
        put(o, c1, c2, id);
        if (id > 0.78) over(o, c3, 0.6);
        tone(o, (1 + rough * 0.24) * (0.82 + depth * 0.3));
        tone(o, 1 - line * 0.72);
        o.h = depth * 0.018 + rough * 0.007 - line * 0.02;
        o.q = base + rough * 0.05;
      };
    }

    case 'cobble':
    case 'gravel': {
      const n = m.pattern === 'cobble' ? Math.max(4, Math.round(S / 0.12)) : Math.max(12, Math.round(S / 0.028));
      const dome = m.pattern === 'cobble' ? 0.02 : 0.008;
      return (u, v, o) => {
        const w = worley(u * n, v * n, n, n, seed, m.pattern === 'cobble' ? 0.6 : 0.95);
        const gap = w.f2 - w.f1;
        const f1 = w.f1;
        const id = w.id;
        const rough = fbm(u * n * 3, v * n * 3, n * 3, n * 3, 3, seed + 2);
        put(o, c1, c2, id);
        if (id > 0.82) over(o, c3, 0.8);
        tone(o, 0.92 + rough * 0.16 + (id - 0.5) * vary * 0.3);
        const line = 1 - smooth(0.02, 0.2, gap);
        tone(o, 1 - line * 0.62);
        o.h = (1 - line) * dome * (1 - f1 * 0.9) + rough * dome * 0.12;
        o.q = base;
      };
    }

    case 'slate':
      return (u, v, o) => {
        const n = 3;
        const x = u * n;
        const y = v * n;
        const i = Math.floor(x);
        const j = Math.floor(y);
        const id = rand2(i, j, seed);
        const f = fbm(u * 5 + id * 5, v * 5 + id * 3, 5, 5, 5, seed + 1);
        const steps = f * 5;
        const st = Math.floor(steps) + smooth(0.75, 1, fract(steps));
        const grain = fbm(u * 60, v * 60, 60, 60, 3, seed + 2);
        put(o, c1, c2, clamp01(0.5 + f * 0.8 + (id - 0.5) * vary));
        over(o, c3, clamp01(smooth(0.25, 0.6, fbm(u * 3, v * 3, 3, 3, 3, seed + 5)) * 0.35 * vary));
        tone(o, 1 + grain * 0.12);
        const edge = (Math.min(x - i, 1 - x + i, y - j, 1 - y + j) * S) / n;
        const line = 1 - smooth(0.002, 0.0045, edge);
        over(o, [0.35, 0.34, 0.33], line);
        o.h = (1 - line) * (0.004 + st * 0.0011 + grain * 0.0003);
        o.q = mix(base + grain * 0.06, 0.95, line);
      };

    case 'concrete':
      return (u, v, o) => {
        const a = fbm(u * 3, v * 3, 3, 3, 6, seed);
        const b = fbm(u * 9, v * 9, 9, 9, 4, seed + 1);
        const g = fbm(u * 90, v * 90, 90, 90, 2, seed + 2);
        put(o, c1, c2, clamp01(0.42 + a * 0.75 * (0.6 + vary) + b * 0.2));
        tone(o, 1 + g * 0.05);
        const w = worley(u * 46, v * 46, 46, 46, seed + 3);
        const pit = w.id > 0.8 ? 1 - smooth(0.05, 0.13 * w.id, w.f1) : 0;
        tone(o, 1 - pit * 0.38);
        o.h = -pit * 0.0014 + g * 0.00012 + a * 0.0004;
        o.q = base + a * 0.1 + pit * 0.2;
      };

    case 'board-concrete': {
      const rows = 8;
      return (u, v, o) => {
        const y = v * rows;
        const row = Math.floor(y);
        const f = y - row;
        const id = rand2(row, 1, seed);
        const g = woodGrain(fract(u + id * 3), fract(v * 0.6 + id * 5), S * 0.6, seed + row, Math.round(30 * S));
        const a = fbm(u * 3, v * 3, 3, 3, 5, seed + 3);
        put(o, c1, c2, clamp01(0.35 + a * 0.6 + (id - 0.5) * vary * 0.8 + (g.t - 0.4) * 0.25));
        const edge = (Math.min(f, 1 - f) * S) / rows;
        const line = 1 - smooth(0.001, 0.0035, edge);
        tone(o, 1 - line * 0.3);
        const hx = fract(u * 2) - 0.5;
        const hy = fract(v * 2) - 0.5;
        const hole = 1 - smooth(0.01, 0.013, (Math.hypot(hx, hy) * S) / 2);
        tone(o, 1 - hole * 0.6);
        o.h = (id - 0.5) * 0.003 - (g.t - 0.4) * 0.0016 - line * 0.002 - hole * 0.012;
        o.q = base + a * 0.06;
      };
    }

    case 'fabric':
    case 'linen': {
      const linen = m.pattern === 'linen';
      const n = 2 * Math.max(16, Math.round((S / (linen ? 0.0019 : 0.0014)) / 2));
      return (u, v, o) => {
        const wob = linen ? 0.35 : 0.12;
        const x = u * n + perlin(u * 9, v * 40, 9, 40, seed) * wob;
        const y = v * n + perlin(u * 40, v * 9, 40, 9, seed + 1) * wob;
        const i = Math.floor(x);
        const j = Math.floor(y);
        const fx = x - i - 0.5;
        const fy = y - j - 0.5;
        const warpOver = (i + j) % 2 === 0;
        const wi = ((i % n) + n) % n;
        const wj = ((j % n) + n) % n;
        const slubA = perlin(u * 14, wj * 0.5, 14, n, seed + 2);
        const slubB = perlin(wi * 0.5, v * 14, n, 14, seed + 3);
        const t = warpOver ? rand2(wi, 1, seed) + slubB : rand2(wj, 2, seed) + slubA;
        put(o, c1, c2, clamp01(0.3 + (t - 0.5) * vary * 1.2 + (warpOver ? 0 : 0.12)));
        const k = warpOver ? fx : fy;
        const l = warpOver ? fy : fx;
        const hump = Math.sqrt(Math.max(0, 1 - 4 * k * k)) * (1 - 1.6 * l * l);
        tone(o, 0.72 + hump * 0.34);
        o.h = hump * 0.0004 * (linen ? 1.3 : 1);
        o.q = base;
      };
    }

    case 'velvet':
      return (u, v, o) => {
        const a = fbm(u * 4, v * 4, 4, 4, 4, seed);
        const g = perlin(u * 260, v * 260, 260, 260, seed + 1);
        put(o, c1, c2, clamp01(0.35 + a * 0.8));
        tone(o, 1 + g * 0.12);
        o.h = g * 0.00015 + a * 0.0006;
        o.q = base;
      };

    case 'leather':
      return (u, v, o) => {
        const n = Math.max(20, Math.round(S / 0.006));
        const w = worley(u * n, v * n, n, n, seed, 0.95);
        const gap = w.f2 - w.f1;
        const crease = 1 - smooth(0.02, 0.26, gap);
        const a = fbm(u * 4, v * 4, 4, 4, 4, seed + 1);
        put(o, c1, c2, clamp01(0.35 + a * 0.6 * (0.5 + vary)));
        tone(o, 1 - crease * 0.16);
        o.h = -crease * 0.00028 + a * 0.0008;
        o.q = base + crease * 0.12 + a * 0.08;
      };

    case 'carpet':
      return (u, v, o) => {
        const n = Math.max(40, Math.round(S / 0.005));
        const w = worley(u * n, v * n, n, n, seed, 0.9);
        const f1 = w.f1;
        const id = w.id;
        const a = fbm(u * 5, v * 5, 5, 5, 3, seed + 1);
        put(o, c1, c2, clamp01(0.3 + (id - 0.5) * vary + a * 0.35));
        tone(o, 1.08 - f1 * 0.5);
        o.h = (1 - f1) * 0.004;
        o.q = base;
      };

    case 'rug':
      return rug(c1, c2, c3, seed, Math.abs(Math.round(m.seed ?? 0)) % 6, base);

    case 'cane':
      return (u, v, o) => {
        const n = 16;
        const x = u * n;
        const y = v * n;
        const fx = fract(x) - 0.5;
        const fy = fract(y) - 0.5;
        const straight = Math.min(Math.abs(Math.abs(fx) - 0.42), Math.abs(Math.abs(fy) - 0.42));
        const diag = Math.min(Math.abs(fx + fy), Math.abs(fx - fy)) / Math.SQRT2;
        const near = Math.min(straight, diag);
        const strand = 1 - smooth(0.055, 0.085, near);
        put(o, c2, c1, strand);
        tone(o, strand > 0.5 ? 0.9 + perlin(u * 90, v * 90, 90, 90, seed) * 0.15 : 0.35);
        o.h = strand * 0.0014;
        o.q = base;
      };

    case 'grass':
      return (u, v, o) => {
        const patch = fbm(u * 5, v * 5, 5, 5, 4, seed);
        const blades = perlin(u * 150 + perlin(u * 20, v * 20, 20, 20, seed + 5) * 3, v * 46, 150, 46, seed + 1);
        const cross = perlin(u * 60, v * 170 + perlin(u * 18, v * 18, 18, 18, seed + 6) * 3, 60, 170, seed + 2);
        const fine = Math.max(blades, cross);
        put(o, c1, c2, clamp01(0.5 + patch * 0.8 * (0.5 + vary) - fine * 0.5));
        over(o, c3, clamp01(smooth(0.35, 0.8, fine) * 0.4 + smooth(0.2, 0.7, patch) * 0.12));
        tone(o, 0.86 + fine * 0.42);
        o.h = fine * 0.02 + patch * 0.01;
        o.q = base;
      };

    case 'soil':
      return (u, v, o) => {
        const a = fbm(u * 6, v * 6, 6, 6, 6, seed);
        const w = worley(u * 40, v * 40, 40, 40, seed + 1);
        const lump = smooth(0.5, 0.1, w.f1) * (w.id > 0.6 ? 1 : 0);
        put(o, c1, c2, clamp01(0.5 + a * 0.9));
        tone(o, 1 + lump * 0.15);
        o.h = a * 0.012 + lump * 0.006;
        o.q = base;
      };

    case 'asphalt':
      return (u, v, o) => {
        const n = 140;
        const w = worley(u * n, v * n, n, n, seed);
        const id = w.id;
        const f1 = w.f1;
        const a = fbm(u * 3, v * 3, 3, 3, 4, seed + 1);
        put(o, c1, c2, clamp01(id * 0.9 + a * 0.3));
        tone(o, 1.1 - f1 * 0.45);
        o.h = (1 - f1) * 0.0018;
        o.q = base;
      };

    case 'roof-tile': {
      const cols = Math.max(2, Math.round(S / 0.2));
      const rows = Math.max(2, Math.round(S / 0.32));
      return (u, v, o) => {
        const y = v * rows;
        const row = Math.floor(y);
        const fy = y - row;
        const x = u * cols;
        const col = Math.floor(x);
        const fx = x - col;
        const id = rand2(col, row, seed);
        const n = fbm(u * 24, v * 24, 24, 24, 4, seed + 1);
        const wave = 0.5 + 0.5 * Math.cos((fx - 0.32) * TAU);
        const profile = wave ** 0.8;
        // Every course laps over the one below: v climbs the slope.
        const lap = 1 - fy;
        const lip = 1 - smooth(0, 0.05, fy);
        put(o, c1, c2, clamp01(0.4 + (id - 0.5) * 1.5 * vary + n * 0.4));
        tone(o, (0.72 + profile * 0.36) * (1 - lip * 0.5) * (1 + (rand2(col, row, seed + 2) - 0.5) * 0.25 * vary));
        o.h = profile * 0.035 + lap * 0.022 - lip * 0.02 + n * 0.001;
        o.q = base + n * 0.05;
      };
    }

    case 'shingle': {
      const rows = Math.max(3, Math.round(S / 0.14));
      const cols = Math.max(3, Math.round(S / 0.2));
      return (u, v, o) => {
        const y = v * rows;
        const row = Math.floor(y);
        const fy = y - row;
        const x = fract(u + rand2(row, 1, seed)) * cols;
        const col = Math.floor(x);
        const fx = x - col;
        const id = rand2(col, row, seed);
        const n = fbm(u * 80, v * 80, 80, 80, 3, seed + 1);
        const slot = 1 - smooth(0.008, 0.02, Math.min(fx, 1 - fx));
        const lip = 1 - smooth(0, 0.07, fy + (id - 0.5) * 0.05);
        put(o, c1, c2, clamp01(0.35 + (id - 0.5) * 1.6 * vary + n * 0.45));
        tone(o, (1 + n * 0.12) * (1 - slot * 0.5) * (1 - lip * 0.55));
        o.h = (1 - fy) * 0.008 + id * 0.002 - slot * 0.005 - lip * 0.006 + n * 0.0008;
        o.q = base;
      };
    }

    case 'standing-seam': {
      const cols = Math.max(1, Math.round(S / 0.42));
      return (u, v, o) => {
        const x = fract(u * cols);
        const d = (Math.min(x, 1 - x) * S) / cols;
        const seam = 1 - smooth(0.004, 0.012, d);
        const oil = fbm(u * 3, v * 2, 3, 2, 3, seed);
        const n = fbm(u * 50, v * 50, 50, 50, 2, seed + 1);
        put(o, c1, c2, clamp01(0.25 + oil * 0.35 * (0.4 + vary) + n * 0.08));
        tone(o, 1 + seam * 0.08);
        o.h = seam * 0.022 + oil * 0.0014;
        o.q = base + oil * 0.06;
      };
    }

    case 'thatch':
      return (u, v, o) => {
        const n = perlin(u * 160 + perlin(u * 9, v * 5, 9, 5, seed) * 5, v * 9, 160, 9, seed + 1);
        const rows = fract(v * 4 + perlin(u * 14, v * 4, 14, 4, seed + 3) * 0.12);
        put(o, c1, c2, clamp01(0.5 + n * 0.7));
        tone(o, 0.85 + rows * 0.25);
        o.h = n * 0.01 + (1 - rows) * 0.04;
        o.q = base;
      };

    case 'corrugated':
      return (u, v, o) => {
        const n = Math.max(2, Math.round(S / 0.076));
        const w = Math.cos(u * n * TAU);
        const a = fbm(u * 5, v * 5, 5, 5, 4, seed);
        put(o, c1, c2, clamp01(0.3 + a * 0.6 * vary));
        tone(o, 0.92 + w * 0.08);
        o.h = w * 0.009;
        o.q = base + a * 0.1;
      };

    case 'brushed':
      return (u, v, o) => {
        const n = perlin(u * 5, v * 420, 5, 420, seed) * 0.6 + perlin(u * 14, v * 900, 14, 900, seed + 1) * 0.4;
        put(o, c1, c2, clamp01(0.3 + n * 0.35));
        o.h = n * 0.00002;
        o.q = base + n * 0.1;
      };

    case 'hammered':
      return (u, v, o) => {
        const n = Math.max(8, Math.round(S / 0.022));
        const w = worley(u * n, v * n, n, n, seed, 0.75);
        put(o, c1, c2, clamp01(w.f1 * 0.7));
        o.h = w.f1 * w.f1 * 0.0022;
        o.q = base;
      };

    case 'wallpaper':
      return wallpaper(c1, c2, c3, seed, Math.abs(Math.round(m.seed ?? 0)) % 4, base, S);

    case 'stripe':
      return (u, v, o) => {
        const n = Math.max(1, Math.round(S / 0.16));
        const x = fract(u * n);
        const wide = smooth(0.48, 0.5, x) * (1 - smooth(0.98, 1, x));
        const pin = smooth(0.2, 0.21, x) * (1 - smooth(0.24, 0.25, x));
        put(o, c1, c2, Math.max(wide, pin * 0.7));
        tone(o, 1 + perlin(u * 200, v * 200, 200, 200, seed) * 0.03);
        o.h = 0;
      };

    case 'grasscloth':
      return (u, v, o) => {
        const n = Math.max(40, Math.round(S / 0.003));
        const y = v * n + perlin(u * 14, v * 40, 14, 40, seed) * 0.8;
        const row = ((Math.floor(y) % n) + n) % n;
        const f = fract(y) - 0.5;
        const slub = perlin(u * 22, row, 22, n, seed + 1);
        put(o, c1, c2, clamp01(0.35 + (rand2(row, 1, seed) - 0.5) * vary * 1.6 + slub * 0.45));
        const hump = Math.sqrt(Math.max(0, 1 - 4 * f * f));
        tone(o, 0.76 + hump * 0.3);
        o.h = hump * (0.0006 + slub * 0.0003);
        o.q = base;
      };

    case 'fluted': {
      const n = Math.max(4, Math.round(S / 0.032));
      return (u, v, o) => {
        const x = u * n;
        const i = Math.floor(x);
        const f = (x - i - 0.5) / 0.44;
        const id = rand2(i, 1, seed);
        const body = Math.abs(f) < 1;
        const hump = body ? Math.sqrt(1 - f * f) : 0;
        const g = woodGrain(fract(v + id * 7), fract(u * 0.7 + id * 3), S, seed + i, Math.round(26 * S));
        put(o, c1, c2, clamp01(g.t + (id - 0.5) * vary));
        tone(o, body ? 0.55 + 0.45 * Math.min(1, hump * 1.6) : 0.28);
        o.h = hump * (S / n) * 0.42;
        o.q = base;
      };
    }

    case 'water':
      return (u, v, o) => {
        const a = fbm(u * 5 + fbm(u * 3, v * 3, 3, 3, 2, seed) * 0.5, v * 5, 5, 5, 4, seed + 1);
        const b = ridge(u * 8, v * 8, 8, 8, 3, seed + 2);
        put(o, c1, c2, clamp01(0.4 + a * 0.4));
        o.h = a * 0.02 + b * 0.006;
        o.q = base;
      };

    case 'art':
      return artwork(c1, c2, c3, seed, Math.abs(Math.round(m.seed ?? 0)) % 10, base);

    case 'books':
      return (u, v, o) => {
        const n = 26;
        const x = u * n;
        const i = Math.floor(x);
        const f = x - i;
        const id = rand2(i, 1, seed);
        const pal = [c1, c2, c3, shift(c1, 25, 0, -0.3), shift(c2, -20, 0, 0.3)];
        const c = pal[Math.floor(id * pal.length)]!;
        put(o, c, c, 0);
        const top = 0.78 + rand2(i, 2, seed) * 0.2;
        const label = v > 0.6 && v < 0.68 ? 1 : 0;
        if (label) over(o, [0.85, 0.78, 0.6], 0.6);
        const edge = Math.min(f, 1 - f);
        tone(o, v > top ? 0.12 : 0.7 + smooth(0, 0.25, edge) * 0.35);
        o.h = v > top ? -0.03 : Math.sqrt(Math.max(0, edge)) * 0.012;
        o.q = base;
      };

    case 'screen':
      return (u, v, o) => {
        // Hills at dusk, as a television left on a picture.
        const sky = smooth(0.35, 1, v);
        put(o, [0.98, 0.62, 0.38], [0.16, 0.24, 0.45], sky);
        for (let k = 0; k < 4; k++) {
          const ridgeLine = 0.52 - k * 0.12 + fbm(u * 4 + k * 3, k, 64, 64, 4, seed + k) * (0.16 - k * 0.02);
          if (v < ridgeLine) put(o, [0.32 - k * 0.07, 0.3 - k * 0.06, 0.42 - k * 0.08], [0.6, 0.4, 0.42], clamp01((ridgeLine - v) * 0.6));
        }
        const sun = Math.hypot((u - 0.68) * 1.7, v - 0.6);
        over(o, [1, 0.92, 0.75], 1 - smooth(0.05, 0.075, sun));
        o.h = 0;
        o.q = base;
      };

    case 'leaf':
      return (u, v, o) => {
        const n = fbm(u * 6, v * 6, 6, 6, 3, seed);
        put(o, c1, c2, clamp01(0.4 + n * 0.8));
        o.h = n * 0.002;
        o.q = base;
      };

    case 'bark':
      return (u, v, o) => {
        const n = ridge(u * 12, v * 3, 12, 3, 4, seed);
        const f = fbm(u * 40, v * 14, 40, 14, 3, seed + 1);
        put(o, c2, c1, clamp01(n * 0.9 + f * 0.3));
        o.h = n * 0.02 + f * 0.004;
        o.q = base;
      };

    default:
      return (_u, _v, o) => {
        put(o, c1, c1, 0);
        o.h = 0;
        o.q = base;
      };
  }
}

function rug(c1: Rgb, c2: Rgb, c3: Rgb, seed: number, variant: number, base: number): Shader {
  const pile = (u: number, v: number, o: Px) => {
    const n = perlin(u * 300, v * 300, 300, 300, seed + 50);
    const w = fbm(u * 6, v * 6, 6, 6, 3, seed + 51);
    tone(o, 1 + n * 0.12 + w * 0.09);
    o.h = n * 0.0012;
    o.q = base;
  };
  if (variant === 0) {
    // Bordered field with a medallion.
    return (u, v, o) => {
      const ex = Math.min(u, 1 - u);
      const ey = Math.min(v, 1 - v);
      const e = Math.min(ex, ey * 0.72);
      const x = Math.abs(u - 0.5) * 2;
      const y = Math.abs(v - 0.5) * 2 * 0.72;
      put(o, c1, c1, 0);
      if (e < 0.02) put(o, c2, c2, 0);
      else if (e < 0.14) {
        put(o, c2, c2, 0);
        const s = ex < ey * 0.72 ? v * 0.72 : u;
        const f = fract(s * 13);
        const d = Math.hypot(f - 0.5, (e - 0.08) * 13);
        if (d < 0.36) put(o, c3, c3, 0);
        if (d < 0.22) put(o, c1, c1, 0);
        if (Math.abs(e - 0.028) < 0.0035 || Math.abs(e - 0.132) < 0.0035) put(o, c3, c3, 0);
      } else if (e < 0.155) put(o, c3, c3, 0);
      else {
        const a = Math.atan2(y, x);
        const r = Math.hypot(x, y);
        const med = r / (0.42 + 0.05 * Math.cos(a * 8));
        const lattice = Math.abs(fract(u * 9) - 0.5) + Math.abs(fract(v * 9 * 0.72) - 0.5);
        if (Math.abs(lattice - 0.5) < 0.05) over(o, c2, 0.5);
        if (lattice < 0.12) over(o, c3, 0.85);
        if (med < 1) put(o, c2, c2, 0);
        if (med < 0.92) put(o, c3, c3, 0);
        if (med < 0.86) put(o, c2, c2, 0);
        const petals = r / (0.2 + 0.09 * Math.abs(Math.cos(a * 4)));
        if (petals < 1) put(o, c1, c1, 0);
        if (petals < 0.6) put(o, c3, c3, 0);
      }
      const wear = smooth(0.1, 0.7, fbm(u * 7, v * 7, 7, 7, 5, seed));
      over(o, shift(c1, 0, -0.5, 0.35), wear * 0.32);
      pile(u, v, o);
    };
  }
  if (variant === 1) {
    // Hand-drawn diamonds on a plain ground.
    return (u, v, o) => {
      const w = fbm(u * 5, v * 5, 5, 5, 3, seed) * 0.03;
      const a = Math.abs(fract((u + v * 1.35 + w) * 4) - 0.5);
      const b = Math.abs(fract((u - v * 1.35 + w) * 4) - 0.5);
      put(o, c1, c1, 0);
      over(o, c2, 1 - smooth(0.016, 0.028, Math.min(a, b)));
      pile(u, v, o);
    };
  }
  if (variant === 2) {
    // Blocks of colour.
    return (u, v, o) => {
      const wu = u + fbm(u * 3, v * 3, 3, 3, 3, seed) * 0.05;
      const wv = v + fbm(u * 3, v * 3, 3, 3, 3, seed + 1) * 0.05;
      put(o, c1, c1, 0);
      if (wu > 0.42 && wv > 0.3) put(o, c2, c2, 0);
      if (Math.hypot(wu - 0.36, wv - 0.62) < 0.24) put(o, c3, c3, 0);
      if (wv < 0.18 + wu * 0.12) put(o, shift(c2, 0, 0, 0.4), c2, 0);
      if (Math.abs(wv - 0.3 - wu * 0.1) < 0.006) put(o, shift(c3, 0, 0, -0.5), c3, 0);
      pile(u, v, o);
    };
  }
  if (variant === 3) {
    // Woven stripes.
    return (u, v, o) => {
      const k = v * 15;
      const i = Math.floor(k);
      const r = rand2(i, 1, seed);
      const c = r < 0.45 ? c1 : r < 0.75 ? c2 : c3;
      put(o, c, c, 0);
      if (i % 4 === 2) {
        const z = Math.abs(fract(u * 14) - 0.5) * 2;
        if (Math.abs(fract(k) - z * 0.6 - 0.2) < 0.12) put(o, c1, c1, 0);
      }
      pile(u, v, o);
    };
  }
  if (variant === 4) {
    // Faded, washed look.
    return (u, v, o) => {
      const a = fbm(u * 3, v * 4, 3, 4, 6, seed);
      const b = fbm(u * 22, v * 5, 22, 5, 3, seed + 1);
      put(o, c1, c2, smooth(-0.35, 0.45, a + b * 0.35));
      over(o, c3, smooth(0.2, 0.55, fbm(u * 4, v * 3, 4, 3, 5, seed + 2)) * 0.55);
      const e = Math.min(u, 1 - u, v, 1 - v);
      if (e < 0.018) over(o, c2, 0.8);
      pile(u, v, o);
    };
  }
  // Arches.
  return (u, v, o) => {
    put(o, c1, c1, 0);
    const x = Math.abs(u - 0.5);
    const y = v - 0.42;
    const d = y > 0 ? Math.hypot(x, y * 0.72) : x;
    const k = Math.floor(d / 0.075);
    if (d < 0.38 && v > 0.08) {
      const c = [c2, c1, c3, c1, c2][k % 5]!;
      put(o, c, c, 0);
    }
    pile(u, v, o);
  };
}

function wallpaper(c1: Rgb, c2: Rgb, c3: Rgb, seed: number, variant: number, base: number, S: number): Shader {
  void S;
  const leaf = (x: number, y: number, l: number, w: number): number => {
    // Signed fit of a pointed leaf lying along +x: positive inside.
    const t = x / l;
    if (t <= 0 || t >= 1) return -1;
    return w * Math.sin(Math.PI * t ** 0.8) - Math.abs(y);
  };
  if (variant === 0 || variant === 1) {
    const n = variant === 0 ? 3 : 5;
    return (u, v, o) => {
      put(o, c1, c1, 0);
      tone(o, 1 + fbm(u * 30, v * 30, 30, 30, 2, seed) * 0.02);
      for (let pass = 0; pass < 2; pass++) {
        const ink = pass === 0 ? shift(c2, 0, -0.2, 0.35) : c2;
        const ox = pass * 0.5;
        const px = u * n + ox;
        const py = v * n + ox;
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const cx = Math.floor(px) + i;
            const cy = Math.floor(py) + j;
            const wx = ((cx % n) + n) % n;
            const wy = ((cy % n) + n) % n;
            const a = rand2(wx, wy, seed + pass) * TAU;
            const x0 = px - cx - 0.5;
            const y0 = py - cy - 0.5;
            const x = x0 * Math.cos(a) + y0 * Math.sin(a);
            const y = -x0 * Math.sin(a) + y0 * Math.cos(a) - Math.sin(x * 2.4) * 0.08;
            if (x > -0.62 && x < 0.62 && Math.abs(y) < 0.012) over(o, ink, 0.9);
            for (let k = 0; k < 6; k++) {
              const at = -0.5 + k * 0.17;
              const side = k % 2 ? 1 : -1;
              const lx = x - at;
              const ly = y * side;
              const c = Math.cos(0.75);
              const s = Math.sin(0.75);
              const fit = leaf(lx * c + ly * s, -lx * s + ly * c, 0.36 - Math.abs(k - 2.5) * 0.03, 0.075);
              if (fit > 0) {
                over(o, k % 3 === 0 && pass === 1 ? c3 : ink, smooth(0, 0.012, fit));
                if (Math.abs(-lx * s + ly * c) < 0.006) over(o, c1, 0.4);
              }
            }
          }
        }
      }
      o.h = 0;
      o.q = base;
    };
  }
  if (variant === 2) {
    // Damask medallions on a half-drop grid.
    return (u, v, o) => {
      put(o, c1, c1, 0);
      const n = 3;
      const px = u * n;
      const col = Math.floor(px);
      const x = (px - col - 0.5) * 2;
      const y = (fract(v * n + (col % 2) * 0.5) - 0.5) * 2;
      const a = Math.atan2(y, Math.abs(x));
      const r = Math.hypot(x, y);
      const shape = 0.62 + 0.16 * Math.cos(a * 4) + 0.1 * Math.cos(a * 10);
      const ink = 1 - smooth(shape - 0.02, shape, r);
      const cut = smooth(0.09, 0.11, Math.abs(r - shape * 0.62) / 0.9);
      over(o, c2, ink * cut);
      const core = 0.24 + 0.08 * Math.cos(a * 6);
      over(o, c3, (1 - smooth(core - 0.02, core, r)) * 0.9);
      o.h = ink * 0.0002;
      o.q = base - ink * 0.18;
    };
  }
  // Scallops.
  return (u, v, o) => {
    const n = 6;
    const y = v * n * 2;
    let shade2 = 0;
    for (let k = 0; k < 3; k++) {
      const row = Math.floor(y) + 1 - k;
      const cx = fract(u * n + (((row % 2) + 2) % 2) * 0.5) - 0.5;
      const cy = y - row;
      const r = Math.hypot(cx, cy * 0.5);
      if (r < 0.5) {
        shade2 = r;
        break;
      }
    }
    put(o, c1, c1, 0);
    const ring = Math.abs(fract(shade2 * 7) - 0.5) * 2;
    over(o, c2, smooth(0.72, 0.84, ring));
    if (shade2 > 0.47) over(o, c3, 0.9);
    o.h = 0;
    o.q = base;
  };
}

function artwork(c1: Rgb, c2: Rgb, c3: Rgb, seed: number, variant: number, base: number): Shader {
  const ink: Rgb = [0.13, 0.12, 0.12];
  const paper: Rgb = [0.94, 0.92, 0.87];
  const finish = (u: number, v: number, o: Px, texture = 0.05) => {
    const n = perlin(u * 120, v * 120, 120, 120, seed + 90);
    tone(o, 1 + n * texture);
    o.h = n * 0.0004;
    o.q = base;
  };
  switch (variant) {
    case 0: // Sun and hills in flat colour.
      return (u, v, o) => {
        put(o, paper, paper, 0);
        if (Math.hypot(u - 0.6, v - 0.66) < 0.17) put(o, c3, c3, 0);
        const l1 = 0.5 + Math.sin(u * 4 + 1) * 0.09;
        const l2 = 0.36 + Math.sin(u * 5.5 + 3) * 0.07;
        const l3 = 0.2 + Math.sin(u * 3.2 + 5) * 0.06;
        if (v < l1) put(o, c1, c1, 0);
        if (v < l2) put(o, c2, c2, 0);
        if (v < l3) put(o, shift(c2, 0, 0, -0.4), c2, 0);
        finish(u, v, o);
      };
    case 1: // Stacked arches.
      return (u, v, o) => {
        put(o, paper, paper, 0);
        const d = v > 0.5 ? Math.hypot((u - 0.5) * 0.9, (v - 0.5) * 0.9) : Math.abs(u - 0.5) * 0.9;
        const k = Math.floor(d / 0.062);
        if (k < 6 && v > 0.12) {
          const c = [c3, paper, c1, paper, c2, c1][k]!;
          put(o, c, c, 0);
        }
        finish(u, v, o);
      };
    case 2: // Soft bands of colour.
      return (u, v, o) => {
        const w = fbm(u * 4, v * 4, 4, 4, 4, seed) * 0.05;
        put(o, shift(c1, 0, -0.3, 0.3), c1, 0);
        const inX = smooth(0.06, 0.1, Math.min(u, 1 - u) + w * 0.4);
        const b1 = smooth(0.52, 0.56, v + w) * (1 - smooth(0.9, 0.94, v + w));
        const b2 = smooth(0.09, 0.13, v + w) * (1 - smooth(0.42, 0.46, v + w));
        over(o, c2, b1 * inX * 0.92);
        over(o, c3, b2 * inX * 0.92);
        tone(o, 1 + fbm(u * 9, v * 9, 9, 9, 4, seed + 2) * 0.16);
        finish(u, v, o);
      };
    case 3: // Black grid with colour blocks.
      return (u, v, o) => {
        put(o, paper, paper, 0);
        if (u < 0.34 && v > 0.55) put(o, c1, c1, 0);
        if (u > 0.74 && v < 0.3) put(o, c2, c2, 0);
        if (u > 0.34 && u < 0.74 && v < 0.16) put(o, c3, c3, 0);
        const lines = Math.min(Math.abs(u - 0.34), Math.abs(u - 0.74), Math.abs(v - 0.55), Math.abs(v - 0.3) + (u < 0.34 ? 1 : 0), Math.abs(v - 0.16) + (u > 0.74 || u < 0.34 ? 1 : 0));
        if (lines < 0.009) put(o, ink, ink, 0);
        finish(u, v, o);
      };
    case 4: // Poured paint.
      return (u, v, o) => {
        const x = u + fbm(u * 3, v * 3, 3, 3, 5, seed) * 0.5;
        const y = v + fbm(u * 3, v * 3, 3, 3, 5, seed + 1) * 0.5;
        const n = fbm(x * 3, y * 3, 3, 3, 5, seed + 2);
        put(o, c1, c2, smooth(-0.3, 0.3, n));
        over(o, paper, smooth(0.86, 0.96, ridge(x * 3, y * 3, 3, 3, 2, seed + 3)) * 0.9);
        over(o, c3, smooth(0.25, 0.5, fbm(x * 4, y * 4, 4, 4, 4, seed + 4)) * 0.8);
        finish(u, v, o);
      };
    case 5: // Single botanical stem.
      return (u, v, o) => {
        put(o, paper, paper, 0);
        const x = u - 0.5 - Math.sin(v * 3) * 0.05;
        if (Math.abs(x) < 0.005 && v > 0.12 && v < 0.86) put(o, c2, c2, 0);
        for (let k = 0; k < 9; k++) {
          const at = 0.22 + k * 0.07;
          const side = k % 2 ? 1 : -1;
          const lx = x * side;
          const ly = v - at;
          const a = 0.72;
          const px = lx * Math.cos(a) + ly * Math.sin(a);
          const py = -lx * Math.sin(a) + ly * Math.cos(a);
          const l = 0.3 - Math.abs(k - 3) * 0.018;
          const t = px / l;
          if (t > 0 && t < 1 && Math.abs(py) < 0.052 * Math.sin(Math.PI * t ** 0.75)) {
            put(o, k % 3 === 0 ? c3 : c1, c1, 0);
            if (Math.abs(py) < 0.003) over(o, paper, 0.6);
          }
        }
        finish(u, v, o);
      };
    case 6: // Sea at sunset.
      return (u, v, o) => {
        const hz = 0.42;
        if (v > hz) {
          put(o, c3, c1, smooth(hz, 1, v));
          const cl = smooth(0.1, 0.5, fbm(u * 3, v * 9, 3, 9, 5, seed));
          over(o, paper, cl * 0.45);
          if (Math.hypot((u - 0.42) * 0.9, v - 0.53) < 0.055) put(o, paper, paper, 0);
        } else {
          put(o, shift(c2, 0, 0, -0.3), c2, smooth(0, hz, v));
          const glit = smooth(0.3, 0.7, perlin(u * 26, v * 120, 26, 120, seed)) * smooth(0.22, 0, Math.abs(u - 0.42));
          over(o, paper, glit * 0.8);
        }
        finish(u, v, o);
      };
    case 7: // Wide brush strokes.
      return (u, v, o) => {
        put(o, paper, paper, 0);
        for (let k = 0; k < 5; k++) {
          const c = [c1, c2, c3, ink, c1][k]!;
          const y0 = 0.16 + k * 0.17 + Math.sin(u * 3 + k * 2) * 0.05;
          const w = 0.06 + rand2(k, 1, seed) * 0.05;
          const s = rand2(k, 2, seed) * 0.2;
          const e = 1 - rand2(k, 3, seed) * 0.25;
          const bristle = perlin(u * 5, v * 160, 5, 160, seed + k);
          const inside = smooth(w, w * 0.8, Math.abs(v - y0)) * smooth(s, s + 0.04, u + bristle * 0.04) * (1 - smooth(e - 0.12, e, u + bristle * 0.14));
          over(o, c, clamp01(inside * (0.9 + bristle * 0.5)));
        }
        finish(u, v, o, 0.08);
      };
    case 8: // Overlapping circles.
      return (u, v, o) => {
        put(o, paper, paper, 0);
        const list: [number, number, number, Rgb][] = [[0.36, 0.6, 0.25, c1], [0.62, 0.46, 0.28, c2], [0.44, 0.3, 0.14, c3], [0.72, 0.76, 0.1, ink]];
        for (const [x, y, r, c] of list) {
          const d = Math.hypot(u - x, v - y);
          if (d < r) {
            o.r *= mix(1, c[0], 0.86);
            o.g *= mix(1, c[1], 0.86);
            o.b *= mix(1, c[2], 0.86);
          }
        }
        finish(u, v, o);
      };
    default: // Fine line contours.
      return (u, v, o) => {
        put(o, paper, paper, 0);
        const n = fbm(u * 3, v * 3, 3, 3, 3, seed);
        const l = Math.abs(fract(n * 9) - 0.5);
        over(o, c2, smooth(0.42, 0.47, l));
        if (Math.hypot(u - 0.66, v - 0.68) < 0.12) put(o, c3, c3, 0);
        finish(u, v, o);
      };
  }
}

/** Builds the seamless maps for a material. Pure number crunching: safe to call in a worker. */
export function makeTexture(m: Material, size = 1024): TextureSet {
  const shader = compile(m);
  const color = new Uint8ClampedArray(size * size * 4);
  const detail = new Uint8ClampedArray(size * size * 4);
  const height = new Float32Array(size * size);
  const o: Px = { r: 0, g: 0, b: 0, h: 0, q: m.roughness, a: 1 };
  for (let j = 0, k = 0; j < size; j++) {
    const v = (j + 0.5) / size;
    for (let i = 0; i < size; i++, k++) {
      o.h = 0;
      o.a = 1;
      o.q = m.roughness;
      shader((i + 0.5) / size, v, o);
      const p = k * 4;
      color[p] = o.r * 255;
      color[p + 1] = o.g * 255;
      color[p + 2] = o.b * 255;
      color[p + 3] = o.a * 255;
      detail[p + 2] = clamp01(o.q) * 255;
      height[k] = o.h;
    }
  }
  const relief = m.relief ?? 1;
  const span = (UNIT_PATTERNS.has(m.pattern) ? 1.5 : m.scale || 1) / size;
  const reach = Math.max(1, Math.round(size / 160));
  const ao = 0.35 / (reach * span);
  for (let j = 0, k = 0; j < size; j++) {
    const up = ((j + 1) % size) * size;
    const dn = ((j + size - 1) % size) * size;
    const row = j * size;
    const upR = ((j + reach) % size) * size;
    const dnR = ((j + size - reach) % size) * size;
    for (let i = 0; i < size; i++, k++) {
      const l = (i + size - 1) % size;
      const r = (i + 1) % size;
      const h = height[k]!;
      const dx = ((height[row + r]! - height[row + l]!) * relief) / (2 * span);
      const dy = ((height[up + i]! - height[dn + i]!) * relief) / (2 * span);
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const p = k * 4;
      detail[p] = (-dx * inv * 0.5 + 0.5) * 255;
      detail[p + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      const around =
        height[row + ((i + reach) % size)]! + height[row + ((i + size - reach) % size)]! + height[upR + i]! + height[dnR + i]!;
      detail[p + 3] = clamp01(1 - Math.max(0, (around / 4 - h) * relief * ao)) * 255;
    }
  }
  return { size, color, detail };
}

/** Average colour of a generated texture, for thumbnails and quick estimates. */
export function averageColour(t: TextureSet): Rgb {
  let r = 0;
  let g = 0;
  let b = 0;
  const n = t.color.length / 4;
  for (let i = 0; i < t.color.length; i += 4) {
    r += t.color[i]!;
    g += t.color[i + 1]!;
    b += t.color[i + 2]!;
  }
  return [r / n / 255, g / n / 255, b / n / 255];
}
