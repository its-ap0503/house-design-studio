import { openingStyle } from '@/catalog/openings';
import type { MaterialRef } from '@/model/types';
import { copySelected, duplicateSelected, flipSelected, groupSelected, pasteClipboard, removeSelected, rotateSelected, selectAll, setFlag, ungroupSelected } from '@/store/actions';
import { guard, openFile, save } from '@/store/files';
import { type Tool, type Workspace, getState, openDialog, redo, setPlan, setState, setTool, setView, undo, useStore } from '@/store/store';
import { saveModel } from './model3d';
import { newLevel } from './panels/Layers';
import { fitActive } from './menus';
import { panes } from './panes';
import { setOutPointsNow } from './points';
import { setMode } from './ViewPane';

export interface Command {
  id: string;
  label: string;
  group: 'File' | 'Edit' | 'Draw' | 'View' | 'Go to' | 'Help';
  /** As shown to the user, such as `Ctrl+Shift+S`. */
  keys?: string;
  also?: string[];
  run: () => void;
  /** Extra words that the command search should find it by. */
  words?: string;
}

/** Style used last, so that the D and N keys and the rail bring back the same door or window. */
export const last: { door: string; window: string; wall: Extract<Tool, { id: 'wall' }>['role']; stair: Extract<Tool, { id: 'stair' }>['shape']; roof: Extract<Tool, { id: 'roof' }>['style']; paint: MaterialRef } = {
  door: 'flush', window: 'casement', wall: 'exterior', stair: 'U', roof: 'hip', paint: 'paint:#e8e2d6:matt',
};

useStore.subscribe((s, was) => {
  const t = s.tool;
  if (t === was.tool) return;
  if (t.id === 'opening') {
    const type = openingStyle(t.style).type;
    if (type === 'window') last.window = t.style;
    else if (type === 'door') last.door = t.style;
  } else if (t.id === 'wall') last.wall = t.role;
  else if (t.id === 'stair') last.stair = t.shape;
  else if (t.id === 'roof') last.roof = t.style;
  else if (t.id === 'paint') last.paint = t.material;
});

/** Takes up a tool, or puts it down again when it is already in hand. */
export function take(tool: Tool): void {
  const now = getState().tool;
  setTool(JSON.stringify(now) === JSON.stringify(tool) ? { id: 'select' } : tool);
}

export const goTo = (workspace: Workspace): void => setState({ workspace, tool: { id: 'select' } });
const paste = (): void => pasteClipboard(panes.plan?.centre() ?? { x: 0, y: 0 });

