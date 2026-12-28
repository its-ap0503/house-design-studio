import { type MeshBuilder, arc, roundRect } from '@/build/mesh';
import { type ItemDef, type Shape, books, carcass, choice, front, legs, number, toggle } from './kit';

const plainPlan: ItemDef['plan'] = (k, s) => { k.rect(0, 0, s.w, s.d); };

/** Plinth, legs or nothing under a cabinet; gives the height where the carcass starts. */
function base(b: MeshBuilder, s: Shape, style: string): number {
  if (style === 'legs') { b.slot('legs'); legs(b, s.w, s.d, 0.14, 'taper', 0.07, 0.014); return 0.14; }
  if (style === 'metal') {
    b.slot('legs');
    legs(b, s.w, s.d, 0.16, 'square', 0.02, 0.01);
    for (const z of [-1, 1]) b.box(0, 0.14, z * (s.d / 2 - 0.02), s.w - 0.06, 0.02, 0.02);
    for (const x of [-1, 1]) b.box(x * (s.w / 2 - 0.02), 0.14, 0, 0.02, 0.02, s.d - 0.06);
    return 0.16;
  }
  if (style === 'float') return 0;
  b.slot('plinth').box(0, 0, -0.02, s.w - 0.01, 0.07, s.d - 0.05);
  return 0.07;
}

const BASE = choice('Base', [['plinth', 'Plinth'], ['legs', 'Tapered legs'], ['metal', 'Metal frame'], ['float', 'Wall hung']], 'legs');
const FACE = choice('Doors', [['plain', 'Flat'], ['shaker', 'Framed'], ['slat', 'Slatted'], ['cane', 'Cane'], ['glass', 'Glass']]);
type Face = 'plain' | 'shaker' | 'slat' | 'cane' | 'glass';

