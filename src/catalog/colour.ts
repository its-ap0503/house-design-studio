export type Rgb = [number, number, number];

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = Number.parseInt(full.slice(0, 6), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export const rgbToHex = (c: Rgb): string =>
  `#${c.map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('')}`;

export const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const toSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** Lightness and two colour axes in which equal distances look equally different. */
export function oklab(hex: string): Rgb {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** Light reflectance value, 0 to 100: how much light a surface gives back. */
export function reflectance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLinear) as Rgb;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) * 100;
}

export function rgbToHsl([r, g, b]: Rgb): Rgb {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 1e-6) return [0, 0, l];
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb([h, s, l]: Rgb): Rgb {
  const k = (n: number) => (n + (((h % 360) + 360) % 360) / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

export const mixHex = (a: string, b: string, t: number): string => {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return rgbToHex([0, 1, 2].map((i) => x[i]! + (y[i]! - x[i]!) * t) as Rgb);
};

export const shade = (hex: string, amount: number): string =>
  amount >= 0 ? mixHex(hex, '#ffffff', amount) : mixHex(hex, '#000000', -amount);

/** Warm to cool white of a lamp at a colour temperature, as linear RGB with the brightest channel at 1. */
export function kelvinToRgb(kelvin: number): Rgb {
  const t = Math.min(12000, Math.max(1500, kelvin)) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * (t - 60) ** -0.1332047592;
    g = 288.1221695283 * (t - 60) ** -0.0755148492;
    b = 255;
  }
  return [r, g, b].map((c) => toLinear(Math.min(255, Math.max(0, c)) / 255)) as Rgb;
}

/** Colour partners for a wall colour, in the sense a decorator would use them. */
export function harmonies(hex: string): Record<'complement' | 'neighbour1' | 'neighbour2' | 'triad1' | 'triad2' | 'tint' | 'shade' | 'neutral', string> {
  const [h, s, l] = rgbToHsl(hexToRgb(hex));
  const make = (dh: number, ds = 1, dl = 0) => rgbToHex(hslToRgb([h + dh, Math.min(1, s * ds), Math.min(0.95, Math.max(0.06, l + dl))]));
  return {
    complement: make(180, 0.8),
    neighbour1: make(28),
    neighbour2: make(-28),
    triad1: make(120, 0.75),
    triad2: make(240, 0.75),
    tint: make(0, 0.55, (0.93 - l) * 0.75),
    shade: make(0, 1.1, -l * 0.5),
    neutral: make(0, 0.12, (0.86 - l) * 0.8),
  };
}
