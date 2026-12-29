import { type FrameOptions, packCamera } from '../pack';
import type { Band, BuiltScene, BuiltSky, Frame, View } from '../tracer';
import { adapterName, imitated } from './imitated';
import kernel from './kernel.wgsl?raw';

/** Pixels of a batch are worked on in squares of this size. */
const GROUP = 8;
/** Time one batch should take, ms. Windows restarts the driver after two seconds, and the window has to stay smooth. */
const BATCH = 70;

/** What the driver tells WebGL about the card, which has the name on the box. */
function driverName(): string {
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2', { powerPreference: 'high-performance' });
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const said = gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  return said;
}

interface GpuFrame extends Frame {
  sumBuf: GPUBuffer;
  extraBuf: GPUBuffer;
  bind: GPUBindGroup;
  cam: Uint32Array;
  seed: number;
}

/**
 * Path tracer on the graphics card. The processor packs the scene and builds the trees; this takes a copy of them and does the tracing.
 * Whatever goes wrong shows up as an error of the call in hand, and the caller goes on with the processor.
 */
export class GpuTracer {
  private scene: { buffers: GPUBuffer[]; info: ArrayBuffer } | null = null;
  private uniform: GPUBuffer;
  private stop = false;
  private lost: string | null = null;
  /** Pixel samples that fit into one batch, learned from the last ones. */
  private pace = 60_000;
  private queue: Promise<unknown> = Promise.resolve();

  private constructor(private readonly device: GPUDevice, private readonly pipeline: GPUComputePipeline, readonly name: string) {
    this.uniform = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    void device.lost.then((i) => { this.lost = i.message || 'The graphics card stopped answering'; });
  }

