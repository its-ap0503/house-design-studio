import type { HouseContext } from '@/build/house';
import { faceFinish, resolveRef } from '@/build/house';
import { reflectance as lightness } from '@/catalog/colour';
import { glassFacts } from '@/catalog/glass';
import { material } from '@/catalog/materials';
import { roomSpec } from '@/catalog/rooms';
import { bounds, pointInRegion } from '@/geometry/polygon';
import { dist } from '@/geometry/vec';
import type { CodeSet, Id, RoomType, Vec2, Vec3 } from '@/model/types';
import { sunDirection, sunHours, sunPosition } from '@/render/sky';
import type { HoleFact, Measures } from './measure';
import { HouseRays } from './rays';

/* Daylight and sunshine in the rooms, from the windows the house has. */

/** Values on a floor, row by row from the lower left corner. Below zero means there is no floor. */
export interface Grid {
  levelId: Id;
  x0: number;
  y0: number;
  step: number;
  nx: number;
  ny: number;
  values: Float32Array;
}

export interface RoomLight {
  id: Id;
  /** Daylight factor in percent: how much of the light outside arrives on a table, on average and in the darkest tenth. */
  daylight: number;
  dark: number;
  /** What the room should have, percent, or 0 when nothing is asked. */
  wanted: number;
  /** Hours of direct sun through its windows on 21 December, 21 March and 21 June. */
  sun: [number, number, number];
}

export interface LightResult {
  daylight: Grid[];
  /** Hours of sun on the floor for each of the three days. */
  sun: [Grid[], Grid[], Grid[]];
  rooms: RoomLight[];
  /** Hours of sun in every window, and how much of the sun on its side reaches it past the house itself, 0 to 1. */
  holes: { id: Id; sun: [number, number, number]; free: number }[];
}

/** Winter, spring and summer day of the year on which the sun is looked at. */
export const SUN_DAYS = [355, 80, 172] as const;
/** Height of a table, m, and light outside under a grey sky by the Indian standard, lux. */
const TABLE = 0.8;
export const GREY_SKY = 8000;
const STEP = 0.4;
/** Degrees up to which neighbours and trees hide the sky. */
const SURROUND = { urban: 26, suburban: 13, hills: 10, coast: 5, desert: 4, open: 6 } as const;

/** Daylight factors asked for: IS 2440 and SP 41 for India, the usual British values elsewhere. */
export function wantedDaylight(type: RoomType, codes: CodeSet): number {
  const s = roomSpec(type);
  if (codes === 'IS') return type === 'kitchen' ? 2.5 : type === 'study' || type === 'library' ? 1.9 : type === 'theatre' ? 0 : s.habitable ? 0.625 : type === 'corridor' || type === 'stair' || type === 'foyer' ? 0.313 : 0;
  return type === 'kitchen' ? 2 : type === 'living' || type === 'family' || type === 'dining' || type === 'study' || type === 'library' ? 1.5 : type === 'theatre' ? 0 : s.habitable ? 1 : 0;
}

/** Share of light that a colour throws back. No wall gives back more than 85 %. */
export const reflectance = (hex: string): number => Math.min(0.85, lightness(hex) / 100);

const [TURNS, RISES] = [24, 8];

/** What a window sees of the sky, in 24 directions round and 8 upwards: 1 where it is free. */
function skyMask(rays: HouseRays, h: HoleFact, z: number, hidden: number): Float32Array {
  const out = new Float32Array(TURNS * RISES);
  const p = { x: h.at.x + h.out.x * (h.reveal / 2 + 0.02), y: h.at.y + h.out.y * (h.reveal / 2 + 0.02) };
  for (let r = 0; r < RISES; r++) {
    const up = ((r + 0.5) / RISES) * (Math.PI / 2);
    for (let t = 0; t < TURNS; t++) {
      const a = ((t + 0.5) / TURNS) * Math.PI * 2;
      const c = Math.cos(up);
      const d: Vec3 = [Math.cos(a) * c, Math.sin(up), -Math.sin(a) * c];
      if (d[0] * h.out.x - d[2] * h.out.y <= 0) continue;
      const free = !rays.blocked(p, z, d, h.wallId);
      // Whatever hides the sky still throws back about a fifth of it.
      out[r * TURNS + t] = free && (up * 180) / Math.PI > hidden ? 1 : 0.2;
    }
  }
  return out;
}

