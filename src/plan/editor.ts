import { openingStyle } from '@/catalog/openings';
import { LOOKS, type Look, Painter, type PlanView, toModel, toScreen } from '@/drawings/canvas';
import { autoDimensions } from '@/drawings/dims';
import { type Drawn, type PlanOptions, drawPlan, planBox } from '@/drawings/plan';
import type { Prim } from '@/drawings/prims';
import { onTiles } from '@/drawings/tiles';
import { levelGeom } from '@/geometry/level';
import type { Box2 } from '@/geometry/polygon';
import { dist, dot, mad, norm, perp, rad, sub } from '@/geometry/vec';
import { boundsOf, get, outline } from '@/model/edit';
import type { Id, Vec2 } from '@/model/types';
import { formatLength } from '@/model/units';
import { type AppState, abort, getState, setState, setTool, undo, useStore } from '@/store/store';
import type { Pt } from './handles';
import { Overlay, type OverlayColours } from './overlay';
import { type PlanTool, makeTool } from './tools';

const OVER: Record<'light' | 'dark' | 'blueprint', OverlayColours> = {
  light: { pick: '#e2621b', ghost: '#1a5fb8', guide: '#c4287f', bad: '#c4271c', paper: '#ffffff', ink: '#1b2026' },
  dark: { pick: '#ff8a3d', ghost: '#7db2f5', guide: '#ff7ac0', bad: '#ff7a6e', paper: '#24282d', ink: '#e8ebee' },
  blueprint: { pick: '#ffc071', ghost: '#ffffff', guide: '#ffd98a', bad: '#ff9b8f', paper: '#164a80', ink: '#ffffff' },
};

/** The plan: two canvases, one for the drawing and one for everything that moves with the pointer. */
export class PlanEditor {
  readonly view: PlanView = { cx: 7, cy: 9, scale: 38, w: 10, h: 10, ratio: 1 };
  private readonly base = document.createElement('canvas');
  private readonly over = document.createElement('canvas');
  private tool: PlanTool;
  private raf = 0;
  private stale = { base: true, over: true };
  /** The view that showed the whole plan, to know whether it was moved since. */
  private whole: { scale: number; cx: number; cy: number } | null = null;
  private parts: Drawn[] = [];
  private partsKey: unknown[] = [];
  private pointer: { e: Pt; down: boolean } | null = null;
  private pending: Pt | null = null;
  private press: { s: Vec2; moved: boolean; button: number; pan: Vec2 | null } | null = null;
  private space = false;
  private readonly stop: (() => void)[] = [];
  private readonly watcher: ResizeObserver;
  private fitted = -1;
  private readonly images = new Map<string, HTMLImageElement>();
  onMenu: (x: number, y: number, at: Vec2) => void = () => undefined;

  constructor(private readonly host: HTMLElement) {
    for (const c of [this.base, this.over]) {
      Object.assign(c.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', touchAction: 'none' });
      host.append(c);
    }
    this.over.tabIndex = 0;
    this.over.style.outline = 'none';
    this.over.setAttribute('aria-label', 'Floor plan');
    this.tool = makeTool(this, getState().tool);
    let was = getState();
    this.stop.push(
      useStore.subscribe((s) => {
        // Set first, because reacting to one change can cause the next.
        const before = was;
        was = s;
        this.changed(s, before);
      }),
      onTiles(() => this.redraw()),
    );
    const listen = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions): void => {
      this.over.addEventListener(k, f, o);
    };
    listen('pointerdown', (e) => this.down(e));
    listen('pointermove', (e) => this.hoverOrDrag(e));
    listen('pointerup', (e) => this.up(e));
    listen('pointercancel', (e) => this.up(e));
    listen('pointerleave', () => {
      if (this.press) return;
      this.pointer = null;
      setState({ cursor: null, hover: null });
      this.redraw(false);
    });
    listen('dblclick', (e) => {
      this.tool.double?.(this.point(e));
      this.redraw(false);
    });
    listen('contextmenu', (e) => e.preventDefault());
    listen('wheel', (e) => this.wheel(e), { passive: false });
    const theme = new MutationObserver(() => this.redraw());
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    this.stop.push(() => theme.disconnect());
    this.watcher = new ResizeObserver(() => this.resize());
    this.watcher.observe(host);
    void document.fonts.load('500 12px Plex').then(() => document.fonts.load('400 12px "Plex Condensed"')).then(() => this.redraw());
    this.resize();
    setState({ hint: this.tool.hint });
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.watcher.disconnect();
    for (const f of this.stop) f();
    this.base.remove();
    this.over.remove();
  }

