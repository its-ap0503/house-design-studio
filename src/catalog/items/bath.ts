import { type MeshBuilder, arc, roundRect } from '@/build/mesh';
import type { Vec3 } from '@/model/types';
import { type ItemDef, type Ring, choice, front, legs, number, skin, tap, toggle } from './kit';

const CERAMIC = 'ceramic';
const CHROME = 'chrome';

/** Towel folded over a rail: rail along x at height y. */
function towel(b: MeshBuilder, x: number, y: number, z: number, w: number, l: number, slot = 'towel'): void {
  b.slot(slot);
  const fn = (u: number, v: number, o: number): Vec3 => {
    const t = v * (l * 1.75);
    const r = 0.016 + o;
    const fl = l * 0.95;
    const wave = 0.004 * Math.sin(u * 9 + 1) * Math.min(1, Math.abs(t - fl) * 4);
    if (t < fl) return [x + (u - 0.5) * w, y - (fl - t), z + r + wave];
    const over = t - fl;
    const a = over / r;
    if (a < Math.PI) return [x + (u - 0.5) * w, y + Math.sin(a) * r, z + Math.cos(a) * r];
    return [x + (u - 0.5) * w, y - (over - Math.PI * r), z - r];
  };
  b.surface(10, 40, (u, v) => fn(u, v, 0.006), (u, v) => ({ x: u * w, y: v * l * 1.75 }));
}

function bowl(b: MeshBuilder, x: number, y: number, z: number, w: number, d: number, h: number, n: number): void {
  const out: Ring[] = [{ y: 0, w: w * 0.55, f: d * 0.28, k: d * 0.28, n }, { y: h * 0.12, w: w * 0.72, f: d * 0.36, k: d * 0.36, n }, { y: h * 0.6, w: w * 0.95, f: d * 0.475, k: d * 0.475, n }, { y: h, w, f: d / 2, k: d / 2, n }];
  const t = 0.012;
  const inn: Ring[] = [{ y: h, w: w - t, f: d / 2 - t / 2, k: d / 2 - t / 2, n }, { y: h * 0.62, w: w * 0.93 - t * 2, f: d * 0.465 - t, k: d * 0.465 - t, n }, { y: h * 0.25, w: w * 0.62, f: d * 0.31, k: d * 0.31, n }, { y: h * 0.18, w: 0.03, f: 0.015, k: 0.015, n: 2 }];
  b.slot('ceramic').group((g) => { g.move(x, y, z); skin(g, out, { steps: 4 }); skin(g, inn, { steps: 4 }); });
  b.slot('tap').cylinder(x, y + h * 0.17, z, 0.022, 0.006, { seg: 18 });
}

