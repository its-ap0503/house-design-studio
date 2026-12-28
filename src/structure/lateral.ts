import type { HouseContext } from '@/build/house';
import { roofBase } from '@/build/house';
import { roofShape } from '@/build/roofs';
import { bounds } from '@/geometry/polygon';
import type { CodeSet, StructureSettings } from '@/model/types';
import type { Takedown } from './loads';
import type { FrameModel } from './model';
import { type LoadCase, emptyCase } from './solve';

/** Peak shaking of the ground to design for, as a share of gravity, by Indian earthquake zone (IS 1893, half the zone factor). */
export const ZONE_SHAKING = { none: 0, II: 0.05, III: 0.08, IV: 0.12, V: 0.18 } as const;

export interface Quake {
  /** Sway period, s, along x and along y. */
  period: [number, number];
  /** Sideways force as a share of the weight. */
  share: [number, number];
  weight: number;
  /** Total push at the foot, kN. */
  push: [number, number];
  /** Push on every floor from the first upper one. */
  floors: { x: number; y: number }[];
}

export interface Wind {
  /** Pressure on the walls at the top, kN/m2. */
  pressure: number;
  push: [number, number];
  floors: { x: number; y: number }[];
}

/** How far a frame gives way without breaking lets the design force shrink. */
const FORGIVING: Record<CodeSet, { ductile: number; plain: number }> = { IS: { ductile: 5, plain: 3 }, ACI: { ductile: 8, plain: 3 }, EC: { ductile: 3.9, plain: 1.5 } };

/** Share of the ground shaking, times gravity, that a building of a certain sway period feels. */
export function response(code: CodeSet, ground: StructureSettings['ground'], T: number): number {
  if (code === 'EC') {
    // Ground types A, B and D of the spectrum for strong earthquakes.
    const [S, tc] = { hard: [1, 0.4], medium: [1.2, 0.5], soft: [1.35, 0.8] }[ground] as [number, number];
    return S * 2.5 * (T <= tc ? 1 : tc / T);
  }
  // IS 1893:2016, 6.4.2 (static method). The American curve has the same shape with site factors on top.
  const top = { hard: 1, medium: 1.36, soft: 1.67 }[ground];
  const site = code === 'ACI' ? { hard: 1, medium: 1.2, soft: 1.5 }[ground] : 1;
  return site * (T <= top / 2.5 ? 2.5 : T <= 4 ? top / T : top / 4);
}

export function earthquake(ctx: HouseContext, model: FrameModel, loads: Takedown): Quake | null {
  const s = ctx.project.structure;
  const code = ctx.project.settings.codes;
  const shaking = ZONE_SHAKING[s.seismicZone];
  if (!shaking) return null;
  const pts = ctx.geoms[0]!.footprint.flatMap((r) => r.outer);
  if (!pts.length) return null;
  const b = bounds(pts);
  const h = model.heights[model.heights.length - 1]!;
  const size: [number, number] = [b.maxX - b.minX, b.maxY - b.minY];
  // Frames filled in with masonry: T = 0.09 h / √d (IS 1893, 7.6.2).
  const period = size.map((d) => (0.09 * h) / Math.sqrt(Math.max(d, 1))) as [number, number];
  const give = FORGIVING[code][s.ductile ? 'ductile' : 'plain'];
  const least = code === 'ACI' ? Math.max(0.01, 0.044 * 2.5 * shaking) : code === 'EC' ? 0.2 * shaking : { none: 0, II: 0.007, III: 0.011, IV: 0.016, V: 0.024 }[s.seismicZone];
  const share = period.map((T) => Math.max(least, (shaking * response(code, s.ground, T)) / give)) as [number, number];
  const weight = loads.floors.reduce((t, f) => t + f.shaken, 0);
  const push: [number, number] = [share[0] * weight, share[1] * weight];
  // Upper floors swing further: by height squared in India, by height elsewhere.
  const power = code === 'IS' ? 2 : 1;
  const lever = loads.floors.map((f, i) => f.shaken * model.heights[i + 1]! ** power);
  const sum = lever.reduce((t, x) => t + x, 0) || 1;
  return { period, share, weight, push, floors: lever.map((l) => ({ x: (push[0] * l) / sum, y: (push[1] * l) / sum })) };
}

/** Wind on the walls and the roof by IS 875 part 3, whose way of counting serves for the other codes too. */
export function windLoads(ctx: HouseContext, model: FrameModel): Wind | null {
  const s = ctx.project.structure;
  if (s.wind <= 0) return null;
  const factor = (z: number): number => {
    const [low, high] = { open: [1.05, 1.12], country: [1, 1.07], suburb: [0.91, 1.01], city: [0.8, 0.8] }[s.terrain] as [number, number];
    return z <= 10 ? low : Math.min(high, low + ((high - low) * (z - 10)) / 10);
  };
  const pressure = (z: number): number => (0.6 * (s.wind * factor(z)) ** 2 * 0.9) / 1000;
  const n = ctx.levels.length;
  const floors = Array.from({ length: n }, () => ({ x: 0, y: 0 }));
  const CF = 1.3;
  for (let i = 0; i < n; i++) {
    const pts = ctx.geoms[i]!.footprint.flatMap((r) => r.outer);
    if (!pts.length) continue;
    const b = bounds(pts);
    const h = ctx.levels[i]!.height;
    const p = pressure(ctx.levels[i]!.elevation + h) * CF;
    // Half of every storey is held by the floor above it, half by the one below, which for the lowest is the ground.
    for (const f of [i, i - 1]) if (floors[f]) {
      floors[f]!.x += (p * (b.maxY - b.minY) * h) / 2;
      floors[f]!.y += (p * (b.maxX - b.minX) * h) / 2;
    }
  }
  for (const r of ctx.byKind.roof) {
    if (r.hidden) continue;
    const base = roofBase(ctx, r);
    const f = model.heights.findIndex((h, i) => i > 0 && Math.abs(h - base) < 0.4) - 1;
    if (f < 0) continue;
    const high = r.style === 'flat' || r.pitch < 0.5 ? (r.parapet ?? 0) : Math.max(...roofShape(r, base).planes.flatMap((p) => p.points.map((q) => q.h))) - base;
    const b = bounds(r.polygon);
    const p = pressure(base + high) * CF * (r.style === 'flat' ? 1 : 0.6);
    floors[f]!.x += p * high * (b.maxY - b.minY);
    floors[f]!.y += p * high * (b.maxX - b.minX);
  }
  return { pressure: pressure(model.heights[n]!), push: [floors.reduce((t, f) => t + f.x, 0), floors.reduce((t, f) => t + f.y, 0)], floors };
}

/** A load case that pushes every floor along x or y, or turns it. */
export function pushCase(floors: readonly { x: number; y: number }[], way: 'x' | 'y', arm?: readonly number[]): LoadCase {
  const c = emptyCase();
  floors.forEach((f, i) => c.slabs.set(i, arm ? [0, 0, f[way] * arm[i]!] : way === 'x' ? [f.x, 0, 0] : [0, f.y, 0]));
  return c;
}
