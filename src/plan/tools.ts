import { stairLayout } from '@/build/stairs';
import { itemDef, itemSymbol } from '@/catalog/items';
import { material } from '@/catalog/materials';
import { openingStyle, openingSymbol } from '@/catalog/openings';
import { transformPrims } from '@/drawings/prims';
import { SERVICES, serviceSymbol } from '@/drawings/services';
import { levelGeom } from '@/geometry/level';
import { bounds, ccw, orientedRect, pointInRegion, pointInRing, ringArea } from '@/geometry/polygon';
import { angleOf, cross, deg, dist, dot, fromAngle, mad, mid, norm, norm360, perp, rad, rotate, round, sub } from '@/geometry/vec';
import { WALL_DEFAULTS } from '@/model/draft';
import { newBeam, newColumn, newDimension, newItem, newOpening, newRailing, newRoof, newSection, newService, newSlab, newStair, newText } from '@/model/create';
import { get, isJoined, outline, splitWall, translate, wallsOf } from '@/model/edit';
import type { Id, Item, Project, ServicePoint, Vec2 } from '@/model/types';
import { formatArea, formatLength, parseLength } from '@/model/units';
import { heightFor, spotAt } from '@/services/walls';
import { type PaintTarget, addWall, applyMaterial, riders, roomAtPoint, surfaceAt } from '@/store/actions';
import { type Tool, begin, drag, edit, end, getState, openDialog, setState, setTool, toast } from '@/store/store';
import type { PlanEditor } from './editor';
import { type Feedback, type Handle, type Pt, corners, handlesFor } from './handles';
import { hitTest, inBox, withGroups } from './hit';
import type { Overlay } from './overlay';
import { type PointSnap, clings, gaps, snapItem, snapOpening, snapPoint, wallAt } from './snap';

export interface PlanTool {
  cursor: string;
  hint: string;
  move?(e: Pt): void;
  down?(e: Pt): void;
  /** Pointer moves while the button is held. */
  pull?(e: Pt): void;
  up?(e: Pt, moved: boolean): void;
  double?(e: Pt): void;
  key?(e: KeyboardEvent): boolean;
  /** Goes one step back. False when there was nothing to go back from. */
  cancel?(): boolean;
  draw?(o: Overlay): void;
  /** Cursor over the current spot. */
  over?(e: Pt): string;
}

const project = (): Project => getState().project;
const level = (): Id => getState().levelId;
const len = (m: number): string => formatLength(m, project().settings.units);

