import { type MeshBuilder, arc } from '@/build/mesh';
import type { Vec2, Vec3 } from '@/model/types';
import { type ItemDef, choice, legs, number, tap, toggle } from './kit';
import { pillow } from './seating';

const rectPlan: ItemDef['plan'] = (k, s) => { k.rect(0, 0, s.w, s.d); };

/** Timber slats across a frame. */
function slats(b: MeshBuilder, x: number, y: number, z: number, w: number, d: number, n: number, t = 0.02, along: 'x' | 'z' = 'x'): void {
  for (let i = 0; i < n; i++) {
    if (along === 'x') b.box(x, y, z - d / 2 + (d * (i + 0.5)) / n, w, t, (d / n) * 0.82, { r: 0.002 });
    else b.box(x - w / 2 + (w * (i + 0.5)) / n, y, z, (w / n) * 0.82, t, d, { r: 0.002 });
  }
}

const TEAK = { wood: 'deck-teak', metal: 'gunmetal', fabric: 'linen-white', cushion: 'linen-clay', weave: 'cane' };
const TEAK_PARTS = { wood: 'Wood', metal: 'Metal', fabric: 'Cushions', cushion: 'Pillows', weave: 'Weave' };

export const OUTDOOR: ItemDef[] = [
  {
    id: 'garden-bench', name: 'Garden bench', group: 'Outdoor', tags: ['garden', 'park', 'porch'], outdoor: true,
    size: [1.5, 0.6, 0.85], min: [0.9, 0.45, 0.42], max: [2.4, 0.8, 1.0], front: 0.5, cost: 14500, materials: TEAK, parts: TEAK_PARTS,
    options: { style: choice('Style', [['classic', 'Slatted back'], ['stone', 'Stone slab'], ['iron', 'Iron ends']]) },
    build: (b, s) => {
      const st = s.str('style');
      if (st === 'stone') { b.slot('metal').box(0, 0.36, 0, s.w, 0.07, s.d * 0.7, { r: 0.008, seg: 2 }); for (const k of [-1, 1]) b.box(k * s.w * 0.33, 0, 0, 0.14, 0.36, s.d * 0.56, { r: 0.008 }); return; }
      b.slot(st === 'iron' ? 'metal' : 'wood');
      for (const k of [-1, 1]) {
        const x = k * (s.w / 2 - 0.03);
        if (st === 'iron') { b.tube([[x, 0, s.d / 2 - 0.03], [x, 0.3, s.d / 2 - 0.09], [x, 0.4, s.d / 2 - 0.04], [x, 0.41, -s.d / 2 + 0.12], [x, 0.62, -s.d / 2 + 0.07], [x, s.h, -s.d / 2 + 0.01]], 0.016, { seg: 9 }); b.tube([[x, 0, -s.d / 2 + 0.02], [x, 0.24, -s.d / 2 + 0.1], [x, 0.4, -s.d / 2 + 0.12]], 0.016, { seg: 9 }); b.tube([[x, 0.62, -s.d / 2 + 0.07], [x, 0.66, 0], [x, 0.62, s.d / 2 - 0.06], [x, 0.52, s.d / 2 - 0.02], [x, 0.4, s.d / 2 - 0.04]], 0.013, { seg: 9 }); }
        else { b.box(x, 0, s.d / 2 - 0.04, 0.055, 0.62, 0.055, { r: 0.004 }).box(x, 0.62, 0, 0.065, 0.03, s.d - 0.04, { r: 0.006 }); b.bar([x, 0, -s.d / 2 + 0.05], [x, s.h, -s.d / 2 + 0.01], 0.055, 0.055); b.box(x, 0.32, 0, 0.04, 0.06, s.d - 0.1); }
      }
      b.slot('wood'); slats(b, 0, 0.4, 0.03, s.w - 0.02, s.d - 0.16, 6, 0.022);
      if (st === 'classic') { b.box(0, s.h - 0.07, -s.d / 2 + 0.02, s.w - 0.05, 0.075, 0.03, { r: 0.004 }).box(0, 0.47, -s.d / 2 + 0.055, s.w - 0.05, 0.05, 0.025); const n = Math.round(s.w / 0.09); for (let i = 1; i < n; i++) { const x = -s.w / 2 + (s.w * i) / n; b.bar([x, 0.5, -s.d / 2 + 0.053], [x, s.h - 0.06, -s.d / 2 + 0.022], 0.04, 0.014); } }
      else for (let i = 0; i < 4; i++) { const t = i / 3; b.group((g) => g.move(0, 0.5 + t * (s.h - 0.58), -s.d / 2 + 0.095 - t * 0.06).rotX(-10).box(0, 0, 0, s.w - 0.02, 0.07, 0.02, { r: 0.003 })); }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13 }); for (let i = 1; i < 5; i++) k.line(-s.w / 2, -s.d / 2 + (s.d * i) / 5, s.w / 2, -s.d / 2 + (s.d * i) / 5); },
  },
  {
    id: 'lounger', name: 'Sun lounger', group: 'Outdoor', tags: ['pool', 'terrace', 'deck chair'], outdoor: true,
    size: [0.75, 2.0, 0.85], min: [0.6, 1.7, 0.35], max: [1.6, 2.2, 1.1], cost: 24000, materials: TEAK, parts: TEAK_PARTS, options: { back: number('Back angle, degrees', 38, 0, 70, 1) },
    build: (b, s) => {
      const y = 0.3, a = (s.num('back') * Math.PI) / 180;
      const zb = -s.d / 2 + 0.78;
      b.slot('wood');
      for (const k of [-1, 1]) { b.box(k * (s.w / 2 - 0.03), y - 0.07, 0, 0.05, 0.07, s.d, { r: 0.004 }); for (const z of [-1, 1]) b.box(k * (s.w / 2 - 0.035), 0, z * (s.d / 2 - 0.16), 0.055, y - 0.06, 0.055, { r: 0.004 }); }
      slats(b, 0, y - 0.022, (zb + s.d / 2) / 2, s.w - 0.09, s.d / 2 - zb, 13, 0.02);
      b.slot('fabric').cushion(0, y, (zb + s.d / 2) / 2, s.w - 0.08, 0.08, s.d / 2 - zb - 0.01, { puff: 0.008, r: 0.035 });
      b.group((g) => { g.move(0, y, zb).rotX(-(90 - (a * 180) / Math.PI)); g.slot('wood').box(0, 0, -0.012, s.w - 0.09, 0.76, 0.02); g.slot('fabric').cushion(0, 0.005, 0.04, s.w - 0.08, 0.76, 0.08, { axis: 'z', puff: 0.008, r: 0.035 }); g.slot('cushion').cushion(0, 0.56, 0.1, s.w - 0.2, 0.17, 0.07, { axis: 'z', puff: 0.02, r: 0.032 }); });
      if (a > 0.1) b.slot('wood').bar([-s.w * 0.3, y - 0.05, zb - 0.45 * Math.cos(a) - 0.1], [-s.w * 0.3, y + 0.45 * Math.sin(a), zb - 0.45 * Math.cos(a)], 0.03).bar([s.w * 0.3, y - 0.05, zb - 0.45 * Math.cos(a) - 0.1], [s.w * 0.3, y + 0.45 * Math.sin(a), zb - 0.45 * Math.cos(a)], 0.03);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.04).with({ weight: 0.13 }).line(-s.w / 2, s.d / 2 - 0.78, s.w / 2, s.d / 2 - 0.78).rect(0, s.d / 2 - 0.2, s.w - 0.2, 0.18, 0.04); },
  },
  {
    id: 'patio-set', name: 'Patio table with chairs', group: 'Outdoor', tags: ['garden', 'terrace', 'balcony', 'dining'], outdoor: true,
    size: [2.0, 2.0, 0.85], min: [1.1, 1.1, 0.7], max: [3.2, 3.2, 1.0], cost: 38000, materials: TEAK, parts: TEAK_PARTS, options: { seats: number('Chairs', 4, 2, 8) },
    build: (b, s) => {
      const R = Math.min(s.w, s.d) / 2, r = Math.max(0.32, R - 0.52);
      b.slot('wood').lathe(0, 0.71, 0, [[0, 0], [r - 0.004, 0], [r, 0.006], [r, 0.026], [r - 0.006, 0.032], [0, 0.032]], { seg: 48, crease: 40 });
      b.slot('metal').lathe(0, 0, 0, [[0, 0], [r * 0.62, 0], [r * 0.6, 0.016], [0.05, 0.05], [0.032, 0.12], [0.032, 0.66], [r * 0.4, 0.71]], { seg: 32, crease: 45 });
      const n = s.num('seats');
      for (let i = 0; i < n; i++) b.group((g) => {
        g.rotY((360 * i) / n).move(0, 0, R - 0.28).rotY(180);
        const w = 0.5, d = 0.5;
        g.slot('metal'); legs(g, w, d, 0.42, 'round', 0.04, 0.011);
        for (const k of [-1, 1]) g.tube([[k * 0.21, 0.42, -d / 2 + 0.05], [k * 0.23, 0.68, -d / 2 + 0.0], [k * 0.22, s.h - 0.02, -d / 2 - 0.03]], 0.011, { seg: 9 }).tube([[k * 0.23, 0.63, -d / 2 + 0.02], [k * 0.255, 0.65, 0.03], [k * 0.23, 0.6, d / 2 - 0.06], [k * 0.21, 0.42, d / 2 - 0.05]], 0.01, { seg: 9 });
        g.rod([-0.22, s.h - 0.02, -d / 2 - 0.03], [0.22, s.h - 0.02, -d / 2 - 0.03], 0.011, 9);
        g.slot('weave').group((q) => q.move(0, 0.46, -d / 2 + 0.035).rotX(-9).box(0, 0, 0, 0.42, s.h - 0.5, 0.008));
        g.slot('fabric').cushion(0, 0.42, 0, w - 0.03, 0.055, d - 0.05, { puff: 0.012, r: 0.024, seg: 5 });
      });
    },
    plan: (k, s) => { const R = Math.min(s.w, s.d) / 2, r = Math.max(0.32, R - 0.52); k.circle(0, 0, r); const n = s.num('seats'); for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 - Math.PI / 2; const c = Math.cos(a), q = Math.sin(a), x = c * (R - 0.28), y = q * (R - 0.28); k.path([[-0.24, -0.22], [0.24, -0.22], [0.24, 0.24], [-0.24, 0.24]].map(([u, v]) => ({ x: x - q * u! + c * v!, y: y + c * u! + q * v! })), true); } },
  },
  {
    id: 'outdoor-sofa', name: 'Outdoor sofa set', group: 'Outdoor', tags: ['terrace', 'garden', 'lounge', 'rattan', 'luxury'], outdoor: true,
    size: [2.6, 2.2, 0.75], min: [1.8, 1.6, 0.65], max: [4.0, 3.2, 0.95], cost: 96000, materials: { ...TEAK, table: 'travertine' }, parts: { ...TEAK_PARTS, table: 'Table' }, options: { corner: toggle('L-shaped', true), table: toggle('Table', true) },
    build: (b, s) => {
      const run = (x: number, z: number, w: number, turn: number, arms: [boolean, boolean]) => b.group((g) => {
        g.move(x, 0, z).rotY(turn);
        const d = 0.8;
        g.slot('wood').box(0, 0.12, 0, w, 0.08, d, { r: 0.006 }); for (const k of [-1, 1]) for (const q of [-1, 1]) g.box(k * (w / 2 - 0.06), 0, q * (d / 2 - 0.06), 0.06, 0.12, 0.06);
        g.box(0, 0.2, -d / 2 + 0.03, w, 0.32, 0.05, { r: 0.006 });
        if (arms[0]) g.box(-w / 2 + 0.03, 0.2, 0, 0.06, 0.26, d, { r: 0.006 }); if (arms[1]) g.box(w / 2 - 0.03, 0.2, 0, 0.06, 0.26, d, { r: 0.006 });
        const x0 = -w / 2 + (arms[0] ? 0.07 : 0), x1 = w / 2 - (arms[1] ? 0.07 : 0);
        const n = Math.max(1, Math.round((x1 - x0) / 0.78)), cw = (x1 - x0) / n;
        for (let i = 0; i < n; i++) { const cx = x0 + cw * (i + 0.5); g.slot('fabric').cushion(cx, 0.2, 0.04, cw - 0.006, 0.17, d - 0.12, { puff: 0.014, r: 0.045 }); g.group((q) => q.move(cx, 0.37, -d / 2 + 0.13).rotX(-10).cushion(0, 0, 0, cw - 0.02, s.h - 0.36, 0.15, { axis: 'z', puff: 0.03, r: 0.055 })); }
        pillow(g, x0 + 0.26, 0.38, -d / 2 + 0.34, 0.4, -20, 9);
      });
      run(0, -s.d / 2 + 0.4, s.w, 0, [true, !s.on('corner')]);
      if (s.on('corner')) run(s.w / 2 - 0.4, 0.4, s.d - 0.8, -90, [false, true]);
      if (s.on('table')) { const x = s.on('corner') ? -0.4 : 0; b.slot('table').box(x, 0.26, s.d / 2 - 0.62, 0.95, 0.045, 0.6, { r: 0.006 }); b.slot('wood').box(x, 0, s.d / 2 - 0.62, 0.7, 0.26, 0.36, { r: 0.006 }); }
    },
    plan: (k, s) => { k.rect(0, s.d / 2 - 0.4, s.w, 0.8, 0.04); if (s.on('corner')) k.rect(s.w / 2 - 0.4, -0.4, 0.8, s.d - 0.8, 0.04); k.with({ weight: 0.15 }).line(-s.w / 2, s.d / 2 - 0.16, s.w / 2, s.d / 2 - 0.16); if (s.on('table')) k.rect(s.on('corner') ? -0.4 : 0, -s.d / 2 + 0.62, 0.95, 0.6); },
  },
  {
    id: 'parasol', name: 'Parasol', group: 'Outdoor', tags: ['umbrella', 'pool', 'terrace', 'shade'], outdoor: true,
    size: [2.7, 2.7, 2.6], min: [1.6, 1.6, 2.1], max: [4.5, 4.5, 3.4], cost: 12500, materials: { cloth: 'linen-white', metal: 'aluminium', wood: 'teak' }, parts: { cloth: 'Canopy', metal: 'Ribs', wood: 'Pole' }, options: { shape: choice('Shape', [['round', 'Eight sided'], ['square', 'Square']]) },
    build: (b, s) => {
      const n = s.str('shape') === 'square' ? 4 : 8;
      const R = Math.min(s.w, s.d) / 2 * (n === 4 ? Math.SQRT2 : 1);
      const y0 = s.h - 0.46, off = n === 4 ? Math.PI / 4 : 0;
      b.slot('wood').cylinder(0, 0, 0, 0.024, s.h - 0.02, { seg: 16 }).ellipsoid(0, s.h, 0, 0.03, 0.045, 0.03, 12); b.slot('metal').cylinder(0, 0, 0, 0.26, 0.06, { seg: 32, bevel: 0.01 });
      const p = (i: number, t: number): Vec3 => { const a = (i / n) * Math.PI * 2 + off; return [Math.cos(a) * R * t, s.h - 0.03 - (s.h - 0.03 - y0) * t ** 1.12, Math.sin(a) * R * t]; };
      for (let i = 0; i < n; i++) {
        for (const back of [false, true]) b.slot('cloth').surface(6, 6, (u, v) => { const t = Math.max(0.02, 1 - v); const a = p(i, t), c = p(i + 1, t); const sag = 0.035 * Math.sin(Math.PI * u) * t; return [a[0] + (c[0] - a[0]) * u, a[1] + (c[1] - a[1]) * u - sag - (back ? 0.004 : 0), a[2] + (c[2] - a[2]) * u]; }, (u, v) => ({ x: u, y: v }), { back: !back });
        const e = p(i, 1), g = p(i + 1, 1);
        for (const back of [false, true]) b.surface(6, 1, (u, v) => { const x = e[0] + (g[0] - e[0]) * u, z = e[2] + (g[2] - e[2]) * u; const y = y0 - 0.035 * Math.sin(Math.PI * u) - 0.12 * (1 - v); return [x, y, z]; }, (u, v) => ({ x: u, y: v * 0.15 }), { back: !back });
        b.slot('metal').rod([p(i, 0.05)[0], p(i, 0.05)[1] - 0.02, p(i, 0.05)[2]], [p(i, 0.98)[0], p(i, 0.98)[1] - 0.015, p(i, 0.98)[2]], 0.007, 6).rod([0, s.h - 0.75, 0], [p(i, 0.5)[0], p(i, 0.5)[1] - 0.02, p(i, 0.5)[2]], 0.006, 6);
      }
    },
    plan: (k, s) => { const n = s.str('shape') === 'square' ? 4 : 8; const R = Math.min(s.w, s.d) / 2 * (n === 4 ? Math.SQRT2 : 1); const off = n === 4 ? Math.PI / 4 : 0; const pts = Array.from({ length: n }, (_, i) => ({ x: Math.cos((i / n) * Math.PI * 2 + off) * R, y: Math.sin((i / n) * Math.PI * 2 + off) * R })); k.with({ dash: [1.2, 0.8] }).path(pts, true); k.with({ weight: 0.13 }); for (const p of pts) k.line(0, 0, p.x, p.y); },
  },
  {
    id: 'pergola', name: 'Pergola', group: 'Outdoor', tags: ['garden', 'terrace', 'shade', 'gazebo', 'luxury'], outdoor: true,
    size: [3.6, 3.0, 2.7], min: [1.5, 1.2, 2.1], max: [9.0, 6.0, 3.8], cost: 145000, materials: { frame: 'gunmetal', wood: 'deck-teak', roof: 'shingle-cedar', cloth: 'sheer-white' }, parts: { frame: 'Posts', wood: 'Slats', roof: 'Roof', cloth: 'Curtains' },
    options: { style: choice('Style', [['flat', 'Flat, with slats'], ['rafter', 'Crossed rafters'], ['gazebo', 'Gazebo with a roof']]), curtains: toggle('Curtains', false) },
    build: (b, s) => {
      const st = s.str('style');
      const p = 0.12;
      const nx = Math.max(1, Math.round(s.w / 4)), nz = Math.max(1, Math.round(s.d / 4.2));
      const top = st === 'gazebo' ? s.h * 0.78 : s.h;
      b.slot(st === 'flat' ? 'frame' : 'wood');
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) if (i === 0 || i === nx || j === 0 || j === nz) b.box(-s.w / 2 + p / 2 + ((s.w - p) * i) / nx, 0, -s.d / 2 + p / 2 + ((s.d - p) * j) / nz, p, top - 0.16, p, { r: 0.004, upright: true });
      for (const k of [-1, 1]) { b.box(0, top - 0.16, k * (s.d / 2 - p / 2), s.w, 0.16, p * 0.7, { r: 0.003 }).box(k * (s.w / 2 - p / 2), top - 0.16, 0, p * 0.7, 0.16, s.d - p, { r: 0.003 }); }
      if (st === 'flat') { const n = Math.round(s.w / 0.16); b.slot('wood'); for (let i = 1; i < n; i++) b.box(-s.w / 2 + (s.w * i) / n, top - 0.14, 0, 0.045, 0.1, s.d - p * 1.4, { r: 0.002 }); }
      else if (st === 'rafter') { const n = Math.round(s.w / 0.5); for (let i = 0; i <= n; i++) b.box(-s.w / 2 + 0.05 + ((s.w - 0.1) * i) / n, top, 0, 0.05, 0.14, s.d + 0.5, { r: 0.003 }); const m = Math.round(s.d / 0.45); for (let i = 0; i <= m; i++) b.box(0, top + 0.14, -s.d / 2 + (s.d * i) / m, s.w + 0.4, 0.04, 0.045, { r: 0.002 }); }
      else {
        const o = 0.35, hw = s.w / 2 + o, hd = s.d / 2 + o, y0 = top - 0.02, y1 = s.h;
        const c: Vec3[] = [[-hw, y0, hd], [hw, y0, hd], [hw, y0, -hd], [-hw, y0, -hd]];
        const ridge = Math.max(0, hw - hd);
        const a: Vec3 = [-ridge, y1, 0], e: Vec3 = [ridge, y1, 0];
        b.slot('roof');
        const uv = (l: number, h: number): [Vec2, Vec2, Vec2, Vec2] => [{ x: 0, y: 0 }, { x: l, y: 0 }, { x: l / 2 + ridge, y: h }, { x: l / 2 - ridge, y: h }];
        const sl = Math.hypot(hd, y1 - y0);
        b.quad(c[0]!, c[1]!, e, a, uv(2 * hw, sl)); b.quad(c[2]!, c[3]!, a, e, uv(2 * hw, sl)); b.quad(c[1]!, c[2]!, e, e, uv(2 * hd, sl)); b.quad(c[3]!, c[0]!, a, a, uv(2 * hd, sl));
        b.slot('wood').box(0, y0 - 0.05, hd - 0.02, 2 * hw, 0.05, 0.04).box(0, y0 - 0.05, -hd + 0.02, 2 * hw, 0.05, 0.04).box(hw - 0.02, y0 - 0.05, 0, 0.04, 0.05, 2 * hd).box(-hw + 0.02, y0 - 0.05, 0, 0.04, 0.05, 2 * hd);
        for (let i = 0; i < 4; i++) {
          const r = i === 0 || i === 3 ? a : e;
          b.bar([c[i]![0] * 0.98, y0 - 0.04, c[i]![2] * 0.98], [r[0], r[1] - 0.05, r[2]], 0.05, 0.08);
        }
      }
      if (s.on('curtains')) { b.slot('cloth'); for (const kx of [-1, 1]) for (const kz of [-1, 1]) for (const back of [false, true]) b.surface(32, 4, (u, v) => [kx * (s.w / 2 - p - 0.02 - u * 0.4), 0.04 + v * (top - 0.24), kz * (s.d / 2 - p / 2) + Math.sin(u * 5 * Math.PI * 2) * 0.03 + (back ? -0.003 : 0)], (u, v) => ({ x: u, y: v * 2 }), { back: back !== kx < 0 }); }
    },
    plan: (k, s) => { k.with({ dash: [1.6, 0.9] }).rect(0, 0, s.w, s.d); for (const x of [-1, 1]) for (const y of [-1, 1]) k.with({ weight: 0.3 }).rect(x * (s.w / 2 - 0.06), y * (s.d / 2 - 0.06), 0.12, 0.12); const n = Math.round(s.w / 0.32); k.with({ weight: 0.13 }); if (s.str('style') !== 'gazebo') for (let i = 1; i < n; i++) k.line(-s.w / 2 + (s.w * i) / n, -s.d / 2, -s.w / 2 + (s.w * i) / n, s.d / 2); else k.line(-s.w / 2, -s.d / 2, s.w / 2, s.d / 2).line(-s.w / 2, s.d / 2, s.w / 2, -s.d / 2); },
  },
  {
    id: 'fountain', name: 'Fountain', group: 'Outdoor', tags: ['garden', 'water', 'courtyard', 'luxury'], outdoor: true,
    size: [1.8, 1.8, 1.6], min: [0.6, 0.6, 0.5], max: [5.0, 5.0, 4.0], cost: 85000, materials: { stone: 'sandstone', water: 'water', metal: 'corten' }, parts: { stone: 'Stone', metal: 'Metal' },
    options: { style: choice('Style', [['tier', 'Three tiers'], ['wall', 'Water wall'], ['bowl', 'Overflowing bowl'], ['sphere', 'Stone sphere']]) },
    build: (b, s) => {
      const st = s.str('style');
      const R = Math.min(s.w, s.d) / 2, h = s.h;
      const pool = (r: number, ph: number) => { b.slot('stone').lathe(0, 0, 0, [[0, 0], [r * 0.96, 0], [r * 0.98, ph * 0.7], [r, ph * 0.76], [r, ph], [r * 0.88, ph], [r * 0.86, 0.08], [0, 0.08]], { seg: 56, crease: 40 }); b.slot('water').lathe(0, ph - 0.07, 0, [[0, 0], [r * 0.87, 0]].reverse() as [number, number][], { seg: 48 }); };
      if (st === 'wall') { b.slot('stone').box(0, 0, 0, s.w, 0.32, s.d * 0.5, { r: 0.008, skip: 'Y' }); b.box(0, 0.32, -s.d * 0.17, s.w * 0.8, h - 0.32, 0.12, { r: 0.004 }); b.slot('metal').box(0, h - 0.3, -s.d * 0.17 + 0.12, s.w * 0.5, 0.02, 0.14, { r: 0.002 }); b.slot('water').box(0, 0.24, 0.02, s.w - 0.1, 0.004, s.d * 0.44).box(0, 0.26, -s.d * 0.17 + 0.19, s.w * 0.48, h - 0.57, 0.006); return; }
      if (st === 'sphere') { pool(R, 0.22); b.slot('stone').ellipsoid(0, 0.1 + Math.min(R * 0.7, h * 0.45), 0, Math.min(R * 0.7, h * 0.45), Math.min(R * 0.7, h * 0.45), Math.min(R * 0.7, h * 0.45), 40); return; }
      if (st === 'bowl') { pool(R, 0.26); b.slot('stone').lathe(0, 0.08, 0, [[0.14, 0], [0.1, h * 0.3], [R * 0.4, h * 0.6], [R * 0.66, h * 0.86], [R * 0.68, h - 0.08], [R * 0.63, h - 0.08], [R * 0.36, h * 0.66], [0, h * 0.6]], { seg: 48, crease: 60 }); b.slot('water').lathe(0, h - 0.02, 0, [[R * 0.64, 0], [0, 0]], { seg: 40 }); return; }
      pool(R, 0.42);
      b.slot('stone').lathe(0, 0.08, 0, [[0.2, 0], [0.15, 0.2], [0.09, h * 0.24], [0.1, h * 0.34]], { seg: 28, crease: 60 });
      for (const [y, r] of [[0.4, 0.56], [0.68, 0.33]] as const) { b.slot('stone').lathe(0, h * y, 0, [[0.05, -0.12], [R * r * 0.5, -0.04], [R * r, 0.1], [R * r * 1.03, 0.13], [R * r * 0.96, 0.13], [R * r * 0.46, 0.0], [0, 0]], { seg: 44, crease: 60 }); b.slot('water').lathe(0, h * y + 0.105, 0, [[R * r * 0.94, 0], [0, 0]], { seg: 36 }); b.slot('stone').lathe(0, h * y, 0, [[0.07, 0], [0.05, h * 0.14], [0.06, h * 0.2]], { seg: 20 }); }
      b.slot('stone').lathe(0, h * 0.86, 0, [[0.06, 0], [0.09, h * 0.03], [0.04, h * 0.07], [0, h * 0.14]], { seg: 20, crease: 60 });
      b.slot('water'); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; for (const [y, r] of [[0.4, 0.56], [0.68, 0.33]] as const) b.tube([[Math.cos(a) * R * r, h * y + 0.13, Math.sin(a) * R * r], [Math.cos(a) * R * (r + 0.06), h * y + 0.06, Math.sin(a) * R * (r + 0.06)], [Math.cos(a) * R * (r + 0.09), y === 0.4 ? 0.36 : h * 0.4 + 0.12, Math.sin(a) * R * (r + 0.09)]], 0.006, { seg: 5, caps: false }); }
    },
    plan: (k, s) => { if (s.str('style') === 'wall') { k.rect(0, 0, s.w, s.d * 0.5); return; } const R = Math.min(s.w, s.d) / 2; k.circle(0, 0, R).circle(0, 0, R * 0.86).with({ weight: 0.13 }).circle(0, 0, R * 0.5).circle(0, 0, R * 0.28); },
  },
  {
    id: 'bbq', name: 'Barbecue', group: 'Outdoor', tags: ['grill', 'terrace', 'garden', 'kitchen'], outdoor: true,
    size: [1.3, 0.6, 1.15], min: [0.5, 0.45, 0.8], max: [3.0, 0.8, 1.3], front: 0.8, cost: 32000, materials: { body: 'steel', hood: 'gunmetal', wood: 'teak', metal: 'chrome', counter: 'granite-black' }, parts: { body: 'Body', hood: 'Hood', wood: 'Side shelves', counter: 'Counter' },
    options: { built: toggle('Built-in counter', false) },
    build: (b, s) => {
      const w = Math.min(0.72, s.w * 0.6);
      if (s.on('built')) { b.slot('counter').box(0, 0.86, 0, s.w, 0.04, s.d, { r: 0.003 }); b.slot('wood').box(0, 0.08, -0.02, s.w - 0.06, 0.78, s.d - 0.08); b.slot('body').box(0, 0, -0.04, s.w - 0.1, 0.08, s.d - 0.14); }
      else { b.slot('body').box(0, 0.12, 0, w, 0.6, s.d * 0.8, { r: 0.004 }); for (const x of [-1, 1]) for (const z of [-1, 1]) b.slot('metal').cylinder(x * (w / 2 - 0.05), 0, z * s.d * 0.32, 0.03, 0.12, { seg: 14 }); for (const k of [-1, 1]) b.slot('wood').box(k * (w / 2 + (s.w - w) / 4), 0.84, 0, (s.w - w) / 2 - 0.01, 0.025, s.d * 0.7, { r: 0.004 }); b.slot('metal').rod([-w * 0.05, 0.3, s.d * 0.4 + 0.03], [-w * 0.05, 0.56, s.d * 0.4 + 0.03], 0.007, 8).rod([w * 0.05, 0.3, s.d * 0.4 + 0.03], [w * 0.05, 0.56, s.d * 0.4 + 0.03], 0.007, 8); }
      b.slot('hood').box(0, 0.72, 0, w, 0.18, s.d * 0.84, { r: 0.008 });
      const r = s.d * 0.4;
      b.group((g) => g.move(0, 0.9, 0).rotY(90).extrude([...arc(0, 0, r, 0, 180, 20, s.h - 0.9)], [], 0, w));
      b.slot('metal').rod([-w * 0.36, 0.99, r + 0.035], [w * 0.36, 0.99, r + 0.035], 0.011, 12); for (let i = 0; i < 4; i++) b.group((g) => g.move(-w * 0.33 + (w * 0.66 * i) / 3, 0.8, s.d * 0.42).rotX(90).cylinder(0, 0, 0, 0.024, 0.026, { seg: 20, bevel: 0.003 }));
    },
    plan: (k, s) => { const w = Math.min(0.72, s.w * 0.6); k.rect(0, 0, s.w, s.d * (s.on('built') ? 1 : 0.7)).rect(0, 0, w, s.d * 0.84); },
  },
  {
    id: 'fire-pit', name: 'Fire pit', group: 'Outdoor', tags: ['garden', 'terrace', 'bonfire', 'luxury'], outdoor: true,
    size: [1.1, 1.1, 0.42], min: [0.5, 0.5, 0.25], max: [2.4, 2.4, 0.6], cost: 28000, light: { lumens: 700, kelvin: 1900 }, materials: { stone: 'concrete-dark', flame: 'flame', rock: 'slate' }, parts: { stone: 'Bowl', rock: 'Stones' }, options: { shape: choice('Shape', [['round', 'Round'], ['square', 'Square']]) },
    build: (b, s) => {
      const R = Math.min(s.w, s.d) / 2;
      if (s.str('shape') === 'round') b.slot('stone').lathe(0, 0, 0, [[0, 0], [R * 0.7, 0], [R, s.h * 0.7], [R, s.h], [R * 0.72, s.h], [R * 0.66, s.h - 0.1], [0, s.h - 0.1]], { seg: 48, crease: 40 });
      else { b.slot('stone').box(0, 0, 0, R * 2, s.h - 0.1, R * 2, { r: 0.006 }); for (const [x, z, w, d] of [[0, 1, 2, 0.4], [0, -1, 2, 0.4], [1, 0, 0.4, 1.2], [-1, 0, 0.4, 1.2]] as const) b.box(x * R * 0.8, s.h - 0.1, z * R * 0.8, w * R, 0.1, d * R, { r: 0.006 }); }
      b.slot('rock'); for (let i = 0; i < 26; i++) { const a = i * 2.4, q = R * 0.56 * Math.sqrt((i + 0.5) / 26); b.ellipsoid(Math.cos(a) * q, s.h - 0.08, Math.sin(a) * q, 0.05, 0.035, 0.045, 7); }
      b.slot('flame'); for (let i = 0; i < 16; i++) { const a = i * 2.4, q = R * 0.36 * Math.sqrt((i + 0.5) / 16); b.lathe(Math.cos(a) * q, s.h - 0.06, Math.sin(a) * q, [[0, 0], [0.028, 0.06], [0.018, 0.17], [0, 0.34 - q * 0.5]], { seg: 5, crease: 80 }); }
    },
    plan: (k, s) => { const R = Math.min(s.w, s.d) / 2; if (s.str('shape') === 'round') k.circle(0, 0, R).circle(0, 0, R * 0.7); else k.rect(0, 0, 2 * R, 2 * R).rect(0, 0, 1.2 * R, 1.2 * R); },
  },
  {
    id: 'gate', name: 'Entrance gate', group: 'Outdoor', tags: ['gate', 'driveway', 'boundary', 'compound'], outdoor: true,
    size: [3.6, 0.12, 1.8], min: [0.8, 0.05, 0.9], max: [8.0, 0.4, 3.2], cost: 68000, materials: { frame: 'black-metal', infill: 'cladding-cedar', post: 'stucco-white', handle: 'brass' }, parts: { frame: 'Frame', infill: 'Infill', post: 'Posts', handle: 'Handle' },
    options: { style: choice('Style', [['slats', 'Level wooden slats'], ['bars', 'Upright bars'], ['panel', 'Solid panels'], ['classic', 'Classic ironwork']]), leaves: number('Leaves', 2, 1, 4), posts: toggle('Posts', true) },
    build: (b, s) => {
      const st = s.str('style');
      const pw = s.on('posts') ? 0.35 : 0;
      if (pw) for (const k of [-1, 1]) { b.slot('post').box(k * (s.w / 2 + pw / 2), 0, 0, pw, s.h + 0.22, pw, { r: 0.004 }).box(k * (s.w / 2 + pw / 2), s.h + 0.22, 0, pw + 0.08, 0.06, pw + 0.08, { r: 0.006 }); }
      const n = s.num('leaves');
      const w = s.w / n;
      const f = 0.05;
      for (let i = 0; i < n; i++) {
        const x = -s.w / 2 + w * (i + 0.5), y = 0.06, h = s.h - y;
        b.slot('frame');
        for (const k of [-1, 1]) b.box(x + k * (w / 2 - f / 2 - 0.004), y, 0, f, h, f, { r: 0.003, upright: true });
        b.box(x, y, 0, w - 2 * f, f, f, { r: 0.003 }).box(x, y + h - f, 0, w - 2 * f, f, f, { r: 0.003 });
        const iw = w - 2 * f - 0.008, ih = h - 2 * f;
        if (st === 'slats') { const m = Math.round(ih / 0.115); b.slot('infill'); for (let q = 0; q < m; q++) b.box(x, y + f + (ih * (q + 0.5)) / m - 0.046, 0, iw, 0.092, 0.024, { r: 0.002 }); }
        else if (st === 'panel') { b.slot('infill').box(x, y + f, 0, iw, ih, 0.02); b.slot('frame'); for (const q of [0.33, 0.66]) b.box(x, y + h * q, 0, iw, 0.02, 0.035); }
        else {
          const m = Math.round(iw / 0.115);
          for (let q = 1; q < m; q++) { const bx = x - iw / 2 + (iw * q) / m; const top = st === 'classic' ? 0.1 + 0.18 * Math.sin((Math.PI * (q / m)) / 1) : 0; b.box(bx, y + f, 0, 0.018, ih + top, 0.018); if (st === 'classic') b.lathe(bx, y + f + ih + top, 0, [[0.009, 0], [0.018, 0.02], [0, 0.075]], { seg: 6, crease: 30 }); }
          if (st === 'classic') { b.box(x, y + h * 0.42, 0, iw, 0.03, 0.03); for (let q = 0; q < m - 1; q += 2) { const cx = x - iw / 2 + (iw * (q + 1)) / m; b.tube(Array.from({ length: 14 }, (_, e) => { const a = (e / 14) * Math.PI * 2; return [cx + Math.cos(a) * 0.05, y + h * 0.42 + 0.085 + Math.sin(a) * 0.05, 0] as Vec3; }), 0.006, { seg: 5, closed: true }); } }
        }
      }
      b.slot('handle'); for (const k of n > 1 ? [-1, 1] : [1]) b.box(n > 1 ? k * 0.09 : s.w / 2 - 0.1, s.h * 0.45, 0.045, 0.02, 0.36, 0.02, { r: 0.004 });
    },
    plan: (k, s) => { const n = s.num('leaves'); const pw = 0.35; if (s.on('posts')) for (const q of [-1, 1]) k.with({ weight: 0.35 }).rect(q * (s.w / 2 + pw / 2), 0, pw, pw); k.with({ weight: 0.3 }).line(-s.w / 2, 0, s.w / 2, 0); if (n === 2) { k.with({ weight: 0.13 }).arc(-s.w / 2, 0, s.w / 2, 0, 90).arc(s.w / 2, 0, s.w / 2, 90, 180); } },
  },
  {
    id: 'mailbox', name: 'Letter box', group: 'Outdoor', tags: ['gate', 'entrance', 'post'], outdoor: true, mount: 'surface', z: 0,
    size: [0.32, 0.18, 1.2], min: [0.2, 0.1, 0.25], max: [0.5, 0.4, 1.5], cost: 3200, materials: { body: 'gunmetal', post: 'teak' }, parts: { body: 'Box', post: 'Post' },
    build: (b, s) => { b.slot('post').box(0, 0, 0, 0.09, s.h - 0.3, 0.09, { r: 0.004 }); b.slot('body').box(0, s.h - 0.3, 0, s.w, 0.3, s.d, { r: 0.008, seg: 2 }).box(0, s.h - 0.07, s.d / 2 + 0.004, s.w * 0.7, 0.02, 0.012, { r: 0.002 }); },
    plan: rectPlan,
  },
  {
    id: 'stepping-stones', name: 'Stepping stones', group: 'Outdoor', tags: ['path', 'garden', 'paving'], outdoor: true, flat: true,
    size: [3.0, 0.8, 0.04], min: [0.6, 0.3, 0.01], max: [14.0, 2.0, 0.1], cost: 5200, materials: { stone: 'slate' }, parts: { stone: 'Stones' }, options: { shape: choice('Shape', [['slab', 'Slabs'], ['round', 'Rounds'], ['crazy', 'Natural']]) },
    build: (b, s) => { const st = s.str('shape'); const p = Math.max(0.42, Math.min(0.8, s.d * 0.8)); const n = Math.max(1, Math.round(s.w / p)); b.slot('stone'); for (let i = 0; i < n; i++) { const x = -s.w / 2 + (s.w * (i + 0.5)) / n; const z = st === 'slab' ? 0 : ((i % 2) - 0.5) * s.d * 0.16; if (st === 'slab') b.box(x, 0, 0, (s.w / n) * 0.82, s.h, s.d, { r: 0.006 }); else b.plate(Array.from({ length: 22 }, (_, q) => { const a = (q / 22) * Math.PI * 2; const r = st === 'round' ? 1 : 1 + 0.12 * Math.sin(a * 3 + i) + 0.07 * Math.sin(a * 5 + i * 2.3); return { x: x + Math.cos(a) * r * (s.w / n) * 0.42, y: -z + Math.sin(a) * r * s.d * 0.4 }; }), [], 0, s.h, { smooth: true }); } },
    plan: (k, s) => { const p = Math.max(0.42, Math.min(0.8, s.d * 0.8)); const n = Math.max(1, Math.round(s.w / p)); k.with({ weight: 0.15 }); for (let i = 0; i < n; i++) { const x = -s.w / 2 + (s.w * (i + 0.5)) / n; if (s.str('shape') === 'slab') k.rect(x, 0, (s.w / n) * 0.82, s.d); else k.ellipse(x, (i % 2 ? -1 : 1) * s.d * 0.08, (s.w / n) * 0.42, s.d * 0.4); } },
  },
  {
    id: 'hammock', name: 'Hammock', group: 'Outdoor', tags: ['garden', 'balcony', 'relax'], outdoor: true,
    size: [3.0, 1.1, 1.1], min: [2.2, 0.8, 0.9], max: [4.0, 1.5, 1.6], cost: 7800, materials: { cloth: 'cotton-cream', frame: 'teak', rope: 'jute' }, parts: { cloth: 'Cloth', frame: 'Stand', rope: 'Rope' },
    build: (b, s) => {
      const L = s.w / 2;
      b.slot('frame').tube(Array.from({ length: 21 }, (_, i) => { const t = i / 10 - 1; return [t * L * 0.98, 0.06 + (s.h - 0.06) * Math.abs(t) ** 2.4, 0] as Vec3; }), 0.035, { seg: 10 }); for (const k of [-1, 1]) b.box(k * L * 0.42, 0, 0, 0.09, 0.07, s.d, { r: 0.006 });
      const f = (u: number, v: number, o: number): Vec3 => { const t = u * 2 - 1; const w = s.d * 0.42 * (1 - 0.72 * t ** 4); const q = (v - 0.5) * 2; return [t * L * 0.72, 0.42 + (s.h - 0.62) * t * t * 0.9 + 0.13 * q * q + o, q * w]; };
      b.slot('cloth').surface(36, 10, (u, v) => f(u, 1 - v, 0.004), (u, v) => ({ x: u * 2.4, y: v })).surface(36, 10, (u, v) => f(u, 1 - v, -0.004), (u, v) => ({ x: u * 2.4, y: v }), { back: true });
      b.slot('rope'); for (const k of [-1, 1]) for (let i = 0; i < 7; i++) { const p = f(k < 0 ? 0 : 1, i / 6, 0); b.rod(p, [k * L * 0.96, s.h - 0.05, 0], 0.004, 5); }
    },
    plan: (k, s) => { k.ellipse(0, 0, s.w * 0.36, s.d * 0.42).line(-s.w / 2, 0, s.w / 2, 0); },
  },
  {
    id: 'pool-ladder', name: 'Pool ladder', group: 'Outdoor', tags: ['pool', 'steel'], outdoor: true,
    size: [0.5, 0.7, 0.85], min: [0.4, 0.5, 0.6], max: [0.8, 1.0, 1.2], cost: 14500, materials: { metal: 'steel' }, parts: { metal: 'Steel' },
    build: (b, s) => { for (const k of [-1, 1]) { const x = k * (s.w / 2 - 0.02); b.slot('metal').tube([[x, 0, -s.d / 2 + 0.03], [x, s.h * 0.7, -s.d / 2 + 0.05], [x, s.h, -s.d * 0.16], [x, s.h * 0.86, s.d * 0.2], [x, 0, s.d / 2 - 0.05], [x, -1.0, s.d / 2 - 0.05]], 0.02, { seg: 12 }); b.cylinder(x, 0, -s.d / 2 + 0.03, 0.045, 0.012, { seg: 18 }); } for (let i = 0; i < 3; i++) b.box(0, -0.25 - i * 0.28, s.d / 2 - 0.05, s.w - 0.06, 0.02, 0.08, { r: 0.004 }); },
    plan: rectPlan,
  },
];

