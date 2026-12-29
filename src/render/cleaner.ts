import { desktop } from '@/store/desktop';

/** Called once when the better noise cleaner does not start and the app's own has to do. */
export const cleaner: { missing: (() => void) | null } = { missing: null };

/** Open Image Denoise, where the desktop app has it. */
export async function cleanWell(width: number, height: number, sum: Float32Array, extra: Float32Array, samples: number): Promise<Float32Array | null> {
  if (desktop.platform === 'web') return null;
  const n = width * height;
  const [color, albedo, normal] = [new Float32Array(n * 3), new Float32Array(n * 3), new Float32Array(n * 3)];
  const k = 1 / samples;
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
    color[i * 3 + c] = sum[i * 4 + c]! * k;
    albedo[i * 3 + c] = extra[i * 8 + c]! * k;
    normal[i * 3 + c] = extra[i * 8 + 4 + c]! * k;
  }
  const clean = await desktop.denoise({ width, height, color, albedo, normal }).catch(() => null);
  if (!clean) {
    cleaner.missing?.();
    cleaner.missing = null;
  }
  return clean;
}