const DIGIT = /^[\d.'"+\-*/ x×½a-zA-Z]$/;

/** Text typed while drawing, such as `3.6` or `4 x 3`. */
class Typed {
  text = '';
  key(e: KeyboardEvent, extra = ''): boolean {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Backspace' && this.text) this.text = this.text.slice(0, -1);
    else if (/^[\d.]$/.test(e.key) || (this.text && e.key.length === 1 && DIGIT.test(e.key)) || (extra && extra.includes(e.key))) this.text += e.key;
    else return false;
    return true;
  }
  clear(): void {
    this.text = '';
  }
  length(): number | null {
    return this.text ? parseLength(this.text, project().settings.units) : null;
  }
  pair(): [number | null, number | null] {
    const [a, b] = this.text.toLowerCase().split(/[x×*]/);
    const u = project().settings.units;
    return [a ? parseLength(a, u) : null, b ? parseLength(b, u) : null];
  }
}

abstract class Base implements PlanTool {
  cursor = 'crosshair';
  hint = '';
  constructor(protected readonly ed: PlanEditor) {}
  protected snap(e: Pt, o: { from?: Vec2 | null; extra?: readonly Vec2[]; grid?: number } = {}): PointSnap {
    return snapPoint(project(), level(), e.p, { tol: this.ed.tol, grid: o.grid ?? this.ed.grid, from: o.from, extra: o.extra, strict: e.shift && Boolean(o.from), off: e.alt || !this.ed.snapping });
  }
  protected mark(o: Overlay, s: PointSnap): void {
    o.guides(s.guides);
    const c = s.kind === 'end' || s.kind === 'cross' ? o.c.pick : o.c.ghost;
    if (s.kind === 'mid') o.square(s.p, 8, Math.PI / 4, o.c.paper, c);
    else o.dot(s.p, s.kind === 'end' || s.kind === 'cross' ? 5 : 3.5, o.c.paper, c);
  }
}

// ---------- lines ----------

/** Draws a run of connected points: walls, fences, slabs and beams. */
abstract class RunTool extends Base {
  protected pts: Vec2[] = [];
  protected at: PointSnap | null = null;
  protected typed = new Typed();
  protected last: Pt | null = null;
  /** Points needed before the run ends by itself. */
  protected limit = Infinity;
  protected closable = true;
  private ending = false;

  protected abstract segment(a: Vec2, b: Vec2): void;
  protected abstract finish(closed: boolean): void;
  protected abstract ghost(o: Overlay, a: Vec2, b: Vec2): void;

  move(e: Pt): void {
    this.last = e;
    const from = this.pts.at(-1) ?? null;
    const s = this.snap(e, { from, extra: this.pts });
    const l = from ? this.typed.length() : null;
    if (from && l) s.p = mad(from, norm(sub(s.p, from)), l);
    this.at = s;
  }

  down(e: Pt): void {
    this.move(e);
    const p = this.at!.p;
    const from = this.pts.at(-1);
    if (from && dist(from, p) < 0.03) return;
    const first = this.pts[0];
    const closes = this.closable && this.pts.length > 2 && first !== undefined && dist(first, p) < 0.03;
    if (from) this.segment(from, p);
    this.typed.clear();
    if (closes) return this.end(true);
    this.pts.push(p);
    if (this.pts.length >= this.limit) this.end(false);
  }

  /** Hands the points over once. Finishing often switches to another tool, which cancels this one on the way. */
  private end(closed: boolean): void {
    if (this.ending) return;
    this.ending = true;
    this.finish(closed);
    this.ending = false;
    this.reset();
  }

  double(): void {
    this.commit();
  }

  protected commit(): void {
    if (this.pts.length > 1) this.end(false);
    else this.reset();
  }

  protected reset(): void {
    this.pts = [];
    this.typed.clear();
    if (this.last) this.move(this.last);
  }

  key(e: KeyboardEvent): boolean {
    if (!this.pts.length) return false;
    if (e.key === 'Enter') {
      if (this.typed.text && this.last) this.down(this.last);
      else this.commit();
      return true;
    }
    if (e.key === 'Backspace' && !this.typed.text) {
      this.back();
      return true;
    }
    const used = this.typed.key(e);
    if (used && this.last) this.move(this.last);
    return used;
  }

  protected back(): void {
    this.pts.pop();
    if (this.last) this.move(this.last);
  }

  cancel(): boolean {
    if (!this.pts.length || this.ending) return false;
    this.commit();
    return true;
  }

  draw(o: Overlay): void {
    if (!this.at) return;
    const from = this.pts.at(-1);
    for (let i = 1; i < this.pts.length; i++) this.ghost(o, this.pts[i - 1]!, this.pts[i]!);
    if (from) {
      const to = this.at.p;
      this.ghost(o, from, to);
      const l = dist(from, to);
      if (l > 0.02) {
        o.measure(from, to, this.typed.text ? `${this.typed.text}|` : len(l), { off: -22 });
        const prev = this.pts.at(-2);
        const a = prev ? Math.abs(deg(Math.atan2(cross(sub(prev, from), sub(to, from)), dot(sub(prev, from), sub(to, from))))) : norm360(deg(angleOf(sub(to, from))));
        if (Math.abs(a - Math.round(a / 90) * 90) > 0.2) o.tag(to, `${a.toFixed(a % 1 > 0.05 && a % 1 < 0.95 ? 1 : 0)}°`, { dx: 34, dy: -16 });
      }
      if (this.pts.length > 2 && this.closable) o.dot(this.pts[0]!, 5, o.c.paper, o.c.pick);
    }
    this.mark(o, this.at);
  }
}

class WallTool extends RunTool {
  override hint = 'Click to start a wall, click again for each corner. Type a length and press Enter. Esc finishes.';
  constructor(ed: PlanEditor, private readonly role: Extract<Tool, { id: 'wall' }>['role']) {
    super(ed);
  }
  protected segment(a: Vec2, b: Vec2): void {
    edit('Draw wall', (p) => void addWall(p, level(), a, b, this.role));
  }
  protected override back(): void {
    // The last piece of wall was already built.
    if (this.pts.length > 1) this.ed.undo();
    super.back();
  }
  protected finish(): void {}
  protected ghost(o: Overlay, a: Vec2, b: Vec2): void {
    const n = perp(norm(sub(b, a)));
    const h = WALL_DEFAULTS[this.role].thickness / 2;
    o.shape([mad(a, n, h), mad(b, n, h), mad(b, n, -h), mad(a, n, -h)], { stroke: o.c.ghost, width: 1.2, fill: o.c.ghost, alpha: 0.22 });
  }
}

class RailingTool extends RunTool {
  override hint = 'Click along the line, then press Enter or double-click to finish.';
  constructor(ed: PlanEditor, private readonly use: Extract<Tool, { id: 'railing' }>['use']) {
    super(ed);
  }
  protected segment(): void {}
  protected finish(closed: boolean): void {
    const e = newRailing(level(), this.pts, this.use, closed ? { closed: true } : {});
    edit('Add railing', (p) => { p.entities[e.id] = e; }, { select: [e.id] });
    setTool({ id: 'select' });
    setState({ selection: [e.id] });
  }
  protected ghost(o: Overlay, a: Vec2, b: Vec2): void {
    o.line(a, b, o.c.ghost, 3);
  }
}

class BeamTool extends RunTool {
  override hint = 'Click both ends of the beam.';
  protected override limit = 2;
  protected segment(): void {}
  protected finish(): void {
    const e = newBeam(level(), this.pts[0]!, this.pts[1]!);
    edit('Add beam', (p) => { p.entities[e.id] = e; });
  }
  protected ghost(o: Overlay, a: Vec2, b: Vec2): void {
    const n = perp(norm(sub(b, a)));
    o.shape([mad(a, n, 0.115), mad(b, n, 0.115), mad(b, n, -0.115), mad(a, n, -0.115)], { stroke: o.c.ghost, dash: [6, 3], width: 1.2 });
  }
}

class SectionTool extends RunTool {
  override hint = 'Click both ends of the cut. The section looks towards the arrows.';
  protected override limit = 2;
  protected segment(): void {}
  protected finish(): void {
    const used = new Set(Object.values(project().entities).filter((e) => e.kind === 'section').map((e) => e.label));
    const label = 'ABCDEFGHJKLMNPQRSTUVWXYZ'.split('').find((l) => !used.has(l)) ?? 'A';
    const e = newSection(level(), this.pts[0]!, this.pts[1]!, label);
    edit('Add section', (p) => { p.entities[e.id] = e; });
    setTool({ id: 'select' });
    setState({ selection: [e.id] });
  }
  protected ghost(o: Overlay, a: Vec2, b: Vec2): void {
    o.line(a, b, o.c.ghost, 2, [10, 3, 2, 3]);
  }
}

class MeasureTool extends RunTool {
  override hint = 'Click from point to point to measure. Close the shape to get its area. Esc clears.';
  private done: { pts: Vec2[]; closed: boolean } | null = null;
  protected override snap(e: Pt, o: { from?: Vec2 | null; extra?: readonly Vec2[] } = {}): PointSnap {
    return super.snap(e, { ...o, grid: 0, extra: [...(o.extra ?? []), ...corners(project(), level())] });
  }
  override down(e: Pt): void {
    this.done = null;
    super.down(e);
  }
  protected segment(): void {}
  protected finish(closed: boolean): void {
    this.done = { pts: [...this.pts], closed };
  }
  override cancel(): boolean {
    if (super.cancel()) return true;
    const had = this.done !== null;
    this.done = null;
    return had;
  }
  protected ghost(o: Overlay, a: Vec2, b: Vec2): void {
    o.line(a, b, o.c.ghost, 1.5);
  }
  override draw(o: Overlay): void {
    const d = this.done;
    if (d) {
      o.shape(d.pts, { stroke: o.c.ghost, width: 1.5, open: !d.closed, ...(d.closed ? { fill: o.c.ghost, alpha: 0.12 } : {}) });
      const n = d.closed ? d.pts.length : d.pts.length - 1;
      let sum = 0;
      for (let i = 0; i < n; i++) {
        const b = d.pts[(i + 1) % d.pts.length]!;
        sum += dist(d.pts[i]!, b);
        o.measure(d.pts[i]!, b, len(dist(d.pts[i]!, b)), { off: -16 });
      }
      const c = bounds(d.pts);
      if (d.closed) o.tag({ x: (c.minX + c.maxX) / 2, y: (c.minY + c.maxY) / 2 }, `${formatArea(ringArea(d.pts), project().settings.units, 2)}, ${len(sum)} round`);
      else if (n > 1) o.tag(d.pts.at(-1)!, `Total ${len(sum)}`, { dy: 24 });
    }
    super.draw(o);
  }
}

class CalibrateTool extends RunTool {
  override hint = 'Click two points on the picture whose real distance you know.';
  protected override limit = 2;
  constructor(ed: PlanEditor, private readonly underlay: Id) {
    super(ed);
  }
  protected override snap(e: Pt): PointSnap {
    return { p: e.p, kind: 'free', guides: [] };
  }
  protected segment(): void {}
  protected finish(): void {
    openDialog('calibrate', { underlay: this.underlay, a: this.pts[0], b: this.pts[1] });
    setTool({ id: 'select' });
  }
  protected ghost(o: Overlay, a: Vec2, b: Vec2): void {
    o.line(a, b, o.c.pick, 2);
  }
}

// ---------- areas ----------

/** Rectangle by dragging, or any shape by clicking its corners. */
abstract class AreaTool extends RunTool {
  protected start: Vec2 | null = null;
  protected box: Vec2 | null = null;

  protected abstract make(ring: Vec2[]): void;
  protected segment(): void {}
  protected finish(closed: boolean): void {
    void closed;
    if (this.pts.length > 2) this.make(ccw(this.pts));
  }
  protected ghost(o: Overlay, a: Vec2, b: Vec2): void {
    o.line(a, b, o.c.ghost, 1.5);
  }

  override down(e: Pt): void {
    this.move(e);
    if (!this.pts.length) this.start = this.at!.p;
    super.down(e);
  }

  pull(e: Pt): void {
    if (!this.start || this.pts.length > 1) return;
    this.last = e;
    const s = this.snap(e);
    const [w, d] = this.typed.pair();
    if (w) s.p.x = this.start.x + Math.sign(s.p.x - this.start.x || 1) * w;
    if (d) s.p.y = this.start.y + Math.sign(s.p.y - this.start.y || 1) * d;
    this.at = s;
    this.box = s.p;
  }

  up(_e: Pt, moved: boolean): void {
    const { start, box } = this;
    this.start = null;
    this.box = null;
    if (!moved || !start || !box || Math.abs(box.x - start.x) < 0.2 || Math.abs(box.y - start.y) < 0.2) return;
    this.reset();
    this.make(ccw([start, { x: box.x, y: start.y }, box, { x: start.x, y: box.y }]));
  }

  override key(e: KeyboardEvent): boolean {
    if (this.box && this.last) {
      if (!this.typed.key(e, 'xX*')) return false;
      this.pull(this.last);
      return true;
    }
    return super.key(e);
  }

  override draw(o: Overlay): void {
    const { start, box } = this;
    if (start && box) {
      const ring = [start, { x: box.x, y: start.y }, box, { x: start.x, y: box.y }];
      o.shape(ring, { stroke: o.c.ghost, width: 1.5, fill: o.c.ghost, alpha: 0.14 });
      const low = Math.min(start.y, box.y);
      const left = Math.min(start.x, box.x);
      o.measure({ x: left, y: low }, { x: Math.max(start.x, box.x), y: low }, len(Math.abs(box.x - start.x)), { off: 18 });
      o.measure({ x: left, y: Math.max(start.y, box.y) }, { x: left, y: low }, len(Math.abs(box.y - start.y)), { off: 18 });
      if (this.typed.text) o.tag(box, `${this.typed.text}|`, { dx: 40, dy: 20 });
      if (this.at) this.mark(o, this.at);
      return;
    }
    if (this.pts.length > 1 && this.at) o.shape([...this.pts, this.at.p], { fill: o.c.ghost, alpha: 0.12 });
    super.draw(o);
  }
}

class RoomTool extends AreaTool {
  override hint = 'Drag a rectangle to add a room, or click its corners one by one. While dragging, type a size such as 4x3.';
  protected make(ring: Vec2[]): void {
    const l = level();
    const g = levelGeom(project(), l);
    edit('Add room', (p) => {
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length]!;
        const n = perp(norm(sub(b, a)));
        // A side with the house on the other side of it is an inside wall.
        const out = mad(mid(a, b), n, -0.4);
        const inside = g.footprint.some((r) => pointInRing(out, r.outer)) && g.footprint.some((r) => pointInRing(mad(mid(a, b), n, 0.4), r.outer));
        addWall(p, l, a, b, inside ? 'partition' : 'exterior');
      });
    });
    const c = ring.reduce((s, q) => ({ x: s.x + q.x / ring.length, y: s.y + q.y / ring.length }), { x: 0, y: 0 });
    const id = roomAtPoint(project(), l, c);
    if (id) setState({ selection: [id] });
  }
}

