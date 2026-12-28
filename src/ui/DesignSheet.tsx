import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, PencilRuler, Star } from 'lucide-react';
import * as THREE from 'three';
import { material } from '@/catalog/materials';
import { facadeStyle, facadeVariant, interiorStyle } from '@/catalog/styles';
import { type HouseSide, houseCamera } from '@/design/cameras';
import { type Choice, type Design, bestCorner, makeDesign } from '@/design/generate';
import { TIER_LABELS, similar, styleOptions } from '@/design/library';
import { newId } from '@/model/ids';
import type { CameraView, Project } from '@/model/types';
import { formatLength } from '@/model/units';
import { guard } from '@/store/files';
import { getState, openProject, setState, setView, useStore } from '@/store/store';
import { type LiveStatus, liveView } from '@/view3d/live';
import { count, DesignPicture, facts, toggleSaved } from './Gallery';
import { Button, IconButton, Seg, Select, Slider, Toggle } from './kit';
import { navigator3d } from './panes';
import { PlanPicture } from './PlanPicture';
import { swatchStyle, useSwatches } from './pictures';

const SIDES: Record<string, HouseSide | 'best'> = { 'Street view': 'best', Front: 'front', 'Garden side': 'back', 'From above': 'above' };

/** Points the camera at a saved view. Views from outside are fitted to the shape of the window. */
function look(p: Project, v: CameraView, fast: boolean): void {
  const live = liveView();
  const nav = navigator3d();
  if (v.levelId) {
    nav.set(v);
    nav.walk(new THREE.Vector3(...v.position), v.position[1] - 1.6);
    nav.set(v);
    live.cut();
    return;
  }
  const inside = nav.mode === 'walk';
  nav.stopWalking();
  const side = SIDES[v.name];
  const at = side ? houseCamera(p, side === 'best' ? bestCorner(p) : side, live.camera.aspect) : v;
  if (fast || inside) {
    nav.set(at);
    live.cut();
  } else nav.fly(at);
}

