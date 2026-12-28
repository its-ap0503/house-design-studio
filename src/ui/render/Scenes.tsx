import { useState } from 'react';
import { ChevronDown, Clapperboard, Plus, Sunrise, X } from 'lucide-react';
import { useStore } from '@/store/store';
import { type MenuEntry, useMenu } from '../kit';
import { useRender } from './engine';
import { addDay, addScene, copyScene, moveScene, openScene, removeScene, scenesOf, startTour } from './films';
import { type Entry, isFloor, viewsOf } from './views';

const secondsText = (s: number): string => `${Number(s.toFixed(1))} s`;

/** Scenes of the film in the order in which they are shown. */
export function Scenes() {
  const project = useStore((s) => s.project);
  const key = useRender((s) => s.key);
  const open = useRender((s) => s.open);
  const [menu, menuAt] = useMenu();
  const [drop, setDrop] = useState<{ id: string; at: number } | null>(null);
  const scenes = scenesOf(project);
  const groups = viewsOf(project).filter((g) => g.id !== 'floors');
  const pick = (f: (e: Entry) => void): MenuEntry[] => groups.flatMap((g) => [{ heading: g.title }, ...g.items.filter((e) => !isFloor(e.key)).map((e) => ({ label: e.where ? `${e.name}, ${e.where.toLowerCase()}` : e.name, run: () => f(e) }))]);
  if (!scenes.length) {
    return (
      <div className="scroll film-start">
        <p>A film shows the house scene by scene, with the camera gliding through each. Start with one of these and change it as you like.</p>
        <button type="button" onClick={startTour}><Clapperboard size={18} /><span><b>Tour of the house</b>Outside, the best rooms, and the house at dusk</span></button>
        <button type="button" onClick={(e) => menuAt(e, pick(addDay))}><Sunrise size={18} /><span><b>Sunrise to dusk</b>One view while the sun goes round and the lamps come on</span></button>
        <button type="button" onClick={(e) => menuAt(e, pick(addScene))}><Plus size={18} /><span><b>Scene by scene</b>Choose the first view yourself</span></button>
        {menu}
      </div>
    );
  }
  return (
    <>
      <ol className="scroll shots scenes" aria-label="Scenes of the film">
        {scenes.map((s, i) => (
          <li key={s.id} className={`shot-row ${drop && drop.at === i && drop.id !== s.id ? 'drop' : ''}`} aria-current={!open && key === `film:${s.id}` ? 'true' : undefined} draggable
            onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; setDrop({ id: s.id, at: i }); }}
            onDragOver={(e) => { if (drop) { e.preventDefault(); if (drop.at !== i) setDrop({ ...drop, at: i }); } }}
            onDrop={(e) => { e.preventDefault(); if (drop) moveScene(drop.id, i); }} onDragEnd={() => setDrop(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              menuAt({ x: e.clientX, y: e.clientY }, [
                { label: 'Earlier', keys: 'Alt+Up', disabled: i === 0, run: () => moveScene(s.id, i - 1) }, { label: 'Later', keys: 'Alt+Down', disabled: i === scenes.length - 1, run: () => moveScene(s.id, i + 1) },
                { label: 'Repeat', run: () => copyScene(s.id) }, '-', { label: 'Delete', keys: 'Del', danger: true, run: () => removeScene(s.id) },
              ]);
            }}>
            <span className="nr">{i + 1}</span>
            <button type="button" className="name" onClick={() => openScene(s.id)}
              onKeyDown={(e) => {
                if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); moveScene(s.id, i + (e.key === 'ArrowUp' ? -1 : 1)); }
                if (e.key === 'Delete') { e.preventDefault(); removeScene(s.id); }
              }}>{s.name}</button>
            <span className="fact">{secondsText(s.seconds)}</span>
            <button type="button" className="icon small gone" aria-label={`Delete ${s.name}`} data-tip="Delete this scene" onClick={() => removeScene(s.id)}><X size={14} /></button>
          </li>
        ))}
      </ol>
      <div className="actions">
        <button type="button" className="btn small" data-tip="Comes after the scene that is open" onClick={(e) => menuAt(e, pick(addScene))}><Plus size={14} />Add scene</button>
        <button type="button" className="btn small" aria-label="More scenes" onClick={(e) => menuAt(e, [{ heading: 'Sunrise to dusk' }, ...pick(addDay).filter((q) => !(typeof q === 'object' && 'heading' in q)), { heading: 'Whole film' }, { label: 'Start again with a tour of the house', run: startTour }])}><Sunrise size={14} />Sunrise to dusk<ChevronDown size={13} /></button>
      </div>
      {menu}
    </>
  );
}
