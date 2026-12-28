import { ClipboardPaste, Copy, CopyPlus, Eye, FlipHorizontal2, Group, Lock, LockOpen, Maximize, RotateCw, Scissors, Trash2, Ungroup } from 'lucide-react';
import type { Vec2 } from '@/model/types';
import { copySelected, duplicateSelected, flipSelected, groupSelected, pasteClipboard, removeSelected, rotateSelected, selectAll, setFlag, ungroupSelected } from '@/store/actions';
import { getState, setState } from '@/store/store';
import type { MenuEntry } from './kit';
import { navigator3d, panes } from './panes';
import { liveView } from '@/view3d/live';

/** Right-click menu of the plan and the 3D view. */
export function contextMenu(at: Vec2): MenuEntry[] {
  const { selection, project, clipboard, levelId } = getState();
  const list = selection.map((id) => project.entities[id]).filter((e) => e !== undefined);
  const movable = list.filter((e) => e.kind !== 'room');
  const locked = movable.length > 0 && movable.every((e) => e.locked);
  const grouped = movable.length > 1 && movable.every((e) => e.groupId && e.groupId === movable[0]!.groupId);
  const hidden = Object.values(project.entities).filter((e) => e.hidden && e.levelId === levelId);
  const s = 15;
  return [
    ...(movable.length ? [
      { label: 'Duplicate', keys: 'Ctrl+D', icon: <CopyPlus size={s} />, run: duplicateSelected },
      { label: 'Copy', keys: 'Ctrl+C', icon: <Copy size={s} />, run: () => copySelected() },
      { label: 'Cut', keys: 'Ctrl+X', icon: <Scissors size={s} />, run: () => copySelected(true) },
    ] : []),
    { label: 'Paste here', keys: 'Ctrl+V', icon: <ClipboardPaste size={s} />, run: () => pasteClipboard(at), disabled: !clipboard.length },
    '-',
    ...(movable.length ? [
      { label: 'Turn a quarter', keys: 'R', icon: <RotateCw size={s} />, run: () => rotateSelected(-90) },
      { label: 'Mirror', icon: <FlipHorizontal2 size={s} />, run: () => flipSelected('x') },
      ...(movable.length > 1 ? [grouped ? { label: 'Ungroup', keys: 'Ctrl+Shift+G', icon: <Ungroup size={s} />, run: ungroupSelected } : { label: 'Group', keys: 'Ctrl+G', icon: <Group size={s} />, run: groupSelected }] : []),
      { label: locked ? 'Unlock' : 'Lock in place', icon: locked ? <LockOpen size={s} /> : <Lock size={s} />, run: () => setFlag('locked', !locked) },
      { label: 'Hide', icon: <Eye size={s} />, run: () => setFlag('hidden', true) },
      '-' as const,
    ] : []),
    ...(hidden.length ? [{ label: `Show ${hidden.length} hidden`, icon: <Eye size={s} />, run: () => setFlag('hidden', false, hidden.map((e) => e.id)) }] : []),
    { label: 'Select everything', keys: 'Ctrl+A', run: selectAll },
    { label: list.length ? 'Zoom to it' : 'Show everything', keys: 'F', icon: <Maximize size={s} />, run: fitActive },
    ...(movable.length ? ['-' as const, { label: 'Delete', keys: 'Del', icon: <Trash2 size={s} />, run: removeSelected, danger: true }] : []),
  ];
}

/** Shows the selection, or everything, in whichever view was used last. */
export function fitActive(): void {
  const { selection, viewMode } = getState();
  if (viewMode !== 'plan' && (viewMode === '3d' || panes.last === 'scene')) {
    const box = selection.length ? liveView().box(selection) : null;
    if (navigator3d().mode === 'orbit') navigator3d().frame(box && !box.isEmpty() ? box : liveView().box());
  } else panes.plan?.fitSelection();
  setState({});
}
