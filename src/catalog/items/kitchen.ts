import type { MeshBuilder } from '@/build/mesh';
import type { Sketch } from '@/drawings/prims';
import { type HandleStyle, type ItemDef, carcass, choice, front, number, tap, toggle } from './kit';

type Face = 'plain' | 'shaker' | 'slat' | 'cane' | 'glass';
const BASE_H = 0.86;
const TOP_T = 0.03;
const PLINTH = 0.1;

const MATS = {
  front: 'paint:#e9e6df:satin', upper: 'paint:#e9e6df:satin', body: 'paint:#f4f2ec:satin', counter: 'quartz-white', splash: 'subway-white', handle: 'black-metal', plinth: 'black-metal',
  tap: 'chrome', sink: 'steel', hob: 'appliance-black', steel: 'steel', oven: 'appliance-black', hood: 'steel', glow: 'bulb', glass: 'glass', pot: 'copper', wood: 'oak', jar: 'ceramic-sand', leaf: 'leaf',
};
const PARTS = { front: 'Lower fronts', upper: 'Upper fronts', body: 'Carcass', counter: 'Countertop', splash: 'Backsplash', handle: 'Pulls', plinth: 'Plinth', tap: 'Tap', sink: 'Sink', hob: 'Hob', hood: 'Hood', oven: 'Oven', glow: 'Strip light', pot: 'Pan' };
const FACE = choice('Fronts', [['plain', 'Flat'], ['shaker', 'Framed'], ['slat', 'Slatted'], ['cane', 'Cane']]);
const HANDLES = choice('Pulls', [['bar', 'Bars'], ['knob', 'Knobs'], ['none', 'Handleless'], ['cup', 'Cups']]);

/** Hob with four burners and their pan supports, top face at y. */
function hob(b: MeshBuilder, x: number, y: number, z: number, w = 0.6, d = 0.5): void {
  b.slot('hob').box(x, y, z, w, 0.012, d, { r: 0.004 });
  const spots: [number, number, number][] = [[-w * 0.27, -d * 0.2, 0.038], [w * 0.27, -d * 0.2, 0.046], [-w * 0.27, d * 0.17, 0.05], [w * 0.27, d * 0.17, 0.034]];
  for (const [px, pz, r] of spots) {
    b.slot('steel').cylinder(x + px, y + 0.012, z + pz, r, 0.01, { seg: 24 });
    b.slot('hob').cylinder(x + px, y + 0.022, z + pz, r * 0.7, 0.006, { seg: 24 });
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + Math.PI / 4; b.bar([x + px + Math.cos(a) * 0.03, y + 0.034, z + pz + Math.sin(a) * 0.03], [x + px + Math.cos(a) * 0.095, y + 0.034, z + pz + Math.sin(a) * 0.095], 0.007, 0.009); }
  }
  for (let i = 0; i < 4; i++) b.slot('steel').cylinder(x - 0.09 + i * 0.06, y + 0.012, z + d / 2 - 0.035, 0.014, 0.018, { seg: 16, bevel: 0.002 });
}

/** Chimney hood hung on the wall: bottom at y, back at zb. */
function hood(b: MeshBuilder, x: number, y: number, top: number, zb: number, w: number, style: string): void {
  b.slot('hood');
  if (style === 'slant') {
    b.group((g) => g.move(x, y + 0.02, zb + 0.16).rotX(-52).box(0, 0, 0, w, 0.46, 0.06, { r: 0.006 }));
    b.slot('hob').group((g) => g.move(x, y + 0.02, zb + 0.16).rotX(-52).box(0, 0.02, 0.0315, w - 0.03, 0.42, 0.004));
    b.slot('hood').box(x, y + 0.24, zb + 0.13, 0.26, Math.max(0.05, top - y - 0.24), 0.24, { r: 0.003 });
    return;
  }
  b.box(x, y, zb + 0.24, w, 0.055, 0.48, { r: 0.003 });
  // Pyramid between the canopy and the flue.
  const y0 = y + 0.055, y1 = y + 0.26, hw = w / 2, q = 0.13;
  const lo: [number, number, number][] = [[x - hw, y0, zb + 0.48], [x + hw, y0, zb + 0.48], [x + hw, y0, zb], [x - hw, y0, zb]];
  const hi: [number, number, number][] = [[x - q, y1, zb + 0.26], [x + q, y1, zb + 0.26], [x + q, y1, zb], [x - q, y1, zb]];
  for (let i = 0; i < 3; i++) if (i !== 2) b.quad(lo[i]!, lo[(i + 1) % 4]!, hi[(i + 1) % 4]!, hi[i]!);
  b.quad(lo[3]!, lo[0]!, hi[0]!, hi[3]!);
  b.box(x, y1, zb + 0.13, 0.26, Math.max(0.02, top - y1), 0.26, { r: 0.002, skip: 'y' });
  b.slot('hob').box(x, y - 0.002, zb + 0.24, w - 0.08, 0.004, 0.4);
  b.slot('glow').box(x - w * 0.3, y - 0.004, zb + 0.38, 0.06, 0.004, 0.03).box(x + w * 0.3, y - 0.004, zb + 0.38, 0.06, 0.004, 0.03);
}

