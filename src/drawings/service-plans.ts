import type { HouseContext } from '@/build/house';
import { roadDirection } from '@/build/site';
import { itemDef } from '@/catalog/items';
import type { LevelGeom } from '@/geometry/level';
import { type Box2, bounds, pointInRegion } from '@/geometry/polygon';
import { angleOf, dist, dot, lerp2, mad, mid, norm, perp, rad, sub } from '@/geometry/vec';
import type { ServicePoint, ServiceType, UnitSystem, Vec2 } from '@/model/types';
import { formatLength } from '@/model/units';
import { type Board, type Supply, shareOut, wattsOf } from '@/services/circuits';
import { type Pipe, type PipeUse, type Plumbing, layPipes } from '@/services/pipes';
import { type Body, type Key, type View, text } from './paper';
import { type Pen, type Prim, transformPrims } from './prims';
import { SERVICES, serviceSymbol } from './services';
import { type Column, table } from './table';
import { textWidth } from './textwidth';

/* Drawings for the electrician and the plumber: where every point goes, what is wired to what, and which pipe runs where. */

export interface ServiceLook {
  units: UnitSystem;
  t: number;
  colour: boolean;
}

/** What the sheets borrow from the plans of the house. */
export interface PlanMaker {
  /** The house in the background, with nothing but walls, doors and what is fitted. */
  behind: (g: LevelGeom, mm: number, furniture: boolean) => Prim[];
  view: (g: LevelGeom, title: string, make: (mm: number) => Prim[]) => View;
}

export interface ServiceSheet {
  id: string;
  number: string;
  title: string;
  make: () => Body;
}

const pen = (layer: string, weight: number, color?: Pen['color'], dash?: number[]): Pen => ({ layer, weight, color, dash });
/** Finds room for a small text beside something, so that texts do not lie on each other. */
class Texts {
  private readonly boxes: Box2[] = [];
  readonly prims: Prim[] = [];

  constructor(private readonly mm: number) {}

  /** Keeps a round spot free. */
  block(c: Vec2, r: number): void {
    this.boxes.push({ minX: c.x - r, minY: c.y - r, maxX: c.x + r, maxY: c.y + r });
  }

  /** Writes a text into the first of these places that is free, or into the first of all. Places are middles of the text. */
  put(name: string, size: number, places: readonly Vec2[], o: { bold?: boolean; color?: Pen['color'] } = {}): void {
    const w = (textWidth(name, size, o.bold) / 2 + 0.5) * this.mm;
    const h = (size * 0.62 + 0.2) * this.mm;
    const box = (p: Vec2): Box2 => ({ minX: p.x - w, minY: p.y - h, maxX: p.x + w, maxY: p.y + h });
    const free = places.find((p) => { const b = box(p); return !this.boxes.some((q) => b.minX < q.maxX && b.maxX > q.minX && b.minY < q.maxY && b.maxY > q.minY); }) ?? places[0]!;
    this.boxes.push(box(free));
    this.prims.push({ k: 'text', at: free, text: name, size, bold: o.bold, align: 'center', base: 'middle', halo: true, pen: pen('mark', o.bold ? 0.18 : 0.13, o.color) });
  }

  /** Right, left, above and below a spot, close to it. */
  around(c: Vec2, r: number, name: string, size: number, bold = false): Vec2[] {
    const w = (textWidth(name, size, bold) / 2 + 0.5) * this.mm + r;
    const h = (size * 0.62 + 0.5) * this.mm + r;
    return [{ x: c.x + w, y: c.y + h * 0.7 }, { x: c.x + w, y: c.y - h * 0.7 }, { x: c.x - w, y: c.y + h * 0.7 }, { x: c.x - w, y: c.y - h * 0.7 }, { x: c.x, y: c.y + h }, { x: c.x, y: c.y - h }, ...[2, 3, 4.2, 5.4].flatMap((k) => [w, -w, 0].flatMap((x) => [h, -h].map((y) => ({ x: c.x + x, y: c.y + y * k }))))];
  }
}

const scaleAt = (mm: number): number => Math.max(0.7, Math.min(1.6, mm / 0.1));

