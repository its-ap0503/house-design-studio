import { stairLayout } from '@/build/stairs';
import { itemRank } from '@/drawings/plan';
import { itemDef } from '@/catalog/items';
import { levelGeom } from '@/geometry/level';
import { bounds, convexOverlap, distanceToRing, pointInRegion, pointInRing, ringArea } from '@/geometry/polygon';
import { dist, mad, mid, nearestOnSegment, norm, perp, sub } from '@/geometry/vec';
import { extent, outline } from '@/model/edit';
import type { Entity, Id, Project, Vec2 } from '@/model/types';
import type { PlanSettings } from '@/store/store';

const onPath = (p: Vec2, pts: readonly Vec2[], closed = false): number => {
  let d = Infinity;
  for (let i = closed ? 0 : 1; i < pts.length; i++) d = Math.min(d, nearestOnSegment(p, pts[(i + pts.length - 1) % pts.length]!, pts[i]!).distance);
  return d;
};

/** What the plan currently shows, so that hidden things cannot be picked. */
export function pickable(e: Entity, s: Pick<PlanSettings, 'furniture' | 'dimensions' | 'services' | 'columns'>): boolean {
  if (e.hidden) return false;
  if (e.kind === 'item') return s.furniture;
  if (e.kind === 'dimension') return s.dimensions;
  if (e.kind === 'service') return s.services;
  if (e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing') return s.columns;
  return true;
}

/** Everything under a point, the most likely first. `tol` is a few pixels in metres. */
export function hitTest(p: Project, levelId: Id, at: Vec2, tol: number, s: PlanSettings, mm: number): Id[] {
  const hits: { id: Id; rank: number; size: number }[] = [];
  const put = (id: Id, rank: number, size = 0): void => void hits.push({ id, rank, size });
  const level = p.levels.find((l) => l.id === levelId);
  for (const id in p.entities) {
    const e = p.entities[id]!;
    if (e.levelId !== levelId || !pickable(e, s)) continue;
    switch (e.kind) {
      case 'text': {
        const w = Math.max(...e.text.split('\n').map((l) => l.length)) * e.size * 0.55 * mm;
        const h = e.text.split('\n').length * e.size * 1.6 * mm;
        if (at.x > e.position.x - tol && at.x < e.position.x + w + tol && at.y > e.position.y - h - tol && at.y < e.position.y + e.size * 1.4 * mm + tol) put(id, 0);
        break;
      }
      case 'dimension': {
        const n = perp(norm(sub(e.b, e.a)));
        const a = mad(e.a, n, e.offset);
        const b = mad(e.b, n, e.offset);
        if (nearestOnSegment(at, a, b).distance < tol || dist(at, mad(mid(a, b), n, 1.4 * mm)) < 2.5 * mm) put(id, 1);
        break;
      }
      case 'section':
        if (nearestOnSegment(at, e.a, e.b).distance < tol || dist(at, e.a) < 4 * mm + tol || dist(at, e.b) < 4 * mm + tol) put(id, 1);
        break;
      case 'service':
        if (dist(at, e.position) < 0.18 + tol) put(id, 1);
        break;
      case 'opening':
        if (pointInRing(at, outline(p, e)) || onPath(at, outline(p, e), true) < tol * 0.7) put(id, 2);
        break;
      case 'column':
        if (pointInRing(at, outline(p, e)) || onPath(at, outline(p, e), true) < tol * 0.6) put(id, 2.5);
        break;
      case 'item': {
        const ring = outline(p, e);
        if (pointInRing(at, ring) || (Math.min(e.size[0], e.size[1]) < tol * 2 && onPath(at, ring, true) < tol)) put(id, itemDef(e.type)?.flat ? 5 : 3 - itemRank(e) * 0.05, e.size[0] * e.size[1]);
        break;
      }
      case 'wall':
        if (nearestOnSegment(at, e.a, e.b).distance < Math.max(tol * 0.8, e.thickness / 2)) put(id, 4);
        break;
      case 'beam':
        if (nearestOnSegment(at, e.a, e.b).distance < Math.max(tol, e.width / 2)) put(id, 4.2);
        break;
      case 'railing':
        if (onPath(at, e.path, e.closed) < Math.max(tol, e.use === 'hedge' ? 0.28 : 0.08)) put(id, 4.4);
        break;
      case 'footing':
        if (onPath(at, outline(p, e), true) < tol) put(id, 4.5);
        break;
      case 'stair':
        if (level && pointInRing(at, stairLayout(e, e.rise ?? level.height).footprint)) put(id, 4.6);
        break;
      case 'roof':
        // Roofs lie over everything, so only their edge can be taken hold of.
        if (onPath(at, e.polygon, true) < tol) put(id, 4.8);
        break;
      case 'slab': {
        const inside = pointInRing(at, e.polygon);
        if (e.use === 'canopy' ? distanceToRing(at, e.polygon) < tol : inside || distanceToRing(at, e.polygon) < tol) put(id, 6, ringArea(e.polygon));
        break;
      }
      case 'underlay':
        if (!e.locked && pointInRing(at, outline(p, e))) put(id, 9);
        break;
      case 'room':
        break;
    }
  }
  for (const r of levelGeom(p, levelId).rooms) if (r.room && !r.room.hidden && pointInRegion(at, r.region)) put(r.room.id, 7, r.area);
  return hits.sort((a, b) => a.rank - b.rank || a.size - b.size).map((h) => h.id);
}

/** Entities in a rectangle: all those it touches, or only those wholly inside. */
export function inBox(p: Project, levelId: Id, a: Vec2, b: Vec2, touch: boolean, s: PlanSettings): Id[] {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  const box = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const out: Id[] = [];
  for (const id in p.entities) {
    const e = p.entities[id]!;
    if (e.levelId !== levelId || !pickable(e, s) || e.kind === 'room' || e.kind === 'opening' || (e.kind === 'underlay' && e.locked)) continue;
    const pts = extent(p, e);
    if (!pts.length) continue;
    const q = bounds(pts);
    if (q.minX >= x0 && q.maxX <= x1 && q.minY >= y0 && q.maxY <= y1) out.push(id);
    else if (touch) {
      const ring = outline(p, e);
      if (ring.length === 4 ? convexOverlap(ring, box) : pts.some((v) => v.x >= x0 && v.x <= x1 && v.y >= y0 && v.y <= y1)) out.push(id);
    }
  }
  return out;
}

/** Adds the other members of the groups that are touched. */
export function withGroups(p: Project, ids: readonly Id[]): Id[] {
  const groups = new Set(ids.map((id) => p.entities[id]?.groupId).filter(Boolean));
  if (!groups.size) return [...ids];
  const out = new Set(ids);
  for (const id in p.entities) if (groups.has(p.entities[id]!.groupId)) out.add(id);
  return [...out];
}
