import type { MeshBuilder } from '@/build/mesh';
import type { Sketch } from '@/drawings/prims';
import type { Vec3 } from '@/model/types';
import { type ItemDef, type Shape, choice, number, toggle } from './kit';

const lampPlan = (k: Sketch, s: Shape): void => {
  const r = Math.min(s.w, s.d) / 2;
  k.circle(0, 0, r).line(-r * 0.7, -r * 0.7, r * 0.7, r * 0.7).line(-r * 0.7, r * 0.7, r * 0.7, -r * 0.7);
};
const hungPlan = (k: Sketch, s: Shape): void => { k.with({ dash: [1.2, 0.8] }).circle(0, 0, Math.min(s.w, s.d) / 2); k.with({ weight: 0.15 }).line(-0.06, 0, 0.06, 0).line(0, -0.06, 0, 0.06); };

const bulb = (b: MeshBuilder, x: number, y: number, z: number, r: number, squash = 1): void => { b.slot('bulb').ellipsoid(x, y, z, r, r * squash, r, 10); };

/** Cord and canopy from the top of a hung lamp down to y. */
function cord(b: MeshBuilder, x: number, y: number, z: number, top: number, r = 0.0025): void {
  b.slot('metal').cylinder(x, y, z, r, top - y, { seg: 6 }).cylinder(x, top - 0.025, z, 0.05, 0.025, { seg: 24, bevel: 0.004 });
}

/** Thin shell of revolution, open at the bottom: outside and inside. */
function shell(b: MeshBuilder, x: number, y: number, z: number, profile: [number, number][], out: string, inn: string, seg = 40): void {
  b.slot(out).lathe(x, y, z, profile, { seg, crease: 45 });
  b.slot(inn).lathe(x, y, z, [...profile].reverse().map(([r, h]) => [Math.max(0, r - 0.003), h - (r < 0.01 ? 0.003 : 0)] as [number, number]), { seg, crease: 45 });
}

function pendantBody(b: MeshBuilder, st: string, x: number, y: number, z: number, r: number, h: number, cage = 0): void {
  if (st === 'dome') { shell(b, x, y, z, [[r, 0], [r * 0.985, h * 0.18], [r * 0.86, h * 0.48], [r * 0.6, h * 0.74], [r * 0.26, h * 0.9], [0.03, h * 0.94], [0.03, h]], 'shade', 'inner'); bulb(b, x, y + h * 0.4, z, Math.min(0.05, r * 0.3)); }
  else if (st === 'cone') { shell(b, x, y, z, [[r, 0], [r * 0.5, h * 0.62], [0.035, h * 0.9], [0.03, h]], 'shade', 'inner'); bulb(b, x, y + h * 0.35, z, Math.min(0.045, r * 0.28)); }
  else if (st === 'globe') { b.slot('glow').ellipsoid(x, y + r, z, r, r, r, 28); b.slot('metal').cylinder(x, y + 2 * r - 0.012, z, r * 0.24, 0.05, { seg: 20, bevel: 0.003 }); }
  else if (st === 'tube') { shell(b, x, y, z, [[r, 0], [r, h - 0.004], [0.012, h]], 'shade', 'inner', 28); bulb(b, x, y + h * 0.3, z, r * 0.7, 0.5); }
  else if (st === 'drum') {
    b.slot('linen').lathe(x, y, z, [[r, 0], [r, h]], { seg: 48 });
    b.lathe(x, y, z, [[r - 0.003, h], [r - 0.003, 0]], { seg: 48 });
    b.slot('metal');
    for (const q of [0.004, h - 0.008]) b.lathe(x, y + q, z, [[r + 0.001, -0.004], [r + 0.001, 0.006], [r - 0.005, 0.006], [r - 0.005, -0.004], [r + 0.001, -0.004]], { seg: 48, crease: 20 });
    for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; b.rod([x, y + h - 0.02, z], [x + Math.cos(a) * r, y + h - 0.02, z + Math.sin(a) * r], 0.003, 6); }
    bulb(b, x, y + h * 0.5, z, Math.min(0.05, r * 0.3));
  } else {
    // Woven cane: ribs and rings around a bulb.
    b.slot('weave');
    const belly = (t: number) => r * (0.36 + 0.64 * Math.sin(Math.PI * (0.12 + 0.76 * t)) ** 0.8);
    const n = cage || 28;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const pts: Vec3[] = [];
      for (let q = 0; q <= 7; q++) { const t = q / 7; pts.push([x + Math.cos(a) * belly(t), y + t * h, z + Math.sin(a) * belly(t)]); }
      b.tube(pts, 0.0032, { seg: 4, caps: false });
    }
    for (let q = 0; q <= 7; q++) { const t = q / 7; const pts: Vec3[] = []; for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2; pts.push([x + Math.cos(a) * belly(t), y + t * h, z + Math.sin(a) * belly(t)]); } b.tube(pts, 0.004, { seg: 5, closed: true }); }
    bulb(b, x, y + h * 0.5, z, Math.min(0.06, r * 0.28));
  }
}

const LAMP = { shade: 'black-metal', inner: 'white-metal', bulb: 'bulb', glow: 'bulb', metal: 'black-metal', linen: 'shade-linen', weave: 'bamboo', wood: 'oak', ceramic: 'ceramic-sand', glass: 'glass' };
const LAMP_PARTS = { shade: 'Shade', inner: 'Inside of the shade', metal: 'Metal', linen: 'Fabric shade', weave: 'Weave', wood: 'Wood', ceramic: 'Base', glow: 'Glowing glass', glass: 'Glass' };