/** Draws the house in the background quietly, so that what matters stands out. */
export const quiet = (prims: readonly Prim[]): Prim[] => prims.map((p): Prim => {
  if (p.k === 'image') return p;
  const thin = <T extends { pen?: Pen }>(q: T): T => (q.pen ? { ...q, pen: { ...q.pen, color: 'faint', weight: Math.min(0.18, q.pen.weight) } } : q);
  if (p.k === 'path') return { ...thin(p), fill: p.fill ? { ...p.fill, color: p.fill.color === 'poche' || p.fill.color === 'ink' ? 'faint' : p.fill.color, material: undefined, ...(p.fill.color === 'poche' ? { opacity: 0.55 } : {}) } : undefined };
  return thin(p);
});

const heightOf = (z: number, units: UnitSystem): string => formatLength(z, units);

/** Names of the rooms, near their middles but beside what is drawn there. */
function roomNames(g: LevelGeom, texts: Texts, mm: number, t: number): void {
  for (const r of g.rooms) {
    const name = r.room?.name;
    if (!name || r.room!.hidden) continue;
    const b = bounds(r.region.outer);
    const size = Math.min(1.7 * t, ((b.maxX - b.minX) / mm / Math.max(1, textWidth(name, 1))) * 0.9);
    if (size < 0.9 * t) continue;
    const step = 1.4 * mm * t;
    const places = [-2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -8, 8].flatMap((k) => [0, 2.5, -2.5, 5, -5].map((q) => ({ x: r.center.x + q * step, y: r.center.y + k * step })))
      .filter((p, i) => !i || [-0.45, 0.45].every((q) => pointInRegion({ x: p.x + q * textWidth(name, size) * mm, y: p.y }, r.region)));
    texts.put(name, size, places, { color: 'soft' });
  }
}

/** Wire from a switch to what it turns on, drawn as the usual bow so that it is not taken for a wall. */
function bow(a: Vec2, b: Vec2, p: Pen, side: 1 | -1): Prim {
  const l = dist(a, b);
  const c = mad(mid(a, b), perp(norm(sub(b, a))), side * Math.min(0.5, l * 0.14));
  const n = Math.max(6, Math.ceil(l * 6));
  const pts: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    pts.push(lerp2(lerp2(a, c, k), lerp2(c, b, k), k));
  }
  return { k: 'path', pts, pen: p };
}

function wiring(ctx: HouseContext, g: LevelGeom, supply: Supply, mm: number, look: ServiceLook): Prim[] {
  const { t, colour } = look;
  const all = ctx.byKind.service.filter((s) => s.levelId === g.level.id && !s.hidden && SERVICES[s.type].group !== 'water');
  // Lamps far out in the garden would make the drawing of the house small, so only the way to them is shown.
  const house = bounds(g.footprint.flatMap((q) => q.outer));
  const near = (p: Vec2, d: number): boolean => p.x > house.minX - d && p.x < house.maxX + d && p.y > house.minY - d && p.y < house.maxY + d;
  const here = all.filter((s) => near(s.position, 1.5) || g.rooms.some((r) => pointInRegion(s.position, r.region)));
  const byId = new Map(all.map((s) => [s.id, s]));
  const shown = new Set(here);
  const wire = pen('electrical', 0.2, colour ? '#c2571a' : 'soft', [1.6, 1]);
  const out: Prim[] = [];
  const texts = new Texts(mm);
  const drawn = new Set<string>();
  const r = 0.12 * scaleAt(mm);
  for (const s of here) texts.block(s.position, r * 0.9);
  roomNames(g, texts, mm, t);
  /** Circuit of a point, on the side away from the wall where there is room. */
  const tag = (s: ServicePoint, name: string): void => {
    const size = 1.15 * t;
    const away = { x: Math.sin(rad(s.rotation)), y: -Math.cos(rad(s.rotation)) };
    const side = perp(away);
    const w = (textWidth(name, size) / 2 + 0.4) * mm;
    const h = 1.1 * mm * t;
    const step = (d: Vec2): number => r * 0.95 + Math.abs(d.x) * w + Math.abs(d.y) * h;
    const at = (d: Vec2, k = 1): Vec2 => mad(s.position, d, step(d) * k);
    texts.put(name, size, [at(away), at(side), at({ x: -side.x, y: -side.y }), at(away, 1.7), at(norm({ x: away.x + side.x, y: away.y + side.y }), 1.3), at(norm({ x: away.x - side.x, y: away.y - side.y }), 1.3)], { color: 'soft' });
  };
  for (const s of here.filter((q) => q.type === 'switch')) {
    const list = (s.link ?? []).flatMap((id) => byId.get(id) ?? []);
    if (!list.length) continue;
    const key = list.map((q) => q.id).sort().join();
    const rest = list.filter((q) => shown.has(q));
    const far = list.length - rest.length;
    // Every lamp from the nearest that already has a wire. A second switch for the same lamps only needs the first of them.
    const stop = drawn.has(key) ? Math.max(0, rest.length - 1) : 0;
    const wired: Vec2[] = [s.position];
    for (let k = 0; rest.length > stop; k++) {
      let best = { d: Infinity, i: 0, from: s.position };
      rest.forEach((q, i) => { for (const w of k ? wired.slice(1) : wired) { const d = dist(w, q.position); if (d < best.d) best = { d, i, from: w }; } });
      const next = rest.splice(best.i, 1)[0]!;
      out.push(bow(best.from, next.position, wire, k % 2 ? -1 : 1));
      wired.push(next.position);
    }
    const at = wired[wired.length - 1]!;
    if (far && !drawn.has(key)) {
      const first = list.filter((q) => !shown.has(q)).sort((a, b) => dist(a.position, at) - dist(b.position, at))[0]!.position;
      const end = { x: Math.min(house.maxX + 1.2, Math.max(house.minX - 1.2, first.x)), y: Math.min(house.maxY + 1.2, Math.max(house.minY - 1.2, first.y)) };
      out.push(bow(at, end, wire, 1));
      const name = `${far} ${far === 1 ? 'lamp' : 'lamps'} in the garden`;
      texts.put(name, 1.4 * t, [end, { x: end.x, y: end.y - 2.5 * mm * t }, { x: end.x, y: end.y + 2.5 * mm * t }], { color: 'soft' });
    }
    drawn.add(key);
    const names = [...new Set(list.map((q) => supply.of.get(q.id)).filter((q) => q !== undefined))];
    if (names.length) tag(s, names.join(' '));
  }
  for (const s of here) {
    out.push(...transformPrims(serviceSymbol(s.type, scaleAt(mm)), s.position, rad(s.rotation)));
    const name = supply.of.get(s.id);
    if (name && ['socket', 'socket-power', 'ac-point', 'geyser-point', 'tv'].includes(s.type)) tag(s, name);
  }
  return [...out, ...texts.prims];
}

