import earcut from 'earcut';
import type { Vec2, Vec3 } from '@/model/types';

/** Triangles that share one material slot. */
export interface MeshPart {
  slot: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

interface Buffer {
  p: number[];
  n: number[];
  t: number[];
  i: number[];
}

/** Row-major 3x4 affine matrix. */
type Affine = [number, number, number, number, number, number, number, number, number, number, number, number];

const IDENTITY: Affine = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

const compose = (a: Affine, b: Affine): Affine => [
  a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
  a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
  a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
  a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],
  a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
  a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
  a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
  a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],
  a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
  a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
  a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
  a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11],
];

export const vsub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const vadd = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const vmul = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
export const vdot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const vcross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const vnorm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l < 1e-12 ? [0, 1, 0] : [a[0] / l, a[1] / l, a[2] / l];
};
export const vlen = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

export interface BoxOptions {
  /** Edge rounding radius, m. */
  r?: number;
  /** Rounding steps per 90 degrees half edge. */
  seg?: number;
  /** Faces to leave out: any of `x X y Y z Z` (lower case is the negative side). */
  skip?: string;
  /** Keep the texture upright instead of following the longest side. */
  upright?: boolean;
}

/**
 * Collects triangles by material slot. Furniture is built in a local frame: x to the right,
 * y up, z towards the front, origin at the middle of the footprint on the floor.
 */
export class MeshBuilder {
  private buffers = new Map<string, Buffer>();
  private current!: Buffer;
  private slotName = '';
  private m: Affine = IDENTITY;
  private stack: Affine[] = [];
  private flip = false;
  private jitter = 0;

  constructor(slot = 'main') {
    this.slot(slot);
  }

  slot(name: string): this {
    if (name === this.slotName && this.current) return this;
    this.slotName = name;
    let b = this.buffers.get(name);
    if (!b) this.buffers.set(name, (b = { p: [], n: [], t: [], i: [] }));
    this.current = b;
    return this;
  }

  push(): this {
    this.stack.push(this.m);
    return this;
  }

  pop(): this {
    this.m = this.stack.pop() ?? IDENTITY;
    this.flip = this.det() < 0;
    return this;
  }

  /** Runs `fn` with its own copy of the transform. */
  group(fn: (b: this) => void): this {
    this.push();
    fn(this);
    return this.pop();
  }

