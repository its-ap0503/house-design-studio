import { Box, BrickWall, ChevronDown, CircleCheck, Layers2, Maximize, Pause, Play, Tag, TriangleAlert, WandSparkles } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { houseContext } from '@/build/house';
import type { Id, Level } from '@/model/types';
import { getState, setPrefs, setState, useStore } from '@/store/store';
import type { AnyDesign, StructureResult } from '@/structure/analyse';
import { houseMark } from '@/structure/setout';
import { BANDS, COLOURS, type FrameLook, type FrameMode, type Push, RAMP_CSS, frameView } from '@/view3d/frame';
import { goTo } from '../commands';
import { plural } from '../fields';
import { Button, Grip, IconButton, Seg, Section, Slider, useMenu } from '../kit';
import { Basics, Results } from './Basics';
import { type Found, follow, pick, removeStructure, setOutNow, useFrame } from './engine';
import { MemberPanel, UseBar } from './Member';
import { allDesigns, floorName, sizeText, whereText } from './words';

const MODES: { value: FrameMode; label: string; tip: string }[] = [
  { value: 'strength', label: 'Strength', tip: 'How much of its strength every part uses' },
  { value: 'material', label: 'Material', tip: 'The frame as it will be built' },
  { value: 'bending', label: 'Bending', tip: 'Where the beams are bent, and how much' },
  { value: 'movement', label: 'Movement', tip: 'How the house sags and sways' },
  { value: 'bars', label: 'Bars', tip: 'The reinforcing bars inside the concrete' },
];

/** What is kept while the user looks at other pages. */
const kept: { look: FrameLook; tab: 'basics' | 'results' } = { look: { mode: 'strength', push: 'quakeX', walls: true, slabs: true, names: false, floor: null, grow: 1, swing: true }, tab: 'basics' };

const hasFrame = (r: StructureResult | undefined): boolean => Boolean(r && (r.columns.length || r.beams.length));

// ---------- left: how it stands ----------

const Line = memo(function Line({ d, name, on, sub }: { d: AnyDesign; name: string; on: boolean; sub: string }) {
  return (
    <button type="button" className="part-row" aria-current={on} onClick={() => pick(on ? null : d.id)}>
      <b>{name}</b><span>{sub}</span><UseBar use={d.use} /><em style={d.use > 1.001 ? { color: 'var(--bad)', fontWeight: 600 } : undefined}>{Math.round(d.use * 100)} %</em>
    </button>
  );
});

