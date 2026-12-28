import { create } from 'zustand';
import type { Fix, Topic } from '@/analysis/findings';
import { applyFix } from '@/analysis/findings';
import type { Insights } from '@/analysis/insights';
import type { InsightAsk, InsightSay } from '@/analysis/insights.worker';
import type { Id, Project } from '@/model/types';
import { edit, getState, toast, undo } from '@/store/store';

export type Page = 'overview' | Topic;

/** What was last worked out, with the design it belongs to. */
export interface Told {
  project: Project;
  insights: Insights;
}

interface InsightState {
  told: Told | null;
  busy: boolean;
  error: string | null;
  page: Page;
  /** Members lit up on the plan. */
  lit: readonly Id[];
  levelId: Id | null;
}

export const useInsights = create<InsightState>()(() => ({ told: null, busy: false, error: null, page: 'overview', lit: [], levelId: null }));

let worker: Worker | null = null;
let sent: Project | null = null;
let working: { project: Project; round: number } | null = null;
let waiting: Project | null = null;
let round = 0;

function start(): void {
  if (worker) return;
  worker = new Worker(new URL('../../analysis/insights.worker.ts', import.meta.url), { type: 'module', name: 'insights' });
  worker.onmessage = heard;
  worker.onerror = (e) => { working = null; useInsights.setState({ error: e.message || 'The insights could not be worked out', busy: false }); };
}

function next(): void {
  if (working || !waiting) return;
  const project = waiting;
  waiting = null;
  const changed = Object.fromEntries(Object.entries(project).filter(([k, v]) => sent?.[k as keyof Project] !== v)) as Partial<Project>;
  sent = project;
  working = { project, round: ++round };
  worker!.postMessage({ round, changed } satisfies InsightAsk);
}

function heard({ data: m }: MessageEvent<InsightSay>): void {
  if (!working || m.round !== working.round) return;
  const { project } = working;
  if (m.t === 'error') {
    working = null;
    useInsights.setState({ error: m.message, busy: waiting !== null });
  } else {
    // The frame is still being looked at, but a newer design does not wait for it.
    if (m.last || waiting) working = null;
    useInsights.setState({ told: { project, insights: m.insights }, busy: !m.last || waiting !== null, error: null });
  }
  next();
}

/** Asks for the insights of a design. While one is being worked out, only the newest of those that follow is kept. */
export function follow(project: Project): void {
  start();
  const { told } = useInsights.getState();
  if (told && told.project.id !== project.id) useInsights.setState({ told: null, lit: [], levelId: null });
  if (!working && told?.project === project) return;
  if (working?.project === project) {
    waiting = null;
    return;
  }
  waiting = project;
  useInsights.setState({ busy: true });
  next();
}

/** Makes a suggested change. It can be taken back like any other. */
export function makeChange(fix: Fix): void {
  const before = getState().project;
  edit(fix.label, (p) => applyFix(p as Project, fix));
  if (getState().project !== before) toast(`${fix.label}: done`, 'info', { label: 'Undo', run: undo });
}

export const open = (page: Page): void => useInsights.setState({ page, lit: [] });
