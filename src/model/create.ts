import { comfortableStair } from '@/build/stairs';
import { SERVICES } from '@/drawings/services';
import { defaultItem, itemDef } from '@/catalog/items';
import { openingStyle } from '@/catalog/openings';
import { WALL_DEFAULTS } from './draft';
import { newId } from './ids';
import type {
  Beam, Column, Dimension, Footing, Id, Item, Opening, Project, Railing, Roof, RoofStyle, SectionLine, ServicePoint, ServiceType, Slab, SlabUse, Stair, StairShape,
  TextNote, Vec2, Vec3, Wall, WallRole,
} from './types';

/* New entities with sensible values. The plan, the 3D view and the panels all put things down through here. */

export const newWall = (levelId: Id, a: Vec2, b: Vec2, role: WallRole, extra: Partial<Wall> = {}): Wall => ({
  id: newId('w'), kind: 'wall', levelId, a, b, role, ...WALL_DEFAULTS[role], ...(role === 'parapet' ? { height: 1 } : {}), ...extra,
});

export function newOpening(wall: Wall, t: number, style: string, extra: Partial<Opening> = {}): Opening {
  const s = openingStyle(style);
  return { id: newId('o'), kind: 'opening', levelId: wall.levelId, wallId: wall.id, t, type: s.type, style, width: s.width, height: s.height, sill: s.sill, ...extra };
}

export function newItem(levelId: Id, type: string, position: Vec2, rotation = 0, extra: Partial<Item> = {}): Item {
  const d = defaultItem(type);
  return {
    id: newId('i'), kind: 'item', levelId, type, position, rotation, size: [...(extra.size ?? d.size)] as Vec3, z: d.z, ...(d.light ? { light: { ...d.light } } : {}),
    ...Object.fromEntries(Object.entries(extra).filter(([, v]) => v !== undefined)),
  } as Item;
}

export const SLAB_DEFAULTS: Record<SlabUse, Pick<Slab, 'thickness' | 'top' | 'material'> & Partial<Slab> & { label: string }> = {
  floor: { label: 'Floor slab', thickness: 0.15, top: 0, material: 'tile-ivory' },
  balcony: { label: 'Balcony', thickness: 0.14, top: -0.02, material: 'deck-teak', railing: 'glass' },
  porch: { label: 'Porch', thickness: 0.45, top: -0.05, material: 'kota' },
  deck: { label: 'Timber deck', thickness: 0.12, top: -0.05, material: 'deck-teak' },
  paving: { label: 'Paving', thickness: 0.08, top: 0.04, material: 'paver-sand' },
  driveway: { label: 'Driveway', thickness: 0.1, top: 0.03, material: 'paver-grey' },
  lawn: { label: 'Lawn', thickness: 0.05, top: 0.02, material: 'lawn' },
  bed: { label: 'Planting bed', thickness: 0.2, top: 0.1, material: 'mulch', edge: 'granite-grey' },
  gravel: { label: 'Gravel', thickness: 0.05, top: 0.02, material: 'gravel-golden' },
  pool: { label: 'Swimming pool', thickness: 0.2, top: 0.05, material: 'mosaic-aqua', edge: 'travertine', depth: 1.4 },
  pond: { label: 'Pond', thickness: 0.15, top: 0.03, material: 'slate', edge: 'stone-basalt', depth: 0.5 },
  canopy: { label: 'Canopy', thickness: 0.12, top: 2.7, material: 'paint:#eceae4:satin' },
};

export function newSlab(levelId: Id, polygon: Vec2[], use: SlabUse, extra: Partial<Slab> = {}): Slab {
  const { label, ...d } = SLAB_DEFAULTS[use];
  void label;
  return { id: newId('s'), kind: 'slab', levelId, polygon, use, ...d, ...extra };
}

export const ROOF_LABELS: Record<RoofStyle, string> = {
  flat: 'Flat terrace', gable: 'Gable', hip: 'Hip', shed: 'Single slope', butterfly: 'Butterfly', mansard: 'Mansard', pyramid: 'Pyramid', barrel: 'Barrel vault',
};

export function newRoof(levelId: Id, polygon: Vec2[], style: RoofStyle, extra: Partial<Roof> = {}): Roof {
  const flat = style === 'flat';
  return {
    id: newId('f'), kind: 'roof', levelId, polygon, style, pitch: flat ? 0 : style === 'shed' || style === 'butterfly' ? 8 : style === 'mansard' ? 65 : 28,
    overhang: flat ? 0.3 : 0.6, thickness: 0.14, material: flat ? 'roof-terrace' : style === 'shed' || style === 'butterfly' || style === 'barrel' ? 'seam-charcoal' : 'tile-clay',
    ...(flat ? { parapet: 1 } : { gutter: true }), ...extra,
  };
}

