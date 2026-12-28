import { material } from '@/catalog/materials';
import type { MaterialRef, Project, Vec2 } from '@/model/types';
import type { Fill, HatchKind, Pen, Picture, Prim, Tone } from './prims';
import type { Drawn } from './plan';
import { tileOf } from './tiles';

/** Where a drawing sits on the canvas. */
export interface PlanView {
  /** Model point in the middle of the canvas. */
  cx: number;
  cy: number;
  /** Pixels per metre. */
  scale: number;
  w: number;
  h: number;
  /** Device pixels per CSS pixel. */
  ratio: number;
}

export const toScreen = (v: PlanView, p: Vec2): Vec2 => ({ x: (p.x - v.cx) * v.scale + v.w / 2, y: v.h / 2 - (p.y - v.cy) * v.scale });
export const toModel = (v: PlanView, x: number, y: number): Vec2 => ({ x: v.cx + (x - v.w / 2) / v.scale, y: v.cy - (y - v.h / 2) / v.scale });

export type Look = Record<Tone, string> & {
  /** Strength of coloured fills over the paper. */
  tint: number;
  /** Shows material textures. */
  textures: boolean;
};

export const LOOKS: Record<'colour' | 'colour-dark' | 'ink' | 'ink-dark' | 'blueprint', Look> = {
  colour: { ink: '#1d2329', soft: '#59626c', faint: '#9aa3ac', paper: '#ffffff', poche: '#363d45', accent: '#b3420f', tint: 0.92, textures: true },
  'colour-dark': { ink: '#e4e8ec', soft: '#a3abb4', faint: '#6a737d', paper: '#24282d', poche: '#c3c9d0', accent: '#ff9a57', tint: 0.5, textures: true },
  ink: { ink: '#111417', soft: '#444b53', faint: '#8d959d', paper: '#ffffff', poche: '#111417', accent: '#111417', tint: 0, textures: false },
  'ink-dark': { ink: '#eef1f4', soft: '#b3bac2', faint: '#737c86', paper: '#1b1e21', poche: '#eef1f4', accent: '#eef1f4', tint: 0, textures: false },
  blueprint: { ink: '#f2f7fd', soft: '#bcd3ec', faint: '#7ea6d1', paper: '#164a80', poche: '#dbe8f6', accent: '#ffd98a', tint: 0, textures: false },
};

const FONT = '"Plex Condensed", "Arial Narrow", sans-serif';

type Op =
  | { t: 'image'; p: Picture }
  | { t: 'shape'; path: Path2D; pen?: Pen; fill?: Fill }
  | { t: 'text'; p: Extract<Prim, { k: 'text' }> };

const compiled = new WeakMap<readonly Prim[], Op[]>();

const samePen = (a: Pen | undefined, b: Pen): boolean => a !== undefined && a.weight === b.weight && a.color === b.color && String(a.dash ?? '') === String(b.dash ?? '');

/** Turns primitives into paths once, so that panning and zooming only has to stroke them again. */
function compile(prims: readonly Prim[]): Op[] {
  let ops = compiled.get(prims);
  if (ops) return ops;
  ops = [];
  const trace = (path: Path2D, pts: readonly Vec2[], closed: boolean): void => {
    pts.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
    if (closed) path.closePath();
  };
  for (const p of prims) {
    if (p.k === 'text') {
      ops.push({ t: 'text', p });
      continue;
    }
    if (p.k === 'image') {
      ops.push({ t: 'image', p });
      continue;
    }
    const last = ops.at(-1);
    const fill = p.k === 'line' ? undefined : p.fill;
    const joined = last?.t === 'shape' && !last.fill && !fill && p.pen && samePen(last.pen, p.pen) ? last : null;
    const path = joined?.path ?? new Path2D();
    if (p.k === 'line') trace(path, [p.a, p.b], false);
    else if (p.k === 'arc') {
      path.moveTo(p.c.x + Math.cos(p.from) * p.r, p.c.y + Math.sin(p.from) * p.r);
      path.arc(p.c.x, p.c.y, p.r, p.from, p.to);
    } else {
      trace(path, p.pts, Boolean(p.closed));
      for (const h of p.holes ?? []) trace(path, h, true);
    }
    if (!joined) ops.push({ t: 'shape', path, pen: p.pen, fill });
  }
  compiled.set(prims, ops);
  return ops;
}

const pictures = new WeakMap<Picture, HTMLCanvasElement>();

