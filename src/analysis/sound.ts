import type { HouseContext } from '@/build/house';
import { faceFinish, resolveRef } from '@/build/house';
import { assembly } from '@/catalog/assemblies';
import { itemDef } from '@/catalog/items';
import { material } from '@/catalog/materials';
import { isBedroom, roomSpec } from '@/catalog/rooms';
import { pointInRegion } from '@/geometry/polygon';
import { dist } from '@/geometry/vec';
import type { Id, MaterialRef, Opening, Project, RoomType } from '@/model/types';
import { type Finding, listed } from './findings';
import type { Measures } from './measure';

/* How rooms sound inside, and what is heard through the walls. */

export interface RoomSound {
  id: Id;
  /** Seconds a clap takes to die away, and the longest that is pleasant. */
  echo: number;
  echoMost: number;
}

/** What stands between a room for rest and a loud one. */
export interface SoundWall {
  quiet: Id;
  loud: Id;
  walls: Id[];
  /** Sound kept back by wall and doors together, dB. */
  keeps: number;
  door: boolean;
}

export interface SoundResult {
  rooms: RoomSound[];
  walls: SoundWall[];
}

/** Share of sound taken in by a surface, middle of the voice range. */
function soaks(ref: MaterialRef, project: Project): number {
  const m = material(ref, project);
  if (m.pattern === 'carpet' || m.pattern === 'rug') return 0.3;
  if (m.category === 'fabric' || m.pattern === 'fabric' || m.pattern === 'velvet') return 0.4;
  if (m.category === 'wood') return m.pattern === 'fluted' ? 0.2 : 0.08;
  if (m.category === 'wallcovering') return 0.12;
  if (m.category === 'glass') return 0.05;
  if (m.category === 'tile' || m.category === 'stone' || m.category === 'metal') return 0.02;
  return 0.05;
}

/** What furniture soaks up for each square metre it covers. */
const SOFT: Record<string, number> = { Seating: 0.75, Beds: 0.8 };
const ECHO: Partial<Record<RoomType, number>> = { living: 0.8, family: 0.8, dining: 0.9, master: 0.6, bedroom: 0.6, kids: 0.6, guest: 0.6, study: 0.6, library: 0.6, theatre: 0.45 };
const LOUD = new Set<RoomType>(['living', 'family', 'dining', 'kitchen', 'bath', 'powder', 'utility', 'stair', 'garage', 'gym', 'theatre', 'bar', 'lift', 'foyer']);
const REST = (t: RoomType): boolean => isBedroom(t) || t === 'study' || t === 'library';
/** Good for walls between rooms for rest and loud ones, dB, and the least that keeps talk from being understood. */
export const WALL_GOOD = 42;
export const WALL_LEAST = 35;

export function houseSound(ctx: HouseContext, m: Measures): SoundResult {
  const { project, geoms, byKind } = ctx;
  const out: SoundResult = { rooms: [], walls: [] };
  for (const g of geoms) {
    for (const r of g.rooms) {
      const type = r.room?.roomType ?? 'other';
      const most = ECHO[type];
      if (!r.room || r.room.open || most === undefined) continue;
      let a = r.area * (soaks(resolveRef(project, r.room.floor), project) + soaks(resolveRef(project, r.room.ceiling), project));
      for (const f of r.faces) a += dist(f.p0, f.p1) * g.clearHeight * soaks(faceFinish(project, g, f), project);
      for (const h of m.holes) {
        if (!h.sides.includes(r.id)) continue;
        // Through a gap sound leaves for good; a curtain soaks it up.
        const o = project.entities[h.id];
        a += h.type === 'void' ? h.width * h.height * 0.7 : o?.kind === 'opening' && o.curtain && o.curtain !== 'none' ? (h.width + 0.4) * h.height * 0.45 : 0;
      }
      for (const i of byKind.item) {
        if (i.hidden || i.levelId !== g.level.id || !pointInRegion(i.position, r.region)) continue;
        const d = itemDef(i.type);
        if (!d) continue;
        const cover = i.size[0] * i.size[1];
        a += i.type === 'rug' ? cover * 0.3 : i.type.startsWith('bed') || i.type === 'bunk-bed' || i.type === 'diwan' ? cover * 0.8 : i.type === 'wall-panel' ? i.size[0] * i.size[2] * 0.2 : i.type === 'bookshelf' ? i.size[0] * i.size[2] * 0.3 : cover * (SOFT[d.group] ?? 0.15);
      }
      // Drawn lines between open rooms let sound pass; those rooms count as larger.
      const openSide = r.faces.filter((f) => g.walls.get(f.wallId)?.wall.role === 'divider').reduce((s, f) => s + dist(f.p0, f.p1), 0);
      a += openSide * g.clearHeight * 0.5;
      out.rooms.push({ id: r.id, echo: (0.161 * r.area * g.clearHeight) / Math.max(0.5, a), echoMost: most });
    }

    const pairs = new Map<string, { quiet: Id; loud: Id; walls: Set<Id>; area: number; leak: number; door: boolean }>();
    for (const w of g.walls.values()) {
      if (w.wall.hidden || w.wall.role === 'divider' || w.wall.role === 'parapet' || w.length < 0.4) continue;
      const n = Math.max(1, Math.round(w.length / 0.5));
      for (let i = 0; i < n; i++) {
        const s = ((i + 0.5) / n) * w.length;
        const [a, b] = [1, -1].map((k) => { const d = k * (w.half + 0.08); const p = { x: w.wall.a.x + w.dir.x * s + w.normal.x * d, y: w.wall.a.y + w.dir.y * s + w.normal.y * d }; return g.rooms.find((r) => r.room && pointInRegion(p, r.region)); });
        if (!a?.room || !b?.room || a === b) continue;
        const pair = REST(a.room.roomType) && LOUD.has(b.room.roomType) ? [a, b] : REST(b.room.roomType) && LOUD.has(a.room.roomType) ? [b, a] : null;
        if (!pair) continue;
        const key = `${pair[0]!.id}|${pair[1]!.id}`;
        const e = pairs.get(key) ?? { quiet: pair[0]!.id, loud: pair[1]!.id, walls: new Set<Id>(), area: 0, leak: 0, door: false };
        const hole = w.openings.find((o) => !o.hidden && Math.abs(o.t - s) < o.width / 2);
        const piece = (w.length / n) * w.height;
        const gap = hole ? Math.min(piece, (w.length / n) * hole.height) : 0;
        e.area += piece;
        e.leak += (piece - gap) * 10 ** (-assembly(w.wall.assembly).rw / 10) + gap * 10 ** (-(hole?.type === 'void' ? 0 : 27) / 10);
        e.door ||= Boolean(hole);
        e.walls.add(w.wall.id);
        pairs.set(key, e);
      }
    }
    for (const e of pairs.values()) out.walls.push({ quiet: e.quiet, loud: e.loud, walls: [...e.walls], door: e.door, keeps: -10 * Math.log10(e.leak / e.area) });
  }
  return out;
}

