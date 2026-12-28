import type { MeshBuilder } from '@/build/mesh';
import type { Sketch } from '@/drawings/prims';
import type { MaterialRef, Vec3 } from '@/model/types';

export type ItemGroup =
  | 'Seating' | 'Tables' | 'Beds' | 'Storage' | 'Kitchen' | 'Bathroom' | 'Lighting' | 'Decor' | 'Electronics' | 'Study' | 'Kids' | 'Pooja'
  | 'Leisure' | 'Outdoor' | 'Plants' | 'Vehicles' | 'Services';

export type OptionValue = number | string | boolean;

export type OptionDef =
  | { label: string; type: 'number'; min: number; max: number; step: number; value: number }
  | { label: string; type: 'choice'; choices: readonly (readonly [value: string, label: string])[]; value: string }
  | { label: string; type: 'toggle'; value: boolean };

/** Measurements and choices handed to a builder. */
export interface Shape {
  w: number;
  d: number;
  h: number;
  num(key: string): number;
  str(key: string): string;
  on(key: string): boolean;
}

export interface ItemDef {
  id: string;
  name: string;
  group: ItemGroup;
  tags?: string[];
  /** Width, depth and height, m. */
  size: Vec3;
  min?: Vec3;
  max?: Vec3;
  /** Where it goes: standing on the floor, hung on a wall, hung from the ceiling or put on something. */
  mount?: 'floor' | 'wall' | 'ceiling' | 'surface';
  /** Default height of its base above the floor, m. */
  z?: number;
  /** Default material of each part. */
  materials: Record<string, MaterialRef>;
  /** What each part is called in the interface. */
  parts?: Record<string, string>;
  options?: Record<string, OptionDef>;
  light?: { lumens: number; kelvin: number };
  /** Typical price in INR. */
  cost: number;
  /** Free space people need in front, m. */
  front?: number;
  /** Fills the height up to the ceiling when hung from it. */
  build: (b: MeshBuilder, s: Shape) => void;
  /** Plan symbol: x right, y towards the back. */
  plan: (k: Sketch, s: Shape) => void;
  /** Lies flat, so other things can stand on it. */
  flat?: boolean;
  outdoor?: boolean;
}

export const choice = (label: string, choices: readonly (readonly [string, string])[], value = choices[0]![0]): OptionDef => ({ label, type: 'choice', choices, value });
export const number = (label: string, value: number, min: number, max: number, step = 1): OptionDef => ({ label, type: 'number', value, min, max, step });
export const toggle = (label: string, value = false): OptionDef => ({ label, type: 'toggle', value });

/** Four legs under a rectangle. */
export function legs(b: MeshBuilder, w: number, d: number, h: number, style: 'round' | 'square' | 'taper' | 'metal' | 'block' | 'sled', inset = 0.05, r = 0.018): void {
  const x = w / 2 - inset;
  const z = d / 2 - inset;
  if (style === 'sled') {
    for (const s of [-1, 1]) {
      b.box(s * x, 0, 0, r * 1.6, r * 1.2, d - inset * 1.6);
      for (const q of [-1, 1]) b.box(s * x, 0, q * z, r * 1.6, h, r * 1.6);
    }
    return;
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    if (style === 'taper') b.tube([[sx * x, h, sz * z], [sx * (x + h * 0.12), 0, sz * (z + h * 0.1)]], (t) => r * (1.25 - 0.55 * t), { seg: 14 });
    else if (style === 'round') b.cylinder(sx * x, 0, sz * z, r, h, { seg: 16, bevel: 0.003 });
    else if (style === 'metal') b.cylinder(sx * x, 0, sz * z, r * 0.6, h, { seg: 12 });
    else if (style === 'block') b.box(sx * x, 0, sz * z, r * 3, h, r * 3, { r: 0.004 });
    else b.box(sx * x, 0, sz * z, r * 2, h, r * 2, { r: 0.003 });
  }
}

export type HandleStyle = 'bar' | 'knob' | 'groove' | 'none' | 'cup';

