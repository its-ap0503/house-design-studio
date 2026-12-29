/** One thread of the path tracer. All threads share a memory and take tiles from a common counter. */

interface Exports {
  __stack_pointer: WebAssembly.Global;
  init(): void;
  build(scene: number, block: number, tex: number, mem: number, memSize: number, tmp: number, tmpSize: number): number;
  relight(scene: number, block: number): void;
  tile(scene: number, cam: number, x0: number, y0: number, x1: number, y1: number, first: number, count: number, seed: number, sum: number, extra: number): void;
  probes(scene: number, cam: number, pts: number, first: number, count: number, rays: number, seed: number, out: number): void;
  light_at(scene: number, cam: number, pts: number, first: number, count: number, rays: number, seed: number, out: number): void;
  filter_prepare(sum: number, extra: number, light: number, w: number, h: number, y0: number, y1: number, samples: number): void;
  filter_pass(src: number, dst: number, extra: number, w: number, h: number, y0: number, y1: number, step: number, samples: number, strength: number): void;
  filter_finish(light: number, extra: number, rgb: number, w: number, y0: number, y1: number, samples: number): void;
}

export type KernelCall =
  | { op: 'boot'; module: WebAssembly.Module; memory: WebAssembly.Memory; stack: number; control: SharedArrayBuffer; first: boolean }
  | { op: 'build'; scene: number; block: number; tex: number; mem: number; memSize: number; tmp: number; tmpSize: number }
  | { op: 'relight'; scene: number; block: number }
  | { op: 'tiles'; scene: number; cam: number; x0: number; y0: number; x1: number; y1: number; size: number; first: number; count: number; seed: number; sum: number; extra: number }
  | { op: 'probes' | 'lightAt'; scene: number; cam: number; pts: number; total: number; rays: number; seed: number; out: number; batch: number }
  | { op: 'prepare'; sum: number; extra: number; light: number; w: number; h: number; samples: number }
  | { op: 'filter'; src: number; dst: number; extra: number; w: number; h: number; step: number; samples: number; strength: number }
  | { op: 'finish'; light: number; extra: number; rgb: number; w: number; h: number; samples: number };

/** Slots in the shared control block. */
export const NEXT = 0;
export const STOP = 1;
export const DONE = 2;

const ROWS = 16;
let k: Exports;
let ctl: Int32Array;

/** Runs `work` for every index below `n` that this thread manages to claim. */
function share(n: number, work: (i: number) => void): void {
  for (;;) {
    if (Atomics.load(ctl, STOP)) return;
    const i = Atomics.add(ctl, NEXT, 1);
    if (i >= n) return;
    work(i);
    Atomics.add(ctl, DONE, 1);
  }
}

function run(m: KernelCall): number {
  switch (m.op) {
    case 'boot': {
      ctl = new Int32Array(m.control);
      k = new WebAssembly.Instance(m.module, { env: { memory: m.memory } }).exports as unknown as Exports;
      k.__stack_pointer.value = m.stack;
      if (m.first) k.init();
      return 0;
    }
    case 'build':
      return k.build(m.scene, m.block, m.tex, m.mem, m.memSize, m.tmp, m.tmpSize) >>> 0;
    case 'relight':
      k.relight(m.scene, m.block);
      return 0;
    case 'tiles': {
      const nx = Math.ceil((m.x1 - m.x0) / m.size);
      const ny = Math.ceil((m.y1 - m.y0) / m.size);
      share(nx * ny, (i) => {
        const x = m.x0 + (i % nx) * m.size;
        const y = m.y0 + Math.floor(i / nx) * m.size;
        k.tile(m.scene, m.cam, x, y, Math.min(m.x1, x + m.size), Math.min(m.y1, y + m.size), m.first, m.count, m.seed, m.sum, m.extra);
      });
      return 0;
    }
    case 'probes':
    case 'lightAt':
      share(Math.ceil(m.total / m.batch), (i) => {
        const at = i * m.batch;
        const n = Math.min(m.batch, m.total - at);
        (m.op === 'probes' ? k.probes : k.light_at)(m.scene, m.cam, m.pts, at, n, m.rays, m.seed, m.out);
      });
      return 0;
    case 'prepare':
      share(Math.ceil(m.h / ROWS), (i) => k.filter_prepare(m.sum, m.extra, m.light, m.w, m.h, i * ROWS, Math.min(m.h, (i + 1) * ROWS), m.samples));
      return 0;
    case 'filter':
      share(Math.ceil(m.h / ROWS), (i) => k.filter_pass(m.src, m.dst, m.extra, m.w, m.h, i * ROWS, Math.min(m.h, (i + 1) * ROWS), m.step, m.samples, m.strength));
      return 0;
    case 'finish':
      share(Math.ceil(m.h / ROWS), (i) => k.filter_finish(m.light, m.extra, m.rgb, m.w, i * ROWS, Math.min(m.h, (i + 1) * ROWS), m.samples));
      return 0;
  }
}

// The file is also imported for its constants, outside a worker.
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = (e: MessageEvent<KernelCall>) => {
    try {
      self.postMessage({ ok: true, value: run(e.data) });
    } catch (err) {
      self.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  };
}
