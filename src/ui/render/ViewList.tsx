import { Check, RotateCcw, X } from 'lucide-react';
import { edit, toast, undo, useStore } from '@/store/store';
import { choose, resetFraming, useRender, wasMoved } from './engine';
import { type Entry, viewsOf } from './views';

const tick = (keys: readonly string[], on: boolean): void => useRender.setState((s) => ({ ticks: on ? [...new Set([...s.ticks, ...keys])] : s.ticks.filter((k) => !keys.includes(k)) }));

function forget(e: Entry): void {
  if (useRender.getState().key === e.key) choose('outside:corner');
  tick([e.key], false);
  edit('Delete view', (p) => { p.cameras = p.cameras.filter((c) => `saved:${c.id}` !== e.key); });
  toast(`${e.name} is deleted`, 'info', { label: 'Undo', run: undo });
}

/** Everything a picture can be made of. Ticked views are made in one go. */
export function Views() {
  const project = useStore((s) => s.project);
  const s = useRender();
  const groups = viewsOf(project);
  return (
    <nav className="scroll shots" aria-label="Views">
      {groups.map((g) => {
        const keys = g.items.map((e) => e.key);
        const all = keys.every((k) => s.ticks.includes(k));
        return (
          <section key={g.id}>
            <h3>{g.title}{keys.length > 1 && <button type="button" onClick={() => tick(keys, !all)}>{all ? 'None' : 'All'}</button>}</h3>
            {g.items.map((e) => {
              const on = s.ticks.includes(e.key);
              return (
                <div key={e.key} className="shot-row" aria-current={!s.open && s.key === e.key ? 'true' : undefined}>
                  <button type="button" className="tick" role="checkbox" aria-checked={on} aria-label={`Choose ${e.name}`} data-tip="Tick several to make them in one go" onClick={() => tick([e.key], !on)}>{on && <Check size={12} strokeWidth={3} />}</button>
                  <button type="button" className="name" onClick={() => choose(e.key)}>{e.name}{e.where && <em>{e.where}</em>}</button>
                  {wasMoved(s, e.key) && <button type="button" className="icon small" aria-label={`Undo the changes to ${e.name}`} data-tip="Changed. Click to undo that." onClick={() => resetFraming(e.key)}><RotateCcw size={13} /></button>}
                  {g.id === 'saved' && <button type="button" className="icon small gone" aria-label={`Delete ${e.name}`} data-tip="Delete this view" onClick={() => forget(e)}><X size={14} /></button>}
                </div>
              );
            })}
          </section>
        );
      })}
      {!groups.some((g) => g.id === 'rooms') && <p className="note">Rooms appear here once they have a use, such as living room or kitchen.</p>}
    </nav>
  );
}