/** Symbols on a floor with how many there are and how high they sit. */
function symbolKey(list: readonly ServicePoint[], title: string, units: UnitSystem, order: readonly ServiceType[]): Key {
  return {
    title,
    lines: order.flatMap((type) => {
      const some = list.filter((s) => s.type === type);
      if (!some.length) return [];
      const heights = [...new Set(some.map((s) => s.z))].sort((a, b) => a - b);
      const high = ['light-point', 'fan-point', 'smoke', 'floor-trap'].includes(type) ? '' : `, ${heights.length > 2 ? `${heightOf(heights[0]!, units)} to ${heightOf(heights[heights.length - 1]!, units)}` : heights.map((z) => heightOf(z, units)).join(' and ')} high`;
      return [{ symbol: serviceSymbol(type, type === 'fan-point' ? 8 : 11), text: `${some.length} × ${SERVICES[type].label}${high}` }];
    }),
  };
}

const ELECTRIC: ServiceType[] = ['db', 'switch', 'light-point', 'fan-point', 'exhaust', 'socket', 'socket-power', 'ac-point', 'geyser-point', 'tv', 'data', 'bell', 'smoke', 'camera'];
const WATER: ServiceType[] = ['water', 'hot-water', 'drain', 'floor-trap', 'geyser-point', 'gas'];

const PIPES: Record<PipeUse, { name: string; pen: [weight: number, color: string, dash?: number[]] }> = {
  cold: { name: 'Cold water', pen: [0.35, '#1f6fb5'] }, hot: { name: 'Hot water', pen: [0.35, '#c0392b', [2.4, 1]] }, waste: { name: 'Waste water', pen: [0.4, '#3c7a4a', [4, 1, 0.8, 1]] },
  soil: { name: 'From toilets', pen: [0.6, '#7a5230', [6, 1.2]] }, rain: { name: 'Rainwater', pen: [0.35, '#5a7f96', [0.8, 0.9]] }, sewer: { name: 'Under the ground', pen: [0.6, '#7a5230', [6, 1.2, 1, 1.2]] },
};
const pipePen = (use: PipeUse, colour: boolean): Pen => { const [w, c, d] = PIPES[use].pen; return pen('service', w, colour ? c : use === 'hot' ? 'accent' : 'ink', d); };

