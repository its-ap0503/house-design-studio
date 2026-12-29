import { roofShape } from '@/build/roofs';
import { itemDef } from '@/catalog/items';
import { type RoomGeom, levelGeom } from '@/geometry/level';
import { distanceToRing, orientedRect, pointInRegion } from '@/geometry/polygon';
import { add, dist, dot, fromAngle, mad, mul, norm, rad, segmentCross, sub } from '@/geometry/vec';
import type { CameraView, Id, Item, Project, Roof, RoomType, Vec2, Vec3 } from '@/model/types';

const EYE = 1.5;

/** Distance from a point to the walls of its room in a direction. */
function reach(g: RoomGeom, p: Vec2, d: Vec2): number {
  const far = mad(p, d, 60);
  let best = 60;
  for (const ring of [g.region.outer, ...g.region.holes]) for (let i = 0; i < ring.length; i++) {
    const hit = segmentCross(p, far, ring[i]!, ring[(i + 1) % ring.length]!);
    if (hit) best = Math.min(best, dist(p, hit.point));
  }
  return best;
}

/** Place and direction that show a room at its best: from a clear corner, looking across the furniture. */
export function roomCamera(p: Project, levelId: Id, roomId: Id): Pick<CameraView, 'position' | 'target' | 'fov'> | null {
  const lg = levelGeom(p, levelId);
  const g = lg.rooms.find((r) => r.room?.id === roomId || r.id === roomId);
  if (!g) return null;
  const floor = lg.level.elevation;
  const items = Object.values(p.entities).filter((e): e is Item => e.kind === 'item' && e.levelId === levelId && !e.hidden && pointInRegion(e.position, g.region));
  const solid = items.filter((e) => { const d = itemDef(e.type); return d && !d.flat && d.mount !== 'ceiling' && e.z < 1.3; }).map((e) => ({ e, ring: orientedRect(e.position, e.size[0], e.size[1], rad(e.rotation)) }));
  // The thing people should see: the bed, the sofa, the kitchen or the bath.
  const star = items.find((e) => /^(bed|bed-poster|bunk-bed)$/.test(e.type)) ?? items.find((e) => /^sofa/.test(e.type)) ?? items.find((e) => /^(dining-table|kitchen-run|kitchen-island|vanity|bathtub|desk|mandir)$/.test(e.type));
  const focus = star ? mul(add(star.position, g.center), 0.5) : g.center;
  const spots: Vec2[] = [];
  const ring = g.region.outer;
  const inset = Math.min(0.5, g.clear * 0.4);
  for (let i = 0; i < ring.length; i++) {
    const v = ring[i]!;
    const a = norm(sub(ring[(i + ring.length - 1) % ring.length]!, v));
    const b = norm(sub(ring[(i + 1) % ring.length]!, v));
    const q = add(v, mul(add(a, b), inset));
    spots.push(q, mad(q, norm(sub(focus, q)), inset * 0.6));
    const m = mul(add(v, ring[(i + 1) % ring.length]!), 0.5);
    spots.push(mad(m, norm(sub(focus, m)), inset));
  }
  let best: { at: Vec2; dir: Vec2; score: number } | null = null;
  for (const at of spots) {
    if (!pointInRegion(at, g.region) || distanceToRing(at, ring) < Math.min(0.22, inset * 0.7)) continue;
    let near = 9;
    for (const s of solid) {
      const inside = Math.min(9, dist(at, s.e.position) - Math.hypot(s.e.size[0], s.e.size[1]) / 2);
      const tall = s.e.size[2] + s.e.z > EYE - 0.25;
      near = Math.min(near, tall ? inside * 0.7 : inside);
    }
    if (near < -0.25) continue;
    const dir = norm(sub(focus, at));
    // Room seen within a wide lens, less where something stands right in front.
    let seen = 0;
    for (let k = -3; k <= 3; k++) {
      const d = fromAngle(Math.atan2(dir.y, dir.x) + k * 0.16);
      let r = reach(g, at, d);
      for (const s of solid) if (s.e.size[2] + s.e.z > EYE - 0.1) {
        const c = sub(s.e.position, at);
        const along = dot(c, d);
        if (along > 0 && Math.abs(c.x * d.y - c.y * d.x) < Math.min(s.e.size[0], s.e.size[1]) / 2) r = Math.min(r, along);
      }
      seen += Math.min(r, 9);
    }
    const front = star ? Math.max(0, dot(norm(sub(at, star.position)), fromAngle(rad(star.rotation - 90)))) : 0.5;
    const score = seen / 7 + Math.min(near, 0.8) * 1.4 + front * 1.2;
    if (!best || score > best.score) best = { at, dir, score };
  }
  if (!best) best = { at: g.center, dir: { x: 0, y: 1 }, score: 0 };
  const y = floor + Math.min(EYE, lg.clearHeight * 0.55);
  const look = Math.max(1.5, Math.min(6, dist(best.at, focus)));
  return {
    position: [best.at.x, y, -best.at.y] as Vec3,
    target: [best.at.x + best.dir.x * look, y - look * 0.09, -(best.at.y + best.dir.y * look)] as Vec3,
    fov: g.area < 9 ? 66 : 58,
  };
}

