import { MeshBuilder, arc } from '@/build/mesh';
import { type Prim, Sketch } from '@/drawings/prims';
import type { MaterialRef, Opening, OpeningType, Vec2, Vec3 } from '@/model/types';

export interface OpeningStyle {
  id: string;
  name: string;
  type: OpeningType;
  group: 'Doors' | 'Glazed doors' | 'Garage doors' | 'Windows' | 'Openings';
  width: number;
  height: number;
  sill: number;
  /** Number of leaves or panes across. */
  leaves: number;
  /** Rounded head, as a share of the width. */
  arch?: number;
  /** Share of the area that can be opened for air. */
  opens: number;
  /** Share of the area that lets light in. */
  glazed: number;
  price: number;
  frame: MaterialRef;
  panel: MaterialRef;
}

const S = (
  id: string, name: string, type: OpeningType, group: OpeningStyle['group'], width: number, height: number, sill: number,
  leaves: number, opens: number, glazed: number, price: number, frame: MaterialRef, panel: MaterialRef, arch?: number,
): OpeningStyle => ({ id, name, type, group, width, height, sill, leaves, opens, glazed, price, frame, panel, arch });

const WHITE = 'paint:#f2efe8:satin';

export const OPENING_STYLES: readonly OpeningStyle[] = [
  S('flush', 'Flush door', 'door', 'Doors', 0.9, 2.1, 0, 1, 1, 0, 9500, WHITE, WHITE),
  S('panel', 'Panelled door', 'door', 'Doors', 0.9, 2.1, 0, 1, 1, 0, 14500, WHITE, WHITE),
  S('groove', 'Grooved veneer door', 'door', 'Doors', 0.9, 2.1, 0, 1, 1, 0, 17500, 'oak', 'oak'),
  S('louvre', 'Louvred door', 'door', 'Doors', 0.75, 2.1, 0, 1, 1, 0, 13500, WHITE, WHITE),
  S('barn', 'Sliding barn door', 'door', 'Doors', 1.0, 2.1, 0, 1, 1, 0, 22000, 'black-metal', 'oak'),
  S('pocket', 'Pocket door', 'door', 'Doors', 0.9, 2.1, 0, 1, 1, 0, 19500, WHITE, WHITE),
  S('double', 'Double panelled door', 'door', 'Doors', 1.5, 2.1, 0, 2, 1, 0, 29500, WHITE, WHITE),
  S('main', 'Main entrance door', 'door', 'Doors', 1.2, 2.4, 0, 1, 1, 0, 46000, 'teak', 'teak'),
  S('main-double', 'Grand double entrance', 'door', 'Doors', 1.8, 2.7, 0, 2, 1, 0, 98000, 'teak', 'teak'),
  S('main-sidelight', 'Entrance with side lights', 'door', 'Doors', 1.9, 2.5, 0, 1, 0.55, 0.35, 82000, 'walnut', 'walnut'),
  S('pivot', 'Pivot door', 'door', 'Doors', 1.4, 2.8, 0, 1, 1, 0, 145000, 'black-metal', 'fluted-walnut'),
  S('glass', 'Framed glass door', 'door', 'Glazed doors', 0.9, 2.1, 0, 1, 1, 0.8, 21000, 'black-metal', 'black-metal'),
  S('glass-steel', 'Steel grid glass door', 'door', 'Glazed doors', 0.95, 2.3, 0, 1, 1, 0.8, 38000, 'black-metal', 'black-metal'),
  S('french', 'French doors', 'door', 'Glazed doors', 1.6, 2.2, 0, 2, 1, 0.75, 44000, WHITE, WHITE),
  S('sliding', 'Sliding glass doors', 'door', 'Glazed doors', 2.4, 2.3, 0, 2, 0.5, 0.88, 62000, 'black-metal', 'black-metal'),
  S('sliding-wide', 'Wide sliding wall', 'door', 'Glazed doors', 4.0, 2.6, 0, 4, 0.5, 0.92, 148000, 'black-metal', 'black-metal'),
  S('bifold', 'Folding glass doors', 'door', 'Glazed doors', 3.2, 2.4, 0, 4, 1, 0.85, 132000, 'black-metal', 'black-metal'),
  S('garage', 'Sectional garage door', 'door', 'Garage doors', 2.8, 2.3, 0, 1, 1, 0, 78000, 'white-metal', 'white-metal'),
  S('garage-timber', 'Timber garage door', 'door', 'Garage doors', 2.8, 2.3, 0, 1, 1, 0, 112000, 'black-metal', 'cladding-cedar'),
  S('garage-wide', 'Double garage door', 'door', 'Garage doors', 5.0, 2.4, 0, 1, 1, 0, 146000, 'black-metal', 'gunmetal'),
  S('casement', 'Casement window', 'window', 'Windows', 1.5, 1.35, 0.9, 2, 1, 0.78, 15500, WHITE, WHITE),
  S('casement-3', 'Triple casement', 'window', 'Windows', 2.1, 1.35, 0.9, 3, 0.67, 0.8, 21000, WHITE, WHITE),
  S('sliding-window', 'Sliding window', 'window', 'Windows', 1.8, 1.35, 0.9, 2, 0.5, 0.86, 14500, 'aluminium', 'aluminium'),
  S('picture', 'Picture window', 'window', 'Windows', 2.4, 1.8, 0.45, 1, 0, 0.94, 26000, 'black-metal', 'black-metal'),
  S('full-height', 'Floor to ceiling glazing', 'window', 'Windows', 2.4, 2.6, 0.05, 2, 0, 0.94, 43000, 'black-metal', 'black-metal'),
  S('steel-grid', 'Steel grid window', 'window', 'Windows', 1.8, 1.7, 0.75, 3, 0.33, 0.8, 34000, 'black-metal', 'black-metal'),
  S('georgian', 'Small-paned sash window', 'window', 'Windows', 1.1, 1.6, 0.75, 1, 0.5, 0.72, 23000, WHITE, WHITE),
  S('arched', 'Arched window', 'window', 'Windows', 1.2, 1.8, 0.75, 2, 0.7, 0.75, 31000, WHITE, WHITE, 0.5),
  S('awning', 'Top-hung window', 'window', 'Windows', 0.9, 0.6, 1.5, 1, 0.6, 0.76, 8500, 'aluminium', 'aluminium'),
  S('louvre-window', 'Glass louvre window', 'window', 'Windows', 0.6, 0.75, 1.45, 1, 0.8, 0.8, 5200, 'aluminium', 'aluminium'),
  S('clerestory', 'High strip window', 'window', 'Windows', 2.4, 0.5, 2.0, 3, 0.33, 0.85, 16500, 'black-metal', 'black-metal'),
  S('slit', 'Tall slit window', 'window', 'Windows', 0.45, 2.1, 0.4, 1, 0, 0.88, 12500, 'black-metal', 'black-metal'),
  S('round', 'Round window', 'window', 'Windows', 0.9, 0.9, 1.2, 1, 0, 0.82, 19000, WHITE, WHITE, 1),
  S('opening', 'Plain opening', 'void', 'Openings', 1.2, 2.2, 0, 0, 1, 1, 2500, WHITE, WHITE),
  S('arch', 'Arched opening', 'void', 'Openings', 1.4, 2.4, 0, 0, 1, 1, 6500, WHITE, WHITE, 0.5),
  S('serving', 'Serving hatch', 'void', 'Openings', 1.6, 1.1, 1.05, 0, 1, 1, 7500, 'granite-black', 'granite-black'),
];