class SlabTool extends AreaTool {
  override hint = 'Drag a rectangle, or click the corners one by one and press Enter.';
  constructor(ed: PlanEditor, private readonly use: Extract<Tool, { id: 'slab' }>['use']) {
    super(ed);
  }
  protected make(ring: Vec2[]): void {
    const e = newSlab(level(), ring, this.use);
    edit('Add surface', (p) => { p.entities[e.id] = e; });
    setTool({ id: 'select' });
    setState({ selection: [e.id] });
  }
}

class RoofTool extends AreaTool {
  override hint = 'Click the house to put a roof over all of it, or drag a rectangle over a part.';
  private hot: Vec2[] | null = null;
  constructor(ed: PlanEditor, private readonly style: Extract<Tool, { id: 'roof' }>['style']) {
    super(ed);
  }
  protected make(ring: Vec2[]): void {
    const e = newRoof(level(), ring, this.style);
    edit('Add roof', (p) => { p.entities[e.id] = e; });
    setTool({ id: 'select' });
    setState({ selection: [e.id] });
  }
  override move(e: Pt): void {
    super.move(e);
    this.hot = this.pts.length ? null : (levelGeom(project(), level()).footprint.find((r) => pointInRing(e.p, r.outer))?.outer ?? null);
  }
  override up(e: Pt, moved: boolean): void {
    if (!moved && this.hot && this.pts.length <= 1) {
      const ring = this.hot;
      this.pts = [];
      this.make([...ring]);
      return;
    }
    super.up(e, moved);
  }
  override down(e: Pt): void {
    const hot = this.hot;
    super.down(e);
    this.hot = hot;
  }
  override draw(o: Overlay): void {
    if (this.hot && !this.box) o.shape(this.hot, { stroke: o.c.ghost, width: 2, fill: o.c.ghost, alpha: 0.16 });
    super.draw(o);
  }
}

// ---------- single things ----------

