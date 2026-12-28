import type { Vec2 } from '@/model/types';
import { LOOKS, type Look } from './canvas';
import type { Drawn } from './plan';
import { base64, png } from './png';
import type { Sheet } from './sheets';
import type { Fill, HatchKind, Pen, Prim, Tone } from './prims';

export interface SvgOptions {
  /** Part of the model that is shown, m. */
  box: { minX: number; minY: number; maxX: number; maxY: number };
  /** One paper millimetre in model metres. */
  mm: number;
  look?: Look;
  /** Leaves the paper see-through. */
  clear?: boolean;
  /** Puts the font into the file as a data address, so that it looks the same everywhere. */
  font?: string;
}

const n = (x: number): string => {
  const s = x.toFixed(2);
  return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
};
const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => (c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : '&quot;'));

const seed = (i: number): number => ((Math.sin(i * 127.1 + 11.7) * 43758.5453) % 1 + 1) % 1;

/** Lines of one repeat of a hatch, in a unit square, and how many spacings the square covers. */
export function hatchLines(kind: HatchKind): { size: number; lines: number[][] } | null {
  switch (kind) {
    case 'diagonal': return { size: 1, lines: [[0, 1, 1, 0], [-0.1, 0.1, 0.1, -0.1], [0.9, 1.1, 1.1, 0.9]] };
    case 'cross': return { size: 1, lines: [[0, 1, 1, 0], [0, 0, 1, 1]] };
    case 'tile': return { size: 2, lines: [[0, 0, 1, 0], [0, 0, 0, 1]] };
    case 'brick': return { size: 2, lines: [[0, 0, 1, 0], [0, 0.5, 1, 0.5], [0.25, 0, 0.25, 0.5], [0.75, 0.5, 0.75, 1]] };
    case 'timber': return { size: 2, lines: [[0, 0.02, 1, 0.02], [0, 0.35, 1, 0.35], [0, 0.68, 1, 0.68]] };
    case 'insulation': return { size: 1, lines: [Array.from({ length: 25 }, (_, i) => [i / 24, 0.5 + 0.45 * Math.sin((i / 24) * Math.PI * 2)]).flat()] };
    case 'concrete': return { size: 3, lines: [...Array.from({ length: 9 }, (_, i) => [seed(i), seed(i + 40), seed(i) + 0.012, seed(i + 40)]), [0.2, 0.3, 0.32, 0.22, 0.34, 0.36, 0.2, 0.3], [0.68, 0.74, 0.8, 0.7, 0.76, 0.84, 0.68, 0.74]] };
    case 'gravel': return { size: 3, lines: Array.from({ length: 6 }, (_, i) => Array.from({ length: 11 }, (_q, k) => [0.15 + 0.7 * seed(i) + Math.cos((k * Math.PI) / 5) * 0.07, 0.15 + 0.7 * seed(i + 9) + Math.sin((k * Math.PI) / 5) * 0.045]).flat()) };
    case 'grass': return { size: 3, lines: [2, 3, 4].flatMap((i) => { const x = 0.2 + 0.6 * seed(i); const y = 0.25 + 0.6 * seed(i + 18); return [[x, y, x - 0.05, y - 0.09], [x, y, x, y - 0.12], [x, y, x + 0.05, y - 0.09]]; }) };
    case 'earth': return { size: 3, lines: [[0.1, 0.1], [0.55, 0.55]].flatMap(([x, y]) => [0, 0.09, 0.18].map((k) => [x! + k, y! + 0.25, x! + 0.25 + k, y!])) };
    case 'water': return { size: 3, lines: [0.25, 0.75].map((y) => Array.from({ length: 13 }, (_, i) => [i / 12, y + 0.05 * Math.sin((i / 12) * Math.PI * 4)]).flat()) };
    default: return null;
  }
}

interface Pencil {
  draw: (p: Prim, at: (p: Vec2) => string, mm: number) => void;
  /** The finished file. */
  file: (w: number, h: number, o: { clear?: boolean; font?: string }) => string;
}

