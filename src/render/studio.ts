import type { Chunk, PartClass } from '@/build/parts';
import { type HouseContext, HouseBuilder } from '@/build/house';
import { buildItem } from '@/build/items';
import { buildSite } from '@/build/site';
import type { Id, Project } from '@/model/types';
import { desktop } from '@/store/desktop';
import { skyPicture, textureFor } from '@/view3d/textures';
import { GpuTracer } from './gpu/gputracer';
import { type Shot, straighten } from './lens';
import { type FrameOptions, LID, packScene } from './pack';
import { type Light, autoExposure } from './tonemap';
import type { Frame, Tracer } from './tracer';

/* Makes finished pictures: loads the house, traces it on the graphics card or the processor, takes the noise out. */

export interface PictureSetup {
  /** `floor` looks into one floor from above, with everything over it taken off. */
  kind: 'photo' | 'panorama' | 'floor';
  width: number;
  height: number;
  samples: number;
  engine: 'auto' | 'gpu' | 'cpu';
  /** Everything in one light grey, to judge the shape. */
  clay: boolean;
  /** Upright walls stay upright, as with a shift lens. */
  straight: boolean;
  levelId?: Id;
}

export interface Raw {
  width: number;
  height: number;
  light: Light;
  /** Stops that bring its middle tone to mid grey. */
  exposure: number;
  /** Name of what traced it. */
  device: string;
  card: boolean;
  seconds: number;
  /** Million samples a second while tracing. */
  speed: number;
}

export interface Hooks {
  signal: AbortSignal;
  /** Share done, 0 to 1, and seconds left when they can be told. */
  progress: (stage: 'scene' | 'trace' | 'clean', done: number, left: number | null) => void;
  /** A small version of what is there so far. */
  preview: (light: Float32Array, width: number, height: number, exposure: number) => void;
}

const LID_AND_FRAME = new Set<PartClass>([...LID, 'structure']);
/** Rows shared by neighbouring pieces: as far as the noise filter reaches, so that it leaves no seam. */
const MARGIN = 64;
/** Pixels traced together, and pixels cleaned together. Tests make them small. */
export const PIECES = { trace: 8.6e6, clean: 4.2e6 };

let card: Promise<GpuTracer | null> | null = null;
let trouble: string | null = null;

/** The graphics card, or null with the reason in `cardTrouble`. */
export function graphicsCard(): Promise<GpuTracer | null> {
  return (card ??= GpuTracer.create((globalThis as { softGpu?: boolean }).softGpu).then((g) => {
    if (!g) trouble = 'No graphics card that can trace pictures was found';
    return g;
  }).catch((e) => {
    trouble = e instanceof Error ? e.message : String(e);
    return null;
  }));
}
export const cardTrouble = (): string | null => trouble;

const builder = new HouseBuilder(buildItem, buildSite);

/** Averages a large frame down to a small one for a quick look. */
export function shrink(sum: Float32Array, extra: Float32Array, w: number, h: number, sw: number, sh: number): { sum: Float32Array<ArrayBuffer>; extra: Float32Array<ArrayBuffer>; taps: number } {
  const taps = w > sw * 1.5 ? 2 : 1;
  const out = new Float32Array(sw * sh * 4);
  const ext = new Float32Array(sw * sh * 8);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    const o = y * sw + x;
    for (let j = 0; j < taps; j++) for (let i = 0; i < taps; i++) {
      const px = Math.min(w - 1, Math.floor(((x + (i + 0.5) / taps) / sw) * w));
      const py = Math.min(h - 1, Math.floor(((y + (j + 0.5) / taps) / sh) * h));
      const at = py * w + px;
      for (let k = 0; k < 4; k++) out[o * 4 + k]! += sum[at * 4 + k]!;
      for (let k = 0; k < 8; k++) ext[o * 8 + k]! += extra[at * 8 + k]!;
    }
  }
  return { sum: out, extra: ext, taps: taps * taps };
}

/** Half precision is plenty for a picture and takes half the memory. Shared, so that the worker which develops it needs no copy. */
function roomFor(n: number): Light {
  const half = typeof Float16Array !== 'undefined';
  const bytes = n * (half ? 2 : 4);
  const room = typeof SharedArrayBuffer === 'undefined' ? new ArrayBuffer(bytes) : new SharedArrayBuffer(bytes);
  return half ? new Float16Array(room) : new Float32Array(room);
}

