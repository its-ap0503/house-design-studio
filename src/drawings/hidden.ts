import type { MeshPart } from '@/build/mesh';
import type { Region } from '@/geometry/polygon';
import type { Vec2 } from '@/model/types';

/**
 * Line drawings of 3D geometry seen straight on, as elevations and sections need them.
 *
 * The geometry is first painted into a fine depth picture that remembers which triangle shows in every cell.
 * Then every edge that could matter is walked along, and the stretches are kept where it is in view and where
 * the surfaces on its two sides really differ. The result is made of true lines, not of pixels.
 */

/** One piece of geometry in a view. */
export interface Solid {
  part: MeshPart;
  /** Column-major 4x4 matrix. */
  matrix: readonly number[] | null;
  /** Number of the surface finish. */
  tone: number;
  /** Pieces with the same number belong together. */
  owner: number;
  /** Bend between two faces from which their common edge is drawn, degrees. */
  crease: number;
  /** Draws nothing but the outline of the owner, as for plants. */
  outline?: boolean;
  /** Hides what is behind it but gets no lines of its own. */
  mute?: boolean;
  /** Leaves out faces that look away from the viewer. */
  culled?: boolean;
  /** Heaviest line this piece may get, so that railings and furniture stay light. */
  most?: LineClass;
}

/** Where the viewer stands and what the picture covers. */
export interface ViewFrame {
  /** Plan point at u = 0 on the picture plane. */
  origin: Vec2;
  /** Plan direction the viewer looks in. */
  ahead: Vec2;
  /** Window: u to the right along the picture plane, v is the height above the ground. */
  box: { minX: number; minY: number; maxX: number; maxY: number };
  /** Geometry nearer than this is cut away. */
  near: number;
  /** Geometry further away is left out. */
  far: number;
  /** Size of a cell of the depth picture, m. */
  step: number;
  /** Shifts u and v with the distance, for looking along slanting light. */
  slant?: readonly [u: number, v: number];
}

/** 1 thin detail, 2 a small step in depth, 3 a big one, 4 against the sky. */
export type LineClass = 1 | 2 | 3 | 4;

export interface Stroke {
  cls: LineClass;
  pts: Vec2[];
}

export const EMPTY = -1;
export const CUT = -2;

export interface HiddenView {
  frame: ViewFrame;
  w: number;
  h: number;
  depth: Float32Array;
  /** Triangle in each cell, or EMPTY or CUT. Rows count from the bottom. */
  face: Int32Array;
  /** Plane of each triangle: distance = a u + b v + c. */
  a: Float64Array;
  b: Float64Array;
  c: Float64Array;
  /** Normal of each triangle in view directions, turned towards the viewer. */
  normal: Float32Array;
  tone: Uint16Array;
  owner: Int32Array;
  strokes: Stroke[];
}

export const rightOf = (ahead: Vec2): Vec2 => ({ x: ahead.y, y: -ahead.x });

interface Edges {
  /** Six numbers per edge: both ends. */
  at: Float32Array;
  /** Six numbers per edge: normals of both faces. The second is NaN on open borders. */
  n: Float32Array;
}

const edgeCache = new WeakMap<MeshPart, Edges>();

