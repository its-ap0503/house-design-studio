import { useEffect, useState } from 'react';
import { material } from '@/catalog/materials';
import { FACADE_STYLES, INTERIOR_STYLES, type FacadeStyle, type InteriorStyle, facadeVariant } from '@/catalog/styles';
import type { Design } from '@/design/generate';
import { loadDesigns } from '@/design/library';
import { applyFacade, applyInterior } from '@/design/style';
import type { Id, MaterialRef, Tier } from '@/model/types';
import { edit, getState, toast, useStore } from '@/store/store';
import { Seg, Toggle } from '../kit';
import { designPicture, interiorPicture, swatchStyle, useSwatches } from '../pictures';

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
  const outside = (s: FacadeStyle, scheme = 0): void => {
    edit(`Outside: ${s.name}`, (p) => {
      applyFacade(p, facadeVariant(s, scheme), openings);
      p.design.facadeStyle = s.id;
      p.design.facadeScheme = scheme;
    });
    toast(`${s.name} is on the outside.`, 'good');
  };
  // A house of the library shows what each style looks like from the street.
  const [homes, setHomes] = useState<Map<string, string>>(new Map());
  useEffect(() => void loadDesigns().then((all) => setHomes(examples(all)), () => undefined), []);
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
          ? INTERIOR_STYLES.filter((s) => fits(s.tiers)).map((s) => <Card key={s.id} name={s.name} about={s.about} on={design.interiorStyle === s.id} picture={interiorPicture(s.id)} refs={[s.wall.main, s.feature.living, s.floor.main, s.wood, s.sofa, s.accents[0]]} onClick={() => inside(s)} />)
          : FACADE_STYLES.filter((s) => fits(s.tiers)).map((s) => (
              <Card key={s.id} name={s.name} about={s.about} on={design.facadeStyle === s.id} picture={homes.has(s.id) ? designPicture(homes.get(s.id)!) : undefined} refs={[s.facade.wall, s.facade.accent, s.facade.plinth, s.roof.material, s.facade.frame, s.facade.door]} onClick={() => outside(s)}>
                <div className="schemes" role="group" aria-label={`Colours of ${s.name}`}>
                  {Array.from({ length: 1 + (s.schemes?.length ?? 0) }, (_, n) => {
                    const f = facadeVariant(s, n).facade;
                    const name = `${material(f.wall).name}, ${material(f.accent).name}`;
                    return <button key={n} type="button" className="scheme small" aria-pressed={design.facadeStyle === s.id && (design.facadeScheme ?? 0) === n} aria-label={name} data-tip={name} onClick={() => outside(s, n)}>{[f.wall, f.accent, f.door].map((r, i) => <i key={i} style={{ ...swatchStyle(r), flex: i ? 1 : 2 }} />)}</button>;
                  })}
                </div>
              </Card>
            ))}
      </div>
    </>
  );
}

/** For every outside style, a house of middling size that wears its usual colours by day. */
function examples(all: readonly Design[]): Map<string, string> {
  const best = new Map<string, { id: string; k: number }>();
  for (const d of all) {
    const k = Math.abs(d.area - 280) + (d.scheme ? 400 : 0) + (d.sky === 'dusk' ? 300 : 0) + (d.floors === 2 ? 0 : 60);
    const now = best.get(d.facade);
    if (!now || k < now.k) best.set(d.facade, { id: d.id, k });
  }
  return new Map([...best].map(([k, v]) => [k, v.id]));
}

function Card({ name, about, refs, on, picture, onClick, children }: { name: string; about: string; refs: MaterialRef[]; on: boolean; picture?: string; onClick: () => void; children?: React.ReactNode }) {
  const [gone, setGone] = useState(false);
  return (
    <div className={`style-card ${on ? 'on' : ''}`}>
      <button type="button" aria-pressed={on} onClick={onClick}>
        {picture && !gone && <img src={picture} alt="" loading="lazy" draggable={false} onError={() => setGone(true)} />}
        <div className="strip">{refs.map((r, i) => <i key={i} style={{ ...swatchStyle(r), flex: i < 2 ? 1.6 : 1 }} />)}</div>
        <b>{name}</b>
        <span>{about}</span>
      </button>
      {children}
    </div>
  );
}