export const SERVICES: ItemDef[] = [
  {
    id: 'ac-outdoor', name: 'AC outdoor unit', group: 'Services', tags: ['ac', 'condenser', 'balcony', 'roof'], outdoor: true, mount: 'surface', z: 0,
    size: [0.85, 0.35, 0.6], min: [0.6, 0.25, 0.45], max: [1.2, 0.5, 1.5], cost: 0, materials: { body: 'plastic-white', grille: 'plastic-black', fan: 'gunmetal' }, parts: { body: 'Body', grille: 'Grille' },
    build: (b, s) => {
      b.slot('body').box(0, 0.05, 0, s.w, s.h - 0.05, s.d, { r: 0.008 }); for (const k of [-1, 1]) b.slot('grille').box(k * s.w * 0.36, 0, 0, 0.06, 0.05, s.d);
      const r = Math.min(s.w * 0.32, s.h * 0.4); b.group((g) => { g.move(-s.w * 0.12, 0.05 + (s.h - 0.05) / 2, s.d / 2 + 0.001).rotX(90); g.slot('grille').cylinder(0, 0, 0, r, 0.004, { seg: 40 }); g.slot('body'); for (let i = 1; i < 7; i++) g.lathe(0, 0.004, 0, [[(r * i) / 7, 0.006], [(r * i) / 7 + 0.003, 0.006], [(r * i) / 7 + 0.003, 0], [(r * i) / 7, 0], [(r * i) / 7, 0.006]], { seg: 30, crease: 20 }); for (let i = 0; i < 8; i++) g.group((q) => q.rotY(i * 45).box(r / 2, 0.006, 0, r, 0.005, 0.004)); });
      b.slot('grille'); for (let i = 0; i < 9; i++) b.box(s.w * 0.36, 0.1 + ((s.h - 0.16) * i) / 9, s.d / 2 + 0.002, s.w * 0.16, 0.012, 0.004);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13 }).circle(-s.w * 0.12, 0, s.d * 0.36); },
  },
  {
    id: 'water-tank', name: 'Water tank', group: 'Services', tags: ['roof', 'overhead tank', 'plumbing'], outdoor: true, mount: 'surface', z: 0,
    size: [1.1, 1.1, 1.3], min: [0.6, 0.6, 0.7], max: [2.4, 2.4, 2.6], cost: 9500, materials: { body: 'plastic-black', trim: 'gunmetal' }, parts: { body: 'Tank', trim: 'Pipes' },
    build: (b, s) => {
      const r = Math.min(s.w, s.d) / 2, h = s.h; const prof: [number, number][] = [[0, 0], [r, 0]]; for (let i = 1; i <= 8; i++) { const y = h * 0.84 * (i / 8); prof.push([r, y - 0.045], [r * 0.965, y - 0.03], [r * 0.965, y - 0.012], [r, y]); } prof.push([r * 0.9, h * 0.89], [r * 0.4, h * 0.95], [r * 0.4, h * 0.985], [r * 0.36, h], [0, h]);
      b.slot('body').lathe(0, 0, 0, prof, { seg: 44, crease: 40 }); b.slot('trim').rod([r * 0.9, 0.1, 0], [r + 0.2, 0.1, 0], 0.025, 12).rod([r + 0.2, 0.1, 0], [r + 0.2, -0.1, 0], 0.025, 12);
    },
    plan: (k, s) => { k.circle(0, 0, s.w / 2).circle(0, 0, s.w * 0.2); },
  },
  {
    id: 'solar-heater', name: 'Solar water heater', group: 'Services', tags: ['roof', 'solar', 'hot water'], outdoor: true, mount: 'surface', z: 0,
    size: [1.6, 1.9, 1.35], min: [1.0, 1.4, 1.0], max: [3.2, 2.4, 1.8], cost: 32000, materials: { tank: 'steel', frame: 'aluminium', core: 'plastic-black' }, parts: { tank: 'Tank', core: 'Tubes', frame: 'Frame' },
    build: (b, s) => {
      const y1 = s.h - 0.24, z1 = -s.d / 2 + 0.24, z0 = s.d / 2 - 0.05, y0 = 0.16;
      b.slot('tank').group((g) => g.move(-s.w / 2, y1, z1).rotZ(-90).lathe(0, 0, 0, [[0, 0], [0.18, 0.015], [0.23, 0.05], [0.23, s.w - 0.05], [0.18, s.w - 0.015], [0, s.w]], { seg: 32, crease: 40 }));
      const n = Math.round(s.w / 0.085); b.slot('core'); for (let i = 0; i < n; i++) { const x = -s.w / 2 + (s.w * (i + 0.5)) / n; b.rod([x, y1 - 0.08, z1 + 0.18], [x, y0, z0], 0.027, 10); }
      b.slot('frame').box(0, y0 - 0.03, z0, s.w, 0.05, 0.07); for (const k of [-1, 1]) { const x = k * (s.w / 2 - 0.06); b.bar([x, 0, z0], [x, y1 - 0.2, z1 + 0.12], 0.035).bar([x, 0, z1 - 0.12], [x, y1 - 0.1, z1], 0.035).bar([x, 0.03, z1 - 0.12], [x, 0.03, z0], 0.035); }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).rect(0, s.d / 2 - 0.24, s.w, 0.46); const n = Math.round(s.w / 0.17); k.with({ weight: 0.13 }); for (let i = 1; i < n; i++) k.line(-s.w / 2 + (s.w * i) / n, -s.d / 2, -s.w / 2 + (s.w * i) / n, s.d / 2 - 0.47); },
  },
  {
    id: 'lift', name: 'Home lift', group: 'Services', tags: ['elevator', 'lift', 'luxury', 'access'],
    size: [1.5, 1.5, 2.5], min: [1.0, 1.0, 2.2], max: [2.4, 2.4, 14.0], front: 1.0, cost: 850000, materials: { frame: 'steel', glass: 'glass', cab: 'walnut', floor: 'marble-nero', glow: 'bulb', panel: 'black-metal' }, parts: { frame: 'Shaft frame', glass: 'Glass', cab: 'Car', floor: 'Floor' }, light: { lumens: 600, kelvin: 3500 },
    options: { glass: toggle('Glass shaft', true) },
    build: (b, s) => {
      const p = 0.06, w = s.w, d = s.d, h = s.h; b.slot('frame'); for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * (w / 2 - p / 2), 0, z * (d / 2 - p / 2), p, h, p, { r: 0.003, upright: true });
      const n = Math.max(1, Math.round(h / 2.6)); for (let i = 0; i <= n; i++) { const y = (Math.min(h - p, (h * i) / n)); for (const k of [-1, 1]) b.box(0, y, k * (d / 2 - p / 2), w - 2 * p, p, p * 0.8).box(k * (w / 2 - p / 2), y, 0, p * 0.8, p, d - 2 * p); }
      if (s.on('glass')) { b.slot('glass').box(0, p, -d / 2 + p / 2, w - 2 * p, h - 2 * p, 0.012); for (const k of [-1, 1]) b.box(k * (w / 2 - p / 2), p, 0, 0.012, h - 2 * p, d - 2 * p); } else { b.slot('cab').box(0, p, -d / 2 + p / 2, w - 2 * p, h - 2 * p, 0.02); for (const k of [-1, 1]) b.box(k * (w / 2 - p / 2), p, 0, 0.02, h - 2 * p, d - 2 * p); }
      b.slot('floor').box(0, 0.0, 0, w - 0.2, 0.04, d - 0.24); b.slot('cab').box(0, 2.16, 0, w - 0.2, 0.05, d - 0.24).box(0, 0.04, -d / 2 + 0.14, w - 0.2, 2.12, 0.02).box(-w / 2 + 0.11, 0.04, 0, 0.02, 2.12, d - 0.26); b.slot('glow').box(0, 2.152, 0, w - 0.5, 0.008, d - 0.6); b.slot('frame').rod([-w / 2 + 0.2, 0.92, -d / 2 + 0.19], [w / 2 - 0.14, 0.92, -d / 2 + 0.19], 0.014, 10); b.slot('panel').box(-w / 2 + 0.125, 1.05, 0.1, 0.012, 0.36, 0.12, { r: 0.002 });
      for (const k of [-1, 1]) b.slot('frame').box(k * w * 0.21, 0.02, d / 2 - 0.05, w * 0.41, 2.1, 0.03, { r: 0.002 });
      b.box(0, 2.12, d / 2 - 0.05, w - 2 * p, 0.12, 0.05);
    },
    plan: (k, s) => { k.with({ weight: 0.35 }).rect(0, 0, s.w, s.d); k.with({ weight: 0.18 }).rect(0, 0, s.w - 0.24, s.d - 0.28).line(-s.w / 2 + 0.12, -s.d / 2 + 0.14, s.w / 2 - 0.12, s.d / 2 - 0.14).line(-s.w / 2 + 0.12, s.d / 2 - 0.14, s.w / 2 - 0.12, -s.d / 2 + 0.14); },
  },
  {
    id: 'ev-charger', name: 'EV charger', group: 'Services', tags: ['garage', 'car', 'electric'], mount: 'wall', z: 1.1, outdoor: true,
    size: [0.26, 0.14, 0.38], min: [0.18, 0.1, 0.25], max: [0.4, 0.2, 0.6], cost: 45000, materials: { body: 'plastic-black', trim: 'plastic-white', glow: 'bulb' }, parts: { body: 'Body', trim: 'Face' },
    build: (b, s) => { b.slot('body').box(0, 0, 0, s.w, s.h, s.d, { r: 0.02, seg: 3 }); b.slot('trim').box(0, s.h * 0.44, s.d / 2 - 0.004, s.w * 0.8, s.h * 0.46, 0.01, { r: 0.004 }); b.slot('glow').box(0, s.h * 0.36, s.d / 2 - 0.001, s.w * 0.5, 0.008, 0.006); b.slot('body').tube([[s.w * 0.3, 0.03, 0.02], [s.w * 0.34, -0.4, 0.05], [0, -0.62, 0.07], [-s.w * 0.4, -0.4, 0.05], [-s.w * 0.3, 0.1, 0.05]], 0.011, { seg: 8 }); },
    plan: rectPlan,
  },
  {
    id: 'inverter', name: 'Battery and inverter', group: 'Services', tags: ['utility', 'power', 'backup', 'solar'],
    size: [0.6, 0.35, 0.9], min: [0.4, 0.25, 0.5], max: [1.2, 0.6, 1.5], cost: 58000, materials: { body: 'plastic-white', trim: 'plastic-black', glow: 'bulb' }, parts: { body: 'Body', trim: 'Trim' },
    build: (b, s) => { b.slot('trim').box(0, 0, 0, s.w - 0.04, 0.04, s.d - 0.04); b.slot('body').box(0, 0.04, 0, s.w, s.h - 0.04, s.d, { r: 0.02, seg: 3 }); b.slot('trim').box(0, s.h * 0.72, s.d / 2 - 0.002, s.w * 0.36, s.h * 0.12, 0.006, { r: 0.002 }); },
    plan: rectPlan,
  },
  {
    id: 'cctv', name: 'Security camera', group: 'Services', tags: ['security', 'camera', 'gate'], mount: 'wall', z: 2.6, outdoor: true,
    size: [0.09, 0.22, 0.1], min: [0.06, 0.12, 0.06], max: [0.2, 0.4, 0.2], cost: 3200, materials: { body: 'plastic-white', lens: 'appliance-black' }, parts: { body: 'Body' },
    build: (b, s) => { b.slot('body').box(0, 0, -s.d / 2 + 0.01, s.w * 0.7, s.h, 0.02, { r: 0.003 }).rod([0, s.h * 0.6, -s.d / 2 + 0.02], [0, s.h * 0.6, -s.d * 0.2], 0.01, 10); b.group((g) => { g.move(0, s.h * 0.55, 0).rotX(100); g.slot('body').cylinder(0, -s.d * 0.3, 0, s.w * 0.42, s.d * 0.72, { seg: 24, bevel: 0.003 }); g.slot('lens').cylinder(0, s.d * 0.42, 0, s.w * 0.33, 0.003, { seg: 20 }); }); },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13, dash: [1, 1] }).line(0, -s.d / 2, -0.4, -1).line(0, -s.d / 2, 0.4, -1); },
  },
  {
    id: 'utility-sink', name: 'Utility sink', group: 'Services', tags: ['utility', 'balcony', 'laundry', 'wash'],
    size: [0.6, 0.5, 0.86], min: [0.4, 0.4, 0.7], max: [1.2, 0.6, 1.0], front: 0.6, cost: 9500, materials: { sink: 'granite-grey', legs: 'steel', tap: 'chrome' }, parts: { sink: 'Sink', legs: 'Legs', tap: 'Tap' },
    build: (b, s) => { const h = 0.26, t = 0.03, y = s.h - h; b.slot('sink'); for (const k of [-1, 1]) b.box(k * (s.w / 2 - t / 2), y, 0, t, h, s.d, { r: 0.003 }).box(0, y, k * (s.d / 2 - t / 2), s.w - 2 * t, h, t, { r: 0.003 }); b.box(0, y, 0, s.w - 2 * t, t, s.d - 2 * t); b.slot('legs'); legs(b, s.w, s.d, y, 'square', 0.03, 0.015); tap(b, 0, s.h, -s.d / 2 + 0.015, 0.24, 0.16); },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).rect(0, 0, s.w - 0.06, s.d - 0.06, 0.03).circle(0, 0, 0.02); },
  },
];