class OpeningTool extends Base {
  override hint = 'Point at a wall and click. Space swaps the hinge side, and the side of the wall you point from sets the swing.';
  private spot: { wallId: Id; t: number; fits: boolean; side: 1 | -1; thickness: number } | null = null;
  private guides: PointSnap['guides'] = [];
  private hand = false;
  private last: Pt | null = null;
  constructor(ed: PlanEditor, private readonly style: string) {
    super(ed);
  }
  move(e: Pt): void {
    this.last = e;
    const w = wallAt(project(), level(), e.p, Math.max(0.6, this.ed.tol * 3));
    if (!w) {
      this.spot = null;
      return;
    }
    const s = snapOpening(project(), w.wallId, w.t, openingStyle(this.style).width, { tol: this.ed.tol, grid: this.ed.grid, off: e.alt || !this.ed.snapping });
    this.spot = { wallId: w.wallId, t: s.t, fits: s.fits, side: w.side, thickness: w.thickness };
    this.guides = s.guides;
  }
  private made(): ReturnType<typeof newOpening> | null {
    const w = this.spot && get(project(), this.spot.wallId, 'wall');
    return w && this.spot ? newOpening(w, this.spot.t, this.style, { ...(this.spot.side > 0 ? { flipSide: true } : {}), ...(this.hand ? { flipHand: true } : {}) }) : null;
  }
  down(e: Pt): void {
    this.move(e);
    if (!this.spot) return toast('Doors and windows go into walls. Point at a wall first.');
    if (!this.spot.fits) return toast('There is not enough room for it here.');
    const o = this.made()!;
    edit(`Add ${openingStyle(this.style).type === 'window' ? 'window' : 'door'}`, (p) => { p.entities[o.id] = o; });
    this.move(e);
  }
  key(e: KeyboardEvent): boolean {
    if (e.code !== 'Space' && e.key.toLowerCase() !== 'r') return false;
    this.hand = !this.hand;
    if (this.last) this.move(this.last);
    return true;
  }
  draw(o: Overlay): void {
    const m = this.made();
    const w = m && get(project(), m.wallId, 'wall');
    if (!m || !w || !this.spot) {
      if (this.last) o.dot(this.last.p, 3, o.c.paper, o.c.ghost);
      return;
    }
    const d = norm(sub(w.b, w.a));
    const at = mad(w.a, d, m.t);
    const colour = this.spot.fits ? o.c.ghost : o.c.bad;
    o.shape(orientedRect(at, m.width, this.spot.thickness, angleOf(d)), { fill: colour, alpha: 0.35, stroke: colour });
    o.guides(this.guides);
    this.ed.sketch(transformPrims(openingSymbol(m, this.spot.thickness), at, angleOf(d)), colour);
    this.ed.openingGaps(o, w.id, m.t, m.width, null, this.spot.side);
  }
}

class ItemTool extends Base {
  override hint = 'Click to put it down. R turns it, M mirrors it. Hold Shift to place several, Alt to place freely.';
  private item: Item | null = null;
  private turn = 0;
  private mirrored = false;
  private snapd: ReturnType<typeof snapItem> | null = null;
  private last: Pt | null = null;
  constructor(ed: PlanEditor, private readonly tool: Extract<Tool, { id: 'item' }>) {
    super(ed);
  }
  move(e: Pt): void {
    this.last = e;
    const { type, size, options, materials } = this.tool;
    const it = newItem(level(), type, e.p, this.turn, { size, options, materials });
    const s = snapItem(project(), level(), it, e.p, { tol: this.ed.tol, grid: this.ed.grid, turn: true, off: e.alt || !this.ed.snapping });
    if (s.wall && clings(type)) this.turn = s.rotation;
    it.position = s.position;
    it.rotation = s.rotation;
    if (this.mirrored) it.mirrored = true;
    if (itemDef(type)?.mount === 'surface') it.z = surfaceAt(project(), level(), s.position) || it.z;
    this.item = it;
    this.snapd = s;
  }
  down(e: Pt): void {
    this.move(e);
    const it = this.item!;
    edit(`Add ${itemDef(it.type)?.name.toLowerCase() ?? 'piece'}`, (p) => { p.entities[it.id] = it; });
    if (e.shift) this.move(e);
    else {
      setTool({ id: 'select' });
      setState({ selection: [it.id] });
    }
  }
  key(e: KeyboardEvent): boolean {
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || (k !== 'r' && k !== 'm' && e.code !== 'Space')) return false;
    if (k === 'm') this.mirrored = !this.mirrored;
    else this.turn = norm360(this.turn + (e.shiftKey ? -90 : 90));
    if (this.last) this.move(this.last);
    return true;
  }
  draw(o: Overlay): void {
    const { item: it, snapd: s } = this;
    if (!it || !s) return;
    this.ed.sketch(transformPrims(itemSymbol(it), it.position, rad(it.rotation), it.mirrored), o.c.ghost);
    o.shape(orientedRect(it.position, it.size[0], it.size[1], rad(it.rotation)), { stroke: s.hits ? o.c.bad : o.c.ghost, width: 1.5, fill: s.hits ? o.c.bad : o.c.ghost, alpha: 0.12 });
    o.guides(s.guides);
    for (const g of gaps(project(), level(), it)) o.measure(g.a, g.b, len(dist(g.a, g.b)));
  }
}

class StairTool extends Base {
  override hint = 'Click to put the stair down. R turns it, M makes it wind the other way.';
  private turnDeg = 90;
  private side: 'left' | 'right' = 'left';
  private at: Vec2 | null = null;
  private last: Pt | null = null;
  private guides: PointSnap['guides'] = [];
  constructor(ed: PlanEditor, private readonly shape: Extract<Tool, { id: 'stair' }>['shape']) {
    super(ed);
  }
  private made(at: Vec2): ReturnType<typeof newStair> {
    return newStair(project(), level(), at, this.turnDeg, this.shape, { turn: this.side });
  }
  move(e: Pt): void {
    this.last = e;
    const s = this.made({ x: 0, y: 0 });
    const rise = project().levels.find((l) => l.id === level())!.height;
    const ring = stairLayout(s, rise).footprint.map((q) => rotate(q, -rad(this.turnDeg)));
    const b = bounds(ring);
    const off = rotate({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 }, rad(this.turnDeg));
    const r = snapItem(project(), level(), { type: '', size: [b.maxX - b.minX, b.maxY - b.minY, 1], rotation: this.turnDeg }, e.p, { tol: this.ed.tol, grid: this.ed.grid, turn: false, off: e.alt || !this.ed.snapping });
    this.at = sub(r.position, off);
    this.guides = r.guides;
  }
  down(e: Pt): void {
    this.move(e);
    const s = this.made(this.at!);
    edit('Add stair', (p) => { p.entities[s.id] = s; });
    setTool({ id: 'select' });
    setState({ selection: [s.id] });
  }
  key(e: KeyboardEvent): boolean {
    const k = e.key.toLowerCase();
    if (e.ctrlKey || e.metaKey || (k !== 'r' && k !== 'm' && e.code !== 'Space')) return false;
    if (k === 'm') this.side = this.side === 'left' ? 'right' : 'left';
    else this.turnDeg = norm360(this.turnDeg + (e.shiftKey ? -90 : 90));
    if (this.last) this.move(this.last);
    return true;
  }
  draw(o: Overlay): void {
    if (!this.at) return;
    const s = this.made(this.at);
    const l = stairLayout(s, project().levels.find((q) => q.id === level())!.height);
    for (const st of l.steps) o.shape(st.ring, { stroke: o.c.ghost, width: 1, fill: o.c.ghost, alpha: 0.1 });
    const line = l.line.map((q) => q.p);
    o.shape(line, { stroke: o.c.ghost, width: 1.5, open: true });
    o.dot(line.at(-1)!, 4, o.c.ghost, o.c.ghost);
    o.guides(this.guides);
  }
}

