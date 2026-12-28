import { itemDef } from '@/catalog/items';
import { type HouseSide, houseCamera, roomCamera, showRooms } from '@/design/cameras';
import { levelGeom } from '@/geometry/level';
import { distanceToRing, pointInRegion } from '@/geometry/polygon';
import { newId } from '@/model/ids';
import type { CameraView, FilmMove, FilmScene, Id, Item, Project, SkyKind, Vec3 } from '@/model/types';
import { sunHours } from './sky';

/* The plan of a film: what is seen in every frame. Drawing the frames is somebody else's work. */

type Pose = Pick<CameraView, 'position' | 'target' | 'fov'>;

export const MOVES: { id: FilmMove; name: string; about: string }[] = [
  { id: 'slide', name: 'Slide', about: 'Sideways past the things in front' }, { id: 'push', name: 'Push in', about: 'Slowly closer' }, { id: 'round', name: 'Circle', about: 'Round what is in the middle' },
  { id: 'rise', name: 'Rise', about: 'Upwards, like a crane' }, { id: 'look', name: 'Look round', about: 'Turns on the spot' }, { id: 'still', name: 'Still', about: 'The camera stands' },
];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mad = (a: Vec3, d: Vec3, k: number): Vec3 => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

/** Turns a point round an upright axis. */
function turned(p: Vec3, c: Vec3, a: number): Vec3 {
  const [x, z] = [p[0] - c[0], p[2] - c[2]];
  return [c[0] + x * Math.cos(a) + z * Math.sin(a), p[1], c[2] - x * Math.sin(a) + z * Math.cos(a)];
}

/** Camera of a scene after `s` of its movement: 0 is the view as it was set up, minus and plus a half are the ends. */
function moved(v: Pose, move: FilmMove, strength: number, inside: boolean, s: number): Pose {
  const way = sub(v.target, v.position);
  const far = Math.hypot(...way);
  const flat = unit([way[0], 0, way[2]]);
  const right: Vec3 = [-flat[2], 0, flat[0]];
  // Outside, everything is as many times larger as the house is further away.
  const reach = inside ? 0.4 + strength * 2 : Math.max(2, far) * (0.06 + strength * 0.4);
  const shift = (d: Vec3, k: number, look = true): Pose => ({ ...v, position: mad(v.position, d, k), target: look ? mad(v.target, d, k) : v.target });
  switch (move) {
    case 'slide': return shift(right, reach * s);
    case 'push': return shift(unit(way), reach * s);
    case 'rise': return shift([0, 1, 0], reach * (inside ? 0.45 : 0.7) * s, inside);
    case 'look': return { ...v, target: turned(v.target, v.position, -(0.15 + strength * 1.1) * s) };
    case 'round': {
      const c = inside ? mad(v.position, unit(way), Math.max(far, 2.2)) : v.target;
      const a = (inside ? 0.12 + strength * 0.5 : 0.2 + strength * 1.1) * s;
      return { ...v, position: turned(v.position, c, a), target: turned(v.target, c, a) };
    }
    default: return v;
  }
}

/** Whether a camera could stand there: in the room, off the walls and not in a cupboard. */
function free(p: Project, levelId: Id | undefined, at: Vec3): boolean {
  const l = p.levels.find((q) => q.id === levelId);
  if (!l) return at[1] > 0.4;
  const lg = levelGeom(p, l.id);
  const q = { x: at[0], y: -at[2] };
  const r = lg.rooms.find((g) => pointInRegion(q, g.region));
  if (!r || at[1] < l.elevation + 0.25 || at[1] > l.elevation + lg.clearHeight - 0.15) return false;
  if ([r.region.outer, ...r.region.holes].some((ring) => distanceToRing(q, ring) < 0.16)) return false;
  const h = at[1] - l.elevation;
  return !Object.values(p.entities).some((e): e is Item => {
    if (e.kind !== 'item' || e.levelId !== l.id || e.hidden || itemDef(e.type)?.flat || h < e.z - 0.1 || h > e.z + e.size[2] + 0.12) return false;
    const a = (e.rotation * Math.PI) / 180;
    const [dx, dy] = [q.x - e.position.x, q.y - e.position.y];
    return Math.abs(dx * Math.cos(a) + dy * Math.sin(a)) < e.size[0] / 2 + 0.12 && Math.abs(-dx * Math.sin(a) + dy * Math.cos(a)) < e.size[1] / 2 + 0.12;
  });
}

