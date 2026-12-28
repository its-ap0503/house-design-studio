import type { MeshBuilder } from '@/build/mesh';
import type { Sketch } from '@/drawings/prims';
import type { Vec3 } from '@/model/types';
import { type ItemDef, type Shape, choice, front, toggle, tufts } from './kit';
import { pillow } from './seating';

/** Mattress, duvet, sheets and pillows on a base whose top is at y. */
export function bedding(b: MeshBuilder, w: number, d: number, y: number, headZ: number, opts: { throw?: boolean; cushions?: boolean; duvet?: boolean } = {}): void {
  const mt = 0.2;
  b.slot('mattress').cushion(0, y, headZ + d / 2, w, mt, d, { puff: 0.006, r: 0.05, seg: 6 });
  const top = y + mt;
  const n = w > 1.25 ? 2 : 1;
  const pw = Math.min(0.68, (w - 0.1) / n - 0.04);
  for (let i = 0; i < n; i++) {
    const x = n === 1 ? 0 : (i ? 1 : -1) * (w / 4);
    b.slot('sheet').group((g) => g.move(x, top + 0.045, headZ + 0.13).rotX(-62).cushion(0, 0, 0, pw, 0.42, 0.13, { axis: 'z', puff: 0.05, r: 0.062 }));
    b.slot('sheet').group((g) => g.move(x, top + 0.04, headZ + 0.3).rotX(-52).cushion(0, 0, 0, pw - 0.02, 0.4, 0.12, { axis: 'z', puff: 0.05, r: 0.058 }));
  }
  if (opts.duvet !== false) {
    // Quilt that falls over both sides and the foot of the bed.
    const start = headZ + 0.62;
    const len = d - 0.62 + 0.02;
    const drop = 0.26;
    const cloth = (u: number, v: number, off: number): Vec3 => {
      const across = (u - 0.5) * (w + 0.06 + 2 * drop);
      const along = v * (len + drop * 0.9);
      const half = w / 2 + 0.03;
      const r = 0.05;
      let x = across;
      let h = 0;
      let nx = 0;
      if (Math.abs(across) > half - r) {
        const over = Math.abs(across) - (half - r);
        const a = Math.min(Math.PI / 2, over / r);
        x = Math.sign(across) * (half - r + Math.sin(a) * r);
        h = -(1 - Math.cos(a)) * r - Math.max(0, over - (r * Math.PI) / 2);
        nx = Math.sign(across) * Math.sin(a);
      }
      let z = start + along;
      const end = start + len - r;
      let nz = 0;
      if (z > end) {
        const over = z - end;
        const a = Math.min(Math.PI / 2, over / r);
        z = end + Math.sin(a) * r;
        h += -(1 - Math.cos(a)) * r - Math.max(0, over - (r * Math.PI) / 2);
        nz = Math.sin(a);
      }
      const flat = 1 - Math.max(Math.abs(nx), nz);
      const wave = 0.01 * Math.sin(across * 9 + along * 4) + 0.008 * Math.sin(across * 4.3 - along * 11 + 1) + 0.006 * Math.sin(along * 23 + across * 3);
      const hang = Math.sin(along * 26 + across * 2) * 0.011 * Math.abs(nx) + Math.sin(across * 24) * 0.011 * nz;
      const t = 0.035 + off;
      return [x + nx * (t + hang), top + Math.max(h, -drop) + flat * (t + wave), z + nz * (t + hang)];
    };
    const W = w + 0.06 + 2 * drop;
    b.slot('duvet').surface(48, 40, (u, v) => cloth(u, 1 - v, 0), (u, v) => ({ x: u * W, y: v * (len + drop) }));
    // Folded edge near the pillows.
    b.slot('sheet').surface(40, 8, (u, v) => {
      const p = cloth(0.5 + (u - 0.5) * 0.985, (0.34 * (1 - v)) / (len + drop * 0.9), 0.012 + 0.018 * Math.sin(v * Math.PI));
      return p;
    }, (u, v) => ({ x: u * W, y: v * 0.34 }));
  }
  if (opts.throw) {
    b.slot('throw');
    const z = headZ + d - 0.42;
    const half = w / 2 + 0.055;
    const fn = (u: number, v: number, o: number): Vec3 => {
      const a = (u - 0.5) * (2 * half + 0.52);
      const over = Math.max(0, Math.abs(a) - half);
      return [Math.sign(a) * Math.min(Math.abs(a), half) + Math.sign(a) * (over > 0 ? 0.012 + o : 0), top + 0.055 - over + (over > 0 ? 0 : o) + 0.004 * Math.sin(a * 17), z + (v - 0.5) * 0.5 + 0.008 * Math.sin(a * 7)];
    };
    b.surface(40, 6, (u, v) => fn(u, 1 - v, 0.004), (u, v) => ({ x: u * 2.4, y: v * 0.5 }));
  }
  if (opts.cushions) {
    pillow(b, -w * 0.16, top + 0.06, headZ + 0.5, 0.42, -34, 5);
    pillow(b, w * 0.16, top + 0.06, headZ + 0.5, 0.42, -34, -5);
    pillow(b, 0, top + 0.05, headZ + 0.62, 0.3, -38, 0, 'cushion2');
  }
}

