import type { BuiltInstance, BuiltPart, Chunk, PartClass } from '@/build/parts';
import type { MeshPart } from '@/build/mesh';
import { hexToRgb, toLinear } from '@/catalog/colour';
import { material } from '@/catalog/materials';
import { type TextureSet, UNIT_PATTERNS, hasTexture } from '@/catalog/textures';
import { openingStyle } from '@/catalog/openings';
import { type HouseContext, openingSides, roomAt } from '@/build/house';
import { pointInRegion } from '@/geometry/polygon';
import { mad } from '@/geometry/vec';
import type { CameraView, Id, Material, Project, Vec3 } from '@/model/types';
import { type Glow, glowOf } from './glow';
import type { Sky } from './sky';

/** Flags shared with native/kernel.h. */
const GLASS = 1;
const TRANSLUCENT = 2;
const WATER = 4;
const EMISSIVE = 8;
const UNIT_UV = 16;
const HAS_LAMPS = 4;

const HEADER = 48;
const MATERIAL_WORDS = 24;
const PORTAL_WORDS = 16;

/** What is taken off to look into a floor from above. */
export const LID: ReadonlySet<PartClass> = new Set<PartClass>(['ceiling', 'roof', 'light', 'context']);

export interface PackOptions {
  hide?: ReadonlySet<PartClass>;
  /** Skip things above this level index (for cutaway pictures). */
  topLevel?: Id;
  lamps?: boolean;
  /** Emission multiplier for lamps, so that evening pictures can be balanced. */
  lampPower?: number;
  hideEntities?: ReadonlySet<Id>;
  /** For pictures with the roof or walls taken off: daylight comes in from everywhere, not only through windows. */
  cutaway?: boolean;
}

export interface TextureRequest {
  key: string;
  material: Material;
}

export interface PackedScene {
  /** Everything but pictures, laid out as native/scene.h expects. */
  block: ArrayBuffer;
  /** Materials whose textures are needed, in texture table order: colour then detail for each. */
  textures: TextureRequest[];
  /** Byte offset of the texture table inside `block`. */
  textureTable: number;
  triangles: number;
  instances: number;
}

const octahedral = (x: number, y: number, z: number): number => {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let a = x / l;
  let b = y / l;
  if (z < 0) {
    const t = a;
    a = (1 - Math.abs(b)) * (a >= 0 ? 1 : -1);
    b = (1 - Math.abs(t)) * (b >= 0 ? 1 : -1);
  }
  const q = (v: number) => Math.max(0, Math.min(65535, Math.round((v * 0.5 + 0.5) * 65535)));
  return (q(a) | (q(b) << 16)) >>> 0;
};

/** Key under which a material's texture is cached: everything that changes its picture. */
export const textureKey = (m: Material): string =>
  JSON.stringify([m.pattern, m.color, m.color2, m.color3, m.roughness, m.relief, m.variation, m.seed, m.scale, m.image ? m.image.length + m.image.slice(-24) : 0]);

interface Geometry {
  parts: readonly MeshPart[];
  index: number;
}

/** Number of every enclosed room for the light engine. The open air is zone 0. */
export function zonesOf(ctx: HouseContext): Map<string, number> {
  const zones = new Map<string, number>();
  for (const g of ctx.geoms) for (const r of g.rooms) if (r.room?.open !== 'sky') zones.set(r.id, zones.size + 1);
  return zones;
}

/** Room a point on a level is in, or an empty string outdoors. A tank on the roof is above every room, though it belongs to the top floor: `y` tells. */
export function roomKeyAt(ctx: HouseContext, levelId: Id | null, x: number, z: number, y = -Infinity): string {
  let i = ctx.geoms.findIndex((q) => q.level.id === levelId);
  while (i >= 0 && i < ctx.geoms.length && y > ctx.geoms[i]!.level.elevation + ctx.geoms[i]!.level.height - 0.02) i++;
  const p = { x, y: -z };
  for (const r of ctx.geoms[i]?.rooms ?? []) if (pointInRegion(p, r.region)) return r.room?.open === 'sky' ? '' : r.id;
  return '';
}

/** Writes sun and sky into a packed house that starts at `at` bytes. The sky has to be as large as the one it was packed with. */
export function putSky(memory: ArrayBufferLike, at: number, sky: Sky): void {
  const f = new Float32Array(memory);
  const u = new Uint32Array(memory);
  const head = at / 4;
  if (u[head + 19] !== sky.width || u[head + 20] !== sky.height) throw new Error('The new sky has another size');
  f.set([...sky.sunDir, ...sky.sunE, Math.cos((sky.sunSize * Math.PI) / 180)], head + 24);
  f.set(sky.data, head + u[head + 21]! / 4);
}

