import { FilePlus2, FolderOpen, ImageUp } from 'lucide-react';
import { createProject } from '@/model/defaults';
import { isDesktop } from '@/store/desktop';
import { guard, openFile } from '@/store/files';
import { openDialog, openProject, setState, useStore } from '@/store/store';
import { goTo } from './commands';
import { Gallery } from './Gallery';

const ago = (at: number): string => {
  const d = (Date.now() - at) / 86_400_000;
  return d < 1 ? 'today' : d < 2 ? 'yesterday' : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(d > 300 ? { year: 'numeric' } : {}) });
};

export function StartPage() {
  const recent = useStore((s) => s.prefs.recent);
  const working = useStore((s) => (s.past.length || s.path ? s.project.name : null));
  const blank = (): void => guard(() => openProject(createProject(), null));
  return (
    <main className="start">
      <aside className="start-side">
        {working && <button type="button" className="btn primary wide" onClick={() => goTo('design')}>Back to {working}</button>}
        <button type="button" className="start-do" onClick={blank}><FilePlus2 size={20} strokeWidth={1.6} /><span><b>Empty plot</b>Draw a house from scratch</span></button>
        <button type="button" className="start-do" onClick={() => guard(() => { openProject(createProject(), null); openDialog('plan-image'); })}><ImageUp size={20} strokeWidth={1.6} /><span><b>Trace a plan</b>Start from a PDF, a scan or a photo</span></button>
        <button type="button" className="start-do" onClick={() => void openFile()}><FolderOpen size={20} strokeWidth={1.6} /><span><b>Open a design</b>A .house file on this computer</span></button>
        {isDesktop && recent.length > 0 && (
          <>
            <h3>Recent</h3>
            <div className="scroll">
              {recent.map((r) => (
                <button key={r.path} type="button" className="recent" data-tip={r.path} onClick={() => void openFile(r.path)}>
                  {r.thumb ? <img src={r.thumb} alt="" /> : <i />}
                  <span><b>{r.name}</b>{ago(r.at)}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </aside>
      <Gallery />
    </main>
  );
}

export const showStart = (): void => setState({ workspace: 'start' });
