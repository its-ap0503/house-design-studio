import { houseContext } from '@/build/house';
import type { Project } from '@/model/types';
import { type StructureResult, analyse } from './analyse';
import { type Marks, memberMarks } from './marks';
import { type PackedBars, houseBars, packBars } from './rebar';
import { type SetOut, setOut } from './setout';

/* Works out the structure away from the window, so that the app stays quick while a large house is being solved. */

export type FrameAsk =
  /** Only the parts of the project that changed since the last time. */
  | { t: 'check'; round: number; changed: Partial<Project> }
  | { t: 'setout'; job: number; changed: Partial<Project> };

export type FrameSay =
  | { t: 'checked'; round: number; result: StructureResult; marks: Marks; bars: PackedBars }
  | { t: 'setout'; job: number; setOut: SetOut }
  | { t: 'error'; round?: number; job?: number; message: string };

const scope = self as unknown as { onmessage: (e: MessageEvent<FrameAsk>) => void; postMessage: (m: FrameSay, move?: Transferable[]) => void };
let project = {} as Project;

scope.onmessage = ({ data: m }) => {
  project = { ...project, ...m.changed };
  try {
    if (m.t === 'setout') return scope.postMessage({ t: 'setout', job: m.job, setOut: setOut(project) });
    const ctx = houseContext(project);
    const result = analyse(ctx);
    const bars = packBars(houseBars(ctx, result));
    scope.postMessage({ t: 'checked', round: m.round, result, marks: memberMarks(ctx, result), bars }, [bars.pieces.buffer]);
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    scope.postMessage(m.t === 'setout' ? { t: 'error', job: m.job, message } : { t: 'error', round: m.round, message });
  }
};
