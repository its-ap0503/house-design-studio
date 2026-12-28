/** Turns scene light into picture colours. */

export type Look = 'natural' | 'punchy' | 'soft' | 'mono';

/** Middle exposure for a picture: stops to add so that its typical tone lands on mid grey. */
export function autoExposure(sum: Float32Array, count: number, stride = 4): number {
  // Trimmed log average: ignores the darkest and brightest tails.
  const logs: number[] = [];
  const n = sum.length / stride;
  const step = Math.max(1, Math.floor(n / 20000));
  for (let i = 0; i < n; i += step) {
    const o = i * stride;
    const l = (sum[o]! * 0.2126 + sum[o + 1]! * 0.7152 + sum[o + 2]! * 0.0722) / count;
    logs.push(Math.log2(Math.max(l, 1e-6)));
  }
  logs.sort((a, b) => a - b);
  const lo = Math.floor(logs.length * 0.12);
  const hi = Math.max(lo + 1, Math.floor(logs.length * 0.9));
  let s = 0;
  for (let i = lo; i < hi; i++) s += logs[i]!;
  const mean = s / (hi - lo);
  const bright = logs[Math.min(logs.length - 1, Math.floor(logs.length * 0.97))]!;
  // Aim a little above mid grey, but never push the highlights more than about four and a half stops over it.
  return Math.min(Math.log2(0.27) - mean, Math.log2(0.27) + 4.6 - bright);
}

/* AgX by Troy Sobotka, with Benjamin Wrensch's polynomial fit of the curve. */
const curve = (x: number): number => {
  const x2 = x * x;
  const x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
};

/** Slope, contrast and colour laid over the film curve. */
export interface Tone {
  slope: number;
  power: number;
  sat: number;
}

export const LOOKS: Record<Look, Tone> = {
  natural: { slope: 1, power: 1.12, sat: 1.12 },
  punchy: { slope: 1, power: 1.32, sat: 1.35 },
  soft: { slope: 1.02, power: 0.98, sat: 1 },
  mono: { slope: 1, power: 1.2, sat: 0 },
};

/** How a picture is developed when nobody chose: crisp and sunny outside, calm inside. `stops` are added to the measured exposure. */
export const autoLook = (inside: boolean): { look: Look; stops: number } => (inside ? { look: 'natural', stops: 0.2 } : { look: 'punchy', stops: 0.6 });

/** How a finished picture is developed. All of it can be changed afterwards, because the picture's light is kept. */
export interface Grade {
  /** `auto` is crisp outside and calm inside. */
  look: Look | 'auto';
  /** Stops brighter or darker than the measured exposure. */
  brightness: number;
  /** Factors: 1 leaves the look as it is. */
  contrast: number;
  colour: number;
  /** Colder below 0, warmer above, -1 to 1. */
  warmth: number;
  /** Glow around very bright things, 0 to 1. */
  glow: number;
  /** Darker corners, 0 to 1. */
  corners: number;
}

export const DEFAULT_GRADE: Grade = { look: 'auto', brightness: 0, contrast: 1, colour: 1, warmth: 0, glow: 0.2, corners: 0.25 };

/** What to develop a picture with. `exposure` was measured from its light, `base` holds the design's own settings. */
export function developed(g: Grade, exposure: number, inside: boolean, base?: { look?: Look | 'auto'; exposure: number }): DevelopOptions {
  const auto = autoLook(inside);
  const look = g.look !== 'auto' ? g.look : base?.look && base.look !== 'auto' ? base.look : auto.look;
  const k = LOOKS[look];
  return { exposure: exposure + auto.stops + (base?.exposure ?? 0) + g.brightness, look: { slope: k.slope, power: k.power * g.contrast, sat: k.sat * g.colour }, bloom: g.glow, vignette: g.corners, warmth: g.warmth };
}

/** One linear colour to display values, 0 to 1. */
export function toneMap(r: number, g: number, b: number, look: Look | Tone = 'natural'): [number, number, number] {
  let x = 0.842479062253094 * r + 0.0784335999999992 * g + 0.0792237451477643 * b;
  let y = 0.0423282422610123 * r + 0.878468636469772 * g + 0.0791661274605434 * b;
  let z = 0.0423756549057051 * r + 0.0784336 * g + 0.879142973793104 * b;
  const lo = -12.47393;
  const span = 4.026069 - lo;
  const enc = (v: number) => curve(Math.min(1, Math.max(0, (Math.log2(Math.max(v, 1e-10)) - lo) / span)));
  x = enc(x);
  y = enc(y);
  z = enc(z);
  const k = typeof look === 'string' ? LOOKS[look] : look;
  x = Math.max(0, x * k.slope) ** k.power;
  y = Math.max(0, y * k.slope) ** k.power;
  z = Math.max(0, z * k.slope) ** k.power;
  const l = 0.2126 * x + 0.7152 * y + 0.0722 * z;
  x = l + (x - l) * k.sat;
  y = l + (y - l) * k.sat;
  z = l + (z - l) * k.sat;
  const c = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  // The result is already display encoded for a 2.2 screen.
  return [
    c(1.19687900512017 * x - 0.0980208811401368 * y - 0.0990297440797205 * z),
    c(-0.0528968517574562 * x + 1.15190312990417 * y - 0.0989611768448433 * z),
    c(-0.0529716355144438 * x - 0.0980434501171241 * y + 1.15107367264116 * z),
  ];
}

