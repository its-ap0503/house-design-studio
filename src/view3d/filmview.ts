import * as THREE from 'three';
import type { PartClass } from '@/build/parts';
import type { Id, Project } from '@/model/types';
import { imitated } from '@/render/gpu/imitated';
import type { Shot } from '@/render/lens';
import { packScene, roomKeyAt } from '@/render/pack';
import type { Sky, SkyOptions } from '@/render/sky';
import type { Grade } from '@/render/tonemap';
import { bakeGrids, bakeReflection, lightGrids } from './light';
import { LiveView } from './live';
import type { RoomLight } from './materials';
import { passingSky, textureFor } from './textures';

/** Name of a graphics card as people know it, out of what its driver says. */
export function cardName(said: string): string {
  if (imitated(said)) return 'Processor';
  const inner = /^ANGLE \([^,]+, (.+), [^,]+\)$/.exec(said)?.[1] ?? said;
  return inner.replace(/\s*\(0x[0-9a-f]+\).*$/i, '').replace(/ (Direct3D|OpenGL|Vulkan).*$/i, '').replace(/\((R|TM)\)/gi, '').replace(/\s+/g, ' ').trim();
}

/** Light of the whole house at one time. */
export type Lit = Map<string, RoomLight>;

export const skyOf = (p: Project, drift = 0): SkyOptions => ({ kind: p.settings.sky, lat: p.settings.place.lat, north: p.settings.north, sun: p.settings.sun, width: 1024, drift });

/**
 * A live view of its own for making a film. It draws exactly the frames it is asked for, in an exact size, while the one on screen stays free.
 * Nobody waits for single frames here, so nothing is left out, not even without a graphics card.
 */
export class FilmView extends LiveView {
  override readonly software = false;
  /** Volumes that mixed light is written into, by room. */
  private readonly mixed = new Map<string, THREE.Data3DTexture>();

  constructor(private readonly w: number, private readonly h: number, o: { upright: boolean; grade: Grade; fine: boolean }) {
    super();
    this.setOptions({ mode: 'walk', refine: false, quality: 'high', shadows: true, structure: false });
    this.materials.resize(o.fine ? 1024 : 512);
    this.setPicture(o);
    this.resize(w, h, 1, true);
  }

  protected override pixels(): [number, number] {
    return [this.w, this.h];
  }

  /* Nothing happens by itself in here. */
  override invalidate(): void { /* no frames but those that are asked for */ }
  override moved(): void { /* no light work either */ }
  protected override disturb(): void { /* see moved */ }
  protected override measure(): void { /* the brightness is set for each frame */ }
  protected override updateSky(): void { /* see light and pass */ }

  /** The house that the light engine holds. From one hour to the next only its sky is exchanged. */
  private traced: Project | null = null;

