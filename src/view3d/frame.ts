import * as THREE from 'three';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js';
import type { HouseContext } from '@/build/house';
import { MeshBuilder } from '@/build/mesh';
import { type Region, bounds, pointInRegion } from '@/geometry/polygon';
import { dist, dot, fromAngle, mad, norm, perp, rad, sub } from '@/geometry/vec';
import type { Beam, Column, Footing, Id, Vec2 } from '@/model/types';
import { imitated } from '@/render/gpu/imitated';
import type { StructureResult } from '@/structure/analyse';
import type { Bend } from '@/structure/bends';
import { type PackedBars, floorHeights, halfSupport } from '@/structure/rebar';
import { Navigator, type Viewer } from './navigate';

export type FrameMode = 'strength' | 'material' | 'bending' | 'movement' | 'bars';
export type Push = 'usual' | 'quakeX' | 'quakeY';

export interface FrameLook {
  mode: FrameMode;
  push: Push;
  walls: boolean;
  slabs: boolean;
  names: boolean;
  /** 0 is what lies in the ground, 1 the ground storey with the floor it carries, and so on. */
  floor: number | null;
  /** Makes the movement larger or smaller than what is easy to see. */
  grow: number;
  swing: boolean;
}

/** Steps of strength used: colours of one hue that darken, and red for what is too much. */
export const BANDS: { upTo: number; colour: string; label: string }[] = [
  { upTo: 0.5, colour: '#9dc8f7', label: 'Up to 50 %' },
  { upTo: 0.8, colour: '#519ced', label: 'Up to 80 %' },
  { upTo: 1.001, colour: '#2370cd', label: 'Up to 100 %' },
  { upTo: Infinity, colour: '#dc3c3d', label: 'Too much' },
];
export const bandOf = (use: number): (typeof BANDS)[number] => BANDS.find((b) => use <= b.upTo)!;