export const STAIR_LABELS: Record<StairShape, string> = { straight: 'Straight', L: 'L-shaped', U: 'U-shaped', winder: 'Winder', spiral: 'Spiral' };

export function newStair(p: Project, levelId: Id, position: Vec2, rotation: number, shape: StairShape, extra: Partial<Stair> = {}): Stair {
  const rise = p.levels.find((l) => l.id === levelId)?.height ?? 3;
  const c = comfortableStair(rise);
  return {
    id: newId('t'), kind: 'stair', levelId, position, rotation, shape, width: shape === 'spiral' ? 0.85 : 1, steps: c.steps, tread: c.tread, turn: 'left', structure: shape === 'spiral' ? 'stringer' : 'solid',
    railing: 'glass', treadMaterial: 'oak', riserMaterial: 'paint:#f2efe8:satin', ...(shape === 'U' ? { well: 0.1 } : {}), ...extra,
  };
}

export const newColumn = (levelId: Id, position: Vec2, shape: Column['shape'], extra: Partial<Column> = {}): Column => ({
  id: newId('c'), kind: 'column', levelId, position, shape, width: shape === 'rect' ? 0.23 : shape === 'round' ? 0.3 : 0.2, depth: shape === 'rect' ? 0.38 : shape === 'round' ? 0.3 : 0.2, rotation: 0, ...extra,
});

export const newBeam = (levelId: Id, a: Vec2, b: Vec2, extra: Partial<Beam> = {}): Beam => ({ id: newId('b'), kind: 'beam', levelId, a, b, width: 0.23, depth: 0.45, shape: 'rect', position: 'top', ...extra });

export const newFooting = (levelId: Id, position: Vec2, extra: Partial<Footing> = {}): Footing => ({
  id: newId('g'), kind: 'footing', levelId, shape: 'pad', position, width: 1.5, length: 1.5, depth: 0.4, founding: 1.5, rotation: 0, ...extra,
});

export function newRailing(levelId: Id, path: Vec2[], use: Railing['use'], extra: Partial<Railing> = {}): Railing {
  const d: Record<Railing['use'], Pick<Railing, 'style' | 'height'> & Partial<Railing>> = {
    railing: { style: 'glass', height: 1.05 },
    fence: { style: 'wood', height: 1.2 },
    boundary: { style: 'metal', height: 1.8, plinth: 0.9, plinthMaterial: 'facade:wall' },
    hedge: { style: 'none', height: 1.1 },
  };
  return { id: newId('l'), kind: 'railing', levelId, path, use, ...d[use], ...extra };
}

export const newDimension = (levelId: Id, a: Vec2, b: Vec2, offset: number): Dimension => ({ id: newId('d'), kind: 'dimension', levelId, a, b, offset });
export const newText = (levelId: Id, position: Vec2, text: string): TextNote => ({ id: newId('n'), kind: 'text', levelId, position, text, size: 2.5, rotation: 0 });
export const newSection = (levelId: Id, a: Vec2, b: Vec2, label: string): SectionLine => ({ id: newId('x'), kind: 'section', levelId, a, b, label });
export const newService = (levelId: Id, type: ServiceType, position: Vec2, rotation = 0): ServicePoint => ({ id: newId('v'), kind: 'service', levelId, type, position, rotation, z: SERVICES[type].z });

/** What an entity is called in lists and headings. */
export function entityName(p: Project, id: Id): string {
  const e = p.entities[id];
  if (!e) return '';
  if (e.name) return e.name;
  switch (e.kind) {
    case 'wall':
      return { exterior: 'Outside wall', interior: 'Inside wall', partition: 'Partition', glass: 'Glass wall', parapet: 'Parapet', divider: 'Room divider' }[e.role];
    case 'opening':
      return openingStyle(e.style).name;
    case 'room':
      return e.name;
    case 'slab':
      return SLAB_DEFAULTS[e.use].label;
    case 'roof':
      return `${ROOF_LABELS[e.style]} roof`;
    case 'stair':
      return `${STAIR_LABELS[e.shape]} stair`;
    case 'column':
      return 'Column';
    case 'beam':
      return 'Beam';
    case 'footing':
      return 'Footing';
    case 'item':
      return itemDef(e.type)?.name ?? 'Piece';
    case 'railing':
      return { railing: 'Railing', fence: 'Fence', boundary: 'Boundary wall', hedge: 'Hedge' }[e.use];
    case 'dimension':
      return 'Dimension';
    case 'text':
      return 'Note';
    case 'section':
      return `Section ${e.label}`;
    case 'underlay':
      return 'Plan image';
    case 'service':
      return SERVICES[e.type].label;
  }
}
