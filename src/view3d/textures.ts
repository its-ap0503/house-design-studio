import type { TextureSet } from '@/catalog/textures';
import type { Material } from '@/model/types';
import { textureKey } from '@/render/pack';
import type { Sky, SkyOptions } from '@/render/sky';
import type { TextureJob } from './texture.worker';

/** Runs picture-making jobs on a few threads, newest scene first come first served. */
class Crew {
  private workers = 0;
  private idle: Worker[] = [];
  private waiting: { job: TextureJob; done: (v: never) => void; failed: (e: Error) => void }[] = [];
  private running = new Map<number, { done: (v: never) => void; failed: (e: Error) => void }>();
  private next = 0;

  run<T>(job: { material: Material; size: number } | { sky: SkyOptions }, first = false): Promise<T> {
    return new Promise<T>((done, failed) => {
      const entry = { job: { ...job, id: ++this.next }, done: done as (v: never) => void, failed };
      if (first) this.waiting.unshift(entry);
      else this.waiting.push(entry);
      this.pump();
    });
  }

  private pump(): void {
    const max = Math.max(1, Math.min(8, (navigator.hardwareConcurrency || 4) - 1));
    while (this.waiting.length) {
      let w = this.idle.pop();
      if (!w) {
        if (this.workers >= max) return;
        this.workers++;
        w = new Worker(new URL('./texture.worker.ts', import.meta.url), { type: 'module', name: 'textures' });
      }
      const own = w;
      const { job, done, failed } = this.waiting.shift()!;
      this.running.set(job.id, { done, failed });
      const over = (f: () => void) => {
        this.running.delete(job.id);
        this.idle.push(own);
        f();
        this.pump();
      };
      own.onmessage = (e: MessageEvent<{ id: number; value: never }>) => over(() => done(e.data.value));
      own.onerror = (e) => over(() => failed(new Error(e.message)));
      own.postMessage(job);
    }
  }
}

const crew = new Crew();
const kept = new Map<string, Promise<TextureSet>>();
/** Finished pictures to remember; at 512 pixels each takes 2 MB. */
const KEEP = 260;

function generated(m: Material, size: number): Promise<TextureSet> {
  const key = `${size}|${textureKey(m)}`;
  let p = kept.get(key);
  if (p) kept.delete(key);
  else p = crew.run<TextureSet>({ material: m, size });
  kept.set(key, p);
  p.catch(() => kept.delete(key));
  // A large house has about ninety. Fewer than that, and all of them would be made again each time.
  const room = size > 512 ? 110 : KEEP;
  for (const k of kept.keys()) {
    if (kept.size <= room) break;
    kept.delete(k);
  }
  return p;
}

const images = new Map<string, Promise<HTMLImageElement>>();

/** Loads a picture the user brought in and draws it into a square map. */
async function imported(m: Material, size: number): Promise<TextureSet> {
  const url = m.image!;
  let p = images.get(url);
  if (!p) {
    p = new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('The picture could not be read'));
      i.src = url;
    });
    images.set(url, p);
  }
  const img = await p;
  const c = new OffscreenCanvas(size, size);
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  // Stored bottom row first, like every other map.
  g.translate(0, size);
  g.scale(1, -1);
  g.drawImage(img, 0, 0, size, size);
  const color = g.getImageData(0, 0, size, size).data;
  const detail = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < detail.length; i += 4) {
    detail[i] = detail[i + 1] = 128;
    detail[i + 2] = m.roughness * 255;
    detail[i + 3] = 255;
  }
  return { size, color, detail };
}

export const textureFor = (m: Material, size: number): Promise<TextureSet> => (m.pattern === 'image' && m.image ? imported(m, size) : generated(m, size));

let lastSky: { key: string; sky: Promise<Sky> } | null = null;

export function skyPicture(o: SkyOptions): Promise<Sky> {
  const key = JSON.stringify(o);
  if (lastSky?.key !== key) lastSky = { key, sky: crew.run<Sky>({ sky: o }, true) };
  return lastSky.sky;
}

/** A sky that is asked for only once, such as one of the hundreds in a film. Several are painted side by side. */
export const passingSky = (o: SkyOptions): Promise<Sky> => crew.run<Sky>({ sky: o });
