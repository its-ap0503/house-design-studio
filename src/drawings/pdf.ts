import fontkit from '@pdf-lib/fontkit';
import { type PDFDict, PDFDocument, type PDFFont, PDFHexString, PDFName, PDFNumber, type PDFRef, PrintScaling } from 'pdf-lib';
import type { Vec2 } from '@/model/types';
import type { Look } from './canvas';
import { hatchLines } from './hatches';
import { layerOf } from './layers';
import type { Fill, HatchKind, Pen, Picture, Prim, Tone } from './prims';
import type { Placed } from './paper';
import type { Sheet } from './sheets';
import { fontSize, textWidth } from './textwidth';

export interface PdfFonts {
  regular: Uint8Array;
  medium: Uint8Array;
}

export interface PdfFile {
  add(sheet: Sheet): void;
  save(): Promise<Uint8Array>;
}

/** Points in a millimetre. */
const PT = 72 / 25.4;
const TONES: ReadonlySet<string> = new Set<Tone>(['ink', 'soft', 'faint', 'paper', 'poche', 'accent']);

const n = (x: number): string => {
  const s = x.toFixed(3).replace(/\.?0+$/, '');
  return s === '-0' ? '0' : s;
};

/**
 * Writes sheets as a PDF at their real size: lines stay lines, texts can be searched, and the layers can be switched on and off in the reader.
 * Sheets are added one by one, so that a long set never has to be held in memory as a whole.
 */