export interface DevelopOptions {
  exposure: number;
  look?: Look | Tone;
  /** Glow around very bright things, 0 to 1. */
  bloom?: number;
  vignette?: number;
  /** White balance: colder below 0, warmer above, -1 to 1. */
  warmth?: number;
}

/** Stops that full warmth adds to red and takes from blue. */
export const WARM = { red: 0.35, blue: -0.45 };

/** Light of a picture, three numbers a pixel. Large pictures are kept in half the room. */
export type Light = Float32Array | Float16Array;

/** Develops averaged linear light (3 floats a pixel) into RGBA bytes. */
export function develop(rgb: Light, width: number, height: number, o: DevelopOptions): Uint8ClampedArray<ArrayBuffer> {
  const k = 2 ** o.exposure;
  let src: Light = rgb;
  if (o.bloom) src = addBloom(rgb, width, height, k, o.bloom);
  const out = new Uint8ClampedArray(width * height * 4);
  const vig = o.vignette ?? 0;
  const red = 2 ** ((o.warmth ?? 0) * WARM.red);
  const blue = 2 ** ((o.warmth ?? 0) * WARM.blue);
  let seed = 1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 3;
      let m = k;
      if (vig) {
        const dx = (x / width - 0.5) * 2;
        const dy = (y / height - 0.5) * 2;
        m *= 1 - vig * 0.35 * Math.min(1, ((dx * dx + dy * dy) / 2) ** 1.4);
      }
      const c = toneMap(src[i]! * m * red, src[i + 1]! * m, src[i + 2]! * m * blue, o.look);
      // A trace of dither hides banding in smooth walls and skies.
      seed = (seed * 16807) % 2147483647;
      const d = (seed / 2147483647 - 0.5) * 1.0;
      const p = (y * width + x) * 4;
      out[p] = c[0] * 255 + d;
      out[p + 1] = c[1] * 255 + d;
      out[p + 2] = c[2] * 255 + d;
      out[p + 3] = 255;
    }
  }
  return out;
}

/** Soft halo around highlights, made at a quarter of the size. */
function addBloom(rgb: Light, w: number, h: number, k: number, amount: number): Float32Array {
  const q = 4;
  const bw = Math.max(1, Math.ceil(w / q));
  const bh = Math.max(1, Math.ceil(h / q));
  let small = new Float32Array(bw * bh * 3);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 3;
      const l = Math.max(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!) * k;
      if (l < 2.2) continue;
      const f = Math.min(1, (l - 2.2) / l) * Math.min(1, 30 / l) / (q * q);
      const o = (Math.floor(y / q) * bw + Math.floor(x / q)) * 3;
      small[o]! += rgb[i]! * f;
      small[o + 1]! += rgb[i + 1]! * f;
      small[o + 2]! += rgb[i + 2]! * f;
    }
  }
  const r = Math.max(2, Math.round(Math.max(bw, bh) * 0.018));
  for (let pass = 0; pass < 3; pass++) {
    small = boxBlur(small, bw, bh, r, true);
    small = boxBlur(small, bw, bh, r, false);
  }
  const out = Float32Array.from(rgb);
  for (let y = 0; y < h; y++) {
    const fy = Math.max(0, (y + 0.5) / q - 0.5);
    const y0 = Math.min(bh - 1, Math.floor(fy));
    const y1 = Math.min(bh - 1, y0 + 1);
    for (let x = 0; x < w; x++) {
      const fx = Math.max(0, (x + 0.5) / q - 0.5);
      const x0 = Math.min(bw - 1, Math.floor(fx));
      const x1 = Math.min(bw - 1, x0 + 1);
      const ax = fx - x0;
      const ay = fy - y0;
      for (let c = 0; c < 3; c++) {
        const v =
          (small[(y0 * bw + x0) * 3 + c]! * (1 - ax) + small[(y0 * bw + x1) * 3 + c]! * ax) * (1 - ay) +
          (small[(y1 * bw + x0) * 3 + c]! * (1 - ax) + small[(y1 * bw + x1) * 3 + c]! * ax) * ay;
        out[(y * w + x) * 3 + c]! += v * amount * 0.6;
      }
    }
  }
  return out;
}

function boxBlur(src: Float32Array, w: number, h: number, r: number, across: boolean): Float32Array<ArrayBuffer> {
  const out = new Float32Array(src.length);
  const n = across ? w : h;
  const m = across ? h : w;
  const step = across ? 3 : w * 3;
  const line = across ? w * 3 : 3;
  const k = 1 / (2 * r + 1);
  for (let j = 0; j < m; j++) {
    for (let c = 0; c < 3; c++) {
      const base = j * line + c;
      let s = 0;
      for (let i = -r; i <= r; i++) s += i >= 0 && i < n ? src[base + i * step]! : 0;
      for (let i = 0; i < n; i++) {
        out[base + i * step] = s * k;
        const a = i + r + 1;
        const b = i - r;
        s += (a < n ? src[base + a * step]! : 0) - (b >= 0 ? src[base + b * step]! : 0);
      }
    }
  }
  return out;
}