  // ---------- what tools need ----------

  /** Snap reach in metres, a fixed number of pixels. */
  get tol(): number {
    return 10 / this.view.scale;
  }

  get snapping(): boolean {
    return getState().prefs.plan.snap;
  }

  get grid(): number {
    const g = getState().project.settings.grid;
    // Coarser steps when zoomed far out, where the fine ones cannot be told apart.
    return !this.snapping ? 0 : g * this.view.scale < 1.6 ? g * 4 : g;
  }

  /** Paper millimetre in metres at the current zoom. */
  get mm(): number {
    return this.px / this.view.scale;
  }

  /** Pixels per paper millimetre: true to scale up close, but never too small to read. */
  private get px(): number {
    return Math.min(4.4, Math.max(2.5, 1.5 + this.view.scale / 18));
  }

  /** How much larger names and figures are drawn than on paper, so that they can be read at any zoom. */
  private get text(): number {
    return Math.max(1, Math.min(13, 9.6 + this.view.scale / 16) / (2.3 * this.px));
  }

  screen(p: Vec2): Vec2 {
    return toScreen(this.view, p);
  }

  undo(): void {
    undo();
  }

  abort(): void {
    abort();
  }

  /** Draws a symbol over the plan in one colour. */
  sketch(prims: Prim[], colour: string): void {
    const g = this.over.getContext('2d')!;
    const look: Look = { ...this.look(), ink: colour, soft: colour, faint: colour, accent: colour };
    new Painter(g, this.view, look, this.px, null).draw([{ prims }]);
    g.setTransform(this.view.ratio, 0, 0, this.view.ratio, 0, 0);
  }

  /** Clear distances from an opening to the corners of the room or the next opening. */
  openingGaps(o: Overlay, wallId: Id, t: number, width: number, self: Id | null, side: 1 | -1): void {
    const p = getState().project;
    const w = levelGeom(p, getState().levelId).walls.get(wallId);
    if (!w) return;
    const a = (k: Vec2): number => dot(sub(k, w.wall.a), w.dir);
    const ends = side > 0 ? [a(w.startLeft), a(w.endLeft)] : [a(w.startRight), a(w.endRight)];
    let lo = ends[0]!;
    let hi = ends[1]!;
    for (const e of w.openings) {
      if (e.id === self) continue;
      if (e.t < t) lo = Math.max(lo, e.t + e.width / 2);
      else hi = Math.min(hi, e.t - e.width / 2);
    }
    const n = mad({ x: 0, y: 0 }, w.normal, side * w.half);
    const at = (s: number): Vec2 => mad(mad(w.wall.a, w.dir, s), n, 1);
    const u = p.settings.units;
    for (const [s, e] of [[lo, t - width / 2], [t + width / 2, hi]] as const) if (e - s > 0.02) o.measure(at(s), at(e), formatLength(e - s, u), { off: -side * 18 });
    o.measure(at(t - width / 2), at(t + width / 2), formatLength(width, u), { off: -side * 18, colour: o.c.pick });
  }

  // ---------- state ----------

  private changed(s: AppState, was: AppState): void {
    if (s.tool !== was.tool) {
      this.tool.cancel?.();
      this.tool = makeTool(this, s.tool);
      setState({ hint: this.tool.hint, hover: null });
      if (this.pointer) this.tool.move?.(this.pointer.e);
      this.updateCursor();
    }
    if (s.fitRequest !== was.fitRequest || (s.levelId !== was.levelId && !Object.keys(was.project.entities).length)) this.fit();
    if (s.project !== was.project || s.levelId !== was.levelId || s.prefs !== was.prefs) this.redraw();
    else if (s.selection !== was.selection || s.hover !== was.hover || s.tool !== was.tool) this.redraw(false);
  }

