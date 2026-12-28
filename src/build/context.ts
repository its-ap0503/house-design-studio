import { itemMesh } from '@/catalog/items';
import type { MaterialRef, Site, Vec2, Vec3 } from '@/model/types';
import { type PartSet, placement } from './parts';

/** Repeatable dice for things around the plot. */
function dice(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
}

/** Where things sit around a plot: `along` the road and `away` from the plot towards it. */
export interface Frame {
  at: (along: number, away: number) => Vec2;
  /** Direction of the road in plan, degrees. */
  turn: number;
  mid: number;
  /** Plot extents along the road and front to back. */
  left: number;
  right: number;
  front: number;
  rear: number;
  roadEnd: number;
  hasRoad: boolean;
}

type Tree = { type: string; size: Vec3; options?: Record<string, string>; materials: Record<string, MaterialRef> };

const LEAVES = { bark: 'bark', leaf: 'leaf', leaf2: 'leaf-dark', leaf3: 'leaf-olive', stem: 'leaf-olive', bloom: 'blossom-pink', nut: 'leaf-olive' };
const SHADE: Tree = { type: 'tree', size: [6.4, 6.4, 8.2], options: { style: 'round' }, materials: LEAVES };
const TALL: Tree = { type: 'tree', size: [4.4, 4.4, 8.6], options: { style: 'tall' }, materials: LEAVES };
const PALM: Tree = { type: 'palm', size: [4.8, 4.8, 8.4], options: { style: 'coconut' }, materials: { ...LEAVES, bark: 'bark-pale' } };
const PINE: Tree = { type: 'conifer', size: [4.2, 4.2, 10], options: { style: 'cone' }, materials: { ...LEAVES, leaf: 'leaf-dark', leaf3: 'leaf' } };

const PLANTING: Record<Site['surroundings'], readonly Tree[]> = {
  open: [SHADE, TALL], suburban: [SHADE, TALL, SHADE], urban: [TALL], hills: [PINE, PINE, SHADE], desert: [PALM], coast: [PALM, PALM, SHADE],
};

