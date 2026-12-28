import { type HouseContext, houseContext } from '@/build/house';
import { assembly, assemblyThickness } from '@/catalog/assemblies';
import { oklab } from '@/catalog/colour';
import { MATERIALS, material } from '@/catalog/materials';
import type { Entity, Material, Project } from '@/model/types';
import { formatMoney } from '@/model/units';
import { betterWalls } from './comfort';
import { type FrameTake, houseCost } from './cost';
import { type Finding, type Fix, applyFix } from './findings';
import { type Measures, measure } from './measure';

/* Changes that save money, tried out on a copy of the house so that the saving is a real one. */

/** The house with a change made, without touching the original. */
export function tryFix(p: Project, fix: Fix): Project {
  const entities = { ...p.entities };
  for (const { id } of fix.set ?? []) if (entities[id]) entities[id] = { ...entities[id]! } as Entity;
  const copy: Project = { ...p, entities, settings: { ...p.settings }, facade: { ...p.facade } };
  applyFix(copy, fix);
  return copy;
}

/** Building cost of the house after a change, rupees. */
export function costAfter(p: Project, fix: Fix, frame: FrameTake): number {
  const ctx = houseContext(tryFix(p, fix));
  return houseCost(ctx, measure(ctx), frame).build;
}

const family = (m: Material): 'wood' | 'stone' | 'other' => (m.pattern === 'planks' || m.pattern === 'herringbone' || m.pattern === 'chevron' || m.pattern === 'parquet' ? 'wood' : m.pattern === 'marble' || m.pattern === 'travertine' || m.pattern === 'granite' ? 'stone' : 'other');
const away = (a: string, b: string): number => { const [p, q] = [oklab(a), oklab(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

/** A floor that looks much the same and costs much less. */
export function cheaperFloor(ref: string, project: Project): Material | null {
  const m = material(ref, project);
  const cost = m.cost ?? 0;
  if (cost < 1500) return null;
  const like = MATERIALS.filter((q) => {
    if (q.id === m.id || !q.cost || q.cost > cost * 0.66) return false;
    // Wood stays wood. Stone may become a tile that looks like it.
    return family(m) === 'wood' ? family(q) === 'wood' : (q.category === 'tile' && q.pattern === 'tile' && q.id !== 'tile-antiskid') || (q.category === 'stone' && family(q) === 'stone');
  }).map((q) => ({ q, d: away(q.color, m.color) + (family(m) === 'stone' && !/marble|look/i.test(q.name) ? 0.03 : 0) })).filter((x) => x.d < 0.1).sort((a, b) => a.d - b.d);
  return like[0]?.q ?? null;
}

export function costIdeas(ctx: HouseContext, m: Measures, frame: FrameTake, now: number): Finding[] {
  const { project, byKind } = ctx;
  const { currency } = project.settings;
  const money = (x: number): string => formatMoney(x, currency, { short: true });
  const out: Finding[] = [];
  const offer = (f: Omit<Finding, 'topic' | 'tone' | 'saves'>, text: (saved: string) => string, least = 12000): void => {
    if (!f.fix || !(f.fix.set?.length || f.fix.settings || f.fix.facade)) return;
    const saves = now - costAfter(project, f.fix, frame);
    if (saves > least) out.push({ ...f, topic: 'cost', tone: 'info', text: text(money(saves)), saves });
  };
  const walls = betterWalls(ctx, m, 'aac-200');
  offer({ ids: walls.map((w) => w.id), title: 'Aerated blocks instead of brick outside', text: '', fix: { label: 'Change the outside walls', set: walls } }, (s) => `Saves about ${s}, keeps out more heat and makes the frame lighter. The walls get 5 mm thinner. Not for walls that carry a floor themselves.`);
  const thin = byKind.wall.filter((w) => w.assembly === 'brick-115' && !w.hidden && w.role !== 'parapet');
  const to = 'aac-100';
  offer({ ids: thin.map((w) => w.id), title: 'Aerated blocks for the thin inside walls', text: '', fix: { label: 'Change the inside walls', set: thin.map((w) => ({ id: w.id, to: { assembly: to, thickness: Math.round(assemblyThickness(assembly(to)) * 200) / 200 } })) } }, (s) => `Saves about ${s}. They are quicker to build and easy to cut for pipes. Sound passes a little more easily.`);
  // The dearest floors, each with one that looks alike.
  const floors = new Map<string, number>();
  for (const f of m.finishes) if (f.where === 'floor') floors.set(f.material, (floors.get(f.material) ?? 0) + f.amount);
  const dear = [...floors].map(([ref, area]) => ({ ref, area, sum: area * (material(ref, project).cost ?? 0) })).sort((a, b) => b.sum - a.sum).slice(0, 3);
  for (const { ref, area } of dear) {
    const q = cheaperFloor(ref, project);
    if (!q || area < 6) continue;
    const rooms = byKind.room.filter((r) => r.floor === ref);
    offer({ ids: rooms.map((r) => r.id), title: `${q.name} instead of ${material(ref, project).name.toLowerCase()}`, text: '', fix: { label: `Lay ${q.name.toLowerCase()}`, set: rooms.map((r) => ({ id: r.id, to: { floor: q.id } })) } }, (s) => `Saves about ${s} on ${Math.round(area)} m² and looks much alike.`);
  }
  // Large panes with thin steel frames cost most of all windows.
  const steel = m.holes.filter((h) => h.style === 'steel-grid' && h.type === 'window');
  offer({ ids: steel.map((h) => h.id), title: 'Aluminium windows instead of steel ones', text: '', fix: { label: `Change ${steel.length} windows`, set: steel.map((h) => ({ id: h.id, to: { style: 'sliding-window' } })) } }, (s) => `Saves about ${s}. The panes become larger and there are fewer bars.`);
  return out.sort((a, b) => (b.saves ?? 0) - (a.saves ?? 0));
}
