import type { Box2 } from '@/geometry/polygon';
import { dist, fromAngle, norm, perp, rad, sub } from '@/geometry/vec';
import type { Beam, Column, Footing, Vec2 } from '@/model/types';
import { formatLength, formatSmall } from '@/model/units';
import type { BeamDesign } from '@/structure/beams';
import { edgeDepth } from '@/structure/footings';
import { COVER } from '@/structure/materials';
import { type MemberBars, type Point, floorHeights, halfSupport, lap } from '@/structure/rebar';
import type { SlabDesign } from '@/structure/slabs';
import { dimension } from '../dims';
import { type Body, type Placed, TITLE_HIGH, type View, scaleText, scalesOf, viewTitle } from '../paper';
import { type Fill, type Pen, type Prim, primBounds, roundedRect } from '../prims';
import { type StructureFacts, floorTitle, meshShort, readingWay, setShort } from './facts';
import type { PlanLook } from './plans';
import { beamSection } from './schedules';

/* How the bars lie, shown on real members of the house: one column with its footing, one beam and one slab. */

const pen = (layer: string, weight: number, color?: Pen['color'], dash?: number[]): Pen => ({ layer, weight, color, dash });
const P = (x: number, y: number): Vec2 => ({ x, y });

interface Kit {
  mm: number;
  look: PlanLook;
  out: Prim[];
  bar: (weight: number) => Pen;
}

const kit = (mm: number, look: PlanLook): Kit => ({ mm, look, out: [], bar: (weight) => pen('rebar', weight, look.colour ? 'accent' : 'ink') });
const conc = (k: Kit): Fill => ({ color: k.look.colour ? '#ebe8e2' : 'paper' });

/** Text beside a drawing with a thin line to what it speaks of. */
function note(k: Kit, to: Vec2, at: Vec2, words: string, align: 'left' | 'right' | 'center' = 'left'): void {
  const { mm, look: { t } } = k;
  const size = 1.55 * t;
  k.out.push({ k: 'line', a: at, b: to, pen: pen('note', 0.13, 'soft') }, { k: 'arc', c: to, r: 0.45 * mm * t, from: 0, to: Math.PI * 2, pen: pen('note', 0.1), fill: { color: 'ink' } });
  words.split('\n').forEach((w, i) => k.out.push({ k: 'text', at: P(at.x + (align === 'left' ? 0.8 : align === 'right' ? -0.8 : 0) * mm * t, at.y - i * 2.9 * mm * t), text: w, size, align, base: align === 'center' ? (at.y > to.y ? 'bottom' : 'top') : 'middle', halo: true, pen: pen('note', 0.18) }));
}

/** A jagged line where a member has been cut off. */
function broken(k: Kit, a: Vec2, b: Vec2): void {
  const d = norm(sub(b, a));
  const n = perp(d);
  const m = P((a.x + b.x) / 2, (a.y + b.y) / 2);
  const s = 1.3 * k.mm * k.look.t;
  const go = (x: number, y: number): Vec2 => P(m.x + d.x * x + n.x * y, m.y + d.y * x + n.y * y);
  const more = 1.6 * k.mm * k.look.t;
  k.out.push({ k: 'path', pts: [P(a.x - d.x * more, a.y - d.y * more), go(-s, 0), go(-s * 0.4, s * 1.5), go(s * 0.4, -s * 1.5), go(s, 0), P(b.x + d.x * more, b.y + d.y * more)], pen: pen('cut', 0.18) });
}

/** Lines of bars seen from the side, each drawn once however many lie behind each other. */
function project(lines: readonly Point[][], flat: (p: Point) => Vec2): Vec2[][] {
  const seen = new Set<string>();
  return lines.map((l) => l.map(flat)).filter((l) => {
    const key = l.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ');
    return !seen.has(key) && seen.add(key);
  });
}

/** Keeps the part of an upright line below a height. */
function cutAbove(l: readonly Vec2[], y: number): Vec2[] {
  const out: Vec2[] = [];
  for (const [i, p] of l.entries()) {
    const q = l[i - 1];
    if (q && (q.y > y) !== (p.y > y)) out.push(P(q.x + ((p.x - q.x) * (y - q.y)) / (p.y - q.y), y));
    if (p.y <= y) out.push(p);
  }
  return out;
}

const barsOf = (f: StructureFacts, id: string): MemberBars | undefined => f.bars.find((m) => m.id === id);

// ---------- column and footing ----------