  private det(): number {
    const m = this.m;
    return m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);
  }

  move(x: number, y: number, z: number): this {
    this.m = compose(this.m, [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z]);
    return this;
  }

  scale(x: number, y = x, z = x): this {
    this.m = compose(this.m, [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0]);
    this.flip = this.det() < 0;
    return this;
  }

  rotX(deg: number): this {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    this.m = compose(this.m, [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]);
    return this;
  }

  rotY(deg: number): this {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    this.m = compose(this.m, [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]);
    return this;
  }

  rotZ(deg: number): this {
    const c = Math.cos((deg * Math.PI) / 180);
    const s = Math.sin((deg * Math.PI) / 180);
    this.m = compose(this.m, [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]);
    return this;
  }

  /** Adds one vertex in local space and returns its index. */
  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number {
    const m = this.m;
    const b = this.current;
    b.p.push(
      m[0] * x + m[1] * y + m[2] * z + m[3],
      m[4] * x + m[5] * y + m[6] * z + m[7],
      m[8] * x + m[9] * y + m[10] * z + m[11],
    );
    // Normals go through the cofactor matrix so that uneven scaling stays correct.
    const cx = (m[5] * m[10] - m[6] * m[9]) * nx + (m[6] * m[8] - m[4] * m[10]) * ny + (m[4] * m[9] - m[5] * m[8]) * nz;
    const cy = (m[2] * m[9] - m[1] * m[10]) * nx + (m[0] * m[10] - m[2] * m[8]) * ny + (m[1] * m[8] - m[0] * m[9]) * nz;
    const cz = (m[1] * m[6] - m[2] * m[5]) * nx + (m[2] * m[4] - m[0] * m[6]) * ny + (m[0] * m[5] - m[1] * m[4]) * nz;
    const l = Math.hypot(cx, cy, cz) || 1;
    const k = (this.flip ? -1 : 1) / l;
    b.n.push(cx * k, cy * k, cz * k);
    b.t.push(u, v);
    return b.p.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number): this {
    if (this.flip) this.current.i.push(a, c, b);
    else this.current.i.push(a, b, c);
    return this;
  }

  /** Flat four-sided face, corners counter-clockwise seen from the front. */
  quad(a: Vec3, b: Vec3, c: Vec3, d: Vec3, uv?: [Vec2, Vec2, Vec2, Vec2]): this {
    const n = vnorm(vcross(vsub(b, a), vsub(d, a)));
    const w = vlen(vsub(b, a));
    const h = vlen(vsub(d, a));
    const t = uv ?? [
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
    ];
    const i = this.vertex(...a, ...n, t[0].x, t[0].y);
    this.vertex(...b, ...n, t[1].x, t[1].y);
    this.vertex(...c, ...n, t[2].x, t[2].y);
    this.vertex(...d, ...n, t[3].x, t[3].y);
    return this.triangle(i, i + 1, i + 2).triangle(i, i + 2, i + 3);
  }

  /**
   * Flat polygon with holes. `at` maps a 2D point to space, `uv` maps it to the texture in metres.
   * Rings are triangulated so that the face looks along `normal`.
   */
  face(outer: readonly Vec2[], holes: readonly (readonly Vec2[])[], at: (p: Vec2) => Vec3, normal: Vec3, uv: (p: Vec2) => Vec2 = (p) => p): this {
    if (outer.length < 3) return this;
    const flat: number[] = [];
    const pts: Vec2[] = [];
    const starts: number[] = [];
    for (const p of outer) {
      flat.push(p.x, p.y);
      pts.push(p);
    }
    for (const h of holes) {
      if (h.length < 3) continue;
      starts.push(pts.length);
      for (const p of h) {
        flat.push(p.x, p.y);
        pts.push(p);
      }
    }
    const tri = earcut(flat, starts.length ? starts : undefined);
    if (!tri.length) return this;
    const world = pts.map(at);
    const base = this.current.p.length / 3;
    pts.forEach((p, k) => {
      const t = uv(p);
      this.vertex(...world[k]!, ...normal, t.x, t.y);
    });
    // Work out once which way round the triangles come out.
    let area = 0;
    for (let k = 0; k < tri.length; k += 3) {
      const a = world[tri[k]!]!;
      const n = vcross(vsub(world[tri[k + 1]!]!, a), vsub(world[tri[k + 2]!]!, a));
      area += vdot(n, normal);
    }
    for (let k = 0; k < tri.length; k += 3) {
      if (area >= 0) this.triangle(base + tri[k]!, base + tri[k + 1]!, base + tri[k + 2]!);
      else this.triangle(base + tri[k]!, base + tri[k + 2]!, base + tri[k + 1]!);
    }
    return this;
  }

  private nextJitter(): Vec2 {
    this.jitter = (this.jitter + 0.61803398875) % 1;
    return { x: this.jitter * 3.7, y: ((this.jitter * 7.31) % 1) * 2.9 };
  }

  /** Box centred on x and z with its base at y. Edges can be rounded. */
  box(cx: number, y: number, cz: number, w: number, h: number, d: number, opts: BoxOptions = {}): this {
    if (w <= 0 || h <= 0 || d <= 0) return this;
    const hx = w / 2;
    const hy = h / 2;
    const hz = d / 2;
    const r = Math.min(opts.r ?? 0, hx * 0.98, hy * 0.98, hz * 0.98);
    const seg = r > 0 ? (opts.seg ?? 1) : 0;
    const skip = opts.skip ?? '';
    const cy = y + hy;
    const jit = opts.upright ? { x: 0, y: 0 } : this.nextJitter();
    const faces: [string, Vec3, Vec3, Vec3, number, number, number][] = [
      ['X', [1, 0, 0], [0, 0, -1], [0, 1, 0], hz, hy, hx],
      ['x', [-1, 0, 0], [0, 0, 1], [0, 1, 0], hz, hy, hx],
      ['Y', [0, 1, 0], [1, 0, 0], [0, 0, -1], hx, hz, hy],
      ['y', [0, -1, 0], [1, 0, 0], [0, 0, 1], hx, hz, hy],
      ['Z', [0, 0, 1], [1, 0, 0], [0, 1, 0], hx, hy, hz],
      ['z', [0, 0, -1], [-1, 0, 0], [0, 1, 0], hx, hy, hz],
    ];
    for (const [name, n, uAxis, vAxis, hu, hv, hn] of faces) {
      if (skip.includes(name)) continue;
      const turn = !opts.upright && hv > hu;
      const put = (pu: number, pv: number, pn: number, dir: Vec3) => {
        const x = cx + n[0] * pn + uAxis[0] * pu + vAxis[0] * pv;
        const yy = cy + n[1] * pn + uAxis[1] * pu + vAxis[1] * pv;
        const z = cz + n[2] * pn + uAxis[2] * pu + vAxis[2] * pv;
        const a = turn ? pv : pu;
        const b = turn ? -pu : pv;
        const uu = opts.upright ? (Math.abs(n[0]) > 0.5 ? -z * n[0] : n[1] !== 0 ? x : x * n[2]) : a + jit.x;
        const vv = opts.upright ? (n[1] !== 0 ? -z : yy) : b + jit.y;
        return this.vertex(x, yy, z, ...dir, uu, vv);
      };
      if (!seg) {
        const i = put(-hu, -hv, hn, n);
        put(hu, -hv, hn, n);
        put(hu, hv, hn, n);
        put(-hu, hv, hn, n);
        this.triangle(i, i + 1, i + 2).triangle(i, i + 2, i + 3);
        continue;
      }
      // Each face takes half of every rounded edge around it.
      const steps: { base: number; tan: number }[] = [];
      for (let k = 0; k <= seg; k++) steps.push({ base: -1, tan: -Math.tan((Math.PI / 4) * (1 - k / seg)) });
      for (let k = 0; k <= seg; k++) steps.push({ base: 1, tan: Math.tan((Math.PI / 4) * (k / seg)) });
      const count = steps.length;
      const start = this.current.p.length / 3;
      for (const sv of steps) {
        for (const su of steps) {
          const l = Math.hypot(su.tan, sv.tan, 1);
          const du = su.tan / l;
          const dv = sv.tan / l;
          const dn = 1 / l;
          put(su.base * (hu - r) + du * r, sv.base * (hv - r) + dv * r, hn - r + dn * r, [
            n[0] * dn + uAxis[0] * du + vAxis[0] * dv,
            n[1] * dn + uAxis[1] * du + vAxis[1] * dv,
            n[2] * dn + uAxis[2] * du + vAxis[2] * dv,
          ]);
        }
      }
      for (let j = 0; j < count - 1; j++) {
        for (let i = 0; i < count - 1; i++) {
          const a = start + j * count + i;
          this.triangle(a, a + 1, a + count + 1).triangle(a, a + count + 1, a + count);
        }
      }
    }
    return this;
  }

  /**
   * Parametric surface. `fn` returns the point for u and v from 0 to 1.
   * The front side is where u to the right and v up looks at you.
   */
  surface(nu: number, nv: number, fn: (u: number, v: number) => Vec3, uv: (u: number, v: number) => Vec2, opts: { wrapU?: boolean; normal?: (u: number, v: number) => Vec3; back?: boolean } = {}): this {
    const start = this.current.p.length / 3;
    const e = 1e-3;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const u = i / nu;
        const v = j / nv;
        const p = fn(u, v);
        let n: Vec3;
        if (opts.normal) n = opts.normal(u, v);
        else {
          const u0 = opts.wrapU ? u - e : Math.max(0, u - e);
          const u1 = opts.wrapU ? u + e : Math.min(1, u + e);
          const du = vsub(fn(u1, v), fn(u0, v));
          const dv = vsub(fn(u, Math.min(1, v + e)), fn(u, Math.max(0, v - e)));
          n = vcross(du, dv);
          if (vlen(n) < 1e-14) {
            // At a pole: look slightly inside.
            const vv = v < 0.5 ? v + 0.01 : v - 0.01;
            n = vcross(vsub(fn(u1, vv), fn(u0, vv)), vsub(fn(u, Math.min(1, vv + e)), fn(u, Math.max(0, vv - e))));
          }
          n = vnorm(n);
        }
        if (opts.back) n = vmul(n, -1);
        const t = uv(u, v);
        this.vertex(...p, ...n, t.x, t.y);
      }
    }
    const w = nu + 1;
    for (let j = 0; j < nv; j++) {
      for (let i = 0; i < nu; i++) {
        const a = start + j * w + i;
        if (opts.back) this.triangle(a, a + w + 1, a + 1).triangle(a, a + w, a + w + 1);
        else this.triangle(a, a + 1, a + w + 1).triangle(a, a + w + 1, a + w);
      }
    }
    return this;
  }

  /** Upright cylinder or cone with its base at y. */
  cylinder(cx: number, y: number, cz: number, r0: number, h: number, opts: { r1?: number; seg?: number; caps?: boolean; bevel?: number } = {}): this {
    const r1 = opts.r1 ?? r0;
    const seg = opts.seg ?? segments(Math.max(r0, r1));
    const b = Math.min(opts.bevel ?? 0, h / 2, r0, Math.max(r1, 1e-6));
    const profile: [number, number][] = [];
    if (opts.caps !== false) profile.push([0, 0]);
    if (b > 0) profile.push([r0 - b, 0], [r0, b], [r1, h - b], [r1 - b, h]);
    else profile.push([r0, 0], [r1, h]);
    if (opts.caps !== false) profile.push([0, h]);
    return this.lathe(cx, y, cz, profile, { seg });
  }

  /** Turned shape: profile points are [radius, height] from bottom to top. Sharp corners stay sharp. */
  lathe(cx: number, y: number, cz: number, profile: readonly (readonly [number, number])[], opts: { seg?: number; crease?: number; from?: number; to?: number } = {}): this {
    const maxR = Math.max(...profile.map((p) => p[0]));
    const seg = opts.seg ?? segments(maxR);
    const crease = Math.cos(((opts.crease ?? 38) * Math.PI) / 180);
    const from = ((opts.from ?? 0) * Math.PI) / 180;
    const sweep = (((opts.to ?? 360) - (opts.from ?? 0)) * Math.PI) / 180;
    const pts = profile.filter((p, i) => i === 0 || Math.hypot(p[0] - profile[i - 1]![0], p[1] - profile[i - 1]![1]) > 1e-6);
    const segN = pts.slice(0, -1).map((p, i) => {
      const q = pts[i + 1]!;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return [(q[1] - p[1]) / l, -(q[0] - p[0]) / l] as const;
    });
    let along = 0;
    for (let k = 0; k < segN.length; k++) {
      const p = pts[k]!;
      const q = pts[k + 1]!;
      const n = segN[k]!;
      const before = segN[k - 1];
      const after = segN[k + 1];
      const blend = (o: readonly [number, number] | undefined): readonly [number, number] => {
        if (!o || o[0] * n[0] + o[1] * n[1] < crease) return n;
        const l = Math.hypot(o[0] + n[0], o[1] + n[1]) || 1;
        return [(o[0] + n[0]) / l, (o[1] + n[1]) / l];
      };
      const n0 = blend(before);
      const n1 = blend(after);
      const step = Math.hypot(q[0] - p[0], q[1] - p[1]);
      const flatFace = Math.abs(n[1]) > 0.95;
      const start = this.current.p.length / 3;
      for (let i = 0; i <= seg; i++) {
        const a = from + (sweep * i) / seg;
        const c = Math.cos(a);
        const s = -Math.sin(a);
        const arc = a * Math.max(maxR * 0.5, (p[0] + q[0]) / 2);
        const uv0 = flatFace ? [c * p[0], -s * p[0]] : [arc, along];
        const uv1 = flatFace ? [c * q[0], -s * q[0]] : [arc, along + step];
        this.vertex(cx + c * p[0], y + p[1], cz + s * p[0], c * n0[0], n0[1], s * n0[0], uv0[0]!, uv0[1]!);
        this.vertex(cx + c * q[0], y + q[1], cz + s * q[0], c * n1[0], n1[1], s * n1[0], uv1[0]!, uv1[1]!);
      }
      for (let i = 0; i < seg; i++) {
        const a = start + i * 2;
        if (p[0] > 1e-7) this.triangle(a, a + 2, a + 1);
        if (q[0] > 1e-7) this.triangle(a + 1, a + 2, a + 3);
      }
      along += step;
    }
    return this;
  }

  /** Round bar along a path, mitred smoothly at the bends. */
  tube(path: readonly Vec3[], radius: number | ((t: number) => number), opts: { seg?: number; closed?: boolean; caps?: boolean; flatten?: number } = {}): this {
    const pts = path.filter((p, i) => i === 0 || vlen(vsub(p, path[i - 1]!)) > 1e-6);
    const count = pts.length;
    if (count < 2) return this;
    const rAt = typeof radius === 'number' ? () => radius : radius;
    const seg = opts.seg ?? Math.max(6, Math.min(20, segments(rAt(0.5))));
    const closed = opts.closed ?? false;
    const tangents = pts.map((p, i) => {
      const a = closed ? pts[(i + count - 1) % count]! : pts[Math.max(0, i - 1)]!;
      const b = closed ? pts[(i + 1) % count]! : pts[Math.min(count - 1, i + 1)]!;
      const t0 = vlen(vsub(p, a)) > 1e-9 ? vnorm(vsub(p, a)) : null;
      const t1 = vlen(vsub(b, p)) > 1e-9 ? vnorm(vsub(b, p)) : null;
      return vnorm(t0 && t1 ? vadd(t0, t1) : (t0 ?? t1)!);
    });
    let side: Vec3 = Math.abs(tangents[0]![1]) < 0.9 ? vnorm(vcross([0, 1, 0], tangents[0]!)) : [1, 0, 0];
    const rings = closed ? count + 1 : count;
    const start = this.current.p.length / 3;
    let along = 0;
    for (let k = 0; k < rings; k++) {
      const i = k % count;
      const t = tangents[i]!;
      // Carry the frame along without twisting it.
      side = vsub(side, vmul(t, vdot(side, t)));
      side = vnorm(vlen(side) < 1e-6 ? vcross(t, [0.3, 0.8, 0.5]) : side);
      const up = vcross(t, side);
      if (k > 0) along += vlen(vsub(pts[i]!, pts[(k - 1) % count]!));
      const r = rAt(rings > 1 ? k / (rings - 1) : 0);
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a) * (opts.flatten ?? 1);
        const d: Vec3 = [side[0] * c + up[0] * s, side[1] * c + up[1] * s, side[2] * c + up[2] * s];
        const p = pts[i]!;
        this.vertex(p[0] + d[0] * r, p[1] + d[1] * r, p[2] + d[2] * r, ...vnorm(d), along, (j / seg) * 2 * Math.PI * r);
      }
    }
    const w = seg + 1;
    for (let k = 0; k < rings - 1; k++) {
      for (let j = 0; j < seg; j++) {
        const a = start + k * w + j;
        this.triangle(a, a + 1, a + w + 1).triangle(a, a + w + 1, a + w);
      }
    }
    if (!closed && opts.caps !== false) {
      for (const end of [0, rings - 1]) {
        const n = end === 0 ? vmul(tangents[0]!, -1) : tangents[count - 1]!;
        const p = pts[end]!;
        const c = this.vertex(...p, ...n, 0, 0);
        const ring: number[] = [];
        for (let j = 0; j <= seg; j++) {
          const src = (start + end * w + j) * 3;
          // Vertices are already in world space, so copy them straight across.
          const buf = this.current;
          buf.p.push(buf.p[src]!, buf.p[src + 1]!, buf.p[src + 2]!);
          buf.n.push(buf.n[c * 3]!, buf.n[c * 3 + 1]!, buf.n[c * 3 + 2]!);
          buf.t.push(0, 0);
          ring.push(buf.p.length / 3 - 1);
        }
        for (let j = 0; j < seg; j++) {
          if (end === 0) this.triangle(c, ring[j + 1]!, ring[j]!);
          else this.triangle(c, ring[j]!, ring[j + 1]!);
        }
      }
    }
    return this;
  }

  /** Straight round bar between two points. */
  rod(a: Vec3, b: Vec3, r: number, seg?: number): this {
    return this.tube([a, b], r, { seg });
  }

  /** Straight square bar between two points. */
  bar(a: Vec3, b: Vec3, w: number, h = w): this {
    const d = vsub(b, a);
    const l = vlen(d);
    if (l < 1e-6) return this;
    const t = vnorm(d);
    const side = Math.abs(t[1]) > 0.999 ? ([1, 0, 0] as Vec3) : vnorm(vcross([0, 1, 0], t));
    const up = vcross(t, side);
    const at = (p: Vec3, s: number, u: number): Vec3 => [
      p[0] + side[0] * s * (w / 2) + up[0] * u * (h / 2),
      p[1] + side[1] * s * (w / 2) + up[1] * u * (h / 2),
      p[2] + side[2] * s * (w / 2) + up[2] * u * (h / 2),
    ];
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
    for (let i = 0; i < 4; i++) {
      const p = c[i]!;
      const q = c[(i + 1) % 4]!;
      const wide = i % 2 === 0 ? w : h;
      this.quad(at(a, p[0], p[1]), at(a, q[0], q[1]), at(b, q[0], q[1]), at(b, p[0], p[1]), [
        { x: 0, y: 0 }, { x: 0, y: wide }, { x: l, y: wide }, { x: l, y: 0 },
      ]);
    }
    this.quad(at(a, -1, 1), at(a, 1, 1), at(a, 1, -1), at(a, -1, -1));
    this.quad(at(b, -1, -1), at(b, 1, -1), at(b, 1, 1), at(b, -1, 1));
    return this;
  }

  /** Ball or egg shape centred on the point. */
  ellipsoid(cx: number, cy: number, cz: number, rx: number, ry = rx, rz = rx, seg = 20): this {
    const rows = Math.max(6, Math.round(seg * 0.6));
    return this.surface(
      seg,
      rows,
      (u, v) => {
        const a = u * Math.PI * 2;
        const b = (v - 0.5) * Math.PI;
        return [cx + Math.cos(a) * Math.cos(b) * rx, cy + Math.sin(b) * ry, cz - Math.sin(a) * Math.cos(b) * rz];
      },
      (u, v) => ({ x: u * Math.PI * 2 * rx, y: v * Math.PI * ry }),
      {
        wrapU: true,
        normal: (u, v) => {
          const a = u * Math.PI * 2;
          const b = (v - 0.5) * Math.PI;
          return vnorm([(Math.cos(a) * Math.cos(b)) / rx, Math.sin(b) / ry, (-Math.sin(a) * Math.cos(b)) / rz]);
        },
      },
    );
  }

  /**
   * Upholstered block: flat sides, plump faces and soft edges.
   * `puff` is how far the big faces swell, `soft` how round the outline gets.
   */
  cushion(cx: number, y: number, cz: number, w: number, h: number, d: number, opts: { puff?: number; r?: number; axis?: 'y' | 'z' | 'x'; seg?: number } = {}): this {
    const axis = opts.axis ?? 'y';
    const [a, b, t] = axis === 'y' ? [w, d, h] : axis === 'z' ? [w, h, d] : [d, h, w];
    const puff = opts.puff ?? Math.min(0.35 * t, 0.045);
    const r = Math.min(opts.r ?? t * 0.42, a / 2.05, b / 2.05, t / 2.05);
    const cy = y + h / 2;
    const n = opts.seg ?? 10;
    const j = this.nextJitter();
    const place = (pa: number, pb: number, pt: number): Vec3 =>
      axis === 'y' ? [cx + pa, cy + pt, cz - pb] : axis === 'z' ? [cx + pa, cy + pb, cz + pt] : [cx + pt, cy + pb, cz - pa];
    // Walk each face from one edge to the other, rolling over the rounded border.
    const line = (half: number) => {
      const out: { base: number; k: number }[] = [];
      const steps = 3;
      for (let i = 0; i <= steps; i++) out.push({ base: -(half - r), k: -Math.tan((Math.PI / 4) * (1 - i / steps)) });
      for (let i = 1; i < n; i++) out.push({ base: -(half - r) + (2 * (half - r) * i) / n, k: 0 });
      for (let i = 0; i <= steps; i++) out.push({ base: half - r, k: Math.tan((Math.PI / 4) * (i / steps)) });
      return out;
    };
    const la = line(a / 2);
    const lb = line(b / 2);
    for (const s of [1, -1]) {
      const start = this.current.p.length / 3;
      const grid: Vec3[] = [];
      for (const pb of lb) {
        for (const pa of la) {
          const l = Math.hypot(pa.k, pb.k, 1);
          const ea = clamp01(1 - (pa.base / (a / 2 - r * 0.6)) ** 2);
          const eb = clamp01(1 - (pb.base / (b / 2 - r * 0.6)) ** 2);
          const swell = puff * Math.sqrt(ea * eb);
          grid.push([pa.base + (pa.k / l) * r, pb.base + (pb.k / l) * r, t / 2 - r + r / l + swell]);
        }
      }
      const wid = la.length;
      grid.forEach((g, i) => {
        const cA = i % wid;
        const cB = Math.floor(i / wid);
        const l = grid[cB * wid + Math.max(0, cA - 1)]!;
        const rr = grid[cB * wid + Math.min(wid - 1, cA + 1)]!;
        const dn = grid[Math.max(0, cB - 1) * wid + cA]!;
        const up = grid[Math.min(lb.length - 1, cB + 1) * wid + cA]!;
        let nn = vnorm(vcross(vsub(rr, l), vsub(up, dn)));
        if (cA === 0 || cB === 0 || cA === wid - 1 || cB === lb.length - 1) {
          const pa = la[cA]!;
          const pb = lb[cB]!;
          nn = vnorm([pa.k, pb.k, 1]);
        }
        const p = place(g[0], g[1], g[2] * s);
        const o = place(0, 0, 0);
        const q = vsub(place(nn[0], nn[1], nn[2] * s), o);
        this.vertex(...p, ...q, g[0] + j.x, g[1] + j.y);
      });
      for (let cB = 0; cB < lb.length - 1; cB++) {
        for (let cA = 0; cA < wid - 1; cA++) {
          const i = start + cB * wid + cA;
          if (s > 0) this.triangle(i, i + 1, i + wid + 1).triangle(i, i + wid + 1, i + wid);
          else this.triangle(i, i + wid + 1, i + 1).triangle(i, i + wid, i + wid + 1);
        }
      }
    }
    // Side band.
    const outline: { a: number; b: number; na: number; nb: number }[] = [];
    const cornerSteps = 5;
    const corners = [
      [a / 2 - r, -(b / 2 - r), -90],
      [a / 2 - r, b / 2 - r, 0],
      [-(a / 2 - r), b / 2 - r, 90],
      [-(a / 2 - r), -(b / 2 - r), 180],
    ] as const;
    for (const [ca, cb, from] of corners) {
      for (let i = 0; i <= cornerSteps; i++) {
        const ang = ((from + (90 * i) / cornerSteps) * Math.PI) / 180;
        outline.push({ a: ca + Math.cos(ang) * r, b: cb + Math.sin(ang) * r, na: Math.cos(ang), nb: Math.sin(ang) });
      }
    }
    const rows = 4;
    const bandHalf = Math.PI / 4;
    const start = this.current.p.length / 3;
    let along = 0;
    for (let i = 0; i <= outline.length; i++) {
      const o = outline[i % outline.length]!;
      if (i > 0) {
        const q = outline[i - 1]!;
        along += Math.hypot(o.a - q.a, o.b - q.b);
      }
      for (let k = 0; k <= rows; k++) {
        const ang = -bandHalf + (2 * bandHalf * k) / rows;
        const out = Math.cos(ang);
        const upK = Math.sin(ang);
        const pt = (t / 2 - r) * (k / rows) * 2 - (t / 2 - r) + upK * r;
        const inset = r * (1 - out);
        const p = place(o.a - o.na * inset, o.b - o.nb * inset, pt);
        const q = vsub(place(o.na * out, o.nb * out, upK), place(0, 0, 0));
        this.vertex(...p, ...vnorm(q), along + j.x, pt + j.y);
      }
    }
    const w2 = rows + 1;
    for (let i = 0; i < outline.length; i++) {
      for (let k = 0; k < rows; k++) {
        const q = start + i * w2 + k;
        this.triangle(q, q + w2, q + w2 + 1).triangle(q, q + w2 + 1, q + 1);
      }
    }
    return this;
  }

  /** Extrudes a shape drawn in x and y by depth d along z, centred on cz. */
  extrude(shape: readonly Vec2[], holes: readonly (readonly Vec2[])[], cz: number, d: number, opts: { smooth?: boolean } = {}): this {
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    this.face(shape, holes, (p) => [p.x, p.y, z1], [0, 0, 1]);
    this.face(shape, holes, (p) => [p.x, p.y, z0], [0, 0, -1], (p) => ({ x: -p.x, y: p.y }));
    let turn = 0;
    for (let i = 0; i < shape.length; i++) {
      const a = shape[i]!;
      const b = shape[(i + 1) % shape.length]!;
      turn += a.x * b.y - b.x * a.y;
    }
    const side = (ring: readonly Vec2[], outward: boolean) => {
      const n = ring.length;
      let area = 0;
      for (let i = 0; i < n; i++) area += ring[i]!.x * ring[(i + 1) % n]!.y - ring[(i + 1) % n]!.x * ring[i]!.y;
      const fwd = area > 0 === outward;
      const list = fwd ? ring : ring.slice().reverse();
      const normals = list.map((p, i) => {
        const q = list[(i + 1) % n]!;
        const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
        return [(q.y - p.y) / l, -(q.x - p.x) / l] as const;
      });
      let along = 0;
      for (let i = 0; i < n; i++) {
        const p = list[i]!;
        const q = list[(i + 1) % n]!;
        const nn = normals[i]!;
        const before = normals[(i + n - 1) % n]!;
        const after = normals[(i + 1) % n]!;
        const mix = (o: readonly [number, number]) => {
          if (!opts.smooth || o[0] * nn[0] + o[1] * nn[1] < 0.75) return nn;
          const l = Math.hypot(o[0] + nn[0], o[1] + nn[1]) || 1;
          return [(o[0] + nn[0]) / l, (o[1] + nn[1]) / l] as const;
        };
        const n0 = mix(before);
        const n1 = mix(after);
        const l = Math.hypot(q.x - p.x, q.y - p.y);
        const k = this.vertex(p.x, p.y, z1, n0[0], n0[1], 0, along, d);
        this.vertex(p.x, p.y, z0, n0[0], n0[1], 0, along, 0);
        this.vertex(q.x, q.y, z0, n1[0], n1[1], 0, along + l, 0);
        this.vertex(q.x, q.y, z1, n1[0], n1[1], 0, along + l, d);
        this.triangle(k, k + 1, k + 2).triangle(k, k + 2, k + 3);
        along += l;
      }
    };
    side(shape, true);
    for (const h of holes) side(h, false);
    void turn;
    return this;
  }

  /** Horizontal plate from a plan shape (x right, y towards the back), between two heights. */
  plate(shape: readonly Vec2[], holes: readonly (readonly Vec2[])[], y: number, h: number, opts: { smooth?: boolean } = {}): this {
    return this.group((b) => {
      b.move(0, y + h / 2, 0).rotX(-90);
      b.extrude(shape, holes, 0, h, opts);
    });
  }

  isEmpty(): boolean {
    for (const b of this.buffers.values()) if (b.i.length) return false;
    return true;
  }

  finish(): MeshPart[] {
    const out: MeshPart[] = [];
    for (const [slot, b] of this.buffers) {
      if (!b.i.length) continue;
      out.push({
        slot,
        positions: Float32Array.from(b.p),
        normals: Float32Array.from(b.n),
        uvs: Float32Array.from(b.t),
        indices: Uint32Array.from(b.i),
      });
    }
    return out;
  }
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

