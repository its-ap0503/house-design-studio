import type { Draft } from 'immer';
import { stairLayout } from '@/build/stairs';
import { itemDef } from '@/catalog/items';
import { openingStyle } from '@/catalog/openings';
import { orientedRect } from '@/geometry/polygon';
import { add, angleOf, clamp, deg, dist, dot, fromAngle, mad, mid, norm, norm360, perp, rad, rotate, round, sub } from '@/geometry/vec';
import { get, moveNode, rotateBy } from '@/model/edit';
import type { Id, Item, Project, Vec2, Vec3 } from '@/model/types';
import { edit } from '@/store/store';
import { riders } from '@/store/actions';
import { type Guide, snapPoint } from './snap';

/** Pointer position handed to handles and tools. */
export interface Pt {
  p: Vec2;
  /** Pixels on the canvas. */
  s: Vec2;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
}

/** What to show while something is being dragged. */
export interface Feedback {
  guides: Guide[];
  measures: { a: Vec2; b: Vec2; off?: number }[];
  tag?: { at: Vec2; text: string };
  bad?: boolean;
}

export interface HandleContext {
  /** Snap reach in metres. */
  tol: number;
  grid: number;
  snap: boolean;
  /** Pixels per metre. */
  scale: number;
  say(f: Partial<Feedback>): void;
}

export interface Handle {
  at: Vec2;
  look: 'dot' | 'square' | 'turn' | 'bar';
  /** Where the stalk of a turning handle starts. */
  from?: Vec2;
  angle?: number;
  cursor: string;
  label: string;
  drag?(p: Draft<Project>, base: Project, e: Pt): void;
  double?(): void;
}

const CURSORS = ['ew-resize', 'nesw-resize', 'ns-resize', 'nwse-resize'];
/** Resize cursor for a direction on the plan. */
const cursorFor = (angle: number): string => CURSORS[((Math.round((angle / Math.PI) * 4) % 4) + 4) % 4]!;

const turnTo = (e: Pt, centre: Vec2, start: number): number => {
  const a = deg(angleOf(sub(e.p, centre))) - start;
  return e.alt ? Math.round(a) : Math.round(a / 15) * 15;
};

function ringHandles(p: Project, id: Id, c: HandleContext, pts: readonly Vec2[], closed: boolean, write: (d: Draft<Project>, pts: Vec2[]) => void): Handle[] {
  const out: Handle[] = [];
  const e = p.entities[id]!;
  const n = pts.length;
  pts.forEach((q, i) => {
    out.push({
      at: q, look: 'dot', cursor: 'move', label: 'Move corner',
      drag: (d, _b, t) => {
        const from = pts[(i + n - 1) % n]!;
        const s = snapPoint(p, e.levelId, t.p, { tol: c.tol, grid: c.grid, ignore: new Set([id]), extra: pts.filter((_, k) => k !== i), from: closed || i ? from : null, strict: t.shift, off: !c.snap || t.alt });
        write(d, pts.map((v, k) => (k === i ? s.p : v)));
        c.say({ guides: s.guides, measures: [{ a: from, b: s.p }, ...(closed || i < n - 1 ? [{ a: s.p, b: pts[(i + 1) % n]! }] : [])] });
      },
      double: () => {
        if (n > (closed ? 3 : 2)) edit('Remove corner', (d) => write(d, pts.filter((_, k) => k !== i)));
      },
    });
  });
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    if (dist(a, b) * c.scale < 34) continue;
    const m = mid(a, b);
    const dir = norm(sub(b, a));
    const out2 = perp(dir);
    out.push({
      at: m, look: 'bar', angle: angleOf(dir), cursor: cursorFor(angleOf(out2)), label: 'Move edge',
      drag: (d, _b, t) => {
        if (t.alt) {
          // Alt pulls a new corner out of the edge.
          const s = snapPoint(p, e.levelId, t.p, { tol: c.tol, grid: c.grid, ignore: new Set([id]), extra: pts });
          write(d, [...pts.slice(0, i + 1), s.p, ...pts.slice(i + 1)]);
          c.say({ guides: s.guides, measures: [{ a, b: s.p }, { a: s.p, b }] });
          return;
        }
        const s = snapPoint(p, e.levelId, t.p, { tol: c.tol, grid: c.grid, ignore: new Set([id]), off: !c.snap });
        const k = dot(sub(s.p, a), out2);
        write(d, pts.map((v, j) => (j === i || j === (i + 1) % n ? mad(v, out2, k) : v)));
        const prev = pts[(i + n - 1) % n]!;
        c.say({ guides: s.guides, measures: closed || i ? [{ a: prev, b: mad(a, out2, k) }] : [] });
      },
      double: () => edit('Add corner', (d) => write(d, [...pts.slice(0, i + 1), m, ...pts.slice(i + 1)])),
    });
  }
  return out;
}