class ColumnTool extends Base {
  override hint = 'Click to put down columns. Esc when done.';
  private at: PointSnap | null = null;
  private turned = false;
  private last: Pt | null = null;
  constructor(ed: PlanEditor, private readonly shape: Extract<Tool, { id: 'column' }>['shape']) {
    super(ed);
  }
  private made(at: Vec2): ReturnType<typeof newColumn> {
    return newColumn(level(), at, this.shape, this.turned ? { rotation: 90 } : {});
  }
  move(e: Pt): void {
    this.last = e;
    this.at = this.snap(e);
  }
  down(e: Pt): void {
    this.move(e);
    const c = this.made(this.at!.p);
    edit('Add column', (p) => { p.entities[c.id] = c; });
  }
  key(e: KeyboardEvent): boolean {
    if (e.key.toLowerCase() !== 'r' && e.code !== 'Space') return false;
    this.turned = !this.turned;
    if (this.last) this.move(this.last);
    return true;
  }
  draw(o: Overlay): void {
    if (!this.at) return;
    const c = this.made(this.at.p);
    o.shape(orientedRect(c.position, c.width, c.depth, rad(c.rotation)), { stroke: o.c.ghost, fill: o.c.ghost, alpha: 0.4 });
    o.guides(this.at.guides);
  }
}

/** What a switch board can turn on. */
const SWITCHED = new Set<ServicePoint['type']>(['light-point', 'fan-point', 'exhaust']);
const switchedOn = (p: Project, levelId: Id): ServicePoint[] => Object.values(p.entities).filter((e): e is ServicePoint => e.kind === 'service' && e.levelId === levelId && SWITCHED.has(e.type));

class ServiceTool extends Base {
  override hint: string;
  private at: { position: Vec2; rotation: number; wall: boolean } | null = null;
  private guides: PointSnap['guides'] = [];
  private turned = 0;
  private last: Pt | null = null;
  constructor(ed: PlanEditor, private readonly type: ServicePoint['type']) {
    super(ed);
    this.hint = `Click to put down: ${SERVICES[type].label.toLowerCase()}. It holds on to walls, Alt places it freely. Esc when done.`;
  }
  move(e: Pt): void {
    this.last = e;
    const spot = spotAt(levelGeom(project(), level()), this.type, e.p, { off: e.alt || !this.ed.snapping, rotation: this.turned });
    const s = spot.wall ? null : this.snap(e);
    this.at = s ? { ...spot, position: s.p } : spot;
    this.guides = s?.guides ?? [];
  }
  down(e: Pt): void {
    this.move(e);
    const { position, rotation } = this.at!;
    const s = newService(level(), this.type, position, rotation);
    const geom = levelGeom(project(), level());
    s.z = heightFor(geom, this.type);
    const room = geom.rooms.find((r) => pointInRegion(position, r.region));
    const lamps = room ? switchedOn(project(), level()).filter((q) => pointInRegion(q.position, room.region)) : [];
    // A new switch works the lamps of its room, and a new lamp goes on with the others there.
    if (this.type === 'switch' && lamps.length) s.link = lamps.map((q) => q.id);
    const boards = SWITCHED.has(this.type) && room ? Object.values(project().entities).filter((q): q is ServicePoint => q.kind === 'service' && q.type === 'switch' && q.levelId === level()
      && (lamps.length ? lamps.some((l) => q.link?.includes(l.id)) : pointInRegion(q.position, room.region))).map((q) => q.id) : [];
    edit(`Add ${SERVICES[this.type].label.toLowerCase()}`, (p) => {
      p.entities[s.id] = s;
      for (const id of boards) { const b = get(p, id, 'service')!; b.link = [...(b.link ?? []), s.id]; }
    });
  }
  key(e: KeyboardEvent): boolean {
    if (e.ctrlKey || e.metaKey || (e.key.toLowerCase() !== 'r' && e.code !== 'Space')) return false;
    this.turned = norm360(this.turned + (e.shiftKey ? -90 : 90));
    if (this.last) this.move(this.last);
    return true;
  }
  draw(o: Overlay): void {
    if (!this.at) return;
    this.ed.sketch(transformPrims(serviceSymbol(this.type, symbolScale(this.ed.mm)), this.at.position, rad(this.at.rotation)), o.c.ghost);
    o.guides(this.guides);
  }
}

const symbolScale = (mm: number): number => Math.max(0.7, Math.min(1.6, mm / 0.1));

/** Lines from a switch board to what it turns on. */
function drawLinks(o: Overlay, board: ServicePoint, colour: string): void {
  for (const id of board.link ?? []) {
    const q = project().entities[id];
    if (q?.kind !== 'service' || q.levelId !== board.levelId) continue;
    o.line(board.position, q.position, colour, 1.2, [5, 4]);
    o.dot(q.position, 4, o.c.paper, colour);
  }
}

class LinkTool extends Base {
  override hint = 'Click the lamps and fans that this switch board should turn on or no longer turn on. Esc when done.';
  override cursor = 'pointer';
  private hot: ServicePoint | null = null;
  constructor(ed: PlanEditor, private readonly board: Id) {
    super(ed);
  }
  move(e: Pt): void {
    this.hot = null;
    let d = Math.max(0.25, this.ed.tol * 1.5);
    for (const q of switchedOn(project(), level())) if (dist(q.position, e.p) < d) { d = dist(q.position, e.p); this.hot = q; }
  }
  down(e: Pt): void {
    this.move(e);
    const id = this.hot?.id;
    if (!id) return;
    edit('Change what a switch turns on', (p) => {
      const b = get(p, this.board, 'service');
      if (!b) return;
      b.link = b.link?.includes(id) ? b.link.filter((q) => q !== id) : [...(b.link ?? []), id];
      delete b.auto;
    });
  }
  draw(o: Overlay): void {
    const b = get(project(), this.board, 'service');
    if (!b) return;
    drawLinks(o, b, o.c.pick);
    o.square(b.position, 10, 0, o.c.pick);
    if (this.hot) o.dot(this.hot.position, 7, o.c.paper, o.c.ghost, 2.5);
  }
}

