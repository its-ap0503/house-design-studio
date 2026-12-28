import * as THREE from 'three';
import { itemDef } from '@/catalog/items';
import { material } from '@/catalog/materials';
import { openingStyle } from '@/catalog/openings';
import { levelGeom } from '@/geometry/level';
import { dist, dot, norm, norm360, rad, rotate, sub } from '@/geometry/vec';
import { newItem, newOpening } from '@/model/create';
import { get } from '@/model/edit';
import { newId } from '@/model/ids';
import type { Id, Item, Vec2 } from '@/model/types';
import { withGroups } from '@/plan/hit';
import { clings, snapItem, snapOpening } from '@/plan/snap';
import { type PaintTarget, applyMaterial, riders, surfaceAt } from '@/store/actions';
import { type AppState, abort, begin, drag, edit, end, getState, setState, setTool, toast, useStore } from '@/store/store';
import type { LiveView, Picked } from './live';
import type { Navigator } from './navigate';

const plan = (p: readonly [number, number, number] | THREE.Vector3): Vec2 => (p instanceof THREE.Vector3 ? { x: p.x, y: -p.z } : { x: p[0], y: -p[2] });

/** What to do with a click or a drag in the 3D view: select, move, put things down, paint, or turn the camera. */
export class SceneEditor {
  private press: { x: number; y: number; px: number; py: number; button: number; moved: boolean; hit: Picked | null; hold: Hold | null } | null = null;
  private pointer: { x: number; y: number; shift: boolean; alt: boolean } | null = null;
  private raf = 0;
  private ghost: { id: Id; turn: number; mirrored: boolean; hand: boolean } | null = null;
  private hot: Picked | null = null;
  private readonly stop: () => void;
  onMenu: (x: number, y: number, at: Vec2) => void = () => undefined;

  constructor(private readonly host: HTMLElement, private readonly live: LiveView, private readonly nav: Navigator) {
    const el = live.canvas;
    el.tabIndex = 0;
    el.style.outline = 'none';
    el.style.touchAction = 'none';
    el.setAttribute('aria-label', '3D view');
    host.addEventListener('pointerdown', this.down);
    host.addEventListener('pointermove', this.move);
    host.addEventListener('pointerup', this.up);
    host.addEventListener('pointercancel', this.up);
    host.addEventListener('pointerleave', this.leave);
    host.addEventListener('wheel', this.wheel, { passive: false });
    host.addEventListener('dblclick', this.double);
    host.addEventListener('contextmenu', this.noMenu);
    let was = getState();
    this.stop = useStore.subscribe((s) => {
      const before = was;
      was = s;
      this.changed(s, before);
    });
  }

  dispose(): void {
    this.drop();
    this.stop();
    cancelAnimationFrame(this.raf);
    const { host } = this;
    host.removeEventListener('pointerdown', this.down);
    host.removeEventListener('pointermove', this.move);
    host.removeEventListener('pointerup', this.up);
    host.removeEventListener('pointercancel', this.up);
    host.removeEventListener('pointerleave', this.leave);
    host.removeEventListener('wheel', this.wheel);
    host.removeEventListener('dblclick', this.double);
    host.removeEventListener('contextmenu', this.noMenu);
  }

  private changed(s: AppState, was: AppState): void {
    if (s.tool !== was.tool) this.drop();
    // A room's outline would show through every wall, so rooms are only marked once they are selected.
    if (s.selection !== was.selection || s.hover !== was.hover) this.live.mark(s.selection, s.hover && s.project.entities[s.hover]?.kind !== 'room' ? s.hover : null);
  }

  /** Takes the piece that follows the cursor away again. */
  private drop(): void {
    if (this.ghost && getState().gesture) abort();
    this.ghost = null;
  }

  private noMenu = (e: Event): void => e.preventDefault();

  private onCanvas(e: Event): boolean {
    return e.target === this.live.canvas;
  }

  private point(e: MouseEvent): { x: number; y: number; shift: boolean; alt: boolean } {
    return { x: e.clientX, y: e.clientY, shift: e.shiftKey, alt: e.altKey };
  }

  private under(x: number, y: number, skip?: ReadonlySet<Id | null>): Picked | null {
    return this.live.cast(this.live.rayAt(x, y), skip ? { skip: (d) => skip.has(d.entityId) } : {});
  }