/** Edges of a mesh that can show up as a line: open borders and every bend. */
function edgesOf(part: MeshPart): Edges {
  const hit = edgeCache.get(part);
  if (hit) return hit;
  const { positions: p, indices } = part;
  const nv = p.length / 3;
  // Vertices at the same place count as one.
  let size = 16;
  while (size < nv * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const weld = new Uint32Array(nv);
  const q = (x: number): number => Math.round(x * 5000);
  for (let i = 0; i < nv; i++) {
    const x = q(p[i * 3]!);
    const y = q(p[i * 3 + 1]!);
    const z = q(p[i * 3 + 2]!);
    let k = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & (size - 1);
    for (;;) {
      const j = table[k]!;
      if (j < 0) {
        table[k] = i;
        weld[i] = i;
        break;
      }
      if (q(p[j * 3]!) === x && q(p[j * 3 + 1]!) === y && q(p[j * 3 + 2]!) === z) {
        weld[i] = j;
        break;
      }
      k = (k + 1) & (size - 1);
    }
  }
  const map = new Map<number, number>();
  const ends: number[] = [];
  const norms: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const v = [weld[indices[t]!]!, weld[indices[t + 1]!]!, weld[indices[t + 2]!]!];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    const [i, j, k] = v as [number, number, number];
    const ax = p[j * 3]! - p[i * 3]!;
    const ay = p[j * 3 + 1]! - p[i * 3 + 1]!;
    const az = p[j * 3 + 2]! - p[i * 3 + 2]!;
    const bx = p[k * 3]! - p[i * 3]!;
    const by = p[k * 3 + 1]! - p[i * 3 + 1]!;
    const bz = p[k * 3 + 2]! - p[i * 3 + 2]!;
    let nx = ay * bz - az * by;
    let ny = az * bx - ax * bz;
    let nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-12) continue;
    nx /= l;
    ny /= l;
    nz /= l;
    for (let e = 0; e < 3; e++) {
      const a = v[e]!;
      const b = v[(e + 1) % 3]!;
      const key = a < b ? a * nv + b : b * nv + a;
      const at = map.get(key);
      if (at === undefined) {
        map.set(key, ends.length / 2);
        ends.push(a, b);
        norms.push(nx, ny, nz, NaN, NaN, NaN);
      } else if (Number.isNaN(norms[at * 6 + 3]!)) {
        norms[at * 6 + 3] = nx;
        norms[at * 6 + 4] = ny;
        norms[at * 6 + 5] = nz;
      } else {
        // Three faces on one edge: keep the pair that differs most.
        const d = norms[at * 6]! * nx + norms[at * 6 + 1]! * ny + norms[at * 6 + 2]! * nz;
        const was = norms[at * 6]! * norms[at * 6 + 3]! + norms[at * 6 + 1]! * norms[at * 6 + 4]! + norms[at * 6 + 2]! * norms[at * 6 + 5]!;
        if (d < was) {
          norms[at * 6 + 3] = nx;
          norms[at * 6 + 4] = ny;
          norms[at * 6 + 5] = nz;
        }
      }
    }
  }
  const at: number[] = [];
  const n: number[] = [];
  for (let e = 0; e < ends.length / 2; e++) {
    const o = e * 6;
    // Flat joints between triangles never show.
    if (!Number.isNaN(norms[o + 3]!) && norms[o]! * norms[o + 3]! + norms[o + 1]! * norms[o + 4]! + norms[o + 2]! * norms[o + 5]! > 0.99995) continue;
    const a = ends[e * 2]! * 3;
    const b = ends[e * 2 + 1]! * 3;
    at.push(p[a]!, p[a + 1]!, p[a + 2]!, p[b]!, p[b + 1]!, p[b + 2]!);
    for (let k = 0; k < 6; k++) n.push(norms[o + k]!);
  }
  const out = { at: Float32Array.from(at), n: Float32Array.from(n) };
  edgeCache.set(part, out);
  return out;
}

/** Rows of the matrix that takes model coordinates to u, v and distance. */
function viewRows(f: ViewFrame, m: readonly number[] | null): number[] {
  const r = rightOf(f.ahead);
  // Model x and z are plan x and minus plan y.
  const u = [r.x, 0, -r.y, -(f.origin.x * r.x + f.origin.y * r.y)];
  const v = [0, 1, 0, 0];
  const d = [f.ahead.x, 0, -f.ahead.y, -(f.origin.x * f.ahead.x + f.origin.y * f.ahead.y)];
  if (f.slant) for (let i = 0; i < 4; i++) {
    u[i]! += f.slant[0] * d[i]!;
    v[i]! += f.slant[1] * d[i]!;
  }
  const out: number[] = [];
  for (const row of [u, v, d]) {
    if (!m) {
      out.push(...row);
      continue;
    }
    for (let c = 0; c < 4; c++) out.push(row[0]! * m[c * 4]! + row[1]! * m[c * 4 + 1]! + row[2]! * m[c * 4 + 2]! + (c === 3 ? row[3]! : 0));
  }
  return out;
}

