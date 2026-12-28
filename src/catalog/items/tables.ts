import { type MeshBuilder, arc, roundRect } from '@/build/mesh';
import type { Vec2 } from '@/model/types';
import { type ItemDef, type Shape, choice, front, legs, number, toggle } from './kit';

/** Table top with the outline of the chosen shape. */
function top(b: MeshBuilder, s: Shape, shape: string, y: number, t: number, slot = 'top'): void {
  b.slot(slot);
  if (shape === 'round') b.group((g) => g.scale(s.w, 1, s.d).lathe(0, y, 0, [[0, 0], [0.492, 0], [0.5, t * 0.3], [0.5, t * 0.8], [0.494, t], [0, t]], { seg: 56 }));
  else if (shape === 'oval') b.plate(superEllipse(s.w, s.d, 2.6), [], y, t, { smooth: true });
  else if (shape === 'organic') b.plate(pebble(s.w, s.d), [], y, t, { smooth: true });
  else if (shape === 'live') b.plate(liveEdge(s.w, s.d), [], y, t, { smooth: true });
  else b.box(0, y, 0, s.w, t, s.d, { r: Math.min(0.006, t / 3) });
}

export function superEllipse(w: number, d: number, n: number, steps = 56): Vec2[] {
  return Array.from({ length: steps }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    const c = Math.cos(a);
    const q = Math.sin(a);
    return { x: Math.sign(c) * Math.abs(c) ** (2 / n) * (w / 2), y: Math.sign(q) * Math.abs(q) ** (2 / n) * (d / 2) };
  });
}
function pebble(w: number, d: number): Vec2[] {
  return Array.from({ length: 60 }, (_, i) => {
    const a = (i / 60) * Math.PI * 2;
    const r = 1 + 0.1 * Math.sin(a * 2 + 0.6) + 0.05 * Math.sin(a * 3 + 2);
    return { x: (Math.cos(a) * r * w) / 2 / 1.1, y: (Math.sin(a) * r * d) / 2 / 1.1 };
  });
}
function liveEdge(w: number, d: number): Vec2[] {
  const out: Vec2[] = [];
  const wave = (x: number, p: number) => 0.022 * Math.sin(x * 3.1 + p) + 0.012 * Math.sin(x * 9.7 + p * 2) + 0.005 * Math.sin(x * 23 + p);
  for (let i = 0; i <= 40; i++) { const x = -w / 2 + (w * i) / 40; out.push({ x, y: -d / 2 + 0.03 + wave(x, 0.4) }); }
  for (let i = 0; i <= 40; i++) { const x = w / 2 - (w * i) / 40; out.push({ x, y: d / 2 - 0.03 + wave(x, 2.1) }); }
  return out;
}

const TOP_SHAPE = choice('Top', [['rect', 'Rectangular'], ['round', 'Round'], ['oval', 'Oval'], ['live', 'Live edge']]);

function outline(shape: string, w: number, d: number): Vec2[] {
  if (shape === 'round') return superEllipse(w, d, 2);
  if (shape === 'oval') return superEllipse(w, d, 2.6);
  if (shape === 'organic') return pebble(w, d);
  return roundRect(w, d, 0.02);
}