class DimensionTool extends Base {
  override hint = 'Click two points, then click where the dimension should stand.';
  private a: Vec2 | null = null;
  private b: Vec2 | null = null;
  private at: PointSnap | null = null;
  move(e: Pt): void {
    this.at = this.b ? { p: e.p, kind: 'free', guides: [] } : this.snap(e, { from: this.a, grid: 0, extra: corners(project(), level()) });
  }
  private offset(): number {
    const n = perp(norm(sub(this.b!, this.a!)));
    return round(dot(sub(this.at!.p, this.a!), n), 0.05);
  }
  down(e: Pt): void {
    this.move(e);
    if (!this.a) this.a = this.at!.p;
    else if (!this.b) {
      if (dist(this.a, this.at!.p) > 0.02) this.b = this.at!.p;
    } else {
      const d = newDimension(level(), this.a, this.b, this.offset());
      edit('Add dimension', (p) => { p.entities[d.id] = d; });
      this.a = this.b = null;
      this.move(e);
    }
  }
  cancel(): boolean {
    const had = this.a !== null;
    this.a = this.b = null;
    return had;
  }
  draw(o: Overlay): void {
    if (!this.at) return;
    if (this.a && this.b) {
      const n = perp(norm(sub(this.b, this.a)));
      const k = this.offset();
      o.line(this.a, mad(this.a, n, k), o.c.ghost, 1);
      o.line(this.b, mad(this.b, n, k), o.c.ghost, 1);
      o.measure(mad(this.a, n, k), mad(this.b, n, k), len(dist(this.a, this.b)));
      return;
    }
    if (this.a) o.measure(this.a, this.at.p, len(dist(this.a, this.at.p)));
    this.mark(o, this.at);
  }
}

class TextTool extends Base {
  override hint = 'Click where the note should go.';
  override cursor = 'text';
  down(e: Pt): void {
    const t = newText(level(), this.snap(e).p, 'Note');
    edit('Add note', (p) => { p.entities[t.id] = t; });
    setTool({ id: 'select' });
    setState({ selection: [t.id] });
    window.dispatchEvent(new CustomEvent('focus-name'));
  }
}

/** Which surface a click on the plan would paint. */
export function paintTargetAt(p: Project, levelId: Id, at: Vec2, tol: number, mm: number): { target: PaintTarget; ring: Vec2[]; open?: boolean; label: string } | null {
  const s = getState().prefs.plan;
  const id = hitTest(p, levelId, at, tol, s, mm).find((q) => !['dimension', 'text', 'section', 'service', 'underlay', 'footing'].includes(p.entities[q]!.kind));
  const e = id ? p.entities[id] : null;
  if (!e) return null;
  if (e.kind === 'room') {
    const g = levelGeom(p, levelId).rooms.find((r) => r.room?.id === id);
    return g ? { target: { on: 'floor', roomId: e.id }, ring: g.region.outer, label: `Floor of ${e.name}` } : null;
  }
  if (e.kind === 'wall') {
    const g = levelGeom(p, levelId).walls.get(e.id);
    if (!g) return null;
    const left = dot(sub(at, e.a), g.normal) >= 0;
    return { target: { on: 'face', wallId: e.id, side: left ? 'left' : 'right' }, ring: left ? [g.startLeft, g.endLeft] : [g.startRight, g.endRight], open: true, label: 'This side of the wall' };
  }
  return { target: { on: 'entity', id: e.id }, ring: outline(p, e), label: '' };
}

class PaintTool extends Base {
  override hint = 'Click a floor, a side of a wall or a piece to give it this finish. Hold Shift to paint every wall of a room.';
  override cursor = 'copy';
  private hot: ReturnType<typeof paintTargetAt> = null;
  constructor(ed: PlanEditor, private readonly ref: string) {
    super(ed);
  }
  move(e: Pt): void {
    this.hot = paintTargetAt(project(), level(), e.p, this.ed.tol, this.ed.mm);
    if (e.shift) {
      const id = roomAtPoint(project(), level(), e.p);
      const g = levelGeom(project(), level()).rooms.find((r) => r.room?.id === id);
      if (id && g) this.hot = { target: { on: 'walls', roomId: id }, ring: g.region.outer, label: 'All walls of the room' };
    }
  }
  down(e: Pt): void {
    this.move(e);
    if (this.hot) edit(`Use ${material(this.ref, project()).name.toLowerCase()}`, (p) => applyMaterial(p, this.hot!.target, this.ref));
  }
  draw(o: Overlay): void {
    if (!this.hot) return;
    o.shape(this.hot.ring, { stroke: o.c.ghost, width: this.hot.open ? 5 : 2, open: this.hot.open, ...(this.hot.open ? {} : { fill: o.c.ghost, alpha: 0.16 }) });
  }
}

// ---------- selecting ----------

class SelectTool extends Base {
  override cursor = 'default';
  override hint = '';
  private hot: Handle | null = null;
  private held: Handle | null = null;
  private feedback: Feedback = { guides: [], measures: [] };
  private marquee: { a: Vec2; b: Vec2; touch: boolean; add: boolean } | null = null;
  private moving: { ids: Id[]; from: Pt; lead: Id; backed: boolean; copied: boolean } | null = null;
  private pressed: { e: Pt; hits: Id[]; fresh: boolean } | null = null;
  private lastClick: { s: Vec2; at: number } | null = null;

  private handles(): Handle[] {
    const { selection } = getState();
    if (selection.length !== 1) return [];
    return handlesFor(getState().gesture?.base && this.held ? getState().project : project(), selection[0]!, this.context());
  }

  private context() {
    return { tol: this.ed.tol, grid: this.ed.grid, snap: this.ed.snapping, scale: this.ed.view.scale, say: (f: Partial<Feedback>) => { this.feedback = { ...this.feedback, ...f }; } };
  }

  private handleAt(e: Pt): Handle | null {
    let best: Handle | null = null;
    let d = 9;
    for (const h of this.handles()) {
      const s = this.ed.screen(h.at);
      const k = Math.hypot(s.x - e.s.x, s.y - e.s.y);
      if (k < d) {
        d = k;
        best = h;
      }
    }
    return best;
  }

  private under(e: Pt): Id[] {
    return hitTest(project(), level(), e.p, this.ed.tol * 0.7, getState().prefs.plan, this.ed.mm);
  }

  over(e: Pt): string {
    const h = this.handleAt(e);
    if (h) return h.cursor;
    const id = this.under(e)[0];
    const en = id ? project().entities[id] : null;
    if (!en || en.kind === 'room') return 'default';
    return en.locked ? 'default' : 'move';
  }

  move(e: Pt): void {
    this.hot = this.handleAt(e);
    const id = this.hot ? null : (this.under(e)[0] ?? null);
    if (getState().hover !== id) setState({ hover: id });
  }

  down(e: Pt): void {
    this.feedback = { guides: [], measures: [] };
    const h = this.handleAt(e);
    if (h) {
      this.held = h;
      this.pressed = { e, hits: [], fresh: false };
      return;
    }
    const hits = this.under(e);
    const { selection } = getState();
    const top = hits[0];
    const real = top && project().entities[top]!.kind !== 'room';
    const had = hits.find((id) => selection.includes(id) && project().entities[id]!.kind !== 'room');
    this.pressed = { e, hits, fresh: false };
    if (!real || !top) return;
    if (e.shift || e.ctrl) return;
    if (!had) {
      setState({ selection: e.alt ? [top] : withGroups(project(), [top]) });
      this.pressed.fresh = true;
    }
  }

