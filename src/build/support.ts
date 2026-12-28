import { levelGeom } from '@/geometry/level';
import { pointInRegion, pointInRing } from '@/geometry/polygon';
import type { Entity, Id, Level, Project, Slab, SlabUse, Vec2 } from '@/model/types';

/** Surfaces that lie on the ground: their `top` is measured from ground level, not from the floor. */
export const GROUND_USES: ReadonlySet<SlabUse> = new Set(['paving', 'driveway', 'lawn', 'bed', 'gravel', 'pool', 'pond']);

export const lowestLevel = (project: Project): Level => project.levels.reduce((a, b) => (b.elevation < a.elevation ? b : a), project.levels[0]!);

/** Height of the walking surface of a slab above ground level. */
export function slabTop(project: Project, s: Slab): number {
  if (GROUND_USES.has(s.use)) return s.top;
  const level = project.levels.find((l) => l.id === s.levelId) ?? project.levels[0]!;
  return level.elevation + s.top;
}

const slabCache = new WeakMap<Record<Id, Entity>, Map<Id, Slab[]>>();

export function slabsOn(project: Project, levelId: Id): Slab[] {
  let byLevel = slabCache.get(project.entities);
  if (!byLevel) {
    byLevel = new Map();
    for (const id in project.entities) {
      const e = project.entities[id]!;
      if (e.kind !== 'slab') continue;
      const list = byLevel.get(e.levelId);
      if (list) list.push(e);
      else byLevel.set(e.levelId, [e]);
    }
    slabCache.set(project.entities, byLevel);
  }
  return byLevel.get(levelId) ?? [];
}

/** Height something stands at when put down at a point on a level: floor, balcony, paving or bare ground. */
export function supportHeight(project: Project, levelId: Id, p: Vec2): number {
  const level = project.levels.find((l) => l.id === levelId) ?? project.levels[0]!;
  const geom = levelGeom(project, level.id);
  if (geom.footprint.some((r) => pointInRegion(p, r))) return level.elevation;
  let best: number | null = null;
  for (const s of slabsOn(project, level.id)) {
    if (s.use === 'canopy' || s.hidden || !pointInRing(p, s.polygon)) continue;
    const top = s.use === 'pool' || s.use === 'pond' ? -(s.depth ?? 1.4) : slabTop(project, s);
    if (best === null || top > best) best = top;
  }
  if (best !== null) return best;
  return level.id === lowestLevel(project).id ? 0 : level.elevation;
}