/** Neighbouring houses, street trees and the far horizon. */
export function buildSurroundings(set: PartSet, site: Site, f: Frame): void {
  const r = dice(Math.round(Math.abs(f.left * 131 + f.right * 17 + f.rear * 71)) + 97);
  const kind = site.surroundings;
  const plant = (t: Tree, along: number, away: number, k: number): void => {
    const p = f.at(along, away);
    const m = placement(p, -0.02, r() * 360, false);
    for (let i = 0; i < 12; i++) if (i % 4 !== 3) m[i]! *= k;
    set.instances.push({ key: `context:${t.type}:${t.options?.style ?? ''}`, entityId: null, levelId: null, cls: 'context', parts: itemMesh(t), matrix: m, materials: t.materials });
  };
  const trees = PLANTING[kind];
  const pick = (): Tree => trees[Math.floor(r() * trees.length)]!;

  // Street trees on the far footpath and along the road past the plot.
  if (f.hasRoad && kind !== 'desert') {
    // The stretch opposite the plot stays open, because that is where people stand to look at the house.
    const clear = Math.max((f.right - f.left) / 2 + 9, 0.7 * ((f.front - f.rear) * 0.58 + (f.roadEnd - f.front) + 3) + 5);
    for (const s of [-1, 1]) for (let q = 0; q < 4; q++) plant(pick(), f.mid + s * (clear + 3 + q * 13 + r() * 4), f.roadEnd + 1.1, 0.72 + 0.25 * r());
    for (const s of [-1, 1]) for (let q = 0; q < 3; q++) plant(pick(), f.mid + s * (Math.max((f.right - f.left) / 2 + 7, clear * 0.9) + q * 14 + r() * 3), f.front + 1.0, 0.6 + 0.2 * r());
  }

  const homes = kind === 'suburban' || kind === 'urban';
  if (homes) {
    const urban = kind === 'urban';
    const depth = f.front - f.rear;
    const w0 = Math.max(9, Math.min(16, f.right - f.left));
    const gap = urban ? 1.6 : 4.2;
    const row = (start: number, dir: number, away: number, d: number, face: number, n: number): void => {
      let x = start;
      for (let i = 0; i < n; i++) {
        const w = w0 * (0.75 + 0.5 * r());
        const cx = x + dir * (gap + w / 2);
        // The houses next door stay low, so that they do not crowd the one that matters.
        const floors = urban ? (i ? 3 + Math.floor(r() * 3) : 2 + Math.floor(r() * 2)) : i ? 1 + Math.floor(r() * 2.4) : 1 + Math.floor(r() * 1.5);
        neighbour(set, f, cx, away, w, d * (0.72 + 0.2 * r()), floors, face, r);
        x = cx + dir * (w / 2 + gap);
      }
    };
    const d = Math.max(9, Math.min(18, depth * 0.72));
    const centre = f.front - (urban ? 3 : 6.5) - d / 2;
    row(f.left, -1, centre, d, 1, 3);
    row(f.right, 1, centre, d, 1, 3);
    if (f.hasRoad) { const back = f.roadEnd + 1.8 + 4.5 + d / 2; row(f.left - 7, -1, back, d, -1, 2); row(f.right + 7, 1, back, d, -1, 2); }
    const rear = f.rear - 3.5 - d / 2;
    row(f.mid, -1, rear, d, -1, 2);
    row(f.mid - gap * 2, 1, rear, d, -1, 2);
    for (let i = 0; i < 7; i++) plant(pick(), f.mid + (r() - 0.5) * 90, f.rear - 4 - d - 6 - r() * 24, 0.8 + 0.4 * r());
  } else if (kind !== 'desert') {
    // Loose groups of trees, kept away from the plot.
    const n = kind === 'coast' ? 22 : 34;
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2;
      const q = 0.6 + r() * 1.6;
      const along = f.mid + Math.cos(a) * ((f.right - f.left) / 2 + 9 + q * 22);
      const away = (f.front + f.rear) / 2 + Math.sin(a) * ((f.front - f.rear) / 2 + 9 + q * 22);
      // The road stays free, and so does the ground across it where the house is seen from.
      if (f.hasRoad && away > f.front - 1 && away < f.roadEnd + 13) continue;
      plant(pick(), along, away, 0.75 + 0.55 * r());
    }
  } else for (let i = 0; i < 9; i++) plant(PALM, f.mid + (r() < 0.5 ? -1 : 1) * (14 + r() * 40), f.rear - 6 - r() * 40, 0.7 + 0.4 * r());

  horizon(set, f, kind, r);
}

/** Rolling land or a tree line that hides the edge of the ground. */
function horizon(set: PartSet, f: Frame, kind: Site['surroundings'], r: () => number): void {
  const c = f.at(f.mid, (f.front + f.rear) / 2);
  const ridge = (radius: number, base: number, swing: number, mat: MaterialRef, seed: number): void => {
    const b = set.mesh('context', mat);
    const n = 96;
    const h = (i: number): number => {
      const a = (i / n) * Math.PI * 2;
      return base + swing * (0.5 * Math.sin(a * 3 + seed) + 0.3 * Math.sin(a * 7 + seed * 2.1) + 0.2 * Math.sin(a * 17 + seed * 3.7) + 0.12 * Math.sin(a * 41 + seed));
    };
    b.surface(n, 3, (u, v) => {
      const a = u * Math.PI * 2;
      const y = -0.6 + Math.max(0, h(u * n)) * v;
      const q = radius + (1 - v) * -8 + v * 10;
      return [c.x + Math.cos(a) * q, y, -c.y + Math.sin(a) * q];
    }, (u, v) => ({ x: u * 120, y: v * 6 }), { wrapU: true });
  };
  const s = r() * 6;
  if (kind === 'hills') { ridge(105, 11, 9, 'leaf-olive', s); ridge(150, 30, 17, 'leaf-dark', s + 2); }
  else if (kind === 'desert') { ridge(110, 3.4, 4, 'sand', s); ridge(150, 9, 7, 'sandstone', s + 1); }
  else if (kind === 'coast') ridge(140, 3.2, 3, 'leaf-olive', s);
  else { ridge(120, 6.5, 3, 'leaf-olive', s); ridge(148, 9.5, 4, 'leaf-dark', s + 3); }
}

const WALLS: readonly MaterialRef[] = ['paint:#e8e1d3:matt', 'paint:#dfe1de:matt', 'paint:#d8c9b3:matt', 'paint:#e6dfe0:matt', 'paint:#c9cfca:matt', 'paint:#d9b99f:matt'];
const TOPS: readonly MaterialRef[] = ['tile-clay-dark', 'tile-concrete', 'shingle-charcoal'];

