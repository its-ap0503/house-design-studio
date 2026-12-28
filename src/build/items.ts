import { itemDef, itemKey, itemMaterials, itemMesh } from '@/catalog/items';
import { type HouseContext, resolveRef } from './house';
import { type Chunk, PartSet, placement } from './parts';
import { supportHeight } from './support';
import type { Item } from '@/model/types';

/** Height of an item's origin above ground level. */
export function itemHeight(ctx: Pick<HouseContext, 'project' | 'levels' | 'geoms'>, item: Item): number {
  const def = itemDef(item.type);
  if (def?.mount === 'ceiling') {
    const i = ctx.levels.findIndex((l) => l.id === item.levelId);
    const level = ctx.levels[i] ?? ctx.levels[0]!;
    // Hung items are placed by their distance below the ceiling: z = 0 touches it.
    return level.elevation + (ctx.geoms[i]?.clearHeight ?? level.height) - item.size[2] - item.z;
  }
  return supportHeight(ctx.project, item.levelId, item.position) + item.z;
}

export function buildItem(ctx: HouseContext, item: Item): Chunk {
  const set = new PartSet(item.levelId);
  const y = itemHeight(ctx, item);
  const materials = itemMaterials(item);
  for (const k of Object.keys(materials)) materials[k] = resolveRef(ctx.project, materials[k]!);
  set.instances.push({
    key: itemKey(item),
    entityId: item.id,
    levelId: item.levelId,
    cls: 'item',
    parts: itemMesh(item),
    matrix: placement(item.position, y, item.rotation, item.mirrored),
    materials,
  });
  if (item.light) {
    set.lights.push({
      entityId: item.id,
      levelId: item.levelId,
      position: [item.position.x, y + item.size[2] * 0.6, -item.position.y],
      lumens: item.light.lumens,
      kelvin: item.light.kelvin,
      on: item.light.on,
    });
  }
  return set.finish(item.id);
}