  // ---------- pointer ----------

  private down = (e: PointerEvent): void => {
    if (!this.onCanvas(e) || this.press) return;
    this.live.canvas.focus({ preventScroll: true });
    this.live.canvas.setPointerCapture(e.pointerId);
    this.nav.halt();
    const { tool, selection, project } = getState();
    const at = this.point(e);
    let hit: Picked | null = null;
    let hold: Hold | null = null;
    if (e.button === 0 && tool.id === 'select') {
      hit = this.under(at.x, at.y);
      const it = hit?.entityId ? get(project, hit.entityId, 'item') : null;
      if (hit && it && !it.locked && selection.includes(it.id) && this.nav.mode === 'orbit') hold = this.grab(it, hit);
    }
    this.press = { x: at.x, y: at.y, px: at.x, py: at.y, button: e.button, moved: false, hit, hold };
  };

  private move = (e: PointerEvent): void => {
    const at = this.point(e);
    const { press } = this;
    if (press) {
      if (!press.moved && Math.hypot(at.x - press.x, at.y - press.y) < (e.pointerType === 'mouse' ? 4 : 9)) return;
      const first = !press.moved;
      press.moved = true;
      if (press.hold) {
        if (first) begin('Move');
        this.pointer = at;
        this.ask();
        return;
      }
      const dx = at.x - press.px;
      const dy = at.y - press.py;
      press.px = at.x;
      press.py = at.y;
      if (press.button === 0) this.nav.orbit(dx, dy);
      else this.nav.pan(dx, dy);
      this.live.canvas.style.cursor = 'grabbing';
      return;
    }
    if (!this.onCanvas(e)) return this.leave();
    this.pointer = at;
    this.ask();
  };

