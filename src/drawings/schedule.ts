import type { Opening, UnitSystem, Vec2 } from '@/model/types';
import { mad } from '@/geometry/vec';
import { dimension } from './dims';
import type { Built } from './elevation';
import { type Solid, type ViewFrame, lookAt } from './hidden';
import type { Prim } from './prims';
import { glassStrokes } from './upright';

const LOOSE = new Set(['curtain', 'rod', 'shade']);

/** One door or window seen straight on from outside, standing on its floor line, with its width and height. x = 0 is its middle. */
export function drawOpening({ chunks, ctx }: Built, o: Opening, mm: number, t: number, units: UnitSystem): Prim[] {
  const { project } = ctx;
  const g = ctx.geoms.find((q) => q.level.id === o.levelId);
  const w = g?.walls.get(o.wallId);
  if (!g || !w) return [];
  const solids: Solid[] = [];
  const tones: string[] = [];
  for (const c of chunks) for (const i of c.instances) if (i.entityId === o.id) for (const p of i.parts) {
    if (LOOSE.has(p.slot)) continue;
    solids.push({ part: p, matrix: i.matrix, tone: tones.push(i.materials[p.slot] ?? 'plastic-white') - 1, owner: 0, crease: 24, most: 2 });
  }
  const c = mad(w.wall.a, w.dir, o.t);
  // From the side the leaf does not swing to, or from outside.
  const inside = g.rooms.some((r) => r.faces.some((f) => f.wallId === w.wall.id && f.side === 'left'));
  const ahead: Vec2 = w.wall.role === 'exterior' && inside ? w.normal : { x: -w.normal.x, y: -w.normal.y };
  const y = g.level.elevation;
  const frame: ViewFrame = { origin: c, ahead, near: -Infinity, far: Infinity, step: Math.max(0.002, mm * 0.08), box: { minX: -o.width / 2 - 0.15, maxX: o.width / 2 + 0.15, minY: y - 0.02, maxY: y + o.sill + o.height + 0.12 } };
  const v = lookAt(solids, frame);
  const drop = (p: Vec2): Vec2 => ({ x: p.x, y: p.y - y });
  const out: Prim[] = [];
  for (const p of glassStrokes(v, tones, project, { units, mm, text: t }, { layer: 'glass', weight: 0.09, color: 'soft' })) if (p.k === 'line') out.push({ ...p, a: drop(p.a), b: drop(p.b) });
  for (const s of v.strokes) out.push({ k: 'path', pts: s.pts.map(drop), pen: { layer: 'view', weight: [0, 0.1, 0.2, 0.3, 0.35][s.cls]!, color: s.cls === 1 ? 'soft' : 'ink' } });
  const left = -o.width / 2 - 0.06;
  out.push(...dimension({ x: left, y: o.sill }, { x: left, y: o.sill + o.height }, 3.4 * mm * t, units, mm, { size: 1.5 * t, feet: false }));
  if (o.sill > 0.2) out.push(...dimension({ x: left, y: 0 }, { x: left, y: o.sill }, 3.4 * mm * t, units, mm, { size: 1.5 * t, feet: false }));
  return out;
}