/** Flattens a built house, its materials, windows, lamps and sky into one block of memory for the path tracer. */
export function packScene(project: Project, ctx: HouseContext, chunks: readonly Chunk[], sky: Sky, opts: PackOptions = {}): PackedScene {
  const zones = zonesOf(ctx);
  const zoneOf = (space?: string): number => (space && !opts.cutaway ? (zones.get(space) ?? 0) : 0);
  const levelIndex = new Map(ctx.levels.map((l, i) => [l.id, i]));
  const zoneAt = (levelId: Id | null, x: number, z: number, y?: number): number => zoneOf(roomKeyAt(ctx, levelId, x, z, y));
  const cut = opts.topLevel ? (levelIndex.get(opts.topLevel) ?? Infinity) : Infinity;
  const visible = (cls: PartClass, levelId: Id | null, entityId: Id | null): boolean =>
    !opts.hide?.has(cls) && (levelIndex.get(levelId ?? '') ?? 0) <= cut && !(entityId && opts.hideEntities?.has(entityId));

  // Materials.
  const matIndex = new Map<string, number>();
  const matRows: number[][] = [];
  const textures: TextureRequest[] = [];
  const texIndex = new Map<string, number>();
  const flagsAt = 18;
  const addMaterial = (ref: string, emission: Vec3 | null): number => {
    const key = emission ? `${ref}|${emission.map((e) => e.toPrecision(5)).join(',')}` : ref;
    const hit = matIndex.get(key);
    if (hit !== undefined) return hit;
    const m = material(ref, project);
    const [r, g, b] = hexToRgb(m.color).map(toLinear) as Vec3;
    let flags = 0;
    const clear = (m.transmission ?? 0) > 0;
    if (m.pattern === 'water') flags |= WATER;
    else if (m.category === 'glass' && !m.metalness) flags |= GLASS;
    else if (clear || m.pattern === 'leaf') flags |= TRANSLUCENT;
    if (emission && emission[0] + emission[1] + emission[2] > 0) flags |= EMISSIVE;
    if (UNIT_PATTERNS.has(m.pattern)) flags |= UNIT_UV;
    let color = -1;
    let detail = -1;
    if (hasTexture(m) && !(flags & GLASS)) {
      const k = textureKey(m);
      let t = texIndex.get(k);
      if (t === undefined) {
        t = textures.length;
        texIndex.set(k, t);
        textures.push({ key: k, material: m });
      }
      color = t * 2;
      detail = t * 2 + 1;
    }
    const angle = ((m.rotation ?? 0) * Math.PI) / 180;
    const row = [
      r, g, b, m.roughness,
      m.metalness, m.pattern === 'leaf' ? 0.4 : (m.transmission ?? 0), m.ior ?? 1.5, m.clearcoat ?? 0,
      m.sheen ?? 0, emission?.[0] ?? 0, emission?.[1] ?? 0, emission?.[2] ?? 0,
      UNIT_PATTERNS.has(m.pattern) ? 1 : 1 / (m.scale || 1), Math.cos(angle), Math.sin(angle), 1,
      color, detail, flags, 0.06,
      0, 0, 0, 0,
    ];
    if (flags & GLASS) {
      // Colour is per face; a pane has two.
      const tint = Math.sqrt(m.transmission ?? 0.95);
      const k = Math.max(r, g, b, 1e-3);
      row[0] = (0.35 + 0.65 * (r / k)) * tint;
      row[1] = (0.35 + 0.65 * (g / k)) * tint;
      row[2] = (0.35 + 0.65 * (b / k)) * tint;
    }
    if (flags & WATER) row[0] = row[1] = row[2] = 0.97;
    matIndex.set(key, matRows.length);
    matRows.push(row);
    return matRows.length - 1;
  };

  const glow = (parts: readonly { part: MeshPart; ref: string }[], lumens: number | null, kelvin: number, on: boolean, scale = 1): Glow =>
    glowOf(project, parts, lumens, kelvin, on, opts, scale);

  const geoms = new Map<unknown, Geometry>();
  const geomList: Geometry[] = [];
  const geometry = (key: unknown, parts: readonly MeshPart[]): number => {
    let g = geoms.get(key);
    if (!g) {
      g = { parts, index: geomList.length };
      geoms.set(key, g);
      geomList.push(g);
    }
    return g.index;
  };
  const instances: { m: ArrayLike<number>; geom: number; mat: number; flags: number; entity: number }[] = [];
  const slots: number[] = [];
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

  for (const chunk of chunks) {
    const parts = chunk.parts.filter((p) => visible(p.cls, p.levelId, p.entityId));
    if (parts.length) {
      const byEntity = new Map<Id | null, BuiltPart[]>();
      for (const p of parts) if (material(p.material, project).emission) byEntity.set(p.entityId, [...(byEntity.get(p.entityId) ?? []), p]);
      const glows = new Map<Id | null, Glow>();
      for (const [id, list] of byEntity) {
        const lights = chunk.lights.filter((l) => l.entityId === id);
        const on = project.settings.lamps && (!lights.length || lights.some((l) => l.on));
        glows.set(id, glow(list.map((p) => ({ part: p.mesh, ref: p.material })), lights.length ? lights.reduce((s, l) => s + l.lumens, 0) : null, lights[0]?.kelvin ?? 3000, on));
      }
      const base = slots.length / 2;
      let lit = 0;
      for (const p of parts) {
        const e = glows.get(p.entityId)?.(p.material) ?? null;
        if (e) lit = HAS_LAMPS;
        const zone = p.space !== undefined ? zoneOf(p.space) : partZone(p, zoneAt);
        slots.push(addMaterial(p.material, e), zone);
      }
      instances.push({ m: identity, geom: geometry(parts.length === chunk.parts.length ? chunk : { chunk, parts }, parts.map((p, i) => ({ ...p.mesh, slot: String(i) }))), mat: base, flags: lit, entity: 0 });
    }
    for (const inst of chunk.instances) {
      if (!visible(inst.cls, inst.levelId, inst.entityId)) continue;
      const refs = inst.parts.map((p) => inst.materials[p.slot] ?? 'plastic-white');
      const lights = chunk.lights.filter((l) => l.entityId === inst.entityId);
      const m = inst.matrix;
      const size = Math.cbrt(Math.abs(det(m)));
      const g = glow(inst.parts.map((part, i) => ({ part, ref: refs[i]! })), lights.length ? lights.reduce((s, l) => s + l.lumens, 0) : null, lights[0]?.kelvin ?? 3000, project.settings.lamps && (!lights.length || lights.some((l) => l.on)), size * size);
      const base = slots.length / 2;
      let lit = 0;
      const zone = inst.cls === 'opening' ? openingZone(ctx, inst, zoneOf) : zoneAt(inst.levelId, m[12]!, m[14]!, m[13]!);
      refs.forEach((ref) => {
        const e = g(ref);
        if (e) lit = HAS_LAMPS;
        slots.push(addMaterial(ref, e), zone);
      });
      instances.push({ m, geom: geometry(inst.key, inst.parts), mat: base, flags: lit, entity: 0 });
    }
  }

  const portals = opts.cutaway ? [] : windowPortals(ctx, zoneOf, cut);

  // Lay everything out.
  let vertTotal = 0;
  let triTotal = 0;
  const table = new Uint32Array(geomList.length * 4);
  geomList.forEach((g, i) => {
    const nv = g.parts.reduce((s, p) => s + p.positions.length / 3, 0);
    const nt = g.parts.reduce((s, p) => s + p.indices.length / 3, 0);
    table.set([vertTotal, nv, triTotal, nt], i * 4);
    vertTotal += nv;
    triTotal += nt;
  });
  const sizes = {
    geoms: table.byteLength,
    pos: vertTotal * 12,
    vert: vertTotal * 12,
    tris: triTotal * 16,
    inst: instances.length * 64,
    slots: slots.length * 4,
    mats: matRows.length * MATERIAL_WORDS * 4,
    tex: textures.length * 2 * 16,
    portals: portals.length * PORTAL_WORDS * 4,
    env: sky.data.byteLength,
  };
  let at = HEADER * 4;
  const place = (bytes: number): number => {
    const o = at;
    at = (at + bytes + 63) & ~63;
    return o;
  };
  at = (at + 63) & ~63;
  const off = {
    geoms: place(sizes.geoms), pos: place(sizes.pos), vert: place(sizes.vert), tris: place(sizes.tris), inst: place(sizes.inst), slots: place(sizes.slots),
    mats: place(sizes.mats), tex: place(sizes.tex), portals: place(sizes.portals), env: place(sizes.env),
  };
  const block = new ArrayBuffer(at);
  const u = new Uint32Array(block);
  const f = new Float32Array(block);
  u.set([
    0x31534448, geomList.length, off.geoms, vertTotal, off.pos, off.vert, triTotal, off.tris, instances.length, off.inst, slots.length / 2, off.slots,
    matRows.length, off.mats, textures.length * 2, off.tex, portals.length, off.portals, zones.size + 1, sky.width, sky.height, off.env,
  ]);
  u.set(table, off.geoms / 4);
  geomList.forEach((g, gi) => {
    let v = table[gi * 4]!;
    let t = table[gi * 4 + 2]!;
    const first = v;
    g.parts.forEach((p, slot) => {
      const n = p.positions.length / 3;
      f.set(p.positions, off.pos / 4 + v * 3);
      let w = off.vert / 4 + v * 3;
      for (let i = 0; i < n; i++) {
        u[w++] = octahedral(p.normals[i * 3]!, p.normals[i * 3 + 1]!, p.normals[i * 3 + 2]!);
        f[w++] = p.uvs[i * 2]!;
        f[w++] = p.uvs[i * 2 + 1]!;
      }
      let q = off.tris / 4 + t * 4;
      const base = v - first;
      for (let i = 0; i < p.indices.length; i += 3) {
        u[q++] = p.indices[i]! + base;
        u[q++] = p.indices[i + 1]! + base;
        u[q++] = p.indices[i + 2]! + base;
        u[q++] = slot;
      }
      v += n;
      t += p.indices.length / 3;
    });
  });
  instances.forEach((inst, i) => {
    const o = off.inst / 4 + i * 16;
    const m = inst.m;
    // Row-major 3x4 from the column-major 4x4.
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) f[o + r * 4 + c] = m[c * 4 + r]!;
    u.set([inst.geom, inst.mat, inst.flags, inst.entity], o + 12);
  });
  u.set(slots, off.slots / 4);
  const iv = new Int32Array(block);
  matRows.forEach((row, i) => {
    const o = off.mats / 4 + i * MATERIAL_WORDS;
    f.set(row, o);
    iv[o + 16] = row[16]!;
    iv[o + 17] = row[17]!;
    u[o + flagsAt] = row[flagsAt]!;
  });
  portals.forEach((p, i) => {
    f.set(p.values, off.portals / 4 + i * PORTAL_WORDS);
    u[off.portals / 4 + i * PORTAL_WORDS + 15] = p.zone;
  });
  putSky(block, 0, sky);
  return { block, textures, textureTable: off.tex, triangles: triTotal, instances: instances.length };
}

