import { type HouseContext, resolveRef, roofBase } from '@/build/house';
import { roofShape } from '@/build/roofs';
import { hexToRgb } from '@/catalog/colour';
import { material, swatch } from '@/catalog/materials';
import type { MaterialRef, Project, TexturePattern, UnitSystem, Vec2 } from '@/model/types';
import { feetInches } from '@/model/units';
import { dimension } from './dims';
import { CUT, EMPTY, type HiddenView, type Solid, lookAt, rightOf } from './hidden';
import type { Pen, Picture, Prim } from './prims';
import { textWidth } from './textwidth';

/** What elevations and sections have in common: height marks, the ground, surface patterns, tints and shadows. */

export interface UprightStyle {
  units: UnitSystem;
  /** Size of one paper millimetre in model metres. */
  mm: number;
  /** Makes names and figures larger than they print. */
  text?: number;
}

export interface HeightMark {
  name: string;
  y: number;
}

/** Heights that matter on an upright drawing: the ground, every floor, the eaves and the highest point. */
export function heightMarks(ctx: HouseContext): HeightMark[] {
  const { levels, project } = ctx;
  const out: HeightMark[] = [{ name: 'Ground', y: 0 }];
  for (const l of levels) out.push({ name: l.name, y: l.elevation });
  const last = levels[levels.length - 1];
  if (!last) return out;
  const top = last.elevation + last.height;
  let high = top;
  let pitched = false;
  let parapet = 0;
  for (const r of ctx.byKind.roof) {
    if (r.hidden) continue;
    const base = roofBase(ctx, r);
    if (base < top - 0.5) continue;
    if (r.style === 'flat' || r.pitch < 0.5) parapet = Math.max(parapet, base + ((r.parapet ?? 0) > 0.02 ? r.parapet! + 0.05 : 0));
    else {
      pitched = true;
      for (const p of roofShape(r, base).planes) for (const q of p.points) high = Math.max(high, q.h + r.thickness);
    }
  }
  for (const w of ctx.byKind.wall) if (w.role === 'parapet' && w.levelId === last.id) parapet = Math.max(parapet, last.elevation + (w.base ?? 0) + (w.height ?? 1));
  out.push({ name: pitched ? 'Eaves' : 'Roof', y: top });
  if (pitched && high > top + 0.05) out.push({ name: project.levels.length && high > parapet ? 'Ridge' : 'Highest point', y: Math.max(high, parapet) });
  else if (parapet > top + 0.05) out.push({ name: 'Top of parapet', y: parapet });
  return out.sort((a, b) => a.y - b.y).filter((m, i, all) => i === 0 || m.y - all[i - 1]!.y > 0.02 || m.name !== 'Ground');
}

/** `+3.150`, or feet and inches. */
export const heightText = (y: number, units: UnitSystem): string =>
  units === 'imperial' ? `${y < -0.004 ? '−' : y > 0.004 ? '+' : '±'}${feetInches(Math.abs(y))}` : `${y < -0.0005 ? '−' : y > 0.0005 ? '+' : '±'}${Math.abs(y).toFixed(3)}`;

const PEN: Pen = { layer: 'level', weight: 0.18, color: 'soft' };

/** Heights at which the marks are written: marks that stand too close are moved apart. */
function spread(marks: readonly HeightMark[], s: UprightStyle): number[] {
  const at = marks.map((m) => m.y);
  for (let i = 1; i < at.length; i++) at[i] = Math.max(at[i]!, at[i - 1]! + 7 * s.mm * (s.text ?? 1));
  return at;
}

/** Column of height marks to the right of `x`. Marks that were moved keep a bent line to their height. */
export function levelMarks(marks: readonly HeightMark[], x: number, s: UprightStyle): Prim[] {
  const t = s.text ?? 1;
  const u = s.mm * t;
  const at = spread(marks, s);
  const out: Prim[] = [];
  marks.forEach((m, i) => {
    const y = at[i]!;
    const from = x + 1.5 * u;
    const line: Vec2[] = Math.abs(y - m.y) < 1e-6 ? [{ x: from, y }] : [{ x: from, y: m.y }, { x: from + 2 * u, y: m.y }, { x: from + 4.5 * u, y }];
    const value = heightText(m.y, s.units);
    const wide = Math.max(textWidth(value, 2.1, true), textWidth(m.name, 1.6)) * u + 5 * u;
    const start = line[line.length - 1]!.x;
    out.push({ k: 'path', pts: [...line, { x: start + wide, y }], pen: PEN });
    const c = start + 1.9 * u;
    out.push({ k: 'path', closed: true, pts: [{ x: c, y }, { x: c + 1.15 * u, y: y + 2 * u }, { x: c - 1.15 * u, y: y + 2 * u }], pen: PEN, fill: Math.abs(m.y) < 1e-6 ? { color: 'ink' } : { color: 'paper' } });
    out.push({ k: 'text', at: { x: start + 4 * u, y: y + 0.8 * u }, text: value, size: 2.1 * t, pen: { ...PEN, color: 'ink' }, bold: true, base: 'bottom' });
    out.push({ k: 'text', at: { x: start + 4 * u, y: y - 0.8 * u }, text: m.name, size: 1.6 * t, pen: PEN, base: 'top' });
  });
  return out;
}