  /** Looks for what is under the cursor at most once per picture. */
  private ask(): void {
    if (!this.raf) this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (!this.pointer) return;
      if (this.press?.hold) this.carry(this.press.hold, this.pointer);
      else if (!this.press) this.look(this.pointer);
    });
  }

  private look(at: { x: number; y: number; shift: boolean; alt: boolean }): void {
    const { tool } = getState();
    const el = this.live.canvas;
    if (tool.id === 'item') {
      el.style.cursor = 'copy';
      this.place(at);
    } else if (tool.id === 'opening') {
      el.style.cursor = 'crosshair';
      this.insert(at);
    } else {
      const hit = this.under(at.x, at.y);
      this.hot = hit;
      const id = hit?.entityId ?? null;
      const real = id && getState().project.entities[id] ? id : null;
      if (getState().hover !== real) setState({ hover: real });
      el.style.cursor = tool.id === 'paint' ? 'copy' : tool.id !== 'select' ? 'not-allowed' : real && getState().selection.includes(real) && getState().project.entities[real]!.kind === 'item' ? 'move' : 'default';
    }
  }

  private leave = (): void => {
    if (this.press) return;
    this.pointer = null;
    this.hot = null;
    this.drop();
    if (getState().hover) setState({ hover: null });
  };

  private up = (e: PointerEvent): void => {
    const { press } = this;
    this.press = null;
    const at = this.point(e);
    if (this.live.canvas.hasPointerCapture(e.pointerId)) this.live.canvas.releasePointerCapture(e.pointerId);
    this.live.canvas.style.cursor = 'default';
    const { tool } = getState();
    if (!press) {
      // A tile from the library was let go over the picture.
      if (e.type === 'pointerup' && e.button === 0 && tool.id !== 'select' && this.onCanvas(e)) this.use(at);
      return;
    }
    if (press.hold) {
      if (press.moved) return end();
      return this.pick(press.hit, e);
    }
    if (press.moved || e.type === 'pointercancel') return;
    if (press.button === 2) {
      if (tool.id !== 'select') return setTool({ id: 'select' });
      const hit = this.under(at.x, at.y);
      if (hit?.entityId && !getState().selection.includes(hit.entityId)) this.pick(hit, e);
      return this.onMenu(at.x, at.y, hit ? plan(hit.point) : { x: 0, y: 0 });
    }
    if (press.button !== 0) return;
    if (tool.id === 'select') this.pick(press.hit, e);
    else this.use(at);
  };

  private pick(hit: Picked | null, e: MouseEvent): void {
    const { project, selection } = getState();
    let id = hit?.entityId ?? null;
    if (id && !project.entities[id]) id = null;
    // A bare wall or floor stands for the room it belongs to, once the wall itself is already selected.
    if (id && project.entities[id]!.kind === 'wall' && selection.length === 1 && selection[0] === id && hit?.space && project.entities[hit.space]) id = hit.space;
    if (!id) return setState({ selection: [] });
    const all = e.altKey ? [id] : withGroups(project, [id]);
    const add = e.shiftKey || e.ctrlKey;
    setState({
      selection: !add ? all : selection.includes(id) ? selection.filter((q) => !all.includes(q)) : [...selection.filter((q) => project.entities[q]?.kind !== 'room'), ...all],
      levelId: project.entities[id]!.levelId,
    });
  }

  private wheel = (e: WheelEvent): void => {
    if (!this.onCanvas(e)) return;
    e.preventDefault();
    const step = e.deltaMode === 1 ? 32 : 1;
    const hit = this.nav.mode === 'orbit' ? this.under(e.clientX, e.clientY) : null;
    this.nav.zoom(e.deltaY * step * (e.ctrlKey ? 6 : 1), hit ? new THREE.Vector3(...hit.point) : this.live.planeAt(e.clientX, e.clientY, 0));
  };

  private double = (e: MouseEvent): void => {
    if (!this.onCanvas(e) || getState().tool.id !== 'select') return;
    const hit = this.under(e.clientX, e.clientY);
    if (!hit) return;
    if (this.nav.mode === 'walk') return this.nav.goTo(new THREE.Vector3(...hit.point), new THREE.Vector3(...hit.normal));
    if (hit.entityId) this.nav.frame(this.live.box([hit.entityId]));
  };

  // ---------- tools ----------

  private use(at: { x: number; y: number; shift: boolean; alt: boolean }): void {
    const { tool, project } = getState();
    if (tool.id === 'item') {
      this.place(at);
      const g = this.ghost;
      if (!g) return void toast('Point at a floor, a wall or the ground.');
      this.ghost = null;
      end();
      if (at.shift) return;
      setTool({ id: 'select' });
      setState({ selection: [g.id] });
      return;
    }
    if (tool.id === 'opening') {
      this.insert(at);
      if (!this.ghost) return void toast('Doors and windows go into walls. Point at a wall with enough room.');
      this.ghost = null;
      end();
      return;
    }
    if (tool.id === 'paint') {
      const t = this.target(this.under(at.x, at.y), at.shift);
      if (t) edit(`Use ${material(tool.material, project).name.toLowerCase()}`, (p) => applyMaterial(p, t, tool.material));
      return;
    }
    if (tool.id !== 'select') toast('This one is drawn on the plan. Use the plan on the left, or press 2 to see both.');
  }

  /** Surface a click would paint. */
  private target(hit: Picked | null, whole: boolean): PaintTarget | null {
    if (!hit) return null;
    const { project } = getState();
    const room = hit.space ? get(project, hit.space, 'room') : undefined;
    const e = hit.entityId ? project.entities[hit.entityId] : undefined;
    if (hit.cls === 'floor') return room ? { on: 'floor', roomId: room.id } : null;
    if (hit.cls === 'ceiling') return room ? { on: 'ceiling', roomId: room.id } : null;
    if (e?.kind === 'wall') {
      if (room && whole) return { on: 'walls', roomId: room.id };
      if (room?.dado && hit.point[1] - project.levels.find((l) => l.id === room.levelId)!.elevation < room.dado) return { on: 'dado', roomId: room.id };
      if (room?.accent && room.accentWalls?.includes(e.id)) return { on: 'accent', roomId: room.id };
      return hit.side === 'left' || hit.side === 'right' ? { on: 'face', wallId: e.id, side: hit.side } : null;
    }
    if (e && (e.kind === 'item' || e.kind === 'opening') && hit.slot) return { on: 'part', id: e.id, slot: hit.slot };
    return e ? { on: 'entity', id: e.id } : null;
  }

  /** Floor a point in the picture belongs to. */
  private levelOf(hit: Picked): Id {
    const { project, levelId } = getState();
    if (hit.levelId && project.levels.some((l) => l.id === hit.levelId)) return hit.levelId;
    const under = project.levels.filter((l) => l.elevation <= hit.point[1] + 0.3).sort((a, b) => b.elevation - a.elevation)[0];
    return (under ?? project.levels[0])?.id ?? levelId;
  }

  /** The piece in hand follows the cursor over floors, walls and tables. */
  private place(at: { x: number; y: number; alt: boolean }): void {
    const { tool, prefs, gesture } = getState();
    if (tool.id !== 'item') return;
    const def = itemDef(tool.type);
    const hit = this.under(at.x, at.y, this.ghost ? new Set([this.ghost.id]) : undefined);
    if (!hit) return this.drop();
    this.ghost ??= { id: newId('i'), turn: 0, mirrored: false, hand: false };
    const g = this.ghost;
    const base = gesture?.base ?? getState().project;
    const levelId = this.levelOf(hit);
    const spot = plan(hit.point);
    // Pointing at a wall means standing in front of it.
    const wallish = Math.abs(hit.normal[1]) < 0.5;
    const free = wallish ? { x: spot.x + hit.normal[0] * 0.12, y: spot.y - hit.normal[2] * 0.12 } : spot;
    const it = newItem(levelId, tool.type, free, g.turn, { size: tool.size, options: tool.options, materials: tool.materials });
    it.id = g.id;
    const s = snapItem(base, levelId, it, free, { tol: 0.18, grid: prefs.plan.snap ? base.settings.grid : 0, turn: true, off: at.alt || !prefs.plan.snap });
    if (s.wall && clings(tool.type)) g.turn = s.rotation;
    it.position = s.position;
    it.rotation = s.rotation;
    if (g.mirrored) it.mirrored = true;
    if (def?.mount === 'wall' && wallish) it.z = this.hang(it, hit.point[1], levelId);
    if (def?.mount === 'surface') it.z = surfaceAt(base, levelId, s.position) || it.z;
    if (!gesture) begin(`Add ${def?.name.toLowerCase() ?? 'piece'}`);
    drag((p) => { p.entities[it.id] = it; });
  }

  private hang(it: Pick<Item, 'size' | 'z'>, y: number, levelId: Id): number {
    const { project } = getState();
    const lg = levelGeom(project, levelId);
    return Math.round(Math.max(0, Math.min(lg.clearHeight - it.size[2], y - lg.level.elevation - it.size[2] / 2)) * 20) / 20;
  }

  /** The door or window in hand cuts itself into the wall under the cursor. */
  private insert(at: { x: number; y: number; alt: boolean }): void {
    const { tool, prefs, gesture } = getState();
    if (tool.id !== 'opening') return;
    const base = gesture?.base ?? getState().project;
    const hit = this.under(at.x, at.y, this.ghost ? new Set([this.ghost.id]) : undefined);
    const held = this.ghost && hit && !hit.entityId ? null : hit;
    const w = held?.entityId ? get(base, held.entityId, 'wall') : undefined;
    if (!w || !held || w.role === 'divider' || w.role === 'parapet') {
      // Looking through the hole that was just cut: keep it where it is.
      if (this.ghost && hit && this.throughOwnHole(at)) return;
      return this.drop();
    }
    this.ghost ??= { id: newId('o'), turn: 0, mirrored: false, hand: false };
    const dir = norm(sub(w.b, w.a));
    const st = openingStyle(tool.style);
    const s = snapOpening(base, w.id, dot(sub(plan(held.point), w.a), dir), st.width, { tol: 0.12, grid: prefs.plan.snap ? base.settings.grid : 0, off: at.alt || !prefs.plan.snap });
    if (!s.fits) return this.drop();
    const n = { x: -dir.y, y: dir.x };
    const left = held.normal[0] * n.x - held.normal[2] * n.y > 0;
    const o = newOpening(w, s.t, tool.style, { ...(left ? { flipSide: true } : {}), ...(this.ghost.hand ? { flipHand: true } : {}) });
    o.id = this.ghost.id;
    if (!gesture) begin(`Add ${st.type === 'window' ? 'window' : 'door'}`);
    drag((p) => { p.entities[o.id] = o; });
  }

  private throughOwnHole(at: { x: number; y: number }): boolean {
    const { project } = getState();
    const o = this.ghost && get(project, this.ghost.id, 'opening');
    const w = o && get(project, o.wallId, 'wall');
    const l = w && project.levels.find((q) => q.id === w.levelId);
    if (!o || !w || !l) return false;
    const dir = norm(sub(w.b, w.a));
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(-dir.y, 0, -dir.x), new THREE.Vector3(w.a.x, 0, -w.a.y));
    const p = this.live.rayAt(at.x, at.y).intersectPlane(plane, new THREE.Vector3());
    if (!p) return false;
    const t = dot(sub(plan(p), w.a), dir);
    const y = p.y - l.elevation;
    return Math.abs(t - o.t) < o.width / 2 + 0.05 && y > o.sill - 0.05 && y < o.sill + o.height + 0.05;
  }

  // ---------- moving ----------

  private grab(it: Item, hit: Picked): Hold {
    const { project, selection } = getState();
    const ids = selection.filter((id) => project.entities[id]?.kind === 'item' && !project.entities[id]!.locked);
    return { id: it.id, ids: [...new Set([...ids, ...riders(project, ids)])], y: hit.point[1], off: sub(it.position, plan(hit.point)), wall: itemDef(it.type)?.mount === 'wall', dz: it.z + it.size[2] / 2 - (hit.point[1] - (project.levels.find((l) => l.id === it.levelId)?.elevation ?? 0)) };
  }

  private carry(h: Hold, at: { x: number; y: number; shift: boolean; alt: boolean }): void {
    const { gesture, prefs } = getState();
    if (!gesture) return;
    const { base } = gesture;
    const it = get(base, h.id, 'item')!;
    const opt = { tol: 0.15, grid: prefs.plan.snap ? base.settings.grid : 0, off: at.alt || !prefs.plan.snap, ignore: new Set(h.ids) };
    let q: Vec2 | null = null;
    let z = it.z;
    if (h.wall) {
      const hit = this.under(at.x, at.y, new Set(h.ids));
      if (hit && Math.abs(hit.normal[1]) < 0.5) {
        q = { x: hit.point[0] + hit.normal[0] * 0.05, y: -hit.point[2] - hit.normal[2] * 0.05 };
        z = this.hang(it, hit.point[1] + h.dz, it.levelId);
      }
    }
    if (!q) {
      const p = this.live.planeAt(at.x, at.y, h.y);
      if (!p || p.distanceTo(this.live.camera.position) > 150) return;
      const s = plan(p);
      q = { x: s.x + h.off.x, y: s.y + h.off.y };
    }
    const s = snapItem(base, it.levelId, it, q, { ...opt, turn: dist(q, it.position) > 0.6 || h.wall });
    const by = s.rotation - it.rotation;
    drag((d) => {
      for (const id of h.ids) {
        const was = base.entities[id];
        const now = get(d, id, 'item');
        if (was?.kind !== 'item' || !now) continue;
        const o = rotate(sub(was.position, it.position), rad(by));
        now.position = { x: s.position.x + o.x, y: s.position.y + o.y };
        now.rotation = norm360(was.rotation + by);
        if (id === h.id && h.wall) now.z = z;
        if (id === h.id && itemDef(it.type)?.mount === 'surface') now.z = surfaceAt(base, it.levelId, s.position, id) || was.z;
      }
    });
  }

  // ---------- keys ----------

  /** Keys that belong to the piece in hand. Returns true when it used one. */
  key(e: KeyboardEvent): boolean {
    const { tool } = getState();
    if (e.ctrlKey || e.metaKey || (tool.id !== 'item' && tool.id !== 'opening') || !this.ghost) return false;
    const k = e.key.toLowerCase();
    if (k === 'r' || e.code === 'Space') {
      this.ghost.turn = norm360(this.ghost.turn + (e.shiftKey ? -90 : 90));
      this.ghost.hand = !this.ghost.hand;
    } else if (k === 'm') this.ghost.mirrored = !this.ghost.mirrored;
    else return false;
    this.ask();
    return true;
  }

  escape(): boolean {
    if (this.press?.hold && this.press.moved) {
      this.press = null;
      abort();
      return true;
    }
    return false;
  }

  /** Name and finish of what is under the cursor, for the status bar. */
  get pointed(): Picked | null {
    return this.hot;
  }
}

/** A piece being dragged. */
interface Hold {
  id: Id;
  ids: Id[];
  /** Height of the plane it slides on. */
  y: number;
  off: Vec2;
  wall: boolean;
  dz: number;
}