const det = (m: ArrayLike<number>): number =>
  m[0]! * (m[5]! * m[10]! - m[9]! * m[6]!) - m[4]! * (m[1]! * m[10]! - m[9]! * m[2]!) + m[8]! * (m[1]! * m[6]! - m[5]! * m[2]!);

function partZone(p: BuiltPart, zoneAt: (level: Id | null, x: number, z: number) => number): number {
  if (p.cls === 'roof' || p.cls === 'site' || p.cls === 'slab' || p.cls === 'water' || p.cls === 'context') return 0;
  const v = p.mesh.positions;
  return zoneAt(p.levelId, v[0]!, v[2]!);
}

function openingZone(ctx: HouseContext, inst: BuiltInstance, zoneOf: (space?: string) => number): number {
  const o = ctx.project.entities[inst.entityId ?? ''];
  if (o?.kind !== 'opening') return 0;
  const geom = ctx.geoms.find((g) => g.level.id === o.levelId);
  const wall = geom?.walls.get(o.wallId);
  if (!geom || !wall) return 0;
  const s = openingSides(geom, wall, o);
  return zoneOf(s.left) || zoneOf(s.right);
}

/** Every glazed or plain opening between a room and the open air. */
function windowPortals(ctx: HouseContext, zoneOf: (space?: string) => number, cut: number): { values: number[]; zone: number }[] {
  const out: { values: number[]; zone: number }[] = [];
  ctx.geoms.forEach((geom, li) => {
    if (li > cut) return;
    const elev = geom.level.elevation;
    const open = (id: string) => id === 'outside' || roomAt(geom, id)?.open === 'sky';
    const add = (cx: number, cy: number, y: number, dir: { x: number; y: number }, hu: number, hv: number, nx: number, ny: number, space: string) => {
      out.push({
        values: [cx, y, -cy, hu, dir.x, 0, -dir.y, hv, 0, 1, 0, 4 * hu * hv, nx, 0, -ny, 0],
        zone: zoneOf(space),
      });
    };
    for (const g of geom.walls.values()) {
      if (g.wall.hidden || g.wall.role === 'divider' || g.wall.role === 'parapet') continue;
      if (g.wall.role === 'glass') {
        const m = mad(g.wall.a, g.dir, g.length / 2);
        const look = (k: number) => geom.rooms.find((r) => pointInRegion(mad(m, g.normal, k * (g.half + 0.08)), r.region))?.id ?? 'outside';
        const l = look(1);
        const r = look(-1);
        if (open(l) === open(r)) continue;
        const s = open(r) ? 1 : -1;
        add(m.x, m.y, elev + g.base + g.height / 2, g.dir, g.length / 2, g.height / 2, g.normal.x * s, g.normal.y * s, open(r) ? l : r);
        continue;
      }
      for (const o of g.openings) {
        if (o.hidden) continue;
        const st = openingStyle(o.style);
        if (st.glazed < 0.1 && !(o.open && o.open > 0.3)) continue;
        const sides = openingSides(geom, g, o);
        if (open(sides.left) === open(sides.right)) continue;
        const s = open(sides.right) ? 1 : -1;
        const c = mad(g.wall.a, g.dir, o.t);
        add(c.x, c.y, elev + o.sill + o.height / 2, g.dir, o.width / 2, o.height / 2, g.normal.x * s, g.normal.y * s, s > 0 ? sides.left : sides.right);
      }
    }
  });
  return out;
}

