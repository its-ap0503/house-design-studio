import type { MeshBuilder } from '@/build/mesh';
import type { Sketch } from '@/drawings/prims';
import type { Vec2, Vec3 } from '@/model/types';
import { type ItemDef, type Shape, choice, toggle } from './kit';

/** Outline of a car from front to back: [share of the length, share of the height]. */
interface CarShape {
  deck: readonly (readonly [number, number])[];
  /** Foot of the windscreen, its top, end of the roof and foot of the rear window. */
  cabin: readonly [number, number, number, number];
  wheels: readonly [number, number];
  wheel: number;
  sill: number;
}

const SHAPES: Record<string, CarShape> = {
  hatch: { deck: [[0, 0.42], [0.02, 0.5], [0.07, 0.57], [0.16, 0.615], [0.25, 0.645], [0.6, 0.66], [0.94, 0.68], [0.985, 0.62], [1, 0.52]], cabin: [0.22, 0.4, 0.83, 0.965], wheels: [0.2, 0.83], wheel: 0.205, sill: 0.15 },
  sedan: { deck: [[0, 0.44], [0.015, 0.53], [0.06, 0.6], [0.16, 0.645], [0.27, 0.675], [0.6, 0.69], [0.82, 0.715], [0.95, 0.72], [0.985, 0.66], [1, 0.54]], cabin: [0.25, 0.42, 0.66, 0.84], wheels: [0.185, 0.8], wheel: 0.225, sill: 0.14 },
  suv: { deck: [[0, 0.42], [0.012, 0.53], [0.05, 0.585], [0.15, 0.61], [0.25, 0.625], [0.6, 0.635], [0.955, 0.645], [0.99, 0.6], [1, 0.48]], cabin: [0.235, 0.37, 0.88, 0.975], wheels: [0.19, 0.81], wheel: 0.208, sill: 0.17 },
  sport: { deck: [[0, 0.42], [0.02, 0.5], [0.08, 0.6], [0.2, 0.68], [0.32, 0.73], [0.6, 0.76], [0.86, 0.8], [0.96, 0.79], [0.99, 0.7], [1, 0.56]], cabin: [0.3, 0.48, 0.6, 0.88], wheels: [0.18, 0.81], wheel: 0.262, sill: 0.12 },
};

function curve(pts: readonly (readonly [number, number])[], x: number): number {
  let i = 1;
  while (i < pts.length - 1 && pts[i]![0] < x) i++;
  const a = pts[i - 1]!, b = pts[i]!;
  const t = Math.min(1, Math.max(0, (x - a[0]) / (b[0] - a[0])));
  const p = pts[Math.max(0, i - 2)]!, n = pts[Math.min(pts.length - 1, i + 1)]!;
  const h = b[0] - a[0];
  const m0 = i > 1 ? ((b[1] - p[1]) / (b[0] - p[0])) * h : b[1] - a[1];
  const m1 = i < pts.length - 1 ? ((n[1] - a[1]) / (n[0] - a[0])) * h : b[1] - a[1];
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[1] + (t3 - t2) * m1;
}

function wheel(b: MeshBuilder, x: number, y: number, z: number, r: number, w: number, side: number, spokes = 5): void {
  b.group((g) => {
    g.move(x, y, z).rotZ(-90 * side);
    g.slot('tyre').lathe(0, -w / 2, 0, [[r * 0.66, 0], [r * 0.94, 0], [r, w * 0.14], [r, w * 0.86], [r * 0.94, w], [r * 0.68, w], [r * 0.66, w * 0.92]], { seg: 36, crease: 45 });
    g.slot('dark').cylinder(0, w * 0.2, 0, r * 0.66, 0.01, { seg: 28 });
    g.slot('rim').lathe(0, w * 0.44, 0, [[r * 0.68, 0], [r * 0.66, 0.012], [r * 0.6, 0.008], [r * 0.6, 0]], { seg: 36, crease: 40 });
    g.cylinder(0, w * 0.34, 0, r * 0.17, w * 0.13, { seg: 18, bevel: 0.005 });
    for (let i = 0; i < spokes; i++) g.group((q) => { q.rotY((360 * i) / spokes); q.bar([r * 0.1, w * 0.42, 0], [r * 0.62, w * 0.46, 0], r * 0.16, 0.022); });
  });
}