/** Pull on a cabinet front that looks towards +z. */
export function handle(b: MeshBuilder, x: number, y: number, z: number, style: HandleStyle, upright = true, length = 0.16): void {
  if (style === 'none' || style === 'groove') return;
  b.slot('handle');
  if (style === 'knob') {
    b.group((g) => g.move(x, y, z).rotX(90).lathe(0, 0, 0, [[0.006, 0], [0.006, 0.014], [0.014, 0.02], [0.014, 0.027], [0, 0.03]], { seg: 16 }));
    return;
  }
  if (style === 'cup') {
    b.group((g) => g.move(x, y, z).cushion(0, -0.012, 0.012, 0.09, 0.03, 0.024, { puff: 0.002, axis: 'z', seg: 3 }));
    return;
  }
  const l = length;
  if (upright) {
    b.box(x, y - l / 2, z + 0.026, 0.01, l, 0.01, { r: 0.002 });
    for (const s of [-1, 1]) b.box(x, y + s * (l / 2 - 0.018) - 0.005, z + 0.012, 0.008, 0.01, 0.025);
  } else {
    b.box(x, y - 0.005, z + 0.026, l, 0.01, 0.01, { r: 0.002 });
    for (const s of [-1, 1]) b.box(x + s * (l / 2 - 0.018), y - 0.004, z + 0.012, 0.01, 0.008, 0.025);
  }
}

export interface FrontOptions {
  slot?: string;
  gap?: number;
  thick?: number;
  handle?: HandleStyle;
  /** Shaker frame, slats or plain. */
  face?: 'plain' | 'shaker' | 'slat' | 'cane' | 'glass';
  /** Which side the handles of doors go: alternate by default. */
  hinge?: 'left' | 'right' | 'pair';
}

/** One door or drawer front. The face plane is at z, its middle at (x, y + h / 2). */
export function front(b: MeshBuilder, x: number, y: number, z: number, w: number, h: number, kind: 'door' | 'drawer', o: FrontOptions = {}, index = 0): void {
  const gap = o.gap ?? 0.003;
  const t = o.thick ?? 0.018;
  const fw = w - gap;
  const fh = h - gap;
  const slot = o.slot ?? 'front';
  const style = o.face ?? 'plain';
  b.slot(slot);
  if (style === 'plain') b.box(x, y + gap / 2, z - t / 2, fw, fh, t, { r: 0.0015 });
  else {
    const s = Math.min(0.055, fw * 0.2, fh * 0.28);
    b.box(x - fw / 2 + s / 2, y + gap / 2, z - t / 2, s, fh, t, { r: 0.0015 });
    b.box(x + fw / 2 - s / 2, y + gap / 2, z - t / 2, s, fh, t, { r: 0.0015 });
    b.box(x, y + gap / 2, z - t / 2, fw - 2 * s, s, t, { r: 0.0015 });
    b.box(x, y + gap / 2 + fh - s, z - t / 2, fw - 2 * s, s, t, { r: 0.0015 });
    const iw = fw - 2 * s;
    const ih = fh - 2 * s;
    if (style === 'glass') b.slot('glass').box(x, y + gap / 2 + s, z - t / 2, iw, ih, 0.005, { skip: 'xXyY' });
    else if (style === 'cane') b.slot('cane').box(x, y + gap / 2 + s, z - t * 0.55, iw, ih, 0.006);
    else if (style === 'slat') {
      const n = Math.max(2, Math.round(iw / 0.028));
      for (let i = 0; i < n; i++) b.box(x - iw / 2 + (iw * (i + 0.5)) / n, y + gap / 2 + s, z - t * 0.55, (iw / n) * 0.62, ih, t * 0.7);
      b.box(x, y + gap / 2 + s, z - t - 0.002, iw, ih, 0.004);
    } else b.box(x, y + gap / 2 + s, z - t * 0.72, iw, ih, t * 0.5);
  }
  const hs = o.handle ?? 'bar';
  if (kind === 'drawer') handle(b, x, y + h * (h > 0.3 ? 0.82 : 0.5), z, hs, false, Math.min(0.22, w * 0.4));
  else {
    const right = o.hinge === 'left' ? true : o.hinge === 'right' ? false : index % 2 === 0;
    const tall = h > 1.2;
    handle(b, x + (right ? 1 : -1) * (fw / 2 - 0.035), tall ? y + h * 0.47 : y + h * 0.5, z, hs, true, tall ? 0.28 : 0.14);
  }
}