/** Works out which lines of the geometry can be seen. `cuts` are solid areas in the picture plane that hide everything behind them. Without `lines` only the depth picture is made. */
export function lookAt(solids: readonly Solid[], frame: ViewFrame, cuts: readonly Region[] = [], lines = true): HiddenView {
  const { box, step, near, far } = frame;
  const w = Math.max(1, Math.ceil((box.maxX - box.minX) / step));
  const h = Math.max(1, Math.ceil((box.maxY - box.minY) / step));
  const depth = new Float32Array(w * h).fill(Infinity);
  const face = new Int32Array(w * h).fill(EMPTY);
  let total = 0;
  for (const s of solids) total += s.part.indices.length / 3;
  const pa = new Float64Array(total);
  const pb = new Float64Array(total);
  const pc = new Float64Array(total);
  const normal = new Float32Array(total * 3);
  const tone = new Uint16Array(total);
  const owner = new Int32Array(total);
  let count = 0;

  /** Paints one triangle that lies in front of the picture plane. */
  const paint = (id: number, x0: number, y0: number, x1: number, y1: number, x2: number, y2: number): void => {
    const lo = Math.max(0, Math.ceil(Math.min(y0, y1, y2) - 0.5));
    const hi = Math.min(h - 1, Math.ceil(Math.max(y0, y1, y2) - 0.5) - 1);
    const A = pa[id]! * step;
    const B = pb[id]!;
    const C = pc[id]! + pa[id]! * (box.minX + 0.5 * step);
    for (let y = lo; y <= hi; y++) {
      const yc = y + 0.5;
      let l = Infinity;
      let r = -Infinity;
      if (y0 <= yc !== y1 <= yc) {
        const x = x0 + ((yc - y0) * (x1 - x0)) / (y1 - y0);
        if (x < l) l = x;
        if (x > r) r = x;
      }
      if (y1 <= yc !== y2 <= yc) {
        const x = x1 + ((yc - y1) * (x2 - x1)) / (y2 - y1);
        if (x < l) l = x;
        if (x > r) r = x;
      }
      if (y2 <= yc !== y0 <= yc) {
        const x = x2 + ((yc - y2) * (x0 - x2)) / (y0 - y2);
        if (x < l) l = x;
        if (x > r) r = x;
      }
      const from = Math.max(0, Math.ceil(l - 0.5));
      const to = Math.min(w - 1, Math.ceil(r - 0.5) - 1);
      let d = A * from + B * (box.minY + yc * step) + C;
      for (let i = y * w + from, end = y * w + to; i <= end; i++, d += A) {
        if (d < depth[i]!) {
          depth[i] = d;
          face[i] = id;
        }
      }
    }
  };

  const px = (u: number): number => (u - box.minX) / step;
  const py = (v: number): number => (v - box.minY) / step;
  const seen: { s: Solid; m: number[] }[] = [];

  for (const s of solids) {
    const m = viewRows(frame, s.matrix);
    const p = s.part.positions;
    const nv = p.length / 3;
    const q = new Float32Array(nv * 3);
    let u0 = Infinity;
    let u1 = -Infinity;
    let v0 = Infinity;
    let v1 = -Infinity;
    let d0 = Infinity;
    let d1 = -Infinity;
    for (let i = 0; i < nv; i++) {
      const x = p[i * 3]!;
      const y = p[i * 3 + 1]!;
      const z = p[i * 3 + 2]!;
      const u = m[0]! * x + m[1]! * y + m[2]! * z + m[3]!;
      const v = m[4]! * x + m[5]! * y + m[6]! * z + m[7]!;
      const d = m[8]! * x + m[9]! * y + m[10]! * z + m[11]!;
      q[i * 3] = u;
      q[i * 3 + 1] = v;
      q[i * 3 + 2] = d;
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
      if (d < d0) d0 = d;
      if (d > d1) d1 = d;
    }
    if (u1 < box.minX || u0 > box.maxX || v1 < box.minY || v0 > box.maxY || d1 < near || d0 > far) continue;
    if (!s.mute) seen.push({ s, m });
    const flipped = m[0]! * (m[5]! * m[10]! - m[6]! * m[9]!) - m[1]! * (m[4]! * m[10]! - m[6]! * m[8]!) + m[2]! * (m[4]! * m[9]! - m[5]! * m[8]!) > 0;
    const idx = s.part.indices;
    for (let t = 0; t < idx.length; t += 3) {
      const i = idx[t]! * 3;
      const j = idx[t + 1]! * 3;
      const k = idx[t + 2]! * 3;
      const ux = q[i]!;
      const vy = q[i + 1]!;
      const dz = q[i + 2]!;
      const ax = q[j]! - ux;
      const ay = q[j + 1]! - vy;
      const az = q[j + 2]! - dz;
      const bx = q[k]! - ux;
      const by = q[k + 1]! - vy;
      const bz = q[k + 2]! - dz;
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nd = ax * by - ay * bx;
      const l = Math.hypot(nx, ny, nd);
      if (l < 1e-12) continue;
      nx /= l;
      ny /= l;
      nd /= l;
      if (Math.abs(nd) < 1e-5) continue;
      // Counter-clockwise on screen faces the viewer; mirrored pieces the other way round.
      const front = flipped ? nd < 0 : nd > 0;
      if (s.culled && !front) continue;
      if (Math.min(dz, dz + az, dz + bz) > far || Math.max(dz, dz + az, dz + bz) < near) continue;
      const id = count++;
      pa[id] = -nx / nd;
      pb[id] = -ny / nd;
      pc[id] = dz + (nx * ux + ny * vy) / nd;
      const sign = nd > 0 ? -1 : 1;
      normal[id * 3] = nx * sign;
      normal[id * 3 + 1] = ny * sign;
      normal[id * 3 + 2] = nd * sign;
      tone[id] = s.tone;
      owner[id] = s.owner;
      if (dz >= near && dz + az >= near && dz + bz >= near) {
        paint(id, px(ux), py(vy), px(ux + ax), py(vy + ay), px(ux + bx), py(vy + by));
        continue;
      }
      // Cut the part off that lies in front of the picture plane.
      const poly: number[] = [];
      const pts = [[ux, vy, dz], [ux + ax, vy + ay, dz + az], [ux + bx, vy + by, dz + bz]] as const;
      for (let e = 0; e < 3; e++) {
        const a = pts[e]!;
        const b = pts[(e + 1) % 3]!;
        if (a[2] >= near) poly.push(px(a[0]), py(a[1]));
        if (a[2] >= near !== b[2] >= near) {
          const f = (near - a[2]) / (b[2] - a[2]);
          poly.push(px(a[0] + (b[0] - a[0]) * f), py(a[1] + (b[1] - a[1]) * f));
        }
      }
      for (let e = 4; e < poly.length; e += 2) paint(id, poly[0]!, poly[1]!, poly[e - 2]!, poly[e - 1]!, poly[e]!, poly[e + 1]!);
    }
  }
  for (const r of cuts) fillRegion(r, w, h, px, py, (i) => {
    depth[i] = -1e9;
    face[i] = CUT;
  });

  const view: HiddenView = { frame, w, h, depth, face, a: pa, b: pb, c: pc, normal, tone, owner, strokes: [] };
  if (!lines) return view;
  const raw: Seg[] = [];
  for (const { s, m } of seen) walk(view, s, m, raw);
  view.strokes = chain(tidy(raw, step), step);
  return view;
}

