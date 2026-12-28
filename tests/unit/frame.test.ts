import { describe, expect, it } from 'vitest';
import { type FrameBar, type FrameNode, alongBar, emptyCase, solveFrame } from '@/structure/solve';

const E = 25e6;
const bar = (a: number, b: number, extra: Partial<FrameBar> = {}): FrameBar => ({ a, b, E, G: E / 2.4, A: 0.12, Iy: 1.6e-3, Iz: 9e-4, J: 2e-3, ...extra });
const node = (x: number, y: number, z: number, extra: Partial<FrameNode> = {}): FrameNode => ({ x, y, z, slab: -1, ...extra });
const even = (w: number, n = 20): Float64Array => new Float64Array(n).fill(w);

describe('frame solver against hand calculations', () => {
  it('a beam between two walls that clamp it: wL²/12 at the ends, wL²/24 in the middle', () => {
    const c = emptyCase();
    c.bars.set(0, even(12));
    c.bars.set(1, even(12));
    const [r] = solveFrame([node(0, 0, 3, { fixed: true }), node(3, 0, 3), node(6, 0, 3, { fixed: true })], [bar(0, 1), bar(1, 2)], [], [c]);
    const left = alongBar(r!.ends[0]!, c.bars.get(0), 3, 20);
    expect(left.moment[0]).toBeCloseTo((-12 * 36) / 12, 6);
    expect(left.moment[20]).toBeCloseTo((12 * 36) / 24, 6);
    expect(left.shear[0]).toBeCloseTo(36, 6);
    // wL⁴/384EI
    expect(r!.moves[1]![2]).toBeCloseTo((-12 * 6 ** 4) / (384 * E * 1.6e-3), 9);
  });

  it('a beam on two hinges: wL²/8, whichever way it runs in plan', () => {
    for (const [x, y] of [[5, 0], [0, 5], [3, 4], [-3, 4]] as const) {
      const c = emptyCase();
      c.bars.set(0, even(10));
      const [r] = solveFrame([node(0, 0, 0, { fixed: true }), node(x, y, 0, { fixed: true })], [bar(0, 1, { pinA: true, pinB: true })], [], [c]);
      const s = alongBar(r!.ends[0]!, c.bars.get(0), 5, 20);
      expect(s.moment[0]).toBeCloseTo(0, 9);
      expect(s.moment[10]).toBeCloseTo((10 * 25) / 8, 6);
      expect(s.shear[20]).toBeCloseTo(-25, 6);
    }
  });

  it('a bracket with a weight at its tip: PL at the wall, PL³/3EI at the tip', () => {
    const c = emptyCase();
    c.nodes.set(1, [0, 0, -8, 0, 0, 0]);
    const [r] = solveFrame([node(0, 0, 0, { fixed: true }), node(1.5, 0, 0)], [bar(0, 1)], [], [c]);
    expect(alongBar(r!.ends[0]!, undefined, 1.5, 4).moment[0]).toBeCloseTo(-12, 8);
    expect(r!.moves[1]![2]).toBeCloseTo((-8 * 1.5 ** 3) / (3 * E * 1.6e-3), 10);
  });

  it('a portal pushed sideways: the textbook moments for a frame with clamped feet', () => {
    // Columns and beam alike. For k = (I beam / L) / (I column / h): foot = PH(3k+1)/(2(6k+1)), head = PH·3k/(2(6k+1)).
    const h = 3.5;
    const L = 5;
    const P = 40;
    const I = 1.6e-3;
    const stiff = { A: 1e3, Iy: I, Iz: I };
    const nodes = [node(0, 0, 0, { fixed: true }), node(L, 0, 0, { fixed: true }), node(0, 0, h), node(L, 0, h)];
    const c = emptyCase();
    c.nodes.set(2, [P, 0, 0, 0, 0, 0]);
    const [r] = solveFrame(nodes, [bar(0, 2, stiff), bar(1, 3, stiff), bar(2, 3, stiff)], [], [c]);
    const k = I / L / (I / h);
    const foot = (P * h * (3 * k + 1)) / (2 * (6 * k + 1));
    const head = (P * h * 3 * k) / (2 * (6 * k + 1));
    const m = (i: number, at: number): number => Math.hypot(r!.ends[i]![at + 4]!, r!.ends[i]![at + 5]!);
    expect(m(0, 0)).toBeCloseTo(foot, 2);
    expect(m(0, 6)).toBeCloseTo(head, 2);
    // Overturning: PH = the feet plus the couple of the column forces.
    expect(m(0, 0) + m(1, 0) + Math.abs(r!.ends[1]![0]!) * L).toBeCloseTo(P * h, 3);
  });

  it('a slab makes all columns move together and share a push by stiffness', () => {
    const at = [[0, 0], [6, 0], [6, 4], [0, 4]] as const;
    const nodes = [...at.map(([x, y]) => node(x, y, 0, { fixed: true })), ...at.map(([x, y]) => node(x, y, 3, { slab: 0 }))];
    const bars = at.map((_p, i) => bar(i, i + 4, i === 0 ? { Iy: 6.4e-3, Iz: 6.4e-3 } : { Iy: 1.6e-3, Iz: 1.6e-3 }));
    bars.push(bar(4, 5, { Iy: 1 }), bar(5, 6, { Iy: 1 }), bar(6, 7, { Iy: 1 }), bar(7, 4, { Iy: 1 }));
    const push = emptyCase();
    push.slabs.set(0, [70, 0, 0]);
    const turn = emptyCase();
    turn.slabs.set(0, [0, 0, 10]);
    const [r, t] = solveFrame(nodes, bars, [{ x: 3, y: 2 }], [push, turn]);
    // The strong column pulls the house round, so the push also turns it.
    expect(Math.abs(r!.slabs[0]![2])).toBeGreaterThan(1e-6);
    // Without a direction of its own, the sideways axis of a column points along x.
    const share = [0, 1, 2, 3].map((i) => Math.abs(r!.ends[i]![1]!));
    expect(share[0]! + share[1]! + share[2]! + share[3]!).toBeCloseTo(70, 6);
    expect(share[0]!).toBeGreaterThan(2 * share[1]!);
    // Distances between nodes of a slab stay as they are.
    const u = r!.moves;
    expect(u[4]![0]).toBeCloseTo(u[5]![0]!, 12);
    expect(u[5]![1]).toBeCloseTo(u[6]![1]!, 12);
    // Work done both ways is the same (Maxwell).
    expect(r!.slabs[0]![2] / 70).toBeCloseTo(t!.slabs[0]![0] / 10, 12);
  });

  it('keeps forces in balance in a crooked three-storey frame', () => {
    const plan = [[0, 0], [4.2, 0.3], [9, 0], [0, 5], [4.6, 5.5], [8.5, 4.8]] as const;
    const nodes = [0, 3, 6, 9].flatMap((z, f) => plan.map(([x, y]) => node(x, y, z, f ? { slab: f - 1 } : { fixed: true })));
    const bars: FrameBar[] = [];
    for (let f = 0; f < 3; f++) for (let i = 0; i < 6; i++) bars.push(bar(f * 6 + i, (f + 1) * 6 + i, { side: { x: 0.8, y: 0.6 } }));
    const c = emptyCase();
    let down = 0;
    for (let f = 1; f <= 3; f++) for (const [a, b] of [[0, 1], [1, 2], [3, 4], [4, 5], [0, 3], [1, 4], [2, 5]] as const) {
      const L = Math.hypot(plan[a]![0] - plan[b]![0], plan[a]![1] - plan[b]![1]);
      c.bars.set(bars.length, Float64Array.from([10, 20, 5, 0, 9]));
      down += (L * 44) / 5;
      bars.push(bar(f * 6 + a, f * 6 + b));
    }
    c.slabs.set(2, [30, -12, 5]);
    const [r] = solveFrame(nodes, bars, [{ x: 4, y: 2.5 }, { x: 4, y: 2.5 }, { x: 4, y: 2.5 }], [c]);
    let up = 0;
    let x = 0;
    let y = 0;
    for (let i = 0; i < 6; i++) {
      const f = r!.ends[i]!;
      up += f[0]!;
      // Local y is (0.8, 0.6), local z is up × y.
      x += f[1]! * 0.8 + f[2]! * -0.6;
      y += f[1]! * 0.6 + f[2]! * 0.8;
    }
    expect(up).toBeCloseTo(down, 6);
    expect(Math.abs(x)).toBeCloseTo(30, 6);
    expect(Math.abs(y)).toBeCloseTo(12, 6);
    expect(x * y).toBeLessThan(0);
  });

  it('says so when a part hangs in the air', () => {
    expect(() => solveFrame([node(0, 0, 0, { fixed: true }), node(0, 0, 3), node(5, 0, 3), node(9, 0, 3)], [bar(0, 1), bar(2, 3)], [], [emptyCase()])).toThrow(/not held/);
  });
});