function bedPlan(k: Sketch, s: Shape, head = 0.08): void {
  k.rect(0, 0, s.w, s.d, 0.03);
  k.with({ weight: 0.13 });
  k.line(-s.w / 2, s.d / 2 - head, s.w / 2, s.d / 2 - head);
  const n = s.w > 1.25 ? 2 : 1;
  const pw = Math.min(0.66, s.w / n - 0.14);
  for (let i = 0; i < n; i++) k.rect(n === 1 ? 0 : (i ? 1 : -1) * (s.w / 4), s.d / 2 - head - 0.26, pw, 0.36, 0.08);
  k.line(-s.w / 2, s.d / 2 - head - 0.56, s.w / 2, s.d / 2 - head - 0.56);
  k.path([{ x: s.w / 2, y: s.d / 2 - head - 0.56 }, { x: s.w / 2 - 0.42, y: s.d / 2 - head - 0.56 }, { x: s.w / 2, y: s.d / 2 - head - 0.98 }]);
}

const BED_MATS = { frame: 'oak', head: 'linen-natural', mattress: 'cotton-white', sheet: 'cotton-white', duvet: 'linen-white', cushion: 'velvet-navy', cushion2: 'velvet-rust', throw: 'wool-oat', legs: 'oak', front: 'oak', handle: 'brass', studs: 'linen-natural' };
const BED_PARTS = { frame: 'Frame', head: 'Headboard', duvet: 'Quilt', sheet: 'Sheets', cushion: 'Cushions', cushion2: 'Small cushion', throw: 'Throw', legs: 'Legs', front: 'Drawers', handle: 'Pulls', mattress: 'Mattress', studs: 'Buttons' };

