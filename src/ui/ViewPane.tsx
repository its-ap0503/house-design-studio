import { useEffect, useRef, useState } from 'react';
import { Camera, Footprints, House, Layers2, Maximize, RotateCw, Sun, Trash2 } from 'lucide-react';
import * as THREE from 'three';
import { houseCamera, roomCamera, showRooms } from '@/design/cameras';
import { levelGeom } from '@/geometry/level';
import { newId } from '@/model/ids';
import type { CameraView } from '@/model/types';
import { dayToDate, formatHour } from '@/model/units';
import { duplicateSelected, removeSelected, rotateSelected } from '@/store/actions';
import { edit, getState, setState, setView, toast, useStore } from '@/store/store';
import { type LiveOptions, type LiveStatus, liveView } from '@/view3d/live';
import { SceneEditor } from '@/view3d/editor';
import { IconButton, type MenuEntry, Row, Seg, Slider, Toggle, useMenu } from './kit';
import { contextMenu, fitActive } from './menus';
import { SKIES } from './panels/HousePanel';
import { navigator3d, panes } from './panes';
import { SelectRow } from './fields';

/** The view of the whole house that suits the shape of the 3D pane. */
const wholeHouse = (): ReturnType<typeof houseCamera> => {
  const { aspect } = liveView().camera;
  return houseCamera(getState().project, 'corner', aspect, aspect < 1);
};

/** Starts walking where the view is most telling: in the chosen room, or the main one of this floor. */
export function startWalk(): void {
  const { project, levelId, selection } = getState();
  const lg = levelGeom(project, levelId);
  const chosen = selection.length === 1 && project.entities[selection[0]!]?.kind === 'room' ? selection[0]! : null;
  const room = lg.rooms.find((r) => r.room?.id === chosen) ?? showRooms(project).filter((r) => r.levelId === levelId).map((r) => lg.rooms.find((g) => g.room?.id === r.id)).find(Boolean) ?? lg.rooms[0];
  const nav = navigator3d();
  setView({ mode: 'walk' });
  setState({ selection: [] });
  if (!room) {
    const v = houseCamera(project, 'front');
    nav.set(v);
    nav.walk(new THREE.Vector3(...v.position), 0);
    return;
  }
  const v = roomCamera(project, levelId, room.id)!;
  nav.set(v);
  nav.walk(new THREE.Vector3(...v.position), lg.level.elevation);
}

export function setMode(mode: LiveOptions['mode']): void {
  if (mode === 'walk') return startWalk();
  const was = getState().prefs.view.mode;
  setView({ mode });
  const nav = navigator3d();
  if (was === 'walk') {
    nav.stopWalking();
    nav.set(houseCamera(getState().project, 'corner'));
    liveView().cut();
  }
  requestAnimationFrame(() => {
    const live = liveView();
    if (mode === 'floor') nav.frame(live.box(), { pitch: 1.05 });
    else if (was !== mode) nav.fly(wholeHouse());
  });
}

/** Flies to a saved or worked-out view. */
export function showView(v: Pick<CameraView, 'position' | 'target'> & Partial<CameraView>, inside: boolean): void {
  const nav = navigator3d();
  const live = liveView();
  if (inside) {
    setView({ mode: 'walk' });
    if (v.levelId) setState({ levelId: v.levelId });
    nav.set(v);
    nav.walk(new THREE.Vector3(...v.position), v.position[1] - 1.6);
    nav.set({ position: v.position, target: v.target, fov: v.fov });
    live.cut();
  } else {
    if (getState().prefs.view.mode === 'walk') nav.stopWalking();
    setView({ mode: 'house' });
    nav.fly(v);
  }
}

