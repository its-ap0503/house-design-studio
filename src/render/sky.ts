import { Rng } from '@/model/rng';
import type { ProjectSettings, SkyKind, SunSetting, Vec3 } from '@/model/types';

/** Sun's place in the sky. */
export interface SunPosition {
  /** Degrees above the horizon. */
  altitude: number;
  /** Degrees clockwise from true north. */
  azimuth: number;
}

const D = Math.PI / 180;
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Solar altitude and azimuth from latitude, day of the year and local solar time (Spencer's declination). */
export function sunPosition(lat: number, sun: SunSetting): SunPosition {
  const g = (2 * Math.PI * (sun.day - 1)) / 365;
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const h = (sun.hour - 12) * 15 * D;
  const f = lat * D;
  const sinAlt = Math.sin(f) * Math.sin(decl) + Math.cos(f) * Math.cos(decl) * Math.cos(h);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  const az = Math.atan2(-Math.sin(h) * Math.cos(decl), Math.sin(decl) * Math.cos(f) - Math.cos(decl) * Math.sin(f) * Math.cos(h));
  return { altitude: alt / D, azimuth: ((az / D) % 360 + 360) % 360 };
}

/** Sunrise and sunset in solar hours, or null when the sun stays up or down all day. */
export function sunHours(lat: number, day: number): { rise: number; set: number } | null {
  const g = (2 * Math.PI * (day - 1)) / 365;
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const c = -Math.tan(lat * D) * Math.tan(decl);
  if (c <= -1 || c >= 1) return null;
  const h = Math.acos(c) / (15 * D);
  return { rise: 12 - h, set: 12 + h };
}

/** Direction towards the sun in model space. `north` is degrees clockwise from the top of the plan to true north. */
export function sunDirection(p: SunPosition, north: number): Vec3 {
  const bearing = (p.azimuth + north) * D;
  const c = Math.cos(p.altitude * D);
  // Plan x is right and plan y is up; model z runs down the plan.
  return [Math.sin(bearing) * c, Math.sin(p.altitude * D), -Math.cos(bearing) * c];
}

export interface Sky {
  width: number;
  height: number;
  /** RGB radiance in kcd/m2, rows from straight up to straight down. */
  data: Float32Array;
  sunDir: Vec3;
  /** Light on a surface that faces the sun, klx. */
  sunE: Vec3;
  /** Half angle of the disc in degrees. */
  sunSize: number;
  position: SunPosition;
  /** Light from the sky on open ground, klx. */
  skyE: number;
}

/* Atmosphere after Hillaire (2020): Rayleigh, Mie and ozone, with a small table for multiple scattering. */
const RG = 6360;
const RT = 6460;
const RAY: Vec3 = [5.802e-3, 13.558e-3, 33.1e-3];
const OZONE: Vec3 = [0.65e-3, 1.881e-3, 0.085e-3];
const SUN_TOP: Vec3 = [131, 127, 121];

interface Air {
  mie: number;
}

function densities(h: number): [number, number, number] {
  return [Math.exp(-h / 8), Math.exp(-h / 1.2), Math.max(0, 1 - Math.abs(h - 25) / 15)];
}

const raySphere = (r: number, mu: number, R: number): number => {
  const disc = r * r * (mu * mu - 1) + R * R;
  return disc < 0 ? -1 : -r * mu + Math.sqrt(disc);
};
const hitsGround = (r: number, mu: number): boolean => mu < 0 && r * r * (mu * mu - 1) + RG * RG >= 0;

function transmittance(air: Air, r: number, mu: number, steps = 24): Vec3 {
  const d = raySphere(r, mu, RT);
  let o0 = 0;
  let o1 = 0;
  let o2 = 0;
  const dt = d / steps;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * dt;
    const h = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - RG);
    const [a, b, c] = densities(h);
    o0 += a * dt;
    o1 += b * dt;
    o2 += c * dt;
  }
  const m = air.mie * 1.11;
  return [0, 1, 2].map((k) => Math.exp(-(RAY[k]! * o0 + m * o1 + OZONE[k]! * o2))) as Vec3;
}

class Atmosphere {
  private tw = 96;
  private th = 32;
  private lut: Float32Array;
  private ms: Float32Array;
  private readonly air: Air;