const BY_ID = new Map(OPENING_STYLES.map((s) => [s.id, s]));

export function openingStyle(id: string): OpeningStyle {
  return BY_ID.get(id) ?? OPENING_STYLES[0]!;
}

/** Outline of the hole in the wall, x from the centre, y from the floor. */
export function openingShape(o: Pick<Opening, 'style' | 'width' | 'height' | 'sill'>): Vec2[] {
  const st = openingStyle(o.style);
  const w = o.width / 2;
  const y0 = o.sill;
  const y1 = o.sill + o.height;
  if (st.id === 'round') return arc(0, (y0 + y1) / 2, w, 0, 360, 32, o.height / 2).slice(0, -1);
  if (st.arch) {
    const rise = Math.min(o.width * st.arch, o.height * 0.6);
    return [{ x: -w, y: y0 }, { x: w, y: y0 }, ...arc(0, y1 - rise, w, 0, 180, 20, rise)];
  }
  return [{ x: -w, y: y0 }, { x: w, y: y0 }, { x: w, y: y1 }, { x: -w, y: y1 }];
}

/** Large panes that open stay shut below this height, so that nobody can fall out, m above the floor. */
const GUARD = 1;

/** Lower edge of the part of a window that can be opened, m above the floor. */
export function opensFrom(o: Pick<Opening, 'style' | 'height' | 'sill' | 'opens'>): number {
  const st = openingStyle(o.style);
  const split = st.type === 'window' && !st.opens && o.opens && !st.arch && o.sill < 0.8 && o.sill + o.height > GUARD + 0.4;
  return split ? GUARD : o.sill;
}

/** Share of an opening that lets air through. */
export function openShare(o: Pick<Opening, 'style' | 'height' | 'sill' | 'opens' | 'type'>): number {
  const st = openingStyle(o.style);
  if (o.type !== 'window' || o.opens === undefined) return st.opens;
  return o.opens ? st.opens || (0.9 * (o.sill + o.height - opensFrom(o))) / o.height : 0;
}

export interface OpeningContext {
  thickness: number;
  /** Which side faces the open air: +1 for the right of the wall (+z), -1 for the left, 0 for neither. */
  outside: 1 | -1 | 0;
  /** Distance from the floor to the ceiling, for curtains. */
  ceiling: number;
}

/**
 * Builds the frame, leaves, glass and dressing of a door or window. The frame is the wall's:
 * x along the wall from a to b, y up from the floor, z towards the wall's right-hand side.
 */
