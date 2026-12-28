import { type HouseContext, resolveRef } from '@/build/house';
import { openShare, openingMaterials, openingStyle } from '@/catalog/openings';
import type { Id, Opening, OpeningType } from '@/model/types';

/** All doors or windows of one make: same style, size and finish. */
export interface OpeningKind {
  /** D1, W3, O1. */
  mark: string;
  sample: Opening;
  ids: Id[];
}

export interface Marks {
  kinds: OpeningKind[];
  of: Map<Id, string>;
}

const LETTER: Record<OpeningType, string> = { door: 'D', window: 'W', void: 'O' };

/** Gives equal doors and windows the same mark. Entrance doors come first, then big before small. */
export function openingMarks(ctx: Pick<HouseContext, 'project' | 'byKind'>): Marks {
  const kinds = new Map<string, OpeningKind>();
  const mm = (x: number): number => Math.round(x * 200) * 5;
  for (const o of ctx.byKind.opening) {
    if (o.hidden) continue;
    const finish = Object.entries(openingMaterials(o)).map(([slot, ref]) => `${slot}:${resolveRef(ctx.project, ref)}`).join(',');
    const key = [o.type, o.style, mm(o.width), mm(o.height), o.type === 'window' ? mm(o.sill) : 0, o.grille ? 'g' : '', o.type === 'window' && openShare(o) ? 'o' : '', o.type === 'void' ? '' : finish].join('|');
    const hit = kinds.get(key);
    if (hit) hit.ids.push(o.id);
    else kinds.set(key, { mark: '', sample: o, ids: [o.id] });
  }
  const first = (o: Opening): number => (openingStyle(o.style).id.startsWith('main') || o.style === 'pivot' ? 0 : openingStyle(o.style).group === 'Garage doors' ? 2 : 1);
  const order: OpeningType[] = ['door', 'window', 'void'];
  const list = [...kinds.values()].sort((a, b) => order.indexOf(a.sample.type) - order.indexOf(b.sample.type) || first(a.sample) - first(b.sample) || b.sample.width * b.sample.height - a.sample.width * a.sample.height || a.sample.style.localeCompare(b.sample.style));
  const count: Record<string, number> = {};
  const of = new Map<Id, string>();
  for (const k of list) {
    const l = LETTER[k.sample.type];
    k.mark = `${l}${(count[l] = (count[l] ?? 0) + 1)}`;
    for (const id of k.ids) of.set(id, k.mark);
  }
  return { kinds: list, of };
}
