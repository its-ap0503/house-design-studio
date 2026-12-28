import type { Finding } from '@/analysis/findings';
import { insights, look } from '@/analysis/insights';
import { levelGeom } from '@/geometry/level';
import type { Opening, Project } from '@/model/types';
import type { Place, Shell } from './building';
import { LEAST, PUBLIC } from './layout';

/** Rooms that need daylight. */
const LIGHT = new Set(['living', 'dining', 'kitchen', 'master', 'bedroom', 'kids', 'guest', 'family', 'study', 'library', 'gym']);

const SLEEP = new Set(['master', 'bedroom', 'kids', 'guest']);

/** What is wrong with a generated house. Empty when it is fit to live in. */
export function faults(h: Shell): string[] {
  const { project: p } = h;
  const out: string[] = [];
  const rooms = h.places.filter((x) => x.id);

  // Every planned room is really closed off by walls, and nothing else is.
  const found = new Map<string, number>();
  for (const l of p.levels) for (const g of levelGeom(p, l.id).rooms) {
    if (!g.room) out.push(`${l.name}: a space of ${g.area.toFixed(1)} m² without a name`);
    else {
      found.set(g.room.id, g.area);
      const least = LEAST[g.room.roomType];
      if (least && !g.room.open && (g.area < least[0] || g.clear * 2 < least[1])) out.push(`${g.room.name} is cramped`);
    }
  }
  for (const x of rooms) {
    const area = found.get(x.id);
    if (area === undefined) out.push(`${x.name} has no walls around it`);
    else if (area < x.area * 0.55) out.push(`${x.name} is smaller than planned`);
  }

  const types = new Set(rooms.map((x) => x.type));
  if (!types.has('living')) out.push('there is no living room');
  // Small homes eat in the living room.
  if (h.spec.tier !== 'modest' && !types.has('dining')) out.push('there is no place to eat');

  if (!h.entry) return [...out, 'no front door'];
  // Everybody can get everywhere from the front door.
  const doors = new Map<string, Opening[]>();
  for (const e of Object.values(p.entities)) if (e.kind === 'opening' && e.type !== 'window') doors.set(e.wallId, [...(doors.get(e.wallId) ?? []), e]);
  // A bed and a wardrobe have to get through the door.
  for (const e of h.edges) if (e.left && e.right && (SLEEP.has(e.left.type) || SLEEP.has(e.right.type)) && (PUBLIC.has(e.left.type) || PUBLIC.has(e.right.type))) {
    if (doors.get(e.wall.id)?.some((d) => d.t > e.s0 && d.t < e.s1 && d.width < 0.795)) out.push(`the door of ${(SLEEP.has(e.left.type) ? e.left : e.right).name} is too narrow`);
  }
  const next = new Map<Place, Set<Place>>();
  const join = (a: Place, b: Place): void => {
    next.set(a, (next.get(a) ?? new Set()).add(b));
    next.set(b, (next.get(b) ?? new Set()).add(a));
  };
  for (const e of h.edges) {
    if (!e.left || !e.right) continue;
    if (e.wall.role === 'divider' ? e.left.type !== 'void' && e.right.type !== 'void' : doors.get(e.wall.id)?.some((d) => d.t > e.s0 && d.t < e.s1)) join(e.left, e.right);
  }
  const stairs = h.places.filter((x) => x.type === 'stair');
  for (const a of stairs) for (const b of stairs) if (b.level === a.level + 1) join(a, b);
  const seen = new Set<Place>([h.entry.place]);
  for (const a of seen) for (const b of next.get(a) ?? []) if (b.type !== 'void') seen.add(b);
  for (const x of rooms) if (!seen.has(x) && x.type !== 'void' && !(x.type === 'courtyard' && x.level > 0)) out.push(`${x.name} on ${p.levels[x.level]!.name} cannot be reached`);

  // Daylight, straight from outside or through a room that is open to this one.
  const lit = new Set<Place>();
  for (const e of h.edges) {
    const all = Object.values(p.entities).filter((q): q is Opening => q.kind === 'opening' && q.wallId === e.wall.id && q.t > e.s0 && q.t < e.s1);
    const sky = (q: Place | null): boolean => !q || !q.id || q.type === 'courtyard';
    for (const [a, b] of [[e.left, e.right], [e.right, e.left]] as const) if (a?.id && sky(b) && (all.length || e.wall.role === 'divider')) lit.add(a);
  }
  for (const x of rooms) {
    if (!LIGHT.has(x.type) || lit.has(x)) continue;
    const open = h.edges.some((e) => e.wall.role === 'divider' && ((e.left === x && e.right && lit.has(e.right)) || (e.right === x && e.left && lit.has(e.left))));
    if (!open) out.push(`${x.name} on ${p.levels[x.level]!.name} has no window`);
  }
  return out;
}

/** What the app itself would warn about in a finished house, such as rooms below the code or too much sun. */
export const warnings = (p: Project): Finding[] => insights(look(p)).findings.filter((f) => f.tone === 'warn' || f.tone === 'bad');
