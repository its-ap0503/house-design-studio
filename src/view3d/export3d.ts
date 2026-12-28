import type { Material, Project } from '@/model/types';
import { HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import { type SurfacePictures, writeGlb } from '@/render/glb';
import { textureFor } from './textures';

const SIZE = 512;

async function jpeg(px: Uint8ClampedArray<ArrayBuffer>, quality: number): Promise<Uint8Array> {
  const c = new OffscreenCanvas(SIZE, SIZE);
  c.getContext('2d')!.putImageData(new ImageData(px, SIZE, SIZE), 0, 0);
  return new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer());
}

/** The app keeps slopes, roughness and shade in one picture. Other programs want a normal map and roughness in green. */
async function pictures(m: Material): Promise<SurfacePictures | null> {
  const set = await textureFor(m, SIZE).catch(() => null);
  if (!set) return null;
  const n = SIZE * SIZE * 4;
  const [colour, relief, rough] = [new Uint8ClampedArray(n), new Uint8ClampedArray(n), new Uint8ClampedArray(n)];
  for (let i = 0; i < n; i += 4) {
    const [x, y] = [set.detail[i]! / 127.5 - 1, 1 - set.detail[i + 1]! / 127.5];
    colour[i] = set.color[i]!;
    colour[i + 1] = set.color[i + 1]!;
    colour[i + 2] = set.color[i + 2]!;
    // Pictures in this kind of file run downwards, so the slope across them changes sides.
    relief[i] = (x + 1) * 127.5;
    relief[i + 1] = (y + 1) * 127.5;
    relief[i + 2] = (Math.sqrt(Math.max(0, 1 - x * x - y * y)) + 1) * 127.5;
    rough[i] = 255;
    rough[i + 1] = set.detail[i + 2]!;
    rough[i + 2] = 255;
    colour[i + 3] = relief[i + 3] = rough[i + 3] = 255;
  }
  const [a, b, c] = await Promise.all([jpeg(colour, 0.9), jpeg(relief, 0.92), jpeg(rough, 0.85)]);
  return { colour: a, relief: b, rough: c };
}

/** The whole house as a GLB file, with its furniture and surfaces but without the neighbours. */
export async function houseAsGlb(project: Project): Promise<Uint8Array<ArrayBuffer>> {
  const { ctx, chunks } = new HouseBuilder(buildItem, buildSite).build(project);
  return writeGlb(project, ctx, chunks, pictures);
}
