import * as THREE from 'three';
import type { HouseContext } from '@/build/house';
import { type Region, bounds, innerPoint, pointInRegion } from '@/geometry/polygon';
import { zonesOf } from '@/render/pack';
import type { Sky } from '@/render/sky';
import type { Tracer } from '@/render/tracer';
import type { RoomLight } from './materials';

export interface Grid {
  room: string;
  zone: number;
  region: Region | null;
  min: THREE.Vector3;
  size: THREE.Vector3;
  dims: [number, number, number];
  box: THREE.Box3 | null;
  eye: THREE.Vector3;
}

const steps = (length: number, gap: number, max: number): number => Math.max(2, Math.min(max, Math.ceil(length / gap) + 1));

/** Where to measure the light: a small grid in every visible room and a wider one around the house. */
export function lightGrids(ctx: HouseContext, topIndex: number, cutaway: boolean, first: string | null): Grid[] {
  const zones = zonesOf(ctx);
  const out: Grid[] = [];
  const all = new THREE.Box3();
  ctx.geoms.forEach((g, i) => {
    if (i > topIndex) return;
    const y0 = g.level.elevation;
    for (const f of g.footprint) {
      const b = bounds(f.outer);
      all.expandByPoint(new THREE.Vector3(b.minX, 0, -b.maxY));
      all.expandByPoint(new THREE.Vector3(b.maxX, y0 + g.level.height, -b.minY));
    }
    for (const r of g.rooms) {
      if (r.room?.open === 'sky' || r.area < 0.4) continue;
      const b = bounds(r.region.outer);
      const h = g.clearHeight;
      const box = new THREE.Box3(new THREE.Vector3(b.minX, y0, -b.maxY), new THREE.Vector3(b.maxX, y0 + h, -b.minY));
      const min = box.min.clone().add(new THREE.Vector3(Math.min(0.2, (b.maxX - b.minX) * 0.2), 0.22, Math.min(0.2, (b.maxY - b.minY) * 0.2)));
      const max = box.max.clone().sub(new THREE.Vector3(min.x - box.min.x, 0.25, min.z - box.min.z));
      const size = max.clone().sub(min).max(new THREE.Vector3(0.05, 0.05, 0.05));
      const p = innerPoint(r.region).point;
      out.push({
        room: r.id, zone: cutaway ? 0 : (zones.get(r.id) ?? 0), region: r.region, min, size, dims: [steps(size.x, 1.15, 9), steps(size.y, 1.2, 5), steps(size.z, 1.15, 9)], box, eye: new THREE.Vector3(p.x, y0 + Math.min(1.45, h * 0.55), -p.y),
      });
    }
  });
  if (all.isEmpty()) all.set(new THREE.Vector3(0, 0, -10), new THREE.Vector3(10, 3, 0));
  const min = all.min.clone().add(new THREE.Vector3(-4, 0.25, -4));
  const max = all.max.clone().add(new THREE.Vector3(4, 2.2, 4));
  const size = max.sub(min);
  out.sort((a, b) => Number(b.room === first) - Number(a.room === first));
  out.splice(Math.min(1, out.length), 0, { room: '', zone: 0, region: null, min, size, dims: [steps(size.x, 1.5, 15), steps(size.y, 1.5, 8), steps(size.z, 1.5, 15)], box: null, eye: new THREE.Vector3() });
  return out;
}

/** Fills cells that ended up inside walls or furniture from their neighbours. */
function heal(v: Float32Array, bad: Uint8Array, [nx, ny, nz]: [number, number, number]): void {
  for (let round = 0; round < 12; round++) {
    const fixed: number[] = [];
    let left = 0;
    for (let k = 0, i = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let x = 0; x < nx; x++, i++) {
      if (!bad[i]) continue;
      left++;
      let n = 0;
      const s = new Float32Array(12);
      const eat = (q: number) => {
        if (bad[q]) return;
        n++;
        for (let c = 0; c < 12; c++) s[c]! += v[q * 16 + c]!;
      };
      if (x > 0) eat(i - 1);
      if (x < nx - 1) eat(i + 1);
      if (j > 0) eat(i - nx);
      if (j < ny - 1) eat(i + nx);
      if (k > 0) eat(i - nx * ny);
      if (k < nz - 1) eat(i + nx * ny);
      if (!n) continue;
      for (let c = 0; c < 12; c++) v[i * 16 + c] = s[c]! / n;
      fixed.push(i);
    }
    for (const i of fixed) bad[i] = 0;
    if (!left) return;
  }
}

/** Evens out the noise between neighbouring cells. */
function soften(v: Float32Array, [nx, ny, nz]: [number, number, number]): void {
  for (const [step, n] of [[1, nx], [nx, ny], [nx * ny, nz]] as const) {
    if (n < 3) continue;
    const old = v.slice();
    const cells = nx * ny * nz;
    for (let i = 0; i < cells; i++) {
      const at = Math.floor(i / step) % n;
      const a = at > 0 ? i - step : i;
      const b = at < n - 1 ? i + step : i;
      for (let c = 0; c < 12; c++) v[i * 16 + c] = old[i * 16 + c]! * 0.5 + (old[a * 16 + c]! + old[b * 16 + c]!) * 0.25;
    }
  }
}