  /** Shows the whole plan, or a part of it. */
  fit(box?: Box2 | null): void {
    const s = getState();
    const b = box ?? this.everything();
    const w = Math.max(1, b.maxX - b.minX);
    const h = Math.max(1, b.maxY - b.minY);
    const v = this.view;
    if (v.w < 20 || v.h < 20) {
      this.fitted = -1;
      return;
    }
    const pad = box ? 90 : 54;
    v.scale = Math.min(260, Math.max(4, Math.min((v.w - pad * 2) / w, (v.h - pad * 2) / h)));
    v.cx = (b.minX + b.maxX) / 2;
    v.cy = (b.minY + b.maxY) / 2;
    this.fitted = s.fitRequest;
    this.whole = box ? null : { ...v };
    this.redraw();
  }

  /** The plot, the floor and any picture that is traced on it. */
  private everything(): Box2 {
    const { project, levelId } = getState();
    const b = planBox(project, levelId);
    const traced = boundsOf(project, Object.values(project.entities).filter((e) => e.kind === 'underlay' && e.levelId === levelId && !e.hidden).map((e) => e.id));
    return traced ? { minX: Math.min(b.minX, traced.minX), minY: Math.min(b.minY, traced.minY), maxX: Math.max(b.maxX, traced.maxX), maxY: Math.max(b.maxY, traced.maxY) } : b;
  }

  fitSelection(): void {
    const s = getState();
    const b = s.selection.length ? boundsOf(s.project, s.selection) : null;
    this.fit(b && b.maxX - b.minX + b.maxY - b.minY > 0.1 ? b : null);
  }

  zoomBy(k: number, at?: Vec2): void {
    const v = this.view;
    const s = at ?? { x: v.w / 2, y: v.h / 2 };
    const p = toModel(v, s.x, s.y);
    v.scale = Math.min(900, Math.max(3, v.scale * k));
    v.cx = p.x - (s.x - v.w / 2) / v.scale;
    v.cy = p.y + (s.y - v.h / 2) / v.scale;
    this.redraw();
  }

  private resize(): void {
    const b = this.host.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    const v = this.view;
    if (b.width === v.w && b.height === v.h && ratio === v.ratio) return;
    v.w = Math.max(1, b.width);
    v.h = Math.max(1, b.height);
    v.ratio = ratio;
    for (const c of [this.base, this.over]) {
      c.width = Math.round(v.w * ratio);
      c.height = Math.round(v.h * ratio);
    }
    // Someone who sees the whole plan goes on seeing all of it. A place they zoomed to stays where it is.
    const seen = this.whole;
    const all = seen?.scale === v.scale && seen.cx === v.cx && seen.cy === v.cy;
    if (all || this.fitted !== getState().fitRequest) this.fit();
    // A canvas is wiped when its size changes, and has to be drawn before the next frame or it flashes black.
    this.stale = { base: true, over: true };
    this.paint();
  }

  // ---------- pointer ----------

  private point(e: MouseEvent): Pt {
    const b = this.over.getBoundingClientRect();
    const s = { x: e.clientX - b.left, y: e.clientY - b.top };
    return { p: toModel(this.view, s.x, s.y), s, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey || e.metaKey };
  }

  private down(e: PointerEvent): void {
    this.over.focus({ preventScroll: true });
    if (this.press) return;
    const at = this.point(e);
    this.over.setPointerCapture(e.pointerId);
    const pan = e.button === 1 || (e.button === 0 && this.space) || e.button === 2;
    this.press = { s: at.s, moved: false, button: e.button, pan: pan ? { x: this.view.cx, y: this.view.cy } : null };
    if (!pan) this.tool.down?.(at);
    this.pointer = { e: at, down: true };
    this.redraw(false);
  }

  private hoverOrDrag(e: PointerEvent): void {
    const at = this.point(e);
    const { press } = this;
    if (press && !press.moved && Math.hypot(at.s.x - press.s.x, at.s.y - press.s.y) > (e.pointerType === 'mouse' ? 3 : 8)) press.moved = true;
    this.pending = at;
    this.redraw(false);
  }

  /** Handles at most one pointer move per picture. */
  private follow(): void {
    const at = this.pending;
    if (!at) return;
    this.pending = null;
    const { press } = this;
    this.pointer = { e: at, down: press !== null };
    if (press?.pan) {
      if (press.moved) {
        this.view.cx = press.pan.x - (at.s.x - press.s.x) / this.view.scale;
        this.view.cy = press.pan.y + (at.s.y - press.s.y) / this.view.scale;
        this.over.style.cursor = 'grabbing';
        this.stale.base = true;
      }
      return;
    }
    if (press?.moved && this.tool.pull) this.tool.pull(at);
    else if (!press) this.tool.move?.(at);
    setState({ cursor: at.p });
    this.updateCursor();
  }