  pull(e: Pt): void {
    if (!this.pressed) return;
    if (this.held) {
      if (!getState().gesture) begin(this.held.label);
      this.feedback = { guides: [], measures: [] };
      drag((d, base) => this.held!.drag?.(d, base, e));
      return;
    }
    if (this.marquee) {
      this.marquee.b = e.p;
      this.marquee.touch = e.p.x < this.marquee.a.x;
      return;
    }
    if (this.moving) return this.shift(e);
    const { hits, e: start } = this.pressed;
    const { selection } = getState();
    const lead = hits.find((id) => selection.includes(id) && project().entities[id]!.kind !== 'room');
    if (!lead || start.shift) {
      this.marquee = { a: start.p, b: e.p, touch: false, add: start.shift || start.ctrl };
      return;
    }
    const p = project();
    if (p.entities[lead]!.locked) return;
    const ids = selection.filter((id) => p.entities[id] && !p.entities[id]!.locked && p.entities[id]!.kind !== 'room');
    const it = p.entities[lead]!;
    const backed = it.kind === 'item' && snapItem(p, level(), it, it.position, { tol: 0.02, grid: 0, turn: true }).wall !== null && Math.abs(norm360(snapItem(p, level(), it, it.position, { tol: 0.02, grid: 0, turn: true }).rotation - it.rotation)) < 1;
    this.moving = { ids: [...ids, ...riders(p, ids)], from: start, lead, backed, copied: false };
    begin(ids.length > 1 ? `Move ${ids.length} things` : 'Move');
    this.shift(e);
  }

  /** Moves what is selected, fitting it in as it goes. */
  private shift(e: Pt): void {
    const m = this.moving!;
    const base = getState().gesture!.base;
    const lead = base.entities[m.lead]!;
    const raw = sub(e.p, m.from.p);
    const l = level();
    const opt = { tol: this.ed.tol, grid: this.ed.grid, off: e.alt || !this.ed.snapping };
    this.feedback = { guides: [], measures: [] };
    const single = m.ids.filter((id) => id === m.lead || !riders(base, [m.lead]).includes(id)).length === 1;

    if (lead.kind === 'opening') {
      const w0 = get(base, lead.wallId, 'wall')!;
      const at = mad(w0.a, norm(sub(w0.b, w0.a)), lead.t);
      const q = { x: at.x + raw.x, y: at.y + raw.y };
      const w = wallAt(base, l, q, 1.2);
      if (!w) return;
      const s = snapOpening(base, w.wallId, w.t, lead.width, { ...opt, ignore: lead.id });
      this.feedback.guides = s.guides;
      this.feedback.bad = !s.fits;
      drag((d) => {
        const o = get(d, lead.id, 'opening')!;
        o.wallId = w.wallId;
        o.t = s.t;
      });
      return;
    }
    if (lead.kind === 'item' && single) {
      const q = { x: lead.position.x + raw.x, y: lead.position.y + raw.y };
      const s = snapItem(base, l, lead, q, { ...opt, turn: m.backed || dist(m.from.p, e.p) > 1, ignore: new Set(m.ids) });
      this.feedback.guides = s.guides;
      this.feedback.bad = s.hits;
      const by = s.rotation - lead.rotation;
      drag((d) => {
        const it = get(d, lead.id, 'item')!;
        it.position = s.position;
        it.rotation = s.rotation;
        for (const id of m.ids) {
          const r = base.entities[id];
          if (id === lead.id || r?.kind !== 'item') continue;
          const t = get(d, id, 'item')!;
          const o = rotate(sub(r.position, lead.position), rad(by));
          t.position = { x: s.position.x + o.x, y: s.position.y + o.y };
          t.rotation = norm360(r.rotation + by);
        }
        if (itemDef(lead.type)?.mount === 'surface') it.z = surfaceAt(base, l, s.position, lead.id);
      });
      const moved = get(project(), lead.id, 'item')!;
      this.feedback.measures = gaps(base, l, moved).map((g) => ({ a: g.a, b: g.b }));
      return;
    }
    let delta = raw;
    if (lead.kind === 'wall') {
      const n = perp(norm(sub(lead.b, lead.a)));
      const walls = m.ids.filter((id) => base.entities[id]?.kind === 'wall');
      if (walls.length === 1 && isJoined(base, lead) && !e.ctrl) {
        let k = dot(raw, n);
        if (!opt.off) {
          k = round(k, this.ed.grid || 0.001);
          for (const w of wallsOf(base, l)) {
            // Lines up with walls that run the same way.
            if (w.id === lead.id || Math.abs(cross(norm(sub(w.b, w.a)), norm(sub(lead.b, lead.a)))) > 0.01) continue;
            const o = dot(sub(w.a, lead.a), n);
            if (Math.abs(o - dot(raw, n)) < this.ed.tol && Math.abs(o) > 0.01) {
              k = o;
              this.feedback.guides.push({ a: w.a, b: mad(mid(lead.a, lead.b), n, k) });
            }
          }
        }
        delta = { x: n.x * k, y: n.y * k };
        drag((d, b) => translate(d, b, m.ids, delta));
        const now = get(project(), lead.id, 'wall')!;
        const c = mid(now.a, now.b);
        const dir = norm(sub(now.b, now.a));
        this.feedback.measures = gaps(project(), l, { position: c, rotation: deg(angleOf(dir)), size: [0.01, now.thickness, 1] }).filter((g) => Math.abs(dot(sub(g.b, g.a), dir)) < 0.01);
        return;
      }
    }
    if (lead.kind === 'service' && single) {
      const q = { x: lead.position.x + raw.x, y: lead.position.y + raw.y };
      const spot = spotAt(levelGeom(base, l), lead.type, q, { off: opt.off, rotation: lead.rotation });
      const s = spot.wall || opt.off ? null : snapPoint(base, l, q, { tol: this.ed.tol, grid: this.ed.grid, ignore: new Set(m.ids) });
      this.feedback.guides = s?.guides ?? [];
      drag((d) => {
        const t = get(d, lead.id, 'service')!;
        t.position = s?.p ?? spot.position;
        t.rotation = spot.rotation;
        delete t.auto;
      });
      return;
    }
    if (lead.kind === 'dimension' && single) {
      const n = perp(norm(sub(lead.b, lead.a)));
      drag((d) => { get(d, lead.id, 'dimension')!.offset = round(lead.offset + dot(raw, n), 0.05); });
      return;
    }
    if (!opt.off) {
      const anchor = 'position' in lead && typeof lead.position === 'object' ? lead.position : 'polygon' in lead ? lead.polygon[0]! : 'path' in lead ? lead.path[0]! : 'a' in lead ? lead.a : { x: 0, y: 0 };
      const s = lead.kind === 'item'
        ? (() => {
            const r = snapItem(base, l, lead, { x: lead.position.x + raw.x, y: lead.position.y + raw.y }, { ...opt, turn: false, ignore: new Set(m.ids) });
            return { p: r.position, guides: r.guides };
          })()
        : snapPoint(base, l, { x: anchor.x + raw.x, y: anchor.y + raw.y }, { tol: this.ed.tol, grid: this.ed.grid, ignore: new Set(m.ids) });
      delta = sub(s.p, lead.kind === 'item' ? lead.position : anchor);
      this.feedback.guides = s.guides;
    }
    if (e.shift) delta = Math.abs(delta.x) > Math.abs(delta.y) ? { x: delta.x, y: 0 } : { x: 0, y: delta.y };
    drag((d, b) => translate(d, b, m.ids, delta));
  }

