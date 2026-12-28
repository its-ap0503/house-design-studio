import { type MeshBuilder, arc, roundRect } from '@/build/mesh';
import type { Sketch } from '@/drawings/prims';
import type { Vec3 } from '@/model/types';
import { type ItemDef, type Shape, choice, legs, number, toggle, tufts } from './kit';

const LEGS = choice('Legs', [['taper', 'Tapered wood'], ['block', 'Low blocks'], ['metal', 'Slim metal'], ['sled', 'Metal sled'], ['plinth', 'Hidden plinth']]);

function base(b: MeshBuilder, s: Shape, w: number, d: number, h: number): void {
  const style = s.str('legs');
  b.slot('legs');
  if (style === 'plinth') b.box(0, 0, 0, w - 0.12, h, d - 0.12);
  else legs(b, w, d, h, style as 'taper', 0.09, 0.02);
}

/** Back cushions, seat cushions and arms of a straight run of seats, centred on x. */
function seats(b: MeshBuilder, w: number, d: number, y: number, seatH: number, backH: number, armW: number, armH: number, n: number, soft: number): void {
  const inner = w - 2 * armW;
  const backT = 0.2;
  b.slot('fabric');
  // Frame.
  b.box(0, y, 0, w, 0.16, d, { r: 0.03, seg: 2 });
  b.box(0, y + 0.1, -d / 2 + 0.07, w, backH - y - 0.16, 0.14, { r: 0.045, seg: 3 });
  if (armW > 0.01) for (const s of [-1, 1]) b.cushion(s * (w / 2 - armW / 2), y + 0.06, 0.005, armW, armH - y - 0.06, d - 0.01, { axis: 'x', puff: soft * 0.35, r: Math.min(0.06, armW * 0.42) });
  const sw = inner / n;
  const seatD = d - 0.14 - 0.02;
  for (let i = 0; i < n; i++) {
    const x = -inner / 2 + sw * (i + 0.5);
    b.cushion(x, y + 0.145, 0.07, sw - 0.012, seatH - y - 0.145, seatD, { puff: soft, r: 0.045 });
    b.group((g) => {
      g.move(x, seatH - 0.02, -d / 2 + 0.14 + backT / 2).rotX(-9);
      g.cushion(0, 0, 0, sw - 0.014, backH - seatH + 0.045, backT * 0.82, { axis: 'z', puff: soft * 1.25, r: 0.06 });
    });
  }
}

export function pillow(b: MeshBuilder, x: number, y: number, z: number, size: number, tilt: number, turn: number, slot = 'cushion'): void {
  b.slot(slot).group((g) => {
    g.move(x, y, z).rotY(turn).rotX(tilt).rotZ(turn * 0.35);
    g.surface(14, 14, (u, v) => pillowPoint(u, v, size, 1), (u, v) => ({ x: u * size, y: v * size }));
    g.surface(14, 14, (u, v) => pillowPoint(u, v, size, -1), (u, v) => ({ x: u * size, y: v * size }), { back: true });
  });
}

function pillowPoint(u: number, v: number, size: number, side: number): Vec3 {
  const a = u * 2 - 1;
  const c = v * 2 - 1;
  const bulge = (1 - a * a) * (1 - c * c);
  // The corners stay out while the edges pull in.
  const k = 1 - 0.07 * (1 - Math.abs(a * c)) * (Math.abs(a) ** 3 + Math.abs(c) ** 3) * 0.5;
  return [a * 0.5 * size * k, v * size * (0.985 + 0.015 * k), side * (0.012 + 0.16 * size * Math.sqrt(Math.max(0, bulge)) ** 0.8 * Math.sqrt(bulge))];
}

function sofaPlan(k: Sketch, s: Shape, arm: number, n: number): void {
  k.rect(0, 0, s.w, s.d, 0.05);
  k.with({ weight: 0.13 });
  if (arm) k.line(-s.w / 2 + arm, -s.d / 2, -s.w / 2 + arm, s.d / 2 - 0.2).line(s.w / 2 - arm, -s.d / 2, s.w / 2 - arm, s.d / 2 - 0.2);
  k.line(-s.w / 2 + arm, s.d / 2 - 0.22, s.w / 2 - arm, s.d / 2 - 0.22);
  const inner = s.w - 2 * arm;
  for (let i = 1; i < n; i++) k.line(-inner / 2 + (inner * i) / n, -s.d / 2, -inner / 2 + (inner * i) / n, s.d / 2 - 0.22);
}

function buildSofa(b: MeshBuilder, s: Shape): void {
  const n = Math.max(1, Math.round(s.num('seats')));
  const arm = s.str('arms') === 'none' ? 0 : s.str('arms') === 'wide' ? 0.24 : 0.13;
  const legH = s.str('legs') === 'plinth' ? 0.06 : 0.13;
  base(b, s, s.w, s.d, legH + 0.02);
  seats(b, s.w, s.d, legH, 0.43, s.h, arm, 0.6, n, 0.035);
  if (s.on('cushions')) {
    const edge = s.w / 2 - arm - 0.2;
    pillow(b, -edge, 0.45, 0.02 - s.d * 0.12, 0.44, -20, 14);
    pillow(b, edge, 0.45, 0.02 - s.d * 0.12, 0.44, -20, -14);
    if (n > 1) pillow(b, -edge + 0.3, 0.45, 0.08 - s.d * 0.1, 0.36, -18, -6, 'cushion2');
  }
  if (s.on('throw')) {
    b.slot('throw');
    const x = s.w / 2 - arm - 0.26;
    const path: [number, number][] = [[-s.d / 2 - 0.012, 0.35], [-s.d / 2 - 0.012, s.h + 0.006], [-s.d / 2 + 0.17, s.h + 0.012], [-s.d / 2 + 0.36, 0.52], [s.d / 2 - 0.02, 0.485], [s.d / 2 + 0.02, 0.44], [s.d / 2 + 0.022, 0.25]];
    ribbon(b, x, 0.42, path);
  }
}

/** Cloth laid along a profile of [z, y] points. */
export function ribbon(b: MeshBuilder, x: number, w: number, path: readonly (readonly [number, number])[]): void {
  const lengths = [0];
  for (let i = 1; i < path.length; i++) lengths.push(lengths[i - 1]! + Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]));
  const total = lengths[lengths.length - 1]!;
  const at = (t: number): [number, number] => {
    const l = t * total;
    let i = 1;
    while (i < path.length - 1 && lengths[i]! < l) i++;
    const k = (l - lengths[i - 1]!) / Math.max(1e-6, lengths[i]! - lengths[i - 1]!);
    return [path[i - 1]![0] + (path[i]![0] - path[i - 1]![0]) * k, path[i - 1]![1] + (path[i]![1] - path[i - 1]![1]) * k];
  };
  const fn = (u: number, v: number): Vec3 => {
    const [z, y] = at(1 - v);
    return [x + (u - 0.5) * w * (1 + 0.02 * Math.sin(v * 9)), y + 0.004 + 0.003 * Math.sin(u * 14 + v * 5), z];
  };
  b.surface(8, 36, fn, (u, v) => ({ x: u * w, y: v * total }));
  b.surface(8, 36, (u, v) => { const p = fn(u, v); return [p[0], p[1] - 0.004, p[2]]; }, (u, v) => ({ x: u * w, y: v * total }), { back: true });
}