/** Size of a pipe beside its longest straight piece. */
function pipeLabel(p: Pipe, mm: number, t: number): Prim[] {
  let best: [Vec2, Vec2] | null = null;
  for (let i = 0; i + 1 < p.path.length; i++) if (!best || dist(p.path[i]!, p.path[i + 1]!) > dist(best[0], best[1])) best = [p.path[i]!, p.path[i + 1]!];
  const name = String(p.size);
  if (!best || dist(best[0], best[1]) / mm < textWidth(name, 1.15 * t) + 4) return [];
  let a = angleOf(sub(best[1], best[0]));
  if (a > Math.PI / 2 + 0.01) a -= Math.PI;
  if (a < -Math.PI / 2 + 0.01) a += Math.PI;
  return [{ k: 'text', at: mid(best[0], best[1]), text: name, size: 1.15 * t, angle: a, align: 'center', base: 'middle', halo: true, pen: pen('mark', 0.13, 'soft') }];
}

function pipework(ctx: HouseContext, g: LevelGeom, index: number, pipes: Plumbing, mm: number, look: ServiceLook): Prim[] {
  const { t, colour } = look;
  const out: Prim[] = [];
  const labels: Prim[] = [];
  /** Pipes side by side of the same size say so once. */
  const label = (p: Pipe): void => {
    for (const q of pipeLabel(p, mm, t)) if (q.k === 'text' && !labels.some((o) => o.k === 'text' && o.text === q.text && dist(o.at, q.at) < 7 * mm * t)) labels.push(q);
  };
  for (const p of pipes.floors[index]!) {
    out.push({ k: 'path', pts: p.path, pen: pipePen(p.use, colour) });
    if (p.use !== 'cold' && p.use !== 'hot') label(p);
  }
  const texts = new Texts(mm);
  for (const s of ctx.byKind.service) if (s.levelId === g.level.id && !s.hidden && WATER.includes(s.type)) texts.block(s.position, 0.1);
  // Names keep off the pipes too.
  for (const p of pipes.floors[index]!) for (let i = 0; i + 1 < p.path.length; i++) {
    const n = Math.ceil(dist(p.path[i]!, p.path[i + 1]!) / 0.15);
    for (let k = 0; k <= n; k++) texts.block(lerp2(p.path[i]!, p.path[i + 1]!, k / Math.max(1, n)), 0.02);
  }
  roomNames(g, texts, mm, t);
  const marks: (() => void)[] = [];
  const round = (at: Vec2, name: string, size: number, d: number, use: PipeUse, solid: boolean): void => {
    const p = { ...pipePen(use, colour), dash: undefined, weight: 0.35 };
    out.push({ k: 'arc', c: at, r: d, from: 0, to: Math.PI * 2, pen: p, fill: { color: 'paper' } });
    if (solid) out.push({ k: 'arc', c: at, r: d * 0.45, from: 0, to: Math.PI * 2, pen: p });
    texts.block(at, d);
    marks.push(() => texts.put(`${name}, ${size}`, 1.3 * t, texts.around(at, d, `${name}, ${size}`, 1.3 * t, true), { bold: true }));
  };
  for (const s of pipes.stacks) if (index <= s.to && index >= (s.ends ?? 0)) round(s.at, s.name, s.size, Math.max(0.055, 0.8 * mm), s.use, s.use !== 'rain');
  for (const s of pipes.risers) round(s.at, s.name, s.size, Math.max(0.03, 0.55 * mm), 'cold', false);
  for (const s of ctx.byKind.service) if (s.levelId === g.level.id && !s.hidden && WATER.includes(s.type)) out.push(...transformPrims(serviceSymbol(s.type, scaleAt(mm) * 0.85), s.position, rad(s.rotation)));
  for (const m of marks) m();
  return [...out, ...labels, ...texts.prims];
}

const pipeKey = (used: ReadonlySet<PipeUse>, colour: boolean): Key => ({
  title: 'Pipes',
  lines: (Object.keys(PIPES) as PipeUse[]).filter((u) => used.has(u)).map((u) => ({ symbol: [{ k: 'line' as const, a: { x: -4, y: 0 }, b: { x: 4, y: 0 }, pen: pipePen(u, colour) }], text: PIPES[u].name })),
});