export async function pdfFile(look: Look, fonts: PdfFonts, info: { title: string; author?: string; subject?: string }): Promise<PdfFile> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  doc.setTitle(info.title, { showInWindowTitleBar: true });
  if (info.author) doc.setAuthor(info.author);
  if (info.subject) doc.setSubject(info.subject);
  doc.setCreator('House Design Studio');
  doc.setProducer('House Design Studio');
  // Readers love to shrink a page to the printer's margins, which would spoil the scale.
  doc.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const { context } = doc;
  const features = { liga: false, dlig: false, clig: false };
  const face: [PDFFont, PDFFont] = [await doc.embedFont(fonts.regular, { subset: true, features }), await doc.embedFont(fonts.medium, { subset: true, features })];

  // Parts that all pages use. They fill up while the sheets are drawn.
  const shared = { Font: context.obj({ F0: face[0].ref, F1: face[1].ref }) as PDFDict, ExtGState: context.obj({}) as PDFDict, Pattern: context.obj({}) as PDFDict, Properties: context.obj({}) as PDFDict };
  const refs = Object.fromEntries(Object.entries(shared).map(([k, v]) => [k, context.register(v)]));
  const put = (dict: PDFDict, name: string, make: () => PDFRef): string => {
    if (!dict.has(PDFName.of(name))) dict.set(PDFName.of(name), make());
    return name;
  };
  const layers = new Map<string, PDFRef>();
  const pages: { ref: PDFRef; sheet: Pick<Sheet, 'number' | 'title'> }[] = [];

  const colour = (c: string | undefined): string => {
    const hex = c === undefined ? look.ink : TONES.has(c) ? look[c as Tone] : c;
    return [1, 3, 5].map((i) => n(Number.parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
  };
  const alpha = (a: number): string => {
    const k = Math.round(a * 100);
    return put(shared.ExtGState, `A${k}`, () => context.register(context.obj({ ca: k / 100, CA: k / 100 })));
  };
  const layer = (id: string): string => {
    const { name, cad } = layerOf(id);
    const key = cad.replaceAll('-', '');
    return put(shared.Properties, key, () => {
      const ref = context.register(context.obj({ Type: 'OCG', Name: PDFHexString.fromText(name) }));
      layers.set(name, ref);
      return ref;
    });
  };
  const hatch = (kind: HatchKind, spacing: number): string | null => {
    const h = hatchLines(kind);
    if (!h) return null;
    const s = spacing * h.size;
    return put(shared.Pattern, `H${kind}${Math.round(s * 100)}`, () => {
      const body = h.lines.map((l) => `${l.reduce((q, v, i) => (i % 2 ? `${q}${n((1 - v) * s)} ${i === 1 ? 'm' : 'l'} ` : `${q}${n(v * s)} `), '')}S`).join('\n');
      return context.register(context.flateStream(`${colour('soft')} RG 0.13 w 1 J\n${body}`, { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, s, s], XStep: s, YStep: s, Matrix: [PT, 0, 0, PT, 0, 0], Resources: {} }));
    });
  };
  const picture = (p: Picture): PDFRef => {
    const count = p.w * p.h;
    const rgb = new Uint8Array(count * 3);
    const a = new Uint8Array(count);
    for (let i = 0, j = 0, k = 0; i < count; i++) {
      rgb[j++] = p.data[k++]!;
      rgb[j++] = p.data[k++]!;
      rgb[j++] = p.data[k++]!;
      a[i] = p.data[k++]!;
    }
    const about = { Type: 'XObject', Subtype: 'Image', Width: p.w, Height: p.h, BitsPerComponent: 8, Interpolate: true };
    const mask = a.every((v) => v === 255) ? undefined : context.register(context.flateStream(a, { ...about, ColorSpace: 'DeviceGray' }));
    return context.register(context.flateStream(rgb, { ...about, ColorSpace: 'DeviceRGB', ...(mask ? { SMask: mask } : {}) }));
  };

  const add = (sheet: Sheet): void => {
    const page = doc.addPage([sheet.w * PT, sheet.h * PT]);
    const images = context.obj({}) as PDFDict;
    const out: string[] = [`${n(PT)} 0 0 ${n(PT)} 0 0 cm 1 j`];
    // The state of the pen is only written when it changes; that halves the file.
    const now: Record<string, string> = {};
    const set = (key: string, value: string): void => {
      if (now[key] === value) return;
      now[key] = value;
      out.push(value);
    };
    let open = '';
    const enter = (id: string): void => {
      const name = layer(id);
      if (name === open) return;
      if (open) out.push('EMC');
      out.push(`/OC /${name} BDC`);
      open = name;
    };
    const stroke = (pen: Pen): void => {
      set('RG', `${colour(pen.color)} RG`);
      set('w', `${n(Math.max(0.05, pen.weight))} w`);
      set('d', `[${(pen.dash ?? []).map(n).join(' ')}] 0 d`);
    };
    const area = (path: string, f: Fill): void => {
      const tone = f.color !== undefined && TONES.has(f.color);
      if (f.color && (tone || look.tint > 0)) {
        set('gs', `/${alpha((f.opacity ?? 1) * (tone ? 1 : look.tint))} gs`);
        set('rg', `${colour(f.color)} rg`);
        out.push(`${path}f*`);
        set('gs', `/${alpha(1)} gs`);
      }
      if (f.hatch && f.hatch !== 'none' && !(look.tint > 0 && f.material)) {
        const h = hatch(f.hatch, f.spacing ?? 2);
        if (!h) return;
        set('rg', `/Pattern cs /${h} scn`);
        out.push(`${path}f*`);
      }
    };
    const draw = (p: Prim, at: Placed): void => {
      const X = (v: Vec2): string => `${n(at.at.x + v.x / at.mm)} ${n(at.at.y + v.y / at.mm)}`;
      if (p.k === 'image') {
        enter('pattern');
        const name = `I${images.keys().length}`;
        images.set(PDFName.of(name), picture(p));
        out.push(`q ${n((p.box.maxX - p.box.minX) / at.mm)} 0 0 ${n((p.box.maxY - p.box.minY) / at.mm)} ${X({ x: p.box.minX, y: p.box.minY })} cm /${name} Do Q`);
        return;
      }
      if (p.k === 'text') {
        if (!p.text) return;
        enter(p.pen.layer);
        const size = fontSize(p.size);
        const wide = textWidth(p.text, p.size, p.bold);
        const [dx, dy] = [p.align === 'center' ? -wide / 2 : p.align === 'right' ? -wide : 0, p.base === 'middle' ? -p.size / 2 : p.base === 'top' ? -p.size : 0];
        const [c, s] = [Math.cos(p.angle ?? 0), Math.sin(p.angle ?? 0)];
        const where = `${n(c)} ${n(s)} ${n(-s)} ${n(c)} ${n(at.at.x + p.at.x / at.mm + dx * c - dy * s)} ${n(at.at.y + p.at.y / at.mm + dx * s + dy * c)} Tm`;
        const words = face[p.bold ? 1 : 0].encodeText(p.text).toString();
        const font = `/F${p.bold ? 1 : 0} ${n(size)} Tf`;
        if (p.halo) {
          set('gs', `/${alpha(0.82)} gs`);
          stroke({ layer: '', weight: size * 0.28, color: 'paper' });
          // Marked as empty, or searching and copying would find every word twice.
          out.push(`/Span <</ActualText ()>> BDC BT ${font} 1 Tr ${where} ${words} Tj ET EMC`);
          set('gs', `/${alpha(1)} gs`);
        }
        set('rg', `${colour(p.pen.color)} rg`);
        out.push(`BT ${font} 0 Tr ${where} ${words} Tj ET`);
        return;
      }
      const fill = p.k === 'line' ? undefined : p.fill;
      if (!p.pen && !fill) return;
      if (p.pen) enter(p.pen.layer);
      let path = '';
      if (p.k === 'line') path = `${X(p.a)} m ${X(p.b)} l `;
      else if (p.k === 'arc') path = arc(p.c, p.r, p.from, p.to, X);
      else for (const [i, ring] of [p.pts, ...(p.holes ?? [])].entries()) if (ring.length) path += `${ring.map((q, j) => `${X(q)} ${j ? 'l' : 'm'} `).join('')}${i || p.closed ? 'h ' : ''}`;
      if (fill) area(path, fill);
      if (p.pen) {
        stroke(p.pen);
        out.push(`${path}S`);
      }
    };
    if (look.paper.toLowerCase() !== '#ffffff') out.push(`${colour('paper')} rg 0 0 ${n(sheet.w)} ${n(sheet.h)} re f`);
    for (const part of sheet.parts) for (const p of part.prims) draw(p, part);
    if (open) out.push('EMC');
    page.node.set(PDFName.of('Resources'), context.obj({ ...refs, XObject: images }));
    page.node.set(PDFName.of('Contents'), context.register(context.flateStream(out.join('\n'))));
    pages.push({ ref: page.ref, sheet: { number: sheet.number, title: sheet.title } });
  };

  const save = async (): Promise<Uint8Array> => {
    const { catalog } = doc;
    // List of sheets at the side of the reader, and their numbers as page numbers.
    const root = context.nextRef();
    const items = pages.map(() => context.nextRef());
    pages.forEach((p, i) => context.assign(items[i]!, context.obj({
      Title: PDFHexString.fromText(`${p.sheet.number}  ${p.sheet.title}`), Parent: root, Dest: [p.ref, 'Fit'], ...(i ? { Prev: items[i - 1]! } : {}), ...(i < pages.length - 1 ? { Next: items[i + 1]! } : {}),
    })));
    if (items.length) {
      context.assign(root, context.obj({ Type: 'Outlines', First: items[0]!, Last: items[items.length - 1]!, Count: items.length }));
      catalog.set(PDFName.of('Outlines'), root);
      if (items.length > 1) catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
    }
    const labels = context.obj([]);
    pages.forEach((p, i) => { labels.push(PDFNumber.of(i)); labels.push(context.obj({ P: PDFHexString.fromText(p.sheet.number) })); });
    catalog.set(PDFName.of('PageLabels'), context.obj({ Nums: labels }));
    const all = [...layers].sort(([a], [b]) => a.localeCompare(b)).map(([, ref]) => ref);
    catalog.set(PDFName.of('OCProperties'), context.obj({ OCGs: all, D: { Order: all, ON: all, OFF: [], BaseState: 'ON' } }));
    return doc.save();
  };
  return { add, save };
}

/** Arc as curves of at most a quarter turn each. */
function arc(c: Vec2, r: number, from: number, to: number, X: (v: Vec2) => string): string {
  const parts = Math.max(1, Math.ceil(Math.abs(to - from) / (Math.PI / 2) - 1e-6));
  const step = (to - from) / parts;
  const k = (4 / 3) * Math.tan(step / 4) * r;
  const on = (a: number): Vec2 => ({ x: c.x + Math.cos(a) * r, y: c.y + Math.sin(a) * r });
  let out = `${X(on(from))} m `;
  for (let i = 0; i < parts; i++) {
    const [a, b] = [from + i * step, from + (i + 1) * step];
    const [p, q] = [on(a), on(b)];
    out += `${X({ x: p.x - Math.sin(a) * k, y: p.y + Math.cos(a) * k })} ${X({ x: q.x + Math.sin(b) * k, y: q.y - Math.cos(b) * k })} ${X(q)} c `;
  }
  return Math.abs(to - from) > Math.PI * 1.999 ? `${out}h ` : out;
}
