import { makeTexture } from '@/catalog/textures';
import type { Material } from '@/model/types';
import { type SkyOptions, makeSky } from '@/render/sky';

export type TextureJob = { id: number; material: Material; size: number } | { id: number; sky: SkyOptions };

self.onmessage = (e: MessageEvent<TextureJob>) => {
  const job = e.data;
  if ('sky' in job) {
    const sky = makeSky(job.sky);
    self.postMessage({ id: job.id, value: sky }, { transfer: [sky.data.buffer] });
  } else {
    const t = makeTexture(job.material, job.size);
    self.postMessage({ id: job.id, value: t }, { transfer: [t.color.buffer, t.detail.buffer] });
  }
};
