import type { TextureSet } from '@/catalog/textures';
import type { CameraView } from '@/model/types';
import { DONE, type KernelCall, NEXT, STOP } from './kernel.worker';
import wasmUrl from './kernel.wasm?url';
import { type FrameOptions, type PackedScene, packCamera, packTextures, putSky } from './pack';
import type { Sky } from './sky';

const PAGE = 65536;
const STACK = 1 << 20;
const CAMERA_BYTES = 128;

export type View = Pick<CameraView, 'position' | 'target' | 'fov' | 'aperture' | 'focus'>;
/** First row and the one after the last. */
export type Band = readonly [number, number];

/** A picture being built up sample by sample. */
export interface Frame {
  width: number;
  height: number;
  /** Row of the whole picture that is the first one here. Large pictures are made in bands. */
  top: number;
  /** Samples taken so far for every pixel. */
  samples: number;
  /** Sum of light: rgb and squared brightness for every pixel. */
  readonly sum: Float32Array;
  /** Sum of surface colour, depth, normal and hits: 8 values for every pixel. */
  readonly extra: Float32Array;
}

interface LiveFrame extends Frame {
  cam: number;
  sumAt: number;
  extraAt: number;
  sceneId: number;
  seed: number;
}

/** A loaded scene with its trees and light tables, as the graphics card wants it. Copies, so they stay good when another scene is loaded. */
/** What belongs to the sky and the sun, and changes from hour to hour. */
export interface BuiltSky {
  /** The sky, then the tables to pick directions from it. */
  env: Uint8Array<ArrayBuffer>;
  envSum: number;
  sunDir: [number, number, number];
  sunE: [number, number, number];
  sunCos: number;
}

export interface BuiltScene extends BuiltSky {
  nodes: Uint8Array<ArrayBuffer>;
  packets: Uint8Array<ArrayBuffer>;
  /** Triangles, corners, instances, slots, materials, texture table, zones, windows and lamps, one after another. */
  geo: Uint8Array<ArrayBuffer>;
  texels: Uint8Array<ArrayBuffer>;
  /** Where each part of `geo` starts, in words, in the order above. */
  at: number[];
  zones: number;
  portals: number;
  lights: number;
  root: number;
  sky: [number, number];
  lightPower: number;
}

/** Copies pieces of memory, each given by its start and length in bytes, behind each other. `at` tells where each begins, in words. */
function join(memory: ArrayBufferLike, parts: readonly (readonly [number, number])[]): { all: Uint8Array<ArrayBuffer>; at: number[] } {
  const all = new Uint8Array(Math.max(16, parts.reduce((n, [, bytes]) => n + bytes, 0)));
  const at: number[] = [];
  let n = 0;
  for (const [from, bytes] of parts) {
    all.set(new Uint8Array(memory, from, bytes), n);
    at.push(n / 4);
    n += bytes;
  }
  return { all, at };
}

/** Path tracer on all processor cores. One scene is loaded at a time; calls wait for each other in order. */
export class Tracer {
  private workers: Worker[] = [];
  private memory!: WebAssembly.Memory;
  private control = new SharedArrayBuffer(64);
  private ctl = new Int32Array(this.control);
  private queue: Promise<unknown> = Promise.resolve();
  private base = 0;
  /** End of the loaded scene; frames and scratch come after it. */
  private top = 0;
  private scene = 0;
  private sceneId = 0;
  private block = 0;
  private texBytes = 0;
  private failure: Error | null = null;

  private constructor(readonly threads: number) {}

  static supported(): boolean {
    return typeof SharedArrayBuffer !== 'undefined' && globalThis.crossOriginIsolated !== false && typeof WebAssembly !== 'undefined';
  }

  static async create(threads = Math.max(1, navigator.hardwareConcurrency || 4)): Promise<Tracer> {
    const t = new Tracer(Math.min(threads, 32));
    const module = await WebAssembly.compile(await (await fetch(wasmUrl)).arrayBuffer());
    // Address space is reserved, not used, so a high ceiling costs nothing; small machines may refuse it.
    for (const max of [65536, 32768, 16384]) {
      try {
        t.memory = new WebAssembly.Memory({ initial: 256, maximum: max, shared: true });
        break;
      } catch (err) {
        if (max === 16384) throw err;
      }
    }
    // Same layout as the linker's: 1 MB of stack for the first thread, then static data.
    const HEAP = STACK + 4 * PAGE;
    t.base = HEAP + t.threads * STACK;
    t.ensure(t.base + PAGE);
    t.workers = Array.from({ length: t.threads }, () => new Worker(new URL('./kernel.worker.ts', import.meta.url), { type: 'module', name: 'tracer' }));
    for (const [i, w] of t.workers.entries()) await t.call(w, { op: 'boot', module, memory: t.memory, stack: HEAP + (i + 1) * STACK, control: t.control, first: i === 0 });
    t.top = t.base;
    return t;
  }