/** Simple house to stand next to the plot. */
function neighbour(set: PartSet, f: Frame, along: number, away: number, w: number, d: number, floors: number, face: number, r: () => number): void {
  const wall = set.mesh('context', WALLS[Math.floor(r() * WALLS.length)]!);
  const trim = set.mesh('context', 'paint:#f1efe9:matt');
  const glass = set.mesh('context', 'appliance-black');
  const p = f.at(along, away);
  const h = floors * 3.1 + 0.5;
  const pitched = floors < 3 && r() < 0.4;
  const place = (b: typeof wall, fn: () => void): void => {
    b.push();
    b.move(p.x, 0, -p.y).rotY(f.turn + (face > 0 ? 0 : 180));
    fn();
    b.pop();
  };
  const step = floors > 1 && r() < 0.6 ? 0.22 + 0.15 * r() : 0;
  place(wall, () => {
    if (step) { wall.box(0, 0, 0, w, h - 3.1, d); wall.box(w * step * 0.5, h - 3.1, 0, w * (1 - step), 3.1, d); }
    else wall.box(0, 0, 0, w, h, d);
  });
  place(trim, () => {
    if (step) trim.box(0, h - 3.1, 0, w + 0.24, 0.16, d + 0.24);
    if (!pitched) {
      const [cx, rw, rd, t] = [w * step * 0.5, w * (1 - step) + 0.24, d + 0.24, 0.2];
      for (const k of [-1, 1]) {
        trim.box(cx, h, k * (rd / 2 - t / 2), rw, 0.6, t);
        trim.box(cx + k * (rw / 2 - t / 2), h, 0, t, 0.6, rd - 2 * t);
      }
    }
    for (let i = 1; i < floors; i++) trim.box(0, i * 3.1 + 0.36, d / 2 + 0.45, w * 0.5, 0.14, 0.9);
  });
  if (!pitched) {
    const deck = set.mesh('context', r() < 0.5 ? 'roof-terrace' : 'roof-membrane');
    place(deck, () => deck.box(w * step * 0.5, h, 0, w * (1 - step), 0.06, d));
  }
  place(glass, () => {
    const n = Math.max(2, Math.round(w / 3.4));
    for (let i = 0; i < floors; i++) for (let q = 0; q < n; q++) {
      const x = -w / 2 + (w * (q + 0.5)) / n;
      if (step && i === floors - 1 && x < -w / 2 + w * step + 0.8) continue;
      const tall = i > 0 && Math.abs(x) < w * 0.25;
      for (const k of [-1, 1]) glass.box(x, i * 3.1 + 0.5 + (tall ? 0.05 : 0.9), k * (d / 2), Math.min(1.7, (w / n) * 0.55), tall ? 2.1 : 1.25, 0.05);
    }
  });
  if (pitched) {
    const top = set.mesh('context', TOPS[Math.floor(r() * TOPS.length)]!);
    place(top, () => {
      const o = 0.5, hw = w / 2 + o, hd = d / 2 + o, rise = hd * 0.55, y = h - 0.05, ridge = Math.max(0.01, hw - hd);
      const a: Vec3 = [-hw, y, hd], b: Vec3 = [hw, y, hd], c: Vec3 = [hw, y, -hd], e: Vec3 = [-hw, y, -hd], g: Vec3 = [-ridge, y + rise, 0], i: Vec3 = [ridge, y + rise, 0];
      const sl = Math.hypot(hd, rise);
      top.quad(a, b, i, g, [{ x: 0, y: 0 }, { x: 2 * hw, y: 0 }, { x: hw + ridge, y: sl }, { x: hw - ridge, y: sl }]);
      top.quad(c, e, g, i, [{ x: 0, y: 0 }, { x: 2 * hw, y: 0 }, { x: hw + ridge, y: sl }, { x: hw - ridge, y: sl }]);
      top.quad(b, c, i, i, [{ x: 0, y: 0 }, { x: 2 * hd, y: 0 }, { x: hd, y: sl }, { x: hd, y: sl }]);
      top.quad(e, a, g, g, [{ x: 0, y: 0 }, { x: 2 * hd, y: 0 }, { x: hd, y: sl }, { x: hd, y: sl }]);
    });
  }
}