export const LIGHTING: ItemDef[] = [
  {
    id: 'pendant', name: 'Pendant light', group: 'Lighting', tags: ['dining', 'hanging', 'kitchen', 'ceiling'], mount: 'ceiling',
    size: [0.45, 0.45, 1.1], min: [0.08, 0.08, 0.3], max: [1.4, 1.4, 4.0], cost: 6500, light: { lumens: 900, kelvin: 2700 },
    materials: LAMP, parts: LAMP_PARTS, options: { style: choice('Style', [['dome', 'Dome'], ['cone', 'Cone'], ['globe', 'Glass globe'], ['drum', 'Fabric drum'], ['weave', 'Woven cane'], ['tube', 'Slim cylinder']]), body: number('Shade height, cm', 28, 8, 90, 1) },
    build: (b, s) => {
      const st = s.str('style');
      const r = Math.min(s.w, s.d) / 2;
      const h = Math.min(s.h - 0.05, st === 'globe' ? 2 * r + 0.03 : s.num('body') / 100);
      pendantBody(b, st, 0, 0, 0, st === 'tube' ? Math.min(r, 0.05) : r, h);
      cord(b, 0, h - 0.01, 0, s.h);
    },
    plan: hungPlan,
  },
  {
    id: 'pendant-row', name: 'Row of pendants', group: 'Lighting', tags: ['island', 'dining', 'hanging', 'cluster'], mount: 'ceiling',
    size: [1.3, 0.3, 1.1], min: [0.4, 0.1, 0.3], max: [3.5, 1.2, 4.0], cost: 16500, light: { lumens: 1800, kelvin: 2700 },
    materials: LAMP, parts: LAMP_PARTS,
    options: { style: choice('Style', [['globe', 'Glass globes'], ['dome', 'Domes'], ['tube', 'Slim cylinders'], ['weave', 'Woven cane'], ['cone', 'Cones']]), count: number('How many', 3, 2, 9), stagger: toggle('Different heights', false) },
    build: (b, s) => {
      const n = s.num('count');
      const st = s.str('style');
      const r = Math.min(s.d / 2, (s.w / n) * 0.46);
      const h = st === 'globe' ? 2 * r + 0.03 : st === 'tube' ? 0.3 : r * 1.35;
      for (let i = 0; i < n; i++) {
        const x = -s.w / 2 + r + ((s.w - 2 * r) * i) / Math.max(1, n - 1);
        const up = s.on('stagger') ? ((i * 5) % 4) * 0.13 * Math.min(1, s.h) : 0;
        pendantBody(b, st, x, up, 0, st === 'tube' ? Math.min(r, 0.035) : r, h, 18);
        b.slot('metal').cylinder(x, up + h - 0.01, 0, 0.0025, s.h - up - h, { seg: 6 });
      }
      b.slot('metal').box(0, s.h - 0.025, 0, s.w * 0.9, 0.025, 0.07, { r: 0.004 });
    },
    plan: (k, s) => {
      const n = s.num('count');
      const r = Math.min(s.d / 2, (s.w / n) * 0.46);
      k.with({ dash: [1.2, 0.8] });
      for (let i = 0; i < n; i++) k.circle(-s.w / 2 + r + ((s.w - 2 * r) * i) / Math.max(1, n - 1), 0, r);
    },
  },
  {
    id: 'chandelier', name: 'Chandelier', group: 'Lighting', tags: ['living', 'dining', 'grand', 'luxury', 'crystal'], mount: 'ceiling',
    size: [0.9, 0.9, 1.1], min: [0.4, 0.4, 0.5], max: [2.6, 2.6, 6.0], cost: 68000, light: { lumens: 3600, kelvin: 2700 },
    materials: { ...LAMP, metal: 'brass', crystal: 'glass', shade: 'brass' }, parts: { ...LAMP_PARTS, crystal: 'Crystals' },
    options: { style: choice('Style', [['ring', 'Glowing rings'], ['classic', 'Arms with candles'], ['crystal', 'Crystal tiers'], ['sputnik', 'Sputnik'], ['bubble', 'Glass bubbles']]), count: number('Rings, tiers or arms', 3, 1, 12) },
    build: (b, s) => {
      const st = s.str('style');
      const R = Math.min(s.w, s.d) / 2;
      const n = s.num('count');
      if (st === 'ring') {
        const k = Math.min(n, 5);
        for (let i = 0; i < k; i++) {
          const r = R * (1 - i * 0.24);
          const y = k === 1 ? 0.02 : (s.h - 0.25) * (i / k) * 0.72 + 0.02;
          const seg = 48;
          b.slot('metal').lathe(0, y, 0, [[r, 0], [r, 0.045], [r - 0.022, 0.045], [r - 0.022, 0.012]], { seg, crease: 30 });
          b.slot('glow').lathe(0, y, 0, [[r - 0.022, 0.0], [r, 0.0]], { seg: 36 });
          b.slot('glow').lathe(0, y, 0, [[r - 0.022, 0.012], [r - 0.022, 0.0]], { seg: 36 });
          b.slot('metal');
          for (let q = 0; q < 3; q++) { const a = (q / 3) * Math.PI * 2 + i; b.rod([Math.cos(a) * (r - 0.011), y + 0.045, Math.sin(a) * (r - 0.011)], [Math.cos(a) * 0.05, s.h - 0.02, Math.sin(a) * 0.05], 0.0014, 5); }
        }
        b.cylinder(0, s.h - 0.03, 0, 0.12, 0.03, { seg: 32, bevel: 0.004 });
        return;
      }
      const body = Math.min(s.h * 0.72, R * 1.1);
      if (st === 'classic') {
        const arms = Math.max(5, n < 5 ? 6 : n);
        b.slot('metal').lathe(0, 0, 0, [[0, 0], [0.02, 0.01], [0.035, 0.04], [0.012, 0.07], [0.05, body * 0.2], [0.018, body * 0.34], [0.014, body * 0.6], [0.04, body * 0.68], [0.01, body * 0.76], [0.008, s.h - 0.03]], { seg: 24, crease: 60 });
        for (let i = 0; i < arms; i++) {
          const a = (i / arms) * Math.PI * 2;
          const c = Math.cos(a), q = Math.sin(a);
          const pts: Vec3[] = [];
          for (let j = 0; j <= 10; j++) { const t = j / 10; const r = 0.03 + (R - 0.05) * t; pts.push([c * r, body * 0.22 - Math.sin(t * Math.PI) * body * 0.17 + t ** 3 * body * 0.16, q * r]); }
          b.slot('metal').tube(pts, 0.0075, { seg: 8 });
          const top = pts[10]!;
          b.lathe(top[0], top[1], top[2], [[0, 0], [0.032, 0.012], [0.034, 0.018], [0.012, 0.016], [0, 0.016]], { seg: 18, crease: 50 });
          b.slot('candle').cylinder(top[0], top[1] + 0.016, top[2], 0.011, 0.085, { seg: 12 });
          b.slot('bulb').ellipsoid(top[0], top[1] + 0.125, top[2], 0.013, 0.028, 0.013, 8);
        }
        b.slot('metal').cylinder(0, s.h - 0.03, 0, 0.07, 0.03, { seg: 28, bevel: 0.006 });
        return;
      }
      if (st === 'crystal') {
        const tiers = Math.min(7, Math.max(2, n));
        b.slot('metal').cylinder(0, body, 0, 0.007, s.h - body, { seg: 8 }).cylinder(0, s.h - 0.03, 0, 0.1, 0.03, { seg: 32, bevel: 0.006 });
        for (let i = 0; i < tiers; i++) {
          const t = i / Math.max(1, tiers - 1);
          const r = R * (0.34 + 0.66 * Math.sin(Math.PI * (0.12 + 0.6 * t)));
          const y = body * (0.14 + 0.82 * t);
          b.slot('metal').lathe(0, y, 0, [[r, 0], [r, 0.014], [r - 0.012, 0.014], [r - 0.012, 0], [r, 0]], { seg: 40, crease: 20 });
          const beads = Math.round((2 * Math.PI * r) / 0.06);
          const len = body / tiers;
          for (let q = 0; q < beads; q++) {
            const a = (q / beads) * Math.PI * 2;
            const x = Math.cos(a) * (r - 0.006), z = Math.sin(a) * (r - 0.006);
            b.slot('crystal').lathe(x, y - len * 0.86, z, [[0, 0], [0.011, len * 0.2], [0.008, len * 0.6], [0, len * 0.84]], { seg: 5, crease: 10 });
          }
          for (let q = 0; q < 4; q++) { const a = (q / 4) * Math.PI * 2 + i * 0.6; b.slot('bulb').ellipsoid(Math.cos(a) * r * 0.55, y - 0.02, Math.sin(a) * r * 0.55, 0.014, 0.026, 0.014, 6); }
        }
        return;
      }
      const c: Vec3 = [0, body * 0.5, 0];
      b.slot('metal').ellipsoid(c[0], c[1], c[2], 0.06, 0.06, 0.06, 22).cylinder(0, c[1], 0, 0.007, s.h - c[1], { seg: 8 }).cylinder(0, s.h - 0.03, 0, 0.07, 0.03, { seg: 28, bevel: 0.005 });
      const arms = st === 'bubble' ? Math.max(7, n) : Math.max(12, n * 4);
      for (let i = 0; i < arms; i++) {
        const y = 1 - (2 * (i + 0.5)) / arms;
        const q = Math.sqrt(1 - y * y);
        const a = i * 2.39996;
        const l = (st === 'bubble' ? 0.62 + 0.3 * ((i * 7) % 5) / 5 : 0.82 + 0.16 * (i % 2)) * R;
        const p: Vec3 = [Math.cos(a) * q * l, c[1] + y * l * Math.min(1, (body * 0.5) / R), Math.sin(a) * q * l];
        b.slot('metal').rod(c, p, 0.0045, 7);
        if (st === 'bubble') { const r = R * (0.13 + 0.05 * (i % 3)); b.slot('crystal').ellipsoid(p[0], p[1], p[2], r, r, r, 22); b.slot('bulb').ellipsoid(p[0], p[1], p[2], 0.016, 0.016, 0.016, 6); }
        else b.slot('bulb').ellipsoid(p[0], p[1], p[2], 0.021, 0.021, 0.021, 8);
      }
    },
    plan: (k, s) => { hungPlan(k, s); k.with({ weight: 0.13, dash: [1.2, 0.8] }).circle(0, 0, Math.min(s.w, s.d) * 0.3); },
  },
  {
    id: 'ceiling-light', name: 'Ceiling light', group: 'Lighting', tags: ['bedroom', 'hall', 'flush', 'panel'], mount: 'ceiling',
    size: [0.45, 0.45, 0.09], min: [0.12, 0.12, 0.04], max: [1.5, 1.5, 0.3], cost: 3200, light: { lumens: 2200, kelvin: 3500 },
    materials: { ...LAMP, metal: 'white-metal', glow: 'bulb' }, parts: LAMP_PARTS,
    options: { style: choice('Style', [['disc', 'Disc'], ['panel', 'Square panel'], ['drum', 'Fabric drum'], ['bar', 'Long bar']]) },
    build: (b, s) => {
      const st = s.str('style');
      const r = Math.min(s.w, s.d) / 2;
      if (st === 'panel' || st === 'bar') { const d = st === 'bar' ? 0.07 : s.d; b.slot('metal').box(0, 0.006, 0, s.w, s.h - 0.006, d, { r: 0.004 }); b.slot('glow').box(0, 0, 0, s.w - 0.03, 0.006, d - 0.03); }
      else if (st === 'drum') { b.slot('linen').lathe(0, 0.004, 0, [[r, 0], [r, s.h - 0.01]], { seg: 48 }); b.slot('metal').cylinder(0, s.h - 0.01, 0, r * 0.96, 0.01, { seg: 40 }); b.slot('glow').cylinder(0, 0.008, 0, r - 0.006, 0.004, { seg: 28 }); }
      else { b.slot('metal').lathe(0, 0, 0, [[r * 0.93, 0.004], [r * 0.95, 0], [r, 0.01], [r, s.h], [0, s.h]], { seg: 48, crease: 40 }); b.slot('glow').lathe(0, 0.004, 0, [[0, 0], [r * 0.93, 0.002]], { seg: 28 }); }
    },
    plan: (k, s) => { k.with({ dash: [1.2, 0.8] }); if (['panel', 'bar'].includes(s.str('style'))) k.rect(0, 0, s.w, s.str('style') === 'bar' ? 0.07 : s.d); else k.circle(0, 0, Math.min(s.w, s.d) / 2); },
  },
  {
    id: 'track-light', name: 'Track with spots', group: 'Lighting', tags: ['gallery', 'kitchen', 'spot'], mount: 'ceiling',
    size: [1.6, 0.14, 0.2], min: [0.6, 0.1, 0.15], max: [5.0, 0.2, 0.4], cost: 8800, light: { lumens: 1800, kelvin: 3000 },
    materials: { ...LAMP }, parts: LAMP_PARTS, options: { count: number('Spots', 4, 1, 14), tilt: number('Tilt, degrees', 28, 0, 70, 1) },
    build: (b, s) => {
      b.slot('metal').box(0, s.h - 0.03, 0, s.w, 0.03, 0.036, { r: 0.002 });
      const n = s.num('count');
      for (let i = 0; i < n; i++) b.group((g) => {
        g.move(-s.w / 2 + (s.w * (i + 0.5)) / n, s.h - 0.03, 0);
        g.slot('metal').cylinder(0, -0.05, 0, 0.007, 0.05, { seg: 10 });
        g.move(0, -0.06, 0).rotX(-s.num('tilt'));
        g.slot('shade').lathe(0, -0.09, 0, [[0.03, 0], [0.032, 0.002], [0.032, 0.12], [0.024, 0.13], [0, 0.13]], { seg: 24, crease: 40 });
        g.slot('bulb').lathe(0, -0.086, 0, [[0, 0], [0.029, 0]], { seg: 12 });
      });
    },
    plan: (k, s) => { k.with({ dash: [1.2, 0.8] }).rect(0, 0, s.w, 0.04); const n = s.num('count'); for (let i = 0; i < n; i++) k.circle(-s.w / 2 + (s.w * (i + 0.5)) / n, 0, 0.035); },
  },
  {
    id: 'ceiling-fan', name: 'Ceiling fan', group: 'Lighting', tags: ['fan', 'bedroom', 'living', 'cooling'], mount: 'ceiling',
    size: [1.2, 1.2, 0.38], min: [0.6, 0.6, 0.25], max: [2.4, 2.4, 1.5], cost: 4800,
    materials: { metal: 'gunmetal', blade: 'walnut', bulb: 'bulb' }, parts: { metal: 'Motor and rod', blade: 'Blades', bulb: 'Light' },
    options: { blades: number('Blades', 3, 2, 8), lit: toggle('With light', false) },
    build: (b, s) => {
      const y = 0.09;
      const r = Math.min(s.w, s.d) / 2;
      b.slot('metal').lathe(0, 0, 0, [[0, 0.02], [0.07, 0.025], [0.1, 0.05], [0.105, 0.09], [0.095, 0.13], [0.05, 0.15], [0.014, 0.16], [0.012, s.h - 0.07], [0.055, s.h - 0.05], [0.06, s.h], [0, s.h]], { seg: 36, crease: 55 });
      if (s.on('lit')) b.slot('bulb').lathe(0, 0, 0, [[0, 0], [0.06, 0.008], [0.078, 0.028]], { seg: 18, crease: 70 });
      const n = s.num('blades');
      for (let i = 0; i < n; i++) b.group((g) => {
        g.move(0, y, 0).rotY((360 * i) / n + 12);
        g.slot('metal').bar([0.09, 0, 0], [0.2, 0, 0], 0.035, 0.006);
        g.slot('blade');
        const f = (u: number, v: number, o: number): Vec3 => {
          const x = 0.17 + u * (r - 0.17);
          const w = 0.075 + 0.05 * Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.1)) ** 0.7 - 0.045 * Math.max(0, u - 0.9) * 10;
          const z = (v - 0.5) * w;
          return [x, 0.008 - z * 0.2 + o, z];
        };
        g.surface(16, 4, (u, v) => f(u, 1 - v, 0.0035), (u, v) => ({ x: v * 0.12, y: u * r }));
        g.surface(16, 4, (u, v) => f(u, 1 - v, -0.0035), (u, v) => ({ x: v * 0.12, y: u * r }), { back: true });
      });
    },
    plan: (k, s) => {
      const r = Math.min(s.w, s.d) / 2;
      const n = s.num('blades');
      k.with({ dash: [1.2, 0.8] }).circle(0, 0, r);
      k.with({ weight: 0.15 }).circle(0, 0, 0.08);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2 + 0.2; k.line(Math.cos(a) * 0.08, Math.sin(a) * 0.08, Math.cos(a) * r, Math.sin(a) * r); }
    },
  },
  {
    id: 'floor-lamp', name: 'Floor lamp', group: 'Lighting', tags: ['living', 'reading', 'bedroom'],
    size: [0.45, 0.45, 1.6], min: [0.25, 0.25, 1.1], max: [2.0, 0.9, 2.2], cost: 8900, light: { lumens: 800, kelvin: 2700 },
    materials: { ...LAMP, metal: 'brass' }, parts: LAMP_PARTS,
    options: { style: choice('Style', [['drum', 'Straight with shade'], ['tripod', 'Wooden tripod'], ['arc', 'Arched'], ['globe', 'Globe'], ['reading', 'Reading lamp'], ['paper', 'Paper column']]) },
    build: (b, s) => {
      const st = s.str('style');
      const r = Math.min(s.w, s.d) / 2;
      if (st === 'paper') {
        b.slot('paper').lathe(0, 0.05, 0, Array.from({ length: 25 }, (_, i) => [r * 0.62 * (0.96 + 0.05 * (i % 2)), ((s.h - 0.06) * i) / 24] as [number, number]), { seg: 32, crease: 80 });
        b.slot('wood').box(0, 0, 0, r * 1.4, 0.05, r * 1.4, { r: 0.004 });
        for (const y of [0.35, 0.75]) bulb(b, 0, s.h * y, 0, 0.04);
        return;
      }
      if (st === 'arc') {
        const reach = Math.max(0.5, s.w - 0.4);
        const x0 = -s.w / 2 + 0.16;
        b.slot('wood').cylinder(x0, 0, 0, 0.16, 0.06, { seg: 40, bevel: 0.006 });
        const pts: Vec3[] = [];
        for (let i = 0; i <= 18; i++) { const a = Math.PI * 0.98 * (i / 18); pts.push([x0 + (reach / 2) * (1 - Math.cos(a)), 0.05 + (i === 0 ? 0 : (s.h - 0.06) * Math.min(1, Math.sin(Math.min(a, Math.PI / 2)) ** 0.8)) - (a > Math.PI / 2 ? (1 - Math.sin(a)) * s.h * 0.17 : 0), 0]); }
        b.slot('metal').tube(pts, 0.011, { seg: 12 });
        const e = pts[18]!;
        pendantBody(b, 'dome', e[0], e[1] - 0.24, 0, 0.17, 0.22);
        return;
      }
      if (st === 'reading') {
        b.slot('metal').cylinder(0, 0, 0, 0.13, 0.02, { seg: 36, bevel: 0.004 }).cylinder(0, 0.02, 0, 0.009, s.h - 0.12, { seg: 12 });
        b.rod([0, s.h - 0.12, 0], [0.24, s.h - 0.03, 0.02], 0.008, 10);
        b.group((g) => g.move(0.24, s.h - 0.03, 0.02).rotZ(24).rotX(-14).slot('metal').lathe(0, -0.16, 0, [[0.075, 0], [0.062, 0.08], [0.03, 0.14], [0.022, 0.18], [0, 0.18]], { seg: 28, crease: 45 }).slot('bulb').ellipsoid(0, -0.11, 0, 0.028, 0.028, 0.028, 8));
        return;
      }
      const sh = st === 'globe' ? 2 * r * 0.72 : 0.28;
      const top = s.h - sh;
      if (st === 'tripod') { for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.52; b.slot('wood').tube([[Math.cos(a) * 0.03, top + 0.02, Math.sin(a) * 0.03], [Math.cos(a) * r * 1.02, 0, Math.sin(a) * r * 1.02]], (t) => 0.016 - 0.005 * t, { seg: 12 }); } b.slot('metal').cylinder(0, top - 0.04, 0, 0.05, 0.02, { seg: 24 }).cylinder(0, top - 0.02, 0, 0.01, 0.14, { seg: 10 }); }
      else b.slot('metal').cylinder(0, 0, 0, 0.14, 0.018, { seg: 40, bevel: 0.004 }).cylinder(0, 0.018, 0, 0.009, top + 0.02, { seg: 12 });
      if (st === 'globe') b.slot('glow').ellipsoid(0, s.h - r * 0.72, 0, r * 0.72, r * 0.72, r * 0.72, 28);
      else {
        b.slot('linen').lathe(0, top, 0, [[r, 0], [r * 0.84, sh]], { seg: 44 }).lathe(0, top, 0, [[r * 0.84 - 0.003, sh], [r - 0.003, 0]], { seg: 44 });
        b.slot('metal'); for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; b.rod([0, top + sh * 0.8, 0], [Math.cos(a) * r * 0.87, top + sh * 0.8, Math.sin(a) * r * 0.87], 0.002, 5); }
        b.cylinder(0, top, 0, 0.006, sh * 0.8, { seg: 8 });
        bulb(b, 0, top + sh * 0.45, 0, 0.034);
      }
    },
    plan: (k, s) => { if (s.str('style') === 'arc') { k.circle(-s.w / 2 + 0.16, 0, 0.16).circle(s.w / 2 - 0.24, 0, 0.17).with({ weight: 0.15 }).line(-s.w / 2 + 0.16, 0, s.w / 2 - 0.24, 0); } else lampPlan(k, s); },
  },
  {
    id: 'table-lamp', name: 'Table lamp', group: 'Lighting', tags: ['bedside', 'desk', 'console'], mount: 'surface', z: 0.52,
    size: [0.32, 0.32, 0.5], min: [0.12, 0.12, 0.18], max: [0.6, 0.6, 0.95], cost: 4200, light: { lumens: 450, kelvin: 2700 },
    materials: { ...LAMP, metal: 'brass' }, parts: LAMP_PARTS,
    options: { style: choice('Style', [['ceramic', 'Ceramic base'], ['mushroom', 'Glass mushroom'], ['globe', 'Globe'], ['stick', 'Slim stem'], ['desk', 'Desk lamp'], ['wood', 'Turned wood']]) },
    build: (b, s) => {
      const st = s.str('style');
      const r = Math.min(s.w, s.d) / 2;
      const h = s.h;
      if (st === 'mushroom') { b.slot('glow').lathe(0, h * 0.52, 0, [[r, 0], [r * 0.97, h * 0.12], [r * 0.78, h * 0.3], [r * 0.4, h * 0.44], [0, h * 0.48]], { seg: 36, crease: 70 }).lathe(0, h * 0.52, 0, [[0, 0.004], [r, 0]], { seg: 36 }); b.slot('metal').lathe(0, 0, 0, [[0, 0], [r * 0.6, 0], [r * 0.62, 0.012], [r * 0.24, 0.05], [r * 0.18, h * 0.3], [r * 0.24, h * 0.52]], { seg: 32, crease: 60 }); return; }
      if (st === 'globe') { b.slot('glow').ellipsoid(0, h - r * 0.86, 0, r * 0.86, r * 0.86, r * 0.86, 26); b.slot('metal').cylinder(0, 0, 0, r * 0.55, Math.max(0.03, h - r * 1.66), { seg: 32, bevel: 0.004 }); return; }
      if (st === 'desk') {
        b.slot('shade').cylinder(-r * 0.4, 0, 0, 0.075, 0.018, { seg: 32, bevel: 0.004 });
        const p: Vec3 = [-r * 0.7, h * 0.62, 0];
        const q: Vec3 = [r * 0.5, h - 0.03, 0];
        b.rod([-r * 0.4, 0.018, 0], p, 0.007, 10).rod(p, q, 0.007, 10);
        b.group((g) => g.move(q[0], q[1], q[2]).rotZ(-16).slot('shade').lathe(0, -0.09, 0, [[0.062, 0], [0.05, 0.05], [0.022, 0.09], [0.016, 0.12], [0, 0.12]], { seg: 26, crease: 45 }).slot('bulb').ellipsoid(0, -0.06, 0, 0.022, 0.022, 0.022, 8));
        return;
      }
      const sh = h * 0.44;
      const top = h - sh;
      if (st === 'stick') b.slot('metal').cylinder(0, 0, 0, r * 0.5, 0.014, { seg: 32, bevel: 0.003 }).cylinder(0, 0.014, 0, 0.006, top + sh * 0.5, { seg: 10 });
      else if (st === 'wood') b.slot('wood').lathe(0, 0, 0, [[0, 0], [r * 0.5, 0], [r * 0.5, 0.02], [r * 0.2, 0.05], [r * 0.34, top * 0.36], [r * 0.16, top * 0.6], [r * 0.24, top * 0.76], [r * 0.08, top * 0.95], [0.006, top + 0.02]], { seg: 32, crease: 60 });
      else b.slot('ceramic').lathe(0, 0, 0, [[0, 0], [r * 0.4, 0], [r * 0.46, 0.012], [r * 0.6, top * 0.36], [r * 0.52, top * 0.7], [r * 0.2, top * 0.92], [r * 0.14, top], [0, top]], { seg: 36, crease: 65 });
      b.slot('metal').cylinder(0, top - 0.01, 0, 0.006, sh * 0.6, { seg: 8 });
      b.slot('linen').lathe(0, top, 0, [[r, 0], [r * 0.74, sh]], { seg: 40 }).lathe(0, top, 0, [[r * 0.74 - 0.002, sh], [r - 0.002, 0]], { seg: 40 });
      bulb(b, 0, top + sh * 0.42, 0, 0.026);
    },
    plan: lampPlan,
  },
  {
    id: 'wall-light', name: 'Wall light', group: 'Lighting', tags: ['sconce', 'hall', 'bedside', 'exterior', 'porch'], mount: 'wall', z: 1.75,
    size: [0.12, 0.16, 0.26], min: [0.06, 0.06, 0.08], max: [0.8, 0.5, 0.9], cost: 3400, light: { lumens: 500, kelvin: 2700 },
    materials: LAMP, parts: LAMP_PARTS,
    options: { style: choice('Style', [['updown', 'Up and down'], ['globe', 'Globe'], ['shade', 'Fabric shade'], ['lantern', 'Lantern'], ['bar', 'Slim bar'], ['picture', 'Picture light']]) },
    build: (b, s) => {
      const st = s.str('style');
      const back = -s.d / 2;
      if (st === 'updown') {
        const r = Math.min(s.w / 2, s.d / 2 - 0.02);
        b.slot('shade').lathe(0, 0, 0.02, [[r - 0.004, 0.006], [r, 0], [r, s.h], [r - 0.004, s.h - 0.006]], { seg: 28, crease: 30 });
        b.slot('bulb').lathe(0, 0.008, 0.02, [[0, 0], [r - 0.004, 0]], { seg: 12 }).lathe(0, s.h - 0.008, 0.02, [[r - 0.004, 0], [0, 0]], { seg: 12 });
        b.slot('shade').box(0, s.h / 2 - 0.04, back + 0.02, 0.05, 0.08, 0.04 + s.d * 0.2);
      } else if (st === 'globe') { const r = Math.min(s.w, s.d) * 0.46; b.slot('metal').group((g) => g.move(0, s.h * 0.4, back).rotX(90).cylinder(0, 0, 0, 0.045, 0.014, { seg: 24, bevel: 0.003 })); b.rod([0, s.h * 0.4, back + 0.01], [0, s.h * 0.4, back + r + 0.02], 0.007, 10).cylinder(0, s.h * 0.4 - 0.004, back + r + 0.02, 0.022, 0.02, { seg: 18 }); b.slot('glow').ellipsoid(0, s.h * 0.4 + r + 0.012, back + r + 0.02, r, r, r, 22); }
      else if (st === 'shade') { const r = s.w * 0.7; b.slot('metal').box(0, 0, back + 0.006, 0.07, s.h * 0.5, 0.012, { r: 0.003 }); b.tube([[0, 0.05, back + 0.01], [0, 0.02, back + 0.05], [0, 0.05, back + 0.09], [0, s.h * 0.5, back + 0.09]], 0.005, { seg: 8 }); b.slot('linen').lathe(0, s.h * 0.42, back + 0.09, [[r, 0], [r * 0.72, s.h * 0.58]], { seg: 32 }).lathe(0, s.h * 0.42, back + 0.09, [[r * 0.72 - 0.002, s.h * 0.58], [r - 0.002, 0]], { seg: 32 }); bulb(b, 0, s.h * 0.64, back + 0.09, 0.022); }
      else if (st === 'bar') { b.slot('metal').box(0, 0, back + 0.012, 0.022, s.h, 0.024, { r: 0.003 }); b.slot('glow').box(0, 0.01, back + 0.027, 0.014, s.h - 0.02, 0.006); }
      else if (st === 'picture') { b.slot('metal').box(0, 0, back + 0.006, 0.08, 0.03, 0.012); b.tube([[0, 0.015, back + 0.01], [0, 0.05, back + s.d * 0.5], [0, 0.03, back + s.d - 0.02]], 0.005, { seg: 8 }); b.rod([-s.w * 1.2, 0.03, back + s.d - 0.02], [s.w * 1.2, 0.03, back + s.d - 0.02], 0.014, 14); b.slot('glow').box(0, 0.012, back + s.d - 0.026, s.w * 2.2, 0.006, 0.014); }
      else {
        const w = Math.min(s.w, s.d - 0.03);
        const cz = 0.02;
        b.slot('metal').box(0, 0.0, cz, w, 0.012, w, { r: 0.002 }).box(0, s.h * 0.72, cz, w, 0.012, w, { r: 0.002 });
        for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(x! * (w / 2 - 0.005), 0.01, cz + z! * (w / 2 - 0.005), 0.008, s.h * 0.72, 0.008);
        b.lathe(0, s.h * 0.72 + 0.012, cz, [[w * 0.62, 0], [w * 0.2, s.h * 0.16], [0.01, s.h * 0.22], [0.012, s.h * 0.27], [0, s.h * 0.27]], { seg: 4, crease: 20 });
        b.slot('glass'); for (const k of [-1, 1]) { b.box(k * (w / 2 - 0.006), 0.012, cz, 0.003, s.h * 0.7, w - 0.02); b.box(0, 0.012, cz + k * (w / 2 - 0.006), w - 0.02, s.h * 0.7, 0.003); }
        b.slot('metal').box(0, s.h * 0.5, back + 0.006, 0.05, s.h * 0.3, 0.012).bar([0, s.h * 0.62, back], [0, s.h * 0.62, cz - w / 2], 0.012);
        bulb(b, 0, s.h * 0.34, cz, 0.024, 1.5);
      }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d); k.with({ weight: 0.13 }).line(-s.w / 2, -s.d / 2, s.w / 2, s.d / 2).line(-s.w / 2, s.d / 2, s.w / 2, -s.d / 2); },
  },
  {
    id: 'garden-light', name: 'Garden light', group: 'Lighting', tags: ['garden', 'path', 'bollard', 'driveway', 'exterior'], outdoor: true,
    size: [0.14, 0.14, 0.6], min: [0.05, 0.05, 0.12], max: [0.5, 0.5, 4.0], cost: 3600, light: { lumens: 400, kelvin: 2700 },
    materials: { ...LAMP, shade: 'gunmetal', metal: 'gunmetal' }, parts: LAMP_PARTS,
    options: { style: choice('Style', [['bollard', 'Bollard'], ['spike', 'Spike spot'], ['post', 'Lamp post'], ['orb', 'Glowing orb'], ['lantern', 'Standing lantern']]) },
    build: (b, s) => {
      const st = s.str('style');
      const r = Math.min(s.w, s.d) / 2;
      if (st === 'orb') { const q = Math.min(r * 2, s.h / 2); b.slot('glow').ellipsoid(0, q * 0.94, 0, q, q, q, 28); return; }
      if (st === 'spike') { b.slot('metal').cylinder(0, 0, 0, 0.008, s.h * 0.3, { seg: 8 }); b.group((g) => g.move(0, s.h * 0.3, 0).rotX(-35).slot('shade').lathe(0, 0, 0, [[0, -0.05], [0.032, -0.045], [0.034, 0.07], [0.03, 0.07]], { seg: 22, crease: 40 }).slot('bulb').lathe(0, 0.06, 0, [[0.03, 0], [0, 0]], { seg: 12 })); return; }
      if (st === 'post') {
        b.slot('metal').lathe(0, 0, 0, [[0, 0], [0.11, 0], [0.11, 0.05], [0.06, 0.12], [0.04, 0.3], [0.03, s.h * 0.86], [0.05, s.h * 0.87], [0.05, s.h * 0.88]], { seg: 24, crease: 40 });
        b.slot('glow').lathe(0, s.h * 0.88, 0, [[0.05, 0], [0.1, s.h * 0.04], [0.085, s.h * 0.09], [0.0, s.h * 0.095]], { seg: 24, crease: 60 });
        b.slot('metal').lathe(0, s.h * 0.97, 0, [[0.13, 0], [0.05, s.h * 0.02], [0, s.h * 0.03]], { seg: 24 });
        return;
      }
      if (st === 'lantern') {
        const w = r * 1.9;
        b.slot('metal').box(0, 0, 0, w, 0.02, w, { r: 0.002 }).box(0, s.h * 0.78, 0, w, 0.016, w, { r: 0.002 });
        for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.box(x! * (w / 2 - 0.007), 0.02, z! * (w / 2 - 0.007), 0.012, s.h * 0.77, 0.012);
        b.lathe(0, s.h * 0.78 + 0.016, 0, [[w * 0.66, 0], [w * 0.16, s.h * 0.13], [0, s.h * 0.15]], { seg: 4, crease: 20 });
        b.slot('candle').cylinder(0, 0.02, 0, w * 0.2, s.h * 0.3, { seg: 20, bevel: 0.004 });
        b.slot('bulb').ellipsoid(0, s.h * 0.3 + 0.045, 0, 0.009, 0.022, 0.009, 7);
        return;
      }
      b.slot('shade').cylinder(0, 0, 0, r, s.h * 0.78, { seg: 32, bevel: 0.002 }).cylinder(0, s.h * 0.9, 0, r, s.h * 0.1, { seg: 32, bevel: 0.004 });
      b.slot('glow').cylinder(0, s.h * 0.78, 0, r * 0.8, s.h * 0.12, { seg: 24, caps: false });
    },
    plan: lampPlan,
  },
  {
    id: 'string-lights', name: 'String lights', group: 'Lighting', tags: ['terrace', 'balcony', 'garden', 'party'], outdoor: true,
    size: [4.0, 0.1, 2.6], min: [1.0, 0.05, 1.5], max: [12.0, 0.3, 4.0], cost: 2200, light: { lumens: 600, kelvin: 2400 },
    materials: { metal: 'black-metal', bulb: 'bulb' }, parts: { metal: 'Wire', bulb: 'Bulbs' }, options: { spans: number('Swags', 2, 1, 6), poles: toggle('Poles', true) },
    build: (b, s) => {
      const n = s.num('spans');
      const w = s.w / n;
      for (let i = 0; i < n; i++) {
        const pts: Vec3[] = [];
        const x0 = -s.w / 2 + w * i;
        for (let q = 0; q <= 14; q++) { const t = q / 14; pts.push([x0 + t * w, s.h - 0.02 - 0.28 * 4 * t * (1 - t) * Math.min(1, w / 2.5), 0]); }
        b.slot('metal').tube(pts, 0.004, { seg: 5, caps: false });
        const m = Math.max(3, Math.round(w / 0.32));
        for (let q = 0; q < m; q++) { const t = (q + 0.5) / m; const y = s.h - 0.02 - 0.28 * 4 * t * (1 - t) * Math.min(1, w / 2.5); b.slot('metal').cylinder(x0 + t * w, y - 0.03, 0, 0.009, 0.03, { seg: 6 }); b.slot('bulb').ellipsoid(x0 + t * w, y - 0.055, 0, 0.02, 0.026, 0.02, 6); }
      }
      if (s.on('poles')) for (let i = 0; i <= n; i++) b.slot('metal').cylinder(-s.w / 2 + w * i, 0, 0, 0.016, s.h, { seg: 10 });
    },
    plan: (k, s) => { k.with({ dash: [0.4, 1.4], weight: 0.3 }).line(-s.w / 2, 0, s.w / 2, 0); },
  },
];
for (const d of LIGHTING) if (d.id === 'chandelier' || d.id === 'garden-light') d.materials.candle = 'paint:#f3ead6:satin';
for (const d of LIGHTING) if (d.id === 'floor-lamp') d.materials.paper = 'shade-paper';