/** One row of pictures of one house. Holds the light engine until `close`. */
export class Studio {
  private loaded = '';
  private from: { project: Project; ctx: HouseContext; chunks: readonly Chunk[] } | null = null;
  private onCard = false;

  constructor(private readonly tracer: Tracer, private readonly giveBack: () => void, private readonly ready: () => { project: Project; ctx: HouseContext; chunks: readonly Chunk[] } | null) {}

  close(): void {
    this.giveBack();
  }

  private async load(project: Project, s: PictureSetup, gpu: GpuTracer | null, signal: AbortSignal, drift = 0): Promise<void> {
    const { settings: set } = project;
    const size = s.width * s.height > 3e6 ? 1024 : 512;
    const lid = s.kind === 'floor';
    const key = JSON.stringify([set.sun, set.sky, set.lamps, set.north, set.place, lid ? s.levelId : '', size, Boolean(gpu), drift]);
    const { from } = this;
    const same = from && from.project.entities === project.entities && from.project.materials === project.materials && from.project.facade === project.facade && from.project.levels === project.levels && from.project.site === project.site;
    if (same && this.loaded === key) return;
    this.loaded = '';
    const live = this.ready();
    const { ctx, chunks } = live?.project === project ? live : builder.build(project);
    this.from = { project, ctx, chunks };
    const sky = await skyPicture({ kind: set.sky, lat: set.place.lat, north: set.north, sun: set.sun, width: 1024, ...(drift ? { drift } : {}) });
    const packed = packScene(project, ctx, chunks, sky, { hide: lid ? LID_AND_FRAME : new Set<PartClass>(['structure']), topLevel: lid ? s.levelId : undefined, cutaway: lid });
    const sets = await Promise.all(packed.textures.map((t) => textureFor(t.material, size)));
    if (signal.aborted) return;
    await this.tracer.load(packed, sets);
    if (gpu) await gpu.load(await this.tracer.built());
    this.loaded = key;
  }

  /** Makes one picture. Null when it was stopped. */
  async paint(project: Project, shot: Shot, s: PictureSetup, hooks: Hooks): Promise<Raw | null> {
    let gpu = s.engine === 'cpu' ? null : await graphicsCard();
    if (s.engine === 'gpu' && !gpu) throw new Error(trouble ?? 'No graphics card was found');
    const stop = (): void => { this.tracer.cancel(); gpu?.cancel(); };
    hooks.signal.addEventListener('abort', stop);
    try {
      try {
        return await this.run(project, shot, s, hooks, gpu);
      } catch (e) {
        // The card gave up: too little memory, or its driver was restarted. The processor can always do it.
        if (!gpu || s.engine === 'gpu') throw e;
        trouble = e instanceof Error ? e.message : String(e);
        console.warn('Graphics card:', trouble);
        card = null;
        gpu.dispose();
        gpu = null;
        this.loaded = '';
        return await this.run(project, shot, s, hooks, null);
      }
    } finally {
      hooks.signal.removeEventListener('abort', stop);
    }
  }

  /** One frame of a film: no early looks, and every frame has other noise. With few samples it only tells how bright the view is. Null when it was stopped. */
  async still(project: Project, shot: Shot, s: PictureSetup, o: { seed: number; drift: number; signal: AbortSignal; meter?: boolean }): Promise<{ light: Float32Array; exposure: number; device: string } | null> {
    const gpu = s.engine === 'cpu' ? null : await graphicsCard();
    this.onCard = Boolean(gpu);
    const stop = (): void => { this.tracer.cancel(); gpu?.cancel(); };
    o.signal.addEventListener('abort', stop);
    try {
      await this.load(project, s, gpu, o.signal, o.drift);
      if (o.signal.aborted) return null;
      const by = gpu ?? this.tracer;
      const { view, shift } = s.straight ? straighten(shot) : { view: shot, shift: 0 };
      const [width, height, samples] = o.meter ? [240, Math.max(1, Math.round((240 * s.height) / s.width)), 8] : [s.width, s.height, s.samples];
      const f = await by.frame(view, { width, height, maxDepth: 8, clamp: 12, clay: s.clay, shift, mode: 'perspective' }, o.seed);
      try {
        while (f.samples < samples) if (!(await by.sample(f, Math.min(samples - f.samples, gpu ? 8 : 4))) || o.signal.aborted) return null;
        const got = await this.gathered(f);
        const exposure = Math.max(-9, Math.min(12, autoExposure(got.sum, f.samples, 4)));
        const device = gpu ? gpu.name : `Processor, ${this.tracer.threads} threads`;
        if (o.meter) return { light: new Float32Array(), exposure, device };
        const light = new Float32Array(width * height * 3);
        return (await this.clean(got, f, { from: 0, to: height, y0: 0, y1: height }, s, light)) ? { light, exposure, device } : null;
      } finally {
        by.release(f);
      }
    } finally {
      o.signal.removeEventListener('abort', stop);
    }
  }