/** The column that says most: one that goes up through the most storeys, on a footing of its own. */
function typicalColumn(f: StructureFacts): { columns: Column[]; footing: Footing } | null {
  const list = f.marks.stacks.flatMap((s) => {
    const g = f.result.footings.find((q) => q.columns.length === 1 && q.columns[0] === s.columns[0]!.id);
    const e = g && f.ctx.project.entities[g.id];
    return e?.kind === 'footing' && !f.design.column.get(s.columns[0]!.id)?.section && s.columns[0]!.shape !== 'round' ? [{ columns: s.columns, footing: e }] : [];
  });
  return list.sort((a, b) => b.columns.length - a.columns.length || b.footing.width - a.footing.width)[0] ?? null;
}

function columnView(f: StructureFacts, look: PlanLook): View | null {
  const pick = typicalColumn(f);
  if (!pick) return null;
  const { units, t } = look;
  const { columns, footing } = pick;
  const c = columns[0]!;
  const d = f.design.column.get(c.id)!;
  const above = columns[1] && f.design.column.get(columns[1].id);
  const z = floorHeights(f.ctx);
  const base = -footing.founding;
  const u = fromAngle(rad(c.rotation));
  const flat = (p: Point): Vec2 => P((p[0] - c.position.x) * u.x + (p[1] - c.position.y) * u.y, p[2]);
  const turn = Math.abs(Math.cos(rad(footing.rotation - c.rotation))) > 0.7;
  const wide = (turn ? footing.width : footing.length) / 2;
  const end = z[1]! + (above ? Math.min(1.9, Math.max(1, (z[2]! - z[1]!) * 0.62)) : 0.25);
  const mark = f.marks.of[c.id]!;
  const beam = 0.4;
  const right = 27 * t;
  const left = 15 * t;
  return {
    title: `Column ${mark} on its footing`, note: 'As an example for all columns',
    guess: (mm) => [(wide * 2 + 0.15) / mm + left + right, (end - base + 0.08) / mm + 6 * t],
    draw: (mm) => {
      const k = kit(mm, look);
      const { out } = k;
      const w = c.width / 2;
      const top = base + footing.depth;
      const edge = base + (footing.shape === 'pad' ? edgeDepth(footing.depth) : footing.depth);
      const g = w + 0.05;
      const outline = pen('column', 0.35);
      out.push({ k: 'path', closed: true, pts: [P(-wide - 0.075, base - 0.075), P(wide + 0.075, base - 0.075), P(wide + 0.075, base), P(-wide - 0.075, base)], pen: pen('footing', 0.18), fill: { color: 'paper', hatch: 'diagonal', spacing: 1.2 } });
      out.push({ k: 'path', closed: true, pts: [P(-wide, base), P(wide, base), P(wide, edge), P(g, top), P(-g, top), P(-wide, edge)], pen: pen('footing', 0.35), fill: conc(k) });
      out.push({ k: 'path', closed: true, pts: [P(-w, top), P(w, top), P(w, z[1]!), P(-w, z[1]!)], pen: outline, fill: conc(k) });
      if (above) out.push({ k: 'path', pts: [P(-w, end), P(-w, z[1]!), P(w, z[1]!), P(w, end)], pen: outline, fill: undefined }, { k: 'path', closed: true, pts: [P(-above.width / 2, z[1]!), P(above.width / 2, z[1]!), P(above.width / 2, end), P(-above.width / 2, end)], fill: conc(k) });
      // Floors and beams that meet the column, cut off on both sides.
      const arm = w + Math.max(0.28, 6 * mm * t);
      for (const [i, h] of [[0, z[0]!], [1, z[1]!]] as const) {
        const deep = i ? beam : f.result.beams.some((b) => b.floor === 0) ? beam : 0;
        if (!deep) continue;
        for (const s of [-1, 1]) {
          out.push({ k: 'path', closed: true, pts: [P(s * w, h - deep), P(s * arm, h - deep), P(s * arm, h), P(s * w, h)], fill: conc(k) }, { k: 'line', a: P(s * w, h), b: P(s * arm, h), pen: pen('beam', 0.3) }, { k: 'line', a: P(s * w, h - deep), b: P(s * arm, h - deep), pen: pen('beam', 0.3) });
          broken(k, P(s * arm, h - deep), P(s * arm, h));
        }
      }
      // The ground begins beside the column, or beside the ground beam where that lies in the way.
      const buried = f.result.beams.some((b) => b.floor === 0) && z[0]! > -0.05 && z[0]! - beam < 0.05;
      const start = buried ? arm + 2.4 * mm * t : w + 0.02;
      const far = Math.max(wide + 0.05, start + 0.4);
      for (const s of [-1, 1]) {
        out.push({ k: 'line', a: P(s * start, 0), b: P(s * far, 0), pen: pen('ground', 0.35) });
        for (let i = 0; i < 4; i++) out.push({ k: 'line', a: P(s * (start + 0.1 + i * 0.09), 0), b: P(s * (start + 0.1 + i * 0.09) - 0.06, -0.07), pen: pen('ground', 0.13) });
      }
      const lines = (m: MemberBars | undefined, thin: number, thick: number, only?: (what: string) => boolean): void => {
        for (const q of m?.groups ?? []) {
          if (only && !only(q.what)) continue;
          const tie = q.shape === 'tie' || q.shape === 'ring' || q.shape === 'link';
          for (const l of project(q.lines, flat)) {
            const s = cutAbove(l, end - 0.02);
            if (s.length > 1) out.push({ k: 'path', pts: s, pen: k.bar(tie ? thin : thick) });
          }
        }
      };
      lines(barsOf(f, footing.id), 0.3, 0.3, (what) => (turn ? /across/ : /along/).test(what));
      const mat = f.design.footing.get(footing.id)!;
      const other = turn ? mat.bottom[1] : mat.bottom[0];
      for (let x = -wide + COVER.footing + 0.02; x <= wide - COVER.footing; x += other.spacing) out.push({ k: 'arc', c: P(x, base + COVER.footing + 0.02), r: Math.max(0.006, 0.35 * mm), from: 0, to: Math.PI * 2, pen: k.bar(0.1), fill: { color: look.colour ? 'accent' : 'ink' } });
      lines(barsOf(f, c.id), 0.18, 0.4, (what) => !/Links/.test(what));
      if (columns[1]) lines(barsOf(f, columns[1].id), 0.18, 0.4, (what) => !/Links/.test(what));
      if (above) broken(k, P(-w - 0.02, end), P(w + 0.02, end));

      // Where the ties sit how close.
      const x = -Math.max(arm, wide) - 2 * mm * t;
      const o = { size: 1.5 * t, feet: false };
      const { zone, ends, middle } = d.ties;
      const from = base + COVER.footing + 0.18;
      const words = (m: number): string => meshShort({ dia: d.ties.dia, spacing: m }, units);
      out.push(...dimension(P(x, from), P(x, from + zone), 0, units, mm, { ...o, text: words(ends) }), ...dimension(P(x, from + zone), P(x, z[1]! - 0.05 - zone), 0, units, mm, { ...o, text: `Ties ${words(middle)}` }), ...dimension(P(x, z[1]! - 0.05 - zone), P(x, z[1]! - 0.05), 0, units, mm, { ...o, text: words(ends) }));
      out.push(...dimension(P(x, base), P(x, 0), 6 * mm * t, units, mm, o));
      const side = Math.max(arm, wide) + 2.5 * mm * t;
      note(k, P(w - 0.05, (from + zone + z[1]!) / 2 - 0.1), P(side - 5 * mm * t, (from + zone + z[1]!) / 2 + 0.05), `${setShort(d.bars)} mm`);
      const up = columns[1] && barsOf(f, columns[1].id)?.groups[0];
      if (up && above) {
        const low = Math.min(...up.lines[0]!.map((p) => p[2]));
        const l = lap(Math.min(d.bars.dia, above.bars.dia));
        const hi = Math.min(end - 0.03, low + l);
        out.push(...dimension(P(w + 5 * mm * t, low), P(w + 5 * mm * t, hi), 0, units, mm, { ...o, text: '' }));
        note(k, P(w + 5 * mm * t, (low + hi) / 2), P(w + 9 * mm * t, (low + hi) / 2), `Bars overlap\nby ${formatLength(l, units)}`);
      }
      note(k, P(wide * 0.55, base + COVER.footing + 0.01), P(side - 3 * mm * t, base + 0.55), `${meshShort(turn ? mat.bottom[0] : mat.bottom[1], units)}\nboth ways`);
      note(k, P(wide * 0.8, base - 0.04), P(wide + 0.075 + 1.5 * mm * t, base + 0.18), 'Lean concrete');
      out.push({ k: 'text', at: P(far + 1.5 * mm * t, 0), text: 'Ground', size: 1.55 * t, align: 'left', base: 'middle', pen: pen('note', 0.18) });
      out.push({ k: 'text', at: P(arm + 3 * mm * t, z[1]! - beam / 2), text: floorTitle(f.ctx, 1), size: 1.55 * t, align: 'left', base: 'middle', pen: pen('note', 0.18) });
      const b = primBounds(out);
      return { prims: out, box: { minX: Math.min(b.minX, x - 9 * mm * t), minY: base - 0.075 - mm, maxX: Math.max(b.maxX, side + 16 * mm * t), maxY: end + 3 * mm * t } };
    },
  };
}

