import type { Id } from '@/model/types';
import type { BeamDesign } from './beams';
import type { Solved } from './analyse';
import { STEPS } from './loads';

/** How one member moves: shifts along x, y and up at places along it. Metres, three numbers for every place. */
export interface Bend {
  id: Id;
  /** Places along the member, from 0 at its start or foot to 1 at its end or head. */
  at: number[];
  /** Under its own weight and everyday use. */
  usual: number[];
  /** In the design earthquake, along x and along y of the plan. */
  quakeX: number[];
  quakeY: number[];
}

/** How a floor slides and turns in the same earthquake: shift of its middle, and its turn in radians. */
export interface Deck {
  floor: number;
  middle: { x: number; y: number };
  quakeX: [number, number, number];
  quakeY: [number, number, number];
}

/**
 * Works out the bent line of every member from how its ends move and turn. `grow` turns the forces the frame is designed for into the
 * movement of a real earthquake, in which the frame gives way.
 */
export function bendsOf({ model, results }: Solved, beams: readonly BeamDesign[], grow: number): { bends: Bend[]; decks: Deck[] } {
  if (!results.length) return { bends: [], decks: [] };
  const sinks = new Map(beams.map((b) => [b.id, b.forces.sink]));
  const bends = model.members.map((m): Bend => {
    const out: Bend = { id: m.id, at: [], usual: [], quakeX: [], quakeY: [] };
    const sink = sinks.get(m.id);
    for (const [k, i] of m.bars.entries()) {
      const bar = model.bars[i]!;
      const [p, q] = [model.nodes[bar.a]!, model.nodes[bar.b]!];
      const L = Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z);
      const t = [(q.x - p.x) / L, (q.y - p.y) / L, (q.z - p.z) / L];
      const line = (cases: readonly number[]): ((s: number) => number[]) => {
        const sum = (n: number, j: number): number => cases.reduce((s, c) => s + results[c]!.moves[n]![j]!, 0);
        const move = (n: number): number[] => [0, 1, 2].map((j) => sum(n, j));
        const slope = (n: number): number[] => {
          const [a, b, c] = [sum(n, 3), sum(n, 4), sum(n, 5)];
          return [b * t[2]! - c * t[1]!, c * t[0]! - a * t[2]!, a * t[1]! - b * t[0]!];
        };
        const [a, b] = [move(bar.a), move(bar.b)];
        let [sa, sb] = [slope(bar.a), slope(bar.b)];
        const chord = a.map((x, j) => (b[j]! - x) / L);
        // An end that turns freely takes the slope that leaves it without bending.
        if (bar.pinA && bar.pinB) [sa, sb] = [chord, chord];
        else if (bar.pinA) sa = chord.map((c, j) => 1.5 * c - 0.5 * sb[j]!);
        else if (bar.pinB) sb = chord.map((c, j) => 1.5 * c - 0.5 * sa[j]!);
        return (s) => a.map((x, j) => (1 - 3 * s * s + 2 * s ** 3) * x + (3 * s * s - 2 * s ** 3) * b[j]! + L * ((s - 2 * s * s + s ** 3) * sa[j]! + (s ** 3 - s * s) * sb[j]!));
      };
      const [usual, qx, qy] = [line([0, 1]), line([2]), line([3])];
      for (let j = k ? 1 : 0; j <= STEPS; j++) {
        const s = j / STEPS;
        const u = usual(s);
        if (sink) u[2] = -sink[k * (STEPS + 1) + j]!;
        out.at.push((m.stops[k]! + s * (m.stops[k + 1]! - m.stops[k]!)) / m.length);
        out.usual.push(...u);
        out.quakeX.push(...qx(s).map((x) => x * grow));
        out.quakeY.push(...qy(s).map((x) => x * grow));
      }
    }
    return out;
  });
  const scaled = (v: readonly [number, number, number]): [number, number, number] => [v[0] * grow, v[1] * grow, v[2] * grow];
  return { bends, decks: model.middles.map((middle, i) => ({ floor: i + 1, middle: { x: middle.x, y: middle.y }, quakeX: scaled(results[2]!.slabs[i]!), quakeY: scaled(results[3]!.slabs[i]!) })) };
}
