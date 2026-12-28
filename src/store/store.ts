import { type Draft, produce } from 'immer';
import { create } from 'zustand';
import { createProject } from '@/model/defaults';
import { syncRooms } from '@/model/rooms';
import { DEFAULT_GRADE, type Grade } from '@/render/tonemap';
import type {
  CameraView, Column, Entity, Id, Item, MaterialRef, Project, Railing, RoofStyle, ServiceType, SlabUse, StairShape, Vec2, Vec3, WallRole,
} from '@/model/types';

export type Workspace = 'start' | 'design' | 'structure' | 'blueprints' | 'render' | 'insights';
export type ViewMode = 'plan' | 'split' | '3d';
export type Theme = 'system' | 'light' | 'dark';

export type Tool =
  | { id: 'select' }
  | { id: 'wall'; role: WallRole }
  | { id: 'room' }
  | { id: 'opening'; style: string }
  | { id: 'item'; type: string; size?: Vec3; options?: Item['options']; materials?: Item['materials'] }
  | { id: 'slab'; use: SlabUse }
  | { id: 'roof'; style: RoofStyle }
  | { id: 'stair'; shape: StairShape }
  | { id: 'column'; shape: Column['shape'] }
  | { id: 'beam' }
  | { id: 'railing'; use: Railing['use'] }
  | { id: 'dimension' }
  | { id: 'text' }
  | { id: 'section' }
  | { id: 'measure' }
  | { id: 'calibrate'; underlay: Id }
  | { id: 'paint'; material: MaterialRef }
  | { id: 'service'; type: ServiceType }
  /** Chooses the lamps and fans that a switch board turns on. */
  | { id: 'link'; board: Id };

export type LeftPanel = 'build' | 'furnish' | 'materials' | 'styles' | 'layers';

interface Step {
  label: string;
  project: Project;
  selection: Id[];
}

/** How the live 3D view shows the house. */
export interface ViewSettings {
  /** `house` shows everything, `floor` lifts off what is above the current floor, `walk` is at eye level. */
  mode: 'house' | 'floor' | 'walk';
  /** Refines into a photo-like picture when the camera rests. */
  refine: boolean;
  quality: 'auto' | 'light' | 'balanced' | 'high';
  shadows: boolean;
  structure: boolean;
}

export interface PlanSettings {
  look: 'colour' | 'ink' | 'blueprint';
  grid: boolean;
  snap: boolean;
  furniture: boolean;
  dimensions: boolean;
  labels: boolean;
  below: boolean;
  services: boolean;
  columns: boolean;
}

/** How films are made. */
export interface FilmPrefs {
  shape: '16:9' | '1:1' | '9:16';
  /** Pixels along the shorter edge. */
  lines: number;
  fps: number;
  /** Drawn like the live view, or every frame made like a picture. */
  quality: 'quick' | 'photo';
  samples: number;
  /** Seconds in which one scene melts into the next. */
  fade: number;
  /** Comes out of black and goes back into it. */
  ends: boolean;
}

export interface RenderPrefs {
  /** Name of the picture's shape, such as `16:9`. `free` when width and height were typed. */
  shape: string;
  width: number;
  height: number;
  /** Width of all-round pictures; they are half as high. */
  round: number;
  samples: number;
  engine: 'auto' | 'gpu' | 'cpu';
  clay: boolean;
  straight: boolean;
  grade: Grade;
  film: FilmPrefs;
  /** Million samples a second that this computer managed, by device, and million pixels of film as `film`, to tell how long a picture will take. */
  speed: Record<string, number>;
}

export interface Prefs {
  theme: Theme;
  recent: { path: string; name: string; at: number; thumb?: string }[];
  /** Designs of the library that were starred. */
  saved: string[];
  autosaveMinutes: number;
  view: ViewSettings;
  plan: PlanSettings;
  render: RenderPrefs;
  leftWidth: number;
  rightWidth: number;
  split: number;
  seenTips: boolean;
}

export interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'good' | 'bad';
  action?: { label: string; run: () => void };
}

