import type { Id, ServicePoint, ServiceType } from '@/model/types';
import { nearestFace } from '@/services/walls';
import type { HouseContext } from './house';
import { MeshBuilder, type MeshPart } from './mesh';
import { type Chunk, PartSet, placement } from './parts';

/* What is seen of the wiring: switch boards, sockets, alarms and the distribution board. Taps and drains belong to what they serve. */

const PLATE = 0.088;
const MATERIALS = { plate: 'plastic-white', key: 'ceramic', dark: 'plastic-black' };

/** The back of a plate is at z = 0 and its middle at y = 0; it looks along z. */
function plateMesh(type: ServiceType): readonly MeshPart[] | null {
  const b = new MeshBuilder('plate');
  const plate = (w: number, h = PLATE, d = 0.009): void => { b.slot('plate').box(0, -h / 2, d / 2, w, h, d, { r: 0.003, seg: 2 }); };
  const rocker = (x: number, w = 0.026): void => { b.slot('key').group((g) => g.move(x, 0, 0.0095).rotX(-4).box(0, -0.029, 0, w, 0.058, 0.006, { r: 0.0015 })); };
  /** Three round holes, the earth on top. */
  const holes = (x: number, r: number): void => {
    b.slot('key').box(x, -0.029, 0.0095, 0.052, 0.058, 0.003, { r: 0.001 });
    for (const [dx, dy, k] of [[0, 0.013, 1.3], [-0.011, -0.007, 1], [0.011, -0.007, 1]] as const) b.slot('dark').group((g) => g.move(x + dx, dy, 0.011).rotX(90).cylinder(0, 0, 0, r * k, 0.0006, { seg: 14 }));
  };
  switch (type) {
    case 'switch':
      plate(0.222);
      for (const x of [-0.081, -0.052, -0.023, 0.006]) rocker(x);
      holes(0.064, 0.0028);
      break;
    case 'socket':
      plate(PLATE);
      holes(0, 0.0028);
      break;
    case 'socket-power':
      plate(0.148);
      holes(-0.026, 0.004);
      rocker(0.036);
      break;
    case 'ac-point':
    case 'geyser-point':
      plate(PLATE);
      rocker(0, 0.05);
      break;
    case 'tv':
    case 'data':
      plate(PLATE);
      b.slot('key').box(0, -0.029, 0.0095, 0.052, 0.058, 0.003, { r: 0.001 });
      if (type === 'tv') b.slot('dark').group((g) => g.move(0, 0, 0.011).rotX(90).cylinder(0, 0, 0, 0.005, 0.003, { seg: 14 }));
      else b.slot('dark').box(0, -0.007, 0.011, 0.015, 0.012, 0.0008);
      break;
    case 'bell':
      plate(0.075, 0.075);
      b.slot('key').group((g) => g.move(0, 0, 0.008).rotX(90).cylinder(0, 0, 0, 0.017, 0.005, { seg: 24, bevel: 0.001 }));
      break;
    case 'db':
      b.slot('plate').box(0, -0.15, 0.011, 0.4, 0.3, 0.022, { r: 0.004, seg: 2 });
      b.slot('key').box(0, -0.12, 0.023, 0.34, 0.24, 0.004, { r: 0.0015 });
      b.slot('dark').box(0.145, -0.012, 0.0265, 0.01, 0.024, 0.004, { r: 0.001 });
      break;
    case 'exhaust':
      b.slot('plate').box(0, -0.13, 0.012, 0.26, 0.26, 0.024, { r: 0.006, seg: 2 });
      b.slot('dark').box(0, -0.105, 0.0245, 0.21, 0.21, 0.001);
      for (let i = 0; i < 7; i++) b.slot('plate').group((g) => g.move(0, -0.09 + i * 0.03, 0.03).rotX(32).box(0, -0.002, 0, 0.212, 0.003, 0.024));
      break;
    default:
      return null;
  }
  return b.finish();
}

function alarmMesh(): readonly MeshPart[] {
  const b = new MeshBuilder('plate');
  b.cylinder(0, -0.012, 0, 0.055, 0.012, { seg: 32 });
  b.cylinder(0, -0.034, 0, 0.042, 0.022, { r1: 0.052, seg: 32, bevel: 0.002 });
  b.slot('dark').cylinder(0, -0.0345, 0, 0.004, 0.001, { seg: 10 });
  return b.finish();
}

const meshes = new Map<ServiceType, readonly MeshPart[] | null>();
const meshOf = (t: ServiceType): readonly MeshPart[] | null => {
  if (!meshes.has(t)) meshes.set(t, t === 'smoke' ? alarmMesh() : plateMesh(t));
  return meshes.get(t)!;
};

/** Plates of all points on a floor. */
export function buildPlates(ctx: HouseContext, index: number, points: readonly ServicePoint[]): Chunk {
  const level = ctx.levels[index]!;
  const geom = ctx.geoms[index]!;
  const set = new PartSet(level.id);
  const faces = geom.groups.flatMap((g) => g.faces);
  const put = (id: Id, type: ServiceType, parts: readonly MeshPart[], matrix: number[]): void => { set.instances.push({ key: `plate:${type}`, entityId: id, levelId: level.id, cls: 'item', parts, matrix, materials: MATERIALS }); };
  for (const s of points) {
    const parts = meshOf(s.type);
    if (!parts) continue;
    if (s.type === 'smoke') {
      put(s.id, s.type, parts, placement(s.position, level.elevation + Math.min(s.z, geom.clearHeight), 0));
      continue;
    }
    // On the wall itself, wherever the symbol of the plan stands before it.
    const f = nearestFace(faces, s.position);
    if (f && f.d < 0.2) put(s.id, s.type, parts, placement(f.p, level.elevation + s.z, f.rotation));
  }
  return set.finish(`plates:${level.id}`);
}