/** Rooms that are one space, because only a gap or a drawn line lies between them. */
function spaces(ctx: HouseContext, m: Measures): Map<string, string> {
  const parent = new Map<string, string>();
  const find = (a: string): string => { const p = parent.get(a) ?? a; if (p === a) return a; const r = find(p); parent.set(a, r); return r; };
  const join = (a: string, b: string): void => { const [x, y] = [find(a), find(b)]; if (x !== y) parent.set(x, y); };
  for (const h of m.holes) if (h.type === 'void' && h.sill < 0.1 && !h.sides.includes('outside')) join(h.sides[0], h.sides[1]);
  for (const g of ctx.geoms) for (const w of g.walls.values()) {
    if (w.wall.role !== 'divider') continue;
    const c = { x: (w.wall.a.x + w.wall.b.x) / 2, y: (w.wall.a.y + w.wall.b.y) / 2 };
    const near = [0.12, -0.12].map((k) => g.rooms.find((r) => pointInRegion({ x: c.x + w.normal.x * k, y: c.y + w.normal.y * k }, r.region))?.id);
    if (near[0] && near[1]) join(near[0], near[1]);
  }
  return new Map(m.rooms.map((r) => [r.id, find(r.id)]));
}

/** A room to live in with clearly less daylight than it needs. A few lux do not matter. */
export const darkRoom = (r: { daylight: number; wanted: number }): boolean => r.wanted > 0.32 && r.daylight < r.wanted * 0.93;

