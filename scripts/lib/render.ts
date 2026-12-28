/*
 * Renders pictures of houses and furniture from Node, with the same light engine as the app, built as a normal
 * program so that it runs on all processor cores. `node scripts/tools.mjs` puts the engine and Intel's denoiser into `vendor`.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import { HouseBuilder } from '@/build/house';
import type { PartClass } from '@/build/parts';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import { type TextureSet, makeTexture } from '@/catalog/textures';
import type { CameraView, Project, SkyKind } from '@/model/types';
import { type FrameOptions, type PackOptions, packCamera, packScene, packTextures } from '@/render/pack';
import { makeSky } from '@/render/sky';
import { type Look, autoExposure, develop, toneMap } from '@/render/tonemap';

const CACHE = process.env.HDS_CACHE ?? join(tmpdir(), 'hds-pictures');
const EXE = process.platform === 'win32' ? '.exe' : '';
const OIDN = process.env.OIDN_DIR ?? 'vendor/oidn';
const ENGINE = resolve(process.env.HDS_RENDER ?? join('vendor', `hds-render${EXE}`));
const THREADS = process.env.HDS_THREADS ?? '4';
mkdirSync(join(CACHE, 'textures'), { recursive: true });
/** Every run has its own folder, so that several can work side by side. */
const DIR = mkdtempSync(join(CACHE, 'run-'));

function engine(): string {
  if (!existsSync(ENGINE)) throw new Error('The renderer is missing. Run: node scripts/tools.mjs');
  return ENGINE;
}

const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (b: Buffer): number => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255]! ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function writePng(path: string, rgba: Uint8ClampedArray, w: number, h: number, clear = false): void {
  const n = clear ? 4 : 3;
  const raw = Buffer.alloc((w * n + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < n; c++) raw[y * (w * n + 1) + 1 + x * n + c] = rgba[(y * w + x) * 4 + c]!;
  const chunk = (type: string, d: Buffer): Buffer => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(d.length);
    const b = Buffer.concat([Buffer.from(type), d]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(b));
    return Buffer.concat([l, b, c]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head[8] = 8;
  head[9] = clear ? 6 : 2;
  writeFileSync(path, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 3 })), chunk('IEND', Buffer.alloc(0))]));
}

const mem = new Map<string, TextureSet>();
function texture(key: string, m: Parameters<typeof makeTexture>[0], size: number): TextureSet {
  const id = createHash('md5').update(`${key}|${size}|3`).digest('hex');
  const hit = mem.get(id);
  if (hit) return hit;
  const file = join(CACHE, 'textures', id);
  let t: TextureSet;
  if (existsSync(file)) {
    const b = readFileSync(file);
    const n = size * size * 4;
    t = { size, color: new Uint8ClampedArray(b.subarray(0, n)), detail: new Uint8ClampedArray(b.subarray(n, 2 * n)) } as TextureSet;
  } else {
    t = makeTexture(m, size);
    writeFileSync(file, Buffer.concat([Buffer.from(t.color.buffer, t.color.byteOffset, t.color.byteLength), Buffer.from(t.detail.buffer, t.detail.byteOffset, t.detail.byteLength)]));
  }
  mem.set(id, t);
  return t;
}

function writePfm(path: string, src: Float32Array, stride: number, off: number, w: number, h: number, k: number): void {
  const f = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 3; c++) f[((h - 1 - y) * w + x) * 3 + c] = src[(y * w + x) * stride + off + c]! * k;
  writeFileSync(path, Buffer.concat([Buffer.from(`PF\n${w} ${h}\n-1.0\n`), Buffer.from(f.buffer)]));
}

function readPfm(path: string, w: number, h: number): Float32Array {
  const b = readFileSync(path);
  const f = new Float32Array(b.buffer.slice(b.byteOffset + b.length - w * h * 12, b.byteOffset + b.length));
  const out = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) out.set(f.subarray((h - 1 - y) * w * 3, (h - y) * w * 3), y * w * 3);
  return out;
}

export interface PictureOptions extends Partial<FrameOptions>, PackOptions {
  width: number;
  height: number;
  /** Light paths per pixel. */
  samples?: number;
  textureSize?: number;
  sky?: SkyKind;
  /** Fixed exposure in stops, instead of the measured one. */
  exposure?: number;
  /** Stops added to the measured exposure. */
  stops?: number;
  look?: Look;
  bloom?: number;
  vignette?: number;
}

type View = Pick<CameraView, 'position' | 'target' | 'fov'>;

