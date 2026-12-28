import { idSequence } from './ids';
import type {
  Column, Entity, EntityKind, EntityOf, Id, Item, Opening, OpeningType, Project, Railing, Roof, Room, RoomType, Slab, SlabUse, Stair, Vec2, Vec3, Wall,
  WallRole,
} from './types';

type Extra<T, K extends keyof T> = Partial<Omit<T, K | 'kind' | 'id'>>;

export const WALL_DEFAULTS: Record<WallRole, { thickness: number; assembly: string; structural: boolean }> = {
  exterior: { thickness: 0.23, assembly: 'brick-230', structural: true },
  interior: { thickness: 0.23, assembly: 'brick-230', structural: true },
  partition: { thickness: 0.115, assembly: 'brick-115', structural: false },
  glass: { thickness: 0.1, assembly: 'glass-double', structural: false },
  parapet: { thickness: 0.115, assembly: 'brick-115', structural: false },
  divider: { thickness: 0.02, assembly: 'stud-100', structural: false },
};

/** Fluent way to put a project together in code: generated designs, templates and tests use it. */
export class Draft {
  private readonly next: (kind?: string) => Id;

  constructor(readonly project: Project, prefix = 'd') {
    this.next = idSequence(prefix);
  }

  /** A new id, for things made elsewhere. */
  id(kind = 'i'): Id {
    return this.next(kind);
  }

  add<K extends EntityKind>(kind: K, data: Omit<EntityOf<K>, 'id' | 'kind'>): EntityOf<K> {
    const e = { ...data, kind, id: this.next(kind[0]) } as unknown as EntityOf<K>;
    this.project.entities[e.id] = e as Entity;
    return e;
  }

  wall(levelId: Id, a: Vec2, b: Vec2, role: WallRole = 'exterior', extra: Extra<Wall, 'a' | 'b' | 'role' | 'levelId'> = {}): Wall {
    return this.add('wall', { levelId, a, b, role, ...WALL_DEFAULTS[role], ...extra });
  }

  /** Walls all the way round an outline, in order. */
  ring(levelId: Id, pts: readonly Vec2[], role: WallRole = 'exterior', extra: Extra<Wall, 'a' | 'b' | 'role' | 'levelId'> = {}): Wall[] {
    return pts.map((p, i) => this.wall(levelId, p, pts[(i + 1) % pts.length]!, role, extra));
  }

  opening(wall: Wall, t: number, type: OpeningType, style: string, width: number, height: number, sill = 0, extra: Extra<Opening, 'wallId' | 't' | 'levelId'> = {}): Opening {
    return this.add('opening', { levelId: wall.levelId, wallId: wall.id, t, type, style, width, height, sill, ...extra });
  }

  room(levelId: Id, seed: Vec2, name: string, roomType: RoomType, finishes: Pick<Room, 'floor' | 'wall' | 'ceiling'>, extra: Extra<Room, 'seed' | 'name' | 'roomType' | 'levelId'> = {}): Room {
    return this.add('room', { levelId, seed, name, roomType, ...finishes, ...extra });
  }

  item(levelId: Id, type: string, position: Vec2, rotation: number, size: Vec3, extra: Extra<Item, 'type' | 'position' | 'rotation' | 'size' | 'levelId'> = {}): Item {
    return this.add('item', { levelId, type, position, rotation, size, z: 0, ...extra });
  }

  slab(levelId: Id, polygon: Vec2[], use: SlabUse, material: string, extra: Extra<Slab, 'polygon' | 'use' | 'material' | 'levelId'> = {}): Slab {
    return this.add('slab', { levelId, polygon, use, material, thickness: 0.12, top: 0, ...extra });
  }

  roof(levelId: Id, polygon: Vec2[], style: Roof['style'], material: string, extra: Extra<Roof, 'polygon' | 'style' | 'material' | 'levelId'> = {}): Roof {
    return this.add('roof', { levelId, polygon, style, material, pitch: 28, overhang: 0.6, thickness: 0.12, ...extra });
  }

  stair(levelId: Id, position: Vec2, rotation: number, extra: Extra<Stair, 'position' | 'rotation' | 'levelId'> = {}): Stair {
    return this.add('stair', {
      levelId, position, rotation, shape: 'straight', width: 1, steps: 19, tread: 0.27, turn: 'left', structure: 'solid', railing: 'glass',
      treadMaterial: 'oak', riserMaterial: 'paint:#f2efe8:satin', ...extra,
    });
  }

  column(levelId: Id, position: Vec2, extra: Extra<Column, 'position' | 'levelId'> = {}): Column {
    return this.add('column', { levelId, position, shape: 'rect', width: 0.23, depth: 0.3, rotation: 0, ...extra });
  }

  railing(levelId: Id, path: Vec2[], use: Railing['use'], style: Railing['style'], height: number, extra: Extra<Railing, 'path' | 'use' | 'style' | 'height' | 'levelId'> = {}): Railing {
    return this.add('railing', { levelId, path, use, style, height, ...extra });
  }
}
