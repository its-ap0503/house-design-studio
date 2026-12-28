import { CircleAlert, CircleCheck, Info, TriangleAlert, WandSparkles } from 'lucide-react';
import type { Finding } from '@/analysis/findings';
import type { Id } from '@/model/types';
import { formatMoney } from '@/model/units';
import { getState, setState, useStore } from '@/store/store';
import { goTo } from '../commands';
import { Button } from '../kit';
import { makeChange, open, useInsights } from './engine';
import { TOPICS } from './topics';

const ICON = { bad: CircleAlert, warn: TriangleAlert, info: Info, good: CircleCheck };
/** Said aloud to those who do not see the colour. */
const SAY = { bad: 'Needs fixing', warn: 'Worth a look', info: 'Good to know', good: 'Good' };

/** Lights things up on the plan of the insights, on the floor where they are. */
export function lightUp(ids: readonly Id[], levelId?: Id): void {
  const { entities } = getState().project;
  const first = levelId ?? ids.map((id) => entities[id]?.levelId).find(Boolean);
  useInsights.setState((s) => ({ lit: ids, levelId: first ?? s.levelId }));
}

/** Opens the design with these things chosen. */
export function showInDesign(ids: readonly Id[], levelId?: Id): void {
  const { entities } = getState().project;
  const there = ids.filter((id) => entities[id]);
  if (!there.length) return;
  setState({ selection: [...there], levelId: levelId ?? entities[there[0]!]!.levelId });
  goTo('design');
}

const same = (a: readonly Id[], b: readonly Id[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

/** One thing worth knowing. Pressing it shows where, and where the app can mend it, a button does. */
export function FindingCard({ finding: f, topic = false }: { finding: Finding; topic?: boolean }) {
  const lit = useInsights((s) => s.lit);
  const page = useInsights((s) => s.page);
  const { currency } = useStore((s) => s.project.settings);
  const Icon = ICON[f.tone];
  const on = f.ids.length > 0 && same(lit, f.ids);
  const name = TOPICS.find((t) => t.id === f.topic)!.name;
  const show = (): void => {
    if (page !== f.topic) open(f.topic);
    lightUp(on && page === f.topic ? [] : f.ids, f.levelId);
  };
  return (
    <article className={`finding ${f.tone} ${on ? 'on' : ''}`}>
      <Icon size={16} aria-label={SAY[f.tone]} />
      <div>
        {f.ids.length || topic ? <button type="button" className="title" aria-pressed={on} onClick={show}>{f.title}</button> : <b className="title">{f.title}</b>}
        <p>{f.text}</p>
        {f.rule && <p className="rule">{f.rule}</p>}
        {(f.fix || f.ids.length > 0) && (
          <footer>
            {f.fix && <Button small icon={<WandSparkles size={13} />} onClick={() => makeChange(f.fix!)}>{f.fix.label}</Button>}
            {f.saves ? <span className="pill good">saves {formatMoney(f.saves, currency, { short: true })}</span> : null}
            {topic && <span className="pill">{name}</span>}
            {f.ids.length > 0 && <button type="button" className="link" onClick={() => showInDesign(f.ids, f.levelId)}>Show in the design</button>}
          </footer>
        )}
      </div>
    </article>
  );
}
