import { desktop } from '@/store/desktop';
import { message } from '@/store/files';
import { getState, setState, toast } from '@/store/store';

/** Writes the house for other 3D programs. */
export async function saveModel(): Promise<void> {
  const { project } = getState();
  if (!Object.keys(project.entities).length) return toast('There is no house to save as a model yet.');
  setState({ busy: 'Putting the 3D model together' });
  try {
    const bytes = await (await import('@/view3d/export3d')).houseAsGlb(project);
    const path = await desktop.saveAs(`${project.name}.glb`, [{ label: '3D model', ext: ['glb'] }], bytes);
    if (path) toast(`Saved ${path.split(/[\\/]/).at(-1)}. Blender, SketchUp and other 3D programs can open it.`, 'good', { label: 'Show in folder', run: () => void desktop.reveal(path) });
  } catch (err) {
    toast(`The 3D model could not be saved. ${message(err)}`, 'bad');
  } finally {
    setState({ busy: null });
  }
}