/** Room that `levelMarks` needs to the right of its line, and its lowest and highest point, m. */
export function marksBox(marks: readonly HeightMark[], s: UprightStyle): { width: number; minY: number; maxY: number } {
  const u = s.mm * (s.text ?? 1);
  const at = spread(marks, s);
  return { width: (Math.max(...marks.map((m) => Math.max(textWidth(heightText(m.y, s.units), 2.1, true), textWidth(m.name, 1.6)))) + 12) * u, minY: at[0]! - 3.2 * u, maxY: at[at.length - 1]! + 3.6 * u };
}

/** Chain of floor heights to the left of `x`, with the whole height outside of it. */
export function heightChain(ys: readonly number[], x: number, s: UprightStyle): Prim[] {
  const t = s.text ?? 1;
  const list = [...ys].sort((a, b) => a - b).filter((y, i, all) => i === 0 || y - all[i - 1]! > 0.04);
  const out: Prim[] = [];
  for (let i = 1; i < list.length; i++) out.push(...dimension({ x, y: list[i - 1]! }, { x, y: list[i]! }, 6 * s.mm * t, s.units, s.mm, { size: 1.8 * t }));
  if (list.length > 2) out.push(...dimension({ x, y: list[0]! }, { x, y: list[list.length - 1]! }, 13 * s.mm * t, s.units, s.mm, { size: 1.8 * t, feet: false }));
  return out;
}

/** Ground line with a band of earth under it, along the given stretches. */
export function groundLine(spans: readonly (readonly [number, number])[], y: number, s: UprightStyle): Prim[] {
  const out: Prim[] = [];
  const deep = 3 * s.mm;
  for (const [a, b] of spans) {
    if (b - a < 1e-3) continue;
    out.push({ k: 'path', closed: true, pts: [{ x: a, y: y - deep }, { x: b, y: y - deep }, { x: b, y }, { x: a, y }], fill: { hatch: 'earth', spacing: 1.7 } });
    out.push({ k: 'line', a: { x: a, y }, b: { x: b, y }, pen: { layer: 'ground', weight: 0.7 } });
  }
  return out;
}

interface Pattern {
  /** Real distance between lines, m. */
  step: number;
  /** Lines run level, or up the slope. */
  way: 'level' | 'up' | 'loose';
}

const PATTERN: Partial<Record<TexturePattern, Pattern>> = {
  brick: { step: 0.08, way: 'level' }, paver: { step: 0.11, way: 'level' }, ledge: { step: 0.09, way: 'level' }, cladding: { step: 0.14, way: 'level' }, planks: { step: 0.185, way: 'level' },
  'board-concrete': { step: 0.15, way: 'level' }, 'roof-tile': { step: 0.32, way: 'level' }, shingle: { step: 0.14, way: 'level' }, slate: { step: 0.25, way: 'level' }, 'standing-seam': { step: 0.42, way: 'up' },
  corrugated: { step: 0.076, way: 'up' }, fluted: { step: 0.032, way: 'up' }, stone: { step: 0.35, way: 'loose' }, cobble: { step: 0.2, way: 'loose' }, thatch: { step: 0.12, way: 'loose' }, travertine: { step: 0.6, way: 'level' },
};

const seed = (i: number, j: number): number => ((Math.sin(i * 127.1 + j * 311.7) * 43758.5453) % 1 + 1) % 1;

