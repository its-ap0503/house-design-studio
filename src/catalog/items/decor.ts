import { type MeshBuilder, arc, roundRect } from '@/build/mesh';
import type { Vec2, Vec3 } from '@/model/types';
import { type ItemDef, books, choice, drape, legs, toggle } from './kit';

const UNIT: [Vec2, Vec2, Vec2, Vec2] = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];

/** Picture in a frame, its middle at (x, y), back at z. */
function picture(b: MeshBuilder, x: number, y: number, z: number, w: number, h: number, slot: string, mat = 0.05, f = 0.018): void {
  b.slot('frame').extrude(roundRect(w, h, 0.001, 1).map((p) => ({ x: p.x + x, y: p.y + y })), [roundRect(w - 2 * f, h - 2 * f, 0.001, 1).map((p) => ({ x: p.x + x, y: p.y + y }))], z + 0.014, 0.028);
  b.slot('mount').box(x, y - h / 2 + f, z + 0.008, w - 2 * f, h - 2 * f, 0.008);
  const m = Math.min(mat, w * 0.16, h * 0.16);
  const a = w / 2 - f - m, c = h / 2 - f - m;
  b.slot(slot).quad([x - a, y - c, z + 0.0125], [x + a, y - c, z + 0.0125], [x + a, y + c, z + 0.0125], [x - a, y + c, z + 0.0125], UNIT);
}

/** Dried or fresh stems in a vase whose mouth is at y. */
function stems(b: MeshBuilder, kind: string, y: number, h: number, spread: number): void {
  const n = kind === 'pampas' ? 11 : kind === 'branch' ? 7 : 13;
  for (let i = 0; i < n; i++) {
    const a = i * 2.4;
    const l = h * (0.72 + 0.28 * (((i * 7) % 6) / 6));
    const o = spread * (0.35 + 0.65 * (((i * 5) % 7) / 7));
    const p: Vec3[] = [[Math.cos(a) * 0.012, y - 0.08, Math.sin(a) * 0.012], [Math.cos(a) * o * 0.35, y + l * 0.5, Math.sin(a) * o * 0.35], [Math.cos(a) * o, y + l, Math.sin(a) * o]];
    b.slot('stem').tube(p, 0.0022, { seg: 5 });
    const [ex, ey, ez] = p[2]!;
    if (kind === 'pampas') {
      b.slot('plume').group((g) => { g.move(ex, ey - 0.06, ez).rotY((-a * 180) / Math.PI).rotZ(-16 - 10 * ((i % 3) / 3)); g.lathe(0, 0, 0, [[0, 0], [0.012, 0.02], [0.021, 0.08], [0.016, 0.16], [0.006, 0.22], [0, 0.24]], { seg: 9, crease: 70 }); });
    } else if (kind === 'branch') {
      for (let q = 0; q < 9; q++) { const t = 0.35 + q * 0.075; const px = Math.cos(a) * o * t, py = y + l * t, pz = Math.sin(a) * o * t; leaf(b, [px, py, pz], a + q * 2.2, 0.35, 0.055, 0.02, 'leaf'); }
    } else {
      b.slot(i % 3 === 0 ? 'bloom2' : 'bloom');
      for (let q = 0; q < 7; q++) { const c = (q / 7) * Math.PI * 2; b.ellipsoid(ex + Math.cos(c) * 0.018, ey + (q % 2) * 0.008, ez + Math.sin(c) * 0.018, 0.017, 0.012, 0.017, 7); }
      leaf(b, [Math.cos(a) * o * 0.4, y + l * 0.5, Math.sin(a) * o * 0.4], a, 0.5, 0.08, 0.025, 'leaf');
    }
  }
}

/** Single leaf, folded a little along the middle and seen from both sides. */
export function leaf(b: MeshBuilder, at: Vec3, turn: number, tilt: number, l: number, w: number, slot = 'leaf'): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  const out = Math.cos(tilt), up = Math.sin(tilt);
  const p = (t: number, side: number, fold: number): Vec3 => [at[0] + c * out * l * t - s * side, at[1] + up * l * t - fold - 0.25 * l * t * t, at[2] + s * out * l * t + c * side];
  b.slot(slot);
  const base = p(0, 0, 0), tip = p(1, 0, 0), mid = p(0.5, 0, 0);
  const lft = p(0.45, w / 2, -w * 0.14), rgt = p(0.45, -w / 2, -w * 0.14);
  b.quad(base, lft, tip, mid);
  b.quad(base, mid, tip, rgt);
  b.quad(base, mid, tip, lft);
  b.quad(base, rgt, tip, mid);
}

const flatRug = (b: MeshBuilder, w: number, d: number): void => {
  b.slot('edge').box(0, 0, 0, w, 0.007, d, { r: 0.002, skip: 'Y' });
  b.slot('rug').quad([-w / 2, 0.0075, d / 2], [w / 2, 0.0075, d / 2], [w / 2, 0.0075, -d / 2], [-w / 2, 0.0075, -d / 2], UNIT);
};

