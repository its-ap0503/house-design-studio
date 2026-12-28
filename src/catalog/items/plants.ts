import type { MeshBuilder } from '@/build/mesh';
import type { Sketch } from '@/drawings/prims';
import type { Vec3 } from '@/model/types';
import { leaf } from './decor';
import { type ItemDef, type Shape, choice, toggle } from './kit';

/** Repeatable random numbers, so a plant looks the same every time it is made. */
function dice(seed: number): () => number {
  let s = Math.floor(seed) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

/** Card of leaves that looks away from the middle of the crown, so the light falls on it as on a full tree. */
function tuft(b: MeshBuilder, at: Vec3, centre: Vec3, size: number, turn: number, r: () => number): void {
  let nx = at[0] - centre[0], ny = (at[1] - centre[1]) * 1.1 + size * 0.4, nz = at[2] - centre[2];
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l; ny /= l; nz /= l;
  // Two directions across the card, tilted at random.
  const ax = Math.cos(turn), ay = (r() - 0.5) * 1.3, az = Math.sin(turn);
  const k = 1 / Math.hypot(ax, ay, az);
  const u: Vec3 = [ax * k, ay * k, az * k];
  const v: Vec3 = [u[1] * nz - u[2] * ny, u[2] * nx - u[0] * nz, u[0] * ny - u[1] * nx];
  const vl = 1 / (Math.hypot(v[0], v[1], v[2]) || 1);
  // A sprig: three leaves fanned out from one point.
  const put = (a: number, c: number, bend: number, s: number): number => {
    const x = at[0] + u[0] * a + v[0] * vl * c + nx * bend, y = at[1] + u[1] * a + v[1] * vl * c + ny * bend, z = at[2] + u[2] * a + v[2] * vl * c + nz * bend;
    // Slightly different directions at the edges give the sprig a soft roundness.
    const ex = nx + ((u[0] * a + v[0] * vl * c) * 0.9) / size, ey = ny + ((u[1] * a + v[1] * vl * c) * 0.9) / size, ez = nz + ((u[2] * a + v[2] * vl * c) * 0.9) / size;
    const el = s / (Math.hypot(ex, ey, ez) || 1);
    return b.vertex(x, y, z, ex * el, ey * el, ez * el, a * 2, c * 2);
  };
  const l0 = size * 0.62;
  const w0 = size * 0.17;
  for (const fan of [-0.95, 0, 0.95]) {
    const c = Math.cos(fan), q = Math.sin(fan);
    const len = fan ? l0 * 0.86 : l0;
    const o = -size * 0.24;
    const pt = (t: number, side: number, bend: number, s: number) => put(o + c * t - q * side, q * t + c * side, bend, s);
    for (const s of [1, -1]) {
      const p = [pt(0, 0, 0, s), pt(len * 0.46, -w0, size * 0.05, s), pt(len, 0, -size * 0.09, s), pt(len * 0.46, w0, size * 0.05, s)] as const;
      if (s > 0) b.triangle(p[0], p[1], p[2]).triangle(p[0], p[2], p[3]); else b.triangle(p[0], p[2], p[1]).triangle(p[0], p[3], p[2]);
    }
  }
}

interface Blob { c: Vec3; r: Vec3 }

/** Crown made of leafy blobs. */
function crown(b: MeshBuilder, blobs: readonly Blob[], count: number, size: number, slots: readonly string[], seed: number): void {
  const r = dice(seed);
  const total = blobs.reduce((s, q) => s + q.r[0] * q.r[2] + q.r[0] * q.r[1], 0);
  for (const q of blobs) {
    const n = Math.max(6, Math.round((count * (q.r[0] * q.r[2] + q.r[0] * q.r[1])) / total));
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n;
      const s = Math.sqrt(1 - y * y);
      const a = i * 2.39996 + r() * 0.5;
      const k = 0.72 + 0.34 * r();
      const at: Vec3 = [q.c[0] + Math.cos(a) * s * q.r[0] * k, q.c[1] + y * q.r[1] * k, q.c[2] + Math.sin(a) * s * q.r[2] * k];
      const pick = r();
      b.slot(slots[pick < 0.62 ? 0 : pick < 0.9 ? Math.min(1, slots.length - 1) : slots.length - 1]!);
      tuft(b, at, q.c, size * (0.7 + 0.6 * r()), r() * Math.PI * 2, r);
    }
  }
}

function trunk(b: MeshBuilder, h: number, r: number, lean = 0.04, slot = 'bark'): Vec3 {
  const top: Vec3 = [h * lean, h, h * lean * 0.4];
  b.slot(slot).tube([[0, -0.05, 0], [h * lean * 0.1, h * 0.3, -h * lean * 0.1], [h * lean * 0.6, h * 0.7, h * lean * 0.1], top], (t) => r * (1.18 - 0.55 * t + (t < 0.06 ? 0.5 * (1 - t / 0.06) : 0)), { seg: 10 });
  return top;
}

function branches(b: MeshBuilder, from: Vec3, blobs: readonly Blob[], r: number, slot = 'bark'): void {
  b.slot(slot);
  for (const q of blobs) b.tube([[from[0] * 0.8, from[1] * 0.82, from[2] * 0.8], [(from[0] + q.c[0]) / 2, (from[1] + q.c[1]) / 2 - q.r[1] * 0.1, (from[2] + q.c[2]) / 2], [q.c[0], q.c[1], q.c[2]]], (t) => r * (0.6 - 0.45 * t), { seg: 6, caps: false });
}