  up(e: Pt, moved: boolean): void {
    const press = this.pressed;
    this.pressed = null;
    if (this.held) {
      this.held = null;
      this.feedback = { guides: [], measures: [] };
      end();
      return;
    }
    if (this.marquee) {
      const { a, b, touch, add } = this.marquee;
      this.marquee = null;
      const ids = withGroups(project(), inBox(project(), level(), a, b, touch, getState().prefs.plan));
      setState({ selection: add ? [...new Set([...getState().selection, ...ids])] : ids });
      return;
    }
    if (this.moving) {
      this.moving = null;
      this.feedback = { guides: [], measures: [] };
      end();
      return;
    }
    if (moved || !press) return;
    const { hits } = press;
    const { selection } = getState();
    const again = this.lastClick && Math.hypot(this.lastClick.s.x - e.s.x, this.lastClick.s.y - e.s.y) < 4 && Date.now() - this.lastClick.at < 4000 && Date.now() - this.lastClick.at > 350;
    this.lastClick = { s: e.s, at: Date.now() };
    if (press.e.shift || press.e.ctrl) {
      const id = hits.find((q) => project().entities[q]!.kind !== 'room') ?? hits[0];
      if (!id) return;
      const all = withGroups(project(), [id]);
      setState({ selection: selection.includes(id) ? selection.filter((q) => !all.includes(q)) : [...selection.filter((q) => project().entities[q]!.kind !== 'room'), ...all] });
      return;
    }
    if (!hits.length) return setState({ selection: [] });
    if (press.fresh) return;
    // Clicking the same spot again reaches for what lies underneath.
    const now = hits.findIndex((id) => selection.includes(id));
    const next = again && now >= 0 ? hits[(now + 1) % hits.length]! : hits[0]!;
    setState({ selection: e.alt ? [next] : withGroups(project(), [next]) });
  }

  double(e: Pt): void {
    const h = this.handleAt(e);
    if (h?.double) return h.double();
    const id = this.under(e)[0];
    if (!id) return;
    const en = project().entities[id]!;
    if (en.kind === 'wall') {
      const g = levelGeom(project(), level()).walls.get(id)!;
      const t = dot(sub(e.p, en.a), g.dir);
      if (e.ctrl) edit('Split wall', (p) => void splitWall(p, id, round(t, this.ed.grid || 0.01)));
      return;
    }
    setState({ selection: [id] });
    window.dispatchEvent(new CustomEvent('focus-name'));
  }

  cancel(): boolean {
    if (this.marquee) {
      this.marquee = null;
      return true;
    }
    if (this.held || this.moving) {
      this.held = this.moving = this.pressed = null;
      this.feedback = { guides: [], measures: [] };
      this.ed.abort();
      return true;
    }
    return false;
  }

  draw(o: Overlay): void {
    const f = this.feedback;
    for (const id of getState().selection) { const e = project().entities[id]; if (e?.kind === 'service' && e.link?.length && getState().prefs.plan.services) drawLinks(o, e, o.c.pick); }
    o.guides(f.guides);
    for (const m of f.measures) o.measure(m.a, m.b, len(dist(m.a, m.b)), { off: m.off });
    if (f.tag) o.tag(f.tag.at, f.tag.text);
    if (this.moving) {
      const e = project().entities[this.moving.lead];
      if (e?.kind === 'opening') this.ed.openingGaps(o, e.wallId, e.t, e.width, e.id, 1);
    }
    if (!this.moving) for (const h of this.handles()) {
      const hot = h === this.hot || (this.hot && dist(h.at, this.hot.at) < 1e-6);
      const fill = hot ? o.c.pick : o.c.paper;
      if (h.look === 'dot') o.dot(h.at, 5, fill);
      else if (h.look === 'square') o.square(h.at, 8, h.angle ?? 0, fill);
      else if (h.look === 'turn') o.turn(h.at, h.from ?? h.at);
      else {
        const d = fromAngle(h.angle ?? 0);
        o.line(mad(h.at, d, -7 / o.view.scale), mad(h.at, d, 7 / o.view.scale), o.c.paper, 7);
        o.line(mad(h.at, d, -7 / o.view.scale), mad(h.at, d, 7 / o.view.scale), o.c.pick, hot ? 5 : 3);
      }
    }
    if (this.marquee) {
      const { a, b, touch } = this.marquee;
      o.shape([a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }], { stroke: o.c.ghost, width: 1, fill: o.c.ghost, alpha: 0.08, dash: touch ? [5, 3] : [] });
    }
  }

  get bad(): boolean {
    return Boolean(this.feedback.bad);
  }
}

export function makeTool(ed: PlanEditor, t: Tool): PlanTool {
  switch (t.id) {
    case 'select': return new SelectTool(ed);
    case 'wall': return new WallTool(ed, t.role);
    case 'room': return new RoomTool(ed);
    case 'opening': return new OpeningTool(ed, t.style);
    case 'item': return new ItemTool(ed, t);
    case 'slab': return new SlabTool(ed, t.use);
    case 'roof': return new RoofTool(ed, t.style);
    case 'stair': return new StairTool(ed, t.shape);
    case 'column': return new ColumnTool(ed, t.shape);
    case 'beam': return new BeamTool(ed);
    case 'railing': return new RailingTool(ed, t.use);
    case 'dimension': return new DimensionTool(ed);
    case 'text': return new TextTool(ed);
    case 'section': return new SectionTool(ed);
    case 'measure': return new MeasureTool(ed);
    case 'calibrate': return new CalibrateTool(ed, t.underlay);
    case 'paint': return new PaintTool(ed, t.material);
    case 'service': return new ServiceTool(ed, t.type);
    case 'link': return new LinkTool(ed, t.board);
  }
}