  private up(e: PointerEvent): void {
    const { press } = this;
    this.follow();
    this.press = null;
    const at = this.point(e);
    if (!press) {
      // A tile from the library was let go over the plan.
      if (e.type === 'pointerup' && e.button === 0 && getState().tool.id !== 'select') {
        this.tool.move?.(at);
        this.tool.down?.(at);
        this.tool.up?.(at, false);
      }
    } else if (press.pan) {
      if (press.button === 2 && !press.moved) this.menu(e, at);
    } else this.tool.up?.(at, press.moved);
    if (this.over.hasPointerCapture(e.pointerId)) this.over.releasePointerCapture(e.pointerId);
    this.updateCursor();
    this.redraw(false);
  }

  private menu(e: PointerEvent, at: Pt): void {
    if (this.tool.cancel?.()) return;
    if (getState().tool.id !== 'select') return setTool({ id: 'select' });
    this.tool.down?.(at);
    this.tool.up?.(at, false);
    this.onMenu(e.clientX, e.clientY, at.p);
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const s = this.point(e).s;
    const step = e.deltaMode === 1 ? 32 : 1;
    // Two fingers on a touchpad slide the plan, a wheel or a pinch zooms.
    const pad = e.deltaMode === 0 && !e.ctrlKey && (Math.abs(e.deltaX) > 0 || (Math.abs(e.deltaY) < 40 && !Number.isInteger(e.deltaY / 100)));
    if (e.shiftKey || pad) {
      this.view.cx += ((e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * step) / this.view.scale;
      this.view.cy -= (e.shiftKey && !e.deltaX ? 0 : e.deltaY * step) / this.view.scale;
      this.redraw();
    } else this.zoomBy(Math.exp(-e.deltaY * step * (e.ctrlKey ? 0.01 : 0.0016)), s);
    if (this.pointer) this.pending = this.point(e);
  }

  private updateCursor(): void {
    const e = this.pointer?.e;
    this.over.style.cursor = this.space ? 'grab' : e && this.tool.over && !this.press ? this.tool.over(e) : this.press && this.tool.over ? this.over.style.cursor : this.tool.cursor;
  }

  /** Keys the current tool wants. Returns true when it used one. */
  key(e: KeyboardEvent): boolean {
    if (e.code === 'Space' && !e.repeat && getState().tool.id === 'select') {
      this.space = true;
      this.updateCursor();
      return true;
    }
    const used = this.tool.key?.(e) ?? false;
    if (used) this.redraw(false);
    return used;
  }

  keyUp(e: KeyboardEvent): void {
    if (e.code !== 'Space' || !this.space) return;
    this.space = false;
    this.updateCursor();
  }

  /** Steps back: ends the drag, then the tool, then the selection. */
  escape(): void {
    if (this.tool.cancel?.()) this.redraw(false);
    else if (getState().tool.id !== 'select') setTool({ id: 'select' });
    else setState({ selection: [] });
  }

  // ---------- drawing ----------

  redraw(all = true): void {
    if (all) this.stale.base = true;
    this.stale.over = true;
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.follow();
      this.paint();
    });
  }

  private theme(): 'light' | 'dark' | 'blueprint' {
    if (getState().prefs.plan.look === 'blueprint') return 'blueprint';
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  }

  private look(): Look {
    const l = getState().prefs.plan.look;
    return l === 'blueprint' ? LOOKS.blueprint : LOOKS[`${l}${this.theme() === 'dark' ? '-dark' : ''}` as keyof typeof LOOKS];
  }

  options(): PlanOptions {
    const s = getState();
    const o = s.prefs.plan;
    return {
      rooms: o.look === 'colour' ? 'finish' : 'none', walls: o.look === 'colour' ? 'solid' : 'hatch', furniture: o.furniture, ceiling: o.furniture, dimensions: o.dimensions, labels: o.labels, services: o.services,
      columns: o.columns, beams: o.columns, footings: o.columns && s.workspace === 'structure', roof: true, site: true, below: o.below, units: s.project.settings.units, mm: this.mm, text: this.text,
    };
  }

  private compose(): void {
    const s = getState();
    const o = this.options();
    // Text and symbols keep their size on screen, so the drawing is made again when the zoom has changed enough to show.
    const step = Math.round(Math.log(o.mm) * 24);
    const key = [s.project, s.levelId, s.prefs.plan, s.workspace, step];
    if (key.every((k, i) => k === this.partsKey[i])) return;
    this.partsKey = key;
    this.parts = drawPlan(s.project, s.levelId, o);
    if (o.dimensions && s.prefs.plan.look !== 'colour') this.parts.push({ id: null, what: 'dimension', prims: autoDimensions(levelGeom(s.project, s.levelId), o.units, o.mm, { text: o.text }) });
    else if (o.dimensions) this.parts.push({ id: null, what: 'dimension', prims: autoDimensions(levelGeom(s.project, s.levelId), o.units, o.mm, { sides: ['south', 'west'], tiers: ['overall'], text: o.text }) });
  }

  private paint(): void {
    if (this.stale.base) {
      this.stale.base = false;
      this.compose();
      const g = this.base.getContext('2d', { alpha: false })!;
      const { view: v } = this;
      const look = this.look();
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = look.paper;
      g.fillRect(0, 0, this.base.width, this.base.height);
      this.underlays(g);
      if (getState().prefs.plan.grid) this.drawGrid(g, look);
      new Painter(g, v, look, this.px, getState().project).draw(this.parts);
      this.compass(g, look);
    }
    if (this.stale.over) {
      this.stale.over = false;
      this.overlay();
    }
  }

  private underlays(g: CanvasRenderingContext2D): void {
    const s = getState();
    const { view: v } = this;
    for (const e of Object.values(s.project.entities)) {
      if (e.kind !== 'underlay' || e.levelId !== s.levelId || e.hidden) continue;
      let img = this.images.get(e.id);
      if (!img || img.src !== e.image) {
        img = new Image();
        img.onload = () => this.redraw();
        img.src = e.image;
        this.images.set(e.id, img);
      }
      if (!img.complete || !img.naturalWidth) continue;
      const c = this.screen(e.position);
      const k = e.scale * v.scale;
      g.setTransform(v.ratio, 0, 0, v.ratio, c.x * v.ratio, c.y * v.ratio);
      g.rotate(-rad(e.rotation));
      g.globalAlpha = e.opacity;
      g.drawImage(img, (-e.pixelWidth * k) / 2, (-e.pixelHeight * k) / 2, e.pixelWidth * k, e.pixelHeight * k);
      g.globalAlpha = 1;
    }
  }

  private drawGrid(g: CanvasRenderingContext2D, look: Look): void {
    const { view: v } = this;
    const steps = [0.1, 0.5, 1, 5, 10, 50];
    const minor = steps.find((s) => s * v.scale >= 9) ?? 50;
    const major = steps[steps.indexOf(minor) + 1] ?? 100;
    const a = toModel(v, 0, v.h);
    const b = toModel(v, v.w, 0);
    g.setTransform(v.ratio, 0, 0, v.ratio, 0, 0);
    g.strokeStyle = look.faint;
    g.lineWidth = 1 / v.ratio;
    for (const [step, alpha] of [[minor, 0.16], [major, 0.3]] as const) {
      g.globalAlpha = alpha;
      g.beginPath();
      for (let x = Math.ceil(a.x / step) * step; x <= b.x; x += step) {
        const s = Math.round(((x - v.cx) * v.scale + v.w / 2) * v.ratio) / v.ratio + 0.5 / v.ratio;
        g.moveTo(s, 0);
        g.lineTo(s, v.h);
      }
      for (let y = Math.ceil(a.y / step) * step; y <= b.y; y += step) {
        const s = Math.round((v.h / 2 - (y - v.cy) * v.scale) * v.ratio) / v.ratio + 0.5 / v.ratio;
        g.moveTo(0, s);
        g.lineTo(v.w, s);
      }
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  /** North arrow and scale bar in the corners. */
  private compass(g: CanvasRenderingContext2D, look: Look): void {
    const { view: v } = this;
    const { settings } = getState().project;
    g.setTransform(v.ratio, 0, 0, v.ratio, 0, 0);
    g.save();
    g.translate(126, v.h - 31);
    g.rotate(rad(settings.north));
    g.strokeStyle = g.fillStyle = look.soft;
    g.lineWidth = 1.2;
    g.beginPath();
    g.arc(0, 0, 15, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(0, -15);
    g.lineTo(5.5, 7);
    g.lineTo(0, 3);
    g.closePath();
    g.fill();
    g.beginPath();
    g.moveTo(0, -15);
    g.lineTo(-5.5, 7);
    g.lineTo(0, 3);
    g.closePath();
    g.stroke();
    g.font = '500 11px Plex, sans-serif';
    g.textAlign = 'center';
    g.fillText('N', 0, -19);
    g.restore();
    const metric = settings.units === 'metric';
    const unit = metric ? 1 : 0.3048;
    const size = [0.5, 1, 2, 5, 10, 20, 50, 100].find((s) => s * unit * v.scale > 64) ?? 100;
    const w = size * unit * v.scale;
    const x = 158;
    const y = v.h - 24;
    g.fillStyle = look.soft;
    g.strokeStyle = look.soft;
    g.lineWidth = 1;
    g.strokeRect(x, y, w, 4);
    g.fillRect(x, y, w / 2, 4);
    g.font = '400 11px Plex, sans-serif';
    g.textAlign = 'center';
    g.fillText('0', x, y - 4);
    g.fillText(`${size} ${metric ? 'm' : 'ft'}`, x + w, y - 4);
  }

  private outline(o: Overlay, id: Id, colour: string, strong: boolean): void {
    const p = getState().project;
    const e = p.entities[id];
    if (!e || e.levelId !== getState().levelId) return;
    const width = strong ? 2 : 1.5;
    if (e.kind === 'room') {
      const g = levelGeom(p, e.levelId).rooms.find((r) => r.room?.id === id);
      if (!g) return;
      o.shape(g.region.outer, { stroke: colour, width, fill: colour, alpha: strong ? 0.1 : 0.05 });
      return;
    }
    if (e.kind === 'railing') return o.shape(e.path, { stroke: colour, width: width + 1.5, open: !e.closed });
    if (e.kind === 'dimension') {
      const n = perp(norm(sub(e.b, e.a)));
      return o.line(mad(e.a, n, e.offset), mad(e.b, n, e.offset), colour, width + 1);
    }
    if (e.kind === 'section') return o.line(e.a, e.b, colour, width + 1);
    if (e.kind === 'text') {
      const w = Math.max(...e.text.split('\n').map((l) => l.length)) * e.size * 0.62 * this.mm;
      const n = e.text.split('\n').length;
      const y0 = e.position.y + e.size * 1.5 * this.mm;
      const y1 = e.position.y - ((n - 1) * 1.6 + 0.6) * e.size * this.mm;
      return o.shape([{ x: e.position.x - 0.6 * this.mm, y: y0 }, { x: e.position.x + w, y: y0 }, { x: e.position.x + w, y: y1 }, { x: e.position.x - 0.6 * this.mm, y: y1 }], { stroke: colour, width: 1, dash: [3, 2] });
    }
    if (e.kind === 'wall') {
      const g = levelGeom(p, e.levelId).walls.get(id);
      if (g) return o.shape(g.outline, { stroke: colour, width, fill: colour, alpha: strong ? 0.35 : 0.2 });
    }
    o.shape(outline(p, e), { stroke: colour, width, fill: colour, alpha: strong ? 0.12 : 0.06 });
  }

  private overlay(): void {
    const s = getState();
    const g = this.over.getContext('2d')!;
    const o = new Overlay(g, this.view, OVER[this.theme()]);
    o.begin();
    const bad = (this.tool as { bad?: boolean }).bad;
    if (s.hover && !s.selection.includes(s.hover)) this.outline(o, s.hover, o.c.pick, false);
    for (const id of s.selection) this.outline(o, id, bad ? o.c.bad : o.c.pick, true);
    const one = s.selection.length === 1 ? s.project.entities[s.selection[0]!] : null;
    if (one?.kind === 'wall' && !this.press && one.levelId === s.levelId) {
      o.measure(one.a, one.b, formatLength(dist(one.a, one.b), s.project.settings.units), { off: -20, colour: o.c.pick });
    }
    if (one?.kind === 'opening' && !this.press && openingStyle(one.style) && get(s.project, one.wallId, 'wall')) this.openingGaps(o, one.wallId, one.t, one.width, one.id, 1);
    if (this.pointer || s.tool.id === 'select') this.tool.draw?.(o);
  }

  /** Middle of what is shown, for things pasted or added from a panel. */
  centre(): Vec2 {
    return { x: this.view.cx, y: this.view.cy };
  }
}

