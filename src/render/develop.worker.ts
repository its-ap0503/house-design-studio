import { type DevelopOptions, type Light, develop } from './tonemap';

/* Turns light into colours and files, away from the window. */

export interface DevelopJob {
  id: number;
  /** Name of the picture, so that its small copy is made only once. */
  of: string;
  light: Light;
  width: number;
  height: number;
  options: DevelopOptions;
  /** A picture to show, or the bytes of a file. */
  out: 'show' | 'png' | 'jpeg' | 'webp';
  quality?: number;
  /** Widest picture to show, for a quick look. */
  most?: number;
  /** Also makes a small one for lists, as a data address. */
  thumb?: boolean;
  /** Tells viewers that this is a picture of everything around. */
  panorama?: boolean;
}

export type DevelopSay = { id: number; bitmap?: ImageBitmap; bytes?: Uint8Array<ArrayBuffer>; thumb?: string; error?: string };

/** Note inside a JPEG by which phones and websites know that they can turn the picture around. */
export function markPanorama(jpeg: Uint8Array, width: number, height: number): Uint8Array<ArrayBuffer> {
  const note = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" GPano:ProjectionType="equirectangular" GPano:UsePanoramaViewer="True" GPano:FullPanoWidthPixels="${width}" GPano:FullPanoHeightPixels="${height}" GPano:CroppedAreaImageWidthPixels="${width}" GPano:CroppedAreaImageHeightPixels="${height}" GPano:CroppedAreaLeftPixels="0" GPano:CroppedAreaTopPixels="0"/></rdf:RDF></x:xmpmeta>`;
  const body = new TextEncoder().encode(`http://ns.adobe.com/xap/1.0/\0${note}`);
  const out = new Uint8Array(jpeg.length + body.length + 4);
  out.set(jpeg.subarray(0, 2));
  out.set([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255], 2);
  out.set(body, 6);
  out.set(jpeg.subarray(2), 6 + body.length);
  return out;
}

/** A smaller copy of a picture's light, for looks that have to come at once. */
export function reduce(light: Light, width: number, height: number, most: number): { light: Light; width: number; height: number } {
  const k = Math.ceil(width / most);
  if (k <= 1) return { light, width, height };
  const [w, h] = [Math.floor(width / k), Math.max(1, Math.floor(height / k))];
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) {
    const s = (Math.min(height - 1, y * k + j) * width + x * k + i) * 3;
    const o = (y * w + x) * 3;
    // Lamps are held back, or one bright pixel would whiten its whole neighbourhood.
    for (let c = 0; c < 3; c++) out[o + c]! += Math.min(light[s + c]!, 1e4) / (k * k);
  }
  return { light: out, width: w, height: h };
}

async function tiny(c: OffscreenCanvas): Promise<string> {
  const k = Math.min(1, 360 / Math.max(c.width, c.height));
  const t = new OffscreenCanvas(Math.max(1, Math.round(c.width * k)), Math.max(1, Math.round(c.height * k)));
  const g = t.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, t.width, t.height);
  const bytes = new Uint8Array(await (await t.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer());
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return `data:image/webp;base64,${btoa(text)}`;
}

let small: { of: string; light: Light; width: number; height: number } | null = null;

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async ({ data: m }: MessageEvent<DevelopJob>) => {
    try {
      if (m.out === 'show') {
        const key = `${m.of} ${m.most}`;
        if (m.most && small?.of !== key) small = { of: key, ...reduce(m.light, m.width, m.height, m.most) };
        const s = m.most ? small! : m;
        const image = new ImageData(develop(s.light, s.width, s.height, m.options), s.width, s.height);
        const bitmap = await createImageBitmap(image);
        return self.postMessage({ id: m.id, bitmap } satisfies DevelopSay, { transfer: [bitmap] });
      }
      const c = new OffscreenCanvas(m.width, m.height);
      c.getContext('2d')!.putImageData(new ImageData(develop(m.light, m.width, m.height, m.options), m.width, m.height), 0, 0);
      const blob = await c.convertToBlob({ type: `image/${m.out}`, quality: m.quality ?? 0.95 });
      let bytes: Uint8Array<ArrayBuffer> = new Uint8Array(await blob.arrayBuffer());
      if (m.panorama && m.out === 'jpeg') bytes = markPanorama(bytes, m.width, m.height);
      const thumb = m.thumb ? await tiny(c) : undefined;
      self.postMessage({ id: m.id, bytes, thumb } satisfies DevelopSay, { transfer: [bytes.buffer] });
    } catch (e) {
      self.postMessage({ id: m.id, error: e instanceof Error ? e.message : String(e) } satisfies DevelopSay);
    }
  };
}
