import type { HouseContext } from '@/build/house';
import type { MeshPart } from '@/build/mesh';
import type { Chunk, PartClass } from '@/build/parts';
import { hexToRgb, toLinear } from '@/catalog/colour';
import { itemDef } from '@/catalog/items';
import { material } from '@/catalog/materials';
import { UNIT_PATTERNS, hasTexture } from '@/catalog/textures';
import type { Id, Material, MaterialRef, Project } from '@/model/types';
import { textureKey } from './pack';

/* Writes the house as a GLB file (glTF 2.0), which Blender, SketchUp, 3ds Max, Unreal and the 3D viewer of Windows open. Metres, y up. */

/** Pictures of a surface as JPEG files: its colour, its relief as a normal map, and its roughness in green. */
export interface SurfacePictures {
  colour: Uint8Array;
  relief: Uint8Array;
  rough: Uint8Array;
}

const NAMES: Partial<Record<PartClass, string>> = {
  wall: 'Walls', cap: 'Walls', floor: 'Floors', ceiling: 'Ceilings', slab: 'Slabs', roof: 'Roof', opening: 'Doors and windows', stair: 'Stairs', railing: 'Railings', column: 'Columns', site: 'Garden and plot', water: 'Water', item: 'Furniture', light: 'Lamps',
};

/** Numbers of a surface's textures in the file. */
interface Maps {
  colour: number;
  relief: number;
  rough: number;
}

const FLOAT = 5126;
const UINT = 5125;