/** Pipes under the ground from the house to the road. */
function outsideView(ctx: HouseContext, pipes: Plumbing, behind: PlanMaker['behind'], look: ServiceLook): View {
  const { t, colour, units } = look;
  const { site } = ctx.project;
  const g = ctx.geoms[0]!;
  const b = bounds(site.boundary);
  const out = roadDirection(site.roadSide);
  const road = 3.2;
  const box: Box2 = { minX: b.minX + Math.min(0, out.x * road), minY: b.minY + Math.min(0, out.y * road), maxX: b.maxX + Math.max(0, out.x * road), maxY: b.maxY + Math.max(0, out.y * road) };
  const pad = 9 * t;
  return {
    title: 'Drains outside',
    guess: (mm) => [(box.maxX - box.minX) / mm + pad * 2, (box.maxY - box.minY) / mm + pad * 2],
    draw: (mm) => {
      const prims: Prim[] = quiet(behind(g, mm, false));
      prims.push({ k: 'path', closed: true, pts: site.boundary, pen: pen('site', 0.45, 'ink', [8, 1.5, 1.5, 1.5]) });
      const labels: Prim[] = [];
      for (const p of pipes.sewer) {
        prims.push({ k: 'path', pts: p.path, pen: pipePen('sewer', colour) });
        labels.push(...pipeLabel(p, mm, t));
      }
      const texts = new Texts(mm);
      const h = Math.max(0.3, 1.3 * mm);
      const pipesUp = pipes.stacks.filter((s) => s.use !== 'rain');
      for (const s of pipesUp) {
        prims.push({ k: 'arc', c: s.at, r: Math.max(0.06, 0.8 * mm), from: 0, to: Math.PI * 2, pen: pen('service', 0.35), fill: { color: 'paper' } });
        texts.block(s.at, 0.8 * mm);
      }
      for (const c of pipes.chambers) {
        prims.push({ k: 'path', closed: true, pts: [{ x: c.at.x - h, y: c.at.y - h }, { x: c.at.x + h, y: c.at.y - h }, { x: c.at.x + h, y: c.at.y + h }, { x: c.at.x - h, y: c.at.y + h }], pen: pen('service', 0.35), fill: { color: 'paper' } });
        prims.push({ k: 'arc', c: c.at, r: h * 0.6, from: 0, to: Math.PI * 2, pen: pen('service', 0.2) });
        texts.block(c.at, h);
      }
      for (const c of pipes.chambers) { const name = `${c.name}, ${heightOf(c.depth, units)} deep`; texts.put(name, 1.4 * t, texts.around(c.at, h, name, 1.4 * t)); }
      for (const s of pipesUp) texts.put(s.name, 1.4 * t, texts.around(s.at, 0.8 * mm, s.name, 1.4 * t, true), { bold: true });
      labels.push(...texts.prims);
      const edge = Math.max(...site.boundary.map((p) => dot(p, out)));
      const end = pipes.sewer[pipes.sewer.length - 1]?.path.at(-1);
      if (end) labels.push({ k: 'text', at: mad(mad(end, out, edge - dot(end, out) + 2.4), perp(out), 0), text: 'To the sewer in the road, or a septic tank', size: 1.6 * t, align: 'center', base: 'middle', halo: true, pen: pen('text', 0.18) });
      return { prims: [...prims, ...labels], box: { minX: box.minX - pad * mm, minY: box.minY - pad * mm, maxX: box.maxX + pad * mm, maxY: box.maxY + pad * mm } };
    },
  };
}

// ---------- tables and the one-line diagram ----------

const kw = (w: number): string => `${(w / 1000).toFixed(w < 9950 ? 1 : 0)} kW`;

const BOARD_COLUMNS: Column[] = [{ title: 'Circuit' }, { title: 'Feeds', grow: 1 }, { title: 'Points', align: 'right' }, { title: 'Load', align: 'right' }, { title: 'Breaker', align: 'right' }, { title: 'Copper wire', align: 'right' }];

const circuitRows = (b: Board): string[][] => [
  [`#${b.name}, ${kw(b.watts)}`],
  ...b.circuits.map((c) => [c.name, c.feeds, String(c.count), `${Math.round(c.watts)} W`, `${c.breaker} A`, `${c.wire} mm²`]),
];