export function houseLight(ctx: HouseContext, m: Measures): LightResult {
  const { project, geoms, levels } = ctx;
  const { settings, site } = project;
  const rays = new HouseRays(ctx);
  const hidden = SURROUND[site.surroundings];
  const group = spaces(ctx, m);
  const outer = m.holes.filter((h) => h.bearing !== null && h.glazed > 0.03);
  const elevation = new Map(levels.map((l) => [l.id, l.elevation]));
  const tone = (ref: string): number => reflectance(material(resolveRef(project, ref), project).color);

  // Hours of sun in every window, and the times at which it comes in.
  const times = SUN_DAYS.map((day) => {
    const s = sunHours(settings.place.lat, day);
    if (!s) return [];
    const list: { dir: Vec3 }[] = [];
    for (let h = Math.ceil(s.rise * 3) / 3 + 1 / 6; h < s.set; h += 1 / 3) {
      const at = sunPosition(settings.place.lat, { day, hour: h });
      if (at.altitude > 3) list.push({ dir: sunDirection(at, settings.north) });
    }
    return list;
  });
  const lit = new Map<Id, boolean[][]>();
  for (const h of outer) {
    const p = { x: h.at.x + h.out.x * (h.reveal / 2 + 0.02), y: h.at.y + h.out.y * (h.reveal / 2 + 0.02) };
    const z = elevation.get(h.levelId)! + h.sill + h.height * 0.55;
    lit.set(h.id, times.map((list) => list.map(({ dir }) => dir[0] * h.out.x - dir[2] * h.out.y > 0.05 && dir[1] > Math.tan((hidden * Math.PI) / 180) * 0.35 && !rays.blocked(p, z, dir, h.wallId))));
  }

  const daylight: Grid[] = [];
  const sun: [Grid[], Grid[], Grid[]] = [[], [], []];
  const rooms: RoomLight[] = [];
  for (const [i, geom] of geoms.entries()) {
    const levelId = levels[i]!.id;
    const e = elevation.get(levelId)!;
    const inside = geom.rooms.filter((r) => { const f = m.rooms.find((q) => q.id === r.id); return f && !f.open && r.area > 0.8; });
    if (!inside.length) continue;
    const holes = outer.filter((h) => h.levelId === levelId).map((h) => {
      const across = { x: -h.out.y, y: h.out.x };
      const cells: { p: Vec2; z: number; a: number }[] = [];
      const [nw, nh] = [Math.min(5, Math.max(2, Math.round(h.width / 0.55))), Math.min(4, Math.max(2, Math.round(h.height / 0.6)))];
      const share = h.glazed / (nw * nh);
      for (let a = 0; a < nw; a++) for (let b = 0; b < nh; b++) {
        const k = ((a + 0.5) / nw - 0.5) * h.width;
        const z = e + h.sill + ((b + 0.5) / nh) * h.height;
        if (z > e + TABLE + 0.03) cells.push({ p: { x: h.at.x + across.x * k, y: h.at.y + across.y * k }, z, a: share });
      }
      // Dust on the panes takes a tenth.
      const pass = 0.9 * glassFacts(h.glass, project).light;
      return { h, cells, pass, sky: skyMask(rays, h, e + h.sill + h.height * 0.6, hidden) };
    });

    // Light thrown back by walls, floor and ceiling, for each space as a whole (split-flux method of the BRE).
    const bounce = new Map<string, number>();
    for (const key of new Set(inside.map((r) => group.get(r.id)!))) {
      const list = inside.filter((r) => group.get(r.id) === key);
      const own = holes.filter((q) => q.h.sides.some((s) => group.get(s) === key));
      const W = own.reduce((s, q) => s + (q.h.glazed * q.pass) / 0.85, 0);
      let [area, sum, low, lowArea, high, highArea] = [0, 0, 0, 0, 0, 0];
      const put = (a: number, r: number, part: 'low' | 'high'): void => { area += a; sum += a * r; if (part === 'low') { low += a * r; lowArea += a; } else { high += a * r; highArea += a; } };
      for (const r of list) {
        const room = r.room;
        put(r.area, room ? tone(room.floor) : 0.4, 'low');
        put(r.area, room ? tone(room.ceiling) : 0.75, 'high');
        for (const f of r.faces) {
          const t = reflectance(material(faceFinish(project, geom, f), project).color);
          const a = (dist(f.p0, f.p1) * geom.clearHeight) / 2;
          put(a, t, 'low');
          put(a, t, 'high');
        }
        // Furniture takes some light away.
        put(r.area * 0.35, 0.25, 'low');
      }
      const R = Math.min(0.8, sum / Math.max(1, area));
      const C = Math.max(8, 39 - hidden * 0.42);
      bounce.set(key, ((0.85 * W) / (Math.max(1, area) * (1 - R * R))) * (C * (low / Math.max(0.1, lowArea)) + 5 * (high / Math.max(0.1, highArea))));
    }

    const box = bounds(inside.flatMap((r) => r.region.outer));
    const step = Math.max(STEP, Math.sqrt(((box.maxX - box.minX) * (box.maxY - box.minY)) / 4200));
    const nx = Math.max(1, Math.ceil((box.maxX - box.minX) / step));
    const ny = Math.max(1, Math.ceil((box.maxY - box.minY) / step));
    const make = (): Grid => ({ levelId, x0: box.minX, y0: box.minY, step, nx, ny, values: new Float32Array(nx * ny).fill(-1) });
    const g = make();
    const s = [make(), make(), make()] as const;
    const per = new Map<Id, number[]>();
    const boxes = inside.map((r) => ({ r, b: bounds(r.region.outer) }));
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const p = { x: box.minX + (x + 0.5) * step, y: box.minY + (y + 0.5) * step };
      const at = boxes.find(({ r, b }) => p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY && pointInRegion(p, r.region));
      if (!at) continue;
      let df = bounce.get(group.get(at.r.id)!) ?? 0;
      for (const q of holes) {
        const behind = (q.h.at.x - p.x) * q.h.out.x + (q.h.at.y - p.y) * q.h.out.y;
        if (behind < 0.05) continue;
        const reach = dist(q.h.at, p);
        if (reach > 16) continue;
        let part = 0;
        for (const c of q.cells) {
          const [dx, dy, dz] = [c.p.x - p.x, c.p.y - p.y, c.z - e - TABLE];
          const r2 = dx * dx + dy * dy + dz * dz;
          const r = Math.sqrt(r2);
          const up = dz / r;
          const face = behind / r;
          const turn = Math.floor((((Math.atan2(dy, dx) / (Math.PI * 2)) % 1 + 1) % 1) * TURNS) % TURNS;
          const free = q.sky[Math.min(RISES - 1, Math.floor((Math.asin(up) / (Math.PI / 2)) * RISES)) * TURNS + turn]!;
          part += (1 + 2 * up) * up * ((c.a * face) / r2) * free;
        }
        if (part < 1e-6) continue;
        const through = rays.between(i, p, e + TABLE, q.h.at, e + q.h.sill + q.h.height * 0.6, q.h.wallId);
        df += (300 / (7 * Math.PI)) * part * q.pass * through;
      }
      g.values[y * nx + x] = df;
      const l = per.get(at.r.id);
      if (l) l.push(df);
      else per.set(at.r.id, [df]);
      // Sun on the floor: back along its rays through the windows.
      for (const [day, list] of times.entries()) {
        let n = 0;
        for (const [k, { dir }] of list.entries()) {
          const flat = Math.hypot(dir[0], dir[2]);
          if (flat < 1e-6) continue;
          for (const q of holes) {
            if (!lit.get(q.h.id)![day]![k]) continue;
            const den = dir[0] * q.h.out.x - dir[2] * q.h.out.y;
            const t = ((q.h.at.x - p.x) * q.h.out.x + (q.h.at.y - p.y) * q.h.out.y) / den;
            if (t <= 0) continue;
            const z = dir[1] * t;
            if (z < q.h.sill || z > q.h.sill + q.h.height) continue;
            const hit = { x: p.x + dir[0] * t, y: p.y - dir[2] * t };
            if (Math.abs((hit.x - q.h.at.x) * -q.h.out.y + (hit.y - q.h.at.y) * q.h.out.x) > q.h.width / 2) continue;
            if (rays.between(i, p, e, hit, e + z, q.h.wallId) < 0.3) continue;
            n++;
            break;
          }
        }
        s[day]!.values[y * nx + x] = n / 3;
      }
    }
    daylight.push(g);
    s.forEach((q, k) => sun[k as 0 | 1 | 2].push(q));
    for (const r of inside) {
      const list = (per.get(r.id) ?? []).sort((a, b) => a - b);
      const own = outer.filter((h) => h.sides.includes(r.id));
      const mean = list.reduce((q, x) => q + x, 0) / Math.max(1, list.length);
      rooms.push({
        id: r.id, daylight: mean, dark: list[Math.floor(list.length * 0.1)] ?? 0, wanted: wantedDaylight(r.room?.roomType ?? 'other', settings.codes),
        sun: times.map((l, day) => l.filter((_t, k) => own.some((h) => lit.get(h.id)![day]![k])).length / 3) as [number, number, number],
      });
    }
  }
  return {
    daylight, sun, rooms,
    holes: outer.map((h) => {
      const got = lit.get(h.id)!.map((d) => d.filter(Boolean).length / 3) as [number, number, number];
      const could = times.flat().filter(({ dir }) => dir[0] * h.out.x - dir[2] * h.out.y > 0.05).length / 3;
      return { id: h.id, sun: got, free: could ? (got[0] + got[1] + got[2]) / could : 1 };
    }),
  };
}

/** Floor area that a grid covers with at least this value, m2. */
export const areaAbove = (g: Grid, x: number): number => g.values.reduce((n, q) => n + (q >= x ? 1 : 0), 0) * g.step * g.step;