function Parts({ found, picked }: { found: Found; picked: Id | null }) {
  const { result: r, marks, project } = found;
  const units = project.settings.units;
  const [worst, setWorst] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const groups = useMemo(() => {
    const order = (list: AnyDesign[]): AnyDesign[] => (worst ? [...list].sort((a, b) => b.use - a.use) : [...list].sort((a, b) => (marks.of[a.id] ?? '').localeCompare(marks.of[b.id] ?? '', undefined, { numeric: true })));
    const floors = project.levels.map((_l, i) => i + 1);
    return ([
      ...project.levels.map((l, i) => [`Columns, ${l.name.toLowerCase()}`, r.columns.filter((c) => c.level === i)] as const),
      ...[0, ...floors].map((f) => [f ? `Beams ${floorName(f, project.levels).toLowerCase()}` : 'Ground beams', r.beams.filter((b) => b.floor === f)] as const),
      ...floors.map((f) => [`Slabs ${floorName(f, project.levels).toLowerCase()}`, r.slabs.filter((b) => b.floor === f)] as const),
      ['Footings', r.footings],
    ] as [string, AnyDesign[]][]).filter(([, l]) => l.length).map(([t, l]) => [t, order(l)] as const);
  }, [r, marks, project.levels, worst]);
  useEffect(() => {
    box.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [picked]);
  return (
    <div className="scroll parts" ref={box}>
      <div className="order"><Seg wide value={worst ? 1 : 0} onChange={(v) => setWorst(v === 1)} options={[{ value: 0, label: 'By name' }, { value: 1, label: 'Hardest worked first' }]} /></div>
      {groups.map(([title, list]) => (
        <Section key={title} title={title} id={`parts-${title}`} action={<span className="count">{list.length}</span>}>
          {list.map((d) => <Line key={d.id} d={d} name={marks.of[d.id] ?? ''} sub={sizeText(d, units)} on={picked === d.id} />)}
        </Section>
      ))}
    </div>
  );
}

function State({ found }: { found: Found | null }) {
  const project = useStore((s) => s.project);
  const busy = useFrame((s) => s.busy);
  const [menu, open] = useMenu();
  const r = found?.result;
  const there = hasFrame(r);
  const mark = useMemo(() => houseMark(project), [project]);
  const walls = useMemo(() => Object.values(project.entities).some((e) => e.kind === 'wall'), [project.entities]);
  const stale = there && project.structure.setOutFor !== undefined && project.structure.setOutFor !== mark;
  const weak = r ? allDesigns(r).filter((d) => d.use > 1.001).length : 0;
  const bad = r?.issues.filter((i) => i.tone === 'bad').length ?? 0;
  const notes = r?.issues.filter((i) => there && !(i.tone === 'bad' && weak && i.ids.length === weak)) ?? [];
  const showIt = (ids: readonly Id[]): void => { if (ids[0]) { pick(ids[0]); frameView().closeUp(ids[0]); } };
  if (!there) {
    return (
      <div className="frame-state">
        <p>{!found ? 'Looking at the house' : walls ? 'The app places columns, beams, slabs and footings so that they follow your walls, then makes each of them strong enough for the weight, wind and earthquakes of your place.' : 'Draw or choose a house first. Then the app can give it a structure.'}</p>
        {found && walls && <Button kind="primary" wide icon={<WandSparkles size={15} />} onClick={() => void setOutNow()}>Set out the structure</Button>}
      </div>
    );
  }
  return (
    <div className="frame-state">
      <div className={`verdict ${bad ? 'bad' : 'good'}`}>
        {bad ? <TriangleAlert size={18} /> : <CircleCheck size={18} />}
        <b>{bad ? (weak ? `${plural(weak, 'part')} too weak` : 'Something needs attention') : 'Everything holds'}</b>
        {busy && <span className="spin" style={{ width: 13, height: 13 }} />}
      </div>
      <p>{plural(r!.columns.length, 'column')}, {plural(r!.beams.length, 'beam')}, {plural(r!.slabs.length, 'slab')} and {plural(r!.footings.length, 'footing')} checked.</p>
      {stale && <p className="note warn">The house or its settings have changed since the structure was set out.</p>}
      {notes.map((i) => (i.ids.length ? <button key={i.text} type="button" className={`issue ${i.tone}`} onClick={() => showIt(i.ids)}>{i.text}</button> : <p key={i.text} className={`issue ${i.tone}`}>{i.text}</p>))}
      <div className="pair">
        <Button small kind={stale || weak ? 'primary' : ''} icon={<WandSparkles size={14} />} onClick={() => void setOutNow()}>Set out again</Button>
        <button type="button" className="btn small" onClick={(e) => open(e, [
          { label: 'Move or add columns on the plan', run: () => { setState({ viewMode: 'plan' }); goTo('design'); } },
          { label: 'Open the blueprints', run: () => goTo('blueprints') },
          '-',
          { label: 'Remove the structure', danger: true, run: removeStructure },
        ])}>More<ChevronDown size={13} /></button>
      </div>
      {menu}
    </div>
  );
}

// ---------- middle: the frame ----------

const FLOORS = (levels: readonly Level[]): { value: number; label: string }[] => [{ value: -1, label: 'Whole house' }, { value: 0, label: 'Footings' }, ...levels.map((l, i) => ({ value: i + 1, label: l.name }))];

function Legend({ look, found }: { look: FrameLook; found: Found }) {
  const [, tick] = useState(0);
  // The scale is only known once the picture has been drawn.
  useEffect(() => { const t = setTimeout(() => tick((n) => n + 1), 60); return () => clearTimeout(t); }, [look, found]);
  const v = frameView();
  if (look.mode === 'strength') return <div className="badge legend-box">{BANDS.map((b) => <span key={b.label}><i style={{ background: b.colour }} />{b.label}</span>)}</div>;
  if (look.mode === 'bending') return <div className="badge legend-box"><span><i style={{ background: COLOURS.sag }} />Pulls at the bottom</span><span><i style={{ background: COLOURS.hog }} />Pulls at the top</span></div>;
  if (look.mode === 'bars') return <div className="badge legend-box"><span><i style={{ background: COLOURS.main }} />Main bars</span><span><i style={{ background: COLOURS.ties }} />Ties</span></div>;
  if (look.mode === 'movement') return <div className="badge legend-box"><span>0</span><i className="scale" style={{ background: RAMP_CSS }} /><span>{(v.most * 1000).toFixed(1)} mm</span><span className="note">drawn {v.scale < 10 ? v.scale.toFixed(1) : Math.round(v.scale)} times larger</span></div>;
  return null;
}

function FrameStage({ found, picked, look, setLook }: { found: Found | null; picked: Id | null; look: FrameLook; setLook: (l: Partial<FrameLook>) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const theme = useStore((s) => s.prefs.theme);
  const error = useFrame((s) => s.error);
  const [tip, setTip] = useState<{ id: Id; name: string; x: number; y: number } | null>(null);
  const [menu, open] = useMenu();
  const view = frameView();
  useEffect(() => {
    const off = view.attach(host.current!);
    view.onPick = pick;
    view.onHover = setTip;
    return () => {
      view.onHover = () => undefined;
      off();
    };
  }, [view]);
  useEffect(() => view.setLook(look), [view, look]);
  useEffect(() => {
    if (found) view.show(houseContext(found.project), found.result, found.marks.of, found.bars);
  }, [view, found, theme]);
  useEffect(() => view.setPicked(picked), [view, picked]);
  useEffect(() => {
    const down = (e: KeyboardEvent): void => {
      const t = e.target as HTMLElement;
      if (e.defaultPrevented || e.ctrlKey || e.altKey || getState().dialog || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
      if (e.key === 'Escape') pick(null);
      else if (e.key === 'f' || e.key === 'F') { const id = useFrame.getState().picked; if (id) view.closeUp(id); else view.fit(); }
      else if (/^[1-5]$/.test(e.key)) setLook({ mode: MODES[Number(e.key) - 1]!.value });
      else if (!view.nav.key(e.code, true)) return;
      e.preventDefault();
    };
    const up = (e: KeyboardEvent): void => void view.nav.key(e.code, false);
    const away = (): void => view.nav.releaseKeys();
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', away);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', away);
    };
  }, [view, setLook]);
  const there = hasFrame(found?.result);
  const levels = found?.project.levels ?? [];
  const under = tip && found ? allDesigns(found.result).find((d) => d.id === tip.id) : undefined;
  const floors = FLOORS(levels);
  return (
    <main className="stage" style={{ overflow: 'hidden' }}>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} aria-label="The frame in 3D" />
      <div className="top-bars">
        <div className="float still"><Seg value={look.mode} options={MODES} onChange={(mode) => setLook({ mode })} /></div>
        <div className="float still">
          <button type="button" className="btn small" style={{ border: 0, background: 'none' }} onClick={(e) => open(e, floors.map((f) => ({ label: f.label, checked: (look.floor ?? -1) === f.value, run: () => setLook({ floor: f.value < 0 ? null : f.value }) })))}>{floors.find((f) => f.value === (look.floor ?? -1))?.label ?? 'Whole house'}<ChevronDown size={13} /></button>
          <span className="sep" />
          <IconButton small icon={<BrickWall size={15} />} label={look.walls ? 'Hide the walls' : 'Show the walls'} active={look.walls} onClick={() => setLook({ walls: !look.walls })} />
          <IconButton small icon={<Layers2 size={15} />} label={look.slabs ? 'Hide the slabs' : 'Show the slabs'} active={look.slabs} onClick={() => setLook({ slabs: !look.slabs })} />
          <IconButton small icon={<Tag size={15} />} label={look.names ? 'Hide the names' : 'Show the names'} active={look.names} onClick={() => setLook({ names: !look.names })} />
        </div>
        {look.mode === 'movement' && there && (
          <div className="float still moves">
            <Seg value={look.push} onChange={(push: Push) => setLook({ push })} options={[{ value: 'usual', label: 'Every day' }, ...(found!.result.quake ? [{ value: 'quakeX' as const, label: 'Earthquake, left to right' }, { value: 'quakeY' as const, label: 'Earthquake, front to back' }] : [])]} />
            <span className="sep" />
            <Slider label="How large the movement is drawn" min={0.25} max={3} step={0.05} value={look.grow} show={(v) => `${Math.round(v * 100)} %`} onChange={(grow) => setLook({ grow })} />
            {look.push !== 'usual' && <IconButton small icon={look.swing ? <Pause size={14} /> : <Play size={14} />} label={look.swing ? 'Hold still' : 'Let it sway'} onClick={() => setLook({ swing: !look.swing })} />}
          </div>
        )}
      </div>
      <div className="float" style={{ left: 12, bottom: 12 }}>
        <IconButton small icon={<Box size={15} />} label="From the corner" onClick={() => view.view('corner')} />
        <button type="button" className="btn small flat" onClick={() => view.view('top')}>Top</button>
        <button type="button" className="btn small flat" onClick={() => view.view('front')}>Front</button>
        <button type="button" className="btn small flat" onClick={() => view.view('side')}>Side</button>
        <IconButton small icon={<Maximize size={14} />} label="Show everything" keys="F" onClick={() => view.fit()} />
      </div>
      {found && there && <Legend look={look} found={found} />}
      {error && <div className="badge" role="alert" style={{ left: '50%', top: 56, transform: 'translateX(-50%)', color: 'var(--bad)' }}>The structure could not be worked out: {error}</div>}
      {under && tip && (
        <div className="hover-tip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
          <b>{found!.marks.of[tip.id]}</b> {sizeText(under, found!.project.settings.units)}<br />{whereText(under, levels)}<br />{Math.round(under.use * 100)} % of its strength used
        </div>
      )}
      {menu}
    </main>
  );
}