/** Undermount bowl let into the counter: a rim, four walls and a drain. */
function sinkBowl(b: MeshBuilder, x: number, y: number, z: number, w: number, d: number): void {
  const h = 0.18;
  b.slot('sink');
  const t = 0.006;
  b.box(x - w / 2, y - h, z, t, h, d).box(x + w / 2, y - h, z, t, h, d).box(x, y - h, z - d / 2, w, h, t).box(x, y - h, z + d / 2, w, h, t).box(x, y - h - t, z, w, t, d);
  b.slot('steel').cylinder(x, y - h, z, 0.035, 0.003, { seg: 20 });
}

/** Counter with an optional hole for a sink. */
function counterTop(b: MeshBuilder, x0: number, x1: number, y: number, d: number, sink?: { x: number; z: number; w: number; d: number }, slot = 'counter'): void {
  b.slot(slot);
  const mid = (x0 + x1) / 2;
  if (!sink) { b.box(mid, y, 0.01, x1 - x0, TOP_T, d + 0.02, { r: 0.003 }); return; }
  const shape = [{ x: x0, y: -(d / 2 + 0.02) }, { x: x1, y: -(d / 2 + 0.02) }, { x: x1, y: d / 2 }, { x: x0, y: d / 2 }];
  const hw = sink.w / 2, hd = sink.d / 2;
  b.plate(shape, [[{ x: sink.x - hw, y: -sink.z - hd }, { x: sink.x + hw, y: -sink.z - hd }, { x: sink.x + hw, y: -sink.z + hd }, { x: sink.x - hw, y: -sink.z + hd }]], y, TOP_T);
}

function pan(b: MeshBuilder, x: number, y: number, z: number, r = 0.1): void {
  b.slot('pot').lathe(x, y, z, [[0, 0], [r * 0.9, 0], [r, 0.012], [r, 0.1], [r - 0.004, 0.1], [r - 0.004, 0.015], [0, 0.012]], { seg: 32, crease: 40 });
  b.slot('steel').lathe(x, y + 0.1, z, [[r + 0.003, 0], [r * 0.6, 0.018], [0.01, 0.024], [0.008, 0.04], [0.016, 0.046], [0, 0.052]], { seg: 32, crease: 60 });
  for (const k of [-1, 1]) b.slot('pot').tube([[x + k * r, y + 0.075, z - 0.03], [x + k * (r + 0.03), y + 0.078, z], [x + k * r, y + 0.075, z + 0.03]], 0.005, { seg: 8 });
}

function dressing(b: MeshBuilder, x: number, y: number, z: number, kind: number): void {
  if (kind === 0) {
    for (let i = 0; i < 3; i++) { const h = 0.2 - i * 0.035; b.slot('jar').cylinder(x + i * 0.12 - 0.12, y, z, 0.048 - i * 0.004, h, { seg: 24, bevel: 0.004 }); b.slot('wood').cylinder(x + i * 0.12 - 0.12, y + h, z, 0.05 - i * 0.004, 0.018, { seg: 24, bevel: 0.003 }); }
  } else if (kind === 1) {
    b.group((g) => g.move(x, y, z - 0.03).rotX(-10).slot('wood').box(0, 0, 0, 0.28, 0.38, 0.018, { r: 0.008 }));
    b.group((g) => g.move(x + 0.1, y, z).rotX(-12).slot('wood').box(0, 0, 0, 0.2, 0.27, 0.016, { r: 0.008 }));
  } else if (kind === 2) {
    b.slot('jar').lathe(x, y, z, [[0, 0], [0.05, 0], [0.055, 0.14], [0.05, 0.14], [0.046, 0.01], [0, 0.01]], { seg: 24, crease: 40 });
    for (let i = 0; i < 5; i++) { const a = i * 1.3; b.slot('wood').rod([x + Math.cos(a) * 0.02, y + 0.02, z + Math.sin(a) * 0.02], [x + Math.cos(a) * 0.05, y + 0.29, z + Math.sin(a) * 0.05], 0.005, 8); b.ellipsoid(x + Math.cos(a) * 0.053, y + 0.31, z + Math.sin(a) * 0.053, 0.022, 0.035, 0.008, 12); }
  } else {
    b.slot('jar').lathe(x, y, z, [[0, 0], [0.06, 0], [0.12, 0.06], [0.13, 0.08], [0.122, 0.08], [0.05, 0.012], [0, 0.012]], { seg: 32, crease: 60 });
    for (let i = 0; i < 6; i++) b.slot(i % 3 ? 'fruit' : 'fruit2').ellipsoid(x + Math.cos(i * 1.1) * 0.055, y + 0.065 + (i % 2) * 0.022, z + Math.sin(i * 1.1) * 0.055, 0.034, 0.033, 0.034, 14);
  }
}