/** Visits every cell whose middle lies in a region. */
export function fillRegion(r: Region, w: number, h: number, px: (u: number) => number, py: (v: number) => number, put: (i: number) => void): void {
  const rings = [r.outer, ...r.holes].map((ring) => ring.map((p) => ({ x: px(p.x), y: py(p.y) })));
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of rings[0]!) {
    lo = Math.min(lo, p.y);
    hi = Math.max(hi, p.y);
  }
  for (let y = Math.max(0, Math.ceil(lo - 0.5)); y <= Math.min(h - 1, Math.ceil(hi - 0.5) - 1); y++) {
    const yc = y + 0.5;
    const xs: number[] = [];
    for (const ring of rings) for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      if (a.y <= yc !== b.y <= yc) xs.push(a.x + ((yc - a.y) * (b.x - a.x)) / (b.y - a.y));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.ceil(xs[k]! - 0.5)); x <= Math.min(w - 1, Math.ceil(xs[k + 1]! - 0.5) - 1); x++) put(y * w + x);
    }
  }
}

/** Ends of a line and its class. */
type Seg = [x0: number, y0: number, x1: number, y1: number, cls: LineClass];

/** Surfaces this close count as one, m. */
const TOUCH = 0.004;

function walk(v: HiddenView, s: Solid, m: number[], out: Seg[]): void {
  const { at, n } = edgesOf(s.part);
  const { frame, w, h, depth, face, a: A, b: B, c: C, normal, tone, owner } = v;
  const { box, step, near, far } = frame;
  const bend = Math.cos((s.crease * Math.PI) / 180);
  const most = s.most ?? 4;
  const cls = new Uint8Array(4096);
  for (let e = 0; e < at.length; e += 6) {
    const s1 = m[8]! * n[e]! + m[9]! * n[e + 1]! + m[10]! * n[e + 2]!;
    const open = Number.isNaN(n[e + 3]!);
    if (!open) {
      const s2 = m[8]! * n[e + 3]! + m[9]! * n[e + 4]! + m[10]! * n[e + 5]!;
      if (s1 > 1e-4 && s2 > 1e-4) continue;
      const turned = s1 > 0 !== s2 > 0;
      if (!turned && n[e]! * n[e + 3]! + n[e + 1]! * n[e + 4]! + n[e + 2]! * n[e + 5]! > bend) continue;
    } else if (s.culled && s1 > 1e-4) continue;
    const x = at[e]!;
    const y = at[e + 1]!;
    const z = at[e + 2]!;
    const X = at[e + 3]!;
    const Y = at[e + 4]!;
    const Z = at[e + 5]!;
    let u0 = m[0]! * x + m[1]! * y + m[2]! * z + m[3]!;
    let v0 = m[4]! * x + m[5]! * y + m[6]! * z + m[7]!;
    let d0 = m[8]! * x + m[9]! * y + m[10]! * z + m[11]!;
    let u1 = m[0]! * X + m[1]! * Y + m[2]! * Z + m[3]!;
    let v1 = m[4]! * X + m[5]! * Y + m[6]! * Z + m[7]!;
    let d1 = m[8]! * X + m[9]! * Y + m[10]! * Z + m[11]!;
    if ((d0 < near && d1 < near) || (d0 > far && d1 > far)) continue;
    if (d0 < near || d1 < near) {
      const f = (near - d0) / (d1 - d0);
      const [uc, vc] = [u0 + (u1 - u0) * f, v0 + (v1 - v0) * f];
      if (d0 < near) [u0, v0, d0] = [uc, vc, near];
      else [u1, v1, d1] = [uc, vc, near];
    }
    const du = u1 - u0;
    const dv = v1 - v0;
    const len = Math.hypot(du, dv);
    if (len < step * 0.05) continue;
    if (Math.max(u0, u1) < box.minX || Math.min(u0, u1) > box.maxX || Math.max(v0, v1) < box.minY || Math.min(v0, v1) > box.maxY) continue;
    const k = Math.min(4096, Math.max(1, Math.ceil(len / step)));
    // One cell to the left and to the right of the line.
    const ox = (-dv / len) * 1.05 * step;
    const oy = (du / len) * 1.05 * step;
    let any = false;
    for (let i = 0; i < k; i++) {
      const f = (i + 0.5) / k;
      const u = u0 + du * f;
      const q = v0 + dv * f;
      const d = d0 + (d1 - d0) * f;
      const cell = (cu: number, cv: number): number => {
        const cx = Math.floor((cu - box.minX) / step);
        const cy = Math.floor((cv - box.minY) / step);
        return cx < 0 || cy < 0 || cx >= w || cy >= h ? -1 : cy * w + cx;
      };
      const l = cell(u + ox, q + oy);
      const r = cell(u - ox, q - oy);
      cls[i] = 0;
      if (l < 0 && r < 0) continue;
      const fl = l < 0 ? EMPTY : face[l]!;
      const fr = r < 0 ? EMPTY : face[r]!;
      // Depth of the surfaces on both sides, carried on to the line itself.
      const dl = fl >= 0 ? A[fl]! * u + B[fl]! * q + C[fl]! : fl === CUT ? -1e9 : Infinity;
      const dr = fr >= 0 ? A[fr]! * u + B[fr]! * q + C[fr]! : fr === CUT ? -1e9 : Infinity;
      const tol = TOUCH + step * 0.02;
      if (dl < d - tol && depth[l]! < d - tol && dr < d - tol && depth[r]! < d - tol) continue;
      if (fl === CUT || fr === CUT) {
        // Next to a cut surface the outline of the cut is the line.
        if ((fl === CUT && fr === CUT) || (fl === CUT ? dr : dl) < d - tol) continue;
      }
      if (fl < 0 || fr < 0) {
        if (fl === EMPTY || fr === EMPTY) cls[i] = fl === EMPTY && fr === EMPTY ? 1 : most;
        else cls[i] = 1;
        any = true;
        continue;
      }
      const gap = Math.abs(dl - dr);
      if (s.outline || (owner[fl] === owner[fr] && owner[fl] === s.owner && s.crease > 25 && gap < 0.02 && !open)) {
        if (owner[fl] === owner[fr] && s.outline) continue;
      }
      const same = gap < tol && tone[fl] === tone[fr] && normal[fl * 3]! * normal[fr * 3]! + normal[fl * 3 + 1]! * normal[fr * 3 + 1]! + normal[fl * 3 + 2]! * normal[fr * 3 + 2]! > bend;
      // On one even surface the line only counts when the edge stands clear of it, as thin bars do.
      if (same && Math.abs(dl - d) < tol * 2) continue;
      cls[i] = Math.min(most, gap > 0.9 ? 3 : gap > 0.06 ? 2 : 1);
      any = true;
    }
    if (!any) continue;
    // Close gaps of one or two cells and drop crumbs.
    for (let i = 1; i + 1 < k; i++) {
      if (cls[i]) continue;
      if (cls[i - 1] && cls[i + 1]) cls[i] = cls[i - 1]!;
      else if (cls[i - 1] && i + 2 < k && cls[i + 2]) cls[i] = cls[i - 1]!;
    }
    for (let i = 0; i < k; ) {
      const c = cls[i]!;
      let j = i + 1;
      while (j < k && cls[j] === c) j++;
      if (c && j - i < 3 && k > 6) {
        const next = cls[j] && j < k ? cls[j]! : 0;
        const prev = i > 0 ? cls[i - 1]! : 0;
        cls.fill(prev || next, i, j);
      }
      i = j;
    }
    for (let i = 0; i < k; ) {
      const c = cls[i]!;
      let j = i + 1;
      while (j < k && cls[j] === c) j++;
      if (c) out.push([u0 + (du * i) / k, v0 + (dv * i) / k, u0 + (du * j) / k, v0 + (dv * j) / k, c as LineClass]);
      i = j;
    }
  }
}