/** Courses of brick, boards, tiles and seams, drawn where the picture shows them. Lines that would print too close are thinned out. */
export function surfaceLines(v: HiddenView, tones: readonly MaterialRef[], project: Project, s: UprightStyle, pen: Pen): Prim[] {
  const { w, h, face, tone, normal, frame } = v;
  const { box, step } = frame;
  const out: Prim[] = [];
  const closest = 1.05 * s.mm;
  // Which slopes each material shows, so that courses on a roof are spaced as they look from here.
  const slopes = new Map<string, { t: number; ny: number; n: number }>();
  for (let i = 0; i < face.length; i += 7) {
    const f = face[i]!;
    if (f < 0) continue;
    const t = tone[f]!;
    if (!PATTERN[material(tones[t]!, project).pattern]) continue;
    const ny = Math.round(Math.abs(normal[f * 3 + 1]!) * 50);
    const key = `${t}|${ny}`;
    const hit = slopes.get(key);
    if (hit) hit.n++;
    else slopes.set(key, { t, ny, n: 1 });
  }
  const run = (cells: (k: number) => number, count: number, test: (f: number) => boolean, put: (a: number, b: number) => void): void => {
    let from = -1;
    for (let k = 0; k <= count; k++) {
      const f = k < count ? face[cells(k)]! : EMPTY;
      if (f >= 0 && test(f)) {
        if (from < 0) from = k;
      } else if (from >= 0) {
        if (k - from > 4) put(from, k);
        from = -1;
      }
    }
  };
  for (const { t, ny, n } of slopes.values()) {
    if (n < 40) continue;
    const m = material(tones[t]!, project);
    const p = PATTERN[m.pattern]!;
    const test = (f: number): boolean => tone[f] === t && Math.round(Math.abs(normal[f * 3 + 1]!) * 50) === ny && (p.way !== 'up' || Math.abs(normal[f * 3]!) < 0.25);
    const sin = Math.sqrt(Math.max(0, 1 - (ny / 50) ** 2));
    if (sin < 0.05) continue;
    const real = p.step * (p.way === 'level' ? sin : 1);
    const gap = real * Math.max(1, Math.ceil(closest / real));
    if (p.way === 'loose') {
      const size = Math.max(p.step, 2.6 * s.mm);
      for (let j = 0; j * size < box.maxY - box.minY; j++) for (let i = 0; i * size < box.maxX - box.minX; i++) {
        const cx = box.minX + (i + 0.2 + 0.6 * seed(i, j)) * size;
        const cy = box.minY + (j + 0.2 + 0.6 * seed(j, i + 50)) * size;
        const r = size * (0.16 + 0.12 * seed(i + 9, j));
        const pts = Array.from({ length: 7 }, (_, k) => ({ x: cx + Math.cos((k * Math.PI) / 4 + 6 * seed(i, j + 7)) * r * 1.4, y: cy + Math.sin((k * Math.PI) / 4 + 6 * seed(i, j + 7)) * r }));
        const fits = pts.every((q) => {
          const x = Math.floor((q.x - box.minX) / step);
          const y = Math.floor((q.y - box.minY) / step);
          const f = x < 0 || y < 0 || x >= w || y >= h ? EMPTY : face[y * w + x]!;
          return f >= 0 && test(f);
        });
        if (fits) out.push({ k: 'path', pts, pen });
      }
    } else if (p.way === 'level') {
      for (let y = Math.ceil(box.minY / gap) * gap; y < box.maxY; y += gap) {
        const row = Math.floor((y - box.minY) / step);
        if (row < 0 || row >= h) continue;
        run((k) => row * w + k, w, test, (a, b) => out.push({ k: 'line', a: { x: box.minX + a * step, y }, b: { x: box.minX + b * step, y }, pen }));
      }
    } else {
      for (let x = Math.ceil(box.minX / gap) * gap; x < box.maxX; x += gap) {
        const col = Math.floor((x - box.minX) / step);
        if (col < 0 || col >= w) continue;
        run((k) => k * w + col, h, test, (a, b) => out.push({ k: 'line', a: { x, y: box.minY + a * step }, b: { x, y: box.minY + b * step }, pen }));
      }
    }
  }
  return out;
}

/** Finds every connected patch of cells that pass a test. `visit` gets the cells of one patch and its limits. */
export function patches(v: HiddenView, test: (f: number) => boolean, visit: (cells: number[], x0: number, y0: number, x1: number, y1: number) => void): void {
  const { w, h, face } = v;
  const done = new Uint8Array(w * h);
  for (let start = 0; start < face.length; start++) {
    if (done[start] || face[start]! < 0 || !test(face[start]!)) continue;
    const cells = [start];
    done[start] = 1;
    let [x0, y0, x1, y1] = [w, h, 0, 0];
    for (let k = 0; k < cells.length; k++) {
      const i = cells[k]!;
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j < 0 || j >= face.length || done[j] || face[j]! < 0 || !test(face[j]!)) continue;
        done[j] = 1;
        cells.push(j);
      }
    }
    visit(cells, x0, y0, x1, y1);
  }
}

