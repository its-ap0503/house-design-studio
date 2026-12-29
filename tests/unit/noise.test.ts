import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rng } from '@/model/rng';

/*
 * The app's own noise filter, as it is in the light engine. A wall is lit by a lamp that only one light path in fifty finds. After a few paths most pixels are far
 * too dark and some far too bright; the filter has to find the light between them.
 */
const W = 96;
const H = 64;
const [DIM, LAMP, CHANCE] = [0.1, 20, 1 / 50];
const TRUE = DIM + (LAMP - DIM) * CHANCE;

const kernel = (): { memory: WebAssembly.Memory; k: Record<string, (...n: number[]) => void> } => {
  const memory = new WebAssembly.Memory({ initial: 512, maximum: 65536, shared: true });
  const made = new WebAssembly.Instance(new WebAssembly.Module(readFileSync('src/render/kernel.wasm')), { env: { memory } });
  const k = made.exports as never as { __stack_pointer: WebAssembly.Global } & Record<string, (...n: number[]) => void>;
  k.__stack_pointer.value = 24 << 20;
  return { memory, k };
};

/** Brightness of every pixel of a wall after filtering. The right half is a step nearer, so the wall has an edge. */
function cleaned(samples: number, lit: (x: number) => number): Float32Array {
  const { memory, k } = kernel();
  const n = W * H;
  const at = 25 << 20;
  const [sum, extra, a, b] = [at, at + n * 16, at + n * 48, at + n * 64];
  const s = new Float32Array(memory.buffer, sum, n * 4);
  const e = new Float32Array(memory.buffer, extra, n * 8);
  const rng = new Rng('lamp');
  for (let i = 0; i < n; i++) {
    const x = i % W;
    for (let q = 0; q < samples; q++) {
      const v = lit(x) * (rng.next() < CHANCE ? LAMP : DIM) * 0.5;
      for (let c = 0; c < 3; c++) s[i * 4 + c]! += v;
      s[i * 4 + 3]! += v * v;
    }
    e.set([0.5, 0.5, 0.5, x < W / 2 ? 4 : 3, 0, 0, 1, 1].map((v) => v * samples), i * 8);
  }
  k.filter_prepare!(sum, extra, a, W, H, 0, H, samples);
  let [src, dst] = [a, b];
  for (let i = 0; i < 5; i++) {
    k.filter_pass!(src, dst, extra, W, H, 0, H, 1 << i, samples, 4);
    [src, dst] = [dst, src];
  }
  k.filter_finish!(src, extra, dst, W, 0, H, samples);
  return new Float32Array(memory.buffer, dst, n * 3).filter((_, i) => i % 3 === 0);
}

const middle = (v: Float32Array): number => [...v].sort((p, q) => p - q)[v.length >> 1]!;

describe('the noise filter', () => {
  it.each([6, 16, 48])('keeps the light of a room after %i light paths', (samples) => {
    const v = cleaned(samples, () => 1);
    const m = middle(v);
    expect(m / (TRUE * 0.5)).toBeGreaterThan(0.75);
    expect(m / (TRUE * 0.5)).toBeLessThan(1.15);
    // No dark blotches: hardly a pixel has less than half of the light.
    expect(v.filter((q) => q < TRUE * 0.25).length / v.length).toBeLessThan(0.02);
  });

  it('leaves the edge between a bright and a dark wall alone', () => {
    const v = cleaned(48, (x) => (x < W / 2 ? 1 : 0.1));
    const part = (from: number, to: number): number => middle(v.filter((_, i) => i % W >= from && i % W < to));
    expect(part(W / 2 - 4, W / 2 - 1) / part(4, 20)).toBeGreaterThan(0.85);
    expect(part(W / 2 + 1, W / 2 + 4) / part(W - 20, W - 4)).toBeLessThan(1.3);
  });
});