export const DECOR: ItemDef[] = [
  {
    id: 'rug', name: 'Rug', group: 'Decor', tags: ['carpet', 'living', 'bedroom', 'dining'], flat: true,
    size: [2.4, 1.7, 0.01], min: [0.5, 0.4, 0.005], max: [6.0, 5.0, 0.03], cost: 18500,
    materials: { rug: 'rug-abstract', edge: 'wool-oat' }, parts: { rug: 'Pattern', edge: 'Edge' },
    options: { shape: choice('Shape', [['rect', 'Rectangular'], ['round', 'Round'], ['oval', 'Oval'], ['hide', 'Hide']]), fringe: toggle('Fringe', false) },
    build: (b, s) => {
      const st = s.str('shape');
      if (st === 'rect') {
        flatRug(b, s.w, s.d);
        if (s.on('fringe')) { const n = Math.round(s.d / 0.025); b.slot('edge'); for (const k of [-1, 1]) for (let i = 0; i < n; i++) b.box(k * (s.w / 2 + 0.03), 0.001, -s.d / 2 + (s.d * (i + 0.5)) / n, 0.06, 0.004, 0.008); }
        return;
      }
      const shape: Vec2[] = st === 'hide'
        ? Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2; const r = 0.78 + 0.16 * Math.cos(4 * a + Math.PI) * -1 + 0.07 * Math.cos(2 * a) + 0.03 * Math.sin(7 * a); return { x: (Math.cos(a) * r * s.w) / 2, y: (Math.sin(a) * r * s.d) / 2 }; })
        : arc(0, 0, s.w / 2, 0, 360, 72, (st === 'round' ? Math.min(s.w, s.d) : s.d) / 2).slice(0, -1);
      if (st === 'round') for (const p of shape) p.x *= Math.min(s.w, s.d) / s.w;
      b.slot('edge').plate(shape, [], 0, 0.006);
      b.slot('rug').face(shape, [], (p) => [p.x, 0.0072, -p.y], [0, 1, 0], (p) => ({ x: p.x / s.w + 0.5, y: p.y / s.d + 0.5 }));
    },
    plan: (k, s) => {
      k.with({ weight: 0.13 });
      const st = s.str('shape');
      if (st === 'rect') k.rect(0, 0, s.w, s.d).rect(0, 0, s.w - 0.16, s.d - 0.16); else k.ellipse(0, 0, (st === 'round' ? Math.min(s.w, s.d) : s.w) / 2, (st === 'round' ? Math.min(s.w, s.d) : s.d) / 2);
    },
  },
  {
    id: 'wall-art', name: 'Wall art', group: 'Decor', tags: ['picture', 'painting', 'frame', 'living', 'bedroom'], mount: 'wall', z: 1.2,
    size: [1.0, 0.035, 0.7], min: [0.15, 0.02, 0.15], max: [4.0, 0.08, 2.4], cost: 4500,
    materials: { frame: 'black-metal', mount: 'paint:#f6f3ec:matt', art: 'art-1', art2: 'art-2', art3: 'art-3', art4: 'art-4', art5: 'art-5' }, parts: { frame: 'Frame', mount: 'Mount', art: 'Picture', art2: 'Second picture', art3: 'Third picture', art4: 'Fourth picture', art5: 'Fifth picture' },
    options: { style: choice('Arrangement', [['one', 'Single'], ['pair', 'Pair'], ['three', 'Row of three'], ['gallery', 'Gallery of five'], ['canvas', 'Canvas, no frame']]) },
    build: (b, s) => {
      const st = s.str('style');
      const z = -s.d / 2;
      if (st === 'canvas') {
        b.slot('mount').box(0, 0, 0, s.w, s.h, s.d, { skip: 'Z' });
        b.slot('art').quad([-s.w / 2, 0, s.d / 2], [s.w / 2, 0, s.d / 2], [s.w / 2, s.h, s.d / 2], [-s.w / 2, s.h, s.d / 2], UNIT);
      } else if (st === 'one') picture(b, 0, s.h / 2, z, s.w, s.h, 'art', 0.07);
      else if (st === 'pair' || st === 'three') { const n = st === 'pair' ? 2 : 3; const g = 0.06; const w = (s.w - g * (n - 1)) / n; for (let i = 0; i < n; i++) picture(b, -s.w / 2 + w / 2 + i * (w + g), s.h / 2, z, w, s.h, ['art', 'art2', 'art3'][i]!); }
      else {
        const g = 0.04;
        const a = s.w * 0.42, c = (s.w - a - 2 * g) / 2;
        picture(b, -s.w / 2 + a / 2, s.h / 2, z, a, s.h, 'art');
        picture(b, -s.w / 2 + a + g + c / 2, s.h * 0.72 + g / 4, z, c, s.h * 0.56 - g / 2, 'art2');
        picture(b, -s.w / 2 + a + g + c / 2, s.h * 0.22 - g / 4, z, c, s.h * 0.44 - g / 2, 'art3');
        picture(b, s.w / 2 - c / 2, s.h * 0.8 + g / 4, z, c, s.h * 0.4 - g / 2, 'art4');
        picture(b, s.w / 2 - c / 2, s.h * 0.3 - g / 4, z, c, s.h * 0.6 - g / 2, 'art5');
      }
    },
    plan: (k, s) => { k.with({ weight: 0.3 }).line(-s.w / 2, 0, s.w / 2, 0); },
  },
  {
    id: 'vase', name: 'Vase with stems', group: 'Decor', tags: ['flowers', 'pampas', 'living', 'table'], mount: 'surface', z: 0,
    size: [0.3, 0.3, 0.7], min: [0.1, 0.1, 0.15], max: [0.8, 0.8, 1.8], cost: 2600,
    materials: { vase: 'ceramic-sand', stem: 'bark-pale', plume: 'wool-oat', bloom: 'blossom-pink', bloom2: 'blossom-white', leaf: 'leaf-olive' }, parts: { vase: 'Vase', plume: 'Plumes', bloom: 'Flowers', bloom2: 'More flowers', leaf: 'Leaves' },
    options: { style: choice('Filled with', [['pampas', 'Pampas grass'], ['flowers', 'Flowers'], ['branch', 'Olive branches'], ['empty', 'Nothing']]), shape: choice('Vase', [['belly', 'Round'], ['tall', 'Tall'], ['bottle', 'Bottle']]) },
    build: (b, s) => {
      const st = s.str('style');
      const vh = st === 'empty' ? s.h : s.h * 0.42;
      const r = Math.min(s.w * 0.36, vh * 0.42);
      const q = s.str('shape');
      const prof: [number, number][] = q === 'tall' ? [[0, 0], [r * 0.6, 0], [r * 0.72, vh * 0.3], [r * 0.62, vh * 0.7], [r * 0.5, vh * 0.92], [r * 0.56, vh], [r * 0.5, vh], [r * 0.44, vh * 0.92]] : q === 'bottle' ? [[0, 0], [r * 0.8, 0], [r * 0.98, vh * 0.2], [r * 0.8, vh * 0.45], [r * 0.28, vh * 0.62], [r * 0.22, vh * 0.94], [r * 0.28, vh], [r * 0.2, vh], [r * 0.16, vh * 0.9]] : [[0, 0], [r * 0.5, 0], [r * 0.95, vh * 0.28], [r, vh * 0.48], [r * 0.7, vh * 0.8], [r * 0.42, vh * 0.92], [r * 0.48, vh], [r * 0.42, vh], [r * 0.36, vh * 0.9]];
      b.slot('vase').lathe(0, 0, 0, prof, { seg: 36, crease: 65 });
      if (st !== 'empty') stems(b, st, vh, s.h - vh, s.w * 0.5);
    },
    plan: (k, s) => { k.circle(0, 0, s.w * 0.36).with({ weight: 0.13 }).circle(0, 0, s.w * 0.16); },
  },
  {
    id: 'table-decor', name: 'Table styling', group: 'Decor', tags: ['books', 'candles', 'tray', 'bowl', 'coffee table'], mount: 'surface', z: 0.38,
    size: [0.4, 0.3, 0.2], min: [0.15, 0.12, 0.05], max: [0.8, 0.6, 0.4], cost: 2900,
    materials: { tray: 'walnut', book: 'cotton-cream', book2: 'linen-clay', candle: 'paint:#f3ead6:satin', flame: 'flame', bowl: 'ceramic', object: 'brass' }, parts: { tray: 'Tray', book: 'Books', candle: 'Candles', bowl: 'Bowl', object: 'Object' },
    options: { style: choice('Arrangement', [['tray', 'Tray with candles'], ['books', 'Books and an object'], ['bowl', 'Bowl'], ['candles', 'Three candles']]) },
    build: (b, s) => {
      const st = s.str('style');
      const candle = (x: number, y: number, z: number, r: number, h: number) => { b.slot('candle').cylinder(x, y, z, r, h, { seg: 22, bevel: 0.003 }); b.slot('flame').ellipsoid(x, y + h + 0.018, z, 0.0045, 0.014, 0.0045, 6); };
      if (st === 'tray') {
        b.slot('tray').box(0, 0, 0, s.w, 0.012, s.d, { r: 0.003 });
        for (const [x, z, w, d] of [[0, s.d / 2 - 0.005, s.w, 0.01], [0, -s.d / 2 + 0.005, s.w, 0.01], [s.w / 2 - 0.005, 0, 0.01, s.d], [-s.w / 2 + 0.005, 0, 0.01, s.d]] as const) b.box(x, 0.01, z, w, 0.025, d);
        candle(-s.w * 0.27, 0.012, 0, 0.032, 0.11); candle(-s.w * 0.06, 0.012, s.d * 0.17, 0.032, 0.07);
        b.slot('bowl').lathe(s.w * 0.24, 0.012, 0, [[0, 0], [0.03, 0], [0.06, 0.035], [0.056, 0.035], [0, 0.006]], { seg: 28, crease: 50 });
        b.slot('object').ellipsoid(s.w * 0.24, 0.045, 0, 0.026, 0.026, 0.026, 18);
      } else if (st === 'books') {
        b.slot('book').box(0, 0, 0, s.w * 0.8, 0.03, s.d * 0.85, { r: 0.002 });
        b.slot('book2').group((g) => g.move(0.01, 0.03, 0).rotY(9).box(0, 0, 0, s.w * 0.68, 0.026, s.d * 0.7, { r: 0.002 }));
        b.slot('object').lathe(0, 0.056, 0, [[0, 0], [0.03, 0], [0.012, 0.02], [0.01, 0.04]], { seg: 22 }).ellipsoid(0, 0.13, 0, 0.04, 0.04, 0.04, 22);
      } else if (st === 'bowl') b.slot('bowl').lathe(0, 0, 0, [[0, 0], [s.w * 0.16, 0], [s.w * 0.34, s.h * 0.24], [s.w * 0.44, s.h * 0.5], [s.w * 0.425, s.h * 0.5], [s.w * 0.3, s.h * 0.24], [0, s.h * 0.05]], { seg: 44, crease: 60 });
      else { candle(-0.09, 0, 0, 0.035, s.h * 0.8); candle(0.0, 0, 0.05, 0.035, s.h * 0.5); candle(0.08, 0, -0.01, 0.035, s.h * 0.65); }
    },
    plan: (k, s) => { k.with({ weight: 0.13 }).rect(0, 0, s.w, s.d, 0.02); },
  },
  {
    id: 'sculpture', name: 'Sculpture', group: 'Decor', tags: ['art', 'console', 'foyer', 'garden'], mount: 'surface', z: 0,
    size: [0.35, 0.2, 0.55], min: [0.1, 0.08, 0.15], max: [1.2, 1.2, 2.6], cost: 12000,
    materials: { stone: 'travertine', base: 'marble-nero', metal: 'brass' }, parts: { stone: 'Figure', base: 'Base', metal: 'Metal' },
    options: { style: choice('Form', [['ring', 'Pierced stone'], ['stack', 'Balanced pebbles'], ['knot', 'Knot'], ['buddha', 'Seated figure'], ['totem', 'Totem']]) },
    build: (b, s) => {
      const st = s.str('style');
      const bh = 0.06 * Math.min(1, s.h / 0.5);
      b.slot('base').box(0, 0, 0, s.w * 0.7, bh, Math.max(0.08, s.d * 0.8), { r: 0.004 });
      const h = s.h - bh;
      if (st === 'ring') b.slot('stone').tube(Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; return [Math.cos(a) * s.w * 0.36, bh + h * 0.5 + Math.sin(a) * h * 0.36, 0.02 * Math.sin(a * 2)] as Vec3; }), (t) => s.w * (0.1 + 0.055 * Math.sin(t * Math.PI * 2 + 0.6)), { seg: 20, closed: true });
      else if (st === 'stack') { let y = bh; for (const [r, q] of [[0.34, 0.24], [0.26, 0.2], [0.3, 0.17], [0.18, 0.14], [0.11, 0.1]] as const) { b.slot('stone').ellipsoid(s.w * 0.03 * Math.sin(r * 40), y + h * q * 0.56, 0, s.w * r, h * q * 0.6, Math.min(s.d * 0.5, s.w * r * 0.85), 24); y += h * q * 1.14; } }
      else if (st === 'knot') b.slot('metal').tube(Array.from({ length: 90 }, (_, i) => { const t = (i / 90) * Math.PI * 2; return [(Math.sin(t) + 2 * Math.sin(2 * t)) * s.w * 0.14, bh + h * 0.5 + (Math.cos(t) - 2 * Math.cos(2 * t)) * h * 0.14, -Math.sin(3 * t) * s.d * 0.24] as Vec3; }), s.w * 0.06, { seg: 14, closed: true });
      else if (st === 'totem') { const n = 6; for (let i = 0; i < n; i++) { const r = s.w * (i % 2 ? 0.16 : 0.3); b.slot(i % 3 === 1 ? 'metal' : 'stone').lathe(0, bh + (h * i) / n, 0, i % 2 ? [[0, 0], [r, h / n * 0.1], [r, h / n * 0.9], [0, h / n]] : [[0, 0], [r * 0.6, 0], [r, h / n / 2], [r * 0.6, h / n], [0, h / n]], { seg: 28, crease: 40 }); } }
      else {
        const k = Math.min(h, s.w * 1.25);
        b.slot('stone').ellipsoid(0, bh + k * 0.1, k * 0.05, k * 0.4, k * 0.11, k * 0.25, 28);
        b.lathe(0, bh + k * 0.1, 0, [[k * 0.22, 0], [k * 0.19, k * 0.16], [k * 0.24, k * 0.36], [k * 0.2, k * 0.47], [k * 0.07, k * 0.52], [k * 0.06, k * 0.58]], { seg: 28, crease: 70 });
        for (const q of [-1, 1]) b.tube([[q * k * 0.23, bh + k * 0.52, 0], [q * k * 0.31, bh + k * 0.33, k * 0.03], [q * k * 0.18, bh + k * 0.2, k * 0.19], [q * k * 0.03, bh + k * 0.19, k * 0.24]], k * 0.052, { seg: 12 });
        b.ellipsoid(0, bh + k * 0.78, k * 0.01, k * 0.105, k * 0.135, k * 0.115, 24).ellipsoid(0, bh + k * 0.92, 0, k * 0.055, k * 0.05, k * 0.055, 16);
      }
    },
    plan: (k, s) => { k.rect(0, 0, s.w * 0.7, s.d * 0.8).circle(0, 0, Math.min(s.w, s.d) * 0.26); },
  },
  {
    id: 'clock', name: 'Wall clock', group: 'Decor', tags: ['clock', 'living', 'kitchen'], mount: 'wall', z: 1.7,
    size: [0.4, 0.04, 0.4], min: [0.15, 0.02, 0.15], max: [1.2, 0.1, 1.2], cost: 1900,
    materials: { face: 'paint:#f6f3ec:matt', trim: 'walnut', hands: 'black-metal' }, parts: { face: 'Face', trim: 'Rim', hands: 'Hands' },
    build: (b, s) => {
      const r = Math.min(s.w, s.h) / 2;
      b.group((g) => {
        g.move(0, r, -s.d / 2).rotX(90);
        g.slot('trim').lathe(0, 0, 0, [[r, 0], [r, s.d], [r - 0.012, s.d], [r - 0.014, s.d * 0.6]], { seg: 56, crease: 40 });
        g.slot('face').cylinder(0, 0, 0, r - 0.006, s.d * 0.6, { seg: 48 });
        g.slot('hands');
        for (let i = 0; i < 12; i++) g.group((q) => q.rotY(i * 30).box(0, s.d * 0.6, r * 0.82, i % 3 ? 0.004 : 0.008, 0.001, r * 0.1));
        g.group((q) => q.rotY(180 + 52).box(0, s.d * 0.66, r * 0.24, 0.011, 0.002, r * 0.5));
        g.group((q) => q.rotY(180 - 60).box(0, s.d * 0.7, r * 0.34, 0.007, 0.002, r * 0.72));
        g.cylinder(0, s.d * 0.6, 0, 0.012, 0.006, { seg: 14 });
      });
    },
    plan: (k, s) => { k.with({ weight: 0.3 }).line(-s.w / 2, 0, s.w / 2, 0); },
  },
  {
    id: 'screen', name: 'Room divider', group: 'Decor', tags: ['jali', 'partition', 'screen', 'living', 'pooja'],
    size: [1.8, 0.08, 2.1], min: [0.5, 0.03, 0.8], max: [5.0, 0.3, 3.6], cost: 26000,
    materials: { frame: 'walnut', infill: 'walnut', cane: 'cane', plant: 'leaf' }, parts: { frame: 'Frame', infill: 'Pattern', cane: 'Cane' },
    options: { style: choice('Pattern', [['slats', 'Upright slats'], ['jali', 'Star jali'], ['arch', 'Moorish arches'], ['hex', 'Hexagons'], ['cane', 'Cane panels'], ['fold', 'Folding screen']]) },
    build: (b, s) => {
      const st = s.str('style');
      const f = 0.045;
      if (st === 'fold') {
        const n = Math.max(3, Math.round(s.w / 0.5));
        const w = s.w / n / Math.cos(0.5);
        for (let i = 0; i < n; i++) b.group((g) => {
          const k = i % 2 ? -1 : 1;
          g.move(-s.w / 2 + (s.w * (i + 0.5)) / n, 0, 0).rotY(k * 28.6);
          g.slot('frame'); for (const q of [-1, 1]) g.box(q * (w / 2 - 0.018), 0.02, 0, 0.036, s.h - 0.02, 0.026, { r: 0.002 });
          for (const y of [0.05, s.h * 0.33, s.h * 0.66, s.h - 0.04]) g.box(0, y, 0, w - 0.07, 0.036, 0.024, { r: 0.002 });
          g.slot('cane').box(0, 0.08, 0, w - 0.06, s.h - 0.11, 0.006);
        });
        return;
      }
      b.slot('frame');
      for (const k of [-1, 1]) b.box(k * (s.w / 2 - f / 2), 0, 0, f, s.h, s.d, { r: 0.002, upright: true });
      b.box(0, 0, 0, s.w - 2 * f, f, s.d, { r: 0.002 }).box(0, s.h - f, 0, s.w - 2 * f, f, s.d, { r: 0.002 });
      const iw = s.w - 2 * f, ih = s.h - 2 * f;
      if (st === 'slats') { const n = Math.max(3, Math.round(iw / 0.075)); b.slot('infill'); for (let i = 0; i < n; i++) b.box(-iw / 2 + (iw * (i + 0.5)) / n, f, 0, 0.03, ih, s.d * 0.8, { r: 0.002, upright: true }); return; }
      if (st === 'cane') { const n = Math.max(1, Math.round(iw / 0.6)); b.slot('cane').box(0, f, 0, iw, ih, 0.006); b.slot('frame'); for (let i = 1; i < n; i++) b.box(-iw / 2 + (iw * i) / n, f, 0, 0.03, ih, s.d * 0.7); b.box(0, f + ih * 0.42, 0, iw, 0.03, s.d * 0.7); return; }
      // Repeating pierced pattern cut out of a board.
      const cell = st === 'hex' ? 0.13 : 0.2;
      const nx = Math.max(1, Math.round(iw / cell)), ny = Math.max(1, Math.round(ih / cell));
      const cw = iw / nx, ch = ih / ny;
      const holes: Vec2[][] = [];
      const add = (cx: number, cy: number, pts: Vec2[]) => holes.push(pts.map((p) => ({ x: cx + p.x, y: cy + p.y })).reverse());
      const shape = (r: number, n: number, inner: number, phase = 0): Vec2[] => Array.from({ length: n * 2 }, (_, i) => { const a = (i / (n * 2)) * Math.PI * 2 + phase; const q = i % 2 ? r * inner : r; return { x: Math.cos(a) * q, y: Math.sin(a) * q }; });
      const board = [{ x: -iw / 2, y: f }, { x: iw / 2, y: f }, { x: iw / 2, y: f + ih }, { x: -iw / 2, y: f + ih }];
      for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
        const cx = -iw / 2 + cw * (i + 0.5), cy = f + ch * (j + 0.5);
        const m = Math.min(cw, ch);
        if (st === 'jali') { add(cx, cy, shape(m * 0.43, 8, 0.7, Math.PI / 8)); if (i && j) add(cx - cw / 2, cy - ch / 2, shape(m * 0.17, 4, 0.72, 0)); }
        else if (st === 'hex') { if (j % 2 && i === nx - 1) continue; add(cx + (j % 2 ? cw / 2 : 0), cy, Array.from({ length: 6 }, (_, q) => ({ x: Math.cos((q / 6) * Math.PI * 2 + Math.PI / 6) * m * 0.46, y: Math.sin((q / 6) * Math.PI * 2 + Math.PI / 6) * m * 0.46 }))); }
        else add(cx, cy, [{ x: -m * 0.36, y: -m * 0.42 }, { x: m * 0.36, y: -m * 0.42 }, { x: m * 0.36, y: m * 0.04 }, { x: m * 0.26, y: m * 0.22 }, { x: m * 0.1, y: m * 0.32 }, { x: 0, y: m * 0.44 }, { x: -m * 0.1, y: m * 0.32 }, { x: -m * 0.26, y: m * 0.22 }, { x: -m * 0.36, y: m * 0.04 }]);
      }
      b.slot('infill').extrude(board, holes, 0, Math.min(0.02, s.d * 0.5));
    },
    plan: (k, s) => {
      if (s.str('style') === 'fold') { const n = Math.max(3, Math.round(s.w / 0.5)); k.path(Array.from({ length: n + 1 }, (_, i) => ({ x: -s.w / 2 + (s.w * i) / n, y: i % 2 ? 0.12 : -0.12 })), false); }
      else { k.rect(0, 0, s.w, s.d); k.with({ weight: 0.13 }).line(-s.w / 2, 0, s.w / 2, 0); }
    },
  },
  {
    id: 'wall-panel', name: 'Wall panelling', group: 'Decor', tags: ['feature wall', 'cladding', 'moulding', 'fluted', 'luxury', 'headboard wall'], mount: 'wall', z: 0,
    size: [3.0, 0.04, 2.6], min: [0.3, 0.01, 0.3], max: [9.0, 0.3, 6.0], cost: 48000,
    materials: { panel: 'walnut', trim: 'brass', back: 'paint:#2f2c2a:matt', glow: 'bulb' }, parts: { panel: 'Panels', trim: 'Trim', back: 'Behind the slats', glow: 'Glow strip' },
    options: { style: choice('Pattern', [['slats', 'Upright slats'], ['flat', 'Large panels with metal joints'], ['mould', 'Classic mouldings'], ['grid', 'Square grid'], ['chevron', 'Chevron'], ['round', 'Half rounds'], ['stone', 'Slab with glow behind']]) },
    build: (b, s) => {
      const st = s.str('style');
      const z = -s.d / 2;
      const { w, h, d } = s;
      if (st === 'slats' || st === 'round') {
        b.slot(st === 'slats' ? 'back' : 'panel').box(0, 0, z + 0.005, w, h, 0.01);
        const p = st === 'slats' ? 0.045 : 0.06;
        const n = Math.max(2, Math.round(w / p));
        b.slot('panel');
        for (let i = 0; i < n; i++) {
          const x = -w / 2 + (w * (i + 0.5)) / n;
          if (st === 'slats') b.box(x, 0, z + d / 2 + 0.004, (w / n) * 0.58, h, d - 0.01, { r: 0.002, upright: true });
          else b.surface(8, 1, (u, v) => { const a = Math.PI * (1 - u); return [x + (Math.cos(a) * w) / n * 0.49, v * h, z + 0.01 + Math.sin(a) * Math.min(d, 0.03)]; }, (u, v) => ({ x: x + u * 0.08, y: v * h }));
        }
      } else if (st === 'flat') {
        const n = Math.max(1, Math.round(w / 1.0));
        for (let i = 0; i < n; i++) b.slot('panel').box(-w / 2 + (w * (i + 0.5)) / n, 0, z + d * 0.4, w / n - 0.008, h, d * 0.8, { r: 0.001 });
        b.slot('trim'); for (let i = 0; i <= n; i++) b.box(-w / 2 + (w * i) / n, 0, z + d * 0.4, 0.008, h, d * 0.84);
      } else if (st === 'mould') {
        b.slot('panel').box(0, 0, z + 0.004, w, h, 0.008);
        const n = Math.max(1, Math.round(w / 0.8));
        const rows: [number, number][] = h > 1.6 ? [[0.12, 0.62], [0.86, h - 0.98]] : [[0.1, h - 0.2]];
        const cw = w / n;
        for (let i = 0; i < n; i++) for (const [y, q] of rows) {
          const x = -w / 2 + cw * (i + 0.5);
          const a = cw - 0.16;
          const outer = roundRect(a, q, 0.001, 1).map((p) => ({ x: p.x + x, y: p.y + y + q / 2 }));
          const inner = roundRect(a - 0.05, q - 0.05, 0.001, 1).map((p) => ({ x: p.x + x, y: p.y + y + q / 2 }));
          b.extrude(outer, [inner], z + 0.017, 0.018);
          b.extrude(roundRect(a - 0.012, q - 0.012, 0.001, 1).map((p) => ({ x: p.x + x, y: p.y + y + q / 2 })), [roundRect(a - 0.03, q - 0.03, 0.001, 1).map((p) => ({ x: p.x + x, y: p.y + y + q / 2 }))], z + 0.028, 0.01);
        }
        if (h > 1.6) b.box(0, 0.79, z + 0.02, w, 0.03, 0.03, { r: 0.006 });
      } else if (st === 'grid' || st === 'chevron') {
        const c = st === 'grid' ? 0.45 : 0.3;
        const nx = Math.max(1, Math.round(w / c)), ny = Math.max(1, Math.round(h / (st === 'grid' ? c : 0.12)));
        if (st === 'grid') for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) b.slot('panel').box(-w / 2 + (w * (i + 0.5)) / nx, (h * j) / ny + 0.004, z + d * 0.4, w / nx - 0.008, h / ny - 0.008, d * 0.8, { r: 0.006, seg: 2 });
        else {
          b.slot('back').box(0, 0, z + 0.004, w, h, 0.008);
          const cw = w / nx, rh = h / ny;
          for (let i = 0; i < nx; i++) for (let j = -2; j < ny; j++) {
            const k = i % 2 ? -1 : 1;
            const y0 = rh * j + (k > 0 ? 0 : cw * 0.8), y1 = rh * j + (k > 0 ? cw * 0.8 : 0);
            const x0 = -w / 2 + cw * i + 0.002, x1 = x0 + cw - 0.004;
            const clip = (y: number) => Math.min(h, Math.max(0, y));
            const q = [{ x: x0, y: clip(y0 + 0.003) }, { x: x1, y: clip(y1 + 0.003) }, { x: x1, y: clip(y1 + rh - 0.003) }, { x: x0, y: clip(y0 + rh - 0.003) }];
            if (q[3]!.y - q[0]!.y < 0.002 && q[2]!.y - q[1]!.y < 0.002) continue;
            b.slot('panel').extrude(q, [], z + 0.008 + (d - 0.008) / 2, d - 0.008);
          }
        }
      } else {
        b.slot('glow'); for (const k of [-1, 1]) b.box(k * (w / 2 - 0.03), 0.02, z + 0.006, 0.01, h - 0.04, 0.008);
        b.slot('panel').box(0, 0, z + 0.02 + (d - 0.02) / 2, w, h, Math.max(0.012, d - 0.02), { r: 0.001 });
      }
    },
    plan: (k, s) => { k.with({ weight: 0.18 }).rect(0, 0, s.w, s.d); },
  },
  {
    id: 'fireplace', name: 'Fireplace', group: 'Decor', tags: ['living', 'hearth', 'electric', 'luxury'],
    size: [1.5, 0.36, 1.2], min: [0.8, 0.2, 0.6], max: [3.0, 0.7, 3.4], front: 1.0, cost: 98000, light: { lumens: 350, kelvin: 1900 },
    materials: { stone: 'marble-carrara', firebox: 'paint:#1c1a19:matt', flame: 'flame', log: 'bark', metal: 'black-metal', glass: 'glass' }, parts: { stone: 'Surround', firebox: 'Firebox', log: 'Logs', metal: 'Metal', glass: 'Glass' },
    options: { style: choice('Style', [['classic', 'Classic mantel'], ['modern', 'Modern slab'], ['linear', 'Long and low'], ['stove', 'Iron stove']]) },
    build: (b, s) => {
      const st = s.str('style');
      const { w, d, h } = s;
      const flames = (x0: number, x1: number, y: number, z: number, k: number) => { b.slot('flame'); const n = Math.max(5, Math.round((x1 - x0) / 0.05)); for (let i = 0; i < n; i++) { const x = x0 + ((x1 - x0) * (i + 0.5)) / n; const q = k * (0.6 + 0.4 * Math.sin(i * 2.7 + 1)) * (0.55 + 0.45 * Math.sin((Math.PI * (i + 0.5)) / n)); b.lathe(x, y, z + 0.02 * Math.sin(i * 1.7), [[0, 0], [0.018, q * 0.2], [0.012, q * 0.6], [0, q]], { seg: 5, crease: 80 }); } };
      if (st === 'stove') {
        const bw = Math.min(w, 0.6), bh = Math.min(0.6, h * 0.5);
        b.slot('metal').box(0, 0.12, 0, bw, bh, d * 0.9, { r: 0.02, seg: 2, skip: 'Z' }).box(0, 0.12 + bh, 0, bw + 0.05, 0.03, d * 0.9 + 0.04, { r: 0.006 });
        legs(b, bw, d * 0.9, 0.12, 'round', 0.05, 0.018);
        b.box(0, 0.12, d * 0.45, bw, bh * 0.2, 0.012).box(0, 0.12 + bh * 0.85, d * 0.45, bw, bh * 0.15, 0.012); for (const k of [-1, 1]) b.box(k * (bw / 2 - 0.04), 0.12, d * 0.45, 0.08, bh, 0.012);
        b.cylinder(0, 0.14 + bh, -d * 0.12, 0.07, h - bh - 0.14, { seg: 24 });
        b.slot('log'); for (let i = 0; i < 3; i++) b.rod([-bw * 0.28, 0.16 + (i > 1 ? 0.07 : 0), (i - 0.5) * 0.08], [bw * 0.28, 0.17 + (i > 1 ? 0.07 : 0), (i - 0.6) * 0.08], 0.035, 10);
        flames(-bw * 0.25, bw * 0.25, 0.24, 0, 0.2);
        return;
      }
      const ow = st === 'linear' ? w - 0.2 : Math.min(w - 0.4, st === 'modern' ? w * 0.7 : 0.85);
      const oy = st === 'linear' ? Math.max(0.3, h * 0.32) : st === 'modern' ? 0.3 : 0.06;
      const oh = st === 'linear' ? 0.34 : Math.min(0.72, h - oy - 0.32);
      const fz = d / 2 - (st === 'classic' ? 0.1 : 0);
      const back = -d / 2;
      b.slot('stone').extrude([{ x: -w / 2, y: 0 }, { x: w / 2, y: 0 }, { x: w / 2, y: h - (st === 'classic' ? 0.06 : 0) }, { x: -w / 2, y: h - (st === 'classic' ? 0.06 : 0) }], [[{ x: -ow / 2, y: oy }, { x: -ow / 2, y: oy + oh }, { x: ow / 2, y: oy + oh }, { x: ow / 2, y: oy }]], (back + fz) / 2, fz - back);
      b.slot('firebox').box(0, oy, back + 0.02, ow, oh, 0.02);
      if (st === 'classic') {
        b.slot('stone').box(0, h - 0.06, 0, w + 0.12, 0.06, d, { r: 0.01, seg: 2 }).box(0, h - 0.1, -0.02, w + 0.04, 0.04, d - 0.06);
        for (const k of [-1, 1]) { b.box(k * (w / 2 - 0.1), 0.12, fz + 0.02, 0.15, h - 0.22, 0.05, { r: 0.004 }).box(k * (w / 2 - 0.1), 0, fz + 0.025, 0.19, 0.12, 0.07, { r: 0.004 }); }
        b.slot('stone').box(0, 0, d / 2 + 0.13, w + 0.1, 0.03, 0.34, { r: 0.004 });
      }
      if (st !== 'linear') { b.slot('log'); for (let i = 0; i < 3; i++) b.rod([-ow * 0.27, oy + 0.05 + (i > 1 ? 0.075 : 0), (back + fz) / 2 + (i - 0.6) * 0.09], [ow * 0.27, oy + 0.06 + (i > 1 ? 0.075 : 0), (back + fz) / 2 + (i - 0.4) * 0.09], 0.04, 12); }
      flames(-ow * (st === 'linear' ? 0.45 : 0.24), ow * (st === 'linear' ? 0.45 : 0.24), oy + (st === 'linear' ? 0.02 : 0.12), (back + fz) / 2, st === 'linear' ? 0.17 : 0.3);
      if (st !== 'classic') { b.slot('metal').extrude([{ x: -ow / 2, y: oy }, { x: ow / 2, y: oy }, { x: ow / 2, y: oy + oh }, { x: -ow / 2, y: oy + oh }], [[{ x: -ow / 2 + 0.015, y: oy + 0.015 }, { x: -ow / 2 + 0.015, y: oy + oh - 0.015 }, { x: ow / 2 - 0.015, y: oy + oh - 0.015 }, { x: ow / 2 - 0.015, y: oy + 0.015 }]], fz + 0.003, 0.012); }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.15 }).path([{ x: -s.w * 0.28, y: -s.d / 2 }, { x: -s.w * 0.2, y: s.d * 0.3 }, { x: s.w * 0.2, y: s.d * 0.3 }, { x: s.w * 0.28, y: -s.d / 2 }]); },
  },
  {
    id: 'curtain', name: 'Curtain', group: 'Decor', tags: ['drapes', 'window', 'bedroom', 'living'], mount: 'wall', z: 0.02,
    size: [1.2, 0.12, 2.6], min: [0.3, 0.08, 0.6], max: [6.0, 0.2, 6.0], cost: 7500,
    materials: { cloth: 'linen-natural', rail: 'brass' }, parts: { cloth: 'Cloth', rail: 'Rail' },
    options: { style: choice('Style', [['pair', 'Pair, drawn back'], ['one', 'One, drawn across'], ['tied', 'Tied back']]) },
    build: (b, s) => {
      const st = s.str('style');
      b.slot('rail').rod([-s.w / 2 - 0.05, s.h - 0.02, 0], [s.w / 2 + 0.05, s.h - 0.02, 0], 0.013, 14);
      for (const k of [-1, 1]) b.ellipsoid(k * (s.w / 2 + 0.06), s.h - 0.02, 0, 0.022, 0.022, 0.022, 14).rod([k * (s.w / 2 - 0.08), s.h - 0.02, 0], [k * (s.w / 2 - 0.08), s.h - 0.02, -s.d / 2], 0.007, 8);
      b.slot('cloth');
      if (st === 'one') { drape(b, s.w, s.h - 0.04, 0.01, 0, Math.max(4, Math.round(s.w / 0.11)), 0.032); return; }
      const w = Math.min(0.5, s.w * 0.26);
      for (const k of [-1, 1]) b.group((g) => {
        g.move(k * (s.w / 2 - w / 2), 0, 0);
        if (st === 'pair') drape(g, w, s.h - 0.04, 0.01, 0, Math.max(4, Math.round(w / 0.075)), 0.034);
        else {
          const f = Math.max(4, Math.round(w / 0.07));
          for (const back of [false, true]) g.surface(f * 8, 24, (u, v) => { const t = v * (s.h - 0.04); const c = Math.exp(-(((t - s.h * 0.38) / (s.h * 0.17)) ** 2)); const x = (u - 0.5) * w * (1.25 - 0.95 * c) + k * w * 0.42 * c; return [x, 0.01 + t, Math.sin(u * f * Math.PI * 2) * 0.034 * (1 - 0.6 * c) - (back ? 0.003 : 0)]; }, (u, v) => ({ x: u * w * 1.8, y: v * s.h }), { back });
          g.slot('rail').tube(Array.from({ length: 20 }, (_, i) => { const a = (i / 20) * Math.PI * 2; return [k * w * 0.42 + Math.cos(a) * w * 0.19, s.h * 0.38, Math.sin(a) * 0.045] as Vec3; }), 0.008, { seg: 6, closed: true }).slot('cloth');
        }
      });
    },
    plan: (k, s) => { const n = Math.round(s.w / 0.1); k.with({ weight: 0.15 }).path(Array.from({ length: n * 2 + 1 }, (_, i) => ({ x: -s.w / 2 + (s.w * i) / (n * 2), y: i % 2 ? 0.035 : -0.035 }))); },
  },
  {
    id: 'aquarium', name: 'Aquarium', group: 'Decor', tags: ['fish', 'living', 'office'],
    size: [1.2, 0.45, 1.25], min: [0.5, 0.3, 0.8], max: [2.6, 0.7, 1.8], cost: 46000, light: { lumens: 500, kelvin: 6500 },
    materials: { base: 'black-metal', glass: 'glass', water: 'water', sand: 'sand', leaf: 'leaf-lime', rock: 'slate', fish: 'paint:#e8792b:gloss', bulb: 'bulb' }, parts: { base: 'Cabinet', fish: 'Fish', leaf: 'Water plants' },
    build: (b, s) => {
      const y = s.h * 0.52;
      const h = s.h - y - 0.05;
      b.slot('base').box(0, 0, 0, s.w, y, s.d, { r: 0.003 }).box(0, s.h - 0.05, 0, s.w, 0.05, s.d, { r: 0.003 });
      b.slot('glass'); for (const k of [-1, 1]) { b.box(k * (s.w / 2 - 0.004), y, 0, 0.008, h, s.d - 0.02); b.box(0, y, k * (s.d / 2 - 0.004), s.w - 0.016, h, 0.008); }
      b.slot('sand').box(0, y, 0, s.w - 0.02, 0.05, s.d - 0.02);
      b.slot('rock').ellipsoid(-s.w * 0.22, y + 0.07, 0, 0.1, 0.08, 0.08, 12).ellipsoid(s.w * 0.3, y + 0.06, 0.03, 0.07, 0.05, 0.06, 10);
      for (let i = 0; i < 26; i++) { const x = -s.w * 0.42 + ((i * 37) % 100) * 0.0084 * s.w; leaf(b, [x, y + 0.05, -s.d * 0.18 + ((i * 13) % 10) * s.d * 0.03], i * 1.9, 1.25, h * (0.35 + ((i * 7) % 5) * 0.08), 0.018); }
      b.slot('fish'); for (let i = 0; i < 6; i++) b.group((g) => { g.move(-s.w * 0.36 + i * s.w * 0.14, y + h * (0.4 + 0.09 * ((i * 3) % 5)), -0.02 + 0.03 * (i % 3)).rotY(i % 2 ? 18 : 196); g.ellipsoid(0, 0, 0, 0.032, 0.013, 0.007, 12); g.quad([-0.028, 0, 0], [-0.052, 0.014, 0], [-0.046, 0, 0], [-0.052, -0.014, 0]).quad([-0.028, 0, 0], [-0.052, -0.014, 0], [-0.046, 0, 0], [-0.052, 0.014, 0]); });
      b.slot('bulb').box(0, s.h - 0.056, 0, s.w * 0.8, 0.006, 0.02);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13 }).rect(0, 0, s.w - 0.04, s.d - 0.04); },
  },
  {
    id: 'book-stack', name: 'Books', group: 'Decor', tags: ['books', 'shelf', 'study'], mount: 'surface', z: 0.75,
    size: [0.4, 0.22, 0.26], min: [0.1, 0.12, 0.1], max: [1.5, 0.3, 0.36], cost: 1200, materials: { books: 'books' }, parts: { books: 'Books' },
    build: (b, s) => { books(b, -s.w / 2, s.w / 2, 0, 0, s.h * 1.08, s.d, Math.round(s.w * 97)); },
    plan: (k, s) => { k.with({ weight: 0.13 }).rect(0, 0, s.w, s.d); },
  },
];

