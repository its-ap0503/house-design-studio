import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { type HouseContext, HouseBuilder, openingSides } from '@/build/house';
import { buildItem } from '@/build/items';
import type { MeshPart } from '@/build/mesh';
import type { BuiltInstance, BuiltPart, Chunk, PartClass } from '@/build/parts';
import { buildSite } from '@/build/site';
import { material } from '@/catalog/materials';
import { type LevelGeom, openPlan } from '@/geometry/level';
import { bounds } from '@/geometry/polygon';
import type { CameraView, Id, MaterialRef, Project, Vec3 } from '@/model/types';
import { type Glow, glowOf } from '@/render/glow';
import { imitated } from '@/render/gpu/imitated';
import { LID, packScene, roomKeyAt, zonesOf } from '@/render/pack';
import type { Sky } from '@/render/sky';
import { straighten } from '@/render/lens';
import { type Grade, LOOKS, WARM, autoExposure, autoLook } from '@/render/tonemap';
import { type Frame, Tracer } from '@/render/tracer';
import { type Grid, bakeGrids, bakeReflection, blurred, lightGrids, reflections, skyTexture } from './light';
import { MaterialShop, type RoomLight } from './materials';
import { finalPass, meterPass, occlusionPass, runPass } from './passes';
import { skyPicture, textureFor } from './textures';

export interface Picked {
  entityId: Id | null;
  levelId: Id | null;
  cls: PartClass;
  point: Vec3;
  normal: Vec3;
  distance: number;
  /** Material under the cursor, and the slot it fills on furniture. */
  material: MaterialRef;
  slot?: string;
  space?: string;
  side?: BuiltPart['side'];
}

export interface LiveOptions {
  mode: 'house' | 'floor' | 'walk';
  levelId: Id;
  refine: boolean;
  quality: 'light' | 'balanced' | 'high';
  shadows: boolean;
  structure: boolean;
}

export interface LiveStatus {
  /** What the light engine is doing. */
  stage: 'idle' | 'light' | 'photo' | 'done';
  samples: number;
  limit: number;
}

interface Range {
  from: number;
  to: number;
  part: BuiltPart;
}

interface Drawn {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  cls: PartClass;
  levelId: Id | null;
  ranges?: Range[];
  inst?: BuiltInstance;
  slot?: string;
  /** For doors and windows: which side of the wall the camera is on decides which room's light they show. */
  sides?: { point: THREE.Vector3; normal: THREE.Vector3; left: THREE.Material; right: THREE.Material };
}

interface Group {
  drawn: Drawn[];
  shared: MeshPart[];
}

const CLEAR = new Set<PartClass>(['water', 'light']);
const PHOTO_LIMIT = 320;
/** From here on the picture is worth the better cleaner. */
const WELL_AT = 64;
/** How long the last picture stays after a jump at most, ms: while there is no sky yet, and while the brightness is being measured. */
const PATIENCE = { sky: 1200, light: 6000 };

/** The live 3D picture of the house. One instance serves the whole app, so that nothing is rebuilt when views change. */
export class LiveView {
  readonly renderer: THREE.WebGLRenderer;
  readonly camera = new THREE.PerspectiveCamera(50, 1.5, 0.08, 700);
  readonly overlay = new THREE.Scene();
  readonly materials = new MaterialShop();
  readonly software: boolean;
  readonly gpuName: string;
  protected readonly scene = new THREE.Scene();
  private readonly sun = new THREE.DirectionalLight(0xffffff, 1);
  protected readonly pmrem: THREE.PMREMGenerator;
  private readonly builder = new HouseBuilder(buildItem, buildSite);
  private readonly groups = new Map<Chunk, Group>();
  private readonly geometry = new Map<MeshPart, { geo: THREE.BufferGeometry; users: number }>();
  private readonly trees = new WeakMap<THREE.BufferGeometry, MeshBVH>();
  protected chunks: Chunk[] = [];
  protected ctx: HouseContext | null = null;
  protected project: Project | null = null;
  protected options: LiveOptions = { mode: 'house', levelId: '', refine: true, quality: 'balanced', shadows: true, structure: false };

  private hdr: THREE.WebGLRenderTarget;
  private shade: THREE.WebGLRenderTarget;
  private mask: THREE.WebGLRenderTarget;
  private meter = new THREE.WebGLRenderTarget(48, 27, { type: THREE.FloatType, depthBuffer: false });
  private readonly occlusion = occlusionPass();
  private readonly final = finalPass();
  private readonly metering = meterPass();
  private readonly maskScene = new THREE.Scene();
  private readonly maskPick = new THREE.MeshBasicMaterial({ color: 0xff0000, depthTest: false, side: THREE.DoubleSide, toneMapped: false });
  private readonly maskHover = new THREE.MeshBasicMaterial({ color: 0x00ff00, depthTest: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending });
  private marked: { pick: Id[]; hover: Id | null } = { pick: [], hover: null };

  protected sky: Sky | null = null;
  private skyKey = '';
  private skyShown = '';
  private skyMap: THREE.DataTexture | null = null;
  protected skyEnv: THREE.Texture | null = null;

  protected exposure = 0;
  /** 0 when the camera is outside, 1 when it is in a room. */
  protected indoors = 0;
  protected wanted: number | null = null;
  private metered = 0;
  /** Whether the light has changed since the brightness was measured. */
  private relit = false;
  private jumped = performance.now();
  private patience: ReturnType<typeof setTimeout> | undefined;
  private dirty = true;
  private raf = 0;
  private width = 2;
  private height = 2;
  private ratio = 1;
  private bounds = new THREE.Box3();

  private tracer: Tracer | null = null;
  private starting: Promise<Tracer | null> | null = null;
  private turn = 0;
  private sceneStale = true;
  private lightStale = true;
  /** Rooms that have yet to get their reflections in the light there is. */
  private dull: Grid[] = [];
  /** The light that reflections were last worked out in, and what those of the outdoors show. */
  private lit = '';
  private outdoors = '';
  private timer: ReturnType<typeof setTimeout> | undefined;
  private photo: THREE.DataTexture | null = null;
  private photoMix = 0;
  private photoOn = false;
  private paused = 0;
  private working: Promise<void> = Promise.resolve();
  /** Keeps walls upright, as a finished picture does. */
  private upright = false;
  /** How the picture that is being set up will be developed. */
  private grade: Grade | null = null;
  status: LiveStatus = { stage: 'idle', samples: 0, limit: PHOTO_LIMIT };
  onStatus: (s: LiveStatus) => void = () => undefined;
  /** Called before every picture, for things that move with the camera. */
  onFrame: (dt: number) => boolean = () => false;
  /** Called after every picture, for buttons that float beside things in the view. */
  readonly after = new Set<() => void>();

