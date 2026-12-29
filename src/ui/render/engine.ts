import { create } from 'zustand';
import type { FilmScene, Id, Project } from '@/model/types';
import { newId } from '@/model/ids';
import { Script } from '@/render/film';
import { cleaner } from '@/render/cleaner';
import { type PictureSetup, type Raw, Studio, cardTrouble, graphicsCard } from '@/render/studio';
import { type DevelopOptions, type Grade, type Light, developed } from '@/render/tonemap';
import { desktop } from '@/store/desktop';
import { message } from '@/store/files';
import { getState, setRender, setState, toast, useStore } from '@/store/store';
import { liveView } from '@/view3d/live';
import { quick, slow } from './developer';
import { type FilmSetup, makeFilm } from './filmmaker';
import { filmAspect, filmSize, scenesOf, sceneOf, setScene } from './films';
import { type Entry, type Framing, HOURS, type Hour, framingOf, inLightOf, isFloor, lightAt } from './views';

/** What is remembered about a finished picture. */
export interface PictureNote {
  id: string;
  house: Id;
  name: string;
  at: number;
  kind: PictureSetup['kind'] | 'film';
  width: number;
  height: number;
  samples: number;
  clay: boolean;
  straight: boolean;
  film?: { scenes: readonly FilmScene[]; setup: FilmSetup; length: number };
  /** View it was made of, to go back to it. */
  key: string;
  framing: Framing;
  grade: Grade;
  /** Measured from its light, in stops. */
  exposure: number;
  /** Look and brightness of the design at the time. */
  base: { look?: Project['settings']['look']; exposure: number };
  device: string;
  seconds: number;
  thumb: string;
}

export interface Picture extends PictureNote {
  state: 'waiting' | 'working' | 'done' | 'failed';
  stage: 'scene' | 'trace' | 'clean';
  /** 0 to 1. */
  done: number;
  /** Seconds. */
  left: number | null;
  error?: string;
  /** What is there so far, while it is being made. */
  face: ImageBitmap | null;
}

interface RenderState {
  /** What the page is making. */
  mode: 'pictures' | 'film';
  /** Seconds into the film while its preview is on, or null while a view is being set up. */
  playhead: number | null;
  playing: boolean;
  /** Small pictures of scenes, for the timeline. */
  snaps: Readonly<Record<Id, string>>;
  /** View being set up. */
  key: string;
  /** Takes in everything around, for looking about on a phone or in goggles. */
  round: boolean;
  /** Views that were turned, moved or lit differently. */
  moved: Readonly<Record<string, Framing>>;
  ticks: readonly string[];
  /** Newest first. */
  pictures: readonly Picture[];
  /** Picture on show, or null while a view is being set up. */
  open: string | null;
  beside: string | null;
  /** The next click tells the lens what to focus on. */
  focusing: boolean;
  /** Pictures whose light is still here, so that their look can be changed. */
  lit: readonly string[];
}

export const useRender = create<RenderState>()(() => ({ mode: 'pictures', playhead: null, playing: false, snaps: {}, key: 'outside:corner', round: false, moved: {}, ticks: [], pictures: [], open: null, beside: null, focusing: false, lit: [] }));
const { getState: get, setState: set } = useRender;

export const aspectOf = (round = get().round): number => {
  if (get().mode === 'film') return filmAspect();
  const r = getState().prefs.render;
  return round ? 16 / 9 : r.width / r.height;
};

const movedKey = (key: string, round: boolean): string => (round ? `${key} round` : key);

/** The view as it stands now, with whatever was changed about it. */
export function currentFraming(p: Project, key = get().key, round = get().round, aspect = aspectOf(round)): Framing | null {
  return get().moved[movedKey(key, round)] ?? framingOf(p, key, aspect, round);
}

export function changeFraming(f: (v: Framing) => Framing, key = get().key, round = get().round): void {
  const now = currentFraming(getState().project, key, round);
  // Views of a film's scenes belong to the design, so changes to them can be undone like all others.
  if (now && sceneOf(getState().project, key)) return setScene(key.slice(5), 'Change scene', (s) => { s.view = f(now); }, 'film-view');
  if (now) set((s) => ({ moved: { ...s.moved, [movedKey(key, round)]: f(now) } }));
}