/** How many sides a round shape needs to look round at arm's length. */
export function segments(r: number): number {
  return Math.max(8, Math.min(48, Math.round(10 + Math.sqrt(Math.max(r, 0)) * 34)));
}

/** Points on an arc in plan or elevation, angles in degrees. */
export function arc(cx: number, cy: number, r: number, from: number, to: number, steps = 12, ry = r): Vec2[] {
  const out: Vec2[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * ry });
  }
  return out;
}

/** Rectangle with rounded corners, counter-clockwise, centred on the origin. */
export function roundRect(w: number, h: number, r: number, steps = 5): Vec2[] {
  const k = Math.min(r, w / 2, h / 2);
  if (k <= 1e-6) return [{ x: -w / 2, y: -h / 2 }, { x: w / 2, y: -h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: h / 2 }];
  return [
    ...arc(w / 2 - k, -h / 2 + k, k, -90, 0, steps),
    ...arc(w / 2 - k, h / 2 - k, k, 0, 90, steps),
    ...arc(-w / 2 + k, h / 2 - k, k, 90, 180, steps),
    ...arc(-w / 2 + k, -h / 2 + k, k, 180, 270, steps),
  ];
}

export const triangleCount = (parts: readonly MeshPart[]): number => parts.reduce((s, p) => s + p.indices.length / 3, 0);