export const COLOURS = { sag: '#257de0', hog: '#f47230', main: '#e76624', ties: '#338ced' };
const RAMP = ['#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac', '#0e3d7e'].map((h) => new THREE.Color(h));
export const RAMP_CSS = 'linear-gradient(to right, #cce3fd, #9dc8f7, #6aabf1, #338ced, #2370cd, #1757ac, #0e3d7e)';
const ramp = (t: number): THREE.Color => {
  const f = Math.min(1, Math.max(0, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(f));
  return RAMP[i]!.clone().lerp(RAMP[i + 1]!, f - i);
};

type P3 = [number, number, number];

/** One member as a box in space, for pointing at it, and with what is needed to draw it. */
interface Part {
  id: Id;
  kind: 'column' | 'beam' | 'footing' | 'slab';
  floor: number;
  use: number;
  name: string;
  steel: boolean;
  /** Start and end of its axis, the two directions across, and its outline across the axis. Plan coordinates, z up. */
  from: P3;
  to: P3;
  a: P3;
  b: P3;
  outline: [number, number][][];
  smooth: boolean;
  /** Share of the full member at which the drawn piece starts and ends. */
  span: [number, number];
  bend?: Bend;
  region?: Region;
  top?: number;
  thick?: number;
  footing?: Footing;
}

const rect = (w: number, lo: number, hi: number): [number, number][] => [[-w / 2, lo], [w / 2, lo], [w / 2, hi], [-w / 2, hi]];

/** Triangles, edges and how they move, gathered for one draw call. */
class Batch {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly moves: [number[], number[], number[]] = [[], [], []];
  readonly idx: number[] = [];
  readonly line: number[] = [];
  readonly lineMoves: [number[], number[], number[]] = [[], [], []];

  vertex(p: P3, n: P3, c: THREE.Color, m: readonly P3[] | null): number {
    this.pos.push(p[0], p[2], -p[1]);
    this.nor.push(n[0], n[2], -n[1]);
    this.col.push(c.r, c.g, c.b);
    for (let k = 0; k < 3; k++) this.moves[k as 0 | 1 | 2].push(...(m ? [m[k]![0], m[k]![2], -m[k]![1]] : [0, 0, 0]));
    return this.pos.length / 3 - 1;
  }

  quad(ps: readonly P3[], n: P3, cs: readonly THREE.Color[], ms: readonly (readonly P3[] | null)[], ns?: readonly P3[]): void {
    const i = ps.map((p, k) => this.vertex(p, ns?.[k] ?? n, cs[k]!, ms[k]!));
    this.idx.push(i[0]!, i[1]!, i[2]!, i[0]!, i[2]!, i[3]!);
  }

  edge(p: P3, q: P3, mp: readonly P3[] | null = null, mq: readonly P3[] | null = null): void {
    this.line.push(p[0], p[2], -p[1], q[0], q[2], -q[1]);
    for (let k = 0; k < 3; k++) for (const m of [mp, mq]) this.lineMoves[k as 0 | 1 | 2].push(...(m ? [m[k]![0], m[k]![2], -m[k]![1]] : [0, 0, 0]));
  }
}

/** Lets a material follow the movement of the frame. */
function moving<T extends THREE.Material>(m: T, sway: { value: THREE.Vector3 }): T {
  m.onBeforeCompile = (s) => {
    s.uniforms.sway = sway;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 moveA;\nattribute vec3 moveB;\nattribute vec3 moveC;\nuniform vec3 sway;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position + moveA * sway.x + moveB * sway.y + moveC * sway.z;');
  };
  return m;
}

interface Label {
  at: THREE.Vector3;
  text: string;
  weight: number;
  tone?: 'bad';
}

const wall = new THREE.Color('#c9c6bf');
const under = new THREE.Color('#b3aea4');
const iron = new THREE.Color('#9a5140');
const pale = new THREE.Color('#aeb7c0');

/** The frame of the house in 3D: how hard every part works, how it bends and moves, and the bars inside it. */
export class FrameView implements Viewer {
  readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  readonly camera = new THREE.PerspectiveCamera(32, 1.5, 0.1, 500);
  readonly software: boolean;
  readonly nav: Navigator;
  onFrame: (dt: number) => boolean = () => false;
  onPick: (id: Id | null) => void = () => undefined;
  onHover: (h: { id: Id; name: string; x: number; y: number } | null) => void = () => undefined;
  private readonly scene = new THREE.Scene();
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1.9);
  private readonly held = new THREE.Group();
  private readonly marksGroup = new THREE.Group();
  private readonly sway = { value: new THREE.Vector3() };
  private readonly still = { value: new THREE.Vector3() };
  private readonly names = document.createElement('canvas');
  private readonly glow = new LineMaterial({ color: 0xe2621b, linewidth: 3, depthTest: true });
  private readonly haze = new LineMaterial({ color: 0xe2621b, linewidth: 2, depthTest: false, transparent: true, opacity: 0.35 });
  private readonly hint = new LineMaterial({ color: 0x4f5862, linewidth: 2, depthTest: true });
  private host: HTMLElement | null = null;
  private watch: ResizeObserver | null = null;
  private parts: Part[] = [];
  private labels: Label[] = [];
  private bars: PackedBars | null = null;
  private ctx: HouseContext | null = null;
  private result: StructureResult | null = null;
  private look: FrameLook = { mode: 'strength', push: 'usual', walls: true, slabs: true, names: false, floor: null, grow: 1, swing: true };
  private picked: Id | null = null;
  private hovered: Id | null = null;
  private raf = 0;
  private last = 0;
  private clock = 0;
  private framed = '';
  private press: { x: number; y: number; button: number; moved: boolean } | null = null;
  /** How many times larger than life the movement is drawn, and the largest real one, m. */
  scale = 1;
  most = 0;

  constructor() {
    const r = this.renderer;
    const gl = r.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    this.software = imitated(String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)));
    r.shadowMap.enabled = !this.software;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    this.sun.castShadow = true;
    const fill = new THREE.DirectionalLight(0xdfe9f5, 0.7);
    fill.position.set(-6, 5, -9);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b2a6, 1.75), this.sun, this.sun.target, fill, this.held, this.marksGroup);
    this.canvas.style.cssText = 'display:block;touch-action:none;outline:none';
    this.names.style.cssText = 'position:absolute;inset:0;pointer-events:none';
    this.nav = new Navigator(this);
    this.canvas.addEventListener('pointerdown', this.down);
    this.canvas.addEventListener('pointermove', this.move);
    this.canvas.addEventListener('pointerup', this.up);
    this.canvas.addEventListener('pointercancel', this.up);
    this.canvas.addEventListener('pointerleave', () => this.hover(null, 0, 0));
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('dblclick', () => this.picked && this.closeUp(this.picked));
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const hit = this.at(e.offsetX, e.offsetY);
      this.nav.zoom(e.deltaMode === 1 ? e.deltaY * 32 : e.deltaY, hit?.point ?? null);
    }, { passive: false });
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => this.rebuild());
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Puts the view on the page, and takes it off again. */
  attach(host: HTMLElement): () => void {
    this.host = host;
    host.append(this.canvas, this.names);
    const size = (): void => {
      const [w, h] = [Math.max(2, host.clientWidth), Math.max(2, host.clientHeight)];
      const ratio = this.software ? 1 : Math.min(2, devicePixelRatio || 1);
      this.renderer.setPixelRatio(ratio);
      this.renderer.setSize(w, h);
      this.names.width = w * (devicePixelRatio || 1);
      this.names.height = h * (devicePixelRatio || 1);
      this.names.style.width = `${w}px`;
      this.names.style.height = `${h}px`;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.invalidate();
    };
    this.watch = new ResizeObserver(size);
    this.watch.observe(host);
    size();
    return () => {
      this.watch?.disconnect();
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.nav.releaseKeys();
      this.canvas.remove();
      this.names.remove();
      this.host = null;
    };
  }

  moved(): void {
    this.invalidate();
  }

  invalidate(): void {
    if (!this.raf && this.host) this.raf = requestAnimationFrame(this.loop);
  }

  cast(): null {
    return null;
  }

  cut(): void {
    // There is no exposure to settle here.
  }

  /** Hands over a design that has been worked out. */
  show(ctx: HouseContext, result: StructureResult, names: Record<Id, string>, bars: PackedBars): void {
    this.ctx = ctx;
    this.result = result;
    this.bars = bars;
    // Without columns there is nothing yet that holds the slabs up, so only the house is shown.
    this.parts = result.columns.length ? partsOf(ctx, result, names) : [];
    this.rebuild();
    const key = `${ctx.project.id}:${this.parts.length > 0}`;
    if (this.framed !== key) {
      this.framed = key;
      this.nav.frame(this.box(), { yaw: 0.62, pitch: 0.42, fast: true });
    }
  }

  setLook(look: FrameLook): void {
    const was = this.look;
    this.look = look;
    if ((Object.keys(look) as (keyof FrameLook)[]).some((k) => k !== 'grow' && k !== 'swing' && look[k] !== was[k])) this.rebuild();
    this.invalidate();
  }

  setPicked(id: Id | null): void {
    if (this.picked === id) return;
    this.picked = id;
    if (this.look.mode === 'bars') this.rebuild();
    this.outline();
    this.invalidate();
  }

  /** Flies to a view from outside. */
  view(from: 'corner' | 'top' | 'front' | 'side'): void {
    const [yaw, pitch] = { corner: [0.62, 0.42], top: [0, 1.53], front: [0, 0.06], side: [Math.PI / 2, 0.06] }[from] as [number, number];
    this.nav.frame(this.box(), { yaw, pitch });
  }

  fit(): void {
    this.nav.frame(this.box());
  }

  closeUp(id: Id): void {
    const p = this.parts.find((q) => q.id === id);
    if (p) this.nav.frame(boxOf([p]).expandByScalar(0.4));
  }

  private box(): THREE.Box3 {
    if (this.parts.length) return boxOf(this.parts.filter((p) => this.visible(p)));
    const box = new THREE.Box3();
    for (const g of this.ctx?.geoms ?? []) for (const r of g.footprint) for (const p of r.outer) box.expandByPoint(three([p.x, p.y, g.level.elevation])).expandByPoint(three([p.x, p.y, g.level.elevation + g.level.height]));
    return box;
  }

  private visible(p: Part): boolean {
    return (this.look.floor === null || p.floor === this.look.floor) && (p.kind !== 'slab' || this.slabsShown());
  }

  private slabsShown(): boolean {
    return this.look.slabs && this.look.mode !== 'bending' && !(this.look.mode === 'movement' && this.look.push === 'usual');
  }

  // ---------- pointer ----------

  private down = (e: PointerEvent): void => {
    this.canvas.setPointerCapture(e.pointerId);
    this.press = { x: e.clientX, y: e.clientY, button: e.button, moved: false };
    this.hover(null, 0, 0);
  };

  private move = (e: PointerEvent): void => {
    const p = this.press;
    if (!p) {
      const hit = this.at(e.offsetX, e.offsetY);
      this.hover(hit?.part ?? null, e.offsetX, e.offsetY);
      return;
    }
    const [dx, dy] = [e.clientX - p.x, e.clientY - p.y];
    if (!p.moved && Math.hypot(dx, dy) < 4) return;
    p.moved = true;
    p.x = e.clientX;
    p.y = e.clientY;
    if (p.button === 0 && !e.shiftKey) this.nav.orbit(dx, dy);
    else this.nav.pan(dx, dy);
  };

  private up = (e: PointerEvent): void => {
    const p = this.press;
    this.press = null;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    if (!p || p.moved || e.type === 'pointercancel' || p.button !== 0) return;
    this.onPick(this.at(e.offsetX, e.offsetY)?.part.id ?? null);
  };

  private hover(p: Part | null, x: number, y: number): void {
    this.canvas.style.cursor = p ? 'pointer' : 'default';
    if (this.hovered !== (p?.id ?? null)) {
      this.hovered = p?.id ?? null;
      this.outline();
      this.invalidate();
    } else if (!p) return;
    this.onHover(p ? { id: p.id, name: p.name, x, y } : null);
  }

  /** The part under a spot of the window. */
  private at(x: number, y: number): { part: Part; point: THREE.Vector3 } | null {
    const el = this.canvas;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2((x / el.clientWidth) * 2 - 1, 1 - (y / el.clientHeight) * 2), this.camera);
    const { origin: o, direction: d } = ray.ray;
    const O: P3 = [o.x, -o.z, o.y];
    const D: P3 = [d.x, -d.z, d.y];
    let best: { part: Part; t: number } | null = null;
    for (const p of this.parts) {
      if (!this.visible(p)) continue;
      const t = p.region ? hitPlate(p, O, D) : hitBox(p, O, D);
      if (t !== null && (!best || t < best.t)) best = { part: p, t };
    }
    return best && { part: best.part, point: o.clone().addScaledVector(d, best.t) };
  }

  // ---------- drawing ----------

  private rebuild(): void {
    clear(this.held);
    this.labels = [];
    const { ctx, result, look } = this;
    if (!ctx || !result) return;
    const dark = document.documentElement.dataset.theme === 'dark';
    const parts = this.parts.filter((p) => this.visible(p));
    const { mode, push } = look;
    const moves = mode === 'movement';
    const which = { usual: 0, quakeX: 1, quakeY: 2 }[push] as 0 | 1 | 2;
    this.most = moves ? this.largest(parts, which) : 0;
    const paint = (p: Part): THREE.Color => {
      if (mode === 'strength') return new THREE.Color(bandOf(p.use).colour);
      if (mode === 'material') return p.steel ? iron : p.kind === 'footing' ? under : wall;
      return pale;
    };
    const solid = new Batch();
    const plates = new Batch();
    const ghost = new Batch();
    for (const p of parts) {
      const c = paint(p);
      if (p.region) plate(plates, p, c, moves ? result.decks.find((d) => d.floor === p.floor) : undefined, moves ? (m) => ramp(m / (this.most || 1)) : undefined, which);
      else if (p.footing) block(solid, p, p.footing, c);
      else member(solid, p, c, moves, moves ? (m) => ramp(m / (this.most || 1)) : undefined, which);
      if (moves && !p.region && !p.footing) for (const o of p.outline) for (const k of o) ghost.edge(place(p, 0, k), place(p, 1, k));
    }
    const see = mode === 'bars' ? 0.1 : mode === 'bending' ? 0.4 : 1;
    this.add(solid, { opacity: see, ink: dark ? 0xdfe5ec : 0x1b2026, lines: mode === 'bars' ? 0.24 : 0.45, shade: see === 1 && !moves });
    this.add(plates, { opacity: mode === 'material' ? 1 : mode === 'bars' ? 0.05 : 0.42, ink: dark ? 0xdfe5ec : 0x1b2026, lines: 0.25, shade: mode === 'material' });
    if (moves) this.held.add(lines(ghost, new THREE.LineBasicMaterial({ color: dark ? 0xaab4bf : 0x4f5862, transparent: true, opacity: 0.35 })));
    if (mode === 'bending') this.diagrams(parts);
    if (mode === 'bars') this.steel(parts);
    if (look.walls && !moves && mode !== 'bars') this.walls(ctx, dark);
    this.ground(ctx, dark);
    if (look.names) for (const p of parts) this.labels.push({ at: middle(p), text: mode === 'strength' ? `${p.name}  ${Math.round(p.use * 100)} %` : p.name, weight: p.kind === 'column' ? 2 : p.kind === 'beam' ? 1 : 0 });
    else if (mode === 'strength') for (const p of parts) if (p.use > 1.001) this.labels.push({ at: middle(p), text: `${p.name}  ${Math.round(p.use * 100)} %`, weight: 5 + p.use, tone: 'bad' });
    this.light();
    this.outline();
    this.invalidate();
  }

  private largest(parts: readonly Part[], which: 0 | 1 | 2): number {
    let most = 0;
    for (const p of parts) {
      const v = p.bend && [p.bend.usual, p.bend.quakeX, p.bend.quakeY][which]!;
      if (v) for (let i = 0; i < v.length; i += 3) most = Math.max(most, which ? Math.hypot(v[i]!, v[i + 1]!) : Math.abs(v[i + 2]!));
    }
    return most;
  }

  private add(b: Batch, o: { opacity: number; ink: number; lines: number; shade: boolean }): void {
    if (b.idx.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      for (const [k, n] of ['moveA', 'moveB', 'moveC'].entries()) g.setAttribute(n, new THREE.Float32BufferAttribute(b.moves[k as 0 | 1 | 2], 3));
      g.setIndex(b.idx);
      const clearish = o.opacity < 1;
      const m = moving(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, transparent: clearish, opacity: o.opacity, depthWrite: !clearish, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), this.sway);
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      mesh.castShadow = o.shade;
      mesh.receiveShadow = o.shade;
      this.held.add(mesh);
    }
    if (b.line.length) this.held.add(lines(b, moving(new THREE.LineBasicMaterial({ color: o.ink, transparent: true, opacity: o.lines }), this.sway)));
  }

  /** Moment lines beside every beam, on the side that is pulled. */
  private diagrams(parts: readonly Part[]): void {
    const beams = parts.filter((p) => p.kind === 'beam');
    const by = new Map(this.result!.beams.map((d) => [d.id, d]));
    const most = Math.max(1, ...beams.flatMap((p) => by.get(p.id)!.forces.usual.moment.map(Math.abs)));
    const k = 0.95 / most;
    const [sag, hog] = [new THREE.Color(COLOURS.sag), new THREE.Color(COLOURS.hog)];
    const fill = new Batch();
    const edge: Record<'sag' | 'hog', Batch> = { sag: new Batch(), hog: new Batch() };
    for (const p of beams) {
      const { forces: f, length } = by.get(p.id)!;
      const [full, start] = fullLine(p);
      const z = p.from[2] + (p.outline[0]![0]![1] + p.outline[0]![2]![1]) / 2;
      const at = (s: number, m: number): P3 => [start[0] + full[0] * (s / length), start[1] + full[1] * (s / length), z - m * k];
      const peak = { up: { m: 0, s: 0 }, down: { m: 0, s: 0 } };
      for (let i = 1; i < f.s.length; i++) {
        let [s0, m0, s1, m1] = [f.s[i - 1]!, f.usual.moment[i - 1]!, f.s[i]!, f.usual.moment[i]!];
        if (m1 > peak.down.m) peak.down = { m: m1, s: s1 };
        if (m1 < peak.up.m) peak.up = { m: m1, s: s1 };
        if (m0 < peak.up.m) peak.up = { m: m0, s: s0 };
        if (s1 - s0 < 1e-6) continue;
        const pieces: [number, number, number, number][] = [];
        if (m0 * m1 < 0) {
          const c = s0 + ((s1 - s0) * m0) / (m0 - m1);
          pieces.push([s0, m0, c, 0]);
          [s0, m0] = [c, 0];
        }
        pieces.push([s0, m0, s1, m1]);
        for (const [a, ma, b, mb] of pieces) {
          const c = ma + mb > 0 ? sag : hog;
          fill.quad([at(a, 0), at(b, 0), at(b, mb), at(a, ma)], [0, 0, 1], [c, c, c, c], [null, null, null, null]);
          edge[ma + mb > 0 ? 'sag' : 'hog'].edge(at(a, ma), at(b, mb));
        }
      }
      for (const q of [peak.down, peak.up]) if (Math.abs(q.m) > most * 0.12) this.labels.push({ at: three(at(q.s, q.m)), text: `${Math.abs(q.m).toFixed(Math.abs(q.m) < 10 ? 1 : 0)} kNm`, weight: Math.abs(q.m) / most });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(fill.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(fill.col, 3));
    g.setIndex(fill.idx);
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false }));
    mesh.renderOrder = 3;
    this.held.add(mesh);
    for (const t of ['sag', 'hog'] as const) this.held.add(thick(edge[t].line, new LineMaterial({ color: COLOURS[t], linewidth: 2 })));
  }

  /** Bars as round rods, with a thin line through each so that they can be seen from far away. */
  private steel(parts: readonly Part[]): void {
    const { bars } = this;
    if (!bars) return;
    const ids = new Set(parts.map((p) => p.id));
    const one = this.picked && bars.members.some((m) => m.id === this.picked) ? this.picked : null;
    const colour = { main: new THREE.Color(COLOURS.main), ties: new THREE.Color(COLOURS.ties) };
    const runs = bars.members.filter((m) => (one ? m.id === one : ids.has(m.id))).flatMap((m) => m.groups);
    const total = runs.reduce((s, g) => s + g.to - g.from, 0);
    if (!total) return;
    const pos = new Float32Array(total * 6);
    const col = new Float32Array(total * 6);
    const rods = this.software && !one ? null : new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, one ? 12 : 6, 1, true), new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.15, side: THREE.DoubleSide }), total);
    const [up, dir, mid, turn, size, matrix] = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Matrix4()];
    let n = 0;
    for (const g of runs) {
      const c = g.shape === 'tie' || g.shape === 'link' || g.shape === 'ring' ? colour.ties : colour.main;
      for (let i = g.from; i < g.to; i++, n++) {
        const o = i * 7;
        const v = bars.pieces;
        const [ax, ay, az, bx, by, bz] = [v[o]!, v[o + 2]!, -v[o + 1]!, v[o + 3]!, v[o + 5]!, -v[o + 4]!];
        pos.set([ax, ay, az, bx, by, bz], n * 6);
        col.set([c.r, c.g, c.b, c.r, c.g, c.b], n * 6);
        if (!rods) continue;
        dir.set(bx - ax, by - ay, bz - az);
        const l = dir.length();
        mid.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
        turn.setFromUnitVectors(up, dir.divideScalar(l || 1));
        rods.setMatrixAt(n, matrix.compose(mid, turn, size.set(v[o + 6]!, l + v[o + 6]! * 0.6, v[o + 6]!)));
        rods.setColorAt(n, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.held.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true })));
    if (rods) {
      rods.frustumCulled = false;
      this.held.add(rods);
    }
  }

  /** The walls as a faint shape, to see where the frame is in the house. */
  private walls(ctx: HouseContext, dark: boolean): void {
    const b = new MeshBuilder();
    const edge = new Batch();
    for (const [i, g] of ctx.geoms.entries()) {
      if (this.look.floor !== null && this.look.floor !== i + 1) continue;
      const lo = g.level.elevation;
      const hi = lo + g.clearHeight;
      for (const r of g.solid) {
        b.plate(r.outer, r.holes, lo, hi - lo);
        for (const ring of [r.outer, ...r.holes]) for (const [k, p] of ring.entries()) {
          const q = ring[(k + 1) % ring.length]!;
          edge.edge([p.x, p.y, lo], [q.x, q.y, lo]);
          edge.edge([p.x, p.y, hi], [q.x, q.y, hi]);
        }
      }
    }
    for (const part of b.isEmpty() ? [] : b.finish()) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(part.positions, 3));
      g.setIndex(new THREE.BufferAttribute(part.indices, 1));
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: dark ? 0xc4ccd4 : 0x5b6570, transparent: true, opacity: (dark ? 0.05 : 0.07) * (this.parts.length ? 1 : 2.2), depthWrite: false }));
      mesh.renderOrder = 2;
      this.held.add(mesh);
    }
    const l = lines(edge, new THREE.LineBasicMaterial({ color: dark ? 0xc4ccd4 : 0x5b6570, transparent: true, opacity: 0.22 }));
    this.held.add(l);
  }

  private ground(ctx: HouseContext, dark: boolean): void {
    const pts = ctx.geoms.flatMap((g) => g.footprint.flatMap((r) => r.outer));
    if (!pts.length) return;
    const b = bounds(pts);
    const [x0, x1, y0, y1] = [Math.floor(b.minX) - 4, Math.ceil(b.maxX) + 4, Math.floor(b.minY) - 4, Math.ceil(b.maxY) + 4];
    const grid = new Batch();
    for (let x = x0; x <= x1; x++) grid.edge([x, y0, 0], [x, y1, 0]);
    for (let y = y0; y <= y1; y++) grid.edge([x0, y, 0], [x1, y, 0]);
    this.held.add(lines(grid, new THREE.LineBasicMaterial({ color: dark ? 0x9aa6b2 : 0x6e7782, transparent: true, opacity: 0.16, depthWrite: false })));
    const flat = new THREE.PlaneGeometry(x1 - x0, y1 - y0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0, -(y0 + y1) / 2);
    const floor = new THREE.Mesh(flat, new THREE.MeshBasicMaterial({ color: dark ? 0x23282d : 0xf4f5f6, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }));
    floor.renderOrder = -2;
    this.held.add(floor);
    if (this.renderer.shadowMap.enabled) {
      const shade = new THREE.Mesh(flat.clone(), new THREE.ShadowMaterial({ opacity: 0.16, depthWrite: false }));
      shade.receiveShadow = true;
      shade.renderOrder = -1;
      this.held.add(shade);
    }
  }

  private light(): void {
    const box = boxOf(this.parts);
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const r = box.getSize(new THREE.Vector3()).length() / 2 + 1;
    this.sun.position.copy(c).add(new THREE.Vector3(0.55, 1.2, 0.8).normalize().multiplyScalar(r * 2));
    this.sun.target.position.copy(c);
    const cam = this.sun.shadow.camera;
    [cam.left, cam.right, cam.top, cam.bottom, cam.near, cam.far] = [-r, r, r, -r, r * 0.5, r * 4];
    cam.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Draws lines around what is picked and what the pointer is on. */
  private outline(): void {
    clear(this.marksGroup, true);
    if (this.look.mode === 'movement') return;
    for (const [id, mats] of [[this.hovered, [this.hint]], [this.picked, this.look.mode === 'bars' ? [this.hint] : [this.glow, this.haze]]] as const) {
      const p = id && this.parts.find((q) => q.id === id);
      if (!p || !this.visible(p)) continue;
      const pts = edgesOf(p).flatMap((q) => [q[0], q[2], -q[1]]);
      for (const m of mats) this.marksGroup.add(thick(pts, m));
    }
  }

  private loop = (t: number): void => {
    this.raf = 0;
    if (!this.host) return;
    const dt = Math.min(0.1, (t - this.last) / 1000 || 0.016);
    this.last = t;
    let again = this.onFrame(dt);
    const { mode, push, grow, swing } = this.look;
    this.scale = this.most > 0 ? (push === 'usual' ? 0.25 : 0.45) / this.most * grow : 1;
    if (mode === 'movement') {
      const live = swing && push !== 'usual';
      if (live) this.clock += dt;
      const k = this.scale * (live ? Math.sin(this.clock * 2.6) : 1);
      this.sway.value.set(push === 'usual' ? k : 0, push === 'quakeX' ? k : 0, push === 'quakeY' ? k : 0);
      again ||= live;
    } else this.sway.value.copy(this.still.value);
    this.renderer.render(this.scene, this.camera);
    this.write();
    if (again) this.invalidate();
  };

  /** Writes the names over the picture, the important ones first, and leaves out those that would cover another. */
  private write(): void {
    const c = this.names.getContext('2d')!;
    const ratio = devicePixelRatio || 1;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    const [w, h] = [this.names.width / ratio, this.names.height / ratio];
    c.clearRect(0, 0, w, h);
    if (!this.labels.length) return;
    const css = getComputedStyle(document.documentElement);
    const [paper, ink, bad, line] = ['--panel', '--ink', '--bad', '--line-2'].map((n) => css.getPropertyValue(n).trim());
    c.font = '500 11px Plex, "Segoe UI", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const v = new THREE.Vector3();
    const spots = this.labels.map((l) => {
      v.copy(l.at).project(this.camera);
      return { l, x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, z: v.z };
    }).filter((s) => s.z < 1 && s.x > 0 && s.x < w && s.y > 0 && s.y < h).sort((a, b) => b.l.weight - a.l.weight || a.z - b.z);
    const taken: [number, number, number, number][] = [];
    for (const { l, x, y } of spots) {
      const half = c.measureText(l.text).width / 2 + 5;
      const box: [number, number, number, number] = [x - half, y - 9, x + half, y + 9];
      if (taken.some((b) => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
      taken.push(box);
      c.globalAlpha = 0.93;
      c.fillStyle = paper!;
      c.strokeStyle = l.tone ? bad! : line!;
      c.beginPath();
      c.roundRect(x - half, y - 8.5, half * 2, 17, 4);
      c.fill();
      c.stroke();
      c.globalAlpha = 1;
      c.fillStyle = l.tone ? bad! : ink!;
      c.fillText(l.text, x, y + 0.5);
    }
  }
}

// ---------- shapes ----------

const three = (p: P3): THREE.Vector3 => new THREE.Vector3(p[0], p[2], -p[1]);

/** Every member with its place in space. */
function partsOf(ctx: HouseContext, r: StructureResult, names: Record<Id, string>): Part[] {
  const { entities } = ctx.project;
  const z = floorHeights(ctx);
  const bends = new Map(r.bends.map((b) => [b.id, b]));
  const standing = new Map<Id, Footing>();
  for (const f of ctx.byKind.footing) for (const c of f.columns ?? []) standing.set(c, f);
  const out: Part[] = [];
  const steelShape = (w: number, lo: number, hi: number, flange: number, web: number): [number, number][][] => [rect(w, lo, lo + flange), rect(w, hi - flange, hi), rect(web, lo + flange, hi - flange)];
  for (const d of r.columns) {
    const c = entities[d.id] as Column | undefined;
    if (!c) continue;
    const li = ctx.levels.findIndex((l) => l.id === c.levelId);
    const f = standing.get(c.id);
    const lo = li ? z[li]! : f ? f.depth - f.founding : z[0]! - 0.9;
    const u = fromAngle(rad(c.rotation));
    const v = perp(u);
    const outline = c.shape === 'round' ? [Array.from({ length: 20 }, (_x, i): [number, number] => [(c.width / 2) * Math.cos((i * Math.PI) / 10), (c.width / 2) * Math.sin((i * Math.PI) / 10)])]
      : c.shape === 'steel' ? steelShape(c.width, -c.depth / 2, c.depth / 2, Math.max(0.009, c.depth * 0.06), Math.max(0.007, c.width * 0.045)) : [rect(c.width, -c.depth / 2, c.depth / 2)];
    out.push({ id: d.id, kind: 'column', floor: li + 1, use: d.use, name: names[d.id] ?? '', steel: c.shape === 'steel', from: [c.position.x, c.position.y, lo], to: [c.position.x, c.position.y, z[li + 1]!], a: [u.x, u.y, 0], b: [v.x, v.y, 0], outline, smooth: c.shape === 'round', span: [0, 1], bend: bends.get(d.id) });
  }
  for (const d of r.beams) {
    const b = entities[d.id] as Beam | undefined;
    if (!b) continue;
    const L = dist(b.a, b.b);
    const u = norm(sub(b.b, b.a));
    const v = perp(u);
    // Stops at the face of what carries it, so that no two surfaces lie in the same place.
    const cut = (p: Vec2): number => {
      const half = halfSupport(ctx, d.floor, p, u);
      if (half !== null) return half;
      const main = r.beams.find((q) => {
        const e = q.floor === d.floor && q.id !== d.id ? (entities[q.id] as Beam | undefined) : undefined;
        if (!e || Math.abs(dot(norm(sub(e.b, e.a)), u)) > 0.8) return false;
        const s = dot(sub(p, e.a), norm(sub(e.b, e.a)));
        return s > -0.05 && s < dist(e.a, e.b) + 0.05 && Math.abs(dot(sub(p, e.a), perp(norm(sub(e.b, e.a))))) < 0.12;
      });
      return main ? main.width / 2 : 0;
    };
    const [i, j] = [Math.min(cut(b.a), L * 0.4), Math.min(cut(b.b), L * 0.4)];
    const top = z[d.floor]!;
    const [p, q] = [mad(b.a, u, i), mad(b.b, u, -j)];
    out.push({
      id: d.id, kind: 'beam', floor: d.floor, use: d.use, name: names[d.id] ?? '', steel: b.shape === 'steel', from: [p.x, p.y, top], to: [q.x, q.y, top], a: [v.x, v.y, 0], b: [0, 0, 1],
      outline: b.shape === 'steel' ? steelShape(b.width, -b.depth, 0, Math.max(0.009, b.depth * 0.045), Math.max(0.007, b.depth * 0.025)) : [rect(b.width, -b.depth, 0)], smooth: false, span: [i / L, 1 - j / L], bend: bends.get(d.id),
    });
  }
  for (const d of r.footings) {
    const f = entities[d.id] as Footing | undefined;
    if (!f) continue;
    const u = fromAngle(rad(f.rotation));
    const v = perp(u);
    out.push({ id: d.id, kind: 'footing', floor: 0, use: d.use, name: names[d.id] ?? '', steel: false, from: [f.position.x, f.position.y, -f.founding], to: [f.position.x, f.position.y, f.depth - f.founding], a: [u.x, u.y, 0], b: [v.x, v.y, 0], outline: [rect(f.width, -f.length / 2, f.length / 2)], smooth: false, span: [0, 1], footing: f });
  }
  for (const d of r.slabs) {
    const e = d.slabId ? entities[d.slabId] : undefined;
    const top = e?.kind === 'slab' && e.use === 'canopy' ? (ctx.levels.find((l) => l.id === e.levelId)?.elevation ?? 0) + (e.top ?? 0) : z[d.floor]!;
    out.push({ id: d.id, kind: 'slab', floor: d.floor, use: d.use, name: names[d.id] ?? '', steel: false, from: [0, 0, 0], to: [0, 0, 1], a: [1, 0, 0], b: [0, 1, 0], outline: [], smooth: false, span: [0, 1], region: d.region, top, thick: d.thickness });
  }
  return out;
}

/** A point of a member: how far along it, and where across. */
const place = (p: Part, t: number, [x, y]: readonly [number, number]): P3 => [0, 1, 2].map((i) => p.from[i]! + (p.to[i]! - p.from[i]!) * t + p.a[i]! * x + p.b[i]! * y) as P3;

/** The whole line of a beam from support to support, of which only a part is drawn. */
function fullLine(p: Part): [P3, P3] {
  const k = 1 / (p.span[1] - p.span[0]);
  const full = [0, 1, 2].map((i) => (p.to[i]! - p.from[i]!) * k) as P3;
  return [full, [0, 1, 2].map((i) => p.from[i]! - full[i]! * p.span[0]) as P3];
}

function moveAt(b: Bend, t: number): P3[] {
  let i = 1;
  while (i < b.at.length - 1 && b.at[i]! < t) i++;
  const [u, v] = [b.at[i - 1]!, b.at[i]!];
  const k = v > u ? Math.min(1, Math.max(0, (t - u) / (v - u))) : 0;
  return [b.usual, b.quakeX, b.quakeY].map((m) => [0, 1, 2].map((j) => m[(i - 1) * 3 + j]! * (1 - k) + m[i * 3 + j]! * k) as P3);
}

const amount = (m: P3, which: 0 | 1 | 2): number => (which ? Math.hypot(m[0], m[1]) : Math.abs(m[2]));

function member(b: Batch, p: Part, c: THREE.Color, moves: boolean, shade: ((m: number) => THREE.Color) | undefined, which: 0 | 1 | 2): void {
  const stops = moves && p.bend ? [p.span[0], ...p.bend.at.filter((t) => t > p.span[0] + 1e-3 && t < p.span[1] - 1e-3), p.span[1]].filter((t, i, l) => !i || t - l[i - 1]! > 1e-6) : [p.span[0], p.span[1]];
  const local = (t: number): number => (t - p.span[0]) / (p.span[1] - p.span[0]);
  const shift = stops.map((t) => (moves && p.bend ? moveAt(p.bend, t) : null));
  const hue = shift.map((m) => (m && shade ? shade(amount(m[which]!, which)) : c));
  const across = (x: number, y: number): P3 => [0, 1, 2].map((i) => p.a[i]! * x + p.b[i]! * y) as P3;
  for (const o of p.outline) {
    for (let k = 0; k < o.length; k++) {
      const [q, r] = [o[k]!, o[(k + 1) % o.length]!];
      const l = Math.hypot(r[0] - q[0], r[1] - q[1]);
      const n = across((r[1] - q[1]) / l, -(r[0] - q[0]) / l);
      const round = (v: readonly [number, number]): P3 => { const s = Math.hypot(v[0], v[1]); return across(v[0] / s, v[1] / s); };
      for (let i = 1; i < stops.length; i++) {
        const [t0, t1] = [local(stops[i - 1]!), local(stops[i]!)];
        b.quad([place(p, t0, q), place(p, t0, r), place(p, t1, r), place(p, t1, q)], n, [hue[i - 1]!, hue[i - 1]!, hue[i]!, hue[i]!], [shift[i - 1]!, shift[i - 1]!, shift[i]!, shift[i]!], p.smooth ? [round(q), round(r), round(r), round(q)] : undefined);
        if (!p.smooth) b.edge(place(p, t0, q), place(p, t1, q), shift[i - 1], shift[i]);
      }
      for (const [t, m] of [[0, shift[0]!], [1, shift[shift.length - 1]!]] as const) b.edge(place(p, t, q), place(p, t, r), m, m);
    }
    for (const end of [0, 1] as const) {
      const n = [0, 1, 2].map((i) => (end ? 1 : -1) * (p.to[i]! - p.from[i]!)) as P3;
      const l = Math.hypot(...n);
      const m = shift[end ? shift.length - 1 : 0]!;
      const first = o.map((q) => b.vertex(place(p, end, q), [n[0] / l, n[1] / l, n[2] / l], hue[end ? hue.length - 1 : 0]!, m));
      for (let k = 2; k < o.length; k++) b.idx.push(first[0]!, first[k - 1]!, first[k]!);
    }
  }
}

function plate(b: Batch, p: Part, c: THREE.Color, deck: StructureResult['decks'][number] | undefined, shade: ((m: number) => THREE.Color) | undefined, which: 0 | 1 | 2): void {
  const r = p.region!;
  const shift = (q: Vec2): P3[] | null => {
    if (!deck) return null;
    const at = (d: readonly [number, number, number]): P3 => [d[0] - d[2] * (q.y - deck.middle.y), d[1] + d[2] * (q.x - deck.middle.x), 0];
    return [[0, 0, 0], at(deck.quakeX), at(deck.quakeY)];
  };
  const contour = r.outer.map((q) => new THREE.Vector2(q.x, q.y));
  const holes = r.holes.map((h) => h.map((q) => new THREE.Vector2(q.x, q.y)));
  const all = [...r.outer, ...r.holes.flat()];
  const faces = THREE.ShapeUtils.triangulateShape(contour, holes);
  for (const [z, n] of [[p.top!, 1], [p.top! - p.thick!, -1]] as const) {
    const at = all.map((q) => { const m = shift(q); return b.vertex([q.x, q.y, z], [0, 0, n], m && shade ? shade(amount(m[which]!, which)) : c, m); });
    for (const f of faces) b.idx.push(at[f[0]!]!, at[f[1]!]!, at[f[2]!]!);
  }
  for (const ring of [r.outer, ...r.holes]) for (const [i, q] of ring.entries()) {
    const s = ring[(i + 1) % ring.length]!;
    const [mq, ms] = [shift(q), shift(s)];
    const [lo, hi] = [p.top! - p.thick!, p.top!];
    const l = dist(q, s) || 1;
    const col = mq && shade ? shade(amount(mq[which]!, which)) : c;
    b.quad([[q.x, q.y, lo], [s.x, s.y, lo], [s.x, s.y, hi], [q.x, q.y, hi]], [(s.y - q.y) / l, -(s.x - q.x) / l, 0], [col, col, col, col], [mq, ms, ms, mq]);
    b.edge([q.x, q.y, hi], [s.x, s.y, hi], mq, ms);
  }
}

/** Footing: a block, or a pad that slopes up to its column. */
function block(b: Batch, p: Part, f: Footing, c: THREE.Color): void {
  const none = [null, null, null, null];
  const cs = [c, c, c, c];
  const h = p.to[2] - p.from[2];
  const low = f.shape === 'pad' ? Math.max(0.15, h * 0.45) / h : 1;
  const o = p.outline[0]!;
  const neck = o.map(([x, y]): [number, number] => [Math.sign(x) * Math.min(0.22, Math.abs(x)), Math.sign(y) * Math.min(0.22, Math.abs(y))]);
  const n = (x: number, y: number, z: number): P3 => { const l = Math.hypot(x, y, z); return [0, 1, 2].map((i) => (p.a[i]! * x + p.b[i]! * y) / l + (i === 2 ? z / l : 0)) as P3; };
  for (let k = 0; k < 4; k++) {
    const [q, r, r2, q2] = [o[k]!, o[(k + 1) % 4]!, neck[(k + 1) % 4]!, neck[k]!];
    const [nx, ny] = [r[1] - q[1], q[0] - r[0]];
    b.quad([place(p, 0, q), place(p, 0, r), place(p, low, r), place(p, low, q)], n(nx, ny, 0), cs, none);
    b.edge(place(p, 0, q), place(p, 0, r));
    b.edge(place(p, low, q), place(p, low, r));
    b.edge(place(p, 0, q), place(p, low, q));
    if (low < 1) {
      b.quad([place(p, low, q), place(p, low, r), place(p, 1, r2), place(p, 1, q2)], n(nx, ny, Math.hypot(nx, ny) * 0.9), cs, none);
      b.edge(place(p, low, q), place(p, 1, q2));
      b.edge(place(p, 1, q2), place(p, 1, r2));
    }
  }
  const cap = low < 1 ? neck : o;
  b.quad(cap.map((q) => place(p, 1, q)), [0, 0, 1], cs, none);
  b.quad(o.map((q) => place(p, 0, q)), [0, 0, -1], cs, none);
}

/** Lines of the box around a part. */
function edgesOf(p: Part): P3[] {
  if (p.region) return [p.region.outer, ...p.region.holes].flatMap((ring) => ring.flatMap((q, i) => { const s = ring[(i + 1) % ring.length]!; return [[q.x, q.y, p.top! + 0.004], [s.x, s.y, p.top! + 0.004]] as P3[]; }));
  const all = p.outline.flat();
  const [x0, x1, y0, y1] = [Math.min(...all.map((q) => q[0])), Math.max(...all.map((q) => q[0])), Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[1]))];
  const o = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] as [number, number][];
  return o.flatMap((q, k) => { const r = o[(k + 1) % 4]!; return [place(p, 0, q), place(p, 0, r), place(p, 1, q), place(p, 1, r), place(p, 0, q), place(p, 1, q)]; });
}