  dispose(): void {
    this.cancel();
    for (const w of this.workers) w.terminate();
    this.workers = [];
  }

  /** Stops the work in hand. Whoever waits for it gets `false`. */
  cancel(): void {
    Atomics.store(this.ctl, STOP, 1);
  }

  private ensure(bytes: number): void {
    const have = this.memory.buffer.byteLength;
    if (bytes > have) this.memory.grow(Math.ceil((bytes - have) / PAGE));
  }

  private call(w: Worker, m: KernelCall): Promise<number> {
    return new Promise((resolve, reject) => {
      w.onmessage = (e: MessageEvent<{ ok: boolean; value: number; error?: string }>) => {
        if (e.data.ok) resolve(e.data.value);
        else reject(new Error(e.data.error));
      };
      w.onerror = (e) => reject(new Error(e.message || 'The renderer thread stopped'));
      w.postMessage(m);
    });
  }

  private async all(m: KernelCall): Promise<boolean> {
    Atomics.store(this.ctl, NEXT, 0);
    Atomics.store(this.ctl, DONE, 0);
    await Promise.all(this.workers.map((w) => this.call(w, m)));
    return Atomics.load(this.ctl, STOP) === 0;
  }

  /** Runs jobs one after another. A cancel only affects jobs that were asked for before it. */
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      if (this.failure) throw this.failure;
      Atomics.store(this.ctl, STOP, 0);
      return job();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /** Tiles or batches finished in the current step. */
  progress(): number {
    return Atomics.load(this.ctl, DONE);
  }

  load(packed: PackedScene, sets: readonly TextureSet[]): Promise<void> {
    return this.serial(async () => {
      const tex = packTextures(packed, sets);
      const align = (n: number) => (n + 63) & ~63;
      this.scene = align(this.base);
      const texAt = align(this.scene + 1024);
      const blockAt = align(texAt + tex.byteLength);
      const memAt = align(blockAt + packed.block.byteLength);
      const memSize = packed.triangles * 252 + packed.instances * 520 + 8 * 1024 * 1024;
      const tmpAt = align(memAt + memSize);
      const tmpSize = packed.triangles * 96 + packed.instances * 160 + 8 * 1024 * 1024;
      this.ensure(tmpAt + tmpSize);
      new Uint8Array(this.memory.buffer, texAt, tex.byteLength).set(tex);
      new Uint8Array(this.memory.buffer, blockAt, packed.block.byteLength).set(new Uint8Array(packed.block));
      const used = await this.call(this.workers[0]!, { op: 'build', scene: this.scene, block: blockAt, tex: texAt, mem: memAt, memSize, tmp: tmpAt, tmpSize });
      if (!used) throw new Error('The scene is too large for the memory set aside for it');
      this.top = align(memAt + used);
      this.block = blockAt;
      this.texBytes = tex.byteLength;
      this.sceneId++;
    });
  }

  /** Puts another sky and sun over the loaded house, which takes a fraction of the time of loading it again. */
  relight(sky: Sky): Promise<void> {
    return this.serial(async () => {
      if (!this.scene) throw new Error('No scene has been loaded');
      putSky(this.memory.buffer, this.block, sky);
      await this.call(this.workers[0]!, { op: 'relight', scene: this.scene, block: this.block });
    });
  }

  private skyNow(): BuiltSky {
    const u = new Uint32Array(this.memory.buffer);
    const f = new Float32Array(this.memory.buffer);
    const s = this.scene / 4;
    const [w, h] = [u[s + 23]!, u[s + 24]!];
    return {
      env: join(this.memory.buffer, [[u[s + 20]!, w * h * 12], [u[s + 21]!, (w + 1) * h * 4], [u[s + 22]!, (h + 1) * 4]]).all,
      envSum: f[s + 25]!, sunDir: [f[s + 26]!, f[s + 27]!, f[s + 28]!], sunE: [f[s + 29]!, f[s + 30]!, f[s + 31]!], sunCos: f[s + 32]!,
    };
  }