function supplyKey(s: Supply): Key[] {
  return [
    { title: 'Supply', lines: [
      { text: `All together: ${kw(s.connected)}` }, { text: `At the same time: about ${kw(s.demand)}` },
      { text: s.phases === 3 ? 'Three phases, 415 V' : 'One phase, 230 V' }, { text: `Main switch: ${s.main} A` }, { text: 'Leakage switch: 30 mA' },
    ] },
    { title: 'For the electrician', lines: [
      { text: 'Lamps, fans and 6 A sockets: at most ten points and 800 W on one circuit. Six small lamps on one switch count as one point.' }, { text: 'At most two 16 A sockets on one circuit.' },
      { text: 'Water heaters, air conditioners and big machines have a circuit of their own.' }, { text: 'Switches and sockets stay 60 cm away from showers and tubs.' },
      { text: 'Earth wire to every point. Two earth pits, and a surge protector on the main board.' }, { text: 'Leave a fifth of the board free for later.' },
    ] },
  ];
}

/** The way of the current from the meter to every circuit, one line for each. */
function oneLine(s: Supply, area: Box2, t: number): Prim[] {
  const out: Prim[] = [];
  const strong = pen('electrical', 0.5);
  const thin = pen('electrical', 0.25);
  const size = 1.5 * t;
  const box = (x: number, y: number, w: number, h: number, lines: string[]): void => {
    out.push({ k: 'path', closed: true, pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], pen: thin, fill: { color: 'paper' } });
    lines.forEach((l, i) => out.push(text(x + w / 2, y + h / 2 + ((lines.length - 1) / 2 - i) * size * 1.7, l, size, { align: 'center', base: 'middle', bold: !i })));
  };
  const line = (a: Vec2, b: Vec2, p = thin): void => { out.push({ k: 'line', a, b, pen: p }); };
  const n = s.boards.reduce((a, b) => a + b.circuits.length + 1.6, 0);
  const high = area.maxY - area.minY - 8 * t;
  const step = Math.min(6.2 * t, high / n);
  const k = Math.min(1, step / (3.4 * t));
  const x0 = area.minX + 4;
  const top = area.maxY - 6 * t;
  const middle = top - (n * step) / 2;
  const [w, h] = [25 * t, 11 * t];
  box(x0, middle - h / 2, w, h, ['Meter', s.phases === 3 ? '3 phases, 415 V' : '1 phase, 230 V']);
  box(x0 + w + 9 * t, middle - h / 2, w, h, ['Main switch', `${s.main} A`]);
  box(x0 + (w + 9 * t) * 2, middle - h / 2, w, h, ['Leakage switch', `${Math.max(40, s.main)} A, 30 mA`]);
  for (const i of [0, 1]) line({ x: x0 + w + (w + 9 * t) * i, y: middle }, { x: x0 + (w + 9 * t) * (i + 1), y: middle }, strong);
  const xb = x0 + (w + 9 * t) * 2 + w + 9 * t;
  line({ x: xb - 9 * t, y: middle }, { x: xb, y: middle }, strong);
  let y = top;
  const heads: number[] = [];
  const xs = xb + 32 * t;
  for (const b of s.boards) {
    const first = y - step * 1.2;
    const last = first - (b.circuits.length - 1) * step;
    const c = (first + last) / 2;
    heads.push(c);
    box(xb + 5 * t, c - 4.6 * t, 20 * t, 9.2 * t, [b.name.replace(/ board$/, ''), kw(b.watts)]);
    line({ x: xb, y: c }, { x: xb + 5 * t, y: c }, strong);
    line({ x: xb + 25 * t, y: c }, { x: xs, y: c }, strong);
    line({ x: xs, y: first + step * 0.35 }, { x: xs, y: last - step * 0.35 }, pen('electrical', 0.9));
    b.circuits.forEach((q, i) => {
      const at = first - i * step;
      line({ x: xs, y: at }, { x: xs + 6 * t, y: at });
      // A breaker: the line lifts off and comes down again.
      line({ x: xs + 6 * t, y: at }, { x: xs + 9.6 * t, y: at + 1.5 * t * k });
      out.push({ k: 'arc', c: { x: xs + 6 * t, y: at }, r: 0.35 * t, from: 0, to: Math.PI * 2, pen: thin, fill: { color: 'ink' } });
      line({ x: xs + 10 * t, y: at }, { x: xs + 38 * t, y: at });
      const small = Math.min(1.5 * t, step * 0.42);
      out.push(text(xs + 11 * t, at + 0.5, `${q.breaker} A`, small), text(xs + 21 * t, at + 0.5, `3 × ${q.wire} mm²`, small));
      out.push(text(xs + 39.5 * t, at, q.name, small * 1.1, { bold: true, base: 'middle' }), text(xs + 48 * t, at, q.feeds.replace('Lights, fans and sockets: ', ''), small, { base: 'middle' }));
    });
    y = last - step * 1.4;
  }
  line({ x: xb, y: Math.max(middle, heads[0]!) }, { x: xb, y: Math.min(middle, heads[heads.length - 1]!) }, strong);
  return out;
}