export interface AppState {
  project: Project;
  path: string | null;
  /** Project as last written to its file. */
  savedAs: Project | null;
  saving: boolean;
  past: Step[];
  future: Step[];
  gesture: { label: string; base: Project; selection: Id[] } | null;
  lastEdit: { key: string; at: number } | null;

  workspace: Workspace;
  viewMode: ViewMode;
  leftPanel: LeftPanel;
  levelId: Id;
  tool: Tool;
  selection: Id[];
  hover: Id | null;
  clipboard: Entity[];
  toasts: Toast[];
  dialog: { id: string; data?: unknown } | null;
  busy: string | null;
  /** Point under the cursor on the plan, for the status bar. */
  cursor: Vec2 | null;
  hint: string;
  /** Where the live view is looking from, so that other places can save or reuse it. */
  camera: Pick<CameraView, 'position' | 'target' | 'fov'> | null;
  /** Asks the live view to move the camera. */
  cameraRequest: { view: Partial<CameraView> & Pick<CameraView, 'position' | 'target'>; at: number } | null;
  /** Asks the plan and 3D views to show everything. */
  fitRequest: number;
  prefs: Prefs;
}

export const DEFAULT_PREFS: Prefs = {
  theme: 'light',
  recent: [],
  saved: [],
  autosaveMinutes: 2,
  view: { mode: 'house', refine: true, quality: 'auto', shadows: true, structure: false },
  plan: { look: 'colour', grid: true, snap: true, furniture: true, dimensions: true, labels: true, below: true, services: false, columns: true },
  render: { shape: '16:9', width: 1920, height: 1080, round: 6144, samples: 128, engine: 'auto', clay: false, straight: true, grade: DEFAULT_GRADE, film: { shape: '16:9', lines: 1080, fps: 30, quality: 'quick', samples: 64, fade: 0.8, ends: true }, speed: {} },
  leftWidth: 292,
  rightWidth: 304,
  split: 0.5,
  seenTips: false,
};

const LIMIT = 300;
const first = createProject();

export const useStore = create<AppState>()(() => ({
  project: first,
  path: null,
  savedAs: first,
  saving: false,
  past: [],
  future: [],
  gesture: null,
  lastEdit: null,
  workspace: 'start',
  viewMode: 'split',
  leftPanel: 'build',
  levelId: first.levels[0]!.id,
  tool: { id: 'select' },
  selection: [],
  hover: null,
  clipboard: [],
  toasts: [],
  dialog: null,
  busy: null,
  cursor: null,
  hint: '',
  camera: null,
  cameraRequest: null,
  fitRequest: 0,
  prefs: DEFAULT_PREFS,
}));

export const getState = useStore.getState;
export const setState = useStore.setState;

const stamp = (p: Project): Project => p;

/** Drops things from the selection that no longer exist. */
const alive = (p: Project, ids: readonly Id[]): Id[] => ids.filter((id) => p.entities[id]);
const levelOf = (p: Project, id: Id): Id => (p.levels.some((l) => l.id === id) ? id : (p.levels[0]?.id ?? id));

function commit(label: string, base: Project, next: Project, selection: Id[], select?: Id[], key?: string): void {
  if (next === base) return;
  const s = getState();
  const done = stamp(syncRooms(base, next));
  const now = Date.now();
  const merge = key !== undefined && s.lastEdit?.key === key && now - s.lastEdit.at < 900 && s.past.length > 0;
  setState({
    project: done,
    past: merge ? s.past : [...s.past.slice(-LIMIT), { label, project: base, selection }],
    future: [],
    selection: alive(done, select ?? s.selection),
    levelId: levelOf(done, s.levelId),
    lastEdit: key === undefined ? null : { key, at: now },
  });
}

/**
 * Changes the project as one undoable step. Edits with the same `key` in quick succession, such as
 * those from a slider, become a single step.
 */
export function edit(label: string, recipe: (p: Draft<Project>) => void, opts: { select?: Id[]; key?: string } = {}): void {
  const s = getState();
  if (s.gesture) end();
  const base = getState().project;
  commit(label, base, produce(base, (d) => void recipe(d)), s.selection, opts.select, opts.key);
}