  /** Null when there is no graphics card that can do it. `software` also takes a card that is only imitated, for tests. */
  static async create(software = false): Promise<GpuTracer | null> {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return null;
    const { info, limits } = adapter;
    if (!software && (info.isFallbackAdapter || imitated(`${info.vendor} ${info.architecture} ${info.description}`))) return null;
    if (limits.maxStorageBuffersPerShaderStage < 7) return null;
    const device = await adapter.requestDevice({ requiredLimits: { maxBufferSize: limits.maxBufferSize, maxStorageBufferBindingSize: limits.maxStorageBufferBindingSize } });
    const module = device.createShaderModule({ code: kernel, label: 'path tracer' });
    const wrong = (await module.getCompilationInfo()).messages.filter((m) => m.type === 'error');
    if (wrong.length) {
      device.destroy();
      throw new Error(`Graphics kernel, line ${wrong[0]!.lineNum}: ${wrong[0]!.message}`);
    }
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint: 'main' } });
    return new GpuTracer(device, pipeline, adapterName(info, driverName()));
  }

  dispose(): void {
    this.unload();
    this.device.destroy();
  }

  cancel(): void {
    this.stop = true;
  }

  /** Largest picture band that fits, in pixels. */
  get room(): number {
    return Math.floor(Math.min(this.device.limits.maxStorageBufferBindingSize, this.device.limits.maxBufferSize, 640 * 1024 * 1024) / 32);
  }

  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(async () => {
      if (this.lost) throw new Error(this.lost);
      this.stop = false;
      this.device.pushErrorScope('out-of-memory');
      this.device.pushErrorScope('validation');
      let out: T;
      try {
        out = await job();
      } finally {
        const [bad, full] = [await this.device.popErrorScope().catch(() => null), await this.device.popErrorScope().catch(() => null)];
        if (full) throw new Error('The graphics card has too little memory for this picture');
        if (bad) throw new Error(bad.message);
      }
      return out;
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  private unload(): void {
    for (const b of this.scene?.buffers ?? []) b.destroy();
    this.scene = null;
  }

  load(s: BuiltScene): Promise<void> {
    return this.serial(async () => {
      this.unload();
      const most = Math.min(this.device.limits.maxStorageBufferBindingSize, this.device.limits.maxBufferSize);
      const buffers = [s.nodes, s.packets, s.geo, s.texels, s.env].map((data) => {
        if (data.byteLength > most) throw new Error('The house is too large for the memory of the graphics card');
        const b = this.device.createBuffer({ size: (data.byteLength + 15) & ~15, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
        this.device.queue.writeBuffer(b, 0, data);
        return b;
      });
      // Everything of `Uniforms` that belongs to the scene, from `at_a` on.
      const info = new ArrayBuffer(28 * 4);
      const u = new Uint32Array(info);
      const f = new Float32Array(info);
      u.set([...s.at, s.zones, s.portals, s.lights, s.root, ...s.sky]);
      f.set([s.lightPower, s.envSum, s.sunCos, 0, ...s.sunDir, 0, ...s.sunE, 0], 16);
      this.scene = { buffers, info };
    });
  }

  /** Another sky and sun over the house that is loaded. */
  relight(s: BuiltSky): Promise<void> {
    return this.serial(async () => {
      if (!this.scene) throw new Error('No scene has been loaded');
      this.device.queue.writeBuffer(this.scene.buffers[4]!, 0, s.env);
      const f = new Float32Array(this.scene.info);
      f[17] = s.envSum;
      f[18] = s.sunCos;
      f.set(s.sunDir, 20);
      f.set(s.sunE, 24);
    });
  }

  frame(view: View, o: FrameOptions, seed = 1, band: Band = [0, o.height]): Promise<Frame> {
    return this.serial(async () => {
      if (!this.scene) throw new Error('No scene has been loaded');
      const height = band[1] - band[0];
      const px = o.width * height;
      const store = (size: number): GPUBuffer => this.device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      const sumBuf = store(px * 16);
      const extraBuf = store(px * 32);
      const bind = this.device.createBindGroup({
        layout: this.pipeline.getBindGroupLayout(0), entries: [this.uniform, ...this.scene.buffers, sumBuf, extraBuf].map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
      // `sum` and `extra` are filled by read().
      const f: GpuFrame = { width: o.width, height, top: band[0], samples: 0, sum: new Float32Array(0), extra: new Float32Array(0), sumBuf, extraBuf, bind, cam: new Uint32Array(packCamera(view, o)).slice(0, 24), seed };
      return f;
    });
  }

  release(f: Frame): void {
    const g = f as GpuFrame;
    void this.serial(async () => {
      g.sumBuf.destroy();
      g.extraBuf.destroy();
    }).catch(() => undefined);
  }

  /** Adds samples to every pixel, in batches of rows. Resolves to false when cancelled, after which the frame is no longer even. */
  sample(f: Frame, count: number, told?: (done: number) => void): Promise<boolean> {
    const g = f as GpuFrame;
    return this.serial(async () => {
      const { device } = this;
      const job = new ArrayBuffer(60 * 4);
      const u = new Uint32Array(job);
      u.set(g.cam);
      new Uint8Array(job, 32 * 4).set(new Uint8Array(this.scene!.info));
      const end = g.top + g.height;
      for (let y = g.top; y < end;) {
        if (this.stop) return false;
        if (this.lost) throw new Error(this.lost);
        // At least one row of squares, and narrower ones where even that takes too long.
        const rows = Math.min(end - y, Math.max(1, Math.floor(this.pace / (g.width * count * GROUP))) * GROUP);
        const wide = Math.min(g.width, Math.max(GROUP, Math.ceil(this.pace / (rows * count * GROUP)) * GROUP));
        for (let x = 0; x < g.width; x += wide) {
          if (this.stop) return false;
          const w = Math.min(wide, g.width - x);
          u.set([x, y, g.samples, count, g.seed, g.top, x + w, y + rows], 24);
          device.queue.writeBuffer(this.uniform, 0, job);
          const e = device.createCommandEncoder();
          const pass = e.beginComputePass();
          pass.setPipeline(this.pipeline);
          pass.setBindGroup(0, g.bind);
          pass.dispatchWorkgroups(Math.ceil(w / GROUP), Math.ceil(rows / GROUP));
          pass.end();
          const t = performance.now();
          device.queue.submit([e.finish()]);
          await device.queue.onSubmittedWorkDone();
          const ms = Math.max(0.5, performance.now() - t);
          this.pace = Math.min(4e8, Math.max(64, this.pace * Math.min(2, Math.max(0.25, BATCH / ms)) * 0.5 + this.pace * 0.5));
        }
        y += rows;
        told?.((y - g.top) / g.height);
      }
      if (this.lost) throw new Error(this.lost);
      g.samples += count;
      return true;
    });
  }

  /** Brings what has been gathered so far back from the card. Without `extra` when only the light is asked for. */
  read(f: Frame, extra = true): Promise<{ sum: Float32Array<ArrayBuffer>; extra: Float32Array<ArrayBuffer> | null }> {
    const g = f as GpuFrame;
    return this.serial(async () => ({ sum: await this.fetch(g.sumBuf, g.width * g.height * 16), extra: extra ? await this.fetch(g.extraBuf, g.width * g.height * 32) : null }));
  }

  /** In pieces, because a picture of twenty megapixels would need as much again in one go. */
  private async fetch(from: GPUBuffer, bytes: number): Promise<Float32Array<ArrayBuffer>> {
    const PIECE = 64 * 1024 * 1024;
    const out = new Float32Array(bytes / 4);
    const b = this.device.createBuffer({ size: Math.min(PIECE, bytes), usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    try {
      for (let at = 0; at < bytes; at += PIECE) {
        const n = Math.min(PIECE, bytes - at);
        const e = this.device.createCommandEncoder();
        e.copyBufferToBuffer(from, at, b, 0, n);
        this.device.queue.submit([e.finish()]);
        await b.mapAsync(GPUMapMode.READ, 0, n);
        out.set(new Float32Array(b.getMappedRange(0, n)), at / 4);
        b.unmap();
      }
    } finally {
      b.destroy();
    }
    return out;
  }
}