export function buildOpening(b: MeshBuilder, o: Opening, ctx: OpeningContext): void {
  const st = openingStyle(o.style);
  const w = o.width;
  const h = o.height;
  const y0 = o.sill;
  const t = ctx.thickness;
  const out = ctx.outside === 0 ? 1 : ctx.outside;

  if (st.type === 'void') {
    if (st.id === 'serving') b.slot('frame').box(0, y0 - 0.04, 0, w + 0.08, 0.04, t + 0.16, { r: 0.006 });
    return;
  }

  if (st.type === 'door') buildDoor(b, o, st, t, out);
  else buildWindow(b, o, st, t, out);

  if (o.sunshade && ctx.outside !== 0) {
    b.slot('shade').box(0, y0 + h + 0.06, out * (t / 2 + o.sunshade / 2), w + 0.4, 0.075, o.sunshade, { r: 0.004 });
  }
  if (o.grille && st.type === 'window') {
    b.slot('grille');
    const z = out * (t / 2 - 0.035);
    const n = Math.max(2, Math.round(w / 0.13));
    for (let i = 0; i <= n; i++) b.box(-w / 2 + 0.03 + ((w - 0.06) * i) / n, y0 + 0.02, z, 0.012, h - 0.04, 0.012);
    const m = Math.max(1, Math.round(h / 0.6));
    for (let i = 0; i <= m; i++) b.box(0, y0 + 0.04 + ((h - 0.09) * i) / m, z, w - 0.04, 0.012, 0.016);
  }
  if (o.curtain && o.curtain !== 'none') buildCurtain(b, o, ctx);
}