function toTexture(v: Float32Array, [nx, ny, nz]: [number, number, number]): THREE.Data3DTexture {
  const cells = nx * ny * nz;
  const data = new Uint16Array(cells * 12);
  for (let c = 0; c < 3; c++) for (let i = 0; i < cells; i++) for (let b = 0; b < 4; b++) {
    data[(c * cells + i) * 4 + b] = THREE.DataUtils.toHalfFloat(Math.max(-6e4, Math.min(6e4, v[i * 16 + b * 3 + c]!)));
  }
  const t = new THREE.Data3DTexture(data, nx, ny, nz * 3);
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Measures the light on some grids. Null when the work was cancelled. */
export async function bakeGrids(tracer: Tracer, grids: readonly Grid[], rays: number): Promise<Map<string, RoomLight> | null> {
  const total = grids.reduce((s, g) => s + g.dims[0] * g.dims[1] * g.dims[2], 0);
  const pts = new Float32Array(total * 4);
  const outside = new Uint8Array(total);
  let o = 0;
  for (const g of grids) {
    const [nx, ny, nz] = g.dims;
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) {
      const x = g.min.x + (g.size.x * i) / (nx - 1);
      const y = g.min.y + (g.size.y * j) / (ny - 1);
      const z = g.min.z + (g.size.z * k) / (nz - 1);
      pts.set([x, y, z, g.zone], o * 4);
      if (g.region && !pointInRegion({ x, y: -z }, g.region)) outside[o] = 1;
    }
  }
  const raw = await tracer.probes(pts, rays, 5);
  if (!raw) return null;
  const out = new Map<string, RoomLight>();
  o = 0;
  for (const g of grids) {
    const n = g.dims[0] * g.dims[1] * g.dims[2];
    const v = raw.subarray(o * 16, (o + n) * 16);
    const bad = new Uint8Array(n);
    for (let i = 0; i < n; i++) bad[i] = outside[o + i] || v[i * 16 + 12]! > 0.3 ? 1 : 0;
    heal(v, bad, g.dims);
    soften(v, g.dims);
    out.set(g.room, { volume: toTexture(v, g.dims), min: g.min, size: g.size, dims: new THREE.Vector3(...g.dims), env: null, box: g.box, eye: g.eye });
    o += n;
  }
  return out;
}

/** Softened copies of surroundings for rough reflections. Their memory on the card goes with the texture. */
export function blurred(target: THREE.WebGLRenderTarget): THREE.Texture {
  target.texture.addEventListener('dispose', () => target.dispose());
  return target.texture;
}

export const reflections = (pmrem: THREE.PMREMGenerator, panorama: THREE.Texture): THREE.Texture => blurred(pmrem.fromEquirectangular(panorama));

/** Picture of the light all round a point in a room, for reflections. */
export async function bakeReflection(tracer: Tracer, g: Grid, pmrem: THREE.PMREMGenerator, samples: number): Promise<THREE.Texture | null> {
  const w = 128;
  const h = 64;
  const e = g.eye;
  // Looking along +x puts the picture in the layout three.js expects.
  const f = await tracer.frame({ position: [e.x, e.y, e.z], target: [e.x + 1, e.y, e.z], fov: 60 }, { width: w, height: h, mode: 'panorama', maxDepth: 4, clamp: 30 });
  const ok = await tracer.sample(f, samples, 16);
  const rgb = ok ? await tracer.smooth(f, 3) : null;
  tracer.release(f);
  if (!rgb) return null;
  const data = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const s = (y * w + x) * 3;
    data.set([rgb[s]!, rgb[s + 1]!, rgb[s + 2]!, 1], ((h - 1 - y) * w + x) * 4);
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.FloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  const env = reflections(pmrem, t);
  t.dispose();
  return env;
}

/** Sky as a panorama for the background and for reflections. */
export function skyTexture(sky: Sky): THREE.DataTexture {
  const { width: w, height: h } = sky;
  const data = new Uint16Array(w * h * 4);
  const half = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Same picture, but three.js counts the bearing the other way round and rows from below.
    const u = Math.floor((((1.25 - (x + 0.5) / w) % 1) + 1) % 1 * w);
    const s = ((h - 1 - y) * w + u) * 3;
    const o = (y * w + x) * 4;
    data[o] = half(Math.min(6e4, sky.data[s]!));
    data[o + 1] = half(Math.min(6e4, sky.data[s + 1]!));
    data[o + 2] = half(Math.min(6e4, sky.data[s + 2]!));
    data[o + 3] = 15360;
  }
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.wrapS = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