function middle(p: Part): THREE.Vector3 {
  if (!p.region) {
    const y = p.kind === 'beam' ? (p.outline[0]![0]![1] + p.outline[p.outline.length - 1]![2]![1]) / 2 : 0;
    return three(place(p, 0.5, [0, y]));
  }
  // The middle of the ring is outside of an L, so the spot furthest inside is used.
  const b = bounds(p.region.outer);
  let best = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  if (!pointInRegion(best, p.region)) {
    for (let i = 1; i < 8; i++) for (let j = 1; j < 8; j++) {
      const q = { x: b.minX + ((b.maxX - b.minX) * i) / 8, y: b.minY + ((b.maxY - b.minY) * j) / 8 };
      if (pointInRegion(q, p.region)) best = q;
    }
  }
  return new THREE.Vector3(best.x, p.top! + 0.02, -best.y);
}

function boxOf(parts: readonly Part[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const p of parts) for (const q of edgesOf(p)) box.expandByPoint(three(q));
  return box;
}

function hitBox(p: Part, o: P3, d: P3): number | null {
  const all = p.outline.flat();
  const axis = [0, 1, 2].map((i) => p.to[i]! - p.from[i]!) as P3;
  const l = Math.hypot(...axis);
  const rel = [0, 1, 2].map((i) => o[i]! - p.from[i]!) as P3;
  const frame: [P3, number, number][] = [
    [axis.map((x) => x / l) as P3, 0, l],
    [p.a, Math.min(...all.map((q) => q[0])), Math.max(...all.map((q) => q[0]))],
    [p.b, Math.min(...all.map((q) => q[1])), Math.max(...all.map((q) => q[1]))],
  ];
  let [near, far] = [0, Infinity];
  for (const [e, lo, hi] of frame) {
    const s = rel[0] * e[0] + rel[1] * e[1] + rel[2] * e[2];
    const v = d[0] * e[0] + d[1] * e[1] + d[2] * e[2];
    if (Math.abs(v) < 1e-9) {
      if (s < lo || s > hi) return null;
      continue;
    }
    const [t0, t1] = [(lo - s) / v, (hi - s) / v];
    near = Math.max(near, Math.min(t0, t1));
    far = Math.min(far, Math.max(t0, t1));
  }
  return near <= far ? near : null;
}