/** Front of one base module between x0 and x1. */
function baseFront(b: MeshBuilder, x0: number, x1: number, z: number, kind: 'doors' | 'drawers' | 'oven' | 'dish' | 'blank', face: Face, hs: HandleStyle, index: number): void {
  const w = x1 - x0;
  const x = (x0 + x1) / 2;
  const y = PLINTH;
  const h = BASE_H - TOP_T - PLINTH;
  if (kind === 'blank') { b.slot('front').box(x, y, z - 0.009, w - 0.003, h - 0.003, 0.018, { r: 0.0015 }); return; }
  if (kind === 'oven') {
    front(b, x, y, z, w, h - 0.6, 'drawer', { face: 'plain', handle: hs });
    b.slot('oven').box(x, y + h - 0.6, z - 0.01, w - 0.006, 0.597, 0.024, { r: 0.003 });
    b.slot('hob').box(x, y + h - 0.53, z + 0.0045, w - 0.08, 0.36, 0.006, { r: 0.002 });
    b.slot('steel').box(x, y + h - 0.135, z + 0.03, w - 0.1, 0.012, 0.014, { r: 0.003 });
    for (const k of [-1, 1]) b.box(x + k * (w / 2 - 0.07), y + h - 0.135, z + 0.014, 0.012, 0.012, 0.03);
    for (let i = 0; i < 4; i++) b.group((g) => g.move(x - 0.18 + i * 0.12, y + h - 0.055, z + 0.002).rotX(90).cylinder(0, 0, 0, 0.016, 0.016, { seg: 18, bevel: 0.002 }));
    return;
  }
  if (kind === 'dish') { front(b, x, y, z, w, h, 'drawer', { face, handle: hs }); return; }
  if (kind === 'drawers') {
    const hs2 = [0.36, 0.36, 0.28];
    let at = y;
    for (const q of hs2) { front(b, x, at, z, w, h * q, 'drawer', { face: q > 0.3 ? face : 'plain', handle: hs }); at += h * q; }
    return;
  }
  const n = w > 0.62 ? 2 : 1;
  for (let i = 0; i < n; i++) front(b, x0 + (w * (i + 0.5)) / n, y, z, w / n, h, 'door', { face, handle: hs }, n === 1 ? index : i);
}

interface Plan { sink?: { x: number; w: number }; hob?: { x: number; w: number }; cuts: number[] }

/** Where the modules of a run fall: the sink and the hob first, cupboards in what is left. */
export function kitchenPlan(w: number, sinkAt: string, hobAt: string, corner: string): Plan {
  const x0 = -w / 2 + (corner === 'left' || corner === 'both' ? 0.6 : 0);
  const x1 = w / 2 - (corner === 'right' || corner === 'both' ? 0.6 : 0);
  const sw = Math.min(0.8, Math.max(0.5, (x1 - x0) * 0.45));
  const hw = Math.min(0.75, Math.max(0.6, (x1 - x0) * 0.4));
  const place = (at: string, m: number): number | undefined => {
    if (at === 'none') return undefined;
    const t = at === 'left' ? 0.24 : at === 'right' ? 0.76 : 0.5;
    return Math.min(x1 - m / 2, Math.max(x0 + m / 2, x0 + (x1 - x0) * t));
  };
  let s = place(sinkAt, sw);
  let h = place(hobAt, hw);
  if (s !== undefined && h !== undefined && Math.abs(s - h) < (sw + hw) / 2 + 0.1) {
    const dir = sinkAt === 'right' || (sinkAt === 'middle' && hobAt === 'left') ? 1 : -1;
    s = dir > 0 ? x1 - sw / 2 : x0 + sw / 2;
    h = dir > 0 ? Math.max(x0 + hw / 2, s - (sw + hw) / 2 - 0.3) : Math.min(x1 - hw / 2, s + (sw + hw) / 2 + 0.3);
    if (Math.abs(s - h) < (sw + hw) / 2 - 0.01) h = undefined;
  }
  const cuts = [x0, x1];
  if (s !== undefined) cuts.push(s - sw / 2, s + sw / 2);
  if (h !== undefined) cuts.push(h - hw / 2, h + hw / 2);
  cuts.sort((a, b) => a - b);
  const all: number[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!, c = cuts[i + 1]!;
    if (c - a < 0.02) continue;
    const mid = (a + c) / 2;
    const fixed = (s !== undefined && Math.abs(mid - s) < sw / 2) || (h !== undefined && Math.abs(mid - h) < hw / 2);
    const n = fixed ? 1 : Math.max(1, Math.round((c - a) / 0.55));
    for (let q = 0; q < n; q++) all.push(a + ((c - a) * q) / n);
  }
  all.push(x1);
  return { sink: s === undefined ? undefined : { x: s, w: sw }, hob: h === undefined ? undefined : { x: h, w: hw }, cuts: all };
}

function hobPlan(k: Sketch, x: number, y: number): void {
  k.with({ weight: 0.18 }).rect(x, y, 0.58, 0.48, 0.02);
  for (const [a, c, r] of [[-0.15, 0.1, 0.07], [0.15, 0.1, 0.09], [-0.15, -0.11, 0.09], [0.15, -0.11, 0.06]]) k.circle(x + a!, y + c!, r!);
}
function sinkPlan(k: Sketch, x: number, y: number, w: number): void {
  k.with({ weight: 0.18 }).rect(x, y, w - 0.2, 0.4, 0.05).circle(x, y, 0.025);
  k.with({ weight: 0.25 }).line(x, y + 0.24, x, y + 0.09);
}