/** Box carcass open to the front: two sides, top, bottom and back. */
export function carcass(b: MeshBuilder, x: number, y: number, z: number, w: number, h: number, d: number, t = 0.018, slot = 'body'): void {
  b.slot(slot);
  b.box(x - w / 2 + t / 2, y, z, t, h, d, { r: 0.001 });
  b.box(x + w / 2 - t / 2, y, z, t, h, d, { r: 0.001 });
  b.box(x, y, z, w - 2 * t, t, d);
  b.box(x, y + h - t, z, w - 2 * t, t, d);
  b.box(x, y + t, z - d / 2 + 0.004, w - 2 * t, h - 2 * t, 0.008);
}

/** Row of books on a shelf between two points, with a few gaps and leaning ones. */
export function books(b: MeshBuilder, x0: number, x1: number, y: number, z: number, height: number, depth: number, seed = 1): void {
  let x = x0;
  let s = seed;
  const next = () => {
    s = (s * 16807 + 11) % 2147483647;
    return s / 2147483647;
  };
  b.slot('books');
  while (x < x1 - 0.02) {
    const run = Math.min(x1 - x, 0.12 + next() * 0.3);
    const n = Math.max(2, Math.floor(run / 0.034));
    for (let i = 0; i < n; i++) {
      const w = (run / n) * 0.96;
      const h = height * (0.68 + next() * 0.24);
      const d = depth * (0.72 + next() * 0.16);
      const u = next();
      b.push();
      b.move(x + (i + 0.5) * (run / n), y, z);
      const at = (px: number, py: number, pz: number): Vec3 => [px, py, pz];
      // The picture of a book spine is picked by where the texture is read.
      const cell = Math.floor(u * 24) / 24;
      const uv: [{ x: number; y: number }, { x: number; y: number }, { x: number; y: number }, { x: number; y: number }] = [
        { x: cell, y: 0.02 }, { x: cell + 0.038, y: 0.02 }, { x: cell + 0.038, y: 0.3 }, { x: cell, y: 0.3 },
      ];
      b.quad(at(-w / 2, 0, d / 2), at(w / 2, 0, d / 2), at(w / 2, h, d / 2), at(-w / 2, h, d / 2), uv);
      b.quad(at(w / 2, 0, d / 2), at(w / 2, 0, -d / 2), at(w / 2, h, -d / 2), at(w / 2, h, d / 2), uv);
      b.quad(at(-w / 2, 0, -d / 2), at(-w / 2, 0, d / 2), at(-w / 2, h, d / 2), at(-w / 2, h, -d / 2), uv);
      b.quad(at(-w / 2, h, d / 2), at(w / 2, h, d / 2), at(w / 2, h, -d / 2), at(-w / 2, h, -d / 2), uv);
      b.pop();
    }
    x += run + (next() < 0.35 ? 0.05 + next() * 0.12 : 0.004);
  }
}

/** Upholstery buttons pressed into a plump panel that looks towards +z. */
export function tufts(b: MeshBuilder, w: number, h: number, y: number, z: number, cols: number, rows: number): void {
  for (let r = 0; r < rows; r++) {
    const shift = r % 2 ? 0.5 : 0;
    for (let c = 0; c < cols - (r % 2); c++) {
      const x = -w / 2 + (w * (c + 0.5 + shift)) / cols;
      b.ellipsoid(x, y + (h * (r + 0.5)) / rows, z, 0.012, 0.012, 0.006, 10);
    }
  }
}

