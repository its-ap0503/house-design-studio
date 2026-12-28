import { MeshBuilder, type MeshPart } from '@/build/mesh';
import { type Prim, Sketch } from '@/drawings/prims';
import type { Item, MaterialRef, Vec3 } from '@/model/types';
import type { ItemDef, OptionValue, Shape } from './kit';
import { BATH } from './bath';
import { BEDS } from './beds';
import { DECOR, ELECTRONICS, POOJA } from './decor';
import { KITCHEN } from './kitchen';
import { LIGHTING } from './lighting';
import { LEISURE, OUTDOOR, SERVICES } from './outdoor';
import { PLANTS } from './plants';
import { SEATING } from './seating';
import { STORAGE } from './storage';
import { TABLES } from './tables';
import { VEHICLES } from './vehicles';

export type { ItemDef, ItemGroup, OptionDef, OptionValue, Shape } from './kit';

export const ITEMS: readonly ItemDef[] = [...SEATING, ...TABLES, ...BEDS, ...STORAGE, ...KITCHEN, ...BATH, ...LIGHTING, ...DECOR, ...ELECTRONICS, ...POOJA, ...PLANTS, ...OUTDOOR, ...LEISURE, ...SERVICES, ...VEHICLES];

const BY_ID = new Map(ITEMS.map((d) => [d.id, d]));

export const itemDef = (type: string): ItemDef | undefined => BY_ID.get(type);

export function shapeOf(def: ItemDef, item: Pick<Item, 'size' | 'options'>): Shape {
  const opt = (k: string): OptionValue | undefined => item.options?.[k] ?? def.options?.[k]?.value;
  return {
    w: item.size[0],
    d: item.size[1],
    h: item.size[2],
    num: (k) => Number(opt(k) ?? 0),
    str: (k) => String(opt(k) ?? ''),
    on: (k) => Boolean(opt(k)),
  };
}

const round = (x: number): number => Math.round(x * 1000) / 1000;

/** Items that would come out with the same triangles share a key. */
export function itemKey(item: Pick<Item, 'type' | 'size' | 'options'>): string {
  const o = item.options;
  const opts = o ? Object.keys(o).sort().map((k) => `${k}=${String(o[k])}`).join(',') : '';
  return `${item.type}|${item.size.map(round).join('x')}|${opts}`;
}

const cache = new Map<string, readonly MeshPart[]>();
const LIMIT = 1500;

/** Triangles of an item, made once per type, size and options. */
export function itemMesh(item: Pick<Item, 'type' | 'size' | 'options'>): readonly MeshPart[] {
  const key = itemKey(item);
  let parts = cache.get(key);
  if (!parts) {
    const def = itemDef(item.type);
    const b = new MeshBuilder();
    if (def) def.build(b, shapeOf(def, item));
    else b.box(0, 0, 0, item.size[0], item.size[2], item.size[1]);
    parts = b.finish();
    if (cache.size >= LIMIT) for (const k of [...cache.keys()].slice(0, LIMIT / 4)) cache.delete(k);
    cache.set(key, parts);
  }
  return parts;
}

export function itemMaterials(item: Pick<Item, 'type' | 'materials'>): Record<string, MaterialRef> {
  return { ...itemDef(item.type)?.materials, ...item.materials };
}

/** Plan symbol of an item in its own frame. */
export function itemSymbol(item: Pick<Item, 'type' | 'size' | 'options'>): Prim[] {
  const def = itemDef(item.type);
  const k = new Sketch({ layer: 'furniture', weight: 0.2 });
  if (def) def.plan(k, shapeOf(def, item));
  else k.rect(0, 0, item.size[0], item.size[1]);
  return k.prims;
}

/** New item of a type with its default size and height. */
export function defaultItem(type: string): { size: Vec3; z: number; light?: Item['light'] } {
  const d = itemDef(type);
  return { size: d ? [...d.size] : [0.5, 0.5, 0.5], z: d?.z ?? 0, light: d?.light ? { on: true, ...d.light } : undefined };
}