export function resetFraming(key = get().key, round = get().round): void {
  set((s) => ({ moved: Object.fromEntries(Object.entries(s.moved).filter(([k]) => k !== movedKey(key, round))) }));
}

export const wasMoved = (s: RenderState, key = s.key): boolean => movedKey(key, s.round) in s.moved;

/** Changes over between pictures and film. */
export function turnTo(mode: RenderState['mode']): void {
  if (mode === get().mode) return;
  const first = scenesOf(getState().project)[0];
  set({ mode, key: mode === 'pictures' ? 'outside:corner' : `film:${first?.id ?? ''}`, playhead: null, playing: false, round: false, open: null, beside: null, focusing: false });
}

/** Sets a view up in the middle of the page. */
export function choose(key: string): void {
  set({ key, mode: 'pictures', playhead: null, playing: false, open: null, beside: null, focusing: false, ...(isFloor(key) ? { round: false } : {}) });
}

const patch = (id: string, f: Partial<Picture>): void => set((s) => ({ pictures: s.pictures.map((p) => (p.id === id ? { ...p, ...f } : p)) }));
export const pictureOf = (id: string | null): Picture | undefined => get().pictures.find((p) => p.id === id);

// ---------- light and looks ----------

const light = new Map<string, Raw>();
/** Bytes of picture light that may stay in memory. Two pictures of 8K, or about sixteen of 4K. */
const MOST = 8e8;

function keepLight(id: string, raw: Raw): void {
  light.set(id, raw);
  let sum = [...light.values()].reduce((t, r) => t + r.light.byteLength, 0);
  for (const [k, r] of light) {
    if (sum <= MOST || k === id) break;
    light.delete(k);
    sum -= r.light.byteLength;
  }
  set({ lit: [...light.keys()] });
}

const optionsOf = (p: PictureNote): DevelopOptions => developed(p.kind === 'floor' ? { ...p.grade, corners: 0 } : p.grade, p.exposure, p.framing.inside, p.base);

