import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { BookmarkPlus, Focus, Rotate3d } from 'lucide-react';
import { newId } from '@/model/ids';
import { edit, getState, setState, toast, useStore } from '@/store/store';
import { type LiveStatus, liveView } from '@/view3d/live';
import { Button, Seg } from '../kit';
import { navigator3d, panes } from '../panes';
import { aspectOf, changeFraming, choose, currentFraming, resetFraming, useRender, wasMoved } from './engine';
import { leavePreview, openScene, sceneOf, show, snap } from './films';
import { type Framing, asSaved, framingOf, inLightOf, isFloor, viewsOf } from './views';

const near = (a: number, b: number, by = 2e-3): boolean => Math.abs(a - b) < by;

/** Whether two views look the same way from the same place, however far away their targets were put. */
function same(a: Pick<Framing, 'position' | 'target' | 'fov'>, b: Pick<Framing, 'position' | 'target' | 'fov'>): boolean {
  const way = (v: typeof a): THREE.Vector3 => new THREE.Vector3(...v.target).sub(new THREE.Vector3(...v.position)).normalize();
  return near(a.fov, b.fov, 0.02) && a.position.every((x, i) => near(x, b.position[i]!)) && way(a).distanceTo(way(b)) < 2e-3;
}

/** Puts the camera where a view stands. */
function place(f: Framing, floor: number): void {
  const live = liveView();
  const nav = navigator3d();
  if (f.inside) {
    nav.set(f);
    nav.walk(new THREE.Vector3(...f.position), floor);
    nav.eye = f.position[1] - floor;
  } else nav.stopWalking();
  nav.set(f);
  live.cut();
}

/** Keeps a view with the design, or writes the changes to a saved one back to it. */
export function saveView(): void {
  const { project } = getState();
  const { key, round } = useRender.getState();
  const f = currentFraming(project);
  if (!f) return;
  const id = key.startsWith('saved:') ? key.slice(6) : null;
  if (id) {
    edit('Change view', (p) => { const i = p.cameras.findIndex((c) => c.id === id); if (i >= 0) p.cameras[i] = { ...asSaved(f), id, name: p.cameras[i]!.name }; });
    resetFraming(key, round);
    return toast('The view is changed', 'good');
  }
  const made = newId('k');
  const entry = viewsOf(project).flatMap((g) => g.items).find((e) => e.key === key);
  const taken = new Set(project.cameras.map((c) => c.name));
  let name = entry?.title ?? 'View';
  for (let i = 2; taken.has(name); i++) name = `${entry?.title ?? 'View'} ${i}`;
  edit('Save view', (p) => { p.cameras.push({ ...asSaved(f), id: made, name }); });
  resetFraming(key, round);
  choose(`saved:${made}`);
  toast(`Saved as ${name}. It stays with the design.`, 'good');
}