/** Removes lines that lie on top of each other; the heavier one stays. */
function tidy(raw: Seg[], step: number): Seg[] {
  const order = raw.map((s) => ({ s, l: Math.hypot(s[2] - s[0], s[3] - s[1]) })).sort((p, q) => q.s[4] - p.s[4] || q.l - p.l);
  const buckets = new Map<string, [number, number][]>();
  const out: Seg[] = [];
  const wide = step * 0.9;
  for (const { s, l } of order) {
    if (l < step * 3) {
      // Bits of curves: only an exact twin is dropped.
      const f = (x: number): number => Math.round(x / (step * 0.4));
      const [p, q] = [`${f(s[0])},${f(s[1])}`, `${f(s[2])},${f(s[3])}`];
      const key = p < q ? `${p};${q}` : `${q};${p}`;
      if (buckets.has(key)) continue;
      buckets.set(key, []);
      out.push(s);
      continue;
    }
    let dx = (s[2] - s[0]) / l;
    let dy = (s[3] - s[1]) / l;
    if (dy < -1e-6 || (Math.abs(dy) <= 1e-6 && dx < 0)) {
      dx = -dx;
      dy = -dy;
    }
    const angle = Math.round(Math.atan2(dy, dx) * 90);
    const mx = (s[0] + s[2]) / 2;
    const my = (s[1] + s[3]) / 2;
    const off = (-dy * mx + dx * my) / wide;
    const t0 = Math.min(s[0] * dx + s[1] * dy, s[2] * dx + s[3] * dy);
    const t1 = Math.max(s[0] * dx + s[1] * dy, s[2] * dx + s[3] * dy);
    let free: [number, number][] = [[t0, t1]];
    const o = Math.round(off);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const [p, q] of buckets.get(`${angle + a}|${o + b}`) ?? []) {
        if (!free.length) break;
        free = free.flatMap(([x, y]): [number, number][] => (q <= x || p >= y ? [[x, y]] : [[x, Math.min(y, p)], [Math.max(x, q), y]])).filter(([x, y]) => y - x > step * 1.5);
      }
    }
    if (!free.length) continue;
    const key = `${angle}|${o}`;
    const list = buckets.get(key) ?? [];
    const c = -dy * mx + dx * my;
    for (const [x, y] of free) {
      list.push([x, y]);
      out.push([dx * x - dy * c, dy * x + dx * c, dx * y - dy * c, dy * y + dx * c, s[4]]);
    }
    buckets.set(key, list);
  }
  return out;
}