  /** Copies only the sky out for the graphics card. */
  builtSky(): Promise<BuiltSky> {
    return this.serial(async () => this.skyNow());
  }

  /** Copies the loaded scene out for the graphics card. */
  built(): Promise<BuiltScene> {
    return this.serial(async () => {
      const u = new Uint32Array(this.memory.buffer);
      const f = new Float32Array(this.memory.buffer);
      const s = this.scene / 4;
      const hd = this.block / 4;
      // The order of the pointers and numbers is that of `Scene` in native/kernel.h.
      const [zones, portals, lights, w, h] = [u[s + 19]!, u[s + 17]!, u[s + 14]!, u[s + 23]!, u[s + 24]!];
      const { buffer } = this.memory;
      const geo = join(buffer, [
        [u[s + 5]!, u[hd + 6]! * 16], [u[s + 6]!, u[hd + 3]! * 12], [u[s + 7]!, u[s + 8]! * 128], [u[s + 9]!, u[hd + 10]! * 8], [u[s + 10]!, u[hd + 12]! * 96],
        [u[s + 11]!, u[hd + 14]! * 16], [u[s + 18]!, zones * 16], [u[s + 16]!, portals * 64], [u[s + 13]!, lights * 80],
      ]);
      return {
        ...this.skyNow(), nodes: join(buffer, [[u[s]!, u[s + 2]! * 128]]).all, packets: join(buffer, [[u[s + 1]!, u[s + 3]! * 160]]).all, geo: geo.all, at: geo.at,
        texels: join(buffer, [[u[s + 12]!, this.texBytes]]).all, zones, portals, lights, root: u[s + 4]!, sky: [w, h], lightPower: f[s + 15]!,
      };
    });
  }

  private bump(bytes: number): number {
    const at = this.top;
    this.top = (this.top + bytes + 63) & ~63;
    this.ensure(this.top);
    return at;
  }

  /** Starts a picture. Room for it is taken after the scene and given back by `release` or the next `load`. */
  frame(view: View, o: FrameOptions, seed = 1, band: Band = [0, o.height]): Promise<Frame> {
    return this.serial(async () => {
      const px = o.width * (band[1] - band[0]);
      const mark = this.top;
      const cam = this.bump(CAMERA_BYTES);
      const sumAt = this.bump(px * 16);
      const extraAt = this.bump(px * 32);
      new Uint8Array(this.memory.buffer, cam, 112).set(new Uint8Array(packCamera(view, o)));
      const sum = new Float32Array(this.memory.buffer, sumAt, px * 4);
      const extra = new Float32Array(this.memory.buffer, extraAt, px * 8);
      sum.fill(0);
      extra.fill(0);
      const f: LiveFrame & { mark: number } = { width: o.width, height: band[1] - band[0], top: band[0], samples: 0, sum, extra, cam, sumAt, extraAt, sceneId: this.sceneId, seed, mark };
      return f;
    });
  }

  /** Gives a frame's room back. Only works for the newest frame, which is all the app needs. */
  release(f: Frame): void {
    const l = f as LiveFrame & { mark: number };
    void this.serial(async () => {
      if (l.sceneId === this.sceneId && l.mark < this.top) this.top = l.mark;
    });
  }

  /** Adds samples to every pixel. Resolves to false when cancelled, after which the frame is no longer even. */
  sample(f: Frame, count: number, tile = 32): Promise<boolean> {
    const l = f as LiveFrame;
    return this.serial(async () => {
      if (l.sceneId !== this.sceneId) return false;
      const ok = await this.all({
        // The kernel counts rows from the top of the picture, so the start of a band is moved back by those that are left out.
        op: 'tiles', scene: this.scene, cam: l.cam, x0: 0, y0: l.top, x1: l.width, y1: l.top + l.height, size: tile, first: l.samples, count, seed: l.seed,
        sum: l.sumAt - l.top * l.width * 16, extra: l.extraAt - l.top * l.width * 32,
      });
      if (ok) l.samples += count;
      return ok;
    });
  }