/** Long arching frond of a palm or banana. */
function frond(b: MeshBuilder, at: Vec3, turn: number, rise: number, l: number, w: number, kind: 'pinnate' | 'blade', slot = 'leaf'): void {
  const c = Math.cos(turn), s = Math.sin(turn);
  const spine = (t: number): Vec3 => { const o = l * t * Math.cos(rise * (1 - 0.35 * t)); return [at[0] + c * o, at[1] + l * (t * Math.sin(rise) - 0.62 * t * t * (0.5 + 0.5 * Math.cos(rise))), at[2] + s * o]; };
  if (kind === 'blade') {
    b.slot(slot);
    for (const back of [false, true]) b.surface(4, 10, (u, v) => {
      const p = spine(v);
      const q = (u - 0.5) * w * Math.sin(Math.PI * Math.min(1, 0.08 + v * 0.95)) ** 0.6;
      const lift = Math.abs(u - 0.5) * w * 0.35;
      return [p[0] - s * q, p[1] + lift, p[2] + c * q];
    }, (u, v) => ({ x: u, y: v * 3 }), { back });
    return;
  }
  b.slot('stem').tube([spine(0), spine(0.35), spine(0.7), spine(1)], (t) => 0.014 * (1 - 0.8 * t) * Math.min(1, l / 2), { seg: 5, caps: false });
  b.slot(slot);
  const n = Math.round(9 + l * 4.5);
  for (let i = 1; i < n; i++) {
    const t = 0.12 + (0.88 * i) / n;
    const p = spine(t);
    const q = spine(Math.min(1, t + 0.05));
    const len = w * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 0.95)));
    const f: Vec3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const fl = 1 / (Math.hypot(f[0], f[1], f[2]) || 1);
    const hw = Math.max(0.012, len * 0.055);
    for (const k of [-1, 1]) {
      const tip: Vec3 = [p[0] - s * k * len * 0.8 + f[0] * fl * len * 0.55, p[1] - len * 0.35 + 0.02, p[2] + c * k * len * 0.8 + f[2] * fl * len * 0.55];
      const mid: Vec3 = [(p[0] + tip[0]) / 2, (p[1] + tip[1]) / 2 + len * 0.1, (p[2] + tip[2]) / 2];
      const a: Vec3 = [mid[0] + f[0] * fl * hw, mid[1] + f[1] * fl * hw, mid[2] + f[2] * fl * hw];
      const d: Vec3 = [mid[0] - f[0] * fl * hw, mid[1] - f[1] * fl * hw, mid[2] - f[2] * fl * hw];
      if (k > 0) b.quad(p, a, tip, d).quad(p, d, tip, a); else b.quad(p, d, tip, a).quad(p, a, tip, d);
    }
  }
}

const treePlan = (k: Sketch, s: Shape): void => {
  const r = Math.min(s.w, s.d) / 2;
  const n = 13;
  k.with({ weight: 0.18 }).path(Array.from({ length: n * 6 }, (_, i) => { const a = (i / (n * 6)) * Math.PI * 2; const q = r * (0.93 + 0.07 * Math.cos(a * n)); return { x: Math.cos(a) * q, y: Math.sin(a) * q }; }), true);
  k.with({ weight: 0.13 }).circle(0, 0, r * 0.07);
  for (let i = 0; i < 7; i++) { const a = (i / 7) * Math.PI * 2 + 0.3; k.line(Math.cos(a) * r * 0.1, Math.sin(a) * r * 0.1, Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7); }
};
const palmPlan = (k: Sketch, s: Shape): void => {
  const r = Math.min(s.w, s.d) / 2;
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; k.with({ weight: 0.15 }).path([{ x: 0, y: 0 }, { x: Math.cos(a + 0.14) * r * 0.55, y: Math.sin(a + 0.14) * r * 0.55 }, { x: Math.cos(a) * r, y: Math.sin(a) * r }, { x: Math.cos(a - 0.14) * r * 0.55, y: Math.sin(a - 0.14) * r * 0.55 }], true); }
};
const shrubPlan = (k: Sketch, s: Shape): void => { k.with({ weight: 0.18 }).path(Array.from({ length: 48 }, (_, i) => { const a = (i / 48) * Math.PI * 2; const q = 0.9 + 0.1 * Math.cos(a * 8); return { x: (Math.cos(a) * q * s.w) / 2, y: (Math.sin(a) * q * s.d) / 2 }; }), true); k.with({ weight: 0.13 }).circle(0, 0, 0.03); };

const GREEN = { bark: 'bark', leaf: 'leaf', leaf2: 'leaf-dark', leaf3: 'leaf-lime', stem: 'leaf-olive', bloom: 'blossom-pink', pot: 'terracotta', soil: 'soil' };
const GREEN_PARTS = { bark: 'Bark', leaf: 'Leaves', leaf2: 'Shaded leaves', leaf3: 'Young leaves', bloom: 'Flowers', pot: 'Pot', soil: 'Soil' };

function pot(b: MeshBuilder, style: string, r: number, h: number): void {
  b.slot('pot');
  if (style === 'basket') b.lathe(0, 0, 0, [[0, 0], [r * 0.8, 0], [r, h * 0.35], [r * 0.96, h * 0.75], [r * 0.86, h], [r * 0.8, h], [r * 0.9, h * 0.7]], { seg: 32, crease: 70 });
  else if (style === 'cube') { b.box(0, 0, 0, r * 1.8, h, r * 1.8, { r: 0.008, seg: 2, skip: 'Y' }); b.slot('soil').box(0, h - 0.04, 0, r * 1.74, 0.02, r * 1.74); return; }
  else if (style === 'stand') { b.lathe(0, h * 0.35, 0, [[0, 0], [r * 0.7, 0], [r * 0.92, h * 0.2], [r * 0.95, h * 0.65], [r * 0.9, h * 0.65], [r * 0.86, h * 0.5]], { seg: 32, crease: 55 }); b.slot('stand'); for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2 + 0.78; b.rod([Math.cos(a) * r, 0, Math.sin(a) * r], [Math.cos(a) * r * 0.99, h * 0.72, Math.sin(a) * r * 0.99], 0.011, 10); } b.box(0, h * 0.33, 0, r * 1.96, 0.014, 0.018).box(0, h * 0.33, 0, 0.018, 0.014, r * 1.96); }
  else b.lathe(0, 0, 0, [[0, 0], [r * 0.68, 0], [r * 0.9, h * 0.84], [r, h * 0.85], [r, h], [r * 0.88, h], [r * 0.84, h * 0.86]], { seg: 32, crease: 45 });
  b.slot('soil').cylinder(0, h - 0.05, 0, r * 0.86, 0.02, { seg: 20 });
}

