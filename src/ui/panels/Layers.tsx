import { useMemo, useState } from 'react';
import { ArrowUp, ChevronRight, Copy, Eye, EyeOff, Lock, LockOpen, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { addLevel, removeLevel, setLevelHeight } from '@/model/edit';
import { entityName } from '@/model/create';
import { levelName } from '@/model/defaults';
import type { Entity, EntityKind, Id, Level } from '@/model/types';
import { formatLength } from '@/model/units';
import { setFlag } from '@/store/actions';
import { edit, getState, setState, toast, useStore } from '@/store/store';
import { Button, IconButton, Num, Row, Text, useMenu } from '../kit';

const KINDS: [EntityKind, string][] = [
  ['room', 'Rooms'], ['wall', 'Walls'], ['opening', 'Doors and windows'], ['item', 'Furniture and fittings'], ['stair', 'Stairs'], ['slab', 'Slabs and ground'], ['roof', 'Roofs'], ['railing', 'Railings and fences'],
  ['column', 'Columns'], ['beam', 'Beams'], ['footing', 'Footings'], ['service', 'Electrical and water points'], ['dimension', 'Dimensions'], ['text', 'Notes'], ['section', 'Section lines'], ['underlay', 'Plan images'],
];

export function newLevel(copy: 'nothing' | 'walls' | 'everything', above = getState().levelId): void {
  let id = '';
  edit('Add floor', (p) => {
    const i = p.levels.findIndex((l) => l.id === above);
    const taken = new Set(p.levels.map((l) => l.name));
    let name = levelName(i + 1);
    for (let k = p.levels.length; taken.has(name); k++) name = levelName(k);
    id = addLevel(p, above, name, copy);
  });
  setState({ levelId: id, selection: [] });
}

export function deleteLevel(id: Id): void {
  const s = getState();
  const l = s.project.levels.find((q) => q.id === id);
  if (s.project.levels.length < 2 || !l) return toast('A house needs at least one floor.');
  edit('Remove floor', (p) => void removeLevel(p, id), { select: [] });
  toast(`${l.name} was removed.`);
}

export function Layers() {
  const project = useStore((s) => s.project);
  const levelId = useStore((s) => s.levelId);
  const levels = [...project.levels].sort((a, b) => b.elevation - a.elevation);
  return (
    <div className="scroll">
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <Button icon={<Plus size={15} />} onClick={() => newLevel('walls', levels[0]!.id)}>Add a floor on top</Button>
        {levels.map((l) => <LevelCard key={l.id} level={l} on={l.id === levelId} />)}
      </div>
      <Contents levelId={levelId} />
    </div>
  );
}

function LevelCard({ level: l, on }: { level: Level; on: boolean }) {
  const units = useStore((s) => s.project.settings.units);
  const [menu, open] = useMenu();
  return (
    <div style={{ border: `1px solid ${on ? 'var(--accent)' : 'var(--line)'}`, borderRadius: 6, background: on ? 'var(--accent-soft)' : 'var(--raise)' }}>
      <div style={{ display: 'flex', alignItems: 'center' }}>
        <button type="button" onClick={() => setState({ levelId: l.id, selection: [] })} style={{ flex: 1, border: 0, background: 'none', textAlign: 'left', padding: '8px 10px' }} aria-pressed={on}>
          <b style={{ fontWeight: 600 }}>{l.name}</b>
          <div className="note">Floor at {formatLength(l.elevation, units)}, {formatLength(l.height, units)} high</div>
        </button>
        <IconButton icon={<MoreHorizontal size={16} />} label="More" onClick={(e) => open(e, [
          { heading: 'Add a floor above, with' },
          { label: 'The same outside walls', run: () => newLevel('walls', l.id), icon: <ArrowUp size={15} /> },
          { label: 'A copy of everything', run: () => newLevel('everything', l.id), icon: <Copy size={15} /> },
          { label: 'Nothing', run: () => newLevel('nothing', l.id), icon: <Plus size={15} /> },
          '-',
          { label: 'Remove this floor', run: () => deleteLevel(l.id), icon: <Trash2 size={15} />, danger: true },
        ])} />
      </div>
      {menu}
      {on && (
        <div style={{ padding: '0 10px 10px', display: 'flex', flexDirection: 'column', gap: 5 }}>
          <Row label="Name"><Text label="Floor name" value={l.name} onChange={(v) => edit('Rename floor', (p) => { p.levels.find((q) => q.id === l.id)!.name = v; })} /></Row>
          <Row label="Floor to floor"><Num label="Floor to floor" value={l.height} min={2.2} max={8} onChange={(v) => edit('Change floor height', (p) => setLevelHeight(p, l.id, v), { key: `height:${l.id}` })} /></Row>
          <Row label="Slab"><Num label="Slab thickness" unit="mm" value={l.slab} min={0.08} max={0.6} onChange={(v) => edit('Change slab', (p) => { p.levels.find((q) => q.id === l.id)!.slab = v; }, { key: `slab:${l.id}` })} /></Row>
        </div>
      )}
    </div>
  );
}

function Contents({ levelId }: { levelId: Id }) {
  const entities = useStore((s) => s.project.entities);
  const selection = useStore((s) => s.selection);
  const [open, setOpen] = useState<EntityKind | null>('room');
  const by = useMemo(() => {
    const m = new Map<EntityKind, Entity[]>();
    for (const e of Object.values(entities)) if (e.levelId === levelId) m.set(e.kind, [...(m.get(e.kind) ?? []), e]);
    return m;
  }, [entities, levelId]);
  const p = getState().project;
  return (
    <div style={{ borderTop: '1px solid var(--line)', padding: '6px 6px 20px' }}>
      {KINDS.map(([k, label]) => {
        const list = by.get(k);
        if (!list) return null;
        const hidden = list.every((e) => e.hidden);
        const locked = list.every((e) => e.locked);
        return (
          <div key={k}>
            <div style={{ display: 'flex', alignItems: 'center' }}>
              <button type="button" aria-expanded={open === k} onClick={() => setOpen(open === k ? null : k)} style={{ flex: 1, border: 0, background: 'none', textAlign: 'left', padding: '5px 6px', display: 'flex', alignItems: 'center', gap: 5 }}>
                <ChevronRight size={14} style={{ transform: open === k ? 'rotate(90deg)' : undefined, color: 'var(--ink-3)' }} />
                {label} <span style={{ color: 'var(--ink-3)' }}>{list.length}</span>
              </button>
              <IconButton small icon={locked ? <Lock size={14} /> : <LockOpen size={14} />} label={locked ? 'Unlock all' : 'Lock all'} active={locked} onClick={() => setFlag('locked', !locked, list.map((e) => e.id))} />
              <IconButton small icon={hidden ? <EyeOff size={14} /> : <Eye size={14} />} label={hidden ? 'Show all' : 'Hide all'} active={hidden} onClick={() => setFlag('hidden', !hidden, list.map((e) => e.id))} />
            </div>
            {open === k && list.slice(0, 300).map((e) => (
              <div key={e.id} style={{ display: 'flex', alignItems: 'center', borderRadius: 5, background: selection.includes(e.id) ? 'var(--accent-soft)' : undefined, opacity: e.hidden ? 0.5 : 1 }}>
                <button type="button" onClick={(ev) => setState({ selection: ev.ctrlKey || ev.shiftKey ? [...new Set([...selection, e.id])] : [e.id] })} onDoubleClick={() => setState((s) => ({ fitRequest: s.fitRequest }))}
                  onPointerEnter={() => setState({ hover: e.id })} onPointerLeave={() => setState({ hover: null })}
                  style={{ flex: 1, border: 0, background: 'none', textAlign: 'left', padding: '4px 6px 4px 26px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                  {entityName(p, e.id)}
                </button>
                <IconButton small icon={e.locked ? <Lock size={13} /> : <LockOpen size={13} />} label={e.locked ? 'Unlock' : 'Lock'} active={e.locked} onClick={() => setFlag('locked', !e.locked, [e.id])} />
                <IconButton small icon={e.hidden ? <EyeOff size={13} /> : <Eye size={13} />} label={e.hidden ? 'Show' : 'Hide'} active={e.hidden} onClick={() => setFlag('hidden', !e.hidden, [e.id])} />
              </div>
            ))}
          </div>
        );
      })}
      {!by.size && <p className="empty">This floor is empty. Add a room from the Build tab to begin.</p>}
    </div>
  );
}