/** Short slanting strokes that tell glass from a hole. */
export function glassStrokes(v: HiddenView, tones: readonly MaterialRef[], project: Project, s: UprightStyle, pen: Pen): Prim[] {
  const { box, step } = v.frame;
  const glass = tones.map((t) => (material(t, project).transmission ?? 0) > 0.3 || material(t, project).category === 'glass');
  const out: Prim[] = [];
  patches(v, (f) => glass[v.tone[f]!]!, (cells, x0, y0, x1, y1) => {
    const wide = (x1 - x0 + 1) * step;
    const high = (y1 - y0 + 1) * step;
    // Broken shapes behind railings and trees get none.
    if (Math.min(wide, high) < 2.6 * s.mm || cells.length < 0.75 * (x1 - x0 + 1) * (y1 - y0 + 1)) return;
    const l = Math.min(wide, high) * 0.42;
    const cx = box.minX + (x0 + (x1 - x0 + 1) * 0.42) * step;
    const cy = box.minY + (y0 + (y1 - y0 + 1) * 0.6) * step;
    for (const [k, r] of [[-0.55, 0.62], [0, 1], [0.55, 0.62]] as const) {
      const d = k * Math.min(l, 3 * s.mm);
      out.push({ k: 'line', a: { x: cx + d - (l * r) / 2.83, y: cy - d - (l * r) / 2.83 }, b: { x: cx + d + (l * r) / 2.83, y: cy - d + (l * r) / 2.83 }, pen });
    }
  });
  return out;
}

export interface TintOptions {
  /** Colours of the materials; without them only the shadows are painted. */
  colour: boolean;
  /** Shadows of a sun that stands to the upper left behind the viewer, 45° each way. */
  shadows: boolean;
  /** Distance over which things fade towards the paper, m. */
  fade?: number;
}

/** Paints the surfaces in their colours, with light and shadow, as a picture that lies under the lines. */
export function tintPicture(v: HiddenView, solids: readonly Solid[], tones: readonly MaterialRef[], project: Project, o: TintOptions): Picture {
  const { w, h, face, depth, normal, tone, frame } = v;
  const { box, step } = frame;
  let near = Infinity;
  let far = -Infinity;
  for (let i = 0; i < depth.length; i++) if (face[i]! >= 0) {
    if (depth[i]! < near) near = depth[i]!;
    if (depth[i]! > far) far = depth[i]!;
  }
  let sun: HiddenView | null = null;
  if (o.shadows && far > near) {
    // The same house looked at from the sun: what is not seen from there lies in shadow.
    sun = lookAt(solids.filter((s) => !s.outline).map((s) => ({ ...s, culled: false })), {
      ...frame, step: step * 2, slant: [-1, 1], near: Math.max(-1e6, near - 30), far: Infinity, box: { minX: box.minX - far - 0.1, maxX: box.maxX - near + 0.1, minY: box.minY + near - 0.1, maxY: box.maxY + far + 0.1 },
    }, [], false);
  }
  const base = tones.map((t) => {
    const m = material(t, project);
    if (!o.colour) return [40, 48, 58] as const;
    if (m.category === 'glass' || (m.transmission ?? 0) > 0.3) return [150, 176, 190] as const;
    const c = hexToRgb(swatch(m));
    // Drawings are printed on white, so deep colours are lifted a little.
    return [c[0] * 255 * 0.93 + 14, c[1] * 255 * 0.93 + 14, c[2] * 255 * 0.93 + 14] as const;
  });
  const W = Math.ceil(w / 2);
  const H = Math.ceil(h / 2);
  const data = new Uint8Array(W * H * 4);
  const L = 1 / Math.sqrt(3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let [r, g, b, a] = [0, 0, 0, 0];
    for (let q = 0; q < 4; q++) {
      const cx = x * 2 + (q & 1);
      const cy = y * 2 + (q >> 1);
      if (cx >= w || cy >= h) continue;
      const i = cy * w + cx;
      const f = face[i]!;
      if (f === EMPTY || f === CUT) continue;
      const c = base[tone[f]!]!;
      const d = depth[i]!;
      const toward = Math.max(0, (-normal[f * 3]! + normal[f * 3 + 1]! - normal[f * 3 + 2]!) * L);
      let lit = toward > 0.02 ? 1 : 0;
      if (lit && sun) {
        const u = box.minX + (cx + 0.5) * step - d;
        const t = box.minY + (cy + 0.5) * step + d;
        const sx = Math.floor((u - sun.frame.box.minX) / sun.frame.step);
        const sy = Math.floor((t - sun.frame.box.minY) / sun.frame.step);
        if (sx >= 0 && sy >= 0 && sx < sun.w && sy < sun.h && sun.depth[sy * sun.w + sx]! < d - 0.03 - step * 3) lit = 0;
      }
      if (!o.colour) {
        if (!lit) {
          r += c[0];
          g += c[1];
          b += c[2];
          a += 0.3;
        }
        continue;
      }
      const k = lit ? 0.86 + 0.24 * toward : 0.66;
      const away = o.fade ? Math.min(0.55, Math.max(0, d - Math.max(near, 0)) / o.fade) : 0;
      const mix = (z: number, cold: number): number => Math.min(255, z * k * (lit ? 1 : cold)) * (1 - away) + 255 * away;
      r += mix(c[0], 0.97);
      g += mix(c[1], 1);
      b += mix(c[2], 1.05);
      a += 1;
    }
    if (a <= 0) continue;
    const n = o.colour ? a : a / 0.3;
    const p = ((H - 1 - y) * W + x) * 4;
    data[p] = r / n;
    data[p + 1] = g / n;
    data[p + 2] = b / n;
    data[p + 3] = (a / 4) * 255;
  }
  return { k: 'image', w: W, h: H, data, box: { minX: box.minX, minY: box.minY + (h - H * 2) * step, maxX: box.minX + W * 2 * step, maxY: box.minY + H * 2 * step } };
}