/** Cloth with soft pleats hanging from a rail, seen from the front. */
export function drape(b: MeshBuilder, w: number, h: number, y: number, z: number, folds: number, amp: number): void {
  const seg = folds * 8;
  for (const back of [false, true]) {
    b.surface(seg, 4, (u, v) => {
      const a = u * folds * Math.PI * 2;
      return [(u - 0.5) * w, y + v * h, z + Math.sin(a) * amp * (1 - 0.25 * v) - (back ? 0.003 : 0)];
    }, (u, v) => ({ x: u * w * 1.6, y: v * h }), { back });
  }
}

/** One outline of a moulded shape: its width, how far it reaches to the front and the back, and how square it is. */
export interface Ring {
  y: number;
  w: number;
  f: number;
  k: number;
  /** 2 is an ellipse, higher numbers are squarer. */
  n?: number;
  x?: number;
}

/** Smooth skin through a stack of outlines, for ceramic ware, car bodies and other moulded things. */
export function skin(b: MeshBuilder, rings: readonly Ring[], opts: { seg?: number; steps?: number; inside?: boolean; smooth?: boolean } = {}): void {
  const seg = opts.seg ?? 40;
  const steps = opts.steps ?? 3;
  const last = rings.length - 1;
  const at = (v: number): Required<Ring> => {
    const t = Math.min(last - 1e-9, Math.max(0, v * last));
    const i = Math.floor(t);
    const k = t - i;
    const p = [rings[Math.max(0, i - 1)]!, rings[i]!, rings[i + 1]!, rings[Math.min(last, i + 2)]!];
    const mix = (g: (r: Ring) => number): number => {
      const [a, q, c, d] = p.map(g) as [number, number, number, number];
      if (opts.smooth === false) return q + (c - q) * k;
      const m1 = (c - a) / 2;
      const m2 = (d - q) / 2;
      const lim = (m: number) => (Math.abs(c - q) < 1e-9 ? 0 : Math.sign(c - q) * Math.min(Math.abs(m), 3 * Math.abs(c - q)) * (Math.sign(m) === Math.sign(c - q) ? 1 : 0));
      const s1 = lim(m1);
      const s2 = lim(m2);
      return q + s1 * k + (3 * (c - q) - 2 * s1 - s2) * k * k + (s1 + s2 - 2 * (c - q)) * k ** 3;
    };
    return { y: mix((r) => r.y), w: mix((r) => r.w), f: mix((r) => r.f), k: mix((r) => r.k), n: mix((r) => r.n ?? 2), x: mix((r) => r.x ?? 0) };
  };
  b.surface(seg, last * steps, (u, v) => {
    const r = at(v);
    const a = (opts.inside ? 1 - u : u) * Math.PI * 2;
    const c = Math.cos(a);
    const q = Math.sin(a);
    const x = Math.sign(c) * Math.abs(c) ** (2 / r.n) * (r.w / 2);
    const z = -Math.sign(q) * Math.abs(q) ** (2 / r.n);
    const m = (r.f - r.k) / 2;
    const h = (r.f + r.k) / 2;
    return [r.x + x, r.y, m + z * h];
  }, (u, v) => ({ x: u * 2, y: v }), { wrapU: true });
}

/** Tap with a swan neck: spout towards +z. */
export function tap(b: MeshBuilder, x: number, y: number, z: number, h: number, reach: number, slot = 'tap'): void {
  const r = 0.0105;
  const top = h - reach / 2;
  const path: Vec3[] = [[x, y, z], [x, y + top, z]];
  for (let i = 1; i <= 8; i++) { const a = Math.PI * (1 - i / 8); path.push([x, y + top + Math.sin(a) * (reach / 2), z + reach / 2 + Math.cos(a) * (reach / 2)]); }
  path.push([x, y + top - 0.03, z + reach]);
  b.slot(slot).tube(path, r, { seg: 14 });
  b.cylinder(x, y, z, 0.024, 0.008, { seg: 20 });
  b.rod([x + 0.012, y + 0.05, z], [x + 0.055, y + 0.075, z], 0.0055, 10);
}