/** Corners and sides of a box that can be pulled, keeping the opposite side in place. */
function boxHandles(c: HandleContext, centre: Vec2, w: number, d: number, angle: number, o: { min: [number, number]; max: [number, number]; label: string; square?: boolean }, write: (p: Draft<Project>, centre: Vec2, w: number, d: number) => void): Handle[] {
  const out: Handle[] = [];
  const small = Math.min(w, d) * c.scale < 26;
  for (const [i, j] of [[1, 1], [-1, 1], [-1, -1], [1, -1], [1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
    if ((i === 0 || j === 0) && (small || o.square)) continue;
    if (i !== 0 && o.min[0] === o.max[0] && j === 0) continue;
    const at = add(centre, rotate({ x: (i * w) / 2, y: (j * d) / 2 }, angle));
    const fixed = add(centre, rotate({ x: (-i * w) / 2, y: (-j * d) / 2 }, angle));
    out.push({
      at, look: i && j ? 'square' : 'bar', angle: i && j ? angle : j ? angle : angle + Math.PI / 2, cursor: cursorFor(angle + Math.atan2(j, i)), label: o.label,
      drag: (p, _b, t) => {
        const q = rotate(sub(t.p, fixed), -angle);
        const step = t.alt || !c.snap ? 0.001 : Math.max(0.01, c.grid);
        let nw = i ? clamp(round(q.x * i, step), o.min[0], o.max[0]) : w;
        let nd = j ? clamp(round(q.y * j, step), o.min[1], o.max[1]) : d;
        if (o.square || (t.shift && i && j)) {
          const k = Math.max(nw / w, nd / d);
          nw = clamp(w * k, o.min[0], o.max[0]);
          nd = clamp(d * k, o.min[1], o.max[1]);
        }
        const nc = add(fixed, rotate({ x: (i * nw) / 2, y: (j * nd) / 2 }, angle));
        write(p, i || j ? nc : centre, nw, nd);
        const u = fromAngle(angle);
        const v = perp(u);
        const lo = mad(mad(nc, u, -nw / 2), v, -nd / 2);
        c.say({ measures: [{ a: lo, b: mad(lo, u, nw), off: 14 }, { a: mad(lo, v, nd), b: lo, off: 14 }] });
      },
    });
  }
  return out;
}

const turner = (c: HandleContext, centre: Vec2, reach: number, facing: number, label: string, drag: (p: Draft<Project>, base: Project, by: number) => void): Handle => {
  const dir = fromAngle(facing);
  const from = mad(centre, dir, reach);
  const start = deg(facing);
  return {
    at: mad(from, dir, 24 / c.scale), from, look: 'turn', cursor: 'grab', label,
    drag: (p, base, e) => {
      const by = turnTo(e, centre, start);
      drag(p, base, by);
      c.say({ tag: { at: mad(centre, fromAngle(angleOf(sub(e.p, centre))), reach + 46 / c.scale), text: `${Math.round(norm360(by))}°` } });
    },
  };
};

const range = (i: Item): { min: Vec3; max: Vec3 } => {
  const d = itemDef(i.type);
  const s = d?.size ?? i.size;
  return { min: d?.min ?? [s[0] * 0.5, s[1] * 0.5, s[2] * 0.5], max: d?.max ?? [s[0] * 2.5, s[1] * 2.5, s[2] * 2] };
};
export const itemRange = range;

/** Things to take hold of on the selected entity. */
export function handlesFor(p: Project, id: Id, c: HandleContext): Handle[] {
  const e = p.entities[id];
  if (!e || e.locked) return [];
  switch (e.kind) {
    case 'wall': {
      const end = (k: 'a' | 'b'): Handle => ({
        at: e[k], look: 'dot', cursor: 'move', label: 'Move corner',
        drag: (d, base, t) => {
          const other = k === 'a' ? e.b : e.a;
          const joined = Object.values(p.entities).filter((w) => w.kind === 'wall' && w.levelId === e.levelId && (dist(w.a, e[k]) < 0.03 || dist(w.b, e[k]) < 0.03)).map((w) => w.id);
          const s = snapPoint(p, e.levelId, t.p, { tol: c.tol, grid: c.grid, from: other, strict: t.shift, off: !c.snap || t.alt, ignore: new Set(t.ctrl ? [id] : joined) });
          if (t.ctrl) {
            const w = get(d, id, 'wall')!;
            w[k] = s.p;
          } else moveNode(d, base, e.levelId, e[k], s.p);
          c.say({ guides: s.guides, measures: [{ a: other, b: s.p, off: 18 }] });
        },
      });
      return [end('a'), end('b')];
    }
    case 'opening': {
      const w = get(p, e.wallId, 'wall');
      if (!w) return [];
      const d = norm(sub(w.b, w.a));
      const len = dist(w.a, w.b);
      return ([-1, 1] as const).map((k) => ({
        at: mad(w.a, d, e.t + (k * e.width) / 2), look: 'bar' as const, angle: angleOf(perp(d)), cursor: cursorFor(angleOf(d)), label: 'Change width',
        drag: (q: Draft<Project>, _b: Project, t: Pt) => {
          const o = get(q, id, 'opening')!;
          const fixed = e.t - (k * e.width) / 2;
          const at = clamp(dot(sub(t.p, w.a), d), 0.03, len - 0.03);
          const width = clamp(round((at - fixed) * k, t.alt ? 0.001 : Math.max(0.01, c.grid)), 0.3, 9);
          o.width = width;
          o.t = fixed + (k * width) / 2;
          c.say({ measures: [{ a: mad(w.a, d, o.t - width / 2), b: mad(w.a, d, o.t + width / 2), off: 20 }] });
        },
      }));
    }
    case 'item': {
      const { min, max } = range(e);
      const a = rad(e.rotation);
      const on = riders(p, [id]);
      const out = boxHandles(c, e.position, e.size[0], e.size[1], a, { min: [min[0], min[1]], max: [max[0], max[1]], label: 'Resize' }, (q, centre, w, d) => {
        const i = get(q, id, 'item')!;
        i.position = centre;
        i.size = [w, d, e.size[2]];
      });
      out.push(turner(c, e.position, e.size[1] / 2, a - Math.PI / 2, 'Turn', (q, base, by) => rotateBy(q, base, [id, ...on], e.position, by)));
      return out;
    }
    case 'column':
      return [
        ...boxHandles(c, e.position, e.width, e.shape === 'round' ? e.width : e.depth, rad(e.rotation), { min: [0.1, 0.1], max: [1.5, 1.5], label: 'Resize column', square: e.shape === 'round' }, (q, centre, w, d) => {
          const k = get(q, id, 'column')!;
          k.position = centre;
          k.width = w;
          k.depth = d;
        }),
        turner(c, e.position, e.depth / 2, rad(e.rotation) - Math.PI / 2, 'Turn column', (q, base, by) => rotateBy(q, base, [id], e.position, by)),
      ];
    case 'footing':
      return boxHandles(c, e.position, e.width, e.length, rad(e.rotation), { min: [0.4, 0.4], max: [12, 12], label: 'Resize footing' }, (q, centre, w, d) => {
        const k = get(q, id, 'footing')!;
        if (!k.columns?.length) k.position = centre;
        k.width = w;
        k.length = d;
      });
    case 'slab':
      return ringHandles(p, id, c, e.polygon, true, (d, pts) => { get(d, id, 'slab')!.polygon = pts; });
    case 'roof':
      return ringHandles(p, id, c, e.polygon, true, (d, pts) => { get(d, id, 'roof')!.polygon = pts; });
    case 'railing':
      return ringHandles(p, id, c, e.path, Boolean(e.closed), (d, pts) => { get(d, id, 'railing')!.path = pts; });
    case 'beam':
    case 'section':
      return (['a', 'b'] as const).map((k) => ({
        at: e[k], look: 'dot' as const, cursor: 'move', label: 'Move end',
        drag: (d: Draft<Project>, _b: Project, t: Pt) => {
          const s = snapPoint(p, e.levelId, t.p, { tol: c.tol, grid: c.grid, from: k === 'a' ? e.b : e.a, strict: t.shift, ignore: new Set([id]), off: !c.snap || t.alt });
          (d.entities[id] as typeof e)[k] = s.p;
          c.say({ guides: s.guides, measures: [{ a: k === 'a' ? e.b : e.a, b: s.p, off: 18 }] });
        },
      }));
    case 'dimension': {
      const n = perp(norm(sub(e.b, e.a)));
      return [
        ...(['a', 'b'] as const).map((k) => ({
          at: e[k], look: 'dot' as const, cursor: 'move', label: 'Move dimension end',
          drag: (d: Draft<Project>, _b: Project, t: Pt) => {
            const s = snapPoint(p, e.levelId, t.p, { tol: c.tol, grid: 0, extra: corners(p, e.levelId), off: t.alt });
            get(d, id, 'dimension')![k] = s.p;
          },
        })),
        {
          at: mad(mid(e.a, e.b), n, e.offset), look: 'square' as const, angle: angleOf(n), cursor: cursorFor(angleOf(n)), label: 'Move dimension',
          drag: (d: Draft<Project>, _b: Project, t: Pt) => { get(d, id, 'dimension')!.offset = round(dot(sub(t.p, e.a), n), t.alt ? 0.001 : 0.05); },
        },
      ];
    }
    case 'stair': {
      const level = p.levels.find((l) => l.id === e.levelId);
      const l = stairLayout(e, e.rise ?? level?.height ?? 3);
      const f = fromAngle(rad(e.rotation));
      const s = perp(f);
      const out: Handle[] = [turner(c, e.position, 0.15, rad(e.rotation) + Math.PI, 'Turn stair', (q, base, by) => rotateBy(q, base, [id], e.position, by))];
      for (const k of e.shape === 'spiral' ? [] : ([-1, 1] as const)) {
        out.push({
          at: mad(e.position, s, (k * e.width) / 2), look: 'bar', angle: rad(e.rotation), cursor: cursorFor(angleOf(s)), label: 'Change stair width',
          drag: (q, _b, t) => {
            const width = clamp(round(Math.abs(dot(sub(t.p, e.position), s)) * 2, 0.05), 0.6, 3);
            get(q, id, 'stair')!.width = width;
            c.say({ measures: [{ a: mad(e.position, s, -width / 2), b: mad(e.position, s, width / 2), off: 20 }] });
          },
        });
      }
      void l;
      return out;
    }
    case 'text':
      return [turner(c, e.position, 0.1, rad(e.rotation), 'Turn note', (q, _b, by) => { get(q, id, 'text')!.rotation = norm360(e.rotation + by); })];
    default:
      return [];
  }
}

/** Corners of walls and edges of openings, for measuring to faces instead of centre lines. */
export function corners(p: Project, levelId: Id): Vec2[] {
  const out: Vec2[] = [];
  for (const e of Object.values(p.entities)) {
    if (e.levelId !== levelId) continue;
    if (e.kind === 'opening' && openingStyle(e.style)) {
      const w = get(p, e.wallId, 'wall');
      if (!w) continue;
      const d = norm(sub(w.b, w.a));
      const n = perp(d);
      for (const k of [-1, 1]) for (const s of [-1, 1]) out.push(mad(mad(w.a, d, e.t + (k * e.width) / 2), n, (s * w.thickness) / 2));
    } else if (e.kind === 'item' && !itemDef(e.type)?.flat) out.push(...orientedRect(e.position, e.size[0], e.size[1], rad(e.rotation)));
  }
  return out;
}