function buildDoor(b: MeshBuilder, o: Opening, st: OpeningStyle, t: number, out: number): void {
  const w = o.width;
  const h = o.height;
  const side = o.flipSide ? -1 : 1;
  const hand = o.flipHand ? -1 : 1;
  const open = o.open ?? 0;
  const garage = st.group === 'Garage doors';
  const metal = st.frame === 'black-metal' || st.id.startsWith('sliding');
  const fw = garage ? 0.06 : metal ? 0.045 : 0.05;

  // Lining and architraves.
  b.slot('frame');
  const depth = metal ? Math.min(t, 0.12) : t;
  b.box(-w / 2 + fw / 2, 0, 0, fw, h, depth);
  b.box(w / 2 - fw / 2, 0, 0, fw, h, depth);
  b.box(0, h - fw, 0, w - 2 * fw, fw, depth);
  if (!metal && !garage) {
    const aw = st.id.startsWith('main') ? 0.11 : 0.07;
    for (const s of [1, -1]) {
      const z = s * (t / 2 + 0.008);
      b.box(-w / 2 - aw / 2 + 0.012, 0, z, aw, h + aw - 0.012, 0.018, { r: 0.004 });
      b.box(w / 2 + aw / 2 - 0.012, 0, z, aw, h + aw - 0.012, 0.018, { r: 0.004 });
      b.box(0, h - 0.012, z, w - 0.024, aw, 0.018, { r: 0.004 });
    }
  }
  const iw = w - 2 * fw;
  const ih = h - fw - 0.006;

  if (garage) {
    const z = -out * (t / 2 - 0.05);
    const rows = Math.max(4, Math.round(h / 0.5));
    b.slot('panel');
    for (let i = 0; i < rows; i++) {
      const rh = ih / rows;
      b.box(0, 0.006 + i * rh, z, iw, rh - 0.008, 0.045, { r: 0.004, upright: true });
      if (st.id === 'garage') {
        const n = Math.max(3, Math.round(iw / 0.7));
        for (let k = 0; k < n; k++) b.box(-iw / 2 + (iw * (k + 0.5)) / n, 0.006 + i * rh + rh * 0.2, z + out * 0.026, iw / n - 0.12, rh * 0.58, 0.012, { r: 0.005 });
      }
    }
    b.slot('handle').box(0, 0.32, z + out * 0.04, 0.2, 0.03, 0.03, { r: 0.008 });
    return;
  }

  if (st.id === 'sliding' || st.id === 'sliding-wide') {
    const n = Math.max(2, Math.round(w / 1.2 / (st.id === 'sliding' ? 1 : 0.85)));
    const pw = iw / n + 0.05;
    for (let i = 0; i < n; i++) {
      const moving = n === 2 ? i === (hand > 0 ? 1 : 0) : i === Math.floor(n / 2) || i === Math.floor(n / 2) - 1;
      let x = -iw / 2 + (iw * (i + 0.5)) / n;
      if (moving && open > 0) x += (n === 2 ? (hand > 0 ? -1 : 1) : i < n / 2 ? -1 : 1) * (iw / n) * open;
      glazedLeaf(b, x, 0.02, (i % 2 ? 1 : -1) * 0.022, pw, ih - 0.014, 0.036, { stile: 0.045 });
      if (moving) b.slot('handle').box(x + (i < n / 2 ? 1 : -1) * (pw / 2 - 0.024), 0.95, (i % 2 ? 1 : -1) * 0.022 + out * -0.03, 0.02, 0.32, 0.03, { r: 0.006 });
    }
    b.slot('frame').box(0, 0, 0, iw, 0.02, Math.min(t, 0.12));
    return;
  }

  if (st.id === 'bifold') {
    const n = Math.max(3, Math.round(w / 0.8));
    const pw = iw / n;
    const fold = open * 80;
    for (let i = 0; i < n; i++) {
      const a = (i % 2 ? 1 : -1) * fold;
      const step = pw * Math.cos((fold * Math.PI) / 180);
      const x = -iw / 2 + step * (i + 0.5);
      b.group((g) => {
        g.move(x, 0, side * (Math.sin((fold * Math.PI) / 180) * pw) / 2).rotY(a * side);
        glazedLeaf(g, 0, 0.01, 0, pw - 0.006, ih - 0.01, 0.045, { stile: 0.055 });
      });
    }
    return;
  }

  if (st.id === 'barn') {
    const z = side * (t / 2 + 0.045);
    const x = open * w * hand;
    b.slot('panel');
    b.box(x, 0.02, z, w + 0.08, h + 0.02, 0.04, { r: 0.004 });
    for (const yy of [0.06, h * 0.5 - 0.06, h - 0.12]) b.box(x, yy, z + side * 0.026, w + 0.08, 0.12, 0.014, { r: 0.003 });
    b.bar([x - w / 2 + 0.06, 0.18, z + side * 0.026], [x + w / 2 - 0.06, h * 0.5 - 0.08, z + side * 0.026], 0.11, 0.014);
    b.slot('handle');
    b.box((hand * w) / 2, h + 0.1, z, w * 2.1, 0.045, 0.012);
    for (const s of [-1, 1]) {
      b.box(x + s * w * 0.34, h - 0.1, z + side * 0.036, 0.045, 0.24, 0.008);
      b.group((g) => g.move(x + s * w * 0.34, h + 0.17, z).rotX(90).cylinder(0, -0.014, 0, 0.05, 0.028, { seg: 20 }));
    }
    b.box(x - hand * (w / 2 - 0.05), 0.9, z + side * 0.05, 0.022, 0.3, 0.03, { r: 0.006 });
    return;
  }

  if (st.id === 'pocket') {
    leaf(b, open * iw * hand, 0.006, 0, iw, ih, 0.035, st, -hand, true);
    return;
  }

  // Hinged leaves.
  let left = -iw / 2;
  let width = iw;
  if (st.id === 'main-sidelight') {
    const sw = iw * 0.21;
    for (const s of [-1, 1]) {
      glazedLeaf(b, s * (iw / 2 - sw / 2 + 0.02), 0.01, 0, sw - 0.04, ih - 0.01, 0.05, { stile: 0.05, bars: 0 });
      b.slot('frame').box(s * (iw / 2 - sw), 0, 0, 0.05, h - fw, Math.min(t, 0.14));
    }
    left = -iw / 2 + sw + 0.025;
    width = iw - 2 * sw - 0.05;
  }
  const count = st.leaves >= 2 ? 2 : 1;
  const lw = width / count;
  const z0 = side * (t / 2 - 0.03);
  for (let i = 0; i < count; i++) {
    const hingeLeft = count === 2 ? i === 0 : hand > 0;
    const hx = hingeLeft ? left + (count === 2 ? 0 : 0) : left + width;
    const dir = hingeLeft ? 1 : -1;
    b.group((g) => {
      g.move(hx, 0, st.id === 'pivot' ? 0 : z0);
      g.rotY(-dir * side * open * 88);
      if (st.group === 'Glazed doors') {
        glazedLeaf(g, (dir * lw) / 2, 0.008, 0, lw - 0.006, ih - 0.008, 0.045, {
          stile: st.id === 'french' ? 0.1 : 0.06,
          bars: st.id === 'glass-steel' ? 5 : st.id === 'french' ? 4 : 0,
          cols: st.id === 'glass-steel' ? 3 : st.id === 'french' ? 2 : 1,
          kick: st.id === 'french' ? 0.32 : 0,
        });
        handles(g, dir * (lw - 0.05), 1.02, 0.045, dir, metal);
      } else {
        leaf(g, (dir * lw) / 2, 0.006, 0, lw - 0.006, ih, st.id === 'pivot' ? 0.07 : 0.042, st, dir, false);
      }
    });
  }
}

