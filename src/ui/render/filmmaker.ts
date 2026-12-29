import type { FilmScene, Project } from '@/model/types';
import { Script, between, keysOf, lightOf, poseAt, roomToMove } from '@/render/film';
import type { Shot } from '@/render/lens';
import type { Sky } from '@/render/sky';
import type { PictureSetup, Studio } from '@/render/studio';
import { type Grade, developed } from '@/render/tonemap';
import { cardName } from '@/render/gpu/imitated';
import { FilmView, type Lit, skyOf } from '@/view3d/filmview';
import { passingSky } from '@/view3d/textures';
import { slow } from './developer';
import { Recorder, encoderFor } from './recorder';

export interface FilmSetup {
  width: number;
  height: number;
  fps: number;
  /** Seconds in which one scene melts into the next. */
  fade: number;
  /** Comes out of black and goes back into it. */
  ends: boolean;
  /** Shown at the start. Empty for none. */
  title: string;
  /** Drawn like the live view, or every frame traced like a photo. */
  quality: 'quick' | 'photo';
  samples: number;
  engine: PictureSetup['engine'];
  clay: boolean;
  straight: boolean;
  grade: Grade;
}

export interface FilmHooks {
  signal: AbortSignal;
  progress: (stage: 'scene' | 'trace' | 'clean', done: number, left: number | null) => void;
  face: (image: ImageBitmap) => void;
}

export interface Film {
  bytes: Uint8Array<ArrayBuffer>;
  thumb: string;
  seconds: number;
  device: string;
}

/** Draws the frames of one scene after the other. `false` when it was stopped. */
interface Painter {
  /** Name of what draws. */
  device: string;
  begin(scene: number): Promise<boolean>;
  /** Hands a frame to `take`, which has to use it at once. */
  paint(scene: number, frame: number, take: (image: CanvasImageSource) => void): Promise<boolean>;
  close(): void;
}

/** Lets clicks and the screen have their turn. Timers would be slowed down while the window is behind others. */
const breathe = (): Promise<void> => new Promise((r) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => { c.port1.close(); r(); };
  c.port2.postMessage(0);
});

/** What both ways of painting need to know about a scene. */
class Take {
  readonly span: [number, number];
  readonly keys: number[];
  exposures: number[] = [];

  constructor(readonly project: Project, readonly scene: FilmScene, readonly count: number) {
    this.span = roomToMove(project, scene);
    this.keys = keysOf(project, scene);
  }

  get passing(): boolean {
    return this.keys.length > 1;
  }

  shot(k: number): Shot {
    const { aperture, focus } = this.scene.view;
    return { ...poseAt(this.scene, k, this.span), ...(aperture ? { aperture, focus } : {}) };
  }

  light(k: number): ReturnType<typeof lightOf> {
    return lightOf(this.project, this.scene, k);
  }

  /** Moments at which the brightness is measured. It glides from one to the next. */
  get meters(): number[] {
    return this.passing ? this.keys : [0, 0.5, 1];
  }

  exposure(k: number): number {
    const [i, t] = between(this.meters, k);
    const [a, b] = [this.exposures[i]!, this.exposures[i + 1]!];
    return a + (b - a) * t * t * (3 - 2 * t);
  }
}

/** Draws with a live view of its own. */
class QuickPainter implements Painter {
  private readonly view: FilmView;
  readonly device: string;
  /** Light that several scenes share. */
  private steady: { key: string; lit: Lit } | null = null;
  private keys: Lit[] = [];
  private readonly skies = new Map<number, Promise<Sky>>();

  constructor(private readonly takes: readonly Take[], s: FilmSetup, private readonly signal: AbortSignal, card: boolean) {
    // Drawn larger and made smaller where there is power for it, which leaves no jagged edges.
    const over = card ? Math.min(2, Math.max(1, Math.sqrt(9e6 / (s.width * s.height)))) : 1;
    this.view = new FilmView(Math.round(s.width * over), Math.round(s.height * over), { upright: s.straight, grade: s.grade, fine: s.width * s.height > 3e6 });
    this.device = cardName(this.view.gpuName);
  }

