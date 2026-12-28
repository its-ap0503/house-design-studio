import { type HouseSide, floorCamera, houseCamera, roomCamera, roundCamera, showRooms } from '@/design/cameras';
import type { Shot } from '@/render/lens';
import type { CameraView, Id, Project, SkyKind, SunSetting } from '@/model/types';
import { sunHours } from '@/render/sky';

/** A view that is being set up: where the camera stands, and light of its own where it differs from the design. */
export interface Framing extends Shot {
  /** At eye level in a room or on foot, rather than turning round the house. */
  inside: boolean;
  levelId?: Id;
  sun?: SunSetting;
  sky?: SkyKind;
  lamps?: boolean;
  exposure?: number;
}

export interface Entry {
  key: string;
  name: string;
  /** What to call its pictures. */
  title: string;
  /** Tells rooms of the same name apart. */
  where?: string;
}

const SIDES: [HouseSide, string][] = [['corner', 'From the corner'], ['corner2', 'From the other corner'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left side'], ['right', 'Right side'], ['above', 'From above']];

/** Everything a picture can be made of, in groups. */
export function viewsOf(p: Project): { id: string; title: string; items: Entry[] }[] {
  const rooms = showRooms(p);
  const floors = new Map(p.levels.map((l) => [l.id, l.name]));
  const twins = (r: (typeof rooms)[number], same: (q: (typeof rooms)[number]) => boolean): typeof rooms => rooms.filter((q) => q.name === r.name && same(q));
  const room = (r: (typeof rooms)[number]): Entry => {
    const here = twins(r, (q) => q.levelId === r.levelId);
    const name = here.length > 1 ? `${r.name} ${here.indexOf(r) + 1}` : r.name;
    const where = p.levels.length > 1 && twins(r, () => true).length > 1 ? floors.get(r.levelId) : undefined;
    return { key: `room:${r.id}`, name, where, title: where ? `${name}, ${where.toLowerCase()}` : name };
  };
  const several = p.levels.length > 1;
  return [
    { id: 'saved', title: 'Saved views', items: p.cameras.filter((c) => !c.proposed).map((c) => ({ key: `saved:${c.id}`, name: c.name, title: c.name })) },
    { id: 'outside', title: 'Outside', items: SIDES.map(([k, name]) => ({ key: `outside:${k}`, name, title: k === 'above' ? 'House from above' : k === 'corner' ? 'House' : `House, ${name.toLowerCase()}` })) },
    { id: 'rooms', title: 'Rooms', items: rooms.map(room) },
    { id: 'floors', title: 'Floors, seen from above', items: p.levels.filter((l) => several || l === p.levels[0]).map((l) => ({ key: `floor:${l.id}`, name: l.name, title: `${l.name} from above` })) },
  ].filter((g) => g.items.length);
}

export const isFloor = (key: string): boolean => key.startsWith('floor:');

/** The view as the app proposes it, or as it was saved. Null when what it shows is gone. */
export function framingOf(p: Project, key: string, aspect: number, round: boolean): Framing | null {
  const at = key.indexOf(':');
  const [kind, id] = [key.slice(0, at), key.slice(at + 1)];
  if (kind === 'outside') return { ...houseCamera(p, id as HouseSide, aspect), inside: false };
  if (kind === 'floor') return p.levels.some((l) => l.id === id) ? { ...floorCamera(p, id, aspect), inside: false, levelId: id } : null;
  if (kind === 'room') {
    const room = p.entities[id];
    const v = room?.kind === 'room' ? (round ? roundCamera : roomCamera)(p, room.levelId, id) : null;
    return v && { ...v, inside: true, levelId: room!.levelId };
  }
  if (kind === 'film') return p.film?.scenes.find((s) => s.id === id)?.view ?? null;
  const c = p.cameras.find((q) => q.id === id);
  if (!c) return null;
  const { id: _id, name: _name, proposed: _proposed, ...rest } = c;
  return { ...rest, inside: Boolean(c.levelId) };
}

/** What to keep of a view that is saved with the design. */
export function asSaved(f: Framing): Omit<CameraView, 'id' | 'name'> {
  const { inside, ...rest } = f;
  return { ...rest, levelId: inside ? f.levelId : undefined };
}

/** The design in the light of a view. The design itself when the view brings none of its own. */
export function inLightOf(p: Project, f: Pick<Framing, 'sun' | 'sky' | 'lamps' | 'exposure'>): Project {
  if (!f.sun && !f.sky && f.lamps === undefined && !f.exposure) return p;
  const s = p.settings;
  return { ...p, settings: { ...s, sun: f.sun ?? s.sun, sky: f.sky ?? s.sky, lamps: f.lamps ?? s.lamps, exposure: s.exposure + (f.exposure ?? 0) } };
}

export type Hour = 'morning' | 'noon' | 'golden' | 'dusk' | 'night';
export const HOURS: { id: Hour; name: string; title: string }[] = [
  { id: 'morning', name: 'Morning', title: 'in the morning' }, { id: 'noon', name: 'Noon', title: 'at noon' }, { id: 'golden', name: 'Golden', title: 'at golden hour' },
  { id: 'dusk', name: 'Dusk', title: 'at dusk' }, { id: 'night', name: 'Night', title: 'at night' },
];

/** Sun, sky and lamps for a time of the day at the house's own place and date. */
export function lightAt(p: Project, hour: Hour, day = p.settings.sun.day): Required<Pick<Framing, 'sun' | 'sky' | 'lamps'>> {
  const sun = sunHours(p.settings.place.lat, day) ?? { rise: 6, set: 18 };
  const quarter = (h: number): number => Math.round(Math.max(0, Math.min(24, h)) * 4) / 4;
  const at = { morning: sun.rise + 2.25, noon: 12, golden: sun.set - 0.75, dusk: sun.set + 0.35, night: sun.set + 3 }[hour];
  return { sun: { day, hour: quarter(at) }, sky: ({ morning: 'clear', noon: 'cloudy', golden: 'golden', dusk: 'dusk', night: 'night' } as const)[hour], lamps: hour === 'golden' || hour === 'dusk' || hour === 'night' };
}
