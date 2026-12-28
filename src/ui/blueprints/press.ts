import { create } from 'zustand';
import type { PressAsk, PressFile, PressSay } from '@/drawings/press.worker';
import type { Sheet, SheetInfo } from '@/drawings/sheets';
import type { Project } from '@/model/types';

interface PressState {
  list: SheetInfo[];
  /** Sheets as last drawn. Those of an older round are shown until the new ones arrive. */
  sheets: Record<string, { round: number; sheet: Sheet }>;
  round: number;
  /** Sheet on the table. */
  now: string;
  job: { id: number; kind: PressFile; done: number; of: number; title: string } | null;
  error: string | null;
}

export const usePress = create<PressState>()(() => ({ list: [], sheets: {}, round: 0, now: 'cover', job: null, error: null }));

let worker: Worker | null = null;
let sent: Project | null = null;
let asked = '';
let open = false;
let jobs = 0;
const done = new Map<number, { ok: (f: { name: string; bytes: Uint8Array }[]) => void; failed: (e: Error) => void }>();
const failed = new Set<string>();

const ask = (m: PressAsk): void => worker!.postMessage(m);

/** Asks for the next sheet that is missing: the one on the table first, then its neighbours. */
function next(): void {
  const { list, sheets, round, now } = usePress.getState();
  if (!open || asked || !list.length) return;
  const at = Math.max(0, list.findIndex((s) => s.id === now));
  const order = [...list.keys()].sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
  const i = order.find((k) => sheets[list[k]!.id]?.round !== round && !failed.has(list[k]!.id));
  if (i === undefined) return;
  asked = list[i]!.id;
  ask({ t: 'sheet', round, id: asked });
}

function heard({ data: m }: MessageEvent<PressSay>): void {
  const s = usePress.getState();
  if (m.t === 'list') {
    if (m.round !== s.round) return;
    const ids = new Set(m.list.map((q) => q.id));
    usePress.setState({ list: m.list, now: ids.has(s.now) ? s.now : 'cover', sheets: Object.fromEntries(Object.entries(s.sheets).filter(([id]) => ids.has(id))) });
  } else if (m.t === 'sheet') {
    asked = '';
    if (m.round === s.round) usePress.setState({ sheets: { ...s.sheets, [m.id]: { round: m.round, sheet: m.sheet } } });
  } else if (m.t === 'step') {
    if (s.job?.id === m.job) usePress.setState({ job: { ...s.job, done: m.done, title: m.title } });
  } else if (m.t === 'file') {
    if (s.job?.id === m.job) usePress.setState({ job: null });
    done.get(m.job)?.ok(m.files);
    done.delete(m.job);
  } else if (m.job !== undefined) {
    if (s.job?.id === m.job) usePress.setState({ job: null });
    done.get(m.job)?.failed(new Error(m.message));
    done.delete(m.job);
  } else {
    asked = '';
    if (m.id) failed.add(m.id);
    if (m.id === s.now || !m.id) usePress.setState({ error: m.message });
  }
  next();
}

/** Hands the current design over. Only what has changed since the last time is sent. */
export function setTable(project: Project): void {
  open = true;
  if (!worker) {
    worker = new Worker(new URL('../../drawings/press.worker.ts', import.meta.url), { type: 'module', name: 'press' });
    worker.onmessage = heard;
    worker.onerror = (e) => usePress.setState({ error: e.message || 'The drawings could not be started' });
  }
  if (sent !== project) {
    const changed = Object.fromEntries(Object.entries(project).filter(([k, v]) => sent?.[k as keyof Project] !== v)) as Partial<Project>;
    const other = sent?.id !== project.id;
    sent = project;
    asked = '';
    failed.clear();
    const round = usePress.getState().round + 1;
    // Sheets of another house are of no use, not even for a moment.
    usePress.setState({ round, error: null, ...(other ? { list: [], sheets: {}, now: 'cover' } : {}) });
    ask({ t: 'project', round, changed });
  }
  next();
}

/** Leaves the table. Sheets that are not needed right now are no longer drawn. */
export const leaveTable = (): void => {
  open = false;
};

export function show(id: string): void {
  usePress.setState({ now: id, error: null });
  next();
}

/** Makes files of the given sheets. Rejects when that fails, and never resolves when it is stopped. */
export function print(kind: PressFile, ids: string[]): Promise<{ name: string; bytes: Uint8Array }[]> {
  const id = ++jobs;
  usePress.setState({ job: { id, kind, done: 0, of: ids.length, title: '' } });
  ask({ t: 'file', job: id, kind, ids });
  return new Promise((ok, no) => done.set(id, { ok, failed: no }));
}

export function stopJob(): void {
  const { job } = usePress.getState();
  if (!job) return;
  ask({ t: 'stop', job: job.id });
  done.delete(job.id);
  usePress.setState({ job: null });
}