  constructor() {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', alpha: true, stencil: false });
    const r = this.renderer;
    r.toneMapping = THREE.NoToneMapping;
    r.outputColorSpace = THREE.LinearSRGBColorSpace;
    r.autoClear = false;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;
    r.info.autoReset = true;
    const gl = r.getContext();
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    this.gpuName = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    this.software = imitated(this.gpuName);
    this.materials.anisotropy = this.software ? 1 : Math.min(8, r.capabilities.getMaxAnisotropy());
    if (this.software) this.materials.size = 256;
    this.materials.onChange = () => this.invalidate();
    this.pmrem = new THREE.PMREMGenerator(r);
    this.hdr = this.target(2, 2);
    this.shade = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false });
    this.mask = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);
    this.canvas.style.display = 'block';
    this.canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    this.canvas.addEventListener('webglcontextrestored', () => this.invalidate());
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  get context(): HouseContext | null {
    return this.ctx;
  }

  private target(w: number, h: number): THREE.WebGLRenderTarget {
    const depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    return new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.options.quality === 'light' ? 0 : 4, depthTexture });
  }

  // ---------- project ----------

  setProject(p: Project, moving = false): void {
    if (p === this.project) return;
    const before = this.project;
    this.project = p;
    // Another house: its rooms may go by the same names, but their light is their own.
    if (before && before.id !== p.id) this.materials.forget(this.skyEnv);
    const { chunks, ctx } = this.builder.build(p);
    this.ctx = ctx;
    const next = new Set(chunks);
    for (const [c, g] of this.groups) {
      if (next.has(c) && before?.materials === p.materials && before?.settings.lamps === p.settings.lamps) continue;
      this.drop(g);
      this.groups.delete(c);
    }
    for (const c of chunks) if (!this.groups.has(c)) this.groups.set(c, this.raise(c));
    this.chunks = chunks;
    this.refreshVisibility();
    this.mark(this.marked.pick, this.marked.hover);
    this.updateSky();
    this.renderer.shadowMap.needsUpdate = true;
    this.disturb(true, moving ? 900 : 350);
    if (this.groups.size && Math.random() < 0.08) this.sweep();
  }

  private sweep(): void {
    const used = new Set<THREE.Material>();
    for (const g of this.groups.values()) for (const d of g.drawn) {
      used.add(d.mesh.material);
      if (d.sides) used.add(d.sides.left).add(d.sides.right);
    }
    this.materials.sweep(used);
  }

  private shareGeometry(p: MeshPart): THREE.BufferGeometry {
    let g = this.geometry.get(p);
    if (!g) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(p.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(p.normals, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(p.uvs, 2));
      geo.setIndex(new THREE.BufferAttribute(p.indices, 1));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      g = { geo, users: 0 };
      this.geometry.set(p, g);
    }
    g.users++;
    return g.geo;
  }

  private drop(g: Group): void {
    for (const d of g.drawn) {
      this.scene.remove(d.mesh);
      if (d.ranges && d.ranges.length > 1) d.mesh.geometry.dispose();
    }
    for (const p of g.shared) {
      const s = this.geometry.get(p);
      if (s && --s.users <= 0) {
        s.geo.dispose();
        this.geometry.delete(p);
      }
    }
  }

  private raise(c: Chunk): Group {
    const project = this.project!;
    const ctx = this.ctx!;
    const zones = zonesOf(ctx);
    const roomOf = (space: string | undefined): string => (space && zones.has(space) ? space : '');
    const out: Group = { drawn: [], shared: [] };
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, d: Omit<Drawn, 'mesh'>, matrix?: number[]): void => {
      const mesh = new THREE.Mesh(geo, mat);
      if (matrix) {
        mesh.matrix.fromArray(matrix);
        if (mesh.matrix.determinant() < 0) mesh.userData.flipped = true;
      }
      mesh.matrixAutoUpdate = false;
      mesh.matrixWorldAutoUpdate = false;
      mesh.matrixWorld.copy(mesh.matrix);
      const see = mat as THREE.MeshPhysicalMaterial;
      mesh.castShadow = !see.transparent && !CLEAR.has(d.cls) && d.cls !== 'site';
      mesh.receiveShadow = !see.transparent;
      mesh.renderOrder = see.transparent ? 2 : 0;
      this.scene.add(mesh);
      out.drawn.push({ ...d, mesh });
    };

    // Surfaces that look the same and face the same room are drawn together.
    const glows = this.glows(c);
    const batches = new Map<string, { parts: BuiltPart[]; mat: THREE.Material }>();
    for (const p of c.parts) {
      const v = p.mesh.positions;
      const outdoors = p.cls === 'roof' || p.cls === 'site' || p.cls === 'slab' || p.cls === 'water' || p.cls === 'context';
      const room = p.space !== undefined ? roomOf(p.space) : outdoors ? '' : this.nearRoom(p.levelId, v);
      const mat = this.materials.get(project, p.material, room, glows(p.entityId)(p.material));
      const key = `${mat.id}|${p.cls}|${p.levelId}`;
      const b = batches.get(key);
      if (b) b.parts.push(p);
      else batches.set(key, { parts: [p], mat });
    }
    for (const { parts, mat } of batches.values()) {
      const [first] = parts;
      if (parts.length === 1) {
        out.shared.push(first!.mesh);
        add(this.shareGeometry(first!.mesh), mat, { cls: first!.cls, levelId: first!.levelId, ranges: [{ from: 0, to: first!.mesh.indices.length / 3, part: first! }] });
      } else {
        const { geo, ranges } = merge(parts);
        add(geo, mat, { cls: first!.cls, levelId: first!.levelId, ranges });
      }
    }
    for (const inst of c.instances) {
      const opening = inst.cls === 'opening' ? this.openingRooms(inst, roomOf) : null;
      const room = opening ? '' : inst.cls === 'context' ? '' : roomKeyAt(ctx, inst.levelId, inst.matrix[12]!, inst.matrix[14]!, inst.matrix[13]!);
      const refs = inst.parts.map((p) => inst.materials[p.slot] ?? 'plastic-white');
      const lights = c.lights.filter((l) => l.entityId === inst.entityId);
      const glow = glowOf(project, inst.parts.map((part, i) => ({ part, ref: refs[i]! })), lights.length ? lights.reduce((s, l) => s + l.lumens, 0) : null, lights[0]?.kelvin ?? 3000, project.settings.lamps && (!lights.length || lights.some((l) => l.on)), {});
      inst.parts.forEach((p, i) => {
        out.shared.push(p);
        const g = glow(refs[i]!);
        const mat = this.materials.get(project, refs[i]!, opening?.left ?? room, g);
        const sides = opening && opening.left !== opening.right ? { point: opening.point, normal: opening.normal, left: mat, right: this.materials.get(project, refs[i]!, opening.right, g) } : undefined;
        add(this.shareGeometry(p), mat, { cls: inst.cls, levelId: inst.levelId, inst, slot: p.slot, sides }, inst.matrix);
      });
    }
    return out;
  }

  /** Room a small indoor surface belongs to. Door sills lie inside the wall, so look a little to each side as well. */
  private nearRoom(levelId: Id | null, v: Float32Array): string {
    let x = 0;
    let z = 0;
    const n = v.length / 3;
    for (let i = 0; i < v.length; i += 3) {
      x += v[i]! / n;
      z += v[i + 2]! / n;
    }
    for (const [dx, dz] of [[0, 0], [0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]] as const) {
      const r = roomKeyAt(this.ctx!, levelId, x + dx, z + dz);
      if (r) return r;
    }
    return '';
  }

  private glows(c: Chunk): (id: Id | null) => Glow {
    const made = new Map<Id | null, Glow>();
    const project = this.project!;
    return (id) => {
      let g = made.get(id);
      if (!g) {
        const parts = c.parts.filter((p) => p.entityId === id && material(p.material, project).emission);
        const lights = c.lights.filter((l) => l.entityId === id);
        const on = project.settings.lamps && (!lights.length || lights.some((l) => l.on));
        g = glowOf(project, parts.map((p) => ({ part: p.mesh, ref: p.material })), lights.length ? lights.reduce((s, l) => s + l.lumens, 0) : null, lights[0]?.kelvin ?? 3000, on, {});
        made.set(id, g);
      }
      return g;
    };
  }

  private openingRooms(inst: BuiltInstance, roomOf: (s: string) => string): { left: string; right: string; point: THREE.Vector3; normal: THREE.Vector3 } | null {
    const o = this.project!.entities[inst.entityId ?? ''];
    if (o?.kind !== 'opening') return null;
    const g = this.ctx!.geoms.find((q) => q.level.id === o.levelId);
    const w = g?.walls.get(o.wallId);
    if (!g || !w) return null;
    const s = openingSides(g, w, o);
    return { left: roomOf(s.left), right: roomOf(s.right), point: new THREE.Vector3(w.wall.a.x, 0, -w.wall.a.y), normal: new THREE.Vector3(w.normal.x, 0, -w.normal.y) };
  }

  // ---------- options, sky and visibility ----------

  setOptions(o: Partial<LiveOptions>): void {
    const was = this.options;
    const now = { ...was, ...o };
    if (JSON.stringify(was) === JSON.stringify(now)) return;
    this.options = now;
    if (now.quality !== was.quality) {
      if (!this.software) this.materials.resize(now.quality === 'high' ? 1024 : 512);
      this.resize(this.width, this.height, this.ratio, true);
    }
    const looks = was.mode === 'floor' || now.mode === 'floor' ? was.mode !== now.mode || was.levelId !== now.levelId : false;
    if (looks || now.structure !== was.structure) {
      this.refreshVisibility();
      this.disturb(true, 150);
    } else if (now.refine !== was.refine) this.disturb(false, 50);
    if (now.shadows !== was.shadows) this.sun.castShadow = now.shadows;
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  }

  protected cutIndex(): number {
    if (this.options.mode !== 'floor' || !this.ctx) return Infinity;
    const i = this.ctx.levels.findIndex((l) => l.id === this.options.levelId);
    return i < 0 ? Infinity : i;
  }

  private refreshVisibility(): void {
    if (!this.ctx) return;
    const cut = this.cutIndex();
    const index = new Map(this.ctx.levels.map((l, i) => [l.id, i]));
    this.bounds.makeEmpty();
    const box = new THREE.Box3();
    for (const g of this.groups.values()) for (const d of g.drawn) {
      const i = index.get(d.levelId ?? '') ?? 0;
      let on = i <= cut && !(cut < Infinity && (d.cls === 'context' || d.cls === 'roof' || (i === cut && LID.has(d.cls))));
      if (d.cls === 'structure' && !this.options.structure) on = false;
      d.mesh.visible = on;
      if (on && d.cls !== 'context' && d.cls !== 'site') {
        box.copy(d.mesh.geometry.boundingBox!).applyMatrix4(d.mesh.matrixWorld);
        this.bounds.union(box);
      }
    }
    this.fitSun();
  }

  private fitSun(): void {
    const b = this.bounds.isEmpty() ? new THREE.Box3(new THREE.Vector3(-8, 0, -8), new THREE.Vector3(8, 6, 8)) : this.bounds.clone();
    const c = b.getCenter(new THREE.Vector3());
    const radius = Math.min(45, b.getSize(new THREE.Vector3()).length() / 2 + 4);
    const dir = this.sky ? new THREE.Vector3(...this.sky.sunDir) : new THREE.Vector3(0.4, 0.8, 0.4);
    this.sun.position.copy(c).addScaledVector(dir, radius * 2.5);
    this.sun.target.position.copy(c);
    this.sun.target.updateMatrixWorld();
    const s = this.sun.shadow;
    const cam = s.camera;
    cam.left = cam.bottom = -radius;
    cam.right = cam.top = radius;
    cam.near = 0.5;
    cam.far = radius * 5;
    cam.updateProjectionMatrix();
    const size = this.software ? 1024 : this.options.quality === 'high' ? 4096 : 2048;
    if (s.mapSize.x !== size) {
      s.mapSize.set(size, size);
      s.map?.dispose();
      s.map = null;
    }
    s.radius = 2;
    this.renderer.shadowMap.needsUpdate = true;
  }

  protected updateSky(): void {
    const s = this.project!.settings;
    const opts = { kind: s.sky, lat: s.place.lat, north: s.north, sun: s.sun, width: 1024 };
    const key = JSON.stringify(opts);
    if (key === this.skyKey) return;
    this.skyKey = key;
    void skyPicture(opts).then((sky) => {
      if (this.skyKey !== key) return;
      this.skyShown = key;
      this.wear(sky);
      this.disturb(true, 60);
    });
  }

  /** Whether the light and the brightness of the view are worked out. */
  get settled(): boolean {
    return !this.lightStale && (this.software || !this.dull.length) && this.wanted !== null;
  }

  /** Whether the sky that was asked for last is there. */
  get skyThere(): boolean {
    return this.skyShown === this.skyKey;
  }

  /** Puts a sky over the house, with its sun. */
  protected wear(sky: Sky): void {
    this.sky = sky;
    this.skyMap?.dispose();
    this.skyMap = skyTexture(sky);
    this.scene.background = this.skyMap;
    this.sun.color.setRGB(...sky.sunE);
    this.sun.castShadow = this.options.shadows && sky.sunE[0] + sky.sunE[1] > 0;
    this.fitSun();
    this.mirror();
    // A first guess for the moment until the brightness has been measured. Most views are of a sunny day.
    if (this.wanted === null && sky.sunE[0] + sky.sunE[1] > 0 && !this.inRoom()) this.exposure = -3.8;
  }

  /**
   * What glass and metal outdoors reflect: the sky, and under it the land, the road and the neighbours. The house is left out, because its walls look away from it.
   * With the sky alone every window would be as bright as the horizon.
   */
  private mirror(): void {
    if (!this.skyMap) return;
    const was = this.skyEnv;
    const old = this.materials.roomLight('');
    const drawn = [...this.groups.values()].flatMap((g) => g.drawn);
    // Furniture changes nothing out there.
    const shown = [this.skyMap.id, Boolean(old?.volume), ...drawn.filter((d) => d.cls !== 'item').map((d) => d.mesh.id)].join();
    if (shown === this.outdoors) return;
    this.outdoors = shown;
    const around = drawn.filter((d) => d.cls === 'context' || d.cls === 'site');
    if (this.project && around.length) {
      const visible = drawn.map((d) => d.mesh.visible);
      for (const d of drawn) d.mesh.visible = false;
      for (const d of around) d.mesh.visible = true;
      const plot = bounds(this.project.site.boundary);
      const target = new THREE.WebGLCubeRenderTarget(this.software ? 64 : 128, { type: THREE.HalfFloatType });
      const eye = new THREE.CubeCamera(0.3, 600, target);
      eye.position.set((plot.minX + plot.maxX) / 2, 2.2, -(plot.minY + plot.maxY) / 2);
      // Shadows that are due have to wait: drawn now they would leave out the house.
      const { shadowMap } = this.renderer;
      const due = shadowMap.needsUpdate;
      shadowMap.needsUpdate = false;
      this.renderer.autoClear = true;
      eye.update(this.renderer, this.scene);
      this.renderer.autoClear = false;
      shadowMap.needsUpdate = due;
      drawn.forEach((d, i) => { d.mesh.visible = visible[i]!; });
      this.skyEnv = blurred(this.pmrem.fromCubemap(target.texture));
      target.dispose();
    } else this.skyEnv = reflections(this.pmrem, this.skyMap);
    this.materials.setLight(new Map([['', { volume: old?.volume ?? null, min: old?.min ?? new THREE.Vector3(), size: old?.size ?? new THREE.Vector3(1, 1, 1), dims: old?.dims ?? new THREE.Vector3(1, 1, 1), env: this.skyEnv, box: null, eye: new THREE.Vector3(), lent: old?.lent }]]));
    was?.dispose();
  }

  // ---------- drawing ----------

  /** Size of the picture for a place on the screen. */
  protected pixels(w: number, h: number, ratio: number): [number, number] {
    const k = this.software ? Math.min(ratio, 0.75) : this.options.quality === 'high' ? Math.min(ratio, 2) : this.options.quality === 'light' ? Math.min(ratio, 1) : Math.min(ratio, 1.5);
    return [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))];
  }

  resize(w: number, h: number, ratio: number, force = false): void {
    const [pw, ph] = this.pixels(w, h, ratio);
    this.ratio = ratio;
    if (!force && this.width === w && this.height === h && this.hdr.width === pw && this.hdr.height === ph) return;
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(pw, ph, false);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.hdr.depthTexture?.dispose();
    this.hdr.dispose();
    this.hdr = this.target(pw, ph);
    this.shade.setSize(Math.ceil(pw / 2), Math.ceil(ph / 2));
    this.mask.setSize(pw, ph);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.disturb(false, 300);
    this.draw();
  }

  /** Shows the house as a finished picture will show it, or as usual again. */
  setPicture(o: { upright: boolean; grade: Grade | null }): void {
    if (o.upright === this.upright && o.grade === this.grade) return;
    const turned = o.upright !== this.upright;
    this.upright = o.upright;
    this.grade = o.grade;
    if (turned) this.moved();
    else this.invalidate();
  }

  /** Runs something with the camera levelled and its picture slid, when walls are to stay upright. */
  private through<T>(f: () => T): T {
    const { view, shift } = this.upright ? straighten(this.view()) : { view: null, shift: 0 };
    if (!view || !shift) return f();
    const c = this.camera;
    const turn = c.quaternion.clone();
    c.lookAt(...view.target);
    c.updateMatrixWorld();
    c.projectionMatrix.elements[9] = shift;
    c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    try {
      return f();
    } finally {
      c.quaternion.copy(turn);
      c.updateMatrixWorld();
      c.updateProjectionMatrix();
    }
  }

  invalidate(): void {
    this.dirty = true;
    if (!this.raf) this.raf = requestAnimationFrame(this.loop);
  }

  /** The camera moved: drop the photo and start another when it comes to rest. */
  moved(): void {
    this.disturb(false, 380);
  }

  private last = 0;
  private loop = (t: number): void => {
    this.raf = 0;
    const dt = Math.min(0.1, (t - this.last) / 1000 || 0.016);
    this.last = t;
    let again = this.onFrame(dt);
    if (this.photoOn && this.photoMix < 1) {
      this.photoMix = Math.min(1, this.photoMix + dt * 4);
      again = true;
    }
    const room = this.inRoom() ? 1 : 0;
    if (room !== this.indoors) {
      this.indoors = this.wanted === null || Math.abs(room - this.indoors) < 0.01 ? room : this.indoors + (room - this.indoors) * Math.min(1, dt * 7);
      again = true;
    }
    if (this.wanted !== null && Math.abs(this.wanted - this.exposure) > 0.01) {
      this.exposure += (this.wanted - this.exposure) * Math.min(1, dt * 7);
      again = true;
    }
    // A view that is being measured is not drawn again until that is done. It would not get onto the screen, so nothing would hold it back,
    // and on a PC without a graphics card that would pile up many seconds of work.
    if ((this.dirty || again) && !(this.reading && this.waiting)) this.draw();
    if (again) this.invalidate();
  };

  /** After a jump the last picture stays for a moment, until it is known how bright the new one is. */
  private get waiting(): boolean {
    return this.wanted === null && this.left > 0;
  }

  /** What is left of that moment, ms. */
  private get left(): number {
    return this.jumped + (this.reading ? PATIENCE.light : PATIENCE.sky) - performance.now();
  }

  /** The room that the camera stands in, if it is in one. */
  private around(): { geom: LevelGeom; room: string } | null {
    const { x, y, z } = this.camera.position;
    const geom = this.ctx?.geoms.find((g) => y > g.level.elevation && y < g.level.elevation + g.clearHeight);
    const room = geom ? roomKeyAt(this.ctx!, geom.level.id, x, z) : '';
    return geom && room ? { geom, room } : null;
  }

  /** Whether the camera stands in a room, which is developed in a calmer way than the sunny outside. */
  private inRoom(): boolean {
    return this.around() !== null;
  }

  private lookThrough(): void {
    const c = this.camera;
    c.updateMatrixWorld();
    const p = c.position;
    for (const g of this.groups.values()) for (const d of g.drawn) {
      if (!d.sides || !d.mesh.visible) continue;
      const { point, normal, left, right } = d.sides;
      d.mesh.material = (p.x - point.x) * normal.x + (p.z - point.z) * normal.z > 0 ? left : right;
    }
  }

  draw(): void {
    this.dirty = false;
    if (!this.project) return;
    if (this.through(() => this.paint())) for (const f of this.after) f();
  }

  private paint(): boolean {
    const r = this.renderer;
    this.lookThrough();
    const photo = this.photoOn && this.photoMix >= 1 && this.photo !== null;
    if (!photo) {
      r.setRenderTarget(this.hdr);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.render(this.scene, this.camera);
      this.measure();
    }
    if (this.waiting) {
      clearTimeout(this.patience);
      this.patience = setTimeout(() => this.invalidate(), this.left);
      return false;
    }
    const shade = !photo && !this.software && this.options.quality !== 'light';
    if (shade) {
      const u = this.occlusion.uniforms;
      u.depth!.value = this.hdr.depthTexture;
      (u.unproject!.value as THREE.Matrix4).copy(this.camera.projectionMatrixInverse);
      (u.texel!.value as THREE.Vector2).set(1 / this.hdr.width, 1 / this.hdr.height);
      u.scale!.value = this.camera.projectionMatrix.elements[5]! * 0.5;
      runPass(r, this.occlusion, this.shade);
    }
    const marks = this.maskScene.children.length > 0;
    if (marks) {
      r.setRenderTarget(this.mask);
      r.setClearColor(0x000000, 1);
      r.clear();
      r.render(this.maskScene, this.camera);
    }
    this.develop(null, { light: this.hdr.texture, shade, marks, photo: this.photoOn ? this.photoMix : 0 });
    if (this.overlay.children.length) {
      r.setRenderTarget(null);
      r.clearDepth();
      r.outputColorSpace = THREE.SRGBColorSpace;
      r.render(this.overlay, this.camera);
      r.outputColorSpace = THREE.LinearSRGBColorSpace;
    }
    return true;
  }

  private develop(target: THREE.WebGLRenderTarget | null, o: { light: THREE.Texture; shade: boolean; marks: boolean; photo: number; exposure?: number; plain?: boolean }): void {
    const u = this.final.uniforms;
    u.light!.value = o.light;
    u.shade!.value = this.shade.texture;
    u.mask!.value = this.mask.texture;
    u.photo!.value = this.photo;
    (u.shadeTexel!.value as THREE.Vector2).set(1 / this.shade.width, 1 / this.shade.height);
    (u.maskTexel!.value as THREE.Vector2).set(1 / this.mask.width, 1 / this.mask.height);
    const g = o.plain ? null : this.grade;
    const { exposure } = this.project!.settings;
    const look = g && g.look !== 'auto' ? g.look : this.project!.settings.look;
    const [out, inn] = [autoLook(false), autoLook(true)];
    const mix = (a: number, b: number): number => a + (b - a) * this.indoors;
    const [a, b] = look && look !== 'auto' ? [LOOKS[look], LOOKS[look]] : [LOOKS[out.look], LOOKS[inn.look]];
    if (o.plain) (u.tone!.value as THREE.Vector3).set(1, LOOKS.natural.power, LOOKS.natural.sat);
    else (u.tone!.value as THREE.Vector3).set(mix(a.slope, b.slope), mix(a.power, b.power) * (g?.contrast ?? 1), mix(a.sat, b.sat) * (g?.colour ?? 1));
    (u.tint!.value as THREE.Vector3).set(2 ** ((g?.warmth ?? 0) * WARM.red), 1, 2 ** ((g?.warmth ?? 0) * WARM.blue));
    u.exposure!.value = 2 ** (o.exposure ?? this.exposure + exposure + (g?.brightness ?? 0) + mix(out.stops, inn.stops));
    u.shadeAmount!.value = o.shade ? 0.75 : 0;
    u.photoMix!.value = o.photo;
    u.plain!.value = o.plain ? 1 : 0;
    u.vignette!.value = o.plain ? 0 : (g?.corners ?? 0.3);
    u.seed!.value = (this.metered % 97) * 0.13;
    (u.pickColour!.value as THREE.Color).setRGB(o.marks ? 0.94 : -1, 0.45, 0.1);
    runPass(this.renderer, this.final, target);
  }

  private reading = false;
  protected measure(): void {
    this.metered++;
    // Without its sky the house is almost dark, which would make the next moments far too bright.
    if (!this.skyThere || this.reading || (this.wanted !== null && this.metered % 6 && !this.photoOn && !this.relit)) return;
    this.reading = true;
    this.relit = false;
    const { jumped } = this;
    void this.brightness().then(
      (ev) => {
        this.reading = false;
        // What was measured before a jump says nothing about the view after it.
        if (jumped !== this.jumped) return this.invalidate();
        // A view at rest is drawn only once in new light, perhaps while the light before it was being measured.
        if (this.relit) this.invalidate();
        if (!Number.isFinite(ev)) return this.unmeasured();
        const first = this.wanted === null;
        this.wanted = ev;
        if (first) this.exposure = ev;
        if (first || Math.abs(ev - this.exposure) > 0.02) this.invalidate();
      },
      () => {
        this.reading = false;
        this.unmeasured();
      },
    );
  }

  /** A view whose brightness cannot be measured is shown at once, as bright as the one before it. */
  private unmeasured(): void {
    if (this.wanted !== null) return;
    this.wanted = this.exposure;
    this.invalidate();
  }

  /** Stops that the picture drawn last needs. */
  protected async brightness(): Promise<number> {
    this.metering.uniforms.light!.value = this.hdr.texture;
    (this.metering.uniforms.cell!.value as THREE.Vector2).set(1 / 48, 1 / 27);
    runPass(this.renderer, this.metering, this.meter);
    const buf = new Float32Array(48 * 27 * 4);
    await this.renderer.readRenderTargetPixelsAsync(this.meter, 0, 0, 48, 27, buf);
    return Math.max(-9, Math.min(12, autoExposure(buf, 1, 4)));
  }

  /** Forgets the brightness of the last view, for jumps between places. */
  cut(): void {
    this.wanted = null;
    this.jumped = performance.now();
    this.metered = 0;
    this.moved();
  }

  // ---------- picking ----------

  private readonly ray = new THREE.Raycaster();

  rayAt(clientX: number, clientY: number): THREE.Ray {
    const b = this.canvas.getBoundingClientRect();
    this.through(() => this.ray.setFromCamera(new THREE.Vector2(((clientX - b.left) / b.width) * 2 - 1, 1 - ((clientY - b.top) / b.height) * 2), this.camera));
    return this.ray.ray;
  }

  /** First thing along a ray. Clear glass can be looked through. */
  cast(ray: THREE.Ray, opts: { max?: number; skip?: (d: { cls: PartClass; entityId: Id | null }) => boolean; glass?: boolean } = {}): Picked | null {
    const inv = new THREE.Matrix4();
    const local = new THREE.Ray();
    const hitBox = new THREE.Vector3();
    let best: Picked | null = null;
    let near = opts.max ?? Infinity;
    for (const g of this.groups.values()) for (const d of g.drawn) {
      if (!d.mesh.visible || d.cls === 'context') continue;
      if (!opts.glass && (d.mesh.material as THREE.MeshPhysicalMaterial).transparent && d.cls !== 'water') continue;
      if (d.inst && opts.skip?.({ cls: d.cls, entityId: d.inst.entityId })) continue;
      const geo = d.mesh.geometry;
      inv.copy(d.mesh.matrixWorld).invert();
      local.copy(ray).applyMatrix4(inv);
      if (!local.intersectBox(geo.boundingBox!, hitBox) && !geo.boundingBox!.containsPoint(local.origin)) continue;
      let tree = this.trees.get(geo);
      if (!tree) {
        tree = new MeshBVH(geo, { indirect: true });
        this.trees.set(geo, tree);
      }
      for (const h of d.ranges && opts.skip ? tree.raycast(local, THREE.DoubleSide).sort((a, b) => a.distance - b.distance) : [tree.raycastFirst(local, THREE.DoubleSide)]) {
        if (!h) continue;
        const range = d.ranges?.find((q) => (h.faceIndex ?? 0) >= q.from && (h.faceIndex ?? 0) < q.to);
        if (range && opts.skip?.({ cls: d.cls, entityId: range.part.entityId })) continue;
        const p = h.point.clone().applyMatrix4(d.mesh.matrixWorld);
        const dist = p.distanceTo(ray.origin);
        if (dist >= near) break;
        near = dist;
        const n = h.face!.normal.clone().transformDirection(d.mesh.matrixWorld);
        if (n.dot(ray.direction) > 0) n.negate();
        best = {
          entityId: range?.part.entityId ?? d.inst?.entityId ?? null, levelId: d.levelId, cls: d.cls, point: [p.x, p.y, p.z], normal: [n.x, n.y, n.z], distance: dist,
          material: range?.part.material ?? d.inst?.materials[d.slot ?? ''] ?? '', slot: d.slot, space: range?.part.space, side: range?.part.side,
        };
        break;
      }
    }
    return best;
  }

  /** Where a ray through the cursor meets a level plane at a height. */
  planeAt(clientX: number, clientY: number, y: number): THREE.Vector3 | null {
    return this.rayAt(clientX, clientY).intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), new THREE.Vector3());
  }

  /** Outlines the selection and the thing under the cursor. */
  mark(pick: Id[], hover: Id | null): void {
    this.marked = { pick, hover };
    for (const m of this.maskScene.children) if (m.userData.own) (m as THREE.Mesh).geometry.dispose();
    this.maskScene.clear();
    const wanted = new Map<Id, THREE.Material>();
    if (hover && !pick.includes(hover)) wanted.set(hover, this.maskHover);
    for (const id of pick) wanted.set(id, this.maskPick);
    if (wanted.size) {
      for (const g of this.groups.values()) for (const d of g.drawn) {
        if (!d.mesh.visible) continue;
        if (d.inst) {
          const mat = wanted.get(d.inst.entityId ?? '');
          if (!mat) continue;
          const m = new THREE.Mesh(d.mesh.geometry, mat);
          m.matrixAutoUpdate = false;
          m.matrix.copy(d.mesh.matrix);
          this.maskScene.add(m);
        } else for (const q of d.ranges ?? []) {
          const mat = wanted.get(q.part.entityId ?? '');
          if (!mat) continue;
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(q.part.mesh.positions, 3));
          geo.setIndex(new THREE.BufferAttribute(q.part.mesh.indices, 1));
          const m = new THREE.Mesh(geo, mat);
          m.userData.own = true;
          this.maskScene.add(m);
        }
      }
    }
    this.invalidate();
  }

  /** Box around everything that is shown, or around some entities. */
  box(ids?: readonly Id[]): THREE.Box3 {
    if (!ids) return this.bounds.clone();
    const want = new Set<Id | null>(ids);
    const out = new THREE.Box3();
    const b = new THREE.Box3();
    const v = new THREE.Vector3();
    for (const g of this.groups.values()) for (const d of g.drawn) {
      if (d.inst) {
        if (want.has(d.inst.entityId)) out.union(b.copy(d.mesh.geometry.boundingBox!).applyMatrix4(d.mesh.matrixWorld));
      } else for (const q of d.ranges ?? []) {
        if (!want.has(q.part.entityId)) continue;
        const p = q.part.mesh.positions;
        for (let i = 0; i < p.length; i += 3) out.expandByPoint(v.set(p[i]!, p[i + 1]!, p[i + 2]!));
      }
    }
    return out;
  }

  view(): Pick<CameraView, 'position' | 'target' | 'fov'> {
    const p = this.camera.position;
    const d = this.camera.getWorldDirection(new THREE.Vector3());
    return { position: [p.x, p.y, p.z], target: [p.x + d.x * 3, p.y + d.y * 3, p.z + d.z * 3], fov: this.camera.fov };
  }

  // ---------- light and photo ----------

  /** Something changed. Stops the light engine and starts it again after a pause. */
  protected disturb(scene: boolean, wait: number): void {
    this.turn++;
    if (scene) this.sceneStale = this.lightStale = true;
    this.tracer?.cancel();
    this.photoOn = false;
    this.photoMix = 0;
    this.invalidate();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const turn = this.turn;
      this.working = this.working.then(() => this.work(turn)).catch((err) => console.error('Light engine:', err));
    }, wait);
  }

  /** The house as it stands in the view, for whoever wants to do more with it than show it. */
  get built(): { project: Project; ctx: HouseContext; chunks: readonly Chunk[] } | null {
    return this.project && this.ctx ? { project: this.project, ctx: this.ctx, chunks: this.chunks } : null;
  }

  /** Lends the light engine to somebody else, such as the render page, until the returned function is called. */
  async borrow(): Promise<{ tracer: Tracer; giveBack: () => void }> {
    this.paused++;
    this.disturb(false, 0);
    const tracer = await this.engine();
    if (!tracer) {
      this.paused--;
      throw new Error('This computer cannot run the renderer');
    }
    await this.working;
    return {
      tracer,
      giveBack: () => {
        this.paused--;
        this.sceneStale = true;
        this.disturb(false, 100);
      },
    };
  }

  /** The light engine, started once. Whoever asks while it starts waits for the same one. */
  protected engine(): Promise<Tracer | null> {
    this.starting ??= (async () => {
      if (!Tracer.supported()) return null;
      const cores = navigator.hardwareConcurrency || 4;
      try {
        this.tracer = await Tracer.create(cores > 4 ? cores - 1 : cores);
      } catch (err) {
        console.error('Renderer:', err);
      }
      return this.tracer;
    })();
    return this.starting;
  }

  private report(stage: LiveStatus['stage'], samples = 0): void {
    this.status = { stage, samples, limit: PHOTO_LIMIT };
    this.onStatus(this.status);
  }

  /**
   * Rooms that get their reflections now. Without a graphics card one takes a third of a second in which nothing moves,
   * so there only the room around the camera gets them, and those open to it that have none at all.
   */
  private due(): Grid[] {
    if (!this.software) return this.dull;
    const at = this.around();
    if (!at) return [];
    const near = openPlan(at.geom, at.room);
    const here = (g: Grid): boolean => g.room === at.room;
    return this.dull.filter((g) => here(g) || (near.has(g.room) && !this.materials.roomLight(g.room)?.env)).sort((a, b) => Number(here(b)) - Number(here(a)));
  }

  private async work(turn: number): Promise<void> {
    const live = () => turn === this.turn && !this.paused;
    const tracer = await this.engine();
    if (!tracer || !live() || !this.ctx || !this.project || !this.sky) return;
    const { ctx, project, chunks, sky } = this;
    const cut = this.cutIndex();
    const cutaway = cut < Infinity;
    if (this.sceneStale) {
      this.report('light');
      const packed = packScene(project, ctx, chunks, sky, { hide: cutaway ? LID : this.options.structure ? undefined : new Set<PartClass>(['structure']), topLevel: cutaway ? this.options.levelId : undefined, cutaway });
      const sets = await Promise.all(packed.textures.map((t) => textureFor(t.material, this.materials.size)));
      if (!live()) return;
      await tracer.load(packed, sets);
      if (!live()) return;
      this.sceneStale = false;
    }
    const apply = (m: Map<string, RoomLight>): void => {
      this.materials.setLight(m);
      this.relit = true;
      this.invalidate();
    };
    if (this.lightStale) {
      this.report('light');
      const grids = lightGrids(ctx, Math.min(cut, ctx.levels.length - 1), cutaway, this.around()?.room ?? null);
      this.dull = cutaway ? [] : grids.filter((g) => g.box);
      // Reflections stay until there are new ones, but none of another hour, or of the closed house in a view from above. At night they would glow.
      const lit = `${this.skyShown}|${project.settings.lamps}|${cutaway}`;
      const soon = new Set(this.due().map((g) => g.room));
      // A quick rough answer for everything, then a careful one.
      for (const rays of [24, this.software ? 128 : 320]) {
        const m = await bakeGrids(tracer, grids, rays);
        if (!m || !live()) return;
        for (const [k, l] of m) l.env = k === '' ? this.skyEnv : lit === this.lit || soon.has(k) ? (this.materials.roomLight(k)?.env ?? null) : null;
        apply(m);
      }
      this.lit = lit;
      this.mirror();
      this.lightStale = false;
    }
    for (const g of this.due()) {
      this.report('light');
      const env = await bakeReflection(tracer, g, this.pmrem, this.software ? 6 : 24);
      if (!env || !live()) return;
      const l = this.materials.roomLight(g.room);
      if (l) apply(new Map([[g.room, { ...l, env }]]));
      this.dull = this.dull.filter((q) => q !== g);
    }
    if (!this.options.refine) return this.report('idle');
    await this.takePhoto(tracer, live);
  }

  private speed = 1.2e6;

  private async takePhoto(tracer: Tracer, live: () => boolean): Promise<void> {
    // A size at which one round of samples takes about a third of a second.
    const full = this.hdr.width * this.hdr.height;
    const px = Math.max(90_000, Math.min(full, this.speed * 0.35, 2.2e6));
    const k = Math.sqrt(px / full);
    const width = Math.max(16, Math.round(this.hdr.width * k));
    const height = Math.max(16, Math.round(this.hdr.height * k));
    const { view, shift } = this.upright ? straighten(this.view()) : { view: this.view(), shift: 0 };
    const f = await tracer.frame(view, { width, height, maxDepth: 6, clamp: 10, shift }, 1);
    // Light finds its way into a room more slowly, and the picture of the graphics card is good enough until then.
    const first = this.inRoom() ? 14 : 6;
    let shown = 0;
    /** Samples when the better cleaner did its work, or -1 where it cannot. */
    let well = 0;
    try {
      while (live() && f.samples < PHOTO_LIMIT) {
        const t = performance.now();
        const n = f.samples < 4 ? 1 : f.samples < 16 ? 2 : 4;
        if (!(await tracer.sample(f, n)) || !live()) return;
        this.speed = this.speed * 0.7 + 0.3 * ((width * height * n) / Math.max(0.005, (performance.now() - t) / 1000));
        this.report('photo', f.samples);
        // Whoever looks for a while gets the better cleaner. It goes through files, so not for every glance.
        const due = f.samples >= PHOTO_LIMIT || (!well && f.samples >= WELL_AT);
        if (!due && (well > 0 || f.samples < Math.max(first, shown * 1.6))) continue;
        const best = due && well >= 0 ? await (await import('@/render/cleaner')).cleanWell(width, height, f.sum, f.extra, f.samples) : null;
        if (due) well = best ? f.samples : -1;
        const rgb = best ?? (live() ? await tracer.smooth(f, f.samples < 32 ? 4 : 2.5) : null);
        if (!rgb || !live()) return;
        this.showPhoto(rgb, f);
        shown = f.samples;
      }
      if (live()) this.report('done', f.samples);
    } finally {
      tracer.release(f);
    }
  }

  private showPhoto(rgb: Float32Array, f: Frame): void {
    const { width: w, height: h } = f;
    if (!this.photo || this.photo.image.width !== w || this.photo.image.height !== h) {
      this.photo?.dispose();
      this.photo = new THREE.DataTexture(new Uint16Array(w * h * 4), w, h, THREE.RGBAFormat, THREE.HalfFloatType);
      this.photo.magFilter = this.photo.minFilter = THREE.LinearFilter;
    }
    const d = this.photo.image.data as unknown as Uint16Array;
    const half = THREE.DataUtils.toHalfFloat;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 3;
      const o = ((h - 1 - y) * w + x) * 4;
      d[o] = half(Math.min(6e4, rgb[s]!));
      d[o + 1] = half(Math.min(6e4, rgb[s + 1]!));
      d[o + 2] = half(Math.min(6e4, rgb[s + 2]!));
      d[o + 3] = 15360;
    }
    this.photo.needsUpdate = true;
    this.photoOn = true;
    this.invalidate();
  }

  // ---------- stills ----------

  /** Lets go of the graphics card and the light engine. For views that are made for one job. */
  dispose(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.timer);
    clearTimeout(this.patience);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    void this.starting?.then((t) => t?.dispose());
  }

  /** Small picture of what is on screen, as a JPEG data address. */
  snapshot(w = 480, h = 300): string {
    this.draw();
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const g = c.getContext('2d')!;
    const s = this.canvas;
    const k = Math.max(w / s.width, h / s.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(s, (w - s.width * k) / 2, (h - s.height * k) / 2, s.width * k, s.height * k);
    return c.toDataURL('image/jpeg', 0.82);
  }

  /** Draws a scene of its own, such as a catalogue picture, on a clear background. */
  still(scene: THREE.Scene, camera: THREE.Camera, w: number, h: number, exposure: number): ImageData {
    const r = this.renderer;
    const light = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 });
    const out = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
    r.setRenderTarget(light);
    r.setClearColor(0x000000, 0);
    r.clear();
    const auto = r.shadowMap.needsUpdate;
    r.shadowMap.needsUpdate = false;
    r.render(scene, camera);
    this.develop(out, { light: light.texture, shade: false, marks: false, photo: 0, exposure, plain: true });
    const px = new Uint8Array(w * h * 4);
    r.readRenderTargetPixels(out, 0, 0, w, h, px);
    r.shadowMap.needsUpdate = auto;
    r.setRenderTarget(null);
    light.dispose();
    out.dispose();
    const img = new ImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(px.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    return img;
  }

  get skyLight(): THREE.Texture | null {
    return this.skyEnv;
  }
}

function merge(parts: BuiltPart[]): { geo: THREE.BufferGeometry; ranges: Range[] } {
  let v = 0;
  let t = 0;
  for (const p of parts) {
    v += p.mesh.positions.length / 3;
    t += p.mesh.indices.length;
  }
  const pos = new Float32Array(v * 3);
  const nor = new Float32Array(v * 3);
  const uv = new Float32Array(v * 2);
  const idx = new Uint32Array(t);
  const ranges: Range[] = [];
  let a = 0;
  let b = 0;
  for (const p of parts) {
    const m = p.mesh;
    pos.set(m.positions, a * 3);
    nor.set(m.normals, a * 3);
    uv.set(m.uvs, a * 2);
    for (let i = 0; i < m.indices.length; i++) idx[b + i] = m.indices[i]! + a;
    ranges.push({ from: b / 3, to: (b + m.indices.length) / 3, part: p });
    a += m.positions.length / 3;
    b += m.indices.length;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return { geo, ranges };
}

let only: LiveView | null = null;
/** The app's one live view, made on first use. */
export const liveView = (): LiveView => (only ??= new LiveView());
/** The 3D view, but only when something has already asked for it. */
export const liveIfAny = (): LiveView | null => only;