const ORDER: RoomType[] = ['living', 'family', 'dining', 'kitchen', 'master', 'bedroom', 'kids', 'guest', 'study', 'library', 'theatre', 'bath', 'foyer', 'pooja', 'courtyard', 'terrace'];

/** Rooms worth a picture, the most telling first. A second bath is called Bath 2 here, as lists of views need to tell them apart. */
export function showRooms(p: Project): { levelId: Id; id: Id; name: string }[] {
  const out: { levelId: Id; id: Id; name: string; rank: number; area: number }[] = [];
  for (const l of p.levels) for (const g of levelGeom(p, l.id).rooms) {
    if (!g.room) continue;
    const k = ORDER.indexOf(g.room.roomType);
    if (k >= 0) out.push({ levelId: l.id, id: g.room.id, name: g.room.name, rank: k, area: g.area });
  }
  const names = new Set<string>();
  const own = (name: string): string => {
    let s = name;
    for (let n = 2; names.has(s); n++) s = `${name} ${n}`;
    names.add(s);
    return s;
  };
  return out.sort((a, b) => a.rank - b.rank || b.area - a.area).map(({ levelId, id, name }) => ({ levelId, id, name: own(name) }));
}

/** Points around the house that have to be in the picture: the outline of every floor, and the top of the roof. */
function hull(p: Project): Vec3[] {
  const out: Vec3[] = [];
  const levels = [...p.levels].sort((a, b) => a.elevation - b.elevation);
  levels.forEach((l, i) => {
    const foot = levelGeom(p, l.id).footprint;
    const last = i === levels.length - 1;
    const roofs = Object.values(p.entities).filter((e): e is Roof => e.kind === 'roof' && e.levelId === l.id && !e.hidden);
    const pitched = roofs.filter((e) => e.style !== 'flat').flatMap((e) => roofShape(e, l.elevation + (e.base ?? l.height)));
    const top = l.elevation + l.height + (last && !pitched.length ? Math.max(0.5, ...roofs.map((e) => e.parapet ?? 0)) : 0);
    for (const r of foot) for (const q of r.outer) out.push([q.x, i ? l.elevation : 0, -q.y], [q.x, top, -q.y]);
    for (const q of pitched) for (const plane of q.planes) for (const c of plane.points) out.push([c.x, c.h + q.thickness, -c.y]);
  });
  // Before anything is built the plot itself is what there is to see.
  if (!out.length) for (const q of p.site.boundary) out.push([q.x, 0, -q.y], [q.x, 3, -q.y]);
  if (!out.length) for (const x of [0, 10]) for (const z of [0, -10]) out.push([x, 0, z], [x, 3, z]);
  return out;
}

export type HouseSide = 'front' | 'back' | 'left' | 'right' | 'corner' | 'corner2' | 'above';

/**
 * View of the whole house from the street or from another side. The house fills most of the picture. A picture that is taller than wide would be mostly road and
 * sky from the street, so `high` looks from above the street, where the garden fills it.
 */
export function houseCamera(p: Project, side: HouseSide = 'corner', aspect = 1.6, high = false): Pick<CameraView, 'position' | 'target' | 'fov'> {
  const pts = hull(p);
  if (side === 'above') for (const q of p.site.boundary) pts.push([q.x, 0, -q.y], [q.x, 1.5, -q.y]);
  if (side === 'back') for (const e of Object.values(p.entities)) if (e.kind === 'slab' && (e.use === 'pool' || e.use === 'deck')) for (const q of e.polygon) pts.push([q.x, 0, -q.y]);
  const span = (k: 0 | 1 | 2): [number, number] => [Math.min(...pts.map((q) => q[k])), Math.max(...pts.map((q) => q[k]))];
  const [[x0, x1], [, top], [z0, z1]] = [span(0), span(1), span(2)];
  const c = { x: (x0 + x1) / 2, y: -(z0 + z1) / 2 };
  const road = { south: -90, north: 90, east: 0, west: 180 }[p.site.roadSide];
  const turn = { front: 4, corner: 34, corner2: -34, left: -90, right: 90, back: 172, above: 32 }[side];
  const d = fromAngle(rad(road + turn));
  const w = Math.abs(d.y) * (x1 - x0) + Math.abs(d.x) * (z1 - z0);
  const deep = Math.abs(d.x) * (x1 - x0) + Math.abs(d.y) * (z1 - z0);
  const street = !high && (side === 'front' || side === 'corner' || side === 'corner2');
  // From the street people stand on the far footpath at most, because behind it are other houses.
  const out = fromAngle(rad(road));
  const kerb = Math.max(...p.site.boundary.map((q) => dot(sub(q, c), out)), 6) + p.site.roadWidth + 3;
  const ideal = Math.max((w * 0.6) / (Math.tan(rad(19)) * aspect), (top * 0.8) / Math.tan(rad(17))) + deep / 2;
  const away = street ? Math.min(ideal, kerb / Math.cos(rad(turn))) : Math.min(ideal, high ? 75 : 46);
  const at = mad(c, d, side === 'above' ? away * 0.78 : away);
  // The other sides are seen from above the neighbours' roofs.
  const up = side === 'above' ? away * 0.92 : street ? 2 + top * 0.2 : top * 0.55 + away * (high ? 0.6 : 0.42);
  return aim(pts, [at.x, up, -at.y], [c.x, top * 0.45, -c.y], aspect, side === 'above' ? 0 : 0.02);
}