  constructor(mie: number) {
    this.air = { mie };
    this.lut = new Float32Array(this.tw * this.th * 3);
    for (let j = 0; j < this.th; j++) {
      const r = RG + 0.001 + ((RT - RG) * (j / (this.th - 1)) ** 2);
      for (let i = 0; i < this.tw; i++) {
        const x = (i / (this.tw - 1)) * 2 - 1;
        const mu = Math.sign(x) * x * x;
        const t = hitsGround(r, mu) ? ([0, 0, 0] as Vec3) : transmittance(this.air, r, mu);
        this.lut.set(t, (j * this.tw + i) * 3);
      }
    }
    this.ms = new Float32Array(16 * 3);
    // Extra light from many bounces inside the air, by sun height, averaged over altitude.
    for (let i = 0; i < 16; i++) {
      const mu = (i / 15) * 2 - 1;
      const r = RG + 0.5;
      const l: Vec3 = [0, 0, 0];
      const f: Vec3 = [0, 0, 0];
      const n = 48;
      for (let k = 0; k < n; k++) {
        const z = 1 - (2 * (k + 0.5)) / n;
        const phi = k * 2.399963;
        const s = Math.sqrt(1 - z * z);
        const ds = z * mu + s * Math.cos(phi) * Math.sqrt(Math.max(0, 1 - mu * mu));
        const [a, b] = this.march(r, z, mu, ds, 12, true);
        for (let c = 0; c < 3; c++) {
          l[c]! += a[c]! / n;
          f[c]! += b[c]! / n;
        }
      }
      for (let c = 0; c < 3; c++) this.ms[i * 3 + c] = l[c]! / (1 - Math.min(0.95, f[c]!));
    }
  }

  trans(r: number, mu: number): Vec3 {
    const y = Math.sqrt(Math.max(0, (r - RG) / (RT - RG))) * (this.th - 1);
    const x = ((Math.sign(mu) * Math.sqrt(Math.abs(mu)) + 1) / 2) * (this.tw - 1);
    const x0 = Math.min(this.tw - 2, Math.floor(x));
    const y0 = Math.min(this.th - 2, Math.floor(y));
    const fx = x - x0;
    const fy = y - y0;
    const at = (i: number, j: number, c: number) => this.lut[(j * this.tw + i) * 3 + c]!;
    const out: Vec3 = [0, 0, 0];
    for (let c = 0; c < 3; c++) {
      out[c] = (at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx) * (1 - fy) + (at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx) * fy;
    }
    return out;
  }

  private scatter(mu: number, c: number): number {
    const x = ((mu + 1) / 2) * 15;
    const i = Math.min(14, Math.max(0, Math.floor(x)));
    return this.ms[i * 3 + c]! + (this.ms[(i + 1) * 3 + c]! - this.ms[i * 3 + c]!) * (x - i);
  }

  /** Light gathered along a view ray, for a sun of unit strength. `iso` is used while building the bounce table. */
  march(r0: number, muView: number, muSun: number, cosVS: number, steps: number, iso = false): [Vec3, Vec3] {
    const ground = hitsGround(r0, muView);
    const far = ground ? -r0 * muView - Math.sqrt(Math.max(0, r0 * r0 * (muView * muView - 1) + RG * RG)) : raySphere(r0, muView, RT);
    const pr = iso ? 1 / (4 * Math.PI) : (3 / (16 * Math.PI)) * (1 + cosVS * cosVS);
    const g = 0.8;
    const pm = iso ? 1 / (4 * Math.PI) : ((3 / (8 * Math.PI)) * ((1 - g * g) * (1 + cosVS * cosVS))) / ((2 + g * g) * (1 + g * g - 2 * g * cosVS) ** 1.5);
    const l: Vec3 = [0, 0, 0];
    const f: Vec3 = [0, 0, 0];
    const tr: Vec3 = [1, 1, 1];
    let prev = 0;
    for (let i = 0; i < steps; i++) {
      const t1 = far * ((i + 1) / steps) ** 1.6;
      const dt = t1 - prev;
      const t = prev + dt * 0.4;
      prev = t1;
      const r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * muView * t);
      const mu = Math.max(-1, Math.min(1, (r0 * muSun + t * cosVS) / r));
      const [dr, dm, dz] = densities(Math.max(0, r - RG));
      const sun = hitsGround(r, mu) ? ([0, 0, 0] as Vec3) : this.trans(r, mu);
      for (let c = 0; c < 3; c++) {
        const sr = RAY[c]! * dr;
        const sm = this.air.mie * dm;
        const ext = sr + sm * 1.11 + OZONE[c]! * dz;
        const step = Math.exp(-ext * dt);
        const more = iso ? 0 : this.scatter(mu, c) * (sr + sm);
        const src = (sr * pr + sm * pm) * sun[c]! + more;
        const k = ext > 1e-9 ? (1 - step) / ext : dt;
        l[c]! += tr[c]! * src * k;
        f[c]! += tr[c]! * (sr + sm) * k;
        tr[c]! *= step;
      }
    }
    if (ground && iso) {
      const rG = RG;
      const mu = Math.max(-1, Math.min(1, (r0 * muSun + far * cosVS) / rG));
      if (mu > 0) {
        const sun = this.trans(rG + 0.01, mu);
        for (let c = 0; c < 3; c++) l[c]! += (tr[c]! * sun[c]! * mu * 0.3) / Math.PI;
      }
    }
    return [l, f];
  }
}