function hitPlate(p: Part, o: P3, d: P3): number | null {
  const z = d[2] < 0 ? p.top! : p.top! - p.thick!;
  const t = (z - o[2]) / d[2];
  return t > 0 && pointInRegion({ x: o[0] + d[0] * t, y: o[1] + d[1] * t }, p.region!) ? t : null;
}

function lines(b: Batch, m: THREE.Material): THREE.LineSegments {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.line, 3));
  for (const [k, n] of ['moveA', 'moveB', 'moveC'].entries()) g.setAttribute(n, new THREE.Float32BufferAttribute(b.lineMoves[k as 0 | 1 | 2], 3));
  const l = new THREE.LineSegments(g, m);
  l.frustumCulled = false;
  return l;
}

function thick(points: readonly number[], m: LineMaterial): LineSegments2 {
  const l = new LineSegments2(new LineSegmentsGeometry().setPositions(points as number[]), m);
  l.renderOrder = 5;
  l.frustumCulled = false;
  return l;
}

/** Empties a group and hands its memory back. Shared materials stay. */
function clear(g: THREE.Group, keep = false): void {
  for (const o of [...g.children]) {
    g.remove(o);
    const m = o as THREE.Mesh;
    m.geometry?.dispose();
    if (!keep) (m.material as THREE.Material | undefined)?.dispose();
    if (o instanceof THREE.InstancedMesh) o.dispose();
  }
}

let shared: FrameView | null = null;
/** One view for the whole app, so that the camera is where it was left. */
export const frameView = (): FrameView => (shared ??= new FrameView());
export const frameViewIfAny = (): FrameView | null => shared;
