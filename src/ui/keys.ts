import { nudge } from '@/store/actions';
import { getState, setState, setTool } from '@/store/store';
import { COMMANDS } from './commands';
import { navigator3d, navigatorIfAny, panes } from './panes';

const NAMES: Record<string, string> = { Delete: 'Del', ' ': 'Space', Escape: 'Esc' };
const chord = (e: KeyboardEvent): string => {
  const k = NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key);
  // Digits keep their name while Shift is down, whatever sign the keyboard prints.
  const digit = /^Digit(\d)$/.exec(e.code)?.[1];
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${digit ?? k}`;
};

const byKeys = new Map(COMMANDS.flatMap((c) => [c.keys, ...(c.also ?? [])].filter((k) => k !== undefined).map((k) => [k, c] as const)));
const ARROWS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
/** Commands that make sense away from the drawing board. */
const EVERYWHERE = new Set(['File', 'Go to', 'Help']);

const typing = (t: EventTarget | null): boolean => t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || (t.tagName === 'INPUT' && !['range', 'checkbox', 'button'].includes((t as HTMLInputElement).type)));

function down(e: KeyboardEvent): void {
  const s = getState();
  if (e.defaultPrevented || s.busy) return;
  const name = chord(e);
  const cmd = byKeys.get(name);
  if (s.dialog) return;
  if (typing(e.target) && !(e.ctrlKey && cmd && (cmd.group === 'File' || cmd.id === 'search'))) return;
  const board = s.workspace === 'design';
  if (board) {
    const scene = s.viewMode === '3d' || (s.viewMode === 'split' && panes.last === 'scene');
    if (e.key === 'Escape') {
      if (!scene) panes.plan?.escape();
      else if (!panes.scene?.escape()) {
        if (s.tool.id !== 'select') setTool({ id: 'select' });
        else setState({ selection: [] });
      }
      return e.preventDefault();
    }
    if (scene ? panes.scene?.key(e) : panes.plan?.key(e)) return e.preventDefault();
    const walking = scene && s.prefs.view.mode === 'walk';
    if (!e.ctrlKey && !e.altKey && !e.metaKey && (walking || (scene && !s.selection.length && e.key in ARROWS)) && navigator3d().key(e.code, true)) return e.preventDefault();
    const arrow = ARROWS[e.key];
    if (arrow && s.selection.length && !e.ctrlKey && !e.altKey) {
      const by = e.shiftKey ? 0.5 : s.project.settings.units === 'imperial' ? 0.0254 : 0.05;
      nudge(arrow[0] * by, arrow[1] * by);
      return e.preventDefault();
    }
  }
  // Setting up a picture: the same keys walk about.
  if (panes.framing && !e.ctrlKey && !e.altKey && !e.metaKey && !(e.target instanceof HTMLInputElement) && navigator3d().key(e.code, true)) return e.preventDefault();
  if (!cmd || (!board && !EVERYWHERE.has(cmd.group) && cmd.id !== 'undo' && cmd.id !== 'redo' && !(cmd.id === 'delete' && s.workspace === 'structure'))) return;
  if (s.workspace === 'start' && cmd.group !== 'File' && cmd.group !== 'Help') return;
  if (e.repeat && cmd.group !== 'Edit') return e.preventDefault();
  e.preventDefault();
  cmd.run();
}

/** Listens for keys everywhere in the window. */
export function listenKeys(): () => void {
  const up = (e: KeyboardEvent): void => {
    panes.plan?.keyUp(e);
    navigatorIfAny()?.key(e.code, false);
  };
  const away = (): void => navigatorIfAny()?.releaseKeys();
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('blur', away);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('blur', away);
  };
}
