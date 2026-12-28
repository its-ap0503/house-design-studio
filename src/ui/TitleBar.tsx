import { ChevronDown, Redo2, Search, Settings, Undo2 } from 'lucide-react';
import { isDesktop } from '@/store/desktop';
import { openFile, save } from '@/store/files';
import { type Workspace, edit, getState, openDialog, redo, undo, useStore } from '@/store/store';
import { command, goTo } from './commands';
import { IconButton, type MenuEntry, useMenu } from './kit';

/** The app's mark: a corner of a plan with a door standing open. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <path d="M3 21V3h18v8" stroke="currentColor" strokeWidth="3" strokeLinejoin="miter" />
      <path d="M3 19.5h6" stroke="currentColor" strokeWidth="3" />
      <path d="M21 11v10" stroke="var(--pick)" strokeWidth="1.8" />
      <path d="M21 21A10 10 0 0 0 11 11" stroke="var(--pick)" strokeWidth="1.2" opacity="0" />
      <path d="M9.5 19.5A11.5 11.5 0 0 1 21 11" stroke="var(--pick)" strokeWidth="1.3" />
    </svg>
  );
}

const item = (id: string): MenuEntry => {
  const c = command(id);
  return { label: c.label, keys: c.keys, run: c.run };
};

function mainMenu(): MenuEntry[] {
  const { recent } = getState().prefs;
  return [
    item('new'), item('open'),
    ...(isDesktop && recent.length ? [{ heading: 'Open again' }, ...recent.slice(0, 5).map((r) => ({ label: r.name, run: () => void openFile(r.path) }))] : []),
    '-', item('save'), item('save-as'), item('plan-image'), item('export-3d'), '-', item('undo'), item('redo'), '-', item('search'), item('guide'), item('keys'), item('settings'), item('about'),
  ];
}

const TABS: [Workspace, string, string][] = [['design', 'Design', 'Ctrl+1'], ['structure', 'Structure', 'Ctrl+2'], ['blueprints', 'Blueprints', 'Ctrl+3'], ['render', 'Render', 'Ctrl+4'], ['insights', 'Insights', 'Ctrl+5']];

export function TitleBar() {
  const start = useStore((s) => s.workspace === 'start');
  const workspace = useStore((s) => s.workspace);
  const name = useStore((s) => s.project.name);
  const state = useStore((s) => (s.saving ? 'Saving' : s.project === s.savedAs ? (s.path ? 'Saved' : '') : s.past.length || !s.savedAs ? 'Not saved' : ''));
  const back = useStore((s) => s.past.at(-1)?.label);
  const forward = useStore((s) => s.future[0]?.label);
  const [menu, open] = useMenu();
  return (
    <header className={`title ${isDesktop ? '' : 'web'}`}>
      <div className="group">
        <button type="button" className="icon" style={{ width: 48, height: 34, gap: 3, color: 'var(--ink)' }} aria-label="Menu" aria-haspopup="menu" onClick={(e) => open(e, mainMenu())}><Mark /><ChevronDown size={13} /></button>
        {start ? <b style={{ padding: '0 8px', fontWeight: 600 }}>House Design Studio</b> : (
          <div className="doc">
            <input aria-label="Name of the design" key={name} defaultValue={name} spellCheck={false} onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' || e.key === 'Escape') { if (e.key === 'Escape') e.currentTarget.value = name; e.currentTarget.blur(); } }}
              onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== name) edit('Rename the design', (p) => { p.name = v; }); else e.target.value = name; }} />
            {state && <button type="button" className="btn small" style={{ borderColor: 'transparent', background: 'none', color: state === 'Not saved' ? 'var(--accent)' : 'var(--ink-3)', padding: '2px 4px' }} disabled={state !== 'Not saved'} data-tip="Save" data-keys="Ctrl+S" onClick={() => void save()}>{state}</button>}
          </div>
        )}
        {!start && (
          <>
            <IconButton icon={<Undo2 size={17} />} label={back ? `Undo ${back.toLowerCase()}` : 'Undo'} keys="Ctrl+Z" disabled={!back} onClick={undo} />
            <IconButton icon={<Redo2 size={17} />} label={forward ? `Redo ${forward.toLowerCase()}` : 'Redo'} keys="Ctrl+Y" disabled={!forward} onClick={redo} />
          </>
        )}
      </div>
      <div className="grow" />
      {!start && (
        <nav className="tabs" role="tablist" aria-label="Workspaces">
          {TABS.map(([id, label, keys]) => <button key={id} type="button" role="tab" aria-selected={workspace === id} data-tip={label} data-keys={keys} onClick={() => goTo(id)}>{label}</button>)}
        </nav>
      )}
      <div className="grow" />
      <div className="group">
        <IconButton icon={<Search size={17} />} label="Find a command or a piece" keys="Ctrl+K" onClick={() => openDialog('search')} />
        <IconButton icon={<Settings size={17} />} label="Settings" keys="Ctrl+," onClick={() => openDialog('settings')} />
      </div>
      {menu}
    </header>
  );
}
