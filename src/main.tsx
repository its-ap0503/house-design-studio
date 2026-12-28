import { createRoot } from 'react-dom/client';
import { desktop } from './store/desktop';
import { boot, provideThumbnail } from './store/files';
import { getState, openDialog } from './store/store';
import { App } from './ui/App';
import './ui/styles.css';
import { liveIfAny } from './view3d/live';

void boot().then(async () => {
  provideThumbnail(async () => liveIfAny()?.snapshot(480, 300) ?? null);
  createRoot(document.getElementById('root')!).render(<App />);
  const kept = await desktop.recoverable().catch(() => []);
  if (kept.length && !getState().dialog) openDialog('recover', kept);
});

if (import.meta.env.DEV) void import('./dev').then((m) => m.expose());