/** Tables that run on over as many sheets as they need. */
function pages(columns: Column[], rows: string[][], area: Box2, t: number, wide = 1): ((a: Box2) => Prim[])[] {
  const size = 1.7 * t;
  const row = size * 2.6;
  const per = Math.max(8, Math.floor((area.maxY - area.minY - 10) / row) - 1);
  const parts: string[][][] = [];
  let part: string[][] = [];
  rows.forEach((r, i) => {
    // A heading does not stay behind alone at the foot of a sheet.
    if (part.length >= per || (r[0]?.startsWith('#') && part.length >= per - 2 && i < rows.length - 1)) {
      parts.push(part);
      part = [];
    }
    part.push(r);
  });
  if (part.length) parts.push(part);
  return parts.map((p) => (a) => table({ x: a.minX + 3, y: a.maxY - 5 }, (a.maxX - a.minX - 6) * wide, columns, p, { size, row }).prims);
}

const NOTES = ['Preliminary. A licensed electrician has to check the wiring and its earthing before work starts.'];
const WATER_NOTES = ['Preliminary. A licensed plumber has to check sizes and falls before work starts.', 'Pipe sizes are outer sizes in millimetres.'];

/** Sheets for wiring and water, once a house has such points. */
export function serviceSheets(ctx: HouseContext, area: Box2, look: ServiceLook, plans: PlanMaker): ServiceSheet[] {
  const all = ctx.byKind.service.filter((s) => !s.hidden);
  const out: ServiceSheet[] = [];
  const { t, units, colour } = look;
  const add = (id: string, number: string, title: string, make: () => Body): void => { out.push({ id: `v-${id}`, number, title, make }); };

  const electric = all.filter((s) => SERVICES[s.type].group !== 'water');
  if (electric.length) {
    let found: Supply | null = null;
    const supply = (): Supply => (found ??= shareOut(ctx));
    ctx.geoms.forEach((g, i) => {
      const here = electric.filter((s) => s.levelId === g.level.id);
      if (!here.length) return;
      add(`wire-${g.level.id}`, `E-1${i + 1}`, `${g.level.name} wiring`, () => ({
        north: true, notes: NOTES,
        views: [plans.view(g, `${g.level.name} wiring`, (mm) => [...quiet(plans.behind(g, mm, true)), ...wiring(ctx, g, supply(), mm, look)])],
        keys: () => [symbolKey(here, 'Points', units, ELECTRIC), { title: 'How to read it', lines: [{ text: 'Dashed bows lead from a switch to what it turns on.' }, { tag: 'L1', text: 'Circuit, see the table' }] }],
      }));
    });
    const s = supply();
    const sheets = pages(BOARD_COLUMNS, s.boards.flatMap(circuitRows), area, t);
    sheets.forEach((draw, i) => add(`circuits-${i + 1}`, `E-2${i + 1}`, sheets.length > 1 ? `Circuits ${i + 1}` : 'Circuits', () => ({ notes: NOTES, keys: () => supplyKey(s), free: (a) => ({ parts: [{ prims: draw(a), mm: 1, at: { x: 0, y: 0 } }] }) })));
    if (s.boards.length) add('diagram', 'E-31', 'Boards and breakers', () => ({ notes: NOTES, keys: () => supplyKey(s).slice(0, 1), free: (a) => ({ parts: [{ prims: oneLine(s, a, t), mm: 1, at: { x: 0, y: 0 } }] }) }));
  }

  const water = all.filter((s) => WATER.includes(s.type));
  if (water.some((s) => s.type !== 'geyser-point')) {
    let found: Plumbing | null = null;
    const pipes = (): Plumbing => (found ??= layPipes(ctx));
    ctx.geoms.forEach((g, i) => {
      const here = water.filter((s) => s.levelId === g.level.id);
      if (!here.length) return;
      add(`pipes-${g.level.id}`, `P-1${i + 1}`, `${g.level.name} water and drains`, () => ({
        north: true, notes: WATER_NOTES,
        views: [plans.view(g, `${g.level.name} water and drains`, (mm) => [...quiet(plans.behind(g, mm, false)), ...pipework(ctx, g, i, pipes(), mm, look)])],
        keys: () => [pipeKey(new Set(pipes().floors[i]!.map((p) => p.use)), colour), symbolKey(here, 'Points', units, WATER), {
          title: 'Up and down', lines: [{ tag: 'S', text: 'From toilets, open above the roof' }, { tag: 'W', text: 'Waste water, open above the roof' }, ...(pipes().stacks.some((q) => q.use === 'rain' && i <= q.to && i >= (q.ends ?? 0)) ? [{ tag: 'R', text: 'Rain from roofs and terraces, into the garden' }] : []), { tag: 'C', text: pipes().risers.some((r) => r.hot) ? 'Cold and hot water from the roof' : 'Water from the tank on the roof' }],
        }],
      }));
    });
    if (pipes().sewer.length) add('drains', 'P-21', 'Drains outside', () => ({ north: true, notes: WATER_NOTES, views: [outsideView(ctx, pipes(), plans.behind, look)], keys: () => [{ title: 'Falls', lines: [{ text: 'All pipes fall 1 in 60 towards the road.' }, { tag: 'IC', text: 'Inspection chamber, 60 × 60 cm' }, { text: 'Rain goes into a pit in the garden, not into the sewer.' }] }] }));
    add('taps', 'P-31', 'Pipes and taps', () => ({ notes: WATER_NOTES, free: (a) => ({ parts: [{ prims: waterTables(ctx, water, pipes(), a, look), mm: 1, at: { x: 0, y: 0 } }] }) }));
  }
  return out;
}