/** Looks into one floor from above, a little from the road, so that walls show their inner faces. */
export function floorCamera(p: Project, levelId: Id, aspect = 1.6): Pick<CameraView, 'position' | 'target' | 'fov'> {
  const lg = levelGeom(p, levelId);
  const y = lg.level.elevation;
  const pts: Vec3[] = lg.footprint.flatMap((r) => r.outer.flatMap((q): Vec3[] => [[q.x, y, -q.y], [q.x, y + lg.level.height, -q.y]]));
  if (!pts.length) return houseCamera(p, 'above', aspect);
  const [xs, zs] = [pts.map((q) => q[0]), pts.map((q) => q[2])];
  const c: Vec3 = [(Math.min(...xs) + Math.max(...xs)) / 2, y, (Math.min(...zs) + Math.max(...zs)) / 2];
  const away = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs), 6) * 1.9;
  const d = fromAngle(rad({ south: -90, north: 90, east: 0, west: 180 }[p.site.roadSide]));
  const tilt = rad(66);
  return aim(pts, [c[0] + d.x * away * Math.cos(tilt), y + away * Math.sin(tilt), c[2] - d.y * away * Math.cos(tilt)], c, aspect, 0);
}

/** Where to stand for a picture of everything around: near the middle of the room, clear of walls and furniture. */
export function roundCamera(p: Project, levelId: Id, roomId: Id): Pick<CameraView, 'position' | 'target' | 'fov'> | null {
  const from = roomCamera(p, levelId, roomId);
  const lg = levelGeom(p, levelId);
  const g = lg.rooms.find((r) => r.room?.id === roomId || r.id === roomId);
  if (!from || !g) return from;
  const items = Object.values(p.entities).filter((e): e is Item => e.kind === 'item' && e.levelId === levelId && !e.hidden && e.z < EYE && e.z + e.size[2] > 0.5 && !itemDef(e.type)?.flat);
  const [xs, ys] = [g.region.outer.map((q) => q.x), g.region.outer.map((q) => q.y)];
  let best = { at: g.center, score: -Infinity };
  for (let i = 1; i < 16; i++) for (let j = 1; j < 16; j++) {
    const at = { x: Math.min(...xs) + ((Math.max(...xs) - Math.min(...xs)) * i) / 16, y: Math.min(...ys) + ((Math.max(...ys) - Math.min(...ys)) * j) / 16 };
    if (!pointInRegion(at, g.region)) continue;
    const clear = Math.min(distanceToRing(at, g.region.outer), ...items.map((e) => dist(at, e.position) - Math.hypot(e.size[0], e.size[1]) / 2 + (e.z + e.size[2] < 1 ? 0.5 : 0)));
    const score = Math.min(clear, 1.4) - dist(at, g.center) * 0.12;
    if (score > best.score) best = { at, score };
  }
  const y = lg.level.elevation + Math.min(EYE, lg.clearHeight * 0.55);
  return { position: [best.at.x, y, -best.at.y], target: [from.target[0], y, from.target[2]], fov: 75 };
}

/** Turns and zooms from a place until some points sit in the middle and fill the picture. */
function aim(pts: readonly Vec3[], eye: Vec3, towards: Vec3, aspect: number, lift: number): Pick<CameraView, 'position' | 'target' | 'fov'> {
  let target = towards;
  let half = 0.4;
  for (let i = 0; i < 6; i++) {
    const f = unit([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
    const r = unit([-f[2], 0, f[0]]);
    const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    let [l0, l1, m0, m1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const q of pts) {
      const v: Vec3 = [q[0] - eye[0], q[1] - eye[1], q[2] - eye[2]];
      const z = Math.max(0.5, v[0] * f[0] + v[1] * f[1] + v[2] * f[2]);
      const x = (v[0] * r[0] + v[1] * r[1] + v[2] * r[2]) / z;
      const y = (v[0] * u[0] + v[1] * u[1] + v[2] * u[2]) / z;
      [l0, l1, m0, m1] = [Math.min(l0, x), Math.max(l1, x), Math.min(m0, y), Math.max(m1, y)];
    }
    half = Math.max((l1 - l0) / 2 / aspect / 0.86, (m1 - m0) / 2 / 0.7);
    // A little more sky than ground around the house.
    const [cx, cy] = [(l0 + l1) / 2, (m0 + m1) / 2 + half * lift];
    const reach0 = Math.hypot(target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]);
    target = [0, 1, 2].map((k) => eye[k]! + (f[k]! + r[k]! * cx + u[k]! * cy) * reach0) as Vec3;
  }
  return { position: eye, target, fov: Math.min(80, Math.max(18, (Math.atan(half) * 360) / Math.PI)) };
}

const unit = (v: Vec3): Vec3 => {
  const l = Math.hypot(...v) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};