/** Joins lines that meet end to end into longer strokes. */
function chain(segs: Seg[], step: number): Stroke[] {
  const cell = step * 0.8;
  const nodes = new Map<string, { seg: number; end: 0 | 1 }[]>();
  const key = (x: number, y: number, c: number): string => `${Math.round(x / cell)},${Math.round(y / cell)},${c}`;
  segs.forEach((s, i) => {
    for (const end of [0, 1] as const) {
      const k = key(s[end * 2]!, s[end * 2 + 1]!, s[4]);
      const list = nodes.get(k);
      if (list) list.push({ seg: i, end });
      else nodes.set(k, [{ seg: i, end }]);
    }
  });
  const used = new Uint8Array(segs.length);
  const out: Stroke[] = [];
  const follow = (from: number, end: 0 | 1): Vec2[] => {
    const pts: Vec2[] = [];
    let i = from;
    let e = end;
    for (;;) {
      const s = segs[i]!;
      const list = nodes.get(key(s[e * 2]!, s[e * 2 + 1]!, s[4]))!;
      if (list.length !== 2) break;
      const next = list.find((q) => q.seg !== i);
      if (!next || used[next.seg]) break;
      used[next.seg] = 1;
      const t = segs[next.seg]!;
      e = next.end === 0 ? 1 : 0;
      i = next.seg;
      pts.push({ x: t[e * 2]!, y: t[e * 2 + 1]! });
    }
    return pts;
  };
  segs.forEach((s, i) => {
    if (used[i]) return;
    used[i] = 1;
    const fore = follow(i, 1);
    const back = follow(i, 0);
    const pts = [...back.reverse(), { x: s[0], y: s[1] }, { x: s[2], y: s[3] }, ...fore];
    out.push({ cls: s[4], pts: straighten(pts, step * 0.25) });
  });
  return out;
}

/** Drops points that lie on the line between their neighbours. */
function straighten(pts: Vec2[], tol: number): Vec2[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [i, j] = stack.pop()!;
    const a = pts[i]!;
    const b = pts[j]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    let far = tol;
    let at = -1;
    for (let k = i + 1; k < j; k++) {
      const p = pts[k]!;
      const d = l < 1e-9 ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / l;
      if (d > far) {
        far = d;
        at = k;
      }
    }
    if (at < 0) continue;
    keep[at] = 1;
    stack.push([i, at], [at, j]);
  }
  return pts.filter((_, i) => keep[i]);
}
