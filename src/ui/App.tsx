import { Component, type ReactNode, useEffect, useState } from 'react';
import { type ViewMode, dismiss, setPrefs, setState, useStore } from '@/store/store';
import { Blueprints } from './blueprints/Blueprints';
import { Dialogs } from './dialogs';
import { Grip, Seg, Tips } from './kit';
import { listenKeys } from './keys';
import { PlanPane } from './PlanPane';
import { Library } from './panels/Library';
import { PickerPanel, Properties } from './panels/Properties';
import { Rail } from './Rail';
import { Render } from './render/Render';
import { StartPage } from './StartPage';
import { Insights } from './insights/Insights';
import { StatusBar } from './StatusBar';
import { Structure } from './structure/Structure';
import { TitleBar } from './TitleBar';
import { Tour } from './Tour';
import { ViewPane } from './ViewPane';

/** Keeps a fault in one part of the window from taking the whole app down. */
export class Guard extends Component<{ children: ReactNode; what: string }, { error: Error | null }> {
  override state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error };
  }
  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="empty" role="alert" style={{ alignSelf: 'center', margin: 'auto', maxWidth: 420 }}>
        <p style={{ fontWeight: 600, marginBottom: 6 }}>{this.props.what} has stopped working.</p>
        <p className="note" style={{ marginBottom: 12, userSelect: 'text' }}>{error.message}</p>
        <button type="button" className="btn" onClick={() => this.setState({ error: null })}>Try again</button>
      </div>
    );
  }
}

function useTheme(): void {
  const theme = useStore((s) => s.prefs.theme);
  useEffect(() => {
    const system = matchMedia('(prefers-color-scheme: dark)');
    const put = (): void => {
      document.documentElement.dataset.theme = theme === 'system' ? (system.matches ? 'dark' : 'light') : theme;
      // The window frame follows on the next store change.
      setState({});
    };
    put();
    system.addEventListener('change', put);
    return () => system.removeEventListener('change', put);
  }, [theme]);
}

const MODES: { value: ViewMode; label: string; tip: string }[] = [{ value: 'plan', label: 'Plan', tip: 'Plan only (1)' }, { value: 'split', label: 'Both', tip: 'Plan and 3D (2)' }, { value: '3d', label: '3D', tip: '3D only (3)' }];

/** Below this width two views side by side would both be slits, so they go one above the other. */
const NARROW = 600;

/** Plan and 3D together, with the divider between them. */
export function Stage() {
  const mode = useStore((s) => s.viewMode);
  const split = useStore((s) => s.prefs.split);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [tall, setTall] = useState(false);
  useEffect(() => {
    if (!box) return undefined;
    const watch = new ResizeObserver(() => setTall(box.clientWidth < NARROW));
    watch.observe(box);
    return () => watch.disconnect();
  }, [box]);
  return (
    <div className="stage" ref={setBox} style={{ flexDirection: tall ? 'column' : 'row' }}>
      {mode !== '3d' && <div className="pane" style={{ flex: mode === 'split' ? `0 0 ${split * 100}%` : 1 }}><Guard what="The plan"><PlanPane /></Guard></div>}
      {mode === 'split' && <Grip across={tall} onMove={(_delta, at) => { const b = box!.getBoundingClientRect(); setPrefs({ split: Math.min(0.8, Math.max(0.2, tall ? (at - b.top) / b.height : (at - b.left) / b.width)) }); }} />}
      {mode !== 'plan' && <div className="pane" style={{ flex: 1 }}><Guard what="The 3D view"><ViewPane /></Guard></div>}
      <div className="float mode-switch"><Seg value={mode} options={MODES} onChange={(viewMode) => setState({ viewMode })} /></div>
      <PickerPanel />
    </div>
  );
}

function Bench() {
  const width = useStore((s) => s.prefs.leftWidth);
  const right = useStore((s) => s.prefs.rightWidth);
  return (
    <div className="bench">
      <div className="cols">
        <Rail />
        <Library />
        <Grip onMove={(dx) => setPrefs({ leftWidth: Math.min(460, Math.max(250, width + dx)) })} />
        <Stage />
        <Grip onMove={(dx) => setPrefs({ rightWidth: Math.min(440, Math.max(270, right - dx)) })} />
        <Guard what="The properties panel"><Properties /></Guard>
      </div>
      <StatusBar />
    </div>
  );
}

function Toasts() {
  const list = useStore((s) => s.toasts);
  return (
    <div className="toasts" role="status">
      {list.map((t) => (
        <div key={t.id} className={`toast ${t.tone === 'bad' ? 'bad' : ''}`}>
          <span>{t.text}</span>
          {t.action && <button type="button" onClick={() => { dismiss(t.id); t.action!.run(); }}>{t.action.label}</button>}
        </div>
      ))}
    </div>
  );
}

export function App() {
  const workspace = useStore((s) => s.workspace);
  const busy = useStore((s) => s.busy);
  useTheme();
  useEffect(listenKeys, []);
  return (
    <div className="app">
      <TitleBar />
      <Guard what="This page">
        {workspace === 'start' ? <StartPage /> : workspace === 'design' ? <Bench /> : workspace === 'structure' ? <Structure /> : workspace === 'blueprints' ? <Blueprints /> : workspace === 'insights' ? <Insights /> : <Render />}
      </Guard>
      <Dialogs />
      <Tour />
      <Toasts />
      {busy && <div className="busy"><div role="status"><span className="spin" />{busy}</div></div>}
      <Tips />
    </div>
  );
}
