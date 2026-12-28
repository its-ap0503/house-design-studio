import { hasTexture, UNIT_PATTERNS } from '@/catalog/textures';
import type { Material } from '@/model/types';
import { textureKey } from '@/render/pack';
import { textureFor } from '@/view3d/textures';

/** Pictures of materials for drawings and swatches, at falling sizes so that small repeats stay smooth. */
interface Tile {
  levels: HTMLCanvasElement[];
}

const tiles = new Map<string, Tile | 'loading'>();
const listeners = new Set<() => void>();
let queued = false;

/** Tells when more pictures have arrived. */
export function onTiles(f: () => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

function announce(): void {
  if (queued) return;
  queued = true;
  setTimeout(() => {
    queued = false;
    for (const f of listeners) f();
  }, 60);
}

const SIZE = 256;

function load(m: Material, key: string): void {
  tiles.set(key, 'loading');
  textureFor(m, SIZE).then(
    (t) => {
      const levels: HTMLCanvasElement[] = [];
      const c = document.createElement('canvas');
      c.width = c.height = t.size;
      // Occlusion gives joints and grain some depth without a light.
      const px = new Uint8ClampedArray(t.color);
      for (let i = 0; i < px.length; i += 4) {
        const k = 0.35 + 0.65 * (t.detail[i + 3]! / 255);
        for (let j = 0; j < 3; j++) px[i + j] = px[i + j]! * k;
        px[i + 3] = 255;
      }
      c.getContext('2d')!.putImageData(new ImageData(px, t.size, t.size), 0, 0);
      levels.push(c);
      for (let s = t.size / 2; s >= 8; s /= 2) {
        const d = document.createElement('canvas');
        d.width = d.height = s;
        const g = d.getContext('2d')!;
        g.imageSmoothingQuality = 'high';
        g.drawImage(levels.at(-1)!, 0, 0, s, s);
        levels.push(d);
      }
      tiles.set(key, { levels });
      announce();
    },
    () => tiles.delete(key),
  );
}

/** Repeating picture of a material, about `px` pixels across. Null while it is being made or when the material is plain. */
export function tileOf(m: Material, px: number): HTMLCanvasElement | null {
  if (!hasTexture(m) || (UNIT_PATTERNS.has(m.pattern) && px < 0)) return null;
  const key = textureKey(m);
  const t = tiles.get(key);
  if (!t) load(m, key);
  if (!t || t === 'loading') return null;
  let i = 0;
  while (i < t.levels.length - 1 && t.levels[i + 1]!.width >= px) i++;
  return t.levels[i]!;
}

const urls = new Map<string, string>();

/** The same picture as an address for CSS, for swatches in the interface. */
export function tileUrl(m: Material): string | null {
  if (!hasTexture(m)) return null;
  const key = textureKey(m);
  let u = urls.get(key);
  if (u) return u;
  const c = tileOf(m, 128);
  if (!c) return null;
  const d = document.createElement('canvas');
  d.width = d.height = 96;
  const g = d.getContext('2d')!;
  g.translate(0, 96);
  g.scale(1, -1);
  // A close look for large repeats, so that the grain can be seen.
  const part = UNIT_PATTERNS.has(m.pattern) ? 1 : Math.min(1, 0.9 / (m.scale || 1));
  const full = tileOf(m, 256)!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(full, 0, 0, full.width * part, full.height * part, 0, 0, 96, 96);
  u = d.toDataURL('image/jpeg', 0.85);
  urls.set(key, u);
  return u;
}
