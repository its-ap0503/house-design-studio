import * as THREE from 'three';
import type { Film, FilmScene, Id, Project } from '@/model/types';
import { newId } from '@/model/ids';
import { Script, dayLong, lightOf, poseAt, roomToMove, tour } from '@/render/film';
import { edit, getState } from '@/store/store';
import { liveView } from '@/view3d/live';
import { currentFraming, useRender } from './engine';
import { type Entry, framingOf } from './views';

/* The film that is being put together: its scenes, and the preview that plays them in the live view. */

export const scenesOf = (p: Project): readonly FilmScene[] => p.film?.scenes ?? [];
export const sceneOf = (p: Project, key: string): FilmScene | undefined => scenesOf(p).find((s) => `film:${s.id}` === key);

/** Pixels of a film. */
export function filmSize(shape = getState().prefs.render.film.shape, lines = getState().prefs.render.film.lines): { width: number; height: number } {
  const long = (lines * 16) / 9;
  return shape === '16:9' ? { width: long, height: lines } : shape === '9:16' ? { width: lines, height: long } : { width: lines, height: lines };
}

export const filmAspect = (): number => {
  const { width, height } = filmSize();
  return width / height;
};

export function scriptOf(p: Project): Script {
  const { fade, fps } = getState().prefs.render.film;
  return new Script(scenesOf(p), fps, fade);
}

export function editFilm(label: string, f: (film: Film) => void, key?: string): void {
  edit(label, (p) => {
    p.film ??= { scenes: [] };
    f(p.film);
  }, { key });
}

export function setScene(id: Id, label: string, f: (s: FilmScene) => void, key?: string): void {
  editFilm(label, (film) => {
    const s = film.scenes.find((q) => q.id === id);
    if (s) f(s);
  }, key && `${key}:${id}`);
}

/** Puts a scene on the set. */
export const openScene = (id: Id | undefined): void => useRender.setState({ key: id ? `film:${id}` : 'film:', playhead: null, playing: false, open: null, beside: null, focusing: false });

export function startTour(): void {
  const { project } = getState();
  const scenes = tour(project, filmAspect());
  editFilm('Tour of the house', (f) => { f.scenes = scenes; });
  openScene(scenes[0]?.id);
}

const sceneFrom = (p: Project, e: Entry): FilmScene | null => {
  const view = currentFraming(p, e.key, false, filmAspect()) ?? framingOf(p, e.key, filmAspect(), false);
  return view && { id: newId('sc'), name: e.title, view, move: view.inside ? 'slide' : 'round', strength: 0.4, seconds: 4 };
};

/** Puts scenes in behind the one that is open. */
function insert(scenes: FilmScene[], label: string): void {
  const { project } = getState();
  const list = scenesOf(project);
  const at = list.findIndex((s) => `film:${s.id}` === useRender.getState().key);
  editFilm(label, (f) => { f.scenes.splice(at < 0 ? f.scenes.length : at + 1, 0, ...scenes); });
  openScene(scenes[0]?.id);
}

export function addScene(e: Entry): void {
  const s = sceneFrom(getState().project, e);
  if (s) insert([s], 'Add scene');
}

/** A scene from before sunrise until the lamps are on. */
export function addDay(e: Entry): void {
  const { project } = getState();
  const s = sceneFrom(project, e);
  if (s) insert([dayLong(project, s.name, s.view)], 'Sunrise to dusk');
}

export function copyScene(id: Id): void {
  const s = scenesOf(getState().project).find((q) => q.id === id);
  if (s) insert([{ ...s, id: newId('sc') }], 'Repeat scene');
}

export function removeScene(id: Id): void {
  const list = scenesOf(getState().project);
  const at = list.findIndex((s) => s.id === id);
  if (at < 0) return;
  const next = list[at + 1] ?? list[at - 1];
  editFilm('Delete scene', (f) => { f.scenes.splice(at, 1); });
  if (useRender.getState().key === `film:${id}`) openScene(next?.id);
}

