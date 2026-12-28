import { create } from 'zustand';
import type { Id, Project } from '@/model/types';
import type { StructureResult } from '@/structure/analyse';
import type { Marks } from '@/structure/marks';
import type { PackedBars } from '@/structure/rebar';
import { type SetOut, applySetOut, withoutAuto } from '@/structure/setout';
import type { FrameAsk, FrameSay } from '@/structure/structure.worker';
import { edit, getState, setState, toast } from '@/store/store';

/** What the engine last found, with the design it belongs to. */
export interface Found {
  project: Project;
  result: StructureResult;
  marks: Marks;
  bars: PackedBars;
}

interface FrameState {
  found: Found | null;
  /** The design has changed since, and the numbers are being worked out again. */
  busy: boolean;
  error: string | null;
  /** Member under the magnifying glass: the id of an entity, or of a slab between beams. */
  picked: Id | null;
}

export const useFrame = create<FrameState>()(() => ({ found: null, busy: false, error: null, picked: null }));

let worker: Worker | null = null;
let sent: Project | null = null;
/** The design being worked on in the engine, and the one that waits for its turn. */
let working: Project | null = null;
let waiting: Project | null = null;
let round = 0;
let jobs = 0;
const outs = new Map<number, { ok: (s: SetOut) => void; failed: (e: Error) => void }>();

const ask = (m: FrameAsk): void => worker!.postMessage(m);

function changes(project: Project): Partial<Project> {
  const changed = Object.fromEntries(Object.entries(project).filter(([k, v]) => sent?.[k as keyof Project] !== v)) as Partial<Project>;
  sent = project;
  return changed;
}

function start(): void {
  if (worker) return;
  worker = new Worker(new URL('../../structure/structure.worker.ts', import.meta.url), { type: 'module', name: 'structure' });
  worker.onmessage = heard;
  worker.onerror = (e) => useFrame.setState({ error: e.message || 'The structure could not be worked out', busy: false });
}

function next(): void {
  if (working || !waiting) return;
  working = waiting;
  waiting = null;
  ask({ t: 'check', round: ++round, changed: changes(working) });
}

function heard({ data: m }: MessageEvent<FrameSay>): void {
  if (m.t === 'setout') {
    outs.get(m.job)?.ok(m.setOut);
    outs.delete(m.job);
    return;
  }
  if (m.t === 'error' && m.job !== undefined) {
    outs.get(m.job)?.failed(new Error(m.message));
    outs.delete(m.job);
    return;
  }
  const project = working;
  working = null;
  if (m.t === 'checked') useFrame.setState({ found: { project: project!, result: m.result, marks: m.marks, bars: m.bars }, busy: waiting !== null, error: null });
  else useFrame.setState({ error: m.message, busy: waiting !== null });
  next();
}

/** Asks for the numbers of a design. While one is being worked out, only the newest of those that follow is kept. */
export function follow(project: Project): void {
  start();
  const { found } = useFrame.getState();
  if (found && found.project.id !== project.id) useFrame.setState({ found: null, picked: null });
  if (!working && found?.project === project) return;
  if (working === project) {
    waiting = null;
    return;
  }
  waiting = project;
  useFrame.setState({ busy: true });
  next();
}

/** Lets the app set out and size the whole structure. */
export async function setOutNow(): Promise<void> {
  start();
  const { project } = getState();
  const again = Object.values(project.entities).some((e) => (e.kind === 'column' || e.kind === 'beam' || e.kind === 'footing') && e.auto);
  setState({ busy: 'Setting out the structure', selection: [] });
  useFrame.setState({ picked: null });
  try {
    const id = ++jobs;
    const answer = new Promise<SetOut>((ok, failed) => outs.set(id, { ok, failed }));
    ask({ t: 'setout', job: id, changed: changes(project) });
    const s = await answer;
    if (getState().project !== project) return;
    edit(again ? 'Set out the structure again' : 'Set out the structure', (p) => applySetOut(p as Project, s));
    if (!s.entities.length) toast('There is nothing to carry yet. Draw some walls first.');
  } catch (e) {
    toast(`The structure could not be set out: ${e instanceof Error ? e.message : String(e)}`, 'bad');
  } finally {
    setState({ busy: null });
  }
}

export function removeStructure(): void {
  setState({ selection: [] });
  useFrame.setState({ picked: null });
  edit('Remove the structure', (p) => {
    const kept = withoutAuto(p as Project).entities;
    for (const id of Object.keys(p.entities)) if (!kept[id]) delete p.entities[id];
    delete p.structure.setOutFor;
  });
}

/** Shows one member, here and in the rest of the app. */
export function pick(id: Id | null): void {
  useFrame.setState({ picked: id });
  setState({ selection: id && getState().project.entities[id] ? [id] : [] });
}