/** One design up close: walk around and through it, read its plans, change its looks, then open it. */
export function DesignSheet({ design, all, list, onShow, onLike }: { design: Design; all: Design[]; list: Design[]; onShow: (id: string | null) => void; onLike: (d: Design) => void }) {
  useSwatches();
  const [choice, setChoice] = useState<Choice>({});
  const [made, setMade] = useState<{ design: Design; choice: Choice; project: Project } | null>(null);
  const [tab, setTab] = useState('3d');
  const [view, setViewAt] = useState(0);
  const [stuck, setStuck] = useState(false);
  const saved = useStore((s) => s.prefs.saved.includes(design.id));
  const units = useStore((s) => s.project.settings.units);
  const project = made?.design === design ? made.project : null;

  // Another design starts with its own looks and from the street.
  const now = useRef(design.id);
  if (now.current !== design.id) {
    now.current = design.id;
    setChoice({});
    setTab('3d');
    setViewAt(0);
    setStuck(false);
  }

  useEffect(() => {
    const timer = setTimeout(() => {
      const p = makeDesign(design, choice);
      setStuck(!p);
      if (p) setMade({ design, choice, project: p });
    }, made?.design === design ? 120 : 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [design, choice]);

  const at = list.findIndex((d) => d.id === design.id);
  const step = (n: number): void => { if (list.length > 1) onShow(list[(at + n + list.length) % list.length]!.id); };
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement;
      if (getState().dialog || t.tagName === 'SELECT' || t.tagName === 'INPUT') return;
      if (e.key === 'Escape') onShow(null);
      else if (e.key === 'PageDown') step(1);
      else if (e.key === 'PageUp') step(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  const alike = useMemo(() => similar(all, design, 4), [all, design]);
  const facade = choice.facade ?? design.facade;
  const base = facadeStyle(facade)!;
  const scheme = choice.scheme ?? (facade === design.facade ? design.scheme : 0);
  const inside = choice.interior ?? design.interior;
  const storey = choice.storey ?? design.storey;
  const changed = Object.values(choice).some((v) => v !== undefined);
  const change = (c: Choice): void => setChoice((was) => ({ ...was, ...c }));

  const openIt = (): void => {
    if (!project) return;
    guard(() => {
      const stamp = new Date().toISOString();
      setView({ mode: 'house' });
      openProject({ ...project, id: newId('p'), meta: { ...project.meta, createdAt: stamp, modifiedAt: stamp } }, null);
      setState((s) => ({ viewMode: s.viewMode === 'plan' ? 'split' : s.viewMode }));
    });
  };

  return (
    <div className="sheet" role="dialog" aria-label={design.name}>
      <div className="sheet-view">
        {tab === '3d' ? <Preview design={design} project={project} at={view} /> : project && <PlanPicture project={project} levelId={tab} look="colour" />}
        <div className="float" style={{ left: 12, top: 12 }}>
          <button type="button" className="icon" style={{ width: 'auto', padding: '0 11px 0 8px', gap: 7, fontWeight: 500 }} onClick={() => onShow(null)}><ArrowLeft size={16} />All designs</button>
        </div>
        <div className="float" style={{ right: 12, top: 12 }}>
          <IconButton small icon={<ChevronLeft size={17} />} label="Previous design" keys="Page Up" onClick={() => step(-1)} />
          <span className="note" style={{ padding: '0 2px' }}>{count(at + 1)} of {count(list.length)}</span>
          <IconButton small icon={<ChevronRight size={17} />} label="Next design" keys="Page Down" onClick={() => step(1)} />
        </div>
        {project && (
          <div className="sheet-bar">
            {tab === '3d' && (
              <div className="float still views">
                {project.cameras.map((c, i) => <button key={c.id} type="button" className="chip" aria-pressed={i === view} onClick={() => { setViewAt(i); if (i === view) look(project, c, false); }}>{c.name}</button>)}
              </div>
            )}
            <div className="float still" style={{ padding: 2 }}>
              <Seg value={tab} onChange={setTab} options={[{ value: '3d', label: '3D' }, ...project.levels.map((l) => ({ value: l.id, label: l.name }))]} />
            </div>
          </div>
        )}
      </div>
      <aside className="sheet-side">
        <div className="scroll">
          <header>
            <h2>{design.name}</h2>
            <button type="button" className={`star flat ${saved ? 'on' : ''}`} aria-pressed={saved} aria-label={saved ? 'Take the star off' : 'Star this design'} onClick={() => toggleSaved(design.id)}><Star size={18} fill={saved ? 'currentColor' : 'none'} /></button>
          </header>
          <p className="sheet-facts">{TIER_LABELS[design.tier]} · {facts(design)}</p>
          <Button kind="primary" wide icon={<PencilRuler size={16} />} disabled={!project} onClick={openIt}>Open this design</Button>
          <p className="note" style={{ marginTop: 7 }}>It opens as your own copy. Walls, rooms, furniture and finishes can all be changed.</p>

          <h3>Change it first, if you like</h3>
          <div className="sheet-set">
            <span className="lab">Outside</span>
            <Select label="Outside style" value={facade} onChange={(v) => change({ facade: v, scheme: undefined })} options={styleOptions('facade', design.tier)} />
            <span className="lab">Colours</span>
            <div className="schemes" role="group" aria-label="Colours outside">
              {Array.from({ length: 1 + (base.schemes?.length ?? 0) }, (_, n) => {
                const f = facadeVariant(base, n).facade;
                return <button key={n} type="button" className="scheme" aria-pressed={n === scheme} aria-label={`${material(f.wall).name} with ${material(f.accent).name}`} data-tip={`${material(f.wall).name}, ${material(f.accent).name}`} onClick={() => change({ scheme: n })}>{[f.wall, f.accent, f.door].map((r, i) => <i key={i} style={{ ...swatchStyle(r), flex: i ? 1 : 2 }} />)}</button>;
              })}
            </div>
            <span className="lab">Inside</span>
            <Select label="Inside style" value={inside} onChange={(v) => change({ interior: v })} options={styleOptions('interior', design.tier)} />
            <span className="lab" data-tip="From one floor to the next">Floor height</span>
            <Slider label="Floor height" min={2.7} max={4.5} step={0.05} value={storey} show={(v) => formatLength(v, units)} onChange={(v) => change({ storey: v })} />
          </div>
          <Toggle label="Mirrored left to right" value={choice.mirror ?? design.mirror} onChange={(mirror) => change({ mirror })} />
          <Toggle label="With furniture" value={!choice.bare} onChange={(v) => change({ bare: !v })} />
          {stuck && <p className="note warn" role="status">This house does not work out with these choices. The last one that did is shown.</p>}
          {changed && <button type="button" className="link" onClick={() => setChoice({})}>Put it back as designed</button>}

          <h3>About this house</h3>
          <dl className="sheet-list">
            <dt>Plot</dt><dd>{formatLength(design.plot[0], units)} × {formatLength(design.plot[1], units)}</dd>
            <dt>Built area</dt><dd>{count(design.area)} m²</dd>
            <dt>Bedrooms, baths</dt><dd>{design.beds}, {design.baths}</dd>
            <dt>Floors</dt><dd>{design.floors}</dd>
            <dt>Outside</dt><dd>{base.name}</dd>
            <dt>Inside</dt><dd>{interiorStyle(inside)!.name}</dd>
          </dl>
          {design.has.length > 0 && <div className="sheet-has">{design.has.map((h) => <span key={h} className="pill">{h}</span>)}</div>}

          <h3>More like this</h3>
          <div className="alike">
            {alike.map((d) => <button key={d.id} type="button" onClick={() => onShow(d.id)}><span className="shot"><DesignPicture design={d} /></span><b>{d.name}</b><span>{facts(d)}</span></button>)}
          </div>
          <button type="button" className="link" onClick={() => onLike(design)}>All homes in {facadeStyle(design.facade)!.name}</button>
        </div>
      </aside>
    </div>
  );
}

/** The house in 3D. The picture from the gallery stands in until it is built. */
function Preview({ design, project, at }: { design: Design; project: Project | null; at: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<LiveStatus | null>(null);
  const [ready, setReady] = useState<string | null>(null);
  const prefs = useStore((s) => s.prefs.view);
  const live = liveView();
  const placed = useRef('');

  useEffect(() => {
    const el = host.current!;
    const nav = navigator3d();
    el.prepend(live.canvas);
    const size = (): void => live.resize(Math.max(2, el.clientWidth), Math.max(2, el.clientHeight), devicePixelRatio || 1);
    const watch = new ResizeObserver(size);
    watch.observe(el);
    size();
    live.mark([], null);
    live.onStatus = setStatus;
    let from: { x: number; y: number; button: number } | null = null;
    const down = (e: PointerEvent): void => {
      if (e.target !== live.canvas) return;
      from = { x: e.clientX, y: e.clientY, button: e.button };
      el.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (!from) return;
      const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
      if (from.button === 0 && !e.shiftKey) nav.orbit(dx, dy);
      else nav.pan(dx, dy);
      from = { ...from, x: e.clientX, y: e.clientY };
    };
    const up = (): void => { from = null; };
    const wheel = (e: WheelEvent): void => {
      e.preventDefault();
      nav.zoom(e.deltaY * (e.deltaMode === 1 ? 32 : 1), null);
    };
    const double = (e: MouseEvent): void => {
      const hit = live.cast(live.rayAt(e.clientX, e.clientY));
      if (hit && nav.mode === 'walk') nav.goTo(new THREE.Vector3(...hit.point), new THREE.Vector3(...hit.normal));
    };
    const quiet = (e: Event): void => e.preventDefault();
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('wheel', wheel, { passive: false });
    el.addEventListener('dblclick', double);
    el.addEventListener('contextmenu', quiet);
    return () => {
      watch.disconnect();
      nav.stopWalking();
      live.onStatus = () => undefined;
      live.canvas.remove();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('dblclick', double);
      el.removeEventListener('contextmenu', quiet);
    };
  }, [live]);

  useEffect(() => {
    if (!project) return;
    live.setOptions({ mode: 'house', levelId: project.levels[0]!.id, refine: prefs.refine, quality: prefs.quality === 'auto' ? (live.software ? 'light' : 'balanced') : prefs.quality, shadows: prefs.shadows, structure: false });
    live.setProject(project);
    setReady(design.id);
  }, [live, project, prefs, design.id]);

  useEffect(() => {
    if (!project) return;
    const key = `${design.id}/${at}`;
    // Other colours or another height keep the camera where it is.
    if (placed.current === key) return;
    const fresh = !placed.current.startsWith(`${design.id}/`);
    placed.current = key;
    const v = project.cameras[at] ?? project.cameras[0];
    if (v) look(project, v, fresh);
  }, [project, at, design.id]);

  const busy = ready !== design.id;
  return (
    <div ref={host} className="preview">
      {busy && <div className="preview-wait"><DesignPicture design={design} eager /><span role="status"><span className="spin" />Building the house</span></div>}
      {!busy && prefs.refine && status && status.stage !== 'idle' && status.stage !== 'done' && (
        <div className="photo-state" style={{ top: 58, bottom: 'auto' }}>
          <span>{status.stage === 'light' ? 'Working out the light' : 'Refining the picture'}</span>
          <div className="bar"><i style={{ width: status.stage === 'light' ? '8%' : `${Math.max(8, (Math.log(status.samples + 1) / Math.log(status.limit + 1)) * 100)}%` }} /></div>
        </div>
      )}
    </div>
  );
}
