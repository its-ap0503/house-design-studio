import type { Level, UnitSystem } from '@/model/types';
import { formatLength } from '@/model/units';
import type { AnyDesign, StructureResult } from '@/structure/analyse';

/** Millimetres, or inches where those are used. */
export const small = (m: number, units: UnitSystem): string => (units === 'imperial' ? `${Math.round((m / 0.0254) * 2) / 2} in` : `${Math.round(m * 1000)} mm`);

/** Size of a member in a few characters. */
export function sizeText(d: AnyDesign, units: UnitSystem): string {
  const n = (m: number): string => (units === 'imperial' ? `${Math.round((m / 0.0254) * 2) / 2}″` : String(Math.round(m * 1000)));
  if (d.kind === 'slab') return small(d.thickness, units);
  if (d.kind === 'footing') return `${formatLength(d.width, units, { bare: true })} × ${formatLength(d.length, units)}`;
  if (d.section) return d.section;
  if (d.kind === 'column' && d.shape === 'round') return `Ø ${small(d.width, units)}`;
  return `${n(d.width)} × ${n(d.depth)}`;
}

export const KINDS = { column: 'Column', beam: 'Beam', slab: 'Slab', footing: 'Footing' } as const;

/** Where a member is: the storey of a column, or the floor that a beam or slab carries. */
export function whereText(d: AnyDesign, levels: readonly Level[]): string {
  if (d.kind === 'footing') return 'Below the ground';
  if (d.kind === 'column') return levels[d.level]?.name ?? '';
  if (d.floor === 0) return 'Along the ground, under the walls';
  return d.floor < levels.length ? `Carries the ${levels[d.floor]!.name.toLowerCase()}` : 'Carries the roof';
}

/** Name of a floor for the filter and the lists. */
export const floorName = (floor: number, levels: readonly Level[]): string => (floor === 0 ? 'Ground beams' : floor < levels.length ? `Under the ${levels[floor]!.name.toLowerCase()}` : 'Under the roof');

export const allDesigns = (r: StructureResult): AnyDesign[] => [...r.columns, ...r.beams, ...r.slabs, ...r.footings];

export const kNText = (x: number): string => `${x < 10 ? x.toFixed(1) : Math.round(x).toLocaleString('en-IN')} kN`;
/** Weight in tonnes, which most people can picture. */
export const tonnes = (kN: number): string => { const t = kN / 9.81; return `${t < 10 ? t.toFixed(1) : Math.round(t).toLocaleString('en-IN')} t`; };