/** Little things that make a shelf look lived in. */
export function ornament(b: MeshBuilder, x: number, y: number, z: number, kind: number, k = 1): void {
  if (kind === 0) b.slot('decor').lathe(x, y, z, [[0, 0], [0.035 * k, 0], [0.055 * k, 0.05 * k], [0.05 * k, 0.1 * k], [0.022 * k, 0.15 * k], [0.026 * k, 0.17 * k], [0.02 * k, 0.17 * k], [0.017 * k, 0.15 * k]], { seg: 24, crease: 60 });
  else if (kind === 1) b.slot('decor').ellipsoid(x, y + 0.05 * k, z, 0.05 * k, 0.05 * k, 0.05 * k, 20);
  else if (kind === 2) {
    b.slot('decor').box(x, y, z, 0.14 * k, 0.18 * k, 0.012, { r: 0.002 });
    b.slot('picture').quad([x - 0.058 * k, y + 0.012, z + 0.0065], [x + 0.058 * k, y + 0.012, z + 0.0065], [x + 0.058 * k, y + 0.168 * k, z + 0.0065], [x - 0.058 * k, y + 0.168 * k, z + 0.0065], [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
  } else if (kind === 3) {
    b.slot('decor').lathe(x, y, z, [[0, 0], [0.04 * k, 0], [0.052 * k, 0.09 * k], [0.046 * k, 0.09 * k], [0, 0.08 * k]], { seg: 24, crease: 50 });
    b.slot('leaf');
    for (let i = 0; i < 16; i++) {
      const a = i * 2.4;
      const l = (0.08 + 0.05 * ((i * 7) % 5) / 5) * k;
      const t = 0.5 + (i % 4) * 0.22;
      const c = Math.cos(a), q = Math.sin(a);
      const p0 = [x + c * 0.01, y + 0.08 * k, z + q * 0.01] as const;
      const tip = [x + c * l * Math.sin(t), y + 0.08 * k + l * Math.cos(t) + 0.02, z + q * l * Math.sin(t)] as const;
      const wd = 0.02 * k;
      const mid = [(p0[0] + tip[0]) / 2, (p0[1] + tip[1]) / 2 + 0.012, (p0[2] + tip[2]) / 2] as const;
      b.quad([p0[0], p0[1], p0[2]], [mid[0] - q * wd, mid[1], mid[2] + c * wd], [tip[0], tip[1], tip[2]], [mid[0] + q * wd, mid[1], mid[2] - c * wd]);
      b.quad([p0[0], p0[1], p0[2]], [mid[0] + q * wd, mid[1], mid[2] - c * wd], [tip[0], tip[1], tip[2]], [mid[0] - q * wd, mid[1], mid[2] + c * wd]);
    }
  } else b.slot('decor').box(x, y, z, 0.2 * k, 0.09 * k, 0.15 * k, { r: 0.006 });
}

const CABINET = { body: 'oak', front: 'oak', handle: 'black-metal', legs: 'black-metal', plinth: 'black-metal', cane: 'cane', glass: 'glass' };
const CABINET_PARTS = { body: 'Body', front: 'Doors and drawers', handle: 'Pulls', legs: 'Legs', cane: 'Cane panels', glass: 'Glass' };
const SHELF = { books: 'books', decor: 'ceramic-sand', picture: 'art-4', leaf: 'leaf' };

export const STORAGE: ItemDef[] = [
  {
    id: 'wardrobe', name: 'Wardrobe', group: 'Storage', tags: ['bedroom', 'almirah', 'closet', 'built-in'],
    size: [2.1, 0.6, 2.4], min: [0.6, 0.45, 1.8], max: [5.0, 0.75, 3.3], front: 0.7, cost: 88000,
    materials: { body: 'oak', front: 'paint:#efece4:satin', handle: 'brass', plinth: 'paint:#efece4:satin', mirror: 'mirror', cane: 'cane', glass: 'glass-grey' }, parts: { body: 'Body', front: 'Doors', handle: 'Pulls', plinth: 'Plinth', mirror: 'Mirror', cane: 'Cane panels', glass: 'Glass' },
    options: { doors: choice('Doors', [['hinged', 'Hinged'], ['sliding', 'Sliding'], ['open', 'Open, no doors']]), face: FACE, mirror: toggle('Mirror on one door', false), loft: toggle('Loft cabinets above', false), fluted: toggle('Fluted fronts', false) },
    build: (b, s) => {
      const loft = s.on('loft') ? Math.min(0.55, s.h * 0.24) : 0;
      const p = 0.08;
      const h = s.h - loft - p;
      b.slot('plinth').box(0, 0, -0.02, s.w, p, s.d - 0.05);
      const mode = s.str('doors');
      const depth = s.d - 0.024;
      const units = Math.max(1, Math.round(s.w / (mode === 'sliding' ? 1.1 : 0.95)));
      const uw = s.w / units;
      for (let i = 0; i < units; i++) {
        const x = -s.w / 2 + uw * (i + 0.5);
        if (mode === 'open') {
          carcass(b, x, p, -0.012, uw, h, depth, 0.018);
          b.slot('handle').rod([x - uw / 2 + 0.02, p + h - 0.12, 0], [x + uw / 2 - 0.02, p + h - 0.12, 0], 0.012);
          clothes(b, x, uw - 0.12, p + h - 0.12, i);
          b.slot('body').box(x, p + 0.42, -0.01, uw - 0.04, 0.018, depth - 0.02);
          for (let q = 0; q < 2; q++) front(b, x, p + 0.02 + q * 0.2, s.d / 2 - 0.03, uw - 0.04, 0.2, 'drawer', { handle: 'bar' });
        } else b.slot('body').box(x, p, -0.012, uw, h, depth, { r: 0.001 });
        if (loft) b.slot('body').box(x, p + h, -0.012, uw, loft, depth, { r: 0.001 });
      }
      const face = s.str('face') as Face;
      if (mode === 'hinged') {
        const n = Math.max(1, Math.round(s.w / 0.48));
        const w = s.w / n;
        for (let i = 0; i < n; i++) {
          const x = -s.w / 2 + w * (i + 0.5);
          if (s.on('fluted')) flutes(b, x, p, s.d / 2 - 0.012, w - 0.004, h, i);
          else front(b, x, p, s.d / 2 - 0.006, w, h, 'door', { face }, i);
          if (s.on('mirror') && i === Math.floor(n / 2)) b.slot('mirror').box(x, p + 0.05, s.d / 2 - 0.003, w - 0.06, h - 0.1, 0.006);
          if (loft) front(b, x, p + h, s.d / 2 - 0.006, w, loft, 'door', { face, handle: 'none' }, i);
        }
      } else if (mode === 'sliding') {
        const n = Math.max(2, Math.round(s.w / 1.05));
        const w = s.w / n;
        for (let i = 0; i < n; i++) {
          const x = -s.w / 2 + w * (i + 0.5);
          const z = s.d / 2 - (i % 2 ? 0.026 : 0.004);
          if (s.on('fluted')) flutes(b, x, p, z - 0.006, w - 0.002, h, i, true);
          else front(b, x, p, z, w + (i % 2 ? 0.02 : 0), h, 'door', { face, handle: 'none' }, i);
          b.slot('handle').box(x + (i % 2 ? 1 : -1) * (w / 2 - 0.016), p, z + 0.003, 0.03, h, 0.008);
          if (s.on('mirror') && i === 0) b.slot('mirror').box(x, p + 0.03, z + 0.002, w - 0.08, h - 0.06, 0.005);
          if (loft) front(b, x, p + h, s.d / 2 - 0.006, w, loft, 'door', { face, handle: 'none' }, i);
        }
      }
    },
    plan: (k, s) => {
      k.rect(0, 0, s.w, s.d);
      k.with({ weight: 0.13 }).line(-s.w / 2 + 0.05, 0, s.w / 2 - 0.05, 0);
      const n = Math.round(s.w / 0.09);
      for (let i = 1; i < n; i++) { const x = -s.w / 2 + (s.w * i) / n; const t = 0.03 * Math.sin(i * 2.3); k.line(x - t, -s.d * 0.3, x + t, s.d * 0.3); }
      if (s.str('doors') === 'sliding') k.with({ weight: 0.2 }).line(-s.w / 2, -s.d / 2 + 0.03, 0.05, -s.d / 2 + 0.03).line(-0.05, -s.d / 2 + 0.01, s.w / 2, -s.d / 2 + 0.01);
    },
  },
  {
    id: 'bookshelf', name: 'Bookshelf', group: 'Storage', tags: ['living', 'study', 'library'],
    size: [1.2, 0.32, 2.0], min: [0.4, 0.22, 0.8], max: [4.0, 0.45, 3.2], cost: 28000,
    materials: { ...CABINET, body: 'walnut', front: 'walnut', ...SHELF }, parts: { ...CABINET_PARTS, books: 'Books', decor: 'Ornaments' },
    options: { style: choice('Style', [['closed', 'With cupboards below'], ['open', 'Open shelves'], ['metal', 'Metal frame'], ['ladder', 'Ladder'], ['grid', 'Cube grid']]), filled: toggle('Books and ornaments', true) },
    build: (b, s) => {
      const st = s.str('style');
      const fill = s.on('filled');
      const t = 0.022;
      const stock = (x0: number, x1: number, y: number, z: number, h: number, seed: number) => {
        if (!fill) return;
        const w = x1 - x0;
        const kind = seed % 4;
        if (kind === 3) { ornament(b, (x0 + x1) / 2 - w * 0.2, y, z, (seed * 3) % 5, Math.min(1.1, h / 0.24)); ornament(b, (x0 + x1) / 2 + w * 0.22, y, z, (seed * 5 + 1) % 5, Math.min(1, h / 0.26)); return; }
        const cut = x0 + w * (0.55 + 0.2 * ((seed * 13) % 5) / 5);
        books(b, x0 + 0.015, cut, y, z, h - 0.03, s.d - 0.06, seed * 71 + 7);
        ornament(b, (cut + x1) / 2 + 0.01, y, z, (seed * 7) % 5, Math.min(0.95, (x1 - cut) / 0.16, h / 0.24));
      };
      if (st === 'metal' || st === 'ladder') {
        const rows = Math.max(3, Math.round(s.h / 0.4));
        b.slot('legs');
        const lean = st === 'ladder' ? s.d * 0.62 : 0;
        for (const x of [-1, 1]) {
          if (st === 'ladder') { b.bar([x * (s.w / 2 - 0.012), 0, s.d / 2 - 0.015], [x * (s.w / 2 - 0.012), s.h, s.d / 2 - lean], 0.022); b.bar([x * (s.w / 2 - 0.012), 0, -s.d / 2 + 0.012], [x * (s.w / 2 - 0.012), s.h, -s.d / 2 + 0.012], 0.022); }
          else for (const z of [-1, 1]) b.box(x * (s.w / 2 - 0.012), 0, z * (s.d / 2 - 0.012), 0.022, s.h, 0.022, { r: 0.002 });
        }
        for (let i = 0; i < rows; i++) {
          const y = 0.12 + ((s.h - 0.16) * i) / (rows - 1) * (st === 'ladder' ? 0.94 : 1);
          const d = s.d - (lean * y) / s.h - 0.01;
          b.slot('body').box(0, y, -s.d / 2 + d / 2 + 0.004, s.w - 0.03, 0.026, d, { r: 0.002 });
          if (i < rows - 1) stock(-s.w / 2 + 0.04, s.w / 2 - 0.04, y + 0.026, -s.d / 2 + d / 2, (s.h - 0.16) / (rows - 1) - 0.04, i + 1);
        }
        if (st === 'metal') { b.slot('legs'); b.bar([-s.w / 2 + 0.02, 0.15, -s.d / 2 + 0.01], [s.w / 2 - 0.02, s.h - 0.1, -s.d / 2 + 0.01], 0.012, 0.004); }
        return;
      }
      const low = st === 'closed' ? 0.62 : 0.06;
      carcass(b, 0, 0, 0, s.w, s.h, s.d, t);
      b.slot('body').box(0, 0, 0.0, s.w - 2 * t, 0.06, s.d - 0.03);
      const cols = Math.max(1, Math.round(s.w / (st === 'grid' ? 0.38 : 0.8)));
      const rows = Math.max(1, Math.round((s.h - low) / (st === 'grid' ? 0.38 : 0.34)));
      const cw = (s.w - t) / cols;
      const rh = (s.h - low - t) / rows;
      for (let c = 1; c < cols; c++) b.slot('body').box(-s.w / 2 + t / 2 + cw * c, 0.06, 0, t, s.h - 0.06 - t, s.d - 0.012);
      for (let r = 0; r < rows; r++) {
        const y = low + rh * r;
        b.slot('body').box(0, y, 0, s.w - 2 * t, t, s.d - 0.016);
        for (let c = 0; c < cols; c++) stock(-s.w / 2 + t + cw * c + 0.004, -s.w / 2 + cw * (c + 1) - 0.004, y + t, 0, rh - t, r * 3 + c * 5 + 1);
      }
      if (st === 'closed') {
        const n = Math.max(2, Math.round(s.w / 0.45));
        for (let i = 0; i < n; i++) front(b, -s.w / 2 + (s.w * (i + 0.5)) / n, 0.06, s.d / 2 + 0.012, s.w / n, low - 0.04, 'door', { handle: 'knob' }, i);
      }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13 }).line(-s.w / 2, -s.d / 2, s.w / 2, s.d / 2).line(-s.w / 2, s.d / 2, s.w / 2, -s.d / 2); },
  },
  {
    id: 'tv-unit', name: 'TV unit', group: 'Storage', tags: ['living', 'media', 'low'],
    size: [2.0, 0.42, 0.46], min: [0.9, 0.3, 0.25], max: [4.5, 0.6, 0.8], front: 1.8, cost: 32000,
    materials: { ...CABINET, ...SHELF, body: 'walnut', front: 'walnut', top: 'walnut' }, parts: { ...CABINET_PARTS, top: 'Top', decor: 'Ornaments' },
    options: { base: BASE, face: FACE, open: toggle('Open shelf in the middle', true), decor: toggle('Styled', true) },
    build: (b, s) => {
      const y = base(b, s, s.str('base'));
      const h = s.h - y - 0.02;
      const n = Math.max(2, Math.round(s.w / 0.6));
      const w = s.w / n;
      const open = s.on('open') && n > 2;
      for (let i = 0; i < n; i++) {
        const x = -s.w / 2 + w * (i + 0.5);
        const mid = open && i === Math.floor(n / 2);
        carcass(b, x, y, -0.009, w, h, s.d - 0.02);
        if (mid) { b.slot('body').box(x, y + h * 0.5, -0.012, w - 0.036, 0.016, s.d - 0.05); b.slot('screen').box(x, y + 0.02, 0.03, w * 0.6, 0.05, 0.22, { r: 0.004 }); }
        else front(b, x, y, s.d / 2, w, h, 'door', { face: s.str('face') as Face, handle: 'none' }, i);
      }
      b.slot('top').box(0, s.h - 0.02, 0, s.w + 0.006, 0.02, s.d + 0.004, { r: 0.002 });
      if (s.on('decor')) { ornament(b, -s.w / 2 + 0.2, s.h, 0.02, 3, 1.5); ornament(b, s.w / 2 - 0.2, s.h, 0, 0, 1.3); ornament(b, s.w / 2 - 0.36, s.h, 0.04, 4, 0.9); }
    },
    plan: plainPlan,
  },
  {
    id: 'tv-wall', name: 'TV wall with panelling', group: 'Storage', tags: ['living', 'media', 'feature', 'luxury'],
    size: [3.2, 0.42, 2.7], min: [1.8, 0.3, 2.0], max: [6.0, 0.6, 3.6], front: 2.0, cost: 165000,
    materials: { ...CABINET, ...SHELF, body: 'walnut', front: 'walnut', panel: 'marble-statuario', slats: 'walnut', frame: 'black-metal', screen: 'screen', glow: 'bulb' }, parts: { panel: 'Centre panel', slats: 'Slatted sides', body: 'Low unit', front: 'Doors', screen: 'Screen', decor: 'Ornaments', glow: 'Glow strip', frame: 'Trim' },
    options: { sides: choice('Sides', [['slats', 'Slatted wood'], ['shelves', 'Lit shelves'], ['plain', 'Flat panels']]), tv: number('Screen, inches', 65, 32, 98, 1), glow: toggle('Glow strip', true), decor: toggle('Styled', true) },
    light: { lumens: 900, kelvin: 3000 },
    build: (b, s) => {
      const tv = Math.min(s.num('tv') * 0.0254 * 0.872, s.w * 0.66);
      const th = tv * 0.5625;
      const cw = Math.max(tv + 0.3, s.w * 0.56);
      const back = -s.d / 2;
      const low = 0.42;
      const sw = (s.w - cw) / 2;
      b.slot('panel').box(0, 0.0, back + 0.03, cw, s.h, 0.05, { r: 0.002 });
      for (const k of [-1, 1]) {
        const x = k * (cw / 2 + sw / 2);
        const st = s.str('sides');
        if (st === 'slats') {
          b.slot('slats').box(x, 0, back + 0.01, sw, s.h, 0.018);
          const n = Math.max(3, Math.round(sw / 0.045));
          for (let i = 0; i < n; i++) b.box(x - sw / 2 + (sw * (i + 0.5)) / n, 0, back + 0.036, (sw / n) * 0.55, s.h, 0.034, { r: 0.002 });
        } else if (st === 'shelves') {
          b.slot('slats').box(x, 0, back + 0.01, sw, s.h, 0.018);
          for (const q of [-1, 1]) b.box(x + q * (sw / 2 - 0.012), low, back + 0.13, 0.024, s.h - low, 0.24);
          const rows = 5;
          for (let i = 0; i <= rows; i++) {
            const y = low + ((s.h - low - 0.024) * i) / rows;
            b.slot('slats').box(x, y, back + 0.13, sw - 0.04, 0.024, 0.24);
            if (i < rows) {
              if (s.on('glow')) b.slot('glow').box(x, y + (s.h - low) / rows - 0.012, back + 0.032, sw - 0.1, 0.008, 0.008);
              if (s.on('decor')) ornament(b, x, y + 0.024, back + 0.13, (i * 3 + (k > 0 ? 1 : 0)) % 5, Math.min(1.4, sw / 0.26));
            }
          }
        } else b.slot('slats').box(x, 0, back + 0.02, sw - 0.004, s.h, 0.036, { r: 0.002 });
        b.slot('frame').box(k * (cw / 2 + 0.003), 0, back + 0.035, 0.008, s.h, 0.054);
      }
      if (s.on('glow')) for (const k of [-1, 1]) b.slot('glow').box(k * (tv / 2 - 0.06), 1.12 - th / 2 + 0.05, back + 0.062, 0.01, th - 0.1, 0.008);
      const y = 1.12;
      b.slot('frame').box(0, y - th / 2, back + 0.095, tv + 0.012, th + 0.012, 0.035, { r: 0.004 });
      b.slot('screen').quad([-tv / 2, y - th / 2 + 0.006, back + 0.1135], [tv / 2, y - th / 2 + 0.006, back + 0.1135], [tv / 2, y + th / 2 + 0.006, back + 0.1135], [-tv / 2, y + th / 2 + 0.006, back + 0.1135], [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]);
      const uw = s.w - 0.3;
      const n = Math.max(3, Math.round(uw / 0.7));
      b.slot('body').box(0, 0.14, 0.02, uw, 0.3, s.d - 0.06, { r: 0.003 });
      for (let i = 0; i < n; i++) front(b, -uw / 2 + (uw * (i + 0.5)) / n, 0.15, s.d / 2 - 0.004, uw / n, 0.27, 'drawer', { handle: 'none' });
      if (s.on('decor')) { ornament(b, -uw / 2 + 0.24, 0.44, 0.04, 3, 1.7); ornament(b, uw / 2 - 0.22, 0.44, 0.02, 0, 1.4); ornament(b, uw / 2 - 0.42, 0.44, 0.04, 1, 1); }
    },
    plan: (k, s) => { k.rect(0, 0, s.w - 0.3, s.d - 0.04); k.rect(0, s.d / 2 - 0.03, s.w, 0.06); k.with({ weight: 0.35 }).line(-0.7, s.d / 2 - 0.1, 0.7, s.d / 2 - 0.1); },
  },
  {
    id: 'sideboard', name: 'Sideboard', group: 'Storage', tags: ['dining', 'crockery', 'buffet', 'credenza'],
    size: [1.8, 0.45, 0.82], min: [0.8, 0.35, 0.6], max: [3.0, 0.6, 1.1], front: 0.7, cost: 42000,
    materials: { ...CABINET, ...SHELF, top: 'oak' }, parts: { ...CABINET_PARTS, top: 'Top', decor: 'Ornaments' },
    options: { base: BASE, face: { ...FACE, value: 'cane' } as typeof FACE, drawers: toggle('Drawers in the middle', true), decor: toggle('Styled', true) },
    build: (b, s) => {
      const y = base(b, s, s.str('base'));
      const h = s.h - y - 0.024;
      const n = Math.max(2, Math.round(s.w / 0.48));
      const w = s.w / n;
      b.slot('body').box(0, y, -0.01, s.w, h, s.d - 0.024, { r: 0.002 });
      const mid = n % 2 ? [Math.floor(n / 2)] : [n / 2 - 1, n / 2];
      for (let i = 0; i < n; i++) {
        const x = -s.w / 2 + w * (i + 0.5);
        if (s.on('drawers') && n > 2 && mid.includes(i)) for (let q = 0; q < 3; q++) front(b, x, y + (h * q) / 3, s.d / 2, w, h / 3, 'drawer', { handle: 'knob' });
        else front(b, x, y, s.d / 2, w, h, 'door', { face: s.str('face') as Face, handle: 'knob' }, i);
      }
      b.slot('top').box(0, s.h - 0.024, 0, s.w + 0.02, 0.024, s.d + 0.012, { r: 0.004 });
      if (s.on('decor')) { ornament(b, -s.w / 2 + 0.22, s.h, 0, 0, 2.0); ornament(b, -s.w / 2 + 0.42, s.h, 0.05, 1, 1.1); ornament(b, s.w / 2 - 0.26, s.h, -0.02, 3, 2.0); }
    },
    plan: plainPlan,
  },
  {
    id: 'drawers', name: 'Chest of drawers', group: 'Storage', tags: ['bedroom', 'dresser'],
    size: [1.0, 0.45, 1.05], min: [0.45, 0.35, 0.5], max: [1.8, 0.6, 1.5], front: 0.7, cost: 26000,
    materials: { ...CABINET, ...SHELF, top: 'oak' }, parts: { ...CABINET_PARTS, top: 'Top', decor: 'Ornaments' },
    options: { base: BASE, rows: number('Rows of drawers', 4, 2, 7), cols: number('Columns', 1, 1, 3), decor: toggle('Styled', false) },
    build: (b, s) => {
      const y = base(b, s, s.str('base'));
      const h = s.h - y - 0.022;
      b.slot('body').box(0, y, -0.01, s.w, h, s.d - 0.024, { r: 0.002 });
      const rows = s.num('rows');
      const cols = s.num('cols');
      for (let r = 0; r < rows; r++) {
        const split = cols === 1 && r === rows - 1 && s.w > 0.8 ? 2 : cols;
        for (let c = 0; c < split; c++) front(b, -s.w / 2 + (s.w * (c + 0.5)) / split, y + (h * r) / rows, s.d / 2, s.w / split, h / rows, 'drawer', { handle: 'knob' });
      }
      b.slot('top').box(0, s.h - 0.022, 0, s.w + 0.016, 0.022, s.d + 0.01, { r: 0.004 });
      if (s.on('decor')) { ornament(b, -s.w / 2 + 0.2, s.h, 0, 0, 1.6); ornament(b, s.w / 2 - 0.2, s.h, 0, 2, 1.3); }
    },
    plan: plainPlan,
  },
  {
    id: 'nightstand', name: 'Bedside table', group: 'Storage', tags: ['bedroom', 'nightstand'],
    size: [0.5, 0.42, 0.52], min: [0.3, 0.3, 0.35], max: [0.9, 0.55, 0.75], front: 0.4, cost: 9500,
    materials: { ...CABINET, ...SHELF, top: 'oak' }, parts: { ...CABINET_PARTS, top: 'Top', books: 'Book' },
    options: { style: choice('Style', [['two', 'Two drawers'], ['one', 'Drawer and shelf'], ['round', 'Round drum'], ['float', 'Wall hung']]) },
    build: (b, s) => {
      const st = s.str('style');
      if (st === 'round') {
        const r = Math.min(s.w, s.d) / 2;
        b.slot('body').lathe(0, 0.03, 0, [[0, 0], [r - 0.012, 0], [r - 0.012, s.h - 0.05], [0, s.h - 0.05]], { seg: 48 });
        const n = Math.round((2 * Math.PI * r) / 0.028);
        for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; b.cylinder(Math.cos(a) * (r - 0.012), 0.03, Math.sin(a) * (r - 0.012), 0.0125, s.h - 0.05, { seg: 8 }); }
        b.slot('top').lathe(0, s.h - 0.02, 0, [[0, 0], [r, 0], [r + 0.004, 0.01], [r, 0.02], [0, 0.02]], { seg: 48 });
        b.slot('plinth').cylinder(0, 0, 0, r - 0.03, 0.03, { seg: 32 });
        return;
      }
      const y = st === 'float' ? s.h - 0.24 : 0.14;
      if (st !== 'float') { b.slot('legs'); legs(b, s.w, s.d, 0.14, 'taper', 0.045, 0.012); }
      const h = s.h - y - 0.02;
      if (st === 'one') {
        carcass(b, 0, y, -0.01, s.w, h, s.d - 0.024);
        front(b, 0, y + h * 0.52, s.d / 2, s.w, h * 0.48, 'drawer', { handle: 'knob' });
        b.slot('body').box(0, y + h * 0.5, -0.01, s.w - 0.036, 0.016, s.d - 0.04);
        b.slot('decor').box(0, y + 0.018, 0.02, s.w * 0.5, 0.03, 0.18, { r: 0.002 });
      } else {
        b.slot('body').box(0, y, -0.01, s.w, h, s.d - 0.024, { r: 0.002 });
        const n = st === 'float' ? 1 : 2;
        for (let i = 0; i < n; i++) front(b, 0, y + (h * i) / n, s.d / 2, s.w, h / n, 'drawer', { handle: 'knob' });
      }
      b.slot('top').box(0, s.h - 0.02, 0, s.w + 0.012, 0.02, s.d + 0.008, { r: 0.004 });
    },
    plan: (k, s) => { if (s.str('style') === 'round') k.circle(0, 0, Math.min(s.w, s.d) / 2); else k.rect(0, 0, s.w, s.d); },
  },
  {
    id: 'shoe-rack', name: 'Shoe cabinet', group: 'Storage', tags: ['entrance', 'foyer', 'shoes'],
    size: [1.0, 0.36, 1.05], min: [0.5, 0.2, 0.4], max: [2.4, 0.5, 2.4], front: 0.6, cost: 17500,
    materials: { ...CABINET, front: 'paint:#efece4:satin', top: 'oak', seat: 'linen-natural' }, parts: { ...CABINET_PARTS, top: 'Top', seat: 'Seat' },
    options: { style: choice('Style', [['louvre', 'Slatted doors'], ['flap', 'Tilting flaps'], ['bench', 'Bench with shelves']]) },
    build: (b, s) => {
      const st = s.str('style');
      if (st === 'bench') {
        const h = Math.min(s.h, 0.5);
        carcass(b, 0, 0.04, 0, s.w, h - 0.12, s.d);
        b.box(0, 0.04 + (h - 0.12) / 2, 0, s.w - 0.036, 0.016, s.d - 0.02);
        b.slot('legs').box(0, 0, 0, s.w - 0.08, 0.04, s.d - 0.08);
        b.slot('seat').cushion(0, h - 0.08, 0, s.w, 0.08, s.d, { puff: 0.012, r: 0.03 });
        return;
      }
      b.slot('plinth').box(0, 0, -0.015, s.w - 0.01, 0.06, s.d - 0.04);
      b.slot('body').box(0, 0.06, -0.01, s.w, s.h - 0.08, s.d - 0.024, { r: 0.002 });
      if (st === 'flap') {
        const rows = Math.max(1, Math.round((s.h - 0.08) / 0.42));
        for (let i = 0; i < rows; i++) front(b, 0, 0.06 + ((s.h - 0.08) * i) / rows, s.d / 2, s.w, (s.h - 0.08) / rows, 'drawer', { handle: 'bar' });
      } else {
        const n = Math.max(1, Math.round(s.w / 0.48));
        for (let i = 0; i < n; i++) {
          const w = s.w / n;
          const x = -s.w / 2 + w * (i + 0.5);
          front(b, x, 0.06, s.d / 2, w, s.h - 0.08, 'door', { face: 'slat', handle: 'knob' }, i);
        }
      }
      b.slot('top').box(0, s.h - 0.02, 0, s.w + 0.012, 0.02, s.d + 0.008, { r: 0.003 });
    },
    plan: plainPlan,
  },
  {
    id: 'wall-shelf', name: 'Wall shelf', group: 'Storage', tags: ['shelf', 'floating', 'display'], mount: 'wall', z: 1.35,
    size: [0.9, 0.24, 0.32], min: [0.3, 0.12, 0.03], max: [3.0, 0.45, 2.0], cost: 4200,
    materials: { body: 'oak', legs: 'black-metal', ...SHELF }, parts: { body: 'Shelves', legs: 'Brackets', books: 'Books', decor: 'Ornaments' },
    options: { rows: number('Shelves', 1, 1, 5), filled: toggle('Books and ornaments', true) },
    build: (b, s) => {
      const n = s.num('rows');
      for (let i = 0; i < n; i++) {
        const y = n === 1 ? 0 : (s.h - 0.32) * (i / (n - 1));
        b.slot('body').box(0, y, 0, s.w, 0.032, s.d, { r: 0.003 });
        b.slot('legs');
        for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.12), y - 0.1, -s.d / 2 + 0.006, 0.02, 0.1, 0.012).box(k * (s.w / 2 - 0.12), y - 0.008, -0.02, 0.02, 0.008, s.d - 0.04);
        if (s.on('filled')) {
          books(b, -s.w / 2 + 0.05, -s.w / 2 + s.w * 0.42, y + 0.032, 0, 0.24, s.d - 0.04, i * 31 + 5);
          ornament(b, s.w * 0.12, y + 0.032, 0, (i + 2) % 5, 1);
          ornament(b, s.w * 0.34, y + 0.032, 0, (i + 3) % 5, 1);
        }
      }
    },
    plan: (k, s) => { k.with({ dash: [1.2, 0.8] }).rect(0, 0, s.w, s.d); },
  },
  {
    id: 'display-cabinet', name: 'Display cabinet', group: 'Storage', tags: ['crockery', 'vitrine', 'glass', 'dining'],
    size: [1.1, 0.42, 2.0], min: [0.5, 0.3, 1.2], max: [2.4, 0.55, 2.7], front: 0.7, cost: 58000,
    materials: { ...CABINET, ...SHELF, body: 'walnut', front: 'walnut', glass: 'glass', shelf: 'glass', china: 'ceramic' }, parts: { ...CABINET_PARTS, china: 'China', decor: 'Ornaments' },
    options: { lit: toggle('Lit inside', true) },
    light: { lumens: 350, kelvin: 3000 },
    build: (b, s) => {
      carcass(b, 0, 0.08, -0.01, s.w, s.h - 0.08, s.d - 0.022, 0.024);
      b.slot('plinth').box(0, 0, -0.02, s.w - 0.02, 0.08, s.d - 0.06);
      const low = 0.62;
      b.slot('body').box(0, low, -0.01, s.w - 0.04, 0.024, s.d - 0.03);
      const rows = 4;
      for (let r = 0; r < rows; r++) {
        const y = low + 0.024 + ((s.h - low - 0.05) * r) / rows;
        if (r) b.slot('shelf').box(0, y - 0.008, -0.01, s.w - 0.05, 0.008, s.d - 0.05, { skip: 'xX' });
        const n = Math.max(2, Math.round(s.w / 0.24));
        for (let i = 0; i < n; i++) {
          const x = -s.w / 2 + 0.05 + ((s.w - 0.1) * (i + 0.5)) / n;
          if ((r + i) % 3 === 0) for (let q = 0; q < 5; q++) b.slot('china').cylinder(x, y + q * 0.012, -0.02, 0.085 - q * 0.002, 0.007, { seg: 24 });
          else ornament(b, x, y, -0.02, (r * 2 + i) % 2, 1);
        }
      }
      const n = Math.max(2, Math.round(s.w / 0.5));
      for (let i = 0; i < n; i++) {
        const w = s.w / n;
        const x = -s.w / 2 + w * (i + 0.5);
        front(b, x, 0.08, s.d / 2, w, low - 0.08, 'door', { handle: 'knob' }, i);
        front(b, x, low, s.d / 2, w, s.h - low, 'door', { face: 'glass', handle: 'knob' }, i);
      }
    },
    plan: plainPlan,
  },
  {
    id: 'mirror-standing', name: 'Standing mirror', group: 'Decor', tags: ['bedroom', 'dressing', 'full length'],
    size: [0.7, 0.42, 1.8], min: [0.35, 0.3, 1.2], max: [1.2, 0.6, 2.4], front: 0.6, cost: 12500,
    materials: { mirror: 'mirror', trim: 'brass' }, parts: { mirror: 'Mirror', trim: 'Frame' },
    options: { shape: choice('Shape', [['arch', 'Arched'], ['rect', 'Rectangular'], ['oval', 'Oval']]) },
    build: (b, s) => {
      const shape = (k: number) => {
        const w = s.w / 2 - k;
        const st = s.str('shape');
        if (st === 'arch') return [{ x: -w, y: k }, { x: w, y: k }, ...arc(0, s.h - s.w / 2, w, 0, 180, 28)];
        if (st === 'oval') return arc(0, s.h / 2, w, 0, 360, 56, s.h / 2 - k).slice(0, -1);
        return roundRect(2 * w, s.h - 2 * k, 0.03).map((p) => ({ x: p.x, y: p.y + s.h / 2 }));
      };
      b.group((g) => {
        g.move(0, 0, s.d / 2 - 0.05).rotX(-7);
        g.slot('trim').extrude(shape(0), [shape(0.02)], 0, 0.034);
        g.slot('mirror').extrude(shape(0.018), [], -0.004, 0.014);
        g.slot('trim').extrude(shape(0.018), [], -0.014, 0.004);
      });
      b.slot('trim').rod([-s.w * 0.2, s.h * 0.62, s.d / 2 - 0.05 - 0.62 * s.h * 0.122], [-s.w * 0.25, 0, -s.d / 2], 0.008).rod([s.w * 0.2, s.h * 0.62, s.d / 2 - 0.05 - 0.62 * s.h * 0.122], [s.w * 0.25, 0, -s.d / 2], 0.008);
    },
    plan: (k, s) => { k.with({ weight: 0.35 }).line(-s.w / 2, -s.d / 2 + 0.04, s.w / 2, -s.d / 2 + 0.04); k.with({ weight: 0.13 }).line(-s.w * 0.2, 0, -s.w * 0.25, s.d / 2).line(s.w * 0.2, 0, s.w * 0.25, s.d / 2); },
  },
  {
    id: 'hall-stand', name: 'Coat stand', group: 'Storage', tags: ['entrance', 'foyer', 'hooks'],
    size: [0.42, 0.42, 1.75], min: [0.3, 0.3, 1.5], max: [0.6, 0.6, 2.0], cost: 6800,
    materials: { legs: 'walnut', handle: 'brass' }, parts: { legs: 'Stand', handle: 'Hooks' },
    build: (b, s) => {
      b.slot('legs').lathe(0, 0.1, 0, [[0.022, 0], [0.018, s.h * 0.5], [0.014, s.h - 0.14], [0.02, s.h - 0.12], [0, s.h - 0.1]], { seg: 20, crease: 60 });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        const c = Math.cos(a), q = Math.sin(a);
        b.slot('legs').tube([[c * 0.01, 0.16, q * 0.01], [c * s.w * 0.3, 0.1, q * s.w * 0.3], [c * s.w * 0.48, 0.01, q * s.w * 0.48]], 0.012, { seg: 10 });
        b.slot('handle').tube([[c * 0.012, s.h - 0.16 - (i % 2) * 0.14, q * 0.012], [c * 0.09, s.h - 0.14 - (i % 2) * 0.14, q * 0.09], [c * 0.13, s.h - 0.06 - (i % 2) * 0.14, q * 0.13]], 0.006, { seg: 8 });
      }
    },
    plan: (k, s) => { k.circle(0, 0, s.w / 2); k.line(-s.w / 2, 0, s.w / 2, 0).line(0, -s.d / 2, 0, s.d / 2); },
  },
];