function pictureCanvas(p: Picture): HTMLCanvasElement {
  let c = pictures.get(p);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = p.w;
  c.height = p.h;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.data), p.w, p.h), 0, 0);
  pictures.set(p, c);
  return c;
}

const hatches = new Map<string, HTMLCanvasElement>();

/** Small repeating tile for a hatch, `s` device pixels per repeat unit. */
export function hatchTile(kind: HatchKind, s: number, color: string, width: number): HTMLCanvasElement {
  const key = `${kind}|${s}|${color}|${width.toFixed(1)}`;
  let c = hatches.get(key);
  if (c) return c;
  const n = Math.max(3, Math.round(s * (kind === 'concrete' || kind === 'gravel' || kind === 'grass' || kind === 'earth' || kind === 'water' ? 3 : kind === 'brick' ? 2 : kind === 'tile' || kind === 'timber' ? 2 : 1)));
  c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d')!;
  g.strokeStyle = g.fillStyle = color;
  g.lineWidth = width;
  g.lineCap = 'round';
  const line = (...p: number[]): void => {
    g.beginPath();
    for (let i = 0; i < p.length; i += 2) (i ? g.lineTo : g.moveTo).call(g, p[i]! * n, p[i + 1]! * n);
    g.stroke();
  };
  const seed = (i: number): number => ((Math.sin(i * 127.1 + 11.7) * 43758.5453) % 1 + 1) % 1;
  if (kind === 'diagonal' || kind === 'cross') {
    for (const k of [-1, 0, 1]) line(k - 0.1, 1.1, k + 1.1, -0.1);
    if (kind === 'cross') for (const k of [-1, 0, 1]) line(k - 0.1, -0.1, k + 1.1, 1.1);
  } else if (kind === 'tile') {
    line(0, 0, 1, 0);
    line(0, 0, 0, 1);
  } else if (kind === 'brick') {
    line(0, 0, 1, 0);
    line(0, 0.5, 1, 0.5);
    line(0.25, 0, 0.25, 0.5);
    line(0.75, 0.5, 0.75, 1);
  } else if (kind === 'timber') {
    for (const y of [0, 0.33, 0.66]) line(0, y, 1, y);
  } else if (kind === 'insulation') {
    g.beginPath();
    for (let i = 0; i <= 24; i++) g.lineTo((i / 24) * n, (0.5 + 0.45 * Math.sin((i / 24) * Math.PI * 2)) * n);
    g.stroke();
  } else if (kind === 'concrete') {
    for (let i = 0; i < 9; i++) g.fillRect(seed(i) * n, seed(i + 40) * n, width, width);
    line(0.2, 0.3, 0.32, 0.22, 0.34, 0.36, 0.2, 0.3);
    line(0.68, 0.74, 0.8, 0.7, 0.76, 0.84, 0.68, 0.74);
  } else if (kind === 'gravel') {
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.ellipse((0.15 + 0.7 * seed(i)) * n, (0.15 + 0.7 * seed(i + 9)) * n, n * 0.07, n * 0.045, seed(i + 3) * 3, 0, Math.PI * 2);
      g.stroke();
    }
  } else if (kind === 'grass') {
    for (let i = 0; i < 3; i++) {
      const x = 0.2 + 0.6 * seed(i + 2);
      const y = 0.25 + 0.6 * seed(i + 20);
      line(x, y, x - 0.05, y - 0.09);
      line(x, y, x, y - 0.12);
      line(x, y, x + 0.05, y - 0.09);
    }
  } else if (kind === 'earth') {
    for (const [x, y] of [[0.1, 0.1], [0.55, 0.55]] as const) for (const k of [0, 0.09, 0.18]) line(x + k, y + 0.25, x + 0.25 + k, y);
  } else if (kind === 'water') {
    for (const y of [0.25, 0.75]) {
      g.beginPath();
      for (let i = 0; i <= 12; i++) g.lineTo((i / 12) * n, (y + 0.05 * Math.sin((i / 12) * Math.PI * 4)) * n);
      g.stroke();
    }
  }
  if (hatches.size > 300) hatches.clear();
  hatches.set(key, c);
  return c;
}

export class Painter {
  constructor(private readonly g: CanvasRenderingContext2D, readonly view: PlanView, readonly look: Look, /** CSS pixels per paper millimetre. */ readonly px: number, private readonly project: Project | null, /** Texts smaller than this many pixels are left out. */ private readonly least = 5) {}

  colour(c: string | undefined): string {
    return c === undefined ? this.look.ink : c in this.look ? (this.look[c as Tone] as string) : c;
  }