function waterTables(ctx: HouseContext, points: readonly ServicePoint[], pipes: Plumbing, a: Box2, look: ServiceLook): Prim[] {
  const { t, units } = look;
  const o = { size: 1.7 * t };
  const half = (a.maxX - a.minX - 14) / 2;
  const top = a.maxY - 5;
  const out: Prim[] = [];
  const lengths = [...pipes.lengths].map(([k, m]) => { const [use, size] = k.split(' ') as [PipeUse, string]; return { use, size: Number(size), m }; }).sort((x, y) => Object.keys(PIPES).indexOf(x.use) - Object.keys(PIPES).indexOf(y.use) || x.size - y.size);
  const first = table({ x: a.minX + 3, y: top }, half, [{ title: 'Pipe', grow: 1 }, { title: 'Size', align: 'right' }, { title: 'Length', align: 'right' }], lengths.map((l) => [PIPES[l.use].name, `${l.size} mm`, formatLength(Math.ceil(l.m), units)]), o);
  out.push(...first.prims);
  const kinds = new Map<string, { of: Set<string>; cold: string; hot: string; waste: string }>();
  for (const s of points) {
    const e = s.serves ? ctx.project.entities[s.serves] : undefined;
    const name = e?.kind === 'item' ? (itemDef(e.type)?.name ?? 'Fitting') : s.name ?? (s.type === 'floor-trap' ? 'Floor trap' : s.type === 'geyser-point' ? 'Water heater' : SERVICES[s.type].label);
    const row = kinds.get(name) ?? { of: new Set<string>(), cold: '', hot: '', waste: '' };
    if (s.type === 'water') row.cold = heightOf(s.z, units);
    else if (s.type === 'hot-water') row.hot = heightOf(s.z, units);
    else if (s.type === 'drain') row.waste = heightOf(s.z, units);
    row.of.add(e?.id ?? s.id);
    kinds.set(name, row);
  }
  const second = table({ x: a.minX + 11 + half, y: top }, half, [{ title: 'Fitting', grow: 1 }, { title: 'Number', align: 'right' }, { title: 'Cold at', align: 'right' }, { title: 'Hot at', align: 'right' }, { title: 'Waste at', align: 'right' }], [...kinds].map(([name, k]) => [name, String(k.of.size), k.cold, k.hot, k.waste]), o);
  out.push(...second.prims);
  if (pipes.chambers.length) out.push(...table({ x: a.minX + 3, y: top - first.height - 8 }, half, [{ title: 'Chamber', grow: 1 }, { title: 'Depth of the pipe', align: 'right' }], pipes.chambers.map((c) => [c.name, heightOf(c.depth, units)]), o).prims);
  return out;
}

export { wattsOf };