/** Joins texture pictures into one array and fills in the table inside the packed scene. */
export function packTextures(scene: PackedScene, sets: readonly TextureSet[]): Uint8Array {
  let bytes = 0;
  for (const t of sets) bytes += t.color.length + t.detail.length;
  const out = new Uint8Array(Math.max(64, bytes));
  const table = new Uint32Array(scene.block, scene.textureTable, sets.length * 8);
  let at = 0;
  sets.forEach((t, i) => {
    out.set(t.color, at);
    table.set([at, t.size, t.size, 0], i * 8);
    at += t.color.length;
    out.set(t.detail, at);
    table.set([at, t.size, t.size, 0], i * 8 + 4);
    at += t.detail.length;
  });
  return out;
}

export interface FrameOptions {
  width: number;
  height: number;
  mode?: 'perspective' | 'orthographic' | 'panorama';
  maxDepth?: number;
  clamp?: number;
  clay?: boolean;
  /** Half height of an orthographic picture, m. */
  span?: number;
  /** Lens shift as a share of the picture height, to keep verticals upright. */
  shift?: number;
}

/** Camera block, matching `Camera` in native/kernel.h (28 words). */
export function packCamera(view: Pick<CameraView, 'position' | 'target' | 'fov' | 'aperture' | 'focus'>, o: FrameOptions): ArrayBuffer {
  const buf = new ArrayBuffer(28 * 4);
  const f = new Float32Array(buf);
  const u = new Uint32Array(buf);
  const p = view.position;
  let fwd: Vec3 = [view.target[0] - p[0], view.target[1] - p[1], view.target[2] - p[2]];
  const dist = Math.hypot(...fwd) || 1;
  fwd = [fwd[0] / dist, fwd[1] / dist, fwd[2] / dist];
  if (o.mode === 'panorama') {
    const l = Math.hypot(fwd[0], fwd[2]) || 1;
    fwd = [fwd[0] / l, 0, fwd[2] / l];
  }
  let right: Vec3 = [-fwd[2], 0, fwd[0]];
  const rl = Math.hypot(...right);
  right = rl < 1e-5 ? [1, 0, 0] : [right[0] / rl, 0, right[2] / rl];
  const up: Vec3 = [right[1] * fwd[2] - right[2] * fwd[1], right[2] * fwd[0] - right[0] * fwd[2], right[0] * fwd[1] - right[1] * fwd[0]];
  const tan = o.mode === 'orthographic' ? (o.span ?? 5) : Math.tan((view.fov * Math.PI) / 360);
  f.set([...p, ...right, ...up, ...fwd, (tan * o.width) / o.height, tan, view.aperture ?? 0, view.focus ?? dist]);
  u.set([o.mode === 'orthographic' ? 1 : o.mode === 'panorama' ? 2 : 0, o.width, o.height, o.maxDepth ?? 8], 16);
  f.set([o.clamp ?? 12, 0, o.shift ?? 0], 20);
  u[23] = o.clay ? 1 : 0;
  return buf;
}