export const ELECTRONICS: ItemDef[] = [
  {
    id: 'tv', name: 'Television', group: 'Electronics', tags: ['tv', 'screen', 'living', 'bedroom'], mount: 'wall', z: 0.9,
    size: [1.45, 0.06, 0.83], min: [0.6, 0.03, 0.35], max: [2.6, 0.3, 1.5], front: 1.8, cost: 78000,
    materials: { body: 'black-metal', screen: 'screen' }, parts: { body: 'Frame', screen: 'Screen' }, options: { stand: toggle('On a stand', false) },
    build: (b, s) => {
      const y = s.on('stand') ? 0.07 : 0;
      const z = s.on('stand') ? 0 : -s.d / 2 + 0.035;
      b.slot('body').box(0, y, z, s.w, s.h - y, 0.03, { r: 0.004 }).box(0, y + s.h * 0.2, z - 0.02, s.w * 0.5, s.h * 0.4, 0.03);
      b.slot('screen').quad([-s.w / 2 + 0.008, y + 0.008, z + 0.0155], [s.w / 2 - 0.008, y + 0.008, z + 0.0155], [s.w / 2 - 0.008, s.h - 0.008, z + 0.0155], [-s.w / 2 + 0.008, s.h - 0.008, z + 0.0155], UNIT);
      if (s.on('stand')) for (const k of [-1, 1]) b.slot('body').box(k * s.w * 0.32, 0, 0, 0.03, 0.012, 0.22, { r: 0.003 }).box(k * s.w * 0.32, 0, 0, 0.02, 0.09, 0.02);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d); k.with({ weight: 0.35 }).line(-s.w / 2, -s.d / 2, s.w / 2, -s.d / 2); },
  },
  {
    id: 'soundbar', name: 'Sound bar', group: 'Electronics', tags: ['speaker', 'audio', 'living'], mount: 'surface', z: 0.46,
    size: [1.0, 0.09, 0.07], min: [0.5, 0.06, 0.05], max: [1.6, 0.15, 0.12], cost: 18500, materials: { body: 'black-metal', cloth: 'linen-charcoal' }, parts: { body: 'Body', cloth: 'Cloth' },
    build: (b, s) => { b.slot('cloth').box(0, 0.004, 0, s.w, s.h - 0.004, s.d, { r: 0.02, seg: 4 }); b.slot('body').box(0, s.h - 0.004, 0, s.w - 0.06, 0.005, s.d - 0.045).box(0, 0, 0, s.w - 0.08, 0.004, s.d - 0.04); },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.02); },
  },
  {
    id: 'speaker', name: 'Floor speaker', group: 'Electronics', tags: ['audio', 'music', 'home theatre'],
    size: [0.24, 0.3, 1.0], min: [0.14, 0.15, 0.25], max: [0.45, 0.5, 1.5], cost: 42000, materials: { body: 'walnut', cone: 'rubber', trim: 'gunmetal', cap: 'aluminium' }, parts: { body: 'Cabinet', cone: 'Cones', trim: 'Rings' },
    build: (b, s) => {
      b.slot('body').box(0, 0.02, 0, s.w, s.h - 0.02, s.d, { r: 0.008, seg: 2 }); b.slot('trim').box(0, 0, 0, s.w + 0.03, 0.02, s.d + 0.03, { r: 0.004 });
      const drv = (y: number, r: number) => b.group((g) => { g.move(0, y, s.d / 2 - 0.002).rotX(90); g.slot('trim').lathe(0, 0, 0, [[r, 0], [r, 0.006], [r * 0.9, 0.008], [r * 0.86, 0.004]], { seg: 32 }); g.slot('cone').lathe(0, 0, 0, [[r * 0.88, 0.004], [r * 0.76, 0.008], [r * 0.7, 0.003], [r * 0.3, 0.0025]], { seg: 32, crease: 60 }); g.slot('cap').lathe(0, 0.0022, 0, [[r * 0.3, 0], [r * 0.2, 0.008], [0, 0.012]], { seg: 24, crease: 80 }); });
      const r = s.w * 0.36;
      drv(s.h - 0.1, r * 0.4); drv(s.h - 0.1 - r * 1.7, r); if (s.h > 0.7) { drv(s.h - 0.12 - r * 3.9, r); }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).circle(0, -s.d * 0.2, s.w * 0.24); },
  },
  {
    id: 'ac-split', name: 'Air conditioner', group: 'Electronics', tags: ['ac', 'split', 'cooling', 'bedroom'], mount: 'wall', z: 2.2,
    size: [0.9, 0.22, 0.3], min: [0.6, 0.15, 0.22], max: [1.3, 0.3, 0.4], cost: 38000, materials: { body: 'plastic-white', vent: 'plastic-black' }, parts: { body: 'Body', vent: 'Louvre' },
    build: (b, s) => {
      const z0 = -s.d / 2;
      const prof: Vec2[] = [{ x: 0, y: 0.02 }, { x: s.d * 0.62, y: 0 }, { x: s.d * 0.92, y: s.h * 0.16 }, { x: s.d, y: s.h * 0.4 }, { x: s.d, y: s.h * 0.86 }, { x: s.d * 0.9, y: s.h }, { x: 0, y: s.h }];
      b.slot('body').group((g) => g.move(0, 0, z0).rotY(-90).extrude(prof, [], 0, s.w, { smooth: false }));
      b.slot('vent').group((g) => g.move(0, 0.014, z0 + s.d * 0.76).rotX(28).box(0, 0, 0, s.w * 0.86, 0.006, 0.055));
      b.slot('body').group((g) => g.move(0, 0.004, z0 + s.d * 0.8).rotX(40).box(0, 0, 0, s.w * 0.85, 0.006, 0.05));
    },
    plan: (k, s) => { k.with({ dash: [1.2, 0.8] }).rect(0, 0, s.w, s.d); k.with({ dash: [1.2, 0.8] }).line(-s.w / 2, -s.d / 2 + 0.05, s.w / 2, -s.d / 2 + 0.05); },
  },
  {
    id: 'computer', name: 'Computer', group: 'Study', tags: ['desk', 'monitor', 'study', 'office', 'laptop'], mount: 'surface', z: 0.75,
    size: [0.62, 0.42, 0.5], min: [0.3, 0.22, 0.2], max: [1.6, 0.6, 0.7], cost: 95000, materials: { body: 'aluminium', screen: 'screen', keys: 'plastic-white' }, parts: { body: 'Metal', screen: 'Screen', keys: 'Keyboard' },
    options: { style: choice('Type', [['desktop', 'Desktop'], ['laptop', 'Laptop'], ['dual', 'Two monitors']]) },
    build: (b, s) => {
      const st = s.str('style');
      const mon = (x: number, w: number, turn: number) => b.group((g) => { g.move(x, 0, -s.d * 0.24).rotY(turn); const h = w * 0.57; g.slot('body').box(0, 0, 0, 0.2, 0.008, 0.18, { r: 0.003 }).box(0, 0, -0.04, 0.05, s.h - h * 0.6, 0.01).box(0, s.h - h, 0, w, h, 0.016, { r: 0.004 }); g.slot('screen').quad([-w / 2 + 0.006, s.h - h + 0.006, 0.0085], [w / 2 - 0.006, s.h - h + 0.006, 0.0085], [w / 2 - 0.006, s.h - 0.006, 0.0085], [-w / 2 + 0.006, s.h - 0.006, 0.0085], UNIT); });
      if (st === 'laptop') {
        const w = Math.min(0.36, s.w), d = w * 0.68;
        b.slot('body').box(0, 0, 0.02, w, 0.013, d, { r: 0.004 }); b.slot('keys').box(0, 0.013, 0.0, w * 0.86, 0.001, d * 0.46);
        b.group((g) => { g.move(0, 0.012, 0.02 - d / 2).rotX(-16); g.slot('body').box(0, 0, 0, w, d, 0.006, { r: 0.002 }); g.slot('screen').quad([-w / 2 + 0.006, 0.01, 0.0035], [w / 2 - 0.006, 0.01, 0.0035], [w / 2 - 0.006, d - 0.006, 0.0035], [-w / 2 + 0.006, d - 0.006, 0.0035], UNIT); });
        return;
      }
      if (st === 'dual') { mon(-s.w / 4, s.w * 0.49, 9); mon(s.w / 4, s.w * 0.49, -9); } else mon(0, s.w, 0);
      b.slot('keys').box(-0.04, 0, s.d * 0.3, 0.38, 0.014, 0.12, { r: 0.004 }).cushion(0.21, 0, s.d * 0.3, 0.06, 0.028, 0.1, { puff: 0.006, r: 0.012, seg: 5 });
    },
    plan: (k, s) => { k.with({ weight: 0.15 }).rect(0, s.d * 0.24, Math.min(s.w, 0.62), 0.04).rect(-0.04, -s.d * 0.3, 0.38, 0.12); },
  },
  {
    id: 'projector-screen', name: 'Cinema screen', group: 'Electronics', tags: ['home theatre', 'projector', 'movie', 'luxury'], mount: 'wall', z: 0.6,
    size: [2.8, 0.05, 1.6], min: [1.5, 0.03, 0.9], max: [5.5, 0.1, 3.2], front: 2.6, cost: 65000, materials: { frame: 'rubber', screen: 'screen' }, parts: { frame: 'Border', screen: 'Picture' },
    build: (b, s) => { b.slot('frame').box(0, 0, 0, s.w, s.h, s.d, { r: 0.004 }); b.slot('screen').quad([-s.w / 2 + 0.06, 0.06, s.d / 2 + 0.001], [s.w / 2 - 0.06, 0.06, s.d / 2 + 0.001], [s.w / 2 - 0.06, s.h - 0.06, s.d / 2 + 0.001], [-s.w / 2 + 0.06, s.h - 0.06, s.d / 2 + 0.001], UNIT); },
    plan: (k, s) => { k.with({ weight: 0.4 }).line(-s.w / 2, 0, s.w / 2, 0); },
  },
  {
    id: 'switchboard', name: 'Switches and sockets', group: 'Electronics', tags: ['electrical', 'switch', 'socket', 'power'], mount: 'wall', z: 1.1,
    size: [0.22, 0.02, 0.09], min: [0.08, 0.01, 0.06], max: [0.4, 0.04, 0.2], cost: 1400, materials: { plate: 'plastic-white', key: 'plastic-white', hole: 'plastic-black' }, parts: { plate: 'Plate', key: 'Switches' },
    build: (b, s) => { b.slot('plate').box(0, 0, 0, s.w, s.h, s.d * 0.6, { r: 0.003 }); const n = Math.max(1, Math.round(s.w / 0.045)); for (let i = 0; i < n; i++) { const x = -s.w / 2 + (s.w * (i + 0.5)) / n; if (i === n - 1 && n > 2) for (const [q, y] of [[0, 0.62], [-0.01, 0.4], [0.01, 0.4]]) b.slot('hole').group((g) => g.move(x + q!, s.h * y!, s.d * 0.3).rotX(90).cylinder(0, 0, 0, 0.003, 0.0008, { seg: 10 })); else b.slot('key').group((g) => g.move(x, s.h * 0.16, s.d * 0.3).rotX(-4).box(0, 0, 0, (s.w / n) * 0.8, s.h * 0.68, 0.006, { r: 0.0015 })); } },
    plan: (k, s) => { k.with({ weight: 0.2 }).circle(0, 0, 0.04).line(0, 0, 0.1, -0.1); },
  },
];