export function moveScene(id: Id, to: number): void {
  const from = scenesOf(getState().project).findIndex((s) => s.id === id);
  if (from < 0 || to < 0 || to >= scenesOf(getState().project).length || to === from) return;
  editFilm('Move scene', (f) => { f.scenes.splice(to, 0, ...f.scenes.splice(from, 1)); });
}

// ---------- preview ----------

const spans = new WeakMap<Project['entities'], Map<FilmScene, [number, number]>>();
/** Room to move of a scene, worked out once for a design. */
function spanOf(p: Project, s: FilmScene): [number, number] {
  let m = spans.get(p.entities);
  if (!m) spans.set(p.entities, (m = new Map()));
  let r = m.get(s);
  if (!r) m.set(s, (r = roomToMove(p, s)));
  return r;
}

let on: { scene: FilmScene; hour: number } | null = null;

/** Shows the film in the live view as it is at a time, without its fades. */
export function show(seconds: number): void {
  const { project: p } = getState();
  const list = scenesOf(p);
  if (!list.length) return;
  const script = scriptOf(p);
  const { scene, k } = script.at(Math.max(0, Math.min(script.frames - 1, seconds * script.fps)));
  const s = list[scene]!;
  const live = liveView();
  const cut = on?.scene !== s;
  const hour = s.until === undefined ? 0 : Math.round(k * 200) / 200;
  if (cut) live.setOptions({ mode: s.view.inside ? 'walk' : 'house', levelId: s.view.levelId ?? p.levels.at(-1)!.id, refine: false });
  // A new sky takes a moment. The next one is asked for when the last has come.
  if (cut || (hour !== on!.hour && live.skyThere)) {
    live.setProject(lightOf(p, s, hour).project);
    on = { scene: s, hour };
    if (cut) useRender.setState({ key: `film:${s.id}` });
  }
  const v = poseAt(s, k, spanOf(p, s));
  const c = live.camera;
  c.position.set(...v.position);
  c.fov = v.fov;
  c.near = 0.06;
  c.updateProjectionMatrix();
  c.lookAt(new THREE.Vector3(...v.target));
  if (cut) live.cut();
  else live.invalidate();
  if (k > 0.45 && !useRender.getState().snaps[s.id] && !cut) snap(s.id);
}

/** Keeps what the live view shows as the small picture of a scene, once its light is there. */
export function snap(id: Id): void {
  if (!liveView().settled) return;
  const small = liveView().snapshot(192, 108);
  useRender.setState((s) => ({ snaps: { ...s.snaps, [id]: small } }));
}


/** The view goes back to being set up, and forgets which scene was on. */
export const leavePreview = (): void => { on = null; };

let raf = 0;
/** Plays the film, or only a part of it, from a time on. */
export function play(from = 0, until = Infinity): void {
  const total = scriptOf(getState().project).seconds;
  const start = performance.now() - from * 1000;
  cancelAnimationFrame(raf);
  useRender.setState({ playing: true, playhead: from, open: null, beside: null, focusing: false });
  const end = Math.min(until, total);
  const step = (): void => {
    if (!useRender.getState().playing) return;
    const t = (performance.now() - start) / 1000;
    show(Math.min(t, end));
    if (t >= end) return pause(end >= total ? 0 : end);
    useRender.setState({ playhead: t });
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}

/** Stops and stays where it is, or goes to a time. */
export function pause(at?: number): void {
  cancelAnimationFrame(raf);
  useRender.setState((s) => ({ playing: false, playhead: at ?? s.playhead }));
  const { playhead } = useRender.getState();
  if (at !== undefined && playhead !== null) show(playhead);
}

export function seek(t: number): void {
  cancelAnimationFrame(raf);
  useRender.setState({ playing: false, playhead: t, open: null, beside: null, focusing: false });
  show(t);
}

/** Plays the scene that is open, to try its movement. */
export function tryScene(id: Id): void {
  const { project } = getState();
  const script = scriptOf(project);
  const i = scenesOf(project).findIndex((s) => s.id === id);
  const part = script.parts[i];
  if (part) play(part.from / script.fps, (part.from + part.count - (i < script.parts.length - 1 ? script.fade : 0) - 1) / script.fps);
}