  /** Model coordinates, y up. */
  private enter(): void {
    const { view: v, g } = this;
    const s = v.scale * v.ratio;
    g.setTransform(s, 0, 0, -s, (v.w / 2 - v.cx * v.scale) * v.ratio, (v.h / 2 + v.cy * v.scale) * v.ratio);
  }

  private pattern(ref: MaterialRef): CanvasPattern | null {
    const m = material(ref, this.project);
    const per = (m.scale || 1) * this.view.scale * this.view.ratio;
    const tile = tileOf(m, per);
    if (!tile) return null;
    const p = this.g.createPattern(tile, 'repeat');
    p?.setTransform(new DOMMatrix().rotate(m.rotation ?? 0).scale((m.scale || 1) / tile.width));
    return p;
  }

  private fill(path: Path2D, f: Fill): void {
    const { g, look, view } = this;
    const plain = f.color === 'paper' || f.color === 'poche' || f.color === 'ink' || f.color === 'soft' || f.color === 'faint' || f.color === 'accent';
    if (f.color && (plain || look.tint > 0)) {
      g.globalAlpha = (f.opacity ?? 1) * (plain ? 1 : look.tint);
      g.fillStyle = this.colour(f.color);
      if (f.material && look.textures) g.fillStyle = this.pattern(f.material) ?? g.fillStyle;
      g.fill(path, 'evenodd');
      g.globalAlpha = 1;
    }
    if (f.hatch && f.hatch !== 'none' && !(look.tint > 0 && f.material)) {
      const s = (f.spacing ?? 2) * this.px * view.ratio;
      if (s < 2.2) return;
      const tile = hatchTile(f.hatch, Math.round(s), this.colour('soft'), Math.max(0.8, 0.13 * this.px * view.ratio));
      const p = g.createPattern(tile, 'repeat');
      const k = 1 / (view.scale * view.ratio);
      p?.setTransform(new DOMMatrix().scale(k, -k));
      if (p) {
        g.fillStyle = p;
        g.fill(path, 'evenodd');
      }
    }
  }

  draw(parts: readonly Pick<Drawn, 'prims'>[]): void {
    const { g, view, px } = this;
    const k = px / view.scale;
    g.save();
    this.enter();
    g.lineJoin = 'round';
    g.lineCap = 'butt';
    const thin = 0.7 / (view.scale * view.ratio);
    for (const part of parts) {
      for (const op of compile(part.prims)) {
        if (op.t === 'text') {
          this.text(op.p);
          this.enter();
          continue;
        }
        if (op.t === 'image') {
          const b = op.p.box;
          g.save();
          g.translate(b.minX, b.maxY);
          g.scale(1, -1);
          g.imageSmoothingQuality = 'high';
          g.drawImage(pictureCanvas(op.p), 0, 0, b.maxX - b.minX, b.maxY - b.minY);
          g.restore();
          continue;
        }
        if (op.fill) this.fill(op.path, op.fill);
        if (op.pen) {
          g.strokeStyle = this.colour(op.pen.color);
          g.lineWidth = Math.max(thin, op.pen.weight * k);
          g.setLineDash(op.pen.dash ? op.pen.dash.map((d) => d * k) : []);
          g.stroke(op.path);
        }
      }
    }
    g.restore();
  }

  private text(p: Extract<Prim, { k: 'text' }>): void {
    const { g, view: v, px } = this;
    // Sizes are cap heights; the font's capitals are 0.7 of its size.
    const size = (p.size * px) / 0.7;
    if (size < this.least) return;
    const at = toScreen(v, p.at);
    g.setTransform(v.ratio, 0, 0, v.ratio, at.x * v.ratio, at.y * v.ratio);
    g.rotate(-(p.angle ?? 0));
    g.font = `${p.bold ? 500 : 400} ${size}px ${FONT}`;
    g.textAlign = p.align ?? 'left';
    g.textBaseline = 'alphabetic';
    const y = p.base === 'middle' ? size * 0.35 : p.base === 'top' ? size * 0.7 : 0;
    if (p.halo) {
      g.setLineDash([]);
      g.strokeStyle = this.look.paper;
      g.globalAlpha = 0.82;
      g.lineWidth = size * 0.28;
      g.lineJoin = 'round';
      g.strokeText(p.text, 0, y);
      g.globalAlpha = 1;
    }
    g.fillStyle = this.colour(p.pen.color);
    g.fillText(p.text, 0, y);
  }
}
