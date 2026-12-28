import { useEffect, useRef } from 'react';
import { Check, ChevronDown, Eye, Maximize, Minus, Plus } from 'lucide-react';
import { PlanEditor } from '@/plan/editor';
import { type PlanSettings, setPlan, setState, useStore } from '@/store/store';
import { IconButton, Seg, useMenu } from './kit';
import { contextMenu, fitActive } from './menus';
import { newLevel } from './panels/Layers';
import { panes } from './panes';

/** Floors of the house: buttons side by side where there is room for them, one button with a list otherwise. */
export function LevelTabs() {
  const levels = useStore((s) => s.project.levels);
  const levelId = useStore((s) => s.levelId);
  const [menu, open] = useMenu();
  const go = (id: string): void => setState({ levelId: id, selection: [] });
  const add = (): void => newLevel('walls', levels.at(-1)!.id);
  const now = levels.find((l) => l.id === levelId);
  return (
    <div className="float still levels">
      <div className="seg" role="group" aria-label="Floor">
        {levels.map((l) => <button key={l.id} type="button" aria-pressed={l.id === levelId} onClick={() => go(l.id)}>{l.name}</button>)}
      </div>
      <button type="button" className="level-pick" aria-haspopup="menu" onClick={(e) => open(e, [...[...levels].reverse().map((l) => ({ label: l.name, checked: l.id === levelId, run: () => go(l.id) })), '-', { label: 'Add a floor on top', icon: <Plus size={15} />, run: add }])}>
        {now?.name}<ChevronDown size={13} />
      </button>
      <IconButton small icon={<Plus size={15} />} label="Add a floor on top" onClick={add} />
      {menu}
    </div>
  );
}

const SHOW: [keyof PlanSettings, string][] = [['furniture', 'Furniture'], ['dimensions', 'Dimensions'], ['labels', 'Room names and sizes'], ['below', 'Outline of the floor below'], ['columns', 'Columns and beams'], ['services', 'Electrical and water points'], ['grid', 'Grid']];

export function PlanPane() {
  const host = useRef<HTMLDivElement>(null);
  const plan = useStore((s) => s.prefs.plan);
  const empty = useStore((s) => !Object.values(s.project.entities).some((e) => e.kind === 'wall' || e.kind === 'underlay' || e.kind === 'slab') && s.tool.id === 'select');
  const [menu, open] = useMenu();
  useEffect(() => {
    const ed = new PlanEditor(host.current!);
    ed.onMenu = (x, y, at) => open({ x, y }, contextMenu(at));
    panes.plan = ed;
    return () => {
      ed.dispose();
      if (panes.plan === ed) panes.plan = null;
    };
  }, [open]);
  return (
    <>
      <div ref={host} style={{ position: 'absolute', inset: 0 }} onPointerDown={() => { panes.last = 'plan'; }} onPointerEnter={() => { panes.last = 'plan'; }} />
      <div className="top-bars">
        <LevelTabs />
        <div className="float still">
          <Seg value={plan.look} onChange={(look) => setPlan({ look })} options={[{ value: 'colour', label: 'Colour' }, { value: 'ink', label: 'Drawing' }, { value: 'blueprint', label: 'Blueprint' }]} />
          <span className="sep" />
          <IconButton small icon={<Eye size={15} />} label="Show on the plan" onClick={(e) => open(e, [{ heading: 'Show on the plan' }, ...SHOW.map(([k, label]) => ({ label, checked: Boolean(plan[k]), icon: <span style={{ width: 15 }}>{plan[k] ? <Check size={15} /> : null}</span>, run: () => setPlan({ [k]: !plan[k] }) }))])} />
        </div>
      </div>
      <div className="float" style={{ left: 10, bottom: 10 }}>
        <IconButton small icon={<Minus size={15} />} label="Zoom out" onClick={() => panes.plan?.zoomBy(1 / 1.3)} />
        <IconButton small icon={<Plus size={15} />} label="Zoom in" onClick={() => panes.plan?.zoomBy(1.3)} />
        <IconButton small icon={<Maximize size={14} />} label="Show everything" keys="F" onClick={() => { panes.last = 'plan'; fitActive(); }} />
      </div>
      {empty && (
        <div className="start-hint">
          <b>Start with a room</b>
          <p>Press B, then drag on the plan to draw one with its walls. Doors, windows and furniture are in the panel on the left.</p>
          <div><button type="button" className="btn primary" onClick={() => setState({ tool: { id: 'room' } })}>Draw a room</button><button type="button" className="btn" onClick={() => setState({ dialog: { id: 'plan-image' } })}>Trace a plan</button></div>
        </div>
      )}
      {menu}
    </>
  );
}