function car(b: MeshBuilder, s: Shape, shape: CarShape): void {
  const { w: W, d: L, h: H } = s;
  const half = (t: number) => (W / 2) * (0.8 + 0.2 * Math.max(0, 1 - Math.abs(2 * t - 1) ** 5) ** 0.42);
  const deck = (t: number) => curve(shape.deck, t) * H;
  const low = (t: number) => H * (shape.sill + 0.09 * Math.max(0, Math.abs(2 * t - 1) - 0.72) / 0.28);
  const zOf = (t: number) => L / 2 - t * L;
  // Lower body, closed at the bumpers.
  const N = 52;
  const ring = (t: number, a: number, k: number): Vec3 => {
    const hw = half(t) * k, y0 = low(t), y1 = deck(t);
    const c = Math.cos(a), q = Math.sin(a);
    const e = 0.36;
    const yc = y0 + (y1 - y0) * 0.5, hh = ((y1 - y0) / 2) * k;
    const yy = yc + Math.sign(q) * Math.abs(q) ** e * hh;
    const h01 = (yy - y0) / Math.max(0.01, y1 - y0);
    // The sides lean in above the shoulder and tuck in below it.
    const lean = 1 - 0.05 * Math.max(0, (h01 - 0.68) / 0.32) ** 2 - 0.05 * Math.max(0, (0.3 - h01) / 0.3) ** 2;
    const bow = 0.045 * (1 - Math.abs(c) ** 2) * (t < 0.03 || t > 0.97 ? 1 : 0);
    return [Math.sign(c) * Math.abs(c) ** e * hw * lean, yy + 0.016 * (q > 0 ? (1 - Math.abs(c)) : 0), zOf(t) + (t < 0.5 ? bow : -bow)];
  };
  b.slot('paint').surface(48, N, (u, v) => {
    const a = -u * Math.PI * 2;
    if (v < 0.04) return ring(0, a, v / 0.04 < 0.5 ? 0.02 + (v / 0.02) * 0.86 : 0.88 + ((v - 0.02) / 0.02) * 0.12);
    if (v > 0.96) { const q = (1 - v) / 0.04; return ring(1, a, q < 0.5 ? 0.02 + q * 2 * 0.86 : 0.88 + (q - 0.5) * 2 * 0.12); }
    return ring((v - 0.04) / 0.92, a, 1);
  }, (u, v) => ({ x: u * 4, y: v * L }), { wrapU: true });
  // Cabin.
  const [c0, c1, c2, c3] = shape.cabin;
  const roof = H;
  const rail = (t: number): number => {
    const base = deck(t) - 0.01;
    if (t <= c0 || t >= c3) return base;
    if (t < c1) { const k = (t - c0) / (c1 - c0); return base + (roof - 0.035 - base) * Math.sin((k * Math.PI) / 2) ** 1.15; }
    if (t > c2) { const k = (c3 - t) / (c3 - c2); return base + (roof - 0.035 - base) * Math.sin((k * Math.PI) / 2) ** 1.1; }
    return roof - 0.035 + 0.0 * t;
  };
  const wide = (t: number, y: number): number => { const y0 = deck(t); const k = Math.min(1, Math.max(0, (y - y0) / (roof - y0))); return half(t) * (0.925 - 0.2 * k ** 1.15); };
  const skinTop = (t0: number, t1: number, slot: string, n: number, lift = 0): void => {
    b.slot(slot).surface(18, n, (u, v) => {
      const t = t1 + (t0 - t1) * v;
      const y = rail(t);
      const x = (u * 2 - 1) * wide(t, y);
      const crown = 0.035 * (1 - (u * 2 - 1) ** 2) * Math.min(1, (y - deck(t)) / 0.25);
      return [x, y + crown + lift, zOf(t)];
    }, (u, v) => ({ x: u * 1.4, y: v * 2 }), { back: true });
  };
  skinTop(c0, c1, 'glass', 10);
  skinTop(c1, c2, s.on('panorama') ? 'glass' : 'paint', 10);
  skinTop(c2, c3, 'glass', 10);
  for (const k of [-1, 1]) {
    b.slot('glass').surface(30, 5, (u, v) => { const t = c0 + (c3 - c0) * u; const y0 = deck(t) - 0.012, y = y0 + (rail(t) - y0) * v; return [k * (wide(t, y) + 0.001), y, zOf(t)]; }, (u, v) => ({ x: u * 2, y: v }), { back: k < 0 });
    const path = (t0: number, t1: number, n: number, dy = 0): Vec3[] => Array.from({ length: n + 1 }, (_, i) => { const t = t0 + ((t1 - t0) * i) / n; const y = rail(t) + dy; return [k * (wide(t, rail(t)) - 0.004), y, zOf(t)] as Vec3; });
    b.slot('paint').tube(path(c0 + 0.004, c3 - 0.004, 34), 0.026, { seg: 8 });
    for (const [t, w] of [[(c0 + c3) / 2 - 0.02, 0.055], [c1 + (c0 + c3) / 2 * 0 + 0.0, 0]] as const) if (w) { const y0 = deck(t), y1 = rail(t); b.slot('dark').bar([k * (wide(t, y0) + 0.004), y0, zOf(t)], [k * (wide(t, y1) + 0.002), y1, zOf(t)], 0.012, w); }
    if (c3 - c2 < 0.2) { const t = c2 + 0.004, y0 = deck(t), y1 = rail(t); b.slot('paint').bar([k * (wide(t, y0) + 0.003), y0 - 0.02, zOf(t) + 0.04], [k * (wide(t, y1) + 0.001), y1, zOf(t)], 0.014, 0.12); }
    b.slot('trim').tube(Array.from({ length: 26 }, (_, i) => { const t = c0 + 0.02 + ((c3 - c0 - 0.03) * i) / 25; return [k * (wide(t, deck(t)) + 0.012), deck(t) - 0.008, zOf(t)] as Vec3; }), 0.008, { seg: 6 });
    // Doors, handles, sill and mirrors.
    const side = (t: number, y: number): number => { const y0 = low(t), y1 = deck(t); const h01 = (y - y0) / (y1 - y0); return half(t) * (1 - 0.05 * Math.max(0, (h01 - 0.68) / 0.32) ** 2 - 0.05 * Math.max(0, (0.3 - h01) / 0.3) ** 2) - 0.0015; };
    const cuts = [c0 + 0.06, (c0 + c3) / 2 - 0.02, Math.min(shape.wheels[1] - 0.09, c2 + 0.02)];
    b.slot('dark');
    for (const t of cuts) { const y0 = low(t) + 0.07, y1 = deck(t) - 0.03; const pts: Vec3[] = []; for (let i = 0; i <= 8; i++) { const y = y0 + ((y1 - y0) * i) / 8; pts.push([k * side(t, y), y, zOf(t) - 0.02 * Math.sin((i / 8) * Math.PI)]); } b.tube(pts, 0.0032, { seg: 4, caps: false }); }
    for (const t of [cuts[1]! - 0.028, cuts[2]! - 0.028]) { const y = deck(t) - 0.13; b.slot('trim').box(k * (side(t, y) + 0.012), y, zOf(t), 0.018, 0.022, 0.17, { r: 0.006 }); }
    b.slot('dark').tube(Array.from({ length: 12 }, (_, i) => { const t = shape.wheels[0] + 0.085 + ((shape.wheels[1] - shape.wheels[0] - 0.17) * i) / 11; return [k * (side(t, low(t) + 0.05) - 0.012), low(t) + 0.035, zOf(t)] as Vec3; }), 0.032, { seg: 8 });
    const mt = c0 + 0.055; b.slot('paint').ellipsoid(k * (half(mt) + 0.075), deck(mt) + 0.075, zOf(mt), 0.095, 0.062, 0.055, 16); b.slot('dark').bar([k * (half(mt) - 0.06), deck(mt) + 0.02, zOf(mt)], [k * (half(mt) + 0.03), deck(mt) + 0.06, zOf(mt)], 0.03, 0.03);
    // Wheels in dark arches.
    const r = shape.wheel * H;
    for (const t of shape.wheels) {
      const x = half(t);
      b.group((g) => { g.move(k * (x - 0.05), r + 0.01, zOf(t)).rotZ(-90 * k); g.slot('dark').lathe(0, 0, 0, [[0, 0.054], [r * 1.13, 0.054], [r * 1.14, 0.0]], { seg: 40, crease: 30 }); });
      wheel(b, k * (x - 0.095), r, zOf(t), r, 0.21, k);
    }
    // Lamps.
    const hw = half(0.03) * 0.97;
    const hy = deck(0.045) - 0.075 * (H / 1.5);
    b.slot('dark').group((g) => { g.move(k * hw * 0.74, hy - 0.05, zOf(0.018)).rotY(k * 24).rotX(-14); g.box(0, 0, 0, hw * 0.5, 0.115 * (H / 1.5), 0.07, { r: 0.02, seg: 2 }); g.slot('lamp').box(k * hw * -0.05, 0.03, 0.034, hw * 0.3, 0.04, 0.008, { r: 0.004 }); });
    const ty = deck(0.97) - 0.12 * (H / 1.5);
    b.slot('tail').group((g) => { g.move(k * hw * 0.76, ty - 0.05, zOf(0.985)).rotY(k * -20).rotX(8); g.box(0, 0, 0, hw * 0.46, 0.11 * (H / 1.5), 0.05, { r: 0.016, seg: 2 }); });
  }
  const gy = deck(0) - H * 0.12;
  b.slot('dark').box(0, gy - 0.05, L / 2 + 0.02, half(0.02) * 0.92, 0.13 * (H / 1.5), 0.05, { r: 0.016, seg: 2 }).box(0, low(0.0) + 0.02, L / 2 + 0.015, half(0.02) * 1.34, 0.1, 0.045, { r: 0.02, seg: 2 }).box(0, low(1) + 0.01, -L / 2 - 0.012, half(0.98) * 1.36, 0.11, 0.045, { r: 0.02, seg: 2 });
  b.slot('trim').box(0, gy - 0.052 + 0.065 * (H / 1.5), L / 2 + 0.047, half(0.02) * 0.86, 0.008, 0.004).ellipsoid(0, gy + 0.02, L / 2 + 0.048, 0.045, 0.045, 0.008, 14);
  b.slot('plate').box(0, low(0) + 0.085, L / 2 + 0.04, 0.5, 0.11, 0.008).box(0, deck(1) - H * 0.12, -L / 2 - 0.036, 0.5, 0.11, 0.008);
  if (s.on('rails') && shape === SHAPES.suv) for (const k of [-1, 1]) b.slot('trim').tube(Array.from({ length: 12 }, (_, i) => { const t = c1 + 0.04 + ((c2 - c1 - 0.06) * i) / 11; return [k * (wide(t, rail(t)) - 0.09), roof + (i === 0 || i === 11 ? 0 : 0.045), zOf(t)] as Vec3; }), 0.012, { seg: 7 });
}