// ---------- the page ----------

export function Structure() {
  const project = useStore((s) => s.project);
  const left = useStore((s) => s.prefs.leftWidth);
  const right = useStore((s) => s.prefs.rightWidth);
  const { found, picked } = useFrame();
  const [look, put] = useState(kept.look);
  const [tab, setTab] = useState(kept.tab);
  const setLook = useMemo(() => (l: Partial<FrameLook>): void => put((was) => (kept.look = { ...was, ...l })), []);
  useEffect(() => follow(project), [project]);
  // Something chosen in the design is chosen here too.
  useEffect(() => {
    const [id] = getState().selection;
    const e = id ? getState().project.entities[id] : undefined;
    if (e && (e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing')) useFrame.setState({ picked: e.id });
  }, []);
  const design = useMemo(() => (found && picked ? allDesigns(found.result).find((d) => d.id === picked) : undefined), [found, picked]);
  const there = hasFrame(found?.result);
  return (
    <div className="cols">
      <aside className="side left" style={{ width: left }} aria-label="Parts of the structure">
        <State found={found} />
        {found && there && <Parts found={found} picked={picked} />}
        <p className="note promise">Worked out for planning. An engineer has to check and sign the structure before anything is built.</p>
      </aside>
      <Grip onMove={(dx) => setPrefs({ leftWidth: Math.min(460, Math.max(250, left + dx)) })} />
      <FrameStage found={found} picked={design ? picked : null} look={look} setLook={setLook} />
      <Grip onMove={(dx) => setPrefs({ rightWidth: Math.min(440, Math.max(290, right - dx)) })} />
      <aside className="side right" style={{ width: Math.max(300, right) }} aria-label="Settings and results">
        {found && design ? <MemberPanel found={found} design={design} onClose={() => pick(null)} onLook={() => frameView().closeUp(design.id)} /> : (
          <>
            <div className="panel-tabs" role="tablist">
              {([['basics', 'What it is built for'], ['results', 'Results']] as const).map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => { kept.tab = id; setTab(id); }}>{label}</button>)}
            </div>
            <div className="scroll">{tab === 'basics' ? <Basics /> : found && <Results found={found} />}</div>
          </>
        )}
      </aside>
    </div>
  );
}