/** Solid door leaf with its mouldings and handle. `dir` points from the hinge to the lock. */
function leaf(b: MeshBuilder, x: number, y: number, z: number, w: number, h: number, d: number, st: OpeningStyle, dir: number, flushPull: boolean): void {
  b.slot('panel');
  b.box(x, y, z, w, h, d, { r: 0.003, upright: st.id === 'pivot' });
  const face = (fn: (s: number) => void) => {
    fn(1);
    fn(-1);
  };
  if (st.id === 'panel' || st.id === 'double' || st.id === 'main' || st.id === 'main-double' || st.id === 'main-sidelight') {
    const rows: [number, number][] = st.id === 'main-double' ? [[0.08, 0.2], [0.33, 0.34], [0.71, 0.22]] : [[0.09, 0.3], [0.45, 0.46]];
    const cols = w > 0.85 && st.id !== 'double' ? 2 : 1;
    face((s) => {
      for (const [from, size] of rows) {
        for (let c = 0; c < cols; c++) {
          const pw = (w - 0.12 * (cols + 1)) / cols;
          const px = x - w / 2 + 0.12 + pw / 2 + c * (pw + 0.12);
          const py = y + h * from;
          const ph = h * size;
          const zf = z + s * (d / 2);
          b.box(px, py, zf + s * 0.004, pw, 0.022, 0.014, { r: 0.004 });
          b.box(px, py + ph - 0.022, zf + s * 0.004, pw, 0.022, 0.014, { r: 0.004 });
          b.box(px - pw / 2 + 0.011, py + 0.022, zf + s * 0.004, 0.022, ph - 0.044, 0.014, { r: 0.004 });
          b.box(px + pw / 2 - 0.011, py + 0.022, zf + s * 0.004, 0.022, ph - 0.044, 0.014, { r: 0.004 });
          b.box(px, py + 0.06, zf + s * 0.002, pw - 0.12, ph - 0.12, 0.01, { r: 0.004 });
          if (st.id.startsWith('main')) b.box(px, py + 0.1, zf + s * 0.008, pw - 0.2, Math.max(0.02, ph - 0.2), 0.012, { r: 0.005 });
        }
      }
    });
  } else if (st.id === 'groove') {
    b.slot('groove');
    face((s) => {
      for (const k of [0.2, 0.4, 0.6, 0.8]) b.box(x, y + h * k, z + s * (d / 2), w - 0.002, 0.006, 0.0016);
    });
  } else if (st.id === 'louvre') {
    face((s) => {
      const n = Math.round(h / 0.05);
      for (let i = 2; i < n - 2; i++) {
        if (Math.abs(i / n - 0.48) < 0.04) continue;
        b.group((g) => g.move(x, y + (h * i) / n, z + s * (d / 2 + 0.002)).rotX(s * 32).box(0, -0.018, 0, w - 0.18, 0.036, 0.006));
      }
    });
  }
  if (st.id === 'pivot' || st.id === 'main-double') {
    b.slot('handle');
    face((s) => {
      const hx = x + dir * (w / 2 - 0.1);
      const zf = z + s * (d / 2 + 0.05);
      b.rod([hx, y + h * 0.24, zf], [hx, y + h * 0.7, zf], 0.014, 14);
      for (const yy of [0.3, 0.64]) b.rod([hx, y + h * yy, zf], [hx, y + h * yy, z + s * (d / 2)], 0.009, 10);
    });
  } else if (flushPull) {
    b.slot('handle');
    face((s) => b.box(x + dir * (w / 2 - 0.05), y + 0.95, z + s * (d / 2), 0.03, 0.14, 0.004, { r: 0.0015 }));
  } else handles(b, x + dir * (w / 2 - 0.055), y + 1.0, d, dir, false, z);
}

function handles(b: MeshBuilder, x: number, y: number, d: number, dir: number, bar: boolean, z = 0): void {
  b.slot('handle');
  for (const s of [1, -1]) {
    const zf = z + s * (d / 2);
    if (bar) {
      b.box(x, y - 0.02, zf + s * 0.035, 0.016, 0.34, 0.016, { r: 0.004 });
      for (const yy of [0.03, 0.27]) b.box(x, y + yy, zf + s * 0.016, 0.012, 0.012, 0.034);
      continue;
    }
    b.group((g) => g.move(x, y, zf).rotX(s * 90).cylinder(0, 0, 0, 0.026, 0.008, { seg: 20, bevel: 0.002 }));
    b.tube([[x, y, zf], [x, y, zf + s * 0.045], [x - dir * 0.012, y, zf + s * 0.055], [x - dir * 0.115, y, zf + s * 0.055]], 0.009, { seg: 10 });
  }
}

interface GlazingOptions {
  stile?: number;
  /** Panes up. */
  bars?: number;
  /** Panes across. */
  cols?: number;
  /** Solid panel at the bottom, m. */
  kick?: number;
}

/** Glass in a frame, optionally divided into small panes. */
function glazedLeaf(b: MeshBuilder, x: number, y: number, z: number, w: number, h: number, d: number, opts: GlazingOptions = {}): void {
  const s = opts.stile ?? 0.05;
  const kick = opts.kick ?? 0;
  b.slot('panel');
  b.box(x - w / 2 + s / 2, y, z, s, h, d, { r: 0.003 });
  b.box(x + w / 2 - s / 2, y, z, s, h, d, { r: 0.003 });
  b.box(x, y, z, w - 2 * s, s, d);
  b.box(x, y + h - s, z, w - 2 * s, s, d);
  if (kick) {
    b.box(x, y + s, z, w - 2 * s, kick, d * 0.55);
    b.box(x, y + s + kick, z, w - 2 * s, s * 0.8, d);
  }
  const g0 = y + s + (kick ? kick + s * 0.8 : 0);
  const gh = y + h - s - g0;
  const rows = opts.bars ?? 0;
  const cols = opts.cols ?? 1;
  const bar = rows || cols > 1 ? 0.022 : 0;
  for (let i = 1; i < cols; i++) b.box(x - w / 2 + s + ((w - 2 * s) * i) / cols, g0, z, bar, gh, d * 0.7);
  for (let i = 1; i < rows; i++) b.box(x, g0 + (gh * i) / rows - bar / 2, z, w - 2 * s, bar, d * 0.7);
  b.slot('glass').box(x, g0, z, w - 2 * s, gh, 0.008, { skip: 'xXyY' });
}

