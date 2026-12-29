import type { Id, MaterialRef, Vec2, Vec3 } from '@/model/types';
import { MeshBuilder, type MeshPart } from './mesh';

/** What a piece of geometry is, so views can hide or cut it. */
export type PartClass =
  | 'wall' | 'cap' | 'floor' | 'ceiling' | 'slab' | 'roof' | 'opening' | 'stair' | 'railing' | 'column' | 'structure' | 'site' | 'water' | 'context'
  | 'item' | 'light';

/** Triangles of one material that belong to one entity. */
export interface BuiltPart {
  entityId: Id | null;
  levelId: Id | null;
  cls: PartClass;
  material: MaterialRef;
  /** Room the surface faces, for finishes dropped onto walls. */
  space?: string;
  /** Side of the wall for wall faces. */
  side?: 'left' | 'right' | 'cap';
  mesh: MeshPart;
}

/** One placed copy of shared geometry. */
export interface BuiltInstance {
  /** Geometry key: equal keys share triangles. */
  key: string;
  entityId: Id | null;
  levelId: Id | null;
  cls: PartClass;
  parts: readonly MeshPart[];
  /** Column-major 4x4 matrix. */
  matrix: number[];
  materials: Record<string, MaterialRef>;
}

export interface BuiltLight {
  entityId: Id | null;
  levelId: Id | null;
  position: Vec3;
  /** Direction for spots; omitted for lamps that shine all round. */
  direction?: Vec3;
  lumens: number;
  kelvin: number;
  on: boolean;
}

/** A group of geometry that is rebuilt together. Unchanged groups keep their identity between builds. */
export interface Chunk {
  id: string;
  parts: BuiltPart[];
  instances: BuiltInstance[];
  lights: BuiltLight[];
}

type PartInfo = Omit<BuiltPart, 'mesh'>;

/** Hands out one mesh builder per combination of entity, class, material and room. */
export class PartSet {
  private map = new Map<string, { info: PartInfo; mesh: MeshBuilder }>();
  readonly lights: BuiltLight[] = [];
  readonly instances: BuiltInstance[] = [];

  constructor(private readonly levelId: Id | null) {}

  mesh(cls: PartClass, material: MaterialRef, entityId: Id | null = null, extra: { space?: string; side?: BuiltPart['side'] } = {}): MeshBuilder {
    const key = `${cls}|${material}|${entityId ?? ''}|${extra.space ?? ''}|${extra.side ?? ''}`;
    let hit = this.map.get(key);
    if (!hit) {
      hit = { info: { cls, material, entityId, levelId: this.levelId, ...extra }, mesh: new MeshBuilder('main') };
      this.map.set(key, hit);
    }
    return hit.mesh;
  }

  /** Adds everything from a builder with named slots. `space` is the room it stands in, where the builder knows it. */
  add(cls: PartClass, entityId: Id | null, b: MeshBuilder, materials: Record<string, MaterialRef>, space?: string): void {
    for (const part of b.finish()) this.extra.push({ cls, entityId, levelId: this.levelId, material: materials[part.slot] ?? 'plastic-white', ...(space === undefined ? {} : { space }), mesh: part });
  }

  private extra: BuiltPart[] = [];

  finish(id: string): Chunk {
    const parts: BuiltPart[] = [...this.extra];
    for (const { info, mesh } of this.map.values()) for (const m of mesh.finish()) parts.push({ ...info, mesh: m });
    return { id, parts, instances: this.instances, lights: this.lights };
  }
}

/** Horizontal face over a plan region at height y. */
export function flat(b: MeshBuilder, outer: readonly Vec2[], holes: readonly (readonly Vec2[])[], y: number, up: boolean, uv?: (p: Vec2) => Vec2): void {
  b.face(outer, holes, (p) => [p.x, y, -p.y], [0, up ? 1 : -1, 0], uv);
}

/** Matrix for an object standing at a plan point, turned about the vertical axis. */
export function placement(p: Vec2, y: number, rotationDeg: number, mirrored = false): number[] {
  const a = (rotationDeg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const m = mirrored ? -1 : 1;
  return [c * m, 0, -s * m, 0, 0, 1, 0, 0, s, 0, c, 0, p.x, y, -p.y, 1];
}