  async begin(i: number): Promise<boolean> {
    const { view, signal } = this;
    const take = this.takes[i]!;
    const { inside } = take.scene.view;
    for (const l of this.keys.splice(0)) view.forget(l);
    if (!take.passing) {
      const { project } = take.light(0);
      const key = JSON.stringify([project.settings.sun, project.settings.sky, project.settings.lamps]);
      if (this.steady?.key !== key) {
        const lit = await view.light(project, 0, this.takes.map((t) => t.shot(0.5)), true, signal);
        if (!lit) return false;
        const old = this.steady;
        this.steady = { key, lit };
        view.shine(lit);
        if (old) view.forget(old.lit);
      } else view.setProject(project);
      for (const k of take.meters) take.exposures.push(await view.meterAt(take.shot(k), inside));
      return !signal.aborted;
    }
    if (this.steady) view.forget(this.steady.lit);
    this.steady = null;
    for (const k of take.keys) {
      const { project, drift } = take.light(k);
      const lit = await view.light(project, drift, [take.shot(k)], false, signal);
      if (!lit) return false;
      this.keys.push(lit);
      view.shine(lit);
      take.exposures.push(await view.meterAt(take.shot(k), inside));
    }
    return !signal.aborted;
  }

  async paint(i: number, frame: number, use: (image: CanvasImageSource) => void): Promise<boolean> {
    const take = this.takes[i]!;
    const at = (f: number): number => f / (take.count - 1);
    const k = at(frame);
    if (take.passing) {
      // Skies take the longest, so several are painted side by side, ahead of the frames that need them.
      const ahead = Math.min(take.count, frame + 2 * (navigator.hardwareConcurrency || 4));
      for (let f = frame; f < ahead; f++) if (!this.skies.has(f)) {
        const l = take.light(at(f));
        this.skies.set(f, passingSky(skyOf(l.project, l.drift)));
      }
      const sky = await this.skies.get(frame)!;
      this.skies.delete(frame);
      if (this.signal.aborted) return false;
      this.view.pass(take.light(k).project, sky);
      const [a, t] = between(take.keys, k);
      this.view.shine(this.keys[a]!, this.keys[a + 1], t);
    }
    use(this.view.frame(take.shot(k), take.scene.view.inside, take.exposure(k)));
    return !this.signal.aborted;
  }

  close(): void {
    this.view.dispose();
  }
}

/** Traces every frame like a picture. */
class PhotoPainter implements Painter {
  device = '';
  private seed = 1;

  constructor(private readonly takes: readonly Take[], private readonly studio: Studio, private readonly s: FilmSetup, private readonly signal: AbortSignal) {}

  private get setup(): PictureSetup {
    const { width, height, samples, engine, clay, straight } = this.s;
    return { kind: 'photo', width, height, samples, engine, clay, straight };
  }

  async begin(i: number): Promise<boolean> {
    const take = this.takes[i]!;
    for (const k of take.meters) {
      const { project, drift } = take.light(k);
      const got = await this.studio.still(project, take.shot(k), this.setup, { seed: 1, drift, signal: this.signal, meter: true });
      if (!got) return false;
      this.device = got.device;
      take.exposures.push(got.exposure);
    }
    return true;
  }

  async paint(i: number, frame: number, use: (image: CanvasImageSource) => void): Promise<boolean> {
    const take = this.takes[i]!;
    const k = frame / (take.count - 1);
    const { project, drift } = take.light(k);
    const got = await this.studio.still(project, take.shot(k), this.setup, { seed: ++this.seed, drift, signal: this.signal });
    if (!got) return false;
    const { width, height, grade } = this.s;
    const { look, exposure } = project.settings;
    const { bitmap } = await slow.ask({ of: 'film', light: got.light, width, height, options: developed(grade, take.exposure(k), take.scene.view.inside, { look, exposure }), out: 'show' });
    use(bitmap!);
    bitmap!.close();
    return true;
  }

  close(): void { /* the studio belongs to whoever lent it */ }
}

const ramp = (x: number): number => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** Name of the house over the start of the film. */
function drawTitle(g: OffscreenCanvasRenderingContext2D, text: string, share: number, font: string): void {
  const { width: w, height: h } = g.canvas;
  g.save();
  g.globalAlpha = share;
  const dim = g.createLinearGradient(0, h * 0.55, 0, h);
  dim.addColorStop(0, 'rgb(0 0 0 / 0)');
  dim.addColorStop(1, 'rgb(0 0 0 / 0.55)');
  g.fillStyle = dim;
  g.fillRect(0, h * 0.55, w, h * 0.45);
  const edge = Math.min(w, h) * 0.075;
  let size = Math.min(w * 0.075, h * 0.085);
  const set = (): void => { g.font = `600 ${size}px ${font}`; };
  set();
  size *= Math.min(1, (w - edge * 2) / Math.max(1, g.measureText(text).width));
  set();
  g.fillStyle = '#fff';
  g.shadowColor = 'rgb(0 0 0 / 0.45)';
  g.shadowBlur = size * 0.35;
  g.textBaseline = 'alphabetic';
  g.fillText(text, edge, h - edge);
  g.restore();
}

