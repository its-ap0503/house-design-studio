import { type HouseContext, openingLook } from '@/build/house';
import { openShare, openingStyle } from '@/catalog/openings';
import type { Id, MaterialRef, Opening, OpeningType } from '@/model/types';

/** All doors or windows of one make: same style, size and finish. */
export interface OpeningKind {
  /** D1, W3, O1. */
  mark: string;
  sample: Opening;
  ids: Id[];
  /** What it is made of, by part. */
  materials: Record<string, MaterialRef>;
}

export interface Marks {
  kinds: OpeningKind[];
  of: Map<Id, string>;
}

const LETTER: Record<OpeningType, string> = { door: 'D', window: 'W', void: 'O' };

/** Gives equal doors and windows the same mark. Entrance doors come first, then big before small. */
export function openingMarks(ctx: Pick<HouseContext, 'project' | 'byKind' | 'geoms'>): Marks {
  const kinds = new Map<string, OpeningKind>();
  const look = (o: Opening): Record<string, string> => { const g = ctx.geoms.find((q) => q.level.id === o.levelId); return g ? openingLook(ctx.project, g, o).materials : {}; };
  const mm = (x: number): number => Math.round(x * 200) * 5;
  for (const o of ctx.byKind.opening) {
    if (o.hidden) continue;
    // Curtains are bought separately, so they do not make another window.
    const finish = Object.entries(look(o)).filter(([slot]) => slot !== 'curtain' && slot !== 'rod').map(([slot, ref]) => `${slot}:${ref}`).join(',');
    const key = [o.type, o.style, mm(o.width), mm(o.height), o.type === 'window' ? mm(o.sill) : 0, o.grille ? 'g' : '', o.type === 'window' && openShare(o) ? 'o' : '', o.type === 'void' ? '' : finish].join('|');
    const hit = kinds.get(key);
    if (hit) hit.ids.push(o.id);
    else kinds.set(key, { mark: '', sample: o, ids: [o.id], materials: look(o) });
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