export const COMMANDS: Command[] = [
  { id: 'new', label: 'New design', group: 'File', keys: 'Ctrl+N', run: () => guard(() => setState({ workspace: 'start', dialog: null, tool: { id: 'select' }, selection: [] })), words: 'start library ideas' },
  { id: 'open', label: 'Open a design', group: 'File', keys: 'Ctrl+O', run: () => void openFile() },
  { id: 'save', label: 'Save', group: 'File', keys: 'Ctrl+S', run: () => void save() },
  { id: 'save-as', label: 'Save as', group: 'File', keys: 'Ctrl+Shift+S', run: () => void save(true) },
  { id: 'plan-image', label: 'Trace a plan (PDF or picture)', group: 'File', run: () => openDialog('plan-image'), words: 'import image scan jpg png underlay' },
  { id: 'export-3d', label: 'Save as 3D model (GLB)', group: 'File', run: () => void saveModel(), words: 'export gltf blender sketchup unreal 3ds max' },
  { id: 'settings', label: 'Settings', group: 'File', keys: 'Ctrl+,', run: () => openDialog('settings'), words: 'units metres feet currency theme dark light graphics' },

  { id: 'undo', label: 'Undo', group: 'Edit', keys: 'Ctrl+Z', run: undo },
  { id: 'redo', label: 'Redo', group: 'Edit', keys: 'Ctrl+Y', also: ['Ctrl+Shift+Z'], run: redo },
  { id: 'cut', label: 'Cut', group: 'Edit', keys: 'Ctrl+X', run: () => copySelected(true) },
  { id: 'copy', label: 'Copy', group: 'Edit', keys: 'Ctrl+C', run: () => copySelected() },
  { id: 'paste', label: 'Paste', group: 'Edit', keys: 'Ctrl+V', run: paste },
  { id: 'duplicate', label: 'Duplicate', group: 'Edit', keys: 'Ctrl+D', run: duplicateSelected },
  { id: 'all', label: 'Select everything on this floor', group: 'Edit', keys: 'Ctrl+A', run: selectAll },
  { id: 'group', label: 'Group', group: 'Edit', keys: 'Ctrl+G', run: groupSelected },
  { id: 'ungroup', label: 'Ungroup', group: 'Edit', keys: 'Ctrl+Shift+G', run: ungroupSelected },
  { id: 'turn', label: 'Turn a quarter', group: 'Edit', keys: 'R', run: () => rotateSelected(-90), words: 'rotate' },
  { id: 'turn-fine', label: 'Turn 15°', group: 'Edit', keys: 'Shift+R', run: () => rotateSelected(-15), words: 'rotate' },
  { id: 'mirror', label: 'Mirror', group: 'Edit', keys: 'X', run: () => flipSelected('x'), words: 'flip' },
  { id: 'lock', label: 'Lock or unlock', group: 'Edit', keys: 'L', run: () => { const s = getState(); setFlag('locked', !s.selection.every((id) => s.project.entities[id]?.locked)); } },
  { id: 'hide', label: 'Hide', group: 'Edit', keys: 'H', run: () => setFlag('hidden', true) },
  { id: 'show', label: 'Show everything that is hidden', group: 'Edit', keys: 'Shift+H', run: () => { const { entities } = getState().project; const ids = Object.values(entities).filter((e) => e.hidden).map((e) => e.id); if (ids.length) setFlag('hidden', false, ids); } },
  { id: 'delete', label: 'Delete', group: 'Edit', keys: 'Del', also: ['Backspace'], run: removeSelected, words: 'remove' },

  { id: 'select', label: 'Select and move', group: 'Draw', keys: 'V', run: () => setTool({ id: 'select' }) },
  { id: 'room', label: 'Room', group: 'Draw', keys: 'B', run: () => take({ id: 'room' }) },
  { id: 'wall', label: 'Wall', group: 'Draw', keys: 'W', run: () => take({ id: 'wall', role: last.wall }) },
  { id: 'door', label: 'Door', group: 'Draw', keys: 'D', run: () => take({ id: 'opening', style: last.door }) },
  { id: 'window', label: 'Window', group: 'Draw', keys: 'N', run: () => take({ id: 'opening', style: last.window }) },
  { id: 'stair', label: 'Stairs', group: 'Draw', keys: 'S', run: () => take({ id: 'stair', shape: last.stair }), words: 'steps' },
  { id: 'roof', label: 'Roof', group: 'Draw', keys: 'O', run: () => take({ id: 'roof', style: last.roof }) },
  { id: 'column', label: 'Column', group: 'Draw', keys: 'C', run: () => take({ id: 'column', shape: 'rect' }), words: 'pillar' },
  { id: 'dimension', label: 'Dimension', group: 'Draw', keys: 'I', run: () => take({ id: 'dimension' }) },
  { id: 'note', label: 'Note', group: 'Draw', keys: 'T', run: () => take({ id: 'text' }), words: 'text label' },
  { id: 'measure', label: 'Measure', group: 'Draw', keys: 'M', run: () => take({ id: 'measure' }), words: 'distance area tape' },
  { id: 'section', label: 'Section line', group: 'Draw', run: () => take({ id: 'section' }), words: 'cut' },
  { id: 'paint', label: 'Paint with the last finish', group: 'Draw', keys: 'P', run: () => { take({ id: 'paint', material: last.paint }); setState({ leftPanel: 'materials' }); }, words: 'material colour' },
  { id: 'furnish', label: 'Furnish rooms automatically', group: 'Draw', run: () => openDialog('furnish', {}), words: 'furniture auto' },
  { id: 'points', label: 'Set out wiring and water', group: 'Draw', run: setOutPointsNow, words: 'electrical plumbing sockets switches circuits taps drains lamps' },
  { id: 'floor', label: 'Add a floor on top', group: 'Draw', run: () => newLevel('walls', getState().project.levels.at(-1)!.id), words: 'storey level' },

  { id: 'plan', label: 'Plan', group: 'View', keys: '1', run: () => setState({ viewMode: 'plan' }) },
  { id: 'split', label: 'Plan and 3D', group: 'View', keys: '2', run: () => setState({ viewMode: 'split' }) },
  { id: '3d', label: '3D', group: 'View', keys: '3', run: () => setState({ viewMode: '3d' }) },
  { id: 'fit', label: 'Zoom to the selection or everything', group: 'View', keys: 'F', run: fitActive },
  { id: 'house', label: 'See the whole house', group: 'View', keys: 'Shift+1', run: () => setMode('house') },
  { id: 'open-floor', label: 'Look into this floor from above', group: 'View', keys: 'Shift+2', run: () => setMode('floor'), words: 'dollhouse' },
  { id: 'walk', label: 'Walk through', group: 'View', keys: 'Shift+3', run: () => setMode('walk'), words: 'inside eye level' },
  { id: 'up', label: 'One floor up', group: 'View', keys: 'PageUp', run: () => step(1) },
  { id: 'down', label: 'One floor down', group: 'View', keys: 'PageDown', run: () => step(-1) },
  { id: 'grid', label: 'Grid on the plan', group: 'View', keys: 'G', run: () => setPlan({ grid: !getState().prefs.plan.grid }) },
  { id: 'snap', label: 'Snapping', group: 'View', keys: 'Shift+S', run: () => setPlan({ snap: !getState().prefs.plan.snap }) },
  { id: 'photo', label: 'Photo quality when still', group: 'View', keys: 'Shift+P', run: () => setView({ refine: !getState().prefs.view.refine }) },

  { id: 'w-design', label: 'Design', group: 'Go to', keys: 'Ctrl+1', run: () => goTo('design') },
  { id: 'w-structure', label: 'Structure', group: 'Go to', keys: 'Ctrl+2', run: () => goTo('structure') },
  { id: 'w-blueprints', label: 'Blueprints', group: 'Go to', keys: 'Ctrl+3', run: () => goTo('blueprints') },
  { id: 'w-render', label: 'Render', group: 'Go to', keys: 'Ctrl+4', run: () => goTo('render') },
  { id: 'w-insights', label: 'Insights', group: 'Go to', keys: 'Ctrl+5', run: () => goTo('insights') },

  { id: 'search', label: 'Find a command or a piece', group: 'Help', keys: 'Ctrl+K', run: () => openDialog('search') },
  { id: 'guide', label: 'Guide', group: 'Help', keys: 'F1', run: () => openDialog('guide'), words: 'help manual how to learn tour' },
  { id: 'keys', label: 'Keyboard shortcuts', group: 'Help', keys: '?', also: ['Shift+?'], run: () => openDialog('shortcuts') },
  { id: 'about', label: 'About', group: 'Help', run: () => openDialog('about') },
];

function step(by: number): void {
  const s = getState();
  const i = s.project.levels.findIndex((l) => l.id === s.levelId) + by;
  const l = s.project.levels[i];
  if (l) setState({ levelId: l.id, selection: [] });
}

export const command = (id: string): Command => COMMANDS.find((c) => c.id === id)!;
export const keysOf = (id: string): string | undefined => command(id).keys;