function carPlan(k: Sketch, s: Shape): void {
  const { w: W, d: L } = s;
  const half = (t: number) => (W / 2) * (0.78 + 0.22 * Math.max(0, 1 - Math.abs(2 * t - 1) ** 5) ** 0.42);
  const side: Vec2[] = [];
  for (let i = 0; i <= 24; i++) { const t = i / 24; side.push({ x: half(t), y: -L / 2 + t * L }); }
  k.path([...side, ...[...side].reverse().map((p) => ({ x: -p.x, y: p.y }))], true);
  const [c0, c1, c2, c3] = (SHAPES[s.str('style')] ?? SHAPES.hatch!).cabin;
  const at = (t: number, q: number): Vec2 => ({ x: half(t) * q, y: -L / 2 + t * L });
  k.with({ weight: 0.15 }).path([at(c0, 0.9), at(c1, 0.74), at(c1, -0.74), at(c0, -0.9)], true).path([at(c3, 0.86), at(c2, 0.74), at(c2, -0.74), at(c3, -0.86)], true).path([at(c1, 0.74), at(c2, 0.74)]).path([at(c1, -0.74), at(c2, -0.74)]);
  for (const q of [-1, 1]) k.line(q * half(c0 + 0.05), -L / 2 + (c0 + 0.05) * L, q * (half(c0 + 0.05) + 0.14), -L / 2 + (c0 + 0.07) * L);
}