/** Fluted door leaf: half rounds side by side on a flat panel. */
function flutes(b: MeshBuilder, x: number, y: number, z: number, w: number, h: number, index: number, plain = false): void {
  b.slot('front').box(x, y + 0.002, z - 0.012, w - 0.001, h - 0.004, 0.014);
  const n = Math.max(3, Math.round(w / 0.036));
  const p = w / n;
  for (let i = 0; i < n; i++) {
    const cx = x - w / 2 + p * (i + 0.5);
    b.surface(6, 1, (u, v) => { const a = Math.PI * (1 - u); return [cx + Math.cos(a) * p * 0.48, y + 0.002 + v * (h - 0.004), z - 0.005 + Math.sin(a) * p * 0.4]; }, (u, v) => ({ x: u * p * 1.4 + i * p, y: v * h }));
  }
  if (!plain) { const k = index % 2 ? -1 : 1; b.slot('handle').box(x + k * (w / 2 - 0.02), y + h * 0.42, z + 0.024, 0.012, 0.3, 0.02, { r: 0.002 }); }
}

/** Shirts and dresses on hangers. */
function clothes(b: MeshBuilder, x: number, w: number, y: number, seed: number): void {
  const n = Math.max(3, Math.round(w / 0.055));
  const slots = ['cloth1', 'cloth2', 'cloth3'];
  for (let i = 0; i < n; i++) {
    const at = x - w / 2 + (w * (i + 0.5)) / n;
    const l = 0.72 + 0.22 * (((i * 7 + seed * 3) % 5) / 5);
    b.slot(slots[(i + seed) % 3]!);
    b.group((g) => {
      g.move(at, y - 0.05 - l, 0).rotY(90 + ((i * 13) % 7) - 3);
      g.extrude([{ x: -0.2, y: 0 }, { x: 0.2, y: 0 }, { x: 0.21, y: l * 0.8 }, { x: 0.06, y: l }, { x: -0.06, y: l }, { x: -0.21, y: l * 0.8 }], [], 0, 0.025, { smooth: true });
    });
  }
}
for (const d of STORAGE) if (d.id === 'wardrobe') Object.assign(d.materials, { cloth1: 'linen-blue', cloth2: 'cotton-white', cloth3: 'linen-clay' });