export const PLANTS: ItemDef[] = [
  {
    id: 'tree', name: 'Tree', group: 'Plants', tags: ['garden', 'shade', 'neem', 'gulmohar', 'mango'], outdoor: true,
    size: [4.2, 4.2, 6.0], min: [1.0, 1.0, 1.5], max: [12.0, 12.0, 18.0], cost: 6500, materials: GREEN, parts: GREEN_PARTS,
    options: { style: choice('Kind', [['round', 'Spreading shade tree'], ['tall', 'Upright'], ['multi', 'Several stems'], ['flower', 'In flower'], ['frangipani', 'Frangipani'], ['ball', 'Clipped ball']]) },
    build: (b, s) => {
      const st = s.str('style');
      const W = s.w / 2, D = s.d / 2, H = s.h;
      if (st === 'ball') { const r = Math.min(W, D, H * 0.42); trunk(b, H - r * 1.6, 0.035 + H * 0.008, 0.0); crown(b, [{ c: [0, H - r, 0], r: [r * 0.9, r * 0.9, r * 0.9] }], 1500, r * 0.24, ['leaf', 'leaf2', 'leaf3'], 5); return; }
      if (st === 'frangipani') {
        const r = dice(9);
        const base = trunk(b, H * 0.3, 0.05 + H * 0.012, 0.05);
        const tips: Vec3[] = [];
        const grow = (from: Vec3, dir: number, tilt: number, l: number, depth: number) => { const to: Vec3 = [from[0] + Math.cos(dir) * Math.sin(tilt) * l, from[1] + Math.cos(tilt) * l, from[2] + Math.sin(dir) * Math.sin(tilt) * l]; b.slot('bark').tube([from, [(from[0] + to[0]) / 2 + 0.02, (from[1] + to[1]) / 2 - l * 0.06, (from[2] + to[2]) / 2], to], (t) => (0.022 + depth * 0.012) * (1 - 0.35 * t), { seg: 8 }); if (depth === 0) tips.push(to); else for (let i = 0; i < 3; i++) grow(to, dir + (i - 1) * 1.7 + r() * 0.5, 0.55 + r() * 0.5, l * 0.72, depth - 1); };
        for (let i = 0; i < 4; i++) grow(base, (i / 4) * Math.PI * 2 + r(), 0.7 + r() * 0.25, H * 0.26, 2);
        for (const t of tips) { for (let i = 0; i < 9; i++) leaf(b, t, i * 2.4, 0.15 + 0.5 * r(), 0.3, 0.09, i % 3 ? 'leaf' : 'leaf3'); b.slot('bloom'); for (let i = 0; i < 4; i++) b.ellipsoid(t[0] + (r() - 0.5) * 0.12, t[1] + 0.07 + r() * 0.05, t[2] + (r() - 0.5) * 0.12, 0.035, 0.018, 0.035, 6); }
        return;
      }
      const r = dice(st === 'tall' ? 21 : st === 'multi' ? 33 : 47);
      const base = H * (st === 'tall' ? 0.2 : st === 'multi' ? 0.3 : 0.36);
      const n = st === 'tall' ? 6 : 8;
      const blobs: Blob[] = [];
      for (let i = 0; i < n; i++) {
        const a = i * 2.4 + r();
        const t = (i + 0.5) / n;
        if (st === 'tall') { const k = Math.sin(Math.PI * (0.22 + 0.7 * t)); blobs.push({ c: [Math.cos(a) * W * 0.2, base + (H - base) * (0.14 + 0.74 * t), Math.sin(a) * D * 0.2], r: [W * 0.78 * k, (H - base) * 0.19, D * 0.78 * k] }); }
        else { const o = i === 0 ? 0 : 0.52 + 0.1 * r(); blobs.push({ c: [Math.cos(a) * W * o, base + (H - base) * (i === 0 ? 0.68 : 0.34 + 0.3 * r()), Math.sin(a) * D * o], r: [W * (0.44 + 0.1 * r()), (H - base) * (0.27 + 0.08 * r()), D * (0.44 + 0.1 * r())] }); }
      }
      const tr = 0.04 + H * 0.017;
      if (st === 'multi') for (let i = 0; i < 4; i++) { const a = i * 1.7; b.slot('bark').tube([[Math.cos(a) * 0.08, -0.05, Math.sin(a) * 0.08], [Math.cos(a) * 0.2, base * 0.6, Math.sin(a) * 0.2], blobs[i + 1]!.c], (t) => tr * 0.6 * (1 - 0.6 * t), { seg: 8 }); }
      else { const top = trunk(b, base * 1.12, tr); branches(b, top, blobs, tr); }
      const count = Math.min(1900, Math.round(620 + 210 * (W + D)));
      crown(b, blobs, count, Math.max(0.16, Math.min(0.44, (W + D) * 0.09)), st === 'flower' ? ['leaf', 'bloom', 'bloom'] : ['leaf', 'leaf2', 'leaf3'], 77);
    },
    plan: treePlan,
  },
  {
    id: 'palm', name: 'Palm', group: 'Plants', tags: ['garden', 'coconut', 'areca', 'tropical', 'date'], outdoor: true,
    size: [3.6, 3.6, 6.5], min: [0.8, 0.8, 1.2], max: [7.0, 7.0, 16.0], cost: 9500, materials: { ...GREEN, bark: 'bark-pale' }, parts: GREEN_PARTS,
    options: { style: choice('Kind', [['coconut', 'Tall single stem'], ['areca', 'Clump of stems'], ['fan', 'Low and bushy']]) },
    build: (b, s) => {
      const st = s.str('style');
      const r = dice(13);
      const R = Math.min(s.w, s.d) / 2;
      if (st === 'areca') {
        for (let i = 0; i < 6; i++) { const a = i * 1.05; const h = s.h * (0.3 + 0.16 * r()); const x = Math.cos(a) * R * 0.16, z = Math.sin(a) * R * 0.16; const t: Vec3 = [x * 2.4, h, z * 2.4]; b.slot('bark').tube([[x, 0, z], [x * 1.5, h * 0.5, z * 1.5], t], (q) => 0.03 * (1 - 0.3 * q), { seg: 8 }); for (let q = 0; q < 6; q++) frond(b, t, q * 1.05 + a, 0.95 + 0.35 * r(), Math.min(R * 1.05, (s.h - h) * 1.35), R * 0.34, 'pinnate', q % 3 ? 'leaf' : 'leaf3'); }
        return;
      }
      const h = st === 'fan' ? s.h * 0.22 : s.h * 0.76;
      const lean = st === 'fan' ? 0 : 0.05;
      const top: Vec3 = [h * lean, h, 0];
      b.slot('bark').tube([[0, -0.05, 0], [h * lean * 0.1, h * 0.35, 0], [h * lean * 0.5, h * 0.72, 0], top], (t) => (0.07 + s.h * 0.008) * (1.2 - 0.5 * t + (t < 0.07 ? 0.7 * (1 - t / 0.07) : 0)), { seg: 12 });
      const n = st === 'fan' ? 22 : 19;
      for (let i = 0; i < n; i++) frond(b, [top[0], top[1] + 0.04, top[2]], i * 2.4, 1.25 - (1.5 * i) / n + 0.15 * r(), R * (1.02 + 0.1 * r()), R * 0.42, 'pinnate', i % 4 ? 'leaf' : i % 3 ? 'leaf2' : 'leaf3');
      if (st === 'coconut' && s.h > 4) for (let i = 0; i < 6; i++) b.slot('nut').ellipsoid(top[0] + Math.cos(i * 1.05) * 0.17, top[1] - 0.12, Math.sin(i * 1.05) * 0.17, 0.1, 0.12, 0.1, 10);
    },
    plan: palmPlan,
  },
  {
    id: 'conifer', name: 'Conifer', group: 'Plants', tags: ['garden', 'cypress', 'ashoka', 'thuja', 'pine'], outdoor: true,
    size: [1.2, 1.2, 4.0], min: [0.4, 0.4, 0.8], max: [6.0, 6.0, 16.0], cost: 3200, materials: { ...GREEN, leaf: 'leaf-dark', leaf2: 'leaf-dark', leaf3: 'leaf' }, parts: GREEN_PARTS,
    options: { style: choice('Kind', [['column', 'Column'], ['cone', 'Cone'], ['spiral', 'Clipped spiral']]) },
    build: (b, s) => {
      const st = s.str('style');
      const R = Math.min(s.w, s.d) / 2, H = s.h;
      const r = dice(3);
      b.slot('bark').cylinder(0, 0, 0, 0.03 + H * 0.008, H * 0.3, { seg: 8 });
      const n = Math.min(1700, Math.round(420 + R * H * 260));
      const size = Math.max(0.09, Math.min(0.36, R * 0.42));
      for (let i = 0; i < n; i++) {
        const t = ((i + 0.5) / n) ** 0.85;
        const a = i * 2.39996;
        const y = H * (0.05 + 0.94 * t);
        const prof = st === 'column' ? Math.min(1, 0.7 + t * 1.4) * Math.sqrt(Math.max(0, 1 - t ** 3)) : st === 'cone' ? 1.02 - t : Math.max(0.1, (1.04 - t) * (0.72 + 0.34 * Math.sin(a % (Math.PI * 2) - t * 22)));
        const q = R * prof * (0.86 + 0.18 * r());
        b.slot(i % 7 === 0 ? 'leaf3' : i % 3 ? 'leaf' : 'leaf2');
        tuft(b, [Math.cos(a) * q, y, Math.sin(a) * q], [0, y - R * 0.5, 0], size * (0.7 + 0.5 * r()) * (st === 'cone' ? 1.2 - 0.6 * t : 1), a + 1.2, r);
      }
    },
    plan: (k, s) => { const r = Math.min(s.w, s.d) / 2; k.with({ weight: 0.18 }).circle(0, 0, r); for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; k.line(0, 0, Math.cos(a) * r, Math.sin(a) * r); } },
  },
  {
    id: 'banana', name: 'Banana plant', group: 'Plants', tags: ['garden', 'tropical', 'bird of paradise', 'traveller palm'], outdoor: true,
    size: [2.4, 2.4, 3.2], min: [0.6, 0.6, 0.9], max: [4.0, 4.0, 6.0], cost: 1800, materials: { ...GREEN, bark: 'leaf-olive', leaf: 'leaf-lime', leaf2: 'leaf' }, parts: GREEN_PARTS,
    build: (b, s) => {
      const r = dice(8);
      const R = Math.min(s.w, s.d) / 2;
      for (let q = 0; q < 3; q++) {
        const a = q * 2.1, k = q === 0 ? 1 : 0.72;
        const x = q ? Math.cos(a) * R * 0.24 : 0, z = q ? Math.sin(a) * R * 0.24 : 0;
        const h = s.h * 0.44 * k;
        b.slot('bark').tube([[x, 0, z], [x * 1.1, h, z * 1.1]], (t) => 0.075 * k * (1 - 0.4 * t), { seg: 10 });
        for (let i = 0; i < 7; i++) frond(b, [x * 1.1, h, z * 1.1], i * 2.4 + a, 1.32 - 0.13 * i, s.h * 0.62 * k * (0.9 + 0.2 * r()), 0.42 * k, 'blade', i % 3 ? 'leaf' : 'leaf2');
      }
    },
    plan: palmPlan,
  },
  {
    id: 'bamboo', name: 'Bamboo screen', group: 'Plants', tags: ['garden', 'hedge', 'privacy'], outdoor: true,
    size: [2.0, 0.6, 3.4], min: [0.5, 0.3, 1.2], max: [8.0, 1.5, 8.0], cost: 5200, materials: { ...GREEN, bark: 'bamboo', leaf: 'leaf-lime' }, parts: GREEN_PARTS,
    build: (b, s) => {
      const r = dice(17);
      const n = Math.max(6, Math.round(s.w * 9));
      for (let i = 0; i < n; i++) {
        const x = -s.w / 2 + (s.w * (i + r())) / n, z = (r() - 0.5) * s.d * 0.7, h = s.h * (0.76 + 0.24 * r());
        const lx = (r() - 0.5) * 0.4, lz = (r() - 0.5) * 0.3;
        b.slot('bark').tube([[x, 0, z], [x + lx * 0.3, h * 0.6, z + lz * 0.3], [x + lx, h, z + lz]], (t) => 0.018 * (1 - 0.6 * t), { seg: 7 });
        for (let q = 0; q < 15; q++) { const t = 0.3 + 0.7 * r(); leaf(b, [x + lx * t * t, h * t, z + lz * t * t], r() * 6.28, 0.3 - 0.6 * r(), 0.24 + 0.12 * r(), 0.034, q % 3 ? 'leaf' : 'leaf2'); leaf(b, [x + lx * t * t, h * t + 0.03, z + lz * t * t], r() * 6.28, 0.1, 0.2, 0.03, 'leaf'); }
      }
    },
    plan: (k, s) => { k.with({ weight: 0.15 }).rect(0, 0, s.w, s.d, Math.min(s.d, s.w) / 2.2); const n = Math.round(s.w * 5); for (let i = 0; i < n; i++) k.circle(-s.w / 2 + (s.w * (i + 0.5)) / n, ((i * 7) % 5) * s.d * 0.12 - s.d * 0.24, 0.025); },
  },
  {
    id: 'shrub', name: 'Shrub', group: 'Plants', tags: ['garden', 'bush', 'border', 'flower'], outdoor: true,
    size: [0.9, 0.9, 0.8], min: [0.25, 0.25, 0.2], max: [3.0, 3.0, 2.6], cost: 450, materials: { ...GREEN }, parts: GREEN_PARTS,
    options: { style: choice('Kind', [['round', 'Leafy'], ['flower', 'In flower'], ['ball', 'Clipped ball'], ['low', 'Low and spreading']]) },
    build: (b, s) => {
      const st = s.str('style');
      const W = s.w / 2, D = s.d / 2, H = s.h;
      if (st === 'ball') { crown(b, [{ c: [0, H * 0.48, 0], r: [W * 0.94, H * 0.5, D * 0.94] }], 620, Math.min(W, D) * 0.28, ['leaf', 'leaf2', 'leaf3'], 2); return; }
      const blobs: Blob[] = [{ c: [0, H * 0.52, 0], r: [W * 0.62, H * 0.44, D * 0.62] }, { c: [W * 0.42, H * 0.36, D * 0.16], r: [W * 0.5, H * 0.34, D * 0.5] }, { c: [-W * 0.36, H * 0.38, D * 0.3], r: [W * 0.52, H * 0.36, D * 0.5] }, { c: [-W * 0.1, H * 0.34, -D * 0.44], r: [W * 0.54, H * 0.33, D * 0.46] }];
      crown(b, blobs, st === 'low' ? 260 : 330, Math.max(0.05, Math.min(W, D) * 0.34), st === 'flower' ? ['leaf', 'leaf2', 'bloom'] : ['leaf', 'leaf2', 'leaf3'], 12);
      if (st === 'flower') { const r = dice(4); b.slot('bloom'); for (let i = 0; i < 34; i++) { const a = i * 2.4, q = Math.sqrt((i + 0.5) / 34); b.ellipsoid(Math.cos(a) * W * 0.86 * q, H * (0.98 - 0.42 * q * q) + 0.02 * r(), Math.sin(a) * D * 0.86 * q, 0.03, 0.022, 0.03, 5); } }
    },
    plan: shrubPlan,
  },
  {
    id: 'flower-bed', name: 'Flower bed', group: 'Plants', tags: ['garden', 'flowers', 'border', 'marigold', 'lavender'], outdoor: true,
    size: [1.8, 0.5, 0.45], min: [0.3, 0.2, 0.15], max: [8.0, 2.0, 1.2], cost: 900, materials: { ...GREEN, bloom: 'blossom-orange', bloom2: 'blossom-white' }, parts: { ...GREEN_PARTS, bloom2: 'More flowers' },
    options: { style: choice('Kind', [['mixed', 'Mixed flowers'], ['lavender', 'Lavender'], ['grass', 'Ornamental grass']]) },
    build: (b, s) => {
      const st = s.str('style');
      const r = dice(29);
      const n = Math.min(260, Math.round(s.w * s.d * (st === 'grass' ? 150 : 95)));
      b.slot('soil').box(0, 0, 0, s.w, 0.02, s.d);
      for (let i = 0; i < n; i++) {
        const x = (r() - 0.5) * (s.w - 0.1), z = (r() - 0.5) * (s.d - 0.1), h = s.h * (0.55 + 0.45 * r()), a = r() * 6.28;
        if (st === 'grass') { for (let q = 0; q < 3; q++) leaf(b, [x, 0.01, z], a + q * 2.1, 1.25 - 0.3 * r(), h * 1.15, 0.016, q ? 'leaf' : 'leaf3'); continue; }
        const tip: Vec3 = [x + Math.cos(a) * 0.05, h, z + Math.sin(a) * 0.05];
        b.slot('stem').bar([x, 0, z], tip, 0.005, 0.005);
        for (let q = 0; q < 3; q++) leaf(b, [x, h * (0.12 + 0.2 * q), z], a + q * 2.4, 0.6, 0.11, 0.035, q % 2 ? 'leaf' : 'leaf2');
        if (st === 'lavender') { b.slot('bloom'); for (let q = 0; q < 4; q++) b.ellipsoid(tip[0], tip[1] - q * 0.026, tip[2], 0.013, 0.016, 0.013, 5); }
        else { b.slot(r() < 0.6 ? 'bloom' : 'bloom2').ellipsoid(tip[0], tip[1], tip[2], 0.036, 0.02, 0.036, 7); }
      }
    },
    plan: (k, s) => { k.with({ weight: 0.15 }).rect(0, 0, s.w, s.d, 0.06); const n = Math.round(s.w * s.d * 12) + 4; for (let i = 0; i < n; i++) k.circle((((i * 0.618) % 1) - 0.5) * (s.w - 0.12), (((i * 0.377 + 0.2) % 1) - 0.5) * (s.d - 0.12), 0.03); },
  },
  {
    id: 'potted-plant', name: 'Potted plant', group: 'Plants', tags: ['indoor', 'living', 'balcony', 'monstera', 'snake plant', 'areca', 'fig'],
    size: [0.7, 0.7, 1.4], min: [0.12, 0.12, 0.15], max: [1.8, 1.8, 3.2], cost: 2800, materials: { ...GREEN, pot: 'ceramic-sand', stand: 'walnut' }, parts: { ...GREEN_PARTS, stand: 'Stand' },
    options: { style: choice('Plant', [['monstera', 'Monstera'], ['areca', 'Areca palm'], ['fig', 'Fiddle-leaf fig'], ['snake', 'Snake plant'], ['olive', 'Olive tree'], ['fern', 'Fern'], ['cactus', 'Cactus'], ['money', 'Money plant'], ['bonsai', 'Bonsai']]), pot: choice('Pot', [['round', 'Tapered'], ['basket', 'Basket'], ['cube', 'Cube'], ['stand', 'On a wooden stand']]) },
    build: (b, s) => {
      const st = s.str('style');
      const r = dice(41);
      const R = Math.min(s.w, s.d) / 2;
      const ph = Math.min(s.h * (st === 'bonsai' ? 0.26 : 0.32), 0.46);
      const pr = Math.min(R * (st === 'bonsai' ? 0.8 : 0.62), ph * 0.72);
      pot(b, s.str('pot'), pr, ph);
      const y = ph - 0.04;
      const H = s.h - y;
      if (st === 'monstera') {
        for (let i = 0; i < 15; i++) {
          const a = i * 2.4, t = (i + 1) / 15, l = R * (0.42 + 0.5 * r()), h = H * (0.28 + 0.66 * t);
          const tip: Vec3 = [Math.cos(a) * l, y + h, Math.sin(a) * l];
          b.slot('stem').tube([[Math.cos(a) * 0.02, y, Math.sin(a) * 0.02], [tip[0] * 0.5, y + h * 0.8, tip[2] * 0.5], tip], 0.006, { seg: 6 });
          const w = R * (0.5 + 0.14 * r());
          // Heart-shaped blade with cut edges.
          const c = Math.cos(a), q = Math.sin(a);
          const at = (u: number, v: number): Vec3 => [tip[0] + c * u * 0.86 - q * v, tip[1] - u * u * 0.9 / w * 0.5 - Math.abs(v) * 0.28 + u * 0.1, tip[2] + q * u * 0.86 + c * v];
          const rim: [number, number][] = [[-0.2, 0.12], [-0.22, 0.34], [0.0, 0.52], [0.12, 0.34], [0.22, 0.54], [0.36, 0.32], [0.46, 0.44], [0.58, 0.24], [0.74, 0.26], [0.98, 0]];
          b.slot(i % 4 === 0 ? 'leaf3' : i % 3 ? 'leaf2' : 'leaf');
          for (const k of [-1, 1]) for (let e = 0; e + 1 < rim.length; e++) { const p0 = at(rim[e]![0] * w * 0.4, 0), p1 = at(rim[e]![0] * w, rim[e]![1] * w * k), p2 = at(rim[e + 1]![0] * w, rim[e + 1]![1] * w * k), p3 = at(rim[e + 1]![0] * w * 0.7, 0); if (k > 0) b.quad(p0, p3, p2, p1).quad(p0, p1, p2, p3); else b.quad(p0, p1, p2, p3).quad(p0, p3, p2, p1); }
        }
      } else if (st === 'areca') for (let i = 0; i < 15; i++) { const a = i * 2.4; frond(b, [Math.cos(a) * pr * 0.3, y, Math.sin(a) * pr * 0.3], a, 1.42 - 0.035 * i, H * (0.86 + 0.24 * r()), R * 0.44, 'pinnate', i % 4 ? 'leaf' : 'leaf3'); }
      else if (st === 'fig' || st === 'olive') {
        const top: Vec3 = [0.02, y + H * (st === 'fig' ? 0.82 : 0.5), 0];
        b.slot('bark').tube([[0, y - 0.02, 0], [0.02, y + H * 0.3, 0.01], top], (t) => 0.014 * (1.2 - 0.5 * t), { seg: 9 });
        if (st === 'fig') for (let i = 0; i < 38; i++) { const t = 0.36 + 0.66 * (i / 38), a = i * 2.4; leaf(b, [Math.cos(a) * 0.01, y + H * 0.84 * t, Math.sin(a) * 0.01], a, 0.75 - 0.75 * r(), R * (0.6 + 0.36 * r()), R * 0.36, i % 4 === 0 ? 'leaf3' : i % 3 ? 'leaf' : 'leaf2'); }
        else for (let i = 0; i < 13; i++) { const a = i * 2.4, l = R * (0.45 + 0.5 * r()), h = H * (0.62 + 0.36 * r()); const tip: Vec3 = [Math.cos(a) * l, y + h, Math.sin(a) * l]; b.slot('bark').tube([[0.02, y + H * 0.42, 0], [tip[0] * 0.5, y + h * 0.86, tip[2] * 0.5], tip], 0.004, { seg: 5 }); for (let q = 0; q < 24; q++) { const t = 0.25 + 0.75 * (q / 24); leaf(b, [0.02 + (tip[0] - 0.02) * t, y + H * 0.42 + (h - H * 0.42) * t, tip[2] * t], a + q * 2.4, 0.5 - r(), 0.07, 0.016, q % 3 ? 'olive' : 'leaf'); } }
      } else if (st === 'snake') for (let i = 0; i < 19; i++) {
        const a = i * 2.4, o = pr * 0.7 * Math.sqrt(i / 19), h = H * (0.6 + 0.4 * r()), w = 0.055 * Math.min(1.2, H / 0.7), lean = 0.12 * o / pr;
        const x = Math.cos(a) * o, z = Math.sin(a) * o, tw = r() * 6.28;
        for (const back of [false, true]) b.slot(i % 4 === 0 ? 'leaf3' : 'leaf2').surface(2, 8, (u, v) => { const q = (u - 0.5) * w * (0.7 + 0.5 * Math.sin(Math.PI * Math.min(1, v * 1.02))) * (v > 0.92 ? (1 - v) / 0.08 : 1); const an = tw + v * 0.6; return [x + Math.cos(an) * q + Math.cos(a) * lean * v * h, y + v * h, z + Math.sin(an) * q + Math.sin(a) * lean * v * h]; }, (u, v) => ({ x: u, y: v * 4 }), { back });
      }
      else if (st === 'fern') for (let i = 0; i < 26; i++) frond(b, [0, y, 0], i * 2.4, 1.3 - 0.04 * i, R * (0.95 + 0.4 * r()), R * 0.26, 'pinnate', i % 3 ? 'leaf' : 'leaf3');
      else if (st === 'cactus') { const col = (x: number, z: number, y0: number, h: number, q: number) => b.slot('leaf2').surface(40, 10, (u, v) => { const a = u * Math.PI * 2; const cap = v > 0.86 ? Math.sqrt(Math.max(0, 1 - ((v - 0.86) / 0.14) ** 2)) : 1; const rr = q * (1 + 0.12 * Math.cos(a * 10)) * Math.max(0.02, cap); return [x + Math.cos(a) * rr, y0 + v * h, z - Math.sin(a) * rr]; }, (u, v) => ({ x: u, y: v }), { wrapU: true }); col(0, 0, y, H, R * 0.24); col(R * 0.44, 0, y + H * 0.36, H * 0.4, R * 0.13); col(-R * 0.4, 0.02, y + H * 0.24, H * 0.44, R * 0.14); b.slot('leaf2').rod([0, y + H * 0.38, 0], [R * 0.44, y + H * 0.38, 0], R * 0.1, 12).rod([0, y + H * 0.27, 0], [-R * 0.4, y + H * 0.27, 0.02], R * 0.1, 12); }
      else if (st === 'bonsai') { const top: Vec3 = [R * 0.3, y + H * 0.62, 0]; b.slot('bark').tube([[-R * 0.1, y - 0.02, 0], [R * 0.24, y + H * 0.2, 0.01], [-R * 0.12, y + H * 0.42, -0.01], top], (t) => R * 0.09 * (1.3 - 0.9 * t), { seg: 10 }); crown(b, [{ c: [R * 0.3, y + H * 0.8, 0], r: [R * 0.5, H * 0.16, R * 0.45] }, { c: [-R * 0.42, y + H * 0.52, 0.02], r: [R * 0.42, H * 0.12, R * 0.36] }, { c: [R * 0.62, y + H * 0.44, 0.03], r: [R * 0.34, H * 0.1, R * 0.3] }], 420, R * 0.13, ['leaf', 'leaf2', 'leaf3'], 6); }
      else for (let i = 0; i < 12; i++) { const a = i * 2.4; const l = H * (0.55 + 0.4 * r()); const e: Vec3 = [Math.cos(a) * R * 0.8, y + l * 0.9 - (i % 3) * H * 0.3, Math.sin(a) * R * 0.8]; b.slot('stem').tube([[0, y, 0], [e[0] * 0.5, y + l, e[2] * 0.5], e], 0.003, { seg: 5 }); for (let q = 0; q < 9; q++) { const t = 0.15 + q * 0.095; const p: Vec3 = t < 0.5 ? [e[0] * t, y + l * Math.sin(Math.PI * t), e[2] * t] : [e[0] * t, y + l * Math.sin(Math.PI * 0.5) * (1 - (t - 0.5)) - (i % 3) * H * 0.3 * (t - 0.5) * 2 + l * 0.1 * (t - 0.5), e[2] * t]; leaf(b, p, a + q * 2.4, 0.2, R * 0.26, R * 0.2, q % 3 ? 'leaf' : 'leaf3'); } }
    },
    plan: (k, s) => { const r = Math.min(s.w, s.d) / 2; k.with({ weight: 0.18 }).circle(0, 0, r * 0.5); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; k.with({ weight: 0.13 }).path([{ x: 0, y: 0 }, { x: Math.cos(a + 0.2) * r * 0.6, y: Math.sin(a + 0.2) * r * 0.6 }, { x: Math.cos(a) * r, y: Math.sin(a) * r }, { x: Math.cos(a - 0.2) * r * 0.6, y: Math.sin(a - 0.2) * r * 0.6 }], true); } },
  },
  {
    id: 'hanging-plant', name: 'Hanging plant', group: 'Plants', tags: ['balcony', 'indoor', 'macrame'], mount: 'ceiling',
    size: [0.45, 0.45, 1.2], min: [0.2, 0.2, 0.5], max: [0.9, 0.9, 2.5], cost: 1400, materials: { ...GREEN, pot: 'ceramic', rope: 'jute' }, parts: { ...GREEN_PARTS, rope: 'Rope' },
    build: (b, s) => {
      const r = dice(19), R = Math.min(s.w, s.d) / 2;
      const y = s.h * 0.34, pr = R * 0.5, ph = pr * 1.1;
      b.slot('pot').lathe(0, y, 0, [[0, 0], [pr * 0.5, 0], [pr * 0.95, ph * 0.5], [pr, ph], [pr * 0.9, ph], [pr * 0.8, ph * 0.7]], { seg: 28, crease: 60 }); b.slot('soil').cylinder(0, y + ph * 0.8, 0, pr * 0.88, 0.012, { seg: 16 });
      b.slot('rope'); for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; b.tube([[Math.cos(a) * 0.01, y - 0.01, Math.sin(a) * 0.01], [Math.cos(a) * pr * 1.02, y + ph * 0.7, Math.sin(a) * pr * 1.02], [0, s.h - 0.04, 0]], 0.003, { seg: 5 }); } b.rod([0, y - 0.02, 0], [0, y - 0.14, 0], 0.008, 8);
      for (let i = 0; i < 20; i++) { const a = i * 2.4, l = s.h * (0.16 + 0.26 * r()); const x = Math.cos(a), z = Math.sin(a); for (let q = 0; q < 8; q++) { const t = q / 8; leaf(b, [x * (pr * 0.6 + R * 0.45 * Math.min(1, t * 2.2)), y + ph + 0.03 * Math.sin(Math.PI * Math.min(1, t * 3)) - l * Math.max(0, t - 0.2), z * (pr * 0.6 + R * 0.45 * Math.min(1, t * 2.2))], a + q * 2.1, 0.1 - 0.5 * r(), 0.075, 0.045, q % 3 ? 'leaf' : 'leaf3'); } }
    },
    plan: (k, s) => { k.with({ dash: [1.2, 0.8] }).circle(0, 0, s.w / 2); },
  },
  {
    id: 'planter', name: 'Planter box', group: 'Plants', tags: ['balcony', 'terrace', 'garden', 'raised bed'], outdoor: true,
    size: [1.2, 0.4, 0.9], min: [0.4, 0.2, 0.3], max: [6.0, 1.2, 2.0], cost: 5400, materials: { ...GREEN, pot: 'microcement', bloom: 'blossom-white' }, parts: GREEN_PARTS,
    options: { style: choice('Planted with', [['mixed', 'Mixed shrubs'], ['grass', 'Tall grass'], ['hedge', 'Clipped hedge']]), box: { label: 'Box height, cm', type: 'number', min: 15, max: 120, step: 5, value: 45 }, flowers: toggle('Flowers', true) },
    build: (b, s) => {
      const bh = Math.min(s.h * 0.8, s.num('box') / 100);
      const r = dice(23);
      b.slot('pot').box(0, 0, s.d / 2 - 0.02, s.w, bh, 0.04, { r: 0.003 }).box(0, 0, -s.d / 2 + 0.02, s.w, bh, 0.04, { r: 0.003 }); for (const k of [-1, 1]) b.box(k * (s.w / 2 - 0.02), 0, 0, 0.04, bh, s.d - 0.08, { r: 0.003 });
      b.slot('soil').box(0, bh - 0.08, 0, s.w - 0.08, 0.03, s.d - 0.08);
      const y = bh - 0.05, H = s.h - y;
      const st = s.str('style');
      if (st === 'hedge') { const n = Math.min(900, Math.round((s.w * H * 2 + s.w * s.d + s.d * H * 2) * 210)); for (let i = 0; i < n; i++) { const f = r(); const w = s.w / 2 - 0.05, d = s.d / 2 - 0.05; const at: Vec3 = f < 0.36 ? [(r() * 2 - 1) * w, y + r() * H, d] : f < 0.62 ? [(r() * 2 - 1) * w, y + r() * H, -d] : f < 0.86 ? [(r() * 2 - 1) * w, y + H, (r() * 2 - 1) * d] : [(r() < 0.5 ? -1 : 1) * w, y + r() * H, (r() * 2 - 1) * d]; b.slot(i % 3 ? 'leaf' : 'leaf2'); tuft(b, at, [at[0] * 0.8, y + H * 0.4, 0], 0.1, r() * 6.28, r); } return; }
      if (st === 'grass') { const n = Math.round(s.w * 46); for (let i = 0; i < n; i++) { const x = (r() - 0.5) * (s.w - 0.16), z = (r() - 0.5) * (s.d - 0.16); for (let q = 0; q < 4; q++) leaf(b, [x, y, z], r() * 6.28, 1.38 - 0.35 * r(), H * (0.8 + 0.4 * r()), 0.014, q % 3 ? 'leaf' : 'leaf3'); } return; }
      const n = Math.max(2, Math.round(s.w / 0.34));
      const blobs: Blob[] = Array.from({ length: n }, (_, i) => ({ c: [-s.w / 2 + (s.w * (i + 0.5)) / n, y + H * 0.42, 0], r: [(s.w / n) * 0.62, H * (0.4 + 0.14 * r()), s.d * 0.5] }));
      crown(b, blobs, Math.min(1000, 170 * n), 0.13, s.on('flowers') ? ['leaf', 'leaf2', 'bloom'] : ['leaf', 'leaf2', 'leaf3'], 31);
    },
    plan: (k, s) => { k.rect(0, 0, s.w, s.d).with({ weight: 0.13 }).rect(0, 0, s.w - 0.08, s.d - 0.08); const n = Math.max(2, Math.round(s.w / 0.34)); for (let i = 0; i < n; i++) k.circle(-s.w / 2 + (s.w * (i + 0.5)) / n, 0, Math.min(s.d * 0.36, 0.14)); },
  },
  {
    id: 'green-wall', name: 'Green wall', group: 'Plants', tags: ['vertical garden', 'balcony', 'feature', 'luxury'], mount: 'wall', z: 0,
    size: [2.0, 0.22, 2.4], min: [0.4, 0.12, 0.4], max: [8.0, 0.4, 7.0], cost: 42000, materials: { ...GREEN, frame: 'gunmetal' }, parts: { ...GREEN_PARTS, frame: 'Frame' },
    build: (b, s) => {
      const r = dice(37);
      const back = -s.d / 2;
      b.slot('soil').box(0, 0, back + 0.02, s.w, s.h, 0.04);
      b.slot('frame'); for (const k of [-1, 1]) b.box(k * (s.w / 2), 0, back + 0.04, 0.03, s.h + 0.03, 0.08); for (const y of [0, s.h]) b.box(0, y, back + 0.04, s.w + 0.03, 0.03, 0.08);
      const n = Math.min(2600, Math.round(s.w * s.h * 330));
      for (let i = 0; i < n; i++) {
        const x = (r() - 0.5) * (s.w - 0.06), y = 0.04 + r() * (s.h - 0.06);
        const patch = Math.sin(x * 3.1 + 1) + Math.sin(y * 2.7 + x * 1.3) + Math.sin((x - y) * 2.1);
        const slot = patch > 0.9 ? 'leaf3' : patch < -0.7 ? 'leaf2' : i % 90 === 0 ? 'bloom' : 'leaf';
        if (patch > 1.3) leaf(b, [x, y, back + 0.05], Math.PI / 2 + (r() - 0.5) * 1.6, 0.3 - 0.5 * r(), s.d * (0.8 + 0.4 * r()), 0.03, slot);
        else { b.slot(slot); tuft(b, [x, y, back + 0.05 + s.d * 0.4 * (0.4 + 0.6 * r()) * (0.75 + 0.25 * Math.sin(x * 5 + y * 4))], [x, y - 0.12, back - 0.1], 0.1 + 0.05 * r(), r() * 6.28, r); }
      }
    },
    plan: (k, s) => { k.with({ weight: 0.18 }).rect(0, 0, s.w, s.d); const n = Math.round(s.w / 0.12); k.path(Array.from({ length: n * 2 + 1 }, (_, i) => ({ x: -s.w / 2 + (s.w * i) / (n * 2), y: i % 2 ? -s.d * 0.4 : 0 }))); },
  },
];
for (const d of PLANTS) { if (d.id === 'palm') d.materials.nut = 'leaf-olive'; if (d.id === 'potted-plant') d.materials.olive = 'leaf-olive'; }