/** The live view in the shape of the picture. What is in it is what the picture will show. */
export function Viewport() {
  const box = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const project = useStore((s) => s.project);
  const prefs = useStore((s) => s.prefs);
  const state = useRender();
  const { key, round, focusing, mode, playhead, playing } = state;
  /** The film is shown at some moment instead of the view that is being set up. */
  const preview = playhead !== null;
  const [status, setStatus] = useState<LiveStatus>({ stage: 'idle', samples: 0, limit: 1 });
  const live = liveView();
  const { render } = prefs;
  const all = round && !isFloor(key);
  const aspect = aspectOf(all);
  const f = currentFraming(project, key, all) ?? framingOf(project, 'outside:corner', aspect, false)!;
  const floor = project.levels.find((l) => l.id === f.levelId)?.elevation ?? 0;

  // The canvas takes the largest room of the right shape.
  useEffect(() => {
    const [outer, el] = [box.current!, host.current!];
    el.prepend(live.canvas);
    const fit = (): void => {
      const pad = 24;
      const [w, h] = [Math.max(40, outer.clientWidth - pad * 2), Math.max(40, outer.clientHeight - pad * 2 - 40)];
      const width = Math.min(w, h * aspect);
      el.style.width = `${Math.round(width)}px`;
      el.style.height = `${Math.round(width / aspect)}px`;
      live.resize(Math.round(width), Math.round(width / aspect), devicePixelRatio || 1);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(outer);
    return () => watch.disconnect();
  }, [live, aspect]);

  useEffect(() => {
    live.onStatus = setStatus;
    setStatus(live.status);
    live.mark([], null);
    return () => {
      live.onStatus = () => undefined;
      live.setPicture({ upright: false, grade: null });
      live.canvas.remove();
    };
  }, [live]);

  const { sun, sky, lamps, exposure } = f;
  useEffect(() => {
    if (!preview) live.setProject(inLightOf(project, { sun, sky, lamps, exposure }));
    else if (!useRender.getState().playing) show(useRender.getState().playhead ?? 0);
  }, [live, project, sun, sky, lamps, exposure, preview]);
  useEffect(() => live.setPicture({ upright: render.straight && !all && !isFloor(key), grade: render.grade }), [live, render.straight, render.grade, all, key]);
  const quality = prefs.view.quality === 'auto' ? (live.software ? 'light' : 'balanced') : prefs.view.quality;
  useEffect(() => {
    if (preview) return;
    live.setOptions({ mode: isFloor(key) ? 'floor' : f.inside ? 'walk' : 'house', levelId: f.levelId ?? project.levels.at(-1)!.id, refine: prefs.view.refine, quality, shadows: true, structure: false });
  }, [live, key, f.inside, f.levelId, project.levels, prefs.view.refine, quality, preview]);

  // Goes to the view when another one is chosen or the changes to it are undone, and notes where the camera is moved to.
  const own = useRef<{ id: string; f: Framing } | null>(null);
  const id = `${key} ${all}`;
  useEffect(() => {
    if (preview) {
      own.current = null;
      return;
    }
    leavePreview();
    const o = own.current;
    if (o?.id === id && o.f.inside === f.inside && same(o.f, f)) return;
    place(f, floor);
    own.current = { id, f };
  });
  useEffect(() => {
    let timer = 0;
    const look = (): void => {
      if (useRender.getState().playhead !== null) return;
      const v = live.view();
      if (own.current?.id !== id || same(own.current.f, v)) return;
      own.current = { id, f: { ...own.current.f, ...v } };
      clearTimeout(timer);
      timer = window.setTimeout(() => changeFraming((q) => ({ ...q, ...live.view() }), key, all), 160);
    };
    live.after.add(look);
    const nav = navigator3d();
    const was = nav.onLevel;
    nav.onLevel = (y) => {
      const l = getState().project.levels.filter((q) => q.elevation <= y + 0.4).sort((a, b) => b.elevation - a.elevation)[0];
      if (l && currentFraming(getState().project, key, all)?.levelId !== l.id) changeFraming((q) => ({ ...q, levelId: l.id }), key, all);
    };
    nav.isDoor = (id) => { const e = id ? getState().project.entities[id] : null; return e?.kind === 'opening' && e.type !== 'window'; };
    panes.framing = !preview;
    return () => {
      // What was still on its way belongs to the view that is left.
      clearTimeout(timer);
      const o = own.current;
      const kept = currentFraming(getState().project, key, all);
      if (o?.id === id && kept && !same(o.f, kept)) changeFraming((q) => ({ ...q, position: o.f.position, target: o.f.target, fov: o.f.fov }), key, all);
      live.after.delete(look);
      nav.onLevel = was;
      nav.releaseKeys();
      panes.framing = false;
    };
  }, [live, key, all, id, preview]);

  useEffect(() => {
    const el = host.current!;
    const nav = navigator3d();
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      if (useRender.getState().playhead !== null) return;
      const hit = live.cast(live.rayAt(e.clientX, e.clientY));
      nav.zoom(e.deltaY * (e.deltaMode === 1 ? 30 : 1), hit ? new THREE.Vector3(...hit.point) : null);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [live]);

  const drag = useRef<{ x: number; y: number; slide: boolean } | null>(null);
  const focusAt = (x: number, y: number): void => {
    const hit = live.cast(live.rayAt(x, y));
    useRender.setState({ focusing: false });
    if (!hit) return;
    // The plane that is sharp lies across the view, so only the distance along it counts.
    const to = new THREE.Vector3(...hit.point).sub(live.camera.position).dot(live.camera.getWorldDirection(new THREE.Vector3()));
    changeFraming((q) => ({ ...q, focus: Math.max(0.2, to), aperture: q.aperture || 0.04 }));
  };
  // A small picture of the scene for the timeline, once its light is there.
  const scene = sceneOf(project, key);
  useEffect(() => {
    if (!scene || preview) return;
    const timer = setTimeout(() => snap(scene.id), 900);
    return () => clearTimeout(timer);
  }, [live, scene, preview, status.stage]);

  const making = state.pictures.some((p) => p.state === 'working');
  const saved = key.startsWith('saved:');
  const changed = wasMoved(state, key);
  return (
    <div className="framing" ref={box}>
      <div className="framing-bar">
        {mode === 'pictures' && !isFloor(key) && <Seg value={all ? 'round' : 'photo'} onChange={(v) => useRender.setState({ round: v === 'round', focusing: false })} options={[{ value: 'photo', label: 'Photo', tip: 'An ordinary picture' }, { value: 'round', label: <><Rotate3d size={15} /> 360°</>, tip: 'Everything around one point, to look about in' }]} />}
        <span className="note">{preview ? 'This is how the film will run. In the finished film its scenes fade into each other.' : all ? 'The picture takes in everything around this point.' : f.inside ? 'Drag to look, right-drag to move, W A S D to walk, wheel for the lens' : 'Drag to turn, right-drag to move, wheel to come closer'}</span>
        {mode === 'pictures' ? <Button small icon={<BookmarkPlus size={14} />} disabled={saved && !changed} onClick={saveView}>{saved ? 'Keep changes' : 'Save view'}</Button>
          : preview && <Button small onClick={() => openScene(scene?.id)}>Set up this scene</Button>}
      </div>
      <div className={`framing-host ${focusing ? 'focusing' : ''}`} ref={host} onContextMenu={(e) => e.preventDefault()}
        onPointerDown={(e) => {
          if (preview) return openScene(scene?.id);
          if (focusing) return focusAt(e.clientX, e.clientY);
          e.currentTarget.setPointerCapture(e.pointerId);
          (document.activeElement as HTMLElement | null)?.blur();
          navigator3d().halt();
          drag.current = { x: e.clientX, y: e.clientY, slide: e.button !== 0 || e.shiftKey };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
          [d.x, d.y] = [e.clientX, e.clientY];
          if (d.slide) navigator3d().slide(dx, dy);
          else navigator3d().orbit(dx, dy);
        }}
        onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }}
        onDoubleClick={(e) => { if (!f.inside) return; const hit = live.cast(live.rayAt(e.clientX, e.clientY)); if (hit) navigator3d().goTo(new THREE.Vector3(...hit.point), new THREE.Vector3(...hit.normal)); }}>
        {focusing && <div className="badge" style={{ left: 10, top: 10 }}><Focus size={13} style={{ verticalAlign: -2 }} /> Click what should be sharp</div>}
        {making && f.inside && <div className="badge" style={{ right: 10, bottom: 10 }}>The light of this preview is rough while pictures are being made</div>}
        {!making && !preview && prefs.view.refine && status.stage !== 'idle' && status.stage !== 'done' && (
          <div className="photo-state">
            <span>{status.stage === 'light' ? 'Working out the light' : 'Refining the preview'}</span>
            <div className="bar"><i style={{ width: status.stage === 'light' ? '8%' : `${Math.max(8, (Math.log(status.samples + 1) / Math.log(status.limit + 1)) * 100)}%` }} /></div>
          </div>
        )}
      </div>
    </div>
  );
}

/** Leaves the page for the drawing board, for a house that has nothing to show yet. */
export const toDesign = (): void => setState({ workspace: 'design' });