function buildWindow(b: MeshBuilder, o: Opening, st: OpeningStyle, t: number, out: number): void {
  const w = o.width;
  const h = o.height;
  const y0 = o.sill;
  const z = out * (t / 2 - Math.min(0.09, t * 0.42));
  const slim = st.frame === 'black-metal';
  const fw = slim ? 0.04 : 0.055;
  const fd = 0.07;
  b.slot('frame');
  const shape = openingShape(o);
  if (st.arch) {
    // Curved frame: the outline with an inner outline cut out.
    const inner = openingShape({ ...o, width: w - 2 * fw, height: h - 2 * fw, sill: y0 + fw });
    b.extrude(shape, [inner], z, fd);
    b.slot('glass').extrude(inner, [], z, 0.008);
    b.slot('panel');
    if (st.id === 'round') {
      b.box(0, y0 + fw, z, 0.025, h - 2 * fw, 0.035);
      b.box(0, y0 + h / 2 - 0.0125, z, w - 2 * fw, 0.025, 0.035);
    } else {
      const spring = y0 + h - Math.min(w * st.arch, h * 0.6);
      b.box(0, spring - 0.03, z, w - 2 * fw, 0.05, 0.05);
      b.box(0, y0 + fw, z, 0.045, spring - y0 - fw, 0.05);
      const rise = y0 + h - spring - fw;
      for (const a of [45, 90, 135]) {
        const r = (a * Math.PI) / 180;
        b.bar([0, spring, z], [Math.cos(r) * (w / 2 - fw), spring + Math.sin(r) * rise, z], 0.022, 0.035);
      }
      for (const k of [1 / 3, 2 / 3]) b.box(0, y0 + fw + (spring - y0 - fw) * k, z, w - 2 * fw, 0.022, 0.035);
    }
  } else {
    b.box(-w / 2 + fw / 2, y0, z, fw, h, fd);
    b.box(w / 2 - fw / 2, y0, z, fw, h, fd);
    b.box(0, y0, z, w - 2 * fw, fw, fd);
    b.box(0, y0 + h - fw, z, w - 2 * fw, fw, fd);
    const iw = w - 2 * fw;
    const ih = h - 2 * fw;
    const open = o.open ?? 0;
    const n = st.id === 'casement' ? Math.max(1, Math.round(w / 0.75)) : st.id === 'casement-3' ? 3 : st.id === 'sliding-window' ? Math.max(2, Math.round(w / 1.0)) : st.id === 'full-height' ? Math.max(1, Math.round(w / 1.25)) : st.id === 'picture' ? Math.max(1, Math.round(w / 2.6)) : st.id === 'clerestory' ? Math.max(1, Math.round(w / 0.9)) : 1;
    if (st.id === 'casement' || st.id === 'casement-3') {
      const pw = iw / n;
      for (let i = 0; i < n; i++) {
        const left = i < n / 2;
        const moves = n < 3 || i !== 1;
        b.group((g) => {
          const hx = -iw / 2 + pw * (left ? i : i + 1);
          g.move(hx, 0, z);
          if (moves) g.rotY((left ? 1 : -1) * -out * open * 80);
          glazedLeaf(g, ((left ? 1 : -1) * pw) / 2, y0 + fw, 0, pw - 0.004, ih, 0.045, { stile: 0.055 });
          if (moves) g.slot('handle').box((left ? 1 : -1) * (pw - 0.03), y0 + h * 0.42, -out * 0.035, 0.018, 0.12, 0.022, { r: 0.004 });
        });
      }
    } else if (st.id === 'sliding-window') {
      const pw = iw / n + 0.03;
      for (let i = 0; i < n; i++) {
        let x = -iw / 2 + (iw * (i + 0.5)) / n;
        if (i === n - 1) x -= open * (iw / n);
        glazedLeaf(b, x, y0 + fw, z + (i % 2 ? 1 : -1) * 0.018, pw, ih, 0.03, { stile: 0.04 });
      }
    } else if (st.id === 'steel-grid') {
      const cols = Math.max(2, Math.round(iw / 0.48));
      const rows = Math.max(2, Math.round(ih / 0.5));
      glazedLeaf(b, 0, y0 + fw, z, iw, ih, 0.04, { stile: 0.025, bars: rows, cols });
    } else if (st.id === 'georgian') {
      for (let i = 0; i < 2; i++) {
        glazedLeaf(b, 0, y0 + fw + i * (ih / 2 - 0.02), z + (i ? 1 : -1) * out * 0.018, iw, ih / 2 + 0.02, 0.035, {
          stile: 0.045, bars: 2, cols: Math.max(2, Math.round(iw / 0.33)),
        });
      }
    } else if (st.id === 'louvre-window') {
      b.slot('glass');
      const m = Math.max(3, Math.round(ih / 0.11));
      for (let i = 0; i < m; i++) b.group((g) => g.move(0, y0 + fw + (ih * (i + 0.5)) / m, z).rotX(out * 40).box(0, -0.055, 0, iw, 0.11, 0.005));
    } else if (opensFrom(o) > y0) {
      // A fixed pane as high as a railing, with casements above it.
      const stile = slim ? 0.028 : 0.045;
      const y1 = opensFrom(o);
      const low = y1 - y0 - 1.5 * fw;
      const high = y0 + h - y1 - 1.5 * fw;
      b.box(0, y1 - fw / 2, z, iw, fw, fd);
      for (let i = 0; i < n; i++) glazedLeaf(b, -iw / 2 + (iw * (i + 0.5)) / n, y0 + fw, z, iw / n, low, 0.045, { stile });
      const m = n * Math.max(1, Math.round(iw / n / 0.9));
      const pw = iw / m;
      for (let i = 0; i < m; i++) {
        const k = i < m / 2 ? 1 : -1;
        b.group((g) => {
          g.move(-iw / 2 + pw * (k > 0 ? i : i + 1), 0, z).rotY(k * -out * open * 80);
          glazedLeaf(g, (k * pw) / 2, y1 + fw / 2, 0, pw - 0.004, high, 0.045, { stile });
          g.slot('handle').box(k * (pw - 0.03), y1 + fw / 2 + high * 0.35, -out * 0.035, 0.018, 0.12, 0.022, { r: 0.004 });
        });
      }
    } else {
      const pw = iw / n;
      for (let i = 0; i < n; i++) {
        b.group((g) => {
          g.move(-iw / 2 + pw * (i + 0.5), y0 + fw + ih, z);
          if (st.id === 'awning') g.rotX(-out * open * 35);
          glazedLeaf(g, 0, -ih, 0, pw, ih, 0.045, { stile: slim ? 0.028 : 0.045 });
        });
      }
    }
  }
  // Sill inside and weathering outside.
  if (y0 > 0.2 && st.id !== 'round') {
    b.slot('sill');
    const inside = t / 2 + out * z;
    b.box(0, y0 - 0.028, -out * (t / 2 - inside / 2 + 0.012), w + 0.06, 0.028, inside + 0.03, { r: 0.005 });
    b.box(0, y0 - 0.035, out * (t / 2 + 0.012), w + 0.08, 0.035, t - inside + 0.05, { r: 0.005 });
  }
}