export const LEISURE: ItemDef[] = [
  {
    id: 'pool-table', name: 'Pool table', group: 'Leisure', tags: ['billiards', 'snooker', 'games room', 'luxury'],
    size: [2.5, 1.4, 0.8], min: [1.9, 1.05, 0.75], max: [3.8, 2.1, 0.88], front: 1.5, cost: 165000, materials: { wood: 'walnut', cloth: 'velvet-emerald', pocket: 'leather-black', ball: 'paint:#f4f1e8:gloss', ball2: 'paint:#c0392b:gloss', ball3: 'paint:#e0b02a:gloss', trim: 'brass' }, parts: { wood: 'Frame', cloth: 'Cloth', pocket: 'Pockets' },
    build: (b, s) => {
      const y = s.h - 0.04, r = 0.13; b.slot('wood'); for (const x of [-1, 1]) for (const z of [-1, 1]) b.lathe(x * (s.w / 2 - 0.26), 0, z * (s.d / 2 - 0.24), [[0, 0], [0.06, 0], [0.05, 0.06], [0.075, 0.2], [0.05, 0.42], [0.085, 0.52], [0.085, y - 0.18]], { seg: 24, crease: 50 });
      b.box(0, y - 0.2, 0, s.w - 0.16, 0.18, s.d - 0.16, { r: 0.006 }); b.slot('cloth').box(0, y - 0.05, 0, s.w - 2 * r, 0.05, s.d - 2 * r);
      b.slot('wood'); for (const k of [-1, 1]) { b.box(k * (s.w / 2 - r / 2), y - 0.05, 0, r, 0.09, s.d, { r: 0.012, seg: 2 }).box(0, y - 0.05, k * (s.d / 2 - r / 2), s.w - 2 * r, 0.09, r, { r: 0.012, seg: 2 }); } b.slot('cloth'); for (const k of [-1, 1]) b.box(k * (s.w / 2 - r - 0.02), y, 0, 0.04, 0.03, s.d - 2 * r - 0.14, { r: 0.006 }).box(-k * s.w * 0.22, y, s.d / 2 - r - 0.02, s.w * 0.36, 0.03, 0.04, { r: 0.006 }).box(-k * s.w * 0.22, y, -s.d / 2 + r + 0.02, s.w * 0.36, 0.03, 0.04, { r: 0.006 });
      b.slot('pocket'); for (const x of [-1, 0, 1]) for (const z of [-1, 1]) b.cylinder(x * (s.w / 2 - r), y - 0.02, z * (s.d / 2 - r + (x ? 0 : 0.03)), 0.062, 0.064, { seg: 20 });
      for (let i = 0; i < 5; i++) for (let q = 0; q <= i; q++) b.slot((i + q) % 2 ? 'ball2' : 'ball3').ellipsoid(s.w * 0.2 + i * 0.05, y + 0.028, (q - i / 2) * 0.058, 0.028, 0.028, 0.028, 14); b.slot('ball').ellipsoid(-s.w * 0.24, y + 0.028, 0.03, 0.028, 0.028, 0.028, 16);
      b.slot('wood').rod([-s.w * 0.3, y + 0.05, -s.d * 0.3], [s.w * 0.24, y + 0.06, s.d * 0.38], 0.009, 9);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.06).rect(0, 0, s.w - 0.26, s.d - 0.26); for (const x of [-1, 0, 1]) for (const y of [-1, 1]) k.circle(x * (s.w / 2 - 0.13), y * (s.d / 2 - 0.13), 0.05); },
  },
  {
    id: 'table-tennis', name: 'Table tennis', group: 'Leisure', tags: ['games room', 'ping pong', 'terrace'],
    size: [2.74, 1.525, 0.76], min: [2.0, 1.1, 0.68], max: [2.74, 1.525, 0.8], front: 1.8, cost: 24000, materials: { top: 'paint:#1f4e79:matt', line: 'plastic-white', legs: 'gunmetal', net: 'plastic-black' }, parts: { top: 'Top', legs: 'Legs' },
    build: (b, s) => { b.slot('top').box(0, s.h - 0.025, 0, s.w, 0.025, s.d, { r: 0.002 }); b.slot('line'); for (const k of [-1, 1]) b.box(0, s.h, k * (s.d / 2 - 0.01), s.w, 0.001, 0.02).box(k * (s.w / 2 - 0.01), s.h, 0, 0.02, 0.001, s.d); b.box(0, s.h, 0, s.w, 0.001, 0.004); b.slot('net').box(0, s.h, 0, 0.003, 0.15, s.d + 0.24); b.slot('legs'); for (const x of [-1, 1]) { for (const z of [-1, 1]) b.bar([x * s.w * 0.36, 0, z * s.d * 0.38], [x * s.w * 0.3, s.h - 0.03, z * s.d * 0.38], 0.035); b.box(x * s.w * 0.33, 0.3, 0, 0.03, 0.03, s.d * 0.76); } },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13 }).line(-s.w / 2, 0, s.w / 2, 0); k.with({ weight: 0.3 }).line(0, -s.d / 2 - 0.12, 0, s.d / 2 + 0.12); },
  },
  {
    id: 'treadmill', name: 'Treadmill', group: 'Leisure', tags: ['gym', 'fitness', 'running'],
    size: [0.85, 1.75, 1.35], min: [0.65, 1.3, 1.1], max: [1.0, 2.1, 1.6], front: 0.8, cost: 62000, materials: { body: 'plastic-black', belt: 'rubber', metal: 'gunmetal', screen: 'screen' }, parts: { body: 'Body', metal: 'Frame', belt: 'Belt' },
    build: (b, s) => { b.slot('body').box(0, 0.03, 0, s.w - 0.06, 0.13, s.d, { r: 0.02, seg: 2 }); b.slot('belt').box(0, 0.16, 0.06, s.w - 0.3, 0.006, s.d - 0.26); b.slot('metal'); for (const k of [-1, 1]) { b.bar([k * (s.w / 2 - 0.05), 0.1, -s.d / 2 + 0.3], [k * (s.w / 2 - 0.05), s.h - 0.16, -s.d / 2 + 0.12], 0.05, 0.08); b.tube([[k * (s.w / 2 - 0.05), s.h - 0.2, -s.d / 2 + 0.14], [k * (s.w / 2 - 0.05), s.h - 0.26, -s.d / 2 + 0.4], [k * (s.w / 2 - 0.05), s.h - 0.36, -s.d / 2 + 0.6]], 0.02, { seg: 10 }); } b.slot('body').group((g) => { g.move(0, s.h - 0.2, -s.d / 2 + 0.12).rotX(-32); g.box(0, 0, 0, s.w, 0.26, 0.05, { r: 0.012, seg: 2 }); g.slot('screen').quad([-0.16, 0.07, 0.0255], [0.16, 0.07, 0.0255], [0.16, 0.23, 0.0255], [-0.16, 0.23, 0.0255], [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]); }); },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.04).with({ weight: 0.13 }).rect(0, -0.06, s.w - 0.3, s.d - 0.3); },
  },
  {
    id: 'exercise-bike', name: 'Exercise bike', group: 'Leisure', tags: ['gym', 'fitness', 'cycle'],
    size: [0.55, 1.2, 1.25], min: [0.45, 0.9, 1.0], max: [0.7, 1.4, 1.5], front: 0.5, cost: 28000, materials: { body: 'plastic-black', metal: 'gunmetal', wheel: 'steel', seat: 'leather-black' }, parts: { body: 'Body', metal: 'Frame', wheel: 'Flywheel', seat: 'Saddle' },
    build: (b, s) => { b.slot('metal'); for (const z of [-1, 1]) b.box(0, 0.02, z * (s.d / 2 - 0.05), s.w, 0.06, 0.08, { r: 0.01 }); b.bar([0, 0.06, -s.d / 2 + 0.05], [0, 0.06, s.d / 2 - 0.05], 0.06); b.bar([0, 0.08, 0.08], [0, s.h * 0.72, 0.26], 0.06).bar([0, 0.3, 0.1], [0, 0.55, -s.d * 0.26], 0.06).bar([0, 0.08, -s.d * 0.3], [0, s.h * 0.86, -s.d * 0.34], 0.06); b.slot('wheel').group((g) => g.move(0, 0.34, -s.d * 0.26).rotZ(90).lathe(0, -0.03, 0, [[0, 0], [0.25, 0], [0.26, 0.02], [0.26, 0.04], [0.25, 0.06], [0, 0.06]], { seg: 40, crease: 40 })); b.slot('seat').cushion(0, s.h * 0.72, 0.28, 0.2, 0.06, 0.28, { puff: 0.02, r: 0.028 }); b.slot('body').rod([-0.22, s.h * 0.88, -s.d * 0.32], [0.22, s.h * 0.88, -s.d * 0.32], 0.016, 10); for (const k of [-1, 1]) b.tube([[k * 0.22, s.h * 0.88, -s.d * 0.32], [k * 0.23, s.h * 0.92, -s.d * 0.42], [k * 0.21, s.h * 0.96, -s.d * 0.46]], 0.016, { seg: 9 }); b.group((g) => g.move(0, s.h * 0.92, -s.d * 0.36).rotX(-30).box(0, 0, 0, 0.18, 0.1, 0.02, { r: 0.006 })); b.slot('metal'); for (const k of [-1, 1]) { b.rod([k * 0.07, 0.3, 0.1], [k * 0.07, 0.3 + k * 0.16, 0.14], 0.012, 9).box(k * 0.13, 0.29 + k * 0.16, 0.14, 0.1, 0.022, 0.07, { r: 0.004 }); } },
    plan: (k, s) => { k.rect(0, 0, 0.18, s.d, 0.05).line(-s.w / 2, s.d / 2 - 0.05, s.w / 2, s.d / 2 - 0.05).line(-s.w / 2, -s.d / 2 + 0.05, s.w / 2, -s.d / 2 + 0.05); },
  },
  {
    id: 'gym-rack', name: 'Dumbbell rack', group: 'Leisure', tags: ['gym', 'weights', 'fitness'],
    size: [1.3, 0.5, 0.8], min: [0.8, 0.4, 0.5], max: [2.4, 0.7, 1.2], front: 0.9, cost: 34000, materials: { metal: 'gunmetal', weight: 'rubber', grip: 'chrome' }, parts: { metal: 'Rack', weight: 'Weights', grip: 'Handles' },
    build: (b, s) => { b.slot('metal'); for (const k of [-1, 1]) { b.bar([k * (s.w / 2 - 0.03), 0, s.d / 2 - 0.04], [k * (s.w / 2 - 0.03), s.h, -s.d / 2 + 0.05], 0.05); b.box(k * (s.w / 2 - 0.03), 0, 0, 0.05, 0.04, s.d); } for (let r = 0; r < 2; r++) { const y = 0.24 + r * (s.h - 0.4), z = s.d * 0.18 - r * s.d * 0.34; for (const q of [-0.09, 0.09]) b.slot('metal').group((g) => g.move(0, y - q * 0.4, z + q).box(0, 0, 0, s.w - 0.06, 0.02, 0.04)); const n = Math.round(s.w / 0.22); for (let i = 0; i < n; i++) { const x = -s.w / 2 + 0.06 + ((s.w - 0.12) * (i + 0.5)) / n; const k = 0.045 + 0.018 * (i / n) + 0.012 * r; b.group((g) => { g.move(x, y + 0.075, z).rotX(90 - 22); g.slot('grip').cylinder(0, -0.06, 0, 0.014, 0.12, { seg: 10 }); g.slot('weight').cylinder(0, 0.05, 0, k, 0.075, { seg: 6, bevel: 0.006 }).cylinder(0, -0.125, 0, k, 0.075, { seg: 6, bevel: 0.006 }); }); } } },
    plan: rectPlan,
  },
  {
    id: 'yoga-mat', name: 'Yoga mat', group: 'Leisure', tags: ['gym', 'meditation', 'yoga'], flat: true,
    size: [0.65, 1.8, 0.012], min: [0.5, 1.5, 0.004], max: [1.2, 2.2, 0.03], cost: 1200, materials: { mat: 'linen-sage' }, parts: { mat: 'Mat' }, build: (b, s) => { b.slot('mat').box(0, 0, 0, s.w, s.h, s.d, { r: 0.003 }); }, plan: rectPlan,
  },
  {
    id: 'piano', name: 'Piano', group: 'Leisure', tags: ['music', 'living', 'luxury', 'grand piano'],
    size: [1.5, 1.6, 1.0], min: [1.4, 0.55, 0.95], max: [1.6, 2.7, 1.3], front: 0.9, cost: 480000, materials: { body: 'appliance-black', keys: 'plastic-white', black: 'plastic-black', metal: 'brass-polished', seat: 'leather-black' }, parts: { body: 'Case', keys: 'Keys', metal: 'Metal', seat: 'Stool' }, options: { style: choice('Type', [['grand', 'Grand'], ['upright', 'Upright']]), stool: toggle('Stool', true) },
    build: (b, s) => {
      const keys = (y: number, z: number) => { const n = 52, kw = (s.w - 0.2) / n; b.slot('keys'); for (let i = 0; i < n; i++) b.box(-s.w / 2 + 0.1 + kw * (i + 0.5), y, z, kw * 0.94, 0.012, 0.145, { r: 0.001 }); b.slot('black'); for (let i = 0; i < n - 1; i++) if (![2, 6].includes(i % 7)) b.box(-s.w / 2 + 0.1 + kw * (i + 1), y + 0.01, z - 0.026, kw * 0.55, 0.012, 0.092, { r: 0.001 }); };
      if (s.str('style') === 'upright') { const z0 = -s.d / 2, bd = Math.min(0.4, s.d * 0.6); b.slot('body').box(0, 0, z0 + bd / 2, s.w, s.h * 1.18, bd, { r: 0.006 }).box(0, 0.6, z0 + bd + 0.12, s.w, 0.08, 0.24, { r: 0.006 }); for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.03), 0, z0 + bd + 0.18, 0.06, 0.72, 0.06, { r: 0.006 }).box(k * (s.w / 2 - 0.04), 0.68, z0 + bd + 0.12, 0.08, 0.08, 0.24, { r: 0.006 }); keys(0.685, z0 + bd + 0.13); b.slot('body').group((g) => g.move(0, 0.84, z0 + bd + 0.01).rotX(-8).box(0, 0, 0, s.w * 0.6, 0.26, 0.012)); }
      else {
        const zf = s.d / 2, zb = -s.d / 2, w = s.w; const side: Vec2[] = [{ x: -w / 2, y: -zf }, { x: w / 2, y: -zf }, { x: w / 2, y: -zf + s.d * 0.42 }, { x: w * 0.42, y: -zf + s.d * 0.58 }, { x: w * 0.2, y: -zf + s.d * 0.7 }, { x: w * 0.08, y: -zf + s.d * 0.86 }, { x: -w * 0.04, y: -zb - 0.03 }, { x: -w * 0.2, y: -zb }, { x: -w * 0.42, y: -zb - 0.02 }, { x: -w / 2, y: -zb - 0.1 }];
        b.slot('body').plate(side, [], 0.62, 0.05); const inner = side.map((p) => ({ x: p.x * 0.94, y: p.y * 0.96 + (p.y < -zf + 0.05 ? 0.28 : 0) })); b.plate(side, [[...inner].reverse()], 0.67, 0.26); b.slot('metal').plate(inner, [], 0.67, 0.06);
        b.slot('body').group((g) => { g.move(-w / 2, 0.94, 0).rotZ(32).move(w / 2, 0, 0); g.plate(side.map((p) => ({ x: p.x, y: Math.max(p.y, -zf + 0.3) })), [], 0, 0.022); }); b.bar([w * 0.36, 0.92, -0.05], [w * 0.2, 1.38, -0.05], 0.014);
        for (const [x, z] of [[-w * 0.4, zf - 0.26], [w * 0.4, zf - 0.26], [-w * 0.16, -s.d / 2 + 0.3]] as const) b.slot('body').lathe(x, 0, z, [[0, 0], [0.03, 0], [0.03, 0.06], [0.045, 0.1], [0.075, 0.5], [0.08, 0.62]], { seg: 20, crease: 45 }); b.box(0, 0.67, zf - 0.13, w - 0.12, 0.02, 0.2); for (const k of [-1, 1]) b.box(k * (w / 2 - 0.05), 0.67, zf - 0.13, 0.1, 0.1, 0.26, { r: 0.006 }); keys(0.7, zf - 0.11); b.slot('metal'); for (const k of [-0.05, 0, 0.05]) b.box(k, 0.05, zf - 0.3, 0.018, 0.012, 0.09, { r: 0.004 }); b.slot('body').box(0, 0.04, zf - 0.36, 0.2, 0.58, 0.05);
      }
      if (s.on('stool')) { b.slot('seat').cushion(0, 0.42, s.d / 2 + 0.42, 0.66, 0.08, 0.34, { puff: 0.01, r: 0.03 }); b.slot('body'); b.group((g) => { g.move(0, 0, s.d / 2 + 0.42); legs(g, 0.66, 0.34, 0.43, 'taper', 0.05, 0.016); }); }
    },
    plan: (k, s) => { if (s.str('style') === 'upright') { k.rect(0, s.d * 0.2, s.w, s.d * 0.6).rect(0, -s.d * 0.2, s.w, 0.22); } else { const w = s.w, d = s.d; k.path([{ x: -w / 2, y: -d / 2 }, { x: w / 2, y: -d / 2 }, { x: w / 2, y: -d * 0.08 }, { x: w * 0.42, y: d * 0.08 }, { x: w * 0.2, y: d * 0.2 }, { x: w * 0.08, y: d * 0.36 }, { x: -w * 0.04, y: d * 0.47 }, { x: -w * 0.2, y: d / 2 }, { x: -w * 0.42, y: d * 0.48 }, { x: -w / 2, y: d * 0.4 }], true); k.with({ weight: 0.13 }).line(-w / 2, -d / 2 + 0.22, w / 2, -d / 2 + 0.22); } if (s.on('stool')) k.rect(0, -s.d / 2 - 0.42, 0.66, 0.34, 0.03); },
  },
  {
    id: 'guitar', name: 'Guitar on a stand', group: 'Leisure', tags: ['music', 'living', 'bedroom'],
    size: [0.42, 0.35, 1.05], min: [0.3, 0.25, 0.8], max: [0.5, 0.45, 1.15], cost: 9500, materials: { body: 'maple', side: 'mahogany', metal: 'black-metal' }, parts: { body: 'Top', side: 'Sides and neck', metal: 'Stand' },
    build: (b, s) => { b.group((g) => { g.move(0, 0.14, 0.02).rotX(-14); const h = s.h - 0.16; const w = 0.38; const out: Vec2[] = Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; const y = Math.sin(a), k = 0.5 + 0.09 * Math.cos(2 * a + Math.PI) - 0.06 * y - 0.05 * Math.exp(-((y - 0.25) ** 2) / 0.03); return { x: Math.cos(a) * w * k * 1.0, y: h * 0.25 + y * h * 0.25 }; }); g.slot('side').extrude(out, [], -0.05, 0.09, { smooth: true }); g.slot('body').extrude(out, [arc(0, h * 0.31, 0.048, 0, 360, 24).slice(0, -1).reverse()], 0.0, 0.006); g.slot('metal').extrude(arc(0, h * 0.31, 0.05, 0, 360, 24).slice(0, -1), [], -0.004, 0.002); g.slot('side').box(0, h * 0.42, 0.004, 0.05, h * 0.5, 0.022, { r: 0.004 }).box(0, h * 0.91, 0, 0.07, h * 0.09, 0.014, { r: 0.004 }).box(0, h * 0.14, 0.006, 0.14, 0.02, 0.012, { r: 0.002 }); g.slot('metal'); for (let i = 0; i < 6; i++) g.box(-0.018 + i * 0.0072, h * 0.15, 0.017, 0.0008, h * 0.77, 0.0008); }); b.slot('metal'); for (const k of [-1, 1]) b.rod([0, 0.44, -0.12], [k * 0.17, 0, 0.12], 0.009, 8).rod([k * 0.08, 0.2, 0.0], [k * 0.08, 0.15, 0.1], 0.009, 8); b.rod([0, 0.44, -0.12], [0, 0, -0.17], 0.009, 8); },
    plan: (k, s) => { k.rect(0, 0, s.w * 0.9, 0.12, 0.05); },
  },
  {
    id: 'play-tent', name: 'Play tent', group: 'Kids', tags: ['kids', 'nursery', 'teepee'],
    size: [1.2, 1.2, 1.6], min: [0.9, 0.9, 1.2], max: [1.8, 1.8, 2.1], cost: 5600, materials: { cloth: 'cotton-cream', pole: 'pine', inside: 'wool-oat', cushion: 'linen-blue' }, parts: { cloth: 'Cloth', pole: 'Poles', cushion: 'Cushion' },
    build: (b, s) => { const x = s.w / 2 - 0.04, z = s.d / 2 - 0.04, h = s.h * 0.86; const c: Vec3[] = [[-x, 0.01, z], [x, 0.01, z], [x, 0.01, -z], [-x, 0.01, -z]]; const t: Vec3[] = c.map(([a, , q]) => [a * 0.07, h, q * 0.07] as Vec3); b.slot('pole'); for (let i = 0; i < 4; i++) b.rod([c[i]![0] * 1.04, 0, c[i]![2] * 1.04], [-c[i]![0] * 0.13, s.h, -c[i]![2] * 0.13], 0.014, 9); b.slot('cloth'); for (let i = 1; i < 4; i++) { const a = c[i]!, e = c[(i + 1) % 4]!, f = t[(i + 1) % 4]!, g = t[i]!; b.quad(a, e, f, g).quad(a, g, f, e); } const a = c[0]!, e = c[1]!, f = t[1]!, g = t[0]!; const m = (p: Vec3, q: Vec3, k: number): Vec3 => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k]; const top = m(m(a, e, 0.5), m(g, f, 0.5), 0.72); for (const [p, q, r2] of [[a, m(a, e, 0.2), g], [e, m(a, e, 0.8), f]] as const) { b.quad(p, q, top, r2).quad(p, r2, top, q); } b.quad(g, top, f, f).quad(g, f, top, top); b.slot('inside').box(0, 0, 0, s.w - 0.12, 0.03, s.d - 0.12, { r: 0.01 }); pillow(b, 0.1, 0.04, -s.d * 0.24, 0.34, -30, 12); },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).line(-s.w / 2, -s.d / 2, s.w / 2, s.d / 2).line(-s.w / 2, s.d / 2, s.w / 2, -s.d / 2); },
  },
  {
    id: 'toy-storage', name: 'Toy shelf', group: 'Kids', tags: ['kids', 'storage', 'nursery', 'playroom'],
    size: [1.2, 0.35, 0.9], min: [0.6, 0.28, 0.5], max: [2.0, 0.45, 1.4], front: 0.5, cost: 12500, materials: { body: 'birch-ply', bin1: 'paint:#8fb7c9:satin', bin2: 'paint:#e6b84f:satin', bin3: 'paint:#d98a6a:satin', bin4: 'paint:#9bb48a:satin' }, parts: { body: 'Shelf', bin1: 'First bins', bin2: 'Second bins', bin3: 'Third bins', bin4: 'Fourth bins' },
    build: (b, s) => { const nx = Math.max(2, Math.round(s.w / 0.38)), ny = Math.max(2, Math.round(s.h / 0.32)), t = 0.02; b.slot('body'); for (let i = 0; i <= nx; i++) b.box(-s.w / 2 + t / 2 + ((s.w - t) * i) / nx, 0, 0, t, s.h, s.d, { r: 0.002 }); for (let j = 0; j <= ny; j++) b.box(0, ((s.h - t) * j) / ny, 0, s.w - 0.002, t, s.d - 0.002); b.box(0, 0, -s.d / 2 + 0.004, s.w, s.h, 0.008); const cw = (s.w - t) / nx, ch = (s.h - t) / ny; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const q = (i * 2 + j * 3) % 5; if (q === 4) { b.slot('bin2').ellipsoid(-s.w / 2 + cw * (i + 0.5), ch * j + t + 0.08, 0.02, 0.08, 0.08, 0.08, 18); continue; } b.slot(`bin${q + 1}`).box(-s.w / 2 + t / 2 + cw * (i + 0.5), ch * j + t, 0.01, cw - t - 0.02, ch * 0.72, s.d - 0.05, { r: 0.012, seg: 2 }); } },
    plan: rectPlan,
  },
  {
    id: 'kids-table', name: 'Kids table and chairs', group: 'Kids', tags: ['kids', 'playroom', 'art'],
    size: [1.1, 1.1, 0.55], min: [0.8, 0.8, 0.45], max: [1.5, 1.5, 0.65], cost: 9800, materials: { top: 'paint:#f2efe8:satin', legs: 'birch-ply', seat: 'paint:#8fb7c9:satin', seat2: 'paint:#e6b84f:satin' }, parts: { top: 'Top', legs: 'Legs', seat: 'Seats', seat2: 'More seats' },
    build: (b, s) => { const r = Math.min(s.w, s.d) * 0.3; const h = s.h * 0.92; b.slot('top').lathe(0, h - 0.022, 0, [[0, 0], [r, 0], [r + 0.004, 0.01], [r, 0.022], [0, 0.022]], { seg: 40 }); b.slot('legs'); legs(b, r * 1.5, r * 1.5, h - 0.022, 'taper', 0.02, 0.018); for (let i = 0; i < 4; i++) { b.group((g) => { g.rotY(i * 90).move(0, 0, Math.min(s.w, s.d) / 2 - 0.15); g.slot(i % 2 ? 'seat' : 'seat2').box(0, 0.26, 0, 0.28, 0.022, 0.28, { r: 0.008, seg: 2 }).box(0, 0.3, 0.13, 0.27, 0.22, 0.018, { r: 0.006 }); g.slot('legs'); legs(g, 0.28, 0.28, 0.26, 'taper', 0.03, 0.012); }); } },
    plan: (k, s) => { k.circle(0, 0, Math.min(s.w, s.d) * 0.3); for (const [x, y] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) k.rect(x! * (s.w / 2 - 0.15), y! * (s.d / 2 - 0.15), 0.28, 0.28, 0.02); },
  },
  {
    id: 'swing-set', name: 'Garden swing set', group: 'Kids', tags: ['garden', 'play', 'swing', 'slide'], outdoor: true,
    size: [2.4, 1.6, 2.0], min: [1.6, 1.2, 1.6], max: [4.0, 2.2, 2.6], front: 1.5, cost: 18500, materials: { frame: 'pine', rope: 'jute', seat: 'paint:#d98a6a:satin' }, parts: { frame: 'Frame', rope: 'Rope', seat: 'Seats' }, options: { seats: number('Swings', 2, 1, 3) },
    build: (b, s) => { b.slot('frame'); for (const k of [-1, 1]) for (const z of [-1, 1]) b.bar([k * (s.w / 2 - 0.05), 0, z * (s.d / 2 - 0.05)], [k * (s.w / 2 - 0.16), s.h - 0.02, z * 0.03], 0.08); for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.09), s.h * 0.36, 0, 0.05, 0.07, s.d * 0.62); b.rod([-s.w / 2 + 0.02, s.h, 0], [s.w / 2 - 0.02, s.h, 0], 0.05, 16); const n = s.num('seats'); for (let i = 0; i < n; i++) { const x = -s.w * 0.36 + (s.w * 0.72 * (i + 0.5)) / n; b.slot('seat').box(x, 0.42, 0, 0.44, 0.03, 0.18, { r: 0.008, seg: 2 }); b.slot('rope'); for (const k of [-1, 1]) b.rod([x + k * 0.2, 0.43, 0], [x + k * 0.2, s.h - 0.04, 0], 0.008, 6); } },
    plan: (k, s) => { k.line(-s.w / 2, 0, s.w / 2, 0); for (const q of [-1, 1]) k.line(q * (s.w / 2 - 0.08), -s.d / 2, q * (s.w / 2 - 0.08), s.d / 2); const n = s.num('seats'); for (let i = 0; i < n; i++) k.rect(-s.w * 0.36 + (s.w * 0.72 * (i + 0.5)) / n, 0, 0.44, 0.18); },
  },
  {
    id: 'theatre-seats', name: 'Cinema seats', group: 'Leisure', tags: ['home theatre', 'recliner', 'movie', 'luxury'],
    size: [2.4, 0.95, 1.05], min: [1.0, 0.8, 0.95], max: [6.0, 1.2, 1.2], front: 0.9, cost: 165000, materials: { fabric: 'leather-black', base: 'gunmetal', wood: 'walnut' }, parts: { fabric: 'Upholstery', base: 'Base', wood: 'Cup holders' }, options: { seats: number('Seats', 3, 1, 8) },
    build: (b, s) => { const n = s.num('seats'); const aw = 0.17; const w = (s.w - aw * (n + 1)) / n; b.slot('base').box(0, 0, -0.03, s.w - 0.06, 0.05, s.d - 0.16); for (let i = 0; i <= n; i++) { const x = -s.w / 2 + aw / 2 + (w + aw) * i; b.slot('fabric').cushion(x, 0.05, 0.02, aw, 0.55, s.d - 0.08, { puff: 0.008, r: 0.04, seg: 5 }); b.slot('wood').cylinder(x, 0.606, s.d * 0.24, 0.046, 0.006, { seg: 24 }); b.slot('base').cylinder(x, 0.611, s.d * 0.24, 0.036, 0.002, { seg: 20 }); } for (let i = 0; i < n; i++) { const x = -s.w / 2 + aw + w / 2 + (w + aw) * i; b.slot('fabric').cushion(x, 0.06, s.d / 2 - 0.09, w - 0.006, 0.34, 0.13, { axis: 'z', puff: 0.02, r: 0.045 }).cushion(x, 0.3, 0.06, w - 0.006, 0.17, s.d * 0.62, { puff: 0.022, r: 0.05 }); b.group((g) => { g.move(x, 0.42, -s.d / 2 + 0.24).rotX(-13); g.cushion(0, 0, 0, w - 0.006, 0.36, 0.2, { axis: 'z', puff: 0.03, r: 0.06 }).cushion(0, 0.36, 0.01, w - 0.006, s.h - 0.8, 0.19, { axis: 'z', puff: 0.03, r: 0.06 }); }); } },
    plan: (k, s) => { const n = s.num('seats'); k.rect(0, 0, s.w, s.d, 0.06); k.with({ weight: 0.13 }); for (let i = 1; i < n; i++) k.line(-s.w / 2 + (s.w * i) / n, -s.d / 2, -s.w / 2 + (s.w * i) / n, s.d / 2); k.line(-s.w / 2, s.d / 2 - 0.26, s.w / 2, s.d / 2 - 0.26); },
  },
];
