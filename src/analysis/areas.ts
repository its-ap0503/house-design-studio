import type { HouseContext } from '@/build/house';
import { type Region, bounds, ccw, intersect, region, regionArea, ringArea, subtract, unionRegions } from '@/geometry/polygon';
import type { Id } from '@/model/types';

const total = (list: readonly Region[]): number => list.reduce((s, r) => s + regionArea(r), 0);

export interface FloorAreas {
  levelId: Id;
  name: string;
  /** Everything inside the outer face of the outside walls, without open courts and double-height voids. */
  builtUp: number;
  /** Floor inside the outside walls, with the thin walls between rooms, as RERA counts it. */
  carpet: number;
  /** Net floor of the rooms themselves. */
  rooms: number;
  /** Balconies, porches and decks. */
  open: number;
}

export interface HouseAreas {
  floors: FloorAreas[];
  builtUp: number;
  carpet: number;
  rooms: number;
  open: number;
  plot: number;
  /** Share of the plot that is built on. */
  coverage: number;
  /** Floor area ratio: built-up area of all floors over the plot. */
  far: number;
  /** Widest extent of the house in plan, m. */
  width: number;
  depth: number;
}

/** Floor areas the way they are asked for in plans and permits. */
export function houseAreas(ctx: Pick<HouseContext, 'project' | 'geoms' | 'byKind' | 'voids'>): HouseAreas {
  const { project, geoms, byKind } = ctx;
  const floors = geoms.map((g, i): FloorAreas => {
    // Stairs stay counted; only what is open to the sky or to the floor below is left out.
    const gone = g.rooms.filter((r) => r.room?.open).map((r) => r.region);
    const plate = gone.length ? subtract(g.footprint, gone) : g.footprint;
    const outer = unionRegions([...g.walls.values()].filter((w) => (w.wall.role === 'exterior' || w.wall.role === 'glass') && !w.wall.hidden).map((w) => region(ccw(w.outline))));
    const open = byKind.slab.filter((s) => !s.hidden && s.levelId === g.level.id && ['balcony', 'porch', 'deck'].includes(s.use)).map((s) => region(ccw(s.polygon), s.holes));
    return {
      levelId: g.level.id,
      name: g.level.name,
      builtUp: total(plate),
      carpet: total(plate) - (outer.length ? total(intersect(outer, plate)) : 0),
      rooms: g.rooms.reduce((s, r) => s + (r.room?.open ? 0 : r.area), 0),
      open: open.length ? total(i === 0 ? subtract(unionRegions(open), g.footprint) : unionRegions(open)) : 0,
    };
  });
  const sum = (k: 'builtUp' | 'carpet' | 'rooms' | 'open'): number => floors.reduce((s, f) => s + f[k], 0);
  const plot = ringArea(project.site.boundary);
  const pts = geoms.flatMap((g) => g.footprint.flatMap((r) => r.outer));
  const b = pts.length ? bounds(pts) : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const ground = geoms.length ? total(unionRegions(geoms.flatMap((g) => g.footprint))) : 0;
  return { floors, builtUp: sum('builtUp'), carpet: sum('carpet'), rooms: sum('rooms'), open: sum('open'), plot, coverage: plot ? ground / plot : 0, far: plot ? sum('builtUp') / plot : 0, width: b.maxX - b.minX, depth: b.maxY - b.minY };
}