/** Wire wheel for two-wheelers. */
function spokeWheel(b: MeshBuilder, y: number, z: number, r: number, t: number, spokes: number, rim = 'rim'): void {
  b.group((g) => {
    g.move(0, y, z).rotZ(90);
    const circle = (q: number): Vec3[] => Array.from({ length: 40 }, (_, i) => [Math.cos((i / 40) * Math.PI * 2) * q, 0, Math.sin((i / 40) * Math.PI * 2) * q] as Vec3);
    g.slot('tyre').tube(circle(r - t), t, { seg: 10, closed: true });
    g.slot(rim).tube(circle(r - 2 * t), t * 0.4, { seg: 6, closed: true }).cylinder(0, -0.03, 0, Math.max(0.018, t), 0.06, { seg: 14 });
    for (let i = 0; i < spokes; i++) { const a = (i / spokes) * Math.PI * 2; g.rod([Math.cos(a + 0.3) * 0.02, i % 2 ? 0.024 : -0.024, Math.sin(a + 0.3) * 0.02], [Math.cos(a) * (r - 2 * t), 0, Math.sin(a) * (r - 2 * t)], spokes < 10 ? 0.012 : 0.0014, spokes < 10 ? 8 : 4); }
  });
}

const CAR = { paint: 'paint:#8c1f24:gloss', glass: 'appliance-black', dark: 'plastic-black', trim: 'chrome', tyre: 'rubber', rim: 'aluminium', lamp: 'bulb', tail: 'paint:#a3121a:gloss', plate: 'plastic-white', seat: 'leather-black', metal: 'gunmetal' };
const CAR_PARTS = { paint: 'Paint', glass: 'Windows', trim: 'Trim', rim: 'Wheels', seat: 'Seat', metal: 'Metal' };

