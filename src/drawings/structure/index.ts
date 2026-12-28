import type { HouseContext } from '@/build/house';
import type { Box2 } from '@/geometry/polygon';
import type { Body } from '../paper';
import { detailSheet } from './details';
import { type StructureFacts, floorTitle, hasFrame, structureFacts } from './facts';
import { notesSheet } from './notes';
import { type PlanLook, footingKey, footingPlan, framingKey, framingPlan, slabBarKey, slabBarPlan } from './plans';
import { barSheets, beamSheets, columnSheets, slabFootingSheets } from './schedules';

export { hasFrame } from './facts';

export interface StructureSheet {
  id: string;
  number: string;
  title: string;
  make: () => Body;
}

/** The structural sheets of a house, once it has columns and beams. */
export function structureSheets(house: HouseContext, area: Box2, look: PlanLook): StructureSheet[] {
  if (!hasFrame(house)) return [];
  const f = structureFacts(house);
  const out: StructureSheet[] = [];
  const notes = [
    look.units === 'imperial' ? 'Sizes are in feet and inches, bars in millimetres.' : 'Distances are in metres. Sizes of members, bars and their spacing are in millimetres.',
    'Preliminary. A structural engineer has to check and sign these drawings before work starts.',
  ];
  const add = (id: string, number: string, title: string, make: () => Body): void => { out.push({ id: `s-${id}`, number, title, make: () => ({ notes, ...make() }) }); };
  const floors = f.ctx.levels.map((_l, i) => i + 1);
  add('notes', 'S-01', 'About the structure', () => notesSheet(f, look));
  add('footings', 'S-02', 'Columns and footings', () => ({ north: true, views: [footingPlan(f, look)], keys: () => [footingKey(f, look)] }));
  if (f.result.beams.some((b) => b.floor === 0)) add('frame-0', 'S-11', 'Ground beams', () => ({ north: true, views: [framingPlan(f, 0, look)], keys: () => [framingKey(f, 0, look)] }));
  for (const n of floors) add(`frame-${n}`, `S-1${n + 1}`, `${floorTitle(f.ctx, n)} beams and slabs`, () => ({ north: true, views: [framingPlan(f, n, look)], keys: () => [framingKey(f, n, look)] }));
  for (const n of floors) if (f.result.slabs.some((s) => s.floor === n)) add(`slab-${n}`, `S-2${n}`, `${floorTitle(f.ctx, n)} slab bars`, () => ({ north: true, views: [slabBarPlan(f, n, look)], keys: () => [slabBarKey(f, n, look)] }));
  // Every kind begins at a new ten, further on where a big house needs more than nine sheets of one kind.
  let ten = 3;
  const list = (id: string, title: string, pages: (() => Body)[]): void => {
    pages.forEach((make, i) => add(`${id}-${i + 1}`, `S-${ten * 10 + 1 + i}`, pages.length > 1 ? `${title} ${i + 1}` : title, make));
    ten += Math.max(1, Math.ceil(pages.length / 9));
  };
  list('columns', 'Column schedule', columnSheets(f, area, look));
  list('beams', 'Beam schedule', beamSheets(f, area, look));
  slabFootingSheets(f, area, look).forEach((s, i) => add(`slabs-${i + 1}`, `S-${ten * 10 + 1 + i}`, s.title, s.make));
  ten++;
  const details = detailSheet(f, look);
  if (details) add('details', `S-${ten * 10 + 1}`, 'How the bars lie', () => details);
  ten++;
  list('bars', 'Bars to cut and bend', barSheets(f, area, look));
  return out;
}

export type { StructureFacts };