/** How far a scene can move back and on from its view without running into anything, as a share of the whole movement. */
export function roomToMove(p: Project, s: FilmScene): [number, number] {
  if (s.move === 'still' || s.move === 'look') return [-0.5, 0.5];
  const steps = 24;
  const go = (sign: number): number => {
    for (let i = 1; i <= steps; i++) if (!free(p, s.view.inside ? s.view.levelId : undefined, moved(s.view, s.move, s.strength, s.view.inside, (sign * i) / steps).position)) return (i - 1) / steps;
    return 1;
  };
  const [back, on] = [go(-1), go(1)];
  // What is missing on one side is added on the other.
  const b = Math.min(back, Math.max(0.5, 1 - on));
  return [-b, Math.min(on, 1 - b)];
}

/** Softly off and softly to a stop. */
const ease = (k: number): number => {
  const e = 0.12;
  const v = 1 / (1 - e);
  return k < e ? (v * k * k) / (2 * e) : k > 1 - e ? 1 - (v * (1 - k) ** 2) / (2 * e) : v * (k - e / 2);
};

/** Camera of a scene at a share of its time, 0 to 1. `span` comes from `roomToMove`. */
export function poseAt(s: FilmScene, k: number, span: [number, number]): Pose {
  const e = s.back ? 1 - ease(k) : ease(k);
  return moved(s.view, s.move, s.strength, s.view.inside, span[0] + (span[1] - span[0]) * e);
}

/** Skies that follow the sun by themselves. The others are painted for one height of the sun. */
const FOLLOWS = new Set<SkyKind>(['clear', 'hazy', 'cloudy', 'overcast']);

/** Hours before sunset, and after sunrise, at which lamps go on and off. */
const LAMPS = 0.1;

/** Hours of a scene in which time passes, and the shares of its time at which they come. Time runs slower while the sun rises and sets, which is what people wait for. */
function pace(p: Project, s: FilmScene): { hours: number[]; shares: number[] } {
  const sun = s.view.sun ?? p.settings.sun;
  const [a, b] = [sun.hour, s.until ?? sun.hour];
  const day = sunHours(p.settings.place.lat, sun.day);
  const near = (h: number, at: number): number => 6 * Math.exp(-(((h - at) / 0.6) ** 2));
  const n = 120;
  const hours = [a];
  const shares = [0];
  for (let i = 1; i <= n; i++) {
    const mid = a + ((b - a) * (i - 0.5)) / n;
    hours.push(a + ((b - a) * i) / n);
    shares.push(shares[i - 1]! + 1 + (day ? near(mid, day.rise) + near(mid, day.set) : 0));
  }
  return { hours, shares: shares.map((x) => x / shares[n]!) };
}

/** Value of a line of points at x. The points go up in `xs`. */
function along(xs: readonly number[], ys: readonly number[], x: number): number {
  let i = 1;
  while (i < xs.length - 1 && x > xs[i]!) i++;
  const t = (x - xs[i - 1]!) / (xs[i]! - xs[i - 1]! || 1);
  return ys[i - 1]! + (ys[i]! - ys[i - 1]!) * Math.max(0, Math.min(1, t));
}

/** Light of a scene at a share of its time: the design with its sun and sky. Lamps come on when the sun has gone. */
export function lightOf(p: Project, s: FilmScene, k: number): { project: Project; drift: number } {
  const set = p.settings;
  const sun = s.view.sun ?? set.sun;
  const sky = s.view.sky ?? set.sky;
  const lamps = s.view.lamps ?? set.lamps;
  const exposure = set.exposure + (s.view.exposure ?? 0);
  if (s.until === undefined) return { project: { ...p, settings: { ...set, sun, sky, lamps, exposure } }, drift: 0 };
  const { hours, shares } = pace(p, s);
  const hour = along(shares, hours, k);
  const day = sunHours(set.place.lat, sun.day) ?? { rise: 0, set: 24 };
  const dark = hour < day.rise + LAMPS || hour > day.set - LAMPS;
  return { project: { ...p, settings: { ...set, sun: { ...sun, hour }, sky: FOLLOWS.has(sky) ? sky : 'cloudy', lamps: dark, exposure } }, drift: (hour - sun.hour) * 0.3 };
}