function buildCurtain(b: MeshBuilder, o: Opening, ctx: OpeningContext): void {
  const inside = ctx.outside === 0 ? -1 : -ctx.outside;
  const w = o.width + 0.5;
  const top = Math.min(ctx.ceiling - 0.06, o.sill + o.height + 0.28);
  const z = inside * (ctx.thickness / 2 + 0.075);
  if (o.curtain === 'blind' || o.curtain === 'roman') {
    const y1 = o.sill + o.height + 0.06;
    const drop = o.height * 0.42;
    const zz = inside * (ctx.thickness / 2 + 0.03);
    b.slot('curtain');
    if (o.curtain === 'blind') {
      const n = Math.round(drop / 0.05);
      for (let i = 0; i < n; i++) b.group((g) => g.move(0, y1 - 0.05 - (drop * i) / n, zz).rotX(28).box(0, -0.001, 0, o.width + 0.04, 0.002, 0.045));
      b.slot('rod').box(0, y1 - 0.045, zz, o.width + 0.06, 0.05, 0.055, { r: 0.006 });
      b.box(0, y1 - 0.07 - drop, zz, o.width + 0.04, 0.02, 0.03, { r: 0.004 });
    } else {
      const folds = 4;
      for (let i = 0; i < folds; i++) {
        const y = y1 - (drop * (i + 1)) / folds;
        b.cushion(0, y, zz + inside * 0.01, o.width + 0.08, drop / folds + 0.02, 0.022 + i * 0.006, { axis: 'z', puff: 0.008, seg: 6 });
      }
    }
    return;
  }
  b.slot('rod');
  b.rod([-w / 2 - 0.06, top, z], [w / 2 + 0.06, top, z], 0.012, 14);
  for (const s of [-1, 1]) {
    b.ellipsoid(s * (w / 2 + 0.075), top, z, 0.022, 0.022, 0.022, 14);
    b.box(s * (w / 2 - 0.02), top - 0.01, inside * (ctx.thickness / 2 + 0.035), 0.014, 0.02, 0.075);
  }
  const floor = 0.015;
  const panel = (x0: number, x1: number, slot: string, amp: number, foldW: number, zz: number) => {
    b.slot(slot);
    const span = x1 - x0;
    const n = Math.max(3, Math.round(span / foldW));
    const seg = n * 8;
    const at = (u: number, v: number): Vec3 => {
      const a = u * n * Math.PI * 2;
      const gather = 0.72 + 0.28 * (1 - v);
      const y = floor + v * (top - 0.02 - floor);
      return [x0 + u * span + Math.sin(a * 0.5 + 1) * 0.006 * (1 - v), y, zz + Math.sin(a) * amp * gather + Math.sin(a * 0.37 + v * 2) * amp * 0.3 * (1 - v)];
    };
    const uv = (u: number, v: number): Vec2 => ({ x: u * span * 1.7, y: v * (top - floor) });
    b.surface(seg, 6, at, uv, { back: inside < 0 });
    b.surface(seg, 6, (u, v) => {
      const p = at(u, v);
      return [p[0], p[1], p[2] - inside * 0.003];
    }, uv, { back: inside > 0 });
  };
  if (o.curtain === 'sheer') {
    panel(-w / 2, 0.02, 'curtain', 0.022, 0.11, z);
    panel(-0.02, w / 2, 'curtain', 0.022, 0.11, z);
  } else {
    const stack = Math.min(0.55, w * 0.24);
    panel(-w / 2 - 0.02, -w / 2 + stack, 'curtain', 0.036, 0.095, z);
    panel(w / 2 - stack, w / 2 + 0.02, 'curtain', 0.036, 0.095, z);
  }
}