export const POOJA: ItemDef[] = [
  {
    id: 'mandir', name: 'Pooja mandir', group: 'Pooja', tags: ['temple', 'pooja', 'prayer', 'altar'],
    size: [0.9, 0.5, 1.9], min: [0.4, 0.3, 0.6], max: [2.4, 1.0, 2.8], front: 1.0, cost: 72000, light: { lumens: 300, kelvin: 2500 },
    materials: { wood: 'teak', panel: 'teak', deity: 'brass-polished', cloth: 'cotton-madder', bell: 'brass', flame: 'flame', glow: 'bulb', back: 'onyx-honey', marigold: 'blossom-orange' }, parts: { wood: 'Temple', panel: 'Drawers', deity: 'Idol', cloth: 'Cloth', bell: 'Bells and lamps', back: 'Backdrop', marigold: 'Garland' },
    options: { style: choice('Style', [['shikhara', 'Temple spire'], ['dome', 'Marble dome'], ['modern', 'Modern niche']]), bells: toggle('Bells', true), base: toggle('Drawers below', true) },
    build: (b, s) => {
      const st = s.str('style');
      const { w, d } = s;
      const by = s.on('base') ? Math.min(0.75, s.h * 0.4) : 0.06;
      b.slot('wood').box(0, 0, 0, w * 0.94, by - 0.04, d * 0.94, { r: 0.004 }).box(0, by - 0.04, 0, w, 0.04, d, { r: 0.006 });
      if (s.on('base')) for (let i = 0; i < 2; i++) for (const k of [-1, 1]) { b.slot('panel').box(k * w * 0.23, 0.05 + i * (by - 0.12) * 0.5, d * 0.47 + 0.004, w * 0.44, (by - 0.14) * 0.48, 0.016, { r: 0.003 }); b.slot('bell').group((g) => g.move(k * w * 0.23, 0.05 + (i + 0.45) * (by - 0.12) * 0.5, d * 0.47 + 0.012).rotX(90).lathe(0, 0, 0, [[0.005, 0], [0.012, 0.012], [0, 0.018]], { seg: 14 })); }
      const top = st === 'modern' ? s.h : by + (s.h - by) * 0.58;
      const ph = top - by;
      b.slot('back').box(0, by, -d / 2 + 0.03, w * 0.9, ph, 0.02);
      const px = w / 2 - 0.05, pz = d / 2 - 0.05;
      if (st === 'modern') {
        b.slot('wood'); for (const k of [-1, 1]) b.box(k * (w / 2 - 0.02), by, 0, 0.04, ph, d * 0.94, { r: 0.003 }); b.box(0, s.h - 0.04, 0, w, 0.04, d * 0.94, { r: 0.003 });
        const n = Math.round(w / 0.05); for (let i = 1; i < n; i++) if (Math.abs(i / n - 0.5) > 0.27) b.box(-w / 2 + (w * i) / n, by, d * 0.42, 0.014, ph - 0.04, 0.014);
        b.slot('glow').box(0, s.h - 0.048, -d * 0.3, w * 0.8, 0.008, 0.012);
      } else {
        b.slot('wood');
        for (const x of [-1, 1]) for (const z of [-1, 1]) b.lathe(x * px, by, z * pz, [[0, 0], [0.034, 0], [0.034, 0.03], [0.02, 0.05], [0.026, 0.09], [0.018, 0.14], [0.018, ph - 0.12], [0.03, ph - 0.07], [0.02, ph - 0.05], [0.036, ph - 0.02], [0.036, ph], [0, ph]], { seg: 18, crease: 50 });
        // Scalloped arch across the front.
        const aw = w / 2 - 0.06;
        const pts: Vec2[] = [{ x: -aw, y: ph }, { x: -aw, y: ph * 0.62 }];
        const lobes = 7;
        for (let i = 0; i < lobes; i++) for (let q = 1; q <= 5; q++) { const t = (i + q / 5) / lobes; const a = Math.PI * (1 - t); const lobe = 0.022 * Math.sin((q / 5) * Math.PI); pts.push({ x: Math.cos(a) * (aw * 0.94 + lobe), y: ph * 0.62 + Math.sin(a) * (ph * 0.27 + lobe) }); }
        pts.push({ x: aw, y: ph * 0.62 }, { x: aw, y: ph });
        b.group((g) => g.move(0, by, 0).extrude([...pts].reverse(), [], pz, 0.02));
        b.box(0, top, 0, w, 0.03, d, { r: 0.006 }).box(0, top + 0.03, 0, w * 0.92, 0.025, d * 0.92, { r: 0.006 });
        const rh = s.h - top - 0.055;
        if (st === 'dome') { const r = Math.min(w, d) * 0.42; b.lathe(0, top + 0.055, 0, [[r * 0.8, 0], [r * 0.84, rh * 0.1], [r, rh * 0.28], [r * 0.94, rh * 0.5], [r * 0.6, rh * 0.72], [r * 0.2, rh * 0.84], [0.03, rh * 0.9]], { seg: 40, crease: 70 }); }
        else { const n = 8; for (let i = 0; i < n; i++) { const k = (1 - i / n) ** 0.72; b.box(0, top + 0.055 + (rh * 0.88 * i) / n, 0, w * 0.62 * k, (rh * 0.88) / n * 0.72, d * 0.72 * k, { r: 0.006 }).box(0, top + 0.055 + (rh * 0.88 * (i + 0.72)) / n, 0, w * 0.55 * k, (rh * 0.88) / n * 0.3, d * 0.65 * k); } for (const k of [-1, 1]) b.lathe(k * w * 0.4, top + 0.055, 0, [[0.05, 0], [0.055, 0.03], [0.03, 0.09], [0.008, 0.13], [0.014, 0.145], [0, 0.17]], { seg: 20, crease: 60 }); }
        b.slot('deity').lathe(0, s.h - rh * 0.12, 0, [[0.02, 0], [0.026, rh * 0.03], [0.008, rh * 0.05], [0.014, rh * 0.08], [0, rh * 0.12]], { seg: 16, crease: 60 });
        b.slot('glow').box(0, top - 0.012, -pz + 0.04, w * 0.5, 0.006, 0.012);
      }
      // Idol: seated Ganesha-like figure on a low throne.
      const k = Math.min(w * 0.34, ph * 0.4);
      b.slot('cloth').box(0, by, -d * 0.05, k * 1.5, k * 0.2, d * 0.5, { r: 0.004 });
      b.slot('deity').group((g) => {
        g.move(0, by + k * 0.2, -d * 0.05);
        g.lathe(0, 0, 0, [[0, 0], [k * 0.46, 0], [k * 0.5, k * 0.05], [k * 0.4, k * 0.1], [0, k * 0.1]], { seg: 28, crease: 50 });
        g.ellipsoid(0, k * 0.2, k * 0.06, k * 0.38, k * 0.12, k * 0.22, 22).ellipsoid(0, k * 0.4, 0, k * 0.23, k * 0.24, k * 0.2, 22).ellipsoid(0, k * 0.72, 0.01, k * 0.15, k * 0.15, k * 0.14, 20);
        for (const q of [-1, 1]) { g.ellipsoid(q * k * 0.21, k * 0.73, -0.004, k * 0.12, k * 0.12, k * 0.02, 14); g.tube([[q * k * 0.2, k * 0.54, 0], [q * k * 0.36, k * 0.42, k * 0.06], [q * k * 0.33, k * 0.54, k * 0.16]], k * 0.045, { seg: 9 }); }
        g.tube([[0, k * 0.72, k * 0.1], [0, k * 0.56, k * 0.2], [k * 0.05, k * 0.4, k * 0.21], [k * 0.11, k * 0.38, k * 0.2]], (t) => k * (0.055 - 0.025 * t), { seg: 10 });
        g.lathe(0, k * 0.83, 0, [[k * 0.13, 0], [k * 0.11, k * 0.07], [k * 0.06, k * 0.13], [0, k * 0.2]], { seg: 18, crease: 60 });
      });
      b.slot('marigold').tube(Array.from({ length: 15 }, (_, i) => { const t = i / 14; return [(t - 0.5) * k * 1.0, by + k * (0.95 - 0.55 * Math.sin(Math.PI * t)), -d * 0.05 + k * 0.24] as Vec3; }), k * 0.03, { seg: 7 });
      for (const q of [-1, 1]) {
        b.slot('bell').lathe(q * w * 0.27, by, d * 0.22, [[0, 0], [0.03, 0], [0.012, 0.012], [0.009, 0.06], [0.036, 0.075], [0.034, 0.08], [0, 0.07]], { seg: 18, crease: 50 });
        b.slot('flame').ellipsoid(q * w * 0.27, by + 0.095, d * 0.22 + 0.02, 0.005, 0.015, 0.005, 6);
        if (s.on('bells') && st !== 'modern') { b.slot('bell').cylinder(q * w * 0.26, top - 0.2, pz - 0.03, 0.002, 0.2, { seg: 5 }).lathe(q * w * 0.26, top - 0.27, pz - 0.03, [[0.034, 0], [0.03, 0.012], [0.022, 0.045], [0.01, 0.065], [0, 0.07]], { seg: 18, crease: 60 }); }
      }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.15 }).path([{ x: -s.w * 0.3, y: -s.d * 0.3 }, { x: 0, y: s.d * 0.32 }, { x: s.w * 0.3, y: -s.d * 0.3 }], true).circle(0, -s.d * 0.04, 0.05); },
  },
  {
    id: 'diya', name: 'Oil lamp', group: 'Pooja', tags: ['diya', 'samai', 'lamp', 'brass', 'temple'],
    size: [0.24, 0.24, 0.75], min: [0.08, 0.08, 0.1], max: [0.5, 0.5, 1.6], cost: 5400, light: { lumens: 60, kelvin: 2000 },
    materials: { metal: 'brass-polished', flame: 'flame' }, parts: { metal: 'Brass' },
    build: (b, s) => {
      const r = Math.min(s.w, s.d) / 2, h = s.h;
      b.slot('metal').lathe(0, 0, 0, [[0, 0], [r * 0.9, 0], [r * 0.86, h * 0.03], [r * 0.4, h * 0.08], [r * 0.16, h * 0.14], [r * 0.28, h * 0.2], [r * 0.13, h * 0.26], [r * 0.13, h * 0.5], [r * 0.26, h * 0.56], [r * 0.13, h * 0.62], [r * 0.16, h * 0.76], [r * 0.95, h * 0.82], [r, h * 0.85], [r * 0.9, h * 0.84], [r * 0.14, h * 0.8], [r * 0.12, h * 0.86], [r * 0.2, h * 0.9], [r * 0.06, h * 0.96], [0, h]], { seg: 32, crease: 60 });
      for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 + Math.PI / 2; b.slot('flame').ellipsoid(Math.cos(a) * r * 0.86, h * 0.87, Math.sin(a) * r * 0.86, 0.006, 0.017, 0.006, 6); }
    },
    plan: (k, s) => { k.circle(0, 0, s.w / 2).circle(0, 0, s.w * 0.1); },
  },
  {
    id: 'tulsi', name: 'Tulsi planter', group: 'Pooja', tags: ['tulsi', 'vrindavan', 'courtyard', 'plant'], outdoor: true,
    size: [0.6, 0.6, 1.4], min: [0.3, 0.3, 0.7], max: [1.2, 1.2, 2.0], cost: 9800,
    materials: { stone: 'marble-makrana', trim: 'terracotta', soil: 'soil', leaf: 'leaf-olive', stem: 'bark' }, parts: { stone: 'Pedestal', trim: 'Bands', leaf: 'Leaves' },
    build: (b, s) => {
      const w = Math.min(s.w, s.d), h = s.h * 0.6;
      b.slot('stone').box(0, 0, 0, w, h * 0.1, w, { r: 0.006 }).box(0, h * 0.1, 0, w * 0.84, h * 0.08, w * 0.84, { r: 0.006 }).box(0, h * 0.18, 0, w * 0.64, h * 0.6, w * 0.64, { r: 0.006 }).box(0, h * 0.84, 0, w * 0.86, h * 0.16, w * 0.86, { r: 0.01, skip: 'Y' });
      b.slot('trim').box(0, h * 0.78, 0, w * 0.76, h * 0.06, w * 0.76, { r: 0.006 });
      for (let i = 0; i < 4; i++) b.group((g) => { g.rotY(i * 90); g.slot('trim').extrude([{ x: -w * 0.12, y: h * 0.3 }, { x: w * 0.12, y: h * 0.3 }, { x: w * 0.12, y: h * 0.5 }, { x: 0, y: h * 0.64 }, { x: -w * 0.12, y: h * 0.5 }], [], w * 0.32 + 0.002, 0.008); });
      b.slot('soil').face([{ x: -w * 0.42, y: -w * 0.42 }, { x: w * 0.42, y: -w * 0.42 }, { x: w * 0.42, y: w * 0.42 }, { x: -w * 0.42, y: w * 0.42 }], [], (p) => [p.x, h - 0.01, -p.y], [0, 1, 0]);
      const ph = s.h - h;
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4, o = w * 0.34 * (0.3 + 0.7 * ((i * 5) % 7) / 7), l = ph * (0.6 + 0.35 * ((i * 3) % 5) / 5);
        b.slot('stem').rod([Math.cos(a) * 0.02, h, Math.sin(a) * 0.02], [Math.cos(a) * o, h + l, Math.sin(a) * o], 0.004, 6);
        for (let q = 0; q < 14; q++) { const t = 0.25 + q * 0.056; leaf(b, [Math.cos(a) * o * t, h + l * t, Math.sin(a) * o * t], a + q * 2.2, 0.35, 0.05, 0.026); }
      }
    },
    plan: (k, s) => { const w = Math.min(s.w, s.d); k.rect(0, 0, w, w).rect(0, 0, w * 0.64, w * 0.64).circle(0, 0, w * 0.2); },
  },
];