/** Starts a drag. Every `drag` call works from the project as it was here. */
export function begin(label: string): void {
  const s = getState();
  if (s.gesture) end();
  setState({ gesture: { label, base: getState().project, selection: s.selection } });
}

export function drag(recipe: (p: Draft<Project>, base: Project) => void): void {
  const g = getState().gesture;
  if (!g) return;
  setState({ project: produce(g.base, (d) => void recipe(d, g.base)) });
}

export function end(select?: Id[]): void {
  const s = getState();
  if (!s.gesture) return;
  const { base, label, selection } = s.gesture;
  setState({ gesture: null });
  if (s.project !== base) commit(label, base, s.project, selection, select);
}

/** Puts everything back as it was before the drag. */
export function abort(): void {
  const g = getState().gesture;
  if (g) setState({ gesture: null, project: g.base, selection: alive(g.base, g.selection) });
}

export function undo(): void {
  const s = getState();
  if (s.gesture) return abort();
  const step = s.past.at(-1);
  if (!step) return;
  setState({
    project: step.project,
    past: s.past.slice(0, -1),
    future: [{ label: step.label, project: s.project, selection: s.selection }, ...s.future],
    selection: alive(step.project, step.selection),
    levelId: levelOf(step.project, s.levelId),
    lastEdit: null,
  });
}

export function redo(): void {
  const s = getState();
  const step = s.future[0];
  if (!step || s.gesture) return;
  setState({
    project: step.project,
    past: [...s.past, { label: step.label, project: s.project, selection: s.selection }],
    future: s.future.slice(1),
    selection: alive(step.project, step.selection),
    levelId: levelOf(step.project, s.levelId),
    lastEdit: null,
  });
}

export const isDirty = (s: Pick<AppState, 'project' | 'savedAs'>): boolean => s.project !== s.savedAs;

/** Puts another project on the table and forgets the history of the old one. */
export function openProject(project: Project, path: string | null, saved = true, workspace: Workspace = 'design'): void {
  const settled = syncRooms({ ...project, levels: [] }, project);
  const s = getState();
  setState({
    project: settled, path, savedAs: saved ? settled : null, past: [], future: [], gesture: null, lastEdit: null, selection: [], hover: null, tool: { id: 'select' },
    levelId: project.levels[0]?.id ?? '', workspace, cameraRequest: null, camera: null, fitRequest: s.fitRequest + 1, dialog: null,
  });
}

export const select = (ids: Id[]): void => setState({ selection: ids });
export const setTool = (tool: Tool): void => setState({ tool, selection: tool.id === 'select' || tool.id === 'link' ? getState().selection : [], ...(tool.id === 'service' ? { prefs: { ...getState().prefs, plan: { ...getState().prefs.plan, services: true } } } : {}) });

export function setPrefs(p: Partial<Prefs>): void {
  setState((s) => ({ prefs: { ...s.prefs, ...p } }));
}
export const setView = (v: Partial<ViewSettings>): void => setState((s) => ({ prefs: { ...s.prefs, view: { ...s.prefs.view, ...v } } }));
export const setRender = (v: Partial<RenderPrefs>): void => setState((s) => ({ prefs: { ...s.prefs, render: { ...s.prefs.render, ...v } } }));
export const setPlan = (v: Partial<PlanSettings>): void => setState((s) => ({ prefs: { ...s.prefs, plan: { ...s.prefs.plan, ...v } } }));

let toastId = 0;
export function toast(text: string, tone: Toast['tone'] = 'info', action?: Toast['action']): void {
  const id = ++toastId;
  setState((s) => ({ toasts: [...s.toasts.filter((t) => t.text !== text).slice(-3), { id, text, tone, action }] }));
  setTimeout(() => dismiss(id), action || tone === 'bad' ? 9000 : 4200);
}
export const dismiss = (id: number): void => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));

export const openDialog = (id: string, data?: unknown): void => setState({ dialog: { id, data } });
export const closeDialog = (): void => setState({ dialog: null });