export const VEHICLES: ItemDef[] = [
  {
    id: 'car', name: 'Car', group: 'Vehicles', tags: ['garage', 'driveway', 'porch', 'suv', 'sedan', 'hatchback'], outdoor: true,
    size: [1.75, 3.95, 1.52], min: [1.5, 3.2, 1.1], max: [2.1, 5.4, 2.0], front: 0.6, cost: 0, materials: CAR, parts: CAR_PARTS,
    options: { style: choice('Body', [['hatch', 'Hatchback'], ['sedan', 'Saloon'], ['suv', 'SUV'], ['sport', 'Sports car']]), panorama: toggle('Glass roof', false), rails: toggle('Roof rails', true) },
    build: (b, s) => car(b, s, SHAPES[s.str('style')] ?? SHAPES.hatch!),
    plan: carPlan,
  },
  {
    id: 'scooter', name: 'Scooter', group: 'Vehicles', tags: ['garage', 'two wheeler', 'porch'], outdoor: true,
    size: [0.7, 1.8, 1.12], min: [0.6, 1.5, 1.0], max: [0.8, 2.0, 1.25], cost: 0, materials: { ...CAR, paint: 'paint:#dfe6e4:gloss', seat: 'leather-tan' }, parts: CAR_PARTS,
    build: (b, s) => {
      const r = 0.225, zf = s.d / 2 - r, zb = -s.d / 2 + r + 0.06;
      for (const z of [zf, zb]) spokeWheel(b, r, z, r, 0.05, 6);
      b.slot('paint').surface(24, 12, (u, v) => { const a = -u * Math.PI * 2; const z = zb - 0.3 + v * 0.86; const k = Math.sin(Math.PI * Math.min(1, 0.12 + v * 0.9)) ** 0.55; return [Math.cos(a) * 0.17 * k, 0.5 + 0.03 * (1 - v) + Math.sin(a) * 0.2 * k, z]; }, (u, v) => ({ x: u, y: v }), { wrapU: true, back: true });
      b.box(0, 0.26, 0.2, 0.32, 0.06, 0.5, { r: 0.02, seg: 2 });
      b.group((g) => { g.move(0, 0.28, 0.46).rotX(-12); g.cushion(0, 0, 0, 0.4, 0.6, 0.06, { axis: 'z', puff: 0.012, r: 0.03 }); });
      b.slot('paint').group((g) => { g.move(0, r, zf).rotZ(90); g.surface(12, 14, (u, v) => { const a = 0.4 + v * 2.2; const q = (u - 0.5) * 0.15; return [Math.sin(a) * (r + 0.035 - 0.7 * q * q * 8), q, Math.cos(a) * (r + 0.035 - 0.7 * q * q * 8)]; }, (u, v) => ({ x: u, y: v })); g.surface(12, 14, (u, v) => { const a = 0.4 + v * 2.2; const q = (u - 0.5) * 0.15; return [Math.sin(a) * (r + 0.031 - 0.7 * q * q * 8), q, Math.cos(a) * (r + 0.031 - 0.7 * q * q * 8)]; }, (u, v) => ({ x: u, y: v }), { back: true }); });
      b.slot('metal').rod([0, r, zf], [0, 0.95, 0.42], 0.022, 12); b.slot('paint').cushion(0, 0.86, 0.46, 0.2, 0.16, 0.16, { puff: 0.03, r: 0.05 }); b.slot('lamp').ellipsoid(0, 0.95, 0.545, 0.05, 0.045, 0.02, 14); b.slot('dark').rod([-0.32, 1.0, 0.4], [0.32, 1.0, 0.4], 0.014, 10);
      for (const k of [-1, 1]) { b.slot('dark').rod([k * 0.24, 1.0, 0.4], [k * 0.34, 1.0, 0.38], 0.019, 10); b.slot('trim').rod([k * 0.2, 1.0, 0.41], [k * 0.27, 1.12, 0.41], 0.005, 6).ellipsoid(k * 0.28, 1.13, 0.41, 0.05, 0.035, 0.01, 12); }
      b.slot('seat').cushion(0, 0.7, zb + 0.16, 0.27, 0.09, 0.66, { puff: 0.02, r: 0.04 }); b.slot('tail').box(0, 0.58, zb - 0.32, 0.16, 0.06, 0.03, { r: 0.01 }); b.slot('metal').rod([0.1, 0.12, 0.1], [0.24, 0.0, 0.16], 0.01, 8).rod([0.14, 0.24, zb + 0.1], [0.14, 0.24, zb - 0.3], 0.04, 14);
    },
    plan: (k, s) => { k.ellipse(0, 0, 0.18, s.d / 2 - 0.1).line(-0.33, -0.42, 0.33, -0.42).rect(0, s.d * 0.18, 0.27, 0.62, 0.1); },
  },
  {
    id: 'motorbike', name: 'Motorbike', group: 'Vehicles', tags: ['garage', 'two wheeler', 'cruiser'], outdoor: true,
    size: [0.8, 2.1, 1.1], min: [0.7, 1.9, 1.0], max: [0.95, 2.4, 1.25], cost: 0, materials: { ...CAR, paint: 'paint:#1d2b28:gloss', seat: 'leather-tan', rim: 'chrome' }, parts: CAR_PARTS,
    build: (b, s) => {
      const r = 0.33, zf = s.d / 2 - r, zb = -s.d / 2 + r;
      for (const z of [zf, zb]) spokeWheel(b, r, z, r, 0.055, 28);
      b.slot('metal'); for (const k of [-1, 1]) { b.rod([k * 0.09, r, zf], [k * 0.09, 0.92, zf - 0.32], 0.02, 10).rod([k * 0.1, r, zb], [k * 0.08, 0.42, -0.05], 0.018, 9).rod([k * 0.12, r + 0.02, zb + 0.03], [k * 0.12, 0.74, zb + 0.16], 0.018, 9); b.slot('trim').rod([k * 0.17, 0.28, 0.12], [k * 0.19, 0.28, zb - 0.12], 0.035, 14); b.slot('metal'); }
      b.tube([[0, 0.9, zf - 0.34], [0, 0.55, 0.36], [0, 0.26, 0.24], [0, 0.24, -0.22], [0, 0.6, -0.32], [0, 0.72, -0.1], [0, 0.86, zf - 0.38]], 0.022, { seg: 9 });
      b.slot('trim').box(0, 0.26, 0.02, 0.24, 0.24, 0.34, { r: 0.03, seg: 2 }); for (let i = 0; i < 8; i++) b.box(0, 0.5 + i * 0.022, 0.06, 0.19 - i * 0.004, 0.012, 0.2, { r: 0.002 }); b.group((g) => g.move(-0.14, 0.38, 0.0).rotZ(90).cylinder(0, -0.28, 0, 0.09, 0.28, { seg: 26, bevel: 0.01 }));
      b.slot('paint').ellipsoid(0, 0.8, 0.16, 0.145, 0.125, 0.29, 26); b.slot('trim').cylinder(0, 0.92, 0.2, 0.035, 0.012, { seg: 18 }); b.slot('seat').cushion(0, 0.72, -0.32, 0.26, 0.1, 0.62, { puff: 0.024, r: 0.045 });
      for (const [z, a0, a1] of [[zf, 0.1, 1.7], [zb, -1.9, 0.5]] as const) b.slot('paint').group((g) => { g.move(0, r, z).rotZ(90); for (const back of [false, true]) g.surface(10, 14, (u, v) => { const a = a0 + v * (a1 - a0) + Math.PI / 2 - Math.PI / 2; const q = (u - 0.5) * 0.17; const R = r + 0.045 - 5 * q * q - (back ? 0.004 : 0); return [Math.cos(a - 0.5) * R, q, Math.sin(a - 0.5) * R]; }, (u, v) => ({ x: u, y: v }), { back: !back }); });
      b.slot('dark').tube([[-0.36, 0.98, 0.28], [-0.2, 1.05, 0.38], [0, 0.98, 0.42], [0.2, 1.05, 0.38], [0.36, 0.98, 0.28]], 0.014, { seg: 9 }); b.slot('trim').group((g) => g.move(0, 0.9, 0.5).rotX(90).lathe(0, -0.08, 0, [[0.02, 0], [0.08, 0.05], [0.09, 0.12], [0.085, 0.125]], { seg: 26, crease: 50 })); b.slot('lamp').group((g) => g.move(0, 0.9, 0.544).rotX(90).cylinder(0, 0, 0, 0.082, 0.004, { seg: 24 })); b.slot('tail').box(0, 0.7, -0.68, 0.12, 0.05, 0.04, { r: 0.01 });
      for (const k of [-1, 1]) b.slot('trim').rod([k * 0.24, 1.04, 0.35], [k * 0.28, 1.18, 0.34], 0.005, 6).ellipsoid(k * 0.29, 1.19, 0.34, 0.05, 0.05, 0.01, 14);
      b.slot('metal').rod([-0.1, 0.24, 0.0], [-0.3, 0.0, 0.05], 0.011, 8);
    },
    plan: (k, s) => { k.ellipse(0, 0, 0.16, s.d / 2 - 0.1).line(-0.38, -0.34, 0.38, -0.34).rect(0, s.d * 0.16, 0.26, 0.6, 0.1); },
  },
  {
    id: 'bicycle', name: 'Bicycle', group: 'Vehicles', tags: ['garage', 'cycle', 'balcony'], outdoor: true,
    size: [0.6, 1.75, 1.05], min: [0.45, 1.2, 0.8], max: [0.7, 1.9, 1.2], cost: 14500, materials: { ...CAR, paint: 'paint:#3f6f73:satin', seat: 'leather-tan', rim: 'chrome' }, parts: { ...CAR_PARTS, paint: 'Frame' },
    build: (b, s) => {
      const r = Math.min(0.34, s.h * 0.33), zf = s.d / 2 - r, zb = -s.d / 2 + r; const bb: Vec3 = [0, r * 0.86, -0.06], st: Vec3 = [0, s.h * 0.8, -0.22], hd: Vec3 = [0, s.h * 0.82, zf - 0.22];
      for (const z of [zf, zb]) spokeWheel(b, r, z, r, 0.017, 24);
      b.slot('paint').rod(bb, st, 0.015, 10).rod([0, s.h * 0.74, -0.205], [0, hd[1] - 0.04, hd[2]], 0.015, 10).rod(bb, [0, hd[1] - 0.12, hd[2] + 0.03], 0.017, 10).rod([0, hd[1] - 0.15, hd[2] + 0.04], [0, hd[1] + 0.02, hd[2] - 0.01], 0.02, 12); for (const k of [-1, 1]) b.rod([k * 0.02, bb[1], bb[2]], [k * 0.05, r, zb], 0.009, 8).rod([k * 0.01, st[1] - 0.08, st[2] + 0.02], [k * 0.05, r, zb], 0.008, 8).tube([[k * 0.03, hd[1] - 0.16, hd[2] + 0.045], [k * 0.045, r + 0.14, zf - 0.05], [k * 0.045, r, zf]], 0.01, { seg: 8 });
      b.slot('trim').rod([0, st[1], st[2]], [0, s.h * 0.88, -0.245], 0.012, 9).rod([0, hd[1], hd[2]], [0, s.h * 0.94, hd[2] - 0.03], 0.012, 9).tube([[-s.w / 2 + 0.02, s.h * 0.95, hd[2] - 0.16], [-0.14, s.h * 0.97, hd[2] - 0.03], [0, s.h * 0.94, hd[2] - 0.02], [0.14, s.h * 0.97, hd[2] - 0.03], [s.w / 2 - 0.02, s.h * 0.95, hd[2] - 0.16]], 0.011, { seg: 8 }); b.slot('seat').cushion(0, s.h * 0.88, -0.27, 0.16, 0.05, 0.26, { puff: 0.014, r: 0.022, seg: 6 }); for (const k of [-1, 1]) b.rod([k * (s.w / 2 - 0.02), s.h * 0.95, hd[2] - 0.16], [k * (s.w / 2 - 0.09), s.h * 0.957, hd[2] - 0.1], 0.015, 9);
      b.slot('metal').group((g) => g.move(0.045, bb[1], bb[2]).rotZ(90).lathe(0, 0, 0, [[0.085, 0], [0.09, 0.003], [0.085, 0.006], [0.07, 0.003]], { seg: 28 })); for (const k of [-1, 1]) b.rod([k * 0.06, bb[1], bb[2]], [k * 0.07, bb[1] - k * 0.16, bb[2] + 0.04], 0.008, 7).box(k * 0.11, bb[1] - k * 0.16 - 0.01, bb[2] + 0.04, 0.09, 0.018, 0.06, { r: 0.004 }); b.rod([-0.03, 0.26, zb + 0.12], [-0.17, 0, zb + 0.16], 0.007, 7);
      b.slot('basket'); const bz = hd[2] + 0.17, by = s.h * 0.7; for (let i = 0; i < 7; i++) { const x = -0.15 + i * 0.05; b.box(x, by, bz - 0.1, 0.004, 0.2, 0.004).box(x, by, bz + 0.1, 0.004, 0.2, 0.004); } for (const y of [0, 0.1, 0.2]) { b.box(0, by + y, bz - 0.1, 0.32, 0.008, 0.008).box(0, by + y, bz + 0.1, 0.32, 0.008, 0.008); for (const k of [-1, 1]) b.box(k * 0.16, by + y, bz, 0.008, 0.008, 0.2); } b.box(0, by, bz, 0.31, 0.004, 0.2);
    },
    plan: (k, s) => { k.rect(0, 0, 0.05, s.d, 0.02).line(-s.w / 2, -0.38, s.w / 2, -0.38).ellipse(0, s.d * 0.16, 0.08, 0.13); },
  },
];
for (const d of VEHICLES) if (d.id === 'bicycle') d.materials.basket = 'cane';