export const KITCHEN: ItemDef[] = [
  {
    id: 'kitchen-run', name: 'Kitchen run', group: 'Kitchen', tags: ['kitchen', 'modular', 'complete', 'platform', 'counter'],
    size: [3.0, 0.62, 2.25], min: [1.2, 0.55, 0.9], max: [7.0, 0.75, 3.0], front: 1.0, cost: 210000,
    materials: { ...MATS, fruit: 'paint:#d9772b:satin', fruit2: 'paint:#8c2f22:satin' }, parts: PARTS,
    options: {
      sink: choice('Sink', [['left', 'Left'], ['middle', 'Middle'], ['right', 'Right'], ['none', 'None']]),
      hob: choice('Hob', [['right', 'Right'], ['middle', 'Middle'], ['left', 'Left'], ['none', 'None']]),
      uppers: choice('Upper cabinets', [['closed', 'Closed'], ['glass', 'Some in glass'], ['shelf', 'Open shelves'], ['none', 'None']]),
      face: FACE, handles: HANDLES,
      hood: choice('Hood', [['chimney', 'Chimney'], ['slant', 'Slanted glass'], ['none', 'None']]),
      corner: choice('Meets another run', [['none', 'No'], ['left', 'On the left'], ['right', 'On the right'], ['both', 'On both sides']]),
      oven: toggle('Oven under the hob', true), lights: toggle('Lights under the cabinets', true), styled: toggle('Jars, boards and pans', true),
    },
    light: { lumens: 700, kelvin: 3500 },
    build: (b, s) => {
      const plan = kitchenPlan(s.w, s.str('sink'), s.str('hob'), s.str('corner'));
      const face = s.str('face') as Face;
      const hs = s.str('handles') as HandleStyle;
      const back = -s.d / 2;
      const fz = s.d / 2 - 0.005;
      const top = BASE_H - TOP_T;
      b.slot('plinth').box(0, 0, -0.03, s.w, PLINTH, s.d - 0.1);
      b.slot('body').box(0, PLINTH, -0.012, s.w, plan.sink ? top - PLINTH - 0.21 : top - PLINTH, s.d - 0.026);
      if (plan.sink) for (const [a, c] of [[-s.w / 2, plan.sink.x - plan.sink.w / 2 + 0.06], [plan.sink.x + plan.sink.w / 2 - 0.06, s.w / 2]] as const) if (c - a > 0.01) b.box((a + c) / 2, top - 0.21, -0.012, c - a, 0.21, s.d - 0.026);
      const sk = plan.sink ? { x: plan.sink.x, z: 0.02, w: plan.sink.w - 0.2, d: 0.4 } : undefined;
      counterTop(b, -s.w / 2, s.w / 2, top, s.d, sk);
      if (sk) { sinkBowl(b, sk.x, top + 0.002, sk.z, sk.w, sk.d); tap(b, sk.x, BASE_H, back + 0.07, 0.34, 0.2); }
      const corner = s.str('corner');
      if (corner === 'left' || corner === 'both') baseFront(b, -s.w / 2, -s.w / 2 + 0.6, fz, 'blank', face, hs, 0);
      if (corner === 'right' || corner === 'both') baseFront(b, s.w / 2 - 0.6, s.w / 2, fz, 'blank', face, hs, 0);
      for (let i = 0; i + 1 < plan.cuts.length; i++) {
        const a = plan.cuts[i]!, c = plan.cuts[i + 1]!, mid = (a + c) / 2;
        const isHob = plan.hob && Math.abs(mid - plan.hob.x) < 0.05;
        const isSink = plan.sink && Math.abs(mid - plan.sink.x) < 0.05;
        baseFront(b, a, c, fz, isHob && s.on('oven') ? 'oven' : isHob ? 'drawers' : isSink ? 'doors' : i % 3 === 1 ? 'drawers' : 'doors', face, hs, i);
      }
      const uy = Math.min(1.46, s.h - 0.4);
      const has = s.str('uppers') !== 'none' && s.h > 1.7;
      const splashTop = has ? uy + 0.02 : Math.min(s.h, BASE_H + 0.6);
      b.slot('splash').box(0, BASE_H, back + 0.006, s.w, splashTop - BASE_H, 0.012, { skip: 'zy' });
      if (plan.hob) hob(b, plan.hob.x, BASE_H, 0.02);
      const hx = plan.hob?.x;
      const hoodStyle = s.str('hood');
      const gap = hx !== undefined && hoodStyle !== 'none' ? 0.9 : 0;
      if (has) {
        const spans: [number, number][] = gap && hx !== undefined ? [[-s.w / 2, hx - gap / 2], [hx + gap / 2, s.w / 2]] : [[-s.w / 2, s.w / 2]];
        const ud = 0.34;
        const uz = back + ud / 2;
        const open = s.str('uppers') === 'shelf';
        for (const [a, c] of spans) {
          const w = c - a;
          if (w < 0.16) continue;
          if (open) {
            for (const y of [uy + 0.06, uy + 0.42]) {
              b.slot('wood').box((a + c) / 2, y, back + 0.13, w, 0.036, 0.26, { r: 0.003 });
              const n = Math.max(1, Math.floor(w / 0.42));
              if (s.on('styled')) for (let i = 0; i < n; i++) dressing(b, a + (w * (i + 0.5)) / n, y + 0.036, back + 0.13, (i + (y > uy + 0.2 ? 1 : 0)) % 2 ? 3 : 0);
            }
            continue;
          }
          const n = Math.max(1, Math.round(w / 0.48));
          for (let i = 0; i < n; i++) {
            const x = a + (w * (i + 0.5)) / n;
            const glassy = s.str('uppers') === 'glass' && i % 2 === 0;
            const h = s.h - uy;
            if (glassy) {
              carcass(b, x, uy, uz - 0.01, w / n, h, ud - 0.02);
              for (let q = 1; q < 3; q++) b.slot('body').box(x, uy + (h * q) / 3, uz - 0.01, w / n - 0.036, 0.014, ud - 0.04);
              for (let q = 0; q < 3; q++) dressing(b, x, uy + (h * q) / 3 + 0.018, uz, q % 2 ? 3 : 0);
            } else b.slot('body').box(x, uy, uz - 0.01, w / n, h, ud - 0.02);
            front(b, x, uy, back + ud, w / n, h, 'door', { slot: 'upper', face: glassy ? 'glass' : face, handle: hs === 'bar' ? 'none' : hs }, i);
          }
          if (s.on('lights')) b.slot('glow').box((a + c) / 2, uy - 0.008, back + 0.16, w - 0.1, 0.008, 0.012);
        }
      }
      if (gap && hx !== undefined) hood(b, hx, Math.min(1.6, uy + 0.12), Math.max(s.h, 2), back + 0.006, 0.6 > gap ? gap : 0.75, hoodStyle === 'slant' ? 'slant' : 'chimney');
      if (s.on('styled')) {
        const free = plan.cuts.slice(0, -1).map((a, i) => (a + plan.cuts[i + 1]!) / 2).filter((x) => (!plan.sink || Math.abs(x - plan.sink.x) > 0.3) && (!plan.hob || Math.abs(x - plan.hob.x) > 0.3));
        free.forEach((x, i) => dressing(b, x, BASE_H, back + 0.14, i % 4));
        if (plan.hob) pan(b, plan.hob.x - 0.162, BASE_H + 0.038, 0.02 - 0.1);
      }
    },
    plan: (k, s) => {
      k.rect(0, 0, s.w, s.d);
      if (s.str('uppers') !== 'none') k.with({ weight: 0.13, dash: [1.2, 0.8] }).line(-s.w / 2, s.d / 2 - 0.34, s.w / 2, s.d / 2 - 0.34);
      const p = kitchenPlan(s.w, s.str('sink'), s.str('hob'), s.str('corner'));
      if (p.sink) sinkPlan(k, p.sink.x, 0, p.sink.w);
      if (p.hob) hobPlan(k, p.hob.x, 0);
    },
  },
  {
    id: 'kitchen-island', name: 'Kitchen island', group: 'Kitchen', tags: ['kitchen', 'breakfast', 'counter', 'luxury'],
    size: [2.2, 1.0, 0.9], min: [1.2, 0.6, 0.85], max: [4.5, 1.5, 1.1], front: 0.9, cost: 145000,
    materials: { ...MATS, counter: 'marble-calacatta', panel: 'walnut', fruit: 'paint:#7f9a3a:satin', fruit2: 'paint:#d9b02b:satin' }, parts: { ...PARTS, panel: 'Back panel' },
    options: { kind: choice('Fitted with', [['plain', 'Clear top'], ['sink', 'Sink'], ['hob', 'Hob']]), waterfall: toggle('Stone down the sides', true), overhang: number('Overhang for stools, cm', 30, 0, 50, 5), face: FACE, handles: HANDLES, styled: toggle('Fruit bowl', true) },
    build: (b, s) => {
      const t = 0.04;
      const over = s.num('overhang') / 100;
      const bd = s.d - over;
      const z = over / 2;
      const y = s.h - t;
      const kind = s.str('kind');
      const inner = s.w - (s.on('waterfall') ? 2 * t : 0.06);
      const sk = kind === 'sink' ? { x: -s.w * 0.2, z: z + 0.02, w: 0.6, d: 0.4 } : undefined;
      b.slot('plinth').box(0, 0, z, inner - 0.06, PLINTH, bd - 0.1);
      b.slot('body').box(0, PLINTH, z - 0.01, inner, y - PLINTH - (sk ? 0.2 : 0), bd - 0.04);
      if (sk) for (const [a, c] of [[-inner / 2, sk.x - 0.32], [sk.x + 0.32, inner / 2]] as const) b.box((a + c) / 2, y - 0.2, z - 0.01, c - a, 0.2, bd - 0.04);
      b.slot('panel').box(0, 0.02, z - bd / 2 + 0.008, inner, y - 0.02, 0.018);
      const fl = Math.round(inner / 0.045);
      for (let i = 0; i < fl; i++) b.box(-inner / 2 + (inner * (i + 0.5)) / fl, 0.02, z - bd / 2 - 0.008, (inner / fl) * 0.6, y - 0.02, 0.018, { r: 0.002 });
      const n = Math.max(2, Math.round(inner / 0.6));
      const keep = BASE_H;
      b.group((g) => {
        g.scale(1, (y - PLINTH) / (keep - TOP_T - PLINTH), 1).move(0, PLINTH * (1 - (y - PLINTH) / (keep - TOP_T - PLINTH)) / ((y - PLINTH) / (keep - TOP_T - PLINTH)), 0);
        for (let i = 0; i < n; i++) baseFront(g, -inner / 2 + (inner * i) / n, -inner / 2 + (inner * (i + 1)) / n, z + bd / 2 - 0.012, i % 2 ? 'doors' : 'drawers', s.str('face') as Face, s.str('handles') as HandleStyle, i);
      });
      b.slot('counter');
      if (sk) {
        b.plate([{ x: -s.w / 2, y: -s.d / 2 }, { x: s.w / 2, y: -s.d / 2 }, { x: s.w / 2, y: s.d / 2 }, { x: -s.w / 2, y: s.d / 2 }], [[{ x: sk.x - 0.3, y: -sk.z - 0.2 }, { x: sk.x + 0.3, y: -sk.z - 0.2 }, { x: sk.x + 0.3, y: -sk.z + 0.2 }, { x: sk.x - 0.3, y: -sk.z + 0.2 }]], y, t);
        sinkBowl(b, sk.x, y + 0.002, sk.z, 0.6, 0.4);
        tap(b, sk.x, s.h, sk.z - 0.27, 0.36, 0.22);
      } else b.box(0, y, 0, s.w, t, s.d, { r: 0.003 });
      if (s.on('waterfall')) for (const k of [-1, 1]) b.slot('counter').box(k * (s.w / 2 - t / 2), 0, 0, t, y, s.d, { r: 0.002, upright: true });
      if (kind === 'hob') hob(b, 0, s.h, z);
      if (s.on('styled')) dressing(b, s.w * 0.26, s.h, 0, 3);
    },
    plan: (k, s) => {
      k.rect(0, 0, s.w, s.d);
      const over = s.num('overhang') / 100;
      if (over > 0.05) k.with({ weight: 0.13, dash: [1.2, 0.8] }).line(-s.w / 2, s.d / 2 - over, s.w / 2, s.d / 2 - over);
      if (s.str('kind') === 'sink') sinkPlan(k, -s.w * 0.2, -over / 2, 0.8);
      if (s.str('kind') === 'hob') hobPlan(k, 0, -over / 2);
    },
  },
  {
    id: 'kitchen-tall', name: 'Tall kitchen unit', group: 'Kitchen', tags: ['kitchen', 'pantry', 'larder', 'oven tower'],
    size: [0.6, 0.62, 2.25], min: [0.4, 0.5, 1.8], max: [2.4, 0.7, 3.0], front: 0.8, cost: 48000,
    materials: MATS, parts: PARTS,
    options: { kind: choice('Holds', [['larder', 'Larder'], ['oven', 'Oven and microwave'], ['mixed', 'Doors and drawers']]), face: FACE, handles: HANDLES },
    build: (b, s) => {
      const y = PLINTH;
      const h = s.h - y;
      const fz = s.d / 2 - 0.005;
      b.slot('plinth').box(0, 0, -0.03, s.w, y, s.d - 0.1);
      b.slot('body').box(0, y, -0.012, s.w, h, s.d - 0.026);
      const n = Math.max(1, Math.round(s.w / 0.6));
      const face = s.str('face') as Face;
      const hs = s.str('handles') as HandleStyle;
      for (let i = 0; i < n; i++) {
        const w = s.w / n;
        const x = -s.w / 2 + w * (i + 0.5);
        const kind = s.str('kind');
        if (kind === 'oven' && i === 0) {
          front(b, x, y, fz, w, 0.36, 'drawer', { face, handle: hs });
          front(b, x, y + 0.36, fz, w, 0.24, 'drawer', { face: 'plain', handle: hs });
          b.slot('oven').box(x, 0.71, fz - 0.01, w - 0.006, 0.6, 0.024, { r: 0.003 }).box(x, 1.32, fz - 0.01, w - 0.006, 0.38, 0.024, { r: 0.003 });
          b.slot('hob').box(x, 0.78, fz + 0.0045, w - 0.08, 0.36, 0.006, { r: 0.002 }).box(x - 0.05, 1.36, fz + 0.0045, w - 0.2, 0.28, 0.006, { r: 0.002 });
          b.slot('steel').box(x, 1.2, fz + 0.03, w - 0.1, 0.012, 0.014, { r: 0.003 });
          for (const k of [-1, 1]) b.box(x + k * (w / 2 - 0.07), 1.2, fz + 0.014, 0.012, 0.012, 0.03);
          front(b, x, 1.71, fz, w, s.h - 1.71, 'door', { face, handle: 'none' }, i);
        } else if (kind === 'mixed') {
          front(b, x, y, fz, w, 0.36, 'drawer', { face, handle: hs });
          front(b, x, y + 0.36, fz, w, 0.36, 'drawer', { face, handle: hs });
          front(b, x, y + 0.72, fz, w, h - 0.72, 'door', { face, handle: hs }, i);
        } else { front(b, x, y, fz, w, h, 'door', { face, handle: hs }, i); }
      }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13 }).line(-s.w / 2, -s.d / 2, s.w / 2, s.d / 2); },
  },
  {
    id: 'kitchen-base', name: 'Base cabinet', group: 'Kitchen', tags: ['kitchen', 'counter', 'unit'],
    size: [0.8, 0.62, 0.86], min: [0.3, 0.45, 0.8], max: [4.0, 0.75, 1.0], front: 0.8, cost: 24000,
    materials: MATS, parts: PARTS,
    options: { kind: choice('Fronts are', [['doors', 'Doors'], ['drawers', 'Drawers'], ['dish', 'Dishwasher']]), face: FACE, handles: HANDLES },
    build: (b, s) => {
      b.group((g) => {
        g.scale(1, s.h / BASE_H, 1);
        g.slot('plinth').box(0, 0, -0.03, s.w, PLINTH, s.d - 0.1);
        g.slot('body').box(0, PLINTH, -0.012, s.w, BASE_H - TOP_T - PLINTH, s.d - 0.026);
        counterTop(g, -s.w / 2, s.w / 2, BASE_H - TOP_T, s.d);
        const n = Math.max(1, Math.round(s.w / 0.8));
        for (let i = 0; i < n; i++) baseFront(g, -s.w / 2 + (s.w * i) / n, -s.w / 2 + (s.w * (i + 1)) / n, s.d / 2 - 0.005, s.str('kind') as 'doors', s.str('face') as Face, s.str('handles') as HandleStyle, i);
      });
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d); },
  },
  {
    id: 'kitchen-wall', name: 'Wall cabinet', group: 'Kitchen', tags: ['kitchen', 'upper', 'overhead'], mount: 'wall', z: 1.46,
    size: [0.9, 0.34, 0.72], min: [0.3, 0.25, 0.3], max: [4.0, 0.45, 1.3], cost: 14500,
    materials: MATS, parts: PARTS, options: { face: choice('Fronts', [['plain', 'Flat'], ['shaker', 'Framed'], ['slat', 'Slatted'], ['cane', 'Cane'], ['glass', 'Glass']]), handles: HANDLES, lights: toggle('Light underneath', true) },
    build: (b, s) => {
      const n = Math.max(1, Math.round(s.w / 0.48));
      const face = s.str('face') as Face;
      if (face === 'glass') carcass(b, 0, 0, -0.01, s.w, s.h, s.d - 0.02); else b.slot('body').box(0, 0, -0.01, s.w, s.h, s.d - 0.02);
      for (let i = 0; i < n; i++) front(b, -s.w / 2 + (s.w * (i + 0.5)) / n, 0, s.d / 2, s.w / n, s.h, 'door', { slot: 'upper', face, handle: s.str('handles') as HandleStyle }, i);
      if (s.on('lights')) b.slot('glow').box(0, -0.008, 0, s.w - 0.1, 0.008, 0.012);
    },
    plan: (k, s) => { k.with({ dash: [1.2, 0.8] }).rect(0, 0, s.w, s.d); },
  },
  {
    id: 'fridge', name: 'Refrigerator', group: 'Kitchen', tags: ['kitchen', 'appliance', 'freezer'],
    size: [0.7, 0.7, 1.75], min: [0.5, 0.5, 0.8], max: [1.0, 0.8, 2.1], front: 0.9, cost: 42000,
    materials: { body: 'gunmetal', front: 'steel', handle: 'chrome', panel: 'appliance-black' }, parts: { body: 'Sides', front: 'Doors', handle: 'Handles', panel: 'Dispenser' },
    options: { style: choice('Style', [['double', 'Two doors'], ['single', 'One door'], ['side', 'Side by side'], ['french', 'French door'], ['retro', 'Retro']]) },
    build: (b, s) => {
      const st = s.str('style');
      const dt = 0.06;
      const z = s.d / 2 - dt / 2;
      const r = st === 'retro' ? 0.05 : 0.012;
      b.slot('body').box(0, 0.03, -dt / 2 - 0.004, s.w, s.h - 0.03, s.d - dt - 0.008, { r: st === 'retro' ? 0.05 : 0.006, seg: 3 });
      b.box(0, 0, -0.04, s.w - 0.06, 0.03, s.d - 0.16);
      const door = (x: number, y: number, w: number, h: number, hx: number) => {
        b.slot('front').box(x, y + 0.003, z, w - 0.005, h - 0.006, dt, { r, seg: 3 });
        if (hx) { b.slot('handle').box(hx, y + h * 0.28, z + dt / 2 + 0.03, 0.018, h * 0.44, 0.014, { r: 0.004 }); for (const q of [0.3, 0.7]) b.box(hx, y + h * q - 0.01, z + dt / 2 + 0.012, 0.014, 0.02, 0.03); }
        else b.slot('handle').box(x, y + h - 0.05, z + dt / 2 + 0.022, w * 0.7, 0.016, 0.014, { r: 0.004 });
      };
      const y0 = 0.05, H = s.h - y0;
      if (st === 'single' || st === 'retro') { door(0, y0, s.w, H * (st === 'retro' ? 0.72 : 1), -s.w / 2 + 0.05); if (st === 'retro') door(0, y0 + H * 0.72, s.w, H * 0.28, -s.w / 2 + 0.05); }
      else if (st === 'double') { door(0, y0, s.w, H * 0.68, -s.w / 2 + 0.05); door(0, y0 + H * 0.68, s.w, H * 0.32, -s.w / 2 + 0.05); }
      else if (st === 'side') { door(-s.w * 0.275, y0, s.w * 0.45, H, -s.w * 0.05 - 0.05); door(s.w * 0.225, y0, s.w * 0.55, H, -s.w * 0.05 + 0.05); b.slot('panel').box(-s.w * 0.29, y0 + H * 0.5, z + dt / 2, s.w * 0.24, 0.34, 0.006, { r: 0.002 }); }
      else { door(-s.w / 4, y0 + H * 0.38, s.w / 2, H * 0.62, -0.04); door(s.w / 4, y0 + H * 0.38, s.w / 2, H * 0.62, 0.04); door(0, y0, s.w, H * 0.38, 0); }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d, 0.02).with({ weight: 0.13 }).line(-s.w / 2, -s.d / 2 + 0.06, s.w / 2, -s.d / 2 + 0.06).line(-s.w / 2, -s.d / 2 + 0.06, s.w / 2, s.d / 2).line(-s.w / 2, s.d / 2, s.w / 2, -s.d / 2 + 0.06); },
  },
  {
    id: 'cooking-range', name: 'Cooking range', group: 'Kitchen', tags: ['kitchen', 'oven', 'stove', 'appliance'],
    size: [0.9, 0.62, 0.92], min: [0.5, 0.5, 0.8], max: [1.2, 0.7, 1.0], front: 0.9, cost: 78000,
    materials: MATS, parts: PARTS,
    build: (b, s) => {
      b.slot('plinth').box(0, 0, -0.03, s.w - 0.04, 0.08, s.d - 0.1);
      b.slot('steel').box(0, 0.08, 0, s.w, s.h - 0.09, s.d - 0.03, { r: 0.004 });
      b.slot('hob').box(0, 0.22, s.d / 2 - 0.012, s.w - 0.1, 0.42, 0.008, { r: 0.004 });
      b.slot('handle').rod([-s.w / 2 + 0.06, 0.7, s.d / 2 + 0.03], [s.w / 2 - 0.06, 0.7, s.d / 2 + 0.03], 0.01, 14);
      for (let i = 0; i < 6; i++) b.group((g) => g.move(-s.w * 0.36 + (s.w * 0.72 * i) / 5, s.h - 0.09, s.d / 2 - 0.015).rotX(90).slot('hob').cylinder(0, 0, 0, 0.022, 0.026, { seg: 20, bevel: 0.003 }));
      hob(b, 0, s.h - 0.012, 0, s.w - 0.02, s.d - 0.08);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d); hobPlan(k, 0, 0.02); },
  },
  {
    id: 'microwave', name: 'Microwave', group: 'Kitchen', tags: ['kitchen', 'appliance'], mount: 'surface', z: 0.86,
    size: [0.5, 0.36, 0.29], min: [0.4, 0.3, 0.22], max: [0.65, 0.5, 0.4], cost: 9500,
    materials: { body: 'steel', panel: 'appliance-black', handle: 'chrome' }, parts: { body: 'Body', panel: 'Door', handle: 'Handle' },
    build: (b, s) => {
      b.slot('body').box(0, 0.01, 0, s.w, s.h - 0.01, s.d, { r: 0.006 });
      b.slot('panel').box(-s.w * 0.1, 0.03, s.d / 2 + 0.001, s.w * 0.74, s.h - 0.05, 0.008, { r: 0.003 }).box(s.w * 0.385, 0.03, s.d / 2 + 0.001, s.w * 0.18, s.h - 0.05, 0.006, { r: 0.002 });
      b.slot('handle').box(s.w * 0.25, 0.05, s.d / 2 + 0.024, 0.012, s.h - 0.09, 0.012, { r: 0.003 });
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d); },
  },
  {
    id: 'bar-counter', name: 'Bar counter', group: 'Leisure', tags: ['bar', 'home bar', 'party', 'luxury'],
    size: [2.2, 0.6, 1.1], min: [1.2, 0.45, 1.0], max: [4.5, 0.8, 1.2], front: 0.9, cost: 135000,
    materials: { ...MATS, counter: 'marble-nero', panel: 'fluted-walnut', trim: 'brass', bottle: 'glass-blue', liquor: 'glass-amber' }, parts: { counter: 'Top', panel: 'Front', trim: 'Metal trim', body: 'Carcass' },
    options: { bottles: toggle('Bottles and glasses', true) },
    build: (b, s) => {
      const fz = s.d / 2;
      b.slot('body').box(0, 0.05, -0.03, s.w - 0.02, s.h - 0.09, s.d - 0.1);
      const n = Math.round(s.w / 0.05);
      const p = s.w / n;
      b.slot('panel');
      for (let i = 0; i < n; i++) {
        const x = -s.w / 2 + p * (i + 0.5);
        b.surface(8, 1, (u, v) => { const a = Math.PI * (1 - u); return [x + Math.cos(a) * p * 0.49, 0.06 + v * (s.h - 0.1), fz - 0.03 + Math.sin(a) * 0.02]; }, (u, v) => ({ x: x + u * 0.05, y: v * s.h }));
      }
      b.slot('trim').box(0, 0.0, 0, s.w, 0.06, s.d - 0.06).box(0, s.h - 0.045, 0, s.w + 0.004, 0.008, s.d + 0.004);
      b.rod([-s.w / 2 + 0.1, 0.2, fz + 0.09], [s.w / 2 - 0.1, 0.2, fz + 0.09], 0.016, 14);
      for (const k of [-0.42, 0, 0.42]) b.rod([k * s.w, 0.2, fz + 0.09], [k * s.w, 0.2, fz - 0.02], 0.01, 10);
      b.slot('counter').box(0, s.h - 0.037, 0, s.w + 0.06, 0.037, s.d + 0.06, { r: 0.004 });
      if (s.on('bottles')) for (let i = 0; i < 5; i++) {
        const x = -s.w * 0.36 + i * 0.1;
        b.slot(i % 2 ? 'bottle' : 'liquor').lathe(x, s.h, -0.08 - (i % 2) * 0.06, [[0, 0], [0.036, 0], [0.038, 0.01], [0.038, 0.16], [0.014, 0.22], [0.013, 0.29], [0, 0.29]], { seg: 20, crease: 50 });
      }
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13 }).line(-s.w / 2, -s.d / 2 - 0.09, s.w / 2, -s.d / 2 - 0.09); },
  },
];
