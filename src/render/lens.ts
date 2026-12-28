import type { CameraView, Vec3 } from '@/model/types';

export type Shot = Pick<CameraView, 'position' | 'target' | 'fov' | 'aperture' | 'focus'>;

/** Tilts up to the first keep walls fully upright, from the second on the camera stays tilted: a level one would stretch the picture. */
const FULL = 0.42;
const NONE = 0.75;

/** Turns a tilted camera level and slides the picture instead, as a shift lens does, so that walls stay upright. `shift` counts half picture heights. */
export function straighten(v: Shot): { view: Shot; shift: number } {
  const d: Vec3 = [v.target[0] - v.position[0], v.target[1] - v.position[1], v.target[2] - v.position[2]];
  const flat = Math.hypot(d[0], d[2]);
  const tilt = Math.atan2(d[1], flat);
  const k = Math.min(1, Math.max(0, (NONE - Math.abs(tilt)) / (NONE - FULL)));
  const share = k * k * (3 - 2 * k);
  if (share === 0 || tilt === 0 || flat < 1e-3) return { view: v, shift: 0 };
  const rest = tilt * (1 - share);
  const turn = tilt - rest;
  return {
    view: { ...v, target: [v.target[0], v.position[1] + Math.tan(rest) * flat, v.target[2]], focus: v.focus ? v.focus * Math.cos(turn) : undefined },
    shift: Math.tan(turn) / Math.tan((v.fov * Math.PI) / 360),
  };
}

/** Focal length on 35 mm film that sees as much from top to bottom, in mm. Photographers think in these. */
export const lensOf = (fov: number): number => 12 / Math.tan((fov * Math.PI) / 360);
export const fovOf = (lens: number): number => (Math.atan(12 / lens) * 360) / Math.PI;