// ---------- beam ----------

/** A beam between two columns with extra bars at both ends, as common as can be found. */
function typicalBeam(f: StructureFacts): BeamDesign | null {
  // A steel frame still has ground beams of concrete.
  const list = f.result.beams.filter((d) => !d.section && d.clear > 2);
  const good = list.some((d) => d.floor > 0) ? list.filter((d) => d.floor > 0) : list;
  const rank = (d: BeamDesign): number => {
    const e = f.ctx.project.entities[d.id] as Beam;
    const dir = norm(sub(e.b, e.a));
    const held = [e.a, e.b].filter((p) => halfSupport(f.ctx, d.floor, p, dir) !== null).length;
    return held * 4 + (d.start ? 1.5 : 0) + (d.end ? 1.5 : 0) + (d.on[0] || d.on[1] ? 2 : 0) - Math.abs(d.length - 4) * 0.8;
  };
  return [...good].sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

/** `room` is the width there is for it, paper mm. */
function beamView(f: StructureFacts, d: BeamDesign, look: PlanLook, room: number): View {
  const { units, t } = look;
  const e = f.ctx.project.entities[d.id] as Beam;
  const way = readingWay(e);
  const dir = norm(sub(e.b, e.a));
  const L = dist(e.a, e.b);
  const high = floorHeights(f.ctx)[d.floor]!;
  const flat = (p: Point): Vec2 => { const s = (p[0] - e.a.x) * dir.x + (p[1] - e.a.y) * dir.y; return P(way ? s : L - s, p[2] - high); };
  const ends = [halfSupport(f.ctx, d.floor, e.a, dir) ?? 0.115, halfSupport(f.ctx, d.floor, e.b, dir) ?? 0.115];
  const [h0, h1] = (way ? ends : [ends[1]!, ends[0]!]) as [number, number];
  const [on0, on1] = way ? d.on : [d.on[1], d.on[0]];
  const [more0, more1] = way ? [d.start, d.end] : [d.end, d.start];
  const reach = 0.55;
  const slab = d.floor < f.ctx.levels.length ? f.ctx.levels[d.floor]!.slab : 0.15;
  const goes = (on0 ? 1 : 0) + (on1 ? 1 : 0);
  /** How much of the beams next to it is shown, m. */
  const beyond = (mm: number): number => (goes ? Math.min(1, Math.max(0.35, ((room - 8 * t) * mm - L - h0 - h1) / goes)) : 0);
  return {
    title: `Beam ${f.marks.of[d.id]}`, note: 'As an example for all beams',
    guess: (mm) => [(L + h0 + h1 + beyond(mm) * goes) / mm + 7 * t, (d.depth + reach * 2) / mm + 24 * t],
    draw: (mm) => {
      const k = kit(mm, look);
      const { out } = k;
      const [x0, x1] = [on0 ? -h0 - beyond(mm) : -h0, on1 ? L + h1 + beyond(mm) : L + h1];
      const [stub, foot] = [Math.max(0.3, 7 * mm * t), d.depth + Math.max(0.3, 8 * mm * t)];
      for (const [c, h] of [[0, h0], [L, h1]] as const) {
        out.push({ k: 'path', closed: true, pts: [P(c - h, -foot), P(c + h, -foot), P(c + h, stub), P(c - h, stub)], fill: conc(k) });
        for (const s of [-1, 1]) out.push({ k: 'line', a: P(c + s * h, -foot), b: P(c + s * h, -d.depth), pen: pen('column', 0.35) }, { k: 'line', a: P(c + s * h, 0), b: P(c + s * h, stub), pen: pen('column', 0.35) });
        broken(k, P(c - h, -foot), P(c + h, -foot));
        broken(k, P(c - h, stub), P(c + h, stub));
      }
      out.push({ k: 'path', closed: true, pts: [P(x0, -d.depth), P(x1, -d.depth), P(x1, 0), P(x0, 0)], fill: conc(k) });
      const edge = pen('beam', 0.35);
      const run = (a: number, b: number): void => { out.push({ k: 'line', a: P(a, 0), b: P(b, 0), pen: edge }, { k: 'line', a: P(a, -d.depth), b: P(b, -d.depth), pen: edge }, { k: 'line', a: P(a, -slab), b: P(b, -slab), pen: pen('slab', 0.13, 'soft', [2, 1]) }); };
      run(h0, L - h1);
      if (on0) run(x0, -h0);
      else out.push({ k: 'line', a: P(-h0, -d.depth), b: P(-h0, 0), pen: edge });
      if (on1) run(L + h1, x1);
      else out.push({ k: 'line', a: P(L + h1, -d.depth), b: P(L + h1, 0), pen: edge });
      if (on0) broken(k, P(x0, -d.depth), P(x0, 0));
      if (on1) broken(k, P(x1, -d.depth), P(x1, 0));
      // Its own bars, and those of its neighbours as far as they reach in here.
      const inside = (l: Vec2[]): Vec2[] => l.map((p) => P(Math.min(x1 - 0.02, Math.max(x0 + 0.02, p.x)), p.y)).filter((p, i, a) => !i || dist(p, a[i - 1]!) > 1e-4);
      for (const id of [d.id, on0, on1]) {
        if (!id) continue;
        for (const g of barsOf(f, id)?.groups ?? []) {
          const tie = g.shape === 'tie';
          if (g.what === 'Inner ties') continue;
          for (const l of project(g.lines, flat)) {
            const xs = l.map((p) => p.x);
            if (Math.min(...xs) > x1 - 0.05 || Math.max(...xs) < x0 + 0.05) continue;
            if (tie) out.push({ k: 'line', a: P(xs[0]!, l[0]!.y), b: P(xs[0]!, l[1]!.y), pen: k.bar(0.18) });
            else out.push({ k: 'path', pts: inside(l), pen: k.bar(0.4) });
          }
        }
      }
      // Ties below, extra bars above.
      const o = { size: 1.5 * t, feet: false };
      const low = -foot - 3.5 * mm * t;
      const { zone } = d.ties;
      const [a, b] = [h0 + 0.05, L - h1 - 0.05];
      const tie = (s: number): string => meshShort({ dia: d.ties.dia, spacing: s }, units);
      out.push(...dimension(P(a, low), P(a + zone, low), 0, units, mm, { ...o, text: `Ties ${tie(d.ties.ends)}` }), ...dimension(P(a + zone, low), P(b - zone, low), 0, units, mm, { ...o, text: tie(d.ties.middle) }), ...dimension(P(b - zone, low), P(b, low), 0, units, mm, { ...o, text: `Ties ${tie(d.ties.ends)}` }));
      out.push(...dimension(P(h0, low), P(L - h1, low), -5.5 * mm * t, units, mm, o));
      const over = 3.2 * mm * t;
      const far = d.clear * 0.27;
      if (more0) out.push(...dimension(P(h0, over), P(h0 + far, over), 0, units, mm, { ...o, text: `${setShort(more0)} more, ${formatLength(far, units)}` }));
      if (more1) out.push(...dimension(P(L - h1 - far, over), P(L - h1, over), 0, units, mm, { ...o, text: `${setShort(more1)} more, ${formatLength(far, units)}` }));
      note(k, P(L / 2, -COVER.beam - 0.015), P(L / 2, 7.5 * mm * t), `Top ${setShort(d.top)} mm, all along`, 'center');
      note(k, P(L / 2, -d.depth + COVER.beam + 0.015), P(L / 2, -d.depth - 3 * mm * t), `Bottom ${setShort(d.bottom)} mm, all along`, 'center');
      for (const [x, name] of [[h0 + Math.min(0.2, far / 2), 'A'], [L / 2 + Math.max(0.35, 18 * mm * t), 'B']] as const) {
        for (const [y, s] of [[0, 1], [-d.depth, -1]] as const) {
          out.push({ k: 'line', a: P(x, y + s * 0.8 * mm * t), b: P(x, y + s * 2.4 * mm * t), pen: pen('section', 0.5) });
          if (s < 0) out.push({ k: 'text', at: P(x, y - 3.2 * mm * t), text: name, size: 1.9 * t, bold: true, align: 'center', base: 'top', halo: true, pen: pen('section', 0.2) });
        }
      }
      return { prims: out, box: { minX: x0 - 3 * mm * t, maxX: x1 + 3 * mm * t, minY: low - 8 * mm * t, maxY: Math.max(stub + 2 * mm * t, 11 * mm * t) } };
    },
  };
}

/** Cross sections A over the support and B in the middle. */
function beamCuts(d: BeamDesign, way: boolean, look: PlanLook): View[] {
  const { units, t } = look;
  const more = way ? d.start : d.end;
  return ([['Section A', way ? 'start' : 'end', 'Over the support'], ['Section B', 'middle', 'In the middle of the span']] as const).map(([title, where, about]): View => ({
    title, note: about,
    guess: (mm) => [d.width / mm + 34 * t, d.depth / mm + 9 * t],
    draw: (mm) => {
      const k = kit(mm, look);
      const { out } = k;
      out.push(...beamSection(d, where, mm, look));
      const [w, h] = [d.width / 2, d.depth / 2];
      const o = { size: 1.5 * t };
      out.push(...dimension(P(-w, -h), P(w, -h), -4 * mm * t, units, mm, { ...o, text: formatSmall(d.width, units, { bare: true }) }), ...dimension(P(-w, -h), P(-w, h), 4 * mm * t, units, mm, { ...o, text: formatSmall(d.depth, units, { bare: true }) }));
      const x = w + 4 * mm * t;
      const top = where === 'middle' || !more ? setShort(d.top) : more.dia === d.top.dia ? `${d.top.count + more.count} × ${more.dia}` : `${setShort(d.top)} and\n${setShort(more)}`;
      /** The middle of a corner bar, inside the ties. */
      const inset = (dia: number): number => COVER.beam + (d.ties.dia + dia / 2) / 1000;
      note(k, P(w - inset(d.top.dia), h - inset(d.top.dia)), P(x, h - 0.03), top);
      note(k, P(w - COVER.beam - 0.003, 0), P(x, 0), `Ties ${meshShort({ dia: d.ties.dia, spacing: where === 'middle' ? d.ties.middle : d.ties.ends }, units)}`);
      note(k, P(w - inset(d.bottom.dia), -h + inset(d.bottom.dia)), P(x, -h + 0.05), setShort(d.bottom));
      return { prims: out, box: { minX: -w - 8 * mm * t, maxX: w + 24 * mm * t, minY: -h - 7 * mm * t, maxY: h + 2 * mm * t } };
    },
  }));
}

// ---------- slab ----------

function slabView(f: StructureFacts, d: SlabDesign, look: PlanLook): View {
  const { units, t } = look;
  const S = d.short;
  const near = f.result.beams.find((b) => b.floor === d.floor);
  const T = d.thickness;
  // Steel beams lie under the slab, concrete ones are poured in one piece with it.
  const steel = near?.section !== undefined;
  const [bw, bh] = [near?.width ?? 0.23, (near?.depth ?? 0.4) + (steel ? T : 0)];
  /** How far under the beams the span is written, clear of the words under the slab. */
  const under = (mm: number): number => Math.max(4 * mm * t, T + 9.5 * mm * t - bh);
  return {
    title: `Slab ${f.marks.of[d.id]}, cut the short way`, note: 'As an example for all slabs',
    guess: (mm) => [(S + bw * 2 + 0.9) / mm + 4 * t, bh / mm + 13.5 * t + under(mm) / mm],
    draw: (mm) => {
      const k = kit(mm, look);
      const { out } = k;
      const arm = 0.45;
      const [x0, x1] = [-bw - arm, S + bw + arm];
      const lower = steel ? [P(x0, -T), P(x1, -T)] : [P(x0, -T), P(-bw, -T), P(-bw, -bh), P(0, -bh), P(0, -T), P(S, -T), P(S, -bh), P(S + bw, -bh), P(S + bw, -T), P(x1, -T)];
      out.push({ k: 'path', closed: true, pts: [P(x1, 0), P(x0, 0), ...lower], fill: conc(k) });
      const edge = pen('slab', 0.35);
      out.push({ k: 'line', a: P(x0, 0), b: P(x1, 0), pen: edge }, { k: 'path', pts: lower, pen: edge });
      broken(k, P(x0, -T), P(x0, 0));
      broken(k, P(x1, -T), P(x1, 0));
      const spot = (x: number, y: number): void => { out.push({ k: 'arc', c: P(x, y), r: Math.max(0.005, 0.38 * mm), from: 0, to: Math.PI * 2, pen: k.bar(0.1), fill: { color: look.colour ? 'accent' : 'ink' } }); };
      const [low, high] = [-T + COVER.slab + 0.004, -COVER.slab - 0.004];
      out.push({ k: 'line', a: P(-0.12, low), b: P(S + 0.12, low), pen: k.bar(0.4) });
      for (let x = 0.06; x < S; x += d.bottom[1].spacing) spot(x, low + 0.011);
      const reach = 0.3 * S;
      for (const s of [0, 1]) {
        const [a, b] = s ? [S - reach, x1 - 0.02] : [x0 + 0.02, reach];
        out.push({ k: 'path', pts: s ? [P(a, high - 0.07), P(a, high), P(b, high)] : [P(a, high), P(b, high), P(b, high - 0.07)], pen: k.bar(0.4) });
        for (let x = 0.1; x < reach; x += 0.2) spot(s ? S - x : x, high - 0.011);
        const c = s ? S + bw / 2 : -bw / 2;
        if (steel) {
          const [g, web] = [Math.max(0.009, (bh - T) * 0.045), Math.max(0.007, (bh - T) * 0.025) / 2];
          const I = [[-bw / 2, 0], [bw / 2, 0], [bw / 2, -g], [web, -g], [web, T - bh + g], [bw / 2, T - bh + g], [bw / 2, T - bh], [-bw / 2, T - bh], [-bw / 2, T - bh + g], [-web, T - bh + g], [-web, -g], [-bw / 2, -g]].map(([x, y]) => P(c + x!, -T + y!));
          out.push({ k: 'path', closed: true, pts: I, pen: pen('beam', 0.18), fill: { color: 'poche' } });
          continue;
        }
        out.push({ k: 'path', closed: true, pts: roundedRect(c, -bh / 2, bw - 0.058, bh - 0.058, 0.015), pen: k.bar(0.22) });
        for (const x of [-1, 1]) for (const y of [-1, 1]) spot(c + x * (bw / 2 - 0.042), -bh / 2 + y * (bh / 2 - 0.042));
      }
      const o = { size: 1.5 * t };
      out.push(...dimension(P(0, 0), P(reach, 0), 3.5 * mm * t, units, mm, { ...o, feet: false }), ...dimension(P(S - reach, 0), P(S, 0), 3.5 * mm * t, units, mm, { ...o, feet: false }), ...dimension(P(0, -bh), P(S, -bh), -under(mm), units, mm, { ...o, feet: false }));
      note(k, P(reach * 0.8, high), P(Math.min(reach + 4 * mm * t, S * 0.42), 7.5 * mm * t), `Top ${meshShort(d.top, units)}`);
      note(k, P(S * 0.5, low), P(S * 0.5, -T - 3.4 * mm * t), `Bottom ${meshShort(d.bottom[0], units)}, and ${meshShort(d.bottom[1], units)} across on top of them`, 'center');
      return { prims: out, box: { minX: x0 - 2 * mm * t, maxX: x1 + 2 * mm * t, minY: -bh - under(mm) - 3.5 * mm * t, maxY: 10 * mm * t } };
    },
  };
}

// ---------- hooks ----------

/** A tie with its hooks, several times larger than on the other drawings. */
function hookView(look: PlanLook): View {
  const { units, t } = look;
  const [w, h] = [0.23, 0.3];
  /** From one note to the next, never closer than their two lines need. */
  const gap = (mm: number): number => Math.max(7.5 * mm * t, 0.09);
  return {
    title: 'Hooks of the ties', note: 'Keep the ties closed in an earthquake',
    guess: (mm) => [w / mm + 34 * t, Math.max(h, 2 * gap(mm)) / mm + 8 * t],
    draw: (mm) => {
      const k = kit(mm, look);
      const { out } = k;
      out.push({ k: 'path', closed: true, pts: roundedRect(0, 0, w, h, 0), pen: pen('column', 0.35), fill: conc(k) });
      const [a, b] = [w / 2 - 0.04, h / 2 - 0.04];
      const r = 0.018;
      const s = 0.056;
      const thick = k.bar(0.55);
      // Closed three quarters round, both ends turned into the middle at the upper left corner.
      const arc = (cx: number, cy: number, from: number, to: number): Vec2[] => Array.from({ length: 7 }, (_x, i) => { const g = ((from + ((to - from) * i) / 6) * Math.PI) / 180; return P(cx + r * Math.cos(g), cy + r * Math.sin(g)); });
      const first = arc(-a + r, b - r, 180, 45);
      const second = arc(-a + r, b - r, 90, 225);
      const away = Math.SQRT1_2 * s;
      out.push({ k: 'path', pts: [P(first[6]!.x + away, first[6]!.y - away), ...[...first].reverse(), ...arc(-a + r, -b + r, 180, 270), ...arc(a - r, -b + r, 270, 360), ...arc(a - r, b - r, 0, 90), ...second, P(second[6]!.x + away, second[6]!.y - away)], pen: thick });
      for (const [x, y] of [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const) out.push({ k: 'arc', c: P(x * (a - 0.0135), y * (b - 0.0135)), r: 0.0085, from: 0, to: Math.PI * 2, pen: k.bar(0.1), fill: { color: look.colour ? 'accent' : 'ink' } });
      const x = w / 2 + 3.5 * mm * t;
      note(k, P(first[6]!.x + away * 0.8, first[6]!.y - away * 0.8), P(x, h / 2 - 1.5 * mm * t), 'Both ends turn 135°\ninto the concrete');
      note(k, P(second[6]!.x + away, second[6]!.y - away), P(x, h / 2 - 1.5 * mm * t - gap(mm)), `and go on ${units === 'imperial' ? 'at least 3 inches' : 'at least 75 mm'},\n10 times their thickness`);
      note(k, P(a, -b * 0.5), P(x, h / 2 - 1.5 * mm * t - 2 * gap(mm)), 'Hooks change corners\nfrom tie to tie');
      return { prims: out, box: { minX: -w / 2 - 2 * mm * t, maxX: w / 2 + 31 * mm * t, minY: Math.min(-h / 2 - 2 * mm * t, h / 2 - 6.5 * mm * t - 2 * gap(mm)), maxY: h / 2 + 2 * mm * t } };
    },
  };
}

// ---------- the sheet ----------

/** Lays views into boxes on the sheet, each at the largest usual scale that fits. */
export function detailSheet(f: StructureFacts, look: PlanLook): Body | null {
  const { project } = f.ctx;
  const { t } = look;
  const beam = typicalBeam(f);
  const slab = f.result.slabs.filter((d) => d.type !== 'cantilever' && d.short > 1.5).sort((a, b) => Math.abs(a.short - 3.4) - Math.abs(b.short - 3.4))[0];
  const column = columnView(f, look);
  if (!beam && !column) return null;
  return {
    free: (a) => {
      const parts: Placed[] = [];
      let n = 0;
      const put = (v: View, b: Box2): void => {
        const [W, H] = [b.maxX - b.minX, b.maxY - b.minY - TITLE_HIGH];
        const list = scalesOf(project).filter((q) => q >= 5);
        for (const q of list) {
          const [w, h] = v.guess(q / 1000);
          if ((w > W || h > H) && q !== list[list.length - 1]) continue;
          const mm = q / 1000;
          const d = v.draw(mm);
          const [dw, dh] = [(d.box.maxX - d.box.minX) / mm, (d.box.maxY - d.box.minY) / mm];
          if ((dw > W + 0.5 || dh > H + 0.5) && q !== list[list.length - 1]) continue;
          const x = b.minX + (W - dw) / 2;
          const y = b.minY + TITLE_HIGH + (H - dh) / 2;
          parts.push({ prims: d.prims, mm, at: { x: x - d.box.minX / mm, y: y - d.box.minY / mm } });
          parts.push({ prims: viewTitle(++n, v, scaleText(q, project), q, project, t, W), mm: 1, at: { x: b.minX + 2, y: Math.max(b.minY + 1, y - TITLE_HIGH + 1) } });
          return;
        }
      };
      const split = column && beam ? a.minX + (a.maxX - a.minX) * 0.33 : beam ? a.minX : a.maxX;
      if (column) put(column, { minX: a.minX, maxX: split, minY: a.minY, maxY: a.maxY });
      if (beam) {
        const H = a.maxY - a.minY;
        const [y1, y2] = [a.maxY - H * 0.38, a.maxY - H * 0.7];
        put(beamView(f, beam, look, a.maxX - split), { minX: split, maxX: a.maxX, minY: y1, maxY: a.maxY });
        const views = [...beamCuts(beam, readingWay(f.ctx.project.entities[beam.id] as Beam), look), hookView(look)];
        const w = (a.maxX - split) / views.length;
        views.forEach((v, i) => put(v, { minX: split + i * w + 1, maxX: split + (i + 1) * w - 1, minY: y2, maxY: y1 }));
        if (slab) put(slabView(f, slab, look), { minX: split, maxX: a.maxX, minY: a.minY, maxY: y2 });
      }
      return { parts };
    },
  };
}
