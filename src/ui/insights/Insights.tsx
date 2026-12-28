import { ChevronDown, CircleCheck, Info, TriangleAlert } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { findingsOf } from '@/analysis/insights';
import type { Topic } from '@/analysis/findings';
import { getState, setPrefs, useStore } from '@/store/store';
import { Grip, Section, useMenu } from '../kit';
import { CostTable } from './CostTable';
import { type Page, follow, open, useInsights } from './engine';
import { FindingCard, showInDesign } from './Findings';
import { Middle, hasPlan } from './Pages';
import { PageSettings } from './Settings';
import { summaryOf, topicsFor, worst } from './topics';

/** Rows with one line each: what it is about, its main number, and whether something is wrong. */
function TopicList({ page }: { page: Page }) {
  const told = useInsights((s) => s.told);
  const project = useStore((s) => s.project);
  return (
    <nav className="scroll topics" aria-label="Topics">
      {topicsFor(project).map(({ id, name, icon: Icon }) => {
        const list = !told ? [] : id === 'overview' ? told.insights.findings.filter((f) => f.topic !== 'vastu') : findingsOf(told.insights, id as Topic);
        const tone = worst(list);
        const n = list.filter((f) => f.tone === 'bad' || f.tone === 'warn').length;
        const sum = told && id !== 'overview' ? summaryOf(id as Topic, told.insights, told.project) : null;
        return (
          <button key={id} type="button" aria-current={page === id ? 'page' : undefined} onClick={() => open(id)}>
            <Icon size={17} />
            <span><b>{name}</b><em>{id === 'overview' ? (told ? (n ? `${n} things to look at` : 'All is well') : 'Looking at the house') : sum ? (sum.line ?? `${sum.value} ${sum.text}`) : ' '}</em></span>
            {(tone === 'bad' || tone === 'warn') && <i className={tone} aria-label={`${n} to look at`}><TriangleAlert size={12} />{n}</i>}
          </button>
        );
      })}
    </nav>
  );
}

export function Insights() {
  const project = useStore((s) => s.project);
  const left = useStore((s) => s.prefs.leftWidth);
  const right = useStore((s) => s.prefs.rightWidth);
  const { told, busy, error, page: wanted, lit, levelId } = useInsights();
  const [menu, menuAt] = useMenu();
  useEffect(() => follow(project), [project]);
  const page = topicsFor(project).some((t) => t.id === wanted) ? wanted : 'overview';
  const levels = (told?.project ?? project).levels;
  const level = levels.find((l) => l.id === levelId) ?? levels.find((l) => l.id === getState().levelId) ?? levels[0]!;
  const list = useMemo(() => (!told || page === 'overview' ? [] : findingsOf(told.insights, page)), [told, page]);
  const sum = told && page !== 'overview' ? summaryOf(page, told.insights, told.project) : null;
  const empty = told && told.insights.areas.builtUp < 1;
  const side = page !== 'overview' && !empty;
  return (
    <div className="cols">
      <aside className="side left" style={{ width: left }} aria-label="Topics">
        <TopicList page={page} />
        <p className="note promise">Estimates for planning, from the drawing and the usual figures for your place.</p>
      </aside>
      <Grip onMove={(dx) => setPrefs({ leftWidth: Math.min(460, Math.max(250, left + dx)) })} />
      <main className={`stage ${told && !empty && hasPlan(page) ? '' : 'paper'}`} style={{ overflow: 'hidden' }}>
        {error && <div className="badge" role="alert" style={{ left: '50%', top: 12, transform: 'translateX(-50%)', color: 'var(--bad)' }}>The insights could not be worked out: {error}</div>}
        {!told ? !error && <p className="empty wait"><span className="spin" /> Looking at the house</p> : empty ? <p className="empty wait"><Info size={16} /> Draw or choose a house first. Then you see here what it costs, how light and warm it is, and what can be better.</p> : (
          <>
            <Middle page={page} project={told.project} told={told.insights} levelId={level.id} lit={lit} cost={<CostTable project={told.project} told={told.insights} onShow={(ids) => showInDesign(ids)} />} />
            {hasPlan(page) && levels.length > 1 && (
              <div className="float" style={{ left: 12, top: 12 }}>
                <button type="button" className="btn small" style={{ border: 0, background: 'none' }} onClick={(e) => menuAt(e, [...levels].reverse().map((l) => ({ label: l.name, checked: l.id === level.id, run: () => useInsights.setState({ levelId: l.id }) })))}>{level.name}<ChevronDown size={13} /></button>
              </div>
            )}
            {busy && <span className="spin corner" aria-label="Working it out again" />}
          </>
        )}
        {menu}
      </main>
      {side && <Grip onMove={(dx) => setPrefs({ rightWidth: Math.min(440, Math.max(290, right - dx)) })} />}
      {side && (
        <aside className="side right" style={{ width: Math.max(300, right) }} aria-label="What to know">
          <div className="scroll">
            {told && sum && <div className="head"><p className="lead">{sum.value}<span>{sum.text}</span></p></div>}
            {told && (
              <Section title="What to know" id="ins-know">
                {list.map((f, i) => <FindingCard key={`${f.title}${i}`} finding={f} />)}
                {!list.length && <p className="note"><CircleCheck size={13} style={{ verticalAlign: -2, color: 'var(--good)' }} /> Nothing special here.</p>}
              </Section>
            )}
            {told && <PageSettings page={page} project={project} told={told.insights} />}
          </div>
        </aside>
      )}
    </div>
  );
}