/** Default material for each slot of an opening. */
export function openingMaterials(o: Opening): Record<string, MaterialRef> {
  const st = openingStyle(o.style);
  const panel = o.panel ?? st.panel;
  return {
    frame: o.frame ?? st.frame,
    panel: st.group === 'Glazed doors' || st.type === 'window' ? (o.panel ?? o.frame ?? st.panel) : panel,
    groove: 'black-metal',
    glass: o.glass ?? 'glass',
    handle: st.frame === 'teak' || st.frame === 'walnut' ? 'brass' : 'steel',
    sill: st.type === 'window' ? 'granite-grey' : panel,
    shade: 'structure-concrete',
    grille: 'black-metal',
    curtain: o.curtainMaterial ?? (o.curtain === 'sheer' ? 'sheer-white' : 'linen-natural'),
    rod: 'black-metal',
  };
}

/** Plan symbol in the wall's frame: x along the wall, y towards its left-hand side. */
export function openingSymbol(o: Opening, t: number): Prim[] {
  const st = openingStyle(o.style);
  const s = new Sketch({ layer: st.type === 'window' ? 'window' : 'door', weight: 0.25 });
  const w = o.width / 2;
  const h = t / 2;
  if (st.type === 'void') {
    s.with({ weight: 0.18, dash: [1.5, 1] });
    s.line(-w, h, w, h).line(-w, -h, w, -h);
    return s.prims;
  }
  if (st.type === 'window') {
    s.rect(0, 0, w * 2, t);
    s.with({ weight: 0.18 });
    s.line(-w, h * 0.28, w, h * 0.28).line(-w, -h * 0.28, w, -h * 0.28);
    return s.prims;
  }
  const side = o.flipSide ? 1 : -1;
  const hand = o.flipHand ? -1 : 1;
  s.with({ weight: 0.18 }).line(-w, h, -w, -h).line(w, h, w, -h);
  s.with({ weight: 0.3 });
  if (st.group === 'Garage doors') {
    s.rect(0, side * h * 0.5, w * 2, 0.05);
    s.with({ weight: 0.15, dash: [2, 1.2] }).path([{ x: -w, y: side * h }, { x: -w, y: side * (h + 2.2) }, { x: w, y: side * (h + 2.2) }, { x: w, y: side * h }]);
  } else if (st.id.startsWith('sliding') || st.id === 'barn' || st.id === 'pocket') {
    if (st.id === 'barn') {
      s.rect(hand * w * 0.9, side * (h + 0.05), w * 2, 0.04);
      s.with({ weight: 0.13, dash: [1.5, 1] }).line(-w, side * (h + 0.05), w, side * (h + 0.05));
    } else {
      const n = st.id === 'pocket' ? 1 : Math.max(2, Math.round((w * 2) / 1.2));
      const pw = (w * 2) / n;
      for (let i = 0; i < n; i++) s.rect(-w + pw * (i + 0.5) + (n === 1 ? hand * w * 0.55 : 0), (i % 2 ? 1 : -1) * 0.022 * (n === 1 ? 0 : 1), pw + 0.04, 0.036);
    }
  } else if (st.id === 'bifold') {
    const n = Math.max(3, Math.round((w * 2) / 0.8));
    const pts: Vec2[] = [];
    for (let i = 0; i <= n; i++) pts.push({ x: -w + (w * 2 * i) / n, y: side * (i % 2 ? 0.28 : 0) });
    s.path(pts);
  } else {
    const leafAt = (hx: number, dir: number, lw: number) => {
      const y0 = side * h;
      s.with({ weight: 0.3 }).rect(hx + dir * 0.02, y0 + (side * lw) / 2, 0.04, lw);
      const a0 = side > 0 ? 90 : -90;
      const a1 = dir > 0 ? 0 : 180;
      s.with({ weight: 0.13 });
      const from = side > 0 ? (dir > 0 ? 0 : 90) : dir > 0 ? -90 : 180;
      void a0;
      void a1;
      s.arc(hx, y0, lw, from, from + 90);
    };
    if (st.leaves >= 2) {
      leafAt(-w, 1, w);
      leafAt(w, -1, w);
    } else if (st.id === 'main-sidelight') {
      const sw = o.width * 0.21;
      s.with({ weight: 0.18 }).line(-w, 0, -w + sw, 0).line(w - sw, 0, w, 0);
      leafAt(hand > 0 ? -w + sw : w - sw, hand, o.width - 2 * sw);
    } else leafAt(hand > 0 ? -w : w, hand, o.width);
  }
  return s.prims;
}