/** The finished picture, ready to be put on screen. `most` asks for a smaller one that comes at once. */
export async function pictureImage(p: Picture, most?: number): Promise<ImageBitmap> {
  const raw = light.get(p.id);
  if (raw) return (await (most ? quick : slow).ask({ of: p.id, light: raw.light, width: raw.width, height: raw.height, options: optionsOf(p), out: 'show', most })).bitmap!;
  const png = await desktop.picture(p.id, p.house);
  return createImageBitmap(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
}

const noteOf = ({ state: _s, stage: _g, done: _d, left: _l, error: _e, face: _f, ...note }: Picture): PictureNote => note;

/** Develops the picture in full and puts it away in the app's folder. */
async function putAway(id: string): Promise<void> {
  const p = pictureOf(id);
  const raw = light.get(id);
  if (!p || !raw) return;
  const say = await slow.ask({ of: id, light: raw.light, width: raw.width, height: raw.height, options: optionsOf(p), out: 'png', thumb: true });
  patch(id, { thumb: say.thumb! });
  const now = pictureOf(id);
  if (now) await desktop.keepPicture(id, now.house, JSON.stringify(noteOf(now)), say.bytes!);
}

const settling = new Map<string, ReturnType<typeof setTimeout>>();

/** Changes how a finished picture looks. The file follows when nothing has been changed for a while. */
export function regrade(id: string, grade: Grade): void {
  patch(id, { grade });
  clearTimeout(settling.get(id));
  settling.set(id, setTimeout(() => {
    settling.delete(id);
    void putAway(id).catch((e) => toast(`The picture could not be kept. ${message(e)}`, 'bad'));
  }, 1500));
}

export function rename(id: string, name: string): void {
  patch(id, { name });
  const p = pictureOf(id);
  if (p?.state === 'done') void desktop.keepPicture(id, p.house, JSON.stringify(noteOf(p)), null).catch(() => undefined);
}

// ---------- the list ----------

const read = new Set<Id>();

/** Brings back the pictures that were made of this house before. */
export async function fetchPictures(house: Id): Promise<void> {
  if (read.has(house)) return;
  read.add(house);
  const notes = await desktop.pictures(house).catch(() => [] as string[]);
  const have = new Set(get().pictures.map((p) => p.id));
  const old: Picture[] = [];
  for (const n of notes) {
    try {
      const p = JSON.parse(n) as PictureNote;
      if (!have.has(p.id)) old.push({ ...p, state: 'done', stage: 'clean', done: 1, left: null, face: null });
    } catch {
      // A damaged note is not worth stopping for.
    }
  }
  if (old.length) set((s) => ({ pictures: [...s.pictures, ...old].sort((a, b) => b.at - a.at) }));
}

// Another house has other views. Pictures that are still being made carry on.
useStore.subscribe((s, was) => {
  if (s.project.id !== was.project.id) set({ mode: 'pictures', playhead: null, playing: false, snaps: {}, key: 'outside:corner', round: false, moved: {}, ticks: [], open: null, beside: null, focusing: false });
});

export function remove(id: string): void {
  const p = pictureOf(id);
  if (!p) return;
  if (p.state === 'working') return stop(id);
  jobs.delete(id);
  const at = get().pictures.indexOf(p);
  set((s) => ({ pictures: s.pictures.filter((q) => q.id !== id), open: s.open === id ? null : s.open, beside: s.beside === id ? null : s.beside }));
  if (p.state !== 'done') return;
  const forget = setTimeout(() => {
    light.delete(id);
    set({ lit: [...light.keys()] });
    void desktop.dropPicture(id, p.house).catch(() => undefined);
  }, 9000);
  toast(`${p.name} is deleted`, 'info', { label: 'Undo', run: () => {
    clearTimeout(forget);
    set((s) => ({ pictures: [...s.pictures.slice(0, at), p, ...s.pictures.slice(at)] }));
  } });
}

// ---------- files ----------

/** Ending of a picture's file: films have only one. */
const fileType = (p: Picture, type: 'png' | 'jpeg'): string => (p.kind === 'film' ? 'mp4' : type === 'png' ? 'png' : 'jpg');
const fileName = (p: Picture, ext: string): string => `${getState().project.name} - ${p.name}.${ext}`.replace(/[<>:"/\\|?*]/g, '-');

export const filmBytes = (p: Picture): Promise<Uint8Array> => desktop.picture(p.id, p.house);

async function fileOf(p: Picture, type: 'png' | 'jpeg'): Promise<Uint8Array> {
  if (p.kind === 'film') return filmBytes(p);
  const raw = light.get(p.id);
  if (raw) return (await slow.ask({ of: p.id, light: raw.light, width: raw.width, height: raw.height, options: optionsOf(p), out: type, panorama: p.kind === 'panorama' })).bytes!;
  const png = await desktop.picture(p.id, p.house);
  if (type === 'png') return png;
  const image = await createImageBitmap(new Blob([png as Uint8Array<ArrayBuffer>], { type: 'image/png' }));
  const c = new OffscreenCanvas(image.width, image.height);
  c.getContext('2d')!.drawImage(image, 0, 0);
  image.close();
  const bytes = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg', quality: 0.95 })).arrayBuffer());
  return p.kind === 'panorama' ? (await import('@/render/develop.worker')).markPanorama(bytes, p.width, p.height) : bytes;
}

async function busy<T>(text: string, f: () => Promise<T>): Promise<T | null> {
  setState({ busy: text });
  try {
    return await f();
  } catch (e) {
    toast(`That did not work. ${message(e)}`, 'bad');
    return null;
  } finally {
    setState({ busy: null });
  }
}

export async function savePicture(p: Picture, type: 'png' | 'jpeg' = 'jpeg'): Promise<void> {
  const ext = fileType(p, type);
  const path = await busy(p.kind === 'film' ? 'Saving the film' : 'Saving the picture', async () => desktop.saveAs(fileName(p, ext), [{ label: { mp4: 'MP4 film', png: 'PNG picture', jpg: 'JPEG picture' }[ext]!, ext: [ext] }], await fileOf(p, type)));
  if (path) toast(`Saved ${path.split(/[\\/]/).at(-1)}`, 'good', { label: 'Show in folder', run: () => void desktop.reveal(path) });
}

export async function saveAll(list: readonly Picture[]): Promise<void> {
  const names = new Set<string>();
  const path = await busy('Saving the pictures', async () => {
    const files: { name: string; bytes: Uint8Array }[] = [];
    for (const p of list) {
      const ext = fileType(p, 'jpeg');
      let name = fileName(p, ext);
      for (let i = 2; names.has(name); i++) name = fileName({ ...p, name: `${p.name} ${i}` }, ext);
      names.add(name);
      files.push({ name, bytes: await fileOf(p, 'jpeg') });
    }
    return desktop.saveFolder(files);
  });
  if (path) toast(`Saved ${list.length} pictures`, 'good', { label: 'Show folder', run: () => void desktop.reveal(path) });
}

export async function copyPicture(p: Picture): Promise<void> {
  await busy('Copying the picture', async () => {
    const bytes = await fileOf(p, 'png');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/png' }) })]);
    toast('Copied. Paste it wherever you need it.', 'good');
  });
}

// ---------- making pictures ----------

interface Job {
  project: Project;
  /** Nothing for films, which know their own. */
  setup: PictureSetup | null;
}

const jobs = new Map<string, Job>();
let stopping: { id: string; by: AbortController } | null = null;
let running = false;

/** Queues pictures of some views and starts on them. */
export function make(list: { entry: Entry; hour?: Hour }[], open = true): void {
  const { project, prefs: { render: r } } = getState();
  const { round } = get();
  const made: Picture[] = [];
  for (const { entry, hour } of list) {
    const floor = isFloor(entry.key);
    const all = round && !floor;
    let framing = currentFraming(project, entry.key, all);
    if (!framing) continue;
    if (hour) framing = { ...framing, ...lightAt(project, hour, framing.sun?.day) };
    const id = newId('pic');
    const kind = floor ? 'floor' : all ? 'panorama' : 'photo';
    const [width, height] = all ? [r.round, r.round / 2] : [r.width, r.height];
    const name = `${entry.title}${hour ? ` ${HOURS.find((h) => h.id === hour)!.title}` : ''}${all ? ', all round' : ''}`;
    const lit = inLightOf(project, framing);
    jobs.set(id, { project: lit, setup: { kind, width, height, samples: r.samples, engine: r.engine, clay: r.clay, straight: r.straight, levelId: framing.levelId } });
    made.push({
      id, house: project.id, name, at: Date.now() + made.length, kind, width, height, samples: r.samples, clay: r.clay, straight: r.straight, key: entry.key, framing, grade: r.grade, exposure: 0,
      base: { look: lit.settings.look, exposure: lit.settings.exposure }, device: '', seconds: 0, thumb: '', state: 'waiting', stage: 'scene', done: 0, left: null, face: null,
    });
  }
  if (!made.length) return;
  set((s) => ({ pictures: [...made.toReversed(), ...s.pictures], ticks: [], ...(open ? { open: made[0]!.id, beside: null } : {}) }));
  void run();
}

/** Queues the film that is set up and starts on it. */
export function shoot(): void {
  const { project, prefs: { render: r } } = getState();
  const scenes = scenesOf(project);
  if (!scenes.length) return;
  const f = r.film;
  const size = filmSize(f.shape, f.lines);
  const setup: FilmSetup = { ...size, fps: f.fps, fade: f.fade, ends: f.ends, title: project.film?.title ?? project.name, quality: f.quality, samples: f.samples, engine: r.engine, clay: r.clay, straight: r.straight, grade: r.grade };
  const id = newId('pic');
  const count = get().pictures.filter((p) => p.kind === 'film' && p.house === project.id).length;
  jobs.set(id, { project, setup: null });
  const film: Picture = {
    id, house: project.id, name: count ? `Film ${count + 1}` : 'Film', at: Date.now(), kind: 'film', ...size, samples: f.quality === 'photo' ? f.samples : 0, clay: r.clay, straight: r.straight, film: { scenes, setup, length: new Script(scenes, f.fps, f.fade).seconds },
    key: `film:${scenes[0]!.id}`, framing: scenes[0]!.view, grade: r.grade, exposure: 0, base: { look: project.settings.look, exposure: project.settings.exposure }, device: '', seconds: 0, thumb: '', state: 'waiting', stage: 'scene', done: 0, left: null, face: null,
  };
  set((s) => ({ pictures: [film, ...s.pictures], playhead: null, playing: false, open: id, beside: null }));
  void run();
}

/** Makes a picture once more, of the design as it is now. */
export function again(p: Picture): void {
  const { project, prefs: { render: r } } = getState();
  const id = newId('pic');
  jobs.set(id, p.kind === 'film' ? { project, setup: null } : { project: inLightOf(project, p.framing), setup: { kind: p.kind, width: p.width, height: p.height, samples: p.samples, engine: r.engine, clay: p.clay, straight: p.straight, levelId: p.framing.levelId } });
  const next: Picture = { ...p, id, at: Date.now(), state: 'waiting', stage: 'scene', done: 0, left: null, face: null, error: undefined, thumb: '' };
  set((s) => ({ pictures: [next, ...s.pictures.filter((q) => q.id !== p.id || q.state === 'done')], open: id, beside: null }));
  void run();
}

export function stop(id: string): void {
  if (stopping?.id === id) stopping.by.abort();
  else remove(id);
}

export function stopAll(): void {
  for (const p of get().pictures) if (p.state === 'waiting') remove(p.id);
  stopping?.by.abort();
}

/** People can do something about a missing cleaner, so they hear of it once. */
let told = false;
function sayPlain(): void {
  if (!told) toast("The finest noise cleaner did not start, so the app's own is used. Installing “Microsoft Visual C++ Redistributable (x64)” from microsoft.com usually helps.", 'bad');
  told = true;
}

async function run(): Promise<void> {
  if (running) return;
  running = true;
  cleaner.missing ??= sayPlain;
  let studio: Studio | null = null;
  let last: Picture | null = null;
  let made = 0;
  try {
    for (;;) {
      const next = get().pictures.filter((p) => p.state === 'waiting' && jobs.has(p.id)).at(-1);
      if (!next) break;
      const job = jobs.get(next.id)!;
      const by = new AbortController();
      stopping = { id: next.id, by };
      patch(next.id, { state: 'working' });
      try {
        const { film } = next;
        if (!studio && film?.setup.quality !== 'quick') {
          const live = liveView();
          const { tracer, giveBack } = await live.borrow();
          studio = new Studio(tracer, giveBack, () => live.built);
        }
        if (film) {
          const got = await makeFilm(job.project, film.scenes, film.setup, studio, !liveView().software, {
            signal: by.signal,
            progress: (stage, done, left) => patch(next.id, { stage, done, left }),
            face: (image) => putFace(next.id, image),
          });
          if (!got) {
            drop(next.id);
            continue;
          }
          const pixels = (next.width * next.height * film.length * film.setup.fps) / 1e6;
          if (film.setup.quality === 'quick') setRender({ speed: { ...getState().prefs.render.speed, film: pixels / got.seconds } });
          patch(next.id, { device: got.device, seconds: got.seconds, thumb: got.thumb });
          await desktop.keepPicture(next.id, next.house, JSON.stringify(noteOf(pictureOf(next.id)!)), got.bytes);
          patch(next.id, { state: 'done', done: 1, left: null });
          last = pictureOf(next.id) ?? null;
          made++;
          continue;
        }
        const raw = await studio!.paint(job.project, next.framing, job.setup!, {
          signal: by.signal,
          progress: (stage, done, left) => patch(next.id, { stage, done, left }),
          preview: (rgb, width, height, exposure) => void showFace(next.id, rgb, width, height, exposure),
        });
        if (!raw) {
          drop(next.id);
          continue;
        }
        const { prefs } = getState();
        const by1 = raw.card ? 'gpu' : 'cpu';
        const was = prefs.render.speed[by1];
        setRender({ speed: { ...prefs.render.speed, [by1]: was ? was * 0.6 + raw.speed * 0.4 : raw.speed } });
        keepLight(next.id, raw);
        patch(next.id, { state: 'done', done: 1, left: null, exposure: raw.exposure, device: raw.device, seconds: raw.seconds });
        await putAway(next.id);
        last = pictureOf(next.id) ?? null;
        made++;
      } catch (e) {
        console.error('Picture:', e);
        patch(next.id, { state: 'failed', error: message(e), left: null });
      } finally {
        jobs.delete(next.id);
        stopping = null;
      }
    }
  } finally {
    studio?.close();
    running = false;
  }
  if (get().pictures.some((p) => p.state === 'waiting' && jobs.has(p.id))) return run();
  if (last && getState().workspace !== 'render') {
    const { id, name } = last;
    toast(made === 1 ? (last.kind === 'film' ? `${name} is ready` : `The picture of ${name} is ready`) : `${made} pictures are ready`, 'good', { label: 'Show', run: () => { set({ open: id, beside: null }); setState({ workspace: 'render' }); } });
  }
}

function drop(id: string): void {
  set((s) => ({ pictures: s.pictures.filter((p) => p.id !== id), open: s.open === id ? null : s.open, beside: s.beside === id ? null : s.beside }));
}

/** Shows how far a picture has come, and lets go of the look before. */
function putFace(id: string, face: ImageBitmap): void {
  const old = pictureOf(id)?.face;
  patch(id, { face });
  // Whoever still draws the old one does so before the next frame.
  if (old) setTimeout(() => old.close(), 200);
}

const facing = new Set<string>();

async function showFace(id: string, rgb: Light, width: number, height: number, exposure: number): Promise<void> {
  // A look that comes while the last one is still being developed is left out. More will follow.
  if (facing.has(id)) return;
  facing.add(id);
  try {
    const p = pictureOf(id);
    if (!p) return;
    const { bitmap } = await quick.ask({ of: `${id} face`, light: rgb.slice(), width, height, options: { ...optionsOf({ ...p, exposure }), bloom: 0 }, out: 'show' });
    putFace(id, bitmap!);
  } finally {
    facing.delete(id);
  }
}

// ---------- telling ----------

export function timeText(seconds: number): string {
  if (seconds < 55) return `${Math.max(5, Math.round(seconds / 5) * 5)} s`;
  const m = Math.round(seconds / 60);
  if (m < 60) return `${Math.max(1, m)} min`;
  const h = Math.floor(m / 60);
  return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
}

/** Seconds that pictures with the present settings take, once this computer has made one. */
export function guess(count: number, round: boolean, card: boolean): number | null {
  const r = getState().prefs.render;
  const speed = r.speed[card ? 'gpu' : 'cpu'];
  if (!speed) return null;
  const px = round ? (r.round * r.round) / 2 : r.width * r.height;
  return count * ((px * r.samples) / 1e6 / speed + 4);
}

/** Seconds that a film with the present settings takes, once this computer has made something like it. */
export function guessFilm(frames: number, card: boolean): number | null {
  const r = getState().prefs.render;
  const { width, height } = filmSize(r.film.shape, r.film.lines);
  const px = (frames * width * height) / 1e6;
  if (r.film.quality === 'quick') return r.speed.film ? px / r.speed.film : null;
  const speed = r.speed[card && r.engine !== 'cpu' ? 'gpu' : 'cpu'];
  return speed ? (px * r.film.samples) / speed + frames * 0.6 : null;
}

export interface Card {
  name: string | null;
  trouble: string | null;
}

let card: Promise<Card> | null = null;
/** Which graphics card traces pictures, or why none does. */
export const cardInfo = (): Promise<Card> => (card ??= graphicsCard().then((g) => ({ name: g?.name ?? null, trouble: cardTrouble() })));