export function soundFindings(ctx: HouseContext, m: Measures, s: SoundResult, name: (id: Id) => string): Finding[] {
  const out: Finding[] = [];
  const type = (id: Id): RoomType => m.rooms.find((r) => r.id === id)?.type ?? 'other';
  // Curtains are the easiest cure.
  const bare = (list: readonly RoomSound[]): Id[] => m.holes.filter((h) => h.bearing !== null && h.glazed > 0.5 && list.some((r) => h.sides.includes(r.id)) && ['none', undefined].includes((ctx.project.entities[h.id] as Opening).curtain)).map((h) => h.id);
  const hard = s.rooms.filter((r) => r.echo > r.echoMost * 1.35);
  if (hard.length) {
    out.push({
      topic: 'sound', tone: hard.some((r) => r.echo > r.echoMost * 2) ? 'warn' : 'info', ids: hard.map((r) => r.id), title: `${listed(hard.map((r) => name(r.id)))} will echo`,
      text: `Sound takes ${hard.slice(0, 3).map((r) => `${r.echo.toFixed(1)} s in ${name(r.id)} (up to ${r.echoMost.toFixed(1)} s is pleasant)`).join(', ')} to die away. A rug, curtains, a fabric sofa or a wooden slat panel soak it up.`,
      rule: 'Sabine’s formula for the middle of the voice range', fix: bare(hard).length ? { label: 'Hang curtains at the windows', set: bare(hard).map((id) => ({ id, to: { curtain: 'drape' } })) } : undefined,
    });
  } else if (s.rooms.length) out.push({ topic: 'sound', tone: 'good', ids: [], title: 'Talking is easy in every room', text: 'Furniture, rugs and curtains soak up enough sound.' });
  // Baths of the bedroom itself do not disturb it.
  const thin = s.walls.filter((w) => w.keeps < WALL_LEAST && !w.door && roomSpec(type(w.quiet)).habitable);
  const doors = s.walls.filter((w) => w.keeps < 30 && w.door && !['bath', 'powder', 'foyer'].includes(type(w.loud)));
  if (thin.length) out.push({ topic: 'sound', tone: 'warn', ids: thin.flatMap((w) => [w.quiet, ...w.walls]), title: `Thin walls next to ${listed(thin.map((w) => name(w.quiet)))}`, text: `${listed(thin.map((w) => name(w.loud)))} will be heard through them. A 230 mm brick wall keeps back about 52 dB.`, rule: `At least ${WALL_LEAST} dB, better ${WALL_GOOD} dB` });
  if (doors.length) out.push({ topic: 'sound', tone: 'info', ids: doors.flatMap((w) => [w.quiet, w.loud]), title: `${listed(doors.map((w) => name(w.quiet)))} ${new Set(doors.map((w) => w.quiet)).size > 1 ? 'open' : 'opens'} straight into a loud room`, text: `Doors let through far more sound than walls. A solid door with a seal, or a small lobby between, makes it calmer beside ${listed(doors.map((w) => name(w.loud)))}.` });
  return out;
}