export const TABLES: ItemDef[] = [
  {
    id: 'dining-table', name: 'Dining table', group: 'Tables', tags: ['dining'],
    size: [1.8, 0.95, 0.75], min: [0.7, 0.7, 0.7], max: [3.6, 1.6, 0.8], front: 0.75, cost: 38000,
    materials: { top: 'oak', legs: 'oak', metal: 'black-metal' }, parts: { top: 'Top', legs: 'Base', metal: 'Metal' },
    options: { shape: TOP_SHAPE, base: choice('Base', [['legs', 'Four legs'], ['pedestal', 'Pedestal'], ['trestle', 'Trestle'], ['slab', 'Panel ends'], ['cross', 'Crossed metal'], ['fluted', 'Fluted drum']]) },
    build: (b, s) => {
      const shape = s.str('shape');
      const t = shape === 'live' ? 0.055 : 0.034;
      const y = s.h - t;
      top(b, s, shape, y, t);
      const base = s.str('base');
      b.slot('legs');
      if (base === 'pedestal') {
        const r = Math.min(s.w, s.d) * 0.3;
        const col = (x: number) => b.lathe(x, 0, 0, [[0, 0], [r, 0], [r, 0.018], [r * 0.5, 0.05], [0.055, 0.12], [0.05, y * 0.6], [0.07, y - 0.05], [0.14, y - 0.008], [0.14, y], [0, y]], { seg: 40, crease: 50 });
        if (s.w > s.d * 1.5) { col(-s.w * 0.24); col(s.w * 0.24); } else col(0);
      } else if (base === 'fluted') {
        const drum = (x: number, r: number) => {
          b.cylinder(x, 0, 0, r * 0.94, y, { seg: 40 });
          const n = Math.round((2 * Math.PI * r) / 0.036);
          for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            b.cylinder(x + Math.cos(a) * r * 0.95, 0.012, Math.sin(a) * r * 0.95, 0.017, y - 0.02, { seg: 10 });
          }
        };
        if (s.w > s.d * 1.5) { drum(-s.w * 0.25, s.d * 0.24); drum(s.w * 0.25, s.d * 0.24); } else drum(0, Math.min(s.w, s.d) * 0.27);
      } else if (base === 'trestle') {
        for (const k of [-1, 1]) {
          const x = k * (s.w / 2 - 0.26);
          b.box(x, 0, 0, 0.09, 0.06, s.d * 0.74, { r: 0.008 });
          b.box(x, y - 0.06, 0, 0.08, 0.06, s.d * 0.7, { r: 0.006 });
          b.box(x, 0.05, 0, 0.09, y - 0.1, 0.16, { r: 0.008 });
        }
        b.box(0, 0.26, 0, s.w - 0.5, 0.09, 0.045, { r: 0.006 });
      } else if (base === 'slab') {
        for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.2), 0, 0, 0.05, y, s.d * 0.76, { r: 0.004, upright: true });
        b.box(0, y - 0.14, 0, s.w - 0.42, 0.1, 0.035);
      } else if (base === 'cross') {
        b.slot('metal');
        for (const k of [-1, 1]) {
          const x = k * (s.w / 2 - 0.24);
          const z = s.d * 0.36;
          b.bar([x, 0.01, -z], [x, y - 0.01, z], 0.05, 0.022);
          b.bar([x, 0.01, z], [x, y - 0.01, -z], 0.05, 0.022);
          b.box(x, y - 0.012, 0, 0.06, 0.012, s.d * 0.8);
        }
        b.box(0, y / 2 - 0.02, 0, s.w - 0.48, 0.03, 0.03);
      } else {
        const inset = shape === 'round' || shape === 'oval' ? 0.16 : 0.05;
        legs(b, s.w * (shape === 'round' ? 0.82 : 0.96), s.d * (shape === 'round' ? 0.82 : 0.94), y, shape === 'rect' ? 'square' : 'taper', inset, 0.03);
        if (shape === 'rect' || shape === 'live') {
          b.box(0, y - 0.075, s.d / 2 - 0.09, s.w - 0.24, 0.075, 0.022);
          b.box(0, y - 0.075, -s.d / 2 + 0.09, s.w - 0.24, 0.075, 0.022);
          for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.09), y - 0.075, 0, 0.022, 0.075, s.d - 0.24);
        }
      }
    },
    plan: (k, s) => { k.path(outline(s.str('shape'), s.w, s.d), true); },
  },
  {
    id: 'coffee-table', name: 'Coffee table', group: 'Tables', tags: ['living', 'centre table'],
    size: [1.1, 0.6, 0.38], min: [0.45, 0.45, 0.28], max: [1.8, 1.2, 0.5], front: 0.35, cost: 14500,
    materials: { top: 'walnut', legs: 'black-metal', shelf: 'walnut', decor: 'ceramic-sand', book: 'cotton-cream' }, parts: { top: 'Top', legs: 'Legs', shelf: 'Shelf', decor: 'Bowl', book: 'Books' },
    options: { shape: choice('Top', [['rect', 'Rectangular'], ['round', 'Round'], ['oval', 'Oval'], ['organic', 'Pebble'], ['nest', 'Pair of rounds'], ['block', 'Solid block']]), shelf: toggle('Lower shelf', false), decor: toggle('Styled', true) },
    build: (b, s) => {
      const shape = s.str('shape');
      const t = 0.028;
      if (shape === 'nest') {
        const r = Math.min(s.w * 0.36, s.d / 2);
        const one = (x: number, z: number, q: number, h: number) => {
          b.slot('top').lathe(x, h - t, z, [[0, 0], [q - 0.004, 0], [q, 0.006], [q, t - 0.004], [q - 0.004, t], [0, t]], { seg: 48 });
          b.slot('legs');
          for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; b.rod([x + Math.cos(a) * q * 0.86, 0, z + Math.sin(a) * q * 0.86], [x + Math.cos(a) * q * 0.72, h - t, z + Math.sin(a) * q * 0.72], 0.009, 10); }
        };
        one(-s.w / 2 + r, 0, r, s.h);
        one(s.w / 2 - r * 0.72, s.d * 0.12, r * 0.72, s.h * 0.78);
      } else if (shape === 'block') {
        b.slot('top').box(0, 0.03, 0, s.w, s.h - 0.03, s.d, { r: 0.012, seg: 2, upright: true });
        b.slot('legs').box(0, 0, 0, s.w - 0.08, 0.03, s.d - 0.08);
      } else {
        top(b, s, shape, s.h - t, t);
        b.slot('legs');
        const k = shape === 'rect' ? 1 : 0.74;
        legs(b, s.w * k, s.d * k, s.h - t, shape === 'rect' ? 'square' : 'taper', 0.035, 0.013);
        if (s.on('shelf')) b.slot('shelf').box(0, s.h * 0.32, 0, s.w * k - 0.08, 0.018, s.d * k - 0.08, { r: 0.003 });
      }
      if (s.on('decor')) {
        const x = shape === 'nest' ? -s.w / 2 + Math.min(s.w * 0.36, s.d / 2) : -s.w * 0.18;
        b.slot('book').box(x, s.h, 0.03, 0.26, 0.028, 0.19, { r: 0.002 });
        b.slot('shelf').group((g) => g.move(x + 0.01, s.h + 0.028, 0.03).rotY(12).box(0, 0, 0, 0.22, 0.022, 0.16, { r: 0.002 }));
        b.slot('decor').lathe(x + (shape === 'nest' ? 0.02 : s.w * 0.4), shape === 'nest' ? s.h + 0.05 : s.h, -0.02, [[0, 0], [0.045, 0], [0.05, 0.008], [0.1, 0.05], [0.115, 0.075], [0.108, 0.075], [0.092, 0.05], [0.04, 0.016], [0, 0.014]], { seg: 32, crease: 60 });
      }
    },
    plan: (k, s) => {
      if (s.str('shape') === 'nest') {
        const r = Math.min(s.w * 0.36, s.d / 2);
        k.circle(-s.w / 2 + r, 0, r).circle(s.w / 2 - r * 0.72, -s.d * 0.12, r * 0.72);
      } else k.path(outline(s.str('shape'), s.w, s.d), true);
    },
  },
  {
    id: 'side-table', name: 'Side table', group: 'Tables', tags: ['living', 'end table'],
    size: [0.45, 0.45, 0.52], min: [0.3, 0.3, 0.35], max: [0.7, 0.7, 0.7], cost: 5600,
    materials: { top: 'marble-carrara', legs: 'brass' }, parts: { top: 'Top', legs: 'Base' },
    options: { style: choice('Style', [['drum', 'Pedestal'], ['tripod', 'Three legs'], ['cee', 'C-shaped'], ['stump', 'Wooden stump'], ['box', 'Two tier']]) },
    build: (b, s) => {
      const r = Math.min(s.w, s.d) / 2;
      const st = s.str('style');
      if (st === 'stump') { b.slot('top').lathe(0, 0, 0, [[0, 0], [r * 0.8, 0], [r * 0.95, 0.05], [r * 0.86, s.h * 0.45], [r * 0.93, s.h * 0.8], [r, s.h - 0.02], [r * 0.97, s.h], [0, s.h]], { seg: 36, crease: 60 }); return; }
      if (st === 'cee') {
        b.slot('top').box(0, s.h - 0.022, 0, s.w, 0.022, s.d, { r: 0.003 });
        b.slot('legs').box(0, 0, 0, s.w - 0.02, 0.012, s.d - 0.02).box(-s.w / 2 + 0.02, 0.01, 0, 0.012, s.h - 0.03, s.d * 0.4);
        return;
      }
      if (st === 'box') {
        b.slot('top').box(0, s.h - 0.022, 0, s.w, 0.022, s.d, { r: 0.003 }).box(0, 0.14, 0, s.w - 0.05, 0.016, s.d - 0.05, { r: 0.002 });
        b.slot('legs');
        legs(b, s.w, s.d, s.h - 0.02, 'square', 0.018, 0.009);
        return;
      }
      b.slot('top').lathe(0, s.h - 0.022, 0, [[0, 0], [r - 0.003, 0], [r, 0.005], [r, 0.018], [r - 0.004, 0.022], [0, 0.022]], { seg: 44 });
      b.slot('legs');
      if (st === 'tripod') for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2 + 0.5; b.rod([Math.cos(a) * r * 0.92, 0, Math.sin(a) * r * 0.92], [Math.cos(a) * r * 0.5, s.h - 0.02, Math.sin(a) * r * 0.5], 0.009, 12); }
      else b.lathe(0, 0, 0, [[0, 0], [r * 0.72, 0], [r * 0.72, 0.012], [0.016, 0.022], [0.016, s.h - 0.04], [0.06, s.h - 0.022]], { seg: 36 });
    },
    plan: (k, s) => { if (['cee', 'box'].includes(s.str('style'))) k.rect(0, 0, s.w, s.d); else k.ellipse(0, 0, s.w / 2, s.d / 2); },
  },
  {
    id: 'console', name: 'Console table', group: 'Tables', tags: ['entrance', 'foyer', 'hall'],
    size: [1.2, 0.35, 0.8], min: [0.6, 0.22, 0.65], max: [2.2, 0.5, 0.95], cost: 16500,
    materials: { top: 'walnut', legs: 'walnut', front: 'walnut', handle: 'brass' }, parts: { top: 'Top', legs: 'Legs', front: 'Drawers', handle: 'Pulls' },
    options: { style: choice('Style', [['drawers', 'With drawers'], ['slim', 'Slim metal'], ['arch', 'Arched ends']]) },
    build: (b, s) => {
      const st = s.str('style');
      b.slot('top').box(0, s.h - 0.026, 0, s.w, 0.026, s.d, { r: 0.004 });
      if (st === 'arch') {
        for (const k of [-1, 1]) {
          b.slot('legs').group((g) => {
            g.move(k * (s.w / 2 - 0.12), 0, 0).rotY(90);
            const w = s.d - 0.02;
            const r = w * 0.3;
            g.extrude([{ x: -w / 2, y: 0 }, { x: -r, y: 0 }, ...arc(0, s.h * 0.5, r, 180, 0, 16), { x: r, y: 0 }, { x: w / 2, y: 0 }, { x: w / 2, y: s.h - 0.026 }, { x: -w / 2, y: s.h - 0.026 }], [], 0, 0.08);
          });
        }
        return;
      }
      if (st === 'slim') {
        b.slot('legs');
        legs(b, s.w, s.d, s.h - 0.026, 'square', 0.015, 0.009);
        for (const z of [-1, 1]) b.box(0, 0.1, z * (s.d / 2 - 0.015), s.w - 0.05, 0.014, 0.014);
        b.slot('top').box(0, 0.115, 0, s.w - 0.04, 0.014, s.d - 0.02, { r: 0.002 });
        return;
      }
      b.slot('legs');
      legs(b, s.w - 0.02, s.d - 0.01, s.h - 0.15, 'taper', 0.04, 0.015);
      b.box(0, s.h - 0.17, -0.01, s.w - 0.02, 0.145, s.d - 0.04, { r: 0.002 });
      const n = Math.max(1, Math.round(s.w / 0.55));
      for (let i = 0; i < n; i++) front(b, -s.w / 2 + 0.01 + ((s.w - 0.02) * (i + 0.5)) / n, s.h - 0.165, s.d / 2 - 0.012, (s.w - 0.04) / n, 0.135, 'drawer', { handle: 'knob' });
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d); },
  },
  {
    id: 'desk', name: 'Desk', group: 'Study', tags: ['study', 'office', 'work'],
    size: [1.4, 0.65, 0.75], min: [0.8, 0.45, 0.7], max: [2.4, 0.95, 1.2], front: 0.8, cost: 19500,
    materials: { top: 'oak', legs: 'black-metal', front: 'paint:#f2efe8:satin', body: 'paint:#f2efe8:satin', handle: 'black-metal' }, parts: { top: 'Top', legs: 'Legs', front: 'Drawer fronts', body: 'Drawer unit', handle: 'Pulls' },
    options: { drawers: choice('Drawers', [['right', 'On the right'], ['left', 'On the left'], ['both', 'Both sides'], ['none', 'None'], ['slim', 'Slim, under the top']]) },
    build: (b, s) => {
      const t = 0.028;
      const y = s.h - t;
      b.slot('top').box(0, y, 0, s.w, t, s.d, { r: 0.004 });
      const mode = s.str('drawers');
      const unit = (k: number) => {
        const w = 0.4;
        const x = k * (s.w / 2 - w / 2 - 0.02);
        b.slot('body').box(x, 0.06, -0.01, w, y - 0.06, s.d - 0.08, { r: 0.002 });
        const hs = [0.4, 0.3, 0.3];
        let at = 0.06;
        for (const q of hs) { const h = (y - 0.06) * q; front(b, x, at, s.d / 2 - 0.032, w, h, 'drawer'); at += h; }
        b.slot('legs').box(x, 0, -0.01, w - 0.06, 0.06, s.d - 0.16);
      };
      if (mode === 'right' || mode === 'both') unit(1);
      if (mode === 'left' || mode === 'both') unit(-1);
      b.slot('legs');
      const leg = (k: number) => {
        const x = k * (s.w / 2 - 0.05);
        for (const z of [-1, 1]) b.box(x, 0, z * (s.d / 2 - 0.05), 0.035, y, 0.035, { r: 0.002 });
        b.box(x, 0, 0, 0.035, 0.03, s.d - 0.13).box(x, y - 0.035, 0, 0.035, 0.035, s.d - 0.13);
      };
      if (mode !== 'left' && mode !== 'both') leg(-1);
      if (mode !== 'right' && mode !== 'both') leg(1);
      if (mode === 'slim') {
        b.slot('body').box(0, y - 0.11, 0, s.w - 0.14, 0.11, s.d - 0.06, { r: 0.002 });
        const n = Math.max(2, Math.round(s.w / 0.6));
        for (let i = 0; i < n; i++) front(b, -(s.w - 0.14) / 2 + ((s.w - 0.14) * (i + 0.5)) / n, y - 0.108, s.d / 2 - 0.012, (s.w - 0.14) / n, 0.1, 'drawer', { handle: 'knob' });
      }
    },
    plan: (k, s) => {
      k.rect(0, 0, s.w, s.d);
      k.with({ weight: 0.13, dash: [1, 0.8] });
      if (['right', 'both'].includes(s.str('drawers'))) k.rect(s.w / 2 - 0.22, 0, 0.4, s.d - 0.06);
      if (['left', 'both'].includes(s.str('drawers'))) k.rect(-s.w / 2 + 0.22, 0, 0.4, s.d - 0.06);
    },
  },
  {
    id: 'dressing-table', name: 'Dressing table', group: 'Tables', tags: ['bedroom', 'vanity', 'makeup'],
    size: [1.0, 0.45, 1.55], min: [0.6, 0.35, 1.2], max: [1.8, 0.6, 1.9], front: 0.7, cost: 24500,
    materials: { body: 'oak', front: 'oak', handle: 'brass', mirror: 'mirror', trim: 'brass', legs: 'oak' }, parts: { body: 'Body', front: 'Drawers', handle: 'Pulls', mirror: 'Mirror', trim: 'Mirror frame', legs: 'Legs' },
    options: { mirror: choice('Mirror', [['round', 'Round'], ['arch', 'Arched'], ['rect', 'Rectangular']]) },
    build: (b, s) => {
      const y = 0.76;
      b.slot('body').box(0, y - 0.022, 0, s.w, 0.022, s.d, { r: 0.004 }).box(0, y - 0.17, -0.005, s.w - 0.02, 0.15, s.d - 0.03, { r: 0.002 });
      const n = Math.max(2, Math.round(s.w / 0.5));
      for (let i = 0; i < n; i++) front(b, -s.w / 2 + 0.01 + ((s.w - 0.02) * (i + 0.5)) / n, y - 0.168, s.d / 2 - 0.004, (s.w - 0.02) / n, 0.142, 'drawer', { handle: 'knob' });
      b.slot('legs');
      legs(b, s.w - 0.02, s.d - 0.02, y - 0.16, 'taper', 0.045, 0.015);
      const mh = s.h - y - 0.05;
      const mw = Math.min(s.w * 0.66, mh * (s.str('mirror') === 'round' ? 1 : 0.72));
      const shape = (k: number): Vec2[] => {
        const w = mw / 2 - k;
        const st = s.str('mirror');
        const c = y + 0.05 + mh / 2;
        if (st === 'round') return arc(0, c, Math.min(w, mh / 2 - k), 0, 360, 48).slice(0, -1);
        if (st === 'arch') return [{ x: -w, y: y + 0.03 + k }, { x: w, y: y + 0.03 + k }, ...arc(0, s.h - mw / 2, w, 0, 180, 24)];
        return roundRect(2 * w, mh - 2 * k, 0.03).map((p) => ({ x: p.x, y: p.y + c }));
      };
      b.slot('trim').extrude(shape(0), [shape(0.012)], -s.d / 2 + 0.03, 0.024);
      b.slot('mirror').extrude(shape(0.011), [], -s.d / 2 + 0.028, 0.012);
      b.slot('trim').box(0, y, -s.d / 2 + 0.03, 0.05, 0.08, 0.02);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.35 }).line(-s.w * 0.33, s.d / 2 - 0.03, s.w * 0.33, s.d / 2 - 0.03); },
  },
  {
    id: 'dining-set', name: 'Dining table with chairs', group: 'Tables', tags: ['dining', 'set'],
    size: [1.8, 1.9, 0.84], min: [1.2, 1.6, 0.75], max: [3.4, 2.4, 1.0], cost: 82000,
    materials: { top: 'oak', legs: 'oak', metal: 'black-metal', fabric: 'linen-grey', wood: 'oak', cane: 'cane' }, parts: { top: 'Table', legs: 'Table base', fabric: 'Chair seats', wood: 'Chair frame' },
    options: { seats: number('Seats', 6, 2, 12, 2) },
    build: (b, s) => {
      const td = Math.min(1.1, s.d - 0.9);
      const inner: Shape = { w: s.w, d: td, h: 0.75, num: () => 0, str: (k) => (k === 'shape' ? 'rect' : 'legs'), on: () => false };
      TABLES[0]!.build(b, inner);
      const n = Math.max(1, Math.round(s.num('seats') / 2));
      for (let i = 0; i < n; i++) for (const k of [-1, 1]) {
        b.group((g) => {
          g.move(-s.w / 2 + (s.w * (i + 0.5)) / n, 0, k * (td / 2 + 0.14)).rotY(k > 0 ? 180 : 0);
          simpleChair(g, 0.46, 0.5, s.h);
        });
      }
    },
    plan: (k, s) => {
      const td = Math.min(1.1, s.d - 0.9);
      k.rect(0, 0, s.w, td, 0.02);
      const n = Math.max(1, Math.round(s.num('seats') / 2));
      for (let i = 0; i < n; i++) for (const q of [-1, 1]) k.rect(-s.w / 2 + (s.w * (i + 0.5)) / n, q * (td / 2 + 0.14), 0.46, 0.46, 0.05);
    },
  },
];

function simpleChair(b: MeshBuilder, w: number, d: number, h: number): void {
  b.slot('wood');
  legs(b, w, d, 0.43, 'taper', 0.04, 0.015);
  b.slot('fabric').cushion(0, 0.41, 0.01, w, 0.07, d - 0.04, { puff: 0.012, r: 0.03, seg: 6 });
  b.group((g) => g.move(0, 0.47, -d / 2 + 0.04).rotX(-8).cushion(0, 0, 0, w - 0.03, h - 0.48, 0.045, { axis: 'z', puff: 0.01, r: 0.022, seg: 6 }));
}