async function thumbOf(c: OffscreenCanvas): Promise<string> {
  const k = 360 / Math.max(c.width, c.height);
  const t = new OffscreenCanvas(Math.round(c.width * k), Math.round(c.height * k));
  const g = t.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(c, 0, 0, t.width, t.height);
  const bytes = new Uint8Array(await (await t.convertToBlob({ type: 'image/webp', quality: 0.8 })).arrayBuffer());
  return `data:image/webp;base64,${btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))}`;
}

/** Most memory for frames that wait to melt into the next scene. */
const HELD = 8e8;

/** Makes a film, scene by scene. Null when it was stopped. The studio is only needed for traced ones. */
export async function makeFilm(project: Project, scenes: readonly FilmScene[], s: FilmSetup, studio: Studio | null, card: boolean, hooks: FilmHooks): Promise<Film | null> {
  const { signal } = hooks;
  const { width, height, fps } = s;
  const start = performance.now();
  const config = await encoderFor(width, height, fps);
  if (!config) throw new Error('This computer cannot make films of this size. Try a smaller one.');
  const script = new Script(scenes, fps, Math.min(s.fade, HELD / (width * height * 4) / fps));
  const takes = scenes.map((q, i) => new Take(project, q, script.parts[i]!.count));
  const font = getComputedStyle(document.body).fontFamily;
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d', { alpha: false })!;
  g.imageSmoothingQuality = 'high';
  const recorder = new Recorder(config, fps);
  hooks.progress('scene', 0, null);
  const painter: Painter = s.quality === 'photo' ? new PhotoPainter(takes, studio!, s, signal) : new QuickPainter(takes, s, signal, card);
  let held: ImageBitmap[] = [];
  const titleEnd = Math.min(4.2, scenes[0]!.seconds);
  const work = script.parts.reduce((n, p) => n + p.count, 0);
  let out = 0;
  let done = 0;
  let shown = 0;
  let lighting = 0;
  let thumb = '';
  try {
    for (const [i, { count }] of script.parts.entries()) {
      hooks.progress('scene', done / work, null);
      const before = performance.now();
      if (!(await painter.begin(i))) return null;
      lighting += performance.now() - before;
      const melting = held;
      held = [];
      for (let f = 0; f < count; f++) {
        const under = melting[f];
        const ok = await painter.paint(i, f, (image) => {
          if (under) g.drawImage(under, 0, 0);
          g.globalAlpha = under ? (f + 1) / (script.fade + 1) : 1;
          g.drawImage(image, 0, 0, width, height);
          g.globalAlpha = 1;
        });
        under?.close();
        if (!ok || signal.aborted) return null;
        if (i < takes.length - 1 && f >= count - script.fade) held.push(await createImageBitmap(canvas));
        else {
          if (!thumb && out >= Math.min(script.frames - 1, fps * 1.2)) thumb = await thumbOf(canvas);
          const t = out / fps;
          if (s.title && t < titleEnd) drawTitle(g, s.title, ramp((t - 0.6) / 0.8) * ramp((titleEnd - t) / 0.7), font);
          const lit = s.ends ? Math.min(ramp((out + 1) / (fps * 0.7)), ramp((script.frames - 1 - out) / (fps * 0.9))) : 1;
          if (lit < 1) {
            g.fillStyle = `rgb(0 0 0 / ${1 - lit})`;
            g.fillRect(0, 0, width, height);
          }
          await recorder.add(canvas);
          out++;
        }
        done++;
        // The light of the scenes to come takes as long as that of the scenes so far.
        const drawing = performance.now() - start - lighting;
        const left = ((drawing / done) * (work - done) + (lighting / (i + 1)) * (takes.length - 1 - i)) / 1000;
        hooks.progress('trace', done / work, done > 8 ? left : null);
        if (performance.now() - shown > 700 || f === 0) {
          shown = performance.now();
          hooks.face(await createImageBitmap(canvas, { resizeWidth: Math.min(width, 960), resizeQuality: 'medium' }));
        }
        await breathe();
      }
    }
    hooks.progress('clean', 1, null);
    const bytes = await recorder.finish();
    return { bytes, thumb, seconds: (performance.now() - start) / 1000, device: painter.device };
  } finally {
    for (const b of held) b.close();
    recorder.drop();
    painter.close();
  }
}