export const BATH: ItemDef[] = [
  {
    id: 'wc', name: 'Toilet', group: 'Bathroom', tags: ['bathroom', 'wc', 'commode', 'toilet'],
    size: [0.38, 0.66, 0.8], min: [0.34, 0.5, 0.4], max: [0.45, 0.78, 1.0], front: 0.6, cost: 14500,
    materials: { ceramic: CERAMIC, seat: 'plastic-white', tap: CHROME }, parts: { ceramic: 'Ceramic', seat: 'Seat', tap: 'Flush plate' },
    options: { style: choice('Type', [['close', 'With cistern'], ['wall', 'Wall hung'], ['one', 'One piece'], ['indian', 'Squat pan']]) },
    build: (b, s) => {
      const st = s.str('style');
      const w = s.w;
      if (st === 'indian') {
        b.slot('ceramic').group((g) => {
          skin(g, [{ y: 0, w: w * 1.25, f: 0.3, k: 0.3, n: 6 }, { y: 0.015, w: w * 1.25, f: 0.3, k: 0.3, n: 6 }, { y: 0.024, w: w * 1.2, f: 0.29, k: 0.29, n: 6 }], { steps: 2 });
          g.face(roundRect(w * 1.2, 0.58, 0.05).map((p) => p), [arc(0, 0, 0.1, 0, 360, 32, 0.22).slice(0, -1)], (p) => [p.x, 0.024, -p.y], [0, 1, 0]);
          skin(g, [{ y: 0.024, w: 0.2, f: 0.22, k: 0.22 }, { y: -0.06, w: 0.16, f: 0.18, k: 0.2 }, { y: -0.1, w: 0.05, f: 0.02, k: 0.16 }], { steps: 3 });
        });
        return;
      }
      const hung = st === 'wall';
      const back = -s.d / 2;
      const len = hung ? Math.min(s.d, 0.54) : s.d - (st === 'one' ? 0.02 : 0.0);
      const f = back + len;
      const seatY = 0.4;
      b.slot('ceramic');
      const n = 2.5;
      const kb = -(back + (hung ? 0 : 0.17));
      if (hung) skin(b, [{ y: 0.12, w: w * 0.4, f: f - 0.26, k: kb, n }, { y: 0.16, w: w * 0.68, f: f - 0.16, k: kb, n }, { y: 0.28, w: w * 0.92, f: f - 0.05, k: kb, n }, { y: 0.375, w, f, k: kb, n }, { y: seatY, w, f, k: kb, n }], { steps: 4 });
      else skin(b, [{ y: 0, w: w * 0.62, f: f - 0.16, k: -back - 0.03, n: 3 }, { y: 0.1, w: w * 0.62, f: f - 0.17, k: -back - 0.03, n: 3 }, { y: 0.24, w: w * 0.78, f: f - 0.08, k: -back - 0.02, n: 2.8 }, { y: 0.36, w, f, k: -back, n: 2.5 }, { y: seatY, w, f, k: -back, n: 2.5 }], { steps: 4 });
      const seatBack = -(back + (hung ? 0.03 : 0.2));
      b.slot('seat');
      skin(b, [{ y: seatY, w: w - 0.004, f: f - 0.002, k: seatBack, n: 2.3 }, { y: seatY + 0.035, w: w - 0.004, f: f - 0.002, k: seatBack, n: 2.3 }, { y: seatY + 0.05, w: w - 0.03, f: f - 0.02, k: seatBack - 0.01, n: 2.3 }, { y: seatY + 0.052, w: 0.02, f: 0.05, k: -0.03, n: 2 }], { steps: 3 });
      if (hung) { b.slot('tap').box(0, 0.98, back + 0.006, 0.24, 0.16, 0.012, { r: 0.004 }).box(-0.05, 1.0, back + 0.014, 0.1, 0.12, 0.006, { r: 0.002 }); return; }
      b.slot('ceramic');
      const top = s.h;
      if (st === 'one') skin(b, [{ y: seatY - 0.03, w: w * 0.94, f: back + 0.22, k: -back, n: 5 }, { y: seatY + 0.1, w: w * 0.94, f: back + 0.17, k: -back, n: 5 }, { y: top - 0.16, w: w * 0.94, f: back + 0.17, k: -back, n: 5 }, { y: top - 0.14, w: w * 0.9, f: back + 0.16, k: -back - 0.005, n: 5 }, { y: top - 0.138, w: 0.02, f: back + 0.09, k: -back - 0.08, n: 2 }], { steps: 3 });
      else {
        b.box(0, seatY, back + 0.09, w * 0.96, top - seatY - 0.045, 0.17, { r: 0.022, seg: 3 });
        b.box(0, top - 0.045, back + 0.092, w, 0.038, 0.186, { r: 0.012, seg: 3 });
      }
      b.slot('tap').cylinder(0, st === 'one' ? top - 0.14 : top - 0.008, back + 0.09, 0.024, 0.008, { seg: 24, bevel: 0.002 });
    },
    plan: (k, s) => {
      if (s.str('style') === 'indian') { k.rect(0, 0, s.w * 1.2, 0.58, 0.05).ellipse(0, 0, 0.1, 0.22); return; }
      const hung = s.str('style') === 'wall';
      if (!hung) k.rect(0, s.d / 2 - 0.09, s.w, 0.18, 0.02);
      const len = hung ? Math.min(s.d, 0.54) : s.d;
      const back = s.d / 2 - (hung ? 0 : 0.18);
      const f = s.d / 2 - len;
      const pts = arc(0, f + s.w / 2, s.w / 2, 180, 360, 20);
      k.path([{ x: -s.w / 2, y: back }, ...pts, { x: s.w / 2, y: back }], hung);
      k.with({ weight: 0.13 }).ellipse(0, (f + back) / 2 - 0.03, s.w * 0.32, (back - f) * 0.36);
    },
  },
  {
    id: 'vanity', name: 'Vanity with basin', group: 'Bathroom', tags: ['bathroom', 'washbasin', 'sink', 'counter'],
    size: [1.0, 0.5, 0.85], min: [0.5, 0.4, 0.75], max: [2.6, 0.62, 0.95], front: 0.7, cost: 42000,
    materials: { ceramic: CERAMIC, counter: 'marble-carrara', front: 'oak', body: 'oak', tap: CHROME, handle: 'brass', towel: 'cotton-white', legs: 'black-metal', bottle: 'glass-amber' }, parts: { ceramic: 'Basin', counter: 'Counter', front: 'Fronts', body: 'Cabinet', tap: 'Tap', handle: 'Pulls', towel: 'Towels' },
    options: { bowl: choice('Basin', [['round', 'Round bowl'], ['oval', 'Oval bowl'], ['square', 'Square bowl'], ['stone', 'Stone slab bowl']]), basins: number('Basins', 1, 1, 2), base: choice('Cabinet', [['float', 'Wall hung'], ['floor', 'To the floor'], ['open', 'Open shelf']]), styled: toggle('Soap and towels', true) },
    build: (b, s) => {
      const bh = 0.13;
      const top = s.h - (s.str('bowl') === 'stone' ? 0 : bh * 0.8);
      const base = s.str('base');
      const y0 = base === 'float' ? Math.max(0.3, top - 0.46) : base === 'floor' ? 0.08 : top - 0.18;
      b.slot('counter').box(0, top - 0.03, 0, s.w, 0.03, s.d, { r: 0.003 });
      if (base === 'open') {
        b.slot('legs');
        legs(b, s.w, s.d, top - 0.03, 'square', 0.02, 0.012);
        b.slot('body').box(0, 0.24, 0, s.w - 0.04, 0.022, s.d - 0.02, { r: 0.002 });
      } else {
        if (base === 'floor') b.slot('legs').box(0, 0, -0.03, s.w - 0.02, 0.08, s.d - 0.08);
        b.slot('body').box(0, y0, -0.012, s.w - 0.004, top - 0.03 - y0, s.d - 0.03);
        const n = Math.max(1, Math.round(s.w / 0.55));
        const w = (s.w - 0.004) / n;
        for (let i = 0; i < n; i++) {
          const x = -s.w / 2 + 0.002 + w * (i + 0.5);
          if (base === 'float') front(b, x, y0, s.d / 2 - 0.004, w, top - 0.03 - y0, 'drawer', { handle: 'bar' });
          else front(b, x, y0, s.d / 2 - 0.004, w, top - 0.03 - y0, 'door', { handle: 'bar' }, i);
        }
      }
      const nb = Math.min(s.num('basins'), Math.max(1, Math.floor(s.w / 0.7)));
      for (let i = 0; i < nb; i++) {
        const x = -s.w / 2 + (s.w * (i + 0.5)) / nb;
        const st = s.str('bowl');
        if (st === 'round') bowl(b, x, top, 0.02, 0.4, 0.4, bh, 2);
        else if (st === 'oval') bowl(b, x, top, 0.02, 0.52, 0.36, bh, 2.2);
        else if (st === 'square') bowl(b, x, top, 0.02, 0.44, 0.36, bh, 7);
        else b.slot('counter').box(x, top, 0.02, 0.5, 0.012, 0.36, { r: 0.002 });
        tap(b, x, top, -s.d / 2 + 0.05, 0.27, 0.13);
      }
      if (s.on('styled')) {
        const x = nb === 1 ? s.w * 0.36 : 0;
        b.slot('bottle').cylinder(x, top, -0.06, 0.03, 0.12, { seg: 20, bevel: 0.004 });
        b.slot('tap').cylinder(x, top + 0.12, -0.06, 0.008, 0.03, { seg: 10 }).box(x, top + 0.15, -0.045, 0.012, 0.008, 0.045);
        if (base === 'open') for (let i = 0; i < 3; i++) b.slot('towel').cushion(-s.w * 0.2, 0.262 + i * 0.06, 0, 0.34, 0.06, 0.24, { puff: 0.004, r: 0.025 });
      }
    },
    plan: (k, s) => {
      k.rect(0, 0, s.w, s.d);
      const nb = Math.min(s.num('basins'), Math.max(1, Math.floor(s.w / 0.7)));
      for (let i = 0; i < nb; i++) {
        const x = -s.w / 2 + (s.w * (i + 0.5)) / nb;
        k.with({ weight: 0.18 });
        if (s.str('bowl') === 'square') k.rect(x, -0.02, 0.44, 0.34, 0.03); else k.ellipse(x, -0.02, s.str('bowl') === 'oval' ? 0.25 : 0.2, 0.18);
        k.circle(x, -0.02, 0.02).line(x, s.d / 2 - 0.05, x, s.d / 2 - 0.16);
      }
    },
  },
  {
    id: 'basin', name: 'Washbasin', group: 'Bathroom', tags: ['bathroom', 'dining', 'wash', 'pedestal'],
    size: [0.55, 0.45, 0.85], min: [0.35, 0.3, 0.75], max: [0.75, 0.55, 0.95], front: 0.6, cost: 8500,
    materials: { ceramic: CERAMIC, tap: CHROME }, parts: { ceramic: 'Ceramic', tap: 'Tap and trap' },
    options: { style: choice('Style', [['pedestal', 'Pedestal'], ['wall', 'Wall hung']]) },
    build: (b, s) => {
      const y = s.h - 0.17;
      const n = 3.2;
      const k = s.d / 2;
      b.slot('ceramic');
      skin(b, [{ y, w: s.w * 0.5, f: k * 0.5, k, n }, { y: y + 0.07, w: s.w * 0.86, f: k * 0.86, k, n }, { y: y + 0.15, w: s.w, f: k, k, n }, { y: s.h, w: s.w, f: k, k, n }, { y: s.h + 0.004, w: s.w - 0.02, f: k - 0.01, k: k - 0.006, n }, { y: s.h, w: s.w - 0.05, f: k - 0.028, k: k - 0.1, n: 2.6 }, { y: s.h - 0.06, w: s.w - 0.1, f: k - 0.05, k: k - 0.13, n: 2.4 }, { y: s.h - 0.12, w: s.w * 0.4, f: k * 0.4, k: k * 0.2, n: 2 }, { y: s.h - 0.125, w: 0.03, f: 0.02, k: 0.01, n: 2 }], { steps: 3 });
      if (s.str('style') === 'pedestal') skin(b, [{ y: 0, w: 0.24, f: 0.06, k: k - 0.03, n: 2.6 }, { y: 0.03, w: 0.23, f: 0.055, k: k - 0.035, n: 2.6 }, { y: 0.2, w: 0.17, f: 0.03, k: k - 0.05, n: 2.4 }, { y: y - 0.1, w: 0.17, f: 0.03, k: k - 0.05, n: 2.4 }, { y: y + 0.03, w: 0.24, f: 0.08, k: k - 0.03, n: 2.6 }], { steps: 4 });
      else { b.slot('tap').cylinder(0, y - 0.18, 0, 0.016, 0.2, { seg: 14 }).cylinder(0, y - 0.24, 0, 0.032, 0.07, { seg: 18, bevel: 0.006 }); b.rod([0, y - 0.13, 0], [0, y - 0.13, -k], 0.016, 14); }
      tap(b, 0, s.h, -k + 0.06, 0.2, 0.12);
    },
    plan: (k, s) => { k.path([{ x: -s.w / 2, y: s.d / 2 }, { x: s.w / 2, y: s.d / 2 }, ...arc(0, 0.02, s.w / 2, 0, -180, 24, s.d / 2)], true); k.with({ weight: 0.15 }).ellipse(0, -0.02, s.w * 0.36, s.d * 0.3).circle(0, -0.02, 0.018); },
  },
  {
    id: 'bathtub', name: 'Bathtub', group: 'Bathroom', tags: ['bathroom', 'bath', 'soaking', 'luxury'],
    size: [1.7, 0.8, 0.58], min: [1.3, 0.65, 0.45], max: [2.0, 1.0, 0.7], front: 0.6, cost: 98000,
    materials: { ceramic: CERAMIC, tap: 'brass', counter: 'marble-carrara', water: 'glass-blue' }, parts: { ceramic: 'Tub', tap: 'Tap', counter: 'Surround' },
    options: { style: choice('Style', [['free', 'Freestanding oval'], ['slipper', 'High back'], ['alcove', 'Built in']]) },
    build: (b, s) => {
      const st = s.str('style');
      if (st === 'alcove') {
        b.slot('counter');
        const hw = s.w / 2 - 0.1, hd = s.d / 2 - 0.1;
        b.extrude([{ x: -s.w / 2, y: 0 }, { x: s.w / 2, y: 0 }, { x: s.w / 2, y: s.h - 0.03 }, { x: -s.w / 2, y: s.h - 0.03 }], [], s.d / 2 - 0.015, 0.03);
        for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.015), 0, -0.015, 0.03, s.h - 0.03, s.d - 0.03);
        const hole = roundRect(hw * 2, hd * 2, 0.16, 8);
        b.plate(roundRect(s.w, s.d, 0.004), [[...hole].reverse()], s.h - 0.03, 0.03);
        b.slot('ceramic');
        skin(b, [{ y: s.h - 0.002, w: hw * 2 + 0.01, f: hd + 0.005, k: hd + 0.005, n: 4.6 }, { y: s.h * 0.6, w: hw * 2 - 0.08, f: hd - 0.04, k: hd - 0.04, n: 4.4 }, { y: 0.16, w: hw * 2 - 0.3, f: hd - 0.09, k: hd - 0.09, n: 4 }, { y: 0.12, w: hw * 2 - 0.5, f: hd - 0.16, k: hd - 0.16, n: 3.4 }, { y: 0.118, w: 0.05, f: 0.02, k: 0.02, n: 2 }], { steps: 4 });
        tap(b, -s.w / 2 + 0.05, s.h, 0, 0.2, 0.001);
        return;
      }
      const lift = (x: number) => (st === 'slipper' ? 0.17 * Math.max(0, x) ** 2 : 0);
      const wall = (rings: Ring[]) => skin(b, rings, { steps: 4, seg: 56 });
      b.slot('ceramic').group((g) => {
        const w = s.w, d = s.d / 2, h = s.h;
        const outer: Ring[] = [{ y: 0, w: w * 0.7, f: d * 0.68, k: d * 0.68, n: 2.4 }, { y: 0.03, w: w * 0.74, f: d * 0.74, k: d * 0.74, n: 2.4 }, { y: h * 0.5, w: w * 0.88, f: d * 0.88, k: d * 0.88, n: 2.4 }, { y: h * 0.97, w, f: d, k: d, n: 2.4 }, { y: h, w: w - 0.01, f: d - 0.005, k: d - 0.005, n: 2.4 }, { y: h, w: w - 0.05, f: d - 0.025, k: d - 0.025, n: 2.4 }, { y: h * 0.6, w: w * 0.86, f: d * 0.85, k: d * 0.85, n: 2.4 }, { y: 0.14, w: w * 0.68, f: d * 0.64, k: d * 0.64, n: 2.4 }, { y: 0.1, w: w * 0.5, f: d * 0.4, k: d * 0.4, n: 2.2 }, { y: 0.1, w: 0.04, f: 0.02, k: 0.02, n: 2 }];
        if (st === 'slipper') outer.forEach((r, i) => { if (i > 1 && i < 8) r.x = 0.0; });
        void lift;
        g.group(() => wall(outer));
      });
      b.slot('tap').cylinder(-s.w / 2 + 0.12, 0, -s.d / 2 - 0.05, 0.018, 0.86, { seg: 16 });
      b.tube([[-s.w / 2 + 0.12, 0.84, -s.d / 2 - 0.05], [-s.w / 2 + 0.12, 0.9, -s.d / 2 - 0.02], [-s.w / 2 + 0.12, 0.88, -s.d / 2 + 0.16], [-s.w / 2 + 0.12, 0.83, -s.d / 2 + 0.18]], 0.014, { seg: 14 });
      b.rod([-s.w / 2 + 0.08, 0.78, -s.d / 2 - 0.05], [-s.w / 2 + 0.02, 0.8, -s.d / 2 - 0.05], 0.007, 10);
    },
    plan: (k, s) => {
      if (s.str('style') === 'alcove') k.rect(0, 0, s.w, s.d).with({ weight: 0.15 }).rect(0, 0, s.w - 0.2, s.d - 0.2, 0.16);
      else k.ellipse(0, 0, s.w / 2, s.d / 2).with({ weight: 0.15 }).ellipse(0, 0, s.w / 2 - 0.06, s.d / 2 - 0.06);
      k.circle(-s.w * 0.3, 0, 0.025);
    },
  },
  {
    id: 'shower', name: 'Shower enclosure', group: 'Bathroom', tags: ['bathroom', 'shower', 'glass', 'cubicle'],
    size: [1.2, 0.9, 2.1], min: [0.75, 0.75, 1.8], max: [2.4, 1.6, 2.4], front: 0.6, cost: 38000,
    materials: { tray: 'tile-antiskid', glass: 'glass', trim: CHROME, tap: CHROME }, parts: { tray: 'Floor', glass: 'Glass', trim: 'Frame', tap: 'Shower' },
    options: { style: choice('Glass', [['corner', 'Front and one side'], ['walk', 'Walk-in screen'], ['front', 'Front only'], ['none', 'Open']]), side: choice('Glass side', [['left', 'Left'], ['right', 'Right']]), rain: toggle('Ceiling rain shower', false) },
    build: (b, s) => {
      b.slot('tray').box(0, 0, 0, s.w, 0.03, s.d, { r: 0.004 });
      b.slot('trim').box(0, 0.03, 0, 0.6 > s.w * 0.5 ? s.w * 0.5 : 0.6, 0.003, 0.05);
      const st = s.str('style');
      const k = s.str('side') === 'right' ? 1 : -1;
      const gz = s.d / 2 - 0.02;
      const pane = (x: number, z: number, w: number, along: boolean) => {
        b.slot('glass').box(x, 0.034, z, along ? w : 0.008, s.h - 0.05, along ? 0.008 : w);
        b.slot('trim').box(x, 0.028, z, along ? w : 0.018, 0.014, along ? 0.018 : w).box(x, s.h - 0.02, z, along ? w : 0.018, 0.014, along ? 0.018 : w);
      };
      if (st === 'corner' || st === 'front') {
        pane(-s.w / 4, gz, s.w / 2 - 0.01, true);
        pane(s.w / 4, gz, s.w / 2 - 0.01, true);
        b.slot('trim').rod([0.05, 0.9, gz + 0.03], [0.05, 1.2, gz + 0.03], 0.008, 12).rod([0.05, 0.94, gz], [0.05, 0.94, gz + 0.03], 0.006, 8).rod([0.05, 1.16, gz], [0.05, 1.16, gz + 0.03], 0.006, 8);
      }
      if (st === 'corner') pane(k * (s.w / 2 - 0.02), 0, s.d - 0.06, false);
      if (st === 'walk') pane(k * s.w * 0.16, gz, s.w * 0.66, true);
      const sx = -k * s.w * 0.24;
      const back = -s.d / 2;
      b.slot('tap');
      if (s.on('rain')) { b.box(0, s.h + 0.1, 0, 0.32, 0.012, 0.32, { r: 0.004 }).cylinder(0, s.h + 0.11, 0, 0.012, 0.18, { seg: 12 }); }
      else { b.tube([[sx, 2.02, back], [sx, 2.05, back + 0.05], [sx, 2.05, back + 0.32], [sx, 2.0, back + 0.35]], 0.011, { seg: 12 }); b.cylinder(sx, 1.985, back + 0.35, 0.11, 0.014, { seg: 32, bevel: 0.003 }); }
      b.box(sx, 1.05, back + 0.012, 0.09, 0.16, 0.02, { r: 0.004 });
      b.rod([sx, 1.14, back + 0.02], [sx, 1.14, back + 0.06], 0.02, 16).rod([sx, 1.14, back + 0.055], [sx + 0.05, 1.16, back + 0.06], 0.006, 8);
      b.rod([sx + 0.22, 0.95, back + 0.04], [sx + 0.22, 1.7, back + 0.04], 0.009, 12);
      b.tube([[sx + 0.22, 1.6, back + 0.05], [sx + 0.22, 1.66, back + 0.12], [sx + 0.22, 1.64, back + 0.16]], 0.011, { seg: 10 });
      b.tube([[sx + 0.02, 1.05, back + 0.03], [sx + 0.1, 0.75, back + 0.06], [sx + 0.2, 0.85, back + 0.07], [sx + 0.22, 1.6, back + 0.06]], 0.006, { seg: 8 });
    },
    plan: (k, s) => {
      k.with({ weight: 0.13 }).rect(0, 0, s.w, s.d).line(-s.w / 2, -s.d / 2, s.w / 2, s.d / 2).line(-s.w / 2, s.d / 2, s.w / 2, -s.d / 2);
      const st = s.str('style');
      const q = s.str('side') === 'right' ? 1 : -1;
      k.with({ weight: 0.35 });
      if (st === 'corner' || st === 'front') k.line(-s.w / 2, -s.d / 2 + 0.02, s.w / 2, -s.d / 2 + 0.02);
      if (st === 'corner') k.line(q * (s.w / 2 - 0.02), -s.d / 2, q * (s.w / 2 - 0.02), s.d / 2);
      if (st === 'walk') k.line(q * s.w * 0.16 - s.w * 0.33, -s.d / 2 + 0.02, q * s.w * 0.16 + s.w * 0.33, -s.d / 2 + 0.02);
      k.circle(-q * s.w * 0.24, s.d / 2 - 0.3, 0.1);
    },
  },
  {
    id: 'bath-mirror', name: 'Mirror', group: 'Bathroom', tags: ['bathroom', 'bedroom', 'entrance', 'wall mirror', 'lit'], mount: 'wall', z: 1.1,
    size: [0.8, 0.03, 0.9], min: [0.25, 0.02, 0.25], max: [3.0, 0.16, 2.4], cost: 7800,
    materials: { mirror: 'mirror', trim: 'black-metal', glow: 'bulb' }, parts: { mirror: 'Mirror', trim: 'Frame', glow: 'Light' },
    options: { shape: choice('Shape', [['round', 'Round'], ['rect', 'Rectangular'], ['arch', 'Arched'], ['pill', 'Pill'], ['pebble', 'Pebble']]), lit: toggle('Lit from behind', false) },
    build: (b, s) => {
      const st = s.str('shape');
      const shape = (k: number) => {
        const w = s.w / 2 - k, h = s.h / 2 - k;
        const c = s.h / 2;
        if (st === 'round') return arc(0, c, w, 0, 360, 64, h).slice(0, -1);
        if (st === 'arch') return [{ x: -w, y: k }, { x: w, y: k }, ...arc(0, s.h - Math.min(s.w, s.h) / 2, w, 0, 180, 28, Math.min(s.w, s.h) / 2 - k)];
        if (st === 'pill') return roundRect(w * 2, h * 2, Math.min(w, h) - 0.001, 16).map((p) => ({ x: p.x, y: p.y + c }));
        if (st === 'pebble') return Array.from({ length: 64 }, (_, i) => { const a = (i / 64) * Math.PI * 2; const r = (1 + 0.09 * Math.sin(2 * a + 0.5) + 0.05 * Math.sin(3 * a + 1.2)) / 1.12; return { x: Math.cos(a) * r * w, y: c + Math.sin(a) * r * h }; });
        return roundRect(w * 2, h * 2, 0.012).map((p) => ({ x: p.x, y: p.y + c }));
      };
      if (s.on('lit')) b.slot('glow').extrude(shape(0.03), [], -s.d / 2 + 0.004, 0.008);
      b.slot('trim').extrude(shape(0), [shape(0.008)], 0.004, s.d - 0.008);
      b.slot('mirror').extrude(shape(0.0075), [], 0.0, s.d - 0.012);
    },
    plan: (k, s) => { k.with({ weight: 0.4 }).line(-s.w / 2, 0, s.w / 2, 0); },
  },
  {
    id: 'towel-rail', name: 'Towel rail', group: 'Bathroom', tags: ['bathroom', 'towel'], mount: 'wall', z: 1.1,
    size: [0.6, 0.1, 0.5], min: [0.3, 0.07, 0.05], max: [1.0, 0.2, 1.4], cost: 2400,
    materials: { rail: CHROME, towel: 'cotton-white', towel2: 'linen-sage' }, parts: { rail: 'Rail', towel: 'Towel', towel2: 'Second towel' },
    options: { ladder: toggle('Ladder, heated', false) },
    build: (b, s) => {
      b.slot('rail');
      const n = s.on('ladder') ? Math.max(4, Math.round(s.h / 0.12)) : 1;
      const z = 0.01;
      if (n > 1) for (const k of [-1, 1]) b.rod([k * (s.w / 2 - 0.01), 0, z], [k * (s.w / 2 - 0.01), s.h, z], 0.011, 12);
      for (let i = 0; i < n; i++) { const y = n === 1 ? s.h : (s.h * (i + 0.5)) / n; b.rod([-s.w / 2, y, z], [s.w / 2, y, z], 0.009, 12); }
      for (const k of [-1, 1]) { b.rod([k * (s.w / 2 - 0.02), s.h - (n > 1 ? 0.1 : 0), z], [k * (s.w / 2 - 0.02), s.h - (n > 1 ? 0.1 : 0), -s.d / 2], 0.008, 10); b.group((g) => g.move(k * (s.w / 2 - 0.02), s.h - (n > 1 ? 0.1 : 0), -s.d / 2).rotX(90).cylinder(0, 0, 0, 0.022, 0.006, { seg: 18 })); }
      const y = n === 1 ? s.h : (s.h * (n - 0.5)) / n;
      towel(b, -s.w * 0.16, y, z, s.w * 0.5, Math.min(0.5, s.h + 0.1));
      towel(b, s.w * 0.27, y, z, s.w * 0.24, 0.3, 'towel2');
    },
    plan: (k, s) => { k.line(-s.w / 2, 0, s.w / 2, 0); },
  },
  {
    id: 'geyser', name: 'Water heater', group: 'Bathroom', tags: ['bathroom', 'geyser', 'boiler', 'hot water'], mount: 'wall', z: 1.95,
    size: [0.38, 0.38, 0.45], min: [0.25, 0.25, 0.3], max: [0.55, 0.55, 1.0], cost: 9800,
    materials: { body: 'plastic-white', trim: 'chrome', panel: 'plastic-black' }, parts: { body: 'Body', trim: 'Pipes', panel: 'Panel' },
    build: (b, s) => {
      const r = Math.min(s.w, s.d) / 2;
      b.slot('body').lathe(0, 0.03, 0, [[0, 0], [r * 0.7, 0], [r * 0.95, 0.025], [r, 0.06], [r, s.h - 0.09], [r * 0.95, s.h - 0.055], [r * 0.7, s.h - 0.03], [0, s.h - 0.03]], { seg: 40, crease: 60 });
      b.slot('trim');
      for (const k of [-0.05, 0.05]) b.cylinder(k, -0.06, 0, 0.009, 0.1, { seg: 10 });
      b.slot('panel').cylinder(0, 0.015, 0.05, 0.02, 0.02, { seg: 14 });
    },
    plan: (k, s) => { k.with({ dash: [1.2, 0.8] }).circle(0, 0, Math.min(s.w, s.d) / 2); },
  },
  {
    id: 'washing-machine', name: 'Washing machine', group: 'Bathroom', tags: ['laundry', 'utility', 'washer', 'dryer', 'appliance'],
    size: [0.6, 0.6, 0.85], min: [0.5, 0.45, 0.8], max: [0.7, 0.75, 1.1], front: 0.7, cost: 34000,
    materials: { body: 'plastic-white', trim: 'chrome', glass: 'appliance-black', panel: 'appliance-black' }, parts: { body: 'Body', trim: 'Door ring', glass: 'Door' },
    options: { style: choice('Type', [['front', 'Front loading'], ['top', 'Top loading'], ['stack', 'With dryer on top']]) },
    build: (b, s) => {
      const st = s.str('style');
      const unit = (y: number, h: number) => {
        b.slot('body').box(0, y + 0.012, -0.01, s.w, h - 0.012, s.d - 0.02, { r: 0.012, seg: 3 });
        if (st === 'top') { b.slot('glass').box(0, y + h - 0.001, 0.04, s.w - 0.08, 0.012, s.d * 0.66, { r: 0.004 }); b.slot('panel').box(0, y + h - 0.001, -s.d / 2 + 0.07, s.w - 0.04, 0.035, 0.1, { r: 0.004 }); return; }
        b.slot('panel').box(0.06, y + h - 0.12, s.d / 2 - 0.02, s.w - 0.2, 0.08, 0.006, { r: 0.002 });
        b.slot('body').box(-s.w / 2 + 0.1, y + h - 0.13, s.d / 2 - 0.019, 0.15, 0.1, 0.006, { r: 0.002 });
        b.slot('trim').group((g) => g.move(s.w * 0.3, y + h - 0.08, s.d / 2 - 0.016).rotX(90).cylinder(0, 0, 0, 0.026, 0.02, { seg: 24, bevel: 0.003 }));
        b.group((g) => {
          g.move(0, y + (h - 0.12) * 0.52, s.d / 2 - 0.022).rotX(90);
          g.slot('trim').lathe(0, 0, 0, [[0.215, 0], [0.215, 0.018], [0.2, 0.032], [0.165, 0.03], [0.16, 0.016]], { seg: 48, crease: 50 });
          g.slot('glass').lathe(0, 0, 0, [[0.165, 0.02], [0.13, 0.034], [0.07, 0.042], [0, 0.044]], { seg: 40, crease: 60 });
        });
      };
      if (st === 'stack') { unit(0, s.h); unit(s.h, s.h); } else unit(0, s.h);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.02).with({ weight: 0.15 }).circle(0, 0, s.w * 0.36); },
  },
  {
    id: 'jacuzzi', name: 'Hot tub', group: 'Bathroom', tags: ['bathroom', 'terrace', 'spa', 'jacuzzi', 'luxury'], outdoor: true,
    size: [2.1, 2.1, 0.88], min: [1.5, 1.5, 0.6], max: [2.8, 2.8, 1.0], front: 0.6, cost: 420000,
    materials: { body: 'cladding-cedar', shell: 'plastic-white', water: 'water', tap: CHROME }, parts: { body: 'Sides', shell: 'Shell', tap: 'Jets' },
    build: (b, s) => {
      b.slot('body').box(0, 0, 0, s.w - 0.05, s.h - 0.06, s.d - 0.05, { r: 0.08, seg: 4, upright: true, skip: 'Y' });
      b.slot('shell');
      const w = s.w, d = s.d / 2, h = s.h;
      skin(b, [{ y: h - 0.07, w, f: d, k: d, n: 9 }, { y: h - 0.02, w, f: d, k: d, n: 9 }, { y: h, w: w - 0.05, f: d - 0.025, k: d - 0.025, n: 9 }, { y: h, w: w - 0.32, f: d - 0.16, k: d - 0.16, n: 6 }, { y: h - 0.06, w: w - 0.42, f: d - 0.21, k: d - 0.21, n: 5.5 }, { y: h - 0.42, w: w - 0.56, f: d - 0.28, k: d - 0.28, n: 5 }, { y: h - 0.44, w: w - 1.1, f: d - 0.55, k: d - 0.55, n: 4 }, { y: 0.12, w: w - 1.2, f: d - 0.6, k: d - 0.6, n: 4 }, { y: 0.12, w: 0.05, f: 0.02, k: 0.02, n: 2 }], { steps: 2, seg: 72 });
      b.slot('water').face(roundRect(w - 0.43, s.d - 0.43, 0.24, 8), [], (p) => [p.x, h - 0.12, -p.y], [0, 1, 0]);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.12).with({ weight: 0.15 }).rect(0, 0, s.w - 0.4, s.d - 0.4, 0.22).circle(0, 0, 0.3); },
  },
  {
    id: 'laundry-basket', name: 'Laundry basket', group: 'Bathroom', tags: ['bathroom', 'utility', 'basket'],
    size: [0.42, 0.42, 0.55], min: [0.25, 0.25, 0.3], max: [0.6, 0.6, 0.7], cost: 1800,
    materials: { body: 'jute', cloth: 'cotton-white', handle: 'leather-tan' }, parts: { body: 'Basket', cloth: 'Laundry', handle: 'Handles' },
    build: (b, s) => {
      const r = Math.min(s.w, s.d) / 2;
      b.slot('body').lathe(0, 0, 0, [[0, 0], [r * 0.82, 0], [r * 0.95, s.h * 0.3], [r, s.h * 0.7], [r * 0.94, s.h], [r * 0.9, s.h], [r * 0.95, s.h * 0.7], [r * 0.9, s.h * 0.3], [0, 0.02]], { seg: 40, crease: 60 });
      b.slot('cloth').group((g) => g.move(0, s.h - 0.07, 0).cushion(0, 0, 0, r * 1.5, 0.13, r * 1.5, { puff: 0.04, r: 0.06 }));
      b.slot('handle');
      for (const k of [-1, 1]) b.tube([[k * r * 0.96, s.h - 0.02, -0.06], [k * (r + 0.02), s.h + 0.05, -0.03], [k * (r + 0.02), s.h + 0.05, 0.03], [k * r * 0.96, s.h - 0.02, 0.06]], 0.008, { seg: 8 });
    },
    plan: (k, s) => { k.circle(0, 0, Math.min(s.w, s.d) / 2); },
  },
];