/** Collects primitives as SVG elements in paper millimetres. */
function pencil(look: Look): Pencil {
  const colour = (c: string | undefined): string => (c === undefined ? look.ink : c in look ? (look[c as Tone] as string) : c);
  const defs = new Map<string, string>();
  const body: string[] = [];
  const stroke = (p: Pen | undefined): string => (p ? ` stroke="${colour(p.color)}" stroke-width="${n(Math.max(0.05, p.weight))}"${p.dash ? ` stroke-dasharray="${p.dash.map(n).join(' ')}"` : ''}` : '');
  const area = (d: string, f: Fill): void => {
    const plain = f.color !== undefined && ['paper', 'poche', 'ink', 'soft', 'faint', 'accent'].includes(f.color);
    if (f.color && (plain || look.tint > 0)) body.push(`<path d="${d}" fill="${colour(f.color)}" fill-rule="evenodd"${plain && !f.opacity ? '' : ` fill-opacity="${n((f.opacity ?? 1) * (plain ? 1 : look.tint))}"`}/>`);
    if (f.hatch && f.hatch !== 'none' && !(look.tint > 0 && f.material)) {
      const t = hatchLines(f.hatch);
      if (!t) return;
      const s = (f.spacing ?? 2) * t.size;
      const id = `h-${f.hatch}-${n(s).replace('.', '_')}`;
      if (!defs.has(id)) defs.set(id, `<pattern id="${id}" width="${n(s)}" height="${n(s)}" patternUnits="userSpaceOnUse"><path d="${t.lines.map((l) => l.reduce((q, v, i) => q + (i % 2 ? ` ${n(v * s)}` : `${i ? 'L' : 'M'}${n(v * s)}`), '')).join('')}" fill="none" stroke="${colour('soft')}" stroke-width="0.13" stroke-linecap="round"/></pattern>`);
      body.push(`<path d="${d}" fill="url(#${id})" fill-rule="evenodd"/>`);
    }
  };
  const draw = (p: Prim, at: (p: Vec2) => string, mm: number): void => {
    if (p.k === 'text') {
      const size = p.size / 0.7;
      const y = p.base === 'middle' ? size * 0.35 : p.base === 'top' ? size * 0.7 : 0;
      const anchor = p.align === 'center' ? 'middle' : p.align === 'right' ? 'end' : 'start';
      const [x0, y0] = at(p.at).split(' ');
      const turn = p.angle ? ` rotate(${n((-p.angle * 180) / Math.PI)})` : '';
      body.push(`<text transform="translate(${x0} ${y0})${turn}" y="${n(y)}" font-size="${n(size)}" text-anchor="${anchor}" fill="${colour(p.pen.color)}"${p.bold ? ' font-weight="500"' : ''}${p.halo ? ` stroke="${look.paper}" stroke-opacity="0.82" stroke-width="${n(size * 0.28)}" paint-order="stroke" stroke-linejoin="round"` : ''}>${esc(p.text)}</text>`);
      return;
    }
    if (p.k === 'image') {
      const [x0, y0] = at({ x: p.box.minX, y: p.box.maxY }).split(' ');
      body.push(`<image x="${x0}" y="${y0}" width="${n((p.box.maxX - p.box.minX) / mm)}" height="${n((p.box.maxY - p.box.minY) / mm)}" preserveAspectRatio="none" href="data:image/png;base64,${base64(png(p.w, p.h, p.data))}"/>`);
      return;
    }
    let d: string;
    if (p.k === 'line') d = `M${at(p.a)}L${at(p.b)}`;
    else if (p.k === 'arc') {
      const point = (a: number): Vec2 => ({ x: p.c.x + Math.cos(a) * p.r, y: p.c.y + Math.sin(a) * p.r });
      const r = n(p.r / mm);
      const sweep = p.to - p.from;
      if (Math.abs(sweep) > Math.PI * 1.999) d = `M${at(point(0))}A${r} ${r} 0 1 0 ${at(point(Math.PI))}A${r} ${r} 0 1 0 ${at(point(0))}Z`;
      else d = `M${at(point(p.from))}A${r} ${r} 0 ${Math.abs(sweep) > Math.PI ? 1 : 0} ${sweep > 0 ? 0 : 1} ${at(point(p.to))}`;
    } else {
      const ring = (pts: readonly Vec2[], closed: boolean): string => (pts.length ? `M${pts.map(at).join('L')}${closed ? 'Z' : ''}` : '');
      d = ring(p.pts, Boolean(p.closed)) + (p.holes ?? []).map((q) => ring(q, true)).join('');
    }
    const fill = p.k === 'line' ? undefined : p.fill;
    if (fill) area(d, fill);
    if (p.pen) body.push(`<path d="${d}" fill="none"${stroke(p.pen)}/>`);
  };
  const file: Pencil['file'] = (w, h, o) => {
    const font = o.font ? `<style>@font-face{font-family:"Plex Condensed";src:url(${o.font})}</style>` : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(w)}mm" height="${n(h)}mm" viewBox="0 0 ${n(w)} ${n(h)}" font-family="'Plex Condensed','IBM Plex Sans Condensed','Arial Narrow',sans-serif" stroke-linejoin="round">${font}${defs.size ? `<defs>${[...defs.values()].join('')}</defs>` : ''}${o.clear ? '' : `<rect width="100%" height="100%" fill="${look.paper}"/>`}${body.join('')}</svg>`;
  };
  return { draw, file };
}

/** Writes a drawing as an SVG picture with real paper sizes. */
export function toSvg(parts: readonly Pick<Drawn, 'prims'>[], o: SvgOptions): string {
  const { box, mm } = o;
  const pen = pencil(o.look ?? LOOKS.colour);
  const at = (p: Vec2): string => `${n((p.x - box.minX) / mm)} ${n((box.maxY - p.y) / mm)}`;
  for (const part of parts) for (const p of part.prims) pen.draw(p, at, mm);
  return pen.file((box.maxX - box.minX) / mm, (box.maxY - box.minY) / mm, o);
}

/** Writes a whole sheet at its real size. */
export function sheetSvg(sheet: Sheet, look: Look, font?: string): string {
  const pen = pencil(look);
  for (const part of sheet.parts) {
    const at = (p: Vec2): string => `${n(part.at.x + p.x / part.mm)} ${n(sheet.h - part.at.y - p.y / part.mm)}`;
    for (const p of part.prims) pen.draw(p, at, part.mm);
  }
  return pen.file(sheet.w, sheet.h, { font });
}