  /** Light in the picture so far, three floats a pixel, as it is. */
  resolve(f: Frame): Float32Array<ArrayBuffer> {
    const n = f.width * f.height;
    const out = new Float32Array(n * 3);
    const k = 1 / Math.max(1, f.samples);
    for (let i = 0; i < n; i++) {
      out[i * 3] = f.sum[i * 4]! * k;
      out[i * 3 + 1] = f.sum[i * 4 + 1]! * k;
      out[i * 3 + 2] = f.sum[i * 4 + 2]! * k;
    }
    return out;
  }

  /** Light in the picture so far with the noise filtered out, or null when cancelled. */
  smooth(f: Frame, strength = 3): Promise<Float32Array<ArrayBuffer> | null> {
    const l = f as LiveFrame;
    return this.serial(async () => {
      if (l.sceneId !== this.sceneId || !l.samples) return null;
      const px = l.width * l.height;
      const mark = this.top;
      let a = this.bump(px * 16);
      let b = this.bump(px * 16);
      try {
        if (!(await this.all({ op: 'prepare', sum: l.sumAt, extra: l.extraAt, light: a, w: l.width, h: l.height, samples: l.samples }))) return null;
        const passes = l.samples < 12 ? 5 : l.samples < 80 ? 4 : 3;
        for (let i = 0; i < passes; i++) {
          if (!(await this.all({ op: 'filter', src: a, dst: b, extra: l.extraAt, w: l.width, h: l.height, step: 1 << i, samples: l.samples, strength }))) return null;
          [a, b] = [b, a];
        }
        if (!(await this.all({ op: 'finish', light: a, extra: l.extraAt, rgb: b, w: l.width, h: l.height, samples: l.samples }))) return null;
        return new Float32Array(this.memory.buffer, b, px * 3).slice() as Float32Array<ArrayBuffer>;
      } finally {
        this.top = mark;
      }
    });
  }

  /** The noise filter for a picture that was made elsewhere: gathered light and surfaces as in a `Frame`. Null when cancelled. */
  async clean(width: number, height: number, sum: Float32Array, extra: Float32Array, samples: number, strength = 3): Promise<Float32Array<ArrayBuffer> | null> {
    const f = await this.serial(async () => {
      const px = width * height;
      const mark = this.top;
      const sumAt = this.bump(px * 16);
      const extraAt = this.bump(px * 32);
      const g: LiveFrame & { mark: number } = {
        width, height, top: 0, samples, sum: new Float32Array(this.memory.buffer, sumAt, px * 4), extra: new Float32Array(this.memory.buffer, extraAt, px * 8), cam: 0, sumAt, extraAt, sceneId: this.sceneId, seed: 0, mark,
      };
      g.sum.set(sum);
      g.extra.set(extra);
      return g;
    });
    try {
      return await this.smooth(f, strength);
    } finally {
      this.release(f);
    }
  }

  private points(op: 'probes' | 'lightAt', pts: Float32Array, stride: number, outStride: number, rays: number, maxDepth: number, batch: number): Promise<Float32Array<ArrayBuffer> | null> {
    return this.serial(async () => {
      const total = pts.length / stride;
      const mark = this.top;
      const cam = this.bump(CAMERA_BYTES);
      const at = this.bump(pts.byteLength);
      const out = this.bump(total * outStride * 4);
      try {
        const view = { position: [0, 0, 0] as [number, number, number], target: [0, 0, 1] as [number, number, number], fov: 60 };
        new Uint8Array(this.memory.buffer, cam, 112).set(new Uint8Array(packCamera(view, { width: 1, height: 1, maxDepth, clamp: 40 })));
        new Float32Array(this.memory.buffer, at, pts.length).set(pts);
        if (!(await this.all({ op, scene: this.scene, cam, pts: at, total, rays, seed: 5, out, batch }))) return null;
        return new Float32Array(this.memory.buffer, out, total * outStride).slice() as Float32Array<ArrayBuffer>;
      } finally {
        this.top = mark;
      }
    });
  }

  /** Light arriving from all round at points (x, y, z, zone): 16 values each, see `bake_probe`. */
  probes(pts: Float32Array, rays = 128, maxDepth = 6): Promise<Float32Array<ArrayBuffer> | null> {
    return this.points('probes', pts, 4, 16, rays, maxDepth, 2);
  }

  /** Light falling on small surfaces (x, y, z, nx, ny, nz), klx per colour. */
  lightAt(pts: Float32Array, rays = 256, maxDepth = 6): Promise<Float32Array<ArrayBuffer> | null> {
    return this.points('lightAt', pts, 6, 3, rays, maxDepth, 8);
  }
}