export async function writeGlb(project: Project, ctx: HouseContext, chunks: readonly Chunk[], pictures: (m: Material) => Promise<SurfacePictures | null>): Promise<Uint8Array<ArrayBuffer>> {
  const blobs: Uint8Array[] = [];
  let length = 0;
  const views: object[] = [];
  const accessors: object[] = [];
  const view = (bytes: Uint8Array, target?: number): number => {
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    blobs.push(bytes);
    const pad = (4 - (bytes.byteLength % 4)) % 4;
    if (pad) blobs.push(new Uint8Array(pad));
    length += bytes.byteLength + pad;
    return views.length - 1;
  };
  const raw = (a: Float32Array | Uint32Array): Uint8Array => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  const floats = (a: Float32Array, size: 2 | 3, ends = false): number => {
    const range: { min?: number[]; max?: number[] } = {};
    if (ends) {
      const [min, max] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
      for (let i = 0; i < a.length; i++) {
        min[i % 3] = Math.min(min[i % 3]!, a[i]!);
        max[i % 3] = Math.max(max[i % 3]!, a[i]!);
      }
      Object.assign(range, { min, max });
    }
    accessors.push({ bufferView: view(raw(a), 34962), componentType: FLOAT, count: a.length / size, type: size === 2 ? 'VEC2' : 'VEC3', ...range });
    return accessors.length - 1;
  };

  // Surfaces.
  const images: object[] = [];
  const textures: object[] = [];
  const materials: object[] = [];
  const known = new Map<string, number>();
  const shot = new Map<string, Promise<Maps | null>>();
  const texture = (jpeg: Uint8Array, name: string): number => {
    images.push({ name, mimeType: 'image/jpeg', bufferView: view(jpeg) });
    textures.push({ sampler: 0, source: images.length - 1 });
    return textures.length - 1;
  };
  const surface = async (ref: MaterialRef): Promise<number> => {
    const hit = known.get(ref);
    if (hit !== undefined) return hit;
    const m = material(ref, project);
    const colour = hexToRgb(m.color).map(toLinear);
    const glass = m.category === 'glass' && !m.metalness;
    const water = m.pattern === 'water';
    let t: Maps | null = null;
    if (hasTexture(m) && !glass && !water) {
      const key = textureKey(m);
      let p = shot.get(key);
      if (!p) shot.set(key, (p = pictures(m).then((s) => s && { colour: texture(s.colour, m.name), relief: texture(s.relief, `${m.name}, relief`), rough: texture(s.rough, `${m.name}, roughness`) })));
      t = await p;
    }
    materials.push({
      name: m.name,
      pbrMetallicRoughness: {
        baseColorFactor: [...(t ? [1, 1, 1] : colour), glass ? 0.25 : water ? 0.75 : 1], metallicFactor: m.metalness, roughnessFactor: t ? 1 : m.roughness,
        ...(t ? { baseColorTexture: { index: t.colour }, metallicRoughnessTexture: { index: t.rough } } : {}),
      },
      ...(t ? { normalTexture: { index: t.relief } } : {}),
      ...(glass || water ? { alphaMode: 'BLEND' } : {}),
      ...(glass || m.pattern === 'leaf' ? { doubleSided: true } : {}),
    });
    known.set(ref, materials.length - 1);
    return materials.length - 1;
  };

  /** Place on the picture of a surface, turned and sized as the design says. */
  const placed = (uvs: Float32Array, m: Material): Float32Array => {
    const k = UNIT_PATTERNS.has(m.pattern) ? 1 : 1 / (m.scale || 1);
    const a = ((m.rotation ?? 0) * Math.PI) / 180;
    const [c, s] = [Math.cos(a) * k, Math.sin(a) * k];
    const out = new Float32Array(uvs.length);
    for (let i = 0; i < uvs.length; i += 2) {
      out[i] = uvs[i]! * c - uvs[i + 1]! * s;
      out[i + 1] = uvs[i]! * s + uvs[i + 1]! * c;
    }
    return out;
  };

  const primitive = async (parts: readonly MeshPart[], ref: MaterialRef): Promise<object | null> => {
    const join = (f: (p: MeshPart) => Float32Array): Float32Array => {
      if (parts.length === 1) return f(parts[0]!);
      const all = parts.map(f);
      const out = new Float32Array(all.reduce((n, x) => n + x.length, 0));
      let o = 0;
      for (const x of all) {
        out.set(x, o);
        o += x.length;
      }
      return out;
    };
    const indices = new Uint32Array(parts.reduce((n, p) => n + p.indices.length, 0));
    if (!indices.length) return null;
    let [o, base] = [0, 0];
    for (const p of parts) {
      for (const i of p.indices) indices[o++] = i + base;
      base += p.positions.length / 3;
    }
    accessors.push({ bufferView: view(raw(indices), 34963), componentType: UINT, count: indices.length, type: 'SCALAR' });
    const at = accessors.length - 1;
    const m = material(ref, project);
    return { attributes: { POSITION: floats(join((p) => p.positions), 3, true), NORMAL: floats(join((p) => p.normals), 3), TEXCOORD_0: floats(placed(join((p) => p.uvs), m), 2) }, indices: at, material: await surface(ref) };
  };

  // Things on one floor are together, in groups that can be switched off.
  const nodes: { name: string; mesh?: number; matrix?: number[]; children?: number[] }[] = [];
  const meshes: object[] = [];
  const add = (name: string, more: { mesh?: number; matrix?: number[] } = {}, under?: number): number => {
    nodes.push({ name, ...more });
    if (under !== undefined) (nodes[under]!.children ??= []).push(nodes.length - 1);
    return nodes.length - 1;
  };
  const root = add(project.name);
  const floors = new Map<string, number>();
  const groups = new Map<string, number>();
  const groupOf = (levelId: Id | null, cls: PartClass): number => {
    const outdoors = cls === 'site' || cls === 'water' || !levelId;
    const floor = outdoors ? 'Outside' : (ctx.levels.find((l) => l.id === levelId)?.name ?? 'House');
    if (!floors.has(floor)) floors.set(floor, add(floor, {}, root));
    const name = NAMES[cls] ?? 'Other';
    const key = `${floor}|${name}`;
    if (!groups.has(key)) groups.set(key, add(name, {}, floors.get(floor)));
    return groups.get(key)!;
  };

  const left = new Set<PartClass>(['context', 'structure']);
  const batches = new Map<string, { group: number; ref: MaterialRef; parts: MeshPart[] }>();
  for (const c of chunks) for (const p of c.parts) {
    if (left.has(p.cls)) continue;
    const group = groupOf(p.levelId, p.cls);
    const key = `${group}|${p.material}`;
    const b = batches.get(key);
    if (b) b.parts.push(p.mesh);
    else batches.set(key, { group, ref: p.material, parts: [p.mesh] });
  }
  for (const b of batches.values()) {
    const p = await primitive(b.parts, b.ref);
    if (!p) continue;
    const { name } = material(b.ref, project);
    meshes.push({ name, primitives: [p] });
    add(name, { mesh: meshes.length - 1 }, b.group);
  }
  // Pieces that are alike share their triangles.
  const shared = new Map<string, number>();
  for (const c of chunks) for (const i of c.instances) {
    if (left.has(i.cls)) continue;
    const refs = i.parts.map((p) => i.materials[p.slot] ?? 'plastic-white');
    const key = `${i.key}|${refs.join('|')}`;
    const e = i.entityId ? project.entities[i.entityId] : undefined;
    const name = (e && 'name' in e && e.name) || (e?.kind === 'item' ? itemDef(e.type)?.name : e?.kind === 'opening' ? (e.type === 'window' ? 'Window' : 'Door') : undefined) || NAMES[i.cls] || 'Piece';
    let mesh = shared.get(key);
    if (mesh === undefined) {
      const primitives = [];
      for (const [n, p] of i.parts.entries()) {
        const made = await primitive([p], refs[n]!);
        if (made) primitives.push(made);
      }
      if (!primitives.length) continue;
      meshes.push({ name, primitives });
      mesh = meshes.length - 1;
      shared.set(key, mesh);
    }
    add(name, { mesh, matrix: [...i.matrix] }, groupOf(i.levelId, i.cls));
  }

  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0', generator: 'House Design Studio' }, scene: 0, scenes: [{ name: project.name, nodes: [root] }], nodes, meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: length }],
    ...(images.length ? { images, textures, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }] } : {}),
  }));
  const text = Math.ceil(json.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + text + 8 + length);
  const head = new DataView(out.buffer);
  for (const [at, v] of [[0, 0x46546c67], [4, 2], [8, out.length], [12, text], [16, 0x4e4f534a], [20 + text, length], [24 + text, 0x004e4942]] as const) head.setUint32(at, v, true);
  out.fill(0x20, 20, 20 + text);
  out.set(json, 20);
  let o = 28 + text;
  for (const b of blobs) {
    out.set(b, o);
    o += b.length;
  }
  return out;
}
