import { itemDef } from '@/catalog/items';
import { type RoomGeom, levelGeom } from '@/geometry/level';
import { distanceToRing, orientedRect, pointInRegion } from '@/geometry/polygon';
import { add, dist, dot, fromAngle, mad, mul, norm, rad, segmentCross, sub } from '@/geometry/vec';
import type { CameraView, Id, Item, Project, RoomType, Vec2, Vec3 } from '@/model/types';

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

/** Rooms worth a picture, the most telling first. */
export function showRooms(p: Project): { levelId: Id; id: Id; name: string }[] {
  const out: { levelId: Id; id: Id; name: string; rank: number; area: number }[] = [];
  for (const l of p.levels) for (const g of levelGeom(p, l.id).rooms) {
    if (!g.room) continue;
    const k = ORDER.indexOf(g.room.roomType);
    if (k >= 0) out.push({ levelId: l.id, id: g.room.id, name: g.room.name, rank: k, area: g.area });
  }
  return out.sort((a, b) => a.rank - b.rank || b.area - a.area).map(({ levelId, id, name }) => ({ levelId, id, name }));
}

/** View of the whole house from the street or from another side, at a height that suits it. */
export function houseCamera(p: Project, side: 'front' | 'back' | 'left' | 'right' | 'corner' | 'above' = 'corner', aspect = 1.6): Pick<CameraView, 'position' | 'target' | 'fov'> {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let top = 3;
  for (const l of p.levels) for (const r of levelGeom(p, l.id).footprint) {
    for (const q of r.outer) {
      minX = Math.min(minX, q.x);
      maxX = Math.max(maxX, q.x);
      minY = Math.min(minY, q.y);
      maxY = Math.max(maxY, q.y);
    }
    top = Math.max(top, l.elevation + l.height + 0.8);
  }
  if (!Number.isFinite(minX)) [minX, minY, maxX, maxY] = [0, 0, 10, 10];
  const c = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
  const road = { south: -90, north: 90, east: 0, west: 180 }[p.site.roadSide];
  const turn = { front: 0, corner: 33, left: -90, right: 90, back: 180, above: 28 }[side];
  const d = fromAngle(rad(road + turn));
  const w = Math.abs(d.y) * (maxX - minX) + Math.abs(d.x) * (maxY - minY);
  const deep = Math.abs(d.x) * (maxX - minX) + Math.abs(d.y) * (maxY - minY);
  const street = side === 'front' || side === 'corner';
  // From the street people stand on the far footpath at most, because behind it are other houses.
  const out = fromAngle(rad(road));
  const kerb = Math.max(...p.site.boundary.map((q) => dot(sub(q, c), out)), 6) + p.site.roadWidth + 4;
  const ideal = Math.max((w * 0.62) / (Math.tan(rad(19)) * aspect), (top * 0.85) / Math.tan(rad(19))) + deep / 2;
  const away = street ? Math.min(ideal, kerb / Math.cos(rad(turn))) : Math.min(ideal, 46);
  const gap = Math.max(4, away - deep / 2);
  const half = Math.max((w * 0.56) / (gap * aspect), (top * 0.62) / gap);
  const fov = Math.min(78, Math.max(26, (Math.atan(half) * 360) / Math.PI));
  const at = mad(c, d, side === 'above' ? away * 0.72 : away);
  // The other sides are seen from above the neighbours' roofs.
  const up = side === 'above' ? away * 0.95 : street ? 1.7 + top * 0.22 : top * 0.6 + away * 0.5;
  return { position: [at.x, up, -at.y], target: [c.x, side === 'above' ? top * 0.25 : top * (street ? 0.45 : 0.35), -c.y], fov };
}