export const BEDS: ItemDef[] = [
  {
    id: 'bed', name: 'Bed', group: 'Beds', tags: ['bedroom', 'double', 'queen', 'king', 'single'],
    size: [1.7, 2.12, 1.15], min: [0.85, 1.85, 0.8], max: [2.2, 2.3, 1.8], front: 0.7, cost: 52000,
    materials: BED_MATS, parts: BED_PARTS,
    options: {
      style: choice('Headboard', [['panel', 'Plain panel'], ['channel', 'Channelled'], ['tufted', 'Buttoned'], ['wood', 'Wooden'], ['cane', 'Cane'], ['wing', 'Winged'], ['slats', 'Slatted']]),
      storage: toggle('Drawers underneath', false), cushions: toggle('Cushions', true), throw: toggle('Throw', true),
    },
    build: (b, s) => {
      const st = s.str('style');
      const hb = 0.1;
      const back = -s.d / 2;
      const drawers = s.on('storage');
      const y0 = drawers ? 0.02 : 0.12;
      const rail = drawers ? 0.3 : 0.2;
      const upholstered = ['panel', 'channel', 'tufted', 'wing'].includes(st);
      b.slot(upholstered ? 'head' : 'frame');
      b.box(0, y0, hb / 2, s.w, rail, s.d - hb, { r: 0.012, seg: 2 });
      if (!drawers) {
        b.slot('legs');
        for (const [sx, sz] of [[-1, 1], [1, 1], [-1, -1], [1, -1]] as const) b.box(sx * (s.w / 2 - 0.09), 0, sz * (s.d / 2 - 0.12), 0.05, y0 + 0.01, 0.05, { r: 0.004 });
      } else {
        const n = 2;
        for (const k of [-1, 1]) for (let i = 0; i < n; i++) b.group((g) => {
          g.move(k * (s.w / 2 + 0.001), 0, back + hb + (s.d - hb) * ((i + 0.5) / n)).rotY(k * 90);
          front(g, 0, y0 + 0.03, 0.012, (s.d - hb) / n - 0.05, rail - 0.05, 'drawer');
        });
      }
      const h = s.h;
      if (st === 'panel') b.slot('head').cushion(0, 0.1, back + hb / 2, s.w + 0.06, h - 0.1, hb, { axis: 'z', puff: 0.016, r: 0.04 });
      else if (st === 'channel') {
        const n = Math.max(5, Math.round(s.w / 0.17));
        for (let i = 0; i < n; i++) b.slot('head').cushion(-s.w / 2 - 0.03 + ((s.w + 0.06) * (i + 0.5)) / n, 0.1, back + hb / 2, (s.w + 0.06) / n, h - 0.1, hb, { axis: 'z', puff: 0.018, r: 0.035, seg: 5 });
      } else if (st === 'tufted') {
        b.slot('head').cushion(0, 0.1, back + hb / 2, s.w + 0.06, h - 0.1, hb, { axis: 'z', puff: 0.024, r: 0.04 });
        b.slot('studs');
        tufts(b, s.w - 0.1, h - 0.68, 0.6, back + hb + 0.014, Math.round(s.w / 0.2), 3);
      } else if (st === 'wing') {
        b.slot('head').cushion(0, 0.1, back + hb / 2, s.w + 0.06, h - 0.1, hb, { axis: 'z', puff: 0.016, r: 0.04 });
        for (const k of [-1, 1]) b.cushion(k * (s.w / 2 + 0.02), 0.1, back + 0.17, 0.07, h - 0.1, 0.32, { axis: 'x', puff: 0.004, r: 0.03 });
      } else if (st === 'wood') {
        b.slot('frame').box(0, 0.1, back + 0.035, s.w + 0.04, h - 0.1, 0.045, { r: 0.006 });
        b.box(0, h - 0.02, back + 0.045, s.w + 0.08, 0.03, 0.09, { r: 0.006 });
      } else {
        b.slot('frame');
        for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.005), 0, back + 0.04, 0.055, h, 0.05, { r: 0.008 });
        b.box(0, h - 0.06, back + 0.04, s.w - 0.05, 0.06, 0.045, { r: 0.008 });
        b.box(0, 0.36, back + 0.04, s.w - 0.05, 0.05, 0.04, { r: 0.004 });
        if (st === 'cane') {
          b.box(0, 0.4, back + 0.04, 0.045, h - 0.45, 0.035);
          b.slot('cane').box(0, 0.41, back + 0.04, s.w - 0.05, h - 0.47, 0.008);
        } else {
          const n = Math.round(s.w / 0.13);
          for (let i = 1; i < n; i++) b.box(-s.w / 2 + (s.w * i) / n, 0.4, back + 0.04, 0.035, h - 0.45, 0.02, { r: 0.003 });
        }
      }
      bedding(b, s.w - 0.06, s.d - hb - 0.04, y0 + rail - 0.05, back + hb + 0.015, { throw: s.on('throw'), cushions: s.on('cushions') });
    },
    plan: (k, s) => bedPlan(k, s),
  },
  {
    id: 'bed-poster', name: 'Four-poster bed', group: 'Beds', tags: ['bedroom', 'canopy', 'heritage', 'luxury'],
    size: [1.95, 2.18, 2.15], min: [1.6, 2.0, 1.8], max: [2.3, 2.35, 2.5], front: 0.7, cost: 145000,
    materials: { ...BED_MATS, frame: 'mahogany', drape: 'sheer-white' }, parts: { ...BED_PARTS, drape: 'Drapes' },
    options: { drapes: toggle('Drapes', true), carved: toggle('Turned posts', true), cushions: toggle('Cushions', true), throw: toggle('Throw', true) },
    build: (b, s) => {
      const x = s.w / 2 - 0.05;
      const z = s.d / 2 - 0.05;
      b.slot('frame');
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        if (s.on('carved')) {
          const h = s.h;
          b.lathe(sx * x, 0, sz * z, [[0.035, 0], [0.045, 0.03], [0.035, 0.08], [0.05, 0.13], [0.05, 0.42], [0.032, 0.47], [0.046, 0.52], [0.05, 0.62], [0.03, 0.78], [0.036, 0.86], [0.026, 1.0], [0.022, h - 0.36], [0.036, h - 0.3], [0.024, h - 0.25], [0.03, h - 0.1], [0.03, h]], { seg: 20, crease: 55 });
        } else b.box(sx * x, 0, sz * z, 0.075, s.h, 0.075, { r: 0.006 });
      }
      b.box(0, 0.22, 0, s.w - 0.12, 0.17, s.d - 0.12, { r: 0.008 });
      for (const q of [-1, 1]) { b.box(0, s.h - 0.055, q * z, s.w - 0.1, 0.05, 0.05, { r: 0.006 }); b.box(q * x, s.h - 0.055, 0, 0.05, 0.05, s.d - 0.1, { r: 0.006 }); }
      b.box(0, 0.36, -z, s.w - 0.16, 0.85, 0.045, { r: 0.006 });
      b.box(0, 1.19, -z, s.w - 0.12, 0.05, 0.075, { r: 0.01 });
      if (s.on('drapes')) {
        b.slot('drape');
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.group((g) => {
          g.move(sx * (x + 0.02), 0, sz * (z - 0.17)).rotY(90);
          for (const back of [false, true]) g.surface(48, 6, (u, v) => {
            const a = u * 5 * Math.PI * 2;
            const pinch = 1 - 0.55 * Math.exp(-(((v - 0.42) / 0.12) ** 2));
            return [(u - 0.5) * 0.36 * pinch, 0.05 + v * (s.h - 0.11), Math.sin(a) * 0.024 * pinch + (back ? -0.003 : 0)];
          }, (u, v) => ({ x: u, y: v * 2 }), { back });
        });
      }
      bedding(b, s.w - 0.17, s.d - 0.2, 0.34, -s.d / 2 + 0.1, { throw: s.on('throw'), cushions: s.on('cushions') });
    },
    plan: (k, s) => {
      bedPlan(k, s, 0.1);
      k.with({ weight: 0.3 });
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) k.rect(x! * (s.w / 2 - 0.05), y! * (s.d / 2 - 0.05), 0.08, 0.08);
    },
  },
  {
    id: 'bunk-bed', name: 'Bunk bed', group: 'Kids', tags: ['kids', 'bedroom', 'double'],
    size: [1.0, 2.05, 1.7], min: [0.9, 1.9, 1.5], max: [1.4, 2.2, 1.95], front: 0.7, cost: 46000,
    materials: { ...BED_MATS, frame: 'pine', duvet: 'linen-sage' }, parts: BED_PARTS,
    build: (b, s) => {
      b.slot('frame');
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.box(sx * (s.w / 2 - 0.035), 0, sz * (s.d / 2 - 0.035), 0.07, s.h, 0.07, { r: 0.006 });
      const deck = [0.24, s.h - 0.52];
      for (const y of deck) {
        for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.03), y, 0, 0.03, 0.14, s.d - 0.1, { r: 0.004 });
        for (const k of [-1, 1]) b.box(0, y, k * (s.d / 2 - 0.03), s.w - 0.1, 0.14, 0.03, { r: 0.004 });
        b.box(0, y + 0.03, 0, s.w - 0.09, 0.02, s.d - 0.09);
      }
      const top = deck[1]!;
      for (const k of [-1, 1]) for (const yy of [0.27, 0.42]) b.box(k * (s.w / 2 - 0.03), top + yy, k > 0 ? 0.28 : 0, 0.025, 0.06, k > 0 ? s.d - 0.66 : s.d - 0.1, { r: 0.004 });
      for (const k of [-1, 1]) for (const yy of [0.27, 0.42]) b.box(0, top + yy, k * (s.d / 2 - 0.03), s.w - 0.1, 0.06, 0.025, { r: 0.004 });
      // Ladder by the foot, on the open side.
      for (const z of [-s.d / 2 + 0.12, -s.d / 2 + 0.52]) b.bar([s.w / 2 + 0.12, 0, z], [s.w / 2 + 0.0, top + 0.42, z], 0.03, 0.045);
      for (let i = 1; i <= 5; i++) { const t = i / 6; b.rod([s.w / 2 + 0.12 * (1 - t), t * (top + 0.3), -s.d / 2 + 0.12], [s.w / 2 + 0.12 * (1 - t), t * (top + 0.3), -s.d / 2 + 0.52], 0.014, 12); }
      for (const y of deck) b.group((g) => { g.rotY(180); g.group((q) => bedding(q.scale(1, 0.8, 1), s.w - 0.12, s.d - 0.12, (y + 0.05) / 0.8, -s.d / 2 + 0.06, { duvet: true })); });
    },
    plan: (k, s) => { bedPlan(k, s, 0.06); k.with({ weight: 0.18 }).rect(s.w / 2 + 0.06, s.d / 2 - 0.32, 0.12, 0.42); },
  },
  {
    id: 'crib', name: 'Cot', group: 'Kids', tags: ['kids', 'nursery', 'baby'],
    size: [0.75, 1.35, 0.95], min: [0.6, 1.1, 0.8], max: [0.9, 1.5, 1.1], front: 0.6, cost: 18500,
    materials: { frame: 'paint:#f2efe8:satin', sheet: 'cotton-white', cushion: 'linen-blue' }, parts: { frame: 'Frame', sheet: 'Mattress', cushion: 'Toy cushion' },
    build: (b, s) => {
      b.slot('frame');
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.box(sx * (s.w / 2 - 0.025), 0, sz * (s.d / 2 - 0.025), 0.045, s.h, 0.045, { r: 0.006 });
      for (const y of [0.3, s.h - 0.06]) {
        for (const k of [-1, 1]) { b.box(k * (s.w / 2 - 0.025), y, 0, 0.028, 0.045, s.d - 0.09, { r: 0.004 }); b.box(0, y, k * (s.d / 2 - 0.025), s.w - 0.09, 0.045, 0.028, { r: 0.004 }); }
      }
      const n = Math.round(s.d / 0.075);
      for (const k of [-1, 1]) for (let i = 1; i < n; i++) b.rod([k * (s.w / 2 - 0.025), 0.33, -s.d / 2 + (s.d * i) / n], [k * (s.w / 2 - 0.025), s.h - 0.05, -s.d / 2 + (s.d * i) / n], 0.0075, 8);
      const m = Math.round(s.w / 0.075);
      for (const k of [-1, 1]) for (let i = 1; i < m; i++) b.rod([-s.w / 2 + (s.w * i) / m, 0.33, k * (s.d / 2 - 0.025)], [-s.w / 2 + (s.w * i) / m, s.h - 0.05, k * (s.d / 2 - 0.025)], 0.0075, 8);
      b.slot('sheet').cushion(0, 0.34, 0, s.w - 0.07, 0.11, s.d - 0.07, { puff: 0.006, r: 0.035 });
      pillow(b, 0, 0.45, -s.d / 2 + 0.16, 0.28, -30, 8);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.02).with({ weight: 0.13 }).rect(0, 0, s.w - 0.1, s.d - 0.1, 0.03); },
  },
];
