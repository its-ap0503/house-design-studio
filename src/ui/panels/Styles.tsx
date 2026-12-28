import { useState } from 'react';
import { FACADE_STYLES, INTERIOR_STYLES, type FacadeStyle, type InteriorStyle } from '@/catalog/styles';
import { applyFacade, applyInterior } from '@/design/style';
import type { Id, MaterialRef, Tier } from '@/model/types';
import { edit, getState, toast, useStore } from '@/store/store';
import { Seg, Toggle } from '../kit';
import { swatchStyle, useSwatches } from '../pictures';

type Where = 'room' | 'floor' | 'house';

/** Ready-made looks for the inside and the outside. */
export function Styles() {
  useSwatches();
  const [side, setSide] = useState<'inside' | 'outside'>('inside');
  const [where, setWhere] = useState<Where>('house');
  const [shapes, setShapes] = useState(false);
  const [openings, setOpenings] = useState(true);
  const [tier, setTier] = useState<Tier | 'all'>('all');
  const design = useStore((s) => s.project.design);
  const room = useStore((s) => (s.selection.length === 1 && s.project.entities[s.selection[0]!]?.kind === 'room' ? s.selection[0]! : null));

  const inside = (s: InteriorStyle): void => {
    const { project, levelId } = getState();
    const rooms = Object.values(project.entities).filter((e) => e.kind === 'room');
    const ids: Id[] = where === 'room' ? (room ? [room] : []) : rooms.filter((e) => where === 'house' || e.levelId === levelId).map((e) => e.id);
    if (!ids.length) return toast(where === 'room' ? 'Select a room on the plan first.' : 'There are no rooms yet. Draw some walls first.');
    edit(`Style: ${s.name}`, (p) => {
      applyInterior(p, ids, s, p.design.tier ?? (s.tiers.includes('medium') ? 'medium' : s.tiers[0]!), { surfaces: true, pieces: true, shapes });
      if (where === 'house') p.design.interiorStyle = s.id;
    });
    toast(`${s.name} is on ${where === 'room' ? 'this room' : where === 'floor' ? 'this floor' : 'the whole house'}.`, 'good');
  };
  const outside = (s: FacadeStyle): void => {
    edit(`Outside: ${s.name}`, (p) => {
      applyFacade(p, s, openings);
      p.design.facadeStyle = s.id;
    });
    toast(`${s.name} is on the outside.`, 'good');
  };
  const fits = (t: readonly Tier[]): boolean => tier === 'all' || t.includes(tier);

  return (
    <>
      <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 8, borderBottom: '1px solid var(--line)' }}>
        <Seg wide value={side} onChange={setSide} options={[{ value: 'inside', label: 'Inside' }, { value: 'outside', label: 'Outside' }]} />
        {side === 'inside' ? (
          <>
            <Seg wide value={where} onChange={setWhere} options={[{ value: 'room', label: 'This room' }, { value: 'floor', label: 'This floor' }, { value: 'house', label: 'Whole house' }]} />
            <Toggle label="Also change furniture shapes" value={shapes} onChange={setShapes} />
          </>
        ) : <Toggle label="Also change windows and doors" value={openings} onChange={setOpenings} />}
        <Seg wide value={tier} onChange={setTier} options={[{ value: 'all', label: 'All' }, { value: 'modest', label: 'Modest' }, { value: 'medium', label: 'Medium' }, { value: 'luxury', label: 'High-end' }]} />
      </div>
      <div className="scroll" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {side === 'inside'
          ? INTERIOR_STYLES.filter((s) => fits(s.tiers)).map((s) => <Card key={s.id} name={s.name} about={s.about} on={design.interiorStyle === s.id} refs={[s.wall.main, s.feature.living, s.floor.main, s.wood, s.sofa, s.accents[0]]} onClick={() => inside(s)} />)
          : FACADE_STYLES.filter((s) => fits(s.tiers)).map((s) => <Card key={s.id} name={s.name} about={s.about} on={design.facadeStyle === s.id} refs={[s.facade.wall, s.facade.accent, s.facade.plinth, s.roof.material, s.facade.frame, s.facade.door]} onClick={() => outside(s)} />)}
      </div>
    </>
  );
}

function Card({ name, about, refs, on, onClick }: { name: string; about: string; refs: MaterialRef[]; on: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`style-card ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick}>
      <div className="strip">{refs.map((r, i) => <i key={i} style={{ ...swatchStyle(r), flex: i < 2 ? 1.6 : 1 }} />)}</div>
      <b>{name}</b>
      <span>{about}</span>
    </button>
  );
}