  private async run(project: Project, shot: Shot, s: PictureSetup, hooks: Hooks, gpu: GpuTracer | null): Promise<Raw | null> {
    const { signal } = hooks;
    const start = performance.now();
    this.onCard = Boolean(gpu);
    hooks.progress('scene', 0, null);
    await this.load(project, s, gpu, signal);
    if (signal.aborted) return null;
    const by = gpu ?? this.tracer;
    const { view, shift } = s.straight && s.kind === 'photo' ? straighten(shot) : { view: shot, shift: 0 };
    const o: FrameOptions = { width: s.width, height: s.height, maxDepth: 8, clamp: 12, clay: s.clay, shift, mode: s.kind === 'panorama' ? 'panorama' : 'perspective' };

    // A quick look at the whole picture first. It also tells how bright it is.
    const pw = Math.min(s.width, 720);
    const ph = Math.max(1, Math.round((pw * s.height) / s.width));
    const first = await by.frame(view, { ...o, width: pw, height: ph });
    if (!(await by.sample(first, 6)) || signal.aborted) return null;
    const got = await this.gathered(first);
    const exposure = Math.max(-9, Math.min(12, autoExposure(got.sum, first.samples, 4)));
    const small = await this.tracer.clean(pw, ph, got.sum, got.extra, first.samples, 4);
    by.release(first);
    if (!small || signal.aborted) return null;
    hooks.preview(small, pw, ph, exposure);

    const light = roomFor(s.width * s.height * 3);
    const most = Math.min(PIECES.trace, gpu?.room ?? Infinity);
    const rows = Math.max(2 * MARGIN + 64, Math.floor(most / s.width));
    const bands: { from: number; to: number; y0: number; y1: number }[] = [];
    if (rows >= s.height) bands.push({ from: 0, to: s.height, y0: 0, y1: s.height });
    else for (let y = 0; y < s.height; y += rows - 2 * MARGIN) {
      const to = Math.min(s.height, y + rows - 2 * MARGIN);
      bands.push({ from: y, to, y0: Math.max(0, y - MARGIN), y1: Math.min(s.height, to + MARGIN) });
    }
    const work = bands.reduce((t, b) => t + b.y1 - b.y0, 0) * s.samples;
    let done = 0;
    let traced = 0;
    const began = performance.now();
    const tell = (more: number): void => {
      const share = (done + more) / work;
      const spent = (performance.now() - began) / 1000;
      hooks.progress('trace', share, spent > 2 && share > 0.01 ? (spent / share) * (1 - share) : null);
    };
    for (const b of bands) {
      const height = b.y1 - b.y0;
      const f = await by.frame(view, o, 1, [b.y0, b.y1]);
      try {
        let shown = performance.now();
        let pause = 1200;
        while (f.samples < s.samples) {
          const n = Math.min(s.samples - f.samples, f.samples < 4 ? 1 : f.samples < 16 ? 2 : gpu ? 8 : 4);
          const ok = gpu ? await gpu.sample(f, n, (q) => tell(height * (f.samples + q * n))) : await this.tracer.sample(f, n);
          if (!ok || signal.aborted) return null;
          tell(height * f.samples);
          if (performance.now() - shown > pause && f.samples < s.samples) {
            const t = performance.now();
            await this.look(f, b, s, small, pw, ph, exposure, hooks);
            // Looks cost time as well, so they take no more than about a tenth of it.
            shown = performance.now();
            pause = Math.max(pause * 1.25, (shown - t) * 9);
            if (signal.aborted) return null;
          }
        }
        done += height * s.samples;
        traced = performance.now() - began;
        hooks.progress('clean', done / work, null);
        const all = await this.gathered(f);
        if (!(await this.clean(all, f, b, s, light)) || signal.aborted) return null;
      } finally {
        by.release(f);
      }
      if (bands.length > 1) {
        for (let y = Math.floor((b.from / s.height) * ph); y < Math.min(ph, Math.ceil((b.to / s.height) * ph)); y++) for (let x = 0; x < pw; x++) {
          const at = (Math.min(b.to - 1, Math.max(b.from, Math.floor(((y + 0.5) / ph) * s.height))) * s.width + Math.floor(((x + 0.5) / pw) * s.width)) * 3;
          for (let k = 0; k < 3; k++) small[(y * pw + x) * 3 + k] = light[at + k]!;
        }
        hooks.preview(small, pw, ph, exposure);
      }
    }
    return { width: s.width, height: s.height, light, exposure: measure(light), device: gpu ? gpu.name : `Processor, ${this.tracer.threads} threads`, card: Boolean(gpu), speed: (work * s.width) / 1e3 / Math.max(1, traced), seconds: (performance.now() - start) / 1000 };
  }