const SOFA_PARTS = { fabric: 'Upholstery', legs: 'Legs', cushion: 'Cushions', cushion2: 'Small cushion', throw: 'Throw' };
const SOFA_MATS = { fabric: 'linen-natural', legs: 'walnut', cushion: 'linen-clay', cushion2: 'velvet-emerald', throw: 'wool-oat' };

function chairPlan(k: Sketch, s: Shape): void {
  k.rect(0, -0.02, s.w, s.d - 0.04, 0.04);
  k.with({ weight: 0.35 }).line(-s.w / 2 + 0.03, s.d / 2 - 0.03, s.w / 2 - 0.03, s.d / 2 - 0.03);
}

/** Seat pad with a gentle dip. */
function pad(b: MeshBuilder, w: number, d: number, y: number, t: number, z = 0): void {
  b.cushion(0, y, z, w, t, d, { puff: 0.012, r: t * 0.45, seg: 6 });
}

export const SEATING: ItemDef[] = [
  {
    id: 'sofa', name: 'Sofa', group: 'Seating', tags: ['living', 'couch', 'settee'],
    size: [2.1, 0.92, 0.8], min: [0.8, 0.75, 0.65], max: [3.6, 1.2, 1.0], front: 0.45, cost: 48000,
    materials: SOFA_MATS, parts: SOFA_PARTS,
    options: { seats: number('Seats', 3, 1, 5), arms: choice('Arms', [['slim', 'Slim'], ['wide', 'Wide'], ['none', 'Armless']]), legs: LEGS, cushions: toggle('Cushions', true), throw: toggle('Throw', false) },
    build: buildSofa,
    plan: (k, s) => sofaPlan(k, s, s.str('arms') === 'none' ? 0 : s.str('arms') === 'wide' ? 0.24 : 0.13, Math.round(s.num('seats'))),
  },
  {
    id: 'sofa-corner', name: 'Corner sofa', group: 'Seating', tags: ['living', 'L-shaped', 'sectional', 'chaise'],
    size: [2.8, 1.8, 0.8], min: [2.0, 1.4, 0.65], max: [4.2, 3.4, 1.0], front: 0.45, cost: 92000,
    materials: SOFA_MATS, parts: SOFA_PARTS,
    options: { side: choice('Long side', [['right', 'Right'], ['left', 'Left']]), legs: { ...LEGS, value: 'block' } as typeof LEGS, cushions: toggle('Cushions', true) },
    build: (b, s) => {
      const k = s.str('side') === 'left' ? -1 : 1;
      const d = 0.95;
      const chaise = 1.0;
      const y = 0.1;
      const zBack = -s.d / 2 + d / 2;
      b.slot('legs');
      if (s.str('legs') === 'plinth') {
        b.box(0, 0, zBack, s.w - 0.12, y, d - 0.12);
        b.box(k * (s.w / 2 - chaise / 2), 0, 0, chaise - 0.12, y, s.d - 0.12);
      } else {
        b.group((g) => legs(g.move(0, 0, zBack), s.w, d, y + 0.02, s.str('legs') as 'block', 0.1, 0.02));
        b.group((g) => legs(g.move(k * (s.w / 2 - chaise / 2), 0, 0), chaise, s.d, y + 0.02, s.str('legs') as 'block', 0.1, 0.02));
      }
      const run = s.w - chaise;
      const n = Math.max(1, Math.round(run / 0.85));
      b.group((g) => {
        g.move(-k * (chaise / 2), 0, zBack);
        const arm = 0.14;
        g.slot('fabric');
        g.box(0, y, 0, run, 0.16, d, { r: 0.03, seg: 2 });
        g.box(0, y + 0.1, -d / 2 + 0.07, run, s.h - y - 0.16, 0.14, { r: 0.045, seg: 3 });
        g.cushion(-k * (run / 2 - arm / 2), y + 0.06, 0.005, arm, 0.5, d - 0.01, { axis: 'x', puff: 0.012, r: 0.055 });
        const sw = (run - arm) / n;
        for (let i = 0; i < n; i++) {
          const x = k * (run / 2 - sw * (i + 0.5));
          g.cushion(x, y + 0.145, 0.07, sw - 0.012, 0.19, d - 0.16, { puff: 0.034, r: 0.045 });
          g.group((q) => q.move(x, 0.41, -d / 2 + 0.24).rotX(-9).cushion(0, 0, 0, sw - 0.014, s.h - 0.385, 0.165, { axis: 'z', puff: 0.045, r: 0.06 }));
        }
      });
      const cx = k * (s.w / 2 - chaise / 2);
      b.slot('fabric');
      b.box(cx, y, 0, chaise, 0.16, s.d, { r: 0.03, seg: 2 });
      b.box(cx, y + 0.1, -s.d / 2 + 0.07, chaise, s.h - y - 0.16, 0.14, { r: 0.045, seg: 3 });
      b.box(k * (s.w / 2 - 0.07), y + 0.1, -s.d / 2 + d * 0.62, 0.14, s.h - y - 0.24, d * 1.24, { r: 0.045, seg: 3 });
      b.cushion(cx - k * 0.06, y + 0.145, 0.07, chaise - 0.135, 0.19, s.d - 0.16, { puff: 0.036, r: 0.045 });
      b.group((q) => q.move(cx - k * 0.07, 0.41, -s.d / 2 + 0.24).rotX(-9).cushion(0, 0, 0, chaise - 0.16, s.h - 0.385, 0.165, { axis: 'z', puff: 0.045, r: 0.06 }));
      if (s.on('cushions')) {
        pillow(b, -k * (s.w / 2 - 0.36), 0.44, zBack - 0.06, 0.45, -20, k * 14);
        pillow(b, k * (s.w / 2 - 0.42), 0.45, zBack - 0.05, 0.45, -20, -k * 16);
        pillow(b, k * (s.w / 2 - 0.75), 0.44, zBack + 0.02, 0.36, -18, k * 6, 'cushion2');
      }
    },
    plan: (k, s) => {
      const m = s.str('side') === 'left' ? -1 : 1;
      const d = 0.95;
      const c = 1.0;
      const X = (x: number) => x * m;
      k.path([{ x: X(-s.w / 2), y: s.d / 2 }, { x: X(s.w / 2), y: s.d / 2 }, { x: X(s.w / 2), y: -s.d / 2 }, { x: X(s.w / 2 - c), y: -s.d / 2 }, { x: X(s.w / 2 - c), y: s.d / 2 - d }, { x: X(-s.w / 2), y: s.d / 2 - d }], true);
      k.with({ weight: 0.13 });
      k.line(X(-s.w / 2 + 0.14), s.d / 2 - 0.22, X(s.w / 2 - 0.14), s.d / 2 - 0.22);
      k.line(X(s.w / 2 - c), s.d / 2 - 0.22, X(s.w / 2 - c), s.d / 2 - d);
      k.line(X(-s.w / 2 + 0.14), s.d / 2, X(-s.w / 2 + 0.14), s.d / 2 - d);
    },
  },
  {
    id: 'sofa-classic', name: 'Chesterfield sofa', group: 'Seating', tags: ['living', 'tufted', 'classic'],
    size: [2.2, 0.95, 0.78], min: [1.3, 0.8, 0.7], max: [3.2, 1.15, 0.95], front: 0.45, cost: 118000,
    materials: { fabric: 'leather-cognac', legs: 'mahogany', studs: 'brass' }, parts: { fabric: 'Upholstery', legs: 'Feet', studs: 'Buttons' },
    options: { seats: number('Seats', 3, 1, 4) },
    build: (b, s) => {
      const y = 0.09;
      b.slot('legs');
      for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]] as const) b.lathe(sx * (s.w / 2 - 0.12), 0, sz * (s.d / 2 - 0.12), [[0.022, 0], [0.034, 0.02], [0.03, 0.05], [0.04, 0.1]], { seg: 16 });
      b.slot('fabric');
      b.box(0, y, 0, s.w - 0.1, 0.2, s.d - 0.1, { r: 0.02, seg: 2 });
      const armH = s.h - 0.1;
      // Rolled arms and back.
      for (const k of [-1, 1]) {
        b.box(k * (s.w / 2 - 0.13), y + 0.1, 0, 0.12, armH - y - 0.1, s.d - 0.08, { r: 0.03, seg: 2 });
        b.group((g) => g.move(k * (s.w / 2 - 0.1), armH, 0).rotX(90).cylinder(0, -(s.d - 0.06) / 2, 0, 0.095, s.d - 0.06, { seg: 28, bevel: 0.02 }));
      }
      b.box(0, y + 0.1, -s.d / 2 + 0.13, s.w - 0.2, armH - y - 0.1, 0.14, { r: 0.03, seg: 2 });
      b.group((g) => g.move(0, armH, -s.d / 2 + 0.1).rotZ(90).cylinder(0, -(s.w - 0.06) / 2, 0, 0.095, s.w - 0.06, { seg: 28, bevel: 0.02 }));
      const n = Math.round(s.num('seats'));
      const inner = s.w - 0.4;
      for (let i = 0; i < n; i++) b.cushion(-inner / 2 + (inner * (i + 0.5)) / n, y + 0.19, 0.08, inner / n - 0.01, 0.17, s.d - 0.32, { puff: 0.03, r: 0.045 });
      b.slot('fabric');
      b.group((g) => g.move(0, 0.42, -s.d / 2 + 0.21).cushion(0, 0, 0, inner, armH - 0.44, 0.07, { axis: 'z', puff: 0.02, r: 0.03 }));
      b.slot('studs');
      tufts(b, inner - 0.1, armH - 0.5, 0.45, -s.d / 2 + 0.262, Math.max(5, Math.round(inner / 0.16)), 3);
    },
    plan: (k, s) => sofaPlan(k, s, 0.2, Math.round(s.num('seats'))),
  },
  {
    id: 'sofa-wood', name: 'Wooden frame sofa', group: 'Seating', tags: ['living', 'teak', 'traditional', 'indian'],
    size: [1.85, 0.8, 0.82], min: [0.7, 0.7, 0.7], max: [2.6, 0.95, 1.0], front: 0.45, cost: 36000,
    materials: { wood: 'teak', fabric: 'linen-white', cushion: 'cotton-indigo' }, parts: { wood: 'Frame', fabric: 'Seat cushions', cushion: 'Small cushions' },
    options: { seats: number('Seats', 3, 1, 4), cushions: toggle('Cushions', true) },
    build: (b, s) => {
      const t = 0.05;
      b.slot('wood');
      for (const k of [-1, 1]) {
        const x = k * (s.w / 2 - t / 2);
        b.box(x, 0, s.d / 2 - t / 2, t, 0.6, t, { r: 0.006 });
        b.box(x, 0, -s.d / 2 + t / 2, t, s.h, t, { r: 0.006 });
        b.box(x, 0.6, 0.01, t + 0.02, 0.035, s.d, { r: 0.008 });
        for (let i = 1; i < 6; i++) b.box(x, 0.3, -s.d / 2 + (s.d * i) / 6, 0.02, 0.3, 0.02, { r: 0.003 });
        b.box(x, 0.26, 0, 0.03, 0.05, s.d - 2 * t);
      }
      b.box(0, 0.24, s.d / 2 - 0.035, s.w - 2 * t, 0.06, 0.03, { r: 0.004 });
      b.box(0, 0.24, -s.d / 2 + 0.035, s.w - 2 * t, 0.06, 0.03, { r: 0.004 });
      b.box(0, 0.28, 0, s.w - 2 * t, 0.015, s.d - 0.06);
      b.box(0, s.h - 0.05, -s.d / 2 + t / 2, s.w - 2 * t, 0.05, 0.035, { r: 0.005 });
      const slats = Math.round((s.w - 0.1) / 0.09);
      for (let i = 1; i < slats; i++) b.box(-s.w / 2 + t + ((s.w - 2 * t) * i) / slats, 0.3, -s.d / 2 + t / 2, 0.02, s.h - 0.34, 0.018, { r: 0.003 });
      const n = Math.round(s.num('seats'));
      const inner = s.w - 2 * t - 0.01;
      b.slot('fabric');
      for (let i = 0; i < n; i++) {
        const x = -inner / 2 + (inner * (i + 0.5)) / n;
        b.cushion(x, 0.295, 0.03, inner / n - 0.01, 0.13, s.d - 0.1, { puff: 0.022, r: 0.04 });
        b.group((g) => g.move(x, 0.42, -s.d / 2 + 0.13).rotX(-8).cushion(0, 0, 0, inner / n - 0.014, s.h - 0.46, 0.12, { axis: 'z', puff: 0.025, r: 0.04 }));
      }
      if (s.on('cushions') && n > 1) for (const k of [-1, 1]) pillow(b, k * (inner / 2 - 0.22), 0.44, -0.04, 0.4, -20, -k * 12);
    },
    plan: (k, s) => sofaPlan(k, s, 0.06, Math.round(s.num('seats'))),
  },
  {
    id: 'armchair', name: 'Armchair', group: 'Seating', tags: ['living', 'reading', 'accent'],
    size: [0.8, 0.82, 0.78], min: [0.6, 0.65, 0.65], max: [1.1, 1.05, 1.1], front: 0.4, cost: 24000,
    materials: { fabric: 'boucle-cream', legs: 'oak', cushion: 'velvet-rust' }, parts: { fabric: 'Upholstery', legs: 'Legs', cushion: 'Cushion' },
    options: { style: choice('Shape', [['barrel', 'Barrel'], ['square', 'Square'], ['wing', 'Wing back']]), legs: LEGS, cushions: toggle('Cushion', false) },
    build: (b, s) => {
      const style = s.str('style');
      const legH = s.str('legs') === 'plinth' ? 0.05 : 0.15;
      if (style === 'barrel') {
        b.slot('legs');
        if (s.str('legs') === 'plinth') b.cylinder(0, 0, 0, s.w / 2 - 0.08, legH);
        else legs(b, s.w * 0.82, s.d * 0.82, legH + 0.03, s.str('legs') as 'taper', 0.05, 0.017);
        b.slot('fabric');
        const rw = s.w / 2;
        const rd = s.d / 2;
        const seg = 40;
        // Curved shell: outside, inside and a rolled rim.
        const shell = (k: number, back: boolean) => b.surface(seg, 8, (u, v) => {
          const a = (-28 + 236 * u) * (Math.PI / 180);
          const rise = Math.max(0, Math.sin(a)) ** 0.8;
          const top = 0.6 + (s.h - 0.6) * rise;
          return [Math.cos(a) * rw * k, legH + (top - legH) * v, -Math.sin(a) * rd * k];
        }, (u, v) => ({ x: u * Math.PI * rw * 1.3, y: v * 0.6 }), { back });
        shell(1, false);
        shell(0.78, true);
        const rim: Vec3[] = [];
        for (let i = 0; i <= seg; i++) {
          const a = (-28 + (236 * i) / seg) * (Math.PI / 180);
          const rise = Math.max(0, Math.sin(a)) ** 0.8;
          rim.push([Math.cos(a) * rw * 0.89, 0.6 + (s.h - 0.6) * rise, -Math.sin(a) * rd * 0.89]);
        }
        b.tube(rim, rw * 0.115, { seg: 14 });
        for (const i of [0, seg]) b.tube([rim[i]!, [rim[i]![0], legH + 0.02, rim[i]![2]]], rw * 0.113, { seg: 14 });
        b.lathe(0, legH, 0.0, [[0, 0], [rw * 0.86, 0], [rw * 0.86, 0.1], [0, 0.1]], { seg: 36 });
        b.group((g) => g.move(0, 0, 0.05).cushion(0, legH + 0.08, 0, s.w * 0.76, 0.42 - legH - 0.05, s.d * 0.8, { puff: 0.03, r: 0.08 }));
      } else {
        base(b, s, s.w, s.d, legH);
        seats(b, s.w, s.d, legH - 0.01, 0.43, style === 'wing' ? Math.max(1.0, s.h) : s.h, 0.12, 0.61, 1, 0.03);
        if (style === 'wing') {
          const top = Math.max(1.0, s.h);
          b.slot('fabric');
          for (const k of [-1, 1]) b.group((g) => g.move(k * (s.w / 2 - 0.05), 0.6, -s.d / 2 + 0.2).rotY(-k * 12).cushion(0, 0, 0, 0.09, top - 0.64, 0.3, { axis: 'x', puff: 0.01, r: 0.04 }));
        }
      }
      if (s.on('cushions')) pillow(b, 0, 0.44, -0.08, 0.38, -20, 6);
    },
    plan: (k, s) => {
      if (s.str('style') === 'barrel') {
        k.path([...arc(0, 0, s.w / 2, -28, 208, 28, s.d / 2), ...arc(0, 0, s.w * 0.39, 208, -28, 28, s.d * 0.39)], true);
        k.with({ weight: 0.13 }).rect(0, -0.05, s.w * 0.72, s.d * 0.72, 0.12);
      } else sofaPlan(k, s, 0.12, 1);
    },
  },
  {
    id: 'lounge-chair', name: 'Lounge chair with footstool', group: 'Seating', tags: ['reading', 'recliner', 'mid-century'],
    size: [0.84, 1.45, 0.84], min: [0.7, 1.2, 0.75], max: [1, 1.7, 1], front: 0.3, cost: 78000,
    materials: { shell: 'walnut', fabric: 'leather-black', metal: 'aluminium' }, parts: { shell: 'Shells', fabric: 'Cushions', metal: 'Base' },
    build: (b, s) => {
      const chair = -s.d / 2 + 0.42;
      const star = (z: number, r: number, h: number, arms: number) => {
        b.slot('metal');
        for (let i = 0; i < arms; i++) {
          const a = (i / arms) * Math.PI * 2 + 0.4;
          b.tube([[0, 0.07, z], [Math.cos(a) * r, 0.018, z + Math.sin(a) * r]], (t) => 0.02 - 0.008 * t, { seg: 10 });
        }
        b.cylinder(0, 0.05, z, 0.026, h - 0.05, { seg: 18 });
      };
      star(chair, 0.33, 0.3, 5);
      star(s.d / 2 - 0.26, 0.24, 0.28, 4);
      const panel = (z: number, y: number, tilt: number, w: number, h: number, t: number) => b.group((g) => {
        g.move(0, y, z).rotX(tilt);
        const shell = (u: number, v: number, off: number): Vec3 => {
          const a = (u - 0.5) * 2;
          return [a * w * 0.5, v * h, off + 0.085 * Math.abs(a) ** 2.4 - 0.03];
        };
        g.slot('shell').surface(16, 4, (u, v) => shell(u, v, 0), (u, v) => ({ x: v * h, y: u * w }));
        g.surface(16, 4, (u, v) => shell(u, v, -0.012), (u, v) => ({ x: v * h, y: u * w }), { back: true });
        g.slot('fabric').cushion(0, 0.012, 0.045, w - 0.08, h - 0.024, t, { axis: 'z', puff: 0.022, r: 0.035 });
      });
      panel(chair + 0.27, 0.3, -76, s.w * 0.82, 0.55, 0.1);
      panel(chair - 0.24, 0.38, -18, s.w * 0.86, 0.33, 0.1);
      panel(chair - 0.36, 0.68, -10, s.w * 0.82, 0.24, 0.1);
      for (const k of [-1, 1]) {
        b.slot('fabric').group((g) => g.move(k * s.w * 0.44, 0.52, chair + 0.02).rotX(6).cushion(0, 0, 0, 0.1, 0.05, 0.36, { puff: 0.01, r: 0.022 }));
        b.slot('shell').box(k * s.w * 0.43, 0.36, chair + 0.0, 0.014, 0.17, 0.14, { r: 0.004 });
      }
      b.group((g) => g.move(0, 0.31, s.d / 2 - 0.26).slot('shell').box(0, 0, 0, 0.6, 0.014, 0.46, { r: 0.006 }).slot('fabric').cushion(0, 0.012, 0, 0.58, 0.1, 0.44, { puff: 0.022, r: 0.04 }));
    },
    plan: (k, s) => {
      k.rect(0, s.d / 2 - 0.42, s.w, 0.8, 0.12);
      k.rect(0, -s.d / 2 + 0.26, 0.6, 0.46, 0.08);
      k.with({ weight: 0.13 }).line(-s.w / 2 + 0.06, s.d / 2 - 0.2, s.w / 2 - 0.06, s.d / 2 - 0.2);
    },
  },
  {
    id: 'accent-chair', name: 'Cane easy chair', group: 'Seating', tags: ['living', 'chandigarh', 'accent', 'cane'],
    size: [0.62, 0.72, 0.76], min: [0.5, 0.6, 0.65], max: [0.8, 0.9, 0.95], front: 0.4, cost: 16500,
    materials: { wood: 'teak', cane: 'cane', fabric: 'linen-white' }, parts: { wood: 'Frame', cane: 'Cane', fabric: 'Seat pad' },
    options: { pad: toggle('Seat pad', true) },
    build: (b, s) => {
      b.slot('wood');
      for (const k of [-1, 1]) {
        const x = k * (s.w / 2 - 0.022);
        // V-shaped legs with a level arm.
        b.bar([x, 0, s.d / 2 - 0.05], [x, 0.54, 0.02], 0.04, 0.05);
        b.bar([x, 0, -s.d / 2 + 0.06], [x, 0.54, 0.0], 0.04, 0.05);
        b.box(x, 0.54, 0.0, 0.055, 0.03, s.d * 0.86, { r: 0.008 });
        b.bar([x, 0.36, s.d / 2 - 0.1], [x, 0.3, -s.d / 2 + 0.12], 0.03, 0.045);
      }
      b.box(0, 0.34, s.d / 2 - 0.11, s.w - 0.05, 0.045, 0.035, { r: 0.005 });
      b.box(0, 0.28, -s.d / 2 + 0.13, s.w - 0.05, 0.045, 0.035, { r: 0.005 });
      const seat = (slot: string, y: number, t: number) => b.slot(slot).group((g) => g.move(0, 0.34 + y, 0.01).rotX(5.5).box(0, 0, 0, s.w - 0.09, t, s.d - 0.2, { r: 0.004 }));
      seat('cane', 0.0, 0.012);
      const back = (g: MeshBuilder) => g.move(0, 0.4, -s.d / 2 + 0.13).rotX(-17);
      b.slot('wood').group((g) => {
        back(g);
        for (const k of [-1, 1]) g.box(k * (s.w / 2 - 0.06), 0, 0, 0.035, s.h - 0.42, 0.03, { r: 0.006 });
        g.box(0, s.h - 0.46, 0, s.w - 0.09, 0.05, 0.03, { r: 0.006 });
        g.box(0, 0.02, 0, s.w - 0.09, 0.04, 0.03, { r: 0.006 });
        g.slot('cane').box(0, 0.06, 0, s.w - 0.155, s.h - 0.52, 0.008);
      });
      if (s.on('pad')) b.slot('fabric').group((g) => g.move(0, 0.365, 0.015).rotX(5.5).cushion(0, 0, 0, s.w - 0.1, 0.06, s.d - 0.22, { puff: 0.014, r: 0.026 }));
    },
    plan: (k, s) => {
      k.rect(0, 0, s.w, s.d * 0.9, 0.03);
      k.with({ weight: 0.13 }).rect(0, -0.02, s.w - 0.14, s.d * 0.66, 0.03).line(-s.w / 2 + 0.06, s.d * 0.38, s.w / 2 - 0.06, s.d * 0.38);
    },
  },
  {
    id: 'dining-chair', name: 'Dining chair', group: 'Seating', tags: ['dining', 'kitchen'],
    size: [0.48, 0.54, 0.84], min: [0.4, 0.45, 0.7], max: [0.65, 0.65, 1.1], front: 0.3, cost: 7800,
    materials: { wood: 'oak', fabric: 'linen-grey', cane: 'cane', metal: 'black-metal' }, parts: { wood: 'Frame', fabric: 'Seat', cane: 'Cane back', metal: 'Metal legs' },
    options: { style: choice('Style', [['upholstered', 'Upholstered'], ['spindle', 'Spindle back'], ['cane', 'Cane back'], ['shell', 'Moulded shell'], ['wishbone', 'Curved back'], ['cross', 'Cross back']]) },
    build: (b, s) => {
      const style = s.str('style');
      const seatY = 0.44;
      if (style === 'upholstered') {
        b.slot('metal');
        legs(b, s.w - 0.02, s.d - 0.08, seatY - 0.03, 'taper', 0.05, 0.013);
        b.slot('fabric').cushion(0, seatY - 0.05, 0.02, s.w - 0.02, 0.09, s.d - 0.08, { puff: 0.014, r: 0.035 });
        b.group((g) => {
          g.move(0, seatY + 0.02, -s.d / 2 + 0.075).rotX(-8);
          const h = s.h - seatY - 0.02;
          const pt = (u: number, v: number, o: number): Vec3 => {
            const a = (u - 0.5) * 2;
            const round = 1 - 0.12 * Math.max(0, v - 0.6) * 2.5 * Math.abs(a) ** 3;
            return [a * (s.w / 2 - 0.02), v * h * round, 0.09 * a * a + o * Math.sqrt(Math.max(0, (1 - a ** 8) * (1 - (v * 2 - 1) ** 8)))];
          };
          g.surface(16, 12, (u, v) => pt(u, v, 0.026), (u, v) => ({ x: u * s.w, y: v * h }));
          g.surface(16, 12, (u, v) => pt(u, v, -0.026), (u, v) => ({ x: u * s.w, y: v * h }), { back: true });
        });
      } else if (style === 'shell') {
        b.slot('wood');
        legs(b, s.w - 0.06, s.d - 0.1, seatY - 0.03, 'taper', 0.05, 0.014);
        const prof = (v: number): [number, number] => {
          // Seat runs from the front edge back, then curls up into the backrest.
          const t = v * 1.0;
          if (t < 0.5) return [s.d / 2 - 0.02 - t * 2 * (s.d - 0.13), seatY + 0.012 - 0.028 * Math.sin(t * 2 * Math.PI)];
          const k = (t - 0.5) * 2;
          return [-s.d / 2 + 0.11 - 0.09 * k, seatY + 0.012 + (s.h - seatY) * k ** 1.15];
        };
        const pt = (u: number, v: number, o: number): Vec3 => {
          const a = (u - 0.5) * 2;
          const [z, y] = prof(v);
          const wide = (s.w / 2) * (1 - 0.1 * v - 0.16 * Math.max(0, v - 0.82) * 5 * Math.abs(a));
          const lift = 0.05 * Math.abs(a) ** 3;
          return [a * wide, y + (v < 0.5 ? lift : lift * 0.3) + (v < 0.5 ? o : 0), z + (v >= 0.5 ? lift + o : 0)];
        };
        b.slot('fabric');
        b.surface(14, 28, (u, v) => pt(u, v, 0), (u, v) => ({ x: u * s.w, y: v }));
        b.surface(14, 28, (u, v) => pt(u, v, -0.009), (u, v) => ({ x: u * s.w, y: v }), { back: true });
      } else {
        b.slot('wood');
        const lean = 0.05;
        for (const k of [-1, 1]) {
          b.tube([[k * (s.w / 2 - 0.045), 0, s.d / 2 - 0.05], [k * (s.w / 2 - 0.04), seatY - 0.01, s.d / 2 - 0.06]], (t) => 0.013 + 0.005 * t, { seg: 12 });
          b.tube([[k * (s.w / 2 - 0.045), 0, -s.d / 2 + 0.03], [k * (s.w / 2 - 0.04), seatY, -s.d / 2 + 0.075], [k * (s.w / 2 - 0.035), s.h - 0.03, -s.d / 2 + 0.075 - lean]], 0.0155, { seg: 12 });
          b.rod([k * (s.w / 2 - 0.042), 0.2, s.d / 2 - 0.055], [k * (s.w / 2 - 0.042), 0.2, -s.d / 2 + 0.05], 0.009, 10);
        }
        b.box(0, seatY - 0.045, 0, s.w - 0.08, 0.04, s.d - 0.13, { r: 0.004 });
        const zb = -s.d / 2 + 0.075;
        const at = (y: number) => zb - lean * ((y - seatY) / (s.h - 0.03 - seatY));
        const bow = (y: number, depth: number, r: number): Vec3[] => {
          const pts: Vec3[] = [];
          for (let i = 0; i <= 12; i++) {
            const a = (i / 12 - 0.5) * 2;
            pts.push([a * (s.w / 2 - 0.035), y, at(y) - depth * (1 - a * a)]);
          }
          void r;
          return pts;
        };
        if (style === 'wishbone') {
          const rim: Vec3[] = [];
          for (let i = 0; i <= 28; i++) {
            const a = ((-20 + (220 * i) / 28) * Math.PI) / 180;
            rim.push([Math.cos(a) * (s.w / 2 + 0.02), s.h - 0.06 + 0.02 * Math.sin(a), -Math.sin(a) * (s.d / 2 - 0.02) - 0.02]);
          }
          b.tube(rim, 0.015, { seg: 12 });
          const zt = -s.d / 2 - 0.0;
          b.tube([[0, seatY, zb], [0, seatY + 0.16, zt + 0.02]], 0.012, { seg: 10, flatten: 2 });
          for (const k of [-1, 1]) b.tube([[0, seatY + 0.14, zt + 0.022], [k * 0.05, seatY + 0.25, zt + 0.012], [k * 0.09, s.h - 0.06, zt + 0.0]], 0.0095, { seg: 10 });
        } else {
          b.tube(bow(s.h - 0.05, 0.03, 0), 0.02, { seg: 12, flatten: 1.6 });
          if (style === 'spindle') {
            for (let i = 1; i < 7; i++) {
              const a = (i / 7 - 0.5) * 2;
              const x = a * (s.w / 2 - 0.035);
              b.rod([x * 0.9, seatY - 0.01, zb + 0.005], [x, s.h - 0.055, at(s.h - 0.05) - 0.03 * (1 - a * a)], 0.0065, 8);
            }
          } else if (style === 'cross') {
            b.tube(bow(seatY + 0.09, 0.01, 0), 0.011, { seg: 10 });
            for (const k of [-1, 1]) b.tube([[k * (s.w / 2 - 0.05), seatY + 0.1, at(seatY + 0.1)], [0, seatY + 0.2, at(seatY + 0.2) - 0.03], [-k * (s.w / 2 - 0.05), s.h - 0.07, at(s.h - 0.07) - 0.01]], 0.009, { seg: 10 });
          } else {
            b.tube(bow(seatY + 0.12, 0.02, 0), 0.012, { seg: 10 });
            b.slot('cane');
            for (const back of [false, true]) b.surface(12, 3, (u, v) => {
              const a = (u - 0.5) * 2;
              const y = seatY + 0.12 + v * (s.h - 0.06 - seatY - 0.12);
              return [a * (s.w / 2 - 0.045), y, at(y) - (0.02 + 0.01 * v) * (1 - a * a)];
            }, (u, v) => ({ x: u * s.w, y: v * 0.24 }), { back });
          }
        }
        b.slot('fabric').cushion(0, seatY - 0.008, 0.005, s.w - 0.06, 0.035, s.d - 0.11, { puff: 0.012, r: 0.015, seg: 6 });
      }
    },
    plan: chairPlan,
  },
  {
    id: 'bar-stool', name: 'Bar stool', group: 'Seating', tags: ['kitchen', 'counter', 'island'],
    size: [0.42, 0.44, 0.92], min: [0.35, 0.35, 0.6], max: [0.55, 0.55, 1.15], front: 0.3, cost: 6400,
    materials: { metal: 'black-metal', fabric: 'leather-tan' }, parts: { metal: 'Frame', fabric: 'Seat' },
    options: { back: toggle('Backrest', true), seat: number('Seat height (cm)', 66, 55, 80) },
    build: (b, s) => {
      const y = s.num('seat') / 100;
      b.slot('metal');
      const r = 0.011;
      const foot: Vec3[] = [];
      for (const [sx, sz] of [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const) {
        b.rod([sx * (s.w / 2 - 0.01), 0, sz * (s.d / 2 - 0.02)], [sx * (s.w / 2 - 0.07), y - 0.02, sz * (s.d / 2 - 0.08)], r, 12);
        const k = 0.24 / y;
        foot.push([sx * (s.w / 2 - 0.01 - 0.06 * k), 0.24, sz * (s.d / 2 - 0.02 - 0.06 * k)]);
      }
      for (let i = 0; i < 4; i++) b.rod(foot[i]!, foot[(i + 1) % 4]!, r * 0.8, 10);
      b.slot('fabric').cushion(0, y - 0.03, 0, s.w - 0.04, 0.065, s.d - 0.06, { puff: 0.01, r: 0.028 });
      if (s.on('back')) {
        const h = Math.max(0.12, s.h - y);
        b.slot('metal');
        for (const k of [-1, 1]) b.rod([k * (s.w / 2 - 0.07), y - 0.01, -s.d / 2 + 0.07], [k * (s.w / 2 - 0.06), y + h - 0.02, -s.d / 2 + 0.02], r * 0.9, 12);
        b.slot('fabric').group((g) => g.move(0, y + h - 0.17, -s.d / 2 + 0.05).rotX(-10).cushion(0, 0, 0, s.w - 0.06, 0.16, 0.04, { axis: 'z', puff: 0.008, r: 0.018 }));
      }
    },
    plan: (k, s) => {
      k.circle(0, 0, Math.min(s.w, s.d) / 2);
      k.with({ weight: 0.13 }).circle(0, 0, Math.min(s.w, s.d) / 2 - 0.05);
    },
  },
  {
    id: 'pouf', name: 'Pouf', group: 'Seating', tags: ['ottoman', 'footstool'],
    size: [0.55, 0.55, 0.4], min: [0.3, 0.3, 0.25], max: [1.2, 1.2, 0.55], cost: 5200,
    materials: { fabric: 'velvet-mustard', trim: 'brass' }, parts: { fabric: 'Upholstery', trim: 'Base ring' },
    options: { shape: choice('Shape', [['round', 'Round'], ['square', 'Square'], ['knit', 'Soft knit']]) },
    build: (b, s) => {
      const shape = s.str('shape');
      if (shape === 'square') {
        b.slot('trim').box(0, 0, 0, s.w - 0.08, 0.05, s.d - 0.08);
        b.slot('fabric').cushion(0, 0.045, 0, s.w, s.h - 0.055, s.d, { puff: 0.02, r: 0.05 });
      } else if (shape === 'knit') {
        b.slot('fabric').ellipsoid(0, s.h * 0.5, 0, s.w / 2, s.h * 0.5, s.d / 2, 36);
      } else {
        b.group((g) => {
          g.scale(s.w / 0.55, 1, s.d / 0.55);
          g.slot('trim').cylinder(0, 0, 0, 0.255, 0.04, { seg: 40 });
          const h = s.h;
          g.slot('fabric').lathe(0, 0, 0, [[0.262, 0.04], [0.275, 0.06], [0.275, h - 0.07], [0.268, h - 0.035], [0.245, h - 0.01], [0.18, h], [0, h + 0.006]], { seg: 44, crease: 60 });
        });
      }
    },
    plan: (k, s) => {
      if (s.str('shape') === 'square') k.rect(0, 0, s.w, s.d, 0.05);
      else k.ellipse(0, 0, s.w / 2, s.d / 2);
    },
  },
  {
    id: 'bench', name: 'Bench', group: 'Seating', tags: ['entrance', 'dining', 'bedroom'],
    size: [1.2, 0.4, 0.45], min: [0.6, 0.3, 0.38], max: [2.6, 0.6, 0.55], cost: 9800,
    materials: { wood: 'oak', fabric: 'linen-natural' }, parts: { wood: 'Frame', fabric: 'Seat' },
    options: { pad: toggle('Upholstered', true) },
    build: (b, s) => {
      const t = s.on('pad') ? 0.07 : 0;
      b.slot('wood');
      b.box(0, s.h - t - 0.04, 0, s.w, 0.04, s.d, { r: 0.005 });
      legs(b, s.w - 0.04, s.d, s.h - t - 0.03, 'square', 0.05, 0.022);
      b.box(0, s.h - t - 0.1, s.d / 2 - 0.05, s.w - 0.18, 0.06, 0.022);
      b.box(0, s.h - t - 0.1, -s.d / 2 + 0.05, s.w - 0.18, 0.06, 0.022);
      if (t) b.slot('fabric').cushion(0, s.h - t - 0.002, 0, s.w - 0.01, t, s.d - 0.01, { puff: 0.012, r: 0.03 });
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.02); },
  },
  {
    id: 'swing', name: 'Indoor swing', group: 'Seating', tags: ['jhoola', 'traditional', 'indian', 'verandah'],
    size: [1.5, 0.65, 2.5], min: [0.9, 0.5, 2.0], max: [2.2, 0.8, 3.4], front: 0.6, cost: 42000,
    materials: { wood: 'sheesham', metal: 'brass', fabric: 'cotton-madder', cushion: 'cotton-marigold' }, parts: { wood: 'Seat', metal: 'Rods', fabric: 'Mattress', cushion: 'Bolsters' },
    build: (b, s) => {
      const y = 0.42;
      b.slot('wood');
      b.box(0, y - 0.05, 0, s.w, 0.05, s.d, { r: 0.008 });
      const back = 0.48;
      for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.03), y, -s.d / 2 + 0.03, 0.045, back, 0.045, { r: 0.005 });
      b.box(0, y + back - 0.05, -s.d / 2 + 0.03, s.w - 0.06, 0.055, 0.035, { r: 0.006 });
      const n = Math.round(s.w / 0.11);
      for (let i = 1; i < n; i++) b.lathe(-s.w / 2 + (s.w * i) / n, y, -s.d / 2 + 0.03, [[0.012, 0], [0.009, 0.08], [0.017, back * 0.45], [0.009, back * 0.8], [0.012, back - 0.05]], { seg: 10 });
      b.slot('metal');
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        const x = sx * (s.w / 2 - 0.05);
        const z = sz * (s.d / 2 - 0.05);
        const n2 = 5;
        for (let i = 0; i < n2; i++) {
          const y0 = y + ((s.h - y) * i) / n2;
          const y1 = y + ((s.h - y) * (i + 1)) / n2;
          b.rod([x, y0 + 0.02, z], [x, y1 - 0.02, z], 0.008, 10);
          b.ellipsoid(x, y1 - 0.01, z, 0.019, 0.024, 0.019, 12);
        }
      }
      b.slot('fabric').cushion(0, y, 0.03, s.w - 0.12, 0.07, s.d - 0.12, { puff: 0.012, r: 0.03 });
      b.slot('cushion');
      for (const k of [-1, 1]) b.group((g) => g.move(k * (s.w / 2 - 0.16), y + 0.16, 0.0).rotX(90).cylinder(0, -s.d * 0.38, 0, 0.09, s.d * 0.76, { seg: 24, bevel: 0.03 }));
    },
    plan: (k, s) => {
      k.rect(0, 0, s.w, s.d, 0.02);
      k.with({ weight: 0.35 }).line(-s.w / 2, s.d / 2 - 0.03, s.w / 2, s.d / 2 - 0.03);
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.with({ weight: 0.18 }).circle(x! * (s.w / 2 - 0.05), y! * (s.d / 2 - 0.05), 0.02);
    },
  },
  {
    id: 'diwan', name: 'Diwan with bolsters', group: 'Seating', tags: ['daybed', 'traditional', 'indian', 'guest'],
    size: [1.95, 0.85, 0.72], min: [1.5, 0.7, 0.6], max: [2.4, 1.2, 0.9], front: 0.45, cost: 31000,
    materials: { wood: 'sheesham', fabric: 'cotton-cream', cushion: 'cotton-indigo' }, parts: { wood: 'Frame', fabric: 'Mattress', cushion: 'Bolsters' },
    build: (b, s) => {
      const y = 0.32;
      b.slot('wood');
      b.box(0, y - 0.09, 0, s.w, 0.09, s.d, { r: 0.008 });
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.lathe(sx * (s.w / 2 - 0.06), 0, sz * (s.d / 2 - 0.06), [[0.022, 0], [0.034, 0.04], [0.026, 0.07], [0.042, 0.14], [0.03, 0.19], [0.045, 0.23]], { seg: 18 });
      b.slot('fabric').cushion(0, y, 0, s.w - 0.03, 0.14, s.d - 0.03, { puff: 0.014, r: 0.05, seg: 12 });
      b.slot('cushion');
      for (const k of [-1, 1]) b.group((g) => g.move(k * (s.w / 2 - 0.13), y + 0.23, 0).rotX(90).cylinder(0, -s.d * 0.42, 0, 0.1, s.d * 0.84, { seg: 26, bevel: 0.03 }));
      for (let i = 0; i < 3; i++) pillow(b, -s.w * 0.26 + i * s.w * 0.26, y + 0.13, -s.d / 2 + 0.16, 0.42, -16, i === 1 ? 0 : i ? -5 : 5);
    },
    plan: (k, s) => {
      k.rect(0, 0, s.w, s.d, 0.03);
      k.with({ weight: 0.13 }).rect(-s.w / 2 + 0.13, 0, 0.2, s.d * 0.84, 0.08).rect(s.w / 2 - 0.13, 0, 0.2, s.d * 0.84, 0.08);
    },
  },
  {
    id: 'bean-bag', name: 'Bean bag', group: 'Seating', tags: ['kids', 'casual'],
    size: [0.9, 0.95, 0.75], min: [0.6, 0.6, 0.5], max: [1.2, 1.2, 0.95], cost: 3200,
    materials: { fabric: 'cotton-indigo' }, parts: { fabric: 'Cover' },
    build: (b, s) => {
      b.slot('fabric').surface(36, 20, (u, v) => {
        const a = u * Math.PI * 2;
        const f = (v - 0.5) * Math.PI;
        const c = Math.cos(f);
        const up = (Math.sin(f) + 1) / 2;
        // Slumped sack: wide at the floor, a hollow to sit in and a peak at the back.
        const back = (1 + Math.sin(a)) / 2;
        const top = s.h * (0.56 + 0.44 * back ** 1.5);
        const wide = Math.max(0, c) ** 0.42 * (1 - 0.3 * up ** 2.2);
        const crease = 1 + 0.018 * Math.sin(a * 7 + up * 5) * c;
        return [Math.cos(a) * wide * (s.w / 2) * crease, Math.max(0, top * (up ** 0.75 - 0.015)), -Math.sin(a) * wide * (s.d / 2) * crease];
      }, (u, v) => ({ x: u * 2.6, y: v * 1.2 }), { wrapU: true });
    },
    plan: (k, s) => { k.ellipse(0, 0, s.w / 2, s.d / 2).with({ weight: 0.13 }).ellipse(0, s.d * 0.08, s.w * 0.28, s.d * 0.26); },
  },
  {
    id: 'recliner', name: 'Recliner', group: 'Seating', tags: ['theatre', 'living', 'home cinema'],
    size: [0.95, 0.98, 1.04], min: [0.8, 0.85, 0.95], max: [1.1, 1.2, 1.2], front: 0.75, cost: 46000,
    materials: { fabric: 'leather-black', cup: 'steel' }, parts: { fabric: 'Upholstery', cup: 'Cup holder' },
    options: { seats: number('Seats', 1, 1, 5) },
    build: (b, s) => {
      const n = Math.max(1, Math.round(s.num('seats')));
      const arm = 0.2;
      const sw = (s.w - arm * (n + 1)) / n;
      b.slot('fabric');
      for (let i = 0; i <= n; i++) {
        const x = -s.w / 2 + arm / 2 + i * (sw + arm);
        b.cushion(x, 0.03, 0.02, arm - 0.004, 0.56, s.d - 0.06, { axis: 'x', puff: 0.008, r: 0.05 });
        b.slot('cup').cylinder(x, 0.588, s.d / 2 - 0.2, 0.048, 0.016, { seg: 24 });
        b.slot('fabric');
      }
      for (let i = 0; i < n; i++) {
        const x = -s.w / 2 + arm + sw / 2 + i * (sw + arm);
        b.box(x, 0.05, 0, sw, 0.22, s.d - 0.14, { r: 0.02 });
        b.cushion(x, 0.25, 0.07, sw - 0.006, 0.2, s.d - 0.26, { puff: 0.035, r: 0.06 });
        b.cushion(x, 0.06, s.d / 2 - 0.07, sw - 0.006, 0.36, 0.1, { axis: 'z', puff: 0.02, r: 0.04 });
        b.group((g) => {
          g.move(x, 0.4, -s.d / 2 + 0.26).rotX(-12);
          g.cushion(0, 0, 0, sw + 0.02, 0.36, 0.2, { axis: 'z', puff: 0.04, r: 0.07 });
          g.cushion(0, 0.34, 0.015, sw + 0.02, s.h - 0.76, 0.22, { axis: 'z', puff: 0.035, r: 0.08 });
          g.box(0, -0.2, -0.11, sw + 0.02, s.h - 0.28, 0.07, { r: 0.03, seg: 2 });
        });
      }
    },
    plan: (k, s) => sofaPlan(k, s, 0.2, Math.round(s.num('seats'))),
  },
];

export { roundRect };