const airCache = new Map<number, Atmosphere>();
function atmosphere(mie: number): Atmosphere {
  let a = airCache.get(mie);
  if (!a) airCache.set(mie, (a = new Atmosphere(mie)));
  return a;
}

/** Smooth periodic noise on a flat cloud layer. */
class CloudField {
  private grid: Float32Array;
  private readonly n = 256;
  constructor(seed: number) {
    const rng = new Rng(`clouds${seed}`);
    this.grid = Float32Array.from({ length: this.n * this.n }, () => rng.next());
  }
  private at(x: number, y: number): number {
    const n = this.n;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = smooth(x - xi);
    const fy = smooth(y - yi);
    const g = (i: number, j: number) => this.grid[(((j % n) + n) % n) * n + (((i % n) + n) % n)]!;
    return (g(xi, yi) * (1 - fx) + g(xi + 1, yi) * fx) * (1 - fy) + (g(xi, yi + 1) * (1 - fx) + g(xi + 1, yi + 1) * fx) * fy;
  }
  density(x: number, y: number, octaves = 6): number {
    let s = 0;
    let a = 0.5;
    let f = 1;
    for (let i = 0; i < octaves; i++) {
      s += this.at(x * f + i * 17.3, y * f + i * 9.1) * a;
      a *= 0.52;
      f *= 2.07;
    }
    return s;
  }
}

const presets: Record<SkyKind, { mie: number; cover: number; sharp: number; sun: number; altitude?: number; grey?: number }> = {
  clear: { mie: 3.6e-3, cover: 0, sharp: 0, sun: 1 },
  hazy: { mie: 16e-3, cover: 0.12, sharp: 1.6, sun: 0.9 },
  cloudy: { mie: 5e-3, cover: 0.46, sharp: 5, sun: 0.92 },
  overcast: { mie: 10e-3, cover: 1, sharp: 1, sun: 0, grey: 1 },
  golden: { mie: 9e-3, cover: 0.24, sharp: 3, sun: 1, altitude: 9 },
  dusk: { mie: 7e-3, cover: 0.3, sharp: 3, sun: 0.6, altitude: -3.2 },
  night: { mie: 3e-3, cover: 0, sharp: 0, sun: 0, altitude: 38 },
  studio: { mie: 3e-3, cover: 0, sharp: 0, sun: 0 },
};

export interface SkyOptions {
  kind: SkyKind;
  lat: number;
  north: number;
  sun: SunSetting;
  /** Size of the picture of the sky. */
  width?: number;
  /** Colour of the land at the horizon, linear. */
  ground?: Vec3;
  seed?: number;
  /** How far the wind has moved the clouds. One is about the width of a large cloud. */
  drift?: number;
}