  /** Works out the light of a house for some views. `careful` for scenes in which it stays, rough for one moment of many. Null when it was stopped. */
  async light(p: Project, drift: number, shots: readonly Shot[], careful: boolean, signal: AbortSignal): Promise<Lit | null> {
    this.setProject(p);
    this.setOptions({ levelId: p.levels[0]!.id as Id });
    const sky = await passingSky(skyOf(p, drift));
    this.wear(sky);
    await this.materials.ready();
    const tracer = await this.engine();
    const { ctx } = this;
    if (signal.aborted) return null;
    if (!tracer || !ctx) return new Map();
    const stop = (): void => tracer.cancel();
    signal.addEventListener('abort', stop);
    try {
      const was = this.traced;
      this.traced = null;
      if (was && was.settings.lamps === p.settings.lamps && (['entities', 'materials', 'facade', 'levels', 'site'] as const).every((k) => was[k] === p[k])) await tracer.relight(sky);
      else {
        const packed = packScene(p, ctx, this.chunks, sky, { hide: new Set<PartClass>(['structure']) });
        const sets = await Promise.all(packed.textures.map((t) => textureFor(t.material, this.materials.size)));
        if (signal.aborted) return null;
        await tracer.load(packed, sets);
      }
      this.traced = p;
      const seen = new Set(shots.map(({ position: [x, y, z] }) => {
        const level = [...ctx.levels].reverse().find((l) => l.elevation <= y + 0.1) ?? ctx.levels[0];
        return level ? roomKeyAt(ctx, level.id, x, z) : '';
      }));
      const grids = lightGrids(ctx, ctx.levels.length - 1, false, null);
      const lit = await bakeGrids(tracer, grids, careful ? 320 : 128);
      if (!lit || signal.aborted) return null;
      for (const g of grids) {
        const l = lit.get(g.room)!;
        l.lent = true;
        // Rooms that are only seen through a door get by with less.
        if (!g.box || (!careful && !seen.has(g.room))) continue;
        const env = await bakeReflection(tracer, g, this.pmrem, !careful ? 12 : seen.has(g.room) ? 24 : 4);
        if (!env || signal.aborted) return null;
        l.env = env;
      }
      return lit;
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  /** Lights the house. Between two times the light is mixed; `t` runs from 0 to 1. */
  shine(a: Lit, b?: Lit, t = 0): void {
    const out: Lit = new Map();
    for (const [k, r] of a) {
      const q = b?.get(k);
      const env = k === '' ? this.skyEnv : ((t < 0.5 ? r.env : q?.env) ?? r.env);
      out.set(k, { ...r, env, volume: q && r.volume && q.volume ? this.mix(k, r.volume, q.volume, t) : r.volume });
    }
    this.materials.setLight(out);
  }

  /** Lets go of light that is not needed any more. */
  forget(lit: Lit): void {
    for (const [k, r] of lit) {
      r.volume?.dispose();
      if (k !== '') r.env?.dispose();
    }
  }

  /** Light between two times, value by value. */
  private mix(room: string, a: THREE.Data3DTexture, b: THREE.Data3DTexture, t: number): THREE.Data3DTexture {
    const { width, height, depth } = a.image;
    let out = this.mixed.get(room);
    if (!out || out.image.width !== width || out.image.height !== height || out.image.depth !== depth) {
      out?.dispose();
      out = a.clone();
      out.source = new THREE.TextureSource({ data: new Uint16Array(width * height * depth * 4), width, height, depth });
      this.mixed.set(room, out);
    }
    const [p, q, to] = [a, b, out].map((x) => x.image.data as unknown as Uint16Array) as [Uint16Array, Uint16Array, Uint16Array];
    const { fromHalfFloat, toHalfFloat } = THREE.DataUtils;
    for (let i = 0; i < to.length; i++) to[i] = toHalfFloat(fromHalfFloat(p[i]!) * (1 - t) + fromHalfFloat(q[i]!) * t);
    out.needsUpdate = true;
    return out;
  }

  /** Changes sun, sky and lamps only. */
  pass(p: Project, sky: Sky): void {
    this.setProject(p);
    this.wear(sky);
  }

  private place(s: Shot): void {
    const c = this.camera;
    c.position.set(...s.position);
    c.fov = s.fov;
    c.near = 0.06;
    c.updateProjectionMatrix();
    c.lookAt(...s.target);
    c.updateMatrixWorld();
  }

  /** Stops that a view needs. */
  async meterAt(s: Shot, inside: boolean): Promise<number> {
    // Surfaces of a new house or in new light may need new programs. The card makes them beside, so that the window does not stand still.
    await this.renderer.compileAsync(this.scene, this.camera);
    this.frame(s, inside, 0);
    return this.brightness();
  }

  /** Draws one frame. What is on the canvas has to be taken before anything else happens. */
  frame(s: Shot, inside: boolean, exposure: number): HTMLCanvasElement {
    this.place(s);
    this.indoors = inside ? 1 : 0;
    this.exposure = this.wanted = exposure;
    this.draw();
    return this.canvas;
  }

  override dispose(): void {
    for (const t of this.mixed.values()) t.dispose();
    super.dispose();
  }
}