  private async gathered(f: Frame): Promise<{ sum: Float32Array; extra: Float32Array }> {
    if (!this.onCard) return { sum: f.sum, extra: f.extra };
    const r = await (await graphicsCard())!.read(f);
    return { sum: r.sum, extra: r.extra! };
  }

  /** Shows how far a band has come, small and without noise. */
  private async look(f: Frame, b: { y0: number; y1: number; from: number; to: number }, s: PictureSetup, small: Float32Array, pw: number, ph: number, exposure: number, hooks: Hooks): Promise<void> {
    const got = await this.gathered(f);
    const top = Math.floor((b.y0 / s.height) * ph);
    const sh = Math.max(1, Math.min(ph, Math.ceil((b.y1 / s.height) * ph)) - top);
    const q = shrink(got.sum, got.extra, f.width, f.height, pw, sh);
    const clean = await this.tracer.clean(pw, sh, q.sum, q.extra, f.samples * q.taps, 3);
    if (!clean) return;
    small.set(clean, top * pw * 3);
    hooks.preview(small, pw, ph, exposure);
  }

  /** Takes the noise out of a band, in pieces, and puts it into the finished picture. */
  private async clean(got: { sum: Float32Array; extra: Float32Array }, f: Frame, b: { from: number; to: number; y0: number; y1: number }, s: PictureSetup, light: Light): Promise<boolean> {
    const w = f.width;
    const step = Math.max(64, Math.floor(PIECES.clean / w));
    for (let y = b.from; y < b.to; y += step) {
      const to = Math.min(b.to, y + step);
      const [a, z] = [Math.max(b.y0, y - MARGIN), Math.min(b.y1, to + MARGIN)];
      const n = (z - a) * w;
      const from = (a - b.y0) * w;
      const sum = got.sum.slice(from * 4, (from + n) * 4);
      const extra = got.extra.slice(from * 8, (from + n) * 8);
      const rgb = (await cleanWell(w, z - a, sum, extra, f.samples)) ?? (await this.tracer.clean(w, z - a, sum, extra, f.samples, s.samples < 48 ? 3.2 : 2.2));
      if (!rgb) return false;
      light.set(rgb.subarray((y - a) * w * 3, (to - a) * w * 3), y * w * 3);
    }
    return true;
  }
}

/** Called once when the better noise cleaner does not start and the app's own has to do. */
export const cleaner: { missing: (() => void) | null } = { missing: null };

/** Open Image Denoise, where the desktop app has it. */
async function cleanWell(width: number, height: number, sum: Float32Array, extra: Float32Array, samples: number): Promise<Float32Array | null> {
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

function measure(light: Light): number {
  // A few ten thousand pixels tell enough.
  const n = light.length / 3;
  const step = Math.max(1, Math.floor(n / 40000));
  const some = new Float32Array(Math.ceil(n / step) * 3);
  for (let i = 0, o = 0; i < n; i += step, o += 3) for (let k = 0; k < 3; k++) some[o + k] = light[i * 3 + k]!;
  return Math.max(-9, Math.min(12, autoExposure(some, 1, 3)));
}