export function ViewPane() {
  const host = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const view = useStore((s) => s.prefs.view);
  const levelId = useStore((s) => s.levelId);
  const project = useStore((s) => s.project);
  const [status, setStatus] = useState<LiveStatus>({ stage: 'idle', samples: 0, limit: 1 });
  const [sunOpen, setSunOpen] = useState(false);
  const [menu, open] = useMenu();
  const live = liveView();

  useEffect(() => {
    const el = host.current!;
    const nav = navigator3d();
    el.prepend(live.canvas);
    const size = (): void => live.resize(Math.max(2, el.clientWidth), Math.max(2, el.clientHeight), devicePixelRatio || 1);
    const watch = new ResizeObserver(size);
    watch.observe(el);
    const ed = new SceneEditor(el, live, nav);
    ed.onMenu = (x, y, at) => open({ x, y }, contextMenu(at));
    panes.scene = ed;
    nav.isDoor = (id) => { const e = id ? getState().project.entities[id] : null; return e?.kind === 'opening' && e.type !== 'window'; };
    nav.onLevel = (y) => {
      const s = getState();
      const l = s.project.levels.filter((q) => q.elevation <= y + 0.4).sort((a, b) => b.elevation - a.elevation)[0];
      if (l && l.id !== s.levelId) setState({ levelId: l.id });
    };
    live.onStatus = setStatus;
    setStatus(live.status);

    // While something is being dragged, the 3D view follows as fast as this computer can rebuild it.
    let cost = 10;
    let timer = 0;
    let seen: unknown = null;
    const push = (): void => {
      timer = 0;
      const s = getState();
      if (s.project === seen) return;
      seen = s.project;
      const t = performance.now();
      live.setProject(s.project, s.gesture !== null);
      cost = performance.now() - t;
    };
    push();
    size();
    live.mark(getState().selection, null);
    let fit = -1;
    const place = (): void => {
      const s = getState();
      if (fit === s.fitRequest) return;
      const back = fit === -1 ? s.camera : null;
      fit = s.fitRequest;
      if (back) {
        // The camera may have been used elsewhere in the meantime.
        nav.set(back);
        if (s.prefs.view.mode === 'walk') {
          nav.walk(new THREE.Vector3(...back.position), back.position[1] - 1.6);
          nav.set(back);
        }
        return;
      }
      if (getState().prefs.view.mode === 'walk') setView({ mode: 'house' });
      nav.stopWalking();
      nav.set(wholeHouse());
      live.cut();
    };
    place();
    const stop = useStore.subscribe((s, was) => {
      if (s.project !== was.project) {
        if (!s.gesture) {
          clearTimeout(timer);
          timer = window.setTimeout(push, 0);
        } else if (!timer) timer = window.setTimeout(push, Math.min(300, cost * 1.5));
      }
      if (s.fitRequest !== was.fitRequest) requestAnimationFrame(place);
      if (s.cameraRequest && s.cameraRequest !== was.cameraRequest) showView(s.cameraRequest.view, Boolean(s.cameraRequest.view.levelId));
    });

    // The bar with the usual actions stays next to the selected piece.
    const follow = (): void => {
      const b = bar.current;
      if (!b) return;
      const s = getState();
      const ids = s.selection.filter((id) => { const k = s.project.entities[id]?.kind; return k && k !== 'room' && k !== 'wall'; });
      const box = ids.length && !s.gesture && s.tool.id === 'select' ? live.box(ids) : null;
      if (!box || box.isEmpty()) {
        b.style.visibility = 'hidden';
        return;
      }
      const p = new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y, (box.min.z + box.max.z) / 2).project(live.camera);
      const x = ((p.x + 1) / 2) * el.clientWidth;
      const y = ((1 - p.y) / 2) * el.clientHeight;
      const off = p.z > 1 || x < 0 || x > el.clientWidth || y > el.clientHeight;
      b.style.visibility = off ? 'hidden' : 'visible';
      b.style.transform = `translate(${Math.round(Math.max(6, Math.min(el.clientWidth - b.offsetWidth - 6, x - b.offsetWidth / 2)))}px, ${Math.round(Math.max(54, y - b.offsetHeight - 14))}px)`;
    };
    live.after.add(follow);
    return () => {
      live.after.delete(follow);
      stop();
      clearTimeout(timer);
      watch.disconnect();
      ed.dispose();
      panes.scene = null;
      live.onStatus = () => undefined;
      setState({ camera: live.view() });
      live.canvas.remove();
    };
  }, [live, open]);

  useEffect(() => {
    live.setOptions({ mode: view.mode, levelId, refine: view.refine, quality: view.quality === 'auto' ? (live.software ? 'light' : 'balanced') : view.quality, shadows: view.shadows, structure: view.structure });
  }, [live, view, levelId]);

  const { sun, sky, lamps } = project.settings;
  const views = (): MenuEntry[] => [
    { heading: 'Outside' },
    ...([['corner', 'From the corner'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left side'], ['right', 'Right side'], ['above', 'From above']] as const).map(([k, label]) => ({ label, run: () => showView(houseCamera(getState().project, k, live.camera.aspect), false) })),
    ...(showRooms(project).length ? [{ heading: 'Rooms' }, ...showRooms(project).slice(0, 14).map((r) => ({ label: r.name, run: () => { const v = roomCamera(getState().project, r.levelId, r.id); if (v) showView({ ...v, levelId: r.levelId }, true); } }))] : []),
    '-',
    ...(project.cameras.some((c) => !c.proposed) ? [{ heading: 'Saved' }, ...project.cameras.filter((c) => !c.proposed).map((c) => ({ label: c.name, run: () => showView(c, Boolean(c.levelId)) }))] : []),
    { label: 'Save this view', icon: <Camera size={15} />, run: () => {
      const v = live.view();
      const walk = getState().prefs.view.mode === 'walk';
      edit('Save view', (p) => { p.cameras.push({ id: newId('k'), name: `View ${p.cameras.filter((c) => !c.proposed).length + 1}`, ...v, ...(walk ? { levelId } : {}) }); });
      toast('The view is saved. Find it here and under Render.', 'good');
    } },
  ];

  return (
    <div ref={host} style={{ position: 'absolute', inset: 0, background: 'var(--desk)' }} onPointerDown={() => { panes.last = 'scene'; }} onPointerEnter={() => { panes.last = 'scene'; }}>
      <div className="top-bars">
        <div className="float still view-mode">
          <Seg value={view.mode} onChange={setMode} options={[{ value: 'house', label: <><House size={15} /> House</>, tip: 'The whole house' }, { value: 'floor', label: <><Layers2 size={15} /> Floor</>, tip: 'Lift off what is above this floor' }, { value: 'walk', label: <><Footprints size={15} /> Walk</>, tip: 'Walk through at eye level' }]} />
        </div>
        <div className="float still">
          <button type="button" className="icon" style={{ width: 'auto', padding: '0 9px', gap: 7 }} onClick={() => setSunOpen(!sunOpen)} aria-expanded={sunOpen} data-tip="Sun, sky and lamps"><Sun size={16} /> {formatHour(sun.hour)}</button>
          <IconButton icon={<Camera size={16} />} label="Views" onClick={(e) => open(e, views())} />
          <IconButton icon={<Maximize size={15} />} label="Show everything" keys="F" onClick={() => { panes.last = 'scene'; setState({ selection: [] }); fitActive(); }} />
        </div>
      </div>
      {sunOpen && (
        <div className="float" style={{ right: 10, top: 52, width: 290, flexDirection: 'column', alignItems: 'stretch', padding: '10px 13px', gap: 6 }}>
          <Row label="Time"><Slider label="Time" min={0} max={24} step={0.25} value={sun.hour} show={formatHour} onChange={(v) => edit('Change time', (p) => { p.settings.sun.hour = v; }, { key: 'hour' })} /></Row>
          <Row label="Date"><Slider label="Date" min={1} max={365} step={1} value={sun.day} show={(v) => dayToDate(v).label.replace(/(\d+ \w{3}).*/, '$1')} onChange={(v) => edit('Change date', (p) => { p.settings.sun.day = v; }, { key: 'day' })} /></Row>
          <SelectRow label="Sky" value={sky} options={SKIES} onChange={(v) => edit('Change sky', (p) => { p.settings.sky = v; })} />
          <Toggle label="Lamps on" value={lamps} onChange={(v) => edit(v ? 'Lamps on' : 'Lamps off', (p) => { p.settings.lamps = v; })} />
          <Toggle label="Photo quality when still" value={view.refine} onChange={(v) => setView({ refine: v })} />
        </div>
      )}
      <div ref={bar} className="float" style={{ left: 0, top: 0, visibility: 'hidden' }}>
        <IconButton small icon={<RotateCw size={15} />} label="Turn a quarter" keys="R" onClick={() => rotateSelected(-90)} />
        <IconButton small icon={<Layers2 size={15} />} label="Duplicate" keys="Ctrl+D" onClick={duplicateSelected} />
        <span className="sep" />
        <IconButton small icon={<Trash2 size={15} />} label="Delete" keys="Del" onClick={removeSelected} />
      </div>
      {view.mode === 'walk' && <div className="badge" style={{ left: 10, top: 56 }}>W A S D to walk, drag to look, double-click to go there</div>}
      {view.refine && status.stage !== 'idle' && status.stage !== 'done' && (
        <div className="photo-state">
          <span>{status.stage === 'light' ? 'Working out the light' : 'Refining the picture'}</span>
          <div className="bar"><i style={{ width: status.stage === 'light' ? '8%' : `${Math.max(8, (Math.log(status.samples + 1) / Math.log(status.limit + 1)) * 100)}%` }} /></div>
        </div>
      )}
      {menu}
    </div>
  );
}
