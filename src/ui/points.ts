import { houseContext } from '@/build/house';
import type { Project, ServicePoint } from '@/model/types';
import { applyPoints, pointsMark, setOutPoints } from '@/services/points';
import { edit, getState, setPlan, setState, toast, useStore } from '@/store/store';

/* Setting out the points for wiring and water from the screen. */

const pointsOf = (p: Project): ServicePoint[] => Object.values(p.entities).filter((e): e is ServicePoint => e.kind === 'service');

/** Lets the app mark every socket, switch, lamp, tap and drain. */
export function setOutPointsNow(): void {
  const { project } = getState();
  const again = pointsOf(project).some((s) => s.auto);
  const points = setOutPoints(houseContext(project));
  if (!points.length) return toast('There are no rooms yet. Draw some walls first.');
  const kinds = new Set(points.map((s) => s.type));
  setState({ selection: [] });
  setPlan({ services: true });
  edit(again ? 'Set out wiring and water again' : 'Set out wiring and water', (p) => applyPoints(p as Project, points));
  const n = pointsOf(getState().project).length;
  toast(`${n} points are on the plans${kinds.has('water') ? ', from switches to drains' : ''}. The sheets are under Blueprints.`);
}

export function removePoints(): void {
  setState({ selection: [] });
  edit('Remove wiring and water', (p) => {
    for (const [id, e] of Object.entries(p.entities)) if (e.kind === 'service') delete p.entities[id];
    delete p.services;
  });
}

let known: { project: Project; there: number; stale: boolean } | null = null;

/** How many points there are, and whether rooms or furniture have changed since the app set them out. */
export function usePoints(): { there: number; stale: boolean } {
  const project = useStore((s) => s.project);
  if (known?.project !== project) {
    const there = pointsOf(project).length;
    const mark = project.services?.setOutFor;
    known = { project, there, stale: there > 0 && mark !== undefined && mark !== pointsMark(project) };
  }
  return known;
}
