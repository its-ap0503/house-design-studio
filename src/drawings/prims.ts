import type { MaterialRef, Vec2 } from '@/model/types';

/** How a line is drawn on paper. Weights are real pen widths in millimetres. */
export interface Pen {
  layer: string;
  weight: number;
  /** Dash pattern in paper millimetres. */
  dash?: number[];
  /** A tone of the drawing's look, or #rrggbb. Ink when missing. */
  color?: Tone | string;
}

/** Colours that depend on the look of the drawing. */
export type Tone = 'ink' | 'soft' | 'faint' | 'paper' | 'poche' | 'accent';

export type HatchKind = 'none' | 'solid' | 'diagonal' | 'cross' | 'brick' | 'concrete' | 'earth' | 'insulation' | 'tile' | 'timber' | 'gravel' | 'grass' | 'water';

export interface Fill {
  color?: Tone | string;
  /** Material whose texture is shown on coloured plans. `color` stands in for it elsewhere. */
  material?: MaterialRef;
  opacity?: number;
  hatch?: HatchKind;
  /** Hatch spacing in paper millimetres. */
  spacing?: number;
}

export type Prim =
  | { k: 'line'; a: Vec2; b: Vec2; pen: Pen }
  | { k: 'path'; pts: Vec2[]; closed?: boolean; holes?: Vec2[][]; pen?: Pen; fill?: Fill }
  | { k: 'arc'; c: Vec2; r: number; from: number; to: number; pen: Pen; fill?: Fill }
  | {
      k: 'text';
      at: Vec2;
      text: string;
      /** Cap height in paper millimetres. */
      size: number;
      pen: Pen;
      angle?: number;
      align?: 'left' | 'center' | 'right';
      base?: 'top' | 'middle' | 'bottom';
      bold?: boolean;
      /** Paper-coloured patch behind the text. */
      halo?: boolean;
    }
  | Picture;

/** A tinted picture that lies under the lines, such as the colours and shadows of an elevation. */
export interface Picture {
  k: 'image';
  box: { minX: number; minY: number; maxX: number; maxY: number };
  w: number;
  h: number;
  /** Red, green, blue and opacity of every pixel, from the top left. */
  data: Uint8Array;
}

const PEN: Pen = { layer: 'symbol', weight: 0.18 };

/** Small helper to draw plan symbols in an object's own frame: x right, y towards its back. */
export class Sketch {
  readonly prims: Prim[] = [];
  private pen: Pen;
  private fillStyle?: Fill;

  constructor(pen: Pen = PEN) {
    this.pen = pen;
  }

  with(pen: Partial<Pen>): this {
    this.pen = { ...this.pen, ...pen };
    return this;
  }

  fill(f?: Fill): this {
    this.fillStyle = f;
    return this;
  }

  line(x1: number, y1: number, x2: number, y2: number): this {
    this.prims.push({ k: 'line', a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, pen: this.pen });
    return this;
  }

  path(pts: Vec2[], closed = false): this {
    this.prims.push({ k: 'path', pts, closed, pen: this.pen, fill: closed ? this.fillStyle : undefined });
    return this;
  }

  /** Rectangle around a centre, corners optionally rounded. */
  rect(cx: number, cy: number, w: number, h: number, r = 0): this {
    return this.path(roundedRect(cx, cy, w, h, r), true);
  }

  circle(cx: number, cy: number, r: number): this {
    this.prims.push({ k: 'arc', c: { x: cx, y: cy }, r, from: 0, to: Math.PI * 2, pen: this.pen, fill: this.fillStyle });
    return this;
  }

  /** Arc with angles in degrees. */
  arc(cx: number, cy: number, r: number, from: number, to: number): this {
    this.prims.push({ k: 'arc', c: { x: cx, y: cy }, r, from: (from * Math.PI) / 180, to: (to * Math.PI) / 180, pen: this.pen });
    return this;
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, steps = 28): this {
    const pts: Vec2[] = [];
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
    }
    return this.path(pts, true);
  }

  text(x: number, y: number, text: string, size = 1.8): this {
    this.prims.push({ k: 'text', at: { x, y }, text, size, pen: this.pen, align: 'center', base: 'middle' });
    return this;
  }
}

export function roundedRect(cx: number, cy: number, w: number, h: number, r: number): Vec2[] {
  const k = Math.min(r, w / 2, h / 2);
  if (k < 1e-4) {
    return [
      { x: cx - w / 2, y: cy - h / 2 },
      { x: cx + w / 2, y: cy - h / 2 },
      { x: cx + w / 2, y: cy + h / 2 },
      { x: cx - w / 2, y: cy + h / 2 },
    ];
  }
  const out: Vec2[] = [];
  const corner = (x: number, y: number, from: number) => {
    for (let i = 0; i <= 4; i++) {
      const a = ((from + i * 22.5) * Math.PI) / 180;
      out.push({ x: x + Math.cos(a) * k, y: y + Math.sin(a) * k });
    }
  };
  corner(cx + w / 2 - k, cy - h / 2 + k, -90);
  corner(cx + w / 2 - k, cy + h / 2 - k, 0);
  corner(cx - w / 2 + k, cy + h / 2 - k, 90);
  corner(cx - w / 2 + k, cy - h / 2 + k, 180);
  return out;
}

/** Moves, turns and mirrors primitives into place. */
export function transformPrims(prims: readonly Prim[], at: Vec2, angle: number, mirror = false, scale = 1): Prim[] {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const f = (p: Vec2): Vec2 => {
    const x = (mirror ? -p.x : p.x) * scale;
    const y = p.y * scale;
    return { x: at.x + x * c - y * s, y: at.y + x * s + y * c };
  };
  return prims.map((p): Prim => {
    switch (p.k) {
      case 'line':
        return { ...p, a: f(p.a), b: f(p.b) };
      case 'path':
        return { ...p, pts: p.pts.map(f), holes: p.holes?.map((h) => h.map(f)) };
      case 'arc': {
        const full = Math.abs(p.to - p.from) >= Math.PI * 2 - 1e-6;
        const from = mirror ? Math.PI - p.to : p.from;
        const to = mirror ? Math.PI - p.from : p.to;
        return { ...p, c: f(p.c), r: p.r * scale, from: full ? 0 : from + angle, to: full ? Math.PI * 2 : to + angle };
      }
      case 'text':
        return { ...p, at: f(p.at) };
      case 'image': {
        // Pictures are only ever moved and scaled.
        const [a, b] = [f({ x: p.box.minX, y: p.box.minY }), f({ x: p.box.maxX, y: p.box.maxY })];
        return { ...p, box: { minX: a.x, minY: a.y, maxX: b.x, maxY: b.y } };
      }
    }
  });
}

/** Bounding box of drawn geometry, ignoring text. */
export function primBounds(prims: readonly Prim[]): { minX: number; minY: number; maxX: number; maxY: number } {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const eat = (x: number, y: number) => {
    if (x < b.minX) b.minX = x;
    if (y < b.minY) b.minY = y;
    if (x > b.maxX) b.maxX = x;
    if (y > b.maxY) b.maxY = y;
  };
  for (const p of prims) {
    if (p.k === 'line') {
      eat(p.a.x, p.a.y);
      eat(p.b.x, p.b.y);
    } else if (p.k === 'path') for (const q of p.pts) eat(q.x, q.y);
    else if (p.k === 'arc') {
      eat(p.c.x - p.r, p.c.y - p.r);
      eat(p.c.x + p.r, p.c.y + p.r);
    } else if (p.k === 'image') {
      eat(p.box.minX, p.box.minY);
      eat(p.box.maxX, p.box.maxY);
    }
  }
  return b;
}
