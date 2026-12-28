import { type ReactNode, useState } from 'react';
import { Search } from 'lucide-react';
import { closeDialog, openDialog, setPrefs } from '@/store/store';
import { goTo } from './commands';
import { GUIDE } from './topics';
import { Button, Dialog } from './kit';

/** Text in which `**…**` stands for a name on the screen. */
const rich = (t: string): ReactNode[] => t.split('**').map((s, i) => (i % 2 ? <b key={i}>{s}</b> : s));

export function Guide() {
  const [id, setId] = useState(GUIDE[0]!.id);
  const [find, setFind] = useState('');
  const words = find.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = (t: string): boolean => words.every((w) => t.toLowerCase().includes(w));
  const topics = words.length ? GUIDE.map((t) => ({ ...t, parts: t.parts.filter((p) => hits(`${t.title} ${p.title} ${p.text ?? ''} ${p.steps?.join(' ') ?? ''}`)) })).filter((t) => t.parts.length) : GUIDE.filter((t) => t.id === id);
  return (
    <Dialog title="Guide" width={860} onClose={closeDialog} footer={
      <>
        <Button onClick={() => { closeDialog(); setPrefs({ seenTips: false }); goTo('design'); }}>Show me round</Button>
        <Button onClick={() => openDialog('shortcuts')}>Keyboard and mouse</Button>
        <Button kind="primary" onClick={closeDialog}>Close</Button>
      </>
    }>
      <div className="guide">
        <nav aria-label="Topics">
          <label className="field find-text"><Search size={15} /><input type="search" placeholder="Search" aria-label="Search the guide" value={find} onChange={(e) => setFind(e.target.value)} /></label>
          {GUIDE.map((t) => <button key={t.id} type="button" aria-current={!words.length && t.id === id} onClick={() => { setFind(''); setId(t.id); }}>{t.title}</button>)}
        </nav>
        <article key={words.length ? 'find' : id} tabIndex={0} aria-label="Text">
          {!topics.length && <p className="note">Nothing found. Try another word, or press Ctrl+K to search the commands.</p>}
          {topics.map((t) => (
            <section key={t.id}>
              <h2>{t.title}</h2>
              {t.parts.map((p) => (
                <div key={p.title}>
                  <h3>{p.title}</h3>
                  {p.text && <p>{rich(p.text)}</p>}
                  {p.steps && <ol>{p.steps.map((s) => <li key={s}>{rich(s)}</li>)}</ol>}
                </div>
              ))}
            </section>
          ))}
        </article>
      </div>
    </Dialog>
  );
}