/** Moments, as shares of a scene in which time passes, for which the light is worked out. It changes fastest when the sun is low. */
export function keysOf(p: Project, s: FilmScene): number[] {
  const sun = s.view.sun ?? p.settings.sun;
  if (s.until === undefined || Math.abs(s.until - sun.hour) < 0.02) return [0];
  const [a, b] = [Math.min(sun.hour, s.until), Math.max(sun.hour, s.until)];
  const day = sunHours(p.settings.place.lat, sun.day);
  const hours = [a, b];
  for (let h = Math.ceil(a + 0.4); h < b - 0.4; h++) hours.push(h);
  // Close together around sunrise and sunset, and just before and after the lamps go on or off.
  if (day) for (const [at, way] of [[day.rise, 1], [day.set, -1]] as const) for (const d of [-0.45, -0.25, LAMPS - 0.01, LAMPS + 0.01, 0.3, 0.6]) hours.push(at + d * way);
  const inside = [...new Set(hours)].filter((h) => h >= a && h <= b).sort((x, y) => x - y);
  const { hours: line, shares } = pace(p, s);
  if (s.until > sun.hour) return inside.map((h) => along(line, shares, h));
  // Backwards, hours fall while the shares grow.
  return inside.map((h) => along(line.toReversed(), shares.toReversed(), h)).reverse();
}

/** Where a share lies between keys: the key before it and how far it is to the next. */
export function between(keys: readonly number[], k: number): [number, number] {
  if (keys.length < 2) return [0, 0];
  let i = 0;
  while (i < keys.length - 2 && k > keys[i + 1]!) i++;
  return [i, Math.max(0, Math.min(1, (k - keys[i]!) / (keys[i + 1]! - keys[i]!)))];
}

/** Frames of a film. Scenes overlap while one fades into the next. */
export class Script {
  /** Frames at which every scene starts, and how many it has. */
  readonly parts: { from: number; count: number }[];
  readonly frames: number;
  readonly fade: number;

  constructor(scenes: readonly FilmScene[], readonly fps: number, fadeSeconds: number) {
    const counts = scenes.map((s) => Math.max(2, Math.round(s.seconds * fps)));
    // A fade takes at most a third of the shorter scene, so that three scenes never overlap.
    this.fade = scenes.length > 1 ? Math.min(Math.round(fadeSeconds * fps), Math.floor(Math.min(...counts) / 3)) : 0;
    let from = 0;
    this.parts = counts.map((count) => {
      const part = { from, count };
      from += count - this.fade;
      return part;
    });
    this.frames = from + this.fade;
  }

  /** Scene that is on, or fading in, at a frame, and how far it has come. */
  at(frame: number): { scene: number; k: number } {
    let scene = this.parts.length - 1;
    while (scene > 0 && frame < this.parts[scene]!.from) scene--;
    const { from, count } = this.parts[scene]!;
    return { scene, k: Math.max(0, Math.min(1, (frame - from) / (count - 1))) };
  }

  get seconds(): number {
    return this.frames / this.fps;
  }
}

const scene = (name: string, view: FilmScene['view'], move: FilmMove, seconds: number, strength = 0.4): FilmScene => ({ id: newId('sc'), name, view, move, seconds, strength });

/** A tour that shows the house from outside, its best rooms, and the house again at dusk. */
export function tour(p: Project, aspect: number): FilmScene[] {
  const side = (s: HouseSide): FilmScene['view'] => ({ ...houseCamera(p, s, aspect), inside: false });
  // One of each kind: three bedrooms in a row would tire.
  const kind = (id: Id): string => { const r = p.entities[id]; return r?.kind !== 'room' ? '' : ['bedroom', 'kids', 'guest'].includes(r.roomType) ? 'bedroom' : r.roomType; };
  const all = showRooms(p);
  const rooms = all.filter((r, i) => all.findIndex((q) => kind(q.id) === kind(r.id)) === i).slice(0, 7);
  const moves: FilmMove[] = ['slide', 'push', 'round'];
  const day = sunHours(p.settings.place.lat, p.settings.sun.day) ?? { rise: 6, set: 18 };
  return [
    scene('House', side('corner'), 'round', 5),
    scene('Front', side('front'), 'push', 4, 0.5),
    ...rooms.flatMap((r, i) => {
      const v = roomCamera(p, r.levelId, r.id);
      return v ? [scene(r.name, { ...v, inside: true, levelId: r.levelId }, moves[i % 3]!, 4)] : [];
    }),
    scene('House at dusk', { ...side('corner2'), sun: { day: p.settings.sun.day, hour: Math.round((day.set + 0.35) * 4) / 4 }, sky: 'dusk', lamps: true }, 'rise', 5),
  ];
}

/** One view from before sunrise until the lamps are on. */
export function dayLong(p: Project, name: string, view: FilmScene['view']): FilmScene {
  const { day } = view.sun ?? p.settings.sun;
  const sun = sunHours(p.settings.place.lat, day) ?? { rise: 6, set: 18 };
  return { ...scene(`${name}, sunrise to dusk`, { ...view, sun: { day, hour: sun.rise - 0.1 }, sky: 'cloudy' }, 'still', 12), until: sun.set + 0.6 };
}
