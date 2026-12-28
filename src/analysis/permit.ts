import type { HouseContext } from '@/build/house';
import { buildingLine } from '@/build/site';
import { ccw, offsetRegions, region, regionArea, subtract, unionRegions } from '@/geometry/polygon';
import type { Project } from '@/model/types';
import { formatArea, formatLength } from '@/model/units';
import type { HouseAreas } from './areas';
import type { Finding } from './findings';

/* What a town usually allows on a plot. Every town has its own numbers, so the user can put them in. */

export interface PermitResult {
  far: number;
  farMost: number;
  coverage: number;
  coverageMost: number;
  height: number;
  heightMost: number;
  /** House outside the building line, m2. */
  over: number;
  /** The limits are the user's own, not the usual ones. */
  own: boolean;
}

/** Usual limits for a house on a plot of this size in an Indian town, until the user puts in those of theirs. */
export function usualLimits(plot: number): { far: number; coverage: number; height: number } {
  return { far: plot < 100 ? 3 : plot < 300 ? 2.4 : plot < 750 ? 2 : 1.5, coverage: plot < 100 ? 0.8 : plot < 300 ? 0.7 : plot < 750 ? 0.6 : 0.5, height: 15 };
}

/** Height of the walls above the ground, without pitched roofs and parapets, m. */
export const houseHeight = (p: Project): number => p.levels.reduce((h, l) => Math.max(h, l.elevation + l.height), 0);

export function housePermit(ctx: HouseContext, a: HouseAreas): PermitResult {
  const { project, geoms } = ctx;
  const usual = usualLimits(a.plot);
  const own = project.settings.limits ?? {};
  const print = unionRegions(geoms.flatMap((g) => g.footprint));
  // Plaster and rounding do not count.
  const line = offsetRegions([region(ccw(buildingLine(project.site)))], 0.03);
  const over = print.length ? subtract(print, line).reduce((s, r) => s + regionArea(r), 0) : 0;
  return {
    far: a.far, farMost: own.far ?? usual.far, coverage: a.coverage, coverageMost: own.coverage ?? usual.coverage, height: houseHeight(project), heightMost: own.height ?? usual.height,
    over: over < 0.3 ? 0 : over, own: own.far !== undefined || own.coverage !== undefined || own.height !== undefined,
  };
}

export function permitFindings(ctx: HouseContext, a: HouseAreas, p: PermitResult): Finding[] {
  const { units } = ctx.project.settings;
  const out: Finding[] = [];
  const whose = p.own ? 'Limits you have put in' : 'Usual limits for a plot of this size; your town may have others';
  const outer = ctx.byKind.wall.filter((w) => w.role === 'exterior').map((w) => w.id);
  if (p.far > p.farMost + 0.005) out.push({ topic: 'areas', tone: p.own ? 'bad' : 'warn', ids: [], title: 'More floor area than the plot allows', text: `All floors together have ${p.far.toFixed(2)} times the area of the plot, ${p.farMost.toFixed(2)} times is the limit. That is ${formatArea((p.far - p.farMost) * a.plot, units, 0)} too much.`, rule: whose });
  if (p.coverage > p.coverageMost + 0.003) out.push({ topic: 'areas', tone: p.own ? 'bad' : 'warn', ids: [], title: 'The house covers too much of the plot', text: `It stands on ${Math.round(p.coverage * 100)} % of the plot, ${Math.round(p.coverageMost * 100)} % is the limit.`, rule: whose });
  if (p.height > p.heightMost + 0.005) out.push({ topic: 'areas', tone: p.own ? 'bad' : 'warn', ids: [], title: 'The house is too tall', text: `It is ${formatLength(p.height, units)} high, ${formatLength(p.heightMost, units)} is the limit.`, rule: whose });
  if (p.over) out.push({ topic: 'areas', tone: 'bad', ids: outer, title: 'Part of the house stands beyond the building line', text: `${formatArea(p.over, units)} lie in the strip that has to stay free. Move the house or change the set-backs under Plot.` });
  if (!out.length && a.plot > 1 && a.builtUp > 1) out.push({ topic: 'areas', tone: 'good', ids: [], title: 'The house fits its plot', text: 'Floor area, ground cover, height and set-backs are within the limits.', rule: whose });
  return out;
}
