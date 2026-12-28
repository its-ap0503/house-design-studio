import type { MeshPart } from '@/build/mesh';
import { hexToRgb, kelvinToRgb, toLinear } from '@/catalog/colour';
import { material } from '@/catalog/materials';
import type { MaterialRef, Project, Vec3 } from '@/model/types';

/** Light given off by a material on one lamp, kcd/m2, or null when it does not glow. */
export type Glow = (ref: MaterialRef) => Vec3 | null;

const areas = new WeakMap<Float32Array, number>();

export function partArea(p: MeshPart): number {
  let a = areas.get(p.positions);
  if (a !== undefined) return a;
  a = 0;
  const v = p.positions;
  for (let i = 0; i < p.indices.length; i += 3) {
    const [x, y, z] = [p.indices[i]! * 3, p.indices[i + 1]! * 3, p.indices[i + 2]! * 3];
    const e1 = [v[y]! - v[x]!, v[y + 1]! - v[x + 1]!, v[y + 2]! - v[x + 2]!];
    const e2 = [v[z]! - v[x]!, v[z + 1]! - v[x + 1]!, v[z + 2]! - v[x + 2]!];
    a += 0.5 * Math.hypot(e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!);
  }
  areas.set(p.positions, a);
  return a;
}

/** Works out how bright each glowing surface of a lamp has to be to give the lumens asked for. */
export function glowOf(
  project: Project, parts: readonly { part: MeshPart; ref: MaterialRef }[], lumens: number | null, kelvin: number, on: boolean, opts: { lamps?: boolean; lampPower?: number }, scale = 1,
): Glow {
  const lampsOn = opts.lamps !== false && on;
  let flux = 0;
  for (const { part, ref } of parts) {
    const e = material(ref, project).emission ?? 0;
    if (e > 0) flux += e * partArea(part) * scale * Math.PI;
  }
  const k = lumens !== null && flux > 0 ? (lumens / 1000 / flux) * (opts.lampPower ?? 1) : 1.1;
  return (ref) => {
    const m = material(ref, project);
    if (!m.emission) return null;
    if (!lampsOn && m.pattern !== 'screen') return null;
    const l = m.emission * k;
    if (m.pattern === 'screen' || m.id === 'flame') {
      const [r, g, b] = m.pattern === 'screen' ? [1, 1, 1] : (hexToRgb(m.color).map(toLinear) as Vec3);
      return [r * l, g * l, b * l];
    }
    const c = kelvinToRgb(kelvin);
    const lum = c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    return [(c[0] / lum) * l, (c[1] / lum) * l, (c[2] / lum) * l];
  };
}