/** Runs the light engine over a view. Gives the light, the extra layers, and the denoised picture when asked for. */
function trace(project: Project, view: View, o: PictureOptions, clean: boolean): { light: Float32Array; extra: Float32Array } {
  const { width: w, height: h, samples = 32 } = o;
  const { settings } = project;
  const { chunks, ctx } = new HouseBuilder(buildItem, buildSite).build(project);
  const sky = makeSky({ kind: o.sky ?? settings.sky, lat: settings.place.lat, north: settings.north, sun: settings.sun, width: 1024 });
  const packed = packScene(project, ctx, chunks, sky, o);
  const tex = packTextures(packed, packed.textures.map((t) => texture(t.key, t.material, o.textureSize ?? 256)));
  const at = (name: string): string => join(DIR, name);
  writeFileSync(at('scene.bin'), Buffer.from(packed.block));
  writeFileSync(at('tex.bin'), tex);
  writeFileSync(at('cam.bin'), Buffer.from(packCamera(view as CameraView, { ...o, width: w, height: h })));
  execFileSync(engine(), [at('scene.bin'), at('tex.bin'), at('cam.bin'), at('out.bin'), String(samples), THREADS], { stdio: 'ignore' });
  const b = readFileSync(at('out.bin'));
  const f = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  const extra = f.subarray(w * h * 4);
  if (!clean) return { light: f, extra };
  writePfm(at('c.pfm'), f, 4, 0, w, h, 1 / samples);
  writePfm(at('a.pfm'), extra, 8, 0, w, h, 1 / samples);
  writePfm(at('n.pfm'), extra, 8, 4, w, h, 1 / samples);
  execFileSync(resolve(OIDN, 'bin', `oidnDenoise${EXE}`), ['-d', 'cpu', '--hdr', at('c.pfm'), '--alb', at('a.pfm'), '--nrm', at('n.pfm'), '-o', at('o.pfm')], { env: { ...process.env, LD_LIBRARY_PATH: join(OIDN, 'lib') }, stdio: 'ignore' });
  return { light: readPfm(at('o.pfm'), w, h), extra };
}

/** Renders a view of a project into a PNG file. */
export function picture(project: Project, view: View, file: string, o: PictureOptions): void {
  const { width: w, height: h } = o;
  const { light } = trace(project, view, o, true);
  const exposure = o.exposure ?? autoExposure(light, 1, 3) + (o.stops ?? 0);
  writePng(file, develop(light, w, h, { exposure, look: o.look, bloom: o.bloom ?? 0.5, vignette: o.vignette ?? 0.3 }), w, h);
}

/**
 * Renders things without what they stand on: the ground or the wall in `backdrop` only leaves its shadow, as see-through
 * black, so that the picture sits well on any colour. `floating` things have no shadow at all.
 */
export function cutout(project: Project, view: View, file: string, o: PictureOptions & { exposure: number; backdrop: PartClass[]; floating?: boolean }): void {
  const { width: w, height: h, samples = 32, exposure, look } = o;
  const without: PictureOptions = { ...o, hide: new Set([...(o.hide ?? []), ...o.backdrop]) };
  const { light } = trace(project, view, o.floating ? without : o, true);
  const { extra } = trace(project, view, { ...without, maxDepth: 1 }, false);
  const n = w * h;
  const cover = Float32Array.from({ length: n }, (_, i) => Math.min(1, extra[i * 8 + 7]! / samples));
  const lum = (i: number): number => light[i * 3]! * 0.2126 + light[i * 3 + 1]! * 0.7152 + light[i * 3 + 2]! * 0.0722;
  const bare = Array.from({ length: n }, (_, i) => i).filter((i) => cover[i] === 0);
  const plain = bare.map(lum).sort((a, b) => a - b)[Math.floor(bare.length * 0.9)] ?? 1;
  const paper = bare.length ? [0, 1, 2].map((c) => { const near = bare.filter((i) => lum(i) > plain * 0.97); return near.reduce((s, i) => s + light[i * 3 + c]!, 0) / Math.max(1, near.length); }) : [1, 1, 1];
  const k = 2 ** exposure;
  const shown = (l: number): number => { const c = toneMap(paper[0]! * l * k, paper[1]! * l * k, paper[2]! * l * k, look); return c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722; };
  const full = shown(1);
  const out = new Uint8ClampedArray(n * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    const c = cover[i]!;
    let shade = 1;
    if (!o.floating && c < 1) {
      // On an edge, the shadow next to it is what lies behind.
      let [s, m] = [0, 0];
      if (c === 0) [s, m] = [lum(i), 1];
      else for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
        const j = (y + dy) * w + x + dx;
        if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= h || cover[j] !== 0) continue;
        s += lum(j);
        m++;
      }
      shade = m ? Math.min(1, s / m / plain) : 1;
    }
    const dark = 1 - shown(shade) / full;
    const a = c + (1 - c) * (dark < 0.012 ? 0 : dark);
    if (a <= 0) continue;
    const own = c > 0 ? toneMap(...([0, 1, 2].map((q) => Math.max(0, (light[i * 3 + q]! - (1 - c) * paper[q]! * shade) / c) * k) as [number, number, number]), look) : [0, 0, 0];
    for (let q = 0; q < 3; q++) out[i * 4 + q] = ((own[q]! * c) / a) * 255;
    out[i * 4 + 3] = a * 255;
  }
  writePng(file, out, w, h, true);
}