export interface Finish {
  number: number;
  ref: MaterialRef;
  name: string;
}

/** Numbered tags on the main surfaces of a view, to be read with a key. Tags sit where their surface has most room. */
export function finishTags(v: HiddenView, tones: readonly MaterialRef[], project: Project, s: UprightStyle, counts: (face: number) => boolean, limit = 8): { prims: Prim[]; finishes: Finish[] } {
  const t = s.text ?? 1;
  const k = Math.max(1, Math.round((0.8 * s.mm) / v.frame.step));
  const { box, step } = v.frame;
  const w = Math.floor(v.w / k);
  const h = Math.floor(v.h / k);
  const at = (x: number, y: number): number => {
    const f = v.face[(y * k + (k >> 1)) * v.w + x * k + (k >> 1)]!;
    return f < 0 || !counts(f) ? -1 : v.tone[f]!;
  };
  // Distance of every cell from the edge of its surface, worked out in two sweeps.
  const map = new Int16Array(w * h);
  const room = new Float32Array(w * h);
  for (let i = 0; i < map.length; i++) map[i] = at(i % w, Math.floor(i / w));
  const sweep = (x: number, y: number, dir: 1 | -1): void => {
    const i = y * w + x;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) {
      room[i] = 0;
      return;
    }
    let best = dir === 1 ? 1e9 : room[i]!;
    for (const [dx, dy, d] of [[-dir, 0, 1], [0, -dir, 1], [-dir, -dir, 1.41], [dir, -dir, 1.41]] as const) {
      const j = (y + dy) * w + x + dx;
      best = Math.min(best, map[j] === map[i] ? room[j]! + d : 0);
    }
    room[i] = best;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sweep(x, y, 1);
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) sweep(x, y, -1);
  const found = new Map<string, { ref: MaterialRef; cells: number; best: number; at: number }>();
  for (let i = 0; i < map.length; i++) {
    if (map[i]! < 0) continue;
    const ref = resolveRef(project, tones[map[i]!]!);
    const e = found.get(ref) ?? { ref, cells: 0, best: 0, at: i };
    e.cells++;
    if (room[i]! > e.best) {
      e.best = room[i]!;
      e.at = i;
    }
    found.set(ref, e);
  }
  const cell = (k * step) / s.mm;
  const big = [...found.values()].filter((e) => e.cells * cell * cell > 25 && e.best * cell > 1.3 && material(e.ref, project).category !== 'glass').sort((a, b) => b.cells - a.cells).slice(0, limit);
  const prims: Prim[] = [];
  const finishes = big.map((e, i): Finish => {
    const p = { x: box.minX + ((e.at % w) + 0.5) * k * step, y: box.minY + (Math.floor(e.at / w) + 0.5) * k * step };
    prims.push({ k: 'arc', c: p, r: 1.9 * s.mm * t, from: 0, to: Math.PI * 2, pen: { layer: 'note', weight: 0.18 }, fill: { color: 'paper' } });
    prims.push({ k: 'text', at: p, text: String(i + 1), size: 1.7 * t, align: 'center', base: 'middle', bold: true, pen: { layer: 'note', weight: 0.18 } });
    return { number: i + 1, ref: e.ref, name: material(e.ref, project).name };
  });
  return { prims, finishes };
}

/** Where a plan point stands on a picture plane. */
export const across = (p: Vec2, origin: Vec2, ahead: Vec2): number => {
  const r = rightOf(ahead);
  return (p.x - origin.x) * r.x + (p.y - origin.y) * r.y;
};