/** Paints the sky as a panorama and works out the sun's light at ground level. */
export function makeSky(o: SkyOptions): Sky {
  const w = o.width ?? 512;
  const h = w / 2;
  const data = new Float32Array(w * h * 3);
  const p = presets[o.kind];
  const real = sunPosition(o.lat, o.sun);
  const position: SunPosition = { altitude: p.altitude ?? real.altitude, azimuth: real.azimuth };
  if (o.kind === 'golden' && real.altitude < 9 && real.altitude > 2) position.altitude = real.altitude;
  const dir = sunDirection(position, o.north);
  const ground = o.ground ?? [0.16, 0.15, 0.12];

  if (o.kind === 'studio') {
    for (let y = 0; y < h; y++) {
      const el = Math.cos(((y + 0.5) / h) * Math.PI);
      for (let x = 0; x < w; x++) {
        const phi = ((x + 0.5) / w - 0.5) * 2 * Math.PI;
        const s = Math.sqrt(1 - el * el);
        const d = Math.sin(phi) * s * 0.55 + el * 0.62 + Math.cos(phi) * s * 0.55;
        const key = Math.max(0, d - 0.72) / 0.28;
        const v = el < 0 ? 4.5 : 7 + 3 * el + 26 * smooth(Math.min(1, key * 1.4));
        data.set([v, v * 0.995, v * 0.985], (y * w + x) * 3);
      }
    }
    return finish(data, w, h, [0, 1, 0], [0, 0, 0], 1, position);
  }

  if (o.kind === 'night') {
    const stars = new Rng(`stars${o.seed ?? 0}`);
    for (let y = 0; y < h; y++) {
      const el = Math.cos(((y + 0.5) / h) * Math.PI);
      for (let x = 0; x < w; x++) {
        const k = el < 0 ? 0.12 : 0.35 + 0.65 * (1 - el) ** 3;
        const star = el > 0.05 && stars.chance(0.0016) ? 0.05 * stars.next() : 0;
        data.set([0.0011 * k + star, 0.0018 * k + star, 0.0042 * k + star], (y * w + x) * 3);
      }
    }
    // Moonlight, brightened a little as film-makers do.
    return finish(data, w, h, dir, [0.0032, 0.004, 0.0056], 0.8, position);
  }

  const air = atmosphere(p.mie);
  const r0 = RG + 0.2;
  const muSun = Math.sin(position.altitude * D);
  const sunT = position.altitude > -0.8 ? air.trans(r0, Math.max(0.012, muSun)) : ([0, 0, 0] as Vec3);
  const horizonFade = Math.max(0, Math.min(1, (position.altitude + 0.8) / 1.6));
  const sunE = SUN_TOP.map((e, i) => e * sunT[i]! * p.sun * horizonFade) as Vec3;

  // Clear sky on a coarse grid: height by bearing from the sun, then spread over the picture.
  const nh = 96;
  const na = 64;
  const table = new Float32Array(nh * na * 3);
  const sinSun = Math.sqrt(1 - muSun * muSun);
  for (let j = 0; j < nh; j++) {
    const el = (j / (nh - 1)) ** 2;
    const s = Math.sqrt(1 - el * el);
    for (let i = 0; i < na; i++) {
      const a = (i / (na - 1)) * Math.PI;
      const cosVS = Math.max(-1, Math.min(1, el * muSun + s * sinSun * Math.cos(a)));
      const [l] = air.march(r0, Math.max(0.004, el), muSun, cosVS, 28);
      for (let c = 0; c < 3; c++) table[(j * na + i) * 3 + c] = l[c]! * SUN_TOP[c]!;
    }
  }
  const clear = (el: number, a: number): Vec3 => {
    const y = Math.sqrt(Math.max(0, el)) * (nh - 1);
    const x = (Math.abs(a) / Math.PI) * (na - 1);
    const y0 = Math.min(nh - 2, Math.floor(y));
    const x0 = Math.min(na - 2, Math.floor(x));
    const fy = y - y0;
    const fx = x - x0;
    const at = (i: number, j: number, c: number) => table[(j * na + i) * 3 + c]!;
    return [0, 1, 2].map((c) => (at(x0, y0, c) * (1 - fx) + at(x0 + 1, y0, c) * fx) * (1 - fy) + (at(x0, y0 + 1, c) * (1 - fx) + at(x0 + 1, y0 + 1, c) * fx) * fy) as Vec3;
  };

  const field = p.cover > 0 ? new CloudField(o.seed ?? 3) : null;
  const drift = o.drift ?? 0;
  const zenith = clear(1, 0);
  const sunAz = Math.atan2(dir[0], dir[2]);
  const amb: Vec3 = [0, 1, 2].map((c) => zenith[c]! * 1.4 + (sunE[c]! * Math.max(0, muSun) * 0.05) / Math.PI) as Vec3;
  for (let y = 0; y < h; y++) {
    const th = ((y + 0.5) / h) * Math.PI;
    const el = Math.cos(th);
    const s = Math.sin(th);
    for (let x = 0; x < w; x++) {
      const phi = ((x + 0.5) / w - 0.5) * 2 * Math.PI;
      let da = phi - sunAz;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      const i = (y * w + x) * 3;
      let col: Vec3;
      if (o.kind === 'overcast') {
        // CIE overcast sky: three times brighter overhead than at the horizon.
        const l = 9 * Math.max(0.06, Math.sin(Math.max(0.03, real.altitude * D))) * ((1 + 2 * Math.max(0, el)) / 3);
        col = [l * 0.97, l, l * 1.05];
        if (field) {
          const e = Math.max(0.06, el);
          const n = field.density((Math.sin(phi) * s * 2.2) / e, (Math.cos(phi) * s * 2.2) / e, 5) - 0.48;
          const m = 1 + n * 0.5 * Math.min(1, el * 6);
          col = [col[0] * m, col[1] * m, col[2] * m];
        }
      } else {
        col = clear(Math.max(0, el), da);
        if (field && el > 0) {
          const e = el + 0.045;
          const cx = (Math.sin(phi) * s * 1.15) / e + drift;
          const cy = (Math.cos(phi) * s * 1.15) / e + drift * 0.4;
          const n = field.density(cx, cy);
          const a = smooth(Math.max(0, Math.min(1, (n - (1 - p.cover)) * p.sharp + 0.3 * p.cover))) * Math.min(1, el * 9);
          if (a > 0.003) {
            // Brighter where the layer is thin towards the sun.
            const toSun = field.density(cx + Math.sin(sunAz) * 0.14, cy + Math.cos(sunAz) * 0.14, 4);
            const lit = Math.max(0.12, Math.min(1, 1.05 - (toSun - n + 0.18) * 2.6));
            const near = Math.max(0, el * muSun + s * sinSun * Math.cos(da)) ** 12;
            for (let c = 0; c < 3; c++) {
              const sunWarm = position.altitude < 0 ? sunE[c]! * 0.02 + clear(0.03, 0)[c]! * 0.6 : sunE[c]! * (0.085 + 0.16 * near);
              const cloud = sunWarm * lit + amb[c]! * 0.75;
              col[c] = col[c]! * (1 - a) + cloud * a;
            }
          }
        }
      }
      if (el < 0) {
        // Land below the horizon, lit by the sky and fading into haze.
        const hz = clear(0.0, da);
        const haze = Math.exp(el * 26);
        const e = lumOf(amb) * 2.2 + (lumOf(sunE) * Math.max(0, muSun)) / Math.PI;
        const g: Vec3 = [ground[0] * e, ground[1] * e, ground[2] * e];
        col = [0, 1, 2].map((c) => g[c]! * (1 - haze) + Math.min(hz[c]!, lumOf(hz) * 1.4) * haze) as Vec3;
      }
      // After dusk the light of the night sky is what remains.
      const k = el < 0 ? 0.12 : 0.35 + 0.65 * (1 - el) ** 3;
      data[i] = Math.max(col[0], 0.0011 * k);
      data[i + 1] = Math.max(col[1], 0.0018 * k);
      data[i + 2] = Math.max(col[2], 0.0042 * k);
    }
  }
  return finish(data, w, h, dir, sunE, 0.27, position);
}

const lumOf = (c: readonly number[]): number => c[0]! * 0.2126 + c[1]! * 0.7152 + c[2]! * 0.0722;

function finish(data: Float32Array, w: number, h: number, dir: Vec3, sunE: Vec3, sunSize: number, position: SunPosition): Sky {
  let e = 0;
  for (let y = 0; y < h / 2; y++) {
    const th = ((y + 0.5) / h) * Math.PI;
    const k = Math.cos(th) * Math.sin(th) * (Math.PI / h) * ((2 * Math.PI) / w);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      e += (data[i]! * 0.2126 + data[i + 1]! * 0.7152 + data[i + 2]! * 0.0722) * k;
    }
  }
  return { width: w, height: h, data, sunDir: dir, sunE, sunSize, position, skyE: e };
}

export const skyFor = (s: ProjectSettings, width?: number): Sky =>
  makeSky({ kind: s.sky, lat: s.place.lat, north: s.north, sun: s.sun, width });
